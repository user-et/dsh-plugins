const clone = value => structuredClone(value)

const DEFAULT_CONCEPT_TYPES = [
  { id: 'term', label: '术语', description: '可复用的术语或概念' },
  { id: 'entity', label: '实体', description: '对象、系统或工件' },
  { id: 'action', label: '动作', description: '操作、流程或行为' },
  { id: 'state', label: '状态', description: '状态、结果或属性' },
  { id: 'policy', label: '规则', description: '规则、约束或策略' },
]

const DEFAULT_RELATION_TYPES = [
  { id: 'related-to', label: '相关', description: '一般关联', fromTypes: [], toTypes: [] },
  { id: 'supports', label: '支持', description: '支持或帮助关系', fromTypes: [], toTypes: [] },
  { id: 'is-a', label: '属于', description: '分类或继承关系', fromTypes: [], toTypes: [] },
  { id: 'part-of', label: '包含于', description: '部分与整体关系', fromTypes: [], toTypes: [] },
  { id: 'requires', label: '需要', description: '行为或规则需要某个对象或状态', fromTypes: ['action', 'policy', 'term'], toTypes: ['entity', 'state', 'action', 'term'] },
  { id: 'requires-confirmation', label: '需要确认', description: '动作需要用户确认', fromTypes: ['action', 'term'], toTypes: ['state', 'entity', 'action', 'term'] },
]

const typeId = value => String(value ?? '').trim().toLowerCase()
const validTypeId = value => /^[a-z0-9][a-z0-9-]{0,63}$/.test(value)

function normalizeTypes(items, defaults) {
  if (!Array.isArray(items)) return clone(defaults).map(item => ({ ...item, status: 'confirmed' }))
  return items
    .filter(item => item && typeof item === 'object' && validTypeId(typeId(item.id)))
    .map(item => ({
      ...clone(item),
      id: typeId(item.id),
      label: String(item.label ?? item.id),
      description: String(item.description ?? ''),
      status: item.status === 'candidate' ? 'candidate' : item.status === 'archived' ? 'archived' : 'confirmed',
      ...(Array.isArray(item.fromTypes) ? { fromTypes: [...new Set(item.fromTypes.map(typeId).filter(Boolean))] } : {}),
      ...(Array.isArray(item.toTypes) ? { toTypes: [...new Set(item.toTypes.map(typeId).filter(Boolean))] } : {}),
    }))
}

export class OntologyStore {
  constructor({ initial, persist, now = () => new Date().toISOString() } = {}) {
    const source = initial && typeof initial === 'object' ? initial : {}
    this.conceptTypes = normalizeTypes(source.conceptTypes, DEFAULT_CONCEPT_TYPES)
    this.relationTypes = normalizeTypes(source.relationTypes, DEFAULT_RELATION_TYPES).map(item => ({
      ...item,
      fromTypes: Array.isArray(item.fromTypes) ? item.fromTypes : [],
      toTypes: Array.isArray(item.toTypes) ? item.toTypes : [],
    }))
    this.version = Number.isInteger(source.version) && source.version > 0 ? source.version : 1
    this.persist = persist
    this.now = now
  }

  get() {
    return clone({ version: this.version, conceptTypes: this.conceptTypes, relationTypes: this.relationTypes })
  }

  hasConceptType(id) {
    return this.conceptTypes.some(item => item.id === typeId(id) && item.status === 'confirmed')
  }

  hasRelationType(id) {
    return this.relationTypes.some(item => item.id === typeId(id) && item.status === 'confirmed')
  }

  conceptTypeOf(concept) {
    return typeId(concept?.conceptType) || 'term'
  }

  assertRelation({ kind, from, to }) {
    const id = typeId(kind)
    const type = this.relationTypes.find(item => item.id === id && item.status === 'confirmed')
    if (!type) throw new Error(`unknown relation type: ${id || '(missing)'}`)
    if (!from || !to) throw new Error('relation endpoints are required')
    const fromType = this.conceptTypeOf(from)
    const toType = this.conceptTypeOf(to)
    if (type.fromTypes?.length && !type.fromTypes.includes(fromType)) {
      throw new Error(`relation source type "${fromType}" is not allowed for ${type.id}`)
    }
    if (type.toTypes?.length && !type.toTypes.includes(toType)) {
      throw new Error(`relation target type "${toType}" is not allowed for ${type.id}`)
    }
    return type
  }

