/** Control-side worker DSH page proxy: HTTP and WebSocket over a worker-opened outbound stream. */
import { randomUUID } from 'node:crypto'
import { WebSocketServer } from 'ws'
import { readBody } from '../scheduler/http.js'
import { MemoryConnectionRegistry } from './connection-registry.js'

const MAX_BODY_BYTES = 16 * 1024 * 1024
const HOP_BY_HOP = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade',
])

function stripHopByHop(headers) {
  const result = {}
  for (const [name, value] of Object.entries(headers ?? {})) {
    const key = name.toLowerCase()
    if (HOP_BY_HOP.has(key) || key === 'host' || key === 'content-length') continue
    if (value !== undefined) result[key] = value
  }
  return result
}

function allowFrameAncestors(value) {
  const one = text => {
    if (typeof text !== 'string') return text
    const directives = text.split(';').map(part => part.trim()).filter(Boolean)
      .filter(part => !/^frame-ancestors\b/i.test(part))
    return directives.length === 0 ? '' : `${directives.join('; ')}; frame-ancestors 'self'`
  }
  if (Array.isArray(value)) return value.map(one).filter(Boolean)
  return one(value)
}

function responseHeaders(headers, basePath, workerOrigin) {
  const result = stripHopByHop(headers)
  delete result['content-length']
  delete result['x-frame-options']
  if (result['content-security-policy'] !== undefined) {
    const policy = allowFrameAncestors(result['content-security-policy'])
    if (policy === '' || (Array.isArray(policy) && policy.length === 0)) delete result['content-security-policy']
    else result['content-security-policy'] = policy
  }
  if (typeof result.location === 'string') {
    const location = result.location
    if (workerOrigin !== null && (location.startsWith(`${workerOrigin}/`) || location === workerOrigin)) {
      result.location = `${basePath}${location.slice(workerOrigin.length) || '/'}`
    } else if (location.startsWith('/') && !location.startsWith('//')) {
      result.location = `${basePath}${location}`
    }
  }
  return result
}

function pageRequestPriority(path) {
  if (typeof path === 'string' && /^\/(?:api|rpc)(?:\/|$)/.test(path)) return 'critical'
  if (typeof path === 'string' && path.startsWith('/plugins/??')) {
    const moduleCount = (path.match(/,/g)?.length ?? 0) + 1
    if (moduleCount > 8 || path.length > 512) return 'low'
  }
  return 'high'
}

function requestHeaders(headers) {
  const result = stripHopByHop(headers)
  delete result['accept-encoding']
  delete result.origin
  delete result.referer
  return result
}

function parseProtocols(value) {
  if (Array.isArray(value)) return value
  if (typeof value !== 'string') return []
  return value.split(',').map(part => part.trim()).filter(Boolean)
}

function appendServerTiming(headers, name, durationMs) {
  const token = `${name};dur=${Math.max(0, Math.round(durationMs))}`
  const existing = headers['server-timing']
  if (typeof existing === 'string' && existing.length > 0) headers['server-timing'] = `${existing}, ${token}`
  else if (Array.isArray(existing) && existing.length > 0) headers['server-timing'] = `${existing.join(', ')}, ${token}`
  else headers['server-timing'] = token
}

