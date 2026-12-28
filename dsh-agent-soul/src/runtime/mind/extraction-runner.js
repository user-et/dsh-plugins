import { createMindExtractor } from './extraction.js'

const failure = (message, status) => Object.assign(new Error(message), status ? { status } : {})

export function createMindExtractionRunner({ mind, extractCandidates, maxEvidenceIds = 32 } = {}) {
  if (!mind) throw new TypeError('mind capability is required')
  if (!mind.extractions || typeof mind.extractions.add !== 'function') throw new TypeError('mind.extractions store is required')
  const extractor = createMindExtractor(mind, { extractCandidates, maxEvidenceIds })
  let running = false

  const runExclusive = async operation => {
    if (running) throw failure('extraction-in-progress', 409)
    running = true
    try { return await operation() } finally { running = false }
  }
  const completedEvidenceIds = () => new Set(
    mind.extractions.list()
      .filter(run => run.status === 'completed')
      .flatMap(run => Array.isArray(run.evidenceIds) ? run.evidenceIds : []),
  )
  const startedAt = () => new Date().toISOString()
  const countsOf = created => Object.fromEntries(
    ['evidence', 'rules', 'constraints', 'concepts', 'relations'].map(kind => [kind, Array.isArray(created?.[kind]) ? created[kind].length : 0]),
  )
  const execute = async ({ trigger, scope, workspaceId, evidenceIds }) => {
    const run = await mind.extractions.add({
      trigger, scope, ...(workspaceId ? { workspaceId } : {}), evidenceIds: [...evidenceIds],
      status: 'running', startedAt: startedAt(),
    })
    try {
      const created = await extractor({ confirmed: true, trigger, scope, workspaceId, evidenceIds })
      const completed = await mind.extractions.update(run.id, { status: 'completed', completedAt: startedAt(), counts: countsOf(created) })
      return { ...created, run: completed }
    } catch (error) {
      await mind.extractions.update(run.id, { status: 'failed', completedAt: startedAt(), error: error?.message || 'extraction-failed' }).catch(() => {})
      throw error
    }
  }

  const runManual = ({ evidenceIds, scope = 'global', workspaceId, confirmed = false, force = false } = {}) => runExclusive(async () => {
    if (confirmed !== true) throw failure('explicit user confirmation is required')
    if (!Array.isArray(evidenceIds) || evidenceIds.length === 0) throw failure('explicit evidenceIds are required')
    if (evidenceIds.length > maxEvidenceIds) throw failure('too many evidence IDs')
    if (!['global', 'workspace'].includes(scope)) throw failure('invalid extraction scope')
    if (scope === 'workspace' && (typeof workspaceId !== 'string' || !workspaceId.trim())) throw failure('workspace extraction requires workspaceId')
    const ids = evidenceIds.map(String)
    if (new Set(ids).size !== ids.length) throw failure('duplicate evidence IDs are not allowed')
    const evidence = mind.evidence.list().filter(item => ids.includes(item.id))
    if (evidence.length !== ids.length) throw failure('one or more evidence IDs were not found')
    if (evidence.some(item => item.scope !== scope || (scope === 'workspace' && item.workspaceId !== workspaceId))) throw failure('evidence scope mismatch')
    const processed = completedEvidenceIds()
    const fresh = ids.filter(id => force || !processed.has(id))
    if (!fresh.length) return { evidence: [], rules: [], constraints: [], concepts: [], relations: [], skipped: true, run: null }
    return execute({ trigger: 'manual', scope, workspaceId, evidenceIds: fresh })
  })

  const runScheduled = ({ maxBatch = maxEvidenceIds } = {}) => runExclusive(async () => {
    const batchSize = Math.max(1, Math.min(maxEvidenceIds, Number(maxBatch) || maxEvidenceIds))
    const processed = completedEvidenceIds()
    const groups = new Map()
    for (const item of mind.evidence.list()) {
      if (processed.has(item.id)) continue
      let key
      let scope
      let workspaceId
      if (item.scope === 'global') { key = 'global'; scope = 'global' }
      else if (item.scope === 'workspace' && item.workspaceId) { key = `workspace:${item.workspaceId}`; scope = 'workspace'; workspaceId = item.workspaceId }
      else continue
      if (!groups.has(key)) groups.set(key, { scope, workspaceId, ids: [] })
      groups.get(key).ids.push(item.id)
    }
    const runs = []
    for (const group of groups.values()) {
      for (let offset = 0; offset < group.ids.length; offset += batchSize) {
        const evidenceIds = group.ids.slice(offset, offset + batchSize)
        try {
          const result = await execute({ trigger: 'scheduled', scope: group.scope, workspaceId: group.workspaceId, evidenceIds })
          runs.push({ evidenceIds, run: result.run })
        } catch (error) {
          return { skipped: false, runs, error: error?.message || 'extraction-failed' }
        }
      }
    }
    return { skipped: runs.length === 0, runs }
  })

  return { runManual, runScheduled }
}