  async #commit(next) {
    const value = { ...next, version: this.version + 1 }
    if (this.persist) await this.persist(clone(value))
    this.conceptTypes = value.conceptTypes
    this.relationTypes = value.relationTypes
    this.version = value.version
  }

  async addConceptType(input = {}) {
    const id = typeId(input.id)
    if (!validTypeId(id)) throw new Error('concept type id must use lowercase letters, digits, and hyphens')
    if (this.conceptTypes.some(item => item.id === id)) throw new Error(`concept type already exists: ${id}`)
    const label = String(input.label ?? id).trim()
    if (!label) throw new Error('concept type label is required')
    const item = { id, label, description: String(input.description ?? ''), status: 'confirmed', createdAt: this.now() }
    await this.#commit({ conceptTypes: [...this.conceptTypes, item], relationTypes: this.relationTypes })
    return clone(item)
  }

  async addRelationType(input = {}) {
    const id = typeId(input.id)
    if (!validTypeId(id)) throw new Error('relation type id must use lowercase letters, digits, and hyphens')
    if (this.relationTypes.some(item => item.id === id)) throw new Error(`relation type already exists: ${id}`)
    const label = String(input.label ?? id).trim()
    if (!label) throw new Error('relation type label is required')
    const fromTypes = [...new Set((Array.isArray(input.fromTypes) ? input.fromTypes : []).map(typeId).filter(Boolean))]
    const toTypes = [...new Set((Array.isArray(input.toTypes) ? input.toTypes : []).map(typeId).filter(Boolean))]
    for (const value of [...fromTypes, ...toTypes]) {
      if (!this.hasConceptType(value)) throw new Error(`unknown concept type: ${value}`)
    }
    const item = { id, label, description: String(input.description ?? ''), fromTypes, toTypes, status: 'confirmed', createdAt: this.now() }
    await this.#commit({ conceptTypes: this.conceptTypes, relationTypes: [...this.relationTypes, item] })
    return clone(item)
  }

  async proposeConceptType(input = {}) {
    const id = typeId(input.id)
    if (!validTypeId(id)) throw new Error('concept type id must use lowercase letters, digits, and hyphens')
    const existing = this.conceptTypes.find(item => item.id === id)
    if (existing) return { item: clone(existing), created: false }
    const label = String(input.label ?? id).trim()
    if (!label) throw new Error('concept type label is required')
    const item = {
      id, label, description: String(input.description ?? ''), status: 'candidate',
      evidenceIds: [...new Set((Array.isArray(input.evidenceIds) ? input.evidenceIds : []).map(String).filter(Boolean))],
      createdAt: this.now(),
    }
    await this.#commit({ conceptTypes: [...this.conceptTypes, item], relationTypes: this.relationTypes })
    return { item: clone(item), created: true }
  }

  async proposeRelationType(input = {}) {
    const id = typeId(input.id)
    if (!validTypeId(id)) throw new Error('relation type id must use lowercase letters, digits, and hyphens')
    const existing = this.relationTypes.find(item => item.id === id)
    if (existing) return { item: clone(existing), created: false }
    const label = String(input.label ?? id).trim()
    if (!label) throw new Error('relation type label is required')
    const fromTypes = [...new Set((Array.isArray(input.fromTypes) ? input.fromTypes : []).map(typeId).filter(Boolean))]
    const toTypes = [...new Set((Array.isArray(input.toTypes) ? input.toTypes : []).map(typeId).filter(Boolean))]
    for (const value of [...fromTypes, ...toTypes]) {
      if (!this.conceptTypes.some(item => item.id === value && item.status !== 'archived')) throw new Error(`unknown concept type: ${value}`)
    }
    const item = {
      id, label, description: String(input.description ?? ''), fromTypes, toTypes, status: 'candidate',
      evidenceIds: [...new Set((Array.isArray(input.evidenceIds) ? input.evidenceIds : []).map(String).filter(Boolean))],
      createdAt: this.now(),
    }
    await this.#commit({ conceptTypes: this.conceptTypes, relationTypes: [...this.relationTypes, item] })
    return { item: clone(item), created: true }
  }

  async confirmConceptType(id) {
    return this.#setStatus('concept', id, 'confirmed')
  }

  async archiveConceptType(id) {
    return this.#setStatus('concept', id, 'archived')
  }

  async confirmRelationType(id) {
    const current = this.relationTypes.find(item => item.id === typeId(id))
    if (!current) throw new Error(`unknown relation type: ${typeId(id) || '(missing)'}`)
    if (current.status === 'confirmed') return clone(current)
    for (const value of [...(current.fromTypes ?? []), ...(current.toTypes ?? [])]) {
      if (!this.hasConceptType(value)) throw new Error(`concept type must be confirmed first: ${value}`)
    }
    return this.#setStatus('relation', id, 'confirmed')
  }

  async archiveRelationType(id) {
    return this.#setStatus('relation', id, 'archived')
  }

  async #setStatus(kind, id, status) {
    const key = typeId(id)
    const listKey = kind === 'concept' ? 'conceptTypes' : 'relationTypes'
    const list = this[listKey]
    const index = list.findIndex(item => item.id === key)
    if (index < 0) throw new Error(`unknown ${kind} type: ${key || '(missing)'}`)
    if (list[index].status === status) return clone(list[index])
    const updated = { ...list[index], status, [`${status}At`]: this.now() }
    const next = [...list]
    next[index] = updated
    await this.#commit({ conceptTypes: kind === 'concept' ? next : this.conceptTypes, relationTypes: kind === 'relation' ? next : this.relationTypes })
    return clone(updated)
  }
}
