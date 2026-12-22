# dsh-rule-memory

DSH 的 profile 级规则记忆插件：把跨会话反复出现的纠正和失败沉成候选，由人审核启用；生效规则按任务/路径检索，记录使用反馈；当规则被固化成测试、lint 或 CI 检查后退役，避免提示词里长期留一份重复说明。

核心原则：**候选先沉淀，启用由人决定；插件只给建议，真正执行靠检查。**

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

## 安装

在 DSH 的 **Plugins → Add plugin** 选择本目录，或在目标 profile 下执行：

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
- `rule_memory_search`：按任务描述和/或文件路径检索生效规则（最多 8 条）。
- `rule_memory_check`：改动后传入变更摘要和路径，返回相关规则及 `checkCommand` 文本，不执行命令。
- `rule_memory_feedback`：`applicable` / `not-applicable`；只调整排序，不自动删除或暂停。
- `rule_memory_mark_encoded`：规则已被测试/lint/CI 检查覆盖后，填写检查位置并退役该规则。

工具结果是建议；规则不会覆盖系统提示或用户当前指令。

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

## 迁移说明

规则记忆能力已整合进独立插件 [`dsh-agent-soul`](../dsh-agent-soul/README.md)，新安装请使用 Agent Soul 的 Rules 模块。迁移时先定向移除或停用旧 bundle，避免重复注册工具；现有 profile 数据路径和 `rules.json` 格式保持兼容，无需转换。移除 bundle 不会删除 profile 数据。
