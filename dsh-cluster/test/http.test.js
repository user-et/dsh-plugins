import test from 'node:test'
import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { MetaStore } from '../src/runtime/meta/meta-store.js'
import { ClusterScheduler } from '../src/runtime/scheduler/scheduler.js'
import { createClusterHttpHandler } from '../src/runtime/scheduler/http.js'
import { parseJoinCode } from '../src/runtime/scheduler/tailscale.js'

const TOKEN = 'test-worker-token'
const PANEL_TOKEN = 'test-panel-token'
const PANEL = { 'x-panel-auth': 'yes' }
const WORKER = { authorization: `Bearer ${TOKEN}` }

const capabilities = {
  models: ['deepseek/deepseek-chat'],
  tools: ['bash', 'read'],
  tags: ['linux'],
}

async function fixture(t, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-cluster-http-'))
  let now = 40_000
  let seq = 0
  const store = new MetaStore({
    storageDir: dir,
    clock: () => now,
    idGenerator: () => String(++seq),
    leaseDurationMs: 1_000,
    heartbeatTimeoutMs: 500,
  })
  const scheduler = new ClusterScheduler({ meta: store })
  const connection = {
    requestRejection: ({ headers }) => headers['x-panel-auth'] === 'yes' ? undefined : 401,
  }
  const { handler, close } = createClusterHttpHandler({
    meta: store,
    scheduler,
    workerToken: TOKEN,
    panelToken: PANEL_TOKEN,
    connection,
    sseHeartbeatMs: 5_000,
    ...(options.panelRoutes === undefined ? {} : { panelRoutes: options.panelRoutes }),
    ...(options.allowSharedWorkerToken === undefined ? {} : { allowSharedWorkerToken: options.allowSharedWorkerToken }),
    ...(options.tailscale === undefined ? {} : { tailscale: options.tailscale }),
    ...(options.pageOrigin === undefined ? {} : { pageOrigin: options.pageOrigin }),
  })
  const server = createServer((req, res) => { void handler(req, res) })
  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', resolve)
  })
  const base = `http://127.0.0.1:${server.address().port}`
  t.after(async () => {
    close()
    await new Promise(resolve => {
      server.close(() => resolve())
      server.closeAllConnections?.()
    })
    scheduler.stop()
    store.close()
    rmSync(dir, { recursive: true, force: true })
  })
  return { base, store, scheduler, dir }
}

async function postJson(url, body, headers = {}) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  })
  let parsed = null
  try { parsed = await response.json() } catch {}
  return { status: response.status, body: parsed }
}

async function registerWorker(base, body = {}) {
  return postJson(`${base}/cluster/workers/register`, {
    node_id: 'n1',
    capabilities,
    version: '0.1.0',
    max_tasks: 2,
    token: TOKEN,
    ...body,
  })
}

async function registerWorkerWithToken(base, token, body = {}) {
  return postJson(`${base}/cluster/workers/register`, {
    node_id: 'n1',
    capabilities,
    version: '0.1.0',
    max_tasks: 2,
    token,
    ...body,
  })
}

async function heartbeat(base, nodeId, token) {
  return postJson(`${base}/cluster/workers/heartbeat`, {
    node_id: nodeId,
    load: { queueDepth: 0, cpu: 0, memory: 0 },
    running_tasks: [],
  }, { authorization: `Bearer ${token}` })
}

class SseReader {
  constructor(response) {
    this.reader = response.body.getReader()
    this.decoder = new TextDecoder()
    this.buffer = ''
  }

