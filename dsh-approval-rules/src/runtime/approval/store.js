/**
 * Profile-local approval rule state: configured templates, auto-discovered
 * exact-call candidates, per-rule hit counters, and a bounded recent
 * auto-approval log.
 *
 * Rule decisions are always derived from the in-memory snapshot. A state file
 * that cannot be parsed or validated fails closed instead of restoring
 * defaults, so a damaged file can never silently widen what is auto-approved.
 * Stats and candidate-observation writes are best effort; a failed write never
 * blocks the approval decision itself.
 */

import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  DEFAULT_RULE_IDS,
  PROMOTION_MIN_CANDIDATES,
  RULE_CATALOG,
  canonicalJson,
  matchAutoApprovedRule,
  matchCandidateRule,
  matchPromotedRule,
  promotedRuleId,
  recommendPromotions,
  requiredEnabledCandidates,
  riskForPluginManagerAction,
  templateById,
} from './rules.js'

/** The state file format this version reads and writes. */
export const STATE_VERSION = 1

/** Maximum number of recent auto-approval records retained. */
export const ACTIVITY_LIMIT = 100

/** Stable error codes for rule-management failures surfaced by the HTTP API. */
export class ApprovalRuleStoreError extends Error {
  constructor(code, message) {
    super(message)
    this.name = 'ApprovalRuleStoreError'
    this.code = code
  }
}

function isPlainRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function cloneJson(value) {
  return JSON.parse(JSON.stringify(value))
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error)
}

function validTimestamp(value) {
  return typeof value === 'string' && !Number.isNaN(Date.parse(value))
}

function candidateId(toolName, args) {
  const digest = createHash('sha256').update(canonicalJson(args)).digest('hex').slice(0, 16)
  return `candidate.${toolName}.${digest}`
}

function validateRules(value) {
  if (!Array.isArray(value)) throw new Error('rules must be an array')
  const seen = new Set()
  return value.map((entry, index) => {
    if (!isPlainRecord(entry) || typeof entry.id !== 'string' || typeof entry.enabled !== 'boolean') {
      throw new Error(`rules[${index}] must have a string id and boolean enabled`)
    }
    if (templateById(entry.id) === undefined) throw new Error(`rules[${index}] names unknown template ${entry.id}`)
    if (seen.has(entry.id)) throw new Error(`rules[${index}] duplicates ${entry.id}`)
    seen.add(entry.id)
    return { id: entry.id, enabled: entry.enabled }
  })
}

function validateCandidates(value) {
  if (value === undefined) return {}
  if (!isPlainRecord(value)) throw new Error('candidates must be an object')
  const candidates = {}
  for (const [id, entry] of Object.entries(value)) {
    if (!isPlainRecord(entry) || entry.id !== id) throw new Error(`candidates.${id} must carry its own id`)
    if (entry.tool !== 'plugin_manager') throw new Error(`candidates.${id} must name the plugin_manager tool`)
    if (typeof entry.action !== 'string' || riskForPluginManagerAction(entry.action) === undefined) {
      throw new Error(`candidates.${id} names an unknown action`)
    }
    if (!isPlainRecord(entry.args) || entry.args.action !== entry.action) {
      throw new Error(`candidates.${id} must carry the exact captured arguments`)
    }
    if (candidateId(entry.tool, entry.args) !== id) throw new Error(`candidates.${id} does not match its arguments`)
    if (typeof entry.enabled !== 'boolean') throw new Error(`candidates.${id} must have boolean enabled`)
    if (!Number.isInteger(entry.count) || entry.count < 1) {
      throw new Error(`candidates.${id} must have a positive integer count`)
    }
    if (!validTimestamp(entry.firstAt) || !validTimestamp(entry.lastAt)) {
      throw new Error(`candidates.${id} must carry valid firstAt and lastAt timestamps`)
    }
    if (entry.archived !== undefined && typeof entry.archived !== 'boolean') {
      throw new Error(`candidates.${id}.archived must be a boolean`)
    }
    const archived = entry.archived === true
    const archivedAt = entry.archivedAt ?? null
    const archivedBy = entry.archivedBy ?? null
    if (archived) {
      if (!validTimestamp(archivedAt) || typeof archivedBy !== 'string' || archivedBy.length === 0) {
        throw new Error(`candidates.${id} must carry a valid archive timestamp and promoted rule`)
      }
    } else if (archivedAt !== null || archivedBy !== null) {
      throw new Error(`candidates.${id} must not carry archive fields while active`)
    }
    candidates[id] = {
      id,
      tool: entry.tool,
      action: entry.action,
      args: cloneJson(entry.args),
      enabled: entry.enabled,
      count: entry.count,
      firstAt: entry.firstAt,
      lastAt: entry.lastAt,
      archived,
      archivedAt,
      archivedBy,
    }
  }
  return candidates
}

