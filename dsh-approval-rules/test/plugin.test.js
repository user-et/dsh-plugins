import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../index.js'
import { ApprovalRuleStore } from '../src/runtime/approval/store.js'

function createHarness({
  web = false,
  permissionPreset,
  permissionPresetsError = false,
  profileDir,
  profileContext,
} = {}) {
  const listeners = new Map()
  const effects = []
  const routes = []
  const webServices = web ? {
    webServer: {
      register(route) {
        const registered = { ...route, disposed: false }
        routes.push(registered)
        return () => { registered.disposed = true }
      },
    },
    connection: { requestRejection: () => undefined },
  } : undefined
  const permissionPresets = permissionPreset !== undefined || permissionPresetsError
    ? {
        current() {
          if (permissionPresetsError) throw new Error('permission preset unavailable')
          return permissionPreset
        },
      }
    : undefined
  const ctx = {
    get(name) {
      if (name === 'permissionPresets') return permissionPresets
      if (name === 'profileContext') {
        return profileContext ?? (profileDir === undefined ? undefined : { dir: profileDir })
      }
      return undefined
    },
    inject(names, callback) {
      if (webServices !== undefined && names.every(name => name in webServices)) {
        callback({
          webServer: webServices.webServer,
          connection: webServices.connection,
          effect(callback) {
            const cleanup = callback()
            effects.push(cleanup)
            return cleanup
          },
        })
      }
      return { dispose() {} }
    },
    effect(callback) {
      const cleanup = callback()
      effects.push(cleanup)
      return cleanup
    },
    on(event, listener, options) {
      const list = listeners.get(event) ?? []
      if (options?.prepend) list.unshift(listener)
      else list.push(listener)
      listeners.set(event, list)
      return () => {
        const index = list.indexOf(listener)
        if (index >= 0) list.splice(index, 1)
      }
    },
  }

  const listenerFor = (event) => {
    const first = listeners.get(event)?.[0]
    assert.equal(typeof first, 'function', `no listener registered for ${event}`)
    return first
  }

  return {
    ctx,
    routes,
    async preExecute(exec, decision = { kind: 'allow' }) {
      let nextCalls = 0
      const result = await listenerFor('tools/pre-execute')(exec, () => {
        nextCalls += 1
        return decision
      })
      return { decision: result, nextCalls }
    },
    async approval(request, human = 'rejected') {
      let nextCalls = 0
      const outcome = await listenerFor('approval/request')(request, () => {
        nextCalls += 1
        return Promise.resolve(human)
      })
      return { outcome, nextCalls }
    },
    async result(exec) {
      for (const handler of listeners.get('tools/result') ?? []) await handler(exec, {})
    },
    dispose() {
      while (effects.length > 0) effects.pop()?.()
    },
  }
}

const agent = (id) => ({ id, session: { id: `session-${id}` } })
const execution = (owner, callId, name, args) => ({ agent: owner, callId, name, arguments: args })
const approvalRequest = (owner, callId, toolName) => ({ agent: owner, callId, toolName, reason: 'approval needed' })

test('capturing a call does not change the pre-execute decision', async () => {
  const harness = createHarness()
  apply(harness.ctx)
  const owner = agent('a')
  const downstream = { kind: 'allow' }

  const result = await harness.preExecute(
    execution(owner, 'call-1', 'plugin_manager', { action: 'list_plugins' }),
    downstream,
  )

  assert.deepEqual(result.decision, downstream)
  assert.equal(result.nextCalls, 1)
})

test('auto-approves captured plugin_manager listing calls', async () => {
  const harness = createHarness()
  apply(harness.ctx)
  const owner = agent('a')

  for (const action of ['list_plugins', 'list_bundles']) {
    const callId = `call-${action}`
    await harness.preExecute(
      execution(owner, callId, 'plugin_manager', { action, offset: 0, limit: 25 }),
    )

    const result = await harness.approval(approvalRequest(owner, callId, 'plugin_manager'))

    assert.equal(result.outcome, 'allowed-once', action)
    assert.equal(result.nextCalls, 0, action)
  }
})

test('delegates other plugin_manager actions and uncaptured calls', async () => {
  const harness = createHarness()
  apply(harness.ctx)
  const owner = agent('a')
  await harness.preExecute(
    execution(owner, 'call-install', 'plugin_manager', { action: 'install_bundle', target: 'some-bundle' }),
  )

  const action = await harness.approval(approvalRequest(owner, 'call-install', 'plugin_manager'), 'rejected')
  assert.equal(action.outcome, 'rejected')
  assert.equal(action.nextCalls, 1)

  const uncaptured = await harness.approval(approvalRequest(owner, 'call-missing', 'plugin_manager'), 'rejected')
  assert.equal(uncaptured.outcome, 'rejected')
  assert.equal(uncaptured.nextCalls, 1)
})

