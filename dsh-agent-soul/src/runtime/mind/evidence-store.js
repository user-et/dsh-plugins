import { BoundedStore } from './bounded-store.js'

export class EvidenceStore extends BoundedStore {
  async capture(input) {
    return this.add({
      kind: input.kind ?? 'user-correction',
      text: String(input.text ?? ''),
      scope: input.scope ?? 'global',
      workspaceId: input.workspaceId,
      source: input.source ?? null,
      occurrences: 1,
      sources: input.source ? [input.source] : [],
    })
  }
}
