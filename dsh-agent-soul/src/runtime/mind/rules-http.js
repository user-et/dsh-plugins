/**
 * Authenticated same-origin management API for the rule-memory panel.
 *
 * The route is mounted only when the Web server and connection authentication
 * are available. Reads and writes require DSH connection credentials;
 * mutations also reject cross-origin browser requests.
 */

import { RuleMemoryStoreError } from './rule-store.js'

const BODY_LIMIT = 64 * 1024
const RULES_PREFIX = '/agent-soul/rules/'

class HttpError extends Error {
  constructor(status, code, message) {
    super(message)
    this.name = 'HttpError'
    this.status = status
    this.code = code
  }
}

function sendJson(res, status, body, extraHeaders = {}) {
  if (res.headersSent || res.writableEnded) return
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...extraHeaders,
  })
  res.end(JSON.stringify(body))
}

function methodNotAllowed(res, allow) {
  sendJson(res, 405, { error: 'method-not-allowed', message: `allowed methods: ${allow}` }, { allow })
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length'])
    if (Number.isFinite(declared) && declared > BODY_LIMIT) {
      req.resume()
      reject(new HttpError(413, 'body-too-large', `request body exceeds ${BODY_LIMIT} bytes`))
      return
    }
    const chunks = []
    let total = 0
    let settled = false
    const cleanup = () => {
      req.off('data', onData)
      req.off('end', onEnd)
      req.off('error', onError)
      req.off('aborted', onAborted)
    }
    const fail = error => {
      if (settled) return
      settled = true
      cleanup()
      req.resume()
      reject(error)
    }
    const onData = chunk => {
      total += chunk.length
      if (total > BODY_LIMIT) {
        fail(new HttpError(413, 'body-too-large', `request body exceeds ${BODY_LIMIT} bytes`))
        return
      }
      chunks.push(chunk)
    }
    const onEnd = () => {
      if (settled) return
      settled = true
      cleanup()
      resolve(Buffer.concat(chunks))
    }
    const onError = error => {
      if (settled) return
      settled = true
      cleanup()
      reject(error)
    }
    const onAborted = () => {
      if (settled) return
      settled = true
      cleanup()
      reject(new HttpError(400, 'request-aborted', 'request was aborted'))
    }
    req.on('data', onData)
    req.on('end', onEnd)
    req.on('error', onError)
    req.on('aborted', onAborted)
  })
}

async function readJsonBody(req) {
  const contentType = req.headers['content-type']
  if (typeof contentType !== 'string' || !contentType.toLowerCase().startsWith('application/json')) {
    req.resume()
    throw new HttpError(415, 'unsupported-media-type', 'request body must be application/json')
  }
  const text = (await readBody(req)).toString('utf8')
  if (text.trim() === '') throw new HttpError(400, 'invalid-json', 'request body must be JSON')
  try {
    return JSON.parse(text)
  } catch {
    throw new HttpError(400, 'invalid-json', 'request body is not valid JSON')
  }
}

function sameOrigin(req) {
  const origin = req.headers.origin
  if (origin === undefined) return
  const host = req.headers.host
  if (typeof origin !== 'string' || typeof host !== 'string' || host.length === 0) {
    throw new HttpError(403, 'cross-origin', 'cross-origin rule modifications are not allowed')
  }
  let originHost
  try {
    originHost = new URL(origin).host
  } catch {
    throw new HttpError(403, 'cross-origin', 'cross-origin rule modifications are not allowed')
  }
  if (originHost !== host) {
    throw new HttpError(403, 'cross-origin', 'cross-origin rule modifications are not allowed')
  }
}

function decodeRuleId(segment) {
  try {
    return decodeURIComponent(segment)
  } catch {
    throw new HttpError(400, 'invalid-rule-id', 'rule id is not valid percent-encoding')
  }
}

function authorize(connection, req, res) {
  if (connection === undefined || (typeof connection.admit !== 'function' && typeof connection.requestRejection !== 'function')) {
    sendJson(res, 401, { error: 'unauthorized', message: 'panel authentication is unavailable' })
    return false
  }
  let rejection
  try {
    if (typeof connection.admit === 'function') {
      rejection = connection.admit({ headers: req.headers })?.rejection
    } else {
      rejection = connection.requestRejection({ headers: req.headers })
    }
  } catch {
    rejection = 401
  }
  if (rejection !== undefined) {
    sendJson(res, rejection, { error: 'unauthorized', message: 'panel authentication failed' })
    return false
  }
  return true
}

function statusFor(error) {
  if (error instanceof HttpError) return error.status
  if (!(error instanceof RuleMemoryStoreError)) return 500
  switch (error.code) {
    case 'invalid-input':
      return 400
    case 'unknown-rule':
    case 'unknown-concept':
    case 'unknown-relation':
    case 'unknown-evidence':
      return 404
    case 'not-archived':
    case 'invalid-state':
      return 409
    default:
      return 500
  }
}

function codeFor(error) {
  if (error instanceof HttpError) return error.code
  if (error instanceof RuleMemoryStoreError) return error.code
  return 'internal-error'
}

/**
 * Build the request handler mounted at `/agent-soul/rules`.
 *
 * @param {{ store: import('./rule-store.js').RuleMemoryStore, connection?: { admit?: Function, requestRejection?: Function }, logger?: { error?: Function } }} options
 * @returns {(req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => Promise<void>}
 */
