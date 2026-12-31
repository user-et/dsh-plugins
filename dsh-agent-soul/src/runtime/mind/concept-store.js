import { BoundedStore } from './bounded-store.js'

export class ConceptStore extends BoundedStore {
  active() { return this.list().filter(item => item.status === 'active') }

  async propose(input = {}) {
    const label = String(input.label ?? input.title ?? '').trim()
    if (!label) throw new Error('concept label is required')
    return this.add({
      type: 'concept', status: 'candidate', label,
      conceptType: String(input.conceptType ?? input.category ?? 'term').trim() || 'term',
      description: String(input.description ?? ''),
      evidenceIds: [...(input.evidenceIds ?? [])],
      source: input.source ?? 'explicit',
    })
  }

  async setStatus(id, status, at) {
    if (!['active', 'archived'].includes(status)) throw new Error('invalid concept status')
    return this.update(id, status === 'active' ? { status, activatedAt: at } : { status, archivedAt: at })
  }

  async updateCandidate(id, input = {}) {
    const current = this.get(id)
    if (!current) return undefined
    if (current.status !== 'candidate') throw new Error('only concept candidates can be edited')
    const patch = {}
    if (input.label !== undefined || input.title !== undefined) {
      patch.label = String(input.label ?? input.title).trim()
      if (!patch.label) throw new Error('concept label is required')
    }
    if (input.description !== undefined) patch.description = String(input.description)
    if (input.conceptType !== undefined) patch.conceptType = String(input.conceptType).trim() || 'term'
    if (input.evidenceIds !== undefined) patch.evidenceIds = [...new Set(input.evidenceIds.map(String))]
    if (input.source !== undefined) patch.source = input.source
    return this.update(id, patch)
  }
}
