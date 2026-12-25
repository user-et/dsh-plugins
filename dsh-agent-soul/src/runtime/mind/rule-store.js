/**
 * Profile-local rule memory.
 *
 * A rule is created as a candidate, reviewed by a human, and only then enabled.
 * Automatic corrections and tool failures are evidence only; they never
 * create candidates. Evidence and occurrence counts preserve their history.
 * Encoding a rule links it to an external
 * hard check and removes it from retrieval and prompt injection.
 */

import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  CHECK_COMMAND_MAX,
  EVIDENCE_TEXT_MAX,
  INSTRUCTION_MAX,
  KEYWORD_MAX,
  MAX_KEYWORDS,
  MAX_PATHS,
  PATH_MAX,
  RULE_MODES,
  RULE_SEVERITIES,
  RULE_SOURCES,
  RULE_STATUSES,
  TITLE_MAX,
  needsEscalation,
  normalizeKey,
  rankRules,
} from './rule-model.js'

export const STATE_VERSION = 3

const EVIDENCE_KINDS = ['manual', 'proposal', 'user-correction', 'tool-failure']
const MAX_REF = 1_000

export class RuleMemoryStoreError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'RuleMemoryStoreError'
    this.code = code
  }
}

function isPlainRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

function validTimestamp(value) {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value))
}

function requireString(value, name, max, { allowEmpty = false } = {}) {
  if (typeof value !== 'string') throw new RuleMemoryStoreError('invalid-input', `${name} must be a string`)
  const trimmed = value.trim()
  if (!allowEmpty && trimmed.length === 0) {
    throw new RuleMemoryStoreError('invalid-input', `${name} must not be empty`)
  }
  if (trimmed.length > max) {
    throw new RuleMemoryStoreError('invalid-input', `${name} must be at most ${max} characters`)
  }
  return trimmed
}

function validateOneOf(value, name, allowed, fallback) {
  if (value === undefined) return fallback
  if (!allowed.includes(value)) {
    throw new RuleMemoryStoreError('invalid-input', `${name} must be one of: ${allowed.join(', ')}`)
  }
  return value
}

function validateList(value, name, { maxCount, maxLength, fallback = [] }) {
  if (value === undefined) return [...fallback]
  if (!Array.isArray(value)) {
    throw new RuleMemoryStoreError('invalid-input', `${name} must be an array of strings`)
  }
  const result = []
  const seen = new Set()
  for (const item of value) {
    if (typeof item !== 'string') {
      throw new RuleMemoryStoreError('invalid-input', `${name} must be an array of strings`)
    }
    const trimmed = item.trim()
    if (trimmed.length === 0) continue
    if (trimmed.length > maxLength) {
      throw new RuleMemoryStoreError('invalid-input', `${name} entries must be at most ${maxLength} characters`)
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed)
      result.push(trimmed)
    }
  }
  if (result.length > maxCount) {
    throw new RuleMemoryStoreError('invalid-input', `${name} can contain at most ${maxCount} entries`)
  }
  return result
}

function mergeBoundedLists(left, right, maxCount) {
  const result = []
  const seen = new Set()
  for (const item of [...left, ...right]) {
    if (seen.has(item)) continue
    seen.add(item)
    result.push(item)
  }
  return result.slice(0, maxCount)
}

function clip(text, max) {
  const value = String(text)
  return value.length <= max ? value : `${value.slice(0, Math.max(0, max - 1))}…`
}

function snippet(text, max) {
  return clip(String(text).replace(/\s+/g, ' ').trim(), max)
}

function clone(value) {
  return JSON.parse(JSON.stringify(value))
}

function persistedState(data) {
  return {
    version: STATE_VERSION,
    rules: data.rules,
    concepts: data.concepts,
    relations: data.relations,
    evidence: data.evidence,
  }
}

function validateEvidenceSource(value, index) {
  if (!isPlainRecord(value) || !validTimestamp(value.at)) throw new Error(`evidence source ${index} is invalid`)
  const source = { at: value.at }
  for (const field of ['sessionId', 'cwd', 'tool', 'deleted', 'missing']) {
    if (value[field] === undefined) continue
    if (field === 'deleted' || field === 'missing') {
      if (value[field] !== true) throw new Error(`evidence source ${index}.${field} must be true when present`)
      source[field] = true
    } else {
      if (typeof value[field] !== 'string' || value[field].length > 1_000) throw new Error(`evidence source ${index}.${field} is invalid`)
      source[field] = value[field]
    }
  }
  return source
}

function validateEvidenceGroup(value, index) {
  if (!isPlainRecord(value) || !EVIDENCE_KINDS.includes(value.kind)) throw new Error(`evidence[${index}] kind is invalid`)
  if (!['global', 'workspace'].includes(value.scope) || (value.scope === 'workspace' && typeof value.workspaceId !== 'string')) throw new Error(`evidence[${index}] scope is invalid`)
  if (value.scope === 'global' && value.workspaceId !== undefined) throw new Error(`evidence[${index}] global scope cannot have workspaceId`)
  if (typeof value.text !== 'string' || value.text.trim().length === 0 || value.text.length > EVIDENCE_TEXT_MAX) throw new Error(`evidence[${index}].text is invalid`)
  if (!Array.isArray(value.sources) || value.sources.length === 0) throw new Error(`evidence[${index}].sources must not be empty`)
  const sources = value.sources.map(validateEvidenceSource)
  if (!validTimestamp(value.firstSeenAt) || !validTimestamp(value.lastSeenAt)) throw new Error(`evidence[${index}] timestamps are invalid`)
  return {
    id: requireStoredString(value.id, `evidence[${index}].id`, 200),
    kind: value.kind,
    scope: value.scope,
    ...(value.scope === 'workspace' ? { workspaceId: value.workspaceId } : {}),
    text: value.text,
    ...(value.textMissing === true ? { textMissing: true } : {}),
    occurrences: Number.isSafeInteger(value.occurrences) && value.occurrences >= sources.length ? value.occurrences : (() => { throw new Error(`evidence[${index}].occurrences is invalid`) })(),
    sources,
    firstSeenAt: value.firstSeenAt,
    lastSeenAt: value.lastSeenAt,
  }
}

