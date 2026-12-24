export function sendJson(res, status, body, headers = {}) {
  if (res.headersSent || res.writableEnded) return
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...headers,
  })
  res.end(JSON.stringify(body))
}

export function authorize(connection, req, res) {
  if (connection === undefined || (typeof connection.admit !== 'function' && typeof connection.requestRejection !== 'function')) {
    sendJson(res, 401, { error: 'unauthorized' })
    return false
  }
  try {
    const rejection = typeof connection.admit === 'function'
      ? connection.admit({ headers: req.headers })?.rejection
      : connection.requestRejection({ headers: req.headers })
    if (rejection !== undefined) {
      sendJson(res, rejection, { error: 'unauthorized' })
      return false
    }
    return true
  } catch {
    sendJson(res, 401, { error: 'unauthorized' })
    return false
  }
}

export function sameOrigin(req) {
  const origin = req.headers.origin
  if (origin === undefined) return true
  const host = req.headers.host
  if (typeof origin !== 'string' || typeof host !== 'string' || host.length === 0) return false
  try { return new URL(origin).host === host } catch { return false }
}

export async function readJson(req, maxBytes = 4_096) {
  const type = req.headers['content-type']
  if (typeof type !== 'string' || !type.toLowerCase().startsWith('application/json')) return null
  const chunks = []
  let size = 0
  for await (const part of req) {
    const chunk = Buffer.isBuffer(part) ? part : Buffer.from(part)
    size += chunk.length
    if (size > maxBytes) return null
    chunks.push(chunk)
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    return body !== null && typeof body === 'object' && !Array.isArray(body) ? body : null
  } catch { return null }
}
