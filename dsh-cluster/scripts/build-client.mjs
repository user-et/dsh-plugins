import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const sourcePath = join(root, 'src/client/app/runtime.js')
const outputPath = join(root, 'client.js')
const source = (await readFile(sourcePath, 'utf8')).replace(/\r\n/g, '\n')
const header = 'export function createClusterClient(require) {'

if (!source.startsWith(`${header}\n`)) {
  throw new Error(`Client source must start with ${header}`)
}

const body = source.slice(header.length + 1).replace(/\n}\s*$/, '')
if (body.includes('export ') || body.includes('import ')) {
  throw new Error('Client runtime source must remain self-contained for the DSH loader artifact')
}

const artifact = [
  'window.__ModuleLoader__.load({',
  "  id: 'dsh-cluster',",
  '  factory(require) {',
  body,
  '  },',
  '})',
  '',
].join('\n')

await writeFile(outputPath, artifact)
