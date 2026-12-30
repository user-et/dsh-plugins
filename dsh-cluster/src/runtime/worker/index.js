/** cluster-worker: outbound registration, heartbeat, task execution via DSH's Agent loop. */
import { readFileSync } from 'node:fs'
import { cpus, hostname, totalmem } from 'node:os'
import { ClusterWorker } from './worker-runtime.js'
import { DshTaskExecutor } from './dsh-executor.js'
import { normalizeCapabilities, ProtocolError } from '../common/protocol.js'
import { resolveWorkerConnection } from './worker-config.js'
import { registerWorkerOnboarding } from './worker-onboarding.js'
import { registerWorkerJoinCommands } from './worker-join-commands.js'
import { collectSessionHistory, collectWorkerInventory } from './worker-inventory.js'
import { createWorkerPageAccess } from './worker-page.js'
import { WorkerPageTunnel } from './worker-page-tunnel.js'
import { getPageToken, subscribePageToken } from '../panel/page-token-store.js'
import { apply as capturePageToken, refreshPageToken } from '../panel/page-token.js'
import { resolveNodeId } from './node-identity.js'

const packageVersion = JSON.parse(
  readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'),
).version

export const inject = ['agents', 'webServer', 'sessionQuery', 'workspaceRegistry', 'agentPresets', 'agentDefaultModel', 'sessionPersistence', 'tools']

function localSchedulerOrigin(ctx) {
  try {
    const webServer = ctx.get?.('webServer')
    if (typeof webServer?.getOrigin === 'function') return webServer.getOrigin()
  } catch {}
  try {
    const webApp = ctx.get?.('webApp')
    if (typeof webApp?.getAdvertisedUrl === 'function') return webApp.getAdvertisedUrl()
  } catch {}
  return undefined
}

function detectCapabilities(ctx, config, roots) {
  const raw = config.capabilities && typeof config.capabilities === 'object' && !Array.isArray(config.capabilities)
    ? config.capabilities
    : {}
  const selection = ctx.get?.('agentDefaultModel')?.currentSelection?.()
  const autoModels = selection?.provider && selection?.model
    ? [`${selection.provider}/${selection.model}`]
    : []
  const toolService = ctx.get?.('tools')
  const autoTools = typeof toolService?.definitions === 'function'
    ? [...new Set(toolService.definitions().map(definition => definition.name).filter(Boolean))]
    : []
  const autoHardware = {
    hostname: hostname(),
    platform: process.platform,
    arch: process.arch,
    cpus: cpus().length,
    memory_bytes: totalmem(),
  }
  return normalizeCapabilities({
    ...raw,
    models: raw.models ?? autoModels,
    tools: raw.tools ?? autoTools,
    tags: raw.tags ?? [],
    roots,
    hardware: raw.hardware ?? autoHardware,
  })
}

