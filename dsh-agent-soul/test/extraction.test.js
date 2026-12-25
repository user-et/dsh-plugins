import test from 'node:test'
import assert from 'node:assert/strict'
import { apply as applyRules } from '../src/runtime/mind/rules.js'
import { DAILY_PROMPT, createRuleExtraction, ensureDailyRuleExtraction } from '../src/runtime/mind/extraction.js'

function makeFs(initial = '') {
  let content = initial
  let version = 0
  const target = { path: '/profile/AGENTS.md' }
  const fs = {
    processPathFromHostPath: value => value,
    async resolve(path) { return { path } },
    processPath(value) { return value.path },
    contains() { return true },
    async stat() { return content === null ? undefined : { type: 'file', version: String(version) } },
    async readText() { return content },
    async writeText(_target, next, expected) {
      if (expected?.kind === 'replaceIfVersion' && expected.version !== String(version)) {
        throw Object.assign(new Error('stale'), { code: 'FS_STALE_VERSION' })
      }
      if (expected?.kind === 'createIfAbsent' && content !== null) {
        throw Object.assign(new Error('exists'), { code: 'FS_NOT_OBSERVED' })
      }
      content = next
      version += 1
      return { version: String(version) }
    },
    value() { return content },
  }
  return fs
}

function makeStore(rules) {
  return { listState: () => ({ rules }) }
}

function candidate(id, evidence) {
  return {
    id,
    source: 'auto-correction',
    status: 'candidate',
    title: `Rule ${id}`,
    instruction: `Preserve behavior for ${id}`,
    evidence,
  }
}

test('extraction never promotes candidates automatically, even after repeated independent sessions', async () => {
  const repeated = candidate('rm-repeated', [
    { sessionId: 'session-a', text: 'first' },
    { sessionId: 'session-a', text: 'same session' },
    { sessionId: 'session-b', text: 'second' },
  ])
  const oneOff = candidate('rm-one-off', [{ sessionId: 'session-a', text: 'single' }])
  const fs = makeFs('Existing policy.\n')
  const extraction = createRuleExtraction({ store: makeStore([repeated, oneOff]), fs, globalRoot: '/profile' })

  const result = await extraction.extract()

  assert.deepEqual(result.promoted, [])
  assert.deepEqual(result.retained, ['rm-repeated', 'rm-one-off'])
  assert.match(fs.value(), /Existing policy\./)
  assert.doesNotMatch(fs.value(), /dsh-agent-soul-rule/)
  assert.equal(repeated.status, 'candidate')
  assert.equal(oneOff.status, 'candidate')
})

test('explicit long-term selection promotes one candidate through the same extraction flow', async () => {
  const rule = candidate('rm-explicit', [{ sessionId: 'session-a', text: 'user asked' }])
  const fs = makeFs()
  const extraction = createRuleExtraction({ store: makeStore([rule]), fs, globalRoot: '/profile' })

  const result = await extraction.extract({ ruleIds: ['rm-explicit'], explicitLongTerm: true })

  assert.deepEqual(result.promoted, ['rm-explicit'])
  assert.deepEqual(result.retained, [])
  assert.match(fs.value(), /<!-- dsh-agent-soul-rule:rm-explicit -->/)
})

test('explicit long-term selection can promote a manually proposed candidate', async () => {
  const rule = { ...candidate('rm-manual', [{ sessionId: 'session-a' }]), source: 'manual' }
  const fs = makeFs()
  const extraction = createRuleExtraction({ store: makeStore([rule]), fs, globalRoot: '/profile' })

  const result = await extraction.extract({ ruleIds: ['rm-manual'], explicitLongTerm: true })

  assert.deepEqual(result.promoted, ['rm-manual'])
  assert.deepEqual(result.retained, [])
  assert.match(fs.value(), /<!-- dsh-agent-soul-rule:rm-manual -->/)
})

test('explicit extraction tool uses the shared promotion flow', async () => {
  const rule = candidate('rm-tool', [{ sessionId: 'session-a' }])
  const fs = makeFs()
  const tools = new Map()
  const ctx = {
    tools: { register(definition) { tools.set(definition.name, definition); return () => {} } },
    systemPrompt: { section() { return () => {} } },
    effect(run) { return run() },
    on() { return () => {} },
    inject() {},
    get() { return undefined },
  }
  applyRules(ctx, { store: makeStore([rule]), fs, globalRoot: '/profile' })

  const output = JSON.parse(await tools.get('rule_memory_extract').execute({
    ruleIds: ['rm-tool'],
    explicitLongTerm: true,
  }))

  assert.deepEqual(output, { promoted: ['rm-tool'], retained: [] })
  assert.match(fs.value(), /<!-- dsh-agent-soul-rule:rm-tool -->/)
})

