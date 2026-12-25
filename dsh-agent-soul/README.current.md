# dsh-agent-soul

Agent Soul 是一个面向 DeepSeek Harness 的 Agent 管理 bundle。它把运行时状态、规则治理、Skill 入口和 Live2D 外在载体放进同一个面板，但不替代 DSH 原生的 Skill、MCP 或 `AGENTS.md` 机制。

> 本文描述当前源码已经提供的能力和明确限制，不把未来规划当作已实现功能。

## 当前状态

| 能力 | 状态 |
|---|---|
| 六模块状态投影与模块开关 | 已实现 |
| 进程内精力、心情、语气和恢复 | 已实现 |
| 规则、约束、证据、概念、关系治理 | 已实现 |
| `AGENTS.md` 受控读取和 CAS 写入 | 已实现 |
| 原生 Skill 摘要与项目 Skill 管理 | 已实现 |
| Live2D 独立悬浮层 | 已实现，依赖网络、WebGL 和外部模型许可 |
| 身份档案编辑与持久化 | 当前未实现；使用运行时提供的默认身份 |
| 会话记忆体 | 当前未实现 |
| Soul 面板内 MCP 管理 | 当前未接入 |
| Live2D 位置/缩放配置 | 当前未开放 |

## 六个模块

六个 canonical ID 在 [`src/runtime/common/modules.js`](src/runtime/common/modules.js) 中统一定义：

| 模块 | ID | 当前职责 |
|---|---|---|
| 灵性体 | `identity` | 提供运行时默认身份和表达基调；当前没有独立身份档案编辑 API |
| 以太体 | `state` | 进程内精力、心情、当前语气和空闲恢复 |
| 星光体 | `capability` | 展示 DSH 原生 Skill 摘要，提供项目 Skill 创建/编辑/删除入口 |
| 心智体 | `mind` | 规则、约束、证据、概念和关系的候选治理 |
| 记忆体 | `memory` | 模块边界已保留，但会话压缩记忆尚未实现，始终不可用 |
| 肉身体 | `body` | 独立 Live2D overlay 和载入状态 |

旧配置/API 名称 `skills`、`rules`、`constraints`、`live2d` 仅作为兼容别名使用。面板的总览和设置是入口页面，不是额外模块。

## 面板

Client 注册两个管理入口和一个独立悬浮层：

- `main`：Agent Soul 主面板；
- `sidebar.panellist`：侧栏入口；
- `shell.overlay`：独立 Live2D overlay，ID 为 `agent-soul-live2d`。

面板页面顺序为：

1. 总览
2. 灵性体
3. 以太体
4. 心智体
5. 星光体
6. 记忆体
7. 肉身
8. 设置

设置页只管理模块开关。关闭模块会停止对应的捕获、注入或展示，但不会删除已有治理数据。

## Host 与持久化

Host 入口是 [`src/runtime/index.js`](src/runtime/index.js)。启动时它：

1. 要求 DSH 提供 profile context 和 `storageDomain`；缺失时明确启动失败；
2. 打开 profile-scoped Agent Soul domain；
3. 组合状态、规则、约束、Skill 摘要和 HTTP 路由；
4. 将 rules 和 constraints 持久化到同一个 domain；
5. 关闭时等待尚未完成的持久化操作。

持久化与旧数据迁移逻辑位于 [`src/runtime/mind/profile.js`](src/runtime/mind/profile.js)。旧 `dsh-rule-memory` 规则和 `dsh-emotion-soul` 约束可以作为迁移输入；domain 已有状态优先，不会被旧文件覆盖。

## 心智体治理

心智体的真实存储和 API 由以下文件负责：

- [`src/runtime/mind/rule-store.js`](src/runtime/mind/rule-store.js)：规则、概念、关系和证据组；
- [`src/runtime/mind/constraint-memory.js`](src/runtime/mind/constraint-memory.js)：全局/工作区约束；
- [`src/runtime/mind/rules-http.js`](src/runtime/mind/rules-http.js)：规则、证据、概念和关系 HTTP 路由；
- [`src/runtime/mind/constraints-http.js`](src/runtime/mind/constraints-http.js)：约束路由；
- [`src/runtime/common/api.js`](src/runtime/common/api.js)：状态投影、`AGENTS.md` 和工作区 Skill 的受控入口。

治理链在面板中按以下顺序呈现：

1. **证据组**：保存类型、文本、来源和出现次数的结构化证据；
2. **约束候选**：区分全局与工作区范围，候选不会自动生效；
3. **规则、概念和关系候选**：由人工审核、启用或归档；当前没有独立的 `principle` 数据模型；
4. **`AGENTS.md`**：原生指令文件是唯一真正生效的治理约束真源。

证据正文按条目限长，但证据组总数不截断，历史来源和出现次数会随存储保留。

### `AGENTS.md` 写入边界

- 读取失败或文件不存在时，状态接口仍可返回有限投影；
- 文档内容有大小限制；
- 已存在文件要求提交读取版本，版本变化时拒绝覆盖；
- 缺失文件只允许在目标仍不存在时创建；
- 面板提供全局和工作区文档的受控编辑；
- 写入的规则块带有规则 ID，可按 ID 撤销；
- `checkCommand` 只展示，不执行。

