import { errorStatus, isSameOrigin, readJsonBody, rejectMethod, sendJson } from '../common/http.js'

const routeError = (status, message) => Object.assign(new Error(message), { status })
const MAX_BODY_BYTES = 32_768

function assertEvidenceReferences(mind, evidenceIds) {
  if (evidenceIds === undefined) return
  if (!Array.isArray(evidenceIds)) throw routeError(400, 'evidenceIds must be an array')
  const available = new Set(mind.evidence.list().map(item => item.id))
  if (evidenceIds.some(id => !available.has(String(id)))) throw routeError(400, 'unknown evidence ID')
}

function relationConcepts(mind, from, to) {
  const concepts = []
  for (const id of [from, to]) {
    const concept = mind.concepts.get(String(id ?? ''))
    if (!concept || concept.status === 'archived') throw routeError(400, 'relation must reference existing non-archived concepts')
    concepts.push(concept)
  }
  return concepts
}

function assertConceptType(mind, value) {
  if (value === undefined) return
  if (!mind.ontology?.hasConceptType?.(value)) throw routeError(400, 'unknown concept type')
}

function assertRelationOntology(mind, kind, from, to) {
  try {
    mind.ontology?.assertRelation?.({ kind, from, to })
  } catch (error) {
    throw routeError(400, error.message)
  }
}

