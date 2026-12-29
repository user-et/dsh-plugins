import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { encodeJoinCode } from '../src/runtime/scheduler/tailscale.js'
import { hasWorkerJoin, readWorkerJoin, writeWorkerJoin } from '../src/runtime/worker/worker-join-file.js'
import { createWorkerOnboardingHandler, registerWorkerOnboarding } from '../src/runtime/worker/worker-onboarding.js'
import { apply as applyMeta } from '../meta.js'
import { apply as applyPanel } from '../index.js'

const AUTH = { 'x-onboard-auth': 'yes' }
const CODE = encodeJoinCode({ schedulerUrl: 'http://100.64.12.34:3082', token: 'join-secret' })

async function fixture(t, { localControl = true, workerJoinConfigured = false, refreshPageToken, reportWorker } = {}) {
  const profileDir = mkdtempSync(join(tmpdir(), 'dsh-cluster-onboarding-'))
  t.after(() => rmSync(profileDir, { recursive: true, force: true }))
  const connection = {
    requestRejection: ({ headers }) => headers['x-onboard-auth'] === 'yes' ? undefined : 401,
  }
  const { handler } = createWorkerOnboardingHandler({
    profileDir,
    connection,
    isLocalControl: () => localControl,
    workerJoinConfigured,
    refreshPageToken,
    reportWorker,
  })
  const server = createServer((req, res) => { void handler(req, res) })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  t.after(() => new Promise(resolve => {
    server.close(() => resolve())
    server.closeAllConnections?.()
  }))
  const base = `http://127.0.0.1:${server.address().port}`
  return { profileDir, base }
}

async function postJson(base, path, body, headers = AUTH) {
  const response = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
  return { status: response.status, body: await response.json() }
}

test('worker onboarding saves a join code after explicit local-control confirmation and can clear it', async (t) => {
  const { profileDir, base } = await fixture(t)
  assert.equal((await fetch(`${base}/cluster-connect/state`)).status, 401)
  const initial = await (await fetch(`${base}/cluster-connect/state`, { headers: AUTH })).json()
  assert.equal(initial.configured, false)
  assert.equal(initial.localControl, true)
  assert.equal(initial.workerMode, false)

  const blocked = await postJson(base, '/cluster-connect/join', { join: CODE, confirmControl: false })
  assert.equal(blocked.status, 409)
  assert.equal(hasWorkerJoin(profileDir), false)

  const joined = await postJson(base, '/cluster-connect/join', { join: CODE, confirmControl: true })
  assert.equal(joined.status, 200)
  assert.equal(joined.body.configured, true)
  assert.equal(joined.body.localControl, true)
  assert.equal(joined.body.workerMode, false)
  assert.equal(joined.body.restartRequired, true)
  assert.equal(joined.body.schedulerUrl, 'http://100.64.12.34:3082')
  assert.equal(JSON.stringify(joined.body).includes('join-secret'), false)
  assert.equal(readWorkerJoin(profileDir).schedulerUrl, 'http://100.64.12.34:3082')

  const state = await (await fetch(`${base}/cluster-connect/state`, { headers: AUTH })).json()
  assert.equal(state.configured, true)
  assert.equal(state.hasFile, true)

  const left = await postJson(base, '/cluster-connect/leave', {})
  assert.equal(left.status, 200)
  assert.equal(left.body.configured, false)
  assert.equal(left.body.restartRequired, true)
  assert.equal(hasWorkerJoin(profileDir), false)
})

test('worker onboarding refuses malformed join codes and skips confirmation without a local control plane', async (t) => {
  const local = await fixture(t)
  const invalid = await postJson(local.base, '/cluster-connect/join', { join: 'bad', confirmControl: true })
  assert.equal(invalid.status, 400)
  assert.equal(hasWorkerJoin(local.profileDir), false)

  const remote = await fixture(t, { localControl: false })
  const joined = await postJson(remote.base, '/cluster-connect/join', { join: CODE })
  assert.equal(joined.status, 200)
  assert.equal(joined.body.configured, true)
  assert.equal(joined.body.localControl, false)
  assert.equal(joined.body.workerMode, true)
})

test('worker onboarding exposes an authenticated page token refresh endpoint', async (t) => {
  let calls = 0
  const { base } = await fixture(t, {
    refreshPageToken: async () => {
      calls += 1
      return true
    },
  })
  const denied = await postJson(base, '/cluster-connect/page-token', {}, {})
  assert.equal(denied.status, 401)
  const refreshed = await postJson(base, '/cluster-connect/page-token', {})
  assert.equal(refreshed.status, 200)
  assert.equal(refreshed.body.hasToken, true)
  assert.equal(refreshed.body.restartRequired, false)
  assert.equal(calls, 1)
})

test('worker onboarding exposes an authenticated report-once endpoint', async (t) => {
  let calls = 0
  const { base } = await fixture(t, {
    reportWorker: async () => {
      calls += 1
      return { nodeId: 'n1' }
    },
  })
  const denied = await postJson(base, '/cluster-connect/report', {}, {})
  assert.equal(denied.status, 401)
  const reported = await postJson(base, '/cluster-connect/report', {})
  assert.equal(reported.status, 200)
  assert.equal(reported.body.reported, true)
  assert.equal(calls, 1)
})

test('worker join mode makes local meta and panel roles stay off', (t) => {
  const profileDir = mkdtempSync(join(tmpdir(), 'dsh-cluster-worker-mode-'))
  t.after(() => rmSync(profileDir, { recursive: true, force: true }))
  writeWorkerJoin(profileDir, CODE)
  const provided = []
  applyMeta({
    get(name) { return name === 'profileContext' ? { dir: profileDir } : undefined },
    provide(name) { provided.push(name) },
    effect() {},
    logger: { info() {}, warn() {}, error() {} },
  }, {})
  assert.deepEqual(provided, [])

  const injections = []
  applyPanel({
    get(name) { return name === 'profileContext' ? { dir: profileDir } : undefined },
    inject(deps) { injections.push(deps) },
    logger: { info() {}, warn() {}, error() {} },
  }, { schedulerUrl: 'http://control.example', panelToken: 'panel' })
  assert.deepEqual(injections, [['webServer', 'configEditor']])
})

test('worker onboarding route registration mounts only the local connect prefix', () => {
  const routes = []
  const effects = []
  const connection = { requestRejection: () => undefined }
  const ctx = {
    get(name) {
      if (name === 'connection') return connection
      return undefined
    },
    inject(_deps, callback) {
      callback({
        get(name) { return name === 'connection' ? connection : undefined },
        connection,
        webServer: {
          register(route) {
            routes.push(route)
            return () => {}
          },
        },
        effect(fn) {
          const cleanup = fn()
          effects.push(cleanup)
          return cleanup
        },
      })
    },
  }
  registerWorkerOnboarding(ctx, {
    profileDir: '/tmp/dsh-cluster-profile',
    isLocalControl: () => false,
    logger: { warn() {}, info() {} },
  })
  assert.equal(routes.length, 1)
  assert.equal(routes[0].kind, 'prefix')
  assert.equal(routes[0].path, '/cluster-connect')
  assert.equal(typeof routes[0].handler, 'function')
  assert.equal(effects.length, 1)
  assert.equal(typeof effects[0], 'function')
})

test('worker onboarding reports workerMode for a configured non-control worker', async (t) => {
  const remote = await fixture(t, { localControl: false, workerJoinConfigured: true })
  const state = await (await fetch(`${remote.base}/cluster-connect/state`, { headers: AUTH })).json()
  assert.equal(state.workerMode, true)
  assert.equal(state.configured, false)
  assert.equal(state.hasFile, false)
})
