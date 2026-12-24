/** Optional worker-side access to the full DSH page (host Tailscale Serve or a configured URL). */
import { execFile as execFileCallback, spawn as defaultSpawn } from 'node:child_process'
import { promisify } from 'node:util'
import { createTailscaleServe } from '../scheduler/tailscale-serve.js'

const execFile = promisify(execFileCallback)
const PAGE_MODES = new Set(['off', 'url', 'host-serve', 'sidecar'])

function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

function validatePageUrl(value) {
  if (typeof value !== 'string' || value.length === 0 || value.length > 2_048) {
    throw new TypeError('pageAccess.url must be a non-empty URL of at most 2048 characters')
  }
  let parsed
  try {
    parsed = new URL(value)
  } catch {
    throw new TypeError('pageAccess.url must be a valid URL')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new TypeError('pageAccess.url must use http or https')
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new TypeError('pageAccess.url must not contain credentials')
  }
  return parsed.toString()
}

export function pageUrlFromTailscaleStatus(output) {
  let parsed
  try {
    parsed = JSON.parse(output)
  } catch {
    throw new Error('tailscale status did not return JSON')
  }
  const dnsName = parsed?.Self?.DNSName
  if (typeof dnsName !== 'string' || dnsName.length === 0) {
    throw new Error('this worker host is not logged in to Tailscale (Self.DNSName is missing)')
  }
  const hostname = dnsName.endsWith('.') ? dnsName.slice(0, -1) : dnsName
  if (hostname.length === 0 || /[^A-Za-z0-9.-]/.test(hostname)) {
    throw new Error('Tailscale returned an invalid DNS name')
  }
  return validatePageUrl(`https://${hostname}`)
}

/**
 * Build the optional worker page endpoint.
 *
 * `host-serve` runs the host's `tailscale serve` in the foreground, tied to the
 * plugin lifetime, and reports `https://<host tailscale dns name>`. It does not
 * create a tsnet sidecar, so the worker host must already have Tailscale.
 * `url` reports an already configured page URL (for example a manually managed
 * reverse proxy or a host Serve configuration).
 */
export function createWorkerPageAccess(options = {}) {
  const { ctx, config, logger = console } = options
  const raw = config === undefined ? {} : config
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new TypeError('pageAccess must be an object')
  }
  const mode = raw.mode ?? 'off'
  if (!PAGE_MODES.has(mode)) {
    throw new TypeError('pageAccess.mode must be one of off, url, host-serve, sidecar')
  }
  const command = raw.command === undefined ? (mode === 'host-serve' ? 'tailscale' : undefined) : raw.command
  if (command !== undefined && (typeof command !== 'string' || command.trim().length === 0)) {
    throw new TypeError('pageAccess.command must be a non-empty command name')
  }
  let configuredUrl
  if (mode === 'url') configuredUrl = validatePageUrl(raw.url)

  const spawnProcess = typeof options.spawn === 'function' ? options.spawn : defaultSpawn
  const runCommand = typeof options.run === 'function'
    ? options.run
    : (binary, args) => execFile(binary, args, { timeout: 10_000, windowsHide: true })
  let child = null
  let url = mode === 'url' ? configuredUrl : null
  let error = null
  let disposed = false
  let starting = null
  const makeServe = typeof options.createServe === 'function' ? options.createServe : createTailscaleServe
  const serve = mode === 'sidecar'
    ? makeServe({
      profileDir: options.profileDir,
      stateDir: raw.stateDir,
      hostname: raw.hostname,
      command,
      logger,
    })
    : null

  function fail(caught) {
    error = messageOf(caught)
    logger.warn?.('dsh-cluster-worker: worker page access failed', caught)
  }

  async function startHostServe() {
    if (disposed) return
    if (mode !== 'host-serve' && mode !== 'sidecar') return
    try {
      const webServer = ctx?.get?.('webServer')
      const origin = typeof webServer?.getOrigin === 'function' ? webServer.getOrigin() : undefined
      if (typeof origin !== 'string' || origin.length === 0) throw new Error('DSH web origin is unavailable')
      if (mode === 'sidecar') {
        await serve?.start(origin)
        return
      }
      const status = await runCommand(command, ['status', '--json'])
      const statusOutput = typeof status === 'string' ? status : status?.stdout
      url = pageUrlFromTailscaleStatus(statusOutput)
      const stderr = []
      const running = spawnProcess(command, ['serve', origin], {
        stdio: ['ignore', 'ignore', 'pipe'],
        windowsHide: true,
      })
      child = running
      running.stderr?.on?.('data', chunk => {
        if (stderr.length < 8_192) stderr.push(String(chunk))
      })
      running.on?.('error', caught => {
        if (disposed) return
        fail(caught)
        url = null
      })
      running.on?.('exit', (code, signal) => {
        if (disposed || child !== running) return
        child = null
        url = null
        if (code !== 0) {
          const detail = stderr.join('').trim()
          error = detail.length > 0
            ? detail.slice(0, 500)
            : `tailscale serve exited (${code ?? signal ?? 'unknown'})`
          logger.warn?.('dsh-cluster-worker: tailscale serve stopped', error)
        }
      })
      error = null
    } catch (caught) {
      fail(caught)
      url = null
    }
  }

  return {
    start() {
      if (mode === 'off' || starting !== null) return starting
      starting = startHostServe()
      return starting
    },
    stop() {
      disposed = true
      const running = child
      child = null
      if (running !== null) {
        try { running.kill() } catch {}
      }
      if (serve !== null) void serve.stop()
      url = null
    },
    snapshot() {
      if (serve !== null) {
        const current = serve.status()
        return {
          mode,
          url: current.origin,
          error: current.error ?? error,
          loginUrl: current.loginUrl,
          state: error === null ? current.state : 'error',
        }
      }
      return {
        mode,
        url,
        error,
        loginUrl: null,
        state: mode === 'url' ? 'listening' : (error === null ? mode : 'error'),
      }
    },
  }
}
