import { BoundedStore } from './bounded-store.js'

export class RelationStore extends BoundedStore {
  active() { return this.list().filter(item => item.status === 'active') }

  async propose(input = {}) {
    const from = String(input.from ?? input.sourceConceptId ?? '').trim()
    const to = String(input.to ?? input.targetConceptId ?? '').trim()
    const kind = String(input.kind ?? '').trim()
    if (!from || !to || !kind) throw new Error('relation requires from, to, and kind')
    return this.add({
      type: 'relation', status: 'candidate', from, to, kind,
      description: String(input.description ?? ''),
      evidenceIds: [...(input.evidenceIds ?? [])],
      source: input.source ?? 'explicit',
    })
  }

  async setStatus(id, status, at) {
    if (!['active', 'archived'].includes(status)) throw new Error('invalid relation status')
    return this.update(id, status === 'active' ? { status, activatedAt: at } : { status, archivedAt: at })
  }

  async updateCandidate(id, input = {}) {
    const current = this.get(id)
    if (!current) return undefined
    if (current.status !== 'candidate') throw new Error('only relation candidates can be edited')
    const patch = {}
    if (input.from !== undefined || input.sourceConceptId !== undefined) patch.from = String(input.from ?? input.sourceConceptId).trim()
    if (input.to !== undefined || input.targetConceptId !== undefined) patch.to = String(input.to ?? input.targetConceptId).trim()
    if (input.kind !== undefined) patch.kind = String(input.kind).trim()
    if (input.description !== undefined) patch.description = String(input.description)
    if (input.evidenceIds !== undefined) patch.evidenceIds = [...new Set(input.evidenceIds.map(String))]
    if (input.source !== undefined) patch.source = input.source
    if ((patch.from ?? current.from) === '' || (patch.to ?? current.to) === '' || (patch.kind ?? current.kind) === '') {
      throw new Error('relation requires from, to, and kind')
    }
    return this.update(id, patch)
  }
}
