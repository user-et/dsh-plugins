import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { MetaStore } from '../src/runtime/meta/meta-store.js'
import { ProtocolError } from '../src/runtime/common/protocol.js'

function fixture(t, overrides = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-cluster-meta-'))
  let now = 10_000
  let seq = 0
  const store = new MetaStore({
    storageDir: dir,
    clock: () => now,
    idGenerator: () => String(++seq),
    leaseDurationMs: 1_000,
    heartbeatTimeoutMs: 500,
    ...overrides,
  })
  t.after(() => {
    try { store.close() } catch {}
    rmSync(dir, { recursive: true, force: true })
  })
  return {
    store,
    dir,
    advance(ms) { now += ms },
    now: () => now,
  }
}

const node = (nodeId, extra = {}) => ({
  nodeId,
  capabilities: { models: ['deepseek/deepseek-chat'], tools: ['bash'], tags: ['linux'] },
  version: '0.1.0',
  maxTasks: 2,
  load: { queueDepth: 0, cpu: 0.1, memory: 0.2 },
  ...extra,
})

const command = (prompt, extra = {}) => ({
  spec: { prompt },
  ...extra,
})

function registerNodeForTest(store, nodeId = 'n1') {
  return store.registerNode({
    nodeId,
    capabilities: { models: [], tools: [], tags: [] },
    version: '0.1.0',
    maxTasks: 2,
  })
}

test('createCommand queues a session/task and persists across reopen', (t) => {
  const { store, dir } = fixture(t)
  const { session, task } = store.createCommand({
    spec: { prompt: 'summarize the workspace' },
  })
  assert.equal(session.status, 'pending')
  assert.equal(task.status, 'queued')
  assert.equal(task.attempt, 0)
  assert.equal(task.lease_epoch, 0)
  assert.equal(store.listSchedulableTasks().length, 1)
  assert.equal(store.listSchedulableTasks()[0].task.spec.prompt, 'summarize the workspace')

  store.close()
  const reopened = new MetaStore({
    storageDir: dir,
    clock: () => 10_000,
    leaseDurationMs: 1_000,
    heartbeatTimeoutMs: 500,
  })
  try {
    const saved = reopened.getTask(task.task_id)
    assert.equal(saved.status, 'queued')
    assert.equal(saved.session_id, session.session_id)
    assert.equal(reopened.getSnapshot().tasks.length, 1)
  } finally {
    reopened.close()
  }
})

test('register -> dispatch -> claim -> worker events -> complete with idempotency', (t) => {
  const { store } = fixture(t)
  const { session, task } = store.createCommand(command('do the thing'))
  store.registerNode(node('n1'))
  assert.equal(store.getNodes()[0].status, 'online')
  assert.equal(store.getNodes()[0].active_leases, 0)

  const decision = {
    candidates: ['n1'],
    filtered_out: [{ node_id: 'n2', reasons: ['offline'] }],
    scores: { n1: { score: 0.15, load: 0.1, queue: 0, affinity: 0 } },
    chosen_node: 'n1',
    reason: 'lowest score',
  }
  const dispatched = store.dispatchTask({ taskId: task.task_id, nodeId: 'n1', decision })
  assert.equal(dispatched.status, 'dispatched')
  assert.equal(dispatched.lease_epoch, 1)
  assert.equal(dispatched.target_node, 'n1')
  assert.equal(store.getSession(session.session_id).owner_node, 'n1')
  assert.equal(store.listSchedulableTasks().length, 0)
  assert.equal(store.getNodes()[0].active_leases, 1)
  assert.equal(store.getTaskDetail(task.task_id).decisions[0].chosen_node, 'n1')

  const claimed = store.claimTasks({ nodeId: 'n1', limit: 1 })
  assert.equal(claimed.length, 1)
  assert.equal(claimed[0].task_id, task.task_id)
  assert.equal(claimed[0].spec.prompt, 'do the thing')
  assert.equal(store.getTask(task.task_id).status, 'running')
  assert.equal(store.getSession(session.session_id).status, 'running')

  const evt = {
    client_event_id: 'e1',
    type: 'session/summary',
    payload: { kind: 'assistant', text: 'working' },
  }
  assert.deepEqual(
    store.appendWorkerEvents({ nodeId: 'n1', taskId: task.task_id, leaseEpoch: 1, events: [evt] }),
    { accepted: 1, duplicates: 0 },
  )
  assert.deepEqual(
    store.appendWorkerEvents({ nodeId: 'n1', taskId: task.task_id, leaseEpoch: 1, events: [evt] }),
    { accepted: 0, duplicates: 1 },
  )

  const completed = store.completeTask({
    nodeId: 'n1',
    taskId: task.task_id,
    leaseEpoch: 1,
    outcome: 'succeeded',
    summary: 'done',
  })
  assert.equal(completed.task.status, 'succeeded')
  assert.equal(completed.task.result_summary, 'done')
  assert.equal(completed.idempotent, false)
  assert.equal(store.getSession(session.session_id).status, 'completed')

  const again = store.completeTask({
    nodeId: 'n1',
    taskId: task.task_id,
    leaseEpoch: 1,
    outcome: 'succeeded',
    summary: 'done',
  })
  assert.equal(again.idempotent, true)
  const detail = store.getTaskDetail(task.task_id)
  assert.equal(detail.events.filter(e => e.type === 'task/succeeded').length, 1)
  assert.equal(detail.events.filter(e => e.type === 'session/summary').length, 1)
  assert.equal(detail.leases[0].status, 'completed')
})

