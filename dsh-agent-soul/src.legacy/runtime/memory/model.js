import { randomUUID } from 'node:crypto'

const SCOPES = new Set(['global', 'workspace', 'session'])
const TEXT_LIMIT = 4_000
const LIST_LIMIT = 32

const text = value => typeof value === 'string' ? value.slice(0, TEXT_LIMIT) : ''
const list = value => (Array.isArray(value) ? value : []).map(item => text(item)).filter(Boolean).slice(0, LIST_LIMIT)

export function createMemoryRecord(input = {}, deps = {}) {
  const now = deps.now ?? (() => new Date().toISOString())
  const id = deps.id ?? randomUUID
  const scope = SCOPES.has(input.scope) ? input.scope : 'session'
  return {
    id: text(input.id) || id(),
    sessionId: text(input.sessionId) || null,
    background: text(input.background),
    decisions: list(input.decisions),
    progress: list(input.progress),
    incomplete: list(input.incomplete),
    context: list(input.context),
    source: input.source && typeof input.source === 'object' ? structuredClone(input.source) : { kind: 'session-extraction' },
    createdAt: text(input.createdAt) || now(),
    scope,
    revokedAt: input.revokedAt == null ? null : text(input.revokedAt),
  }
}

export function isMemoryRecord(value) {
  return Boolean(value && typeof value.id === 'string' && typeof value.createdAt === 'string'
    && SCOPES.has(value.scope) && Array.isArray(value.decisions) && Array.isArray(value.progress)
    && Array.isArray(value.incomplete) && Array.isArray(value.context) && 'revokedAt' in value)
}

export function revokeMemoryRecord(record, at = new Date().toISOString()) {
  if (!isMemoryRecord(record)) throw new TypeError('invalid Memory MVP record')
  return { ...structuredClone(record), revokedAt: at }
}

export { SCOPES }
