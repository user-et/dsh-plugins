import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { RuleMemoryStore, RuleMemoryStoreError } from '../src/infrastructure/rules/store.js'

const START = Date.parse('2026-02-01T00:00:00.000Z')

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-rule-memory-store-'))
  let nowMs = START
  let id = 0
  const store = new RuleMemoryStore({
    storageDir: dir,
    now: () => new Date(nowMs += 1_000),
    idFactory: () => `rm-${++id}`,
  })
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return { dir, store }
}

function proposal(overrides = {}) {
  return {
    title: 'Use pnpm',
    instruction: 'Always use pnpm for workspace commands.',
    evidence: 'The previous attempt used npm.',
    ...overrides,
  }
}

test('propose creates a candidate and merges repeated evidence by rule content', (t) => {
  const { store } = fixture(t)

  const first = store.propose(proposal({ keywords: ['package'], paths: ['package.json'] }))
  assert.equal(first.created, true)
  assert.equal(first.rule.status, 'candidate')
  assert.equal(first.rule.source, 'manual')
  assert.equal(first.rule.occurrences, 1)
  assert.equal(first.rule.evidence.length, 1)
  assert.equal(first.rule.evidence[0].kind, 'manual')
  assert.equal(first.rule.needsEscalation, false)

  const second = store.propose(proposal({
    title: 'Repeated pnpm mistake',
    evidence: 'It happened again in another session.',
    keywords: ['install'],
    paths: ['pnpm-lock.yaml'],
    severity: 'high',
  }))

  assert.equal(second.created, false)
  assert.equal(second.rule.id, first.rule.id)
  assert.equal(second.rule.title, 'Use pnpm')
  assert.equal(second.rule.occurrences, 2)
  assert.deepEqual(second.rule.keywords, ['package', 'install'])
  assert.deepEqual(second.rule.paths, ['package.json', 'pnpm-lock.yaml'])
  assert.equal(second.rule.severity, 'high')
  assert.equal(second.rule.evidence.length, 2)
})

test('concepts are human-governed, merge explicitly, and expose alias conflicts', (t) => {
  const { store } = fixture(t)
  const first = store.proposeConcept({ label: 'Package manager', aliases: ['包管理器'], description: 'Installs dependencies.' })
  const duplicate = store.proposeConcept({ label: '依赖管理器', aliases: ['包管理器'] })
  assert.equal(first.concept.status, 'candidate')
  assert.equal(duplicate.concept.status, 'candidate')
  assert.equal(store.listState().conceptConflicts.length, 1)
  const merged = store.mergeConcepts(duplicate.concept.id, first.concept.id)
  assert.equal(merged.id, first.concept.id)
  assert.ok(merged.aliases.includes('依赖管理器'))
  assert.equal(store.listState().concepts.length, 1)
  assert.equal(store.setConceptStatus(first.concept.id, 'active').status, 'active')
})

test('concept relations remain candidates until reviewed and detect is-a cycles', (t) => {
  const { store } = fixture(t)
  const animal = store.proposeConcept({ label: 'Animal' }).concept
  const mammal = store.proposeConcept({ label: 'Mammal' }).concept
  const relation = store.proposeRelation({ from: mammal.id, type: 'is-a', to: animal.id }).relation
  assert.equal(relation.status, 'candidate')
  store.setRelationStatus(relation.id, 'active')
  const reverse = store.proposeRelation({ from: animal.id, type: 'is-a', to: mammal.id }).relation
  assert.ok(store.listState().conceptConflicts.some(conflict => conflict.type === 'relation-cycle' && conflict.ids.includes(reverse.id)))
})

