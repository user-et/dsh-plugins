# DSH 插件工作区

DeepSeek Harness（DSH）插件的 monorepo。每个顶层目录是一个可独立安装的 DSH bundle；本仓库共享开发约定、检查脚本、模板和 Git 忽略规则。

## 插件

| 目录 | 作用 |
|---|---|
| [`dsh-agent-soul/`](dsh-agent-soul/README.md) | 统一的 Agent Soul：六模块架构（身份、状态、能力、心智治理、记忆边界、肉身体）、Skill/MCP 摘要和 Live2D 面板。记忆体当前未实现；新安装或从旧插件迁移时使用此插件。 |
| [`dsh-cluster/`](dsh-cluster/README.md) | 分布式 Agent 集群：单调度器（FE）+ 多 worker（BE）、SQLite 状态、租约/重派、全局面板、Tailscale sidecar、节点级 token 与 worker 入群向导。 |
| [`dsh-approval-rules/`](dsh-approval-rules/README.md) | 确定性审批规则：内置只读模板、`plugin_manager` 写操作候选、同类归纳为动作级规则和放行记录。 |
| [`dsh-emotion-soul/`](dsh-emotion-soul/README.md) | 已冻结的历史插件，仅供既有安装迁移参考；停止维护，不纳入后续架构迁移和常规更新。 |
| [`dsh-rule-memory/`](dsh-rule-memory/README.md) | 已冻结的历史插件，仅供既有安装迁移参考；停止维护，不纳入后续架构迁移和常规更新。 |

Emotion Soul 和 Rule Memory 已迁移到 Agent Soul。不要在同一 profile 同时启用旧插件和 Agent Soul；现有部署请按 Agent Soul README 的迁移步骤处理。两个旧插件已冻结，后续改造、测试和常规文档更新均忽略它们。

## 通用 Agent Skills

仓库根 `.agents/skills/` 存放 DSH 项目级 skill，DSH 会通过项目技能根发现。

| Skill | 作用 |
|---|---|
| [`arch-convergence-cleanup`](.agents/skills/arch-convergence-cleanup/SKILL.md) | 多次架构变迁后的收敛清理：盘点有效路径、确定清理边界、按需保留未来空位，并输出验收/回退计划。当前案例见 [dsh-cluster 盘点](.agents/skills/arch-convergence-cleanup/examples/dsh-cluster.md)。 |

> dsh-cluster 实现规格：[dsh-cluster/docs/SPEC.md](dsh-cluster/docs/SPEC.md) · 架构：[dsh-cluster/docs/ARCHITECTURE.md](dsh-cluster/docs/ARCHITECTURE.md) · 可视化导览：[dsh-cluster/docs/guide.html](dsh-cluster/docs/guide.html)
> Agent Soul 架构导览（单文件 HTML）：[dsh-agent-soul/docs/architecture.html](dsh-agent-soul/docs/architecture.html)

## 目录结构

```text
.
├── .gitignore                 # monorepo 通用兜底规则
├── .agents/skills/            # 项目级通用 Agent Skills
├── AGENTS.md                  # 工作区规则与规则 ↔ 检查对照表
├── README.md
├── scripts/
│   ├── check-workspace.mjs    # 活跃插件目录、.gitignore 与 runtime 骨架检查
│   └── check-packages.mjs     # 活跃插件可单独打包/安装的检查
├── templates/plugin/          # 新插件模板与模块骨架约定
├── dsh-agent-soul/            # 六模块 Agent Soul 与 Live2D 载体
├── dsh-approval-rules/        # 审批规则
├── dsh-cluster/
├── dsh-emotion-soul/          # 已冻结，不再维护
└── dsh-rule-memory/           # 已冻结，不再维护
```

## 插件骨架

