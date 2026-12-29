import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MetaStore } from '../src/runtime/meta/meta-store.js'
import { ClusterScheduler } from '../src/runtime/scheduler/scheduler.js'
import { createClusterHttpHandler } from '../src/runtime/scheduler/http.js'
import { ClusterWorker } from '../src/runtime/worker/worker-runtime.js'

const TOKEN = 'worker-test-token'
const PANEL = { 'x-panel-auth': 'yes' }
const capabilities = {
  models: ['deepseek/deepseek-chat'],
  tools: ['bash', 'read'],
  tags: ['linux'],
}

function deferred() {
  let resolve
  let reject
  const promise = new Promise((res, rej) => { resolve = res; reject = rej })
  return { promise, resolve, reject }
}

async function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-cluster-worker-'))
  let now = 50_000
  let seq = 0
  const store = new MetaStore({
    storageDir: dir,
    clock: () => now,
    idGenerator: () => String(++seq),
    leaseDurationMs: 1_000,
    heartbeatTimeoutMs: 500,
  })
  const scheduler = new ClusterScheduler({ meta: store })
  const connection = {
    requestRejection: ({ headers }) => headers['x-panel-auth'] === 'yes' ? undefined : 401,
  }
  const { handler, close } = createClusterHttpHandler({
    meta: store, scheduler, workerToken: TOKEN, connection,
  })
  const server = createServer((req, res) => { void handler(req, res) })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const base = `http://127.0.0.1:${server.address().port}`
  t.after(async () => {
    close()
    await new Promise(resolve => {
      server.close(() => resolve())
      server.closeAllConnections?.()
    })
    scheduler.stop()
    store.close()
    rmSync(dir, { recursive: true, force: true })
  })
  return { base, store, scheduler, advance(ms) { now += ms } }
}

function waitForStoreEvent(store, type, timeoutMs = 3_000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      unsubscribe()
      reject(new Error(`timed out waiting for ${type}`))
    }, timeoutMs)
    const unsubscribe = store.subscribe(event => {
      if (event.type !== type) return
      clearTimeout(timer)
      unsubscribe()
      resolve(event)
    })
  })
}

async function postJson(url, body, headers = {}) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
  return { status: response.status, body: await response.json().catch(() => null) }
}

async function postCommand(base, prompt) {
  const response = await fetch(`${base}/cluster/commands`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...PANEL },
    body: JSON.stringify({ prompt }),
  })
  assert.equal(response.status, 201)
  return response.json()
}

function makeWorker(base, executor, extra = {}) {
  return new ClusterWorker({
    schedulerUrl: base,
    token: TOKEN,
    nodeId: 'n1',
    capabilities,
    maxTasks: 2,
    executor,
    heartbeatIntervalMs: 60_000,
    claimIntervalMs: 60_000,
    logger: { error() {}, warn() {}, info() {} },
    ...extra,
  })
}

test('worker registers, claims, emits events, uploads artifacts and completes', async (t) => {
  const { base, store } = await fixture(t)
  const executor = {
    async run(task, { emit, signal }) {
      assert.equal(signal.aborted, false)
      assert.equal(task.spec.prompt, 'worker job')
      emit('session/summary', { kind: 'assistant', text: 'working' })
      emit('session/summary', { kind: 'tool', toolName: 'bash' })
      return {
        outcome: 'succeeded',
        summary: 'finished',
        artifacts: [{ kind: 'session-log', name: 'session.json', data: '{"events":[]}' }],
      }
    },
  }
  const worker = makeWorker(base, executor)
  t.after(() => worker.stop())
  await worker.register()
  const command = await postCommand(base, 'worker job')
  assert.equal(await worker.claim(), 1)
  await worker.whenIdle()

  const detail = store.getTaskDetail(command.task_id)
  assert.equal(detail.task.status, 'succeeded')
  assert.equal(detail.task.result_summary, 'finished')
  assert.equal(detail.artifacts.length, 1)
  assert.equal(detail.events.filter(event => event.type === 'session/summary').length, 2)
  assert.equal(detail.events.filter(event => event.type === 'task/succeeded').length, 1)
  const content = store.getArtifactContent(detail.artifacts[0].artifact_id)
  assert.equal(content && content.artifact.kind, 'session-log')
  assert.equal(detail.artifacts[0].name, 'session.json')
})

