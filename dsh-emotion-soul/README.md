# dsh-emotion-soul

> **新安装请直接使用 [dsh-agent-soul](../dsh-agent-soul/README.md)。** 本插件是旧版独立实现，不再是角色、人设、情绪或约束记忆功能的推荐安装入口。若 profile 已安装本插件，按下方迁移步骤切换；不要在同一 profile 同时启用两个插件。

窗口中显示为「心绪灵伴」。

为 DeepSeek Harness（DSH）提供角色人设、进程内情绪状态和 `check_emotion` 工具的实验性 Cordis 插件。当前版本为 `0.2.0`，声明兼容 DSH `0.2.x` 与 `0.3.x` 版本（最低 `0.2.0`）。

本插件是 [DSH 插件工作区](../README.md) monorepo 的顶层插件；旧仓库 `github:user-et/dsh-emotion-soul` 保留为历史来源。

## 迁移到 dsh-agent-soul

如果要在现有 profile 中替换本插件，请使用**原来的 profile**，按以下顺序操作：

1. 先备份自定义 `soul.json` 中需要保留的人设文本。它属于旧插件包内容，不在 profile 数据目录中，也不会自动迁移。
2. 定向移除旧 bundle：

   ```sh
   dsh plugin --profile web remove dsh-emotion-soul
   ```

   将 `web` 换成要迁移的 profile 名称。
3. 在同一个 profile 安装并启用 [dsh-agent-soul](../dsh-agent-soul/README.md)（从 Plugins 页面添加时选择 `dsh-agent-soul`；Git/local 安装命令见新插件 README），然后启动该 profile。
4. 首次启动时，Agent Soul 自动把约束记忆从 `<profile>/emotion-soul/constraints/` 导入该 profile 的 DSH storage domain。到 Agent Soul 的 Constraints 页面检查记录。

已有 domain 状态优先保留，不会被旧文件覆盖；旧路径文件也不会删除。只有约束记忆会自动迁移：进程内精力/心情在重启后重置。自定义 `soul.json` 不会导入 Agent Soul；请保留备份，切换后 Agent Soul 使用自己的默认人设。不要把整个 profile 删除来完成切换。

