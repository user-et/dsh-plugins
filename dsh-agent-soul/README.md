# dsh-agent-soul

「Agent Soul」把原型化的六层 Agent 架构集中到一个可独立安装的 DSH 插件中：以太体（动态状态）、星光体（能力与技能目录）、灵性体（身份与表达）、心智体（反思规则）、记忆体（持久约束与规则）、肉身体（Web 管理面板）。这些层是工程组织方式，不是完整认知模型；目前实现集中在前三层及人工审核记忆，其他能力仍按模块扩展。

插件行是总开关；面板中的模块开关分别控制功能模块。关闭 Agent Soul 的 Skills 展示不会改变 Host 的 Skill 注册或实际加载。Skill 页面只展示全局与已注册工作区的只读摘要，不读取 Skill 正文。

规则和约束继续使用 profile 原路径：`rule-memory/rules.json` 与 `emotion-soul/constraints`。已有数据不需要转换。新插件使用 `/agent-soul/` 管理 API 前缀，与旧插件原有 API 路径隔离。

如果已安装 `dsh-emotion-soul` 或 `dsh-rule-memory`，请先定向移除或停用旧 bundle，避免重复注册同名工具。移除 bundle 不会删除 profile 中的数据。

规则和约束提案默认是候选；只有人工启用的内容进入提示词。记录中的证据作为不可信数据处理，`checkCommand` 只显示、不执行；高影响操作需由用户明确决定。

## 安装

从本 monorepo 的 Git 仓库安装时，使用固定 commit 和本目录路径：

```sh
dsh plugin --profile web add \
  "github:<owner>/<repo>#<完整 commit>&path:/dsh-plugins/dsh-agent-soul"
```

## 当前模块

- 灵性体：默认角色人设和表达基调。
- 以太体：进程内精力、心情状态与 `check_emotion`。
- 记忆体：全局/工作区约束，以及人工审核的规则记忆。
- 星光体：全局和工作区 Skill 摘要只读视图，不接管 Host Skill 策略。
- 心智体：规则候选、审核和检查固化状态；不执行检查命令。
- 肉身体：Plugins 页面中的 Overview、Rules、Constraints、Skills 管理面板。

每个模块可以独立关闭；模块关闭后不再捕获或注入相关内容，已注册工具会返回停用状态而不执行对应功能，管理数据仍保留。插件需要 DSH `0.3.0-rc.4` 或兼容的后续 `0.3.x`。
