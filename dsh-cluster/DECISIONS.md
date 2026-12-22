# 决策记录（2026-12-18）

## 已确认

- **打包**：一个 DSH bundle，内含 4 个 Cordis 插件行。面板插件用包名本身（根插件），`meta` / `scheduler` / `worker` 用子路径插件；安装一次，按节点在 Plugins 里开关角色。
- **迁移语义**：只做 at-least-once 任务重派/重跑，不跨节点迁移 DSH session 日志与工作区文件。需要重派的任务必须可重入，或部署在共享工作区。同一 worker 上的同 session 后续 task 复用本机持久化的 DSH session（见“会话续写”）。
- **审批**：默认 `ask`，worker 拦截 DSH 的 `approval/request`，经调度器转为面板审批点；面板批准/拒绝后 worker 轮询结果并回复 DSH。审批在任务取消、完成或租约过期时自动关闭。`approvalPolicy: "never"` 仍可显式回到 fail-closed。
- **会话并发**：同一 session 同时最多一个活动 task，后续 task 排队；不同 session 可以并行。取消/重试也遵守这一串行语义。
- **取消/重试**：取消排队或运行中的任务；运行中任务通过心跳收到取消并中止当前 DSH agent。任务状态仍使用既有 `failed`（以 `cancelled_at` 区分），失败任务可手动重试。
- **会话续写**：同一 logical session 在 worker 上使用 `cluster-<cluster session id>` 作为 DSH session id，优先挂载持久化 DSH session 续写上下文；若 DSH session 不存在则新建。跨节点不继承 DSH 上下文。
- **元数据与内容分离**：SQLite 只存节点/任务/租约/决策/摘要事件/artifact 引用；完整会话日志与大的工具输出作为 artifact 存内容存储，不进 events 表。

## 采用的 Doris FE/BE 形态（已确认：方案 A）

- **FE** = 一个控制 DSH profile：`cluster-meta` + `cluster-scheduler` + `cluster-panel`，是全局视图的入口。
- **BE** = worker DSH profile：只启用 `cluster-worker`，出站连接 FE，不开放入站端口。
- **内容存储**：MVP 先放 FE 所在机器的独立 `storageDir`，只把引用写入元数据库；后续可换对象存储。参考 Doris 的 FE 元数据与数据分离，但我们的任务不是查询 fragment，不复制 tablet/副本/MPP 那套。
- **面板**：默认装在 FE 所在 DSH；同一 profile 的浏览器/会话/移动端都看同一个全局视图。已实现 remote panel 模式：另一个 DSH profile 只开 `cluster-panel`，用 `schedulerUrl` + 独立 `panelToken` 让本机 Host 代理访问控制 DSH；代理复用本机浏览器登录，并阻断 worker 端点。NAT 穿透/隧道仍由部署方负责。
- **HA**：MVP 单 FE（单 scheduler），后续按 Doris FE 的 leader 选举方向扩展；worker 不作为 leader 候选。

## 实现补充（已完成）

