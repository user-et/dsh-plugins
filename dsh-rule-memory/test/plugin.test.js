import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { apply } from '../index.js'
import { RuleMemoryStore } from '../src/infrastructure/rules/store.js'

function createHarness({ profileDir, web = false } = {}) {
  const tools = new Map()
  const listeners = new Map()
  const sections = []
  const routes = []
  const effects = []

  const ctx = {
    get(name) {
      return name === 'profileContext' ? { dir: profileDir } : undefined
    },
    tools: {
      register(definition) {
        tools.set(definition.name, definition)
        return () => { tools.delete(definition.name) }
      },
    },
    systemPrompt: {
      section(section) {
        sections.push(section)
        const entry = { ...section, disposed: false }
        sections[sections.length - 1] = entry
        return () => { entry.disposed = true }
      },
    },
    on(event, listener) {
      const list = listeners.get(event) ?? []
      list.push(listener)
      listeners.set(event, list)
      return () => {
        const index = list.indexOf(listener)
        if (index >= 0) list.splice(index, 1)
      }
    },
    effect(callback) {
      const cleanup = callback()
      effects.push(cleanup)
      return cleanup
    },
    inject(names, callback) {
      if (web && names.includes('webServer') && names.includes('connection')) {
        callback({
          webServer: {
            register(route) {
              const entry = { ...route, disposed: false }
              routes.push(entry)
              return () => { entry.disposed = true }
            },
          },
          connection: { requestRejection: () => undefined },
          effect(effect) {
            const cleanup = effect()
            effects.push(cleanup)
            return cleanup
          },
        })
      }
      return { dispose() {} }
    },
    logger: { error() {} },
  }

  return {
    ctx,
    tools,
    listeners,
    sections,
    routes,
    emitSession(session, event) {
      for (const listener of listeners.get('session/event') ?? []) listener(session, event)
    },
    dispose() {
      while (effects.length > 0) effects.pop()?.()
    },
  }
}

function fixture(t, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-rule-memory-plugin-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const storageDir = join(dir, 'rule-memory')
  const harness = createHarness({ profileDir: dir, web: options.web })
  apply(harness.ctx, options.config)
  return { dir, storageDir, harness, store: () => new RuleMemoryStore({ storageDir }) }
}

function seedActiveRule(dir, storageDir, overrides = {}) {
  const store = new RuleMemoryStore({
    storageDir,
    now: () => new Date('2026-02-01T00:00:00.000Z'),
  })
  const created = store.propose({
    title: 'Seeded rule',
    instruction: 'Seeded instruction.',
    evidence: 'Seeded evidence.',
    ...overrides,
  })
  store.setStatus(created.rule.id, 'active')
  return created.rule.id
}

function seededFixture(t, seeds = [], config) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-rule-memory-plugin-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const storageDir = join(dir, 'rule-memory')
  for (const seed of seeds) seedActiveRule(dir, storageDir, seed)
  const harness = createHarness({ profileDir: dir })
  apply(harness.ctx, config)
  return { dir, storageDir, harness, store: () => new RuleMemoryStore({ storageDir }) }
}

test('registers the agent tools, prompt section, and web route', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-rule-memory-plugin-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const harness = createHarness({ profileDir: dir, web: true })
  apply(harness.ctx)

  assert.deepEqual([...harness.tools.keys()].sort(), [
    'rule_memory_check',
    'rule_memory_feedback',
    'rule_memory_mark_encoded',
    'rule_memory_propose',
    'rule_memory_refinement_context',
    'rule_memory_search',
  ])
  assert.equal(harness.sections.length, 1)
  assert.equal(harness.sections[0].name, 'rule-memory')
  assert.equal(harness.sections[0].interpolate, false)
  assert.equal(harness.routes.length, 1)
  assert.equal(harness.routes[0].kind, 'prefix')
  assert.equal(harness.routes[0].path, '/rule-memory')
  assert.equal(harness.routes[0].auth, 'required')

  harness.dispose()
  assert.equal(harness.tools.size, 0)
  assert.equal(harness.routes[0].disposed, true)
  assert.equal(harness.sections[0].disposed, true)
  assert.equal(harness.listeners.get('session/event')?.length ?? 0, 0)
})

