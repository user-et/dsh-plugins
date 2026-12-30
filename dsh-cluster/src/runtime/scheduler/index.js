/** cluster-scheduler: discipline, dispatch decisions, leases, HTTP/SSE routes. */
import { ClusterScheduler } from './scheduler.js'
import { createClusterHttpHandler } from './http.js'
import { createTailscaleIngress, resolveTailscaleConfig, resolveTailscaleMode } from './tailscale-ingress.js'
import { createTailscaleFunnel } from './tailscale-funnel.js'
import { createExternalIngress, resolveIngressConfig } from './external-ingress.js'
import { PageProxy } from '../panel/page-proxy.js'
import { createPageSocketServer } from '../panel/page-socket.js'

export { ClusterScheduler } from './scheduler.js'

export const inject = ['webServer', 'clusterMeta']

function normalizePageOrigin(value, logger) {
  if (typeof value !== 'string' || value.length === 0) return undefined
  try {
    const url = new URL(value)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new TypeError('pageOrigin must use http or https')
    return url.origin
  } catch (error) {
    logger.warn?.('dsh-cluster-scheduler: ignoring invalid pageOrigin', error)
    return undefined
  }
}

export function apply(ctx, config = {}) {
  const logger = ctx.logger ?? console
  const meta = ctx.clusterMeta
  const scheduler = new ClusterScheduler({
    meta,
    ...(config.weights === undefined ? {} : { weights: config.weights }),
    ...(config.tickIntervalMs === undefined ? {} : { tickIntervalMs: config.tickIntervalMs }),
    onError(error) {
      logger.error?.('dsh-cluster-scheduler tick failed', error)
    },
  })
  const ingressConfig = resolveIngressConfig(config)
  const tailscaleConfig = resolveTailscaleConfig(config)
  const externalIngressUrl = ingressConfig?.mode === 'external'
    ? ingressConfig.url
    : tailscaleConfig.mode === 'external'
      ? tailscaleConfig.externalUrl
      : undefined
  const externalIngress = externalIngressUrl !== undefined
  const storedTailscale = typeof meta.getSetting === 'function' ? meta.getSetting('tailscale.enabled') : undefined
  const tailscaleMode = externalIngress ? { enabled: true, locked: true } : resolveTailscaleMode(config, storedTailscale)
  const profileDir = ctx.get?.('profileContext')?.dir
  const pageOrigin = normalizePageOrigin(config.pageOrigin, logger)
  const tailscale = externalIngress
    ? createExternalIngress({ url: externalIngressUrl, logger })
    : tailscaleConfig.mode === 'host'
    ? createTailscaleIngress({
      ...tailscaleConfig,
      enabled: tailscaleMode.enabled,
      locked: tailscaleMode.locked,
      onEnabledChange: async enabled => {
        if (typeof meta.setSetting === 'function') meta.setSetting('tailscale.enabled', enabled ? 'true' : 'false')
      },
      workerToken: meta.workerToken,
      logger,
    })
    : createTailscaleFunnel({
      enabled: tailscaleMode.enabled,
      locked: tailscaleMode.locked,
      onEnabledChange: async enabled => {
        if (typeof meta.setSetting === 'function') meta.setSetting('tailscale.enabled', enabled ? 'true' : 'false')
      },
      workerToken: meta.workerToken,
      logger,
      profileDir,
      ...(tailscaleConfig.funnel.command === undefined ? {} : { command: tailscaleConfig.funnel.command }),
      ...(tailscaleConfig.funnel.hostname === undefined ? {} : { hostname: tailscaleConfig.funnel.hostname }),
      ...(tailscaleConfig.funnel.stateDir === undefined ? {} : { stateDir: tailscaleConfig.funnel.stateDir }),
    })
  const pageProxy = new PageProxy({
    webServer: ctx.webServer,
    logger,
  })
  const pageSocket = createPageSocketServer({
    pageProxy,
    meta,
    workerToken: meta.workerToken,
    allowSharedWorkerToken: true,
    leaderEpoch: 0,
    logger,
  })
  const http = createClusterHttpHandler({
    meta,
    scheduler,
    workerToken: meta.workerToken,
    panelToken: meta.panelToken,
    connection: ctx.get?.('connection'),
    tailscale,
    pageProxy,
    logger,
    ...(pageOrigin === undefined ? {} : { pageOrigin }),
    ...(config.sseHeartbeatMs === undefined ? {} : { sseHeartbeatMs: config.sseHeartbeatMs }),
  })
  const workerHttp = tailscaleConfig.mode === 'host' || externalIngress
    ? null
    : createClusterHttpHandler({
      meta,
      scheduler,
      workerToken: meta.workerToken,
      panelToken: meta.panelToken,
      tailscale,
      pageProxy,
      logger,
      ...(pageOrigin === undefined ? {} : { pageOrigin }),
      panelRoutes: false,
      allowSharedWorkerToken: false,
      ...(config.sseHeartbeatMs === undefined ? {} : { sseHeartbeatMs: config.sseHeartbeatMs }),
    })
  tailscale.setHandler(workerHttp === null ? http.handler : workerHttp.handler)

  ctx.effect(() => {
    const disposeRoute = ctx.webServer.register({
      kind: 'prefix',
      path: '/cluster',
      // Bearer-token clients (workers and the remote panel proxy) authenticate
      // inside the handler; browser requests still use the WebServer session so
      // the handler receives an already-authenticated peer.
      auth: request => (
        typeof request?.headers?.authorization === 'string' && /^Bearer\s+\S/i.test(request.headers.authorization)
          ? 'anonymous'
          : 'required'
      ),
      handler: (req, res, peer) => http.handler(req, res, peer),
    })
    const disposePageRoute = ctx.webServer.register({
      kind: 'prefix',
      path: '/cluster-page',
      auth: 'required',
      handler: (req, res, peer) => pageProxy.handleRequest(req, res, peer),
    })
    const disposeLeaderHealth = ctx.webServer.register({
      kind: 'exact',
      path: '/cluster/leader/health',
      auth: 'anonymous',
      handler: (req, res) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          res.writeHead(405, { 'content-type': 'text/plain; charset=utf-8', 'cache-control': 'no-store' })
          res.end('method not allowed')
          return
        }
        res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
        res.end(req.method === 'HEAD' ? undefined : JSON.stringify({ leader: true, epoch: 0 }))
      },
    })
    const disposePageSocket = typeof ctx.webServer.registerUpgrade === 'function'
      ? ctx.webServer.registerUpgrade({
        path: '/cluster/workers/page-socket',
        auth: request => (
          typeof request?.headers?.authorization === 'string' && /^Bearer\s+\S/i.test(request.headers.authorization)
            ? 'anonymous'
            : 'required'
        ),
        handler: (req, socket, head, peer) => pageSocket.handleUpgrade(req, socket, head, peer),
      })
      : null
    scheduler.start()
    void tailscale.start().catch(error => logger.warn?.('dsh-cluster-scheduler tailscale start failed', error))
    return async () => {
      scheduler.stop()
      await tailscale.stop()
      pageProxy.close()
      http.close()
      workerHttp?.close()
      await disposeRoute?.()
      await disposePageRoute?.()
      await disposeLeaderHealth?.()
      await disposePageSocket?.()
      pageSocket.close()
    }
  }, 'dsh-cluster-scheduler: routes and sweeper')
}
