/** Captures the DSH web launch token for the page proxy; cluster-worker invokes it. */
import { getPageToken, setPageToken } from './page-token-store.js'

export const name = 'cluster-page-token'

function capture(entries) {
  for (const entry of Array.isArray(entries) ? entries : []) {
    if (typeof entry?.url !== 'string') continue
    try {
      const url = new URL(entry.url)
      const token = url.searchParams.get('token')
      if (typeof token === 'string' && token.length > 0) setPageToken(token)
    } catch {}
  }
}

export async function refreshPageToken(ctx) {
  const webServer = ctx.get?.('webServer') ?? ctx.webServer
  let baseUrl = null
  try {
    baseUrl = typeof webServer?.getOrigin === 'function' ? webServer.getOrigin() : null
  } catch {}
  if (typeof baseUrl === 'string' && baseUrl.length > 0) {
    try {
      ctx.emit?.(webServer, 'webserver/entry-url', baseUrl, [])
    } catch {}
  }
  await Promise.resolve()
  return getPageToken() !== null
}

export function apply(ctx) {
  ctx.on('webserver/entry-url', (_baseUrl, entries) => {
    // webApp emits this after the loader settles. Give sibling listeners that
    // append the token entries the rest of this turn before reading them.
    queueMicrotask(() => capture(entries))
  })
  if (typeof ctx.inject !== 'function') return
  ctx.inject(['webServer'], child => {
    let attempts = 0
    let timer = null
    const emitEntryUrl = () => {
      if (getPageToken() !== null || attempts >= 20) {
        if (timer !== null) {
          clearInterval(timer)
          timer = null
        }
        return
      }
      attempts += 1
      const webServer = child.get?.('webServer') ?? child.webServer
      let baseUrl = null
      try {
        baseUrl = typeof webServer?.getOrigin === 'function' ? webServer.getOrigin() : null
      } catch {}
      if (typeof baseUrl !== 'string' || baseUrl.length === 0) return
      try {
        child.emit?.(webServer, 'webserver/entry-url', baseUrl, [])
      } catch {}
    }
    emitEntryUrl()
    if (getPageToken() === null) {
      timer = setInterval(emitEntryUrl, 500)
      timer.unref?.()
    }
    child.effect?.(() => () => {
      if (timer !== null) clearInterval(timer)
    }, 'dsh-cluster-page-token: entry-url fallback')
  })
}
