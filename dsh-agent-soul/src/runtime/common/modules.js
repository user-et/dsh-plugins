export const MODULE_IDS = Object.freeze(['identity', 'state', 'capability', 'mind', 'memory', 'body'])

export const LEGACY_MODULE_IDS = Object.freeze({
  skills: 'capability',
  rules: 'mind',
  constraints: 'mind',
  live2d: 'body',
})

export function resolveModuleId(value) {
  return MODULE_IDS.includes(value) ? value : LEGACY_MODULE_IDS[value]
}

export function createModuleAccessors(config) {
  const read = id => ({
    get: () => config[id] === true,
    set: value => { config[id] = value === true },
  })
  return {
    identity: read('identity'),
    state: read('state'),
    capability: read('skills'),
    mind: {
      get: () => config.rules === true && config.constraints === true,
      set: value => {
        config.rules = value === true
        config.constraints = value === true
      },
    },
    memory: { get: () => false, set: () => {} },
    body: read('live2d'),
  }
}

export function isModuleId(value) {
  return resolveModuleId(value) !== undefined
}
