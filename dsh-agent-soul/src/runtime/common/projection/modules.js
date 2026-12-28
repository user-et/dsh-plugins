import { MODULE_IDS } from '../vocabulary/index.js'

export function projectModules(accessors = {}) {
  return Object.fromEntries(MODULE_IDS.map(id => [id, accessors[id]?.get?.() === true]))
}

export function projectStatus({ modules, identity, state, capability, mind, memory, body } = {}) {
  return {
    modules: projectModules(modules),
    identity: identity ?? { available: false },
    state: state ?? { available: false },
    capability: capability ?? { available: false },
    mind: mind ?? { available: false },
    memory: memory ?? { available: false },
    body: body ?? { available: false },
  }
}
