import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ApprovalRuleStore, ApprovalRuleStoreError } from '../store.js'
import { DEFAULT_RULE_IDS, RULE_CATALOG } from '../rules.js'

function fixture(t, { state, persistent = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-approval-rules-store-'))
  if (state !== undefined) {
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'state.json'), state)
  }
  let now = Date.parse('2026-01-01T00:00:00.000Z')
  const store = new ApprovalRuleStore({
    ...(persistent ? { storageDir: dir } : {}),
    now: () => new Date(now += 1_000),
  })
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return { dir, store }
}

test('a fresh store starts with the default listing rules and persists them', (t) => {
  const { dir, store } = fixture(t)
  const state = store.listState()

  assert.equal(state.persistent, true)
  assert.deepEqual(state.rules.map(rule => rule.id), DEFAULT_RULE_IDS)
  assert.equal(state.rules.every(rule => rule.enabled), true)
  assert.deepEqual(state.catalog.map(rule => rule.id), RULE_CATALOG.map(rule => rule.id))
  assert.equal(state.totalHits, 0)
  assert.equal(state.error, null)
  assert.equal(JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8')).version, 1)
})

test('auto-approval records per-rule hits and recent activity without recording unrelated calls', (t) => {
  const { store } = fixture(t)

  const rule = store.authorize('plugin_manager', { action: 'list_plugins', target: 'ignored' })
  assert.equal(rule?.id, 'plugin_manager.list_plugins')
  assert.equal(store.authorize('plugin_manager', { action: 'install_bundle' }), undefined)

  const state = store.listState()
  const matched = state.rules.find(item => item.id === 'plugin_manager.list_plugins')
  assert.equal(matched.hits, 1)
  assert.equal(typeof matched.lastHitAt, 'string')
  assert.equal(state.totalHits, 1)
  assert.equal(state.activity.length, 1)
  assert.deepEqual(state.activity[0], {
    ruleId: 'plugin_manager.list_plugins',
    tool: 'plugin_manager',
    action: 'list_plugins',
    at: matched.lastHitAt,
  })
})

test('adding, toggling, and removing a rule changes later decisions and persists', (t) => {
  const { dir, store } = fixture(t)

  store.addRule('plugin_manager.list_version_exemptions')
  assert.equal(
    store.authorize('plugin_manager', { action: 'list_version_exemptions' })?.id,
    'plugin_manager.list_version_exemptions',
  )

  store.setRuleEnabled('plugin_manager.list_version_exemptions', false)
  assert.equal(store.authorize('plugin_manager', { action: 'list_version_exemptions' }), undefined)

  store.setRuleEnabled('plugin_manager.list_version_exemptions', true)
  assert.equal(
    store.authorize('plugin_manager', { action: 'list_version_exemptions' })?.id,
    'plugin_manager.list_version_exemptions',
  )

  store.removeRule('plugin_manager.list_version_exemptions')
  assert.equal(store.authorize('plugin_manager', { action: 'list_version_exemptions' }), undefined)

  const reloaded = new ApprovalRuleStore({ storageDir: dir })
  const state = reloaded.listState()
  assert.equal(state.rules.some(rule => rule.id === 'plugin_manager.list_version_exemptions'), false)
  assert.equal(state.rules.find(rule => rule.id === 'plugin_manager.list_plugins')?.enabled, true)
})

test('reloaded stores keep hit counters and recent activity', (t) => {
  const { dir, store } = fixture(t)
  store.authorize('plugin_manager', { action: 'list_plugins' })

  const reloaded = new ApprovalRuleStore({ storageDir: dir })
  const state = reloaded.listState()
  assert.equal(state.totalHits, 1)
  assert.equal(state.rules.find(rule => rule.id === 'plugin_manager.list_plugins')?.hits, 1)
  assert.equal(state.activity.length, 1)
  assert.equal(state.activity[0].action, 'list_plugins')
})

test('invalid stored state fails closed and can be replaced through a normal mutation', (t) => {
  const { dir, store } = fixture(t, { state: '{"version":1,"rules":[{"id":"unknown"}]}' })

  const initial = store.listState()
  assert.equal(initial.rules.length, 0)
  assert.match(initial.error, /invalid/i)
  assert.equal(store.authorize('plugin_manager', { action: 'list_plugins' }), undefined)

  store.addRule('plugin_manager.list_plugins')
  assert.equal(store.authorize('plugin_manager', { action: 'list_plugins' })?.id, 'plugin_manager.list_plugins')
  assert.equal(store.listState().error, null)
  assert.equal(JSON.parse(readFileSync(join(dir, 'state.json'), 'utf8')).rules.length, 1)
})

test('rule mutation failures use stable error codes and leave state unchanged', (t) => {
  const { store } = fixture(t)

  assert.throws(
    () => store.addRule('plugin_manager.unknown'),
    error => error instanceof ApprovalRuleStoreError && error.code === 'unknown-template',
  )
  assert.throws(
    () => store.addRule('plugin_manager.list_plugins'),
    error => error instanceof ApprovalRuleStoreError && error.code === 'already-added',
  )
  assert.throws(
    () => store.setRuleEnabled('plugin_manager.unknown', true),
    error => error instanceof ApprovalRuleStoreError && error.code === 'unknown-rule',
  )
  assert.throws(
    () => store.setRuleEnabled('plugin_manager.list_plugins', 'yes'),
    error => error instanceof ApprovalRuleStoreError && error.code === 'invalid-enabled',
  )
  assert.throws(
    () => store.removeRule('plugin_manager.unknown'),
    error => error instanceof ApprovalRuleStoreError && error.code === 'unknown-rule',
  )
  assert.deepEqual(store.listState().rules.map(rule => rule.id), DEFAULT_RULE_IDS)
})

test('observes non-catalog plugin_manager requests as disabled exact-call candidates', (t) => {
  const { dir, store } = fixture(t)
  const args = { action: 'set_plugin', target: 'include:cluster-worker', enabled: true }

  store.observeRequest('plugin_manager', args)
  store.observeRequest('plugin_manager', { enabled: true, target: 'include:cluster-worker', action: 'set_plugin' })
  store.observeRequest('plugin_manager', { action: 'list_plugins', target: 'ignored' })

  let state = store.listState()
  assert.equal(state.candidates.length, 1)
  const candidate = state.candidates[0]
  assert.equal(candidate.tool, 'plugin_manager')
  assert.equal(candidate.action, 'set_plugin')
  assert.equal(candidate.risk, 'medium')
  assert.equal(candidate.enabled, false)
  assert.equal(candidate.count, 2)
  assert.equal(store.authorize('plugin_manager', args), undefined)

  store.setCandidateEnabled(candidate.id, true)
  const approved = store.authorize('plugin_manager', {
    enabled: true,
    target: 'include:cluster-worker',
    action: 'set_plugin',
  })
  assert.equal(approved?.id, candidate.id)
  assert.equal(
    store.authorize('plugin_manager', { action: 'set_plugin', target: 'include:cluster-worker', enabled: false }),
    undefined,
  )

  state = store.listState()
  assert.equal(state.candidates[0].hits, 1)
  assert.equal(state.totalHits, 1)
  assert.equal(state.activity[0].ruleId, candidate.id)

  const reloaded = new ApprovalRuleStore({ storageDir: dir })
  const persisted = reloaded.listState()
  assert.equal(persisted.candidates.length, 1)
  assert.equal(persisted.candidates[0].enabled, true)
  assert.equal(persisted.candidates[0].count, 2)
  assert.equal(persisted.candidates[0].hits, 1)
})

test('candidate observation does not overwrite invalid stored state', (t) => {
  const invalid = '{"version":1,"rules":[{"id":"unknown"}]}'
  const { dir, store } = fixture(t, { state: invalid })

  store.observeRequest('plugin_manager', { action: 'set_plugin', target: 'somewhere', enabled: true })

  const state = store.listState()
  assert.equal(state.candidates.length, 0)
  assert.match(state.error, /invalid/i)
  assert.equal(readFileSync(join(dir, 'state.json'), 'utf8'), invalid)
})

test('candidate mutations use stable error codes', (t) => {
  const { store } = fixture(t)
  store.observeRequest('plugin_manager', { action: 'set_plugin', target: 'somewhere', enabled: true })
  const id = store.listState().candidates[0].id

  assert.throws(
    () => store.setCandidateEnabled('candidate.missing', true),
    error => error instanceof ApprovalRuleStoreError && error.code === 'unknown-candidate',
  )
  assert.throws(
    () => store.setCandidateEnabled(id, 'yes'),
    error => error instanceof ApprovalRuleStoreError && error.code === 'invalid-enabled',
  )
})

test('a store without a profile directory keeps working in memory', (t) => {
  const { store } = fixture(t, { persistent: false })
  assert.equal(store.listState().persistent, false)
  assert.equal(store.authorize('plugin_manager', { action: 'list_bundles' })?.id, 'plugin_manager.list_bundles')
  assert.equal(store.listState().totalHits, 1)
})