function validatePromoted(value) {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new Error('promoted must be an array')
  const seen = new Set()
  return value.map((entry, index) => {
    if (!isPlainRecord(entry) || typeof entry.id !== 'string' || typeof entry.enabled !== 'boolean') {
      throw new Error(`promoted[${index}] must have a string id and boolean enabled`)
    }
    if (entry.tool !== 'plugin_manager') {
      throw new Error(`promoted[${index}] must name the plugin_manager tool`)
    }
    if (typeof entry.action !== 'string' || riskForPluginManagerAction(entry.action) === undefined) {
      throw new Error(`promoted[${index}] names an unknown action`)
    }
    if (entry.id !== promotedRuleId(entry.tool, entry.action)) {
      throw new Error(`promoted[${index}] id must match its tool and action`)
    }
    if (seen.has(entry.id)) throw new Error(`promoted[${index}] duplicates ${entry.id}`)
    seen.add(entry.id)
    return { id: entry.id, tool: entry.tool, action: entry.action, enabled: entry.enabled }
  })
}

function validateStats(value, knownRules) {
  if (value === undefined) return {}
  if (!isPlainRecord(value)) throw new Error('stats must be an object')
  const stats = {}
  for (const [id, entry] of Object.entries(value)) {
    if (!knownRules.has(id)) throw new Error(`stats names unknown rule ${id}`)
    if (!isPlainRecord(entry) || !Number.isInteger(entry.hits) || entry.hits < 0) {
      throw new Error(`stats.${id} must have a non-negative integer hits count`)
    }
    if (entry.lastHitAt !== null && !validTimestamp(entry.lastHitAt)) {
      throw new Error(`stats.${id}.lastHitAt must be an ISO timestamp or null`)
    }
    stats[id] = { hits: entry.hits, lastHitAt: entry.lastHitAt }
  }
  return stats
}

function validateActivity(value, knownRules) {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new Error('activity must be an array')
  const activity = []
  for (const [index, entry] of value.entries()) {
    if (!isPlainRecord(entry) || typeof entry.ruleId !== 'string') {
      throw new Error(`activity[${index}] must name a rule`)
    }
    const known = knownRules.get(entry.ruleId)
    if (known === undefined) throw new Error(`activity[${index}] names unknown rule ${entry.ruleId}`)
    if (entry.tool !== known.tool || entry.action !== known.action || !validTimestamp(entry.at)) {
      throw new Error(`activity[${index}] must carry its rule's tool, action, and an ISO timestamp`)
    }
    activity.push({
      ruleId: entry.ruleId,
      tool: entry.tool,
      action: entry.action,
      at: entry.at,
    })
    if (activity.length === ACTIVITY_LIMIT) break
  }
  return activity
}

function validateState(value) {
  if (!isPlainRecord(value)) throw new Error('state must be an object')
  if (value.version !== STATE_VERSION) throw new Error(`unsupported state version ${String(value.version)}`)
  const rules = validateRules(value.rules)
  const promoted = validatePromoted(value.promoted)
  const candidates = validateCandidates(value.candidates)
  const knownRules = new Map(RULE_CATALOG.map(entry => [entry.id, { tool: entry.tool, action: entry.action }]))
  for (const rule of promoted) {
    knownRules.set(rule.id, { tool: rule.tool, action: rule.action })
  }
  for (const candidate of Object.values(candidates)) {
    knownRules.set(candidate.id, { tool: candidate.tool, action: candidate.action })
  }
  return {
    rules,
    promoted,
    candidates,
    stats: validateStats(value.stats, knownRules),
    activity: validateActivity(value.activity, knownRules),
  }
}

function emptyData() {
  return { rules: [], promoted: [], candidates: {}, stats: {}, activity: [] }
}

function defaultData() {
  return {
    rules: DEFAULT_RULE_IDS.map(id => ({ id, enabled: true })),
    promoted: [],
    candidates: {},
    stats: {},
    activity: [],
  }
}

