import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { Readable } from 'node:stream'
import { WebSocket, WebSocketServer } from 'ws'
import { gzipSync, gunzipSync } from 'node:zlib'
import { EventEmitter } from 'node:events'
import { PageProxy } from '../src/runtime/panel/page-proxy.js'
import { createPageSocketServer } from '../src/runtime/panel/page-socket.js'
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
    compress: false,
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

test('worker page tunnel does not block unrelated responses behind a stalled frame', async () => {
  let release
  const gate = new Promise(resolve => { release = resolve })
  const ids = []
  const tunnel = new WorkerPageTunnel({
    schedulerUrl: 'http://control.invalid',
    token: 'node-token',
    nodeId: 'node-1',
    origin: 'http://worker.invalid',
    compress: false,
    logger: { warn() {} },
    fetch: async (_url, init) => {
      const frame = JSON.parse(init.body)
      ids.push(frame.id)
      if (frame.id === 'slow') await gate
      return { ok: true, arrayBuffer: async () => new ArrayBuffer(0) }
    },
  })
  const slow = tunnel._send({ type: 'http-chunk', id: 'slow', data: '' })
  const fast = tunnel._send({ type: 'http-chunk', id: 'fast', data: '' })
  await new Promise(resolve => setTimeout(resolve, 20))
  const sawFastWhileSlowPending = ids.includes('fast')
  release()
  await new Promise(resolve => setTimeout(resolve, 20))
  await Promise.allSettled([slow, fast])
  tunnel.stop()
  assert.equal(ids.includes('fast'), true)
  assert.equal(sawFastWhileSlowPending, true)
})

test('worker page tunnel keeps frames for one request ordered', async () => {
  let release
  const gate = new Promise(resolve => { release = resolve })
  const types = []
  const tunnel = new WorkerPageTunnel({
    schedulerUrl: 'http://control.invalid',
    token: 'node-token',
    nodeId: 'node-1',
    origin: 'http://worker.invalid',
    compress: false,
    logger: { warn() {} },
    fetch: async (_url, init) => {
      const frame = JSON.parse(init.body)
      types.push(frame.type)
      if (frame.type === 'http-response') await gate
      return { ok: true, arrayBuffer: async () => new ArrayBuffer(0) }
    },
  })
  const response = tunnel._send({ type: 'http-response', id: 'one', status: 200 })
  const chunk = tunnel._send({ type: 'http-chunk', id: 'one', data: '' })
  await new Promise(resolve => setTimeout(resolve, 20))
  const chunkStartedEarly = types.includes('http-chunk')
  release()
  await Promise.all([response, chunk])
  tunnel.stop()
  assert.equal(chunkStartedEarly, false)
  assert.deepEqual(types, ['http-response', 'http-chunk'])
})

test('worker page tunnel aborts a stalled message and resets the tunnel', async () => {
  const tunnel = new WorkerPageTunnel({
    schedulerUrl: 'http://control.invalid',
    token: 'node-token',
    nodeId: 'node-1',
    origin: 'http://worker.invalid',
    sendTimeoutMs: 20,
    logger: { warn() {} },
    fetch: async (_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true })
    }),
  })
  tunnel.streamAbort = new AbortController()
  await tunnel._send({ type: 'hello' })
  assert.equal(tunnel.streamAbort.signal.aborted, true)
  tunnel.stop()
})

test('page proxy aborts started responses when the worker page tunnel fails', () => {
  const proxy = new PageProxy({ logger: { warn() {} } })
  const tunnelRes = { writeHead() {}, write() {}, end() {}, on() {}, destroyed: false, writableEnded: false }
  proxy.connect('node-1', {}, tunnelRes)
  const state = proxy.tunnels.get('node-1')
  const createPending = () => {
    const res = {
      writableEnded: false,
      writeHead() {},
      write() { return true },
      end(body) { this.endedBody = body; this.writableEnded = true },
      destroy() { this.destroyed = true; this.writableEnded = true },
    }
    state.pending.set('request-1', {
      id: 'request-1', nodeId: 'node-1', res, started: true, basePath: '/cluster-page/node-1',
    })
    return res
  }
  let res = createPending()
  proxy.message('node-1', { type: 'http-error', id: 'request-1', message: 'upstream failed' })
  assert.equal(res.destroyed, true)
  assert.equal(res.endedBody, undefined)
  res = createPending()
  proxy.message('node-1', { type: 'http-aborted', id: 'request-1' })
  assert.equal(res.destroyed, true)
  assert.equal(res.endedBody, undefined)
  res = createPending()
  proxy.closeNode('node-1')
  assert.equal(res.destroyed, true)
  assert.equal(res.endedBody, undefined)
  proxy.close()
})


