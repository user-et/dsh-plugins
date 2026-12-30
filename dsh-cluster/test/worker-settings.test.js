import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { createWorkerSettingsHandler } from '../src/runtime/panel/worker-settings.js'

const AUTH = { 'x-settings-auth': 'yes' }

async function fixture(t, { config = {}, profileCwd = '/srv/work', entryFound = true } = {}) {
  const entry = {
    options: {
      id: 'cluster-worker',
      name: 'dsh-cluster/worker',
      config: structuredClone(config),
    },
  }
  const editor = {
    edits: [],
    entries() { return entryFound ? [entry] : [] },
    configuration() { return [] },
    async edit(target, change) {
      assert.equal(target, entry)
      const next = change(structuredClone(target.options.config ?? {}), structuredClone(target.options.config ?? {}))
      this.edits.push(next)
      target.options.config = next
    },
  }
  const connection = {
    requestRejection: ({ headers }) => headers['x-settings-auth'] === 'yes' ? undefined : 401,
  }
  const { handler } = createWorkerSettingsHandler({
    configEditor: editor,
    profileContext: { cwd: profileCwd },
    connection,
    logger: { warn() {}, error() {}, info() {} },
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
  return { base: `http://127.0.0.1:${server.address().port}`, editor, entry }
}

async function getJson(base, path, headers = AUTH) {
  const response = await fetch(`${base}${path}`, { headers })
  return { status: response.status, body: await response.json() }
}

async function postJson(base, path, body, headers = AUTH) {
  const response = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
  return { status: response.status, body: await response.json() }
}

test('worker settings returns current values and falls back to worker defaults', async (t) => {
  const configured = await fixture(t, {
    config: {
      allowedRoots: ['/srv/project'],
      maxTasks: 4,
      approvalPolicy: 'never',
      agentPreset: 'default',
      provider: 'deepseek',
      model: 'deepseek-chat',
      nodeId: 'n1',
      pageAccess: { mode: 'off' },
    },
  })
  const current = await getJson(configured.base, '/cluster-worker-config')
  assert.equal(current.status, 200)
  assert.deepEqual(current.body.config, {
    allowedRoots: ['/srv/project'],
    maxTasks: 4,
    approvalPolicy: 'never',
    agentPreset: 'default',
    pageTransport: 'tunnel',
    provider: 'deepseek',
    model: 'deepseek-chat',
  })

  const defaults = await fixture(t, { config: {} })
  const fallback = await getJson(defaults.base, '/cluster-worker-config')
  assert.equal(fallback.status, 200)
  assert.deepEqual(fallback.body.config, {
    allowedRoots: ['/srv/work'],
    maxTasks: 2,
    approvalPolicy: 'ask',
    agentPreset: '',
    pageTransport: 'tunnel',
    provider: '',
    model: '',
  })
})

test('worker settings saves via config editor and preserves unrelated config', async (t) => {
  const { base, editor } = await fixture(t, {
    config: {
      nodeId: 'n1',
      pageAccess: { mode: 'off' },
      capabilities: { tags: ['gpu'] },
    },
  })
  const saved = await postJson(base, '/cluster-worker-config', {
    allowedRoots: ['/srv/work', '/srv/project'],
    maxTasks: 3,
    approvalPolicy: 'never',
    agentPreset: 'default',
    pageTransport: 'websocket',
    provider: 'deepseek',
    model: 'deepseek-chat',
  })
  assert.equal(saved.status, 200)
  assert.equal(saved.body.saved, true)
  assert.equal(saved.body.restartRequired, true)
  assert.equal(editor.edits.length, 1)
  assert.deepEqual(editor.edits[0], {
    nodeId: 'n1',
    pageAccess: { mode: 'off' },
    capabilities: { tags: ['gpu'] },
    allowedRoots: ['/srv/work', '/srv/project'],
    maxTasks: 3,
    approvalPolicy: 'never',
    agentPreset: 'default',
    pageTransport: 'websocket',
    provider: 'deepseek',
    model: 'deepseek-chat',
  })
})

test('worker settings validates roots, limits, approval policy, and provider/model pairing', async (t) => {
  const { base, editor } = await fixture(t)
  const badRoot = await postJson(base, '/cluster-worker-config', {
    allowedRoots: ['relative/path'], maxTasks: 2, approvalPolicy: 'ask', provider: '', model: '',
  })
  assert.equal(badRoot.status, 400)
  const badMax = await postJson(base, '/cluster-worker-config', {
    allowedRoots: ['/srv/work'], maxTasks: 65, approvalPolicy: 'ask', provider: '', model: '',
  })
  assert.equal(badMax.status, 400)
  const badPair = await postJson(base, '/cluster-worker-config', {
    allowedRoots: ['/srv/work'], maxTasks: 2, approvalPolicy: 'ask', provider: 'deepseek', model: '',
  })
  assert.equal(badPair.status, 400)
  const badTransport = await postJson(base, '/cluster-worker-config', {
    pageTransport: 'socket',
  })
  assert.equal(badTransport.status, 400)
  assert.equal(editor.edits.length, 0)
})

test('worker settings requires authentication and reports a missing worker row', async (t) => {
  const { base } = await fixture(t)
  const denied = await getJson(base, '/cluster-worker-config', {})
  assert.equal(denied.status, 401)
  const missing = await fixture(t, { entryFound: false })
  const absent = await getJson(missing.base, '/cluster-worker-config')
  assert.equal(absent.status, 404)
})
