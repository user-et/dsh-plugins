import test from 'node:test'
import assert from 'node:assert/strict'
import { applyMind, createMindCapability, createMindHandler, createMindExtractor } from '../src/runtime/mind/index.js'

function responseCapture() {
  return {
    status: 0, headers: {}, body: '',
    writeHead(status, headers) { this.status = status; this.headers = headers },
    end(body) { this.body = body },
  }
}

const request = (method, url, headers = {}, body) => ({
  method, url, headers,
  async *[Symbol.asyncIterator]() {
    if (body !== undefined) yield Buffer.from(JSON.stringify(body))
  },
})

test('Mind keeps every evidence group and extraction only creates candidates from selected evidence', async () => {
  let sequence = 0
  const mind = createMindCapability({
    idFactory: () => `id-${++sequence}`,
    initial: { concepts: [
      { id: 'concept-from', status: 'candidate', label: 'From' },
      { id: 'concept-to', status: 'candidate', label: 'To' },
    ] },
  })
  for (let index = 0; index < 300; index += 1) await mind.evidence.capture({ text: `evidence ${index}`, scope: 'global' })
  assert.equal(mind.evidence.list().length, 300)

  let received
  const extract = createMindExtractor(mind, {
    extractCandidates: async context => {
      received = context
      return {
        governanceRules: [{ title: 'candidate', text: 'Review this', status: 'active' }],
        concepts: [{ label: 'bounded concept', status: 'active' }],
        relations: [{ from: 'concept-from', to: 'bounded concept', kind: 'supports', status: 'active' }],
      }
    },
  })
  await assert.rejects(extract({ evidenceIds: ['id-1'], scope: 'global', confirmed: false }), /explicit user confirmation/)
  const created = await extract({ evidenceIds: ['id-1'], scope: 'global', confirmed: true })
  assert.deepEqual(received.evidenceGroups.map(item => item.id), ['id-1'])
  assert.equal(created.governanceRules[0].status, 'candidate')
  assert.equal(created.governanceRules[0].scope, 'global')
  assert.equal(created.concepts[0].status, 'candidate')
  assert.equal(created.relations[0].status, 'candidate')
  assert.equal(created.relations[0].to, created.concepts[0].id)
  assert.equal(created.evidence, undefined)
  assert.equal(mind.governanceRules.list().every(item => item.status === 'candidate'), true)
  assert.equal(mind.concepts.active().length, 0)
  assert.equal(mind.relations.active().length, 0)

  const bounded = createMindExtractor(mind, {
    maxCandidatesPerKind: 1,
    extractCandidates: async () => ({ governanceRules: [
      { text: 'First' },
      { text: 'Second' },
    ] }),
  })
  const ruleCount = mind.governanceRules.list().length
  await assert.rejects(bounded({ evidenceIds: ['id-1'], confirmed: true }), /invalid or excessive governance rule proposals/)
  assert.equal(mind.governanceRules.list().length, ruleCount)
})

test('concept and relation stores restore and persist through composer callbacks', async () => {
  const persisted = {}
  const mind = createMindCapability({
    initial: { concepts: [{ id: 'from', status: 'candidate', label: 'From' }] },
    persist: {
      concepts: async items => { persisted.concepts = items },
      relations: async items => { persisted.relations = items },
    },
    idFactory: (() => { let id = 0; return () => `persist-${++id}` })(),
  })
  const to = await mind.concepts.propose({ label: 'To' })
  const relation = await mind.relations.propose({ from: 'from', to: to.id, kind: 'supports' })
  assert.equal(persisted.concepts.length, 2)
  assert.equal(persisted.relations[0].id, relation.id)
  const restored = createMindCapability({ initial: persisted })
  assert.equal(restored.concepts.get(to.id).label, 'To')
  assert.equal(restored.relations.get(relation.id).status, 'candidate')
})

