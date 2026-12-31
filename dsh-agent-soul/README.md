# dsh-agent-soul

`dsh-agent-soul` 是一个 DSH bundle，把 Agent 的身份、运行状态、能力入口、心智治理、会话记忆和交互载体放在同一套 capability 边界中管理。

六个 canonical capability：

```text
identity   灵性体   稳定身份与表达基调
state      以太体   进程内精力、心情和当前语气
capability 星光体   DSH Skill 摘要与项目 Skill 原生入口
mind       心智体   治理规则、概念、关系和证据治理
memory     记忆体   会话提炼后的 Memory MVP
body       肉身体   Live2D overlay 和交互载体
```

记忆体当前尚未接入 Runtime，仅保留 Memory MVP 的独立边界。

总览、设置和治理链是产品入口，不构成新的 capability。

## 当前边界

Agent Soul 只投影和管理自己拥有的内容，不复制 DSH 原生真源：

| 数据 | 真源 |
|---|---|
| Skill | DSH 原生 Skill registry |
| MCP | DSH 原生 MCP 组件 |
| 项目治理指令 | 原生全局/工作区 `AGENTS.md`（治理指令真源） |
| governanceRules、concepts、relations、evidence、extractions | Agent Soul profile-scoped storage domain |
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

- 全局摘要只读，包含用户级与内置 Skill；
- 项目 Skill 按注册 workspace 列出，并通过原生文件系统入口编辑；
- 不复制 Skill 正文；
- 不建立第二个 Skill registry；
- 不管理 MCP 连接、配置、启停或工具发现；
- MCP 继续由 DSH 原生 MCP 组件负责；
- MCP 尚未接入 Soul 管理面板；
- 关闭 capability 只影响 Soul 的展示和入口，不关闭 DSH 原生能力。

当前 runtime 入口为 [`src/runtime/capability/index.js`](src/runtime/capability/index.js)。实际 DSH Skill 适配仍处于公共 API 过渡阶段，目标是逐步收拢到 capability 边界。

### Mind

管理带来源的 typed evidence、统一治理规则候选（governance rule candidate）、concept、relation 以及审核/归档生命周期。

治理链为：

```text
用户纠正 / 明确提案 / 有界提炼
                ↓
          typed evidence
          ├── 治理规则候选 ──人工审核──> AGENTS.md（版本保护写入）
          ├── concept candidate ──人工审核──> active / archived
          └── relation candidate ──人工审核──> active / archived
```

治理规则统一了原来的 rule 与 constraint 两种候选：候选存于 Agent Soul，审核通过后写入全局或工作区 `AGENTS.md`，写入成功后归档。候选不能自动生效；写入使用版本保护、长度限制和安全路径检查，失败时保留候选。`checkRef` 只关联项目自己的测试/lint/检查器，检查代码不进 Agent Soul 存储。

证据不归档：原始证据完整保留，界面按提炼批次显示 `已提炼` / `待提炼`。审批写入后的治理规则显示 `已写入 AGENTS.md`，只有手动放弃的候选才显示 `已归档`；删除已写入规则前会先撤销 `AGENTS.md` 中的对应规则块，撤销失败则保留记录。新建治理规则使用右侧抽屉表单。

概念和关系属于语义知识层：概念是可复用的术语或实体，关系是概念之间的稳定联系；界面状态显示 `已确认`，表示人工审核通过，并可作为参考数据被检索注入。它们不参与规则执行，也不替代写入 `AGENTS.md` 的治理规则。知识层不等于 Memory：Memory 保存会话背景、决定、进度等有时间性的经历，知识层保存跨会话的术语和结构。

Mind 将概念和关系合并到「知识」页，并新增「本体」页管理 `conceptTypes` / `relationTypes`。本体定义关系允许的起点/终点概念类型，概念和关系实例必须通过校验；默认包含 `term / entity / action / state / policy` 等概念类型和 `related-to / supports / requires / requires-confirmation` 等关系类型。当前是轻量本体规范，不是 OWL/RDF 级推理系统；当前检索为简单文本匹配，不做向量检索。

