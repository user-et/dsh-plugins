import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { WebSocket, WebSocketServer } from 'ws'
import { PageProxy } from '../src/runtime/panel/page-proxy.js'
import { WorkerPageTunnel } from '../src/runtime/worker/worker-page-tunnel.js'

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject)
      resolve(server.address())
    })
  })
}

function closeServer(server) {
  return new Promise(resolve => {
    server.close(() => resolve())
    server.closeAllConnections?.()
  })
}

async function readAll(request) {
  const chunks = []
  for await (const chunk of request) chunks.push(chunk)
  return Buffer.concat(chunks).toString('utf8')
}

async function waitFor(predicate, timeoutMs = 5_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await predicate()) return
    await new Promise(resolve => setTimeout(resolve, 20))
  }
  throw new Error('timed out waiting for page tunnel')
}

function onceMessage(socket) {
  return new Promise((resolve, reject) => {
    socket.once('message', (data, binary) => resolve({ data: Buffer.from(data), binary }))
    socket.once('error', reject)
  })
}

test('control page proxy forwards HTTP and WebSocket through the worker outbound tunnel', async (t) => {
  const workerLog = []
  const workerServer = createServer((req, res) => {
    const url = new URL(req.url, 'http://worker.invalid')
    workerLog.push(req.url)
    if (url.pathname === '/' && url.searchParams.get('token') === 'worker-token') {
      res.writeHead(302, {
        location: './',
        'set-cookie': 'worker_session=abc; Path=/; HttpOnly',
      })
      res.end()
      return
    }
    if (url.pathname === '/' && !(req.headers.cookie ?? '').includes('worker_session=abc')) {
      res.writeHead(401, { 'content-type': 'text/plain; charset=utf-8' })
      res.end('login required')
      return
    }
    if (url.pathname === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      res.end('<h1>worker DSH page</h1>')
      return
    }
    if (url.pathname === '/api/data') {
      res.writeHead(200, {
        'content-type': 'application/json; charset=utf-8',
        'set-cookie': 'worker_session=abc; Path=/',
        'x-frame-options': 'DENY',
        'content-security-policy': "default-src 'none'; frame-ancestors 'none'",
      })
      res.end(JSON.stringify({ host: req.headers.host, origin: req.headers.origin }))
      return
    }
    res.writeHead(404)
    res.end('missing')
  })
  const workerWs = new WebSocketServer({ noServer: true, perMessageDeflate: false })
  workerServer.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://worker.invalid')
    if (url.pathname !== '/api/remote.mux' || !(req.headers.cookie ?? '').includes('worker_session=abc')) {
      socket.end('HTTP/1.1 401 Unauthorized\r\nConnection: close\r\n\r\n')
      return
    }
    workerWs.handleUpgrade(req, socket, head, ws => {
      ws.on('message', (data, binary) => ws.send(data, { binary }))
    })
  })
  const workerAddress = await listen(workerServer)
  const workerOrigin = `http://127.0.0.1:${workerAddress.port}`

  const upgrades = new Map()
  const proxy = new PageProxy({
    webServer: {
      registerUpgrade(route) {
        upgrades.set(route.path, route.handler)
        return () => upgrades.delete(route.path)
      },
    },
    logger: { warn() {} },
  })
  const controlServer = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://control.invalid')
    if (url.pathname === '/cluster/workers/page-tunnel' && req.method === 'GET') {
      if (req.headers.authorization !== 'Bearer node-token') {
        res.writeHead(401)
        res.end()
        return
      }
      proxy.connect('node-1', req, res)
      return
    }
    if (url.pathname === '/cluster/workers/page-tunnel/message' && req.method === 'POST') {
      if (req.headers.authorization !== 'Bearer node-token') {
        res.writeHead(401)
        res.end()
        return
      }
      const body = JSON.parse(await readAll(req))
      assert.equal(body.node_id, 'node-1')
      proxy.message('node-1', body)
      res.writeHead(204)
      res.end()
      return
    }
    if (url.pathname.startsWith('/cluster-page/')) {
      await proxy.handleRequest(req, res)
      return
    }
    res.writeHead(404)
    res.end('missing')
  })
  controlServer.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://control.invalid')
    const handler = upgrades.get(url.pathname)
    if (handler === undefined) {
      socket.destroy()
      return
    }
    handler(req, socket, head)
  })
  const controlAddress = await listen(controlServer)
  const controlOrigin = `http://127.0.0.1:${controlAddress.port}`

  const tunnel = new WorkerPageTunnel({
    schedulerUrl: controlOrigin,
    token: 'node-token',
    nodeId: 'node-1',
    origin: workerOrigin,
    logger: console,
  })
  tunnel.start()
  await waitFor(() => proxy.active('node-1'))

  const login = await fetch(`${controlOrigin}/cluster-page/node-1/?token=worker-token`, { redirect: 'manual' })
  assert.equal(login.status, 302)
  assert.equal(login.headers.get('location'), './')
  assert.match(login.headers.getSetCookie?.()[0] ?? login.headers.get('set-cookie'), /worker_session=abc/)
  const cookie = 'worker_session=abc'

  const unauthenticated = await fetch(`${controlOrigin}/cluster-page/node-1/`)
  assert.equal(unauthenticated.status, 401)

  const page = await fetch(`${controlOrigin}/cluster-page/node-1/`, { headers: { cookie } })
  assert.equal(page.status, 200)
  assert.match(await page.text(), /worker DSH page/)

  const api = await fetch(`${controlOrigin}/cluster-page/node-1/api/data`, { headers: { cookie } })
  assert.equal(api.status, 200)
  assert.equal(api.headers.getSetCookie?.()[0] ?? api.headers.get('set-cookie'), 'worker_session=abc; Path=/')
  assert.equal(api.headers.get('x-frame-options'), null)
  assert.match(api.headers.get('content-security-policy'), /frame-ancestors 'self'/)
  const payload = await api.json()
  assert.equal(payload.host, new URL(workerOrigin).host)
  assert.equal(payload.origin, workerOrigin)
  assert.ok(workerLog.includes('/api/data'))

  const socket = new WebSocket(`${controlOrigin.replace('http', 'ws')}/cluster-page/node-1/api/remote.mux`, { headers: { Cookie: cookie } })
  await new Promise((resolve, reject) => {
    socket.once('open', resolve)
    socket.once('error', reject)
  })
  const reply = onceMessage(socket)
  socket.send('ping-through-proxy')
  const message = await reply
  assert.equal(message.binary, false)
  assert.equal(message.data.toString(), 'ping-through-proxy')

  t.after(async () => {
    socket.terminate()
    tunnel.stop()
    proxy.close()
    workerWs.close()
    await closeServer(controlServer)
    await closeServer(workerServer)
  })
})
