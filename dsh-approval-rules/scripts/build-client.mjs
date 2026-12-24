import { readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const sourcePath = join(root, 'src', 'client', 'app', 'index.js')
const outputPath = join(root, 'client.js')
const source = (await readFile(sourcePath, 'utf8')).replace(/\r\n/g, '\n')

if (!source.startsWith('// Source for the generated DSH client.js entrypoint.\nwindow.__ModuleLoader__.load({')) {
  throw new Error('Client source must contain the self-contained DSH module-loader entrypoint')
}
if (!source.includes("id: 'dsh-approval-rules'")) {
  throw new Error('Client source must register the dsh-approval-rules module')
}

await writeFile(outputPath, source)
