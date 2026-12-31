# Agent Soul Client UI 架构导览（待审阅）

本文是 Client 重规划，不改变 Runtime capability 的所有权。它回答：页面由哪些层组成、每个页面拥有什么状态、调用哪条公开 API、失败时如何隔离，以及视觉改造完成后用哪些检查验收。确认后再按本文实施。

## 1. 目标与非目标

### 目标

- 修复插件详情页加载崩溃和侧栏切页崩溃。
- 将 Agent Soul 主面板重构为固定壳层 + capability 页面，而不是一张纵向信息长表。
- 让每个页面只拥有自己的 UI 状态；跨页面数据只能来自公开 HTTP/status 投影。
- 用 UI 知识库「侧边栏导航」作为布局基准，保留当前八个页面和可访问性契约。

### 非目标

- 不在 Client 内创建第二套 Skill registry、Memory store 或 Mind store。
- 不让页面直接读取 Host global、storage domain、runtime 私有对象或 Live2D renderer 内部状态。
- 不在本轮接通当前仍 unavailable/pending 的 Memory runtime 或 extraction provider。

## 2. Client 包结构

```text
src/client/
├── app/
│   └── runtime.js                 # Client manifest、slot 注册、页面壳层和路由状态
├── shared/
│   ├── constants.js               # canonical page/module ID、页面顺序、共享限制
│   ├── api.js                     # 公开 HTTP 请求、JSON/错误归一化（待新增）
│   ├── state.js                   # 壳层级 loading/error/status 状态机（待新增）
│   └── components.js              # Badge、StatusCard、EmptyState、Retry（待新增）
└── features/
    ├── navigation/index.js        # 侧栏、分组、键盘移动、aria-current
    ├── overview/index.js          # 总览摘要
    ├── identity/index.js          # 灵性体页面
    ├── state/index.js             # 以太体页面
    ├── mind/index.js              # 证据/治理规则/AGENTS/知识层
    ├── capability/index.js        # 星光体 Skill 摘要和 CRUD
    ├── memory/index.js            # unavailable/pending 边界页
    └── body/index.js              # 肉身体页面；renderer 仍独立 overlay
```

`app/runtime.js` 只负责装配，不实现具体页面业务；`shared` 只提供协议和无业务归属的 UI 原语；每个 `features/*` 只能拥有自己的页面状态和事件处理。

## 3. Slot 与页面壳层

```text
DSH main slot: agent-soul
└── AgentSoulShell
    ├── Header
    │   ├── title
    │   ├── runtime status badge
    │   └── refresh / retry action
    ├── ContentFrame
    │   ├── SidebarNavigation
    │   │   ├── 运行核心
    │   │   ├── 治理与记忆
    │   │   ├── 能力与载体
    │   │   └── 系统
    │   └── PageViewport
    │       └── active feature page
    └── PageErrorBoundary

DSH shell.overlay slot: agent-soul-live2d
└── Live2DOverlay
    └── BodyRendererLifecycle
```

Shell 只处理页面选择、全局 status refresh、局部错误兜底和 overlay 生命周期；页面组件不能通过异常把 Shell 卸载。

## 4. 页面目录与数据边界

页面顺序固定为：

```text
overview → identity → state → mind → capability → memory → body → settings
```

| 页面 | UI owner | 公开数据源 | 可写操作 | unavailable 行为 |
|---|---|---|---|---|
| `overview` | `features/overview` | `/agent-soul/status`、`/agent-soul/modules` | 刷新、重试 | 卡片显示 `available:false` 和 reason |
| `identity` | `features/identity` | status identity projection | 无 | 显示局部状态错误 |
| `state` | `features/state` | status、`check_emotion` | 只读查询 | 保留页面，显示 retry |
| `mind` | `features/mind` | `/agent-soul/mind/...` 治理规则/证据/概念/关系 routes、AGENTS/workspaces routes | 治理规则提案/审核/归档、概念关系审核、手动提炼 | 定时提炼只生成候选；provider 不可用时明确报错 |
| `capability` | `features/capability` | DSH Skill summary、受保护 Skill CRUD route | 创建/编辑/删除 Skill | 显示 workspace scope 和错误原因 |
| `memory` | `features/memory` | 当前没有 Runtime route | 无 | 只显示边界说明，不渲染假表单 |
| `body` | `features/body` | status body projection | Live2D enable/retry | renderer 错误局部化 |
| `settings` | `app/runtime` | `/agent-soul/modules` | 六个模块开关 | 单个开关失败不覆盖其他开关 |

所有页面请求必须经过 `shared/api.js`，统一携带 same-origin credentials、解析 JSON、限制错误文本长度，并返回 `{ ok, data, error }`，页面不得依赖异常冒泡。

## 5. 侧栏导航实现契约

基准设计：UI 知识库「侧边栏导航」。

```text
.content-frame  display:flex; gap:22px; min-width:0
├── .sidebar-nav width:200px; flex:0 0 auto; gap:4px; border-right:1px
└── .page-viewport flex:1; min-width:0; overflow-y:auto
```

导航项契约：

- 每项包含 17px 线性图标 + 13px 文字，`min-height: 40px`、`padding: 9px 10px`、`border-radius: 8px`。
- 默认 `var(--ui-text-dim)`；hover 使用 `var(--ui-surface-2)`。
- 当前项使用 `var(--ui-brand)`、`font-weight: 600`、品牌色 `9%` 淡底。
- 当前项必须有 `aria-current="location"`；容器必须是 `nav[aria-label]`。
- 文案 `white-space: nowrap; overflow:hidden; text-overflow:ellipsis`。
- 宽度小于 `1000px` 时自动收成 `72px` 图标栏，隐藏文字但保留 `aria-label`/`title`。
- 宽度小于 `760px` 时改为顶部横向滚动导航，显示图标和文字。
- `prefers-reduced-motion: reduce` 时移除切换过渡。
- 条目超过 12 个时改为分组/二级菜单；本插件固定 8 个入口，不引入额外折叠层。

