import { isSameOrigin, readJsonBody, rejectMethod, sendJson } from '../common/http.js'

const routeError = (status, message) => Object.assign(new Error(message), { status })
const MAX_BODY_BYTES = 32_768

function assertEvidenceReferences(mind, evidenceIds) {
  if (evidenceIds === undefined) return
  if (!Array.isArray(evidenceIds)) throw routeError(400, 'evidenceIds must be an array')
  const available = new Set(mind.evidence.list().map(item => item.id))
  if (evidenceIds.some(id => !available.has(String(id)))) throw routeError(400, 'unknown evidence ID')
}

function assertRelationConcepts(mind, from, to) {
  for (const id of [from, to]) {
    const concept = mind.concepts.get(String(id ?? ''))
    if (!concept || concept.status === 'archived') throw routeError(400, 'relation must reference existing non-archived concepts')
  }
}

export function createMindHandler({ connection, mind, enabled = () => true, extract, agents } = {}) {
  if (!mind) throw new TypeError('mind capability is required')
  return async (request, response, peer) => {
    try {
      const url = new URL(request.url, 'http://localhost')
      if (!url.pathname.startsWith('/agent-soul/rules') && !url.pathname.startsWith('/agent-soul/constraints')) {
        return sendJson(response, 404, { error: 'not-found' })
      }
      const admission = peer ? { peer } : connection?.admit?.(request)
      if (admission?.rejection) return sendJson(response, admission.rejection, { error: 'unauthorized' })
      if (!enabled()) return sendJson(response, 409, { error: 'mind-disabled' })
      if (request.method !== 'GET' && !isSameOrigin(request)) return sendJson(response, 403, { error: 'cross-origin' })
      const body = () => readJsonBody(request, { maxBytes: MAX_BODY_BYTES })

      if (url.pathname === '/agent-soul/rules/state') {
        if (request.method !== 'GET') return rejectMethod(response, 'GET')
        return sendJson(response, 200, mind.list())
      }
      if (url.pathname === '/agent-soul/constraints') {
        if (request.method === 'GET') {
          const workspaceId = url.searchParams.get('workspaceId')
          return sendJson(response, 200, workspaceId
            ? { workspace: { id: workspaceId, constraints: mind.constraints.list().filter(item => item.scope === 'workspace' && item.workspaceId === workspaceId) }, constraints: mind.constraints.list().filter(item => item.scope === 'global') }
            : { constraints: mind.constraints.list().filter(item => item.scope === 'global'), workspaces: [] })
        }
        if (request.method !== 'POST') return rejectMethod(response, 'GET, POST')
        const input = await body()
        if (input.action === 'propose') return sendJson(response, 201, { candidate: await mind.constraints.propose(input) })
        if (input.action === 'approve') {
          return sendJson(response, 200, { candidate: await mind.promoteConstraint(input.id, agents) })
        }
        if (input.action === 'archive') return sendJson(response, 200, { candidate: await mind.constraints.archive(input.id) })
        if (input.action === 'delete') return sendJson(response, 200, { deleted: await mind.constraints.remove(input.id) })
        throw routeError(400, 'invalid constraint action')
      }
      if (url.pathname === '/agent-soul/rules') {
        if (request.method !== 'POST') return rejectMethod(response, 'POST')
        const input = await body()
        if (input.action === 'extract') {
          if (typeof extract !== 'function') throw routeError(503, 'extraction-unavailable')
          return sendJson(response, 200, await extract(input))
        }
        if (input.action !== undefined && input.action !== 'propose') throw routeError(400, 'invalid rule action')
        assertEvidenceReferences(mind, input.evidenceIds)
        const evidence = input.evidence ? await mind.evidence.capture({
          kind: input.kind ?? 'explicit-proposal', text: input.evidence,
          scope: input.scope ?? 'global', workspaceId: input.workspaceId,
          source: input.source ?? { kind: 'manual-proposal' },
        }) : null
        const rule = await mind.rules.propose({ ...input, evidenceIds: [...(input.evidenceIds ?? []), ...(evidence ? [evidence.id] : [])] })
        return sendJson(response, 201, { rule, evidence })
      }
      const collectionMatch = /^\/agent-soul\/rules\/(concepts|relations)$/.exec(url.pathname)
      const recordMatch = /^\/agent-soul\/rules\/(concepts|relations)\/([^/]+)$/.exec(url.pathname)
      if (collectionMatch || recordMatch) {
        if (request.method !== 'POST') return rejectMethod(response, 'POST')
        const input = await body()
        const kind = (collectionMatch ?? recordMatch)[1]
        const store = kind === 'concepts' ? mind.concepts : mind.relations
        assertEvidenceReferences(mind, input.evidenceIds)
        if (!recordMatch) {
          if (input.action !== 'propose') throw routeError(400, 'candidate creation requires action=propose')
          if (kind === 'relations') assertRelationConcepts(mind, input.from ?? input.sourceConceptId, input.to ?? input.targetConceptId)
          return sendJson(response, 201, { record: await store.propose(input) })
        }
        if (input.action !== 'update') throw routeError(400, 'candidate update requires action=update')
        const id = decodeURIComponent(recordMatch[2])
        const current = store.get(id)
        if (!current) throw routeError(404, 'record-not-found')
        if (kind === 'relations') assertRelationConcepts(mind, input.from ?? current.from, input.to ?? current.to)
        const record = await store.updateCandidate(id, input)
        return sendJson(response, 200, { record })
      }
      const statusMatch = /^\/agent-soul\/rules\/(concepts|relations)\/([^/]+)\/status$/.exec(url.pathname)
      if (statusMatch) {
        if (request.method !== 'POST') return rejectMethod(response, 'POST')
        const input = await body()
        const store = statusMatch[1] === 'concepts' ? mind.concepts : mind.relations
        const item = await store.setStatus(decodeURIComponent(statusMatch[2]), input.status)
        if (!item) throw routeError(404, 'record-not-found')
        return sendJson(response, 200, { record: item })
      }
      const evidenceMatch = /^\/agent-soul\/rules\/evidence\/([^/]+)$/.exec(url.pathname)
      if (evidenceMatch) {
        if (request.method !== 'DELETE') return rejectMethod(response, 'DELETE')
        const deleted = await mind.evidence.remove(decodeURIComponent(evidenceMatch[1]))
        if (!deleted) throw routeError(404, 'evidence-not-found')
        return sendJson(response, 200, { deleted: true })
      }
      throw routeError(404, 'not-found')
    } catch (error) {
      return sendJson(response, error.status ?? 400, { error: error.status ? error.message : 'request-failed' })
    }
  }
}

export function registerMindRoute(webServer, options) {
  const handler = createMindHandler(options)
  const disposers = ['/agent-soul/rules', '/agent-soul/constraints'].map(path =>
    webServer.register({ kind: 'prefix', path, handler }))
  return () => { for (const dispose of disposers.splice(0).reverse()) dispose?.() }
}
