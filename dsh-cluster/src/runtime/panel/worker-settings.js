/** Local Worker page settings API; persistence is delegated to DSH's config editor. */
import { isDeepStrictEqual } from 'node:util'
import { isAbsolute } from 'node:path'
import { ProtocolError } from '../common/protocol.js'
import { readBody } from '../scheduler/http.js'

const BODY_LIMIT = 64 * 1024

function sendJson(res, status, body) {
  if (res.headersSent || res.writableEnded) return
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  res.end(JSON.stringify(body))
}

function authorize(req, res, connection, peer) {
  if (peer !== undefined) return true
  if (!connection || (typeof connection.admit !== 'function' && typeof connection.requestRejection !== 'function')) {
    sendJson(res, 401, { error: 'unauthorized', message: 'local panel authentication is unavailable' })
    return false
  }
  const rejection = typeof connection.admit === 'function'
    ? connection.admit({ headers: req.headers })?.rejection
    : connection.requestRejection({ headers: req.headers })
  if (rejection !== undefined) {
    sendJson(res, rejection, { error: 'unauthorized', message: 'local panel authentication failed' })
    return false
  }
  return true
}

function readableRoots(config, profileCwd) {
  if (Array.isArray(config.allowedRoots) && config.allowedRoots.length > 0
    && config.allowedRoots.every(root => typeof root === 'string' && root.length > 0)) {
    return [...config.allowedRoots]
  }
  return [profileCwd ?? process.cwd()]
}

function readableConfig(config, profileCwd) {
  const value = config && typeof config === 'object' && !Array.isArray(config) ? config : {}
  const provider = typeof value.provider === 'string' ? value.provider : ''
  const model = typeof value.model === 'string' ? value.model : ''
  return {
    allowedRoots: readableRoots(value, profileCwd),
    maxTasks: Number.isInteger(value.maxTasks) && value.maxTasks >= 1 && value.maxTasks <= 64 ? value.maxTasks : 2,
    approvalPolicy: value.approvalPolicy === 'never' ? 'never' : 'ask',
    agentPreset: typeof value.agentPreset === 'string' ? value.agentPreset : '',
    pageTransport: value.pageTransport === 'websocket' ? 'websocket' : 'tunnel',
    provider: provider && model ? provider : '',
    model: provider && model ? model : '',
  }
}

function normalizeRoots(value) {
  if (!Array.isArray(value) || value.length === 0) {
    throw new ProtocolError(400, 'invalid-worker-config', 'allowedRoots must be a non-empty array')
  }
  const roots = []
  for (const candidate of value) {
    if (typeof candidate !== 'string' || candidate.trim() === '') {
      throw new ProtocolError(400, 'invalid-worker-config', 'allowedRoots entries must be non-empty strings')
    }
    const root = candidate.trim()
    if (!isAbsolute(root)) {
      throw new ProtocolError(400, 'invalid-worker-config', `allowedRoots entry must be an absolute path: ${root}`)
    }
    if (!roots.includes(root)) roots.push(root)
  }
  return roots
}

