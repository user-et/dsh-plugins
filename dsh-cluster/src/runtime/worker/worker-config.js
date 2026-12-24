/** Resolve worker connection settings from explicit config, a join code, or local services. */
import { parseJoinCode } from '../scheduler/tailscale.js'
import { readWorkerJoin } from './worker-join-file.js'

export function resolveWorkerConnection(config = {}, local = {}, profileDir) {
  const join = config.join !== undefined
    ? parseJoinCode(config.join)
    : (typeof profileDir === 'string' ? readWorkerJoin(profileDir) : undefined)
  const token = config.token ?? config.workerToken ?? join?.token ?? local.token ?? ''
  const explicitSchedulerUrl = typeof config.schedulerUrl === 'string' && config.schedulerUrl.length > 0
    ? config.schedulerUrl
    : undefined
  return {
    token,
    schedulerUrl: explicitSchedulerUrl ?? join?.schedulerUrl ?? local.origin,
  }
}
