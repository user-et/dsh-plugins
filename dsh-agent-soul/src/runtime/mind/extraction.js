const MAX_EVIDENCE_IDS = 32
const MAX_CONTEXT_CHARS = 12_000
const MAX_CANDIDATES_PER_KIND = 24
const MAX_EXTRACTED_EVIDENCE = 8
const MAX_RESULT_CHARS = 64_000

const plainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const requireText = (value, name, max, { required = true } = {}) => {
  if (value === undefined && !required) return ''
  if (typeof value !== 'string' || (required && !value.trim()) || value.length > max) {
    throw new Error(`invalid or excessive ${name}`)
  }
  return value
}
const asList = (value, name, max) => {
  if (value === undefined) return []
  if (!Array.isArray(value) || value.length > max || value.some(item => !plainObject(item))) {
    throw new Error(`invalid or excessive ${name} proposals`)
  }
  return value
}

function boundedSource(source) {
  if (source === null || source === undefined) return null
  const text = JSON.stringify(source)
  if (text.length > 512) throw new Error('evidence source metadata is too large')
  return JSON.parse(text)
}

function evidenceReferences(item, requested) {
  if (item.evidenceIds === undefined) return [...requested]
  if (!Array.isArray(item.evidenceIds)) throw new Error('candidate evidenceIds must be an array')
  const ids = [...new Set(item.evidenceIds.map(String))]
  if (ids.some(id => !requested.has(id))) throw new Error('candidate references evidence outside the confirmed selection')
  return [...new Set([...ids, ...requested])]
}

/**
 * Create a user-confirmed extraction callback. It reads only explicitly
 * selected, scoped evidence groups; the injected generator only proposes and
 * never receives transcripts or approval authority.
 */
