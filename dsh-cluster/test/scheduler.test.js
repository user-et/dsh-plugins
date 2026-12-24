import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MetaStore } from '../src/runtime/meta/meta-store.js'
import { ClusterScheduler } from '../src/runtime/scheduler/scheduler.js'
import { ProtocolError } from '../src/runtime/common/protocol.js'

function fixture(t, { weights, leaseDurationMs = 1_000, heartbeatTimeoutMs = 500 } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-cluster-scheduler-'))
  let now = 20_000
  let seq = 0
  const store = new MetaStore({
    storageDir: dir,
    clock: () => now,
    idGenerator: () => String(++seq),
    leaseDurationMs,
    heartbeatTimeoutMs,
  })
  const scheduler = new ClusterScheduler({ meta: store, ...(weights === undefined ? {} : { weights }) })
  t.after(() => {
    scheduler.stop()
    try { store.close() } catch {}
    rmSync(dir, { recursive: true, force: true })
  })
  return {
    store,
    scheduler,
    dir,
    advance(ms) { now += ms },
    now: () => now,
  }
}

const caps = (extra = {}) => ({
  models: ['deepseek/deepseek-chat'],
  tools: ['bash', 'read'],
  tags: ['linux'],
  ...extra,
})

const register = (store, nodeId, opts = {}) => store.registerNode({
  nodeId,
  capabilities: caps(opts.capabilities),
  version: '0.1.0',
  maxTasks: opts.maxTasks ?? 2,
  load: opts.load ?? { queueDepth: 0, cpu: 0.1, memory: 0.1 },
})

test('scheduler filters and scores nodes, then records the decision', (t) => {
  const { store, scheduler } = fixture(t)
  register(store, 'n1', { load: { queueDepth: 2, cpu: 0.8, memory: 0.8 } })
  register(store, 'n2', { load: { queueDepth: 0, cpu: 0.1, memory: 0.1 } })
  register(store, 'n3', { capabilities: { tools: [] } })
  register(store, 'n4')
  register(store, 'n5')
  store.setNodeStatus({ nodeId: 'n4', status: 'offline' })
  store.setNodeStatus({ nodeId: 'n5', status: 'draining' })

  const { task } = store.createCommand({
    spec: {
      prompt: 'run on a capable node',
      required: { models: ['deepseek/deepseek-chat'], tools: ['bash'], tags: ['linux'] },
    },
  })
  assert.equal(scheduler.dispatchPending(), 1)
  const dispatched = store.getTask(task.task_id)
  assert.equal(dispatched.status, 'dispatched')
  assert.equal(dispatched.target_node, 'n2')
  assert.equal(dispatched.lease_epoch, 1)

  const decision = store.getTaskDetail(task.task_id).decisions[0]
  assert.deepEqual(decision.candidates, ['n1', 'n2'])
  assert.equal(decision.chosen_node, 'n2')
  assert.equal(typeof decision.reason, 'string')
  assert.equal(decision.scores.n2.score < decision.scores.n1.score, true)
  const filtered = Object.fromEntries(decision.filtered_out.map(item => [item.node_id, item.reasons]))
  assert.equal(filtered.n3.includes('tools:bash'), true)
  assert.equal(filtered.n4.includes('status:offline'), true)
  assert.equal(filtered.n5.includes('status:draining'), true)
})

test('queued work is dispatched when an eligible node appears', (t) => {
  const { store, scheduler } = fixture(t)
  const { task } = store.createCommand({ spec: { prompt: 'wait for a node' } })
  assert.equal(scheduler.dispatchPending(), 0)
  assert.equal(store.getTask(task.task_id).status, 'queued')
  register(store, 'n1')
  assert.equal(scheduler.dispatchPending(), 1)
  assert.equal(store.getTask(task.task_id).target_node, 'n1')
})

