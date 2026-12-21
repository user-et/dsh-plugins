/** Shared protocol vocabulary and input validation for the cluster plugins. */
import { posix, win32 } from 'node:path'

export const TASK_STATUSES = ['queued', 'dispatched', 'running', 'succeeded', 'failed', 'retrying']
export const TERMINAL_TASK_STATUSES = ['succeeded', 'failed']
export const ACTIVE_TASK_STATUSES = ['dispatched', 'running']
export const SESSION_STATUSES = ['pending', 'running', 'waiting_approval', 'completed', 'failed', 'unassigned']
export const NODE_STATUSES = ['online', 'offline', 'draining']
export const LEASE_STATUSES = ['active', 'expired', 'completed', 'released']

export const DEFAULTS = {
  leaseDurationMs: 30_000,
  heartbeatTimeoutMs: 15_000,
  maxEventPayloadBytes: 32_768,
  maxArtifactBytes: 16 * 1024 * 1024,
  maxPromptLength: 64_000,
  maxSummaryLength: 16_000,
  maxEventsPerBatch: 500,
  maxTasksPerNode: 64,
}

export class ProtocolError extends Error {
  constructor(status, code, message, details) {
    super(message)
    this.name = 'ProtocolError'
    this.status = status
    this.code = code
    if (details !== undefined) this.details = details
  }
}

const isObject = value => typeof value === 'object' && value !== null && !Array.isArray(value)

export function requireObject(value, code, name) {
  if (!isObject(value)) throw new ProtocolError(400, code, `${name} must be an object`)
  return value
}

export function requireId(value, code, name) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value)) {
    throw new ProtocolError(400, code, `${name} must be a non-empty identifier of at most 128 characters`)
  }
  return value
}

function requireString(value, code, name, maxLength = 4096, { allowEmpty = false } = {}) {
  if (typeof value !== 'string') throw new ProtocolError(400, code, `${name} must be a string`)
  if (!allowEmpty && value.trim() === '') throw new ProtocolError(400, code, `${name} must not be empty`)
  if (value.length > maxLength) throw new ProtocolError(400, code, `${name} is too long`)
  return value
}

function optionalString(value, code, name, maxLength = 4096) {
  if (value === undefined || value === null) return undefined
  return requireString(value, code, name, maxLength)
}

function stringList(value, code, name, { maxItems = 64, maxItemLength = 200 } = {}) {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new ProtocolError(400, code, `${name} must be an array`)
  if (value.length > maxItems) throw new ProtocolError(400, code, `${name} has too many items`)
  const result = []
  for (const item of value) {
    if (typeof item !== 'string' || item.length === 0 || item.length > maxItemLength) {
      throw new ProtocolError(400, code, `${name} must contain non-empty strings of at most ${maxItemLength} characters`)
    }
    result.push(item)
  }
  return [...new Set(result)]
}

function isAbsolutePath(value) {
  return typeof value === 'string' && (posix.isAbsolute(value) || win32.isAbsolute(value))
}

function rootList(value) {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new ProtocolError(400, 'invalid-capabilities', 'capabilities.roots must be an array')
  if (value.length > 64) throw new ProtocolError(400, 'invalid-capabilities', 'capabilities.roots has too many items')
  const roots = value.map((root, index) => {
    if (typeof root !== 'string' || root.length === 0 || root.length > 4096) {
      throw new ProtocolError(400, 'invalid-capabilities', `capabilities.roots[${index}] must be a path string of at most 4096 characters`)
    }
    if (!isAbsolutePath(root)) {
      throw new ProtocolError(400, 'invalid-capabilities', `capabilities.roots[${index}] must be an absolute path`)
    }
    return root
  })
  return [...new Set(roots)]
}