test('worker reportNow re-announces capabilities and pushes inventory immediately', async (t) => {
  const { base } = await fixture(t)
  const worker = makeWorker(base, { async run() {} }, {
    inventoryProvider: async () => ({
      workspaces: [{ id: 'w1', path: '/srv/project', title: 'Project' }],
      sessions: [],
      session_total: 0,
      subagent_total: 0,
    }),
  })
  t.after(() => worker.stop())
  const result = await worker.reportNow()
  assert.equal(result.node_id, 'n1')
  const snapshot = await (await fetch(`${base}/cluster/snapshot`, { headers: PANEL })).json()
  const node = snapshot.nodes.find(item => item.node_id === 'n1')
  assert.equal(node.status, 'online')
  assert.equal(snapshot.node_inventories[0].node_id, 'n1')
  assert.equal(snapshot.node_inventories[0].workspaces[0].path, '/srv/project')
})

test('worker reportNow acknowledges an in-progress report instead of failing', async (t) => {
  const { base } = await fixture(t)
  const gate = deferred()
  const worker = makeWorker(base, { async run() {} }, {
    inventoryProvider: async () => {
      await gate.promise
      return { workspaces: [], sessions: [], session_total: 0, subagent_total: 0 }
    },
  })
  t.after(() => worker.stop())
  const first = worker.reportNow()
  const second = await worker.reportNow()
  assert.equal(second.reported, false)
  assert.equal(second.in_progress, true)
  gate.resolve()
  const result = await first
  assert.equal(result.node_id, 'n1')
})

test('heartbeat renews leases and reports load', async (t) => {
  const { base, store, advance } = await fixture(t)
  const gate = deferred()
  const executor = {
    async run() {
      await gate.promise
      return { outcome: 'succeeded', summary: 'done' }
    },
  }
  const load = { queueDepth: 1, cpu: 0.25, memory: 0.5 }
  const worker = makeWorker(base, executor, { loadProvider: () => load })
  t.after(() => { gate.resolve(); worker.stop() })
  await worker.register()
  const command = await postCommand(base, 'heartbeat job')
  assert.equal(await worker.claim(), 1)
  advance(800)
  const heartbeat = await worker.heartbeat()
  assert.equal(heartbeat.renewed, 1)
  assert.deepEqual(heartbeat.node.load, load)
  const lease = store.getTaskDetail(command.task_id).leases[0]
  assert.equal(lease.expires_at, 50_000 + 800 + 1_000)
  gate.resolve()
  await worker.whenIdle()
  assert.equal(store.getTask(command.task_id).status, 'succeeded')
})

test('worker relays approval requests and completes after a panel approval', async (t) => {
  const { base, store } = await fixture(t)
  const outcomes = []
  const executor = {
    async run(_task, { requestApproval }) {
      const outcome = await requestApproval({
        toolName: 'bash',
        callId: 'call-1',
        reason: 'run a command',
      })
      outcomes.push(outcome)
      return { outcome: outcome === 'allowed-once' ? 'succeeded' : 'failed', summary: outcome }
    },
  }
  const worker = makeWorker(base, executor, { approvalPollIntervalMs: 20 })
  t.after(() => worker.stop())
  await worker.register()
  const requested = waitForStoreEvent(store, 'approval/requested')
  const command = await postCommand(base, 'ask for approval')
  assert.equal(await worker.claim(), 1)
  const event = await requested
  const approvalId = event.payload.approval_id
  const decision = await postJson(`${base}/cluster/approvals/${approvalId}/decision`, {
    decision: 'approved',
  }, PANEL)
  assert.equal(decision.status, 200)
  assert.equal(decision.body.approval.status, 'approved')
  await worker.whenIdle()
  assert.deepEqual(outcomes, ['allowed-once'])
  assert.equal(store.getTask(command.task_id).status, 'succeeded')
  assert.equal(store.getTask(command.task_id).result_summary, 'allowed-once')
})

