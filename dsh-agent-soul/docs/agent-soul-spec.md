# Agent Soul 系统设计契约

本文描述 Agent Soul 作为一个完整产品的目标模型。它把“当前已经实现的部分”和“设计上希望保留的扩展点”分开，避免产品设计与当前代码状态混淆。

## 1. 产品定义

Agent Soul 是 Agent 的长期运行伴侣层，负责把以下六类能力放在同一套边界内：

```text
identity   我是谁、如何表达
state      我当前处于什么运行状态
capability 我能使用哪些能力入口
mind       哪些治理规则、概念和关系成立
memory     过去发生过什么、目前进行到哪里
body       我如何在界面中出现和交互
```

六个模块是能力所有权边界，不是对 Agent 心智的完整科学分类。总览、设置和治理链是产品入口，不构成第七、第八个模块。

## 2. 设计原则

### 2.1 单一真源

每类数据只能有一个生效所有者：

| 数据 | 真源 |
|---|---|
| 运行时身份 | Agent Soul identity runtime |
| 精力、心情和语气 | Agent Soul state runtime |
| Skill | DSH 原生 Skill registry |
| MCP | DSH 原生 MCP 组件 |
| 项目治理指令 | 原生全局/工作区 `AGENTS.md` |
| 治理规则候选、概念、关系、证据和提炼批次 | Agent Soul profile-scoped storage domain |
| 会话记忆 | 未来的 Agent Soul memory store |
| Live2D 载体 | Agent Soul Client overlay |

面板可以投影和操作真源，但不能在 UI 中复制一份相互竞争的数据。

### 2.2 建议与事实分离

治理规则候选和 evidence 都是治理材料，不是已经生效的事实。只有通过明确的人工操作和受保护写入，治理规则内容才进入实际生效的 `AGENTS.md`；概念和关系属于审核后的知识层，不会自动变成执行规则。

### 2.3 自动化只准备，不替人批准

自动捕获和定时提炼可以整理有界上下文、合并重复证据并生成候选，但不能自动：

- 把候选变成生效治理规则；
- 修改全局或工作区 `AGENTS.md`；
- 把一次用户纠正宣称为长期偏好；
- 扫描并总结完整原始会话历史；
- 执行候选中的 `checkRef`（检查代码由项目或独立检查器拥有）。

### 2.4 模块可关闭且失败可见

每个模块都应有独立的 enabled 状态。关闭模块时停止相关捕获、注入和展示，但保留已有数据。依赖缺失、网络失败、版本冲突或 storage 损坏时，应显示明确的不可用/失败状态，而不是静默伪装成空数据。

## 3. 六模块完整契约

### 3.1 灵性体 Identity

**回答的问题：** Agent 是谁？它以什么稳定的表达基调与用户交流？

**职责：**

- 保存稳定的人格名称、角色描述、语言风格和表达禁忌；
- 向 `systemPrompt` 提供短小、跨任务有效的身份层内容；
- 与工作区规则、项目 Skill 和会话记忆保持分离；
- 提供可审计的配置来源和默认值。

**不负责：**

- 项目事实；
- 任务流程；
- 用户未确认的长期偏好；
- 治理规则、Skill 或 transcript。

**当前状态：** 当前 runtime 使用默认身份，尚未提供完整的身份档案编辑和持久化 API。未来可增加 profile-scoped identity config，但必须避免与 emotion/state 配置混在一起。

### 3.2 以太体 State

**回答的问题：** Agent 当前精力和心情如何？当前语气应该如何调整？

**职责：**

- 维护精力、心情、当前语气和恢复计时器；
- 提供 `check_emotion` 查询；
- 根据消息和工具事件进行受控变化；
- 在 system prompt 中提供有限的状态修饰；
- 支持模块关闭和恢复。

**不负责：**

- 持久化用户偏好；
- 代替 Memory 保存历史；
- 代替 Mind 保存规则。

**生命周期：** 默认是进程内状态。跨 profile 或插件重载时必须避免状态泄漏；如果未来要持久化，只能使用明确版本化的 state schema。

### 3.3 星光体 Capability

**回答的问题：** Agent 当前有哪些能力入口？用户如何管理项目 Skill？

**职责：**

- 展示 DSH 原生 Skill 摘要；
- 选择全局或工作区范围；
- 在原生 Skill 位置创建、编辑和删除项目 Skill；
- 说明 Skill 是否来自内置、插件或项目范围。

**不负责：**

- 复制 Skill 正文；
- 建立第二个 Skill registry；
- 管理 MCP 连接；
- 把工具列表伪装成 Skill。