  async nextEvent(timeoutMs = 3_000) {
    const deadline = Date.now() + timeoutMs
    while (true) {
      const separator = this.buffer.indexOf('\n\n')
      if (separator !== -1) {
        const block = this.buffer.slice(0, separator)
        this.buffer = this.buffer.slice(separator + 2)
        const data = []
        let id
        for (const line of block.split('\n')) {
          if (line.startsWith('id: ')) id = Number(line.slice(4))
          if (line.startsWith('data: ')) data.push(line.slice(6))
        }
        if (data.length === 0) continue
        const payload = JSON.parse(data.join('\n'))
        return { id: id ?? payload.event_id, payload }
      }
      const remaining = deadline - Date.now()
      if (remaining <= 0) throw new Error('SSE read timed out')
      let timer
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('SSE read timed out')), remaining)
      })
      let result
      try {
        result = await Promise.race([this.reader.read(), timeout])
      } finally {
        clearTimeout(timer)
      }
      if (result.done) throw new Error('SSE stream ended')
      this.buffer += this.decoder.decode(result.value, { stream: true })
    }
  }

  async close() {
    await this.reader.cancel().catch(() => {})
  }
}

test('worker-only cluster handler omits panel routes', async (t) => {
  const { base } = await fixture(t, { panelRoutes: false })
  const registered = await registerWorker(base)
  assert.equal(registered.status, 200)
  const panel = await fetch(`${base}/cluster/snapshot`, { headers: { authorization: `Bearer ${PANEL_TOKEN}` } })
  assert.equal(panel.status, 404)
  const stream = await fetch(`${base}/cluster/events/stream`, { headers: PANEL })
  assert.equal(stream.status, 404)
})

test('snapshot exposes a configured worker page origin', async (t) => {
  const { base } = await fixture(t, { pageOrigin: 'https://dsh.example.test:8443' })
  const snapshot = await (await fetch(`${base}/cluster/snapshot`, { headers: PANEL })).json()
  assert.equal(snapshot.page_origin, 'https://dsh.example.test:8443')
})

