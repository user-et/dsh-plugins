const MAX_BODY_BYTES = 32_768

function send(response, status, value) {
  response.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  response.end(JSON.stringify(value))
}

function routeError(status, message) {
  return Object.assign(new Error(message), { status })
}

async function readBody(request) {
  const chunks = []
  let size = 0
  for await (const chunk of request) {
    size += chunk.length
    if (size > MAX_BODY_BYTES) throw routeError(413, 'request body too large')
    chunks.push(chunk)
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('invalid body')
    return body
  } catch {
    throw routeError(400, 'invalid JSON body')
  }
}

function isSameOrigin(request) {
  const origin = request.headers?.origin
  if (!origin) return true
  try { return new URL(origin).host === request.headers?.host } catch { return false }
}

export function createMemoryHandler(connection, store) {
  return async (request, response, peer) => {
    try {
      if (!peer && !connection?.admit?.(request)) throw routeError(401, 'authentication required')
      if (request.method !== 'GET' && !isSameOrigin(request)) throw routeError(403, 'cross-origin request denied')
      const url = new URL(request.url, 'http://localhost')
      if (url.pathname === '/agent-soul/memory' && request.method === 'GET') {
        send(response, 200, { records: store.list({ includeRevoked: url.searchParams.get('includeRevoked') !== 'false' }) })
        return
      }
      if (url.pathname === '/agent-soul/memory' && request.method === 'POST') {
        const record = await store.create(await readBody(request))
        send(response, 201, { record })
        return
      }
      const match = /^\/agent-soul\/memory\/([^/]+)$/.exec(url.pathname)
      if (match && request.method === 'DELETE') {
        const record = await store.revoke(decodeURIComponent(match[1]))
        if (!record) throw routeError(404, 'memory record not found')
        send(response, 200, { record })
        return
      }
      throw routeError(404, 'route not found')
    } catch (error) {
      send(response, error.status ?? 400, { error: error.message })
    }
  }
}

export function registerMemoryRoute(webServer, connection, store) {
  return webServer.register({ kind: 'prefix', path: '/agent-soul/memory', handler: createMemoryHandler(connection, store) })
}
