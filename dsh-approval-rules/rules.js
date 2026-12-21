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
 * Find the first enabled exact-call candidate matching this captured call.
 * Arguments must be identical after key-order canonicalization; any changed
 * target, flag, or extra argument misses and delegates to the next answerer.
 */
export function matchCandidateRule(candidates, toolName, args) {
  if (!isPlainRecord(args)) return undefined
  const signature = canonicalJson(args)
  for (const candidate of candidates) {
    if (!candidate?.enabled || candidate.tool !== toolName) continue
    if (canonicalJson(candidate.args) === signature) return candidate
  }
  return undefined
}
