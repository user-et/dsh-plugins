/**
 * Attach a cluster-created DSH session to the DSH workspace at its working
 * directory. DSH's workspace membership is explicit; sessions created directly
 * through the Agent service do not get automatic workspace ownership.
 */
export async function attachSessionToWorkspace(ctx, sessionId, cwd, logger) {
  const registry = ctx.get?.('workspaceRegistry')
  if (registry === undefined || typeof registry.resolveByPath !== 'function') return false
  if (typeof cwd !== 'string' || cwd.length === 0) return false
  try {
    let workspace = await registry.resolveByPath(cwd)
    if (workspace === undefined) {
      if (typeof registry.create !== 'function') {
        logger?.warn?.(`dsh-cluster-worker: no DSH workspace registered at ${cwd} and workspace creation is unavailable; session ${sessionId} remains ungrouped`)
        return false
      }
      workspace = await registry.create(cwd)
      if (workspace === undefined) {
        logger?.warn?.(`dsh-cluster-worker: no DSH workspace registered at ${cwd}; session ${sessionId} remains ungrouped`)
        return false
      }
    }
    await workspace.attachSession(sessionId)
    return true
  } catch (error) {
    logger?.warn?.(`dsh-cluster-worker: could not attach session ${sessionId} to the DSH workspace at ${cwd}`, error)
    return false
  }
}
