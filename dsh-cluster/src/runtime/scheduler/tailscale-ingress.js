/** Private cluster API listener on the node's Tailscale IPv4 address. */
import { createServer } from 'node:http'
import { ProtocolError } from '../common/protocol.js'
import { createTailscaleClient, encodeJoinCode } from './tailscale.js'

const DEFAULT_PORT = 3082
const DEFAULT_POLL_INTERVAL_MS = 30_000

function closeHttpServer(server) {
  return new Promise(resolve => {
    let settled = false
    const done = () => {
      if (settled) return
      settled = true
      resolve()
    }
    try { server.close(done) } catch { done() }
    try { server.closeAllConnections?.() } catch {}
    const timer = setTimeout(done, 2_000)
    timer.unref?.()
  })
}

function resolveFunnelConfig(raw) {
  if (raw === undefined || raw === null) {
    return { command: undefined, hostname: undefined, stateDir: undefined }
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new TypeError('tailscale.funnel must be an object')
  }
  const command = raw.command
  if (command !== undefined && (typeof command !== 'string' || command.trim().length === 0)) {
    throw new TypeError('tailscale.funnel.command must be a non-empty string')
  }
  const hostname = raw.hostname
  if (hostname !== undefined && (typeof hostname !== 'string' || !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(hostname))) {
    throw new TypeError('tailscale.funnel.hostname must be a lowercase Tailscale hostname')
  }
  const stateDir = raw.stateDir
  if (stateDir !== undefined && (typeof stateDir !== 'string' || stateDir.trim().length === 0)) {
    throw new TypeError('tailscale.funnel.stateDir must be a non-empty string')
  }
  return { command, hostname, stateDir }
}

export function resolveTailscaleConfig(config = {}) {
  const raw = config?.tailscale
  if (raw === undefined || raw === null || raw === false) {
    return {
      enabled: false,
      mode: 'funnel',
      port: DEFAULT_PORT,
      pollIntervalMs: DEFAULT_POLL_INTERVAL_MS,
      command: undefined,
      funnel: resolveFunnelConfig(undefined),
    }
  }
  if (raw === true) {
    return {
      enabled: true,
      mode: 'funnel',
      port: DEFAULT_PORT,
      pollIntervalMs: DEFAULT_POLL_INTERVAL_MS,
      command: undefined,
      funnel: resolveFunnelConfig(undefined),
    }
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new TypeError('tailscale config must be an object or boolean')
  }
  const mode = raw.mode ?? 'funnel'
  if (mode !== 'funnel' && mode !== 'host' && mode !== 'external') {
    throw new TypeError('tailscale.mode must be funnel, host, or external')
  }
  let externalUrl
  if (mode === 'external') {
    const rawUrl = raw.externalUrl
    if (typeof rawUrl !== 'string' || rawUrl.length === 0) {
      throw new TypeError('tailscale.externalUrl is required when tailscale.mode is external')
    }
    let parsed
    try {
      parsed = new URL(rawUrl)
    } catch {
      throw new TypeError('tailscale.externalUrl must be a valid URL')
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new TypeError('tailscale.externalUrl must use http or https')
    }
    if (parsed.username !== '' || parsed.password !== '') {
      throw new TypeError('tailscale.externalUrl must not contain credentials')
    }
    externalUrl = parsed.href.replace(/\/+$/, '')
  }
  const port = raw.port ?? DEFAULT_PORT
  if (!Number.isInteger(port) || port < 0 || port > 65_535) {
    throw new TypeError('tailscale.port must be an integer from 0 through 65535')
  }
  const pollIntervalMs = raw.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS
  if (!Number.isInteger(pollIntervalMs) || pollIntervalMs < 1_000) {
    throw new TypeError('tailscale.pollIntervalMs must be an integer of at least 1000ms')
  }
  if (raw.command !== undefined && (typeof raw.command !== 'string' || raw.command.length === 0)) {
    throw new TypeError('tailscale.command must be a non-empty string')
  }
  return {
    enabled: raw.enabled === true,
    mode,
    port,
    pollIntervalMs,
    command: raw.command,
    ...(externalUrl === undefined ? {} : { externalUrl }),
    funnel: resolveFunnelConfig(raw.funnel),
  }
}

