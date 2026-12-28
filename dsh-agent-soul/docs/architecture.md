# Agent Soul 架构

本文描述 `dsh-agent-soul` 当前的代码组织和 capability 边界。它回答“代码放在哪里、谁拥有数据、入口如何装配”；六模块的产品语义和长期契约见 [`agent-soul-spec.md`](agent-soul-spec.md)。

## 1. 包结构

```text
dsh-agent-soul/
├── index.js                         # bundle 公开入口
├── client.js                        # Client 生成产物
├── cordis.patch.yml                 # DSH bundle / Client 装配声明
├── package.json                     # package、engine、files、Client manifest
├── locale/                          # Client 多语言资源
├── scripts/
│   └── build-live2d-renderer.mjs    # Live2D 构建脚本
├── src/
│   ├── runtime/                     # runtime，按 capability 组织
│   │   ├── index.js                 # runtime 组合入口
│   │   ├── common/                  # 公共边界，按依赖方向拆分
│   │   │   ├── vocabulary/          # 纯模块词汇，零运行时依赖
│   │   │   ├── projection/          # 跨 capability 只读投影
│   │   │   └── admin/               # 跨 capability 管理 API
│   │   ├── identity/                # 灵性体
│   │   ├── state/                   # 以太体
│   │   ├── capability/              # 星光体；DSH 能力的独立边界
│   │   ├── mind/                    # 心智体和 profile storage
│   │   └── memory/                  # 记忆体；Memory MVP 的独立边界
│   └── client/
│       ├── app/                     # loader、页面和 slot 装配
│       ├── shared/                  # Client 共享常量
│       └── features/                # navigation、memory、body 等 UI feature
│           └── body/                # 肉身体 Live2D renderer 输入
├── src.legacy/                      # 仅迁移参考；不执行、不构建、不发布
├── docs/                            # 架构和设计文档
└── test/                            # runtime、Client、迁移和布局测试
```

`capability/index.js`、`memory/index.js` 和 `body/index.js` 是能力边界入口。`common/vocabulary`、`common/projection` 和 `common/admin` 提供稳定的只读投影与管理协议；`common/modules.js`、`common/status-cache.js` 仍是迁移期兼容实现，业务状态不在 common 持有。`src.legacy/` 不是入口。

## 2. 六个 capability

六个 canonical ID 在 [`src/runtime/common/vocabulary/index.js`](../src/runtime/common/vocabulary/index.js) 中定义；[`src/runtime/common/modules.js`](../src/runtime/common/modules.js) 仍提供迁移期兼容实现。模块状态和兼容别名由 common 统一投影，但业务所有权属于各自 capability。

| ID | capability 目录 | 当前职责 | 不拥有 |
|---|---|---|---|
| `identity` | [`src/runtime/identity/`](../src/runtime/identity/) | 默认身份和表达基调 | 项目规则、Skill、会话历史 |
| `state` | [`src/runtime/state/`](../src/runtime/state/) | 精力、心情、语气、恢复和状态查询 | 长期记忆、治理规则 |
| `capability` | [`src/runtime/capability/`](../src/runtime/capability/) | DSH Skill/MCP 能力的 Soul 边界与投影约定 | 第二个 registry、MCP 配置所有权 |
| `mind` | [`src/runtime/mind/`](../src/runtime/mind/) | rules、constraints、evidence、concept、relation 治理 | 完整 transcript、会话 Memory |
| `memory` | [`src/runtime/memory/`](../src/runtime/memory/) | 独立 Memory MVP schema/store/routes 边界 | rules/constraints、完整 transcript、自动晋升；Runtime 接线当前 pending |
| `body` | [`src/client/features/body/`](../src/client/features/body/) | 独立 Live2D overlay 和交互载体 | emotion、rules、memory 持久化 |

兼容别名 `skills`、`rules`、`constraints`、`live2d` 只在公共边界解析，内部状态和 status API 使用 canonical ID。

## 3. 所有权规则

### 3.1 `common` 按依赖方向拆分

`common` 不是业务能力，也不是新的组合层。它只承载真实跨 capability 复用的协议和适配器，并按依赖方向分为三层：