test('refinement context returns bounded candidate evidence without changing state', (t) => {
  const { store } = fixture(t)
  const first = store.captureUserCorrection({ text: '不要再把构建输出提交进仓库', sessionId: 'session-a' }).rule
  const active = store.propose({ title: 'Active', instruction: 'Active rule.', evidence: 'Reviewed.' }).rule
  store.setStatus(active.id, 'active')
  const before = store.listState()

  const context = store.refinementContext({ limit: 5 })

  assert.deepEqual(context.candidates.map(rule => rule.id), [first.id])
  assert.equal(context.candidates[0].evidence[0].sessionId, 'session-a')
  assert.deepEqual(context.concepts, [])
  assert.deepEqual(context.relations, [])
  assert.deepEqual(store.listState(), before)
})

test('loads v1 rule state and writes it back in the v2 concept schema', (t) => {
  const { dir } = fixture(t)
  const path = join(dir, 'rules.json')
  const original = new RuleMemoryStore({ storageDir: dir })
  const rule = original.propose(proposal()).rule
  const legacy = JSON.parse(readFileSync(path, 'utf8'))
  legacy.version = 1
  delete legacy.concepts
  delete legacy.relations
  writeFileSync(path, `${JSON.stringify(legacy)}\n`)

  const migrated = new RuleMemoryStore({ storageDir: dir })
  assert.equal(migrated.listState().rules[0].id, rule.id)
  assert.deepEqual(migrated.listState().concepts, [])
  migrated.proposeConcept({ label: 'Package manager' })
  const persisted = JSON.parse(readFileSync(path, 'utf8'))
  assert.equal(persisted.version, 2)
  assert.equal(persisted.rules[0].id, rule.id)
  assert.equal(persisted.concepts[0].label, 'Package manager')
})

test('loads early v2 state without concept arrays and preserves its rules', (t) => {
  const { dir, store } = fixture(t)
  const rule = store.propose(proposal()).rule
  const path = join(dir, 'rules.json')
  const legacyV2 = JSON.parse(readFileSync(path, 'utf8'))
  delete legacyV2.concepts
  delete legacyV2.relations
  writeFileSync(path, `${JSON.stringify(legacyV2)}\n`)

  const reopened = new RuleMemoryStore({ storageDir: dir })
  const state = reopened.listState()
  assert.equal(state.error, null)
  assert.equal(state.rules[0].id, rule.id)
  assert.deepEqual(state.concepts, [])
  assert.deepEqual(state.relations, [])
})

test('re-proposing an archived rule creates a fresh candidate', (t) => {
  const { store } = fixture(t)
  const first = store.propose(proposal())
  store.setStatus(first.rule.id, 'archived')

  const again = store.propose(proposal())

  assert.equal(again.created, true)
  assert.notEqual(again.rule.id, first.rule.id)
  assert.equal(again.rule.status, 'candidate')
})

test('search returns active relevant rules, increments hits, and skips inactive or encoded rules', (t) => {
  const { store } = fixture(t)
  const general = store.propose(proposal({ title: 'General', instruction: 'General rule.' }))
  const scoped = store.propose(proposal({
    title: 'Scoped',
    instruction: 'Scoped rule.',
    keywords: ['alpha'],
  }))
  const candidate = store.propose(proposal({ title: 'Candidate', instruction: 'Candidate rule.' }))
  store.setStatus(general.rule.id, 'active')
  store.setStatus(scoped.rule.id, 'active')

  const generalHits = store.search({ query: '', paths: [] })
  assert.deepEqual(generalHits.map(entry => entry.id), [general.rule.id])
  assert.ok(generalHits[0].score > 0)

  const scopedHits = store.search({ query: 'alpha work', paths: [] })
  assert.ok(scopedHits.some(entry => entry.id === scoped.rule.id))
  assert.ok(scopedHits.every(entry => entry.id !== candidate.rule.id))

  const after = store.listState().rules
  assert.equal(after.find(entry => entry.id === general.rule.id).hits, 2)
  assert.equal(after.find(entry => entry.id === scoped.rule.id).hits, 1)

  store.markEncoded(scoped.rule.id, 'test/alpha.test.js')
  const encodedHits = store.search({ query: 'alpha work', paths: [] })
  assert.ok(encodedHits.every(entry => entry.id !== scoped.rule.id))

  store.clearEncoded(scoped.rule.id)
  const visibleAgain = store.search({ query: 'alpha work', paths: [] })
  assert.ok(visibleAgain.some(entry => entry.id === scoped.rule.id))
})