test('leaves the opt-in version-exemption template delegated until it is added', async () => {
  const harness = createHarness()
  apply(harness.ctx)
  const owner = agent('a')
  await harness.preExecute(
    execution(owner, 'call-exemptions', 'plugin_manager', { action: 'list_version_exemptions' }),
  )

  const result = await harness.approval(
    approvalRequest(owner, 'call-exemptions', 'plugin_manager'),
    'rejected',
  )

  assert.equal(result.outcome, 'rejected')
  assert.equal(result.nextCalls, 1)
})

test('defers every approval request when the session uses the official Auto review preset', async () => {
  const harness = createHarness({ permissionPreset: 'auto' })
  apply(harness.ctx)
  const owner = agent('a')
  await harness.preExecute(
    execution(owner, 'call-auto', 'plugin_manager', { action: 'list_plugins' }),
  )

  const result = await harness.approval(
    approvalRequest(owner, 'call-auto', 'plugin_manager'),
    'rejected',
  )

  assert.equal(result.outcome, 'rejected')
  assert.equal(result.nextCalls, 1)
})

test('defers when the permission preset cannot be resolved', async () => {
  const harness = createHarness({ permissionPresetsError: true })
  apply(harness.ctx)
  const owner = agent('a')
  await harness.preExecute(
    execution(owner, 'call-unreadable', 'plugin_manager', { action: 'list_plugins' }),
  )

  const result = await harness.approval(
    approvalRequest(owner, 'call-unreadable', 'plugin_manager'),
    'rejected',
  )

  assert.equal(result.outcome, 'rejected')
  assert.equal(result.nextCalls, 1)
})

test('records a non-catalog plugin_manager request as a disabled candidate', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-approval-rules-plugin-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const harness = createHarness({ profileDir: dir })
  apply(harness.ctx)
  const owner = agent('a')
  const args = { action: 'set_plugin', target: 'include:cluster-worker', enabled: true }
  await harness.preExecute(execution(owner, 'call-set', 'plugin_manager', args))

  const result = await harness.approval(
    approvalRequest(owner, 'call-set', 'plugin_manager'),
    'rejected',
  )

  assert.equal(result.outcome, 'rejected')
  assert.equal(result.nextCalls, 1)
  const state = JSON.parse(readFileSync(join(dir, 'approval-rules', 'state.json'), 'utf8'))
  const candidates = Object.values(state.candidates)
  assert.equal(candidates.length, 1)
  assert.equal(candidates[0].action, 'set_plugin')
  assert.equal(candidates[0].enabled, false)
  assert.equal(candidates[0].count, 1)
})

test('persists approval-rule state under DSH_HOME storages by plugin and profile', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-approval-rules-plugin-storage-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const profileDir = join(home, 'profiles', 'web')
  mkdirSync(profileDir, { recursive: true })
  const harness = createHarness({ profileContext: { dir: profileDir, home, name: 'web' } })
  apply(harness.ctx)
  const owner = agent('a')
  const args = { action: 'set_plugin', target: 'include:storage-test', enabled: true }
  await harness.preExecute(execution(owner, 'call-storage', 'plugin_manager', args))

  const result = await harness.approval(
    approvalRequest(owner, 'call-storage', 'plugin_manager'),
    'rejected',
  )

  assert.equal(result.nextCalls, 1)
  const state = JSON.parse(readFileSync(
    join(home, 'storages', 'dsh-approval-rules', 'web', 'state.json'),
    'utf8',
  ))
  assert.equal(Object.keys(state.candidates).length, 1)
  assert.equal(existsSync(join(profileDir, 'approval-rules', 'state.json')), false)
})

test('migrates legacy approval-rule state into storages and keeps the legacy file', async (t) => {
  const home = mkdtempSync(join(tmpdir(), 'dsh-approval-rules-plugin-migrate-'))
  t.after(() => rmSync(home, { recursive: true, force: true }))
  const profileDir = join(home, 'profiles', 'web')
  const legacyDir = join(profileDir, 'approval-rules')
  mkdirSync(legacyDir, { recursive: true })
  const legacy = new ApprovalRuleStore({ storageDir: legacyDir })
  legacy.addRule('plugin_manager.list_version_exemptions')
  legacy.observeRequest('plugin_manager', {
    action: 'set_plugin',
    target: 'include:legacy-candidate',
    enabled: true,
  })
  const legacyBefore = readFileSync(join(legacyDir, 'state.json'), 'utf8')
  const harness = createHarness({ profileContext: { dir: profileDir, home, name: 'web' } })
  apply(harness.ctx)

  const state = JSON.parse(readFileSync(
    join(home, 'storages', 'dsh-approval-rules', 'web', 'state.json'),
    'utf8',
  ))
  assert.ok(state.rules.some(rule => rule.id === 'plugin_manager.list_version_exemptions'))
  assert.equal(Object.keys(state.candidates).length, 1)
  assert.equal(readFileSync(join(legacyDir, 'state.json'), 'utf8'), legacyBefore)
})