test('same-session tasks are serialized and queued tasks run after completion', (t) => {
  const { store } = fixture(t)
  store.registerNode(node('n1'))
  const first = store.createCommand(command('first'))
  const second = store.createCommand(command('second', { sessionId: first.session.session_id }))
  assert.equal(store.listSchedulableTasks().length, 1)
  assert.equal(store.listSchedulableTasks()[0].task.task_id, first.task.task_id)

  store.dispatchTask({
    taskId: first.task.task_id,
    nodeId: 'n1',
    decision: { candidates: ['n1'], filtered_out: [], scores: {}, chosen_node: 'n1', reason: 'test' },
  })
  assert.equal(store.listSchedulableTasks().length, 0)
  store.claimTasks({ nodeId: 'n1', limit: 1 })
  store.completeTask({
    nodeId: 'n1', taskId: first.task.task_id, leaseEpoch: 1,
    outcome: 'succeeded', summary: 'first done',
  })
  const next = store.listSchedulableTasks()
  assert.equal(next.length, 1)
  assert.equal(next[0].task.task_id, second.task.task_id)
})

test('lease expiry retries the task and rejects the old epoch', (t) => {
  const { store, advance } = fixture(t)
  store.registerNode(node('n1'))
  store.registerNode(node('n2'))
  const { session, task } = store.createCommand(command('long task'))
  store.dispatchTask({
    taskId: task.task_id, nodeId: 'n1',
    decision: { candidates: ['n1'], filtered_out: [], scores: {}, chosen_node: 'n1', reason: 'test' },
  })
  store.claimTasks({ nodeId: 'n1', limit: 1 })
  advance(1_001)
  store.heartbeatNode({ nodeId: 'n2', load: { queueDepth: 0, cpu: 0.1, memory: 0.1 }, runningTasks: [] })

  const swept = store.sweep()
  assert.equal(swept.retriedTasks, 1)
  assert.equal(store.getTask(task.task_id).status, 'retrying')
  assert.equal(store.getTask(task.task_id).attempt, 1)
  assert.equal(store.getSession(session.session_id).owner_node, null)
  assert.equal(store.getSession(session.session_id).status, 'unassigned')
  assert.equal(store.listSchedulableTasks().length, 1)

  store.dispatchTask({
    taskId: task.task_id, nodeId: 'n2',
    decision: { candidates: ['n2'], filtered_out: [], scores: {}, chosen_node: 'n2', reason: 'test' },
  })
  assert.equal(store.getTask(task.task_id).lease_epoch, 2)
  assert.throws(
    () => store.completeTask({
      nodeId: 'n1', taskId: task.task_id, leaseEpoch: 1,
      outcome: 'succeeded', summary: 'stale',
    }),
    (error) => error instanceof ProtocolError && error.status === 409 && error.code === 'stale-lease',
  )
  assert.throws(
    () => store.appendWorkerEvents({
      nodeId: 'n1', taskId: task.task_id, leaseEpoch: 1,
      events: [{ client_event_id: 'late', type: 'session/summary', payload: {} }],
    }),
    (error) => error instanceof ProtocolError && error.code === 'stale-lease',
  )
})