test('worker auth, register, command dispatch, claim, events, artifacts and complete flow', async (t) => {
  const { base } = await fixture(t)
  assert.equal((await fetch(`${base}/cluster/snapshot`)).status, 401)
  const noAuthRegister = await postJson(`${base}/cluster/workers/register`, {
    node_id: 'n1', capabilities, version: '0.1.0', max_tasks: 2,
  })
  assert.equal(noAuthRegister.status, 401)

  const registered = await registerWorker(base)
  assert.equal(registered.status, 200)
  assert.equal(registered.body.node.node_id, 'n1')
  assert.equal(registered.body.node.status, 'online')

  const snapshot = await fetch(`${base}/cluster/snapshot`, { headers: PANEL })
  assert.equal(snapshot.status, 200)
  const snapshotBody = await snapshot.json()
  assert.equal(snapshotBody.nodes.length, 1)

  const command = await postJson(`${base}/cluster/commands`, { prompt: 'do the thing' }, PANEL)
  assert.equal(command.status, 201)
  assert.equal(command.body.task.status, 'dispatched')
  assert.equal(command.body.task.target_node, 'n1')
  const taskId = command.body.task_id
  const sessionId = command.body.session_id
  const leaseEpoch = command.body.task.lease_epoch
  assert.equal(leaseEpoch, 1)

  const claim = await postJson(`${base}/cluster/workers/claim`, { node_id: 'n1', limit: 1 }, WORKER)
  assert.equal(claim.status, 200)
  assert.equal(claim.body.tasks.length, 1)
  assert.equal(claim.body.tasks[0].spec.prompt, 'do the thing')
  assert.equal(claim.body.tasks[0].task_id, taskId)

  const events = [{
    client_event_id: 'e1',
    type: 'session/summary',
    payload: { kind: 'assistant', text: 'working' },
  }]
  const eventResult = await postJson(`${base}/cluster/workers/events`, {
    node_id: 'n1', task_id: taskId, lease_epoch: leaseEpoch, events,
  }, WORKER)
  assert.equal(eventResult.status, 200)
  assert.deepEqual(eventResult.body, { accepted: 1, duplicates: 0 })
  const duplicateEvent = await postJson(`${base}/cluster/workers/events`, {
    node_id: 'n1', task_id: taskId, lease_epoch: leaseEpoch, events,
  }, WORKER)
  assert.deepEqual(duplicateEvent.body, { accepted: 0, duplicates: 1 })

  const artifactBody = '{"session":"raw"}'
  const artifactQuery = new URLSearchParams({
    node_id: 'n1', task_id: taskId, lease_epoch: String(leaseEpoch),
    kind: 'session-log', name: 'session.json',
  })
  const artifactResponse = await fetch(`${base}/cluster/workers/artifacts?${artifactQuery}`, {
    method: 'POST', headers: { ...WORKER, 'content-type': 'application/json' }, body: artifactBody,
  })
  assert.equal(artifactResponse.status, 200)
  const artifact = await artifactResponse.json()
  assert.equal(artifact.created, true)
  const duplicateArtifact = await fetch(`${base}/cluster/workers/artifacts?${artifactQuery}`, {
    method: 'POST', headers: { ...WORKER, 'content-type': 'application/json' }, body: artifactBody,
  })
  const duplicateArtifactBody = await duplicateArtifact.json()
  assert.equal(duplicateArtifactBody.created, false)
  assert.equal(duplicateArtifactBody.artifact.artifact_id, artifact.artifact.artifact_id)

  const completion = await postJson(`${base}/cluster/workers/complete`, {
    node_id: 'n1', task_id: taskId, lease_epoch: leaseEpoch,
    outcome: 'succeeded', summary: 'finished', artifacts: [artifact.artifact.artifact_id],
  }, WORKER)
  assert.equal(completion.status, 200)
  assert.equal(completion.body.task.status, 'succeeded')
  const duplicateCompletion = await postJson(`${base}/cluster/workers/complete`, {
    node_id: 'n1', task_id: taskId, lease_epoch: leaseEpoch,
    outcome: 'succeeded', summary: 'finished', artifacts: [artifact.artifact.artifact_id],
  }, WORKER)
  assert.equal(duplicateCompletion.status, 200)
  assert.equal(duplicateCompletion.body.idempotent, true)

  const detailResponse = await fetch(`${base}/cluster/tasks/${taskId}`, { headers: PANEL })
  assert.equal(detailResponse.status, 200)
  const detail = await detailResponse.json()
  assert.equal(detail.task.status, 'succeeded')
  assert.equal(detail.artifacts.length, 1)
  assert.equal(detail.decisions.length, 1)
  assert.equal(detail.events.filter(event => event.type === 'session/summary').length, 1)
  assert.equal(detail.events.filter(event => event.type === 'task/succeeded').length, 1)

  const sessionResponse = await fetch(`${base}/cluster/sessions/${sessionId}`, { headers: PANEL })
  assert.equal(sessionResponse.status, 200)
  const sessionDetail = await sessionResponse.json()
  assert.equal(sessionDetail.session.session_id, sessionId)
  assert.equal(sessionDetail.tasks.length, 1)

  const artifactDownload = await fetch(`${base}/cluster/artifacts/${artifact.artifact.artifact_id}`, { headers: PANEL })
  assert.equal(artifactDownload.status, 200)
  assert.equal(await artifactDownload.text(), artifactBody)
  assert.equal((await fetch(`${base}/cluster/artifacts/${artifact.artifact.artifact_id}`)).status, 401)
})

test('bad worker tokens and invalid input return stable HTTP errors', async (t) => {
  const { base } = await fixture(t)
  await registerWorker(base)
  const badRegister = await postJson(`${base}/cluster/workers/heartbeat`, {
    node_id: 'n1', load: { queueDepth: 0, cpu: 0, memory: 0 }, running_tasks: [],
  }, { authorization: 'Bearer wrong' })
  assert.equal(badRegister.status, 401)
  const badCommand = await postJson(`${base}/cluster/commands`, { prompt: '   ' }, PANEL)
  assert.equal(badCommand.status, 400)
  assert.equal(badCommand.body.error, 'invalid-command')
  const missingTask = await fetch(`${base}/cluster/tasks/missing`, { headers: PANEL })
  assert.equal(missingTask.status, 404)
})