| 子层 | 允许职责 | 不应承担 |
|---|---|---|
| `vocabulary/` | canonical module IDs、legacy aliases、稳定的公共枚举和轻量契约 | storage、HTTP、具体 capability 状态 |
| `projection/` | status、Skill、治理证据和其他跨 capability 只读读模型 | 写入、审批、registry 所有权、业务生命周期 |
| `admin/` | 模块开关、`AGENTS.md`、项目 Skill 管理、连接鉴权和公共管理路由 | rules/constraints 的内部治理状态、Memory、第二个 registry |

当前过渡映射如下：

- [`common/modules.js`](../src/runtime/common/modules.js) → `common/vocabulary/modules.js`；
- [`common/status-cache.js`](../src/runtime/common/status-cache.js) → `common/projection/cache.js`；
- 原 `common/api.js` 已不在当前 `src`，对应能力按现有调用点迁入 `common/projection/*`、`common/admin/*` 或 capability 私有边界。

迁移期兼容文件仍可能被实际调用；上述新目录已存在，但仍有 Runtime/Client 接线工作并行进行，文档不把尚未由组合入口注册的能力写成已发布功能。

common 可以组合和投影 capability，但不能持有 capability 的业务状态：

- 不保存 Skill 正文或 MCP 配置；
- 不复制 `AGENTS.md` 成另一套生效规则；
- 不把 Memory 字段塞进 rules/constraints；
- 不实现某个模块的内部生命周期。

### 3.2 `capability` 独立边界

[`src/runtime/capability/index.js`](../src/runtime/capability/index.js) 先表达星光体的 ownership：能力由 DSH 原生 registry 持有，Soul 只做摘要投影和项目 Skill 的原生入口。

当前实际能力流是：

```text
DSH skills registry ──summary projection──> Agent Soul star page
DSH native Skill path ──CRUD entry────────> Agent Soul star page
DSH MCP component ──not owned────────────> DSH native MCP UI
```

未来增加 capability 子模块时，必须放在 `src/runtime/capability/` 下，并通过公开 capability 入口和 `common/projection` 接入 Client；管理写操作通过 `common/admin` 的稳定 API 暴露。不得建立第二个 Skill registry 或 MCP 配置存储。

### 3.3 `memory` 独立边界

[`src/runtime/memory/index.js`](../src/runtime/memory/index.js) 是记忆体的独立入口。Memory MVP 的独立 store/model/handler 只允许一条有界记录，不扫描完整 transcript，也不把记忆自动注入 prompt；但这些模块尚未由 runtime 组合入口接线，公开 API 和会话触发仍为 **pending**。接线完成后，记录支持读取和撤销，且不会自动晋升为 rule、constraint、identity 或项目指令。

Memory MVP 记录背景、决定、进度、未完成事项和有限上下文，并附带来源、时间、范围和撤销信息：

```text
memory record
├── background
├── decisions
├── progress
├── incomplete
├── context
├── source
├── createdAt
├── scope
└── revokedAt
```

Memory 只能在该 capability 内增加独立 schema、来源、时间、范围和撤销策略：

```text
src/runtime/memory/
├── index.js          # capability 入口
├── model.js          # MVP memory schema
├── store.js          # MVP 持久化
└── routes.js         # MVP 读取、写入和撤销 API
```

实际边界文件为 [`src/runtime/memory/model.js`](../src/runtime/memory/model.js)、[`src/runtime/memory/store.js`](../src/runtime/memory/store.js) 和 [`src/runtime/memory/routes.js`](../src/runtime/memory/routes.js)，并由 [`src/runtime/memory/index.js`](../src/runtime/memory/index.js) 导出。它们已实现独立记录模型、持久化 store 和 HTTP handler，但当前 [`src/runtime/index.js`](../src/runtime/index.js) 尚未创建 store 或注册 Memory route，status 仍为 unavailable；Runtime 接线和真实 storage 接入是 **pending**。Memory 不能复用 `mind` 的 rule/constraint 字段，也不能保存完整 transcript。

## 4. Runtime 组合

[`index.js`](../index.js) 是 bundle 的公开入口；[`src/runtime/index.js`](../src/runtime/index.js) 是 runtime 组合入口。组合入口只负责连接 capability，不承载所有业务细节：