test('heartbeat renews running leases; stale nodes go offline', (t) => {
  const { store, advance } = fixture(t)
  store.registerNode(node('n1'))
  const { task } = store.createCommand(command('renew me'))
  store.dispatchTask({
    taskId: task.task_id, nodeId: 'n1',
    decision: { candidates: ['n1'], filtered_out: [], scores: {}, chosen_node: 'n1', reason: 'test' },
  })
  store.claimTasks({ nodeId: 'n1', limit: 1 })
  advance(900)
  store.heartbeatNode({
    nodeId: 'n1',
    load: { queueDepth: 1, cpu: 0.2, memory: 0.2 },
    runningTasks: [{ task_id: task.task_id, lease_epoch: 1 }],
  })
  advance(200)
  const before = store.sweep()
  assert.equal(before.retriedTasks, 0)
  assert.equal(store.getTask(task.task_id).status, 'running')

  advance(1_000)
  const after = store.sweep()
  assert.equal(after.offlineNodes >= 1, true)
  assert.equal(store.getTask(task.task_id).status, 'retrying')
  assert.equal(store.getNodes()[0].status, 'offline')
})

test('artifacts are content-addressed and idempotent; completion references them', (t) => {
  const { store } = fixture(t)
  store.registerNode(node('n1'))
  const { task } = store.createCommand(command('make an artifact'))
  store.dispatchTask({
    taskId: task.task_id, nodeId: 'n1',
    decision: { candidates: ['n1'], filtered_out: [], scores: {}, chosen_node: 'n1', reason: 'test' },
  })
  store.claimTasks({ nodeId: 'n1', limit: 1 })
  const first = store.saveArtifact({
    nodeId: 'n1', taskId: task.task_id, leaseEpoch: 1,
    kind: 'session-log', name: 'session.json', data: Buffer.from('{"ok":true}'),
  })
  assert.equal(first.created, true)
  const second = store.saveArtifact({
    nodeId: 'n1', taskId: task.task_id, leaseEpoch: 1,
    kind: 'session-log', name: 'session.json', data: Buffer.from('{"ok":true}'),
  })
  assert.equal(second.created, false)
  assert.equal(second.artifact.artifact_id, first.artifact.artifact_id)
  assert.equal(second.artifact.size, 11)
  assert.equal(second.artifact.uri, `artifacts/${first.artifact.artifact_id}`)

  const completed = store.completeTask({
    nodeId: 'n1', taskId: task.task_id, leaseEpoch: 1,
    outcome: 'succeeded', summary: 'done', artifacts: [first.artifact.artifact_id],
  })
  assert.equal(completed.task.status, 'succeeded')
  const detail = store.getTaskDetail(task.task_id)
  assert.equal(detail.artifacts.length, 1)
  assert.equal(detail.artifacts[0].artifact_id, first.artifact.artifact_id)
  const content = store.getArtifactContent(first.artifact.artifact_id)
  assert.equal(content.path.endsWith(first.artifact.artifact_id), true)
  assert.equal(store.getArtifactContent('missing'), null)
})

test('cancel terminates a queued task and retry requeues it', (t) => {
  const { store } = fixture(t)
  const { task, session } = store.createCommand({ spec: { prompt: 'cancel and retry' } })
  const cancelled = store.cancelTask({ taskId: task.task_id }).task
  assert.equal(cancelled.status, 'failed')
  assert.equal(cancelled.cancelled_at, store.clock())
  assert.equal(cancelled.cancel_requested_at, null)
  assert.equal(cancelled.error, 'cancelled by user')
  assert.equal(cancelled.finished_at, store.clock())
  assert.equal(store.getSession(session.session_id).status, 'failed')
  assert.equal(store.getTaskDetail(task.task_id).events.some(event => event.type === 'task/cancelled'), true)
  assert.throws(
    () => store.cancelTask({ taskId: task.task_id }),
    (error) => error instanceof ProtocolError && error.status === 409,
  )
  const retried = store.retryTask({ taskId: task.task_id }).task
  assert.equal(retried.status, 'queued')
  assert.equal(retried.attempt, 1)
  assert.equal(retried.cancelled_at, null)
  assert.equal(retried.error, null)
  assert.equal(retried.result_summary, null)
  assert.equal(retried.finished_at, null)
  assert.equal(store.getSession(session.session_id).status, 'pending')
  assert.equal(store.getTaskDetail(task.task_id).events.some(event => event.type === 'task/retried'), true)
})