export function apply(ctx, config = {}) {
  const logger = ctx.logger ?? console
  const profileDir = ctx.get?.('profileContext')?.dir
  capturePageToken(ctx)
  let pageProxyStateChanged = null
  let reportWorker = null
  ctx.effect(() => subscribePageToken(() => pageProxyStateChanged?.()), 'dsh-cluster-worker: page token changes')
  registerWorkerOnboarding(ctx, {
    profileDir,
    isLocalControl: () => ctx.get?.('clusterMeta') !== undefined,
    refreshPageToken: () => refreshPageToken(ctx),
    reportWorker: async () => {
      if (reportWorker === null) {
        throw new ProtocolError(503, 'worker-unavailable', 'worker runtime is not running yet')
      }
      try {
        return await reportWorker()
      } catch (error) {
        if (error instanceof ProtocolError) throw error
        throw new ProtocolError(500, 'report-failed', error instanceof Error ? error.message : 'worker report failed')
      }
    },
    workerJoinConfigured: config.join !== undefined
      || (typeof config.schedulerUrl === 'string' && config.schedulerUrl.length > 0),
    logger,
  })
  registerWorkerJoinCommands(ctx, {
    profileDir,
    isLocalControl: () => ctx.get?.('clusterMeta') !== undefined,
  })
  let connection
  if (config.join !== undefined) {
    connection = resolveWorkerConnection(config)
  } else {
    try {
      connection = resolveWorkerConnection(config, {}, profileDir)
    } catch (error) {
      logger.warn?.('dsh-cluster-worker: ignoring invalid worker join file', error)
      connection = resolveWorkerConnection(config)
    }
  }
  const explicitToken = connection.token

  const start = (startCtx, token) => {
    if (typeof token !== 'string' || token.length === 0) {
      logger.warn?.('dsh-cluster-worker: no worker token is available; worker is not started')
      return
    }
    const schedulerUrl = connection.schedulerUrl ?? localSchedulerOrigin(startCtx)
    if (schedulerUrl === undefined) {
      logger.warn?.('dsh-cluster-worker: schedulerUrl is not configured and no local web origin is available')
      return
    }
    if (config.provider !== undefined && config.model === undefined) {
      throw new Error('dsh-cluster-worker: config.provider requires config.model')
    }
    if (config.model !== undefined && config.provider === undefined) {
      throw new Error('dsh-cluster-worker: config.model requires config.provider')
    }
    const profile = startCtx.get?.('profileContext')
    const profileName = profile?.name
    const nodeId = resolveNodeId({
      explicit: typeof config.nodeId === 'string' && config.nodeId.length > 0 ? config.nodeId : undefined,
      profileDir,
      profileName,
    })
    const pageOrigin = startCtx.get?.('webServer')?.getOrigin?.()
    const pageTunnel = typeof pageOrigin === 'string' && pageOrigin.length > 0
      ? new WorkerPageTunnel({
        schedulerUrl,
        token,
        nodeId,
        origin: pageOrigin,
        transport: config.pageTransport === 'websocket' ? 'websocket' : 'http',
        logger,
      })
      : null
    const executor = new DshTaskExecutor({
      ctx: startCtx,
      logger,
      allowedRoots: config.allowedRoots ?? [profile?.cwd ?? process.cwd()],
      approvalPolicy: config.approvalPolicy ?? 'ask',
      ...(config.agentPreset === undefined ? {} : { agentPreset: config.agentPreset }),
      ...(config.provider === undefined ? {} : { defaultProvider: config.provider, defaultModel: config.model }),
    })
    const pageAccess = createWorkerPageAccess({
      ctx: startCtx,
      config: config.pageAccess,
      profileDir,
      logger,
    })
    startCtx.effect(() => {
      void pageAccess.start()
      return () => pageAccess.stop()
    }, 'dsh-cluster-worker: page access')
    const worker = new ClusterWorker({
      schedulerUrl,
      token,
      nodeId,
      version: packageVersion,
      capabilities: detectCapabilities(startCtx, config, executor.allowedRoots),
      executor,
      logger,
      inventoryProvider: async () => {
        const inventory = await collectWorkerInventory(startCtx, { logger, allowedRoots: executor.allowedRoots })
        const page = pageAccess.snapshot()
        const pageToken = getPageToken()
        return {
          ...inventory,
          ...(typeof pageToken === 'string' && pageToken.length > 0
            ? { page_proxy_token: pageToken }
            : {}),
          page_proxy: pageTunnel?.connected === true,
          ...(page.url === null ? {} : { page_url: page.url }),
          ...(page.error === null ? {} : { page_error: page.error }),
          ...(page.loginUrl == null ? {} : { page_login_url: page.loginUrl }),
          page_mode: page.mode,
          ...(page.state == null ? {} : { page_state: page.state }),
        }
      },
      historyProvider: request => collectSessionHistory(startCtx, request.session_id, {
        logger,
        ...(request.full === true ? { historyMessages: 1_000, messageChars: 4_000 } : {}),
      }),
      ...(config.inventoryIntervalMs === undefined ? {} : { inventoryIntervalMs: config.inventoryIntervalMs }),
      ...(config.maxTasks === undefined ? {} : { maxTasks: config.maxTasks }),
      ...(config.heartbeatIntervalMs === undefined ? {} : { heartbeatIntervalMs: config.heartbeatIntervalMs }),
      ...(config.claimIntervalMs === undefined ? {} : { claimIntervalMs: config.claimIntervalMs }),
    })
    const reportOnce = () => worker.reportNow()
    reportWorker = reportOnce
    pageProxyStateChanged = () => {
      try { void worker.reportInventory() } catch {}
    }
    if (pageTunnel !== null) {
      pageTunnel.onConnected = pageProxyStateChanged
      pageTunnel.onDisconnected = pageProxyStateChanged
    }
    startCtx.effect(() => executor.attach(), 'dsh-cluster-worker: session observer')
    startCtx.effect(() => {
      worker.start()
      let waitTimer = null
      if (pageTunnel !== null) {
        waitTimer = setInterval(() => {
          if (!worker.registered) return
          clearInterval(waitTimer)
          waitTimer = null
          pageTunnel.start()
        }, 500)
        waitTimer.unref?.()
      }
      return () => {
        if (waitTimer !== null) clearInterval(waitTimer)
        if (reportWorker === reportOnce) reportWorker = null
        pageTunnel?.stop()
        worker.stop()
      }
    }, 'dsh-cluster-worker: runtime')
  }

  if (typeof explicitToken === 'string' && explicitToken.length > 0) {
    start(ctx, explicitToken)
    return
  }
  const localMeta = ctx.get?.('clusterMeta')
  if (localMeta !== undefined) {
    start(ctx, localMeta.workerToken)
    return
  }
  logger.warn?.('dsh-cluster-worker: token is not configured; waiting for local cluster-meta (or set config.token for a remote worker)')
  if (typeof ctx.inject === 'function') {
    ctx.inject(['clusterMeta'], child => {
      start(child, child.clusterMeta.workerToken)
    })
  }
}
