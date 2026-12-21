import test from 'node:test'
import assert from 'node:assert/strict'
import {
  DEFAULT_RULE_IDS,
  PLUGIN_MANAGER_RISKS,
  RULE_CATALOG,
  canonicalJson,
  hasAutoApprovalRule,
  matchAutoApprovedRule,
  matchCandidateRule,
  riskForPluginManagerAction,
  templateById,
} from '../rules.js'

test('ships the two listing rules by default and offers version exemptions as an opt-in template', () => {
  assert.deepEqual(DEFAULT_RULE_IDS, ['plugin_manager.list_plugins', 'plugin_manager.list_bundles'])
  assert.deepEqual(
    RULE_CATALOG.map(rule => rule.id),
    [
      'plugin_manager.list_plugins',
      'plugin_manager.list_bundles',
      'plugin_manager.list_version_exemptions',
    ],
  )
  assert.equal(templateById('plugin_manager.list_version_exemptions').action, 'list_version_exemptions')
})

test('matches only enabled rules for their exact action', () => {
  const listPlugins = matchAutoApprovedRule(
    ['plugin_manager.list_plugins'],
    'plugin_manager',
    { action: 'list_plugins', target: 'unrelated' },
  )
  assert.equal(listPlugins?.id, 'plugin_manager.list_plugins')

  const listBundles = matchAutoApprovedRule(
    ['plugin_manager.list_bundles'],
    'plugin_manager',
    { action: 'list_bundles', offset: 25, limit: 10 },
  )
  assert.equal(listBundles?.id, 'plugin_manager.list_bundles')

  const exemptions = matchAutoApprovedRule(
    ['plugin_manager.list_version_exemptions'],
    'plugin_manager',
    { action: 'list_version_exemptions' },
  )
  assert.equal(exemptions?.id, 'plugin_manager.list_version_exemptions')

  assert.equal(
    matchAutoApprovedRule(['plugin_manager.list_bundles'], 'plugin_manager', { action: 'list_plugins' }),
    undefined,
  )
})

test('fails closed for disabled or missing rules, other tools, and malformed arguments', () => {
  assert.equal(hasAutoApprovalRule('plugin_manager'), true)
  assert.equal(hasAutoApprovalRule('bash'), false)
  assert.equal(matchAutoApprovedRule([], 'plugin_manager', { action: 'list_plugins' }), undefined)
  assert.equal(matchAutoApprovedRule(['plugin_manager.list_plugins'], 'plugin_manager', null), undefined)
  assert.equal(matchAutoApprovedRule(['plugin_manager.list_plugins'], 'plugin_manager', []), undefined)
  assert.equal(matchAutoApprovedRule(['plugin_manager.list_plugins'], 'plugin_manager', {}), undefined)
  assert.equal(
    matchAutoApprovedRule(['plugin_manager.list_plugins'], 'plugin_manager', { action: 42 }),
    undefined,
  )
  for (const action of [
    'set_plugin',
    'set_bundle',
    'install_bundle',
    'remove_bundle',
    'set_version_exemption',
  ]) {
    assert.equal(
      matchAutoApprovedRule(RULE_CATALOG.map(rule => rule.id), 'plugin_manager', { action }),
      undefined,
      action,
    )
  }
  assert.equal(
    matchAutoApprovedRule(['plugin_manager.list_plugins'], 'bash', { action: 'list_plugins' }),
    undefined,
  )
})

test('classifies plugin_manager actions by risk and canonicalizes exact-call arguments', () => {
  assert.equal(riskForPluginManagerAction('list_plugins'), 'low')
  assert.equal(riskForPluginManagerAction('set_plugin'), 'medium')
  assert.equal(riskForPluginManagerAction('install_bundle'), 'high')
  assert.equal(riskForPluginManagerAction('unknown_action'), undefined)
  assert.equal(RULE_CATALOG.every(rule => rule.risk === 'low'), true)
  assert.deepEqual(PLUGIN_MANAGER_RISKS, {
    list_plugins: 'low',
    list_bundles: 'low',
    list_version_exemptions: 'low',
    set_plugin: 'medium',
    set_bundle: 'medium',
    install_bundle: 'high',
    remove_bundle: 'high',
    set_version_exemption: 'high',
  })
  assert.equal(
    canonicalJson({ b: 1, a: { d: 2, c: 3 } }),
    '{"a":{"c":3,"d":2},"b":1}',
  )
})

test('candidate matching requires an enabled rule and identical arguments', () => {
  const args = { action: 'set_plugin', target: 'include:cluster-worker', enabled: true }
  const candidate = {
    id: 'candidate.plugin_manager.example',
    tool: 'plugin_manager',
    action: 'set_plugin',
    args,
    enabled: true,
  }

  assert.equal(
    matchCandidateRule(
      [candidate],
      'plugin_manager',
      { enabled: true, target: 'include:cluster-worker', action: 'set_plugin' },
    )?.id,
    candidate.id,
  )
  assert.equal(
    matchCandidateRule([{ ...candidate, enabled: false }], 'plugin_manager', args),
    undefined,
  )
  assert.equal(
    matchCandidateRule(
      [candidate],
      'plugin_manager',
      { action: 'set_plugin', target: 'another-plugin', enabled: true },
    ),
    undefined,
  )
  assert.equal(matchCandidateRule([candidate], 'bash', args), undefined)
  assert.equal(matchCandidateRule([candidate], 'plugin_manager', null), undefined)
})
