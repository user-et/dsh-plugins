# dsh-agent-soul 当前说明

`dsh-agent-soul` 是一个 DSH bundle，把 Agent 的身份、运行状态、能力入口、心智治理、会话记忆和交互载体放在同一套 capability 边界中管理。

六个 canonical capability：

```text
identity   灵性体   稳定身份与表达基调
state      以太体   进程内精力、心情和当前语气
capability 星光体   DSH Skill 摘要与项目 Skill 原生入口
mind       心智体   规则、约束、概念、关系和证据治理
memory     记忆体   会话提炼后的 Memory MVP
body       肉身体   Live2D overlay 和交互载体
```

总览、设置和治理链是产品入口，不构成新的 capability。

## 当前边界

Agent Soul 只投影和管理自己拥有的内容，不复制 DSH 原生真源：

| 数据 | 真源 |
|---|---|
| Skill | DSH 原生 Skill registry |
| MCP | DSH 原生 MCP 组件 |
| 项目治理指令 | 原生全局/工作区 `AGENTS.md` |
| rules、constraints、concepts、relations、evidence | Agent Soul profile-scoped storage domain |
| Memory MVP | Agent Soul 独立 memory schema 和记录 |
| Live2D 载体 | Agent Soul Client overlay |

Soul 不建立第二个 Skill registry，不保存第二份 MCP 配置，也不把 `AGENTS.md` 内容复制成另一套生效规则。

## 六个 capability

### Identity

提供默认身份、角色描述、表达基调和身份层 prompt 内容。当前使用默认身份，尚未提供完整的身份档案编辑和持久化 API。Identity 不保存项目规则、Skill 流程、用户长期偏好或 transcript。

### State

维护进程内的精力、心情、当前语气和恢复计时器，并提供 `check_emotion` 查询。State 是运行时状态，不是长期记忆、用户偏好或项目规则；跨 profile 或插件重载时不能泄漏状态。

### Capability

展示 DSH 原生 Skill 摘要，并提供项目 Skill 的原生创建、编辑和删除入口。

- 不复制 Skill 正文；
- 不建立第二个 Skill registry；
- 不管理 MCP 连接、配置、启停或工具发现；
- MCP 继续由 DSH 原生 MCP 组件负责；
- 关闭 capability 只影响 Soul 的展示和入口，不关闭 DSH 原生能力。

当前 runtime 入口为 [`src/runtime/capability/index.js`](src/runtime/capability/index.js)。实际 DSH Skill 适配仍处于公共 API 过渡阶段，目标是逐步收拢到 capability 边界。

### Mind

管理带来源的 typed evidence、constraint candidate、rule candidate、concept、relation 以及 active/archived 生命周期。

治理链为：

```text
用户纠正 / 明确提案 / 有界提炼
                ↓
          typed evidence
          ├── constraint candidate ──人工审核──> AGENTS.md
          └── rule/concept/relation candidate
                                      ──人工审核──> active / archived
```

自动捕获只累积 typed evidence，不自动创建或晋升规则。只有用户明确选择候选 ID 并确认长期化，才允许写入全局或工作区 `AGENTS.md`。写入使用版本保护、长度限制和安全路径检查；失败时保留候选。

当前没有自动或手动的 extraction provider；定时任务和普通请求不会自行扫描 transcript 或生成候选。代码中的 extraction callback factory 只有在外部显式注入候选生成器、收到用户确认并限定 evidence ID、scope 和上下文上限后才可运行；该注入与 Runtime 接线仍为 **pending/unavailable**，不能把 factory 的存在描述为已提供提炼能力。

### Memory MVP

Memory MVP 在每个会话完成提炼后写入一条有界记录，记录：

```text
memory record
├── background       # 项目或任务背景摘要
├── decisions        # 本次会话确认的决定
├── progress         # 已完成或当前进度
├── incomplete       # 未完成事项
├── context          # 跨会话恢复所需的有限上下文
├── source           # 来源会话、提炼批次或用户确认
├── createdAt        # 记录时间
├── scope            # global / workspace / session
└── revokedAt        # 撤销时间；未撤销时为空
```

MVP 保持扁平，不引入向量检索、自动关联或完整 transcript。Memory 记录可以读取、写入和撤销，但不能：

- 复用 rules/constraints 字段；
- 自动升级为规则、约束或身份；
- 绕过用户确认写入长期身份或项目指令；
- 把完整会话正文作为 Memory 保存。

Memory MVP 的独立 schema、store 和 routes 已位于 [`src/runtime/memory/`](src/runtime/memory/)，但尚未由 [`src/runtime/index.js`](src/runtime/index.js) 接入运行时；当前 status 仍报告 `available: false`，Memory route 尚未注册，Runtime 接线和真实持久化接入为 **pending**。Client 的 Memory 页面已存在，但在 route 接线完成前不能视为可用能力。

