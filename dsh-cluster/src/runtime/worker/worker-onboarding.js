/** Local, authenticated worker onboarding API used by the Plugins bundle page. */
import { ProtocolError } from '../common/protocol.js'
import { readBody } from '../scheduler/http.js'
import { clearWorkerJoin, workerJoinState, writeWorkerJoin } from './worker-join-file.js'

const BODY_LIMIT = 64 * 1024

function sendJson(res, status, body) {
  if (res.headersSent || res.writableEnded) return
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
  })
  res.end(JSON.stringify(body))
}

function authorize(req, res, connection, peer) {
  if (peer !== undefined) return true
  if (!connection || (typeof connection.admit !== 'function' && typeof connection.requestRejection !== 'function')) {
    sendJson(res, 401, { error: 'unauthorized', message: 'local panel authentication is unavailable' })
    return false
  }
  const rejection = typeof connection.admit === 'function'
    ? connection.admit({ headers: req.headers })?.rejection
    : connection.requestRejection({ headers: req.headers })
  if (rejection !== undefined) {
    sendJson(res, rejection, { error: 'unauthorized', message: 'local panel authentication failed' })
    return false
  }
  return true
}

async function readJson(req) {
  const buffer = await readBody(req, BODY_LIMIT)
  try {
    return JSON.parse(buffer.toString('utf8'))
  } catch {
    throw new ProtocolError(400, 'invalid-json', 'request body must be valid JSON')
  }
}

export function createWorkerOnboardingHandler(options = {}) {
  const { profileDir, connection, isLocalControl, logger } = options

  async function handler(req, res, peer) {
    try {
      const path = new URL(req.url, 'http://cluster.local').pathname
      if (path !== '/cluster-connect/state' && path !== '/cluster-connect/join' && path !== '/cluster-connect/leave' && path !== '/cluster-connect/page-token' && path !== '/cluster-connect/report') {
        sendJson(res, 404, { error: 'not-found', message: 'unknown cluster onboarding endpoint' })
        return
      }
      if (!authorize(req, res, connection, peer)) return
      const profileAvailable = typeof profileDir === 'string' && profileDir.length > 0
      const current = () => {
        const join = profileAvailable
          ? workerJoinState(profileDir)
          : { configured: false, hasFile: false, schedulerUrl: null, error: 'profile directory is unavailable' }
        const localControl = Boolean(isLocalControl?.())
        return {
          ...join,
          localControl,
          workerMode: !localControl && (join.hasFile === true || options.workerJoinConfigured === true),
        }
      }
      if (path === '/cluster-connect/state') {
        if (req.method !== 'GET') {
          sendJson(res, 405, { error: 'method-not-allowed', message: 'allowed methods: GET' }, { allow: 'GET' })
          return
        }
        sendJson(res, 200, current())
        return
      }
      if (path === '/cluster-connect/page-token') {
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'method-not-allowed', message: 'allowed methods: POST' }, { allow: 'POST' })
          return
        }
        req.resume()
        if (typeof options.refreshPageToken !== 'function') {
          sendJson(res, 503, { error: 'page-token-unavailable', message: 'page token refresh is unavailable' })
          return
        }
        const hasToken = await options.refreshPageToken() === true
        sendJson(res, 200, { hasToken, restartRequired: false })
        return
      }
      if (path === '/cluster-connect/report') {
        if (req.method !== 'POST') {
          sendJson(res, 405, { error: 'method-not-allowed', message: 'allowed methods: POST' }, { allow: 'POST' })
          return
        }
        req.resume()
        if (typeof options.reportWorker !== 'function') {
          sendJson(res, 503, { error: 'report-unavailable', message: 'worker report is unavailable' })
          return
        }
        const result = await options.reportWorker()
        sendJson(res, 200, {
          reported: true,
          ...(result !== null && typeof result === 'object' && !Array.isArray(result) ? result : {}),
        })
        return
      }
      if (req.method !== 'POST') {
        sendJson(res, 405, { error: 'method-not-allowed', message: 'allowed methods: POST' }, { allow: 'POST' })
        return
      }
      if (!profileAvailable) {
        sendJson(res, 503, { error: 'profile-unavailable', message: 'profile directory is unavailable' })
        return
      }
      if (path === '/cluster-connect/leave') {
        req.resume()
        clearWorkerJoin(profileDir)
        sendJson(res, 200, { ...current(), restartRequired: true })
        return
      }
      const body = await readJson(req)
      const localControl = Boolean(isLocalControl?.())
      if (localControl && body.confirmControl !== true) {
        sendJson(res, 409, {
          error: 'local-control-active',
          message: 'this node is running a local control plane; confirmControl is required to join as a worker',
        })
        return
      }
      try {
        writeWorkerJoin(profileDir, body.join)
      } catch (error) {
        if (error instanceof TypeError) {
          sendJson(res, 400, { error: 'invalid-join', message: 'invalid cluster join code' })
          return
        }
        throw error
      }
      sendJson(res, 200, { ...current(), restartRequired: true })
    } catch (error) {
      if (error instanceof ProtocolError) {
        sendJson(res, error.status, { error: error.code, message: error.message })
        return
      }
      logger?.warn?.('dsh-cluster-worker: onboarding request failed', error)
      sendJson(res, 500, { error: 'internal-error', message: 'worker onboarding failed' })
    }
  }

  return { handler }
}

export function registerWorkerOnboarding(ctx, options = {}) {
  if (typeof ctx.inject !== 'function') return
  ctx.inject(['webServer', 'connection'], webCtx => {
    const connection = webCtx.get?.('connection') ?? webCtx.connection
    if (connection === undefined) return
    const { handler } = createWorkerOnboardingHandler({
      profileDir: options.profileDir,
      connection,
      isLocalControl: options.isLocalControl,
      refreshPageToken: options.refreshPageToken,
      reportWorker: options.reportWorker,
      logger: options.logger,
    })
    webCtx.effect(() => {
      const disposeRoute = webCtx.webServer.register({
        kind: 'prefix',
        path: '/cluster-connect',
          auth: 'required',
          handler: (req, res, peer) => handler(req, res, peer),
      })
      return () => disposeRoute?.()
    }, 'dsh-cluster-worker: onboarding route')
  })
}
