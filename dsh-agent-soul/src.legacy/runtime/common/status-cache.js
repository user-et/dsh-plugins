export function createCachedAsyncReader(read, { ttlMs = 250, now = Date.now } = {}) {
  if (typeof read !== 'function') throw new TypeError('status reader requires a function')
  if (!Number.isFinite(ttlMs) || ttlMs < 0) throw new TypeError('status cache ttl must be non-negative')

  let value
  let expiresAt = 0
  let pending

  const load = () => {
    if (pending) return pending
    pending = Promise.resolve()
      .then(read)
      .then(next => {
        value = next
        expiresAt = now() + ttlMs
        return next
      })
      .finally(() => {
        pending = undefined
      })
    return pending
  }

  return {
    read() {
      if (value !== undefined && now() < expiresAt) return Promise.resolve(value)
      return load()
    },
    invalidate() {
      value = undefined
      expiresAt = 0
    },
  }
}
