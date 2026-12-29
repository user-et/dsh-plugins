import { BoundedStore } from './bounded-store.js'

export class GovernanceRuleStore extends BoundedStore {
  async propose(input = {}) {
    if (input.scope !== undefined && !['global', 'workspace'].includes(input.scope)) {
      throw new Error('governance rule scope must be global or workspace')
    }
    const scope = input.scope ?? 'global'
    const workspaceId = scope === 'workspace' ? String(input.workspaceId ?? '').trim() : undefined
    if (scope === 'workspace' && !workspaceId) throw new Error('workspace governance rule requires workspaceId')
    const text = String(input.text ?? input.instruction ?? '').trim()
    if (!text) throw new Error('governance rule text is required')
    return this.add({
      type: 'governance-rule',
      status: 'candidate',
      title: String(input.title ?? ''),
      text,
      scope,
      ...(workspaceId ? { workspaceId } : {}),
      evidenceIds: [...new Set((input.evidenceIds ?? []).map(String))],
      ...(input.checkRef ? { checkRef: String(input.checkRef) } : {}),
      source: input.source ?? 'explicit',
    })
  }

  async archive(id, reason = 'archived') {
    return this.update(id, { status: 'archived', archivedAt: this.now(), archiveReason: reason })
  }

  async revoke(id, at = this.now()) {
    return this.update(id, { status: 'archived', revokedAt: at })
  }
}

export function migrateLegacyGovernanceRules(initial = {}, { now = () => new Date().toISOString() } = {}) {
  if (Array.isArray(initial.governanceRules)) return initial.governanceRules
  const result = []
  const used = new Set()
  const add = (item, legacyType) => {
    const text = String(item?.text ?? item?.instruction ?? '').trim()
    if (!text) return
    let id = typeof item.id === 'string' && item.id ? item.id : `governance-${legacyType}-${result.length + 1}`
    while (used.has(id)) id = `${id}-legacy-${result.length + 1}`
    used.add(id)
    const legacyStatus = item.status
    const archived = legacyStatus === 'archived'
    const scope = item.scope === 'workspace' && item.workspaceId ? 'workspace' : 'global'
    result.push({
      id,
      type: 'governance-rule',
      status: archived ? 'archived' : 'candidate',
      title: String(item.title ?? ''),
      text,
      scope,
      ...(scope === 'workspace' ? { workspaceId: String(item.workspaceId) } : {}),
      evidenceIds: Array.isArray(item.evidenceIds) ? item.evidenceIds.map(String) : [],
      ...(item.checkRef ? { checkRef: String(item.checkRef) } : {}),
      source: item.source ?? `legacy-${legacyType}`,
      ...(item.createdAt ? { createdAt: item.createdAt } : {}),
      ...(archived && item.archivedAt ? { archivedAt: item.archivedAt } : {}),
      ...(legacyStatus && legacyStatus !== 'candidate' ? { legacyStatus } : {}),
      legacyType,
      migratedAt: now(),
    })
  }
  for (const item of Array.isArray(initial.constraints) ? initial.constraints : []) add(item, 'constraint')
  for (const item of Array.isArray(initial.rules) ? initial.rules : []) add(item, 'rule')
  return result
}
