export function createCachedAsyncReader(readSource, { ttlMs = 0, now = Date.now } = {}) {
  let cached
  let expiresAt = 0
  let pending
  return {
    async read() {
      if (cached !== undefined && now() < expiresAt) return cached
      if (!pending) {
        pending = Promise.resolve().then(readSource).then(value => {
          cached = value
          expiresAt = now() + Math.max(0, ttlMs)
          return value
        }).finally(() => { pending = undefined })
      }
      return pending
    },
    invalidate() { cached = undefined; expiresAt = 0 },
  }
}