1. 获取并校验 DSH 注入的 `storageDomain`，打开 `dsh_agent_soul` domain；
2. 创建 canonical module accessors，并把当前 mind 数据写回 domain global；
3. 装配 identity、state、capability boundary 和 mind stores；
4. 注册当前已实现的 status/modules routes，并提供 identity/state/capability/mind/status 服务；
5. dispose 时清理 state、已注册 routes 和 domain 资源。

Mind 的独立 route/tools 接线和 Memory store/route 接线尚未在该组合入口完成，均为 **pending**；不得把 `src/runtime/mind/routes.js` 或 `src/runtime/memory/routes.js` 的存在误写成已注册的运行时 API。

缺少 `storageDomain` 时必须明确启动失败，不回退到未隔离的文件存储。Memory MVP 必须使用独立 schema、独立持久化记录和撤销状态；当前 `memory` 只参与 canonical status/unavailable 投影，独立模块文件已存在但接入前不能宣称 Memory 可用。

## 5. Runtime capability 目录

### identity

[`src/runtime/identity/persona.js`](../src/runtime/identity/persona.js) 负责运行时默认身份和表达基调，并向 `systemPrompt` 提供 identity layer。当前没有独立身份档案编辑 API。

### state

[`src/runtime/state/`](../src/runtime/state/) 负责进程内状态：

- [`emotion.js`](../src/runtime/state/emotion.js)：状态模型和变化逻辑；
- [`src/runtime/state/index.js`](../src/runtime/state/index.js)：状态创建、注入和事件适配；
- `check_emotion`：只读查询；
- systemPrompt modifier：有限状态表达。

state 不是 Memory，也不是长期用户偏好。跨 profile 或重载时不能复用其他 profile 的 state。

### mind

[`src/runtime/mind/`](../src/runtime/mind/) 按职责分层：

| 子域 | 文件 | 责任 |
|---|---|---|
| stores | `rule-store.js`、`constraint-store.js`、`evidence-store.js`、`concept-store.js`、`relation-store.js` | rules、constraints、evidence、concepts、relations 的有界存储 |
| agents | `agents.js` | 约束批准、撤销及 `AGENTS.md` 写入边界 |
| routes/tools | `routes.js`、`tools.js` | Mind 管理 handler 和工具适配；由组合入口注册仍 pending |
| extraction | `extraction.js` | 仅提供有界、用户确认后的 callback factory；没有自动或手动 extraction provider，provider 注入与组合入口接线 pending |

Mind 的数据流是：

```text
typed evidence
      ├── constraint candidate ──人工审核──> AGENTS.md
      └── rule/concept/relation candidate ──人工审核──> active / archived
```

自动捕获只积累 typed evidence；当前没有自动或手动 extraction provider，定时任务也不会自行扫描 transcript 或生成候选。`extraction.js` 只在外部注入候选生成器、用户明确确认、并提供受限 evidence IDs/scope/context 后运行 callback factory；它只产生待审核候选，不拥有审批权。provider 注入和 Runtime 接线仍为 **pending/unavailable**。只有用户明确选择候选 ID 并确认长期化，才允许写入全局 `AGENTS.md`。`checkCommand` 只展示，不执行。

### capability

星光体的 runtime 入口是 [`src/runtime/capability/index.js`](../src/runtime/capability/index.js)。它目前是 ownership boundary，不复制 DSH registry。当前文件提供 DSH-native registry 的摘要投影辅助；Client 的 Skill CRUD 适配仍处于并行迁移阶段，尚未能从当前组合入口确认完整接线，标为 **pending**，不再引用已移除的旧公共 API 文件。

目标依赖方向为：

```text
runtime/capability/
        │
        ├── DSH native skills / MCP
        └── common/projection + common/admin
```

`capability` 可以拥有 DSH 能力的适配逻辑，但不拥有 DSH registry 本身；`common` 只能消费它公开的摘要或管理契约，不能深入导入 capability 私有实现。

### memory

