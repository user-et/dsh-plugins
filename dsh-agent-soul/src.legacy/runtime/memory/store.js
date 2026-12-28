import { createMemoryRecord, isMemoryRecord, revokeMemoryRecord } from './model.js'

export function createMemoryStore({ read = async () => [], write = async () => {} } = {}) {
  let records = []
  let loaded = false
  let tail = Promise.resolve()
  const ensureLoaded = async () => {
    if (loaded) return
    const value = await read()
    records = (Array.isArray(value) ? value : []).filter(isMemoryRecord).map(item => structuredClone(item))
    loaded = true
  }
  const persist = next => {
    const pending = tail.then(async () => {
      await write(structuredClone(next))
      records = next
    })
    tail = pending.then(() => {}, () => {})
    return pending
  }
  return {
    async load() { await ensureLoaded(); return this.list() },
    list({ includeRevoked = true, scope } = {}) {
      const filtered = records.filter(item => (includeRevoked || item.revokedAt === null) && (!scope || item.scope === scope))
      return structuredClone(filtered)
    },
    async create(input, deps) {
      await ensureLoaded()
      if (input?.sessionId && records.some(item => item.sessionId === input.sessionId && item.revokedAt === null)) {
        throw new Error('Memory record already exists for session')
      }
      const record = createMemoryRecord(input, deps)
      await persist([...records, record])
      return structuredClone(record)
    },
    async revoke(id, at) {
      await ensureLoaded()
      const index = records.findIndex(item => item.id === id)
      if (index < 0) throw new Error('Memory record not found')
      const next = records.slice()
      next[index] = revokeMemoryRecord(next[index], at)
      await persist(next)
      return structuredClone(next[index])
    },
    async close() { await tail },
  }
}