页面切换流程：

```text
click / ArrowUp / ArrowDown
        │
        ├── validate page ID against constants
        ├── update activePage
        ├── set aria-current on exactly one item
        ├── render feature page inside PageViewport
        └── feature request failure → local ErrorState + Retry
```

任何未知 page ID 必须回退 `overview`，不能访问未定义的 renderer 或 handler。

## 6. Capability 页面结构

### 6.1 Overview

```text
OverviewPage
├── RuntimeHeaderCard
├── ModuleSummaryGrid (identity/state/capability/mind/memory/body)
└── BoundaryNotice (仅 unavailable/pending 模块)
```

不放审批表单、不放 Skill 正文、不重复设置开关。

### 6.2 Mind

```text
MindPage
├── EvidenceStage
├── GovernanceRuleStage
├── AgentsStage (AGENTS.md)
├── KnowledgeStage (concepts/relations)
├── RuleDrawer (right side, create form)
└── ConfirmDialog / RetryState
```

用户可见顺序固定为：**证据 → 治理规则候选 → AGENTS.md → 概念/关系**。证据是审计来源、不归档，按提炼批次显示 `已提炼` / `待提炼`；治理规则只有 `candidate / archived`，审核通过写入 `AGENTS.md` 后显示 `已写入 AGENTS.md`，手动放弃才显示 `已归档`；删除已写入规则先撤销 AGENTS.md 中的规则块。新建治理规则使用右侧抽屉；概念和关系保留 `candidate / active / archived`；归档/删除需要确认。

### 6.3 Capability / Skill

```text
CapabilityPage
├── WorkspaceScopeSelector
├── SkillSummaryList (name/description/status only)
├── SkillEditor (bounded fields)
└── SkillErrorState / EmptyScopeState
```

页面只显示受注册 workspace 约束的摘要；不读取 Skill body 或 Host globals。删除操作必须绑定明确的 `skillId/name`，不能默认取列表第一项。

### 6.4 Memory

```text
MemoryPage
└── UnavailableCard
    ├── reason: memory-mvp-not-connected
    ├── no fake submit controls
    └── future route placeholder
```

Memory Runtime route 接通前，页面不得显示保存、撤销或会话提炼按钮。

### 6.5 Body / Live2D

```text
BodyPage
├── PresentationStatusCard
├── EnableToggle
└── RendererError / Retry

Shell.overlay
└── Live2DRenderer
```

页面切换、模块禁用、初始化失败和 refresh 竞态都必须调用 renderer destroy；旧 renderer 不能继续更新 DOM 或 canvas。

## 7. 崩溃隔离与状态机

### 7.1 Runtime 注入

`state` capability 不得直接访问 `ctx.systemPrompt`。必须使用 `ctx.inject(['systemPrompt'], callback)`；服务缺失时跳过可选 prompt modifier。该行为由 `test/state-injection.test.js` 固化。

### 7.2 Client 页面状态

每个页面使用同一状态形状：

```text
idle → loading → ready
              └→ error → retrying → ready | error
```

页面级 error 不改变 `activePage`，不卸载 SidebarNavigation，不触发全局 unmount。全局 status refresh 失败只更新 Header 的 retry 状态。

### 7.3 Live2D 生命周期

```text
disabled
  └─ enable → initializing → ready
                    ├──────→ error → retrying
                    └──────→ disabled (destroy)
```

每次状态转换先销毁过期实例，再创建新实例；旧请求返回不能覆盖新 toggle。

## 8. 文件与测试映射

| 契约 | 实现文件 | 验收 |
|---|---|---|
| 页面 ID 和顺序 | `src/client/shared/constants.js` | `client.test.js` navigation |
| 侧栏 aria/键盘/reduced-motion | `features/navigation/index.js` | navigation accessibility/layout tests |
| 页面异常局部化 | `shared/api.js`、`app/runtime.js` | page failure regression |
| Mind 治理链和确认 | `features/mind/index.js` | client governance tests |
| Skill workspace/target guard | `features/capability/index.js` | native admin/client tests |
| Memory unavailable | `features/memory/index.js` | runtime-compose/client tests |
| Live2D overlay lifecycle | `features/body/index.js` + renderer source | body lifecycle/client tests |
| 可选 systemPrompt 注入 | `src/runtime/state/index.js` | `state-injection.test.js` |

## 9. 实施与验收顺序

1. 先复现并固定 runtime 注入崩溃：state injection test、runtime entry test。
2. 为 SidebarNavigation 增加未知 page ID、页面请求失败、点击切页不卸载 Shell 的回归测试。
3. 实现 `shared/api.js` 和统一页面状态机，再逐页迁移 feature，不先改视觉细节。
4. 按第 5 节参数重做壳层和页面卡片布局。
5. 运行 Client 全量测试、Live2D 构建、所有源文件语法检查和 `git diff --check`。
6. 在 DSH 插件页验证：插件可加载、侧栏可点击、页面错误可重试、Live2D 可启停。

## 10. 待审阅决策

请确认以下事项后再开始第 2–6 步：

- 是否接受固定八页和上述四组导航分组；
- 是否接受 Mind 页面将证据、统一治理规则、AGENTS.md 作为首要治理链；
- 是否接受 Memory 在 Runtime 接通前仅显示 unavailable 边界卡；
- 是否接受所有页面请求统一走 `shared/api.js`，不允许 feature 直接操作 fetch 细节。
