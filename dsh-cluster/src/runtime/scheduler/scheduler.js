/** Deterministic MVP scheduler: capability filter, load/queue/affinity score, and periodic sweep. */
import { clamp01, capabilityGaps, ProtocolError, workspaceInsideRoots } from '../common/protocol.js'

const DEFAULT_WEIGHTS = { load: 0.5, queue: 0.3, affinity: 0.2 }

function normalizeWeights(weights) {
  const input = weights ?? {}
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw new TypeError('scheduler weights must be an object')
  }
  const allowed = new Set(Object.keys(DEFAULT_WEIGHTS))
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) throw new TypeError(`unknown scheduler weight: ${key}`)
  }
  const result = {}
  for (const key of allowed) {
    const value = input[key] ?? DEFAULT_WEIGHTS[key]
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      throw new TypeError(`scheduler weight ${key} must be a non-negative finite number`)
    }
    result[key] = value
  }
  if (result.load + result.queue + result.affinity <= 0) {
    throw new TypeError('at least one scheduler weight must be positive')
  }
  return result
}

export class ClusterScheduler {
  constructor(options = {}) {
    if (!options.meta) throw new TypeError('ClusterScheduler requires a meta store')
    this.meta = options.meta
    this.clock = options.clock ?? (() => (
      typeof this.meta.clock === 'function' ? this.meta.clock() : Date.now()
    ))
    this.weights = normalizeWeights(options.weights)
    this.tickIntervalMs = options.tickIntervalMs ?? 1_000
    if (!Number.isInteger(this.tickIntervalMs) || this.tickIntervalMs < 50) {
      throw new TypeError('tickIntervalMs must be an integer of at least 50ms')
    }
    this.onError = options.onError ?? (() => {})
    this._timer = null
  }

  /**
   * Rank every node for one head-of-line task.
   * Scores are lower-is-better: 0.5*load + 0.3*queue + 0.2*affinity by default.
   */
  rank(task, session, nodes) {
    const candidates = []
    const filteredOut = []
    const scores = {}
    for (const node of [...nodes].sort((left, right) => left.node_id.localeCompare(right.node_id))) {
      const reasons = []
      if (task.spec.targetNode !== undefined && node.node_id !== task.spec.targetNode) reasons.push(`target:${task.spec.targetNode}`)
      if (node.status !== 'online') reasons.push(`status:${node.status}`)
      if (node.active_leases >= node.max_tasks) reasons.push('max_tasks')
      for (const gap of capabilityGaps(node.capabilities, task.spec.required)) {
        reasons.push(`${gap.kind}:${gap.value}`)
      }
      if (task.spec.cwd !== undefined
        && !workspaceInsideRoots(node.capabilities.roots, task.spec.cwd, node.capabilities.hardware?.platform)) {
        reasons.push(`workspace:${task.spec.cwd}`)
      }
      if (reasons.length > 0) {
        filteredOut.push({ node_id: node.node_id, reasons })
        continue
      }
      const cpu = Number(node.load?.cpu ?? 0)
      const memory = Number(node.load?.memory ?? 0)
      const running = node.active_leases / Math.max(1, node.max_tasks)
      const load = clamp01(Math.max(cpu, memory, running))
      const queue = clamp01(Number(node.load?.queueDepth ?? 0) / Math.max(1, node.max_tasks))
      const affinity = session?.owner_node && session.owner_node !== node.node_id ? 1 : 0
      const score = this.weights.load * load + this.weights.queue * queue + this.weights.affinity * affinity
      scores[node.node_id] = { score, load, queue, affinity }
      candidates.push(node.node_id)
    }
    candidates.sort()
    const chosen = candidates
      .map(nodeId => ({ nodeId, score: scores[nodeId].score }))
      .sort((left, right) => left.score - right.score || left.nodeId.localeCompare(right.nodeId))[0]
    return {
      candidates,
      filtered_out: filteredOut,
      scores,
      chosen_node: chosen?.nodeId ?? null,
      reason: chosen
        ? `lowest score ${chosen.score.toFixed(4)} among ${candidates.length} eligible node(s)`
        : 'no eligible node',
    }
  }

  /** Dispatch every currently schedulable head-of-line task. Returns the dispatched count. */
  dispatchPending() {
    let dispatched = 0
    for (const { task, session } of this.meta.listSchedulableTasks()) {
      const decision = this.rank(task, session, this.meta.getNodes())
      if (decision.chosen_node === null) {
        this.meta.recordWaiting({ taskId: task.task_id, decision })
        continue
      }
      try {
        this.meta.dispatchTask({
          taskId: task.task_id,
          nodeId: decision.chosen_node,
          decision,
        })
        dispatched += 1
      } catch (error) {
        // A node reaching capacity or a state change between rank and transaction is expected.
        if (error instanceof ProtocolError && error.status === 409) continue
        throw error
      }
    }
    return dispatched
  }

  /** Expire leases/offline nodes, then try to dispatch the freed sessions. */
  sweep() {
    const result = this.meta.sweep()
    const dispatched = this.dispatchPending()
    return { ...result, dispatched }
  }

  tick() {
    try {
      return this.sweep()
    } catch (error) {
      this.onError(error)
      return undefined
    }
  }

  start({ immediate = true } = {}) {
    if (this._timer !== null) return
    if (immediate) this.tick()
    this._timer = setInterval(() => this.tick(), this.tickIntervalMs)
    this._timer.unref?.()
  }

  stop() {
    if (this._timer !== null) {
      clearInterval(this._timer)
      this._timer = null
    }
  }
}