test('cancel of a running task is delivered by heartbeat and completion can mark it cancelled', (t) => {
  const { store, advance } = fixture(t)
  registerNodeForTest(store, 'n1')
  const { task } = store.createCommand({ spec: { prompt: 'cancel running' } })
  store.dispatchTask({
    taskId: task.task_id,
    nodeId: 'n1',
    decision: { candidates: ['n1'], filtered_out: [], scores: {}, chosen_node: 'n1', reason: 'test' },
  })
  store.claimTasks({ nodeId: 'n1', limit: 1 })
  const requested = store.cancelTask({ taskId: task.task_id }).task
  assert.equal(requested.status, 'running')
  assert.equal(requested.cancel_requested_at, store.clock())
  assert.equal(requested.cancelled_at, null)
  const heartbeat = store.heartbeatNode({
    nodeId: 'n1',
    load: { queueDepth: 1, cpu: 0.1, memory: 0.1 },
    runningTasks: [{ task_id: task.task_id, lease_epoch: 1 }],
  })
  assert.deepEqual(heartbeat.cancelled_tasks, [{ task_id: task.task_id, lease_epoch: 1 }])
  const completed = store.completeTask({
    nodeId: 'n1',
    taskId: task.task_id,
    leaseEpoch: 1,
    outcome: 'failed',
    error: 'cancelled by user',
    cancelled: true,
  }).task
  assert.equal(completed.status, 'failed')
  assert.equal(completed.cancelled_at, store.clock())
  assert.equal(store.getTaskDetail(task.task_id).leases[0].status, 'released')
  assert.equal(store.getTaskDetail(task.task_id).events.some(event => event.type === 'task/cancelled'), true)

  const { task: second } = store.createCommand({ spec: { prompt: 'expire while cancelling' } })
  store.dispatchTask({
    taskId: second.task_id,
    nodeId: 'n1',
    decision: { candidates: ['n1'], filtered_out: [], scores: {}, chosen_node: 'n1', reason: 'test' },
  })
  store.claimTasks({ nodeId: 'n1', limit: 1 })
  store.cancelTask({ taskId: second.task_id })
  advance(1_001)
  const swept = store.sweep()
  assert.equal(swept.retriedTasks, 0)
  const after = store.getTask(second.task_id)
  assert.equal(after.status, 'failed')
  assert.equal(after.cancelled_at, store.clock())
  assert.equal(after.error, 'cancelled by user')
})

test('invalid input is rejected with stable protocol errors', (t) => {
  const { store } = fixture(t)
  assert.throws(
    () => store.createCommand({ spec: { prompt: '   ' } }),
    (error) => error instanceof ProtocolError && error.status === 400 && error.code === 'invalid-command',
  )
  assert.throws(
    () => store.registerNode({ nodeId: '', capabilities: {} }),
    (error) => error instanceof ProtocolError && error.status === 400,
  )
  assert.throws(
    () => store.getTask('missing'),
    (error) => error instanceof ProtocolError && error.status === 404 && error.code === 'task-not-found',
  )
})