test('AGENTS promotion fails closed without safe versioned adapter and preserves candidate', async () => {
  const mind = createMindCapability({ idFactory: () => 'safe_id' })
  const candidate = await mind.governanceRules.propose({ scope: 'global', text: 'Keep this candidate' })
  await assert.rejects(mind.promoteGovernanceRule(candidate.id, { read() {}, write() {} }), /safe versioned AGENTS adapter/)
  assert.equal(mind.governanceRules.get(candidate.id).status, 'candidate')

  let writes = 0
  let written
  const adapter = {
    safe: true,
    async readVersioned(scope, workspaceId) {
      assert.equal(scope, 'global')
      assert.equal(workspaceId, undefined)
      return { content: '# Instructions\n', version: 'v7' }
    },
    async writeCAS(scope, workspaceId, content, expectedVersion) {
      assert.equal(expectedVersion, 'v7')
      writes += 1
      written = content
    },
  }
  const promoted = await mind.promoteGovernanceRule(candidate.id, adapter)
  assert.equal(writes, 1)
  assert.match(written, /dsh-agent-soul-constraint:safe_id/)
  assert.equal(promoted.status, 'archived')
  assert.equal(mind.governanceRules.get(candidate.id).status, 'archived')
})

test('governance rule revoke refuses malformed marker pairs without changing storage', async () => {
  const mind = createMindCapability({ idFactory: () => 'broken_id' })
  const candidate = await mind.governanceRules.propose({ scope: 'global', text: 'Do not erase unrelated text' })
  const adapter = {
    safe: true,
    async readVersioned() { return { content: `<!-- dsh-agent-soul-constraint:${candidate.id} -->\nmissing end`, version: 3 } },
    async writeCAS() { assert.fail('must not write malformed marker content') },
  }
  await assert.rejects(mind.revokeGovernanceRule(candidate.id, adapter), /marker integrity/)
  assert.equal(mind.governanceRules.get(candidate.id).status, 'candidate')
})

test('Mind HTTP factory exposes client state route and fails closed when disabled', async () => {
  const mind = createMindCapability()
  const handler = createMindHandler({ mind, enabled: () => false })
  const response = responseCapture()
  await handler(request('GET', '/agent-soul/mind/state'), response)
  assert.equal(response.status, 409)
  assert.equal(JSON.parse(response.body).error, 'mind-disabled')

  const unavailableHandler = createMindHandler({ mind })
  const unavailable = responseCapture()
  await unavailableHandler(request('POST', '/agent-soul/mind/extraction', {}, { action: 'extract', confirmed: true, evidenceIds: ['missing'] }), unavailable)
  assert.equal(unavailable.status, 503)
  assert.equal(JSON.parse(unavailable.body).error, 'extraction-unavailable')
})

test('Mind routes create and update concept/relation candidates without activating them', async () => {
  const mind = createMindCapability({ idFactory: (() => { let id = 0; return () => `candidate-${++id}` })() })
  const handler = createMindHandler({ mind })
  const call = async (url, body) => {
    const response = responseCapture()
    await handler(request('POST', url, {}, body), response)
    return { status: response.status, body: JSON.parse(response.body) }
  }
  const from = await call('/agent-soul/mind/concepts', { action: 'propose', label: 'From concept' })
  const to = await call('/agent-soul/mind/concepts', { action: 'propose', label: 'To concept' })
  assert.equal(from.status, 201)
  assert.equal(to.status, 201)
  const updated = await call(`/agent-soul/mind/concepts/${from.body.record.id}`, { action: 'update', description: 'Revised' })
  assert.equal(updated.body.record.status, 'candidate')
  assert.equal(updated.body.record.description, 'Revised')
  const relation = await call('/agent-soul/mind/relations', {
    action: 'propose', from: from.body.record.id, to: to.body.record.id, kind: 'supports',
  })
  assert.equal(relation.status, 201)
  const relationUpdate = await call(`/agent-soul/mind/relations/${relation.body.record.id}`, {
    action: 'update', description: 'Evidence-linked relation',
  })
  assert.equal(relationUpdate.body.record.status, 'candidate')
  assert.equal(relationUpdate.body.record.description, 'Evidence-linked relation')
  assert.equal(mind.concepts.active().length, 0)
  assert.equal(mind.relations.active().length, 0)
})

