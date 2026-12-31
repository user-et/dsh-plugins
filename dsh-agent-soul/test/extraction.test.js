import test from 'node:test'
import assert from 'node:assert/strict'
import { createMindCapability, createMindTools } from '../src/runtime/mind/index.js'
import { createMindExtractor } from '../src/runtime/mind/extraction.js'
import { createLlmExtractCandidates } from '../src/runtime/mind/llm-extractor.js'
import { createMindExtractionRunner } from '../src/runtime/mind/extraction-runner.js'
import { createExtractionScheduler } from '../src/runtime/mind/extraction-scheduler.js'

const evidence = (mind, input) => mind.evidence.capture({
  kind: 'user-correction', text: input.text, scope: input.scope ?? 'global',
  workspaceId: input.workspaceId, source: { sessionId: input.sessionId },
})

test('typed evidence is retained and automatic extraction never promotes a candidate', async () => {
  const mind = createMindCapability({ idFactory: (() => { let i = 0; return () => `id-${++i}` })() })
  const first = await evidence(mind, { text: 'Use the stable API', sessionId: 'a' })
  await evidence(mind, { text: 'Use the stable API', sessionId: 'b' })
  const created = await createMindExtractor(mind, { extractCandidates: async ({ evidenceGroups }) => {
    assert.equal(evidenceGroups[0].kind, 'user-correction')
    return {
      evidence: [{ kind: 'summary', text: 'Derived evidence must not be persisted' }],
      governanceRules: [{ title: 'Stable API', text: 'Keep API names stable.' }],
    }
  } })({ confirmed: true, evidenceIds: [first.id] })
  assert.equal(created.governanceRules[0].status, 'candidate')
  assert.equal(mind.governanceRules.list().every(item => item.status === 'candidate'), true)
  assert.equal(created.evidence, undefined)
  assert.equal(mind.evidence.list().length, 2)
})

test('extraction requires explicit bounded evidence IDs and preserves scope boundaries', async () => {
  const mind = createMindCapability()
  const item = await evidence(mind, { text: 'Workspace only', sessionId: 'ws', scope: 'workspace', workspaceId: 'ws-1' })
  const extractor = createMindExtractor(mind, { extractCandidates: async () => ({}) })
  await assert.rejects(() => extractor({ confirmed: true, evidenceIds: [item.id], scope: 'global' }), /scope mismatch/)
  await assert.rejects(() => extractor({ confirmed: true, evidenceIds: [] }), /explicit evidenceIds/)
  await assert.rejects(() => extractor({ evidenceIds: [item.id], scope: 'workspace', workspaceId: 'ws-1' }), /explicit user confirmation/)
})

test('extraction forwards ontology types and validates concept types', async () => {
  const mind = createMindCapability()
  const first = await evidence(mind, { text: 'Git push requires confirmation', sessionId: 'ontology' })
  let seen
  const created = await createMindExtractor(mind, {
    extractCandidates: async input => {
      seen = input
      return { concepts: [{ label: 'Git push', conceptType: 'action' }] }
    },
  })({ confirmed: true, evidenceIds: [first.id] })
  assert.equal(seen.ontology.version, 1)
  assert.ok(seen.ontology.conceptTypes.some(type => type.id === 'action'))
  assert.equal(created.concepts[0].conceptType, 'action')

  const invalid = createMindExtractor(mind, {
    extractCandidates: async () => ({ concepts: [{ label: 'Bad concept', conceptType: 'missing' }] }),
  })
  await assert.rejects(invalid({ confirmed: true, evidenceIds: [first.id] }), /unknown concept type/)
})

test('extraction stores ontology proposals as candidates without activating them', async () => {
  const mind = createMindCapability()
  const first = await evidence(mind, { text: 'A new artifact workflow is proposed', sessionId: 'ontology-proposal' })
  const extract = createMindExtractor(mind, {
    extractCandidates: async () => ({
      ontologyProposals: {
        conceptTypes: [{ id: 'artifact', label: '工件', description: '产物' }],
        relationTypes: [{ id: 'needs-artifact', label: '需要工件', fromTypes: ['action'], toTypes: ['artifact'] }],
      },
    }),
  })
  const created = await extract({ confirmed: true, evidenceIds: [first.id] })
  assert.equal(created.ontologyProposals.length, 2)
  const ontology = mind.ontology.get()
  assert.equal(ontology.conceptTypes.find(type => type.id === 'artifact').status, 'candidate')
  assert.equal(ontology.relationTypes.find(type => type.id === 'needs-artifact').status, 'candidate')
  assert.equal(mind.ontology.hasConceptType('artifact'), false)
  const second = await extract({ confirmed: true, evidenceIds: [first.id] })
  assert.equal(second.ontologyProposals.length, 0)
})

