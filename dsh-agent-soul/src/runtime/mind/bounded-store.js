const clone = value => structuredClone(value)

export class BoundedStore {
  constructor({ limit = Infinity, initial = [], persist, idFactory, now } = {}) {
    this.limit = limit
    // `limit` is an optional per-store policy, not a global history cap. In
    // particular, evidence must retain every recorded group unless a caller
    // explicitly opts into a bounded store.
    this.items = Array.isArray(initial) ? clone(initial).slice(-limit) : []
    this.persist = persist
    this.idFactory = idFactory ?? (() => `mind-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`)
    this.now = now ?? (() => new Date().toISOString())
  }

  list() { return clone(this.items) }

  get(id) { return clone(this.items.find(item => item.id === id)) }

  async add(value) {
    const item = { id: value.id ?? this.idFactory(), createdAt: value.createdAt ?? this.now(), ...clone(value) }
    const next = [...this.items, item].slice(-this.limit)
    await this.#commit(next)
    return clone(item)
  }

  async update(id, patch) {
    const index = this.items.findIndex(item => item.id === id)
    if (index < 0) return undefined
    const next = this.items.slice()
    next[index] = { ...next[index], ...clone(patch), id }
    await this.#commit(next)
    return clone(next[index])
  }

  async remove(id) {
    const next = this.items.filter(item => item.id !== id)
    if (next.length === this.items.length) return false
    await this.#commit(next)
    return true
  }

  async #commit(next) {
    if (this.persist) await this.persist(clone(next))
    this.items = next
  }
}

export const bounded = (options = {}) => new BoundedStore(options)