- **worker token**：`cluster-meta` 在未配置 `config.workerToken` 时自动生成 `<profile>/cluster/worker-token`（0600）；调度器与同机 worker 都从 meta 服务取这个 token。远端 worker 在 `cluster-worker.config.token` 配置同一 token，并配置 `schedulerUrl`。token 归属在 `cluster-meta`，不再放在 scheduler 配置里。
- **能力探测**：worker 自动上报默认模型（`agentDefaultModel.currentSelection()`）、可见工具（`ctx.tools.definitions()`）、硬件和实际的 `allowedRoots`（`capabilities.roots`）；`config.capabilities` 可覆盖 models/tools/tags/hardware，roots 始终来自真实的 allowedRoots。
- **子 agent**：MVP 不把 DSH 原生子 agent 派到其他集群节点；子 agent 在承载任务的 worker 内并行，任务仍受“同一逻辑 session 只跑一个活动 task”约束。跨节点子 agent 调度留作后续。
- **审批转面板**：`cluster-worker` 默认 `approvalPolicy: "ask"`，`DshTaskExecutor` 以 prepend 方式监听 `approval/request`，只对活跃集群任务会话生效；其他 DSH 会话的审批继续走原链。审批表支持按节点轮询、幂等请求和面板决定。
- **remote panel**：`cluster-meta` 另生成 `<profile>/cluster/panel-token`（与 worker token 必须不同）；`cluster-panel` 配置 `schedulerUrl` + `panelToken` 时把 `/cluster` 代理到调度器，并阻止 `/cluster/workers/*`。
- **agent preset**：worker 任务用 `agentPresets` 挂载 DSH 的默认 agent preset，使任务真正获得 bash/fs 等预设工具；`config.agentPreset` 可覆盖。
- **任务目标与工作区（0.9.0）**：新建任务只创建新的 cluster session；可选 `targetNode` 固定 worker。worker 上报 `allowedRoots`，调度器按目标节点和 `cwd` 过滤候选，`meta.dispatchTask` 再校验一次；支持 POSIX 与 Windows 绝对路径。指定 target 的会话后续追加会继承 targetNode，worker 离线时任务等待；自动模式保留现有租约重派。工作区选择来自 worker 的 allowedRoots，不再在主界面手填任意目录。
- **DSH 工作区归属（0.9.1）**：cluster task 通过 `ctx.agents` 直接创建/恢复 DSH session，不走 DSH 正常 session API，因此必须显式 attach 才能出现在 worker DSH 的 workspace 分组里。worker 执行/恢复后调用 `workspaceRegistry.resolveByPath(cwd).attachSession(sessionId)`；DSH 要求 cwd 与 workspace 路径完全一致，子目录 session 保留未分组。要获得归档/移动等 workspace 操作，需要 allowedRoots 与目标 workspace path 对齐，或在该 cwd 注册 workspace。
- **监控边界（0.11.0 更新）**：控制端除了 cluster logical session 外，现在收到 worker 上报的 DSH workspace/session 元数据和有限历史（含未分组会话）；这些只是观测数据，不进入集群状态机。完整历史、完整 worker DSH 页面、在 worker 本机直接归档/移动 session 仍不在控制端。
- **Tailscale Funnel sidecar（默认入口）**：`cluster-scheduler.config.tailscale.mode` 默认 `funnel`；容器内复用 `dsh-mobile-funnel-*` 可选 sidecar（userspace tsnet，无 TUN、无宿主安装），由面板决定启用，状态存 SQLite `settings`。启用后出现 Tailscale 登录/授权链接，sidecar 就绪后把本机 **worker-only** HTTP handler 作为 Funnel target；Funnel 只暴露 `/cluster/workers/*`，panel 路由不进公网，且该 handler 拒绝共享 worker token。worker 无需安装 Tailscale，使用面板 join 码即可。sidecar 状态目录 `<profile>/cluster/funnel`。`tailscale.funnel.command/hostname/stateDir` 可覆盖。真实诊断显示 sidecar 已到达 `ready`，但 serve 阶段返回 `funnel_https_required`：设备登录/出现在 tailnet 不等于 HTTPS/Funnel 已授权；0.8.1 保留交互式 `login.tailscale.com/f/...` 授权链接和 `funnel-setup` 状态，并在 sidecar 退出后继续展示，修复后点“刷新”重启。
- **节点级 worker token（新增，schema v4）**：面板 `POST /cluster/tailscale/invite` 通过 `cluster-meta` 签发随机 enrollment token（存哈希），join 码不再携带共享 worker token；首次注册时绑定到提交的 node_id，后续路由校验 token 的 node_id 必须与请求 node_id 一致。`POST /cluster/nodes/:id/revoke` 撤销该节点所有 token 并置为 offline；Funnel worker-only handler 只接受节点级 token。共享 worker token 保留给本地 worker 和显式手工配置/旧配置。取消/过期尚未做。
- **Tailscale host 模式（可选）**：`mode: host` 时沿用宿主 Tailscale CLI 检测、IPv4 绑定和原 3082 端口行为；要求控制 DSH 所在环境可调用 `tailscale status --json` 并绑定 Tailscale IPv4，作为高级/非容器选项。`tailscale.enabled` 仍可由配置锁定，面板开关会禁用。
- **仍未完成的安全增强**：Funnel 公共入口限流/ACL、enrollment token 过期/清理、每节点 token 的独立轮换策略（当前可通过新 invite 重新绑定）；当前 Funnel 已限定 worker-only handler，但公共入口仍按 token 保护。
- **Serve-only sidecar（0.12.1）**：已新增 `native/serve-host`，从 dsh-mobile funnel host 改编，使用 `tsnet.Server.ListenTLS` 只对 tailnet 提供 worker DSH 页面，不经过公网 Funnel。worker 通过 `pageAccess.mode: sidecar` 启动它，登录 URL 和页面 URL 通过 inventory 上报。当前只内置 Linux x64 / Windows x64 二进制；其他平台需补构建。Funnel 的实现保持不变。
- **worker 入群向导**：`cluster-worker` 提供本地 `/cluster-connect` 路由和 DSH `/cluster-join` / `/cluster-leave` 命令；前者注册在 `Plugins → dsh-cluster` bundle 配置页。用户粘贴 join 码后写入 `<profile>/cluster/worker-join`（0600）；重启后 meta 和 panel host 检测到该文件会跳过，scheduler 因缺少 meta 不启动，worker 从 join 文件取连接配置。命令在本地控制面运行时拒绝并设置 `recordInput:false`，不记录 join 码。DSH 客户端由包根行 `cluster-panel` 加载；客户端会读取 `/cluster-connect/state` 的 `workerMode`，在 worker 模式下只注册 Plugins 配置页、隐藏集群主面板和侧栏，避免 worker 上出现无本地调度器的假 404。控制端仍显示集群面板；只有 `cluster-worker` 一行时仍没有 UI，可用命令或手动配置。remote panel 仅面向独立 profile，不在已加入的 worker 上启用。
- **Worker 工作区/会话上报（0.11.0）**：worker 每 30 秒通过 `POST /cluster/workers/inventory` 上报全部 DSH workspace、最多 200 个 session 元数据和最近 60 个 session 的历史（每个最多 12 条消息、每条 800 字符）；包含未分组会话、标题、cwd、live/persisted 和是否在 allowedRoots 内。控制端只把最新快照放在内存中，不写 SQLite；重启后最多等一个上报周期恢复。历史读取仍通过 DSH 的 `sessionQuery`，完整会话日志读取按该服务的语义会加载整个 logical log，因此上报设置了上限。面板“刷新历史”走控制端队列 → 下一次 heartbeat 响应 → worker 出站提交的通道，不增加 worker 入站；控制端仍每 5 秒轮询快照。
- **从工作区继续本地 DSH session（0.11.0）**：面板新增“工作区”页；选中的 worker/工作区可预填新任务，选中的本地 DSH session 可发起一个新的 cluster task（`resumeDshSessionId`）。worker 的 DshTaskExecutor 会 resume 这个 DSH session，而不是创建新 DSH session；同 cluster session 的后续追加继承该 id。找不到 session 时任务失败。不同 cluster session 指向同一本地 session 时仍未增加跨 cluster-session 串行保护；allowedRoots 之外的 workspace 只能看历史，不能从这里派任务。
- **控制端 Worker 工作台小窗（0.13.0）**：节点表“工作台”按钮打开固定在控制端的浮动小窗，按 worker 选择 DSH session，显示 history、live/persisted 和最近工作状态；不加载 worker DSH Web，不用 iframe，不要求浏览器 tailnet。完整历史通过 `POST /cluster/history` 的 `full: true` 走 heartbeat 请求，worker 返回最多 1000 条并保留在控制端内存；inventory 再次上报时保留已加载的完整历史。小窗注册在 DSH `shell.overlay`，切换主页面后保留；可手动刷新、默认 10 秒自动刷新并折叠继续会话。这样把“查看 DSH 工作情况”从 0.12 的页面入口改成控制端数据视图，避免 worker 页面登录、tailnet 和跨站 cookie 问题。
- **Worker 页面入口（0.12.0/0.12.1）**：0.12.0 先支持 host Tailscale Serve（`pageAccess.mode: host-serve`）和手工 URL；0.12.1 增加随插件下发的 userspace tsnet Serve sidecar（`mode: sidecar`），覆盖 worker 主机没有 Tailscale 的情况。sidecar 由 `native/serve-host` 改编自 dsh-mobile 的 Apache-2.0 funnel host，使用 `tsnet.Server.ListenTLS` 只监听 tailnet，读取 `{"type":"serve","target":...}` 命令并把本机 DSH origin 反向代理出去；不做 Funnel。worker 控制端只上报链接，不做 iframe。sidecar 首次运行时输出 Tailscale 登录 URL，控制端“工作区”页显示登录入口；登录后下一个 inventory 周期回报 `page_url`。当前内置 Linux x64 / Windows x64 二进制；其他平台暂报组件缺失。
- **DSH 0.3 兼容（2026-12-22）**：上游 DSH 0.3.0-rc.4 的插件上下文不再让未声明服务通过 `ctx.get` 可见。0.13.0 的 worker 显式 inject `agents`、`webServer`、`sessionQuery`、`workspaceRegistry`、`agentPresets`、`agentDefaultModel`、`sessionPersistence`、`tools`。在 DSH 0.3.0-rc.4 上 smoke 通过：插件启动、`/cluster/snapshot`、本地 worker 注册（node online）、client module manifest 包含 `dsh-cluster`；没有在浏览器里执行 0.3 的 UI。上游没有 0.3.4 版本，0.3.x 的完整单测仍以当前 0.2.2-rc.5 环境为主。
- **子智能体会话隔离（2026-12-22）**：DSH 子智能体是独立的 `origin: subagent` session，不是父会话的正文，也不能被直接 resume（DSH 明确拒绝）。worker 的 inventory 现在只把顶层会话放进 `sessions` 和 workspace `session_ids`，另报 `subagent_total`；工作台显示隐藏数量，不能把子会话作为继续目标。worker 的 `DshTaskExecutor` 也拒绝直接 resume 子会话；主面板和 `shell.overlay` 增加错误隔离，避免单个工作台渲染异常拖垮整个 DSH 页面。这样修复了工作台出现大量重复“未分组”会话和把子会话当顶层会话继续的问题。
- **当前安装**：控制端节点在线（0.9.0）；真实第二 DSH worker `node-zgj-web` 在线（0.9.0，allowedRoots 为 `E:\\code\\deepseek-harness`）；本地测试 profile `worker2` 已停用并转为 offline。控制端 SQLite 已迁移到 schema v4。仓库版本为 0.13.0（含 worker UI 角色分流、targetNode/工作区过滤、任务分页、DSH workspace attach、worker 工作区/会话上报、按需/完整历史、继续本地 DSH session、worker 页面入口、自包含 Serve sidecar 和控制端 Worker 工作台小窗）；控制端进程的 worker 模块仍报告重启前的版本号，完整重启后才会更新。第二节点已执行真实任务、验证过 DSH session 续写和一次真实 approval 转面板（写 `/data/dsh/...` 触发的 bash escalation）。Funnel sidecar 已接入代码；真实诊断显示已登录设备能到达 `ready`，但 serve 阶段返回 `funnel_https_required`，因此未完成 Funnel 公网入口；0.8.1 已修复授权链接并在面板保留 `funnel-setup` 状态。节点级 token/撤销、`/cluster-join` / `/cluster-leave` 命令与 worker UI 角色分流已通过测试。