提炼结果可以包含 `ontologyProposals`：LLM 可以提议新的概念类型或关系类型，提议只以 `candidate` 进入本体页，必须人工确认后才参与实例校验；未确认的类型不会被本次 concepts/relations 引用。本体页支持确认或归档候选类型。

运行时注册 `agent-soul-knowledge` 提示词段：读取当前用户消息，对已确认的概念和关系做简单文本匹配（ASCII 词元 + 中文二元组），最多注入 6 条、2400 字符，并明确标记为不可信参考数据；没有匹配时不注入。当前不检索证据，也不做向量检索。

自动捕获只累积 typed evidence（证据）记录，不会自动创建或晋升规则。证据历史完整保留，不按总数截断。只有用户明确选择候选 ID 并确认长期化，才会写入全局或工作区 `AGENTS.md`。

提炼通过 DSH LLM 服务生成：手动提炼由用户选择 evidence 并确认，定时提炼默认每 24 小时运行一次；两者共用同一提炼核心、候选校验、去重和持久化批次账本。定时任务只从尚未成功进入完成批次的 evidence 生成统一治理规则、概念和关系候选，不会自动启用或写入 `AGENTS.md`；没有新证据时不调用模型，失败批次不推进“已处理”，重叠运行会被拒绝。提炼不再产生新的 evidence，避免下一轮定时任务再次处理派生证据。提炼只读取有界的 evidence 上下文，不扫描原始会话历史。可通过 `extraction.provider/model` 显式指定模型，默认使用 DSH 当前默认模型；`extraction.enabled`、`intervalMs` 和 `maxEvidenceIds` 可配置。

Mind 的内部治理 API 统一位于 `/agent-soul/mind/...`：治理规则、证据、概念、关系都是 Mind 的一级资源，不再使用 `/agent-soul/rules` 或 `/agent-soul/constraints`。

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

- 复用治理规则或 evidence 字段；
- 自动升级为规则、约束或身份；
- 绕过用户确认写入长期身份或项目指令；
- 把完整会话正文作为 Memory 保存。

Memory MVP 的独立 schema、store 和 routes 已位于 [`src/runtime/memory/`](src/runtime/memory/)，但尚未由 [`src/runtime/index.js`](src/runtime/index.js) 接入运行时；当前 status 仍报告 `available: false`，Memory route 尚未注册，Runtime 接线和真实持久化接入为 **pending**。Client 的 Memory 页面已存在，但在 route 接线完成前不能视为可用能力。

### Body

通过 DSH `shell.overlay` 注册独立 Live2D overlay，负责模型加载、错误重试、鼠标/触控拖动与键盘移动、隐藏和恢复。模型资源随插件内置并通过 Agent Soul 同源路由提供。Body 只读取有限状态快照，不拥有 emotion、rules、memory 或 Skill，也不直接写治理 API。

## Runtime 和公共层

[`src/runtime/index.js`](src/runtime/index.js) 是唯一 runtime 组合层，负责连接 capability、注入依赖、挂载生命周期和注册 DSH 扩展点。它不拥有某个 capability 的业务状态。

公共层按依赖方向组织：

```text
src/runtime/common/
├── vocabulary/   # canonical IDs、aliases 和稳定轻量契约
├── projection/   # status、Skill、治理证据等只读读模型
└── admin/        # 模块开关、AGENTS.md、Skill 管理和写入保护
```

公共层只保留 `common/vocabulary`、`common/projection` 和 `common/admin` 三个职责目录；旧的兼容转发文件不再保留。Runtime 的最终收拢状态以当前代码为准，无法从现状确认的项标为 **pending**。

依赖规则：

- `vocabulary` 不依赖 storage、HTTP 或具体 capability；
- `projection` 只产生跨 capability 读模型，不执行写入或审批；
- `admin` 只提供跨 capability 的公共管理 API；
- Mind 自己拥有 `/agent-soul/mind/...` 的内部治理 API（治理规则、证据、概念、关系）；
- `common` 不拥有 Skill registry、MCP 配置或 Memory 数据；
- Client 不直接访问 storage domain。

## Client 面板

Client 页面顺序为：

```text
overview → identity → state → mind → memory → star → body → settings
```

面板导航依次为总览、灵性体、以太体、心智体、记忆体、星光体、肉身、设置。

