/** FE-side node connection registry; the memory implementation is leader-local. */
export class MemoryConnectionRegistry {
  constructor(options = {}) {
    this.leaderEpoch = Number.isInteger(options.leaderEpoch) ? options.leaderEpoch : 0
    this.connections = new Map()
  }

  get(nodeId) {
    return this.connections.get(nodeId)
  }

  set(nodeId, connection) {
    this.connections.set(nodeId, connection)
    return this
  }

  delete(nodeId) {
    return this.connections.delete(nodeId)
  }

  values() {
    return this.connections.values()
  }

  entries() {
    return this.connections.entries()
  }

  clear() {
    this.connections.clear()
  }

  get size() {
    return this.connections.size
  }

  [Symbol.iterator]() {
    return this.connections[Symbol.iterator]()
  }

  register(nodeId, connection) {
    const previous = this.connections.get(nodeId)
    if (previous !== undefined && previous !== connection) previous.close?.()
    this.connections.set(nodeId, connection)
    return connection
  }

  unregister(nodeId, connection) {
    if (this.connections.get(nodeId) === connection) this.connections.delete(nodeId)
  }

  list() {
    return [...this.connections.values()]
  }
}