export class ApprovalRuleStore {
  /**
   * @param {{ storageDir?: string, legacyStorageDir?: string, now?: () => Date }} options
   */
  constructor({ storageDir, legacyStorageDir, now = () => new Date() } = {}) {
    this.storageDir = typeof storageDir === 'string' && storageDir.length > 0 ? storageDir : undefined
    this.statePath = this.storageDir === undefined ? undefined : join(this.storageDir, 'state.json')
    const legacyDir = typeof legacyStorageDir === 'string' && legacyStorageDir.length > 0
      ? legacyStorageDir
      : undefined
    this.legacyStorageDir = legacyDir !== undefined && legacyDir !== this.storageDir ? legacyDir : undefined
    this.legacyStatePath = this.legacyStorageDir === undefined
      ? undefined
      : join(this.legacyStorageDir, 'state.json')
    this.now = now
    this.error = null
    this.loadFailed = false
    this.data = emptyData()
    this.load()
  }

  /** Load the persisted state, or fail closed when it is unreadable or invalid. */
  load() {
    if (this.statePath === undefined) {
      this.data = defaultData()
      this.loadFailed = false
      return
    }
    let sourcePath = this.statePath
    let loaded
    try {
      loaded = validateState(JSON.parse(readFileSync(this.statePath, 'utf8')))
    } catch (error) {
      if (error?.code !== 'ENOENT') {
        this.data = emptyData()
        this.error = `invalid approval rule state at ${this.statePath}: ${errorMessage(error)}`
        this.loadFailed = true
        return
      }
      if (this.legacyStatePath === undefined) {
        this.data = defaultData()
        this.loadFailed = false
        try {
          this.save()
          this.error = null
        } catch (saveError) {
          this.error = `unable to save initial rule state to ${this.statePath}: ${errorMessage(saveError)}`
        }
        return
      }
      sourcePath = this.legacyStatePath
      try {
        loaded = validateState(JSON.parse(readFileSync(sourcePath, 'utf8')))
      } catch (legacyError) {
        if (legacyError?.code === 'ENOENT') {
          this.data = defaultData()
          this.loadFailed = false
          try {
            this.save()
            this.error = null
          } catch (saveError) {
            this.error = `unable to save initial rule state to ${this.statePath}: ${errorMessage(saveError)}`
          }
          return
        }
        this.data = emptyData()
        this.error = `invalid approval rule state at ${sourcePath}: ${errorMessage(legacyError)}`
        this.loadFailed = true
        return
      }
    }
    this.data = loaded
    this.error = null
    this.loadFailed = false
    if (sourcePath === this.legacyStatePath) {
      try {
        this.save()
      } catch (error) {
        this.error = `unable to migrate approval rule state to ${this.statePath}: ${errorMessage(error)}`
      }
    }
  }

  /** Atomically replace the state file. A missing storage directory is memory-only. */
  save() {
    if (this.statePath === undefined) return
    mkdirSync(this.storageDir, { recursive: true, mode: 0o700 })
    const body = `${JSON.stringify({
      version: STATE_VERSION,
      rules: this.data.rules,
      promoted: this.data.promoted,
      candidates: this.data.candidates,
      stats: this.data.stats,
      activity: this.data.activity,
    }, null, 2)}\n`
    const temp = `${this.statePath}.${process.pid}.${randomUUID()}.tmp`
    try {
      writeFileSync(temp, body, { encoding: 'utf8', mode: 0o600 })
      renameSync(temp, this.statePath)
    } catch (error) {
      try { rmSync(temp, { force: true }) } catch {}
      throw error
    }
  }

  /** Write a candidate rule snapshot before committing it in memory. */
  commit(next) {
    const previous = this.data
    this.data = next
    try {
      this.save()
      this.error = null
      this.loadFailed = false
    } catch (error) {
      this.data = previous
      this.error = `unable to save approval rule state: ${errorMessage(error)}`
      throw error
    }
  }

  /**
   * Observe one approval request before deciding it. A structured
   * plugin_manager write without a catalog template becomes an exact-call
   * candidate, disabled by default; a repeated signature increments its count.
   * State that failed validation is never overwritten by observation alone.
   */
  observeRequest(toolName, args) {
    if (this.loadFailed || toolName !== 'plugin_manager') return
    if (!isPlainRecord(args) || typeof args.action !== 'string') return
    if (RULE_CATALOG.some(entry => entry.tool === toolName && entry.action === args.action)) return
    if (riskForPluginManagerAction(args.action) === undefined) return
    if (this.data.promoted.some(entry => entry.tool === toolName && entry.action === args.action)) return
    const id = candidateId(toolName, args)
    const existing = this.data.candidates[id]
    const at = this.now().toISOString()
    this.data = {
      ...this.data,
      candidates: {
        ...this.data.candidates,
        [id]: {
          id,
          tool: toolName,
          action: args.action,
          args: cloneJson(args),
          enabled: existing?.enabled ?? false,
          count: (existing?.count ?? 0) + 1,
          firstAt: existing?.firstAt ?? at,
          lastAt: at,
          archived: existing?.archived ?? false,
          archivedAt: existing?.archivedAt ?? null,
          archivedBy: existing?.archivedBy ?? null,
        },
      },
    }
    try {
      this.save()
      this.error = null
    } catch (error) {
      this.error = `unable to save observed approval request: ${errorMessage(error)}`
    }
  }

