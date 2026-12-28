import { BoundedStore } from './bounded-store.js'

export class RuleStore extends BoundedStore {
  async propose(input) {
    return this.add({
      type: 'rule',
      status: 'candidate',
      title: String(input.title ?? ''),
      instruction: String(input.instruction ?? ''),
      evidenceIds: [...(input.evidenceIds ?? [])],
      source: input.source ?? 'explicit',
    })
  }

  active() { return this.list().filter(item => item.status === 'active') }

  async archive(id, reason = 'archived') {
    return this.update(id, { status: 'archived', archivedAt: new Date().toISOString(), archiveReason: reason })
  }

  async revoke(id, at = new Date().toISOString()) { return this.update(id, { revokedAt: at, status: 'archived' }) }
}
