# DSH 插件工作区

DeepSeek Harness（DSH）插件的 monorepo。每个顶层目录是一个可独立安装的 DSH bundle；本仓库共享开发约定、检查脚本、模板和 Git 忽略规则。

## 插件

| 目录 | 作用 |
|---|---|
| [`dsh-agent-soul/`](dsh-agent-soul/README.md) | 统一的 Agent Soul：角色人设、进程内情绪状态、规则与约束记忆、Skill 只读摘要和 Live2D 面板。新安装或从旧插件迁移时使用此插件。 |
| [`dsh-cluster/`](dsh-cluster/README.md) | 分布式 Agent 集群：单调度器（FE）+ 多 worker（BE）、SQLite 状态、租约/重派、全局面板、Tailscale sidecar、节点级 token 与 worker 入群向导。 |
| [`dsh-approval-rules/`](dsh-approval-rules/README.md) | 确定性审批规则：内置只读模板、`plugin_manager` 写操作候选、同类归纳为动作级规则和放行记录。 |
| [`dsh-emotion-soul/`](dsh-emotion-soul/README.md) | 旧版独立插件，提供角色人设、进程内情绪状态和 `check_emotion`；新安装请使用 Agent Soul。 |
| [`dsh-rule-memory/`](dsh-rule-memory/README.md) | 旧版独立规则记忆插件；新安装请使用 Agent Soul。 |

Emotion Soul 和 Rule Memory 已迁移到 Agent Soul。不要在同一 profile 同时启用旧插件和 Agent Soul；现有部署请按 Agent Soul README 的迁移步骤处理。

> dsh-cluster 架构导览（单文件 HTML）：[dsh-cluster/docs/guide.html](dsh-cluster/docs/guide.html)
> Agent Soul 架构导览（单文件 HTML）：[dsh-agent-soul/docs/architecture.html](dsh-agent-soul/docs/architecture.html)

## 目录结构

```text
.
├── .gitignore                 # monorepo 通用兜底规则
├── AGENTS.md                  # 工作区规则与规则 ↔ 检查对照表
├── README.md
├── scripts/
│   ├── check-workspace.mjs    # 插件目录、.gitignore 与 Host 骨架检查
│   └── check-packages.mjs     # 每个插件可单独打包/安装的检查
├── templates/plugin/          # 新插件模板与模块骨架约定
├── dsh-agent-soul/            # 统一的人设、状态与记忆插件
├── dsh-approval-rules/        # 审批规则
├── dsh-cluster/
├── dsh-emotion-soul/          # 旧版，迁移到 Agent Soul
└── dsh-rule-memory/           # 旧版，迁移到 Agent Soul
```

## 插件骨架

所有插件保持独立 package；运行时代码和依赖只属于对应插件。Host 插件的包内结构以 [`templates/plugin/ARCHITECTURE.md`](templates/plugin/ARCHITECTURE.md) 为准：根入口负责兼容 DSH 的公开路径，`src/host/` 负责 Host 组合，领域逻辑、外部副作用和 Client 源码按需进入各自层。共同的是职责边界和依赖方向，不是强制每个插件都创建同一组空目录。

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

- `path:` 的路径以 `/` 开头；改成 `path:/dsh-agent-soul` 等即可安装其他插件。旧版插件只用于维护既有部署。
- 只安装指定子目录，不会连带安装其他插件。
- 如果某个插件单独拆成独立仓库，且仓库根目录就是插件包，可以省略 `path:`。
- 私有仓库需要先在环境中配置 GitHub 认证（credential helper、SSH 或相应环境凭据）；不要把 token 写进仓库。

当前仓库是 monorepo；不要把整个仓库根地址当作单个插件地址。

## Git 与忽略规则

- 根 [`.gitignore`](.gitignore) 是通用兜底规则；每个插件目录必须有自己的 `.gitignore`，新插件从 [`templates/plugin/.gitignore`](templates/plugin/.gitignore) 复制。
- 共享忽略范围包括依赖（`node_modules/`、`.pnpm-store/`）、构建/测试缓存、日志、环境变量和密钥文件、本地 DSH/临时状态、SQLite 数据库、集群 token/join 文件、打包产物（`*.tgz`）以及编辑器/系统文件。
- `dist/` 由插件自行决定：`dsh-emotion-soul` 有意提交 `dist/` 以支持从 Git 直接安装；其他插件按各自 `.gitignore` 处理。
- 集群数据库、token、`worker-join`、`approval-rules/state.json`、`rule-memory/rules.json` 等运行时数据属于 profile，不应放进插件源码。Agent Soul 的规则与约束状态保存在 DSH storage domain（`$DSH_HOME/storages/`）；迁移完成后旧路径文件会保留作回退副本。
- 这是单一 monorepo；不要在插件目录内再创建嵌套 `.git` 仓库。

## 开发与验证

工作区规则和“规则 ↔ 检查”表见 [`AGENTS.md`](AGENTS.md)。改代码、文档或配置时，先写失败检查，再做最小实现，最后验证；DSH 插件的结构与 API 以当前安装版本的文档和包源码为准。仓库的强制契约是 `scripts/` 下的检查和各插件测试，不依赖任何外部 skill。

提交前检查总 README 和本次影响插件的 README 是否仍准确，特别是插件清单与定位、安装方式、目录结构、用户可见功能/限制和验证命令。上述信息有变化时同步更新文档；纯内部改动经审查确认无需更新时，不要求机械改 README。

```sh
# 所有插件目录都必须有独立 .gitignore
node scripts/check-workspace.mjs

# 每个插件都能单独打包/安装，且打包文件已入库
node scripts/check-packages.mjs

# 插件测试（包含旧插件维护测试）
pnpm --dir dsh-cluster test
pnpm --dir dsh-approval-rules test
pnpm --dir dsh-agent-soul test
pnpm --dir dsh-rule-memory test
pnpm --dir dsh-emotion-soul test
```

各插件的功能、配置、限制和许可证分别见各自的 README 与 `LICENSE`。