  /**
   * Match one captured call against enabled catalog rules and enabled
   * exact-call candidates. A hit increments its counter and appends to the
   * recent log. Persistence of that observability is best effort; an unmatched
   * call fails closed by returning undefined.
   */
  authorize(toolName, args) {
    const enabled = this.data.rules.filter(entry => entry.enabled).map(entry => entry.id)
    const template = matchAutoApprovedRule(enabled, toolName, args)
    const promoted = template === undefined
      ? matchPromotedRule(this.data.promoted, toolName, args)
      : undefined
    const matched = template ?? promoted ?? matchCandidateRule(Object.values(this.data.candidates), toolName, args)
    if (matched === undefined) return undefined
    const at = this.now().toISOString()
    const previous = this.data.stats[matched.id]
    this.data = {
      ...this.data,
      stats: {
        ...this.data.stats,
        [matched.id]: {
          hits: (previous?.hits ?? 0) + 1,
          lastHitAt: at,
        },
      },
      activity: [
        { ruleId: matched.id, tool: matched.tool, action: matched.action, at },
        ...this.data.activity,
      ].slice(0, ACTIVITY_LIMIT),
    }
    try {
      this.save()
      this.error = null
    } catch (error) {
      this.error = `unable to save approval hits: ${errorMessage(error)}`
    }
    return matched
  }

  /** Serializable snapshot for the management API and the panel. */
  listState() {
    const stats = this.data.stats
    const allCandidates = Object.values(this.data.candidates).map(candidate => ({
      id: candidate.id,
      tool: candidate.tool,
      action: candidate.action,
      args: cloneJson(candidate.args),
      enabled: candidate.enabled,
      count: candidate.count,
      firstAt: candidate.firstAt,
      lastAt: candidate.lastAt,
      archived: candidate.archived,
      archivedAt: candidate.archivedAt,
      archivedBy: candidate.archivedBy,
      risk: riskForPluginManagerAction(candidate.action) ?? 'high',
      hits: stats[candidate.id]?.hits ?? 0,
      lastHitAt: stats[candidate.id]?.lastHitAt ?? null,
    })).sort((left, right) =>
      right.count - left.count || right.lastAt.localeCompare(left.lastAt),
    )
    const candidates = allCandidates.filter(candidate => !candidate.archived)
    const recommendations = recommendPromotions(candidates, this.data.promoted)
    return {
      version: STATE_VERSION,
      persistent: this.statePath !== undefined,
      statePath: this.statePath ?? null,
      legacyStatePath: this.legacyStatePath ?? null,
      catalog: RULE_CATALOG.map(entry => ({
        id: entry.id,
        tool: entry.tool,
        action: entry.action,
        risk: entry.risk,
      })),
      rules: this.data.rules.map(entry => ({
        id: entry.id,
        enabled: entry.enabled,
        risk: templateById(entry.id)?.risk ?? 'high',
        hits: stats[entry.id]?.hits ?? 0,
        lastHitAt: stats[entry.id]?.lastHitAt ?? null,
      })),
      promoted: this.data.promoted.map(entry => ({
        id: entry.id,
        tool: entry.tool,
        action: entry.action,
        enabled: entry.enabled,
        risk: riskForPluginManagerAction(entry.action) ?? 'high',
        hits: stats[entry.id]?.hits ?? 0,
        lastHitAt: stats[entry.id]?.lastHitAt ?? null,
      })),
      candidates,
      archivedCandidateCount: allCandidates.length - candidates.length,
      recommendations,
      activity: this.data.activity.map(entry => ({ ...entry })),
      totalHits: Object.values(stats).reduce((sum, entry) => sum + entry.hits, 0),
      error: this.error,
    }
  }

  /** Add one shipped template as an enabled rule. */
  addRule(templateId) {
    if (templateById(templateId) === undefined) {
      throw new ApprovalRuleStoreError('unknown-template', `unknown approval rule template: ${String(templateId)}`)
    }
    if (this.data.rules.some(entry => entry.id === templateId)) {
      throw new ApprovalRuleStoreError('already-added', `approval rule already added: ${templateId}`)
    }
    this.commit({
      ...this.data,
      rules: [...this.data.rules, { id: templateId, enabled: true }],
    })
  }

