import { createMemoryRecord, isMemoryRecord, revokeMemoryRecord } from './model.js'

const MAX_RECORDS = 100

function clone(value) {
  return structuredClone(value)
}

function validateRecords(records) {
  if (!Array.isArray(records) || records.length > MAX_RECORDS || !records.every(isMemoryRecord)) {
    throw new Error('invalid memory state')
  }
  const ids = new Set()
  const sessions = new Set()
  for (const record of records) {
    if (ids.has(record.id) || sessions.has(record.sessionId)) throw new Error('invalid memory state: duplicate id or session')
    ids.add(record.id)
    sessions.add(record.sessionId)
  }
  return clone(records)
}

export function createMemoryStore({ read = async () => [], write = async () => {}, now, id } = {}) {
  let records = []
  let loaded = false
  let closed = false
  let queue = Promise.resolve()

  async function load() {
    if (closed) throw new Error('memory store is closed')
    if (!loaded) {
      records = validateRecords(await read())
      loaded = true
    }
    return list()
  }

  function list({ includeRevoked = true } = {}) {
    if (!loaded) throw new Error('memory store has not been loaded')
    return clone(records.filter(record => includeRevoked || record.revokedAt === null))
  }

  function mutate(operation) {
    const result = queue.then(async () => {
      if (closed) throw new Error('memory store is closed')
      if (!loaded) await load()
      const previous = records
      const next = operation(clone(previous))
      validateRecords(next.records)
      try {
        await write(clone(next.records))
        records = next.records
        return next.result === undefined ? undefined : clone(next.result)
      } catch (error) {
        records = previous
        throw error
      }
    })
    queue = result.catch(() => {})
    return result
  }

  return {
    load,
    list,
    create(input) {
      return mutate(current => {
        const existing = current.find(record => record.sessionId === input?.sessionId)
        const record = createMemoryRecord(input, { now, id })
        const next = existing ? current.map(item => item.sessionId === record.sessionId ? record : item) : [...current, record]
        if (next.length > MAX_RECORDS) next.shift()
        return { records: next, result: record }
      })
    },
    revoke(recordId, at) {
      return mutate(current => {
        const record = current.find(item => item.id === recordId)
        if (!record) return { records: current, result: null }
        const revoked = revokeMemoryRecord(record, at)
        return { records: current.map(item => item.id === recordId ? revoked : item), result: revoked }
      })
    },
    async close() {
      await queue
      closed = true
    },
  }
}