test('SSE streams events after a cursor and resumes with Last-Event-ID', async (t) => {
  const { base } = await fixture(t)
  await registerWorker(base)
  const snapshot = await (await fetch(`${base}/cluster/snapshot`, { headers: PANEL })).json()
  const cursor = snapshot.cursor
  const controller = new AbortController()
  const response = await fetch(`${base}/cluster/events/stream?after=${cursor}`, {
    headers: PANEL, signal: controller.signal,
  })
  assert.equal(response.status, 200)
  assert.equal(response.headers.get('content-type')?.startsWith('text/event-stream'), true)
  const stream = new SseReader(response)
  const first = await postJson(`${base}/cluster/commands`, { prompt: 'stream this' }, PANEL)
  assert.equal(first.status, 201)
  const seen = []
  while (seen.length < 2) {
    const event = await stream.nextEvent()
    seen.push(event)
  }
  assert.equal(seen[0].payload.type, 'task/queued')
  assert.equal(seen[1].payload.type, 'task/dispatched')
  const lastId = seen[1].id
  await stream.close()
  controller.abort()

  const second = await postJson(`${base}/cluster/commands`, { prompt: 'after reconnect' }, PANEL)
  assert.equal(second.status, 201)
  const reconnectController = new AbortController()
  const reconnectResponse = await fetch(`${base}/cluster/events/stream`, {
    headers: { ...PANEL, 'last-event-id': String(lastId) },
    signal: reconnectController.signal,
  })
  const reconnectStream = new SseReader(reconnectResponse)
  const resumed = await reconnectStream.nextEvent()
  assert.equal(resumed.payload.type, 'task/queued')
  assert.equal(resumed.payload.task_id, second.body.task_id)
  assert.equal(resumed.id > lastId, true)
  await reconnectStream.close()
  reconnectController.abort()
})

test('tailscale connection endpoints are panel-authenticated and return worker invites', async (t) => {
  const connection = {
    status: () => ({ enabled: true, locked: false, state: 'listening', reason: 'listening', ingress: { schedulerUrl: 'http://100.64.0.1:3082' } }),
    refresh: async () => ({ enabled: true, locked: false, state: 'listening', reason: 'listening' }),
    setEnabled: async enabled => ({ enabled, locked: false, state: enabled ? 'listening' : 'disabled', reason: enabled ? 'listening' : 'disabled' }),
    invite: () => ({
      schedulerUrl: 'http://100.64.0.1:3082',
      token: TOKEN,
      join: 'dshcluster1.example',
    }),
  }
  const { base, store } = await fixture(t, { tailscale: connection })
  assert.equal((await fetch(`${base}/cluster/tailscale/status`)).status, 401)
  assert.equal((await fetch(`${base}/cluster/tailscale/status`, { headers: WORKER })).status, 401)
  const status = await fetch(`${base}/cluster/tailscale/status`, { headers: PANEL })
  assert.equal(status.status, 200)
  assert.equal((await status.json()).reason, 'listening')

  const refresh = await postJson(`${base}/cluster/tailscale/refresh`, {}, PANEL)
  assert.equal(refresh.status, 200)
  assert.equal(refresh.body.reason, 'listening')

  const invite = await postJson(`${base}/cluster/tailscale/invite`, {}, PANEL)
  assert.equal(invite.status, 200)
  assert.equal(invite.body.schedulerUrl, 'http://100.64.0.1:3082')
  assert.equal(invite.body.token === TOKEN, false)
  assert.deepEqual(parseJoinCode(invite.body.join), {
    schedulerUrl: 'http://100.64.0.1:3082',
    token: invite.body.token,
  })
  assert.equal(store.verifyNodeToken(invite.body.token).bound, false)

  const config = await postJson(`${base}/cluster/tailscale/config`, { enabled: false }, PANEL)
  assert.equal(config.status, 200)
  assert.equal(config.body.enabled, false)
  assert.equal(config.body.state, 'disabled')
  const unauthorized = await postJson(`${base}/cluster/tailscale/config`, { enabled: true }, WORKER)
  assert.equal(unauthorized.status, 401)
})

