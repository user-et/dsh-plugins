const MAX_EVIDENCE_IDS = 32
const MAX_CONTEXT_CHARS = 12_000
const MAX_CANDIDATES_PER_KIND = 24
const MAX_EXTRACTED_EVIDENCE = 8
const MAX_RESULT_CHARS = 64_000

const plainObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const normalize = value => String(value ?? '').trim().replace(/\s+/g, ' ').toLowerCase()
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
    const existingConcepts = mind.concepts.list()
    const conceptLabel = item => String(item.label ?? item.title ?? item.name ?? '').trim()
    const existingConceptByLabel = new Map(existingConcepts.map(item => [normalize(conceptLabel(item)), item]))
    const existingConcept = endpoint => {
      const raw = String(endpoint).trim()
      return mind.concepts.get(raw) ?? existingConceptByLabel.get(normalize(raw))
    }
    for (const item of proposed.relations) {
      for (const rawEndpoint of [item.from ?? item.sourceConceptId, item.to ?? item.targetConceptId]) {
        const endpoint = String(rawEndpoint).trim()
        const existing = existingConcept(endpoint)
        if (!existing && !proposedConceptLabels.has(endpoint)) throw new Error('relation candidate references an unknown concept')
        if (existing?.status === 'archived') throw new Error('relation candidate references an archived concept')
      }
    }

    // All generator output is validated before the first persistent write.
    const created = { evidence: [], rules: [], constraints: [], concepts: [], relations: [] }
    const sourceKind = input.trigger === 'scheduled' ? 'scheduled-extraction' : 'confirmed-extraction'
    const existingRules = new Set(mind.rules.list().map(item => normalize(item.instruction)))
    const existingConstraints = new Set(mind.constraints.list().map(item => `${item.scope}|${item.workspaceId || ''}|${normalize(item.text)}`))
    const existingRelations = new Set(mind.relations.list().map(item => `${item.from}|${item.to}|${normalize(item.kind ?? item.type)}`))
    const existingEvidence = new Set(mind.evidence.list().map(item => `${item.scope || 'global'}|${item.workspaceId || ''}|${normalize(item.kind ?? 'extracted-evidence')}|${normalize(item.text)}`))
    for (const item of proposed.evidence) {
      const key = `${scope}|${input.workspaceId || ''}|${normalize(item.kind ?? 'extracted-evidence')}|${normalize(item.text)}`
      if (existingEvidence.has(key)) continue
      const captured = await mind.evidence.capture({
        kind: item.kind ?? 'extracted-evidence', text: item.text, scope,
        workspaceId: input.workspaceId,
        source: { kind: sourceKind, evidenceIds: [...requested] },
      })
      existingEvidence.add(key)
      created.evidence.push(captured)
    }
    for (const item of proposed.rules) {
      const key = normalize(item.instruction)
      if (existingRules.has(key)) continue
      const rule = await mind.rules.propose({
        ...item, source: sourceKind, evidenceIds: evidenceReferences(item, requested),
      })
      existingRules.add(key)
      created.rules.push(rule)
    }
    for (const item of proposed.constraints) {
      const key = `${scope}|${input.workspaceId || ''}|${normalize(item.text)}`
      if (existingConstraints.has(key)) continue
      const constraint = await mind.constraints.propose({
        ...item, scope, workspaceId: input.workspaceId, evidenceIds: evidenceReferences(item, requested),
      })
      existingConstraints.add(key)
      created.constraints.push(constraint)
    }
    const generatedConceptIds = new Map()
    for (const item of proposed.concepts) {
      const label = conceptLabel(item)
      const existing = existingConceptByLabel.get(normalize(label))
      if (existing) {
        generatedConceptIds.set(label, existing.id)
        continue
      }
      const concept = await mind.concepts.propose({
        ...item, source: sourceKind, evidenceIds: evidenceReferences(item, requested),
      })
      created.concepts.push(concept)
      generatedConceptIds.set(label, concept.id)
      existingConceptByLabel.set(normalize(label), concept)
    }
    for (const item of proposed.relations) {
      const from = String(item.from ?? item.sourceConceptId).trim()
      const to = String(item.to ?? item.targetConceptId).trim()
      const fromId = existingConcept(from)?.id ?? generatedConceptIds.get(from) ?? from
      const toId = existingConcept(to)?.id ?? generatedConceptIds.get(to) ?? to
      const key = `${fromId}|${toId}|${normalize(item.kind)}`
      if (existingRelations.has(key)) continue
      const relation = await mind.relations.propose({
        ...item,
        from: fromId,
        to: toId,
        source: sourceKind, evidenceIds: evidenceReferences(item, requested),
      })
      existingRelations.add(key)
      created.relations.push(relation)
    }
    return created
  }
}
