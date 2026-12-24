/** Self-contained Tailscale Serve sidecar for a worker without host Tailscale. */
import { spawn as defaultSpawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join, resolve } from 'node:path'

const MAX_PROTOCOL_LINE_BYTES = 16 * 1024
const BLOCKED_ENV = ['TS_AUTHKEY', 'TAILSCALE_AUTHKEY', 'TS_OAUTH_CLIENT_SECRET']
const PLATFORM_TARGETS = new Set(['linux-x64', 'linux-arm64', 'darwin-x64', 'darwin-arm64', 'win32-x64'])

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
  const seed = typeof profileDir === 'string' && profileDir.length > 0
    ? resolve(profileDir)
    : `${process.cwd()}:${process.pid}`
  return `dsh-worker-${createHash('sha256').update(seed).digest('hex').slice(0, 12)}`
}

export function resolveServeExecutable({ command } = {}) {
  if (typeof command === 'string' && command.trim().length > 0) return command
  const target = `${process.platform}-${process.arch}`
  if (!PLATFORM_TARGETS.has(target)) return undefined
  const fileName = `dsh-cluster-serve-${target}${process.platform === 'win32' ? '.exe' : ''}`
  const candidate = fileURLToPath(new URL(`../bin/${fileName}`, import.meta.url))
  return existsSync(candidate) ? candidate : undefined
}

export function createTailscaleServe(options = {}) {
  const logger = options.logger ?? console
  const spawnProcess = typeof options.spawn === 'function' ? options.spawn : defaultSpawn
  const profileDir = options.profileDir
  const hostname = typeof options.hostname === 'string' && options.hostname.length > 0
    ? options.hostname
    : defaultHostname(profileDir)
  const stateDirectory = typeof options.stateDir === 'string' && options.stateDir.length > 0
    ? resolve(options.stateDir)
    : (typeof profileDir === 'string' && profileDir.length > 0 ? join(profileDir, 'cluster', 'serve') : undefined)
  const command = typeof options.command === 'string' ? options.command : undefined

  let child = null
  let state = 'disabled'
  let origin = null
  let loginUrl = null
  let error = null
  let target = null
  let generation = 0
  let lineBuffer = ''
  let processing = Promise.resolve()
  let stopping = false

  function status() {
    return {
      mode: 'sidecar',
      state,
      origin,
      loginUrl,
      error,
      running: child !== null,
      hostname,
      stateDir: stateDirectory ?? null,
    }
  }

  function mark(nextState, nextError = null) {
    state = nextState
    error = nextError
  }

  function sendServe() {
    if (child === null || target === null || typeof child.stdin?.write !== 'function') return
    child.stdin.write(`${JSON.stringify({ version: 1, type: 'serve', target })}\n`, nextError => {
      if (nextError) {
        logger.warn?.('dsh-cluster-serve: could not send the DSH page target', nextError)
        mark('error', 'could not send the local serve target to the Serve sidecar')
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
      mark('needs-login')
      return
    }
    if (record.type === 'ready') {
      const nextOrigin = parseOrigin(record.origin)
      if (nextOrigin === null) return
      origin = nextOrigin
      loginUrl = null
      mark('starting')
      sendServe()
      return
    }
    if (record.type === 'serving') {
      const nextOrigin = parseOrigin(record.origin)
      if (nextOrigin === null) return
      origin = nextOrigin
      loginUrl = null
      mark('listening')
      return
    }
    if (record.type === 'error') {
      loginUrl = null
      origin = null
      mark('error', typeof record.code === 'string' && record.code.length > 0 ? record.code : 'sidecar-error')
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
      logger.warn?.('dsh-cluster-serve: sidecar event failed', nextError)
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
      mark('error', 'sidecar protocol line is too large')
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
      logger.warn?.('dsh-cluster-serve: sidecar stdout error', nextError)
    })
    next.stdin?.on?.('error', nextError => {
      if (recordGeneration === generation) logger.warn?.('dsh-cluster-serve: sidecar stdin error', nextError)
    })
    next.once('error', nextError => {
      if (recordGeneration !== generation) return
      logger.warn?.('dsh-cluster-serve: sidecar process error', nextError)
      child = null
      origin = null
      loginUrl = null
      mark('error', nextError instanceof Error ? nextError.message : String(nextError))
    })
    next.once('close', code => {
      if (recordGeneration !== generation) return
      child = null
      origin = null
      loginUrl = null
      if (stopping) return
      mark('error', `Serve sidecar exited with code ${code}`)
    })
  }

  async function start(nextTarget) {
    if (typeof nextTarget !== 'string' || nextTarget.length === 0) {
      throw new TypeError('tailscale-serve requires a loopback target origin')
    }
    target = nextTarget
    if (child !== null) return status()
    let executable
    try {
      executable = resolveServeExecutable({ command })
    } catch (nextError) {
      mark('error', nextError instanceof Error ? nextError.message : String(nextError))
      return status()
    }
    if (typeof executable !== 'string' || executable.length === 0) {
      mark('error', 'the Serve sidecar binary is not installed for this platform')
      return status()
    }
    if (typeof stateDirectory !== 'string' || stateDirectory.length === 0) {
      mark('error', 'the Serve state directory is not configured')
      return status()
    }
    try {
      mkdirSync(stateDirectory, { recursive: true, mode: 0o700 })
    } catch (nextError) {
      mark('error', nextError instanceof Error ? nextError.message : String(nextError))
      return status()
    }
    const recordGeneration = ++generation
    mark('starting')
    origin = null
    loginUrl = null
    try {
      const next = spawnProcess(executable, ['--state-dir', stateDirectory, '--hostname', hostname], {
        env: provisioningEnvironment(),
        shell: false,
        stdio: ['pipe', 'pipe', 'pipe'],
        windowsHide: true,
      })
      attachChild(next, recordGeneration)
    } catch (nextError) {
      mark('error', nextError instanceof Error ? nextError.message : String(nextError))
    }
    return status()
  }

  async function stop() {
    generation += 1
    stopping = true
    const current = child
    child = null
    origin = null
    loginUrl = null
    lineBuffer = ''
    if (current !== null) {
      try { current.kill('SIGTERM') } catch {}
    }
    mark('disabled')
    return status()
  }

  async function refresh() {
    if (child === null && target !== null) return start(target)
    return status()
  }

  return { status, start, stop, refresh }
}