export function createMindExtractor(mind, {
  extractCandidates,
  maxEvidenceIds = MAX_EVIDENCE_IDS,
  maxContextChars = MAX_CONTEXT_CHARS,
  maxCandidatesPerKind = MAX_CANDIDATES_PER_KIND,
  maxExtractedEvidence = MAX_EXTRACTED_EVIDENCE,
} = {}) {
  if (!mind) throw new TypeError('mind capability is required')
  return async function extract(input = {}) {
    if (input.confirmed !== true) throw new Error('explicit user confirmation is required')
    if (typeof extractCandidates !== 'function') throw new Error('candidate extractor is unavailable')
    if (!Array.isArray(input.evidenceIds) || input.evidenceIds.length === 0) throw new Error('explicit evidenceIds are required')
    if (input.evidenceIds.length > maxEvidenceIds) throw new Error('too many evidence IDs')
    const requestedList = input.evidenceIds.map(String)
    const requested = new Set(requestedList)
    if (requested.size !== requestedList.length) throw new Error('duplicate evidence IDs are not allowed')
    const evidenceGroups = mind.evidence.list().filter(item => requested.has(item.id))
    if (evidenceGroups.length !== requested.size) throw new Error('one or more evidence IDs were not found')
    const scope = input.scope ?? 'global'
    if (!['global', 'workspace'].includes(scope)) throw new Error('invalid extraction scope')
    if (scope === 'workspace' && (typeof input.workspaceId !== 'string' || !input.workspaceId.trim())) {
      throw new Error('workspace extraction requires workspaceId')
    }
    const scoped = evidenceGroups.filter(item => item.scope === scope && (scope !== 'workspace' || item.workspaceId === input.workspaceId))
    if (scoped.length !== evidenceGroups.length) throw new Error('evidence scope mismatch')
    const context = scoped.map(({ id, kind, text, scope: evidenceScope, workspaceId, source }) => ({
      id, kind: String(kind ?? ''), text: String(text ?? ''), scope: evidenceScope,
      ...(evidenceScope === 'workspace' && workspaceId ? { workspaceId } : {}), source: boundedSource(source),
    }))
    const contextChars = JSON.stringify(context).length
    if (contextChars > maxContextChars) throw new Error('bounded evidence context is too large')

    const result = await extractCandidates({ evidenceGroups: context, scope, workspaceId: input.workspaceId })
    if (!plainObject(result)) throw new Error('candidate extractor must return an object')
    let resultChars
    try { resultChars = JSON.stringify(result).length } catch { throw new Error('candidate extractor returned non-serializable output') }
    if (resultChars > MAX_RESULT_CHARS) throw new Error('candidate proposals exceed the output size limit')
    const proposed = {
      evidence: asList(result.evidence, 'evidence', maxExtractedEvidence),
      rules: asList(result.rules, 'rule', maxCandidatesPerKind),
      constraints: asList(result.constraints, 'constraint', maxCandidatesPerKind),
      concepts: asList(result.concepts, 'concept', maxCandidatesPerKind),
      relations: asList(result.relations, 'relation', maxCandidatesPerKind),
    }
    for (const item of proposed.evidence) {
      requireText(item.text, 'extracted evidence text', 4_000)
      if (item.kind !== undefined) requireText(item.kind, 'extracted evidence kind', 80)
    }
    for (const item of proposed.rules) {
      requireText(item.instruction, 'rule candidate instruction', 2_000)
      if (item.title !== undefined) requireText(item.title, 'rule candidate title', 200, { required: false })
      evidenceReferences(item, requested)
    }
    for (const item of proposed.constraints) {
      requireText(item.text, 'constraint candidate text', 4_000)
      evidenceReferences(item, requested)
    }
    for (const item of proposed.concepts) {
      requireText(item.label ?? item.title, 'concept candidate label', 240)
      if (item.description !== undefined) requireText(item.description, 'concept candidate description', 2_000, { required: false })
      evidenceReferences(item, requested)
    }
    for (const item of proposed.relations) {
      requireText(item.from ?? item.sourceConceptId, 'relation source concept', 160)
      requireText(item.to ?? item.targetConceptId, 'relation target concept', 160)
      requireText(item.kind, 'relation kind', 120)
      if (item.description !== undefined) requireText(item.description, 'relation description', 2_000, { required: false })
      evidenceReferences(item, requested)
    }
    const conceptLabels = proposed.concepts.map(item => String(item.label ?? item.title).trim())
    const proposedConceptLabels = new Set(conceptLabels)
    if (proposedConceptLabels.size !== conceptLabels.length) throw new Error('duplicate concept labels make relation references ambiguous')
    for (const item of proposed.relations) {
      for (const rawEndpoint of [item.from ?? item.sourceConceptId, item.to ?? item.targetConceptId]) {
        const endpoint = String(rawEndpoint).trim()
        const existing = mind.concepts.get(endpoint)
        if (!existing && !proposedConceptLabels.has(endpoint)) throw new Error('relation candidate references an unknown concept')
        if (existing?.status === 'archived') throw new Error('relation candidate references an archived concept')
      }
    }

    // All generator output is validated before the first persistent write.
    const created = { evidence: [], rules: [], constraints: [], concepts: [], relations: [] }
    for (const item of proposed.evidence) {
      created.evidence.push(await mind.evidence.capture({
        kind: item.kind ?? 'extracted-evidence', text: item.text, scope,
        workspaceId: input.workspaceId,
        source: { kind: 'confirmed-extraction', evidenceIds: [...requested] },
      }))
    }
    for (const item of proposed.rules) created.rules.push(await mind.rules.propose({
      ...item, source: 'confirmed-extraction', evidenceIds: evidenceReferences(item, requested),
    }))
    for (const item of proposed.constraints) created.constraints.push(await mind.constraints.propose({
      ...item, scope, workspaceId: input.workspaceId, evidenceIds: evidenceReferences(item, requested),
    }))
    for (const item of proposed.concepts) created.concepts.push(await mind.concepts.propose({
      ...item, source: 'confirmed-extraction', evidenceIds: evidenceReferences(item, requested),
    }))
    const generatedConceptIds = new Map(created.concepts.map(item => [item.label, item.id]))
    for (const item of proposed.relations) {
      const from = String(item.from ?? item.sourceConceptId).trim()
      const to = String(item.to ?? item.targetConceptId).trim()
      created.relations.push(await mind.relations.propose({
        ...item,
        from: mind.concepts.get(from)?.id ?? generatedConceptIds.get(from) ?? from,
        to: mind.concepts.get(to)?.id ?? generatedConceptIds.get(to) ?? to,
        source: 'confirmed-extraction', evidenceIds: evidenceReferences(item, requested),
      }))
    }
    return created
  }
}
