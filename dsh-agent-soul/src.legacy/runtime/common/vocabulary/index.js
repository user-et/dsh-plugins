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

export function createModuleConfig(input = {}) {
  const legacyMind = input.mind === undefined && (input.rules !== undefined || input.constraints !== undefined)
    ? input.rules === true && input.constraints === true
    : input.mind === true
  return Object.fromEntries(MODULE_IDS.map(id => [id, id === 'mind' ? legacyMind : input[id] === true || input[Object.entries(LEGACY_MODULE_IDS).find(([, canonical]) => canonical === id)?.[0]] === true]))
}

export function createModuleAccessors(config) {
  const aliases = { capability: ['skills'], mind: ['rules', 'constraints'], body: ['live2d'] }
  const read = id => ({
    get: () => Object.prototype.hasOwnProperty.call(config, id)
      ? config[id] === true
      : (aliases[id]?.length ? aliases[id].every(alias => config[alias] === true) : false),
    set: value => {
      const enabled = value === true
      const canonicalExists = Object.prototype.hasOwnProperty.call(config, id)
      if (canonicalExists) {
        config[id] = enabled
      } else {
        for (const alias of aliases[id] ?? []) config[alias] = enabled
      }
    },
  })
  return Object.fromEntries(MODULE_IDS.map(id => [id, read(id)]))
}

export function isModuleId(value) {
  return resolveModuleId(value) !== undefined
}

export function projectModules(config = {}) {
  const canonical = createModuleConfig(config)
  return {
    ...canonical,
    skills: canonical.capability,
    rules: canonical.mind,
    constraints: canonical.mind,
    live2d: canonical.body,
  }
}
