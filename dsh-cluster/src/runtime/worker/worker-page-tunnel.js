/** Worker-side outbound client for the control-side DSH page reverse proxy. */
import { WebSocket } from 'ws'
import { gzipSync, gunzipSync } from 'node:zlib'
import http from 'node:http'
import https from 'node:https'

const HOP_BY_HOP = new Set([
  'connection', 'keep-alive', 'proxy-authenticate', 'proxy-authorization',
  'te', 'trailer', 'transfer-encoding', 'upgrade',
])

function cleanHeaders(headers) {
  const result = {}
  for (const [name, value] of Object.entries(headers ?? {})) {
    const key = name.toLowerCase()
    if (HOP_BY_HOP.has(key) || key === 'host' || key === 'content-length' || key === 'authorization') continue
    if (value !== undefined) result[key] = value
  }
  return result
}

function stripCombinedPluginPreloads(html) {
  return html.replace(/<link\b[^>]*>/gi, tag => {
    if (!/\brel\s*=\s*["']preload["']/i.test(tag)) return tag
    if (!/\bas\s*=\s*["']script["']/i.test(tag)) return tag
    const href = /\bhref\s*=\s*["']([^"']+)["']/i.exec(tag)?.[1]
    if (typeof href !== 'string' || !/(?:^|\/)plugins\/\?\?/.test(href)) return tag
    const moduleCount = (href.match(/,/g)?.length ?? 0) + 1
    if (moduleCount > 8 || href.length > 512) return ''
    return tag
  })
}

function websocketOrigin(origin) {
  const url = new URL(origin)
  url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:'
  return url.href
}

export class WorkerPageTunnel {
  constructor(options = {}) {
    if (typeof options.schedulerUrl !== 'string' || options.schedulerUrl.length === 0) {
      throw new TypeError('WorkerPageTunnel requires schedulerUrl')
    }
    if (typeof options.nodeId !== 'string' || options.nodeId.length === 0) {
      throw new TypeError('WorkerPageTunnel requires nodeId')
    }
    if (typeof options.origin !== 'string' || options.origin.length === 0) {
      throw new TypeError('WorkerPageTunnel requires the local DSH web origin')
    }
    const schedulerUrl = options.schedulerUrl.replace(/\/+$/, '')
    this.apiPrefix = schedulerUrl.endsWith('/cluster') ? schedulerUrl : `${schedulerUrl}/cluster`
    this.nodeId = options.nodeId
    this.token = options.token ?? ''
    this.origin = options.origin.replace(/\/+$/, '')
    this.logger = options.logger ?? console
    this.fetchImpl = options.fetch ?? globalThis.fetch
    this.WebSocketImpl = options.WebSocket ?? WebSocket
    this.retryDelayMs = options.retryDelayMs ?? 1_000
    this.retryMaxDelayMs = options.retryMaxDelayMs ?? 15_000
    this.sendTimeoutMs = options.sendTimeoutMs ?? 90_000
    this.maxConcurrentSends = Math.max(1, options.maxConcurrentSends ?? 8)
    this.chunkBytes = options.chunkBytes ?? 1024 * 1024
    this.wsChunkBytes = Math.max(1, options.wsChunkBytes ?? 64 * 1024)
    this.wsMaxBufferedBytes = Math.max(1, options.wsMaxBufferedBytes ?? 512 * 1024)
    this.compress = options.compress !== false
    this.transport = options.transport === 'websocket' ? 'websocket' : 'http'
    this.leaderEpoch = Number.isInteger(options.leaderEpoch) ? options.leaderEpoch : 0
    this.retryAttempt = 0
    this.onConnected = options.onConnected ?? null
    this.onDisconnected = options.onDisconnected ?? null
    this.started = false
    this.stopping = false
    this.connected = false
    this.streamAbort = null
    this.ws = null
    this.wsHighQueue = []
    this.wsLowQueue = []
    this.wsPumping = false
    this.wsPumpTimer = null
    this.requestPriorities = new Map()
    this.retryTimer = null
    this.requests = new Map()
    this.sockets = new Map()
    this.sendChains = new Map()
    this.sendWaiters = []
    this.activeSends = 0
  }

  start() {
    if (this.started) return
    this.started = true
    this.stopping = false
    this.retryAttempt = 0
    void this._connect()
  }

  stop() {
    if (!this.started && !this.stopping) return
    this.started = false
    this.stopping = true
    if (this.retryTimer !== null) {
      clearTimeout(this.retryTimer)
      this.retryTimer = null
    }
    try { this.streamAbort?.abort(new Error('worker page tunnel stopped')) } catch {}
    this.streamAbort = null
    for (const request of this.requests.values()) {
      try { request.controller.abort(new Error('worker page tunnel stopped')) } catch {}
    }
    this.requests.clear()
    for (const socket of this.sockets.values()) {
      try { socket.close(1001, 'worker page tunnel stopped') } catch {}
    }
    this.sockets.clear()
    for (const chain of this.sendChains.values()) {
      try { chain.catch?.(() => {}) } catch {}
    }
    this.sendChains.clear()
    this._clearWsQueues()
    this.wsPumping = false
    for (const wake of this.sendWaiters.splice(0)) wake(true)
    this.activeSends = 0
    this.connected = false
  }

  _url(path) {
    return `${this.apiPrefix}${path}`
  }

  _scheduleRetry() {
    if (this.stopping || !this.started || this.retryTimer !== null) return
    const delay = Math.min(this.retryDelayMs * (2 ** this.retryAttempt), this.retryMaxDelayMs)
    this.retryAttempt += 1
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null
      if (!this.stopping && this.started) void this._connect()
    }, delay)
    this.retryTimer.unref?.()
  }

  async _connect() {
    if (this.stopping || !this.started) return
    if (this.transport === 'websocket') {
      await this._connectWebSocket()
      return
    }
    const controller = new AbortController()
    this.streamAbort = controller
    try {
      const response = await this.fetchImpl(this._url(`/workers/page-tunnel?node_id=${encodeURIComponent(this.nodeId)}`), {
        headers: {
          authorization: `Bearer ${this.token}`,
          accept: 'application/x-ndjson',
          'accept-encoding': 'identity',
        },
        signal: controller.signal,
      })
      if (!response.ok || response.body === null) {
        throw new Error(`page tunnel stream failed with HTTP ${response.status}`)
      }
      this.connected = true
      this.retryAttempt = 0
      try { this.onConnected?.() } catch {}
      this._send({ type: 'hello', origin: this.origin })
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        for (;;) {
          const newline = buffer.indexOf('\n')
          if (newline < 0) break
          const line = buffer.slice(0, newline).trim()
          buffer = buffer.slice(newline + 1)
          if (line === '') continue
          let frame
          try { frame = JSON.parse(line) } catch {
            this.logger?.warn?.('dsh-cluster worker: ignoring malformed page tunnel frame')
            continue
          }
          this._handle(frame).catch(error => {
            this.logger?.warn?.('dsh-cluster worker: page tunnel frame failed', error)
          })
        }
      }
      if (!this.stopping) throw new Error('page tunnel stream ended')
    } catch (error) {
      if (!this.stopping) this.logger?.warn?.('dsh-cluster worker: page tunnel disconnected', error)
    } finally {
      if (this.streamAbort === controller) this.streamAbort = null
      const wasConnected = this.connected
      this.connected = false
      if (wasConnected) {
        try { this.onDisconnected?.() } catch {}
      }
      if (wasConnected) this._closeActive()
      this._scheduleRetry()
    }
  }

  async _connectWebSocket() {
    if (this.stopping || !this.started) return
    const base = new URL(this._url(`/workers/page-socket?node_id=${encodeURIComponent(this.nodeId)}`))
    base.protocol = base.protocol === 'https:' ? 'wss:' : 'ws:'
    const socket = new this.WebSocketImpl(base.href, {
      headers: {
        authorization: `Bearer ${this.token}`,
        'accept-encoding': 'identity',
      },
      perMessageDeflate: false,
      handshakeTimeout: 15_000,
    })
    this.ws = socket
    this.streamAbort = {
      abort: () => {
        try { socket.close() } catch {}
      },
    }
    let settled = false
    try {
      await new Promise(resolve => {
        const done = () => {
          if (settled) return
          settled = true
          resolve()
        }
        socket.on('open', () => {
          if (this.stopping) {
            try { socket.close() } catch {}
            return
          }
          this.connected = true
          this.retryAttempt = 0
          try { this.onConnected?.() } catch {}
          this._send({ type: 'hello', origin: this.origin, leader_epoch: this.leaderEpoch })
        })
        socket.on('message', data => {
          let frame
          try {
            frame = JSON.parse(Buffer.from(data).toString('utf8'))
          } catch {
            this.logger?.warn?.('dsh-cluster worker: ignoring malformed page socket frame')
            return
          }
          this._handle(frame).catch(error => {
            this.logger?.warn?.('dsh-cluster worker: page socket frame failed', error)
          })
        })
        socket.on('close', () => {
          if (this.ws === socket) {
            this._clearWsQueues()
            this.wsPumping = false
          }
          done()
        })
        socket.on('error', error => {
          this.logger?.warn?.('dsh-cluster worker: page socket disconnected', error)
          done()
        })
      })
      if (!this.stopping) throw new Error('page socket ended')
    } catch (error) {
      if (!this.stopping) this.logger?.warn?.('dsh-cluster worker: page socket disconnected', error)
    } finally {
      if (this.streamAbort !== null) this.streamAbort = null
      this._clearWsQueues()
      this.wsPumping = false
      this.ws = null
      const wasConnected = this.connected
      this.connected = false
      if (wasConnected) {
        try { this.onDisconnected?.() } catch {}
      }
      if (wasConnected) this._closeActive()
      this._scheduleRetry()
    }
  }

  _closeActive() {
    for (const request of this.requests.values()) {
      try { request.controller.abort(new Error('page tunnel disconnected')) } catch {}
    }
    this.requests.clear()
    for (const socket of this.sockets.values()) {
      try { socket.close(1011, 'page tunnel disconnected') } catch {}
    }
    this.sockets.clear()
  }

  _resetConnection() {
    if (this.streamAbort === null) return
    try { this.streamAbort.abort(new Error('page tunnel message failed')) } catch {}
  }

  _acquireSendSlot() {
    if (this.stopping) return Promise.resolve(false)
    if (this.activeSends < this.maxConcurrentSends) {
      this.activeSends += 1
      return Promise.resolve(true)
    }
    return new Promise(resolve => this.sendWaiters.push(resolve))
  }

  _releaseSendSlot() {
    const next = this.sendWaiters.shift()
    if (next !== undefined) next(true)
    else this.activeSends = Math.max(0, this.activeSends - 1)
  }

  async _sendMessage(frame, highPriority = true) {
    if (this.transport === 'websocket') {
      if (this.ws === null || this.ws.readyState !== 1) throw new Error('page socket is not connected')
      const payload = Buffer.from(JSON.stringify({ ...frame, node_id: this.nodeId, origin: this.origin, leader_epoch: this.leaderEpoch }))
      if (highPriority) this.wsHighQueue.push(payload)
      else this.wsLowQueue.push(payload)
      this._pumpWs()
      return
    }
    const acquired = await this._acquireSendSlot()
    if (!acquired || this.stopping) {
      if (acquired) this._releaseSendSlot()
      return
    }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(new Error('page tunnel message timed out')), this.sendTimeoutMs)
    timer.unref?.()
    try {
      const json = JSON.stringify({ ...frame, node_id: this.nodeId, origin: this.origin })
      const headers = {
        authorization: `Bearer ${this.token}`,
        'content-type': 'application/json',
        'accept-encoding': 'identity',
      }
      let payload = json
      if (this.compress && Buffer.byteLength(json) > 1024) {
        payload = gzipSync(Buffer.from(json))
        headers['content-encoding'] = 'gzip'
      }
      const response = await this.fetchImpl(this._url('/workers/page-tunnel/message'), {
        method: 'POST',
        headers,
        body: payload,
        signal: controller.signal,
      })
      if (!response.ok) throw new Error(`page tunnel message failed with HTTP ${response.status}`)
      await response.arrayBuffer().catch(() => {})
    } finally {
      clearTimeout(timer)
      this._releaseSendSlot()
    }
  }

  _send(frame) {
    if (this.stopping) return Promise.resolve()
    const highPriority = this.transport !== 'websocket' || !(typeof frame?.id === 'string' && this.requestPriorities.get(frame.id) === 'low')
    const key = typeof frame?.id === 'string' && frame.id.length > 0 ? frame.id : '__control__'
    const previous = this.sendChains.get(key) ?? Promise.resolve()
    const next = previous
      .then(async () => {
        if (this.stopping) return
        await this._sendMessage(frame, highPriority)
      })
      .catch(error => {
        if (this.stopping) return
        this.logger?.warn?.('dsh-cluster worker: page tunnel message failed', error)
        this._resetConnection()
      })
    this.sendChains.set(key, next)
    void next.finally(() => {
      if (this.sendChains.get(key) === next) this.sendChains.delete(key)
    })
    return next
  }

  _clearWsQueues() {
    this.wsHighQueue.length = 0
    this.wsLowQueue.length = 0
    if (this.wsPumpTimer !== null) {
      clearTimeout(this.wsPumpTimer)
      this.wsPumpTimer = null
    }
  }

  _pumpWs() {
    if (this.wsPumping || this.stopping) return
    const socket = this.ws
    if (socket === null || socket.readyState !== 1) return
    if (socket.bufferedAmount > this.wsMaxBufferedBytes) {
      if (this.wsPumpTimer === null) {
        this.wsPumpTimer = setTimeout(() => {
          this.wsPumpTimer = null
          this._pumpWs()
        }, 10)
        this.wsPumpTimer.unref?.()
      }
      return
    }
    const payload = this.wsHighQueue.shift() ?? this.wsLowQueue.shift()
    if (payload === undefined) return
    this.wsPumping = true
    socket.send(payload, { binary: true }, error => {
      this.wsPumping = false
      if (this.stopping || this.ws !== socket) return
      if (error) {
        this.logger?.warn?.('dsh-cluster worker: page socket send failed', error)
        this._clearWsQueues()
        this._resetConnection()
        return
      }
      this._pumpWs()
    })
  }

  async _handle(frame) {
    if (typeof frame !== 'object' || frame === null) return
    if (frame.type === 'http-request') {
      await this._http(frame)
      return
    }
    if (frame.type === 'http-abort') {
      const request = this.requests.get(frame.id)
      if (request !== undefined) request.controller.abort(new Error('browser aborted request'))
      return
    }
    if (frame.type === 'ws-open') {
      this._openWebSocket(frame)
      return
    }
    if (frame.type === 'ws-frame') {
      const socket = this.sockets.get(frame.id)
      if (socket === undefined || socket.readyState !== 1) return
      const data = typeof frame.data === 'string' ? Buffer.from(frame.data, 'base64') : Buffer.alloc(0)
      socket.send(data, { binary: frame.binary === true })
      return
    }
    if (frame.type === 'ws-close') {
      const socket = this.sockets.get(frame.id)
      if (socket !== undefined) {
        try { socket.close(Number.isInteger(frame.code) ? frame.code : 1000, typeof frame.reason === 'string' ? frame.reason : '') } catch {}
        this.sockets.delete(frame.id)
      }
    }
  }

  async _http(frame) {
    if (this.transport === 'websocket') {
      this.requestPriorities.set(frame.id, frame.priority === 'low' ? 'low' : 'high')
      await this._httpRaw(frame)
      return
    }
    const id = frame.id
    const controller = new AbortController()
    this.requests.set(id, { controller })
    try {
      const headers = cleanHeaders(frame.headers)
      headers.origin = this.origin
      headers['accept-encoding'] = 'identity'
      delete headers.referer
      const body = typeof frame.body === 'string' ? Buffer.from(frame.body, 'base64') : undefined
      const response = await this.fetchImpl(new URL(frame.path, `${this.origin}/`), {
        method: frame.method,
        headers,
        body: frame.method === 'GET' || frame.method === 'HEAD' ? undefined : body,
        redirect: 'manual',
        signal: controller.signal,
      })
      const responseHeader = {}
      const setCookies = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : []
      for (const [name, value] of response.headers) {
        if (name.toLowerCase() === 'set-cookie') continue
        responseHeader[name] = value
      }
      if (setCookies.length > 0) responseHeader['set-cookie'] = setCookies
      this._send({
        type: 'http-response',
        id,
        status: response.status,
        statusText: response.statusText,
        headers: responseHeader,
        origin: this.origin,
      })
      if (response.body !== null && frame.method !== 'HEAD') {
        const reader = response.body.getReader()
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          if (value === undefined || value.length === 0) continue
          for (let offset = 0; offset < value.length; offset += this.chunkBytes) {
            this._send({
              type: 'http-chunk',
              id,
              data: Buffer.from(value.subarray(offset, offset + this.chunkBytes)).toString('base64'),
            })
          }
        }
      }
      this._send({ type: 'http-end', id })
    } catch (error) {
      if (controller.signal.aborted) {
        this._send({ type: 'http-aborted', id })
      } else {
        this._send({ type: 'http-error', id, message: error instanceof Error ? error.message : String(error) })
      }
    } finally {
      this.requests.delete(id)
    }
  }

  async _httpRaw(frame) {
    const id = frame.id
    const controller = new AbortController()
    this.requests.set(id, { controller })
    const url = new URL(frame.path, `${this.origin}/`)
    const headers = cleanHeaders(frame.headers)
    headers.origin = this.origin
    headers['accept-encoding'] = 'gzip'
    delete headers.referer
    const body = typeof frame.body === 'string' ? Buffer.from(frame.body, 'base64') : undefined
    const client = url.protocol === 'https:' ? https : http
    const workerStartedAt = Date.now()
    let settled = false
    const finish = () => {
      if (settled) return
      settled = true
      this.requests.delete(id)
      this.requestPriorities.delete(id)
    }
    await new Promise(resolve => {
      const request = client.request(url, {
        method: frame.method,
        headers,
        signal: controller.signal,
      }, response => {
        const responseHeader = {}
        for (const [name, value] of Object.entries(response.headers)) {
          if (name.toLowerCase() === 'set-cookie' || value === undefined) continue
          responseHeader[name] = value
        }
        if (Array.isArray(response.headers['set-cookie']) && response.headers['set-cookie'].length > 0) {
          responseHeader['set-cookie'] = response.headers['set-cookie']
        }
        const dshTiming = `dsh;dur=${Math.max(0, Math.round(Date.now() - workerStartedAt))}`
        const existingTiming = responseHeader['server-timing']
        responseHeader['server-timing'] = typeof existingTiming === 'string' && existingTiming.length > 0
          ? `${existingTiming}, ${dshTiming}`
          : dshTiming
        const contentType = String(responseHeader['content-type'] ?? '')
        const htmlResponse = /^text\/html\b/i.test(contentType) && frame.method !== 'HEAD'
        const sendResponseHeaders = () => this._send({
          type: 'http-response',
          id,
          status: response.statusCode ?? 502,
          statusText: response.statusMessage ?? '',
          headers: responseHeader,
          origin: this.origin,
        })
        if (frame.method === 'HEAD') {
          sendResponseHeaders()
          this._send({ type: 'http-end', id })
          finish()
          resolve()
          return
        }
        if (htmlResponse) {
          const chunks = []
          response.on('data', chunk => chunks.push(chunk))
          response.on('end', () => {
            if (settled) return
            let body = Buffer.concat(chunks)
            const encoding = String(responseHeader['content-encoding'] ?? '').toLowerCase()
            let decoded = false
            if (encoding === 'gzip') {
              try {
                body = gunzipSync(body)
                decoded = true
              } catch {}
            } else if (encoding === '' || encoding === 'identity') {
              decoded = true
            }
            if (decoded) {
              body = Buffer.from(stripCombinedPluginPreloads(body.toString('utf8')))
              delete responseHeader['content-encoding']
              delete responseHeader.etag
              responseHeader['content-length'] = String(body.length)
            }
            sendResponseHeaders()
            for (let offset = 0; offset < body.length; offset += this.wsChunkBytes) {
              this._send({
                type: 'http-chunk',
                id,
                data: Buffer.from(body.subarray(offset, offset + this.wsChunkBytes)).toString('base64'),
              })
            }
            this._send({ type: 'http-end', id })
            finish()
            resolve()
          })
          response.on('aborted', () => {
            if (settled) return
            this._send({ type: 'http-aborted', id })
            finish()
            resolve()
          })
          response.on('error', error => {
            if (settled) return
            this._send({
              type: 'http-error',
              id,
              message: error instanceof Error ? error.message : String(error),
            })
            finish()
            resolve()
          })
          return
        }
        sendResponseHeaders()
        response.on('data', chunk => {
          for (let offset = 0; offset < chunk.length; offset += this.wsChunkBytes) {
            this._send({
              type: 'http-chunk',
              id,
              data: Buffer.from(chunk.subarray(offset, offset + this.wsChunkBytes)).toString('base64'),
            })
          }
        })
        response.on('end', () => {
          this._send({ type: 'http-end', id })
          finish()
          resolve()
        })
        response.on('aborted', () => {
          this._send({ type: 'http-aborted', id })
          finish()
          resolve()
        })
        response.on('error', error => {
          this._send({
            type: 'http-error',
            id,
            message: error instanceof Error ? error.message : String(error),
          })
          finish()
          resolve()
        })
      })
      request.on('error', error => {
        if (controller.signal.aborted) {
          this._send({ type: 'http-aborted', id })
        } else {
          this._send({
            type: 'http-error',
            id,
            message: error instanceof Error ? error.message : String(error),
          })
        }
        finish()
        resolve()
      })
      controller.signal.addEventListener('abort', () => {
        try { request.destroy() } catch {}
        this._send({ type: 'http-aborted', id })
        finish()
        resolve()
      }, { once: true })
      if (body !== undefined && frame.method !== 'GET' && frame.method !== 'HEAD') request.write(body)
      request.end()
    })
    finish()
  }

  _openWebSocket(frame) {
    const id = frame.id
    const protocols = Array.isArray(frame.protocols) ? frame.protocols : []
    const headers = cleanHeaders(frame.headers)
    for (const name of Object.keys(headers)) {
      if (name.startsWith('sec-websocket-')) delete headers[name]
    }
    delete headers.origin
    headers.origin = this.origin
    const options = { headers, perMessageDeflate: false, handshakeTimeout: 15_000 }
    const base = websocketOrigin(this.origin)
    const url = new URL(frame.path, base).href
    let socket
    try {
      socket = protocols.length > 0
        ? new this.WebSocketImpl(url, protocols, options)
        : new this.WebSocketImpl(url, options)
    } catch (error) {
      this._send({ type: 'ws-error', id, message: error instanceof Error ? error.message : String(error) })
      return
    }
    this.sockets.set(id, socket)
    socket.on('open', () => this._send({ type: 'ws-open-ack', id }))
    socket.on('message', (data, isBinary) => {
      this._send({
        type: 'ws-frame',
        id,
        data: Buffer.from(data).toString('base64'),
        binary: isBinary === true,
      })
    })
    socket.on('close', (code, reason) => {
      if (this.sockets.get(id) === socket) this.sockets.delete(id)
      this._send({ type: 'ws-close', id, code, reason: Buffer.from(reason).toString() })
    })
    socket.on('error', error => {
      this.logger?.warn?.('dsh-cluster worker: local DSH WebSocket failed', error)
      this._send({ type: 'ws-error', id, message: error instanceof Error ? error.message : String(error) })
    })
  }
}
