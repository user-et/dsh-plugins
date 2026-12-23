# dsh-agent-soul

## 从旧插件迁移

如果要从 `dsh-emotion-soul` 或 `dsh-rule-memory` 升级，请按顺序操作：

1. 在准备使用 Agent Soul 的**同一个 DSH profile** 中，先停用或定向移除已安装的旧 bundle，避免重复注册同名工具。移除 bundle 不会删除 profile 数据。
2. 在该 profile 安装并启用 `dsh-agent-soul`，然后启动 profile。
3. Agent Soul 首次启动时会把旧路径中的规则与约束导入该 profile 的 DSH storage domain。

| 旧插件 | 旧数据路径 | 新数据路径 |
|---|---|---|
| `dsh-rule-memory` | `<profile>/rule-memory/rules.json` | profile-scoped `agent_soul_<SHA-256(canonical profile path)>` domain |
| `dsh-emotion-soul` 的约束记忆 | `<profile>/emotion-soul/constraints/` | 同一 domain 的 constraints state |

- domain 中已有状态时以 domain 为准，不重新导入或覆盖。
- 旧路径中的数据不会删除，仍可作为回退副本。
- 自动迁移只检查旧插件的默认 profile 路径。若 `dsh-rule-memory` 使用过自定义 `storageDir`，请先备份其 `rules.json` 并人工合并到默认旧路径；自定义路径不会被自动发现。
- Agent Soul 要求 profile 提供 DSH `storageDomain`（标准 DSH profile 已挂载 storage hub、JSON backend 和 domain provider）；缺失时插件会明确启动失败，不会静默退回文件存储。
- DSH JSON storage 默认位于 `$DSH_HOME/storages/`。备份 profile 持久数据时也要备份此目录；domain 名称按 profile 的规范化路径隔离。
- 自动迁移只涵盖规则与约束文件；旧插件的进程内情绪状态不持久化，插件包内自定义的 `soul.json` 也不会自动迁入。

迁移完成后，可在 Agent Soul 的 Rules 和 Constraints 页面检查数据。管理 API 使用 `/agent-soul/` 前缀，与旧插件的 API 路径隔离。

## 插件概览

「Agent Soul」把原型化的六层 Agent 架构集中到一个可独立安装的 DSH 插件中：以太体（动态状态）、星光体（能力与技能目录）、灵性体（身份与表达）、心智体（反思规则）、记忆体（持久约束与规则）、肉身体（Web 管理面板与 Live2D 悬浮载体）。这些层是工程组织方式，不是完整认知模型；目前实现集中在身份、状态、人工审核记忆、Skill 摘要与工作区项目 Skill 管理，其他能力仍按模块扩展。

可打开[架构导览](docs/architecture.html)查看 bundle 目录、入口装配、Host/Client 模块、DSH 扩展点与数据流；其中单独详解规则和约束候选的提议、审核及注入流程。

插件行是总开关；面板中的模块开关分别控制功能模块。关闭 Agent Soul 的 Skills 展示不会改变 Host 的 Skill 注册或实际加载。Skills 页保留全局与已注册工作区的只读摘要；另可在已注册工作区已有的 `.agents/skills` 目录下新建、编辑和删除项目 Skill，写入会校验 frontmatter、目录 containment 和并发版本，不修改全局 Skill 或 Host Skill 策略。

## 当前模块

- 灵性体：默认角色人设和表达基调。
- 以太体：进程内精力、心情状态与 `check_emotion`。
- 记忆体：全局/工作区约束，以及人工审核的规则记忆。
- 星光体：全局和工作区 Skill 摘要只读视图，并提供已注册工作区 `.agents/skills` 项目 Skill 的创建、编辑和删除；不接管 Host Skill 策略。
- 心智体：规则候选、审核和检查固化状态；不执行检查命令。
- 肉身体：Plugins 页面中的 Overview、Settings、Rules、Constraints、Skills 管理面板；另通过 DSH Web 的 `shell.overlay` 注册独立 Live2D 悬浮层，可拖动、用方向键移动、隐藏/恢复，载入失败可重试。模型从外部地址载入，需要网络可用；素材版权归 Live2D Inc.，发布或再分发前须核实示例素材条款与 Cubism Core 许可，本地使用不代表已获公开发布授权。

## 安装

从本 monorepo 的 Git 仓库安装时，使用固定 commit 和本目录路径：

```sh
dsh plugin --profile web add \
  "github:<owner>/<repo>#<完整 commit>&path:/dsh-agent-soul"
```

## 数据边界

规则和约束提案默认是候选；只有人工启用的内容进入提示词。记录中的证据作为不可信数据处理，`checkCommand` 只显示、不执行；高影响操作需由用户明确决定。

每个模块可以独立关闭；模块关闭后不再捕获或注入相关内容，已注册工具会返回停用状态而不执行对应功能，管理数据仍保留。插件需要 DSH `0.3.0-rc.4` 或兼容的后续 `0.3.x`。