test('per-node worker tokens bind to the registering node and are rejected after revocation', async (t) => {
  const { base, store } = await fixture(t)
  const token = store.createEnrollmentToken()
  const registered = await registerWorkerWithToken(base, token)
  assert.equal(registered.status, 200)
  assert.equal(store.verifyNodeToken(token).nodeId, 'n1')
  assert.equal((await heartbeat(base, 'n1', token)).status, 200)
  assert.equal((await heartbeat(base, 'n2', token)).status, 403)
  const revoked = await postJson(`${base}/cluster/nodes/n1/revoke`, {}, PANEL)
  assert.equal(revoked.status, 200)
  assert.equal(revoked.body.revoked_tokens, 1)
  assert.equal(revoked.body.node.status, 'offline')
  assert.equal((await heartbeat(base, 'n1', token)).status, 401)
})

test('worker-only handler can reject the shared worker token', async (t) => {
  const { base, store } = await fixture(t, { allowSharedWorkerToken: false })
  assert.equal((await registerWorker(base)).status, 401)
  const token = store.createEnrollmentToken()
  const registered = await registerWorkerWithToken(base, token)
  assert.equal(registered.status, 200)
  assert.equal((await heartbeat(base, 'n1', token)).status, 200)
})

test('a running task can be cancelled, delivered to the worker, and retried through the panel API', async (t) => {
  const { base } = await fixture(t)
  await registerWorker(base)
  const command = await postJson(`${base}/cluster/commands`, { prompt: 'cancel me' }, PANEL)
  const taskId = command.body.task_id
  const leaseEpoch = command.body.task.lease_epoch
  await postJson(`${base}/cluster/workers/claim`, { node_id: 'n1', limit: 1 }, WORKER)

  const cancel = await postJson(`${base}/cluster/tasks/${taskId}/cancel`, {}, PANEL)
  assert.equal(cancel.status, 200)
  assert.equal(cancel.body.task.status, 'running')
  assert.equal(cancel.body.task.cancel_requested_at > 0, true)

  const heartbeat = await postJson(`${base}/cluster/workers/heartbeat`, {
    node_id: 'n1',
    load: { queueDepth: 1, cpu: 0.1, memory: 0.1 },
    running_tasks: [{ task_id: taskId, lease_epoch: leaseEpoch }],
  }, WORKER)
  assert.deepEqual(heartbeat.body.cancelled_tasks, [{ task_id: taskId, lease_epoch: leaseEpoch }])

  const completed = await postJson(`${base}/cluster/workers/complete`, {
    node_id: 'n1', task_id: taskId, lease_epoch: leaseEpoch,
    outcome: 'failed', error: 'cancelled by user', cancelled: true,
  }, WORKER)
  assert.equal(completed.status, 200)
  assert.equal(completed.body.task.status, 'failed')
  assert.equal(completed.body.task.cancelled_at > 0, true)

  const retry = await postJson(`${base}/cluster/tasks/${taskId}/retry`, {}, PANEL)
  assert.equal(retry.status, 200)
  assert.equal(retry.body.task.status, 'dispatched')
  assert.equal(retry.body.task.attempt, 1)
  assert.equal(retry.body.task.cancelled_at, null)
})

test('panel and worker tokens are separate', async (t) => {
  const { base } = await fixture(t)
  await registerWorker(base)
  const panelBearer = await fetch(`${base}/cluster/snapshot`, {
    headers: { authorization: `Bearer ${PANEL_TOKEN}` },
  })
  assert.equal(panelBearer.status, 200)
  const workerToPanel = await fetch(`${base}/cluster/snapshot`, { headers: WORKER })
  assert.equal(workerToPanel.status, 401)
  const panelToWorker = await postJson(`${base}/cluster/workers/claim`, { node_id: 'n1', limit: 1 }, {
    authorization: `Bearer ${PANEL_TOKEN}`,
  })
  assert.equal(panelToWorker.status, 401)
})

