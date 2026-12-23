/** cluster-meta: SQLite metadata, snapshots, events, and artifact content storage. */
import { join } from 'node:path'
import { MetaStore } from './cluster/meta-store.js'
import { hasWorkerJoin } from './cluster/worker-join-file.js'

export const inject = []

export function apply(ctx, config = {}) {
  const profileDir = ctx.get?.('profileContext')?.dir
  if (profileDir !== undefined && hasWorkerJoin(profileDir)) {
    ctx.logger?.info?.('dsh-cluster-meta: worker join mode; local metadata store is disabled')
    return
  }
  const storageDir = typeof config.storageDir === 'string' && config.storageDir.length > 0
    ? config.storageDir
    : profileDir === undefined
      ? undefined
      : join(profileDir, 'cluster')
  if (storageDir === undefined) {
    throw new Error('cluster-meta requires config.storageDir outside a profile')
  }
  const meta = new MetaStore({
    storageDir,
    ...(config.leaseDurationMs === undefined ? {} : { leaseDurationMs: config.leaseDurationMs }),
    ...(config.heartbeatTimeoutMs === undefined ? {} : { heartbeatTimeoutMs: config.heartbeatTimeoutMs }),
    ...(config.maxEventPayloadBytes === undefined ? {} : { maxEventPayloadBytes: config.maxEventPayloadBytes }),
    ...(config.maxArtifactBytes === undefined ? {} : { maxArtifactBytes: config.maxArtifactBytes }),
    ...(config.maxSummaryLength === undefined ? {} : { maxSummaryLength: config.maxSummaryLength }),
    ...(config.workerToken === undefined ? {} : { workerToken: config.workerToken }),
    ...(config.panelToken === undefined ? {} : { panelToken: config.panelToken }),
  })
  ctx.provide('clusterMeta', meta)
  ctx.effect(() => () => { meta.close() }, 'dsh-cluster-meta: close store')
}