test('affinity prefers the session owner when loads are equal', (t) => {
  const { store, scheduler } = fixture(t)
  register(store, 'n1')
  register(store, 'n2')
  const first = store.createCommand({ spec: { prompt: 'first' } })
  assert.equal(scheduler.dispatchPending(), 1)
  const firstNode = store.getTask(first.task.task_id).target_node
  assert.equal(firstNode, 'n1')
  store.claimTasks({ nodeId: firstNode, limit: 1 })
  store.completeTask({
    nodeId: firstNode, taskId: first.task.task_id, leaseEpoch: 1,
    outcome: 'succeeded', summary: 'done',
  })
  const second = store.createCommand({
    sessionId: first.session.session_id,
    spec: { prompt: 'second' },
  })
  assert.equal(scheduler.dispatchPending(), 1)
  assert.equal(store.getTask(second.task.task_id).target_node, firstNode)
  const decision = store.getTaskDetail(second.task.task_id).decisions[0]
  assert.equal(decision.scores.n1.affinity, 0)
  assert.equal(decision.scores.n2.affinity, 1)
})

test('queued task records why no node can run it until a capable node appears', (t) => {
  const { store, scheduler } = fixture(t)
  register(store, 'n1', { capabilities: { tools: ['bash'] } })
  const { task } = store.createCommand({
    spec: { prompt: 'needs a special tool', required: { tools: ['special'] } },
  })
  assert.equal(scheduler.dispatchPending(), 0)
  const queued = store.getTask(task.task_id)
  assert.equal(queued.status, 'queued')
  assert.equal(queued.waiting.reason, 'no eligible node')
  assert.equal(queued.waiting.chosen_node, null)
  const filtered = queued.waiting.filtered_out.find(item => item.node_id === 'n1')
  assert.equal(filtered.reasons.includes('tools:special'), true)

  register(store, 'n2', { capabilities: { tools: ['special'] } })
  assert.equal(scheduler.dispatchPending(), 1)
  const dispatched = store.getTask(task.task_id)
  assert.equal(dispatched.status, 'dispatched')
  assert.equal(dispatched.target_node, 'n2')
  assert.equal(dispatched.waiting, null)
})

test('scheduler respects node max_tasks and dispatches again after completion', (t) => {
  const { store, scheduler } = fixture(t)
  register(store, 'n1', { maxTasks: 1 })
  const first = store.createCommand({ spec: { prompt: 'one' } })
  const second = store.createCommand({ spec: { prompt: 'two' } })
  assert.equal(scheduler.dispatchPending(), 1)
  const firstTask = store.getTask(first.task.task_id)
  const secondTask = store.getTask(second.task.task_id)
  assert.equal([firstTask.status, secondTask.status].filter(status => status === 'dispatched').length, 1)
  assert.equal(scheduler.dispatchPending(), 0)
  const dispatchedTask = firstTask.status === 'dispatched' ? firstTask : secondTask
  const waitingTask = dispatchedTask.task_id === firstTask.task_id ? secondTask : firstTask
  store.claimTasks({ nodeId: 'n1', limit: 1 })
  store.completeTask({
    nodeId: 'n1', taskId: dispatchedTask.task_id, leaseEpoch: 1,
    outcome: 'succeeded', summary: 'done',
  })
  assert.equal(scheduler.dispatchPending(), 1)
  assert.equal(store.getTask(waitingTask.task_id).status, 'dispatched')
})

test('lease expiry redispatches to another online node with a new epoch', (t) => {
  const { store, scheduler, advance } = fixture(t)
  register(store, 'n1')
  register(store, 'n2')
  const { task } = store.createCommand({ spec: { prompt: 'long job' } })
  assert.equal(scheduler.dispatchPending(), 1)
  assert.equal(store.getTask(task.task_id).target_node, 'n1')
  store.claimTasks({ nodeId: 'n1', limit: 1 })

  advance(1_001)
  store.heartbeatNode({ nodeId: 'n2', load: { queueDepth: 0, cpu: 0.1, memory: 0.1 }, runningTasks: [] })
  const result = scheduler.sweep()
  assert.equal(result.retriedTasks, 1)
  assert.equal(result.dispatched, 1)
  const taskNow = store.getTask(task.task_id)
  assert.equal(taskNow.status, 'dispatched')
  assert.equal(taskNow.attempt, 1)
  assert.equal(taskNow.lease_epoch, 2)
  assert.equal(taskNow.target_node, 'n2')

  assert.throws(
    () => store.completeTask({
      nodeId: 'n1', taskId: task.task_id, leaseEpoch: 1,
      outcome: 'succeeded', summary: 'stale',
    }),
    (error) => error instanceof ProtocolError && error.status === 409,
  )
})

