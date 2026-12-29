/** Worker-side client: registration, heartbeat, claim, event batching, artifacts and completion. */
import { createHash } from 'node:crypto'
import { cpus, loadavg, totalmem } from 'node:os'
import { normalizeCapabilities } from '../common/protocol.js'

export class ClusterWorkerHttpError extends Error {
  constructor(status, body, message) {
    super(message ?? `cluster scheduler responded ${status}`)
    this.name = 'ClusterWorkerHttpError'
    this.status = status
    this.body = body
  }
}

function defaultLoad(running) {
  const cpuCount = Math.max(1, cpus().length)
  return {
    queueDepth: running,
    cpu: Math.min(1, loadavg()[0] / cpuCount),
    memory: Math.min(1, process.memoryUsage().rss / Math.max(1, totalmem())),
  }
}

export class ClusterWorker {
  constructor(options = {}) {
    if (typeof options.schedulerUrl !== 'string' || options.schedulerUrl.length === 0) {
      throw new TypeError('ClusterWorker requires schedulerUrl')
    }
    if (typeof options.nodeId !== 'string' || options.nodeId.length === 0) {
      throw new TypeError('ClusterWorker requires nodeId')
    }
    if (!options.executor || typeof options.executor.run !== 'function') {
      throw new TypeError('ClusterWorker requires an executor with run(task, hooks)')
    }
    this.schedulerUrl = options.schedulerUrl.replace(/\/+$/, '')
    this.apiPrefix = this.schedulerUrl.endsWith('/cluster') ? this.schedulerUrl : `${this.schedulerUrl}/cluster`
    this.token = options.token ?? ''
    this.nodeId = options.nodeId
    this.version = options.version ?? '0.1.0'
    this.capabilities = normalizeCapabilities(options.capabilities)
    this.maxTasks = options.maxTasks ?? 2
    if (!Number.isInteger(this.maxTasks) || this.maxTasks < 1 || this.maxTasks > 64) {
      throw new TypeError('maxTasks must be an integer from 1 through 64')
    }
    this.executor = options.executor
    this.fetchImpl = options.fetch ?? globalThis.fetch
    this.clock = options.clock ?? (() => Date.now())
    this.logger = options.logger ?? console
    this.heartbeatIntervalMs = options.heartbeatIntervalMs ?? 5_000
    this.claimIntervalMs = options.claimIntervalMs ?? 1_000
    this.requestTimeoutMs = options.requestTimeoutMs ?? 15_000
    this.artifactTimeoutMs = options.artifactTimeoutMs ?? 120_000
    if (!Number.isInteger(this.artifactTimeoutMs) || this.artifactTimeoutMs < 1) {
      throw new TypeError('artifactTimeoutMs must be a positive integer')
    }
    this.eventFlushDelayMs = options.eventFlushDelayMs ?? 25
    this.approvalPollIntervalMs = options.approvalPollIntervalMs ?? 500
    this.inventoryProvider = options.inventoryProvider
    this.historyProvider = options.historyProvider
    this.inventoryIntervalMs = options.inventoryIntervalMs ?? 30_000
    if (typeof this.inventoryProvider !== 'undefined' && typeof this.inventoryProvider !== 'function') {
      throw new TypeError('inventoryProvider must be a function')
    }
    if (typeof this.historyProvider !== 'undefined' && typeof this.historyProvider !== 'function') {
      throw new TypeError('historyProvider must be a function')
    }
    if (!Number.isInteger(this.inventoryIntervalMs) || this.inventoryIntervalMs < 1_000) {
      throw new TypeError('inventoryIntervalMs must be an integer of at least 1000ms')
    }
    this.loadProvider = options.loadProvider ?? (() => defaultLoad(this._active.size))

    this._active = new Map()
    this._registered = false
    this._registering = null
    this._claiming = false
    this._heartbeatBusy = false
    this._claimBusy = false
    this._started = false
    this._stopping = false
    this._heartbeatTimer = null
    this._claimTimer = null
    this._inventoryTimer = null
    this._inventoryBusy = false
  }

  get registered() {
    return this._registered
  }

  get activeTasks() {
    return this._active.size
  }

  _url(path) {
    return `${this.apiPrefix}${path}`
  }

