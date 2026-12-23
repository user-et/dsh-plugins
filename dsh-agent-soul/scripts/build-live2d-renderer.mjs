import { spawnSync } from 'node:child_process'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const result = spawnSync(process.execPath, [
  resolve(root, 'node_modules/esbuild/bin/esbuild'),
  resolve(root, 'live2d-renderer/client.source.js'),
  '--bundle',
  `--outfile=${resolve(root, 'live2d-renderer/client.js')}`,
  '--format=iife',
  '--platform=browser',
  '--target=es2020',
  '--legal-comments=inline',
  '--minify',
], { stdio: 'inherit', windowsHide: true })

if (result.error) throw result.error
if (result.status !== 0) process.exit(result.status ?? 1)