  /** Toggle one configured catalog rule. */
  setRuleEnabled(templateId, enabled) {
    if (typeof enabled !== 'boolean') {
      throw new ApprovalRuleStoreError('invalid-enabled', 'enabled must be a boolean')
    }
    if (!this.data.rules.some(entry => entry.id === templateId)) {
      throw new ApprovalRuleStoreError('unknown-rule', `approval rule not configured: ${String(templateId)}`)
    }
    this.commit({
      ...this.data,
      rules: this.data.rules.map(entry => entry.id === templateId ? { ...entry, enabled } : entry),
    })
  }

  /** Remove a configured catalog rule while retaining its historical counters and log. */
  removeRule(templateId) {
    if (!this.data.rules.some(entry => entry.id === templateId)) {
      throw new ApprovalRuleStoreError('unknown-rule', `approval rule not configured: ${String(templateId)}`)
    }
    this.commit({
      ...this.data,
      rules: this.data.rules.filter(entry => entry.id !== templateId),
    })
  }

  /** Enable or disable one auto-discovered exact-call candidate. */
  setCandidateEnabled(candidateId, enabled) {
    if (typeof enabled !== 'boolean') {
      throw new ApprovalRuleStoreError('invalid-enabled', 'enabled must be a boolean')
    }
    const candidate = this.data.candidates[candidateId]
    if (candidate === undefined) {
      throw new ApprovalRuleStoreError('unknown-candidate', `approval candidate not found: ${String(candidateId)}`)
    }
    this.commit({
      ...this.data,
      candidates: {
        ...this.data.candidates,
        [candidateId]: { ...candidate, enabled },
      },
    })
  }

  /**
   * Promote a sufficiently enabled group of exact candidates into one
   * action-level rule. Future calls of that action bypass exact-argument
   * matching, so the whole group is covered. Every active candidate in the
   * group is archived, not deleted, and stops matching, including disabled
   * candidates that were tolerated by the enabled-share threshold.
   */
  promoteGroup(toolName, action) {
    if (toolName !== 'plugin_manager' || typeof action !== 'string' || riskForPluginManagerAction(action) === undefined) {
      throw new ApprovalRuleStoreError(
        'unknown-action',
        `unknown approval action: ${String(toolName)}.${String(action)}`,
      )
    }
    const ruleId = promotedRuleId(toolName, action)
    if (this.data.promoted.some(entry => entry.tool === toolName && entry.action === action)) {
      throw new ApprovalRuleStoreError(
        'already-promoted',
        `approval action already promoted: ${toolName}.${action}`,
      )
    }
    const active = Object.values(this.data.candidates).filter(candidate =>
      candidate.archived !== true && candidate.tool === toolName && candidate.action === action)
    if (active.length < PROMOTION_MIN_CANDIDATES) {
      throw new ApprovalRuleStoreError(
        'not-promotable',
        `need at least ${PROMOTION_MIN_CANDIDATES} active candidates for ${toolName}.${action}`,
      )
    }
    const enabledCount = active.filter(candidate => candidate.enabled === true).length
    const requiredCount = requiredEnabledCandidates(active.length)
    if (enabledCount < requiredCount) {
      throw new ApprovalRuleStoreError(
        'not-promotable',
        `${requiredCount} of ${active.length} active candidates for ${toolName}.${action} must be enabled before promotion`,
      )
    }
    const at = this.now().toISOString()
    const candidates = { ...this.data.candidates }
    for (const candidate of active) {
      candidates[candidate.id] = {
        ...candidate,
        enabled: false,
        archived: true,
        archivedAt: at,
        archivedBy: ruleId,
      }
    }
    this.commit({
      ...this.data,
      promoted: [...this.data.promoted, { id: ruleId, tool: toolName, action, enabled: true }],
      candidates,
    })
  }

  /** Enable or disable one promoted action-level rule. */
  setPromotedEnabled(ruleId, enabled) {
    if (typeof enabled !== 'boolean') {
      throw new ApprovalRuleStoreError('invalid-enabled', 'enabled must be a boolean')
    }
    if (!this.data.promoted.some(entry => entry.id === ruleId)) {
      throw new ApprovalRuleStoreError(
        'unknown-promoted-rule',
        `promoted approval rule not found: ${String(ruleId)}`,
      )
    }
    this.commit({
      ...this.data,
      promoted: this.data.promoted.map(entry =>
        entry.id === ruleId ? { ...entry, enabled } : entry),
    })
  }
}
