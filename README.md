# DSH 插件工作区

DeepSeek Harness（DSH）插件的 monorepo。每个顶层目录是一个可独立安装的 DSH bundle；本仓库共享开发约定、检查脚本、模板和 Git 忽略规则。

## 插件

| 目录 | 作用 |
|---|---|
| [`dsh-cluster/`](dsh-cluster/README.md) | 分布式 Agent 集群：单调度器（FE）+ 多 worker（BE）、SQLite 状态、租约/重派、全局面板、Tailscale Funnel sidecar、节点级 token 与 worker 入群向导。 |
| [`dsh-emotion-soul/`](dsh-emotion-soul/README.md) | 角色人设、进程内情绪状态和 `check_emotion` 工具。 |
| [`dsh-rule-memory/`](dsh-rule-memory/README.md) | profile 级规则记忆：捕获纠正候选、人工审核、检索反馈，以及固化到检查后退役。 |
| [`dsh-approval-rules/`](dsh-approval-rules/README.md) | 确定性审批规则：内置只读模板、`plugin_manager` 写操作候选、同类归纳为动作级规则和放行记录。 |

> dsh-cluster 架构导览（单文件 HTML）：[dsh-cluster/docs/guide.html](dsh-cluster/docs/guide.html)

## 目录结构

```text
.
├── .gitignore                 # monorepo 通用兜底规则
├── AGENTS.md                  # 工作区规则与规则 ↔ 检查对照表
├── README.md
├── scripts/
│   ├── check-workspace.mjs    # 插件目录与独立 .gitignore 检查
│   └── check-packages.mjs     # 每个插件可单独打包/安装的检查
├── templates/plugin/          # 新插件模板（含 .gitignore）
├── dsh-cluster/
├── dsh-emotion-soul/
├── dsh-rule-memory/
└── dsh-approval-rules/
```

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

- `path:` 的路径以 `/` 开头；改成 `path:/dsh-emotion-soul` 等即可安装其他插件。
- 只安装指定子目录，不会连带安装其他插件。
- 如果某个插件单独拆成独立仓库，且仓库根目录就是插件包，可以省略 `path:`。
- 私有仓库需要先在环境中配置 GitHub 认证（credential helper、SSH 或相应环境凭据）；不要把 token 写进仓库。

当前仓库是 monorepo；不要把整个仓库根地址当作单个插件地址。

## Git 与忽略规则

- 根 [`.gitignore`](.gitignore) 是通用兜底规则；每个插件目录必须有自己的 `.gitignore`，新插件从 [`templates/plugin/.gitignore`](templates/plugin/.gitignore) 复制。
- 共享忽略范围包括依赖（`node_modules/`、`.pnpm-store/`）、构建/测试缓存、日志、环境变量和密钥文件、本地 DSH/临时状态、SQLite 数据库、集群 token/join 文件、打包产物（`*.tgz`）以及编辑器/系统文件。
- `dist/` 由插件自行决定：`dsh-emotion-soul` 有意提交 `dist/` 以支持从 Git 直接安装；其他插件按各自 `.gitignore` 处理。
- 集群数据库、token、`worker-join`、`approval-rules/state.json`、`rule-memory/rules.json` 等运行时数据属于 profile，不应放进插件源码。
- 这是单一 monorepo；不要在插件目录内再创建嵌套 `.git` 仓库。

## 开发与验证

工作区规则和“规则 ↔ 检查”表见 [`AGENTS.md`](AGENTS.md)。改代码、文档或配置时，先写失败检查，再做最小实现，最后验证；DSH 插件的结构与 API 以当前安装版本的文档和包源码为准。仓库的强制契约是 `scripts/` 下的检查和各插件测试，不依赖任何外部 skill。

```sh
# 所有插件目录都必须有独立 .gitignore
node scripts/check-workspace.mjs

# 每个插件都能单独打包/安装，且打包文件已入库
node scripts/check-packages.mjs

# 插件测试（存在 scripts.test 的插件）
pnpm --dir dsh-cluster test
pnpm --dir dsh-approval-rules test
pnpm --dir dsh-rule-memory test

# dsh-emotion-soul 是预构建插件
pnpm --dir dsh-emotion-soul run build
```

各插件的功能、配置、限制和许可证分别见各自的 README 与 `LICENSE`。
