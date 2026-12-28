import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const root = new URL('../', import.meta.url)
const read = file => readFileSync(new URL(file, root), 'utf8')

test('published architecture contract names canonical capabilities and independent Memory MVP', () => {
  const docs = [read('README.current.md'), read('docs/architecture.md'), read('docs/agent-soul-spec.md')]
  for (const doc of docs) {
    for (const id of ['identity', 'state', 'capability', 'mind', 'memory', 'body']) assert.match(doc, new RegExp(`\\b${id}\\b`))
    assert.match(doc, /AGENTS\.md/)
    assert.match(doc, /Memory/i)
    assert.match(doc, /transcript/i)
  }
  const architecture = docs[1]
  assert.match(architecture, /src\/runtime\/common\/vocabulary/)
  assert.match(architecture, /src\/runtime\/memory\/(?:model|store|routes)\.js/)
  assert.doesNotMatch(architecture, /src\/domain\//)
})

test('package publishes all three architecture contract documents', () => {
  const manifest = JSON.parse(read('package.json'))
  for (const file of ['README.current.md', 'docs/architecture.md', 'docs/agent-soul-spec.md']) assert.ok(manifest.files.includes(file), file)
})