test('heartbeat cancellation aborts the executor and completes the task as cancelled', async (t) => {
  const { base, store } = await fixture(t)
  const executor = {
    async run(_task, { signal }) {
      return new Promise(resolve => {
        signal.addEventListener('abort', () => resolve({ outcome: 'succeeded', summary: 'too late' }), { once: true })
      })
    },
  }
  const worker = makeWorker(base, executor)
  t.after(() => worker.stop())
  await worker.register()
  const command = await postCommand(base, 'cancel this')
  assert.equal(await worker.claim(), 1)
  store.cancelTask({ taskId: command.task_id })
  const heartbeat = await worker.heartbeat()
  assert.equal(heartbeat.cancelled_tasks.length, 1)
  await worker.whenIdle()
  const task = store.getTask(command.task_id)
  assert.equal(task.status, 'failed')
  assert.equal(task.error, 'cancelled by user')
  assert.equal(task.cancelled_at > 0, true)
})

test('worker reports a failed outcome when the executor throws', async (t) => {
  const { base, store } = await fixture(t)
  const executor = {
    async run() {
      throw new Error('executor exploded')
    },
  }
  const worker = makeWorker(base, executor)
  t.after(() => worker.stop())
  await worker.register()
  const command = await postCommand(base, 'fail this')
  assert.equal(await worker.claim(), 1)
  await worker.whenIdle()
  const detail = store.getTaskDetail(command.task_id)
  assert.equal(detail.task.status, 'failed')
  assert.equal(detail.task.error.includes('executor exploded'), true)
})

test('kill/expire/redispatch: old worker completion is rejected and a new worker finishes the task', async (t) => {
  const { base, store, scheduler, advance } = await fixture(t)
  const started = deferred()
  const gate = deferred()
  const first = makeWorker(base, {
    async run() {
      started.resolve()
      await gate.promise
      return { outcome: 'succeeded', summary: 'from n1' }
    },
  }, { nodeId: 'n1' })
  const second = makeWorker(base, {
    async run() {
      return { outcome: 'succeeded', summary: 'from n2' }
    },
  }, { nodeId: 'n2' })
  t.after(() => { gate.resolve(); first.stop(); second.stop() })
  await first.register()
  await second.register()
  const command = await postCommand(base, 'survive a worker crash')
  assert.equal(await first.claim(), 1)
  await started.promise

  advance(1_001)
  await second.heartbeat()
  const swept = scheduler.sweep()
  assert.equal(swept.retriedTasks, 1)
  assert.equal(swept.dispatched, 1)
  let task = store.getTask(command.task_id)
  assert.equal(task.status, 'dispatched')
  assert.equal(task.attempt, 1)
  assert.equal(task.lease_epoch, 2)
  assert.equal(task.target_node, 'n2')

  gate.resolve()
  await first.whenIdle()
  await new Promise(resolve => setImmediate(resolve))
  task = store.getTask(command.task_id)
  assert.equal(task.status, 'dispatched')
  assert.equal(task.target_node, 'n2')
  assert.equal(task.lease_epoch, 2)

  assert.equal(await second.claim(), 1)
  await second.whenIdle()
  task = store.getTask(command.task_id)
  assert.equal(task.status, 'succeeded')
  assert.equal(task.result_summary, 'from n2')
  assert.equal(task.target_node, 'n2')
  assert.equal(task.attempt, 1)
  assert.equal(task.lease_epoch, 2)
  const decisions = store.getTaskDetail(command.task_id).decisions
  assert.equal(decisions.length, 2)
  assert.deepEqual(decisions.map(decision => decision.chosen_node), ['n1', 'n2'])
})