export function workspaceInsideRoots(roots, cwd, platform) {
  if (!Array.isArray(roots) || roots.length === 0) return true
  const path = platform === 'win32' ? win32 : posix
  if (typeof cwd !== 'string' || !isAbsolutePath(cwd)) return false
  return roots.some(root => {
    if (typeof root !== 'string' || !isAbsolutePath(root)) return false
    const relative = path.relative(root, cwd)
    return relative === '' || (!relative.startsWith('..') && !path.isAbsolute(relative))
  })
}

export function normalizeCapabilities(value) {
  if (value === undefined) {
    return { models: [], tools: [], tags: [], roots: [], hardware: {} }
  }
  requireObject(value, 'invalid-capabilities', 'capabilities')
  const allowed = new Set(['models', 'tools', 'tags', 'roots', 'hardware'])
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) throw new ProtocolError(400, 'invalid-capabilities', `unknown capabilities field: ${key}`)
  }
  let hardware = {}
  if (value.hardware !== undefined) {
    requireObject(value.hardware, 'invalid-capabilities', 'capabilities.hardware')
    try {
      JSON.stringify(value.hardware)
    } catch {
      throw new ProtocolError(400, 'invalid-capabilities', 'capabilities.hardware must be JSON-serializable')
    }
    hardware = value.hardware
  }
  return {
    models: stringList(value.models, 'invalid-capabilities', 'capabilities.models'),
    tools: stringList(value.tools, 'invalid-capabilities', 'capabilities.tools'),
    tags: stringList(value.tags, 'invalid-capabilities', 'capabilities.tags'),
    roots: rootList(value.roots),
    hardware,
  }
}

const numberField = (value, code, name) => {
  if (value === undefined) return 0
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new ProtocolError(400, code, `${name} must be a non-negative finite number`)
  }
  return value
}

export function normalizeLoad(value) {
  if (value === undefined) return { queueDepth: 0, cpu: 0, memory: 0 }
  requireObject(value, 'invalid-load', 'load')
  const allowed = new Set(['queueDepth', 'cpu', 'memory'])
  for (const key of Object.keys(value)) {
    if (!allowed.has(key)) throw new ProtocolError(400, 'invalid-load', `unknown load field: ${key}`)
  }
  return {
    queueDepth: numberField(value.queueDepth, 'invalid-load', 'load.queueDepth'),
    cpu: numberField(value.cpu, 'invalid-load', 'load.cpu'),
    memory: numberField(value.memory, 'invalid-load', 'load.memory'),
  }
}

export function normalizeMaxTasks(value) {
  if (value === undefined) return 2
  if (!Number.isInteger(value) || value < 1 || value > DEFAULTS.maxTasksPerNode) {
    throw new ProtocolError(400, 'invalid-node', `maxTasks must be an integer from 1 through ${DEFAULTS.maxTasksPerNode}`)
  }
  return value
}