记忆体的 runtime 入口是 [`src/runtime/memory/index.js`](../src/runtime/memory/index.js)。Memory MVP 的 model/store/routes 已实现，要求记录带来源、时间、范围和撤销信息；但当前 runtime 尚未创建并注入 store，也未注册公开 Memory API，因而 status 仍 unavailable。Client 只能通过公开 Memory API 读取和撤销，不能直接访问 storage；API 接线和会话提炼触发仍为 **pending**，不得在 `mind` 中绕过该边界。

## 6. Client 入口与 capability 映射

[`src/client/app/runtime.js`](../src/client/app/runtime.js) 是 Client 构建输入，根部 [`client.js`](../client.js) 是随包提交的生成产物。Client 注册：

- `main`：Agent Soul 主面板；
- `sidebar.panellist`：侧栏入口；
- `shell.overlay`：独立 Live2D overlay，ID 为 `agent-soul-live2d`。

页面顺序：

```text
overview → identity → state → mind → star → memory → body → settings
```

Client capability 映射如下：

| 页面/区域 | capability | 访问方式 |
|---|---|---|
| identity | `identity` | status/systemPrompt 投影 |
| state | `state` | status 和情绪查询 |
| mind | `mind` | rules/constraints/evidence HTTP API |
| star | `capability` | Skill 摘要和项目 Skill 原生 CRUD |
| memory | `memory` | 当前为 unavailable projection；Client 页面已存在，公开 route 接线 pending |
| body/overlay | `body` | status 快照和 `shell.overlay` |
| settings | common | 模块 enabled 管理 |

页面只调用公开管理 API，不直接访问 storage domain。`body` overlay 只读 `/agent-soul/status`，不写入治理 API。

## 7. 数据真源与公共数据边界

### DSH 原生真源

- Skill registry：DSH `skills` service；Soul 只做摘要投影和项目 Skill 原生入口；
- MCP：DSH 原生 MCP 组件；Soul 不保存第二份配置；
- `AGENTS.md`：全局或工作区原生文件是实际生效的治理约束真源。

### Agent Soul profile domain

- rules、concepts、relations 和 evidence groups；
- 全局/工作区 constraint candidates；
- 迁移来源和规则生命周期元数据；
- 未来的独立 Memory state，不在当前 domain 中创建会话记忆表。

所有写入经由 runtime 公共边界，接受长度限制、路径安全、连接/同源约束和版本保护。Client 不直接访问 storage domain。公共管理 API 的实现归 `common/admin`；Mind 的规则和约束路由仍归 `mind`，不能因为共享 HTTP helper 就把 Mind 状态搬到 common。

## 8. DSH 扩展点和数据流

```text
DSH session / tool / timer event
              │
              ├── state adapter ──> check_emotion / systemPrompt modifier
              │
              ├── mind capture ──> typed evidence / candidates
              │                          │
              │                          └── user approval ──> AGENTS.md or lifecycle state
              │
              └── status projection ──> overview / module pages / body overlay
```

使用的扩展点：

- bundle patch 和 runtime composition；
- tools：情绪查询、规则/约束治理和提案操作；
- systemPrompt：身份层、有限状态层和已确认治理来源；
- events：消息、工具成功/失败和生命周期变化；
- schedule：预留上海时区午夜的有界提炼任务；当前没有 extraction provider，调度/接线为 pending；
- Client slots：`main`、`sidebar.panellist`、`shell.overlay`。

## 9. 构建与包边界

`package.json` 的 `files` 白名单包含公开入口、生成后的 `client.js`、源码、locale、架构文档和构建脚本。Client 源码修改后必须运行：

```sh
pnpm run build:live2d
```

仓库级检查：

```sh
node scripts/check-workspace.mjs
node scripts/check-packages.mjs
```

插件测试：

```sh
pnpm test
```

在受限 Windows 沙箱中，Node test runner 可能因 `spawn EPERM` 无法启动；这表示测试进程未能运行，不代表业务断言失败或通过。

## 10. 相关文档

- 产品和模块契约：[`agent-soul-spec.md`](agent-soul-spec.md)
- 用户入口和安装说明：[`README.md`](../README.md)
- 静态治理页面框架：[`governance-wireframe.html`](governance-wireframe.html)
