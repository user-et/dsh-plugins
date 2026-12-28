import { BoundedStore } from './bounded-store.js'

export class ConstraintStore extends BoundedStore {
  async propose(input) {
    if (!['global', 'workspace'].includes(input.scope)) throw new Error('constraint scope must be global or workspace')
    if (input.scope === 'workspace' && !input.workspaceId) throw new Error('workspace constraint requires workspaceId')
    return this.add({
      type: 'constraint',
      status: 'candidate',
      scope: input.scope,
      workspaceId: input.workspaceId,
      text: String(input.text ?? ''),
      evidenceIds: [...(input.evidenceIds ?? [])],
    })
  }

  async archive(id, at = new Date().toISOString()) { return this.update(id, { status: 'archived', archivedAt: at }) }

  async revoke(id, at = new Date().toISOString()) { return this.update(id, { status: 'archived', revokedAt: at }) }

  active(scope, workspaceId) {
    return this.list().filter(item => item.status === 'active' && item.scope === scope && (scope !== 'workspace' || item.workspaceId === workspaceId))
  }
}
