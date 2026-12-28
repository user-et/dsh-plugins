const FIELD_LIMIT = 4_000
const ITEM_LIMIT = 32
const SESSION_LIMIT = 256
const SOURCE_LIMIT = 512
const SCOPES = new Set(['global', 'workspace', 'session'])

function boundedText(value, limit = FIELD_LIMIT) {
  return typeof value === 'string' ? value.trim().slice(0, limit) : ''
}

function boundedList(value) {
  if (!Array.isArray(value)) return []
  return value.slice(0, ITEM_LIMIT).map(item => boundedText(item)).filter(Boolean)
}

function validDate(value) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value))
}

export function createMemoryRecord(input, { now = () => new Date().toISOString(), id = () => `memory-${crypto.randomUUID()}` } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new TypeError('memory input must be an object')
  const sessionId = boundedText(input.sessionId, SESSION_LIMIT)
  if (!sessionId) throw new TypeError('sessionId is required')
  const scope = SCOPES.has(input.scope) ? input.scope : 'session'
  const createdAt = now()
  if (!validDate(createdAt)) throw new TypeError('createdAt must be a valid timestamp')
  const sourceInput = input.source
  const source = typeof sourceInput === 'string'
    ? boundedText(sourceInput, SOURCE_LIMIT)
    : sourceInput && typeof sourceInput === 'object' && !Array.isArray(sourceInput)
      ? Object.fromEntries(Object.entries(sourceInput).slice(0, 8).map(([key, value]) => [boundedText(key, 64), boundedText(value, SOURCE_LIMIT)]).filter(([key, value]) => key && value))
      : ''
  if (!source || (typeof source === 'object' && !Object.keys(source).length)) throw new TypeError('source is required')

  return {
    id: boundedText(id(), 128),
    sessionId,
    background: boundedText(input.background),
    decisions: boundedList(input.decisions),
    progress: boundedList(input.progress),
    incomplete: boundedList(input.incomplete),
    context: boundedList(input.context),
    source,
    createdAt,
    scope,
    revokedAt: null,
  }
}

export function isMemoryRecord(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const keys = ['id', 'sessionId', 'background', 'decisions', 'progress', 'incomplete', 'context', 'source', 'createdAt', 'scope', 'revokedAt']
  if (Object.keys(value).length !== keys.length || keys.some(key => !Object.hasOwn(value, key))) return false
  const validList = list => Array.isArray(list) && list.length <= ITEM_LIMIT && list.every(item => typeof item === 'string' && item.length <= FIELD_LIMIT)
  const validSource = typeof value.source === 'string'
    ? value.source.length > 0 && value.source.length <= SOURCE_LIMIT
    : value.source && typeof value.source === 'object' && !Array.isArray(value.source)
      && Object.keys(value.source).length > 0 && Object.keys(value.source).length <= 8
      && Object.entries(value.source).every(([key, item]) => key.length > 0 && key.length <= 64 && typeof item === 'string' && item.length > 0 && item.length <= SOURCE_LIMIT)
  return typeof value.id === 'string' && value.id.length > 0 && value.id.length <= 128
    && typeof value.sessionId === 'string' && value.sessionId.length > 0 && value.sessionId.length <= SESSION_LIMIT
    && typeof value.background === 'string' && value.background.length <= FIELD_LIMIT
    && validList(value.decisions) && validList(value.progress) && validList(value.incomplete) && validList(value.context)
    && validSource && validDate(value.createdAt) && SCOPES.has(value.scope)
    && (value.revokedAt === null || validDate(value.revokedAt))
}

export function revokeMemoryRecord(record, at = new Date().toISOString()) {
  if (!isMemoryRecord(record)) throw new TypeError('invalid memory record')
  if (!validDate(at)) throw new TypeError('revokedAt must be a valid timestamp')
  return { ...record, revokedAt: at }
}
