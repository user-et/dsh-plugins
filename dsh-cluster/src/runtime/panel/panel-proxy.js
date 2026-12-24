/** Browser-authenticated panel proxy for a remote control DSH. */
import { Readable } from 'node:stream'
import { ProtocolError } from '../common/protocol.js'
import { readBody } from '../scheduler/http.js'

const JSON_BODY_LIMIT = 2 * 1024 * 1024

function sendJson(res, status, body) {
  if (res.headersSent || res.writableEnded) return
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  })
  res.end(JSON.stringify(body))
}

function isWorkerPath(pathname) {
  return pathname === '/cluster/workers' || pathname.startsWith('/cluster/workers/')
}

export function createPanelProxyHandler(options = {}) {
  const {
    schedulerUrl,
    panelToken,
    connection,
    logger,
    fetchImpl = globalThis.fetch,
    jsonBodyLimit = JSON_BODY_LIMIT,
  } = options
  if (typeof schedulerUrl !== 'string' || schedulerUrl.length === 0) {
    throw new TypeError('panel proxy requires schedulerUrl')
  }
  if (typeof panelToken !== 'string' || panelToken.length === 0) {
    throw new TypeError('panel proxy requires panelToken')
  }
  let base = schedulerUrl.replace(/\/+$/, '')
  if (base.endsWith('/cluster')) base = base.slice(0, -'/cluster'.length)
  const active = new Set()

  const handler = async (req, res, peer) => {
    let entry = null
    try {
      if (peer === undefined && (!connection || (typeof connection.admit !== 'function' && typeof connection.requestRejection !== 'function'))) {
        sendJson(res, 401, { error: 'unauthorized', message: 'panel authentication is unavailable' })
        return
      }
      const rejection = peer === undefined
        ? typeof connection.admit === 'function'
          ? connection.admit({ headers: req.headers })?.rejection
          : connection.requestRejection({ headers: req.headers })
        : undefined
      if (rejection !== undefined) {
        sendJson(res, rejection, { error: 'unauthorized', message: 'panel authentication failed' })
        return
      }
      const parsed = new URL(req.url, 'http://cluster.local')
      if (!parsed.pathname.startsWith('/cluster')) {
        sendJson(res, 404, { error: 'not-found', message: 'not a cluster route' })
        return
      }
      if (isWorkerPath(parsed.pathname)) {
        sendJson(res, 404, { error: 'not-found', message: 'worker endpoints are not exposed through the panel proxy' })
        return
      }
      let body
      if (req.method !== 'GET' && req.method !== 'HEAD') {
        try {
          body = await readBody(req, jsonBodyLimit)
        } catch (error) {
          if (error instanceof ProtocolError) {
            sendJson(res, error.status, { error: error.code, message: error.message })
            return
          }
          throw error
        }
      }
      const headers = { authorization: `Bearer ${panelToken}` }
      for (const name of ['accept', 'content-type', 'last-event-id']) {
        const value = req.headers[name]
        if (value !== undefined) headers[name] = Array.isArray(value) ? value[0] : value
      }
      const controller = new AbortController()
      const onClose = () => {
        if (!res.writableEnded) controller.abort()
      }
      entry = { controller, res, onClose }
      active.add(entry)
      res.on('close', onClose)

      let upstream
      try {
        upstream = await fetchImpl(`${base}${req.url}`, {
          method: req.method,
          headers,
          body: req.method === 'GET' || req.method === 'HEAD' ? undefined : body,
          signal: controller.signal,
          redirect: 'manual',
        })
      } catch (error) {
        active.delete(entry)
        res.off('close', onClose)
        if (!res.headersSent) {
          logger?.warn?.('dsh-cluster-panel: scheduler request failed', error)
          sendJson(res, 502, { error: 'bad-gateway', message: 'could not reach the cluster scheduler' })
        } else {
          try { res.destroy() } catch {}
        }
        return
      }

      const type = upstream.headers.get('content-type') ?? 'application/octet-stream'
      if (type.startsWith('text/event-stream')) {
        res.writeHead(upstream.status, {
          'content-type': type,
          'cache-control': 'no-cache, no-transform',
          'connection': 'keep-alive',
          'x-accel-buffering': 'no',
        })
        if (upstream.body === null) {
          res.end()
          active.delete(entry)
          res.off('close', onClose)
          return
        }
        const stream = Readable.fromWeb(upstream.body)
        const cleanup = () => {
          active.delete(entry)
          res.off('close', onClose)
        }
        stream.on('error', () => { res.destroy() })
        stream.on('close', cleanup)
        res.on('finish', cleanup)
        stream.pipe(res)
        return
      }

      const buffer = Buffer.from(await upstream.arrayBuffer())
      active.delete(entry)
      res.off('close', onClose)
      const responseHeaders = {
        'content-type': type,
        'cache-control': upstream.headers.get('cache-control') ?? 'no-store',
      }
      const disposition = upstream.headers.get('content-disposition')
      if (disposition !== null) responseHeaders['content-disposition'] = disposition
      const allow = upstream.headers.get('allow')
      if (allow !== null) responseHeaders.allow = allow
      res.writeHead(upstream.status, responseHeaders)
      res.end(buffer)
    } catch (error) {
      if (entry !== null) {
        active.delete(entry)
        try { res.off('close', entry.onClose) } catch {}
      }
      if (!res.headersSent) {
        if (error instanceof ProtocolError) {
          sendJson(res, error.status, { error: error.code, message: error.message })
        } else {
          logger?.warn?.('dsh-cluster-panel: proxy request failed', error)
          sendJson(res, 500, { error: 'internal-error', message: 'remote panel proxy failed' })
        }
      } else {
        try { res.destroy() } catch {}
      }
    }
  }

  return {
    handler,
    close() {
      for (const entry of [...active]) {
        try { entry.controller.abort() } catch {}
        try { entry.res.end() } catch {}
      }
      active.clear()
    },
  }
}
