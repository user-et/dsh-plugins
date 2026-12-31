const DEFAULT_MAX_BODY_BYTES = 1_048_576

export function sendJson(response, status, value, headers = {}) {
  const body = JSON.stringify(value)
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8', ...headers })
  response.end(body)
}

export async function readJsonBody(request, { maxBytes = DEFAULT_MAX_BODY_BYTES } = {}) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    size += bytes.length
    if (size > maxBytes) throw Object.assign(new Error('request body too large'), { status: 413 })
    chunks.push(bytes)
  }
  if (!size) return {}
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('JSON object required')
    return value
  } catch {
    throw Object.assign(new Error('invalid JSON body'), { status: 400 })
  }
}

export function isSameOrigin(request) {
  const origin = request.headers?.origin
  if (!origin) return true
  try {
    const url = new URL(origin)
    return url.host.toLowerCase() === String(request.headers?.host ?? '').toLowerCase()
  } catch { return false }
}

export function rejectMethod(response, allow) {
  sendJson(response, 405, { error: 'method-not-allowed' }, { allow })
}

export function errorStatus(error, fallback = 500) {
  if (error?.status) return error.status
  if (error?.code === 'FS_STALE_VERSION' || error?.code === 'FS_NOT_OBSERVED') return 409
  if (error?.code === 'FS_SANDBOX_DENIED') return 403
  return fallback
}
