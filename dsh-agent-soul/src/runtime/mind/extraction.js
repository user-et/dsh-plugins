const MAX_EVIDENCE_IDS = 32
const MAX_CONTEXT_CHARS = 12_000
const MAX_CANDIDATES_PER_KIND = 24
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

    const result = await extractCandidates({ evidenceGroups: context, scope, workspaceId: input.workspaceId, ontology: mind.ontology?.get?.() })
    if (!plainObject(result)) throw new Error('candidate extractor must return an object')
    let resultChars
    try { resultChars = JSON.stringify(result).length } catch { throw new Error('candidate extractor returned non-serializable output') }
    if (resultChars > MAX_RESULT_CHARS) throw new Error('candidate proposals exceed the output size limit')
    const governanceRules = [
      ...asList(result.governanceRules, 'governance rule', maxCandidatesPerKind),
      ...asList(result.rules, 'rule', maxCandidatesPerKind).map(item => ({ ...item, text: item.text ?? item.instruction })),
      ...asList(result.constraints, 'constraint', maxCandidatesPerKind),
    ]
    if (governanceRules.length > maxCandidatesPerKind) throw new Error('invalid or excessive governance rule proposals')
    const proposed = {
      governanceRules,
      concepts: asList(result.concepts, 'concept', maxCandidatesPerKind),
      relations: asList(result.relations, 'relation', maxCandidatesPerKind),
    }
    for (const item of proposed.governanceRules) {
      requireText(item.text ?? item.instruction, 'governance rule text', 4_000)
      if (item.title !== undefined) requireText(item.title, 'governance rule title', 200, { required: false })
      evidenceReferences(item, requested)
    }
    for (const item of proposed.concepts) {
      requireText(item.label ?? item.title, 'concept candidate label', 240)
      if (item.description !== undefined) requireText(item.description, 'concept candidate description', 2_000, { required: false })
      if (item.conceptType !== undefined) {
        requireText(item.conceptType, 'concept candidate type', 80)
        if (!mind.ontology?.hasConceptType?.(item.conceptType)) throw new Error('unknown concept type')
      }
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
    const created = { governanceRules: [], concepts: [], relations: [] }
    const sourceKind = input.trigger === 'scheduled' ? 'scheduled-extraction' : 'confirmed-extraction'
    const existingGovernanceRules = new Set(mind.governanceRules.list().map(item => `${item.scope}|${item.workspaceId || ''}|${normalize(item.text)}`))
    const existingRelations = new Set(mind.relations.list().map(item => `${item.from}|${item.to}|${normalize(item.kind ?? item.type)}`))
    for (const item of proposed.governanceRules) {
      const text = String(item.text ?? item.instruction ?? '').trim()
      const key = `${scope}|${input.workspaceId || ''}|${normalize(text)}`
      if (existingGovernanceRules.has(key)) continue
      const rule = await mind.governanceRules.propose({
        ...item, text, scope, workspaceId: input.workspaceId,
        source: sourceKind, evidenceIds: evidenceReferences(item, requested),
      })
      existingGovernanceRules.add(key)
      created.governanceRules.push(rule)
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
      mind.ontology?.assertRelation?.({ kind: item.kind, from: mind.concepts.get(fromId), to: mind.concepts.get(toId) })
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