test('manual refinement context includes non-archived constraints as source-linked data', async () => {
  const tools = new Map()
  const ctx = {
    tools: { register(definition) { tools.set(definition.name, definition); return () => {} } },
    systemPrompt: { section() { return () => {} } },
    effect(run) { return run() },
    on() { return () => {} },
    inject() {},
    get() { return undefined },
  }
  applyRules(ctx, {
    store: {
      listState: () => ({ rules: [] }),
      refinementContext: () => ({ candidates: [], concepts: [], relations: [] }),
    },
    constraintSources: () => [{ scope: 'workspace', workspaceId: 'work-1', records: [
      { id: 'constraint-open', status: 'candidate', text: 'Keep changes scoped', occurrences: 2, evidence: ['User explicitly requested this.'] },
      { id: 'constraint-archived', status: 'archived', text: 'Do not expose this', occurrences: 1, evidence: ['Archived source.'] },
    ] }],
  })

  const output = JSON.parse(await tools.get('rule_memory_refinement_context').execute({}))

  assert.deepEqual(output.constraints, [{
    id: 'constraint-open', scope: 'workspace', workspaceId: 'work-1', status: 'candidate',
    text: 'Keep changes scoped', occurrences: 2, evidence: ['User explicitly requested this.'],
  }])
  assert.doesNotMatch(JSON.stringify(output.constraints), /constraint-archived|Do not expose this/)
  assert.match(output.instructions.join(' '), /human review/)
})

test('scheduled refinement prompt uses the manual context and never promotes or archives', async () => {
  assert.match(DAILY_PROMPT, /rule_memory_refinement_context/)
  assert.match(DAILY_PROMPT, /constraint_memory_propose/)
  assert.match(DAILY_PROMPT, /human review/)
  assert.doesNotMatch(DAILY_PROMPT, /rule_memory_extract/i)
  assert.match(DAILY_PROMPT, /do not .*archive/i)
})

test('explicit extraction is idempotent and revocation removes only its marked rule', async () => {
  const first = candidate('rm-first', [{ sessionId: 'session-a' }, { sessionId: 'session-b' }])
  const second = candidate('rm-second', [{ sessionId: 'session-c' }, { sessionId: 'session-d' }])
  const fs = makeFs('Keep this line.\n')
  const extraction = createRuleExtraction({ store: makeStore([first, second]), fs, globalRoot: '/profile' })

  await extraction.extract({ ruleIds: ['rm-first', 'rm-second'], explicitLongTerm: true })
  const once = fs.value()
  await extraction.extract({ ruleIds: ['rm-first', 'rm-second'], explicitLongTerm: true })
  assert.equal(fs.value(), once)

  const result = await extraction.revoke('rm-first')
  assert.equal(result.removed, true)
  assert.match(fs.value(), /Keep this line\./)
  assert.doesNotMatch(fs.value(), /rm-first/)
  assert.match(fs.value(), /rm-second/)
})

test('daily extraction schedule is created once at Shanghai midnight', async () => {
  const entries = []
  const schedule = {
    async catalog() { return entries },
    async create(request) {
      const entry = { id: `task-${entries.length + 1}`, ...request }
      entries.push(entry)
      return entry
    },
  }

  await ensureDailyRuleExtraction(schedule)
  await ensureDailyRuleExtraction(schedule)

  assert.equal(entries.length, 1)
  assert.deepEqual(entries[0].timing, { kind: 'daily', daily: { time: '00:00', time_zone: 'Asia/Shanghai' } })
  assert.equal(entries[0].target.kind, 'new')
  assert.match(entries[0].prompt, /rule_memory_refinement_context/)
  assert.match(entries[0].prompt, /rule_memory_propose/)
  assert.doesNotMatch(entries[0].prompt, /rule_memory_extract/)
})

test('concurrent daily schedule setup shares one creation', async () => {
  const entries = []
  let releaseCatalog
  const catalogGate = new Promise(resolve => { releaseCatalog = resolve })
  const schedule = {
    async catalog() {
      await catalogGate
      return entries
    },
    async create(request) {
      const entry = { id: 'task-concurrent', ...request }
      entries.push(entry)
      return entry
    },
  }
  const first = ensureDailyRuleExtraction(schedule)
  const second = ensureDailyRuleExtraction(schedule)
  releaseCatalog()
  await Promise.all([first, second])

  assert.equal(entries.length, 1)
})
