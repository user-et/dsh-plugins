# dsh-rule-memory

DSH 的可审核规则记忆插件：把跨会话的用户纠正和失败沉淀为候选，人工审核后启用；生效规则按任务/路径检索，记录使用反馈；重复出现的生效规则提示升级为检查，规则被硬检查覆盖后退役。插件不执行 `checkCommand`，不阻断工具调用或提交。

> 目标不是再维护一份提示词清单，而是补上 `tdd-and-encode` skill 不做的部分：**自动积累、重复计数、检索反馈、审核与退役状态**。可测试、稳定的规则最终应固化为仓库里的测试/lint/CI；插件只保留学习过程中的状态。

## 目标与原则

- 规则和证据属于当前 profile，同一 profile 的会话共享；按任务/路径取用，而不是全部塞进提示词。
- 自动捕获只创建 `candidate`，不会启用规则；启用、暂停、归档和固化由人决定。
- 没有自动删除、没有因一段时间未触发而自动降级。安全/高风险规则不自动停用。
- 不在插件里安装或复制 `tdd-and-encode` skill；稳定的规则仍由该 skill 的方法固化成检查。
- 匹配可解释：关键词包含 + 路径子串，不做语义检索或 diff 解析。
- 插件不执行规则里的命令；`checkCommand` 仅为展示文本。

## 规则生命周期

```text
自动捕获/工具提出 → candidate → 人工启用 → active → paused → archived →（归档后可删除）
                                          └→ 标记固化（encoded）→ 从检索和提示词退役
```

- 候选不会进入提示词和检索结果。
- 暂停、归档可逆；删除只允许对已归档规则执行。
- `encoded` 是独立字段，不是状态值；已固化规则不再检索/注入，证据和历史仍保留。
- 标记固化需要提供检查位置 `ref`，例如测试文件或 lint 规则名。

## 数据模型

规则保存在 `<profile>/rule-memory/rules.json`：

```json
{
      "version": 2,
  "rules": [
    {
      "id": "rm-...",
      "title": "简短标题",
      "instruction": "规则正文",
      "status": "candidate | active | paused | archived",
      "mode": "advisory | check",
      "severity": "normal | high",
      "keywords": ["..."],
      "paths": ["package.json", "test/"],
      "evidence": [
        { "kind": "manual | proposal | user-correction | tool-failure", "text": "...", "at": "...", "sessionId": "...", "cwd": "...", "tool": "..." }
      ],
      "checkCommand": "仅展示的命令文本",
      "encoded": null,
      "occurrences": 1,
      "firstSeenAt": "...",
      "lastSeenAt": "...",
      "hits": 0,
      "lastHitAt": null,
      "feedback": { "applicable": 0, "notApplicable": 0 },
      "source": "manual | auto-correction | auto-tool-failure",
      "dedupeKey": "...",
      "createdAt": "...",
      "updatedAt": "..."
    }
  ],
  "concepts": [
    { "id": "rc-...", "label": "概念名称", "aliases": ["别名"], "description": "", "status": "candidate | active | archived", "createdAt": "...", "updatedAt": "..." }
  ],
  "relations": [
    { "id": "rr-...", "from": "rc-...", "type": "is-a", "to": "rc-...", "status": "candidate | active | archived", "createdAt": "..." }
  ]
}
```

- `occurrences` 独立于证据条数：证据最多保留最近 50 条，次数继续增长。
- `hits` 记录 `rule_memory_search` / `rule_memory_check` 实际返回的次数。
- 写入字段有长度/数量上限：标题 200、正文 2000、证据 1000、关键词 100 字符 × 20、路径 400 字符 × 20。
- 存储采用临时文件原子替换，权限 `0600`。文件损坏、JSON 无效或版本不支持时报错并阻止写入，保留原文件。
- 当前没有跨进程锁；同一 profile 不要多进程同时写。
- v1 规则文件读取时兼容迁移为内存中的 v2（增加空 `concepts`、`relations`）；下次成功写入时落盘为 v2，已有规则原样保留。

## 轻量概念层（实验）