export function normalizeTaskSpec(input) {
  requireObject(input, 'invalid-command', 'spec')
  const allowed = new Set(['prompt', 'cwd', 'targetNode', 'resumeDshSessionId', 'provider', 'model', 'required', 'timeoutMs'])
  for (const key of Object.keys(input)) {
    if (!allowed.has(key)) throw new ProtocolError(400, 'invalid-command', `unknown task spec field: ${key}`)
  }
  const prompt = requireString(input.prompt, 'invalid-command', 'spec.prompt', DEFAULTS.maxPromptLength)
  const cwd = optionalString(input.cwd, 'invalid-command', 'spec.cwd', 4096)
  if (cwd !== undefined && !isAbsolutePath(cwd)) {
    throw new ProtocolError(400, 'invalid-command', 'spec.cwd must be an absolute path')
  }
  const targetNode = input.targetNode === undefined
    ? undefined
    : requireId(input.targetNode, 'invalid-command', 'spec.targetNode')
  const resumeDshSessionId = input.resumeDshSessionId === undefined
    ? undefined
    : requireId(input.resumeDshSessionId, 'invalid-command', 'spec.resumeDshSessionId')
  const provider = optionalString(input.provider, 'invalid-command', 'spec.provider', 128)
  const model = optionalString(input.model, 'invalid-command', 'spec.model', 256)
  if ((provider === undefined) !== (model === undefined)) {
    throw new ProtocolError(400, 'invalid-command', 'spec.provider and spec.model must be supplied together')
  }
  const requiredInput = input.required === undefined ? {} : input.required
  requireObject(requiredInput, 'invalid-command', 'spec.required')
  const required = { models: [], tools: [], tags: [] }
  for (const key of ['models', 'tools', 'tags']) {
    if (requiredInput[key] !== undefined) {
      required[key] = stringList(requiredInput[key], 'invalid-command', `spec.required.${key}`)
    }
  }
  if (provider !== undefined && model !== undefined) {
    required.models = [...new Set([...required.models, `${provider}/${model}`])]
  }
  let timeoutMs
  if (input.timeoutMs !== undefined) {
    if (!Number.isInteger(input.timeoutMs) || input.timeoutMs <= 0 || input.timeoutMs > 86_400_000) {
      throw new ProtocolError(400, 'invalid-command', 'spec.timeoutMs must be a positive integer up to 86400000')
    }
    timeoutMs = input.timeoutMs
  }
  return {
    prompt,
    ...(cwd === undefined ? {} : { cwd }),
    ...(targetNode === undefined ? {} : { targetNode }),
    ...(resumeDshSessionId === undefined ? {} : { resumeDshSessionId }),
    ...(provider === undefined ? {} : { provider }),
    ...(model === undefined ? {} : { model }),
    required,
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  }
}

export function normalizeRunningTasks(value) {
  if (value === undefined) return []
  if (!Array.isArray(value)) throw new ProtocolError(400, 'invalid-heartbeat', 'runningTasks must be an array')
  if (value.length > 1000) throw new ProtocolError(400, 'invalid-heartbeat', 'runningTasks has too many items')
  return value.map((item, index) => {
    requireObject(item, 'invalid-heartbeat', `runningTasks[${index}]`)
    return {
      task_id: requireId(item.task_id, 'invalid-heartbeat', `runningTasks[${index}].task_id`),
      lease_epoch: requireEpoch(item.lease_epoch, 'invalid-heartbeat', `runningTasks[${index}].lease_epoch`),
    }
  })
}

export function requireEpoch(value, code, name) {
  if (!Number.isInteger(value) || value < 1) {
    throw new ProtocolError(400, code, `${name} must be a positive integer`)
  }
  return value
}

const EVENT_TYPE = /^[a-z][a-z0-9]*(?:[/_-][a-z0-9]+)*$/

export function normalizeWorkerEvents(value, maxPayloadBytes = DEFAULTS.maxEventPayloadBytes) {
  if (!Array.isArray(value)) throw new ProtocolError(400, 'invalid-event', 'events must be an array')
  if (value.length > DEFAULTS.maxEventsPerBatch) {
    throw new ProtocolError(400, 'invalid-event', `events has more than ${DEFAULTS.maxEventsPerBatch} items`)
  }
  return value.map((item, index) => {
    requireObject(item, 'invalid-event', `events[${index}]`)
    if (typeof item.client_event_id !== 'string' || item.client_event_id.length === 0 || item.client_event_id.length > 128) {
      throw new ProtocolError(400, 'invalid-event', `events[${index}].client_event_id must be a non-empty string`)
    }
    if (typeof item.type !== 'string' || item.type.length > 64 || !EVENT_TYPE.test(item.type)) {
      throw new ProtocolError(400, 'invalid-event', `events[${index}].type is invalid`)
    }
    const payload = item.payload === undefined ? {} : item.payload
    let payloadJson
    try {
      payloadJson = JSON.stringify(payload)
    } catch {
      throw new ProtocolError(400, 'invalid-event', `events[${index}].payload must be JSON-serializable`)
    }
    if (payloadJson === undefined) throw new ProtocolError(400, 'invalid-event', `events[${index}].payload must be JSON-serializable`)
    if (Buffer.byteLength(payloadJson) > maxPayloadBytes) {
      throw new ProtocolError(413, 'event-payload-too-large', `events[${index}].payload exceeds ${maxPayloadBytes} bytes`)
    }
    return {
      client_event_id: item.client_event_id,
      type: item.type,
      payload,
      payloadJson,
    }
  })
}