export function resolveTailscaleMode(config = {}, storedValue) {
  const raw = config?.tailscale
  if (raw !== null && typeof raw === 'object' && !Array.isArray(raw) && raw.mode === 'external') {
    return { enabled: true, locked: true }
  }
  if (raw === true) return { enabled: true, locked: true }
  if (raw === false) return { enabled: false, locked: true }
  if (raw !== null && typeof raw === 'object' && !Array.isArray(raw) && Object.hasOwn(raw, 'enabled')) {
    if (typeof raw.enabled !== 'boolean') throw new TypeError('tailscale.enabled must be a boolean')
    return { enabled: raw.enabled, locked: true }
  }
  const enabled = storedValue === 'true'
  return { enabled, locked: false }
}

export function createTailscaleIngress(options = {}) {
  let enabled = options.enabled === true
  const locked = options.locked === true
  const onEnabledChange = typeof options.onEnabledChange === 'function' ? options.onEnabledChange : null
  const port = options.port ?? DEFAULT_PORT
  if (!Number.isInteger(port) || port < 0 || port > 65_535) {
    throw new TypeError('tailscale port must be an integer from 0 through 65535')
  }
  const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS
  if (!Number.isInteger(pollIntervalMs) || pollIntervalMs < 1_000) {
    throw new TypeError('tailscale pollIntervalMs must be an integer of at least 1000ms')
  }
  const logger = options.logger ?? console
  const client = options.client ?? createTailscaleClient({ ...(options.command === undefined ? {} : { command: options.command }) })
  const workerToken = typeof options.workerToken === 'string' ? options.workerToken : ''
  let handler = typeof options.handler === 'function' ? options.handler : null
  let server = null
  let bound = null
  let timer = null
  let refreshing = null
  let started = false
  let installed = null
  let running = false
  let backendState = null
  let ipv4 = null
  let dnsName = null
  let error = null
  let checkedAt = null
  let state = enabled ? 'starting' : 'disabled'
  let reason = enabled ? 'starting' : 'disabled'

  function status() {
    return {
      mode: 'host',
      enabled,
      locked,
      state,
      reason,
      installed,
      running,
      backendState,
      ipv4,
      dnsName,
      ingress: {
        listening: server !== null,
        address: bound?.address ?? null,
        port: bound?.port ?? null,
        schedulerUrl: bound === null ? null : `http://${bound.address}:${bound.port}`,
      },
      error,
      checkedAt,
    }
  }

  function setUnavailable(nextReason, nextError, detected) {
    state = nextReason === 'cli-error' ? 'error' : 'unavailable'
    reason = nextReason
    error = nextError ?? null
    checkedAt = Date.now()
    if (detected) {
      installed = detected.installed
      running = detected.running
      backendState = detected.backendState ?? null
      ipv4 = detected.ipv4 ?? null
      dnsName = detected.dnsName ?? null
    }
  }

  async function startServer(address) {
    if (typeof handler !== 'function') throw new Error('tailscale ingress handler is not configured')
    const next = createServer((req, res) => {
      try {
        const pending = handler(req, res)
        if (pending && typeof pending.catch === 'function') {
          pending.catch(nextError => {
            logger.warn?.('dsh-cluster-tailscale: request handler failed', nextError)
            if (!res.headersSent) {
              res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' })
              res.end(JSON.stringify({ error: 'internal-error', message: 'cluster ingress handler failed' }))
            } else {
              try { res.destroy() } catch {}
            }
          })
        }
      } catch (nextError) {
        logger.warn?.('dsh-cluster-tailscale: request handler failed', nextError)
        if (!res.headersSent) {
          res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' })
          res.end(JSON.stringify({ error: 'internal-error', message: 'cluster ingress handler failed' }))
        } else {
          try { res.destroy() } catch {}
        }
      }
    })
    await new Promise((resolve, reject) => {
      const onError = nextError => {
        next.off('listening', onListening)
        reject(nextError)
      }
      const onListening = () => {
        next.off('error', onError)
        resolve()
      }
      next.once('error', onError)
      next.once('listening', onListening)
      next.listen(port, address)
    })
    next.on('error', nextError => {
      logger.warn?.('dsh-cluster-tailscale: ingress server error', nextError)
    })
    const addressInfo = next.address()
    if (!addressInfo || typeof addressInfo === 'string') {
      await closeHttpServer(next)
      throw new Error('tailscale ingress could not determine its listen address')
    }
    server = next
    bound = { address: addressInfo.address, port: addressInfo.port }
    next.on('close', () => {
      if (server === next) {
        server = null
        bound = null
      }
    })
  }

  async function closeServer() {
    const current = server
    server = null
    bound = null
    if (current !== null) await closeHttpServer(current)
  }

  async function reconcile() {
    if (!enabled) {
      await closeServer()
      state = 'disabled'
      reason = 'disabled'
      error = null
      checkedAt = Date.now()
      return status()
    }
    let detected
    try {
      detected = await client.detect()
    } catch (caught) {
      await closeServer()
      state = 'error'
      reason = 'cli-error'
      error = caught instanceof Error ? caught.message : String(caught)
      checkedAt = Date.now()
      return status()
    }
    installed = detected.installed
    running = detected.running
    backendState = detected.backendState ?? null
    ipv4 = detected.ipv4 ?? null
    dnsName = detected.dnsName ?? null
    checkedAt = Date.now()
    if (!detected.running || detected.ipv4 === null) {
      await closeServer()
      setUnavailable(detected.reason, detected.error, detected)
      return status()
    }
    if (server !== null && bound?.address === detected.ipv4) {
      state = 'listening'
      reason = 'listening'
      error = null
      return status()
    }
    await closeServer()
    try {
      await startServer(detected.ipv4)
    } catch (caught) {
      await closeServer()
      state = 'error'
      reason = 'bind-failed'
      error = caught instanceof Error ? caught.message : String(caught)
      return status()
    }
    state = 'listening'
    reason = 'listening'
    error = null
    return status()
  }

  function refresh() {
    if (refreshing !== null) return refreshing
    refreshing = reconcile().finally(() => { refreshing = null })
    return refreshing
  }

  function ensureTimer() {
    if (!started || !enabled || timer !== null) return
    timer = setInterval(() => {
      if (!started || !enabled) return
      void refresh().catch(nextError => logger.warn?.('dsh-cluster-tailscale: refresh failed', nextError))
    }, pollIntervalMs)
    timer.unref?.()
  }

  async function start() {
    started = true
    if (!enabled) {
      state = 'disabled'
      reason = 'disabled'
      return status()
    }
    const initial = refresh()
    ensureTimer()
    return initial
  }

  async function setEnabled(next) {
    if (typeof next !== 'boolean') {
      throw new ProtocolError(400, 'invalid-tailscale', 'enabled must be a boolean')
    }
    if (locked && next !== enabled) {
      throw new ProtocolError(409, 'tailscale-config-locked', 'tailscale.enabled is pinned by cluster-scheduler config')
    }
    if (next === enabled) return refresh()
    if (onEnabledChange !== null) await onEnabledChange(next)
    enabled = next
    if (!enabled) {
      if (timer !== null) {
        clearInterval(timer)
        timer = null
      }
      await closeServer()
      state = 'disabled'
      reason = 'disabled'
      error = null
      return status()
    }
    if (!started) {
      state = 'starting'
      reason = 'starting'
      return status()
    }
    const initial = refresh()
    ensureTimer()
    return initial
  }

  async function stop() {
    started = false
    if (timer !== null) {
      clearInterval(timer)
      timer = null
    }
    await closeServer()
    state = 'disabled'
    reason = 'disabled'
    error = null
    return status()
  }

  function invite() {
    const current = status()
    if (current.state !== 'listening' || current.ingress.schedulerUrl === null) {
      throw new ProtocolError(409, 'tailscale-not-ready', current.error ?? 'Tailscale ingress is not listening')
    }
    if (workerToken.length === 0) {
      throw new ProtocolError(503, 'worker-token-not-configured', 'workerToken is not configured')
    }
    const schedulerUrl = current.ingress.schedulerUrl
    return {
      schedulerUrl,
      token: workerToken,
      join: encodeJoinCode({ schedulerUrl, token: workerToken }),
      createdAt: Date.now(),
    }
  }

  return {
    enabled,
    setHandler(nextHandler) {
      handler = typeof nextHandler === 'function' ? nextHandler : null
    },
    status,
    refresh,
    setEnabled,
    start,
    stop,
    invite,
  }
}
