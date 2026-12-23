/** Early-loading host row that captures the DSH web launch token for the page proxy. */
import { setPageToken } from './cluster/page-token-store.js'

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

export function apply(ctx) {
  ctx.on('webserver/entry-url', (_baseUrl, entries) => {
    // webApp emits this after the loader settles. Give sibling listeners that
    // append the token entries the rest of this turn before reading them.
    queueMicrotask(() => capture(entries))
  })
}
