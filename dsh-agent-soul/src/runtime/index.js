import z from '@deepseek-ai/schemastery'
import { z as zod } from 'zod'
import { defineDomain } from '@deepseek-ai/dsh-storage-domain'
import { resolveIdentity } from './identity/index.js'
import { apply as applyState } from './state/index.js'
import { capabilityBoundary, createCapabilityHandler } from './capability/index.js'
import { createAgentsDocumentHandler } from './common/admin/agents.js'
import { applyMind, createMindCapability } from './mind/index.js'
import { createModuleAccessors, createModuleConfig } from './common/vocabulary/index.js'
import { createModulesHandler, createStatusHandler, createWorkspacesHandler } from './common/admin/index.js'
import { projectStatus } from './common/projection/index.js'
import { createLive2DAssetsHandler, LIVE2D_ASSET_PREFIX } from './body/assets.js'

export const name = 'dsh-agent-soul'
export const inject = ['storageDomain', 'tools']

export const Config = z.object({
  modules: z.object({
    identity: z.boolean().default(true),
    state: z.boolean().default(true),
    capability: z.boolean().default(true),
    mind: z.boolean().default(true),
    memory: z.boolean().default(true),
    body: z.boolean().default(true),
  }).default({}),
  identity: z.object({}).default({}),
  state: z.object({}).default({}),
  emotion: z.object({}).default({}),
  mind: z.object({ limit: z.number().default(256) }).default({}),
})

const domainSpec = defineDomain({
  name: 'dsh_agent_soul',
  version: 1,
  tables: {},
  global: { schema: zod.record(zod.string(), zod.any()), initial: {} },
})

const emotionToolOutput = {
  schema: { type: 'string' },
  render: (_args, value) => [{ type: 'text', text: String(value) }],
}
const emotionToolParameters = {
  type: 'object',
  properties: {},
  required: [],
  additionalProperties: false,
}

function requireStorage(ctx) {
  const service = ctx?.get?.('storageDomain')
  if (!service || typeof service.open !== 'function') {
    throw new Error('dsh-agent-soul requires the isolated storageDomain service')
  }
  return service
}

function registerRoute(ctx, route) {
  if (typeof ctx?.webServer?.register === 'function') {
    return ctx.webServer.register({ kind: 'exact', ...route })
  }
  return undefined
}