test('does not observe a request while the session is in Auto mode', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-approval-rules-plugin-auto-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const harness = createHarness({ profileDir: dir, permissionPreset: 'auto' })
  apply(harness.ctx)
  const owner = agent('a')
  await harness.preExecute(
    execution(owner, 'call-auto-set', 'plugin_manager', {
      action: 'set_plugin',
      target: 'include:cluster-worker',
      enabled: true,
    }),
  )

  const result = await harness.approval(
    approvalRequest(owner, 'call-auto-set', 'plugin_manager'),
    'rejected',
  )

  assert.equal(result.outcome, 'rejected')
  assert.equal(result.nextCalls, 1)
  const state = JSON.parse(readFileSync(join(dir, 'approval-rules', 'state.json'), 'utf8'))
  assert.equal(Object.keys(state.candidates).length, 0)
})

test('still auto-approves when a non-Auto permission preset is selected', async () => {
  const harness = createHarness({ permissionPreset: 'workspace-write' })
  apply(harness.ctx)
  const owner = agent('a')
  await harness.preExecute(
    execution(owner, 'call-normal', 'plugin_manager', { action: 'list_plugins' }),
  )

  const result = await harness.approval(
    approvalRequest(owner, 'call-normal', 'plugin_manager'),
    'rejected',
  )

  assert.equal(result.outcome, 'allowed-once')
  assert.equal(result.nextCalls, 0)
})

test('registers its management route when the web services are present', () => {
  const harness = createHarness({ web: true })
  apply(harness.ctx)

  assert.equal(harness.routes.length, 1)
  assert.equal(harness.routes[0].kind, 'prefix')
  assert.equal(harness.routes[0].path, '/approval-rules')
  assert.equal(harness.routes[0].auth, 'required')
  assert.equal(typeof harness.routes[0].handler, 'function')

  harness.dispose()
  assert.equal(harness.routes[0].disposed, true)
})

test('auto-approves listing calls carrying unrelated extra arguments', async () => {
  const harness = createHarness()
  apply(harness.ctx)
  const owner = agent('a')
  await harness.preExecute(
    execution(owner, 'call-extra', 'plugin_manager', { action: 'list_plugins', target: 'unrelated' }),
  )

  const result = await harness.approval(approvalRequest(owner, 'call-extra', 'plugin_manager'), 'rejected')

  assert.equal(result.outcome, 'allowed-once')
  assert.equal(result.nextCalls, 0)
})

test('does not reuse captured arguments for another agent', async () => {
  const harness = createHarness()
  apply(harness.ctx)
  const capturedFor = agent('a')
  const other = agent('b')
  await harness.preExecute(
    execution(capturedFor, 'call-1', 'plugin_manager', { action: 'list_plugins' }),
  )

  const result = await harness.approval(approvalRequest(other, 'call-1', 'plugin_manager'), 'rejected')

  assert.equal(result.outcome, 'rejected')
  assert.equal(result.nextCalls, 1)
})

test('forgets arguments after the tool result so stale entries cannot approve later calls', async () => {
  const harness = createHarness()
  apply(harness.ctx)
  const owner = agent('a')
  const call = execution(owner, 'call-1', 'plugin_manager', { action: 'list_plugins' })
  await harness.preExecute(call)

  await harness.result(call)

  const result = await harness.approval(approvalRequest(owner, 'call-1', 'plugin_manager'), 'rejected')
  assert.equal(result.outcome, 'rejected')
  assert.equal(result.nextCalls, 1)
})

test('removes its listeners when the plugin unloads', async () => {
  const harness = createHarness()
  apply(harness.ctx)
  const owner = agent('a')
  await harness.preExecute(execution(owner, 'call-1', 'plugin_manager', { action: 'list_plugins' }))

  harness.dispose()

  await assert.rejects(harness.approval(approvalRequest(owner, 'call-1', 'plugin_manager')), /no listener registered/)
})