test('schema v1 databases migrate to v5 without losing tasks', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-cluster-migrate-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const db = new DatabaseSync(join(dir, 'cluster.sqlite'))
  db.exec(`
    PRAGMA user_version = 1;
    CREATE TABLE sessions (
      session_id TEXT PRIMARY KEY,
      owner_node TEXT,
      lease_epoch INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL,
      title TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL
    );
    CREATE TABLE tasks (
      task_id TEXT PRIMARY KEY,
      session_id TEXT NOT NULL REFERENCES sessions(session_id),
      spec TEXT NOT NULL,
      status TEXT NOT NULL,
      target_node TEXT,
      lease_epoch INTEGER NOT NULL DEFAULT 0,
      attempt INTEGER NOT NULL DEFAULT 0,
      result_summary TEXT,
      error TEXT,
      created_at INTEGER NOT NULL,
      updated_at INTEGER NOT NULL,
      finished_at INTEGER
    );
    INSERT INTO sessions VALUES ('session-legacy', NULL, 0, 'completed', 'legacy', 1, 1);
    INSERT INTO tasks VALUES ('task-legacy', 'session-legacy', '{"prompt":"legacy"}', 'succeeded', NULL, 1, 0, 'done', NULL, 1, 1, 2);
  `)
  db.close()

  const store = new MetaStore({ storageDir: dir })
  try {
    const task = store.getTask('task-legacy')
    assert.equal(task.spec.prompt, 'legacy')
    assert.equal(task.cancel_requested_at, null)
    assert.equal(task.cancelled_at, null)
    assert.equal(task.waiting, null)
    assert.deepEqual(store.getSnapshot().tasks.map(item => item.task_id), ['task-legacy'])
  } finally {
    store.close()
  }
  const check = new DatabaseSync(join(dir, 'cluster.sqlite'), { readOnly: true })
  try {
    assert.equal(check.prepare('PRAGMA user_version').get().user_version, 5)
    const columns = check.prepare('PRAGMA table_info(tasks)').all().map(row => row.name)
    assert.equal(columns.includes('cancel_requested_at'), true)
    assert.equal(columns.includes('cancelled_at'), true)
    assert.equal(columns.includes('waiting'), true)
    assert.ok(check.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'approvals'").get())
    assert.ok(check.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'settings'").get())
    assert.ok(check.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'node_tokens'").get())
    assert.ok(check.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'hidden_nodes'").get())
  } finally {
    check.close()
  }
})

test('deleting an offline node hides it and revokes its node token', (t) => {
  const { store } = fixture(t)
  const enrollment = store.createEnrollmentToken()
  const verified = store.verifyNodeToken(enrollment)
  store.bindNodeToken(verified.tokenHash, 'n1')
  store.registerNode(node('n1'))
  store.setNodeStatus({ nodeId: 'n1', status: 'offline' })
  store.setNodeInventory('n1', { workspaces: [], sessions: [], session_total: 0, truncated: false })

  const result = store.deleteNode({ nodeId: 'n1' })
  assert.equal(result.revoked_tokens, 1)
  assert.deepEqual(store.getNodes(), [])
  assert.equal(store.verifyNodeToken(enrollment), undefined)
  assert.deepEqual(store.getSnapshot().node_inventories, [])
  store.setNodeInventory('n1', { workspaces: [], sessions: [], session_total: 0, truncated: false })
  assert.deepEqual(store.getSnapshot().node_inventories, [])

  store.registerNode(node('n1'))
  assert.deepEqual(store.getNodes().map(item => item.node_id), ['n1'])
})

test('an online node, a live lease, or a targeted queued task blocks deletion', (t) => {
  const { store } = fixture(t)
  store.registerNode(node('n1'))
  assert.throws(
    () => store.deleteNode({ nodeId: 'n1' }),
    (error) => error instanceof ProtocolError && error.status === 409 && error.code === 'node-online',
  )

  const { task } = store.createCommand(command('work'))
  store.dispatchTask({
    taskId: task.task_id,
    nodeId: 'n1',
    decision: {
      candidates: ['n1'],
      filtered_out: [],
      scores: { n1: { score: 0, load: 0, queue: 0, affinity: 0 } },
      chosen_node: 'n1',
      reason: 'test',
    },
  })
  store.setNodeStatus({ nodeId: 'n1', status: 'offline' })
  assert.throws(
    () => store.deleteNode({ nodeId: 'n1' }),
    (error) => error instanceof ProtocolError && error.status === 409 && error.code === 'node-has-active-leases',
  )

  const queued = fixture(t)
  queued.store.registerNode(node('n2'))
  queued.store.createCommand({ spec: { prompt: 'queued', targetNode: 'n2' } })
  queued.store.setNodeStatus({ nodeId: 'n2', status: 'offline' })
  assert.throws(
    () => queued.store.deleteNode({ nodeId: 'n2' }),
    (error) => error instanceof ProtocolError && error.status === 409 && error.code === 'node-has-active-tasks',
  )
})

test('worker and panel tokens are generated, persisted, and overridable', (t) => {
  const { store, dir } = fixture(t)
  const workerPath = join(dir, 'worker-token')
  const panelPath = join(dir, 'panel-token')
  assert.match(store.workerToken, /^[a-f0-9]{64}$/)
  assert.match(store.panelToken, /^[a-f0-9]{64}$/)
  assert.notEqual(store.workerToken, store.panelToken)
  assert.equal(existsSync(workerPath), true)
  assert.equal(existsSync(panelPath), true)
  if (process.platform !== 'win32') {
    assert.equal(statSync(workerPath).mode & 0o777, 0o600)
    assert.equal(statSync(panelPath).mode & 0o777, 0o600)
  }
  const generatedWorker = store.workerToken
  const generatedPanel = store.panelToken
  store.close()

  const reopened = new MetaStore({ storageDir: dir, clock: () => 10_000 })
  assert.equal(reopened.workerToken, generatedWorker)
  assert.equal(reopened.panelToken, generatedPanel)
  reopened.close()

  const configured = new MetaStore({
    storageDir: dir,
    workerToken: 'configured-token',
    panelToken: 'configured-panel-token',
  })
  assert.equal(configured.workerToken, 'configured-token')
  assert.equal(configured.panelToken, 'configured-panel-token')
  configured.close()

  const final = new MetaStore({ storageDir: dir })
  assert.equal(final.workerToken, 'configured-token')
  assert.equal(final.panelToken, 'configured-panel-token')
  final.close()
})

test('waiting explanation is stored only when it changes', (t) => {
  const { store } = fixture(t)
  const { task } = store.createCommand({ spec: { prompt: 'wait for a node' } })
  const waiting = {
    candidates: [],
    filtered_out: [{ node_id: 'n1', reasons: ['status:offline'] }],
    scores: {},
    chosen_node: null,
    reason: 'no eligible node',
  }
  assert.equal(store.recordWaiting({ taskId: task.task_id, decision: waiting }).changed, true)
  assert.deepEqual(store.getTask(task.task_id).waiting, waiting)
  const waitingEvents = () => store.getTaskDetail(task.task_id).events.filter(event => event.type === 'task/waiting')
  assert.equal(waitingEvents().length, 1)
  assert.equal(store.recordWaiting({ taskId: task.task_id, decision: waiting }).changed, false)
  assert.equal(waitingEvents().length, 1)
  assert.equal(store.recordWaiting({
    taskId: task.task_id,
    decision: { ...waiting, reason: 'still no eligible node' },
  }).changed, true)
  assert.equal(waitingEvents().length, 2)
})

test('settings persist across reopen and missing keys return the fallback', (t) => {
  const { store, dir } = fixture(t)
  assert.equal(store.getSetting('tailscale.enabled'), undefined)
  assert.equal(store.getSetting('tailscale.enabled', 'false'), 'false')
  store.setSetting('tailscale.enabled', 'true')
  assert.equal(store.getSetting('tailscale.enabled'), 'true')
  store.close()

  const reopened = new MetaStore({ storageDir: dir })
  try {
    assert.equal(reopened.getSetting('tailscale.enabled'), 'true')
  } finally {
    reopened.close()
  }
})

test('snapshot includes nodes, tasks, decisions, leases and a cursor', (t) => {
  const { store } = fixture(t)
  store.registerNode(node('n1'))
  const { session, task } = store.createCommand(command('snapshot me'))
  store.dispatchTask({
    taskId: task.task_id, nodeId: 'n1',
    decision: {
      candidates: ['n1'], filtered_out: [],
      scores: { n1: { score: 0.1, load: 0.1, queue: 0, affinity: 0 } },
      chosen_node: 'n1', reason: 'best',
    },
  })
  store.claimTasks({ nodeId: 'n1', limit: 1 })
  const snapshot = store.getSnapshot()
  assert.equal(snapshot.cursor > 0, true)
  assert.equal(snapshot.nodes.length, 1)
  assert.equal(snapshot.tasks[0].task_id, task.task_id)
  assert.equal(snapshot.tasks[0].spec.prompt, 'snapshot me')
  assert.equal(snapshot.sessions[0].session_id, session.session_id)
  assert.equal(snapshot.decisions[0].chosen_node, 'n1')
  assert.equal(snapshot.active_leases.length, 1)
  assert.equal(snapshot.summary.active_tasks, 1)
})

test('enrollment tokens bind to the first node and can be revoked', (t) => {
  const { store } = fixture(t)
  const token = store.createEnrollmentToken()
  assert.match(token, /^dshnode1\.[0-9a-f]{64}$/)
  const first = store.verifyNodeToken(token)
  assert.equal(first.nodeId, null)
  assert.equal(first.bound, false)
  store.bindNodeToken(first.tokenHash, 'n1')
  assert.deepEqual(store.verifyNodeToken(token), {
    tokenHash: first.tokenHash,
    nodeId: 'n1',
    bound: true,
  })
  assert.throws(
    () => store.bindNodeToken(first.tokenHash, 'n2'),
    error => error instanceof ProtocolError && error.code === 'worker-token-mismatch',
  )
  store.revokeNodeTokens('n1')
  assert.equal(store.verifyNodeToken(token), undefined)
  const replacement = store.createEnrollmentToken()
  const replacementState = store.verifyNodeToken(replacement)
  store.bindNodeToken(replacementState.tokenHash, 'n1')
  assert.equal(store.verifyNodeToken(replacement).nodeId, 'n1')
})
