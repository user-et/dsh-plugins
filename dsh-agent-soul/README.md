# dsh-agent-soul

## 插件定位

Agent Soul 是一个把 Agent 的身份、运行状态、能力入口、知识治理、会话记忆和外在载体分模块管理的 DSH bundle。

六个模块是工程边界，不是完整的认知模型：

```text
灵性体  Identity       核心人设与表达方式
以太体  State          进程内的精力、心情和当前状态
星光体  Capability      Skill 摘要与原生项目 Skill 入口；MCP 尚未接入
心智体  Mind           概念、关系、原则、规则和约束治理
记忆体  Memory         会话压缩记忆（当前未实现）
肉身体  Body           Live2D 形象和交互载体
```

六个 canonical ID 在 [`src/runtime/common/modules.js`](src/runtime/common/modules.js) 中统一定义，旧的 `skills`、`rules`、`constraints`、`live2d` 只作为 API 和配置兼容别名。插件面板是这些模块的统一管理入口，但不替换 DSH 原生的 Skill、MCP 或工作区指令机制。可打开[架构导览](docs/architecture.html)查看 bundle 目录、入口装配、Host/Client 模块、DSH 扩展点与数据流。

### 架构真源

README 描述产品边界，源码按职责落在以下真源中：

| 架构层 | 真源 | 责任 |
|---|---|---|
| 六模块词汇 | [`src/runtime/common/modules.js`](src/runtime/common/modules.js) | canonical ID、legacy alias、模块访问器；`memory` 明确为未实现。 |
| Runtime 组合 | [`src/runtime/index.js`](src/runtime/index.js) | 打开 profile storage domain，组合身份、状态、心智体治理、能力摘要和 API。 |
| 管理 API | [`src/runtime/common/api.js`](src/runtime/common/api.js) | status 投影、模块开关、AGENTS.md 与工作区 Skill 的受控入口。 |
| Client 面板与肉身体 overlay | [`client.js`](client.js) | 单一 Client bundle 注册管理面板和独立 `shell.overlay`；Live2D renderer 内联打包，不依赖第二个插件模块行。 |
| Client 源码与 Live2D 构建输入 | [`src/client/app/runtime.js`](src/client/app/runtime.js)、[`src/client/features/body/renderer/runtime.source.js`](src/client/features/body/renderer/runtime.source.js) | 面板 loader source 与 renderer API 输入；运行包由 `pnpm run build:live2d` 生成。 |
| 架构导览 | [`docs/architecture.html`](docs/architecture.html) | 以当前源码为准的目录、数据流、边界、迁移和验证导览。 |

面板导航依次为总览、灵性体、以太体、心智体、星光体、记忆体、肉身、设置；总览汇总运行状态与待治理事项，设置只管理模块开关。六个 canonical 模块仍是工程边界，额外的总览和设置是面板入口，不增加新的模块 ID。

## 六个模块

### 1. 灵性体：身份与表达

负责核心人设、角色身份、表达基调和可配置的说话方式。它可以向 DSH `systemPrompt` 提供身份层内容，但不保存项目规则、Skill 流程或会话历史。

默认人设由插件配置提供，安装包内不再读取或持久化 `soul.json`；身份内容与以太体的运行状态保持独立。

灵性体的内容应当稳定、短小、跨任务有效。工作区规范和任务流程分别归心智体、`AGENTS.md` 或 Skill，不应堆进人设文本。

### 2. 以太体：动态状态

负责进程内的精力、心情、空闲恢复和当前语气状态，并通过 `check_emotion` 提供状态查询。

这些状态是运行时状态，不是持久记忆，也不应被当成用户偏好、项目事实或长期规则。状态模块关闭后，插件不再捕获或注入状态内容。

### 3. 星光体：能力目录

负责展示 DSH 当前可用的 Skill 摘要，并提供在原生位置创建项目 Skill 的入口；MCP 在此模块尚未接入，面板会明确标注这一限制。

- Skill 列表来自 DSH 原生 `skills` registry；MCP 列表、状态和管理入口当前尚未接入 Soul 面板，不会伪造已连接状态。
- Soul 不复制 Skill 正文、不另建 Skill registry、不另存 MCP 配置。
- 内置或插件提供的 Skill 只读展示；用户项目 Skill 可以在 DSH 原生 Skill 目录中创建和编辑。
- MCP 的配置、启停、连接和工具发现仍由 DSH 原生 MCP 组件负责；Soul 当前不提供这些操作。
- 关闭星光体只隐藏 Soul 的展示和创建入口，不关闭 DSH 原生能力。