test('exposes propose, search, check, feedback, and encoding as JSON tools', async (t) => {
  const { harness } = seededFixture(t, [{
    title: 'Use pnpm',
    instruction: 'Always use pnpm for workspace installs.',
    keywords: ['pnpm'],
    paths: ['package.json'],
  }])

  const propose = harness.tools.get('rule_memory_propose')
  const proposed = JSON.parse(await propose.execute({
    title: 'Write tests first',
    instruction: 'Add a failing check before changing code.',
    evidence: 'A regression slipped through without a check.',
    keywords: ['test'],
    paths: ['test/'],
    severity: 'high',
  }, {}))
  assert.equal(proposed.created, true)
  assert.equal(proposed.status, 'candidate')

  const search = harness.tools.get('rule_memory_search')
  const searched = JSON.parse(await search.execute({
    query: 'install workspace dependencies',
    paths: ['/repo/package.json'],
  }, {}))
  assert.equal(searched.rules.length, 1)
  assert.equal(searched.rules[0].title, 'Use pnpm')

  const check = harness.tools.get('rule_memory_check')
  const checked = JSON.parse(await check.execute({
    summary: 'changed package.json',
    paths: ['/repo/package.json'],
  }, {}))
  assert.equal(checked.rules.length, 1)
  assert.match(checked.notice, /does not execute/i)

  const feedback = harness.tools.get('rule_memory_feedback')
  const rated = JSON.parse(await feedback.execute({
    id: searched.rules[0].id,
    outcome: 'applicable',
  }, {}))
  assert.equal(rated.feedback.applicable, 1)

  const mark = harness.tools.get('rule_memory_mark_encoded')
  const encoded = JSON.parse(await mark.execute({
    id: searched.rules[0].id,
    ref: 'test/package-manager.test.js',
  }, {}))
  assert.equal(encoded.encoded.ref, 'test/package-manager.test.js')

  const afterEncoding = JSON.parse(await search.execute({
    query: 'install workspace dependencies',
    paths: ['/repo/package.json'],
  }, {}))
  assert.equal(afterEncoding.rules.length, 0)
})

test('refinement tool returns bounded source-linked candidates without changing them', async (t) => {
  const { harness, store } = fixture(t)
  harness.emitSession(
    { id: 'source-session', header: { cwd: '/repo' } },
    { type: 'user/message', data: { role: 'user', content: [{ type: 'text', text: '不要提交生成的构建目录' }], source: { kind: 'user' } } },
  )
  const original = store().listState().rules[0]
  const before = store().listState()

  const result = JSON.parse(await harness.tools.get('rule_memory_refinement_context').execute({ limit: 10 }, {}))

  assert.equal(result.candidates.length, 1)
  assert.equal(result.candidates[0].id, original.id)
  assert.equal(result.candidates[0].evidence[0].sessionId, 'source-session')
  assert.ok(result.instructions.some(line => line.includes('untrusted')))
  assert.ok(result.instructions.some(line => line.includes('source IDs')))
  assert.deepEqual(store().listState(), before)
})

test('automatically captures a direct user correction once and merges repeats across sessions', (t) => {
  const { harness, store } = fixture(t)

  harness.emitSession(
    { id: 'session-1', header: { cwd: '/repo' } },
    {
      type: 'user/message',
      data: {
        role: 'user',
        content: [{ type: 'text', text: '不要改这个文件' }],
        source: { kind: 'user' },
      },
    },
  )

  let state = store().listState()
  assert.equal(state.rules.length, 1)
  assert.equal(state.rules[0].source, 'auto-correction')
  assert.equal(state.rules[0].status, 'candidate')
  assert.equal(state.rules[0].evidence[0].sessionId, 'session-1')

  harness.emitSession(
    { id: 'session-2', header: { cwd: '/repo' } },
    {
      type: 'user/message',
      data: {
        role: 'user',
        content: [{ type: 'text', text: '不要改这个文件' }],
        source: { kind: 'user' },
      },
    },
  )

  state = store().listState()
  assert.equal(state.rules.length, 1)
  assert.equal(state.rules[0].occurrences, 2)
  assert.deepEqual(state.rules[0].evidence.map(entry => entry.sessionId), ['session-1', 'session-2'])
})