- 概念由 `label`、`aliases`、可选 `description` 组成，关系由 `from`、`type`、`to` 组成；概念和关系初始均为 `candidate`，不会参与规则检索或提示词注入。
- `POST /rule-memory/concepts` 提交概念候选；`POST /rule-memory/relations` 提交关系候选；两端必须指向已存在概念。
- `POST /rule-memory/concepts/<id>/status` 与 `/relations/<id>/status` 设置 `candidate/active/archived`。
- `POST /rule-memory/concepts/merge` 传入 `sourceId`、`targetId`，将来源标签和别名并入目标别名，并重定向关系端点。归并是显式、不可自动推断的治理动作。
- `listState()` 返回 `concepts`、`relations` 与派生的 `conceptConflicts`：归档概念不参与重复术语提示；重复名称/别名会提示关联概念；会闭合 `is-a` 环的候选或生效关系会提示环冲突。
- 冲突只提示，不阻止保存或强制解决；人可据此归并、归档或调整。当前不做语义相似度、事实推理、关系类型 schema 或自动启用。

## 自动捕获

默认只捕获用户纠正，工具失败默认关闭，避免与 `tdd-and-encode` skill 的失败测试证据重复。

- **用户纠正**：监听 `session/event` 的 `user/message`；只处理 `source.kind === 'user'` 的直接用户消息（注入的 user-role 上下文忽略）。文本匹配中英文纠正与记忆模式（“不对/错了/不要/改成/应该是/漏了/忘了/有问题/记住/下次…”，以及 `wrong / don't / should be / actually / remember / next time` 等）时创建候选；这类捕获可能包含测试指令，仍需人工审核。保留原文、`sessionId`、`cwd` 和时间。相同规范化文本在同一规则上合并并累加 `occurrences`。
- **工具失败（可选）**：通过 `tool/call` 配对 `tool/result`，仅在启用 `capture.toolFailures` 时按“工具名 + 规范化错误”创建候选。跳过 `rule_memory_*` 自身工具的失败。
- **子 agent（可选）**：默认跳过 `header.origin === 'subagent'` 的会话；设置 `capture.includeSubagents: true` 才捕获。
- 自动捕获不调用模型、不去重语义相似的改写；重复文本会合并，不同说法会各自成为候选，等待人工整理。

配置：

```yaml
capture:
  corrections: true
  toolFailures: false
  includeSubagents: false
```

也可以 `capture: false` 完全关闭。

## 提出与合并

`rule_memory_propose` 和面板创建都只生成/更新候选：

- 手动按规范化后的 `instruction` 去重；同一内容再次提出时合并证据、关键词、路径，`severity` 取较高值，`occurrences` 加一。
- 标题和正文保持已有值，避免自动/重复输入覆盖人工编辑。
- 归档规则不参与合并；再次出现时创建新候选，以保留历史决定。

## 检索与排序

检索输入任务描述和/或路径，只返回 `status === 'active'` 且 `encoded === null` 的规则：

- 没有关键词和路径的规则是**通用规则**，总是匹配；会进入系统提示词。
- 有关键词或路径的规则按作用域匹配：任务描述包含关键词（忽略大小写和标点）**或**任一输入路径包含规则路径子串（统一 `/`、忽略大小写）时匹配。
- 最多返回 8 条（`limit` 0–8）。
- 排序分值：高严重度 +3；重复次数 `log2(occurrences + 1)` 最高 +3；`applicable` 最多 +2，`notApplicable` 最多 -2；非高风险规则超过 30 天未命中 -1；同分按严重度、次数、最近出现时间和 ID 排序。
- 每次实际返回都会更新 `hits` 和 `lastHitAt`。
- 候选、暂停、归档和已固化规则不返回。

`rule_memory_check` 与检索共用匹配，但使用变更摘要，并在结果附带提醒：`checkCommand` 只是文本，需要 Agent 对照真实 diff 判断，插件不执行。

## 反馈与升级

- `rule_memory_feedback(id, applicable | not-applicable)` 只调整未来排序，不删除、不自动暂停。
- `needsEscalation`：规则为 `active`、未固化且 `occurrences >= 2` 时提示重复出现，应考虑固化检查。
- 插件只负责提示和关联；真正升级由 `tdd-and-encode` skill 固化成测试/lint/CI，然后用 `rule_memory_mark_encoded` 标记检查位置并退役。

## 提示词注入

