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
    'client.js',
    'Hiyori.model3.json',
    '可拖动',
  ]) assert.ok(guide.includes(text), `architecture guide should mention ${text}`)
  assert.equal([...guide.matchAll(/class="arch-branch"/g)].length, 2, 'Client panel and Live2D overlay should be separate branches')
  assert.match(guide, /<div class="path live2d" aria-label="Live2D 独立显示路径">/)
  assert.ok(guide.includes('.path.live2d > div'), 'Live2D display path should have distinct visual styling')
  const panelPath = guide.match(/<div class="path" aria-label="管理面板数据路径">([\s\S]*?)<div class="path live2d"/)?.[1]
  assert.ok(panelPath, 'management API path should be present')
  assert.doesNotMatch(panelPath, /Live2D|shell\.overlay/, 'Live2D should not be shown as a management API consumer')
  assert.match(readme, /灵性体[\s\S]*以太体[\s\S]*星光体[\s\S]*心智体[\s\S]*记忆体[\s\S]*肉身体/)
})

test('architecture guide names the canonical six modules and separates memory from mind', () => {
  const guide = readFileSync(guideUrl, 'utf8')
  for (const id of ['identity', 'state', 'capability', 'mind', 'memory', 'body']) {
    assert.ok(guide.includes(`${id} /`), `guide should name canonical module ${id}`)
  }
  assert.match(guide, /memory[\s\S]{0,240}(未实现|not implemented)/i)
  assert.match(guide, /(skills|rules|constraints|live2d)[\s\S]{0,180}(兼容|legacy)/i)
  assert.match(readme, /canonical|canonical module|工程模块/)
  assert.match(readme, /记忆体[\s\S]{0,100}(未实现|尚未)/)
})

test('documents AGENTS.md as the governance source with protected edits and full evidence history', () => {
  const guide = readFileSync(guideUrl, 'utf8')
  for (const [name, text] of [['README', readme], ['architecture guide', guide]]) {
    assert.match(text, /AGENTS\.md[^\n]{0,100}(真源|source of truth)/i, `${name} should identify the native governance source`)
    assert.match(text, /(CAS|版本保护|版本冲突)/i, `${name} should explain version-protected edits`)
    assert.match(text, /(不截断|完整保留|完整历史)/, `${name} should explain evidence retention`)
    assert.match(text, /(自动捕获|automatically captured)[^。\n]{0,100}(候选|记录|records)/i, `${name} should limit extraction to captured records`)
    assert.match(text, /(两个独立 session|two independent sessions)/i, `${name} should state the independent-session threshold`)
    assert.match(text, /((不|不会)扫描原始会话历史|does not scan raw session history)/i, `${name} should rule out raw history scans`)
  }
})