export function createMindHandler({ connection, mind, enabled = () => true, extract, agents } = {}) {
  if (!mind) throw new TypeError('mind capability is required')
  return async (request, response, peer) => {
    try {
      const url = new URL(request.url, 'http://localhost')
      if (!url.pathname.startsWith('/agent-soul/mind')) return sendJson(response, 404, { error: 'not-found' })
      const admission = peer ? { peer } : connection?.admit?.(request)
      if (admission?.rejection) return sendJson(response, admission.rejection, { error: 'unauthorized' })
      if (!enabled()) return sendJson(response, 409, { error: 'mind-disabled' })
      if (request.method !== 'GET' && !isSameOrigin(request)) return sendJson(response, 403, { error: 'cross-origin' })
      const body = () => readJsonBody(request, { maxBytes: MAX_BODY_BYTES })

      if (url.pathname === '/agent-soul/mind/state') {
        if (request.method !== 'GET') return rejectMethod(response, 'GET')
        return sendJson(response, 200, mind.list())
      }
      if (url.pathname === '/agent-soul/mind/evidence') {
        if (request.method !== 'POST') return rejectMethod(response, 'POST')
        const input = await body()
        if (!String(input.text ?? '').trim()) throw routeError(400, 'evidence text is required')
        return sendJson(response, 201, { evidence: await mind.evidence.capture(input) })
      }
      const evidenceMatch = /^\/agent-soul\/mind\/evidence\/([^/]+)$/.exec(url.pathname)
      if (evidenceMatch) {
        if (request.method !== 'DELETE') return rejectMethod(response, 'DELETE')
        const deleted = await mind.evidence.remove(decodeURIComponent(evidenceMatch[1]))
        if (!deleted) throw routeError(404, 'evidence-not-found')
        return sendJson(response, 200, { deleted: true })
      }
      if (url.pathname === '/agent-soul/mind/extraction') {
        if (request.method !== 'POST') return rejectMethod(response, 'POST')
        if (typeof extract !== 'function') throw routeError(503, 'extraction-unavailable')
        const input = await body()
        if (input.action !== undefined && input.action !== 'extract') throw routeError(400, 'invalid extraction action')
        return sendJson(response, 200, await extract(input))
      }
      if (url.pathname === '/agent-soul/mind/governance-rules') {
        if (request.method === 'GET') return sendJson(response, 200, { governanceRules: mind.governanceRules.list() })
        if (request.method !== 'POST') return rejectMethod(response, 'GET, POST')
        const input = await body()
        if (input.action === 'propose') {
          assertEvidenceReferences(mind, input.evidenceIds)
          const evidence = input.evidence ? await mind.evidence.capture({
            kind: input.kind ?? 'explicit-proposal', text: input.evidence,
            scope: input.scope ?? 'global', workspaceId: input.workspaceId,
            source: input.source ?? { kind: 'manual-proposal' },
          }) : null
          const rule = await mind.governanceRules.propose({
            ...input,
            evidenceIds: [...(input.evidenceIds ?? []), ...(evidence ? [evidence.id] : [])],
          })
          return sendJson(response, 201, { rule, evidence })
        }
        if (input.action === 'approve') return sendJson(response, 200, { rule: await mind.promoteGovernanceRule(input.id, agents) })
        if (input.action === 'archive') return sendJson(response, 200, { rule: await mind.governanceRules.archive(input.id) })
        if (input.action === 'delete') {
          const current = mind.governanceRules.get(input.id)
          if (!current) throw routeError(404, 'governance rule not found')
          if (current.status !== 'archived') throw routeError(409, 'only archived governance rules can be deleted')
          await mind.revokeGovernanceRule(input.id, agents)
          return sendJson(response, 200, { deleted: await mind.governanceRules.remove(input.id) })
        }
        throw routeError(400, 'invalid governance rule action')
      }
      if (url.pathname === '/agent-soul/mind/ontology') {
        if (request.method === 'GET') return sendJson(response, 200, { ontology: mind.ontology.get() })
        if (request.method !== 'POST') return rejectMethod(response, 'GET, POST')
        const input = await body()
        if (input.action === 'addConceptType') return sendJson(response, 201, { type: await mind.ontology.addConceptType(input) })
        if (input.action === 'addRelationType') return sendJson(response, 201, { type: await mind.ontology.addRelationType(input) })
        if (input.action === 'confirmConceptType') return sendJson(response, 200, { type: await mind.ontology.confirmConceptType(input.id) })
        if (input.action === 'archiveConceptType') return sendJson(response, 200, { type: await mind.ontology.archiveConceptType(input.id) })
        if (input.action === 'confirmRelationType') return sendJson(response, 200, { type: await mind.ontology.confirmRelationType(input.id) })
        if (input.action === 'archiveRelationType') return sendJson(response, 200, { type: await mind.ontology.archiveRelationType(input.id) })
        throw routeError(400, 'invalid ontology action')
      }
      const collectionMatch = /^\/agent-soul\/mind\/(concepts|relations)$/.exec(url.pathname)
      const recordMatch = /^\/agent-soul\/mind\/(concepts|relations)\/([^/]+)$/.exec(url.pathname)
      if (collectionMatch || recordMatch) {
        if (request.method !== 'POST') return rejectMethod(response, 'POST')
        const input = await body()
        const kind = (collectionMatch ?? recordMatch)[1]
        const store = kind === 'concepts' ? mind.concepts : mind.relations
        assertEvidenceReferences(mind, input.evidenceIds)
        if (!recordMatch) {
          if (input.action !== 'propose') throw routeError(400, 'candidate creation requires action=propose')
          if (kind === 'concepts') assertConceptType(mind, input.conceptType)
          if (kind === 'relations') {
            const [from, to] = relationConcepts(mind, input.from ?? input.sourceConceptId, input.to ?? input.targetConceptId)
            assertRelationOntology(mind, input.kind, from, to)
          }
          return sendJson(response, 201, { record: await store.propose(input) })
        }
        if (input.action !== 'update') throw routeError(400, 'candidate update requires action=update')
        const id = decodeURIComponent(recordMatch[2])
        const current = store.get(id)
        if (!current) throw routeError(404, 'record-not-found')
        if (kind === 'concepts') assertConceptType(mind, input.conceptType)
        if (kind === 'relations') {
          const [from, to] = relationConcepts(mind, input.from ?? input.sourceConceptId ?? current.from, input.to ?? input.targetConceptId ?? current.to)
          assertRelationOntology(mind, input.kind ?? current.kind, from, to)
        }
        return sendJson(response, 200, { record: await store.updateCandidate(id, input) })
      }
      const statusMatch = /^\/agent-soul\/mind\/(concepts|relations)\/([^/]+)\/status$/.exec(url.pathname)
      if (statusMatch) {
        if (request.method !== 'POST') return rejectMethod(response, 'POST')
        const input = await body()
        const store = statusMatch[1] === 'concepts' ? mind.concepts : mind.relations
        const item = await store.setStatus(decodeURIComponent(statusMatch[2]), input.status)
        if (!item) throw routeError(404, 'record-not-found')
        return sendJson(response, 200, { record: item })
      }
      throw routeError(404, 'not-found')
    } catch (error) {
      const status = errorStatus(error, 400)
      return sendJson(response, status, { error: status === 500 ? 'request-failed' : error.message })
    }
  }
}

export function registerMindRoute(webServer, options) {
  const handler = createMindHandler(options)
  const disposers = [webServer.register({ kind: 'prefix', path: '/agent-soul/mind', handler })]
  return () => { for (const dispose of disposers.splice(0).reverse()) dispose?.() }
}