### Body

通过 DSH `shell.overlay` 注册独立 Live2D overlay，负责模型加载、错误重试、拖动、隐藏、恢复和键盘移动。Body 只读取有限状态快照，不拥有 emotion、rules、memory 或 Skill，也不直接写治理 API。

## Runtime 和公共层

[`src/runtime/index.js`](src/runtime/index.js) 是唯一 runtime 组合层，负责连接 capability、注入依赖、挂载生命周期和注册 DSH 扩展点。它不拥有某个 capability 的业务状态。

公共层按依赖方向组织：

```text
src/runtime/common/
├── vocabulary/   # canonical IDs、aliases 和稳定轻量契约
├── projection/   # status、Skill、治理证据等只读读模型
└── admin/        # 模块开关、AGENTS.md、Skill 管理和写入保护
```

当前源码仍有部分公共逻辑位于 [`src/runtime/common/modules.js`](src/runtime/common/modules.js) 和 [`src/runtime/common/status-cache.js`](src/runtime/common/status-cache.js)；它们与已经存在的 `common/vocabulary`、`common/projection`、`common/admin` 并存，属于迁移期兼容实现。`common/api.js` 已移出当前 `src`，不得再作为现行路径引用。Runtime 的最终收拢状态以当前并行变更完成后的代码为准，无法从现状确认的项标为 **pending**。

依赖规则：

- `vocabulary` 不依赖 storage、HTTP 或具体 capability；
- `projection` 只产生跨 capability 读模型，不执行写入或审批；
- `admin` 只提供跨 capability 的公共管理 API；
- Mind 自己拥有 rules/constraints 的内部治理 API；
- `common` 不拥有 Skill registry、MCP 配置或 Memory 数据；
- Client 不直接访问 storage domain。

## Client 面板

Client 页面顺序为：

```text
overview → identity → state → mind → star → memory → body → settings
```

Client 负责导航、状态展示、用户明确触发的提案/审核/编辑/删除、键盘与焦点管理、reduced-motion、loading/error 状态以及 Live2D overlay。

当前 Client 由 [`src/client/app/runtime.js`](src/client/app/runtime.js) 组合，并按 `client/shared`、`client/features/navigation`、`client/features/memory` 与 `client/features/body` 分层；Body renderer 源码位于 [`src/client/features/body/renderer/runtime.source.js`](src/client/features/body/renderer/runtime.source.js)。Client 不直接导入 runtime 私有实现，只通过公开状态和管理 API 工作；Memory 页面已实现 UI，但对应 runtime route 接线仍为 **pending**。

## 数据与安全要求

- 所有会话、工具和文件输入都视为不可信数据；
- `checkCommand` 只显示，不执行；
- `AGENTS.md` 写入必须携带读取版本；
- 全局和工作区路径必须经过安全解析；
- 候选不能因为重复观察自动升级；
- 定时提炼只读取有界、来源关联的上下文；
- 模块关闭时停止捕获和注入，保留已有数据并报告状态；
- 缺少 `storageDomain` 时明确启动失败，不回退到未隔离的文件存储；
- 外部 Live2D 模型发布前必须核对来源、CORS、版权和 Cubism Core 许可。

## 安装

从 monorepo Git 仓库安装时使用固定 commit 和插件目录：

```sh
dsh plugin --profile web add \
  "github:<owner>/<repo>#<完整 commit>&path:/dsh-agent-soul"
```

插件要求 DSH `0.3.0-rc.2` 或兼容的后续 `0.3.x`，Node `>=24.0.0`。

## 迁移旧插件

从 `dsh-emotion-soul` 或 `dsh-rule-memory` 迁移时：

1. 在同一个 DSH profile 中停用或移除旧 bundle，避免重复注册同名工具；
2. 安装并启用 `dsh-agent-soul`；
3. 首次启动时，旧规则和约束会导入当前 profile 的 Agent Soul storage domain；
4. 迁移完成后，新的长期约束应通过审核写入原生 `AGENTS.md`。

旧插件的进程内情绪状态不会持久化，旧插件包内的 `soul.json` 也不会自动迁入。

仓库中的 [`src.legacy/`](src.legacy/) 只保留旧源码以便迁移比对和人工参考。它不属于当前源码入口，不会被执行、构建或发布；新增实现和文档链接必须指向 `src/`，不得把 `src.legacy/` 当作运行时路径。

## 相关文档

- 产品设计契约：[docs/agent-soul-spec.md](docs/agent-soul-spec.md)
- 当前架构：[docs/architecture.md](docs/architecture.md)
- 原始用户入口：[README.md](README.md)
- 静态治理页面：[docs/governance-wireframe.html](docs/governance-wireframe.html)