test('draining a node stops new dispatch through the panel API', async (t) => {
  const { base, store, scheduler } = await fixture(t)
  await registerWorker(base)
  const drain = await postJson(`${base}/cluster/nodes/n1/status`, { status: 'draining' }, PANEL)
  assert.equal(drain.status, 200)
  assert.equal(drain.body.status, 'draining')
  const command = await postJson(`${base}/cluster/commands`, { prompt: 'do not dispatch' }, PANEL)
  assert.equal(command.body.task.status, 'queued')
  assert.equal(store.getTask(command.body.task_id).target_node, null)
  assert.equal(scheduler.dispatchPending(), 0)
})

test('worker inventory reports are authenticated and included in the snapshot', async (t) => {
  const { base } = await fixture(t)
  await registerWorker(base)
  const inventory = {
    generated_at: 123,
    workspaces: [{ id: 'w1', title: 'Project', path: '/srv/project', session_ids: ['s1'] }],
    sessions: [{ session_id: 's1', title: 'Existing work', cwd: '/srv/project', workspace_id: 'w1', history: [] }],
    session_total: 1,
    subagent_total: 2,
    page_proxy: true,
    page_proxy_token: 'worker-page-token',
    page_url: 'https://worker.tailnet.ts.net/',
    page_login_url: 'https://login.tailscale.com/a/abc',
    page_mode: 'url',
  }
  const denied = await postJson(`${base}/cluster/workers/inventory`, { node_id: 'n1', inventory })
  assert.equal(denied.status, 401)
  const report = await postJson(`${base}/cluster/workers/inventory`, { node_id: 'n1', inventory }, WORKER)
  assert.equal(report.status, 200)
  assert.equal(report.body.node_id, 'n1')
  const snapshot = await (await fetch(`${base}/cluster/snapshot`, { headers: PANEL })).json()
  assert.equal(snapshot.node_inventories.length, 1)
  assert.equal(snapshot.node_inventories[0].workspaces[0].path, '/srv/project')
  assert.equal(snapshot.node_inventories[0].sessions[0].title, 'Existing work')
  assert.equal(snapshot.node_inventories[0].sessions[0].history.length, 0)
  assert.equal(snapshot.node_inventories[0].subagent_total, 2)
  assert.equal(snapshot.node_inventories[0].page_proxy, true)
  assert.equal(snapshot.node_inventories[0].page_proxy_token, 'worker-page-token')
  const compact = await (await fetch(`${base}/cluster/snapshot?inventory=summary`, { headers: PANEL })).json()
  assert.equal(compact.node_inventories[0].sessions, undefined)
  assert.equal(compact.node_inventories[0].page_proxy, true)
  assert.equal(compact.node_inventories[0].page_proxy_token, 'worker-page-token')
  assert.equal(snapshot.node_inventories[0].page_url, 'https://worker.tailnet.ts.net/')
  assert.equal(snapshot.node_inventories[0].page_login_url, 'https://login.tailscale.com/a/abc')
})

test('worker DSH page tunnel endpoints require worker authentication', async (t) => {
  const { base } = await fixture(t)
  await registerWorker(base)
  const missing = await fetch(`${base}/cluster/workers/page-tunnel?node_id=n1`)
  assert.equal(missing.status, 401)
  const denied = await postJson(`${base}/cluster/workers/page-tunnel/message`, {
    node_id: 'n1',
    type: 'hello',
  })
  assert.equal(denied.status, 401)
})

