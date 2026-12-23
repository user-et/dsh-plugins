import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = new URL('../', import.meta.url)
const guideUrl = new URL('docs/architecture.html', root)
const manifest = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'))
const readme = readFileSync(new URL('README.md', root), 'utf8')

test('architecture guide is shipped and linked from the README', () => {
  assert.ok(existsSync(fileURLToPath(guideUrl)), 'architecture guide should exist')
  assert.ok(manifest.files.includes('docs/architecture.html'), 'architecture guide should be in the package file list')
  assert.match(readme, /\]\(docs\/architecture\.html\)/)

  const guide = readFileSync(guideUrl, 'utf8')
  for (const match of guide.matchAll(/href="(\.\.[^"#]+)(?:#[^"]*)?"/g)) {
    assert.ok(existsSync(fileURLToPath(new URL(match[1], guideUrl))), `guide link should resolve: ${match[1]}`)
  }
})

test('architecture guide explains project structure and memory boundaries', () => {
  const guide = readFileSync(guideUrl, 'utf8')
  assert.match(guide, /<h1>Agent Soul 项目架构<\/h1>/)
  assert.ok(guide.indexOf('id="structure"') < guide.indexOf('id="memory"'), 'project structure should precede memory details')

  for (const text of [
    '项目结构',
    '运行时架构',
    '模块职责',
    'DSH 扩展点',
    '规则与约束细节',
    '没有会话结束后的整段总结',
    'user/message',
    'capture.toolFailures',
    '默认关闭',
    'constraint_memory_propose',
    'rule_memory_refinement_context',
    '人工审核',
    'storage domain',
  ]) assert.ok(guide.includes(text), `architecture guide should mention ${text}`)
})

test('architecture guide maps the Live2D shell overlay and renderer', () => {
  const guide = readFileSync(guideUrl, 'utf8')
  for (const text of [
    'Web Client 用户界面分支',
    'shell.overlay',
    'Live2D',
    'live2d-renderer/client.js',
    'Hiyori.model3.json',
    '可拖动',
  ]) assert.ok(guide.includes(text), `architecture guide should mention ${text}`)
  assert.equal([...guide.matchAll(/class="arch-branch"/g)].length, 2, 'Client panel and Live2D overlay should be separate branches')
  assert.match(guide, /<div class="path live2d" aria-label="Live2D 独立显示路径">/)
  assert.ok(guide.includes('.path.live2d > div'), 'Live2D display path should have distinct visual styling')
  const panelPath = guide.match(/<div class="path" aria-label="管理面板数据路径">([\s\S]*?)<div class="path live2d"/)?.[1]
  assert.ok(panelPath, 'management API path should be present')
  assert.doesNotMatch(panelPath, /Live2D|shell\.overlay/, 'Live2D should not be shown as a management API consumer')
  assert.match(readme, /Overview、Settings、Rules、Constraints、Skills/)
})
