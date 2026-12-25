import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ConstraintMemory } from '../src/runtime/mind/constraint-memory.js'
import { EmotionState } from '../src/runtime/state/emotion.js'
import { RuleMemoryStore } from '../src/runtime/mind/rule-store.js'
import { migrateLegacyCandidateEvidence, openAgentSoulDomain } from '../src/runtime/mind/profile.js'

const defaults = {
  initialEnergy: 80,
  baselineMood: 65,
  moodChangeRange: 10,
  energyCostPerMessage: 1,
  recoveryDelayMs: 300_000,
  recoveryIntervalMs: 60_000,
  energyRecoveryPerInterval: 2,
  moodRecoveryRatio: 0.15,
}

function tempDir(t) {
  const dir = mkdtempSync(join(tmpdir(), 'agent-soul-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}

test('emotion state evolves within bounds and recovers after the configured delay', () => {
  const state = new EmotionState(defaults, () => 0, 1_000)
  state.interact(1_000)
  state.recover(300_999)
  assert.deepEqual(state.snapshot(), { energy: 79, mood: 60 })
  state.recover(361_000)
  assert.equal(state.snapshot().energy, 81)
  assert.equal(state.snapshot().mood, 60.75)
})

test('constraints stay candidates until approval and workspace scope stays isolated', t => {
  const memory = new ConstraintMemory(tempDir(t))
  const global = memory.propose({ scope: 'global', text: 'Use concise responses', evidence: 'User request' })
  const workspace = memory.propose({ scope: 'workspace', workspaceId: 'ws-alpha', text: 'Preserve this API', evidence: 'Project decision' })
  assert.deepEqual(memory.activeForPrompt('global'), [])
  memory.setStatus('global', undefined, global.id, 'active')
  memory.setStatus('workspace', 'ws-alpha', workspace.id, 'active')
  assert.deepEqual(memory.activeForPrompt('global').map(item => item.text), ['Use concise responses'])
  assert.deepEqual(memory.activeForPrompt('workspace', 'ws-alpha').map(item => item.text), ['Preserve this API'])
  assert.deepEqual(memory.activeForPrompt('workspace', 'ws-beta'), [])
})

test('captures typed evidence groups without creating rules and retains every source across reloads', t => {
  const storageDir = tempDir(t)
  let timestamp = 0
  const options = { storageDir, now: () => new Date(Date.UTC(2025, 0, 1, 0, 0, timestamp++)) }
  const store = new RuleMemoryStore(options)
  for (let index = 0; index < 225; index += 1) {
    store.captureUserCorrection({ text: 'Use the stable API', sessionId: `session-${index}`, scope: 'global' })
  }
  store.captureUserCorrection({ text: 'Use the stable API', sessionId: 'workspace-session', scope: 'workspace', workspaceId: 'ws-alpha' })
  store.captureToolFailure({ tool: 'write_file', error: 'permission denied', sessionId: 'failed-session' })

  const state = store.listState()
  assert.deepEqual(state.rules, [])
  assert.equal(state.evidence.length, 3)
  const correction = state.evidence.find(item => item.kind === 'user-correction' && item.scope === 'global')
  assert.equal(correction.occurrences, 225)
  assert.equal(correction.sources.length, 225)
  assert.equal(correction.sources.at(-1).sessionId, 'session-224')
  assert.equal(state.evidence.find(item => item.kind === 'user-correction' && item.scope === 'workspace').workspaceId, 'ws-alpha')
  assert.equal(state.evidence.find(item => item.kind === 'tool-failure').kind, 'tool-failure')

  const reloaded = new RuleMemoryStore(options)
  const persisted = reloaded.listState().evidence.find(item => item.kind === 'user-correction' && item.scope === 'global')
  assert.equal(persisted.occurrences, 225)
  assert.equal(persisted.sources.length, 225)
  assert.equal(persisted.sources.at(-1).sessionId, 'session-224')
})

test('deleting an evidence group leaves independently proposed rules untouched', () => {
  const store = new RuleMemoryStore()
  store.propose({ title: 'Keep rule', instruction: 'Keep this candidate', evidence: 'Manual source' })
  const rulesBefore = store.listState().rules
  const evidence = store.captureUserCorrection({ text: 'Separate observation' })
  store.deleteEvidence(evidence.id)
  assert.deepEqual(store.listState().evidence, [])
  assert.deepEqual(store.listState().rules, rulesBefore)
})

test('refinement exposes source groups and deleting a linked source marks, not removes, its candidate', () => {
  const store = new RuleMemoryStore()
  const source = store.captureUserCorrection({ text: 'Keep scope local', sessionId: 'session-1' })
  const proposal = store.propose({
    title: 'Keep scope local', instruction: 'Do not cross workspace scope.', evidence: 'Observed correction.',
    evidenceGroupIds: [source.id],
  })

  const context = store.refinementContext()
  assert.equal(context.evidenceGroups[0].id, source.id)
  assert.deepEqual(context.candidates[0].evidenceGroupIds, [source.id])
  store.deleteEvidence(source.id)
  const retained = store.listState().rules.find(rule => rule.id === proposal.rule.id)
  assert.deepEqual(retained.missingEvidenceGroupIds, [source.id])
  assert.equal(store.listState().rules.length, 1)
})

test('legacy candidate evidence migration is idempotent and preserves non-candidate rules', () => {
  const active = { id: 'active-rule', status: 'active', source: 'auto-correction', evidence: [], occurrences: 9 }
  const candidate = {
    id: 'old-candidate', status: 'candidate', source: 'auto-correction', occurrences: 5,
    firstSeenAt: '2026-01-01T00:00:00.000Z', lastSeenAt: '2026-01-02T00:00:00.000Z',
    evidence: [{ text: 'Do not rewrite user files', at: '2026-01-01T00:00:00.000Z', sessionId: 's1' }],
  }
  const missing = {
    id: 'old-missing', status: 'candidate', source: 'auto-tool-failure', occurrences: 3,
    firstSeenAt: '2026-01-01T00:00:00.000Z', lastSeenAt: '2026-01-02T00:00:00.000Z', evidence: [],
  }
  const migrated = migrateLegacyCandidateEvidence({ rules: [active, candidate, missing], evidence: [] })
  assert.deepEqual(migrated.rules, [active])
  assert.equal(migrated.evidence.reduce((sum, group) => sum + group.occurrences, 0), 8)
  assert.ok(migrated.evidence.some(group => group.textMissing === true && group.occurrences === 3))
  assert.deepEqual(migrateLegacyCandidateEvidence(migrated), migrated)
})

test('legacy evidence migration uses valid fallback timestamps and merges existing matching groups without duplication', () => {
  const existing = {
    id: 'captured', kind: 'user-correction', scope: 'global', text: 'Keep source intact', occurrences: 1,
    sources: [{ at: '2026-01-01T00:00:00.000Z', sessionId: 's1' }],
    firstSeenAt: '2026-01-01T00:00:00.000Z', lastSeenAt: '2026-01-01T00:00:00.000Z',
  }
  const rule = { id: 'legacy', status: 'candidate', source: 'auto-correction', occurrences: 1, evidence: [{ text: 'Keep source intact', at: 'invalid' }] }
  const migrated = migrateLegacyCandidateEvidence({ rules: [rule], evidence: [existing] })
  assert.equal(migrated.evidence.length, 1)
  assert.equal(migrated.evidence[0].occurrences, 2)
  assert.equal(migrated.evidence[0].sources[1].at, '2026-01-01T00:00:00.000Z')
})

test('constraints migrate legacy global and workspace files without removing their source', t => {
  const dir = tempDir(t)
  const legacyDir = join(dir, 'emotion-soul', 'constraints')
  const storageDir = join(dir, 'agent-soul', 'constraints')
  const legacy = new ConstraintMemory(legacyDir)
  const global = legacy.propose({ scope: 'global', text: 'Preserve user data', evidence: 'Explicit request' })
  const workspace = legacy.propose({ scope: 'workspace', workspaceId: 'ws-alpha', text: 'Keep workspace isolation', evidence: 'Project decision' })
  legacy.setStatus('global', undefined, global.id, 'active')
  legacy.setStatus('workspace', 'ws-alpha', workspace.id, 'active')

  const migrated = new ConstraintMemory(storageDir, { legacyRootDir: legacyDir })

  assert.deepEqual(migrated.activeForPrompt('global').map(item => item.text), ['Preserve user data'])
  assert.deepEqual(migrated.activeForPrompt('workspace', 'ws-alpha').map(item => item.text), ['Keep workspace isolation'])
  assert.ok(existsSync(join(storageDir, 'global.json')))
  assert.ok(existsSync(join(storageDir, 'workspaces', 'ws-alpha.json')))
  assert.ok(existsSync(join(legacyDir, 'global.json')))
  assert.ok(existsSync(join(legacyDir, 'workspaces', 'ws-alpha.json')))
  migrated.setStatus('global', undefined, global.id, 'archived')
  assert.deepEqual(new ConstraintMemory(legacyDir).activeForPrompt('global').map(item => item.text), ['Preserve user data'])
})

test('constraints keep destination files authoritative during migration', t => {
  const dir = tempDir(t)
  const legacyDir = join(dir, 'emotion-soul', 'constraints')
  const storageDir = join(dir, 'agent-soul', 'constraints')
  const legacy = new ConstraintMemory(legacyDir)
  legacy.propose({ scope: 'global', text: 'Legacy value', evidence: 'Old data' })
  const current = new ConstraintMemory(storageDir)
  current.propose({ scope: 'global', text: 'Current value', evidence: 'New data' })

  const migrated = new ConstraintMemory(storageDir, { legacyRootDir: legacyDir })

  assert.deepEqual(migrated.list('global').candidates.map(item => item.text), ['Current value'])
})

test('invalid legacy constraints remain intact and fail closed after migration', t => {
  const dir = tempDir(t)
  const legacyDir = join(dir, 'emotion-soul', 'constraints')
  const storageDir = join(dir, 'agent-soul', 'constraints')
  const invalidState = '{invalid json'
  mkdirSync(legacyDir, { recursive: true })
  writeFileSync(join(legacyDir, 'global.json'), invalidState)

  const migrated = new ConstraintMemory(storageDir, { legacyRootDir: legacyDir })

  assert.equal(migrated.list('global').error, 'invalid-state')
  assert.equal(readFileSync(join(legacyDir, 'global.json'), 'utf8'), invalidState)
  assert.ok(existsSync(join(storageDir, 'global.json')))
})

test('rules migrate legacy profile data into the agent-soul namespace and preserve the source', t => {
  const dir = tempDir(t)
  const legacyDir = join(dir, 'rule-memory')
  const storageDir = join(dir, 'agent-soul')
  const store = new RuleMemoryStore({ storageDir: legacyDir, idFactory: () => 'rule-1' })
  const candidate = store.propose({ title: 'Use the existing API', instruction: 'Keep public API names stable.', evidence: 'Explicit user decision.' })
  assert.equal(candidate.rule.status, 'candidate')
  assert.deepEqual(store.generalRules(), [])
  store.setStatus(candidate.rule.id, 'active')

  const reloaded = new RuleMemoryStore({ storageDir, legacyStorageDir: legacyDir })
  assert.deepEqual(reloaded.generalRules().map(rule => rule.instruction), ['Keep public API names stable.'])
  assert.equal(reloaded.statePath, join(storageDir, 'rules.json'))
  assert.ok(existsSync(join(legacyDir, 'rules.json')))
  assert.ok(existsSync(join(storageDir, 'rules.json')))
  reloaded.setStatus(candidate.rule.id, 'archived')
  assert.deepEqual(new RuleMemoryStore({ storageDir: legacyDir }).generalRules().map(rule => rule.instruction), ['Keep public API names stable.'])
})

test('rules keep an existing agent-soul state authoritative over legacy data', t => {
  const dir = tempDir(t)
  const legacyDir = join(dir, 'rule-memory')
  const storageDir = join(dir, 'agent-soul')
  const legacy = new RuleMemoryStore({ storageDir: legacyDir, idFactory: () => 'legacy-rule' })
  legacy.propose({ title: 'Legacy rule', instruction: 'Do not replace current state.', evidence: 'Old data' })
  new RuleMemoryStore({ storageDir })

  const current = new RuleMemoryStore({ storageDir, legacyStorageDir: legacyDir })

  assert.deepEqual(current.data.rules, [])
  assert.equal(JSON.parse(readFileSync(join(legacyDir, 'rules.json'), 'utf8')).rules.length, 1)
})

test('invalid legacy rules remain untouched and are not adopted', t => {
  const dir = tempDir(t)
  const legacyDir = join(dir, 'rule-memory')
  const storageDir = join(dir, 'agent-soul')
  const invalidState = '{invalid json'
  mkdirSync(legacyDir, { recursive: true })
  writeFileSync(join(legacyDir, 'rules.json'), invalidState)

  const store = new RuleMemoryStore({ storageDir, legacyStorageDir: legacyDir })

  assert.equal(store.writable, false)
  assert.match(store.error, /invalid legacy rule memory state/)
  assert.equal(existsSync(join(storageDir, 'rules.json')), false)
  assert.equal(readFileSync(join(legacyDir, 'rules.json'), 'utf8'), invalidState)
})

test('profile domain imports legacy state once and is authoritative on later opens', async t => {
  const profileDir = tempDir(t)
  const ruleDir = join(profileDir, 'rule-memory')
  const constraintDir = join(profileDir, 'emotion-soul', 'constraints')
  let legacyRuleId = 0
  const oldRules = new RuleMemoryStore({ storageDir: ruleDir, idFactory: () => `old-rule-${++legacyRuleId}` })
  oldRules.propose({ title: 'Legacy rule', instruction: 'Keep imported state.', evidence: 'Existing profile data' })
  oldRules.upsert({
    title: 'Legacy automatic candidate', instruction: 'Preserve candidate evidence.', mode: 'advisory', severity: 'normal',
    keywords: [], paths: [], checkCommand: '', source: 'auto-correction', dedupeKey: 'auto:correction:legacy',
    evidence: { kind: 'user-correction', text: 'Keep workspace data isolated.', at: '2026-01-01T00:00:00.000Z', sessionId: 'legacy-session' },
  })
  const oldConstraints = new ConstraintMemory(constraintDir)
  oldConstraints.propose({ scope: 'global', text: 'Keep old constraint', evidence: 'Existing profile data' })

  const values = new Map()
  const storageDomain = {
    async open(spec) {
      assert.match(spec.name, /^agent_soul_[a-f0-9]{64}$/)
      return {
        global: {
          get: () => values.get(spec.name) ?? spec.global.initial,
          set: async value => { values.set(spec.name, structuredClone(value)) },
        },
        close: async () => {},
      }
    },
  }
  const ctx = {
    get: key => key === 'profileContext'
      ? { dir: profileDir }
      : key === 'storageDomain' ? storageDomain : undefined,
  }

  const first = await openAgentSoulDomain(ctx)
  assert.equal(first.imported, true)
  assert.deepEqual(first.state.rules.rules.map(rule => rule.instruction), ['Keep imported state.'])
  assert.equal(first.state.rules.evidence.length, 1)
  assert.equal(first.state.rules.evidence[0].text, 'Keep workspace data isolated.')
  assert.equal(first.state.rules.evidence[0].sources[0].sessionId, 'legacy-session')
  assert.deepEqual(first.state.constraints.global.constraints.map(item => item.text), ['Keep old constraint'])
  assert.equal(existsSync(join(ruleDir, 'rules.json')), true)
  assert.equal(existsSync(join(constraintDir, 'global.json')), true)
  await first.domain.close()

  values.set([...values.keys()][0], {
    rules: { version: 2, rules: [], concepts: [], relations: [] },
    constraints: {},
  })
  const second = await openAgentSoulDomain(ctx)
  assert.equal(second.imported, false)
  assert.deepEqual(second.state.rules.rules, [])
  await second.domain.close()
})

test('domain-backed memory writes serialize, wait for durability, and roll back failures', async () => {
  const initialRules = { version: 2, rules: [], concepts: [], relations: [] }
  let durableRules = structuredClone(initialRules)
  let rejectNext = false
  const rules = new RuleMemoryStore({
    initialData: initialRules,
    persist: async next => {
      await Promise.resolve()
      if (rejectNext) {
        rejectNext = false
        throw new Error('storage unavailable')
      }
      durableRules = structuredClone(next)
    },
  })
  const first = rules.propose({ title: 'First', instruction: 'Preserve first write.', evidence: 'one' })
  const second = rules.propose({ title: 'Second', instruction: 'Preserve second write.', evidence: 'two' })
  await Promise.all([first, second])
  assert.deepEqual(rules.listState().rules.map(rule => rule.title), ['First', 'Second'])
  assert.equal(durableRules.rules.length, 2)
  rejectNext = true
  await assert.rejects(rules.propose({ title: 'Rejected', instruction: 'Do not publish.', evidence: 'failure' }), /storage unavailable/)
  assert.equal(rules.listState().rules.length, 2)

  const initialConstraints = {}
  const constraintMemory = new ConstraintMemory(undefined, {
    initialState: initialConstraints,
    persist: async next => {
      if (rejectNext) {
        rejectNext = false
        throw new Error('storage unavailable')
      }
      Object.assign(initialConstraints, structuredClone(next))
    },
  })
  await Promise.all([
    constraintMemory.propose({ scope: 'global', text: 'First constraint', evidence: 'one' }),
    constraintMemory.propose({ scope: 'global', text: 'Second constraint', evidence: 'two' }),
  ])
  assert.equal(constraintMemory.list('global').candidates.length, 2)
  rejectNext = true
  await assert.rejects(constraintMemory.propose({ scope: 'global', text: 'Rejected constraint', evidence: 'failure' }), /storage unavailable/)
  assert.equal(constraintMemory.list('global').candidates.length, 2)
})