`ctx.systemPrompt.section` 注册 `rule-memory` 段（`interpolate: false`，规则文本按用户数据处理）：

- 只注入最多 12 条生效的通用规则；不注入候选、暂停、归档或已固化规则。
- 带关键词/路径的规则不常驻提示词，由 Agent 调 `rule_memory_search` 获取。
- 注入文本明确规则是 advisory，不覆盖更高优先级指令，不执行命令。

## Agent 工具

- `rule_memory_propose`：`title`、`instruction`、`evidence` 必填；可选 `keywords`、`paths`、`severity`、`mode`、`checkCommand`。返回创建或合并结果。
- `rule_memory_search`：`query`、`paths`、`limit`。返回最多 8 条有 ID、正文、作用域、出现次数、最近证据和 `score` 的规则。
- `rule_memory_check`：`summary`、`paths`、`limit`。返回相关规则、`checkCommand` 文本和“不执行命令”的提醒。
- `rule_memory_feedback`：`id`、`outcome`。
- `rule_memory_mark_encoded`：`id`、`ref`。

## 管理与 HTTP API

Web 面板挂在 Plugins 的 bundle 配置页（`plugins.bundle.config`，key `dsh-rule-memory`），通过同源 API 读写：

- `GET /rule-memory/state`：返回版本、是否持久化、规则、统计和错误。
- `POST /rule-memory/rules`：创建手动候选（`title`、`instruction` 必填；`evidence` 可省略，默认“手动创建”）。
- `POST /rule-memory/rules/<id>`：编辑标题、正文、关键词、路径、严重度、模式、`checkCommand`。
- `POST /rule-memory/rules/<id>/status`：设置 `candidate/active/paused/archived`。
- `POST /rule-memory/rules/<id>/encoded`：`ref` 为字符串时标记固化，`null` 或空字符串取消固化。
- `DELETE /rule-memory/rules/<id>`：只允许删除已归档规则。
- `POST /rule-memory/concepts`、`POST /rule-memory/relations`：新增概念/关系候选。
- `POST /rule-memory/concepts/<id>/status`、`POST /rule-memory/relations/<id>/status`：治理状态。
- `POST /rule-memory/concepts/merge`：显式归并概念。

读取和写入都需要 DSH 连接认证；写操作校验同源（`Origin` 与 `Host` 一致）；JSON body 上限 64 KiB。错误状态：400 输入错误、401 未认证、403 跨源、404 未知规则/概念/关系、409 非归档删除或存储无效、413/415/405 按 HTTP 语义。

## 与 `tdd-and-encode` 的关系

- **插件**：记住、计数、检索、反馈、审核、固化状态。
- **tdd skill**：把可验证的错误固化为架构、类型、lint 或测试；同一个错误出现两次才算一类。
- **仓库检查**：真正生效、可阻断错误的结构。
- 插件不安装 tdd skill，也不声称自己能强制拦截；`rule_memory_mark_encoded` 只有在检查真实存在并会运行时才应调用。

## 非目标（MVP）

- 不做语义/向量检索，不做 diff 解析，不自动判断规则是否过时。
- 不自动启用、自动删除、自动暂停高风险规则。
- 不自动改写规则正文或作用范围；人工编辑。
- 不执行 `checkCommand`，不阻断提交或工具调用。
- 不监听所有测试失败并据此判断规则；工具失败捕获默认关闭。
- 不跨 profile 同步，不做多进程并发合并。

## 验收与试验

自动测试覆盖：匹配/排序、候选合并、证据上限、跨会话自动纠正、可选工具失败捕获、子 agent 跳过、提示词仅注入通用生效规则、反馈改变排序、固化后从检索和提示词退役、持久化/损坏文件保护、HTTP 鉴权/同源/状态流转、面板注册与双语字典。

**一周试验的判定标准**：

1. 有来自其他会话的候选（证据含不同 `sessionId`），而不是只在当前会话内打转；
2. 同一规则能随重复出现累加，而不是不断产生重复候选；
3. 有候选被启用、固化到真实检查；
4. 若积累出的内容基本重复 `tdd-and-encode` skill / `AGENTS.md` 已有规则，说明插件当前没有必要继续投入；
5. 若有用的是“跨会话自动捕获的、skill 不会看到的用户纠正”，再考虑继续扩展。