**MCP 边界：** MCP 的连接、配置、启停和工具发现属于 DSH 原生 MCP 组件。Agent Soul 可以在未来提供只读跳转或状态摘要，但不能成为 MCP 的第二个所有者。

### 3.4 心智体 Mind

**回答的问题：** 哪些治理规则、概念和关系成立？它们如何被审核和追踪？

**治理对象：**

- evidence group：不可信、带来源的证据集合；
- governance rule candidate：统一替代原 rule/constraint 的治理规则提案，带全局或工作区范围、证据引用和可选 `checkRef`；
- concept：被人工审核的概念记录；
- relation：概念之间的关系记录；
- candidate/archived：治理规则的审核生命周期；审核通过写入 `AGENTS.md` 后归档；
- active/archived：概念和关系的知识层生命周期。

**当前不定义独立的 principle、rule 或 constraint 存储对象。** 产品语言中可以使用“原则”描述稳定规则，但实现上统一落到 governance rule、concept 或 relation 中。旧 `mind.rules` / `mind.constraints` 在加载时迁移到 `mind.governanceRules`，旧 active/paused 降级为 candidate 重新审核，旧字段保留作备份。

治理规则审批写入成功后会归档为 `archived`，不再有独立 active/paused 状态；检查代码和检查器不存进 Agent Soul，`checkRef` 只做关联展示。

证据本身不做归档：它是审计来源，界面根据已完成的提炼批次显示 `已提炼` / `待提炼`。审批写入后的治理规则在界面上显示 `已写入 AGENTS.md`，只有手动放弃的候选显示 `已归档`。删除已写入规则时，必须先撤销 `AGENTS.md` 中对应的规则块，再删除记录；撤销失败时记录保留。

概念和关系是轻量语义知识层，不是 Memory，也不是严格本体：概念保存术语/实体及定义，关系保存概念间的稳定联系，状态 `已确认` 只表示人工审核通过。当前实现不把概念/关系自动注入提示词，也不直接执行规则；Memory 则保存有时间性的会话经历。提炼器只应提取可跨会话复用的概念，避免把治理规则改写成概念，关系只连接稳定概念。

Mind 的「知识」页合并展示概念和关系；「本体」页保存本体 schema：概念类型（如 term/entity/action/state/policy）和关系类型（含 fromTypes/toTypes 约束）。概念/关系实例写入前会校验类型；本体当前是轻量规范，不支持 OWL/RDF 推理。当前已接入简单文本检索，不做向量检索。

`ontologyProposals` 是提炼器输出中的新增类型候选（conceptTypes/relationTypes）；候选不能参与校验或实例引用，必须在本体页人工确认后生效。运行时通过 `agent-soul-knowledge` system prompt 段注入知识检索结果：从当前用户消息提取词元，仅匹配已确认概念和关系，使用 `interpolate:false`、有界条数与字符数，并标注为不可信参考数据；当前不做证据检索或向量检索。

### 3.5 记忆体 Memory

**回答的问题：** 过去发生过什么？当前进行到哪里？哪些背景应跨会话保留？

**Memory MVP 职责：**

- 每个会话完成提炼后，保存一条有界的 Memory 记录；
- 记录压缩后的项目背景；
- 记录本次会话产生或确认的决定；
- 记录当前进度和未完成事项；
- 记录跨会话需要恢复的有限上下文；
- 每条记录提供来源、时间、范围和撤销能力。

MVP 记录模型保持扁平，不引入向量检索、自动关联或完整 transcript：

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

**明确不做：**

- 不把治理规则字段伪装成记忆；
- 不保存完整 transcript；
- 不自动把记忆升级为规则；
- 不绕过用户确认写入长期身份或项目指令。

**实现状态：** 当前代码仍未接入 Memory MVP，页面显示 unavailable，开关不可用。MVP 实现必须在每个会话提炼后写入一条独立 Memory 记录，不复用治理规则字段。

### 3.6 肉身体 Body

**回答的问题：** Agent 如何在 Web UI 中出现、移动和表达反馈？

**职责：**

- 通过 `shell.overlay` 注册独立显示层；
- 读取有限状态快照；
- 负责模型加载、错误、重试、拖动、隐藏和键盘移动；
- 保持 renderer 与治理面板解耦。

**不负责：**

- 不拥有 emotion state；
- 不保存规则、记忆或 Skill；
- 不直接写治理 API；
- 不把模型内部状态当成 Agent 长期状态。

**未来配置：** 模型来源、初始位置、缩放、透明度和可见性策略可以成为 body config，但必须与状态模块分离，并考虑外部资源许可与 WebGL 失败。

## 4. 端到端数据流

