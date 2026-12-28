import { spawnSync } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const temporaryDir = resolve(root, '.tmp')
const rendererPath = resolve(temporaryDir, 'agent-soul-renderer.js')
mkdirSync(temporaryDir, { recursive: true })
const result = spawnSync(process.execPath, [
  resolve(root, 'node_modules/esbuild/bin/esbuild'),
  resolve(root, 'src/client/features/body/renderer/runtime.source.js'),
  '--bundle',
  `--outfile=${rendererPath}`,
  '--global-name=AgentSoulLive2DRenderer',
  '--format=iife',
  '--platform=browser',
  '--target=es2020',
  '--legal-comments=inline',
  '--minify',
], { stdio: 'inherit', windowsHide: true })

try {
  if (result.error) throw result.error
  if (result.status !== 0) process.exitCode = result.status ?? 1
  else {
    const renderer = readFileSync(rendererPath, 'utf8')
      .replace(/^var AgentSoulLive2DRenderer=/, 'globalThis.AgentSoulLive2DRenderer||(globalThis.AgentSoulLive2DRenderer=')
      .replace(/;\s*$/, ');')
      .replace(/[ \t]+$/gm, '')
    const constants = readFileSync(resolve(root, 'src/client/shared/constants.js'), 'utf8')
    const featureFiles = [
      'features/navigation/index.js',
      'features/identity/index.js',
      'features/state/index.js',
      'features/capability/index.js',
      'features/mind/index.js',
      'features/memory/index.js',
      'features/body/index.js',
    ]
    const features = featureFiles.map(file => readFileSync(resolve(root, 'src/client', file), 'utf8')).join('\n')
    const client = readFileSync(resolve(root, 'src/client/app/runtime.js'), 'utf8')
    writeFileSync(resolve(root, 'client.js'), `${renderer}\n${constants}\n${features}\n${client}`)
  }
} finally {
  rmSync(rendererPath, { force: true })
}
