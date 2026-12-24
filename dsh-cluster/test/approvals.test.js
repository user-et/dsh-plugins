import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MetaStore } from '../src/runtime/meta/meta-store.js'
import { ProtocolError } from '../src/runtime/common/protocol.js'

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-cluster-approvals-'))
  let now = 60_000
  let seq = 0
  const store = new MetaStore({
    storageDir: dir,
    clock: () => now,
    idGenerator: () => String(++seq),
    leaseDurationMs: 1_000,
    heartbeatTimeoutMs: 500,
  })
  t.after(() => {
    try { store.close() } catch {}
    rmSync(dir, { recursive: true, force: true })
  })
  return {
    store,
    dir,
    advance(ms) { now += ms },
  }
}

function startTask(store, nodeId = 'n1') {
  store.registerNode({
    nodeId,
    capabilities: { models: [], tools: [], tags: [] },
    version: '0.1.0',
    maxTasks: 2,
  })
  const { task, session } = store.createCommand({ spec: { prompt: 'needs approval' } })
  store.dispatchTask({
    taskId: task.task_id,
    nodeId,
    decision: { candidates: [nodeId], filtered_out: [], scores: {}, chosen_node: nodeId, reason: 'test' },
  })
  store.claimTasks({ nodeId, limit: 1 })
  return { task, session }
}

function request(store, task, extra = {}) {
  return store.requestApproval({
    nodeId: 'n1',
    taskId: task.task_id,
    leaseEpoch: 1,
    clientApprovalId: 'approval-1',
    toolName: 'bash',
    callId: 'call-1',
    reason: 'run a command',
    ...extra,
  }).approval
}

test('approval requests are idempotent, wait for a decision, and keep sessions accurate', (t) => {
  const { store } = fixture(t)
  const { task, session } = startTask(store)
  const first = request(store, task)
  assert.equal(first.status, 'pending')
  assert.equal(first.tool_name, 'bash')
  assert.equal(store.getSession(session.session_id).status, 'waiting_approval')
  assert.equal(store.getSnapshot().pending_approvals.length, 1)
  const duplicate = request(store, task)
  assert.equal(duplicate.approval_id, first.approval_id)
  assert.equal(store.getTaskDetail(task.task_id).events.filter(event => event.type === 'approval/requested').length, 1)

  const polled = store.pollApprovals({ nodeId: 'n1', approvalIds: [first.approval_id] })
  assert.equal(polled.approvals[0].status, 'pending')
  const decided = store.decideApproval({ approvalId: first.approval_id, decision: 'approved' }).approval
  assert.equal(decided.status, 'approved')
  assert.equal(store.getSession(session.session_id).status, 'running')
  assert.equal(store.getSnapshot().pending_approvals.length, 0)
  assert.equal(store.pollApprovals({ nodeId: 'n1', approvalIds: [first.approval_id] }).approvals[0].status, 'approved')
  assert.equal(store.decideApproval({ approvalId: first.approval_id, decision: 'approved' }).approval.status, 'approved')
  assert.throws(
    () => store.decideApproval({ approvalId: first.approval_id, decision: 'rejected' }),
    (error) => error instanceof ProtocolError && error.status === 409,
  )
})

test('approval polling is scoped to the requesting node', (t) => {
  const { store } = fixture(t)
  const { task } = startTask(store)
  const approval = request(store, task)
  store.registerNode({
    nodeId: 'n2',
    capabilities: { models: [], tools: [], tags: [] },
    version: '0.1.0',
    maxTasks: 1,
  })
  assert.equal(store.pollApprovals({ nodeId: 'n2', approvalIds: [approval.approval_id] }).approvals.length, 0)
})

test('pending approvals are cancelled when a task completes or its lease expires', (t) => {
  const { store, advance } = fixture(t)
  const { task: completedTask } = startTask(store)
  const approval = request(store, completedTask)
  store.completeTask({
    nodeId: 'n1',
    taskId: completedTask.task_id,
    leaseEpoch: 1,
    outcome: 'failed',
    error: 'worker stopped',
  })
  assert.equal(store.pollApprovals({ nodeId: 'n1', approvalIds: [approval.approval_id] }).approvals[0].status, 'cancelled')

  const { task: expiringTask } = startTask(store)
  const expiring = request(store, expiringTask, { clientApprovalId: 'approval-2' })
  advance(1_001)
  const swept = store.sweep()
  assert.equal(swept.approvalsCancelled, 1)
  assert.equal(store.getTask(expiringTask.task_id).status, 'retrying')
  assert.equal(store.pollApprovals({ nodeId: 'n1', approvalIds: [expiring.approval_id] }).approvals[0].status, 'expired')
})

test('cancelling a running task cancels its pending approval immediately', (t) => {
  const { store } = fixture(t)
  const { task, session } = startTask(store)
  const approval = request(store, task)
  store.cancelTask({ taskId: task.task_id })
  assert.equal(store.pollApprovals({ nodeId: 'n1', approvalIds: [approval.approval_id] }).approvals[0].status, 'cancelled')
  assert.equal(store.getSnapshot().pending_approvals.length, 0)
  assert.equal(store.getSession(session.session_id).status, 'running')
})