### 4.1 运行时状态流

```text
DSH session / tool / timer event
              │
              ▼
        state adapter
              │
        ┌─────┴─────┐
        ▼           ▼
 check_emotion   systemPrompt modifier
        │
        ▼
  status projection ──> Client overview / Body overlay
```

状态投影是只读快照。Client 不应从快照反向推断长期事实。

### 4.2 治理流

```text
用户纠正 / 明确提案 / 有界提炼
                │
                ▼
          typed evidence
                │
       ┌────────┴────────┐
       ▼                 ▼
 governance rule      concept / relation candidate
 candidate                  │
       │                人工审核
       │                    ▼
       │              active / archived
       │
       └──人工审核──> AGENTS.md（版本保护写入后归档）
```

写入 `AGENTS.md` 必须使用目标范围、读取版本、长度限制和安全路径检查。写入成功与 storage 生命周期更新必须是同一条可验证的业务流程；失败时保留候选，不能报告为已迁移。

### 4.3 能力流

```text
DSH Skill registry ──projection──> Capability page
       │                                  │
       └──── native project Skill CRUD ───┘

DSH MCP component ──(not owned by Soul)──> DSH native MCP UI
```

## 5. Runtime、Client 和存储协议

### Runtime 组合层

`runtime/index.js` 是唯一组合层，负责连接 capability、注入依赖、挂载生命周期和注册 DSH 扩展点。它不拥有某个 capability 的业务状态，也不应成为所有管理 API 和业务规则的集合。

公共层按依赖方向拆分：

```text
common/vocabulary/   # canonical IDs、aliases 和稳定轻量契约
common/projection/   # 跨 capability 只读读模型
common/admin/        # 跨 capability 管理 API、鉴权和写入保护
```

- `vocabulary` 不依赖 storage、HTTP 或具体 capability；
- `projection` 只生成 status、Skill、治理证据等读模型，不执行写入或审批；
- `admin` 负责模块开关、`AGENTS.md` 和项目 Skill 的公共管理 API；
- Mind 的治理规则、证据、概念和关系路由位于 `/agent-soul/mind/...`，仍归 Mind，不能因为共享 HTTP helper 就把 Mind 状态移入 common；
- `common` 不拥有 Skill registry、MCP 配置或 Memory 数据。

所有管理写入都必须经过统一的鉴权、同源、路径、长度和版本保护；失败必须返回明确的错误或 unavailable 状态。

### Client

Client 负责：

- 页面导航和状态展示；
- 用户明确触发的提案、审核、编辑和删除；
- 键盘、焦点、reduced-motion 和 loading/error 状态；
- Skill 原生入口和 Live2D overlay。

### Storage

profile domain 至少需要区分：

```text
governanceRules
  ├── candidate / archived
  ├── scope: global | workspace:<id>
  └── evidenceIds / checkRef

concepts
relations
evidence groups
extractions ledger

legacy rules / constraints   # 迁移前备份，不再写入

future memory
  ├── background / decisions / progress / incomplete / context
  └── source / createdAt / scope / revokedAt
```

Memory 不能复用规则状态，规则也不能冒充 Memory。每种状态都应有版本、来源、范围和迁移策略。`capability` 与 `memory` 都必须拥有独立的 runtime 入口：

```text
runtime/capability/index.js   # DSH 能力边界和适配入口
runtime/memory/index.js       # Memory 边界；当前 unavailable
```

能力入口可以向公共 projection 暴露摘要，也可以通过公共 admin 暴露受控管理操作，但不得让 common 深入导入 capability 私有实现。Memory 未来只能在自身入口下增加 schema、store 和 routes，不能把会话压缩逻辑重新放回 Mind。

## 6. 安全与治理要求

- 所有来自会话、工具和文件的证据都视为不可信数据；
- `checkRef` 只作为检查关联展示，永不由 Soul 执行检查代码；
- 全局/工作区路径必须经过统一的安全解析；
- 现有 `AGENTS.md` 写入必须携带读取版本；
- 候选不能因为重复观察自动升级；
- 自动任务只能读取有界、来源关联的治理上下文；
- 不扫描原始会话历史，不把 UI 的空状态伪装为真实数据；
- 外部 Live2D 模型必须在发布前核对来源、CORS、版权和 Cubism Core 许可；
- 模块关闭应 fail-closed：停止捕获和注入，但保留数据并报告状态。

## 7. 相关文档

- 当前源码架构：[architecture.md](architecture.md)
- 用户入口和安装说明：[README.md](../README.md)
- 静态治理页面框架：[governance-wireframe.html](governance-wireframe.html)
