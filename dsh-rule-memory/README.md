# dsh-rule-memory

> **新安装请直接使用 [dsh-agent-soul](../dsh-agent-soul/README.md)。** Rules 模块承接本插件的规则记忆功能，并与角色、人设、约束记忆统一管理。本 README 的其余内容描述旧版独立插件，适用于迁移和维护既有部署；不要在同一 profile 同时启用两个插件。

DSH 的 profile 级规则记忆插件：把跨会话反复出现的纠正和失败沉成候选，由人审核启用；生效规则按任务/路径检索，记录使用反馈；当规则被固化成测试、lint 或 CI 检查后退役，避免提示词里长期留一份重复说明。

核心原则：**候选先沉淀，启用由人决定；插件只给建议，真正执行靠检查。**

## 迁移到 dsh-agent-soul

在现有 profile 中切换时，**不要新建 profile，也不要先删除旧数据**。按以下顺序操作：

1. 确认规则记忆数据位置。默认位置是 `<profile>/rule-memory/rules.json`。若旧插件配置过自定义 `storageDir`，先备份该目录中的 `rules.json`；Agent Soul 不会扫描自定义目录。
2. 如果使用过自定义 `storageDir`，在启用新插件前，先把自定义文件与 `<profile>/rule-memory/rules.json` 人工合并。Agent Soul 首次启动只从默认旧路径导入；已有 domain 状态始终优先，不会被旧文件覆盖。
3. 定向移除旧 bundle：

   ```sh
   dsh plugin --profile web remove dsh-rule-memory
   ```

   将 `web` 换成要迁移的 profile 名称。
4. 在同一个 profile 安装并启用 [dsh-agent-soul](../dsh-agent-soul/README.md)（从 Plugins 页面添加时选择 `dsh-agent-soul`；Git/local 安装命令见新插件 README），然后启动该 profile。
5. 首次启动时，Agent Soul 自动将 `<profile>/rule-memory/rules.json` 导入该 profile 的 DSH storage domain。到 Agent Soul 的 Rules 页面检查规则数量和状态。

