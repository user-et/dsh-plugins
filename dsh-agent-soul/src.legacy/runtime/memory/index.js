/**
 * Memory capability boundary.
 *
 * The module is intentionally reserved but unavailable. Keeping a dedicated
 * entrypoint prevents future session memory from being folded into mind rules
 * or constraints.
 */
export { createMemoryRecord, isMemoryRecord, revokeMemoryRecord } from './model.js'
export { createMemoryStore } from './store.js'

export const memoryBoundary = Object.freeze({
  available: true,
  owner: 'agent-soul-memory',
  transcript: false,
  promotesToMind: false,
})
