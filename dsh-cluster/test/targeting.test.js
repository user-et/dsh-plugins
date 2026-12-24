import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MetaStore } from '../src/runtime/meta/meta-store.js'
import { ClusterScheduler } from '../src/runtime/scheduler/scheduler.js'
import { normalizeCapabilities, normalizeTaskSpec } from '../src/runtime/common/protocol.js'

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-cluster-targeting-'))
  let now = 30_000
  let seq = 0
  const store = new MetaStore({
    storageDir: dir,
    clock: () => now,
    idGenerator: () => String(++seq),
    leaseDurationMs: 1_000,
    heartbeatTimeoutMs: 500,
  })
  const scheduler = new ClusterScheduler({ meta: store })
  t.after(() => {
    scheduler.stop()
    try { store.close() } catch {}
    rmSync(dir, { recursive: true, force: true })
  })
  return { store, scheduler }
}

function register(store, nodeId, { roots, platform = 'linux', maxTasks = 2 } = {}) {
  store.registerNode({
    nodeId,
    capabilities: { models: [], tools: [], tags: [], roots, hardware: { platform } },
    version: '0.9.0',
    maxTasks,
    load: { queueDepth: 0, cpu: 0.1, memory: 0.1 },
  })
}

test('targetNode restricts dispatch to the selected worker and records the filter', (t) => {
  const { store, scheduler } = fixture(t)
  register(store, 'n1', { roots: ['/srv/a'] })
  register(store, 'n2', { roots: ['/srv/b'] })
  const { task } = store.createCommand({ spec: { prompt: 'targeted', targetNode: 'n2' } })
  assert.equal(scheduler.dispatchPending(), 1)
  assert.equal(store.getTask(task.task_id).target_node, 'n2')
  const decision = store.getTaskDetail(task.task_id).decisions[0]
  assert.deepEqual(decision.candidates, ['n2'])
  const filtered = Object.fromEntries(decision.filtered_out.map(item => [item.node_id, item.reasons]))
  assert.equal(filtered.n1.includes('target:n2'), true)
})

test('cwd filters out nodes whose allowedRoots do not contain the workspace', (t) => {
  const { store, scheduler } = fixture(t)
  register(store, 'n1', { roots: ['/srv/a'] })
  register(store, 'n2', { roots: ['/srv/b'] })
  const { task } = store.createCommand({ spec: { prompt: 'in b', cwd: '/srv/b/project' } })
  assert.equal(scheduler.dispatchPending(), 1)
  assert.equal(store.getTask(task.task_id).target_node, 'n2')
  const decision = store.getTaskDetail(task.task_id).decisions[0]
  const filtered = Object.fromEntries(decision.filtered_out.map(item => [item.node_id, item.reasons]))
  assert.equal(filtered.n1.some(reason => reason.startsWith('workspace:')), true)
})

test('Windows absolute workspaces are scheduled on Windows workers', (t) => {
  const { store, scheduler } = fixture(t)
  register(store, 'linux', { roots: ['/srv/a'], platform: 'linux' })
  register(store, 'windows', { roots: ['C:\\work'], platform: 'win32' })
  const { task } = store.createCommand({ spec: { prompt: 'windows work', cwd: 'C:\\work\\project' } })
  assert.equal(scheduler.dispatchPending(), 1)
  assert.equal(store.getTask(task.task_id).target_node, 'windows')
})

test('target worker and workspace survive task spec normalization', () => {
  const spec = normalizeTaskSpec({ prompt: 'C drive', cwd: 'C:\\work\\project', targetNode: 'windows' })
  assert.equal(spec.targetNode, 'windows')
  assert.equal(spec.cwd, 'C:\\work\\project')
  const caps = normalizeCapabilities({ roots: ['/srv/a', 'C:\\work'], hardware: { platform: 'win32' } })
  assert.deepEqual(caps.roots, ['/srv/a', 'C:\\work'])
  assert.throws(
    () => normalizeCapabilities({ roots: ['relative/path'] }),
    /absolute path/,
  )
})

test('dispatchTask enforces the target node and allowed workspace independently of scheduling', (t) => {
  const { store } = fixture(t)
  register(store, 'n1', { roots: ['/srv/a'] })
  register(store, 'n2', { roots: ['/srv/b'] })
  const decision = {
    candidates: ['n1', 'n2'],
    filtered_out: [],
    scores: {
      n1: { score: 0.1, load: 0.1, queue: 0, affinity: 0 },
      n2: { score: 0.2, load: 0.2, queue: 0, affinity: 0 },
    },
    chosen_node: 'n1',
    reason: 'test decision',
  }
  const targeted = store.createCommand({ spec: { prompt: 'targeted', targetNode: 'n2' } })
  assert.throws(
    () => store.dispatchTask({ taskId: targeted.task.task_id, nodeId: 'n1', decision }),
    /targets node n2/,
  )
  const workspace = store.createCommand({ spec: { prompt: 'workspace', cwd: '/srv/b/project' } })
  assert.throws(
    () => store.dispatchTask({ taskId: workspace.task.task_id, nodeId: 'n1', decision }),
    /does not allow workspace/,
  )
})

test('follow-ups inherit the target worker and workspace from the previous session task', (t) => {
  const { store } = fixture(t)
  register(store, 'n2', { roots: ['/srv/b'] })
  const first = store.createCommand({
    spec: { prompt: 'first', targetNode: 'n2', cwd: '/srv/b/project' },
  })
  const followUp = store.createCommand({
    sessionId: first.session.session_id,
    spec: { prompt: 'follow-up' },
  })
  assert.equal(followUp.task.spec.targetNode, 'n2')
  assert.equal(followUp.task.spec.cwd, '/srv/b/project')
})

test('a targeted task waits when the target worker is offline', (t) => {
  const { store, scheduler } = fixture(t)
  register(store, 'n1', { roots: ['/srv/a'] })
  register(store, 'n2', { roots: ['/srv/b'] })
  store.setNodeStatus({ nodeId: 'n2', status: 'offline' })
  const { task } = store.createCommand({ spec: { prompt: 'wait for n2', targetNode: 'n2' } })
  assert.equal(scheduler.dispatchPending(), 0)
  const queued = store.getTask(task.task_id)
  assert.equal(queued.status, 'queued')
  assert.equal(queued.waiting.chosen_node, null)
  const filtered = queued.waiting.filtered_out.find(item => item.node_id === 'n1')
  assert.equal(filtered.reasons.includes('target:n2'), true)
})

test('resumeDshSessionId is preserved in specs and inherited by session follow-ups', (t) => {
  const spec = normalizeTaskSpec({ prompt: 'continue local', resumeDshSessionId: 'local-session-1' })
  assert.equal(spec.resumeDshSessionId, 'local-session-1')
  const { store } = fixture(t)
  register(store, 'n2', { roots: ['/srv/b'] })
  const first = store.createCommand({
    spec: { prompt: 'continue', targetNode: 'n2', cwd: '/srv/b', resumeDshSessionId: 'local-session-1' },
  })
  const followUp = store.createCommand({
    sessionId: first.session.session_id,
    spec: { prompt: 'follow-up' },
  })
  assert.equal(followUp.task.spec.resumeDshSessionId, 'local-session-1')
})