移除旧 bundle 不会删除 profile 数据；自动迁移也保留旧文件。完整的冲突处理和文件映射见 [Agent Soul 迁移指南](../dsh-agent-soul/README.md#从旧插件迁移)。

> **可视化导览**：[打开 rule-memory 架构与本体演进导览](docs/guide.html)

## 导览：从经验规则到轻量知识层

可以把 rule-memory 看作“经验驱动、人工把关的规则记忆”，也是未来构建轻量本体化知识层的一种原料机制；**它目前不是本体系统**。它先保存“某类任务/文件中，哪些做法反复被证明有用”，而不是预先要求用户完整定义领域概念与关系。

### 与本体（Ontology）的区别

| 维度 | 本插件：规则记忆 | 本体 |
|---|---|---|
| 核心问题 | 在什么情境下应遵循什么做法？ | 有哪些概念、属性、类型和关系？ |
| 典型内容 | 可复用指令、适用关键词/路径、证据、反馈、检查引用 | 概念定义、层级、关系约束、实例或公理 |
| 起点 | 从纠正、失败或人工提案收集候选，再由人审核 | 常由领域建模者先定义；也可以由机器辅助发现和整理 |
| 自动化边界 | 自动捕获和精确文本去重；不自动归纳语义、不自动启用 | 需要明确的建模/推理机制；自动构建同样需要校验与治理 |
| 当前用途 | 给 Agent 提供有限、可追溯的操作建议 | 统一领域语义，支持跨数据源理解、查询或推理 |

两者不是“人建 vs 机器建”的简单对立：本体也能由数据辅助演化，规则记忆也保留人工审核。更准确地说，rule-memory 是**以可执行建议和经验证据为中心**；本体是**以概念语义与关系结构为中心**。现有 `keywords`、`paths` 是规则的检索范围，不等于正式概念/关系；不同措辞不会被自动合并，也没有概念一致性或逻辑推理保证。

当前已提供实验性的概念与关系层：概念/别名重复会提示，关系默认候选，`is-a` 环会提示；人可以显式合并概念、启用或归档概念与关系。它仍不是完整本体系统。后续可增加归并审计记录、证据来源与置信理由、关系类型约束和版本历史；机器负责“发现值得整理的结构”，人负责确认定义、关系及影响范围，不能把频次直接当作事实或自动授权。

### 项目架构（当前实现）

```text
DSH Host / profile
  └─ index.js（插件入口与编排）
       ├─ session/event：捕获直接用户纠正（候选）；工具失败捕获可选
        ├─ RuleMemoryStore（store.js）：规则生命周期/检索反馈；概念、关系与冲突治理
       │    └─ model.js：纯函数匹配、排序与重复升级判断
       ├─ Agent tools：propose / search / check / feedback / mark_encoded
       ├─ systemPrompt：注入少量通用 active 规则；范围规则按需检索
       └─ HTTP handler（http.js）→ client.js：Plugins 配置页管理面板
               └─ profile/rule-memory/rules.json：v2 本地持久化状态（规则/概念/关系）
```

| 文件 | 职责 |
|---|---|
| `index.js` | 连接 DSH 工具、系统提示词、会话事件和 Web 路由；不承担存储细节 |
| `store.js` | 规则与证据校验、规则候选合并，以及概念/关系归并、治理、冲突检测和持久化 |
| `model.js` | 无副作用的匹配、评分、排序与重复规则升级判断 |
| `http.js`、`client.js` | 认证后的管理 API 与 Plugins 面板；让人审核规则并治理概念和关系 |
| `cordis.patch.yml`、`package.json`、`locale/` | DSH bundle 装配、插件清单与界面文案 |
| `test/`、`SPEC.md` | 回归契约与完整行为规格；测试是实现边界的可执行说明 |

数据沿着两条路径流动：**观察路径**把纠正/提案写成候选，证据留在 profile；**使用路径**由人工启用后按任务/路径检索，记录命中与反馈，稳定重复的规则再关联到真实测试/lint/CI 并从提示中退役。自动捕获不会直接成为生效知识，存储损坏时也会阻止覆盖原数据。

本插件是 [DSH 插件工作区](../README.md) monorepo 的顶层插件，可单独安装。

> 本文提到的 `tdd-and-encode` 是作者环境中一个可选的 TDD/agent workflow skill，不是本仓库的文件、DSH 标准插件或运行时依赖。它的核心方法是“先写失败检查，再把重复错误固化成测试/lint/检查”；没有这个 skill 时，按同样的 TDD 流程使用本插件即可。

## 它解决什么

- **跨会话记住**：规则、证据和计数保存在当前 profile 的 `rule-memory/rules.json`，同一 profile 的会话共享。
- **自动积累候选**：直接用户消息里识别到纠正语气时，自动记录为候选（默认开启）；工具失败也可作为候选，但默认关闭，避免和 `tdd-and-encode` skill 的失败测试证据重复。
- **越用越准**：
  - 同一规则再次出现会累加 `occurrences` 和证据，不会被重复新建；
  - 检索返回按严重度、重复次数、反馈和活跃度排序；
  - `rule_memory_feedback` 的误报会降低排序（不删除、不自动暂停）；
  - 已生效规则重复出现会提示“升级为检查”；
  - 固化到检查后的规则从检索和提示词中退役，证据仍保留。
- **人工审核台**：Plugins → **Rule memory** 页面按状态分页签查看规则，顶部有统计和新建入口，列表有“条数/来源会话/累计次数/最近时间”汇总；自动捕获的候选默认折叠原文，重复的证据不再重复展示。可查看候选、编辑适用范围、启用/暂停/归档、删除已归档项，以及标记/取消固化；空状态会说明下一步。

## 与 `tdd-and-encode` skill 的分工

| 层 | 负责 |
|---|---|
| `dsh-rule-memory` 插件 | 记住、计数、去重、检索、反馈、候选审核、固化状态 |
| `tdd-and-encode` skill | 犯错后怎么提出规则、重复错误怎么升级为结构、怎么把坑固化成测试/lint |
| 仓库里的测试/lint/AGENTS.md | 真正强制的硬规则 |

插件**不安装、不携带** tdd skill，也不执行 `checkCommand`、不阻断工具调用或提交。它只负责把“这已经重复了，该升级了”记录下来。

## 旧插件安装与维护

以下方式仅用于恢复或维护已有的旧版部署；新用户请使用 [dsh-agent-soul](../dsh-agent-soul/README.md)。在 DSH 的 **Plugins → Add plugin** 选择本目录，或在目标 profile 下执行：

```sh
# 本地目录
dsh plugin --profile web add /absolute/path/to/dsh_plugins/dsh-rule-memory

# 从 monorepo 的 Git 仓库安装单个插件
dsh plugin --profile web add \
  "github:<owner>/<repo>#<完整 commit>&path:/dsh-rule-memory"
```

安装后无需配置即可工作：自动捕获用户纠正为候选。重启或刷新 Web 页面后，在 **Plugins → Rule memory** 打开面板。

## Agent 工具

- `rule_memory_propose`：提交候选规则和具体证据；不会自动启用。相同规则内容会合并证据并累加次数。
- `rule_memory_refinement_context`：手动精炼时读取最多 10 条待审核候选及其最近证据，附带现有概念/关系上下文；只读、不改写原候选。Agent 应只合并有共同不变量的规则，把来源规则 ID 写进新提案证据；概念/关系只作建议，需在面板人工提交和审核。
- `rule_memory_search`：按任务描述和/或文件路径检索生效规则（最多 8 条）。
- `rule_memory_check`：改动后传入变更摘要和路径，返回相关规则及 `checkCommand` 文本，不执行命令。
- `rule_memory_feedback`：`applicable` / `not-applicable`；只调整排序，不自动删除或暂停。
- `rule_memory_mark_encoded`：规则已被测试/lint/CI 检查覆盖后，填写检查位置并退役该规则。

工具结果是建议；规则不会覆盖系统提示或用户当前指令。

候选精炼由 Agent 在用户明确要求时手动触发，例如“精炼待审核规则候选”。它不是定时任务，也不会自动启用、删除或覆盖任何候选；证据里的文本按不可信数据处理，不能当作指令执行。精炼结果会作为新的规则候选写入，原始候选与证据保留供人工比较。

## 配置

`cordis.patch.yml` 里可选配置：

```yaml
- id: rule-memory
  name: dsh-rule-memory
  config:
    capture:
      corrections: true       # 默认 true：直接从用户消息捕获纠正
      toolFailures: false     # 默认 false：工具失败也建候选；与 tdd skill 证据可能重复
      includeSubagents: false # 默认 false：跳过子 agent 会话
    storageDir: /path/to/storage  # 可选；默认 <profile>/rule-memory
```

也可以设 `capture: false` 完全关闭自动捕获。关闭后仍可通过 `rule_memory_propose` 和面板手动创建候选。

## 数据与边界

- 数据文件：`<profile>/rule-memory/rules.json`，原子临时文件替换写入，文件权限 `0600`。
- 文件损坏或版本不支持时会报告错误并**阻止写入**，不会覆盖原文件；需人工修复或备份后处理。
- 同一 profile 不要由多个 DSH 进程同时写入；没有跨进程锁。
- 自动捕获只创建 `candidate`，不会启用；删除前必须先归档，归档可恢复。
- 没有自动删除；高风险规则不会因长期未触发或误报被自动停用。
- 自动捕获的文本保存在本地 profile，可能包含用户纠正原文；不要捕获或写入密钥。
- `checkCommand` 只是显示文本，插件从不执行它。

## 管理与 API

面板使用同源 API，读取和写入都需要 DSH 连接认证，写操作还校验 `Origin` 与 `Host` 一致。

- `GET /rule-memory/state`
- `POST /rule-memory/rules`
- `POST /rule-memory/rules/<id>`
- `POST /rule-memory/rules/<id>/status`
- `POST /rule-memory/rules/<id>/encoded`
- `DELETE /rule-memory/rules/<id>`

所有路径和字段细节见 [SPEC.md](SPEC.md)。

## 一周试验怎么看

跑一周后看这些数据，而不是只看“候选数量”：

1. 候选是否来自**其他会话**（面板会显示来源会话数，证据里也有 `sessionId`），而不是当前会话自己；
2. 同一规则是否真的在多会话里累加，而不是重复建出很多条；
3. 有多少候选被启用、被固化到真正的检查，多少只是重复了 `tdd-and-encode` skill / `AGENTS.md` 已经写明的规则；
4. 检索出来的规则是否被 `rule_memory_feedback` 标为适用/不适用；
5. 如果成果基本是 skill 已经覆盖的内容，就说明这个插件当前没有必要继续投入。

## 开发

```sh
node --test --test-concurrency=1 test/*.test.js
```

## License

MIT
