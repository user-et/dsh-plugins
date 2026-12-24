/** Tailscale Funnel sidecar ingress for containerized control nodes. */
import { spawn as defaultSpawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { ProtocolError } from '../common/protocol.js'
import { encodeJoinCode } from './tailscale.js'

const MAX_PROTOCOL_LINE_BYTES = 16 * 1024
const BLOCKED_ENV = ['TS_AUTHKEY', 'TAILSCALE_AUTHKEY', 'TS_OAUTH_CLIENT_SECRET']
const PLATFORM_TARGETS = new Set(['linux-x64', 'linux-arm64', 'darwin-x64', 'darwin-arm64', 'win32-x64'])
const SETUP_URLS = new Set(['https://tailscale.com/s/no-funnel', 'https://tailscale.com/s/https'])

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

function provisioningEnvironment() {
  return Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !BLOCKED_ENV.includes(name.toUpperCase())),
  )
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseLoginUrl(value) {
  if (typeof value !== 'string' || value.length > 2_048) return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.hostname !== 'login.tailscale.com') return null
    return url.toString()
  } catch {
    return null
  }
}

function parseSetupUrl(value) {
  if (typeof value !== 'string' || value.length > 2_048) return null
  if (SETUP_URLS.has(value)) return value
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || url.hostname !== 'login.tailscale.com') return null
    if (url.port !== '' || url.username !== '' || url.password !== '') return null
    return url.toString()
  } catch {
    return null
  }
}

function parseOrigin(value) {
  if (typeof value !== 'string') return null
  try {
    const url = new URL(value)
    if (url.protocol !== 'https:' || !url.hostname.endsWith('.ts.net')) return null
    if (url.port !== '' || url.pathname !== '/' || url.search !== '' || url.hash !== '' || url.username !== '' || url.password !== '') return null
    return url.origin
  } catch {
    return null
  }
}

function defaultHostname(profileDir) {
  if (typeof profileDir === 'string' && profileDir.length > 0) {
    return `dsh-cluster-${createHash('sha256').update(resolve(profileDir)).digest('hex').slice(0, 12)}`
  }
  return `dsh-cluster-${createHash('sha256').update(`${process.cwd()}:${process.pid}`).digest('hex').slice(0, 12)}`
}

export function resolveFunnelExecutable({ profileDir, command } = {}) {
  if (typeof command === 'string' && command.trim().length > 0) return command
  const target = `${process.platform}-${process.arch}`
  if (!PLATFORM_TARGETS.has(target)) return undefined
  const packageName = `dsh-mobile-funnel-${target}`
  const basePaths = []
  if (typeof profileDir === 'string' && profileDir.length > 0) basePaths.push(join(profileDir, 'package.json'))
  basePaths.push(import.meta.url)
  for (const base of basePaths) {
    try {
      const require = createRequire(base)
      const manifest = require.resolve(`${packageName}/package.json`)
      return join(dirname(manifest), `${packageName}${process.platform === 'win32' ? '.exe' : ''}`)
    } catch {}
  }
  return undefined
}