function validateEvidenceEntry(value, index) {
  if (!isPlainRecord(value)) {
    throw new Error(`evidence[${index}] must be an object`)
  }
  if (!EVIDENCE_KINDS.includes(value.kind)) {
    throw new Error(`evidence[${index}].kind must be one of: ${EVIDENCE_KINDS.join(', ')}`)
  }
  if (typeof value.text !== 'string' || value.text.trim().length === 0 || value.text.length > EVIDENCE_TEXT_MAX) {
    throw new Error(`evidence[${index}].text must be a non-empty string up to ${EVIDENCE_TEXT_MAX} characters`)
  }
  if (!validTimestamp(value.at)) {
    throw new Error(`evidence[${index}].at must be an ISO timestamp`)
  }
  const evidence = { kind: value.kind, text: value.text, at: value.at }
  for (const field of ['sessionId', 'cwd', 'tool']) {
    if (value[field] === undefined) continue
    if (typeof value[field] !== 'string' || value[field].length > 1_000) {
      throw new Error(`evidence[${index}].${field} must be a string up to 1000 characters`)
    }
    evidence[field] = value[field]
  }
  return evidence
}

function validateStoredRule(value, index) {
  if (!isPlainRecord(value)) throw new Error(`rules[${index}] must be an object`)
  const id = requireStoredString(value.id, `rules[${index}].id`, 200)
  const title = requireStoredString(value.title, `rules[${index}].title`, TITLE_MAX)
  const instruction = requireStoredString(value.instruction, `rules[${index}].instruction`, INSTRUCTION_MAX)
  if (!RULE_STATUSES.includes(value.status)) {
    throw new Error(`rules[${index}].status is invalid`)
  }
  if (!RULE_MODES.includes(value.mode)) throw new Error(`rules[${index}].mode is invalid`)
  if (!RULE_SEVERITIES.includes(value.severity)) throw new Error(`rules[${index}].severity is invalid`)
  if (!RULE_SOURCES.includes(value.source)) throw new Error(`rules[${index}].source is invalid`)
  if (!Array.isArray(value.evidence)) throw new Error(`rules[${index}].evidence must be an array`)
  if (typeof value.checkCommand !== 'string' || value.checkCommand.length > CHECK_COMMAND_MAX) {
    throw new Error(`rules[${index}].checkCommand must be a string up to ${CHECK_COMMAND_MAX} characters`)
  }
  if (!Number.isInteger(value.occurrences) || value.occurrences < 1) {
    throw new Error(`rules[${index}].occurrences must be a positive integer`)
  }
  for (const field of ['firstSeenAt', 'lastSeenAt', 'createdAt', 'updatedAt']) {
    if (!validTimestamp(value[field])) throw new Error(`rules[${index}].${field} must be an ISO timestamp`)
  }
  if (value.lastHitAt !== null && !validTimestamp(value.lastHitAt)) {
    throw new Error(`rules[${index}].lastHitAt must be an ISO timestamp or null`)
  }
  if (!Number.isInteger(value.hits) || value.hits < 0) {
    throw new Error(`rules[${index}].hits must be a non-negative integer`)
  }
  if (!isPlainRecord(value.feedback)
    || !Number.isInteger(value.feedback.applicable) || value.feedback.applicable < 0
    || !Number.isInteger(value.feedback.notApplicable) || value.feedback.notApplicable < 0) {
    throw new Error(`rules[${index}].feedback must contain non-negative integer counts`)
  }
  let encoded = null
  if (value.encoded !== null) {
    if (!isPlainRecord(value.encoded)
      || typeof value.encoded.ref !== 'string' || value.encoded.ref.trim().length === 0
      || typeof value.encoded.at !== 'string' || !validTimestamp(value.encoded.at)) {
      throw new Error(`rules[${index}].encoded must be null or { ref, at }`)
    }
    encoded = { ref: value.encoded.ref, at: value.encoded.at }
  }
  let keywords
  let paths
  const evidenceGroupIds = validateList(value.evidenceGroupIds, `rules[${index}].evidenceGroupIds`, { maxCount: 100, maxLength: 200 })
  const missingEvidenceGroupIds = validateList(value.missingEvidenceGroupIds, `rules[${index}].missingEvidenceGroupIds`, { maxCount: 100, maxLength: 200 })
  if (missingEvidenceGroupIds.some(id => !evidenceGroupIds.includes(id))) throw new Error(`rules[${index}].missingEvidenceGroupIds must be linked evidence IDs`)
  try {
    keywords = validateList(value.keywords, 'keywords', { maxCount: MAX_KEYWORDS, maxLength: KEYWORD_MAX })
    paths = validateList(value.paths, 'paths', { maxCount: MAX_PATHS, maxLength: PATH_MAX })
  } catch (error) {
    throw new Error(`rules[${index}]: ${errorMessage(error)}`)
  }
  return {
    id,
    title,
    instruction,
    status: value.status,
    mode: value.mode,
    severity: value.severity,
    keywords,
    paths,
    evidence: value.evidence.map(validateEvidenceEntry),
    evidenceGroupIds,
    missingEvidenceGroupIds,
    checkCommand: value.checkCommand,
    encoded,
    occurrences: value.occurrences,
    firstSeenAt: value.firstSeenAt,
    lastSeenAt: value.lastSeenAt,
    hits: value.hits,
    lastHitAt: value.lastHitAt,
    feedback: {
      applicable: value.feedback.applicable,
      notApplicable: value.feedback.notApplicable,
    },
    source: value.source,
    dedupeKey: requireStoredString(value.dedupeKey, `rules[${index}].dedupeKey`, 4_000),
    createdAt: value.createdAt,
    updatedAt: value.updatedAt,
  }
}

