/** Leader-side WebSocket page transport registry for worker DSH pages. */
import { createHash, timingSafeEqual } from 'node:crypto'
import { WebSocketServer } from 'ws'

function sha256(value) {
  return createHash('sha256').update(String(value)).digest()
}

function tokenMatches(supplied, expected) {
  if (typeof supplied !== 'string' || typeof expected !== 'string' || expected.length === 0) return false
  return timingSafeEqual(sha256(supplied), sha256(expected))
}

function bearerToken(req) {
  const header = req.headers.authorization
  if (typeof header !== 'string') return undefined
  const match = /^Bearer\s+(.+)$/.exec(header)
  return match ? match[1].trim() : undefined
}

function reject(socket, status, message) {
  if (socket.destroyed) return
  const body = Buffer.from(message)
  socket.end([
    `HTTP/1.1 ${status} ${status === 401 ? 'Unauthorized' : status === 403 ? 'Forbidden' : 'Bad Request'}`,
    'Connection: close',
    'Content-Type: text/plain; charset=utf-8',
    `Content-Length: ${body.length}`,
    '',
    '',
  ].join('\r\n') + body.toString())
}

export function createPageSocketServer(options = {}) {
  const pageProxy = options.pageProxy
  const meta = options.meta
  const workerToken = typeof options.workerToken === 'string' ? options.workerToken : ''
  const allowSharedWorkerToken = options.allowSharedWorkerToken !== false
  const leaderEpoch = Number.isInteger(options.leaderEpoch) ? options.leaderEpoch : 0
  const logger = options.logger ?? console
  const sockets = new WebSocketServer({ noServer: true, perMessageDeflate: false })

  async function handleUpgrade(req, socket, head) {
    let url
    try {
      url = new URL(req.url, 'http://cluster.invalid')
    } catch {
      reject(socket, 400, 'invalid request URL')
      return
    }
    const nodeId = url.searchParams.get('node_id')
    if (typeof nodeId !== 'string' || nodeId.length === 0) {
      reject(socket, 400, 'node_id is required')
      return
    }
    const supplied = bearerToken(req)
    if (typeof supplied !== 'string' || supplied.length === 0) {
      reject(socket, 401, 'invalid worker token')
      return
    }
    let auth = null
    if (allowSharedWorkerToken && tokenMatches(supplied, workerToken)) {
      auth = { shared: true, nodeId: null, bound: false }
    } else if (typeof meta?.verifyNodeToken === 'function') {
      const nodeToken = await meta.verifyNodeToken(supplied)
      if (nodeToken !== undefined) auth = { shared: false, nodeId: nodeToken.nodeId, bound: nodeToken.bound, tokenHash: nodeToken.tokenHash }
    }
    if (auth === null) {
      reject(socket, 401, 'invalid worker token')
      return
    }
    if (!auth.shared) {
      if (!auth.bound || auth.nodeId === null) {
        reject(socket, 403, 'worker token has not been bound to a node')
        return
      }
      if (auth.nodeId !== nodeId) {
        reject(socket, 403, 'worker token is bound to another node')
        return
      }
    }
    sockets.handleUpgrade(req, socket, head, ws => {
      const transport = {
        leaderEpoch,
        isOpen: () => ws.readyState === 1,
        onClose: callback => ws.on('close', callback),
        send: frame => {
          if (ws.readyState !== 1) return false
          ws.send(Buffer.from(JSON.stringify(frame)), { binary: true })
          return true
        },
        close: () => {
          try { ws.close() } catch {}
        },
      }
      try {
        pageProxy.attach(nodeId, transport, { leaderEpoch })
        transport.send({ type: 'ready', leader_epoch: leaderEpoch })
      } catch (error) {
        logger?.warn?.('dsh-cluster page socket: could not attach worker page connection', error)
        try { ws.close(1011, 'page connection failed') } catch {}
        return
      }
      ws.on('message', data => {
        let frame
        try {
          frame = JSON.parse(Buffer.from(data).toString('utf8'))
        } catch {
          try { ws.close(1008, 'invalid page frame') } catch {}
          return
        }
        pageProxy.message(nodeId, frame)
      })
      ws.on('error', error => {
        logger?.warn?.('dsh-cluster page socket: worker connection failed', error)
      })
    })
  }

  return {
    handleUpgrade,
    close() {
      for (const ws of sockets.clients) {
        try { ws.close(1001, 'control is shutting down') } catch {}
      }
      sockets.close()
    },
  }
}