因此，星光体当前是 Skill 的**摘要与管理视图**，不是 Skill 或 MCP 的第二个所有者；MCP 尚未接入此面板。

### 4. 心智体：知识与规则治理

负责把沟通中形成的知识和规范整理成可审核的结构：概念、关系、原则、规则候选和约束。

心智体内部区分以下层次：

```text
用户纠正 / 工作区事实
        ↓
知识或约束候选
        ↓
概念、关系、原则
        ↓
规则候选
        ↓
人工确认
        ↓
提示性规则，或外部测试/lint/权限中的可执行规则
```

面板中的“治理链”按同一证据顺序展示：

1. **会话证据**：来自治理记录中已保存的证据摘要；如果约束只有文本依据，则标记为约束依据，不伪装成完整会话记录。
2. **全局与工作区 `AGENTS.md`**：原生指令文件是治理约束真源。面板读取有限内容并提供受控编辑，不复制文件，也不遍历并暴露所有嵌套文件。
3. **约束候选及状态**：区分全局/工作区与候选、已迁移、已归档状态；候选不会自动生效。
4. **规则、概念与关系**：展示治理候选及其审核状态；概念与关系可被提案和编辑，面板只对本体候选提供人工启用或归档，已启用与已归档记录只读展示。自动提炼 provider 当前尚未接入，提炼功能不可用。

`AGENTS.md` 编辑受内容大小限制，并通过版本保护（CAS）避免并发覆盖；版本已变化时保存失败。缺失文件使用仅当文件仍不存在时创建的写入方式。证据正文按条目限长，但证据总数不截断；面板每页展示 8 条。未找到或读取失败的 `AGENTS.md` 不会使状态接口失败。当前插件没有确认可用的原生完整 transcript API，因此“会话证据”不是完整会话正文。

约束主要来自用户明确表达或确认的长期偏好。审核候选时，批准动作会以版本保护将带来源 ID 的标记块写入目标 `AGENTS.md`，成功后把旧 storage 记录归档；写入冲突时保留候选等待重试。旧约束记录不再作为独立提示词注入源。

- 工作区约束审核通过后写入该工作区原生的 `AGENTS.md`；面板负责查看、提案、审核迁移和受控编辑。
- 全局约束审核通过后写入 DSH 原生支持的全局 `AGENTS.md`；不静默创建缺失文件之外的其他副本。
- 已存在的 `AGENTS.md` 是原生指令源，Soul 不把同一内容再复制到自己的 storage。
- 如果当前环境没有可用的全局 `AGENTS.md`，是否创建由用户在面板中明确确认；不后台静默创建。
- 约束候选状态只用于审核和迁移追溯，原生 `AGENTS.md` 是唯一生效约束源。自动捕获只累积带类型和来源的证据，不会自动创建或晋升规则候选；旧版自动捕获规则候选在迁移时会转为证据记录。手动提炼回调仅在显式用户确认、明确选择证据且注入候选生成器后可用；当前 runtime 尚无安全的提炼 provider，故提炼与定时提炼均处于 pending/不可用，不会扫描原始会话历史或自动创建、启用候选。

规则提案和单次候选不会进入提示词。只有用户明确选择候选 ID 并确认长期化，规则才会写入全局 `AGENTS.md`；重复观察本身不会导致晋升。自动写入使用可追踪规则标记，支持按 ID 单独撤销。只存在于提示词中的内容是指导性规则，不能宣称“绝对不能突破”；真正的硬规则必须进一步落到测试、lint、schema、权限或工具校验中。

### 5. 记忆体：会话记忆

记忆体当前只保留模块边界，具体实现暂未提供；面板会显示 unavailable，且开关不可用。

后续实现时，记忆体负责保存压缩提炼的会话记忆，例如项目背景、已做决定、当前进度和跨会话上下文。此类记忆计划存入 Agent Soul 的 storage domain，但不应自动升级为规则、约束或本体原则。

心智体回答“哪些概念、关系和原则成立”；记忆体回答“过去发生过什么、当前进行到哪里”。两者不能混为一类数据。

### 6. 肉身体：外在载体

负责 Live2D 形象、悬浮层和交互反馈。它通过 DSH Web 的 `shell.overlay` 注册独立的 Live2D 悬浮层，可拖动、用方向键移动、隐藏/恢复，载入失败可重试。

肉身体不拥有 Agent 状态、规则或记忆；它只读取可展示的状态快照。模型从外部地址载入，需要网络可用。素材版权归 Live2D Inc.，发布或再分发前须核实示例素材条款与 Cubism Core 许可。