function requireStoredString(value, name, max) {
  if (typeof value !== 'string' || value.length === 0 || value.length > max) {
    throw new Error(`${name} must be a non-empty string up to ${max} characters`)
  }
  return value
}

function validateState(value) {
  if (!isPlainRecord(value)) throw new Error('state must be an object')
  if (value.version !== 1 && value.version !== 2 && value.version !== STATE_VERSION) {
    throw new Error(`unsupported state version ${String(value.version)}`)
  }
  if (!Array.isArray(value.rules)) throw new Error('rules must be an array')
  if (value.version === 1) return { rules: value.rules.map(validateStoredRule), concepts: [], relations: [], evidence: [] }
  const storedConcepts = value.concepts === undefined ? [] : value.concepts
  const storedRelations = value.relations === undefined ? [] : value.relations
  if (!Array.isArray(storedConcepts) || !Array.isArray(storedRelations)) throw new Error('concepts and relations must be arrays')
  const concepts = storedConcepts.map((concept, index) => {
    if (!isPlainRecord(concept) || !['candidate', 'active', 'archived'].includes(concept.status)) throw new Error(`concepts[${index}] is invalid`)
    const aliases = validateList(concept.aliases, `concepts[${index}].aliases`, { maxCount: 30, maxLength: 200 })
    for (const field of ['id', 'label']) requireStoredString(concept[field], `concepts[${index}].${field}`, 200)
    if (typeof concept.description !== 'string' || concept.description.length > 2_000 || !validTimestamp(concept.createdAt) || !validTimestamp(concept.updatedAt)) throw new Error(`concepts[${index}] metadata is invalid`)
    return { id: concept.id, label: concept.label, aliases, description: concept.description, status: concept.status, createdAt: concept.createdAt, updatedAt: concept.updatedAt }
  })
  const conceptIds = new Set(concepts.map(concept => concept.id))
  if (conceptIds.size !== concepts.length) throw new Error('concept ids must be unique')
  const relations = storedRelations.map((relation, index) => {
    if (!isPlainRecord(relation) || !['candidate', 'active', 'archived'].includes(relation.status)) throw new Error(`relations[${index}] is invalid`)
    for (const field of ['id', 'from', 'to', 'type']) requireStoredString(relation[field], `relations[${index}].${field}`, 200)
    if (relation.from === relation.to || !conceptIds.has(relation.from) || !conceptIds.has(relation.to) || !validTimestamp(relation.createdAt)) throw new Error(`relations[${index}] endpoints or timestamp are invalid`)
    return { id: relation.id, from: relation.from, to: relation.to, type: relation.type, status: relation.status, createdAt: relation.createdAt }
  })
  if (new Set(relations.map(relation => relation.id)).size !== relations.length) throw new Error('relation ids must be unique')
  const evidence = value.evidence === undefined ? [] : value.evidence
  if (!Array.isArray(evidence)) throw new Error('evidence must be an array')
  const groups = evidence.map(validateEvidenceGroup)
  if (new Set(groups.map(group => group.id)).size !== groups.length) throw new Error('evidence ids must be unique')
  return { rules: value.rules.map(validateStoredRule), concepts, relations, evidence: groups }
}

function emptyData() {
  return { rules: [], concepts: [], relations: [], evidence: [] }
}