test('worker page tunnel gzips large message frames', async () => {
  let captured
  const tunnel = new WorkerPageTunnel({
    schedulerUrl: 'http://control.invalid',
    token: 'node-token',
    nodeId: 'node-1',
    origin: 'http://worker.invalid',
    logger: { warn() {} },
    fetch: async (_url, init) => {
      captured = init
      return { ok: true, arrayBuffer: async () => new ArrayBuffer(0) }
    },
  })
  await tunnel._send({ type: 'http-chunk', id: 'request-1', data: 'x'.repeat(100_000) })
  tunnel.stop()
  assert.equal(captured.headers['content-encoding'], 'gzip')
  assert.ok(Buffer.isBuffer(captured.body))
  const frame = JSON.parse(gunzipSync(captured.body).toString('utf8'))
  assert.equal(frame.type, 'http-chunk')
  assert.equal(frame.id, 'request-1')
  assert.equal(frame.node_id, 'node-1')
})

test('worker page tunnel limits concurrent message posts', async () => {
  let inFlight = 0
  let max = 0
  const tunnel = new WorkerPageTunnel({
    schedulerUrl: 'http://control.invalid',
    token: 'node-token',
    nodeId: 'node-1',
    origin: 'http://worker.invalid',
    compress: false,
    maxConcurrentSends: 2,
    logger: { warn() {} },
    fetch: async () => {
      inFlight += 1
      max = Math.max(max, inFlight)
      await new Promise(resolve => setTimeout(resolve, 20))
      inFlight -= 1
      return { ok: true, arrayBuffer: async () => new ArrayBuffer(0) }
    },
  })
  await Promise.all([1, 2, 3, 4, 5].map(id => tunnel._send({ type: 'http-chunk', id: `r${id}`, data: '' })))
  tunnel.stop()
  assert.equal(max, 2)
})


test('page proxy waits for a reconnecting tunnel instead of immediately returning 503', async () => {
  const proxy = new PageProxy({ logger: { warn() {} }, tunnelWaitMs: 500 })
  const req = Readable.from([])
  req.url = '/cluster-page/node-1/plugins/test/client.js'
  req.method = 'GET'
  req.headers = {}
  const res = {
    headersSent: false,
    writableEnded: false,
    destroyed: false,
    statusCode: null,
    writeHead(status) { this.statusCode = status; this.headersSent = true },
    write() { return true },
    end() { this.writableEnded = true },
    on() { return this },
  }
  const waiting = proxy.handleRequest(req, res)
  await new Promise(resolve => setTimeout(resolve, 20))
  assert.equal(res.statusCode, null)
  const tunnelRes = {
    writableEnded: false,
    destroyed: false,
    frames: [],
    writeHead() {},
    write(chunk) { this.frames.push(String(chunk)); return true },
    end() { this.writableEnded = true },
    on() {},
  }
  proxy.connect('node-1', {}, tunnelRes)
  await waiting
  assert.notEqual(res.statusCode, 503)
  assert.match(tunnelRes.frames.join(''), /"type":"http-request"/)
  proxy.close()
})


