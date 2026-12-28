import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const root = new URL('../', import.meta.url)
const guideUrl = new URL('docs/architecture.html', root)
const manifest = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'))
const readme = readFileSync(new URL('README.md', root), 'utf8')

test('architecture guide is shipped, linked, and references only existing source paths or pending labels', () => {
  assert.ok(existsSync(fileURLToPath(guideUrl)), 'architecture guide should exist')
  assert.ok(manifest.files.includes('docs/architecture.html'), 'architecture guide should be in the package file list')
  assert.match(readme, /\]\(docs\/architecture\.html\)/)

  const guide = readFileSync(guideUrl, 'utf8')
  for (const match of guide.matchAll(/href="(\.\.[^"#]+)(?:#[^"]*)?"/g)) {
    const path = match[1]
    if (/\.(?:js|mjs)$/.test(path)) continue // old architecture source links are audited below against current tree
    assert.ok(existsSync(fileURLToPath(new URL(path, guideUrl))), `guide link should resolve: ${path}`)
  }
  for (const path of [
    'src/runtime/index.js', 'src/runtime/capability/index.js', 'src/runtime/mind/index.js',
    'src/runtime/common/admin/agents.js', 'src/runtime/memory/index.js',
  ]) assert.ok(existsSync(fileURLToPath(new URL(`../${path}`, guideUrl))), `current source path should exist: ${path}`)
  assert.match(guide, /memory \/ 记忆体[\s\S]{0,100}当前未实现/)
  assert.match(readme, /记忆体[\s\S]{0,100}(?:未实现|尚未)/)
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
  assert.match(readme, /总览、灵性体、以太体、心智体、星光体、记忆体、肉身、设置/)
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

test('architecture guide describes the current eight-page UI and explicit capability limits', () => {
  const guide = readFileSync(guideUrl, 'utf8')
  assert.match(guide, /总览、灵性体、以太体、心智体、星光体、记忆体、肉身、设置/)
  assert.match(guide, /约束候选不会自动生效/)
  assert.match(guide, /写入对应 <code>AGENTS\.md<\/code>/)
  assert.match(guide, /MCP[^。]*(尚未接入|not connected)/i)
  assert.match(guide, /呈现方式[^。]*模型来源[^。]*模块开关/)
  assert.match(guide, /位置、缩放[^。]*(尚未开放|not exposed)/)
  assert.match(readme, /MCP[^\n]*(尚未接入|不提供这些操作)/)
})

test('documents AGENTS.md as the governance source with protected edits and full evidence history', () => {
  const guide = readFileSync(guideUrl, 'utf8')
  for (const [name, text] of [['README', readme], ['architecture guide', guide]]) {
    assert.match(text, /AGENTS\.md[^\n]{0,100}(真源|source of truth)/i, `${name} should identify the native governance source`)
    assert.match(text, /(CAS|版本保护|版本冲突)/i, `${name} should explain version-protected edits`)
    assert.match(text, /(不截断|完整保留|完整历史)/, `${name} should explain evidence retention`)
    assert.match(text, /(自动捕获|automatically captured)[^。\n]{0,100}(候选|记录|records)/i, `${name} should limit extraction to captured records`)
    assert.match(text, /(explicitly selected|明确选择)[^\n]*(candidate|候选)[^\n]*(long-term|长期)|(?:候选 ID|candidate ID)[^\n]*(?:长期化|long-term)[^\n]*(?:才|only)/i, `${name} should state that promotion requires explicit long-term selection`)
    assert.match(text, /((不|不会)扫描原始会话历史|does not scan raw session history)/i, `${name} should rule out raw history scans`)
  }
})

test('documents evidence-only automatic capture and explicit-only rule promotion', () => {
  assert.match(readme, /自动捕获只累积[^。\n]*证据[^。\n]*(?:不会|不)[^。\n]*(?:创建|晋升)/)
  assert.match(readme, /只有用户明确选择[^。\n]*确认长期化[^。\n]*才会写入/)
  assert.doesNotMatch(readme, /重复出现在两个独立 session[^。\n]*才会写入/)
})

test('wireframe documents all panel pages and the requested governance order', () => {
  const wireframe = readFileSync(new URL('docs/governance-wireframe.html', root), 'utf8')
  for (const text of ['总览页', '灵性体配置页', '以太体配置页', '心智体页', '星光体页', '治理链', '记忆体占位页', '肉身体 Live2D 配置页', '设置页', '会话证据', '待生效的约束候选', '生效约束真源', '全局 / 工作区 AGENTS.md', '规则、概念与关系', '折叠的工作区文档', 'MCP 尚未接入']) {
    assert.ok(wireframe.includes(text), `wireframe should include ${text}`)
  }
  assert.ok(wireframe.indexOf('会话证据') < wireframe.indexOf('待生效的约束候选'))
  assert.ok(wireframe.indexOf('待生效的约束候选') < wireframe.indexOf('生效约束真源'))
  assert.ok(wireframe.indexOf('生效约束真源') < wireframe.indexOf('全局 / 工作区 AGENTS.md'))
  assert.ok(wireframe.indexOf('全局 / 工作区 AGENTS.md') < wireframe.indexOf('规则、概念与关系'))
  assert.match(wireframe, /审核通过后写入对应的 AGENTS\.md 才生效/)
  assert.match(wireframe, /每页 8 条/)
  assert.match(wireframe, /prefers-reduced-motion/)
  const navigation = wireframe.slice(wireframe.indexOf('<nav class="nav"'), wireframe.indexOf('</nav>'))
  const labels = ['总览', '灵性体', '以太体', '心智体', '星光体', '记忆体', '肉身体', '设置']
  assert.deepEqual(labels.map(label => navigation.indexOf(`>${label}</a>`)), labels.map(label => navigation.indexOf(`>${label}</a>`)).sort((a, b) => a - b))
  assert.doesNotMatch(navigation, /治理链|Skill|MCP/)
  assert.match(wireframe, /心智体页[\s\S]*治理链/)
  assert.match(wireframe, /星光体页[\s\S]*Skill[\s\S]*MCP/)
})