需要完整迁移说明时，查看 [Agent Soul 迁移指南](../dsh-agent-soul/README.md#从旧插件迁移)。

## 功能

- 从 `soul.json` 读取人设，并将其写入 Agent 的系统提示词。
- 维护精力和心情：收到用户消息时精力下降、心情小幅随机变化；一段时间无交互后逐渐恢复。
- 注册 `check_emotion` 工具，返回全局共享的精力、心情和当前语气说明。
- 精力和心情在当前进程内全局共享；工作区事务内容不写入这份状态。
- 可在 Plugins 配置中调整初始精力、基准心情、每条消息的变化幅度与消耗、休息恢复节奏及语气阈值。
- 在 Plugins 页面打开本插件的配置项，将 `enabled` 开关切换为开启或停用；停用后不会注入人设、更新状态，工具会返回停用提示。
- 管理跨会话约束记忆：全局与工作区分开存储；Agent 提交的内容只会成为候选，需人工启用后才注入提示词。

情绪状态仅保存在当前进程内，重启后重置。约束记忆写入 profile 目录，若运行环境未提供 profile 目录则退回进程内存储，重启后清空。插件不实现 RAG；提示词只在存在 Agent 上下文时注入。

## 设计构想

本项目提出一个用于指导实现与扩展的六层 Agent 架构构想。它是工程设计地图，不是心理学或认知科学中公认的完整人格模型；各层职责可以交互、重叠，具体边界会随实现演进。以下内容是长期设想，未标明已实现的部分都还在规划中：

| 部分 | 目标与职责 | 当前状态 |
|---|---|---|
| **以太体：动态状态** | 表示精力、心情、动机等短期状态，并参与调节回复。 | 已有进程内情绪原型；重启后重置。 |
| **星光体：能力与行动扩展** | 通过插件接入外部平台或工具（例如 QQ、微信等渠道），并扩展专门能力、工作流程与可复用技能。长期使用中经验证、整理并固化的技能，也可作为能力模块提供；这不意味着插件会自动从交互中学习或自我修改。 | 当前插件项目本身是 Cordis 插件，但星光体的统一能力/技能体系尚未实现。 |
| **灵性体：身份与表达** | 定义角色身份、性格、价值取向和表达方式，并影响系统提示词。 | 已实现静态 JSON 人设和提示词注入。 |
| **心智体：反思与自我调节** | 根据经历评估行为与策略，归纳认知、形成目标，并在受控规则下调整后续行为。 | 规划中，尚未实现。 |
| **记忆体：持久信息与检索** | 管理跨会话记忆，并按需检索相关上下文（可包含 RAG）。 | 规划中，尚未实现。 |
| **肉身体：感知与呈现** | 承接外界输入和行动输出，包括聊天界面、头像、Live2D 或其他交互载体。 | 规划中，尚未实现。 |

可以把整体运行过程想象为：**接收输入 → 检索相关记忆与状态 → 由星光体能力处理或规划 → 灵性体、以太体及安全约束共同调节 → 经肉身体输出或行动 → 心智体反思，并在需要时更新记忆**。这是便于讨论的逻辑流程，不要求所有实现都采用严格串行或互不重叠的模块。

## 项目结构

```text
dsh-emotion-soul/
├── cordis.patch.yml       # DSH bundle patch：把插件加入 profile
├── package.json           # 包入口、依赖、构建命令和 DSH bundle 元数据
├── pnpm-lock.yaml         # 锁定依赖版本
├── tsconfig.json          # TypeScript 构建配置，输出到 dist/
├── docs/
│   ├── guide.html         # 离线交互导览
│   └── architecture.html  # 离线架构与数据流说明
├── scripts/
│   └── copy-assets.mjs    # 将人设 JSON 复制到构建目录
├── src/
│   ├── emotion-soul.ts      # 插件接线：工具、事件和提示词注入
│   ├── constraint-http.ts   # 认证的约束管理 API
│   ├── constraint-memory.ts # 全局/工作区隔离的候选与启用状态存储
│   ├── emotion-state.ts     # 全局状态演进及语气判断
│   └── soul.json            # 默认人设
├── client.js                # Plugins 配置页与约束审核界面
├── test/
│   ├── emotion-state.test.mjs
│   ├── constraint-memory.test.mjs
│   ├── constraint-route.test.mjs
│   ├── client.test.mjs
│   └── guide.test.mjs
├── dist/                  # 已提交的预构建 JS、类型声明和 soul.json
├── LICENSE                # MIT 许可证
└── README.md              # 功能、构想、安装和开发说明
```

也可以直接打开 [离线导览](./docs/guide.html)，查看状态模拟、全局与工作区边界及配置项说明。
也可以打开 [架构说明](./docs/architecture.html)，查看模块职责、消息数据流、约束生命周期、提示词布局和验证方式。

## 旧插件安装与维护

以下安装方式仅用于恢复或维护已有的旧版部署；新用户请使用 [dsh-agent-soul](../dsh-agent-soul/README.md)。需要已安装并可运行的 DSH CLI。将示例中的 profile 名称换成实际值。

**从当前 monorepo 的 Git 仓库安装**（仓库已跟踪 `dist/`，安装不需要临时编译）：

```sh
dsh plugin --profile web add \
  "github:<owner>/<repo>#<完整 commit>&path:/dsh-emotion-soul"
```

`path:` 必须指向 monorepo 中的 `dsh-emotion-soul` 子目录，并建议固定完整 commit。旧的独立仓库 `github:user-et/dsh-emotion-soul` 仍可作为历史来源；本工作区以 monorepo 路径为准。

**从本地目录或下载好的 `.tgz` 安装**：

```sh
dsh plugin --profile web add /workspace/dsh_plugins/dsh-emotion-soul
# 或
dsh plugin --profile web add "/path/to/dsh-emotion-soul-0.1.0.tgz"
```

Windows PowerShell 请把示例路径换成实际绝对路径，例如 `E:\downloads\dsh-emotion-soul-0.1.0.tgz`。`.tgz` 必须先下载到本地；Git 仓库地址不会自动指向仓库中的压缩包。选择一种安装方式即可。

升级已安装的同名 bundle 时，先让管理器移除旧 bundle，再安装新目录；不要让插件自身在运行中删除自己：

```sh
dsh plugin --profile web remove dsh-emotion-soul
dsh plugin --profile web add /workspace/dsh_plugins/dsh-emotion-soul
```

这一步只移除该 bundle，不会清空整个 profile。安装后可检查组合配置和启动日志：

```sh
dsh --profile web --dump-config
dsh --profile web
```

在配置中应看到 `dsh-emotion-soul` / `emotion-soul`；启动日志应显示 `soul.json` 已加载。如果管理器提示 `already-installed`，说明同名 bundle 仍在 profile 中，应先执行上面的定向 remove，再安装新来源；不要直接删除整个 profile。

## 旧版功能参考

启动 profile 后，插件会在 Agent 的系统提示词中加入人设；正常对话时用户消息会影响全局情绪状态。想查看数值时，可请 Agent 调用 `check_emotion`，返回全局范围的精力、心情和当前语气。工具是否在某次对话中被调用，仍取决于 Agent 的工具选择；查看数值时可明确提出调用工具。

在 Plugins 页面打开 `emotion-soul` 行的 Configure 页面，可编辑情绪参数并审核约束记忆。全局记忆对所有工作区可用；工作区记忆仅在会话 cwd 落入已注册工作区时注入。`constraint_memory_propose` 只创建候选，必须在页面中手动启用；归档候选或已启用条目会停止注入，删除只允许用于已归档条目。不要保存秘密或短期事务上下文。

## 自定义

角色身份和表达在**项目源码**的 `src/soul.json` 中设置：

| 字段 | 作用 |
|---|---|
| `name` | 角色名称，目前用于加载日志，不会自动加入提示词。 |
| `persona` | 注入 Agent 系统提示词的人设描述；可直接改写语气和行为习惯。 |

情绪参数在 Plugins 页面插件配置中调整，配置会由 DSH 持久保存。主要字段如下：

| 配置项 | 默认值 | 作用 |
|---|---:|---|
| `initialEnergy` | 80 | 进程首次初始化时的精力。 |
| `baselineMood` | 65 | 休息时趋近的基准心情。 |
| `moodChangeRange` | 10 | 每条用户消息引起的随机心情变化总范围。 |
| `energyCostPerMessage` | 1 | 每条用户消息消耗的精力。 |
| `recoveryDelayMs` | 300000 | 停止交互后开始恢复前的等待时间。 |
| `recoveryIntervalMs` | 60000 | 恢复计算间隔。 |
| `energyRecoveryPerInterval` | 2 | 每个恢复间隔增加的精力。 |
| `moodRecoveryRatio` | 0.15 | 每个恢复间隔向基准心情靠近的比例。 |
| `tiredEnergyThreshold` | 30 | 低于该精力值时注入疲惫语气。 |
| `highMoodThreshold` / `lowMoodThreshold` | 80 / 40 | 注入轻快或低落语气的心情阈值。 |

更改角色人设源码后重新构建，再更新你的安装来源并重启 profile：

```sh
pnpm install
pnpm run build
pnpm pack
```

`build` 会把 JS、类型声明和 `soul.json` 写入 `dist/`；`pack` 会生成新的 `.tgz`。若采用 GitHub 安装，需将更新后的 `dist/` 与源码一同提交并推送；只修改本地文件不会更新其他用户安装的版本。

## 许可证

MIT License，见 [LICENSE](./LICENSE)。
