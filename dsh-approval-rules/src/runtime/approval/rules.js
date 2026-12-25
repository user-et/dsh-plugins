/**
 * Deterministic auto-approval rule catalog and exact-call candidate matcher.
 *
 * Every catalog rule is a narrowly described read-only operation. The panel
 * can add, remove, and toggle these templates, but it cannot author a new
 * catalog matcher: a catalog rule exists only because the Host shipped its
 * exact tool/action definition. Observations of non-catalog plugin_manager
 * approval requests become disabled exact-argument candidates; a person may
 * enable or disable them from the panel, never the agent.
 */

/** Minimum number of active exact-call candidates in one recommended group. */
export const PROMOTION_MIN_CANDIDATES = 3

/** Minimum percentage of active candidates in one group that must be enabled. */
export const PROMOTION_MIN_ENABLED_PERCENT = 80

/** Number of enabled candidates required for a group of `total` active candidates. */
export function requiredEnabledCandidates(total) {
  return Math.ceil((total * PROMOTION_MIN_ENABLED_PERCENT) / 100)
}

/** Stable id for an action-level rule created by grouping exact-call candidates. */
export function promotedRuleId(toolName, action) {
  return `promoted.${toolName}.${action}`
}

/** Risk labels for the structured plugin_manager actions this version knows. */
export const PLUGIN_MANAGER_RISKS = Object.freeze({
  list_plugins: 'low',
  list_bundles: 'low',
  list_version_exemptions: 'low',
  set_plugin: 'medium',
  set_bundle: 'medium',
  install_bundle: 'high',
  remove_bundle: 'high',
  set_version_exemption: 'high',
})

function riskForAction(action) {
  return typeof action === 'string' ? PLUGIN_MANAGER_RISKS[action] : undefined
}

/** Risk label for one plugin_manager action, or undefined for an unknown action. */
export function riskForPluginManagerAction(action) {
  return riskForAction(action)
}

function rule(id, tool, action) {
  return Object.freeze({ id, tool, action, risk: riskForAction(action) ?? 'high' })
}

/** Every operation this version knows how to auto-approve by action alone. */
export const RULE_CATALOG = Object.freeze([
  rule('plugin_manager.list_plugins', 'plugin_manager', 'list_plugins'),
  rule('plugin_manager.list_bundles', 'plugin_manager', 'list_bundles'),
  rule('plugin_manager.list_version_exemptions', 'plugin_manager', 'list_version_exemptions'),
])

/** Templates enabled in a fresh profile. */
export const DEFAULT_RULE_IDS = Object.freeze([
  'plugin_manager.list_plugins',
  'plugin_manager.list_bundles',
])

const BY_ID = new Map(RULE_CATALOG.map(entry => [entry.id, entry]))
const TOOLS = new Set(RULE_CATALOG.map(entry => entry.tool))

function isPlainRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Resolve one shipped rule template by id. */
export function templateById(id) {
  return typeof id === 'string' ? BY_ID.get(id) : undefined
}

/** Whether a tool has any shipped auto-approval rule worth capturing arguments for. */
export function hasAutoApprovalRule(toolName) {
  return TOOLS.has(toolName)
}

/**
 * Stable JSON for exact-call fingerprints. Object keys are sorted so two
 * captured calls with the same arguments in a different key order match.
 */
export function canonicalJson(value) {
  if (Array.isArray(value)) {
    return `[${value.map(item => canonicalJson(item)).join(',')}]`
  }
  if (isPlainRecord(value)) {
    return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`
  }
  const encoded = JSON.stringify(value)
  return encoded === undefined ? 'null' : encoded
}

/**
 * Find the first enabled rule matching one captured call. The catalog actions
 * ignore every argument except their action, so unrelated schema fields do
 * not make a read-only call ineligible. Unknown rules and malformed arguments
 * fail closed.
 */
export function matchAutoApprovedRule(enabledRuleIds, toolName, args) {
  if (!isPlainRecord(args) || typeof args.action !== 'string') return undefined
  for (const id of enabledRuleIds) {
    const entry = BY_ID.get(id)
    if (entry !== undefined && entry.tool === toolName && entry.action === args.action) return entry
  }
  return undefined
}

/**
 * Find the first enabled promoted action-level rule matching one captured call.
 * A promoted rule deliberately covers every argument combination of its action.
 */
export function matchPromotedRule(promotedRules, toolName, args) {
  if (!isPlainRecord(args) || typeof args.action !== 'string') return undefined
  for (const rule of promotedRules) {
    if (rule?.enabled && rule.tool === toolName && rule.action === args.action) return rule
  }
  return undefined
}

/**
 * Find the first enabled exact-call candidate matching this captured call.
 * Arguments must be identical after key-order canonicalization; any changed
 * target, flag, or extra argument misses and delegates to the next answerer.
 */
export function matchCandidateRule(candidates, toolName, args) {
  if (!isPlainRecord(args)) return undefined
  const signature = canonicalJson(args)
  for (const candidate of candidates) {
    if (!candidate?.enabled || candidate.archived === true || candidate.tool !== toolName) continue
    if (canonicalJson(candidate.args) === signature) return candidate
  }
  return undefined
}

/**
 * Derive action-level grouping recommendations from the active candidates.
 * A recommendation needs at least PROMOTION_MIN_CANDIDATES candidates of one
 * tool+action, at least PROMOTION_MIN_ENABLED_PERCENT of them enabled, and no
 * promoted rule for that group. Disabled candidates remain part of the group
 * so the confirmation can make their eventual coverage explicit.
 */
export function recommendPromotions(candidates, promotedRules = []) {
  const covered = new Set()
  for (const rule of promotedRules ?? []) covered.add(`${rule.tool}\u0000${rule.action}`)
  const groups = new Map()
  for (const candidate of candidates ?? []) {
    if (!candidate || candidate.archived === true) continue
    if (typeof candidate.tool !== 'string' || typeof candidate.action !== 'string') continue
    const key = `${candidate.tool}\u0000${candidate.action}`
    if (covered.has(key)) continue
    const risk = riskForAction(candidate.action)
    if (risk === undefined) continue
    let group = groups.get(key)
    if (group === undefined) {
      group = { tool: candidate.tool, action: candidate.action, risk, candidates: [] }
      groups.set(key, group)
    }
    group.candidates.push(candidate)
  }
  const recommendations = []
  for (const group of groups.values()) {
    if (group.candidates.length < PROMOTION_MIN_CANDIDATES) continue
    const enabledCount = group.candidates.filter(candidate => candidate.enabled === true).length
    if (enabledCount < requiredEnabledCandidates(group.candidates.length)) continue
    recommendations.push({
      tool: group.tool,
      action: group.action,
      risk: group.risk,
      ruleId: promotedRuleId(group.tool, group.action),
      candidateCount: group.candidates.length,
      enabledCount,
      totalSeen: group.candidates.reduce((sum, candidate) => sum + (candidate.count ?? 0), 0),
      totalHits: group.candidates.reduce((sum, candidate) => sum + (candidate.hits ?? 0), 0),
    })
  }
  return recommendations.sort((left, right) =>
    right.totalSeen - left.totalSeen || left.action.localeCompare(right.action),
  )
}
