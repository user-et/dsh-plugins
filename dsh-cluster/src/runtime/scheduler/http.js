/** HTTP + SSE cluster API shared by the scheduler and worker transports. */
import { createHash, timingSafeEqual } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { ProtocolError } from '../common/protocol.js'
import { encodeJoinCode } from './tailscale.js'

const JSON_BODY_LIMIT = 2 * 1024 * 1024
const PAGE_TUNNEL_BODY_LIMIT = 32 * 1024 * 1024

export function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length'])
    if (Number.isFinite(declared) && declared > limit) {
      req.resume()
      reject(new ProtocolError(413, 'body-too-large', `request body exceeds ${limit} bytes`))
      return
    }
    const chunks = []
    let total = 0
    let settled = false
    const cleanup = () => {
      req.off('data', onData)
      req.off('end', onEnd)
      req.off('error', onError)
      req.off('aborted', onAborted)
    }
    const fail = error => {
      if (settled) return
      settled = true
      cleanup()
      req.resume()
      reject(error)
    }
    const onData = chunk => {
      total += chunk.length
      if (total > limit) {
        fail(new ProtocolError(413, 'body-too-large', `request body exceeds ${limit} bytes`))
        return
      }
      chunks.push(chunk)
    }
    const onEnd = () => {
      if (settled) return
      settled = true
      cleanup()
      resolve(Buffer.concat(chunks))
    }
    const onError = error => {
      if (settled) return
      settled = true
      cleanup()
      reject(error)
    }
    const onAborted = () => {
      if (settled) return
      settled = true
      cleanup()
      reject(new ProtocolError(400, 'request-aborted', 'request was aborted'))
    }
    req.on('data', onData)
    req.on('end', onEnd)
    req.on('error', onError)
    req.on('aborted', onAborted)
  })
}

export async function readJsonBody(req, limit = JSON_BODY_LIMIT) {
  let buffer = await readBody(req, limit)
  if (String(req.headers?.['content-encoding'] ?? '').toLowerCase() === 'gzip') {
    try {
      buffer = gunzipSync(buffer, { maxOutputLength: limit })
    } catch {
      throw new ProtocolError(400, 'invalid-encoding', 'request body is not valid gzip')
    }
  }
  const text = buffer.toString('utf8')
  if (text.trim() === '') throw new ProtocolError(400, 'invalid-json', 'request body must be JSON')
  try {
    return JSON.parse(text)
  } catch {
    throw new ProtocolError(400, 'invalid-json', 'request body is not valid JSON')
  }
}

function sendJson(res, status, body, extraHeaders = {}) {
  if (res.headersSent || res.writableEnded) return
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    ...extraHeaders,
  })
  res.end(JSON.stringify(body))
}

function sendError(res, error, logger) {
  if (res.headersSent || res.writableEnded) {
    try { res.end() } catch {}
    return
  }
  if (error instanceof ProtocolError) {
    sendJson(res, error.status, {
      error: error.code,
      message: error.message,
      ...(error.details === undefined ? {} : { details: error.details }),
    })
    return
  }
  try { logger?.error?.('cluster request failed', error) } catch {}
  sendJson(res, 500, { error: 'internal-error', message: 'internal cluster error' })
}

const sha256 = value => createHash('sha256').update(value).digest()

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

function decodeSegment(value) {
  try {
    return decodeURIComponent(value)
  } catch {
    throw new ProtocolError(400, 'invalid-id', 'path identifier is not valid percent-encoding')
  }
}

function parseEpochQuery(value) {
  const epoch = Number(value)
  if (!Number.isInteger(epoch) || epoch < 1) {
    throw new ProtocolError(400, 'invalid-artifact', 'lease_epoch must be a positive integer')
  }
  return epoch
}

function jsonSpecFromCommandBody(body) {
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    throw new ProtocolError(400, 'invalid-command', 'command body must be an object')
  }
  const { session_id: sessionSnake, sessionId: sessionCamel, spec: specBody, ...flat } = body
  if (sessionSnake !== undefined && sessionCamel !== undefined && sessionSnake !== sessionCamel) {
    throw new ProtocolError(400, 'invalid-command', 'session_id and sessionId disagree')
  }
  const sessionId = sessionSnake ?? sessionCamel
  let spec
  if (specBody !== undefined) {
    if (Object.keys(flat).length > 0) {
      throw new ProtocolError(400, 'invalid-command', 'supply either spec or flat command fields, not both')
    }
    spec = specBody
  } else {
    spec = flat
  }
  return { sessionId, spec }
}