test('worker does not mark a stale lease as succeeded after redispatch', async (t) => {
  const { base, store, scheduler, advance } = await fixture(t)
  const gate = deferred()
  const started = deferred()
  const executor = {
    async run() {
      started.resolve()
      await gate.promise
      return { outcome: 'succeeded', summary: 'too late' }
    },
  }
  const worker = makeWorker(base, executor)
  t.after(() => { gate.resolve(); worker.stop() })
  await worker.register()
  const command = await postCommand(base, 'lease will expire')
  assert.equal(await worker.claim(), 1)
  await started.promise
  advance(1_001)
  scheduler.sweep()
  assert.equal(store.getTask(command.task_id).status, 'retrying')
  gate.resolve()
  await worker.whenIdle()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(store.getTask(command.task_id).status, 'retrying')
})

test('worker runtime reports its workspace/session inventory', async (t) => {
  const { base, store } = await fixture(t)
  const executor = { async run() { return { outcome: 'succeeded', summary: 'ok' } } }
  const inventory = {
    generated_at: 10,
    workspaces: [{ id: 'w1', title: 'Project', path: 'E:\\code', session_ids: ['local-1'] }],
    sessions: [{ session_id: 'local-1', title: 'Existing', cwd: 'E:\\code', workspace_id: 'w1', history: [] }],
  }
  const worker = makeWorker(base, executor, {
    inventoryProvider: async () => inventory,
  })
  t.after(() => worker.stop())
  await worker.register()
  await worker.reportInventory()
  const snapshot = store.getSnapshot()
  assert.equal(snapshot.node_inventories.length, 1)
  assert.equal(snapshot.node_inventories[0].node_id, 'n1')
  assert.equal(snapshot.node_inventories[0].sessions[0].session_id, 'local-1')
})

test('worker heartbeat fulfills on-demand session history requests', async (t) => {
  const { base, store } = await fixture(t)
  const executor = { async run() { return { outcome: 'succeeded', summary: 'ok' } } }
  const worker = makeWorker(base, executor, {
    inventoryProvider: async () => ({
      generated_at: 10,
      workspaces: [],
      sessions: [{ session_id: 's1', title: 'Existing', cwd: '/srv/project', workspace_id: null, history: [] }],
    }),
    historyProvider: async request => {
      assert.equal(request.session_id, 's1')
      return [{ role: 'user', text: 'fresh', seq: 1, time: 2 }]
    },
  })
  t.after(() => worker.stop())
  await worker.register()
  await worker.reportInventory()
  store.requestSessionHistory({ nodeId: 'n1', sessionId: 's1' })
  await worker.heartbeat()
  const session = store.getSnapshot().node_inventories[0].sessions[0]
  assert.equal(session.history[0].text, 'fresh')
})

test('artifact uploads use the dedicated upload timeout', async () => {
  const worker = new ClusterWorker({
    schedulerUrl: 'http://scheduler.invalid',
    token: 'worker-token',
    nodeId: 'n1',
    executor: { async run() {} },
    requestTimeoutMs: 5,
    artifactTimeoutMs: 80,
    fetch: async (_url, init) => {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(resolve, 25)
        init.signal.addEventListener('abort', () => {
          clearTimeout(timer)
          reject(init.signal.reason)
        }, { once: true })
      })
      return {
        ok: true,
        text: async () => JSON.stringify({ artifact: { artifact_id: 'artifact-1' } }),
      }
    },
  })
  const id = await worker._uploadArtifact(
    { task: { task_id: 'task-1', lease_epoch: 1 } },
    { kind: 'session-log', name: 'session.json', data: '{}' },
  )
  assert.equal(id, 'artifact-1')
})
