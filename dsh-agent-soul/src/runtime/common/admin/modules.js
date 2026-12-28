import { resolveModuleId } from '../vocabulary/index.js'
import { isSameOrigin, readJsonBody, rejectMethod, sendJson } from '../http.js'

export function createModulesHandler({ connection, getModules, setModule }) {
  return async (request, response, peer) => {
    const url = new URL(request.url, 'http://localhost')
    const match = /^\/agent-soul\/modules\/([^/]+)$/.exec(url.pathname)
    let id
    try { id = match && resolveModuleId(decodeURIComponent(match[1])) }
    catch { return sendJson(response, 400, { error: 'invalid-module' }) }
    if (url.pathname !== '/agent-soul/modules' && !match) return sendJson(response, 404, { error: 'not-found' })
    let admission
    try { admission = peer ? { peer } : connection?.admit?.(request) }
    catch { return sendJson(response, 500, { error: 'authentication-failed' }) }
    if (admission?.rejection) return sendJson(response, admission.rejection, { error: 'unauthorized' })
    if (request.method !== 'POST') return rejectMethod(response, 'POST')
    if (!match || !id) return sendJson(response, 400, { error: 'invalid-module' })
    if (!isSameOrigin(request)) return sendJson(response, 403, { error: 'cross-origin' })
    try {
      const body = await readJsonBody(request)
      if (typeof body.enabled !== 'boolean') return sendJson(response, 400, { error: 'invalid-enabled' })
      await setModule(id, body.enabled)
      return sendJson(response, 200, { modules: getModules() })
    } catch (error) {
      return sendJson(response, error.status ?? 500, { error: error.status ? error.message : 'internal-error' })
    }
  }
}

export function createStatusHandler({ connection, readStatus }) {
  return async (request, response, peer) => {
    const url = new URL(request.url, 'http://localhost')
    if (url.pathname !== '/agent-soul/status') return sendJson(response, 404, { error: 'not-found' })
    if (request.method !== 'GET') return rejectMethod(response, 'GET')
    let admission
    try { admission = peer ? { peer } : connection?.admit?.(request) }
    catch { return sendJson(response, 500, { error: 'authentication-failed' }) }
    if (admission?.rejection) return sendJson(response, admission.rejection, { error: 'unauthorized' })
    try { return sendJson(response, 200, await readStatus()) }
    catch { return sendJson(response, 500, { error: 'internal-error' }) }
  }
}