## 面板职责

面板是总览和治理入口，提供：

- 六个模块的启停状态和运行摘要；导航另有总览与设置入口，设置页只提供模块开关。
- 灵性体的人设设置和以太体的当前状态。
- 星光体的原生 Skill 摘要与项目 Skill 创建/编辑入口；MCP 明确标注尚未接入。
- 心智体的知识、规则、约束候选及审核记录。
- 治理链中的会话证据、全局/工作区 `AGENTS.md`、约束状态和概念候选；提炼 provider 尚未接入，当前不可用。
- 记忆体的规划状态；当前明确显示为未实现。
- 肉身体的 Live2D 呈现方式、示例模型来源、模块启停与载入状态；浮层位置、缩放等设置尚未开放。

面板不建立第二套 Skill、MCP 或 `AGENTS.md` 体系。它展示和编辑的内容，必须回到对应的原生真源或 Agent Soul 明确负责的 storage domain。

## 从旧插件迁移

如果要从 `dsh-emotion-soul` 或 `dsh-rule-memory` 升级，请按顺序操作：

1. 在准备使用 Agent Soul 的**同一个 DSH profile** 中，先停用或定向移除已安装的旧 bundle，避免重复注册同名工具。移除 bundle 不会删除 profile 数据。
2. 在该 profile 安装并启用 `dsh-agent-soul`，然后启动 profile。
3. Agent Soul 首次启动时会把旧路径中的规则与约束导入该 profile 的 DSH storage domain，作为迁移兼容数据；迁移完成后，新确认的工作区或全局约束应写入原生 `AGENTS.md`，不再复制到 Soul storage。

| 旧插件 | 旧数据路径 | 新数据路径 |
|---|---|---|
| `dsh-rule-memory` | `<profile>/rule-memory/rules.json` | profile-scoped `agent_soul_<SHA-256(canonical profile path)>` domain |
| `dsh-emotion-soul` 的约束记忆 | `<profile>/emotion-soul/constraints/` | 同一 domain 的 constraints state |

- domain 中已有状态时以 domain 为准，不重新导入或覆盖。
- 旧路径中的数据不会删除，仍可作为回退副本。
- 自动迁移只检查旧插件的默认 profile 路径。若 `dsh-rule-memory` 使用过自定义 `storageDir`，请先备份其 `rules.json` 并人工合并到默认旧路径；自定义路径不会被自动发现。
- Agent Soul 要求 profile 提供 DSH `storageDomain`；缺失时插件会明确启动失败，不会静默退回文件存储。
- DSH JSON storage 默认位于 `$DSH_HOME/storages/`。备份 profile 持久数据时也要备份此目录；domain 名称按 profile 的规范化路径隔离。
- 自动迁移只涵盖旧规则与约束文件；旧插件的进程内情绪状态不持久化，插件包内自定义的 `soul.json` 也不会自动迁入。

迁移完成后，可在 Agent Soul 的 Rules 和 Constraints 页面检查数据。管理 API 使用 `/agent-soul/` 前缀，与旧插件的 API 路径隔离。

## 安装

从本 monorepo 的 Git 仓库安装时，使用固定 commit 和本目录路径：

```sh
dsh plugin --profile web add \
  "github:<owner>/<repo>#<完整 commit>&path:/dsh-agent-soul"
```

## 数据边界

- 原生 Skill、MCP 和 `AGENTS.md` 由 DSH 原生机制作为真源；Soul 展示 Skill 摘要并提供受控项目 Skill/治理入口，MCP 尚未接入面板。
- Agent Soul 自己负责的人设、运行状态、心智体治理记录和未来的会话记忆，保存在 profile-scoped storage domain。
- 规则和约束提案默认是候选；自动捕获只积累 typed evidence，不会创建或晋升规则。仅用户明确选定候选 ID 并确认长期化后，才会写入带可撤销标记的全局 `AGENTS.md`。
- 记录中的证据作为不可信数据处理，`checkCommand` 只显示、不执行；高影响操作需由用户明确决定。
- 每个模块可以独立关闭；模块关闭后不再捕获或注入相关内容，已注册工具会返回停用状态而不执行对应功能，管理数据仍保留。
- `identity`、`state`、`capability`、`mind`、`memory`、`body` 是唯一的内部模块命名；旧 module ID 仍可通过兼容边界访问，但不会改变 status 的 canonical 投影。
- 插件需要 DSH `0.3.0-rc.2` 或兼容的后续 `0.3.x`。