  async _request(path, { method = 'POST', body, bodyIsRaw = false, headers = {}, timeoutMs = this.requestTimeoutMs } = {}) {
    if (typeof this.fetchImpl !== 'function') throw new Error('fetch is unavailable')
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(new Error('cluster request timed out')), timeoutMs)
    timer.unref?.()
    try {
      const requestHeaders = {
        authorization: `Bearer ${this.token}`,
        ...(body === undefined
          ? {}
          : bodyIsRaw
            ? { 'content-type': 'application/octet-stream' }
            : { 'content-type': 'application/json' }),
        ...headers,
      }
      let payload
      if (bodyIsRaw) payload = body
      else if (body !== undefined) payload = JSON.stringify(body)
      const response = await this.fetchImpl(this._url(path), {
        method,
        headers: requestHeaders,
        body: payload,
        signal: controller.signal,
      })
      const text = await response.text()
      let parsed = null
      if (text.length > 0) {
        try { parsed = JSON.parse(text) } catch { parsed = { raw: text } }
      }
      if (!response.ok) {
        throw new ClusterWorkerHttpError(
          response.status,
          parsed,
          parsed && typeof parsed === 'object' && typeof parsed.message === 'string'
            ? parsed.message
            : `cluster scheduler responded ${response.status}`,
        )
      }
      return parsed
    } finally {
      clearTimeout(timer)
    }
  }

  async register() {
    if (this._registered) return
    if (this._registering) return this._registering
    this._registering = (async () => {
      await this._request('/workers/register', {
        body: {
          node_id: this.nodeId,
          capabilities: this.capabilities,
          version: this.version,
          max_tasks: this.maxTasks,
          token: this.token,
        },
      })
      this._registered = true
    })().finally(() => { this._registering = null })
    return this._registering
  }

  async heartbeat() {
    if (!this._registered) await this.register()
    if (this._heartbeatBusy) return undefined
    this._heartbeatBusy = true
    try {
      const runningTasks = [...this._active.values()].map(state => ({
        task_id: state.task.task_id,
        lease_epoch: state.task.lease_epoch,
      }))
      const result = await this._request('/workers/heartbeat', {
        body: {
          node_id: this.nodeId,
          load: this.loadProvider(),
          running_tasks: runningTasks,
        },
      })
      for (const item of result?.cancelled_tasks ?? []) {
        const state = this._active.get(item.task_id)
        if (!state || state.task.lease_epoch !== item.lease_epoch) continue
        state.cancelRequested = true
        try { state.controller.abort(new Error('cancelled by scheduler')) } catch {}
      }
      for (const request of result?.history_requests ?? []) {
        try {
          if (typeof this.historyProvider !== 'function') throw new Error('history provider is unavailable')
          const history = await this.historyProvider(request)
          if (!Array.isArray(history)) throw new Error('session history is unavailable')
          await this._request('/workers/history', {
            body: {
              node_id: this.nodeId,
              request_id: request.request_id,
              session_id: request.session_id,
              history,
            },
          })
        } catch (error) {
          this.logger?.warn?.('cluster worker history request failed', error)
          try {
            await this._request('/workers/history', {
              body: {
                node_id: this.nodeId,
                request_id: request.request_id,
                session_id: request.session_id,
                error: error instanceof Error ? error.message : String(error),
              },
            })
          } catch {}
        }
      }
      return result
    } catch (error) {
      if (error instanceof ClusterWorkerHttpError && error.status === 404) this._registered = false
      throw error
    } finally {
      this._heartbeatBusy = false
    }
  }

  async claim() {
    if (!this._registered) await this.register()
    if (this._claimBusy) return 0
    const free = this.maxTasks - this._active.size
    if (free <= 0) return 0
    this._claimBusy = true
    try {
      const result = await this._request('/workers/claim', {
        body: { node_id: this.nodeId, limit: free },
      })
      let started = 0
      for (const task of result?.tasks ?? []) {
        if (this._active.has(task.task_id)) continue
        this._launch(task)
        started += 1
      }
      return started
    } catch (error) {
      if (error instanceof ClusterWorkerHttpError && error.status === 404) this._registered = false
      throw error
    } finally {
      this._claimBusy = false
    }
  }

  _launch(task) {
    const controller = new AbortController()
    const state = {
      task,
      controller,
      lostLease: false,
      closed: false,
      timedOut: false,
      cancelRequested: false,
      approvalSeq: 0,
      eventSeq: 0,
      queue: [],
      flushing: null,
      flushTimer: null,
      promise: null,
      emit: (type, payload) => {
        if (state.lostLease || state.closed || this._stopping) return
        state.queue.push({ client_event_id: String(++state.eventSeq), type, payload })
        this._scheduleFlush(state)
      },
      flush: () => this._flushEvents(state),
    }
    this._active.set(task.task_id, state)
    state.promise = this._runTask(state)
      .catch(error => {
        this.logger?.error?.('cluster task execution failed', error)
      })
      .finally(() => {
        if (state.flushTimer !== null) {
          clearTimeout(state.flushTimer)
          state.flushTimer = null
        }
        state.closed = true
        this._active.delete(task.task_id)
      })
    return state
  }

  _scheduleFlush(state) {
    if (state.lostLease || state.closed || state.flushTimer !== null || state.flushing !== null) return
    state.flushTimer = setTimeout(() => {
      state.flushTimer = null
      this._flushEvents(state).catch(error => {
        if (state.lostLease || state.closed) return
        this.logger?.warn?.('cluster worker event flush failed', error)
        this._scheduleFlush(state)
      })
    }, this.eventFlushDelayMs)
    state.flushTimer.unref?.()
  }

  _isLeaseLost(error) {
    if (!(error instanceof ClusterWorkerHttpError)) return false
    if (error.status === 409) return true
    return error.status === 404 && error.body && typeof error.body === 'object'
      && ['task-not-found', 'stale-lease', 'lease-expired'].includes(error.body.error)
  }

  _loseLease(state) {
    if (state.lostLease) return
    state.lostLease = true
    state.queue.length = 0
    if (state.flushTimer !== null) {
      clearTimeout(state.flushTimer)
      state.flushTimer = null
    }
    try { state.controller.abort(new Error('cluster lease lost')) } catch {}
  }

  async _flushEvents(state) {
    if (state.lostLease || state.closed) return
    if (state.flushing !== null) {
      await state.flushing
      if (!state.lostLease && !state.closed && state.queue.length > 0) return this._flushEvents(state)
      return
    }
    state.flushing = (async () => {
      while (!state.lostLease && !state.closed && state.queue.length > 0) {
        const batch = state.queue.slice(0, 100)
        try {
          await this._request('/workers/events', {
            body: {
              node_id: this.nodeId,
              task_id: state.task.task_id,
              lease_epoch: state.task.lease_epoch,
              events: batch,
            },
          })
        } catch (error) {
          if (this._isLeaseLost(error)) {
            this._loseLease(state)
            return
          }
          throw error
        }
        state.queue.splice(0, batch.length)
      }
    })()
    try {
      await state.flushing
    } finally {
      state.flushing = null
    }
  }

  _delay(ms, signal) {
    return new Promise(resolve => {
      let settled = false
      const onAbort = () => finish()
      const finish = () => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        signal?.removeEventListener('abort', onAbort)
        resolve()
      }
      const timer = setTimeout(finish, ms)
      timer.unref?.()
      if (signal?.aborted) finish()
      else signal?.addEventListener('abort', onAbort, { once: true })
    })
  }

  async _requestApproval(state, request) {
    if (state.lostLease || state.closed || state.cancelRequested || this._stopping) return 'cancelled'
    const signals = [state.controller.signal]
    if (request?.signal) signals.push(request.signal)
    const signal = signals.length > 1 && typeof AbortSignal.any === 'function'
      ? AbortSignal.any(signals)
      : state.controller.signal
    const stopped = () => state.lostLease || state.closed || state.cancelRequested || this._stopping || signal.aborted
    if (stopped()) return 'cancelled'
    const clientApprovalId = `approval-${++state.approvalSeq}`
    let created
    try {
      created = await this._request('/workers/approvals', {
        body: {
          node_id: this.nodeId,
          task_id: state.task.task_id,
          lease_epoch: state.task.lease_epoch,
          client_approval_id: clientApprovalId,
          tool_name: typeof request?.toolName === 'string' ? request.toolName : 'unknown',
          ...(request?.callId === undefined ? {} : { call_id: String(request.callId) }),
          ...(request?.reason === undefined ? {} : { reason: String(request.reason) }),
        },
      })
    } catch (error) {
      if (this._isLeaseLost(error)) {
        this._loseLease(state)
        return 'cancelled'
      }
      this.logger?.warn?.('cluster worker approval request failed', error)
      return 'unavailable'
    }
    const approvalId = created?.approval?.approval_id
    if (typeof approvalId !== 'string') return 'unavailable'
    let failures = 0
    for (;;) {
      if (stopped()) return 'cancelled'
      let poll
      try {
        poll = await this._request('/workers/approvals/poll', {
          body: { node_id: this.nodeId, approval_ids: [approvalId] },
        })
        failures = 0
      } catch (error) {
        if (this._isLeaseLost(error)) {
          this._loseLease(state)
          return 'cancelled'
        }
        failures += 1
        if (failures >= 5) {
          this.logger?.warn?.('cluster worker approval polling failed', error)
          return 'unavailable'
        }
        await this._delay(this.approvalPollIntervalMs, signal)
        continue
      }
      const approval = (poll?.approvals ?? []).find(item => item.approval_id === approvalId)
      if (!approval) {
        failures += 1
        if (failures >= 5) return 'unavailable'
        await this._delay(this.approvalPollIntervalMs, signal)
        continue
      }
      if (approval.status === 'approved') return 'allowed-once'
      if (approval.status === 'rejected') return 'rejected'
      if (approval.status === 'cancelled' || approval.status === 'expired') return 'cancelled'
      await this._delay(this.approvalPollIntervalMs, signal)
    }
  }

  async _uploadArtifact(state, artifact) {
    const data = Buffer.isBuffer(artifact.data)
      ? artifact.data
      : artifact.data instanceof Uint8Array
        ? Buffer.from(artifact.data)
        : Buffer.from(String(artifact.data))
    const checksum = artifact.checksum ?? createHash('sha256').update(data).digest('hex')
    const query = new URLSearchParams({
      node_id: this.nodeId,
      task_id: state.task.task_id,
      lease_epoch: String(state.task.lease_epoch),
      kind: artifact.kind,
      name: artifact.name,
      checksum,
    })
    const result = await this._request(`/workers/artifacts?${query.toString()}`, {
      body: data,
      bodyIsRaw: true,
      timeoutMs: this.artifactTimeoutMs,
    })
    return result.artifact.artifact_id
  }

  async _runTask(state) {
    const { task, controller } = state
    let timeoutTimer = null
    if (Number.isInteger(task.spec?.timeoutMs) && task.spec.timeoutMs > 0) {
      timeoutTimer = setTimeout(() => {
        state.timedOut = true
        controller.abort(new Error('cluster task timeout'))
      }, task.spec.timeoutMs)
      timeoutTimer.unref?.()
    }
    let outcome = 'succeeded'
    let summary
    let error
    let artifacts = []
    try {
      const result = await this.executor.run(task, {
        emit: state.emit,
        signal: controller.signal,
        requestApproval: request => this._requestApproval(state, request),
      })
      if (state.timedOut) {
        outcome = 'failed'
        error = 'task timed out'
        summary = result?.summary
      } else {
        outcome = result?.outcome === 'failed' ? 'failed' : 'succeeded'
        summary = result?.summary
        error = result?.error
        artifacts = Array.isArray(result?.artifacts) ? result.artifacts : []
      }
    } catch (caught) {
      outcome = 'failed'
      error = state.timedOut
        ? 'task timed out'
        : caught instanceof Error ? caught.message : String(caught)
      state.emit('session/summary', { kind: 'error', text: error })
    } finally {
      if (timeoutTimer !== null) clearTimeout(timeoutTimer)
    }
    if (state.cancelRequested) {
      outcome = 'failed'
      error = 'cancelled by user'
      summary = undefined
    }
    if (state.lostLease || state.closed || this._stopping) return

    try {
      await this._flushEvents(state)
    } catch (flushError) {
      this.logger?.warn?.('cluster worker could not flush events before completion', flushError)
      if (state.lostLease) return
    }
    if (state.lostLease || state.closed || this._stopping) return

    const artifactIds = []
    for (const artifact of artifacts) {
      try {
        artifactIds.push(await this._uploadArtifact(state, artifact))
      } catch (uploadError) {
        if (this._isLeaseLost(uploadError)) {
          this._loseLease(state)
          return
        }
        outcome = 'failed'
        error = uploadError instanceof Error ? uploadError.message : String(uploadError)
        break
      }
    }
    if (state.lostLease || state.closed || this._stopping) return

    try {
      await this._request('/workers/complete', {
        body: {
          node_id: this.nodeId,
          task_id: task.task_id,
          lease_epoch: task.lease_epoch,
          outcome,
          summary,
          error,
          cancelled: state.cancelRequested === true,
          artifacts: artifactIds,
        },
      })
    } catch (completeError) {
      if (this._isLeaseLost(completeError)) {
        this._loseLease(state)
      } else {
        this.logger?.warn?.('cluster worker completion failed', completeError)
      }
    }
  }

  async whenIdle() {
    for (;;) {
      const states = [...this._active.values()]
      if (states.length === 0) return
      await Promise.allSettled(states.map(state => state.promise))
      if (this._active.size === 0) return
    }
  }

  async reportInventory() {
    if (typeof this.inventoryProvider !== 'function' || this._inventoryBusy) return
    this._inventoryBusy = true
    try {
      await this.register()
      const inventory = await this.inventoryProvider()
      await this._request('/workers/inventory', {
        body: { node_id: this.nodeId, inventory },
      })
    } catch (error) {
      if (error instanceof ClusterWorkerHttpError && error.status === 404) this._registered = false
      this.logger?.warn?.('cluster worker inventory report failed', error)
    } finally {
      this._inventoryBusy = false
    }
  }

  /** Re-announce this worker and push an inventory immediately from the Worker page. */
  async reportNow() {
    if (typeof this.inventoryProvider !== 'function') throw new Error('inventory provider is unavailable')
    if (this._inventoryBusy) return { node_id: this.nodeId, reported: false, in_progress: true }
    this._inventoryBusy = true
    try {
      await this._request('/workers/register', {
        body: {
          node_id: this.nodeId,
          capabilities: this.capabilities,
          version: this.version,
          max_tasks: this.maxTasks,
        },
      })
      this._registered = true
      const inventory = await this.inventoryProvider()
      await this._request('/workers/inventory', {
        body: { node_id: this.nodeId, inventory },
      })
      return { node_id: this.nodeId, reported_at: this.clock() }
    } finally {
      this._inventoryBusy = false
    }
  }

  start() {
    if (this._started) return
    this._started = true
    this._stopping = false
    const bootstrap = async () => {
      try {
        await this.register()
        await this.claim()
      } catch (error) {
        this.logger?.warn?.('cluster worker bootstrap failed', error)
      }
    }
    void bootstrap()
    this._heartbeatTimer = setInterval(() => {
      if (this._heartbeatBusy) return
      void (async () => {
        try {
          await this.register()
          await this.heartbeat()
        } catch (error) {
          this.logger?.warn?.('cluster worker heartbeat failed', error)
        }
      })()
    }, this.heartbeatIntervalMs)
    this._heartbeatTimer.unref?.()
    this._claimTimer = setInterval(() => {
      if (this._claimBusy || this._active.size >= this.maxTasks) return
      void (async () => {
        try {
          await this.register()
          await this.claim()
        } catch (error) {
          this.logger?.warn?.('cluster worker claim failed', error)
        }
      })()
    }, this.claimIntervalMs)
    this._claimTimer.unref?.()
    if (typeof this.inventoryProvider === 'function') {
      void this.reportInventory()
      this._inventoryTimer = setInterval(() => {
        void this.reportInventory()
      }, this.inventoryIntervalMs)
      this._inventoryTimer.unref?.()
    }
  }

  stop() {
    this._started = false
    this._stopping = true
    if (this._heartbeatTimer !== null) {
      clearInterval(this._heartbeatTimer)
      this._heartbeatTimer = null
    }
    if (this._claimTimer !== null) {
      clearInterval(this._claimTimer)
      this._claimTimer = null
    }
    if (this._inventoryTimer !== null) {
      clearInterval(this._inventoryTimer)
      this._inventoryTimer = null
    }
    for (const state of this._active.values()) {
      state.closed = true
      if (state.flushTimer !== null) {
        clearTimeout(state.flushTimer)
        state.flushTimer = null
      }
      try { state.controller.abort(new Error('cluster worker stopped')) } catch {}
    }
  }
}
