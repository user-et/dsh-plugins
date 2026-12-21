import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ApprovalRuleStore } from '../store.js'
import { createApprovalRulesHttpHandler } from '../http.js'

const AUTH = { 'x-panel-auth': 'yes' }

async function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-approval-rules-http-'))
  let now = Date.parse('2026-01-01T00:00:00.000Z')
  const store = new ApprovalRuleStore({
    storageDir: dir,
    now: () => new Date(now += 1_000),
  })
  const connection = {
    requestRejection: ({ headers }) => headers['x-panel-auth'] === 'yes' ? undefined : 401,
  }
  const handler = createApprovalRulesHttpHandler({ store, connection })
  const server = createServer((req, res) => { void handler(req, res) })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const base = `http://127.0.0.1:${server.address().port}`
  t.after(async () => {
    await new Promise(resolve => {
      server.close(() => resolve())
      server.closeAllConnections?.()
    })
    rmSync(dir, { recursive: true, force: true })
  })
  return { base, store }
}

async function request(base, path, { method = 'GET', body, headers = {}, auth = true } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(auth ? AUTH : {}),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
      ...headers,
    },
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  })
  let parsed = null
  try { parsed = await response.json() } catch {}
  return { status: response.status, body: parsed }
}

const rulePath = id => `/approval-rules/rules/${encodeURIComponent(id)}`

test('returns the persisted rule state to an authenticated client', async (t) => {
  const { base } = await fixture(t)
  const result = await request(base, '/approval-rules/state')

  assert.equal(result.status, 200)
  assert.equal(result.body.persistent, true)
  assert.deepEqual(result.body.rules.map(rule => rule.id), [
    'plugin_manager.list_plugins',
    'plugin_manager.list_bundles',
  ])
  assert.equal(result.body.totalHits, 0)
})

test('adds, toggles, and removes a rule through the management API', async (t) => {
  const { base, store } = await fixture(t)

  const added = await request(base, '/approval-rules/rules', {
    method: 'POST',
    body: { template: 'plugin_manager.list_version_exemptions' },
  })
  assert.equal(added.status, 200)
  assert.equal(
    added.body.rules.some(rule => rule.id === 'plugin_manager.list_version_exemptions'),
    true,
  )
  assert.equal(store.authorize('plugin_manager', { action: 'list_version_exemptions' })?.id,
    'plugin_manager.list_version_exemptions')

  const disabled = await request(base, `${rulePath('plugin_manager.list_version_exemptions')}/enabled`, {
    method: 'POST',
    body: { enabled: false },
  })
  assert.equal(disabled.status, 200)
  assert.equal(
    disabled.body.rules.find(rule => rule.id === 'plugin_manager.list_version_exemptions')?.enabled,
    false,
  )
  assert.equal(store.authorize('plugin_manager', { action: 'list_version_exemptions' }), undefined)

  const removed = await request(base, rulePath('plugin_manager.list_version_exemptions'), { method: 'DELETE' })
  assert.equal(removed.status, 200)
  assert.equal(
    removed.body.rules.some(rule => rule.id === 'plugin_manager.list_version_exemptions'),
    false,
  )
})

test('rejects unauthenticated reads and writes before a rule can change', async (t) => {
  const { base, store } = await fixture(t)

  const read = await request(base, '/approval-rules/state', { auth: false })
  assert.equal(read.status, 401)

  const write = await request(base, '/approval-rules/rules', {
    method: 'POST',
    auth: false,
    body: { template: 'plugin_manager.list_version_exemptions' },
  })
  assert.equal(write.status, 401)
  assert.equal(
    store.listState().rules.some(rule => rule.id === 'plugin_manager.list_version_exemptions'),
    false,
  )
})

test('rejects cross-origin mutations while accepting same-origin ones', async (t) => {
  const { base, store } = await fixture(t)

  const crossOrigin = await request(base, '/approval-rules/rules', {
    method: 'POST',
    body: { template: 'plugin_manager.list_version_exemptions' },
    headers: { origin: 'http://evil.example' },
  })
  assert.equal(crossOrigin.status, 403)
  assert.equal(
    store.listState().rules.some(rule => rule.id === 'plugin_manager.list_version_exemptions'),
    false,
  )

  const sameOrigin = await request(base, '/approval-rules/rules', {
    method: 'POST',
    body: { template: 'plugin_manager.list_version_exemptions' },
    headers: { origin: base },
  })
  assert.equal(sameOrigin.status, 200)
})