test('proposal tools create candidates only and cannot implicitly promote them', async () => {
  const mind = createMindCapability()
  const tools = createMindTools({ mind })
  const proposal = tools.find(item => item.name === 'propose_governance_rule')
  const result = await proposal.execute({ title: 'Review', text: 'Review changes.' })
  assert.equal(result.rule.status, 'candidate')
  assert.equal(mind.governanceRules.list()[0].status, 'candidate')
})

test('LLM extraction provider streams a strict JSON proposal from bounded evidence', async () => {
  let seen
  const llm = {
    async *stream(options) {
      seen = options
      yield { type: 'text-delta', text: '```json\n{"governanceRules":[{"text":"Keep API stable"}]}\n```' }
      yield { type: 'finish', reason: { kind: 'stop' } }
    },
  }
  const provider = createLlmExtractCandidates({
    llm,
    getSelection: () => ({ provider: 'test-provider', model: 'test-model' }),
  })
  const result = await provider({
    evidenceGroups: [{ id: 'evidence-1', kind: 'user-correction', text: 'Keep the API stable', scope: 'global' }],
    scope: 'global',
    ontology: {
      conceptTypes: [{ id: 'action', label: '动作', status: 'confirmed' }],
      relationTypes: [{ id: 'requires', label: '需要', status: 'confirmed' }],
    },
  })
  assert.equal(seen.provider, 'test-provider')
  assert.equal(seen.model, 'test-model')
  assert.match(seen.messages[0].content[0].text, /Keep the API stable/)
  assert.match(seen.messages[0].content[0].text, /可用概念类型.*action/)
  assert.match(seen.messages[0].content[0].text, /可用关系类型.*requires/)
  assert.match(seen.system, /可复用/)
  assert.match(seen.system, /不要把治理规则改写成概念/)
  assert.match(seen.system, /kind 用短谓词/)
  assert.match(seen.system, /ontologyProposals/)
  assert.deepEqual(result, { governanceRules: [{ text: 'Keep API stable' }] })
})

test('scheduled extraction processes evidence once, deduplicates candidates, and keeps candidates non-active', async () => {
  const mind = createMindCapability({ idFactory: (() => { let i = 0; return () => `id-${++i}` })() })
  const first = await mind.evidence.capture({ text: 'Rule one', scope: 'global' })
  let calls = 0
  const runner = createMindExtractionRunner({
    mind,
    maxEvidenceIds: 1,
    extractCandidates: async () => {
      calls += 1
      return { governanceRules: [{ text: 'Keep API stable' }] }
    },
  })
  const firstRun = await runner.runScheduled()
  assert.equal(calls, 1)
  assert.equal(firstRun.skipped, false)
  assert.equal(mind.extractions.list().length, 1)
  assert.deepEqual(mind.extractions.list()[0].evidenceIds, [first.id])
  assert.equal(mind.extractions.list()[0].status, 'completed')
  assert.equal(mind.governanceRules.list().length, 1)
  assert.equal(mind.governanceRules.list()[0].status, 'candidate')
  assert.equal(mind.list().evidence.find(item => item.id === first.id).extracted, true)

  const second = await mind.evidence.capture({ text: 'Rule two', scope: 'global' })
  const secondRun = await runner.runScheduled()
  assert.equal(calls, 2)
  assert.equal(secondRun.skipped, false)
  assert.deepEqual(mind.extractions.list()[1].evidenceIds, [second.id])
  assert.equal(mind.governanceRules.list().length, 1)

  const thirdRun = await runner.runScheduled()
  assert.equal(calls, 2)
  assert.equal(thirdRun.skipped, true)
  assert.equal(mind.extractions.list().length, 2)

  await assert.rejects(() => runner.runManual({ evidenceIds: [first.id], scope: 'global' }), /explicit user confirmation/)
  const alreadyProcessed = await runner.runManual({ evidenceIds: [first.id], scope: 'global', confirmed: true })
  assert.equal(alreadyProcessed.skipped, true)
  assert.equal(calls, 2)
})

test('scheduled extraction rejects overlapping runs', async () => {
  const mind = createMindCapability()
  await mind.evidence.capture({ text: 'Slow evidence', scope: 'global' })
  let release
  const runner = createMindExtractionRunner({
    mind,
    extractCandidates: () => new Promise(resolve => { release = resolve }),
  })
  const first = runner.runScheduled()
  await new Promise(resolve => setImmediate(resolve))
  await assert.rejects(() => runner.runScheduled(), /extraction-in-progress/)
  release({})
  await first
})

test('daily extraction scheduler invokes the shared runner and can be stopped', async () => {
  let callback
  let cleared
  let calls = 0
  const timer = { unref() {} }
  const scheduler = createExtractionScheduler({
    intervalMs: 1000,
    run: async () => { calls += 1 },
    setTimer: (fn, delay) => { callback = fn; assert.equal(delay, 1000); return timer },
    clearTimer: value => { cleared = value },
  })
  const stop = scheduler.start()
  assert.equal(typeof callback, 'function')
  await scheduler.tick()
  assert.equal(calls, 1)
  stop()
  assert.equal(cleared, timer)
})
