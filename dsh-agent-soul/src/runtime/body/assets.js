import { readFile } from 'node:fs/promises'
import { extname, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { sendJson } from '../common/http.js'

export const LIVE2D_ASSET_PREFIX = '/agent-soul/live2d'
const ASSET_ROOT = resolve(fileURLToPath(new URL('../../../assets/live2d/', import.meta.url)))
const ASSET_ROOT_PREFIX = ASSET_ROOT.endsWith(sep) ? ASSET_ROOT : `${ASSET_ROOT}${sep}`
const CONTENT_TYPES = {
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.moc3': 'application/octet-stream',
}

/** Serve bundled Live2D assets from the plugin package so WebGL textures stay same-origin. */
export function createLive2DAssetsHandler() {
  return async (request, response, peer) => {
    if (!peer) return sendJson(response, 401, { error: 'unauthorized' })
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      response.writeHead(405, { allow: 'GET, HEAD', 'content-type': 'application/json; charset=utf-8' })
      response.end(JSON.stringify({ error: 'method-not-allowed' }))
      return
    }
    let url
    try { url = new URL(request.url, 'http://localhost') }
    catch { return sendJson(response, 400, { error: 'invalid-url' }) }
    if (url.pathname !== LIVE2D_ASSET_PREFIX && !url.pathname.startsWith(`${LIVE2D_ASSET_PREFIX}/`)) {
      return sendJson(response, 404, { error: 'not-found' })
    }
    const suffix = url.pathname.slice(LIVE2D_ASSET_PREFIX.length)
    let relative
    try { relative = decodeURIComponent(suffix.replace(/^\/+/, '')) }
    catch { return sendJson(response, 400, { error: 'invalid-path' }) }
    if (!relative || relative.includes('\0') || relative.includes('\\')) {
      return sendJson(response, 404, { error: 'not-found' })
    }
    const segments = relative.split('/')
    if (segments.some(segment => !segment || segment === '.' || segment === '..')) {
      return sendJson(response, 404, { error: 'not-found' })
    }
    const target = resolve(ASSET_ROOT, ...segments)
    if (!target.startsWith(ASSET_ROOT_PREFIX)) return sendJson(response, 403, { error: 'forbidden' })
    let bytes
    try { bytes = await readFile(target) }
    catch (error) {
      return sendJson(response, error?.code === 'ENOENT' ? 404 : 500, { error: error?.code === 'ENOENT' ? 'not-found' : 'read-failed' })
    }
    const contentType = CONTENT_TYPES[extname(target).toLowerCase()] ?? 'application/octet-stream'
    response.writeHead(200, { 'content-type': contentType, 'content-length': String(bytes.byteLength), 'cache-control': 'private, max-age=86400' })
    response.end(request.method === 'HEAD' ? undefined : bytes)
  }
}