### 候选与自动提炼

- `rule_memory_propose` 只创建或更新候选，不激活规则；
- 自动捕获只累积 typed evidence，不自动创建或晋升规则候选；
- tool failure 捕获默认关闭；
- 每日任务使用 `00:00 Asia/Shanghai` 注册一个有界的 Agent 提炼任务；
- 定时任务只提案，不自动启用候选、不自动晋升规则、不归档证据，也不扫描原始会话历史；
- 只有用户明确选择候选 ID 并确认长期化时，才允许把规则写入全局 `AGENTS.md`。

当前已知缺口：规则成功写入 `AGENTS.md` 后，提炼流程会返回 `promoted` 并写入标记，但尚未可靠地把原 storage 候选更新为 `archived`。因此面板中的候选生命周期仍需后续修复。

## Skill 与 MCP 边界

星光体读取 DSH 原生 `skills` registry，只展示 Skill 摘要，并在 DSH 原生项目 Skill 位置提供创建、编辑和删除入口。

Soul 不：

- 复制 Skill 正文；
- 建立第二个 Skill registry；
- 保存另一份 MCP 配置；
- 伪造 MCP 连接状态；
- 在面板中管理 MCP 连接、启停或工具发现。

MCP 仍由 DSH 原生组件负责，当前没有接入 Agent Soul 面板。

## Live2D 肉身体

Live2D renderer 由 [`src/client/features/body/renderer/runtime.source.js`](src/client/features/body/renderer/runtime.source.js) 构建，并内联到根部 [`client.js`](client.js)。overlay：

- 通过 `shell.overlay` 独立注册，不嵌入管理面板内容流；
- 读取 `/agent-soul/status` 的 body 状态快照；
- 支持加载超时、失败状态、Retry、销毁清理；
- 支持 pointer 拖动、viewport 限制、方向键移动、隐藏/恢复和 canvas gaze/tap；
- 不写入治理数据，也不拥有 Agent 状态、规则或记忆。

模型从外部 GitHub 地址加载，因此运行需要网络、浏览器 WebGL 和可用的跨域资源。发布或再分发前必须核实示例模型素材和 Cubism Core 的许可条款。当前没有面板配置模型位置、缩放或固定布局的入口。

## 目录与架构真源

| 内容 | 真源 |
|---|---|
| canonical 模块与兼容别名 | [`src/runtime/common/modules.js`](src/runtime/common/modules.js) |
| Host 组合与生命周期 | [`src/runtime/index.js`](src/runtime/index.js) |
| 状态、情绪和约束工具 | [`src/runtime/state/host.js`](src/runtime/state/host.js)、[`src/runtime/state/emotion.js`](src/runtime/state/emotion.js) |
| 状态、文档和 Skill 管理 API | [`src/runtime/common/api.js`](src/runtime/common/api.js) |
| 规则与证据存储 | [`src/runtime/mind/rule-store.js`](src/runtime/mind/rule-store.js) |
| 规则提炼和自动捕获 | [`src/runtime/mind/extraction.js`](src/runtime/mind/extraction.js)、[`src/runtime/mind/rules.js`](src/runtime/mind/rules.js) |
| Client 面板和 overlay 注册 | [`src/client/app/runtime.js`](src/client/app/runtime.js) |
| Live2D 构建输入 | [`src/client/features/body/renderer/runtime.source.js`](src/client/features/body/renderer/runtime.source.js) |
| 架构导览 | [`docs/architecture.html`](docs/architecture.html) |

[`docs/governance-wireframe.html`](docs/governance-wireframe.html) 是静态页面框架稿，不连接 API，不代表运行中的面板实现。

## 从旧插件迁移

在同一个 DSH profile 中迁移时：

1. 停用或移除旧的 `dsh-emotion-soul`、`dsh-rule-memory` bundle，避免重复注册同名工具；
2. 安装并启用 `dsh-agent-soul`；
3. 首次启动时允许 Agent Soul 导入旧规则和约束数据；
4. 迁移后，以原生 `AGENTS.md` 作为新的生效约束来源。

旧数据路径和新 domain 由 [`src/runtime/mind/profile.js`](src/runtime/mind/profile.js) 负责兼容。旧文件不会被静默删除；旧插件的进程内情绪状态和插件包内自定义 `soul.json` 不会自动迁入。

## 安装

从本 monorepo 的 Git 仓库安装时使用固定 commit 和插件路径：

```sh
dsh plugin --profile web add \
  "github:<owner>/<repo>#<完整 commit>&path:/dsh-agent-soul"
```

插件要求 DSH `0.3.0-rc.2` 或兼容的后续 `0.3.x`。

## 开发与验证

在 `dsh-agent-soul` 目录执行：

```sh
pnpm run build:live2d
pnpm test
```

仓库级检查：

```sh
node scripts/check-workspace.mjs
node scripts/check-packages.mjs
```

`pnpm test` 使用 Node test runner 串行运行 `test/*.test.js`。在受限 Windows 沙箱中，如果出现 Node `spawn EPERM`，表示测试进程无法启动，不能当作业务断言失败或测试通过。

源码修改后必须重新运行 `pnpm run build:live2d`，因为根部 [`client.js`](client.js) 是随包提交的生成产物。
