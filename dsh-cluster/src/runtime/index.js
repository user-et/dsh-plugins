/** cluster-panel host: browser client plus an optional remote-panel proxy. */
import { createPanelProxyHandler } from './panel/panel-proxy.js'
import { createWorkerSettingsHandler } from './panel/worker-settings.js'
import { hasWorkerJoin } from './worker/worker-join-file.js'

export const inject = []

export function apply(ctx, config = {}) {
  const logger = ctx.logger ?? console
  const profileContext = ctx.get?.('profileContext')
  const profileDir = profileContext?.dir
  if (typeof ctx.inject === 'function') {
    ctx.inject(['webServer', 'configEditor'], webCtx => {
      const configEditor = webCtx.get?.('configEditor') ?? webCtx.configEditor
      if (configEditor === undefined) return
      const connection = webCtx.get?.('connection')
      const { handler } = createWorkerSettingsHandler({
        configEditor,
        profileContext,
        connection,
        logger,
      })
      webCtx.effect(() => {
        const disposeRoute = webCtx.webServer.register({
          kind: 'prefix',
          path: '/cluster-worker-config',
          auth: 'required',
          handler: (req, res, peer) => handler(req, res, peer),
        })
        return () => disposeRoute?.()
      }, 'dsh-cluster-panel: worker settings')
    })
  }
  if (profileDir !== undefined && hasWorkerJoin(profileDir)) {
    logger.info?.('dsh-cluster-panel: worker join mode; local panel host route is disabled')
    return
  }
  if (typeof config.schedulerUrl !== 'string' || config.schedulerUrl.length === 0) return
  if (typeof config.panelToken !== 'string' || config.panelToken.length === 0) {
    logger.warn?.('dsh-cluster-panel: schedulerUrl is configured without panelToken; remote panel proxy is not started')
    return
  }
  if (typeof ctx.inject !== 'function') {
    logger.warn?.('dsh-cluster-panel: this profile cannot inject webServer; remote panel proxy is unavailable')
    return
  }
  ctx.inject(['webServer'], webCtx => {
    const connection = webCtx.get?.('connection')
    if (connection === undefined) {
      logger.warn?.('dsh-cluster-panel: connection service is unavailable; remote panel proxy is not started')
      return
    }
    const proxy = createPanelProxyHandler({
      schedulerUrl: config.schedulerUrl,
      panelToken: config.panelToken,
      connection,
      logger,
    })
    webCtx.effect(() => {
      const disposeRoute = webCtx.webServer.register({
        kind: 'prefix',
        path: '/cluster',
          auth: 'required',
          handler: (req, res, peer) => proxy.handler(req, res, peer),
      })
      return async () => {
        proxy.close()
        await disposeRoute?.()
      }
    }, 'dsh-cluster-panel: remote proxy')
  })
}
