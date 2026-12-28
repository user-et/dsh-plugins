import test from 'node:test'
import assert from 'node:assert/strict'
import { createMindCapability, createMindTools } from '../src/runtime/mind/index.js'
import { createMindExtractor } from '../src/runtime/mind/extraction.js'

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
    return { rules: [{ title: 'Stable API', instruction: 'Keep API names stable.' }] }
  } })({ confirmed: true, evidenceIds: [first.id] })
  assert.equal(created.rules[0].status, 'candidate')
  assert.equal(mind.rules.list().every(item => item.status === 'candidate'), true)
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

test('proposal tools create candidates only and cannot implicitly promote them', async () => {
  const mind = createMindCapability()
  const tools = createMindTools({ mind })
  const proposal = tools.find(item => item.name === 'propose_mind_rule')
  const result = await proposal.execute({ title: 'Review', instruction: 'Review changes.' })
  assert.equal(result.rule.status, 'candidate')
  assert.deepEqual(mind.rules.active(), [])
})
