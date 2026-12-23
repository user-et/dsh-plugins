/** Pure matching and ranking for profile-wide rule memory. */

export const RULE_STATUSES = ['candidate', 'active', 'paused', 'archived']
export const RULE_MODES = ['advisory', 'check']
export const RULE_SEVERITIES = ['normal', 'high']
export const RULE_SOURCES = ['manual', 'auto-correction', 'auto-tool-failure']

export const MAX_EVIDENCE = 50
export const MAX_KEYWORDS = 20
export const MAX_PATHS = 20
export const TITLE_MAX = 200
export const INSTRUCTION_MAX = 2_000
export const EVIDENCE_TEXT_MAX = 1_000
export const CHECK_COMMAND_MAX = 1_000
export const KEYWORD_MAX = 100
export const PATH_MAX = 400

const DAY_MS = 24 * 60 * 60 * 1_000
const DORMANT_AFTER_MS = 30 * DAY_MS

/** Normalize user text for case-insensitive, punctuation-insensitive keyword matching. */
export function normalizeKey(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/** Normalize a path for portable substring matching across platforms. */
export function normalizePath(value) {
  return String(value ?? '')
    .normalize('NFKC')
    .replace(/\\/g, '/')
    .replace(/\/+/g, '/')
    .trim()
    .toLowerCase()
}

/**
 * Whether a rule applies to a task. Rules without keywords or paths are
 * general and always apply. Scoped rules apply on a keyword hit in the task
 * text OR a substring hit in any changed path.
 */
export function matchesRule(rule, { query = '', paths = [] } = {}) {
  const keywords = Array.isArray(rule.keywords) ? rule.keywords : []
  const scopedPaths = Array.isArray(rule.paths) ? rule.paths : []
  if (keywords.length === 0 && scopedPaths.length === 0) return true

  const normalizedQuery = normalizeKey(query)
  const normalizedPaths = (Array.isArray(paths) ? paths : []).map(normalizePath)

  const keywordHit = keywords.some(keyword => {
    const normalized = normalizeKey(keyword)
    return normalized.length > 0 && normalizedQuery.includes(normalized)
  })
  const pathHit = scopedPaths.some(path => {
    const normalized = normalizePath(path)
    return normalized.length > 0 && normalizedPaths.some(input => input.includes(normalized))
  })
  return keywordHit || pathHit
}

/** Rank a rule's usefulness. Higher scores are returned first. */
export function ruleScore(rule, now = Date.now()) {
  const occurrences = Number.isInteger(rule.occurrences) && rule.occurrences > 0 ? rule.occurrences : 1
  const feedback = rule.feedback ?? { applicable: 0, notApplicable: 0 }
  let score = rule.severity === 'high' ? 3 : 0
  score += Math.min(3, Math.log2(occurrences + 1))
  score += Math.min(2, feedback.applicable ?? 0) - Math.min(2, feedback.notApplicable ?? 0)
  if (rule.severity !== 'high' && typeof rule.lastHitAt === 'string') {
    const lastHit = Date.parse(rule.lastHitAt)
    if (Number.isFinite(lastHit) && now - lastHit > DORMANT_AFTER_MS) score -= 1
  }
  return score
}

/**
 * Match and rank rules for a task description and/or changed paths.
 * Status and encoding eligibility are the caller's responsibility.
 */
export function rankRules(rules, { query = '', paths = [], limit = 8, now = Date.now() } = {}) {
  const safeLimit = Number.isInteger(limit) && limit >= 0 ? limit : 8
  return rules
    .filter(rule => matchesRule(rule, { query, paths }))
    .map(rule => ({ rule, score: ruleScore(rule, now) }))
    .sort((left, right) => (
      right.score - left.score
      || (right.rule.severity === 'high' ? 1 : 0) - (left.rule.severity === 'high' ? 1 : 0)
      || (right.rule.occurrences ?? 0) - (left.rule.occurrences ?? 0)
      || (Date.parse(right.rule.lastSeenAt ?? '') || 0) - (Date.parse(left.rule.lastSeenAt ?? '') || 0)
      || String(left.rule.id).localeCompare(String(right.rule.id))
    ))
    .slice(0, safeLimit)
}

/** Whether a repeated active rule should be offered for hard-check encoding. */
export function needsEscalation(rule) {
  return rule.encoded === null
    && rule.status === 'active'
    && Number.isInteger(rule.occurrences)
    && rule.occurrences >= 2
}