export function createTailscaleFunnel(options = {}) {
  let enabled = options.enabled === true
  const locked = options.locked === true
  const onEnabledChange = typeof options.onEnabledChange === 'function' ? options.onEnabledChange : null
  const workerToken = typeof options.workerToken === 'string' ? options.workerToken : ''
  const logger = options.logger ?? console
  const spawnProcess = typeof options.spawnProcess === 'function' ? options.spawnProcess : defaultSpawn
  const profileDir = options.profileDir
  const hostname = typeof options.hostname === 'string' && options.hostname.length > 0
    ? options.hostname
    : defaultHostname(profileDir)
  const stateDirectory = typeof options.stateDir === 'string' && options.stateDir.length > 0
    ? resolve(options.stateDir)
    : (typeof profileDir === 'string' && profileDir.length > 0 ? join(profileDir, 'cluster', 'funnel') : undefined)
  const command = typeof options.command === 'string' && options.command.length > 0 ? options.command : undefined
  let handler = typeof options.handler === 'function' ? options.handler : null
  let child = null
  let server = null
  let target = null
  let origin = null
  let loginUrl = null
  let setupUrl = null
  let state = enabled ? 'starting' : 'disabled'
  let reason = enabled ? 'starting' : 'disabled'
  let error = null
  let installed = null
  let checkedAt = null
  let started = false
  let generation = 0
  let lineBuffer = ''
  let processing = Promise.resolve()
  let stopping = false

  function status() {
    const address = server?.address()
    return {
      mode: 'funnel',
      enabled,
      locked,
      state,
      reason,
      installed,
      running: child !== null,
      backendState: null,
      ipv4: null,
      dnsName: origin === null ? hostname : new URL(origin).hostname,
      loginUrl,
      setupUrl,
      ingress: {
        listening: state === 'listening' && origin !== null,
        address: target === null ? null : '127.0.0.1',
        port: address && typeof address === 'object' ? address.port : null,
        schedulerUrl: state === 'listening' && origin !== null ? origin : null,
      },
      error,
      checkedAt,
    }
  }

  function mark(nextState, nextReason, nextError = null) {
    state = nextState
    reason = nextReason
    error = nextError
    checkedAt = Date.now()
  }

  async function startServer() {
    if (server !== null) return
    if (typeof handler !== 'function') throw new Error('funnel ingress handler is not configured')
    const next = createServer((req, res) => {
      try {
        const pending = handler(req, res)
        if (pending && typeof pending.catch === 'function') {
          pending.catch(nextError => {
            logger.warn?.('dsh-cluster-funnel: request handler failed', nextError)
            if (!res.headersSent) {
              res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' })
              res.end(JSON.stringify({ error: 'internal-error', message: 'cluster ingress handler failed' }))
            } else {
              try { res.destroy() } catch {}
            }
          })
        }
      } catch (nextError) {
        logger.warn?.('dsh-cluster-funnel: request handler failed', nextError)
        if (!res.headersSent) {
          res.writeHead(500, { 'content-type': 'application/json; charset=utf-8' })
          res.end(JSON.stringify({ error: 'internal-error', message: 'cluster ingress handler failed' }))
        } else {
          try { res.destroy() } catch {}
        }
      }
    })
    await new Promise((resolveListen, reject) => {
      const onError = nextError => {
        next.off('listening', onListening)
        reject(nextError)
      }
      const onListening = () => {
        next.off('error', onError)
        resolveListen()
      }
      next.once('error', onError)
      next.once('listening', onListening)
      next.listen(0, '127.0.0.1')
    })
    next.on('error', nextError => {
      logger.warn?.('dsh-cluster-funnel: local ingress server error', nextError)
    })
    const address = next.address()
    if (!address || typeof address === 'string') {
      await closeHttpServer(next)
      throw new Error('funnel ingress could not determine its local address')
    }
    server = next
    target = `http://127.0.0.1:${address.port}`
  }

  async function closeServer() {
    const current = server
    server = null
    target = null
    if (current !== null) await closeHttpServer(current)
  }

  function sendServe() {
    if (child === null || target === null || typeof child.stdin?.write !== 'function') return
    child.stdin.write(`${JSON.stringify({ version: 1, type: 'serve', target })}\n`, nextError => {
      if (nextError) {
        logger.warn?.('dsh-cluster-funnel: could not send serve target', nextError)
        mark('error', 'control-channel-failed', 'could not send the local serve target to the Funnel sidecar')
      }
    })
  }

  async function handleRecord(record, recordGeneration) {
    if (recordGeneration !== generation) return
    if (typeof record.type !== 'string') return
    if (record.type === 'login') {
      const url = parseLoginUrl(record.url)
      if (url === null) return
      loginUrl = url
      setupUrl = null
      mark('starting', 'needs-login')
      return
    }
    if (record.type === 'ready') {
      const nextOrigin = parseOrigin(record.origin)
      if (nextOrigin === null) return
      origin = nextOrigin
      loginUrl = null
      setupUrl = null
      mark('starting', 'serving')
      try {
        await startServer()
        sendServe()
      } catch (nextError) {
        logger.warn?.('dsh-cluster-funnel: could not start local ingress server', nextError)
        mark('error', 'local-server-error', nextError instanceof Error ? nextError.message : String(nextError))
      }
      return
    }
    if (record.type === 'serving') {
      const nextOrigin = parseOrigin(record.origin)
      if (nextOrigin === null) return
      origin = nextOrigin
      loginUrl = null
      setupUrl = null
      mark('listening', 'listening')
      return
    }
    if (record.type === 'error') {
      const code = typeof record.code === 'string' && record.code.length > 0 ? record.code : 'sidecar-error'
      const setup = parseSetupUrl(record.url)
      loginUrl = null
      if (setup !== null) {
        setupUrl = setup
        mark('starting', 'funnel-setup', code)
      } else {
        setupUrl = null
        mark('error', 'sidecar-error', code)
      }
    }
  }

  function handleLine(line, recordGeneration) {
    let record
    try {
      record = JSON.parse(line)
    } catch {
      return
    }
    if (!isRecord(record) || record.version !== 1) return
    processing = processing.then(() => handleRecord(record, recordGeneration)).catch(nextError => {
      logger.warn?.('dsh-cluster-funnel: sidecar event failed', nextError)
    })
  }

  function consumeStdout(chunk, recordGeneration) {
    if (recordGeneration !== generation) return
    lineBuffer += chunk
    while (true) {
      const newline = lineBuffer.indexOf('\n')
      if (newline === -1) break
      const line = lineBuffer.slice(0, newline).trim()
      lineBuffer = lineBuffer.slice(newline + 1)
      if (line.length > 0) handleLine(line, recordGeneration)
    }
    if (Buffer.byteLength(lineBuffer, 'utf8') > MAX_PROTOCOL_LINE_BYTES) {
      lineBuffer = ''
      mark('error', 'sidecar-error', 'sidecar protocol line is too large')
    }
  }

  function attachChild(next, recordGeneration) {
    child = next
    stopping = false
    lineBuffer = ''
    if (next.stdout) {
      next.stdout.setEncoding('utf8')
      next.stdout.on('data', chunk => consumeStdout(String(chunk), recordGeneration))
    }
    next.stderr?.resume?.()
    next.stdout?.on?.('error', nextError => {
      logger.warn?.('dsh-cluster-funnel: sidecar stdout error', nextError)
    })
    next.stdin?.on?.('error', nextError => {
      if (recordGeneration === generation) {
        logger.warn?.('dsh-cluster-funnel: sidecar stdin error', nextError)
      }
    })
    next.once('error', nextError => {
      if (recordGeneration !== generation) return
      logger.warn?.('dsh-cluster-funnel: sidecar process error', nextError)
      child = null
      void closeServer()
      mark('error', 'sidecar-error', nextError instanceof Error ? nextError.message : String(nextError))
    })
    next.once('close', code => {
      if (recordGeneration !== generation) return
      child = null
      void closeServer()
      if (stopping) return
      if (reason === 'funnel-setup') {
        mark('error', 'funnel-setup', error)
        return
      }
      mark('error', 'sidecar-exited', `Funnel sidecar exited with code ${code}`)
    })
  }

  async function spawnSidecar() {
    if (!started || !enabled || child !== null) return status()
    if (typeof handler !== 'function') {
      mark('error', 'handler-missing', 'funnel ingress handler is not configured')
      return status()
    }
    let executable
    try {
      executable = options.executable ?? resolveFunnelExecutable({ profileDir, command })
    } catch (nextError) {
      mark('error', 'component-error', nextError instanceof Error ? nextError.message : String(nextError))
      return status()
    }
    if (typeof executable !== 'string' || executable.length === 0) {
      installed = false
      mark('unavailable', 'component-missing', 'the Tailscale Funnel sidecar package is not installed')
      return status()
    }
    installed = true
    try {
      if (typeof stateDirectory !== 'string' || stateDirectory.length === 0) {
        mark('error', 'state-directory-missing', 'the Funnel state directory is not configured')
        return status()
      }
      mkdirSync(stateDirectory, { recursive: true, mode: 0o700 })
      await startServer()
    } catch (nextError) {
      await closeServer()
      mark('error', 'local-server-error', nextError instanceof Error ? nextError.message : String(nextError))
      return status()
    }
    const recordGeneration = ++generation
    mark('starting', 'starting')
    loginUrl = null
    setupUrl = null
    origin = null
    try {
      const next = spawnProcess(executable, ['--state-dir', stateDirectory, '--hostname', hostname], {
        env: provisioningEnvironment(),
        shell: false,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      })
      attachChild(next, recordGeneration)
    } catch (nextError) {
      await closeServer()
      mark('error', 'sidecar-error', nextError instanceof Error ? nextError.message : String(nextError))
    }
    return status()
  }

  async function stopSidecar() {
    generation += 1
    stopping = true
    const current = child
    child = null
    loginUrl = null
    setupUrl = null
    origin = null
    lineBuffer = ''
    if (current !== null) {
      try { current.kill('SIGTERM') } catch {}
    }
    await closeServer()
  }

  async function start() {
    started = true
    if (!enabled) {
      mark('disabled', 'disabled')
      return status()
    }
    return spawnSidecar()
  }

  async function refresh() {
    if (!started || !enabled) return status()
    if (child === null) return spawnSidecar()
    return status()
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
      await stopSidecar()
      mark('disabled', 'disabled')
      return status()
    }
    if (!started) {
      mark('starting', 'starting')
      return status()
    }
    return spawnSidecar()
  }

  async function stop() {
    started = false
    await stopSidecar()
    mark('disabled', 'disabled')
    return status()
  }

  function invite() {
    const current = status()
    if (current.state !== 'listening' || current.ingress.schedulerUrl === null) {
      throw new ProtocolError(409, 'tailscale-not-ready', current.error ?? 'Tailscale Funnel is not ready')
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