export function validateDecision(decision, nodeId) {
  requireObject(decision, 'invalid-decision', 'decision')
  if (!Array.isArray(decision.candidates) || decision.candidates.some(item => typeof item !== 'string')) {
    throw new ProtocolError(400, 'invalid-decision', 'decision.candidates must be an array of node ids')
  }
  if (!Array.isArray(decision.filtered_out)) {
    throw new ProtocolError(400, 'invalid-decision', 'decision.filtered_out must be an array')
  }
  requireObject(decision.scores, 'invalid-decision', 'decision.scores')
  if (decision.chosen_node !== nodeId) {
    throw new ProtocolError(400, 'invalid-decision', 'decision.chosen_node must match the dispatched node')
  }
  if (typeof decision.reason !== 'string' || decision.reason.length === 0) {
    throw new ProtocolError(400, 'invalid-decision', 'decision.reason must be a non-empty string')
  }
  const normalized = {
    candidates: decision.candidates,
    filtered_out: decision.filtered_out,
    scores: decision.scores,
    chosen_node: decision.chosen_node,
    reason: decision.reason,
  }
  let json
  try {
    json = JSON.stringify(normalized)
  } catch {
    throw new ProtocolError(400, 'invalid-decision', 'decision must be JSON-serializable')
  }
  if (Buffer.byteLength(json) > 32_768) throw new ProtocolError(413, 'decision-too-large', 'decision exceeds 32768 bytes')
  return { ...normalized, json }
}

export function validateWaitingDecision(decision) {
  requireObject(decision, 'invalid-decision', 'decision')
  if (!Array.isArray(decision.candidates) || decision.candidates.some(item => typeof item !== 'string')) {
    throw new ProtocolError(400, 'invalid-decision', 'decision.candidates must be an array of node ids')
  }
  if (!Array.isArray(decision.filtered_out)) {
    throw new ProtocolError(400, 'invalid-decision', 'decision.filtered_out must be an array')
  }
  requireObject(decision.scores, 'invalid-decision', 'decision.scores')
  if (typeof decision.reason !== 'string' || decision.reason.length === 0) {
    throw new ProtocolError(400, 'invalid-decision', 'decision.reason must be a non-empty string')
  }
  const normalized = {
    candidates: decision.candidates,
    filtered_out: decision.filtered_out,
    scores: decision.scores,
    chosen_node: null,
    reason: decision.reason,
  }
  let json
  try {
    json = JSON.stringify(normalized)
  } catch {
    throw new ProtocolError(400, 'invalid-decision', 'decision must be JSON-serializable')
  }
  if (Buffer.byteLength(json) > 32_768) throw new ProtocolError(413, 'decision-too-large', 'decision exceeds 32768 bytes')
  return { ...normalized, json }
}

export function capabilityGaps(capabilities, required) {
  const gaps = []
  for (const [kind, field] of [['models', 'models'], ['tools', 'tools'], ['tags', 'tags']]) {
    const have = new Set(capabilities[field] ?? [])
    for (const value of required?.[field] ?? []) {
      if (!have.has(value)) gaps.push({ kind, value })
    }
  }
  return gaps
}

export function clamp01(value) {
  if (!Number.isFinite(value)) return 0
  return Math.min(1, Math.max(0, value))
}

export function summarizeText(value, maxLength = DEFAULTS.maxSummaryLength) {
  if (typeof value !== 'string') return undefined
  return value.length > maxLength ? `${value.slice(0, maxLength)}…` : value
}