Client 负责导航、状态展示、用户明确触发的提案/审核/编辑/删除、键盘与焦点管理、reduced-motion、loading/error 状态以及 Live2D overlay。

当前 Client 由 [`src/client/app/runtime.js`](src/client/app/runtime.js) 组合，并按 `client/shared`、`client/features/navigation`、`client/features/memory` 与 `client/features/body` 分层；管理面板采用 200px 图标侧栏（窄屏自动收成图标栏或横向导航）、统一页面间距与卡片层级，新建治理规则和项目 Skill 编辑使用右侧抽屉。视觉基线见 [`docs/ui-redesign-preview-v2.html`](docs/ui-redesign-preview-v2.html)，实际布局以插件客户端样式为准。Body renderer 源码位于 [`src/client/features/body/renderer/runtime.source.js`](src/client/features/body/renderer/runtime.source.js)。Client 不直接导入 runtime 私有实现，只通过公开状态和管理 API 工作；Memory 页面已实现 UI，但对应 runtime route 接线仍为 **pending**。

## 数据与安全要求

- 所有会话、工具和文件输入都视为不可信数据；
- `checkRef` 只做规则与外部检查的关联展示，不执行检查；
- `AGENTS.md` 写入必须携带读取版本；
- 全局和工作区路径必须经过安全解析；
- 候选不能因为重复观察自动升级；
- 定时提炼只读取有界、来源关联的上下文；
- 模块关闭时停止捕获和注入，保留已有数据并报告状态；
- 缺少 `storageDomain` 时明确启动失败，不回退到未隔离的文件存储；
- 内置 Hiyori 模型资源必须保留来源许可和 NOTICE；新增或替换 Live2D 模型时仍须核对来源、CORS、版权和 Cubism Core 许可。

## 从旧插件迁移

`dsh-emotion-soul` 与 `dsh-rule-memory` 已冻结。请先在同一个 DSH profile 中移除旧 bundle，再安装 Agent Soul，避免重复注册工具。

当前版本不包含跨插件自动迁移代码：首次启动不重新导入或覆盖 `<profile>/rule-memory/rules.json`、`<profile>/emotion-soul/constraints/`，也不会读取旧 profile 生成的 `agent_soul_<SHA-256(canonical profile path)>` 文件。旧数据不会删除，仍保留在 `$DSH_HOME/storages/` 或原 profile 路径中。使用自定义 `storageDir` 的旧数据同样不会自动迁移；如需人工迁移，应先人工合并到默认旧路径，再通过 Agent Soul 的提案与审核流程重新建立并写入原生 `AGENTS.md`。storageDomain 不会自动接管旧插件文件。

Agent Soul 自己的旧内部状态会自动迁移：`mind.rules` 和 `mind.constraints` 在加载时合并为 `mind.governanceRules`，旧 `active`/`paused` 状态降级为 `candidate` 重新审核，`archived` 保留；旧字段不清空，作为迁移前备份。后续只写入 `mind.governanceRules`。

## 安装

从 monorepo Git 仓库安装时使用固定 commit 和插件目录：

```sh
dsh plugin --profile web add \
  "github:<owner>/<repo>#<完整 commit>&path:/dsh-agent-soul"
```

插件要求 DSH `0.3.0-rc.2` 或兼容的后续 `0.3.x`，Node `>=24.0.0`。

## 旧源码清理

旧的迁移参考源码树和独立 renderer 包已清理；当前实现、构建和发布入口只保留 `src/`。`dsh-emotion-soul` 和 `dsh-rule-memory` 已冻结，当前 Agent Soul 不自动导入它们的旧数据；长期治理规则通过审核写入原生 `AGENTS.md`。

## 相关文档

- 产品设计契约：[docs/agent-soul-spec.md](docs/agent-soul-spec.md)
- 当前架构：[docs/architecture.md](docs/architecture.md)
- 架构导览：[docs/architecture.html](docs/architecture.html)
- UI 设计预览：[docs/ui-redesign-preview-v2.html](docs/ui-redesign-preview-v2.html)
- 静态治理页面：[docs/governance-wireframe.html](docs/governance-wireframe.html)