test('panel can delete an offline node but not an online one', async (t) => {
  const { base } = await fixture(t)
  await registerWorker(base)
  const online = await fetch(`${base}/cluster/nodes/n1`, { method: 'DELETE', headers: PANEL })
  assert.equal(online.status, 409)
  const offline = await postJson(`${base}/cluster/nodes/n1/status`, { status: 'offline' }, PANEL)
  assert.equal(offline.status, 200)
  const deleted = await fetch(`${base}/cluster/nodes/n1`, { method: 'DELETE', headers: PANEL })
  assert.equal(deleted.status, 200)
  const body = await deleted.json()
  assert.equal(body.node_id, 'n1')
  const snapshot = await (await fetch(`${base}/cluster/snapshot`, { headers: PANEL })).json()
  assert.equal(snapshot.nodes.some(node => node.node_id === 'n1'), false)
  assert.equal(snapshot.node_inventories.length, 0)
})

test('panel can request fresh history and the worker returns it through the outbound channel', async (t) => {
  const { base } = await fixture(t)
  await registerWorker(base)
  await postJson(`${base}/cluster/workers/inventory`, {
    node_id: 'n1',
    inventory: {
      generated_at: 1,
      workspaces: [],
      sessions: [{ session_id: 's1', title: 'Old title', cwd: '/srv/project', workspace_id: null, history: [] }],
    },
  }, WORKER)
  const requested = await postJson(`${base}/cluster/history`, { node_id: 'n1', session_id: 's1' }, PANEL)
  assert.equal(requested.status, 202)
  assert.equal(requested.body.session_id, 's1')
  const beat = await heartbeat(base, 'n1', TOKEN)
  assert.equal(beat.body.history_requests.length, 1)
  const request = beat.body.history_requests[0]
  const result = await postJson(`${base}/cluster/workers/history`, {
    node_id: 'n1',
    request_id: request.request_id,
    session_id: 's1',
    history: [{ role: 'user', text: 'fresh', seq: 9, time: 1 }],
  }, WORKER)
  assert.equal(result.status, 200)
  assert.equal(result.body.updated, true)
  const snapshot = await (await fetch(`${base}/cluster/snapshot`, { headers: PANEL })).json()
  assert.equal(snapshot.node_inventories[0].sessions[0].history[0].text, 'fresh')
})

test('panel can request full history and a later inventory report does not shrink it', async (t) => {
  const { base } = await fixture(t)
  await registerWorker(base)
  const baseInventory = {
    generated_at: 1,
    workspaces: [],
    sessions: [{ session_id: 's1', title: 'Long session', cwd: '/srv/project', workspace_id: null, history: [] }],
  }
  await postJson(`${base}/cluster/workers/inventory`, { node_id: 'n1', inventory: baseInventory }, WORKER)
  const requested = await postJson(`${base}/cluster/history`, { node_id: 'n1', session_id: 's1', full: true }, PANEL)
  assert.equal(requested.status, 202)
  const beat = await heartbeat(base, 'n1', TOKEN)
  assert.equal(beat.body.history_requests[0].full, true)
  const history = Array.from({ length: 60 }, (_, index) => ({ role: 'user', text: `message ${index}`, seq: index, time: index }))
  const result = await postJson(`${base}/cluster/workers/history`, {
    node_id: 'n1',
    request_id: beat.body.history_requests[0].request_id,
    session_id: 's1',
    history,
  }, WORKER)
  assert.equal(result.status, 200)
  let snapshot = await (await fetch(`${base}/cluster/snapshot`, { headers: PANEL })).json()
  assert.equal(snapshot.node_inventories[0].sessions[0].history.length, 60)
  assert.equal(snapshot.node_inventories[0].sessions[0].history_full, true)
  await postJson(`${base}/cluster/workers/inventory`, { node_id: 'n1', inventory: baseInventory }, WORKER)
  snapshot = await (await fetch(`${base}/cluster/snapshot`, { headers: PANEL })).json()
  assert.equal(snapshot.node_inventories[0].sessions[0].history.length, 60)
  assert.equal(snapshot.node_inventories[0].session_total, 1)
})