export function createRuleMemoryHttpHandler({ store, connection, logger } = {}) {
  if (store === undefined) throw new TypeError('rule memory HTTP handler requires a store')

  return async function handler(req, res, peer) {
    // WebServer already authenticated registered routes. Keep the fallback for
    // direct handler consumers and older hosts that do not pass a peer.
    if (peer === undefined && !authorize(connection, req, res)) return
    try {
      const url = new URL(req.url ?? '/', 'http://localhost')
      const path = url.pathname
      const method = req.method ?? 'GET'

      if (path === '/agent-soul/rules/state') {
        if (method !== 'GET') return methodNotAllowed(res, 'GET')
        sendJson(res, 200, store.listState())
        return
      }

      if (path.startsWith('/agent-soul/rules/evidence/')) {
        if (method !== 'DELETE') return methodNotAllowed(res, 'DELETE')
        sameOrigin(req)
        const id = decodeRuleId(path.slice('/agent-soul/rules/evidence/'.length))
        await store.deleteEvidence(id)
        sendJson(res, 200, store.listState())
        return
      }

      if (path === '/agent-soul/rules') {
        if (method !== 'POST') return methodNotAllowed(res, 'POST')
        sameOrigin(req)
        const body = await readJsonBody(req)
        if (!isRecord(body)) throw new HttpError(400, 'invalid-request', 'request body must be a JSON object')
        const evidence = body.evidence === undefined ? '手动创建' : body.evidence
        await store.propose({ ...body, evidence })
        sendJson(res, 200, store.listState())
        return
      }

      if (path === '/agent-soul/rules/concepts') {
        if (method !== 'POST') return methodNotAllowed(res, 'POST')
        sameOrigin(req)
        const body = await readJsonBody(req)
        if (!isRecord(body)) throw new HttpError(400, 'invalid-request', 'request body must be a JSON object')
        await store.proposeConcept(body)
        sendJson(res, 200, store.listState())
        return
      }

      if (path === '/agent-soul/rules/relations') {
        if (method !== 'POST') return methodNotAllowed(res, 'POST')
        sameOrigin(req)
        const body = await readJsonBody(req)
        if (!isRecord(body)) throw new HttpError(400, 'invalid-request', 'request body must be a JSON object')
        await store.proposeRelation(body)
        sendJson(res, 200, store.listState())
        return
      }

      if (path === '/agent-soul/rules/concepts/merge') {
        if (method !== 'POST') return methodNotAllowed(res, 'POST')
        sameOrigin(req)
        const body = await readJsonBody(req)
        if (!isRecord(body)) throw new HttpError(400, 'invalid-request', 'request body must be a JSON object')
        await store.mergeConcepts(body.sourceId, body.targetId)
        sendJson(res, 200, store.listState())
        return
      }

      if (path.startsWith('/agent-soul/rules/concepts/') || path.startsWith('/agent-soul/rules/relations/')) {
        const isConcept = path.startsWith('/agent-soul/rules/concepts/')
        const prefix = isConcept ? '/agent-soul/rules/concepts/' : '/agent-soul/rules/relations/'
        const segments = path.slice(prefix.length).split('/')
        const id = decodeRuleId(segments[0] ?? '')
        if (segments.length === 2 && segments[1] === 'status') {
          if (method !== 'POST') return methodNotAllowed(res, 'POST')
          sameOrigin(req)
          const body = await readJsonBody(req)
          if (!isRecord(body) || typeof body.status !== 'string') throw new HttpError(400, 'invalid-request', 'status must be a string')
          if (isConcept) await store.setConceptStatus(id, body.status)
          else await store.setRelationStatus(id, body.status)
          sendJson(res, 200, store.listState())
          return
        }
      }

      if (path.startsWith(RULES_PREFIX)) {
        const segments = path.slice(RULES_PREFIX.length).split('/')
        const id = decodeRuleId(segments[0] ?? '')
        if (segments.length === 2 && segments[1] === 'status') {
          if (method !== 'POST') return methodNotAllowed(res, 'POST')
          sameOrigin(req)
          const body = await readJsonBody(req)
          if (!isRecord(body) || typeof body.status !== 'string') {
            throw new HttpError(400, 'invalid-request', 'status must be a string')
          }
          await store.setStatus(id, body.status)
          sendJson(res, 200, store.listState())
          return
        }
        if (segments.length === 2 && segments[1] === 'encoded') {
          if (method !== 'POST') return methodNotAllowed(res, 'POST')
          sameOrigin(req)
          const body = await readJsonBody(req)
          if (!isRecord(body) || !('ref' in body) || (body.ref !== null && typeof body.ref !== 'string')) {
            throw new HttpError(400, 'invalid-request', 'ref must be a string or null')
          }
          if (body.ref === null || body.ref === '') {
            await store.clearEncoded(id)
          } else {
            await store.markEncoded(id, body.ref)
          }
          sendJson(res, 200, store.listState())
          return
        }
        if (segments.length === 1) {
          if (method === 'DELETE') {
            sameOrigin(req)
            await store.deleteRule(id)
            sendJson(res, 200, store.listState())
            return
          }
          if (method === 'POST') {
            sameOrigin(req)
            const body = await readJsonBody(req)
            if (!isRecord(body)) throw new HttpError(400, 'invalid-request', 'request body must be a JSON object')
            await store.updateRule(id, body)
            sendJson(res, 200, store.listState())
            return
          }
          return methodNotAllowed(res, 'POST, DELETE')
        }
      }

      throw new HttpError(404, 'not-found', 'unknown rule memory endpoint')
    } catch (error) {
      const status = statusFor(error)
      if (status >= 500) {
        try { logger?.error?.('rule memory request failed', error) } catch {}
        sendJson(res, 500, { error: 'internal-error', message: 'internal rule memory error' })
        return
      }
      sendJson(res, status, { error: codeFor(error), message: error.message })
    }
  }
}
