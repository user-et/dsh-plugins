/** Tailscale detection and worker join-code helpers. */
import { execFile } from 'node:child_process'

export const JOIN_PREFIX = 'dshcluster1.'

function defaultRunCommand(command, args) {
  return new Promise(resolve => {
    execFile(command, args, {
      timeout: 5_000,
      maxBuffer: 1024 * 1024,
      windowsHide: true,
    }, (error, stdout, stderr) => {
      const errorCode = typeof error?.code === 'string' ? error.code : undefined
      const code = typeof error?.code === 'number' ? error.code : (error ? 1 : 0)
      resolve({
        code,
        stdout: String(stdout ?? ''),
        stderr: String(stderr ?? ''),
        errorCode,
        error,
      })
    })
  })
}

function truncateError(value) {
  const text = typeof value === 'string' ? value.trim() : ''
  return text.length > 1_000 ? `${text.slice(0, 1_000)}…` : text
}

function ipv4Of(value) {
  if (typeof value !== 'string') return null
  const address = value.split('/')[0]
  return /^(?:\d{1,3}\.){3}\d{1,3}$/.test(address) ? address : null
}

export function createTailscaleClient(options = {}) {
  const command = typeof options.command === 'string' && options.command.trim() !== ''
    ? options.command
    : 'tailscale'
  const runCommand = typeof options.runCommand === 'function' ? options.runCommand : defaultRunCommand
  return {
    command,
    async detect() {
      let result
      try {
        result = await runCommand(command, ['status', '--json'])
      } catch (error) {
        return {
          installed: true,
          running: false,
          ipv4: null,
          dnsName: null,
          backendState: null,
          reason: 'cli-error',
          error: truncateError(error instanceof Error ? error.message : String(error)) || 'tailscale status failed',
        }
      }
      if (result?.errorCode === 'ENOENT') {
        return {
          installed: false,
          running: false,
          ipv4: null,
          dnsName: null,
          backendState: null,
          reason: 'not-installed',
          error: 'tailscale command not found',
        }
      }
      let parsed
      try {
        parsed = JSON.parse(String(result?.stdout ?? ''))
      } catch {
        return {
          installed: true,
          running: false,
          ipv4: null,
          dnsName: null,
          backendState: null,
          reason: 'cli-error',
          error: truncateError(result?.stderr)
            || truncateError(result?.error?.message)
            || 'tailscale status returned invalid JSON',
        }
      }
      const self = parsed?.Self && typeof parsed.Self === 'object' ? parsed.Self : {}
      const addresses = Array.isArray(self.TailscaleIPs) ? self.TailscaleIPs : []
      const ipv4 = addresses.map(ipv4Of).find(Boolean) ?? null
      const dnsName = typeof self.DNSName === 'string' && self.DNSName.length > 0
        ? self.DNSName.replace(/\.$/, '')
        : null
      const backendState = typeof parsed?.BackendState === 'string' ? parsed.BackendState : null
      const running = backendState === 'Running'
      let reason = 'running'
      let error = null
      if (!running) {
        reason = backendState === 'NeedsLogin' ? 'needs-login' : 'not-running'
      } else if (ipv4 === null) {
        reason = 'no-ipv4'
        error = 'Tailscale is running but has no IPv4 address'
      }
      return { installed: true, running, ipv4, dnsName, backendState, reason, error }
    },
  }
}

function validateJoinPayload(value) {
  if (!value || typeof value !== 'object') throw new Error('invalid join payload')
  if (typeof value.schedulerUrl !== 'string' || value.schedulerUrl.length === 0) {
    throw new Error('invalid join scheduler URL')
  }
  const url = new URL(value.schedulerUrl)
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error('invalid join scheduler URL')
  }
  if (typeof value.token !== 'string' || value.token.length === 0) {
    throw new Error('invalid join token')
  }
  return { schedulerUrl: value.schedulerUrl, token: value.token }
}

export function encodeJoinCode(input) {
  let payload
  try {
    payload = validateJoinPayload(input)
  } catch {
    throw new TypeError('invalid cluster join code')
  }
  return `${JOIN_PREFIX}${Buffer.from(JSON.stringify({ v: 1, ...payload }), 'utf8').toString('base64url')}`
}

export function parseJoinCode(input) {
  try {
    if (input && typeof input === 'object') return validateJoinPayload(input)
    if (typeof input !== 'string') throw new Error('join code must be a string')
    const code = input.trim()
    if (!code.startsWith(JOIN_PREFIX)) throw new Error('missing join prefix')
    const decoded = JSON.parse(Buffer.from(code.slice(JOIN_PREFIX.length), 'base64url').toString('utf8'))
    if (!decoded || decoded.v !== 1) throw new Error('unsupported join version')
    return validateJoinPayload(decoded)
  } catch {
    throw new TypeError('invalid cluster join code')
  }
}