test('feedback lowers a rule in subsequent rankings without deleting it', (t) => {
  const { store } = fixture(t)
  const first = store.propose(proposal({ title: 'First', instruction: 'First rule.' }))
  const second = store.propose(proposal({ title: 'Second', instruction: 'Second rule.' }))
  store.setStatus(first.rule.id, 'active')
  store.setStatus(second.rule.id, 'active')

  const before = store.search({ query: '', paths: [] })
  assert.equal(before.length, 2)

  const [loweredId, retainedId] = before.map(entry => entry.id)
  const lowered = store.feedback(loweredId, 'not-applicable')
  assert.equal(lowered.feedback.notApplicable, 1)

  const after = store.search({ query: '', paths: [] })
  assert.deepEqual(after.map(entry => entry.id), [retainedId, loweredId])
  assert.equal(store.listState().rules.length, 2)
})

test('status, editing, archive-only deletion, and invalid input are enforced', (t) => {
  const { store } = fixture(t)
  const created = store.propose(proposal())

  assert.throws(
    () => store.deleteRule(created.rule.id),
    error => error instanceof RuleMemoryStoreError && error.code === 'not-archived',
  )
  assert.throws(
    () => store.setStatus(created.rule.id, 'sleeping'),
    error => error instanceof RuleMemoryStoreError && error.code === 'invalid-input',
  )
  assert.throws(
    () => store.propose(proposal({ instruction: '' })),
    error => error instanceof RuleMemoryStoreError && error.code === 'invalid-input',
  )
  assert.throws(
    () => store.feedback(created.rule.id, 'maybe'),
    error => error instanceof RuleMemoryStoreError && error.code === 'invalid-input',
  )

  const edited = store.updateRule(created.rule.id, {
    title: 'Edited title',
    instruction: 'Edited instruction.',
    keywords: ['one', 'one', 'two'],
    paths: ['src/'],
    severity: 'high',
    mode: 'check',
    checkCommand: 'node --test',
  })
  assert.equal(edited.title, 'Edited title')
  assert.deepEqual(edited.keywords, ['one', 'two'])
  assert.deepEqual(edited.paths, ['src/'])
  assert.equal(edited.severity, 'high')
  assert.equal(edited.mode, 'check')
  assert.equal(edited.checkCommand, 'node --test')

  const active = store.setStatus(created.rule.id, 'active')
  assert.equal(active.status, 'active')
  store.setStatus(created.rule.id, 'archived')
  store.deleteRule(created.rule.id)
  assert.equal(store.listState().rules.length, 0)
})

test('escalation is suggested only for an active rule that has repeated', (t) => {
  const { store } = fixture(t)
  const first = store.propose(proposal())
  assert.equal(first.rule.needsEscalation, false)

  store.propose(proposal())
  const candidate = store.listState().rules[0]
  assert.equal(candidate.status, 'candidate')
  assert.equal(candidate.needsEscalation, false)

  const active = store.setStatus(first.rule.id, 'active')
  assert.equal(active.needsEscalation, true)
})