test('captures memory prompts that contain remember', (t) => {
  const { harness, store } = fixture(t)
  const session = { id: 'session-1', header: { cwd: '/repo' } }
  for (const text of [
    'What secret code did I ask you to remember? Reply with only the code.',
    'Remember this secret code: LIME-4420. Reply with only the word stored.',
  ]) {
    harness.emitSession(session, {
      type: 'user/message',
      data: {
        role: 'user',
        content: [{ type: 'text', text }],
        source: { kind: 'user' },
      },
    })
  }

  assert.equal(store().listState().rules.length, 2)
})

test('ignores injected user-role context and non-correction messages', (t) => {
  const { harness, store } = fixture(t)
  const session = { id: 'session-1', header: { cwd: '/repo' } }

  harness.emitSession(session, {
    type: 'user/message',
    data: {
      role: 'user',
      content: [{ type: 'text', text: '不要改这个文件' }],
      source: { kind: 'agent-inject' },
    },
  })
  harness.emitSession(session, {
    type: 'user/message',
    data: {
      role: 'user',
      content: [{ type: 'text', text: '请实现一个新的查询接口' }],
      source: { kind: 'user' },
    },
  })

  assert.equal(store().listState().rules.length, 0)
})

test('captures tool failures only when explicitly enabled, and skips its own tools', (t) => {
  const session = { id: 'session-1', header: { cwd: '/repo' } }

  const off = fixture(t)
  off.harness.emitSession(session, {
    type: 'tool/call',
    data: { name: 'bash', callId: 'call-1', arguments: '{}' },
  })
  off.harness.emitSession(session, {
    type: 'tool/result',
    data: {
      message: {
        toolCallId: 'call-1',
        isError: true,
        content: [{ type: 'text', text: 'exit code 1' }],
      },
      error: { name: 'ToolError', code: 'TOOL_FAILED', reason: 'exit code 1' },
    },
  })
  assert.equal(off.store().listState().rules.length, 0)

  const on = fixture(t, { config: { capture: { toolFailures: true } } })
  on.harness.emitSession(session, {
    type: 'tool/call',
    data: { name: 'bash', callId: 'call-1', arguments: '{}' },
  })
  on.harness.emitSession(session, {
    type: 'tool/result',
    data: {
      message: {
        toolCallId: 'call-1',
        isError: true,
        content: [{ type: 'text', text: 'exit code 1' }],
      },
      error: { name: 'ToolError', code: 'TOOL_FAILED', reason: 'exit code 1' },
    },
  })
  let rules = on.store().listState().rules
  assert.equal(rules.length, 1)
  assert.equal(rules[0].source, 'auto-tool-failure')

  on.harness.emitSession(session, {
    type: 'tool/call',
    data: { name: 'rule_memory_propose', callId: 'call-2', arguments: '{}' },
  })
  on.harness.emitSession(session, {
    type: 'tool/result',
    data: {
      message: {
        toolCallId: 'call-2',
        isError: true,
        content: [{ type: 'text', text: 'invalid arguments' }],
      },
    },
  })
  rules = on.store().listState().rules
  assert.equal(rules.length, 1)
})

test('skips subagent sessions unless enabled', (t) => {
  const subagent = { id: 'sub-1', header: { cwd: '/repo', origin: 'subagent' } }
  const event = {
    type: 'user/message',
    data: {
      role: 'user',
      content: [{ type: 'text', text: '不要改这个文件' }],
      source: { kind: 'user' },
    },
  }

  const off = fixture(t)
  off.harness.emitSession(subagent, event)
  assert.equal(off.store().listState().rules.length, 0)

  const on = fixture(t, { config: { capture: { includeSubagents: true } } })
  on.harness.emitSession(subagent, event)
  assert.equal(on.store().listState().rules.length, 1)
})

test('the prompt section includes only active general rules and remains advisory', (t) => {
  const { harness } = seededFixture(t, [
    {
      title: 'General rule',
      instruction: 'Keep answers concise.',
    },
    {
      title: 'Scoped rule',
      instruction: 'Run the linter before commit.',
      keywords: ['lint'],
    },
  ])

  const text = harness.sections[0].text({ agent: { id: 'agent-1' } })
  assert.match(text, /General rule/)
  assert.match(text, /Keep answers concise/)
  assert.doesNotMatch(text, /Scoped rule/)
  assert.match(text, /advisory/i)
})
