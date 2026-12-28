export const MODULE_IDS = Object.freeze(['identity', 'state', 'capability', 'mind', 'memory', 'body'])

const aliases = Object.freeze({
  skills: 'capability',
  rules: 'mind',
  constraints: 'mind',
  live2d: 'body',
})
const canonical = new Set(MODULE_IDS)

export function resolveModuleId(value) {
  if (canonical.has(value)) return value
  return aliases[value]
}

export function createModuleConfig(input = {}) {
  return Object.fromEntries(MODULE_IDS.map(id => [id, id === 'capability'
    ? input.capability ?? input.skills ?? true
    : id === 'mind'
      ? input.mind ?? input.rules ?? input.constraints ?? true
      : id === 'body' ? input.body ?? input.live2d ?? true : input[id] ?? true]))
}

export function projectModules(config = {}) {
  return Object.fromEntries(MODULE_IDS.map(id => [id, config[id] === true]))
}

export const isModuleId = value => Boolean(resolveModuleId(value))

export function createModuleAccessors(config = {}) {
  const sourceKey = Object.fromEntries(MODULE_IDS.map(id => [id,
    id === 'capability' && config.capability === undefined && config.skills !== undefined ? 'skills'
      : id === 'mind' && config.mind === undefined && (config.rules !== undefined || config.constraints !== undefined) ? (config.rules !== undefined ? 'rules' : 'constraints')
        : id === 'body' && config.body === undefined && config.live2d !== undefined ? 'live2d'
          : id,
  ]))
  return Object.fromEntries(MODULE_IDS.map(id => [id, {
    get: () => config[sourceKey[id]] === true,
    set: value => { if (typeof value !== 'boolean') throw new TypeError('module enabled must be boolean'); config[sourceKey[id]] = value },
  }]))
}

export const MODULE_ALIASES = aliases
