import { rejectMethod, sendJson } from '../http.js'

export function createWorkspacesHandler({ connection, workspaceRegistry }) {
  return async (request, response, peer) => {
    const url = new URL(request.url, 'http://localhost')
    if (url.pathname !== '/agent-soul/workspaces') return sendJson(response, 404, { error: 'not-found' })
    if (request.method !== 'GET') return rejectMethod(response, 'GET')
    let admission
    try { admission = peer ? { peer } : connection?.admit?.(request) }
    catch { return sendJson(response, 401, { error: 'unauthorized' }) }
    if (admission?.rejection) return sendJson(response, admission.rejection, { error: 'unauthorized' })
    try {
      const workspaces = await workspaceRegistry?.list?.()
      if (!Array.isArray(workspaces)) return sendJson(response, 503, { error: 'workspace-registry-unavailable' })
      return sendJson(response, 200, {
        workspaces: workspaces.map(workspace => ({ id: workspace.id, title: workspace.title || workspace.id })),
      })
    } catch {
      return sendJson(response, 500, { error: 'internal-error' })
    }
  }
}