所有活跃插件保持独立 package；运行时代码和依赖只属于对应插件。包内结构以 [`templates/plugin/ARCHITECTURE.md`](templates/plugin/ARCHITECTURE.md) 为准：根入口负责兼容 DSH 的公开路径，DSH runtime 集成放在 `src/runtime/`，Client 源码按构建方式放在 `src/client/`；领域逻辑和外部副作用按需进入各自层。共同的是职责边界和依赖方向，不是强制每个插件都创建同一组空目录。已冻结的 Emotion Soul 和 Rule Memory 不参与后续迁移和常规维护。

## 安装

需要 Node 24 和可运行的 DSH CLI。`web` 只是示例 profile 名，换成实际使用的 profile。

本地安装某个插件：

```sh
dsh plugin --profile web add /workspace/dsh_plugins/dsh-cluster
```

也可以在 DSH 的 **Plugins → Add plugin** 中选择对应插件目录。

从本 monorepo 的 Git 仓库安装单个插件时，必须带 `path:` 参数指定子目录，并建议固定到完整 commit：

```sh
git rev-parse HEAD
dsh plugin --profile web add \
  "github:<owner>/<repo>#<完整 commit>&path:/dsh-cluster"
```

- `path:` 的路径以 `/` 开头；改成 `path:/dsh-agent-soul` 等即可安装其他插件。已冻结插件只用于既有部署迁移。
- 只安装指定子目录，不会连带安装其他插件。
- 如果某个插件单独拆成独立仓库，且仓库根目录就是插件包，可以省略 `path:`。
- 私有仓库需要先在环境中配置 GitHub 认证（credential helper、SSH 或相应环境凭据）；不要把 token 写进仓库。

当前仓库是 monorepo；不要把整个仓库根地址当作单个插件地址。

## Git 与忽略规则

- 根 [`.gitignore`](.gitignore) 是通用兜底规则；每个插件目录必须有自己的 `.gitignore`，新插件从 [`templates/plugin/.gitignore`](templates/plugin/.gitignore) 复制。
- 共享忽略范围包括依赖（`node_modules/`、`.pnpm-store/`）、构建/测试缓存、日志、环境变量和密钥文件、本地 DSH/临时状态、SQLite 数据库、集群 token/join 文件、打包产物（`*.tgz`）以及编辑器/系统文件。
- `dist/` 由插件自行决定：`dsh-emotion-soul` 有意提交 `dist/` 以支持从 Git 直接安装；其他插件按各自 `.gitignore` 处理。
- 集群数据库、token、`worker-join`、`rule-memory/rules.json` 等运行时数据属于 profile，不应放进插件源码。`dsh-approval-rules` 的状态位于 `$DSH_HOME/storages/dsh-approval-rules/<profile>/state.json`；旧 `<profile>/approval-rules/state.json` 会自动迁移并保留作备份。Agent Soul 的治理规则、概念关系、证据和提炼账本保存在 DSH storage domain（`$DSH_HOME/storages/`）；迁移完成后旧路径文件会保留作回退副本。
- 这是单一 monorepo；不要在插件目录内再创建嵌套 `.git` 仓库。

## 开发与验证

工作区规则和“规则 ↔ 检查”表见 [`AGENTS.md`](AGENTS.md)。改代码、文档或配置时，先写失败检查，再做最小实现，最后验证；DSH 插件的结构与 API 以当前安装版本的文档和包源码为准。仓库的强制契约是 `scripts/` 下的检查和各插件测试，不依赖任何外部 skill。

提交前检查总 README 和本次影响插件的 README 是否仍准确，特别是插件清单与定位、安装方式、目录结构、用户可见功能/限制和验证命令。上述信息有变化时同步更新文档；纯内部改动经审查确认无需更新时，不要求机械改 README。

```sh
# 所有插件目录都必须有独立 .gitignore
node scripts/check-workspace.mjs

# 每个活跃插件都能单独打包/安装，且打包文件已入库
node scripts/check-packages.mjs

# 活跃插件测试（不包含已冻结的 Emotion Soul 和 Rule Memory）
pnpm --dir dsh-cluster test
pnpm --dir dsh-approval-rules test
pnpm --dir dsh-agent-soul test
```

各插件的功能、配置、限制和许可证分别见各自的 README 与 `LICENSE`。