test('restart keeps completed tasks completed and does not duplicate decisions', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-cluster-restart-'))
  let now = 30_000
  let seq = 0
  const clock = () => now
  const idGenerator = () => String(++seq)
  const firstStore = new MetaStore({
    storageDir: dir, clock, idGenerator,
    leaseDurationMs: 1_000, heartbeatTimeoutMs: 500,
  })
  const firstScheduler = new ClusterScheduler({ meta: firstStore })
  let doneTaskId
  let runningTaskId
  let queuedTaskId
  try {
    firstStore.registerNode({
      nodeId: 'n1', capabilities: caps(), version: '0.1.0', maxTasks: 2,
      load: { queueDepth: 0, cpu: 0.1, memory: 0.1 },
    })
    const done = firstStore.createCommand({ spec: { prompt: 'done before restart' } })
    doneTaskId = done.task.task_id
    assert.equal(firstScheduler.dispatchPending(), 1)
    firstStore.claimTasks({ nodeId: 'n1', limit: 1 })
    firstStore.completeTask({
      nodeId: 'n1', taskId: doneTaskId, leaseEpoch: 1,
      outcome: 'succeeded', summary: 'finished',
    })
    const running = firstStore.createCommand({ spec: { prompt: 'in flight' } })
    runningTaskId = running.task.task_id
    assert.equal(firstScheduler.dispatchPending(), 1)
    firstStore.claimTasks({ nodeId: 'n1', limit: 1 })
    const queued = firstStore.createCommand({ spec: { prompt: 'after restart' } })
    queuedTaskId = queued.task.task_id
    assert.equal(firstStore.getTask(runningTaskId).status, 'running')
    assert.equal(firstStore.getTask(queuedTaskId).status, 'queued')
  } finally {
    firstScheduler.stop()
    firstStore.close()
  }

  const secondStore = new MetaStore({
    storageDir: dir, clock, idGenerator,
    leaseDurationMs: 1_000, heartbeatTimeoutMs: 500,
  })
  const secondScheduler = new ClusterScheduler({ meta: secondStore })
  t.after(() => {
    secondScheduler.stop()
    secondStore.close()
    rmSync(dir, { recursive: true, force: true })
  })
  assert.equal(secondStore.getTask(doneTaskId).status, 'succeeded')
  assert.equal(secondStore.getTaskDetail(doneTaskId).decisions.length, 1)
  assert.equal(secondScheduler.dispatchPending(), 1)
  assert.equal(secondStore.getTaskDetail(doneTaskId).decisions.length, 1)
  assert.equal(secondStore.getTask(runningTaskId).status, 'running')
  assert.equal(secondStore.getTask(queuedTaskId).status, 'dispatched')
})

test('weights are configurable and influence the chosen node', (t) => {
  const { store, scheduler } = fixture(t, { weights: { load: 0.1, queue: 0, affinity: 0.9 } })
  register(store, 'n1', { load: { queueDepth: 0, cpu: 0.1, memory: 0.1 } })
  register(store, 'n2', { load: { queueDepth: 0, cpu: 0.1, memory: 0.1 } })
  const first = store.createCommand({ spec: { prompt: 'establish owner' } })
  assert.equal(scheduler.dispatchPending(), 1)
  assert.equal(store.getTask(first.task.task_id).target_node, 'n1')
  store.claimTasks({ nodeId: 'n1', limit: 1 })
  store.completeTask({
    nodeId: 'n1', taskId: first.task.task_id, leaseEpoch: 1,
    outcome: 'succeeded', summary: 'done',
  })
  store.heartbeatNode({
    nodeId: 'n1', load: { queueDepth: 5, cpu: 0.9, memory: 0.9 }, runningTasks: [],
  })
  const { task } = store.createCommand({
    sessionId: first.session.session_id,
    spec: { prompt: 'weights' },
  })
  assert.equal(scheduler.dispatchPending(), 1)
  assert.equal(store.getTask(task.task_id).target_node, 'n1')
})
