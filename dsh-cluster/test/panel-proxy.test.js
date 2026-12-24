import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MetaStore } from '../src/runtime/meta/meta-store.js'
import { ClusterScheduler } from '../src/runtime/scheduler/scheduler.js'
import { createClusterHttpHandler } from '../src/runtime/scheduler/http.js'
import { createPanelProxyHandler } from '../src/runtime/panel/panel-proxy.js'

const WORKER_TOKEN = 'control-worker-token'
const PANEL_TOKEN = 'control-panel-token'
const LOCAL_PANEL = { 'x-local-panel-auth': 'yes' }
const WORKER = { authorization: `Bearer ${WORKER_TOKEN}` }

async function listen(t, handler, label) {
  const server = createServer((req, res) => { void handler(req, res) })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  t.after(async () => {
    await new Promise(resolve => {
      server.close(() => resolve())
      server.closeAllConnections?.()
    })
  })
  return `http://127.0.0.1:${server.address().port}`
}

async function postJson(url, body, headers = {}) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
  return { status: response.status, body: await response.json().catch(() => null) }
}

class SseReader {
  constructor(response) {
    this.reader = response.body.getReader()
    this.decoder = new TextDecoder()
    this.buffer = ''
  }

  async nextEvent(timeoutMs = 3_000) {
    const deadline = Date.now() + timeoutMs
    for (;;) {
      const separator = this.buffer.indexOf('\n\n')
      if (separator !== -1) {
        const block = this.buffer.slice(0, separator)
        this.buffer = this.buffer.slice(separator + 2)
        const data = []
        for (const line of block.split('\n')) {
          if (line.startsWith('data: ')) data.push(line.slice(6))
        }
        if (data.length === 0) continue
        return JSON.parse(data.join('\n'))
      }
      const remaining = deadline - Date.now()
      if (remaining <= 0) throw new Error('SSE timed out')
      let timer
      try {
        const result = await Promise.race([
          this.reader.read(),
          new Promise((_, reject) => {
            timer = setTimeout(() => reject(new Error('SSE timed out')), remaining)
          }),
        ])
        if (result.done) throw new Error('SSE ended')
        this.buffer += this.decoder.decode(result.value, { stream: true })
      } finally {
        clearTimeout(timer)
      }
    }
  }

  async close() {
    await this.reader.cancel().catch(() => {})
  }
}

async function controlFixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-cluster-proxy-'))
  let seq = 0
  const store = new MetaStore({
    storageDir: dir,
    idGenerator: () => String(++seq),
    leaseDurationMs: 60_000,
    heartbeatTimeoutMs: 30_000,
  })
  const scheduler = new ClusterScheduler({ meta: store })
  const connection = { requestRejection: () => 401 }
  const { handler, close } = createClusterHttpHandler({
    meta: store,
    scheduler,
    workerToken: WORKER_TOKEN,
    panelToken: PANEL_TOKEN,
    connection,
    sseHeartbeatMs: 60_000,
  })
  t.after(() => {
    close()
    scheduler.stop()
    store.close()
    rmSync(dir, { recursive: true, force: true })
  })
  const base = await listen(t, handler, 'control')
  return { base, store }
}

test('remote panel proxy forwards authenticated panel API with the panel token', async (t) => {
  const { base: controlBase } = await controlFixture(t)
  await postJson(`${controlBase}/cluster/workers/register`, {
    node_id: 'n1',
    capabilities: { models: ['m'], tools: ['bash'], tags: [] },
    version: '0.1.0',
    max_tasks: 2,
    token: WORKER_TOKEN,
  }, WORKER)

  const localConnection = {
    requestRejection: ({ headers }) => headers['x-local-panel-auth'] === 'yes' ? undefined : 401,
  }
  const proxy = createPanelProxyHandler({
    schedulerUrl: controlBase,
    panelToken: PANEL_TOKEN,
    connection: localConnection,
  })
  t.after(() => proxy.close())
  const proxyBase = await listen(t, proxy.handler, 'proxy')

  const unauth = await fetch(`${proxyBase}/cluster/snapshot`)
  assert.equal(unauth.status, 401)
  const snapshotResponse = await fetch(`${proxyBase}/cluster/snapshot`, { headers: LOCAL_PANEL })
  assert.equal(snapshotResponse.status, 200)
  const snapshot = await snapshotResponse.json()
  assert.equal(snapshot.nodes[0].node_id, 'n1')

  const workerThroughProxy = await postJson(`${proxyBase}/cluster/workers/claim`, { node_id: 'n1', limit: 1 }, LOCAL_PANEL)
  assert.equal(workerThroughProxy.status, 404)

  const commandResponse = await postJson(`${proxyBase}/cluster/commands`, { prompt: 'run from a remote panel' }, LOCAL_PANEL)
  assert.equal(commandResponse.status, 201)
  assert.equal(commandResponse.body.task.target_node, 'n1')

  const afterCommand = await (await fetch(`${proxyBase}/cluster/snapshot`, { headers: LOCAL_PANEL })).json()
  const controller = new AbortController()
  const streamResponse = await fetch(`${proxyBase}/cluster/events/stream?after=${afterCommand.cursor}`, {
    headers: LOCAL_PANEL,
    signal: controller.signal,
  })
  assert.equal(streamResponse.status, 200)
  assert.equal(streamResponse.headers.get('content-type')?.startsWith('text/event-stream'), true)
  const stream = new SseReader(streamResponse)
  const next = await postJson(`${proxyBase}/cluster/commands`, { prompt: 'stream over the proxy' }, LOCAL_PANEL)
  assert.equal(next.status, 201)
  const event = await stream.nextEvent()
  assert.equal(event.type, 'task/queued')
  assert.equal(event.payload.task_id, next.body.task_id)
  await stream.close()
  controller.abort()
})

test('remote panel proxy surfaces scheduler auth failures and rejects missing local auth', async (t) => {
  const { base: controlBase } = await controlFixture(t)
  const proxy = createPanelProxyHandler({
    schedulerUrl: `${controlBase}/cluster`,
    panelToken: 'wrong-panel-token',
    connection: {
      requestRejection: ({ headers }) => headers['x-local-panel-auth'] === 'yes' ? undefined : 401,
    },
  })
  t.after(() => proxy.close())
  const proxyBase = await listen(t, proxy.handler, 'proxy-bad')
  const response = await fetch(`${proxyBase}/cluster/snapshot`, { headers: LOCAL_PANEL })
  assert.equal(response.status, 401)
})
