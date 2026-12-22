/** Shared launch-token store for the worker page proxy; populated by the early page-token row. */
let token = null
const listeners = new Set()

export function getPageToken() {
  return token
}

export function setPageToken(value) {
  if (typeof value !== 'string' || value.length === 0 || value === token) return
  token = value
  for (const listener of listeners) {
    try { listener(token) } catch {}
  }
}

export function subscribePageToken(listener) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