function normalizeConcept(value) {
  return String(value ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

function conceptConflicts(concepts, relations) {
  const conflicts = []
  const terms = new Map()
  for (const concept of concepts.filter(item => item.status !== 'archived')) {
    for (const term of [concept.label, ...concept.aliases]) {
      const key = normalizeConcept(term)
      const ids = terms.get(key) ?? []
      ids.push(concept.id)
      terms.set(key, ids)
    }
  }
  for (const [term, ids] of terms) {
    const unique = [...new Set(ids)]
    if (term && unique.length > 1) conflicts.push({ type: 'duplicate-term', term, ids: unique })
  }
  const active = relations.filter(item => item.status === 'active' && item.type === 'is-a')
  let graph = new Map()
  for (const relation of active) {
    const edges = graph.get(relation.from) ?? []
    edges.push(relation.to)
    graph.set(relation.from, edges)
  }
  const reaches = (start, target, seen = new Set()) => {
    if (start === target) return true
    if (seen.has(start)) return false
    seen.add(start)
    return (graph.get(start) ?? []).some(next => reaches(next, target, seen))
  }
  for (const relation of relations.filter(item => item.status !== 'archived' && item.type === 'is-a')) {
    const graphWithoutCurrent = new Map()
    for (const edge of active.filter(item => item.id !== relation.id)) {
      const edges = graphWithoutCurrent.get(edge.from) ?? []
      edges.push(edge.to)
      graphWithoutCurrent.set(edge.from, edges)
    }
    const previousGraph = graph
    graph = graphWithoutCurrent
    const closesCycle = reaches(relation.to, relation.from)
    graph = previousGraph
    if (closesCycle) conflicts.push({ type: 'relation-cycle', ids: [relation.id] })
  }
  return conflicts
}

function publicRule(rule) {
  return { ...clone(rule), needsEscalation: needsEscalation(rule) }
}

function manualKey(instruction) {
  return `manual:${normalizeKey(instruction)}`
}

function correctionKey(text) {
  return `auto:correction:${normalizeKey(text)}`
}

function toolFailureKey(tool, error) {
  return `auto:tool:${normalizeKey(tool)}:${normalizeKey(error).slice(0, 300)}`
}

export class RuleMemoryStore {
  /**
   * @param {{ storageDir?: string, legacyStorageDir?: string, now?: () => Date, idFactory?: () => string, initialData?: object, persist?: (nextData: object) => void | Promise<void> }} options
   */
  constructor({ storageDir, legacyStorageDir, now = () => new Date(), idFactory = () => `rm-${randomUUID().slice(0, 12)}`, initialData, persist } = {}) {
    this.storageDir = typeof storageDir === 'string' && storageDir.length > 0 ? storageDir : undefined
    this.statePath = this.storageDir === undefined ? undefined : join(this.storageDir, 'rules.json')
    this.legacyStatePath = typeof legacyStorageDir === 'string' && legacyStorageDir.length > 0
      ? join(legacyStorageDir, 'rules.json')
      : undefined
    this.now = now
    this.idFactory = idFactory
    this.persist = typeof persist === 'function' ? persist : undefined
    this.writeQueue = Promise.resolve()
    this.error = null
    this.writable = true
    this.data = emptyData()
    if (initialData !== undefined) {
      try {
        this.data = validateState(initialData)
      } catch (error) {
        this.data = emptyData()
        this.writable = false
        this.error = `invalid initial rule memory state: ${errorMessage(error)}`
      }
    } else {
      this.load()
    }
    if (this.persist !== undefined) {
      for (const name of [
        'proposeConcept', 'setConceptStatus', 'mergeConcepts', 'proposeRelation', 'setRelationStatus',
        'propose', 'captureUserCorrection', 'captureToolFailure', 'deleteEvidence', 'upsert', 'search', 'feedback',
        'setStatus', 'updateRule', 'markEncoded', 'clearEncoded', 'deleteRule',
      ]) {
        const method = this[name].bind(this)
        this[name] = (...args) => this.transact(() => method(...args))
      }
    }
  }

  finish(result, operation) {
    return operation === undefined ? result : operation.then(() => result)
  }

  proposeConcept(input = {}) {
    this.assertWritable()
    const label = requireString(input.label, 'label', 200)
    const aliases = validateList(input.aliases, 'aliases', { maxCount: 30, maxLength: 200 })
    const description = input.description === undefined ? '' : requireString(input.description, 'description', 2_000, { allowEmpty: true })
    const concept = { id: this.nextId('rc-'), label, aliases, description, status: 'candidate', createdAt: this.nowIso(), updatedAt: this.nowIso() }
    const operation = this.commit(data => ({ ...data, concepts: [...data.concepts, concept] }))
    return this.finish({ concept: clone(concept), conflicts: conceptConflicts([...this.data.concepts], this.data.relations) }, operation)
  }

  setConceptStatus(id, status) {
    this.assertWritable()
    if (!['candidate', 'active', 'archived'].includes(status)) throw new RuleMemoryStoreError('invalid-input', 'invalid concept status')
    const concept = this.data.concepts.find(item => item.id === id)
    if (!concept) throw new RuleMemoryStoreError('unknown-concept', `no concept with id ${String(id)}`)
    const updated = { ...concept, status, updatedAt: this.nowIso() }
    const operation = this.commit(data => ({ ...data, concepts: data.concepts.map(item => item.id === id ? updated : item) }))
    return this.finish(clone(updated), operation)
  }

  mergeConcepts(sourceId, targetId) {
    this.assertWritable()
    if (sourceId === targetId) throw new RuleMemoryStoreError('invalid-input', 'source and target concepts must differ')
    const source = this.data.concepts.find(item => item.id === sourceId)
    const target = this.data.concepts.find(item => item.id === targetId)
    if (!source || !target) throw new RuleMemoryStoreError('unknown-concept', 'source or target concept does not exist')
    const merged = { ...target, aliases: mergeBoundedLists(target.aliases, [source.label, ...source.aliases], 30), updatedAt: this.nowIso() }
    const relations = this.data.relations.map(item => ({ ...item, from: item.from === sourceId ? targetId : item.from, to: item.to === sourceId ? targetId : item.to })).filter(item => item.from !== item.to)
    const operation = this.commit({ ...this.data, concepts: this.data.concepts.filter(item => item.id !== sourceId).map(item => item.id === targetId ? merged : item), relations })
    return this.finish(clone(merged), operation)
  }

  proposeRelation(input = {}) {
    this.assertWritable()
    const from = requireString(input.from, 'from', 200)
    const to = requireString(input.to, 'to', 200)
    const type = requireString(input.type, 'type', 80)
    if (from === to || !this.data.concepts.some(item => item.id === from) || !this.data.concepts.some(item => item.id === to)) throw new RuleMemoryStoreError('invalid-input', 'relation endpoints must be two existing concepts')
    const relation = { id: this.nextId('rr-'), from, to, type, status: 'candidate', createdAt: this.nowIso() }
    const operation = this.commit(data => ({ ...data, relations: [...data.relations, relation] }))
    return this.finish({ relation: clone(relation), conflicts: conceptConflicts(this.data.concepts, this.data.relations) }, operation)
  }

  setRelationStatus(id, status) {
    this.assertWritable()
    if (!['candidate', 'active', 'archived'].includes(status)) throw new RuleMemoryStoreError('invalid-input', 'invalid relation status')
    const relation = this.data.relations.find(item => item.id === id)
    if (!relation) throw new RuleMemoryStoreError('unknown-relation', `no relation with id ${String(id)}`)
    const updated = { ...relation, status }
    const operation = this.commit(data => ({ ...data, relations: data.relations.map(item => item.id === id ? updated : item) }))
    return this.finish(clone(updated), operation)
  }

  /** Load persisted rules. A damaged file is reported and left untouched. */
  load() {
    if (this.statePath === undefined) {
      this.data = emptyData()
      return
    }
    let raw
    let migrating = false
    try {
      raw = readFileSync(this.statePath, 'utf8')
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        this.data = emptyData()
        this.writable = false
        this.error = `invalid rule memory state: ${errorMessage(error)}`
        return
      }
      if (this.legacyStatePath !== undefined && this.legacyStatePath !== this.statePath) {
        try {
          raw = readFileSync(this.legacyStatePath, 'utf8')
          migrating = true
        } catch (legacyError) {
          if (legacyError?.code !== 'ENOENT') {
            this.data = emptyData()
            this.writable = false
            this.error = `invalid legacy rule memory state: ${errorMessage(legacyError)}`
            return
          }
        }
      }
      if (raw === undefined) {
        this.data = emptyData()
        this.writable = true
        try {
          this.save()
          this.error = null
        } catch (saveError) {
          this.writable = false
          this.error = `unable to save initial rule state: ${errorMessage(saveError)}`
        }
        return
      }
    }
    try {
      this.data = validateState(JSON.parse(raw))
    } catch (error) {
      this.data = emptyData()
      this.writable = false
      this.error = `${migrating ? 'invalid legacy rule memory state' : 'invalid rule memory state'}: ${errorMessage(error)}`
      return
    }
    this.error = null
    this.writable = true
    if (migrating) {
      try {
        this.save()
      } catch (error) {
        this.writable = false
        this.error = `unable to migrate rule memory state: ${errorMessage(error)}`
      }
    }
  }

  assertWritable() {
    if (!this.writable) {
      throw new RuleMemoryStoreError('invalid-state', this.error ?? 'rule memory state is invalid')
    }
  }

  /** Atomically replace the state file. Missing storage is memory-only. */
  save() {
    if (this.statePath === undefined) return
    mkdirSync(this.storageDir, { recursive: true })
    const body = `${JSON.stringify(persistedState(this.data), null, 2)}\n`
    const temp = `${this.statePath}.${process.pid}.${randomUUID()}.tmp`
    try {
      writeFileSync(temp, body, { encoding: 'utf8', mode: 0o600 })
      renameSync(temp, this.statePath)
    } catch (error) {
      try { rmSync(temp, { force: true }) } catch {}
      throw error
    }
  }

  /** Commit a candidate snapshot; roll back when persistence fails. */
  commit(next) {
    this.assertWritable()
    if (this.persist === undefined) {
      const previous = this.data
      this.data = typeof next === 'function' ? next(previous) : next
      try {
        this.save()
        this.error = null
      } catch (error) {
        this.data = previous
        this.error = `unable to save rule memory state: ${errorMessage(error)}`
        throw error
      }
      return undefined
    }
    const committed = typeof next === 'function' ? next(this.data) : next
    this.data = committed
    return undefined
  }

  transact(operation) {
    if (this.persist === undefined || this.transactionActive) return operation()
    const pending = this.writeQueue.then(async () => {
      const previous = this.data
      this.transactionActive = true
      let result
      try {
        result = operation()
      } catch (error) {
        this.transactionActive = false
        this.data = previous
        throw error
      }
      const next = this.data
      this.transactionActive = false
      this.data = previous
      try {
        await this.persist(clone(persistedState(next)))
        this.data = next
        this.error = null
        return result
      } catch (error) {
        this.error = `unable to persist rule memory state: ${errorMessage(error)}`
        throw error
      }
    })
    this.writeQueue = pending.then(() => {}, () => {})
    return pending
  }

  nowIso() {
    return this.now().toISOString()
  }

  findRule(id) {
    const rule = this.data.rules.find(entry => entry.id === id)
    if (rule === undefined) {
      throw new RuleMemoryStoreError('unknown-rule', `no rule with id ${String(id)}`)
    }
    return rule
  }

  nextId(prefix = '') {
    const existing = new Set([
      ...this.data.rules.map(item => item.id),
      ...this.data.concepts.map(item => item.id),
      ...this.data.relations.map(item => item.id),
      ...this.data.evidence.map(item => item.id),
    ])
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const rawId = String(this.idFactory())
      const id = prefix === '' ? rawId : rawId.replace(/^rm-/, prefix)
      if (!existing.has(id)) return id
    }
    throw new RuleMemoryStoreError('id-generation-failed', 'unable to generate a unique rule id')
  }

  /**
   * Create a manual candidate, or merge evidence into the matching non-archived
   * rule. Manual proposals never activate themselves.
   */
  propose(input) {
    this.assertWritable()
    if (!isPlainRecord(input)) {
      throw new RuleMemoryStoreError('invalid-input', 'proposal must be an object')
    }
    const title = requireString(input.title, 'title', TITLE_MAX)
    const instruction = requireString(input.instruction, 'instruction', INSTRUCTION_MAX)
    const evidenceText = requireString(input.evidence, 'evidence', EVIDENCE_TEXT_MAX)
    const keywords = validateList(input.keywords, 'keywords', { maxCount: MAX_KEYWORDS, maxLength: KEYWORD_MAX })
    const paths = validateList(input.paths, 'paths', { maxCount: MAX_PATHS, maxLength: PATH_MAX })
    const severity = validateOneOf(input.severity, 'severity', RULE_SEVERITIES, 'normal')
    const mode = validateOneOf(input.mode, 'mode', RULE_MODES, 'advisory')
    const checkCommand = input.checkCommand === undefined
      ? ''
      : requireString(input.checkCommand, 'checkCommand', CHECK_COMMAND_MAX, { allowEmpty: true })
    const evidenceGroupIds = validateList(input.evidenceGroupIds, 'evidenceGroupIds', { maxCount: 100, maxLength: 200 })
    if (evidenceGroupIds.some(id => !this.data.evidence.some(group => group.id === id))) {
      throw new RuleMemoryStoreError('unknown-evidence', 'evidenceGroupIds must reference existing evidence groups')
    }
    const evidence = {
      kind: 'manual',
      text: evidenceText,
      at: this.nowIso(),
    }
    if (typeof input.sessionId === 'string' && input.sessionId.length > 0) {
      evidence.sessionId = input.sessionId
    }
    if (typeof input.cwd === 'string' && input.cwd.length > 0) {
      evidence.cwd = input.cwd
    }
    return this.upsert({
      title,
      instruction,
      keywords,
      paths,
      severity,
      mode,
      checkCommand,
      source: 'manual',
      evidenceGroupIds,
      dedupeKey: manualKey(instruction),
      evidence,
    })
  }

  captureEvidence({ kind, text, scope = 'global', workspaceId, sessionId, cwd, tool } = {}) {
    this.assertWritable()
    const raw = requireString(text, 'text', EVIDENCE_TEXT_MAX)
    if (!EVIDENCE_KINDS.includes(kind)) throw new RuleMemoryStoreError('invalid-input', 'kind is invalid')
    if (!['global', 'workspace'].includes(scope)) throw new RuleMemoryStoreError('invalid-input', 'scope must be global or workspace')
    if (scope === 'workspace' && (typeof workspaceId !== 'string' || workspaceId.length === 0 || workspaceId.length > 128)) {
      throw new RuleMemoryStoreError('invalid-input', 'workspace scope requires a workspaceId')
    }
    const now = this.nowIso()
    const source = { at: now }
    for (const [key, value] of Object.entries({ sessionId, cwd, tool })) {
      if (typeof value === 'string' && value.length > 0) source[key] = clip(value, 1_000)
    }
    const existing = this.data.evidence.find(group => group.kind === kind && group.scope === scope
      && group.workspaceId === workspaceId && group.text === raw)
    const group = existing
      ? { ...existing, sources: [...existing.sources, source], occurrences: existing.occurrences + 1, lastSeenAt: now }
      : { id: this.nextId('ev-'), kind, scope, ...(scope === 'workspace' ? { workspaceId } : {}), text: raw,
          occurrences: 1, sources: [source], firstSeenAt: now, lastSeenAt: now }
    const operation = this.commit({ ...this.data, evidence: existing
      ? this.data.evidence.map(item => item.id === existing.id ? group : item)
      : [...this.data.evidence, group] })
    return this.finish(clone(group), operation)
  }

  /** Capture a correction as typed evidence, not as a rule candidate. */
  captureUserCorrection({ text, sessionId, cwd, scope = 'global', workspaceId } = {}) {
    return this.captureEvidence({ kind: 'user-correction', text, sessionId, cwd, scope, workspaceId })
  }

  /** Capture a tool failure as typed evidence, not as a rule candidate. */
  captureToolFailure({ tool, error, sessionId, cwd, scope = 'global', workspaceId } = {}) {
    const rawTool = typeof tool === 'string' && tool.trim().length > 0 ? tool.trim() : 'unknown'
    const rawError = typeof error === 'string' && error.trim().length > 0 ? error.trim() : '未知错误'
    const clippedTool = clip(rawTool, 80)
    const clippedError = clip(rawError, EVIDENCE_TEXT_MAX)
    return this.captureEvidence({
      kind: 'tool-failure', text: clip(`${clippedTool}: ${clippedError}`, EVIDENCE_TEXT_MAX),
      tool: clippedTool, sessionId, cwd, scope, workspaceId,
    })
  }

  deleteEvidence(id) {
    this.assertWritable()
    const group = this.data.evidence.find(item => item.id === id)
    if (!group) throw new RuleMemoryStoreError('unknown-evidence', `no evidence with id ${String(id)}`)
    const operation = this.commit({
      ...this.data,
      evidence: this.data.evidence.filter(item => item.id !== id),
      rules: this.data.rules.map(rule => rule.evidenceGroupIds?.includes(id)
        ? { ...rule, missingEvidenceGroupIds: [...new Set([...(rule.missingEvidenceGroupIds || []), id])], updatedAt: this.nowIso() }
        : rule),
    })
    return this.finish(undefined, operation)
  }

  upsert(draft) {
    const now = this.nowIso()
    const existing = this.data.rules.find(rule => (
      rule.dedupeKey === draft.dedupeKey && rule.status !== 'archived'
    ))
    if (existing === undefined) {
      const rule = {
        id: this.nextId(),
        title: draft.title,
        instruction: draft.instruction,
        status: 'candidate',
        mode: draft.mode,
        severity: draft.severity,
        keywords: draft.keywords,
        paths: draft.paths,
        evidence: [draft.evidence],
        evidenceGroupIds: draft.evidenceGroupIds ?? [],
        missingEvidenceGroupIds: [],
        checkCommand: draft.checkCommand,
        encoded: null,
        occurrences: 1,
        firstSeenAt: now,
        lastSeenAt: now,
        hits: 0,
        lastHitAt: null,
        feedback: { applicable: 0, notApplicable: 0 },
        source: draft.source,
        dedupeKey: draft.dedupeKey,
        createdAt: now,
        updatedAt: now,
      }
      const operation = this.commit(data => ({ ...data, rules: [...data.rules, rule] }))
      return this.finish({ rule: publicRule(rule), created: true }, operation)
    }

    const merged = {
      ...existing,
      keywords: mergeBoundedLists(existing.keywords, draft.keywords, MAX_KEYWORDS),
      paths: mergeBoundedLists(existing.paths, draft.paths, MAX_PATHS),
      severity: existing.severity === 'high' || draft.severity === 'high' ? 'high' : 'normal',
      checkCommand: existing.checkCommand.length > 0 ? existing.checkCommand : draft.checkCommand,
      evidence: [...existing.evidence, draft.evidence],
      evidenceGroupIds: mergeBoundedLists(existing.evidenceGroupIds || [], draft.evidenceGroupIds || [], 100),
      occurrences: existing.occurrences + 1,
      lastSeenAt: now,
      updatedAt: now,
    }
    const operation = this.commit({
      ...this.data,
      rules: this.data.rules.map(rule => rule.id === existing.id ? merged : rule),
    })
    return this.finish({ rule: publicRule(merged), created: false }, operation)
  }

  /** Match active, non-encoded rules and count the retrieval as a hit. */
  search({ query = '', paths = [], limit = 8 } = {}) {
    this.assertWritable()
    if (typeof query !== 'string') {
      throw new RuleMemoryStoreError('invalid-input', 'query must be a string')
    }
    if (!Array.isArray(paths) || paths.some(path => typeof path !== 'string')) {
      throw new RuleMemoryStoreError('invalid-input', 'paths must be an array of strings')
    }
    if (!Number.isInteger(limit) || limit < 0 || limit > 8) {
      throw new RuleMemoryStoreError('invalid-input', 'limit must be an integer from 0 to 8')
    }
    const eligible = this.data.rules.filter(rule => rule.status === 'active' && rule.encoded === null)
    const nowMs = this.now().getTime()
    const matches = rankRules(eligible, { query, paths, limit, now: nowMs })
    if (matches.length === 0) return []

    const at = new Date(nowMs).toISOString()
    const matchedIds = new Set(matches.map(entry => entry.rule.id))
    const next = {
      ...this.data,
      rules: this.data.rules.map(rule => (
        matchedIds.has(rule.id) ? { ...rule, hits: rule.hits + 1, lastHitAt: at } : rule
      )),
    }
    const operation = this.commit(next)
    const result = matches.map(entry => ({ ...publicRule(next.rules.find(rule => rule.id === entry.rule.id)), score: entry.score }))
    return this.finish(result, operation)
  }

  /** Active general rules for prompt injection, bounded and ranked. */
  generalRules(limit = 12) {
    if (!this.writable) return []
    const safeLimit = Number.isInteger(limit) && limit >= 0 ? limit : 12
    const eligible = this.data.rules.filter(rule => rule.status === 'active' && rule.encoded === null)
    return rankRules(eligible, {
      query: '',
      paths: [],
      limit: safeLimit,
      now: this.now().getTime(),
    }).map(entry => ({ ...publicRule(entry.rule), score: entry.score }))
  }

  /** Reorder future matches using an after-use verdict. */
  feedback(id, outcome) {
    this.assertWritable()
    if (outcome !== 'applicable' && outcome !== 'not-applicable') {
      throw new RuleMemoryStoreError('invalid-input', 'outcome must be applicable or not-applicable')
    }
    const rule = this.findRule(id)
    const feedback = {
      ...rule.feedback,
      [outcome === 'applicable' ? 'applicable' : 'notApplicable']:
        rule.feedback[outcome === 'applicable' ? 'applicable' : 'notApplicable'] + 1,
    }
    const updated = { ...rule, feedback, updatedAt: this.nowIso() }
    const operation = this.commit({
      ...this.data,
      rules: this.data.rules.map(entry => entry.id === id ? updated : entry),
    })
    return this.finish(publicRule(updated), operation)
  }

  /** Change lifecycle state. Archived rules can be restored by setting a status. */
  setStatus(id, status) {
    this.assertWritable()
    if (!RULE_STATUSES.includes(status)) {
      throw new RuleMemoryStoreError('invalid-input', `status must be one of: ${RULE_STATUSES.join(', ')}`)
    }
    const rule = this.findRule(id)
    const updated = { ...rule, status, updatedAt: this.nowIso() }
    const operation = this.commit({
      ...this.data,
      rules: this.data.rules.map(entry => entry.id === id ? updated : entry),
    })
    return this.finish(publicRule(updated), operation)
  }

  /** Edit human-reviewable fields. Status and encoding use their own operations. */
  updateRule(id, patch) {
    this.assertWritable()
    if (!isPlainRecord(patch)) {
      throw new RuleMemoryStoreError('invalid-input', 'rule update must be an object')
    }
    const allowed = new Set(['title', 'instruction', 'keywords', 'paths', 'severity', 'mode', 'checkCommand'])
    const keys = Object.keys(patch).filter(key => allowed.has(key))
    if (keys.length === 0) {
      throw new RuleMemoryStoreError('invalid-input', 'rule update has no editable fields')
    }
    const rule = this.findRule(id)
    const updated = { ...rule, updatedAt: this.nowIso() }
    if ('title' in patch) updated.title = requireString(patch.title, 'title', TITLE_MAX)
    if ('instruction' in patch) {
      updated.instruction = requireString(patch.instruction, 'instruction', INSTRUCTION_MAX)
      if (rule.source === 'manual') updated.dedupeKey = manualKey(updated.instruction)
    }
    if ('keywords' in patch) {
      updated.keywords = validateList(patch.keywords, 'keywords', { maxCount: MAX_KEYWORDS, maxLength: KEYWORD_MAX })
    }
    if ('paths' in patch) {
      updated.paths = validateList(patch.paths, 'paths', { maxCount: MAX_PATHS, maxLength: PATH_MAX })
    }
    if ('severity' in patch) updated.severity = validateOneOf(patch.severity, 'severity', RULE_SEVERITIES, 'normal')
    if ('mode' in patch) updated.mode = validateOneOf(patch.mode, 'mode', RULE_MODES, 'advisory')
    if ('checkCommand' in patch) {
      updated.checkCommand = patch.checkCommand === undefined || patch.checkCommand === null
        ? ''
        : requireString(patch.checkCommand, 'checkCommand', CHECK_COMMAND_MAX, { allowEmpty: true })
    }
    const operation = this.commit({
      ...this.data,
      rules: this.data.rules.map(entry => entry.id === id ? updated : entry),
    })
    return this.finish(publicRule(updated), operation)
  }

  /** Link a rule to a hard check and retire it from retrieval and prompting. */
  markEncoded(id, ref) {
    this.assertWritable()
    const reference = requireString(ref, 'ref', MAX_REF)
    const rule = this.findRule(id)
    const updated = {
      ...rule,
      encoded: { ref: reference, at: this.nowIso() },
      updatedAt: this.nowIso(),
    }
    const operation = this.commit({
      ...this.data,
      rules: this.data.rules.map(entry => entry.id === id ? updated : entry),
    })
    return this.finish(publicRule(updated), operation)
  }

  /** Re-enable an encoded rule when its check is removed or no longer chosen. */
  clearEncoded(id) {
    this.assertWritable()
    const rule = this.findRule(id)
    if (rule.encoded === null) return publicRule(rule)
    const updated = { ...rule, encoded: null, updatedAt: this.nowIso() }
    const operation = this.commit({
      ...this.data,
      rules: this.data.rules.map(entry => entry.id === id ? updated : entry),
    })
    return this.finish(publicRule(updated), operation)
  }

  /** Delete a rule only after it has been archived. */
  deleteRule(id) {
    this.assertWritable()
    const rule = this.findRule(id)
    if (rule.status !== 'archived') {
      throw new RuleMemoryStoreError('not-archived', 'archive a rule before deleting it')
    }
    const operation = this.commit({
      ...this.data,
      rules: this.data.rules.filter(entry => entry.id !== id),
    })
    return this.finish(undefined, operation)
  }

  /** Read a bounded, source-linked batch of candidates for model-assisted refinement. */
  refinementContext({ ids, limit = 10 } = {}) {
    if (!Number.isInteger(limit) || limit < 1 || limit > 10) {
      throw new RuleMemoryStoreError('invalid-input', 'limit must be an integer from 1 to 10')
    }
    if (ids !== undefined && (!Array.isArray(ids) || ids.length > 10 || ids.some(id => typeof id !== 'string'))) {
      throw new RuleMemoryStoreError('invalid-input', 'ids must be an array of at most 10 strings')
    }
    const requested = ids === undefined ? null : new Set(ids)
    const candidates = this.data.rules
      .filter(rule => rule.status === 'candidate' && (requested === null || requested.has(rule.id)))
      .slice(0, limit)
      .map(rule => ({
        id: rule.id,
        title: rule.title,
        instruction: rule.instruction,
        keywords: rule.keywords,
        paths: rule.paths,
        occurrences: rule.occurrences,
        evidence: rule.evidence.slice(-5),
        evidenceGroupIds: [...(rule.evidenceGroupIds || [])],
        missingEvidenceGroupIds: [...(rule.missingEvidenceGroupIds || [])],
      }))
    const evidenceGroups = this.data.evidence.slice(0, 20).map(clone)
    const concepts = this.data.concepts.filter(item => item.status !== 'archived')
    const relations = this.data.relations.filter(item => item.status !== 'archived')
    return {
      candidates,
      evidenceGroups,
      omittedEvidenceGroups: Math.max(0, this.data.evidence.length - evidenceGroups.length),
      concepts: concepts.slice(0, 50).map(clone),
      relations: relations.slice(0, 50).map(clone),
      omittedEvidence: candidates.reduce((sum, rule) => sum + Math.max(0, rule.occurrences - rule.evidence.length), 0),
      omittedConcepts: Math.max(0, concepts.length - 50),
      omittedRelations: Math.max(0, relations.length - 50),
    }
  }

  /** Serializable snapshot for tools, the HTTP API, and the panel. */
  listState() {
    const rules = this.data.rules.map(publicRule)
    const countStatus = status => rules.filter(rule => rule.status === status).length
    return {
      version: STATE_VERSION,
      persistent: this.persist !== undefined || this.statePath !== undefined,
      rules,
      concepts: clone(this.data.concepts),
      relations: clone(this.data.relations),
      evidence: clone(this.data.evidence),
      conceptConflicts: conceptConflicts(this.data.concepts, this.data.relations),
      stats: {
        candidates: countStatus('candidate'),
        active: rules.filter(rule => rule.status === 'active' && rule.encoded === null).length,
        paused: countStatus('paused'),
        archived: countStatus('archived'),
        encoded: rules.filter(rule => rule.encoded !== null).length,
        totalOccurrences: rules.reduce((sum, rule) => sum + rule.occurrences, 0),
        totalHits: rules.reduce((sum, rule) => sum + rule.hits, 0),
        totalEvidence: this.data.evidence.reduce((sum, group) => sum + group.occurrences, 0)
          + rules.reduce((sum, rule) => sum + rule.evidence.length, 0),
      },
      error: this.error,
    }
  }
}