function sendText(res, status, text) {
  if (res.headersSent || res.writableEnded) return
  res.writeHead(status, {
    'content-type': 'text/plain; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(text)
}

function abortStartedResponse(res) {
  if (res.writableEnded || res.destroyed) return
  if (typeof res.destroy === 'function') {
    res.destroy()
    return
  }
  res.end()
}

function rejectSocket(socket, status, text) {
  if (socket.destroyed) return
  const body = Buffer.from(text)
  socket.end([
    `HTTP/1.1 ${status} ${status === 503 ? 'Service Unavailable' : 'Bad Request'}`,
    'Connection: close',
    'Content-Type: text/plain; charset=utf-8',
    `Content-Length: ${body.length}`,
    '',
    '',
  ].join('\r\n') + body.toString())
}

export class PageProxy {
  constructor(options = {}) {
    this.webServer = options.webServer
    this.logger = options.logger ?? console
    this.maxBodyBytes = options.maxBodyBytes ?? MAX_BODY_BYTES
    this.keepaliveIntervalMs = options.keepaliveIntervalMs ?? 20_000
    this.tunnelWaitMs = options.tunnelWaitMs ?? 10_000
    this.registry = options.connectionRegistry ?? new MemoryConnectionRegistry({ leaderEpoch: options.leaderEpoch ?? 0 })
    this.wsServer = new WebSocketServer({ noServer: true, perMessageDeflate: false })
  }

  get tunnels() {
    return this.registry
  }

  connect(nodeId, req, res) {
    const transport = {
      send: frame => {
        if (res.destroyed || res.writableEnded) return false
        res.write(`${JSON.stringify(frame)}\n`)
        return true
      },
      close: () => {
        if (!res.writableEnded) res.end()
      },
      isOpen: () => !res.destroyed && !res.writableEnded,
      onClose: callback => res.on('close', callback),
    }
    this.attach(nodeId, transport)
    res.writeHead(200, {
      'content-type': 'application/x-ndjson; charset=utf-8',
      'cache-control': 'no-store',
      'x-accel-buffering': 'no',
    })
    res.write(`${JSON.stringify({ type: 'ready', leader_epoch: this.registry.leaderEpoch })}\n`)
  }

  attach(nodeId, transport, options = {}) {
    const previous = this.tunnels.get(nodeId)
    if (previous !== undefined) this._disconnect(nodeId, previous)
    const state = {
      nodeId,
      transport,
      leaderEpoch: Number.isInteger(options.leaderEpoch) ? options.leaderEpoch : this.registry.leaderEpoch,
      workerOrigin: null,
      pending: new Map(),
      websockets: new Map(),
      upgradeDispose: null,
      pingTimer: null,
    }
    this.tunnels.set(nodeId, state)
    state.pingTimer = setInterval(() => {
      if (!state.transport.isOpen()) return
      try { state.transport.send({ type: 'ping' }) } catch {}
    }, this.keepaliveIntervalMs)
    state.pingTimer.unref?.()
    state.transport.onClose(() => {
      if (this.tunnels.get(nodeId) === state) this._disconnect(nodeId, state)
    })
    this._ensureUpgradeRoute(nodeId, state)
    return state
  }

  send(nodeId, frame) {
    const state = this.tunnels.get(nodeId)
    if (state === undefined || !state.transport.isOpen()) return false
    try {
      return state.transport.send(frame) !== false
    } catch (error) {
      this.logger?.warn?.('dsh-cluster page proxy: could not write to worker tunnel', error)
      this._disconnect(nodeId, state)
      return false
    }
  }

  active(nodeId) {
    const state = this.tunnels.get(nodeId)
    return state !== undefined && state.transport.isOpen()
  }

  closeNode(nodeId) {
    const state = this.tunnels.get(nodeId)
    if (state !== undefined) this._disconnect(nodeId, state)
  }

  message(nodeId, frame) {
    const state = this.tunnels.get(nodeId)
    if (state === undefined || typeof frame !== 'object' || frame === null) return
    if (typeof frame.origin === 'string' && frame.origin.length > 0) state.workerOrigin = frame.origin
    if (frame.type === 'http-response') {
      const pending = state.pending.get(frame.id)
      if (pending === undefined || pending.started) return
      pending.started = true
      pending.basePath = pending.basePath ?? `/cluster-page/${encodeURIComponent(nodeId)}`
      const headers = responseHeaders(frame.headers, pending.basePath, state.workerOrigin)
      appendServerTiming(headers, 'page_wait', pending.stateReadyAt - pending.receivedAt)
      appendServerTiming(headers, 'page_upstream', Date.now() - pending.sentAt)
      try {
        pending.res.writeHead(Number(frame.status) || 200, headers)
      } catch (error) {
        this.logger?.warn?.('dsh-cluster page proxy: invalid upstream response headers', error)
        pending.res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8' })
        pending.res.end('worker page sent invalid headers')
        state.pending.delete(frame.id)
      }
      return
    }
    if (frame.type === 'http-chunk') {
      const pending = state.pending.get(frame.id)
      if (pending === undefined) return
      const chunk = typeof frame.data === 'string' ? Buffer.from(frame.data, 'base64') : Buffer.alloc(0)
      if (!pending.res.write(chunk)) {
        // Let the HTTP stack apply backpressure; the worker keeps streaming and the
        // socket buffer bounds memory for the prototype.
      }
      return
    }
    if (frame.type === 'http-end' || frame.type === 'http-aborted') {
      const pending = state.pending.get(frame.id)
      if (pending === undefined) return
      if (frame.type === 'http-aborted' && pending.started) {
        abortStartedResponse(pending.res)
      } else {
        if (!pending.started) pending.res.writeHead(frame.type === 'http-aborted' ? 499 : 200)
        pending.res.end()
      }
      state.pending.delete(frame.id)
      return
    }
    if (frame.type === 'http-error') {
      const pending = state.pending.get(frame.id)
      if (pending === undefined) return
      if (pending.started) {
        abortStartedResponse(pending.res)
      } else {
        pending.started = true
        pending.res.writeHead(502, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
        pending.res.end(`worker page proxy error: ${typeof frame.message === 'string' ? frame.message : 'unknown error'}`)
      }
      state.pending.delete(frame.id)
      return
    }
    if (frame.type === 'ws-open-ack') {
      const socket = state.websockets.get(frame.id)
      if (socket === undefined) return
      socket.ready = true
      for (const item of socket.queue.splice(0)) {
        this._sendWsFrame(state, frame.id, item)
      }
      return
    }
    if (frame.type === 'ws-frame') {
      const socket = state.websockets.get(frame.id)
      if (socket === undefined || socket.ws.readyState !== 1) return
      const data = typeof frame.data === 'string' ? Buffer.from(frame.data, 'base64') : Buffer.alloc(0)
      socket.ws.send(data, { binary: frame.binary === true })
      return
    }
    if (frame.type === 'ws-close') {
      const socket = state.websockets.get(frame.id)
      if (socket === undefined) return
      socket.workerClosed = true
      try { socket.ws.close(Number.isInteger(frame.code) ? frame.code : 1000, typeof frame.reason === 'string' ? frame.reason : '') } catch {}
      state.websockets.delete(frame.id)
      return
    }
    if (frame.type === 'ws-error') {
      const socket = state.websockets.get(frame.id)
      if (socket === undefined) return
      socket.workerClosed = true
      try { socket.ws.close(1011, 'worker DSH WebSocket error') } catch {}
      state.websockets.delete(frame.id)
    }
  }

  _sendWsFrame(state, id, item) {
    const socket = state.websockets.get(id)
    if (socket === undefined || socket.ws.readyState !== 1) return
    this.send(state.nodeId, {
      type: 'ws-frame',
      id,
      data: item.data.toString('base64'),
      binary: item.binary,
    })
  }

  async handleRequest(req, res) {
    const requestReceivedAt = Date.now()
    let url
    try {
      url = new URL(req.url, 'http://cluster-page.invalid')
    } catch {
      sendText(res, 400, 'invalid request URL')
      return
    }
    const match = /^\/cluster-page\/([^/]+)(\/.*)?$/.exec(url.pathname)
    if (match === null) {
      sendText(res, 404, 'not a worker page route')
      return
    }
    let nodeId
    try {
      nodeId = decodeURIComponent(match[1])
    } catch {
      sendText(res, 400, 'invalid worker id')
      return
    }
    const encodedBase = `/cluster-page/${match[1]}`
    if (match[2] === undefined) {
      res.writeHead(308, { location: `${encodedBase}/${url.search}` })
      res.end()
      return
    }
    let state = this.tunnels.get(nodeId)
    const waitUntil = Date.now() + this.tunnelWaitMs
    while (state === undefined && Date.now() < waitUntil && !res.writableEnded && !res.destroyed) {
      await new Promise(resolve => setTimeout(resolve, 25))
      state = this.tunnels.get(nodeId)
    }
    if (state === undefined) {
      sendText(res, 503, 'worker DSH page tunnel is not connected')
      return
    }
    const stateReadyAt = Date.now()
    let body
    try {
      body = await readBody(req, this.maxBodyBytes)
    } catch (error) {
      sendText(res, error?.status ?? 400, error?.message ?? 'could not read request body')
      return
    }
    if (res.headersSent || res.writableEnded) return
    const id = randomUUID()
    const pending = {
      id,
      nodeId,
      req,
      res,
      basePath: encodedBase,
      started: false,
      receivedAt: requestReceivedAt,
      stateReadyAt,
      sentAt: Date.now(),
    }
    state.pending.set(id, pending)
    res.on('close', () => {
      if (!res.writableEnded) this.send(nodeId, { type: 'http-abort', id })
      state.pending.delete(id)
    })
    const headers = requestHeaders(req.headers)
    this.send(nodeId, {
      type: 'http-request',
      id,
      method: req.method ?? 'GET',
      path: `${match[2]}${url.search}`,
      priority: pageRequestPriority(`${match[2]}${url.search}`),
      headers,
      body: body.length === 0 ? undefined : body.toString('base64'),
    })
  }

  _ensureUpgradeRoute(nodeId, state) {
    if (state.upgradeDispose !== null || typeof this.webServer?.registerUpgrade !== 'function') return
    const path = `/cluster-page/${encodeURIComponent(nodeId)}/api/remote.mux`
    try {
      state.upgradeDispose = this.webServer.registerUpgrade({
        path,
        auth: 'required',
        handler: (req, socket, head, peer) => this._handleUpgrade(nodeId, req, socket, head, peer),
      })
    } catch (error) {
      this.logger?.warn?.('dsh-cluster page proxy: could not register WebSocket route', error)
    }
  }

  _handleUpgrade(nodeId, req, socket, head) {
    const state = this.tunnels.get(nodeId)
    if (state === undefined) {
      rejectSocket(socket, 503, 'worker DSH page tunnel is not connected')
      return
    }
    const url = new URL(req.url, 'http://cluster-page.invalid')
    const id = randomUUID()
    this.wsServer.handleUpgrade(req, socket, head, ws => {
      const entry = { ws, ready: false, queue: [], workerClosed: false }
      state.websockets.set(id, entry)
      ws.on('message', (data, isBinary) => {
        if (!entry.ready) {
          entry.queue.push({ data: Buffer.from(data), binary: isBinary })
          return
        }
        this.send(nodeId, {
          type: 'ws-frame',
          id,
          data: Buffer.from(data).toString('base64'),
          binary: isBinary,
        })
      })
      ws.on('close', (code, reason) => {
        if (!entry.workerClosed) {
          this.send(nodeId, {
            type: 'ws-close',
            id,
            code,
            reason: Buffer.from(reason).toString(),
          })
        }
        state.websockets.delete(id)
      })
      ws.on('error', () => {
        this.send(nodeId, { type: 'ws-close', id, code: 1011, reason: 'browser WebSocket error' })
        state.websockets.delete(id)
      })
      this.send(nodeId, {
        type: 'ws-open',
        id,
        path: `${url.pathname.replace(`/cluster-page/${encodeURIComponent(nodeId)}`, '') || '/'}${url.search}`,
        headers: stripHopByHop(req.headers),
        protocols: parseProtocols(req.headers['sec-websocket-protocol']),
      })
    })
  }

  _disconnect(nodeId, state) {
    if (state.pingTimer !== null) {
      clearInterval(state.pingTimer)
      state.pingTimer = null
    }
    if (this.tunnels.get(nodeId) === state) this.tunnels.delete(nodeId)
    for (const pending of state.pending.values()) {
      if (pending.res.writableEnded) continue
      if (pending.started) {
        abortStartedResponse(pending.res)
      } else {
        pending.res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8' })
        pending.res.end('worker DSH page tunnel disconnected')
      }
    }
    state.pending.clear()
    for (const entry of state.websockets.values()) {
      entry.workerClosed = true
      try { entry.ws.close(1011, 'worker DSH page tunnel disconnected') } catch {}
    }
    state.websockets.clear()
    if (typeof state.upgradeDispose === 'function') {
      try { state.upgradeDispose() } catch {}
    }
    state.upgradeDispose = null
    state.transport.close()
  }

  close() {
    for (const [nodeId, state] of [...this.tunnels]) this._disconnect(nodeId, state)
    this.tunnels.clear()
  }
}