function nextConfig(current, body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    throw new ProtocolError(400, 'invalid-worker-config', 'settings body must be an object')
  }
  const next = { ...current }
  let changed = false
  if (body.allowedRoots !== undefined) {
    next.allowedRoots = normalizeRoots(body.allowedRoots)
    changed = true
  }
  if (body.maxTasks !== undefined) {
    if (!Number.isInteger(body.maxTasks) || body.maxTasks < 1 || body.maxTasks > 64) {
      throw new ProtocolError(400, 'invalid-worker-config', 'maxTasks must be an integer from 1 through 64')
    }
    next.maxTasks = body.maxTasks
    changed = true
  }
  if (body.approvalPolicy !== undefined) {
    if (body.approvalPolicy !== 'ask' && body.approvalPolicy !== 'never') {
      throw new ProtocolError(400, 'invalid-worker-config', 'approvalPolicy must be ask or never')
    }
    next.approvalPolicy = body.approvalPolicy
    changed = true
  }
  if (body.agentPreset !== undefined) {
    if (typeof body.agentPreset !== 'string') {
      throw new ProtocolError(400, 'invalid-worker-config', 'agentPreset must be a string')
    }
    const value = body.agentPreset.trim()
    if (value === '') delete next.agentPreset
    else next.agentPreset = value
    changed = true
  }
  if (body.pageTransport !== undefined) {
    if (body.pageTransport !== 'tunnel' && body.pageTransport !== 'websocket') {
      throw new ProtocolError(400, 'invalid-worker-config', 'pageTransport must be tunnel or websocket')
    }
    next.pageTransport = body.pageTransport
    changed = true
  }
  if (body.provider !== undefined || body.model !== undefined) {
    if (typeof body.provider !== 'string' || typeof body.model !== 'string') {
      throw new ProtocolError(400, 'invalid-worker-config', 'provider and model must be strings')
    }
    const provider = body.provider.trim()
    const model = body.model.trim()
    if ((provider === '') !== (model === '')) {
      throw new ProtocolError(400, 'invalid-worker-config', 'provider and model must be supplied together')
    }
    if (provider === '') {
      delete next.provider
      delete next.model
    } else {
      next.provider = provider
      next.model = model
    }
    changed = true
  }
  if (!changed) throw new ProtocolError(400, 'invalid-worker-config', 'no worker settings were supplied')
  return next
}

/**
 * Create the authenticated local API used by the Worker page.
 * The route belongs to the panel host, so editing a cluster-worker setting can
 * restart that worker row without taking down this HTTP handler.
 */
export function createWorkerSettingsHandler(options = {}) {
  const { configEditor, profileContext, connection, logger } = options

  async function handler(req, res, peer) {
    try {
      if (!authorize(req, res, connection, peer)) return
      const url = new URL(req.url, 'http://cluster.local')
      if (url.pathname !== '/cluster-worker-config') {
        sendJson(res, 404, { error: 'not-found', message: 'unknown worker settings endpoint' })
        return
      }
      const entry = typeof configEditor?.entries === 'function'
        ? configEditor.entries().find(candidate => candidate.options?.id === 'cluster-worker')
        : undefined
      if (entry === undefined) {
        sendJson(res, 404, { error: 'worker-config-unavailable', message: 'cluster-worker configuration is unavailable in this profile' })
        return
      }
      const current = entry.options?.config && typeof entry.options.config === 'object' && !Array.isArray(entry.options.config)
        ? structuredClone(entry.options.config)
        : {}
      if (req.method === 'GET') {
        sendJson(res, 200, {
          available: true,
          config: readableConfig(current, profileContext?.cwd),
        })
        return
      }
      if (req.method !== 'POST') {
        sendJson(res, 405, { error: 'method-not-allowed', message: 'allowed methods: GET, POST' }, { allow: 'GET, POST' })
        return
      }
      let body
      try {
        const buffer = await readBody(req, BODY_LIMIT)
        body = JSON.parse(buffer.toString('utf8'))
      } catch (error) {
        if (error instanceof ProtocolError) throw error
        throw new ProtocolError(400, 'invalid-json', 'request body must be valid JSON')
      }
      let saved = nextConfig(current, body)
      if (!isDeepStrictEqual(current, saved)) {
        await configEditor.edit(entry, fresh => {
          saved = nextConfig(fresh, body)
          return saved
        })
      }
      sendJson(res, 200, {
        saved: true,
        restartRequired: !isDeepStrictEqual(current, saved),
        config: readableConfig(saved, profileContext?.cwd),
      })
    } catch (error) {
      if (error instanceof ProtocolError) {
        sendJson(res, error.status, { error: error.code, message: error.message })
        return
      }
      logger?.warn?.('dsh-cluster-panel: worker settings request failed', error)
      sendJson(res, 400, { error: 'worker-config-rejected', message: error instanceof Error ? error.message : String(error) })
    }
  }

  return { handler }
}