export async function apply(ctx, rawConfig = {}) {
  const storage = requireStorage(ctx)
  const config = rawConfig && typeof rawConfig === 'object' ? rawConfig : {}
  const domain = await storage.open(domainSpec)
  if (!domain?.global || typeof domain.global.get !== 'function' || typeof domain.global.set !== 'function') {
    await domain?.close?.()
    throw new Error('dsh-agent-soul storageDomain.open returned an invalid domain')
  }

  const initial = domain.global.get() ?? {}
  const moduleInput = config.modules ?? config
  const modulesConfig = createModuleConfig(moduleInput)
  const aliases = { capability: 'skills', mind: 'rules', body: 'live2d' }
  for (const id of Object.keys(modulesConfig)) {
    if (moduleInput[id] === undefined && moduleInput[aliases[id]] === undefined) moduleInput[id] = modulesConfig[id]
  }
  const modules = createModuleAccessors(moduleInput)
  let writeQueue = Promise.resolve()
  const persistPart = (kind, next) => {
    writeQueue = writeQueue.then(() => {
      const current = domain.global.get() ?? {}
      const currentMind = current.mind && typeof current.mind === 'object' ? current.mind : {}
      return domain.global.set({ ...current, mind: { ...currentMind, [kind]: next } })
    })
    return writeQueue
  }
  const initialMind = initial.mind && typeof initial.mind === 'object' ? initial.mind : {}
  const mind = createMindCapability({
    limit: config.mind?.limit ?? 256,
    initial: {
      rules: initialMind.rules ?? [],
      constraints: initialMind.constraints ?? [],
      evidence: initialMind.evidence ?? [],
      concepts: initialMind.concepts ?? [],
      relations: initialMind.relations ?? [],
    },
    persist: {
      rules: next => persistPart('rules', next),
      constraints: next => persistPart('constraints', next),
      evidence: next => persistPart('evidence', next),
      concepts: next => persistPart('concepts', next),
      relations: next => persistPart('relations', next),
    },
  })
  const identity = resolveIdentity(config.identity)
  const stateConfig = config.state && Object.keys(config.state).length ? config.state : (config.emotion ?? config.state)
  const stateDisposer = applyState(ctx, stateConfig)
  const state = stateDisposer.state
  const memory = { available: false, reason: 'memory-mvp-not-connected' }
  const body = { available: false, reason: 'body-is-client-only' }
  const capability = { ...capabilityBoundary, available: true }
  const status = () => projectStatus({
    modules,
    identity: modules.identity.get() ? { available: true, ...identity } : { available: false },
    state: modules.state.get() ? { available: true, ...state.snapshot() } : { available: false },
    capability: modules.capability.get() ? capability : { available: false },
    mind: modules.mind.get() ? { available: true, ...mind.list() } : { available: false },
    memory: modules.memory.get() ? memory : { available: false, reason: memory.reason },
    body: modules.body.get() ? body : { available: false, reason: body.reason },
  })
  const routeDisposers = []
  if (modules.state.get() && typeof ctx?.tools?.register === 'function') {
    try {
      routeDisposers.push(ctx.tools.register({
        name: 'check_emotion',
        description: '查询 Agent Soul 当前精力、心情和语气状态。',
        parameters: emotionToolParameters,
        output: emotionToolOutput,
        execute: () => modules.state.get() ? stateDisposer.checkEmotion() : 'Agent Soul state module unavailable',
      }))
    } catch (error) {
      await domain.close?.()
      throw error
    }
  }
  const moduleHandler = connection => createModulesHandler({
    connection,
    getModules: () => {
      const values = Object.fromEntries(Object.entries(modules).map(([id, accessor]) => [id, accessor.get()]))
      return { ...values, skills: values.capability, rules: values.mind, constraints: values.mind, live2d: values.body }
    },
    setModule: async (id, enabled) => modules[id].set(enabled),
  })
  const installRoutes = ({ webServer, connection }) => {
    if (!webServer || typeof webServer.register !== 'function') return
    routeDisposers.push(registerRoute({ webServer }, { path: '/agent-soul/status', handler: createStatusHandler({ connection, readStatus: status }) }))
    routeDisposers.push(registerRoute({ webServer }, { kind: 'prefix', path: '/agent-soul/modules', handler: moduleHandler(connection) }))
    routeDisposers.push(registerRoute({ webServer }, { kind: 'prefix', path: LIVE2D_ASSET_PREFIX, handler: createLive2DAssetsHandler() }))
    if (modules.mind.get()) routeDisposers.push(applyMind(ctx, { mind, connection, webServer, enabled: () => modules.mind.get() }))
    const fs = ctx?.get?.('fs')
    const skills = ctx?.get?.('skills')
    const workspaceRegistry = ctx?.get?.('workspaceRegistry')
    routeDisposers.push(registerRoute({ webServer }, { path: '/agent-soul/workspaces', handler: createWorkspacesHandler({ connection, workspaceRegistry }) }))
    const unavailable = (enabled, handler) => async (request, response, peer) => {
      if (!enabled()) { response.writeHead(503, { 'content-type': 'application/json; charset=utf-8' }); response.end(JSON.stringify({ error: 'module-unavailable' })); return }
      return handler(request, response, peer)
    }
    if (modules.capability.get() && skills && fs && workspaceRegistry) {
      routeDisposers.push(registerRoute({ webServer }, { kind: 'prefix', path: '/agent-soul/skills', handler: unavailable(() => modules.capability.get(), createCapabilityHandler({ connection, skills, workspaceRegistry, fs })) }))
    }
    if (fs && workspaceRegistry) {
      routeDisposers.push(registerRoute({ webServer }, { kind: 'prefix', path: '/agent-soul/agents', handler: unavailable(() => modules.mind.get(), createAgentsDocumentHandler({ connection, fs, workspaceRegistry })) }))
    }
  }
  if (typeof ctx?.inject === 'function') {
    ctx.inject(['webServer', 'connection'], installRoutes)
  } else if (ctx?.webServer) {
    installRoutes(ctx)
  }
  ctx?.provide?.('agentSoulIdentity', identity)
  ctx?.provide?.('agentSoulState', state)
  ctx?.provide?.('agentSoulCapability', capability)
  ctx?.provide?.('agentSoulMind', mind)
  ctx?.provide?.('agentSoulMemory', memory)
  ctx?.provide?.('agentSoulStatus', status)

  return async () => {
    for (const dispose of routeDisposers.splice(0)) await dispose?.()
    stateDisposer?.()
    await domain.close?.()
  }
}

export { createMindCapability }
