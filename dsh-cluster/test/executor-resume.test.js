import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DshTaskExecutor } from '../src/runtime/worker/dsh-executor.js'

test('a task with resumeDshSessionId resumes that local session and never creates a new one', async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'dsh-cluster-resume-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  let executor
  const resumeCalls = []
  const createCalls = []
  const session = {
    id: 'local-session-1',
    header: { cwd },
    append() {},
  }
  const agent = {
    session,
    followup() {
      executor._onSessionEvent(session, { type: 'turn/end', data: { reason: { kind: 'completed' } } })
    },
    async whenIdle() {},
    cancel() {},
  }
  const handle = {
    agent,
    async dispose() {},
  }
  const ctx = {
    get(name) {
      if (name === 'sessionPersistence') return {}
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'openai', model: 'gpt-6-sol' }) }
      return undefined
    },
    agents: {
      async resume(options) {
        resumeCalls.push(options)
        return handle
      },
      async create(options) {
        createCalls.push(options)
        throw new Error('create must not be called for resumeDshSessionId')
      },
    },
  }
  executor = new DshTaskExecutor({ ctx, logger: { warn() {} }, allowedRoots: [cwd] })
  const result = await executor.run({
    task_id: 'task-1',
    session_id: 'cluster-session-1',
    spec: { prompt: 'continue local', cwd, resumeDshSessionId: 'local-session-1' },
  })
  assert.equal(result.outcome, 'succeeded')
  assert.equal(createCalls.length, 0)
  assert.equal(resumeCalls.length, 1)
  assert.equal(resumeCalls[0].resumeSessionId, 'local-session-1')
  assert.equal(resumeCalls[0].agentOptions.provider, 'openai')
  assert.match(result.artifacts[0].data, /"session_id": "local-session-1"/)
})

test('a subagent DSH session cannot be resumed directly by a cluster task', async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'dsh-cluster-subagent-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  let resumeCalls = 0
  const ctx = {
    get(name) {
      if (name === 'sessionPersistence') {
        return {
          async stat() {
            return { header: { origin: 'subagent', parentSession: 'root-session' } }
          },
        }
      }
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'openai', model: 'gpt-6-sol' }) }
      return undefined
    },
    agents: {
      async resume() {
        resumeCalls += 1
        throw new Error('subagent resume must not be attempted')
      },
      async create() {
        throw new Error('create must not be called for resumeDshSessionId')
      },
    },
  }
  const executor = new DshTaskExecutor({ ctx, logger: { warn() {} }, allowedRoots: [cwd] })
  const result = await executor.run({
    task_id: 'task-subagent',
    session_id: 'cluster-session-subagent',
    spec: { prompt: 'do not resume a child', cwd, resumeDshSessionId: 'subagent-session-1' },
  })
  assert.equal(result.outcome, 'failed')
  assert.equal(resumeCalls, 0)
  assert.match(result.error, /subagent|child/i)
})

test('reuses an already-active DSH agent instead of failing on an owned write handle', async (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'dsh-cluster-live-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  let executor
  let resumeCalls = 0
  let createCalls = 0
  const session = {
    id: 'local-session-live',
    header: { cwd },
    append() {},
  }
  const liveAgent = {
    session,
    followup() {
      executor._onSessionEvent(session, { type: 'turn/end', data: { reason: { kind: 'completed' } } })
    },
    async whenIdle() {},
    cancel() {},
  }
  const ctx = {
    get(name) {
      if (name === 'sessionPersistence') return {}
      if (name === 'agentDefaultModel') return { currentSelection: () => ({ provider: 'openai', model: 'gpt-6-sol' }) }
      return undefined
    },
    agents: {
      get(id) {
        return id === 'local-session-live' ? liveAgent : undefined
      },
      async resume() {
        resumeCalls += 1
        throw new Error('resume must not be called when the local DSH agent is active')
      },
      async create() {
        createCalls += 1
        throw new Error('create must not be called for resumeDshSessionId')
      },
    },
  }
  executor = new DshTaskExecutor({ ctx, logger: { warn() {} }, allowedRoots: [cwd] })
  const result = await executor.run({
    task_id: 'task-live',
    session_id: 'cluster-session-live',
    spec: { prompt: 'continue while open', cwd, resumeDshSessionId: 'local-session-live' },
  })
  assert.equal(result.outcome, 'succeeded')
  assert.equal(resumeCalls, 0)
  assert.equal(createCalls, 0)
  assert.match(result.artifacts[0].data, /"session_id": "local-session-live"/)
})