test('maps malformed requests and unknown rules to stable client errors', async (t) => {
  const { base } = await fixture(t)

  const malformed = await request(base, '/approval-rules/rules', {
    method: 'POST',
    body: '{',
  })
  assert.equal(malformed.status, 400)

  const unknownTemplate = await request(base, '/approval-rules/rules', {
    method: 'POST',
    body: { template: 'plugin_manager.unknown' },
  })
  assert.equal(unknownTemplate.status, 400)
  assert.equal(unknownTemplate.body.error, 'unknown-template')

  const duplicate = await request(base, '/approval-rules/rules', {
    method: 'POST',
    body: { template: 'plugin_manager.list_plugins' },
  })
  assert.equal(duplicate.status, 409)
  assert.equal(duplicate.body.error, 'already-added')

  const unknownRule = await request(base, `${rulePath('plugin_manager.unknown')}/enabled`, {
    method: 'POST',
    body: { enabled: true },
  })
  assert.equal(unknownRule.status, 404)
  assert.equal(unknownRule.body.error, 'unknown-rule')

  const invalidEnabled = await request(base, `${rulePath('plugin_manager.list_plugins')}/enabled`, {
    method: 'POST',
    body: { enabled: 'yes' },
  })
  assert.equal(invalidEnabled.status, 400)

  const wrongMethod = await request(base, '/approval-rules/state', { method: 'POST', body: {} })
  assert.equal(wrongMethod.status, 405)
})

test('lists observed candidates with risk and toggles them through the management API', async (t) => {
  const { base, store } = await fixture(t)
  const args = { action: 'set_plugin', target: 'include:cluster-worker', enabled: true }
  store.observeRequest('plugin_manager', args)

  const initial = await request(base, '/approval-rules/state')
  assert.equal(initial.status, 200)
  assert.equal(initial.body.candidates.length, 1)
  const candidate = initial.body.candidates[0]
  assert.equal(candidate.action, 'set_plugin')
  assert.equal(candidate.risk, 'medium')
  assert.equal(candidate.enabled, false)
  assert.equal(candidate.count, 1)

  const candidatePath = `/approval-rules/candidates/${encodeURIComponent(candidate.id)}/enabled`
  const toggled = await request(base, candidatePath, {
    method: 'POST',
    body: { enabled: true },
  })
  assert.equal(toggled.status, 200)
  assert.equal(toggled.body.candidates[0].enabled, true)
  assert.equal(store.authorize('plugin_manager', args)?.id, candidate.id)

  const crossOrigin = await request(base, candidatePath, {
    method: 'POST',
    body: { enabled: false },
    headers: { origin: 'http://evil.example' },
  })
  assert.equal(crossOrigin.status, 403)
  assert.equal(store.listState().candidates[0].enabled, true)

  const unknown = await request(base, '/approval-rules/candidates/candidate.missing/enabled', {
    method: 'POST',
    body: { enabled: true },
  })
  assert.equal(unknown.status, 404)
  assert.equal(unknown.body.error, 'unknown-candidate')

  const invalidEnabled = await request(base, candidatePath, {
    method: 'POST',
    body: { enabled: 'yes' },
  })
  assert.equal(invalidEnabled.status, 400)
})

test('state reads include hits and recent auto-approval records', async (t) => {
  const { base, store } = await fixture(t)
  store.authorize('plugin_manager', { action: 'list_bundles' })

  const result = await request(base, '/approval-rules/state')

  assert.equal(result.status, 200)
  assert.equal(result.body.totalHits, 1)
  assert.equal(
    result.body.rules.find(rule => rule.id === 'plugin_manager.list_bundles')?.hits,
    1,
  )
  assert.deepEqual(result.body.activity[0], {
    ruleId: 'plugin_manager.list_bundles',
    tool: 'plugin_manager',
    action: 'list_bundles',
    at: result.body.activity[0].at,
  })
})