function ssePayload(event) {
  return `id: ${event.event_id}\ndata: ${JSON.stringify(event)}\n\n`
}

export function createClusterHttpHandler(options = {}) {
  const { meta, scheduler, workerToken, panelToken, connection, tailscale, logger, sseHeartbeatMs = 15_000, panelRoutes = true, allowSharedWorkerToken = true, pageProxy, pageOrigin } = options
  if (!meta || !scheduler) throw new TypeError('cluster HTTP handler requires meta and scheduler')
  if (!Number.isInteger(sseHeartbeatMs) || sseHeartbeatMs < 100) {
    throw new TypeError('sseHeartbeatMs must be an integer of at least 100ms')
  }
  const streams = new Set()

  function authorizeWorker(req, res, bodyToken) {
    const supplied = bearerToken(req) ?? (typeof bodyToken === 'string' ? bodyToken : undefined)
    if (typeof supplied !== 'string' || supplied.length === 0) {
      sendJson(res, 401, { error: 'unauthorized', message: 'invalid worker token' })
      return null
    }
    if (allowSharedWorkerToken && typeof workerToken === 'string' && workerToken.length > 0 && tokenMatches(supplied, workerToken)) {
      return { shared: true, nodeId: null, bound: false, tokenHash: null }
    }
    if (typeof meta.verifyNodeToken === 'function') {
      const nodeToken = meta.verifyNodeToken(supplied)
      if (nodeToken !== undefined) {
        return { shared: false, nodeId: nodeToken.nodeId, bound: nodeToken.bound, tokenHash: nodeToken.tokenHash }
      }
    }
    sendJson(res, 401, { error: 'unauthorized', message: 'invalid worker token' })
    return null
  }

  function assertWorkerNode(res, auth, nodeId) {
    if (auth.shared) return true
    if (!auth.bound || auth.nodeId === null) {
      sendJson(res, 403, { error: 'worker-token-unbound', message: 'worker token has not been bound to a node' })
      return false
    }
    if (auth.nodeId !== nodeId) {
      sendJson(res, 403, { error: 'worker-token-mismatch', message: 'worker token is bound to another node' })
      return false
    }
    return true
  }

  function authorizePanel(req, res, peer) {
    if (typeof panelToken === 'string' && panelToken.length > 0 && tokenMatches(bearerToken(req), panelToken)) {
      return true
    }
    if (peer !== undefined) return true
    if (bearerToken(req) !== undefined) {
      sendJson(res, 401, { error: 'unauthorized', message: 'panel authentication failed' })
      return false
    }
    if (!connection || (typeof connection.admit !== 'function' && typeof connection.requestRejection !== 'function')) {
      sendJson(res, 401, { error: 'unauthorized', message: 'panel authentication is unavailable' })
      return false
    }
    let rejection
    try {
      rejection = typeof connection.admit === 'function'
        ? connection.admit({ headers: req.headers })?.rejection
        : connection.requestRejection({ headers: req.headers })
    } catch {
      rejection = 401
    }
    if (rejection !== undefined) {
      sendJson(res, rejection, { error: 'unauthorized', message: 'panel authentication failed' })
      return false
    }
    return true
  }

  function methodNotAllowed(res, allow) {
    sendJson(res, 405, { error: 'method-not-allowed', message: `allowed methods: ${allow}` }, { allow })
  }

  async function handleWorker(req, res, path) {
    if (path === '/cluster/workers/page-tunnel') {
      if (req.method !== 'GET') return methodNotAllowed(res, 'GET')
      const auth = authorizeWorker(req, res)
      if (auth === null) return
      const url = new URL(req.url, 'http://cluster.local')
      const nodeId = url.searchParams.get('node_id')
      if (typeof nodeId !== 'string' || nodeId.length === 0) {
        sendJson(res, 400, { error: 'invalid-node', message: 'node_id is required' })
        return
      }
      if (!assertWorkerNode(res, auth, nodeId)) return
      if (pageProxy === undefined || typeof pageProxy.connect !== 'function') {
        sendJson(res, 404, { error: 'not-found', message: 'worker page proxy is unavailable' })
        return
      }
      pageProxy.connect(nodeId, req, res)
      return
    }
    if (path === '/cluster/workers/page-tunnel/message') {
      if (req.method !== 'POST') return methodNotAllowed(res, 'POST')
      const auth = authorizeWorker(req, res)
      if (auth === null) return
      const body = await readJsonBody(req, PAGE_TUNNEL_BODY_LIMIT)
      if (typeof body.node_id !== 'string' || body.node_id.length === 0) {
        sendJson(res, 400, { error: 'invalid-node', message: 'node_id is required' })
        return
      }
      if (!assertWorkerNode(res, auth, body.node_id)) return
      if (pageProxy === undefined || typeof pageProxy.message !== 'function') {
        sendJson(res, 404, { error: 'not-found', message: 'worker page proxy is unavailable' })
        return
      }
      pageProxy.message(body.node_id, body)
      sendJson(res, 204, {})
      return
    }
    if (path === '/cluster/workers/register') {
      if (req.method !== 'POST') return methodNotAllowed(res, 'POST')
      const body = await readJsonBody(req)
      const auth = authorizeWorker(req, res, body.token)
      if (auth === null) return
      if (!auth.shared) {
        if (auth.bound) {
          if (!assertWorkerNode(res, auth, body.node_id)) return
        } else {
          meta.bindNodeToken(auth.tokenHash, body.node_id)
        }
      }
      const result = meta.registerNode({
        nodeId: body.node_id,
        capabilities: body.capabilities,
        version: body.version,
        maxTasks: body.max_tasks,
        load: body.load,
      })
      const { resumed: _resumed, ...node } = result
      scheduler.dispatchPending()
      sendJson(res, 200, {
        node,
        heartbeat_timeout_ms: meta.heartbeatTimeoutMs,
        lease_duration_ms: meta.leaseDurationMs,
      })
      return
    }
    const auth = authorizeWorker(req, res)
    if (auth === null) return

    if (path === '/cluster/workers/heartbeat') {
      if (req.method !== 'POST') return methodNotAllowed(res, 'POST')
      const body = await readJsonBody(req)
      if (!assertWorkerNode(res, auth, body.node_id)) return
      const result = meta.heartbeatNode({
        nodeId: body.node_id,
        load: body.load,
        runningTasks: body.running_tasks,
      })
      scheduler.dispatchPending()
      sendJson(res, 200, result)
      return
    }
    if (path === '/cluster/workers/inventory') {
      if (req.method !== 'POST') return methodNotAllowed(res, 'POST')
      const body = await readJsonBody(req)
      if (!assertWorkerNode(res, auth, body.node_id)) return
      const result = meta.setNodeInventory(body.node_id, body.inventory)
      sendJson(res, 200, result)
      return
    }
    if (path === '/cluster/workers/history') {
      if (req.method !== 'POST') return methodNotAllowed(res, 'POST')
      const body = await readJsonBody(req, 8 * 1024 * 1024)
      if (!assertWorkerNode(res, auth, body.node_id)) return
      const result = meta.completeHistoryRequest({
        requestId: body.request_id,
        nodeId: body.node_id,
        sessionId: body.session_id,
        history: body.history,
        error: body.error,
      })
      sendJson(res, 200, result)
      return
    }
    if (path === '/cluster/workers/approvals') {
      if (req.method !== 'POST') return methodNotAllowed(res, 'POST')
      const body = await readJsonBody(req)
      if (!assertWorkerNode(res, auth, body.node_id)) return
      const result = meta.requestApproval({
        nodeId: body.node_id,
        taskId: body.task_id,
        leaseEpoch: body.lease_epoch,
        clientApprovalId: body.client_approval_id,
        toolName: body.tool_name,
        callId: body.call_id,
        reason: body.reason,
      })
      sendJson(res, 200, result)
      return
    }
    if (path === '/cluster/workers/approvals/poll') {
      if (req.method !== 'POST') return methodNotAllowed(res, 'POST')
      const body = await readJsonBody(req)
      if (!assertWorkerNode(res, auth, body.node_id)) return
      sendJson(res, 200, meta.pollApprovals({ nodeId: body.node_id, approvalIds: body.approval_ids }))
      return
    }
    if (path === '/cluster/workers/claim') {
      if (req.method !== 'POST') return methodNotAllowed(res, 'POST')
      const body = await readJsonBody(req)
      if (!assertWorkerNode(res, auth, body.node_id)) return
      const tasks = meta.claimTasks({ nodeId: body.node_id, limit: body.limit })
      sendJson(res, 200, { tasks })
      return
    }
    if (path === '/cluster/workers/events') {
      if (req.method !== 'POST') return methodNotAllowed(res, 'POST')
      const body = await readJsonBody(req)
      if (!assertWorkerNode(res, auth, body.node_id)) return
      const result = meta.appendWorkerEvents({
        nodeId: body.node_id,
        taskId: body.task_id,
        leaseEpoch: body.lease_epoch,
        events: body.events,
      })
      sendJson(res, 200, result)
      return
    }
    if (path === '/cluster/workers/complete') {
      if (req.method !== 'POST') return methodNotAllowed(res, 'POST')
      const body = await readJsonBody(req)
      if (!assertWorkerNode(res, auth, body.node_id)) return
      const result = meta.completeTask({
        nodeId: body.node_id,
        taskId: body.task_id,
        leaseEpoch: body.lease_epoch,
        outcome: body.outcome,
        summary: body.summary,
        error: body.error,
        artifacts: body.artifacts,
        cancelled: body.cancelled === true,
      })
      scheduler.dispatchPending()
      sendJson(res, 200, result)
      return
    }
    if (path === '/cluster/workers/artifacts') {
      if (req.method !== 'POST') return methodNotAllowed(res, 'POST')
      const url = new URL(req.url, 'http://cluster.local')
      const query = url.searchParams
      if (!assertWorkerNode(res, auth, query.get('node_id'))) return
      const leaseEpoch = parseEpochQuery(query.get('lease_epoch'))
      const data = await readBody(req, meta.maxArtifactBytes)
      const result = meta.saveArtifact({
        nodeId: query.get('node_id'),
        taskId: query.get('task_id'),
        leaseEpoch,
        kind: query.get('kind'),
        name: query.get('name'),
        checksum: query.get('checksum') ?? undefined,
        data,
      })
      sendJson(res, 200, result)
      return
    }
    sendJson(res, 404, { error: 'not-found', message: 'unknown worker endpoint' })
  }

  function handleEventStream(req, res, url, peer) {
    if (!authorizePanel(req, res, peer)) return
    if (req.method !== 'GET') return methodNotAllowed(res, 'GET')
    const queryAfter = url.searchParams.get('after')
    const headerAfter = req.headers['last-event-id']
    const rawAfter = queryAfter ?? (Array.isArray(headerAfter) ? headerAfter[0] : headerAfter) ?? '0'
    const after = Number(rawAfter)
    if (!Number.isInteger(after) || after < 0) {
      throw new ProtocolError(400, 'invalid-cursor', 'after must be a non-negative integer')
    }
    const state = {
      closed: false,
      lastSent: after,
      timer: null,
      unsubscribe: null,
      scheduled: false,
      flushing: false,
    }
    let close
    const closeStream = () => {
      if (state.closed) return
      state.closed = true
      if (state.timer !== null) clearInterval(state.timer)
      try { state.unsubscribe?.() } catch {}
      streams.delete(closeStream)
      try { res.end() } catch {}
    }
    close = closeStream
    const flush = () => {
      if (state.closed || state.flushing) return
      state.flushing = true
      try {
        for (;;) {
          const events = meta.getEventsAfter(state.lastSent, 500)
          if (events.length === 0) break
          for (const event of events) {
            if (state.closed) return
            if (event.event_id <= state.lastSent) continue
            res.write(ssePayload(event))
            state.lastSent = event.event_id
          }
          if (events.length < 500) break
        }
      } catch {
        closeStream()
      } finally {
        state.flushing = false
      }
    }
    const scheduleFlush = () => {
      if (state.closed || state.scheduled) return
      state.scheduled = true
      queueMicrotask(() => {
        state.scheduled = false
        flush()
      })
    }
    state.unsubscribe = meta.subscribe(scheduleFlush)
    streams.add(closeStream)
    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      'connection': 'keep-alive',
      'x-accel-buffering': 'no',
    })
    res.write('retry: 3000\n\n')
    req.on('close', closeStream)
    res.on('close', closeStream)
    state.timer = setInterval(() => {
      if (state.closed) return
      try { res.write(': ping\n\n') } catch { closeStream() }
    }, sseHeartbeatMs)
    state.timer.unref?.()
    flush()
  }

  async function handlePanel(req, res, path, url, peer) {
    if (path === '/cluster/tailscale/status') {
      if (!authorizePanel(req, res, peer)) return
      if (req.method !== 'GET') return methodNotAllowed(res, 'GET')
      if (!tailscale) return sendJson(res, 404, { error: 'not-found', message: 'tailscale connection is not configured' })
      sendJson(res, 200, tailscale.status())
      return
    }
    if (path === '/cluster/tailscale/refresh') {
      if (!authorizePanel(req, res, peer)) return
      if (req.method !== 'POST') return methodNotAllowed(res, 'POST')
      req.resume()
      if (!tailscale) return sendJson(res, 404, { error: 'not-found', message: 'tailscale connection is not configured' })
      sendJson(res, 200, await tailscale.refresh())
      return
    }
    if (path === '/cluster/tailscale/invite') {
      if (!authorizePanel(req, res, peer)) return
      if (req.method !== 'POST') return methodNotAllowed(res, 'POST')
      req.resume()
      if (!tailscale) return sendJson(res, 404, { error: 'not-found', message: 'tailscale connection is not configured' })
      const current = tailscale.status()
      if (current.state !== 'listening' || typeof current.ingress?.schedulerUrl !== 'string') {
        throw new ProtocolError(409, 'tailscale-not-ready', current.error ?? 'Tailscale ingress is not listening')
      }
      const schedulerUrl = current.ingress.schedulerUrl
      const token = meta.createEnrollmentToken()
      sendJson(res, 200, {
        schedulerUrl,
        token,
        join: encodeJoinCode({ schedulerUrl, token }),
        createdAt: Date.now(),
      })
      return
    }
    if (path === '/cluster/tailscale/config') {
      if (!authorizePanel(req, res, peer)) return
      if (req.method !== 'POST') return methodNotAllowed(res, 'POST')
      if (!tailscale) return sendJson(res, 404, { error: 'not-found', message: 'tailscale connection is not configured' })
      const body = await readJsonBody(req)
      sendJson(res, 200, await tailscale.setEnabled(body.enabled))
      return
    }
    if (path === '/cluster/commands') {
      if (!authorizePanel(req, res, peer)) return
      if (req.method !== 'POST') return methodNotAllowed(res, 'POST')
      const body = await readJsonBody(req)
      const { sessionId, spec } = jsonSpecFromCommandBody(body)
      const created = meta.createCommand({ sessionId, spec })
      scheduler.dispatchPending()
      const task = meta.getTask(created.task.task_id)
      sendJson(res, 201, {
        session_id: created.session.session_id,
        task_id: task.task_id,
        task,
      })
      return
    }
    if (path === '/cluster/history') {
      if (!authorizePanel(req, res, peer)) return
      if (req.method !== 'POST') return methodNotAllowed(res, 'POST')
      const body = await readJsonBody(req)
      const result = meta.requestSessionHistory({
        nodeId: body.node_id,
        sessionId: body.session_id,
        full: body.full === true,
      })
      sendJson(res, 202, result)
      return
    }
    if (path === '/cluster/snapshot') {
      if (!authorizePanel(req, res, peer)) return
      if (req.method !== 'GET') return methodNotAllowed(res, 'GET')
      const snapshot = meta.getSnapshot({
        inventory: url.searchParams.get('inventory') === 'summary' ? 'summary' : 'full',
      })
      if (typeof pageOrigin === 'string' && pageOrigin.length > 0) snapshot.page_origin = pageOrigin
      sendJson(res, 200, snapshot)
      return
    }
    if (path === '/cluster/events/stream') {
      handleEventStream(req, res, url, peer)
      return
    }
    const approvalDecisionMatch = /^\/cluster\/approvals\/([^/]+)\/decision$/.exec(path)
    if (approvalDecisionMatch) {
      if (!authorizePanel(req, res, peer)) return
      if (req.method !== 'POST') return methodNotAllowed(res, 'POST')
      const body = await readJsonBody(req)
      const result = meta.decideApproval({
        approvalId: decodeSegment(approvalDecisionMatch[1]),
        decision: body.decision,
      })
      sendJson(res, 200, result)
      return
    }
    const taskActionMatch = /^\/cluster\/tasks\/([^/]+)\/(cancel|retry)$/.exec(path)
    if (taskActionMatch) {
      if (!authorizePanel(req, res, peer)) return
      if (req.method !== 'POST') return methodNotAllowed(res, 'POST')
      req.resume()
      const taskId = decodeSegment(taskActionMatch[1])
      if (taskActionMatch[2] === 'cancel') meta.cancelTask({ taskId })
      else meta.retryTask({ taskId })
      scheduler.dispatchPending()
      sendJson(res, 200, { task: meta.getTask(taskId) })
      return
    }
    const taskMatch = /^\/cluster\/tasks\/([^/]+)$/.exec(path)
    if (taskMatch) {
      if (!authorizePanel(req, res, peer)) return
      if (req.method !== 'GET') return methodNotAllowed(res, 'GET')
      sendJson(res, 200, meta.getTaskDetail(decodeSegment(taskMatch[1])))
      return
    }
    const sessionMatch = /^\/cluster\/sessions\/([^/]+)$/.exec(path)
    if (sessionMatch) {
      if (!authorizePanel(req, res, peer)) return
      if (req.method !== 'GET') return methodNotAllowed(res, 'GET')
      sendJson(res, 200, meta.getSessionDetail(decodeSegment(sessionMatch[1])))
      return
    }
    const artifactMatch = /^\/cluster\/artifacts\/([^/]+)$/.exec(path)
    if (artifactMatch) {
      if (!authorizePanel(req, res, peer)) return
      if (req.method !== 'GET') return methodNotAllowed(res, 'GET')
      const content = meta.getArtifactContent(decodeSegment(artifactMatch[1]))
      if (!content) throw new ProtocolError(404, 'artifact-not-found', 'artifact not found')
      const { artifact, path: filePath } = content
      const safeName = artifact.name.replace(/[^A-Za-z0-9._-]/g, '_')
      const contentType = artifact.kind === 'session-log' || artifact.name.endsWith('.json')
        ? 'application/json; charset=utf-8'
        : 'application/octet-stream'
      res.writeHead(200, {
        'content-type': contentType,
        'content-length': String(artifact.size),
        'content-disposition': `attachment; filename="${safeName}"`,
        'cache-control': 'no-store',
      })
      const stream = createReadStream(filePath)
      stream.on('error', () => { res.destroy() })
      stream.pipe(res)
      return
    }
    const nodeRevokeMatch = /^\/cluster\/nodes\/([^/]+)\/revoke$/.exec(path)
    if (nodeRevokeMatch) {
      if (!authorizePanel(req, res, peer)) return
      if (req.method !== 'POST') return methodNotAllowed(res, 'POST')
      req.resume()
      const nodeId = decodeSegment(nodeRevokeMatch[1])
      if (!meta.getNodes().some(node => node.node_id === nodeId)) {
        throw new ProtocolError(404, 'node-not-found', `node ${nodeId} is not registered`)
      }
      const revokedTokens = meta.revokeNodeTokens(nodeId)
      const node = meta.setNodeStatus({ nodeId, status: 'offline' })
      scheduler.dispatchPending()
      sendJson(res, 200, { node_id: nodeId, revoked_tokens: revokedTokens, node })
      return
    }
    const nodeDeleteMatch = /^\/cluster\/nodes\/([^/]+)$/.exec(path)
    if (nodeDeleteMatch) {
      if (!authorizePanel(req, res, peer)) return
      if (req.method !== 'DELETE') return methodNotAllowed(res, 'DELETE')
      const nodeId = decodeSegment(nodeDeleteMatch[1])
      const result = meta.deleteNode({ nodeId })
      pageProxy?.closeNode?.(nodeId)
      scheduler.dispatchPending()
      sendJson(res, 200, result)
      return
    }
    const nodeStatusMatch = /^\/cluster\/nodes\/([^/]+)\/status$/.exec(path)
    if (nodeStatusMatch) {
      if (!authorizePanel(req, res, peer)) return
      if (req.method !== 'POST') return methodNotAllowed(res, 'POST')
      const body = await readJsonBody(req)
      const node = meta.setNodeStatus({
        nodeId: decodeSegment(nodeStatusMatch[1]),
        status: body.status,
      })
      scheduler.dispatchPending()
      sendJson(res, 200, node)
      return
    }
    sendJson(res, 404, { error: 'not-found', message: 'unknown cluster endpoint' })
  }

  const handler = async (req, res, peer) => {
    try {
      const url = new URL(req.url, 'http://cluster.local')
      if (!url.pathname.startsWith('/cluster')) {
        sendJson(res, 404, { error: 'not-found', message: 'not a cluster route' })
        return
      }
      if (url.pathname.startsWith('/cluster/workers/')) {
        await handleWorker(req, res, url.pathname)
        return
      }
      if (!panelRoutes) {
        sendJson(res, 404, { error: 'not-found', message: 'unknown cluster endpoint' })
        return
      }
      await handlePanel(req, res, url.pathname, url, peer)
    } catch (error) {
      sendError(res, error, logger)
    }
  }

  return {
    handler,
    close() {
      for (const closeStream of [...streams]) closeStream()
    },
  }
}