test('automatic corrections are candidates and merge across sessions', (t) => {
  const { store } = fixture(t)

  const first = store.captureUserCorrection({
    text: '不要 改 README!!',
    sessionId: 'session-1',
    cwd: '/repo',
  })
  assert.equal(first.created, true)
  assert.equal(first.rule.source, 'auto-correction')
  assert.equal(first.rule.status, 'candidate')
  assert.equal(first.rule.instruction, '不要 改 README!!')
  assert.equal(first.rule.occurrences, 1)
  assert.equal(first.rule.evidence[0].kind, 'user-correction')
  assert.equal(first.rule.evidence[0].sessionId, 'session-1')
  assert.equal(first.rule.evidence[0].cwd, '/repo')

  const second = store.captureUserCorrection({
    text: '不要 改 readme',
    sessionId: 'session-2',
  })
  assert.equal(second.created, false)
  assert.equal(second.rule.id, first.rule.id)
  assert.equal(second.rule.occurrences, 2)
  assert.deepEqual(second.rule.evidence.map(entry => entry.sessionId), ['session-1', 'session-2'])
})

test('automatic tool failures merge by tool and normalized error', (t) => {
  const { store } = fixture(t)

  const first = store.captureToolFailure({
    tool: 'bash',
    error: 'exit code 1\ncommand failed',
    sessionId: 'session-1',
  })
  assert.equal(first.created, true)
  assert.equal(first.rule.source, 'auto-tool-failure')
  assert.equal(first.rule.status, 'candidate')
  assert.equal(first.rule.evidence[0].kind, 'tool-failure')
  assert.equal(first.rule.evidence[0].tool, 'bash')
  assert.ok(first.rule.keywords.includes('bash'))

  const second = store.captureToolFailure({
    tool: 'bash',
    error: 'exit code 1\ncommand failed',
    sessionId: 'session-2',
  })
  assert.equal(second.created, false)
  assert.equal(second.rule.occurrences, 2)
  assert.equal(second.rule.evidence.length, 2)
})

test('evidence is bounded while the occurrence count keeps growing', (t) => {
  const { store } = fixture(t)
  for (let index = 0; index < 55; index += 1) {
    store.propose(proposal({ evidence: `evidence-${index}` }))
  }
  const rule = store.listState().rules[0]
  assert.equal(rule.occurrences, 55)
  assert.equal(rule.evidence.length, 50)
  assert.equal(rule.evidence.at(-1).text, 'evidence-54')
})

test('general prompt rules exclude scoped, encoded, and inactive rules', (t) => {
  const { store } = fixture(t)
  const general = store.propose(proposal({ title: 'General', instruction: 'General rule.' }))
  const scoped = store.propose(proposal({
    title: 'Scoped',
    instruction: 'Scoped rule.',
    keywords: ['alpha'],
  }))
  const encoded = store.propose(proposal({ title: 'Encoded', instruction: 'Encoded rule.' }))
  store.setStatus(general.rule.id, 'active')
  store.setStatus(scoped.rule.id, 'active')
  store.setStatus(encoded.rule.id, 'active')
  store.markEncoded(encoded.rule.id, 'test/encoded.test.js')

  const rules = store.generalRules(10)
  assert.deepEqual(rules.map(entry => entry.id), [general.rule.id])
})

test('state persists across store instances and keeps its version', (t) => {
  const { dir, store } = fixture(t)
  const first = store.propose(proposal())
  store.setStatus(first.rule.id, 'active')

  const reopened = new RuleMemoryStore({ storageDir: dir })
  const state = reopened.listState()
  assert.equal(state.version, 2)
  assert.equal(state.rules.length, 1)
  assert.equal(state.rules[0].id, first.rule.id)
  assert.equal(state.rules[0].status, 'active')
})

test('a corrupt state file is reported and blocks writes instead of being overwritten', (t) => {
  const { dir } = fixture(t)
  const path = join(dir, 'rules.json')
  writeFileSync(path, '{ definitely not json', 'utf8')

  const broken = new RuleMemoryStore({ storageDir: dir })
  const state = broken.listState()
  assert.match(state.error, /invalid/i)
  assert.equal(state.rules.length, 0)

  assert.throws(
    () => broken.propose(proposal()),
    error => error instanceof RuleMemoryStoreError && error.code === 'invalid-state',
  )
  assert.equal(readFileSync(path, 'utf8'), '{ definitely not json')
})
