import { authorize, readJson, sameOrigin, sendJson } from '../common/http.js'

export function createMemoryHandler({ connection, store } = {}) {
  return async function handler(req, res, peer) {
    if (peer === undefined && !authorize(connection, req, res)) return
    const url = new URL(req.url ?? '/', 'http://localhost')
    const match = url.pathname.match(/^\/agent-soul\/memory(?:\/([^/]+))?$/)
    if (!match) return sendJson(res, 404, { error: 'not-found' })
    if (req.method === 'GET') return sendJson(res, 200, { records: store.list({ includeRevoked: true }) })
    if (!sameOrigin(req)) return sendJson(res, 403, { error: 'cross-origin' })
    if (req.method === 'POST' && !match[1]) {
      const body = await readJson(req, 16_384)
      if (!body || typeof body.background !== 'string' || !body.source || typeof body.source !== 'object') {
        return sendJson(res, 400, { error: 'invalid-memory-record' })
      }
      try { return sendJson(res, 201, { record: await store.create(body) }) } catch (error) {
        return sendJson(res, error?.message?.includes('already exists') ? 409 : 500, { error: error?.message || 'internal-error' })
      }
    }
    if (req.method === 'DELETE' && match[1]) {
      try { return sendJson(res, 200, { record: await store.revoke(decodeURIComponent(match[1])) }) } catch {
        return sendJson(res, 404, { error: 'not-found' })
      }
    }
    return sendJson(res, 405, { error: 'method-not-allowed' }, { allow: 'GET, POST, DELETE' })
  }
}

export function registerMemoryRoute(webServer, connection, store) {
  return webServer.register({ kind: 'prefix', path: '/agent-soul/memory', auth: 'required', handler: createMemoryHandler({ connection, store }) })
}