test('Mind ontology route defines concept/relation types and validates instances', async () => {
  const mind = createMindCapability()
  const handler = createMindHandler({ mind })
  const call = async (url, body) => {
    const response = responseCapture()
    await handler(request(body === undefined ? 'GET' : 'POST', url, {}, body), response)
    return { status: response.status, body: response.body ? JSON.parse(response.body) : {} }
  }
  const initial = await call('/agent-soul/mind/ontology')
  assert.equal(initial.status, 200)
  assert.equal(initial.body.ontology.version, 1)
  assert.ok(initial.body.ontology.conceptTypes.some(type => type.id === 'action'))

  const artifactType = await call('/agent-soul/mind/ontology', { action: 'addConceptType', id: 'artifact', label: '工件', description: '工具或产物' })
  assert.equal(artifactType.status, 201)
  const relationType = await call('/agent-soul/mind/ontology', {
    action: 'addRelationType', id: 'needs-artifact', label: '需要工件', fromTypes: ['action'], toTypes: ['artifact'],
  })
  assert.equal(relationType.status, 201)

  const unknownType = await call('/agent-soul/mind/concepts', { action: 'propose', label: 'Unknown', conceptType: 'missing' })
  assert.equal(unknownType.status, 400)
  const action = await call('/agent-soul/mind/concepts', { action: 'propose', label: 'Action', conceptType: 'action' })
  const artifact = await call('/agent-soul/mind/concepts', { action: 'propose', label: 'Artifact', conceptType: 'artifact' })
  const otherAction = await call('/agent-soul/mind/concepts', { action: 'propose', label: 'Other action', conceptType: 'action' })
  assert.equal(action.status, 201)
  assert.equal(artifact.status, 201)
  assert.equal(otherAction.status, 201)
  const relation = await call('/agent-soul/mind/relations', {
    action: 'propose', from: action.body.record.id, to: artifact.body.record.id, kind: 'needs-artifact',
  })
  assert.equal(relation.status, 201)
  const invalidRelation = await call('/agent-soul/mind/relations', {
    action: 'propose', from: action.body.record.id, to: otherAction.body.record.id, kind: 'needs-artifact',
  })
  assert.equal(invalidRelation.status, 400)
  const finalOntology = await call('/agent-soul/mind/ontology')
  assert.equal(finalOntology.body.ontology.version, 3)
  assert.ok(finalOntology.body.ontology.relationTypes.some(type => type.id === 'needs-artifact'))

  await mind.ontology.proposeConceptType({ id: 'utility', label: '工具' })
  await mind.ontology.proposeRelationType({ id: 'uses-utility', label: '使用工具', fromTypes: ['action'], toTypes: ['utility'] })
  const confirmedConceptType = await call('/agent-soul/mind/ontology', { action: 'confirmConceptType', id: 'utility' })
  assert.equal(confirmedConceptType.status, 200)
  assert.equal(confirmedConceptType.body.type.status, 'confirmed')
  const confirmedRelationType = await call('/agent-soul/mind/ontology', { action: 'confirmRelationType', id: 'uses-utility' })
  assert.equal(confirmedRelationType.status, 200)
  assert.equal(confirmedRelationType.body.type.status, 'confirmed')
  const archivedRelationType = await call('/agent-soul/mind/ontology', { action: 'archiveRelationType', id: 'uses-utility' })
  assert.equal(archivedRelationType.status, 200)
  assert.equal(archivedRelationType.body.type.status, 'archived')
})

test('applyMind wires extraction only when a provider is injected and keeps it user-only', async () => {
  const mind = createMindCapability({ idFactory: () => 'route-evidence' })
  await mind.evidence.capture({ text: 'Explicit selected evidence' })
  let route
  const tools = []
  const ctx = {
    webServer: { register(definition) { route = definition.handler; return () => {} } },
    tools: { register(definition) { tools.push(definition); return () => {} } },
  }
  let providerCalls = 0
  const dispose = applyMind(ctx, {
    mind,
    extractCandidates: async ({ evidenceGroups }) => {
      providerCalls += 1
      assert.deepEqual(evidenceGroups.map(item => item.id), ['route-evidence'])
      return { governanceRules: [{ text: 'Proposed only' }] }
    },
  })
  const noConfirmation = responseCapture()
  await route(request('POST', '/agent-soul/mind/extraction', {}, { action: 'extract', evidenceIds: ['route-evidence'] }), noConfirmation)
  assert.equal(noConfirmation.status, 400)
  assert.equal(providerCalls, 0)
  const confirmed = responseCapture()
  await route(request('POST', '/agent-soul/mind/extraction', {}, { action: 'extract', confirmed: true, evidenceIds: ['route-evidence'] }), confirmed)
  assert.equal(confirmed.status, 200)
  assert.equal(JSON.parse(confirmed.body).governanceRules[0].status, 'candidate')
  assert.equal(tools.some(tool => tool.name === 'extract_mind_candidates'), false)
  dispose()
})