test('worker page socket carries the same HTTP and WebSocket page traffic over binary frames', async (t) => {
  const workerServer = createServer((req, res) => {
    if (req.url === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      res.end('<h1>socket worker page</h1>')
      return
    }
    if (req.url === '/compressed.js') {
      const body = gzipSync(Buffer.from('compressed asset'))
      res.writeHead(200, { 'content-type': 'text/javascript; charset=utf-8', 'content-encoding': 'gzip' })
      res.end(body)
      return
    }
    res.writeHead(404)
    res.end('missing')
  })
  const workerWs = new WebSocketServer({ noServer: true, perMessageDeflate: false })
  workerServer.on('upgrade', (req, socket, head) => {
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
  const pageSocket = createPageSocketServer({
    pageProxy: proxy,
    meta: { verifyNodeToken: token => token === 'node-token' ? { nodeId: 'node-1', bound: true, tokenHash: 'hash' } : undefined },
    workerToken: 'shared-token',
    allowSharedWorkerToken: true,
    logger: { warn() {} },
  })
  const controlServer = createServer(async (req, res) => {
    if (req.url.startsWith('/cluster-page/')) {
      await proxy.handleRequest(req, res)
      return
    }
    res.writeHead(404)
    res.end('missing')
  })
  controlServer.on('upgrade', (req, socket, head) => {
    const url = new URL(req.url, 'http://control.invalid')
    if (url.pathname === '/cluster/workers/page-socket') {
      void pageSocket.handleUpgrade(req, socket, head)
      return
    }
    const handler = upgrades.get(url.pathname)
    if (handler === undefined) socket.destroy()
    else handler(req, socket, head)
  })
  const controlAddress = await listen(controlServer)
  const controlOrigin = `http://127.0.0.1:${controlAddress.port}`
  const tunnel = new WorkerPageTunnel({
    schedulerUrl: controlOrigin,
    token: 'node-token',
    nodeId: 'node-1',
    origin: workerOrigin,
    transport: 'websocket',
    logger: console,
  })
  tunnel.start()
  await waitFor(() => proxy.active('node-1'))
  const page = await fetch(`${controlOrigin}/cluster-page/node-1/`)
  assert.equal(page.status, 200)
  assert.match(await page.text(), /socket worker page/)
  const timing = page.headers.get('server-timing') ?? ''
  assert.match(timing, /page_wait;dur=/)
  assert.match(timing, /page_upstream;dur=/)
  assert.match(timing, /dsh;dur=/)
  const compressed = await fetch(`${controlOrigin}/cluster-page/node-1/compressed.js`)
  assert.equal(compressed.status, 200)
  assert.equal(compressed.headers.get('content-encoding'), 'gzip')
  assert.equal(await compressed.text(), 'compressed asset')
  const socket = new WebSocket(`${controlOrigin.replace('http', 'ws')}/cluster-page/node-1/api/remote.mux`)
  await new Promise((resolve, reject) => {
    socket.once('open', resolve)
    socket.once('error', reject)
  })
  const reply = onceMessage(socket)
  socket.send('socket-ping')
  const message = await reply
  assert.equal(message.binary, false)
  assert.equal(message.data.toString(), 'socket-ping')
  t.after(async () => {
    socket.terminate()
    tunnel.stop()
    pageSocket.close()
    proxy.close()
    workerWs.close()
    await closeServer(controlServer)
    await closeServer(workerServer)
  })
})

test('websocket page tunnel prioritizes control response frames over queued low priority frames', async (t) => {
  class FakeSocket extends EventEmitter {
    constructor() {
      super()
      this.readyState = 0
      this.bufferedAmount = 0
      this.sent = []
      queueMicrotask(() => {
        this.readyState = 1
        this.emit('open')
      })
    }
    send(data, options, callback) {
      this.sent.push(JSON.parse(Buffer.from(data).toString('utf8')))
      setTimeout(() => callback?.(), 5)
    }
    close() {
      if (this.readyState === 3) return
      this.readyState = 3
      this.emit('close')
    }
  }
  const tunnel = new WorkerPageTunnel({
    schedulerUrl: 'http://127.0.0.1:1',
    nodeId: 'node-priority',
    origin: 'http://127.0.0.1:2',
    transport: 'websocket',
    WebSocket: FakeSocket,
    retryDelayMs: 10,
    logger: { warn() {} },
  })
  tunnel.requestPriorities = new Map()
  t.after(() => tunnel.stop())
  tunnel.start()
  await waitFor(() => tunnel.connected)
  const socket = tunnel.ws
  for (let index = 0; index < 100; index += 1) {
    const id = `low-${index}`
    tunnel.requestPriorities.set(id, 'low')
    tunnel._send({ type: 'http-chunk', id, data: 'AA==' })
  }
  tunnel._send({ type: 'http-chunk', id: 'high', data: 'AA==' })
  await waitFor(() => socket.sent.some(frame => frame.id === 'high'))
  const highIndex = socket.sent.findIndex(frame => frame.id === 'high')
  assert.ok(highIndex >= 0 && highIndex < 20, `high priority frame was sent at index ${highIndex}`)
})

test('websocket page tunnel drains critical API frames before high module frames', async (t) => {
  class FakeSocket extends EventEmitter {
    constructor() {
      super()
      this.readyState = 0
      this.bufferedAmount = 0
      this.sent = []
      queueMicrotask(() => {
        this.readyState = 1
        this.emit('open')
      })
    }
    send(data, options, callback) {
      this.sent.push(JSON.parse(Buffer.from(data).toString('utf8')))
      setTimeout(() => callback?.(), 5)
    }
    close() {
      if (this.readyState === 3) return
      this.readyState = 3
      this.emit('close')
    }
  }
  const tunnel = new WorkerPageTunnel({
    schedulerUrl: 'http://127.0.0.1:1',
    nodeId: 'node-critical',
    origin: 'http://127.0.0.1:2',
    transport: 'websocket',
    WebSocket: FakeSocket,
    retryDelayMs: 10,
    logger: { warn() {} },
  })
  tunnel.requestPriorities = new Map()
  t.after(() => tunnel.stop())
  tunnel.start()
  await waitFor(() => tunnel.connected)
  const socket = tunnel.ws
  for (let index = 0; index < 100; index += 1) {
    const id = `high-${index}`
    tunnel.requestPriorities.set(id, 'high')
    tunnel._send({ type: 'http-chunk', id, data: 'AA==' })
  }
  tunnel.requestPriorities.set('critical', 'critical')
  tunnel._send({ type: 'http-chunk', id: 'critical', data: 'AA==' })
  await waitFor(() => socket.sent.some(frame => frame.id === 'critical'))
  const criticalIndex = socket.sent.findIndex(frame => frame.id === 'critical')
  assert.ok(criticalIndex >= 0 && criticalIndex < 20, `critical frame was sent at index ${criticalIndex}`)
})
