/** Leader-aware external HTTPS ingress; the deployment supplies the L7 gateway. */
export function createExternalIngress(options = {}) {
  const url = typeof options.url === 'string' && options.url.length > 0
    ? options.url.replace(/\/+$/, '')
    : null
  const logger = options.logger ?? console
  let handler = null
  let started = false
  const status = () => ({
    mode: 'external',
    enabled: true,
    locked: true,
    state: url === null ? 'error' : 'listening',
    reason: url === null ? 'external-url-missing' : 'listening',
    installed: null,
    running: false,
    backendState: null,
    ipv4: null,
    dnsName: url === null ? null : new URL(url).hostname,
    loginUrl: null,
    setupUrl: null,
    ingress: {
      listening: url !== null,
      address: null,
      port: null,
      schedulerUrl: url,
    },
    error: url === null ? 'external ingress URL is not configured' : null,
    checkedAt: Date.now(),
  })
  return {
    enabled: true,
    setHandler(nextHandler) {
      handler = typeof nextHandler === 'function' ? nextHandler : null
      void handler
    },
    status,
    async refresh() {
      return status()
    },
    async setEnabled() {
      return status()
    },
    async start() {
      started = true
      if (url === null) logger.warn?.('dsh-cluster: external ingress is enabled without a URL')
    },
    async stop() {
      started = false
    },
    get started() { return started },
  }
}

export function resolveIngressConfig(config = {}) {
  const raw = config?.ingress
  if (raw === undefined || raw === null) return undefined
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    throw new TypeError('ingress must be an object')
  }
  if (raw.mode === 'tailscale') return undefined
  if (raw.mode !== 'external') {
    throw new TypeError('ingress.mode must be tailscale or external')
  }
  const rawUrl = raw.publicUrl
  if (typeof rawUrl !== 'string' || rawUrl.length === 0) {
    throw new TypeError('ingress.publicUrl is required when ingress.mode is external')
  }
  let parsed
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new TypeError('ingress.publicUrl must be a valid URL')
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new TypeError('ingress.publicUrl must use http or https')
  }
  if (parsed.username !== '' || parsed.password !== '') {
    throw new TypeError('ingress.publicUrl must not contain credentials')
  }
  return { mode: 'external', url: parsed.href.replace(/\/+$/, '') }
}
