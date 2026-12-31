# dsh-cluster 当前实现规格

> 状态：2026-12-31，对应仓库版本 `0.15.4`。
> 本文是**当前代码实际实现**的项目规格，不是最初的设计愿望。原始 v0.1 目标已归档到 [history/SPEC-v0.1.md](history/SPEC-v0.1.md)，当前实现相对它的偏移集中列在 [§13](#13-与原始-spec-v01-的偏移审计)。架构与模块边界见 [ARCHITECTURE.md](ARCHITECTURE.md)。

## 1. 目的与范围

`dsh-cluster` 是 DeepSeek Harness（DSH）的分布式 Agent 调度插件：一个控制端（FE）维护全局元数据和调度决策，多个 worker（BE）通过出站 HTTP 连接领取任务并调用本机 DSH 原生 Agent 循环执行。

核心承诺：

- 一个控制端 profile 能看到所有已注册节点、cluster session、task、租约、调度决策和审批。
- 任务按节点能力、目标节点、工作区和负载选择执行节点。
- worker 不需要开放公网入站端口即可注册、心跳、领取任务和回写结果。
- 执行结果可追溯；租约过期后任务可重派；旧租约回写必须被拒绝。
- 浏览器只需访问控制端；worker DSH 的完整页面可以通过控制端代理打开，也可以使用 worker 自带的 Tailscale 页面入口。

当前明确**不做**：

- 控制面高可用、选主或跨节点元数据共识。
- PostgreSQL；当前元数据只使用 SQLite。
- 跨节点迁移 DSH session 日志或工作区文件；重派是 at-least-once 任务重跑。
- 把 DSH 原生子智能体派到其他节点；子智能体仍在承载任务的 worker 进程内运行。
- 操作系统级隔离、远程桌面或任意 shell 控制。
- 对象存储式 artifact 后端；当前 artifact 文件保存在控制端 profile 的本地目录。
- 面向公网任务的配额、限流和完整 ACL 系统。

## 2. 部署角色与 bundle 组成

仓库是 monorepo；`dsh-cluster` 是一个独立 bundle，内部包含四个 Cordis 行：

| Cordis id | 入口 | 职责 |
|---|---|---|
| `cluster-panel` | 包根 `dsh-cluster` | 浏览器客户端入口；配置了 `schedulerUrl` + `panelToken` 时还承担 remote panel host。 |
| `cluster-meta` | `dsh-cluster/meta` | SQLite 元数据、状态机、事件、artifact 文件、节点/token、快照和内存 inventory。 |
| `cluster-scheduler` | `dsh-cluster/scheduler` | 调度、租约清理、`/cluster` HTTP/SSE、Tailscale 入口、页面代理和 `pageOrigin`。 |
| `cluster-worker` | `dsh-cluster/worker` | 注册节点、心跳、领取任务、执行 DSH Agent、回写事件/artifact、页面隧道、本地入群 API。 |

角色矩阵：

| 角色 | 启用行 | 说明 |
|---|---|---|
| 控制端 | `cluster-panel` + `cluster-meta` + `cluster-scheduler` | 默认 FE；可额外启用 `cluster-worker` 作为本机 worker。 |
| worker-only | `cluster-worker` | 只向控制端出站；没有本地 cluster HTTP API。 |
| 控制端 + 本机 worker | 四行全开 | 单机同时承担 FE 和 BE。 |
| worker 带侧栏 Worker 页 | `cluster-worker` + `cluster-panel` | `cluster-panel` 是 UI shell 并注册本机配置 API；`/cluster-connect` 和 Worker 页需要 worker 行。 |
| remote panel | 单独 profile 的 `cluster-panel` | 配置 `schedulerUrl` 和 `panelToken`，浏览器经本机 DSH 登录后代理访问控制端；不暴露 worker 端点。 |

worker 的本地入口是 `/cluster-connect`，由 `cluster-worker` 注册；Worker 页的配置 API `/cluster-worker-config` 由根 `cluster-panel` 注册，使用 DSH config editor 写回 `cluster-worker` 行。仅启用 `cluster-worker` 而不启用根 `cluster-panel` 时没有浏览器 UI，但 `/cluster-join`、`/cluster-leave` 命令或作用户配置仍可使用。worker 入群文件存在时，`cluster-meta` 和根 `cluster-panel` 会跳过本地控制面启动，worker 从 join 文件读取连接配置；根行仍注册配置 API，以便 Worker 页修改本机 worker 设置。

## 3. 核心对象与标识

| 对象 | 标识/含义 |
|---|---|
| Node | `node_id`。未显式配置时首次启动生成 `node-<hostname>-<profile>` 并写入 `<profile>/cluster/node-id`；之后复用。 |
| Logical session | `session-<id>`。表示一个 cluster 会话；同一 session 的 task 串行执行。 |
| Cluster task | `task-<id>`。代表一次提交/重试尝试；有 `lease_epoch`、`attempt`、`target_node`。 |
| DSH session | 默认 `cluster-<cluster session id>`；若指定 `resumeDshSessionId`，则使用那个 worker 本地 DSH session。 |
| Lease | `(task_id, lease_epoch)`，绑定 `node_id`，有 `expires_at` 和状态。 |
| Approval | `approval-<id>`；按 `(task_id, lease_epoch, client_approval_id)` 幂等，属于某个节点/task。 |
| Artifact | `artifact-<id>`；有 `kind`、`name`、`size`、`checksum`，内容保存为 `artifacts/<id>` 文件。 |
| Event | 整数 `event_id` 自增；可按 `session_id`/`task_id` 检索，SSE 用 cursor 恢复。 |
| Inventory | 每个节点最近一次上报的 DSH workspace/session 快照；只保存在控制端内存。 |
| Page tunnel | worker 到控制端的长连接 NDJSON 流，用于代理完整 worker DSH 页面。 |

关键约定：

- 同一 logical session 同时最多一个 `dispatched`/`running` task；后续 task 排队，失败不会阻塞其后的 task。
- 跨节点不迁移 DSH session；但同一 session 的后续 task 可以继续同一个 DSH session（或指定 `resumeDshSessionId`）。
- 默认 node 身份持久化到 profile；显式 `cluster-worker.config.nodeId` 优先且不写该文件。
- 任务/租约/批准的 `lease_epoch` 单调递增；所有 worker 回写都必须匹配当前 epoch。

## 4. 功能规格

### 4.1 节点生命周期

- `cluster-worker` 启动后向 `POST /cluster/workers/register` 注册，上报能力、版本、`max_tasks`、初始负载和 token。
- 能力自动探测：默认模型（`agentDefaultModel`）、当前工具列表（`tools.definitions()`）、CPU/内存/平台/主机名、实际 `allowedRoots`。`config.capabilities` 可覆盖 models/tools/tags/hardware；`roots` 始终来自真实 allowedRoots。
- 默认共享 token 由 `cluster-meta` 生成到 `<profile>/cluster/worker-token`；Funnel 邀请使用节点级 token，注册时绑定到具体 `node_id`。
- 心跳上报负载和运行中的 task；心跳续租并返回需要取消的 task、待处理 history 请求。
- 节点状态：`online`、`offline`、`draining`。控制端可以暂停派发（draining）、撤销 token、删除满足条件的离线节点。
- 删除节点要求：节点 `offline`、无 active lease、无 queued/dispatched/running/retrying task（包括 spec 里 `targetNode` 指向该节点的任务）；删除后写 `hidden_nodes` 并撤销该节点 token，节点以新 token 注册时会重新显示。
- `cluster-worker` 每 30 秒上报 inventory（可通过配置调整间隔）。控制端只把最新 inventory 放在内存。

### 4.2 任务创建、目标与排队

- `POST /cluster/commands` 接受 `prompt` 和可选 `spec` 字段；未传 `sessionId` 时创建新的 logical session，传 `sessionId` 时向该 session 追加 task。
- 新 session 的 task 继承上一次 task 的 `targetNode`、`cwd`、`resumeDshSessionId`（如果新 spec 没写）。
- `targetNode` 固定目标节点；指定后不会自动改派到其他节点。目标节点离线时任务等待。
- `cwd` 用于工作区选择；调度时会检查它落在哪些节点上报的 allowedRoots 内。
- `resumeDshSessionId` 指向 worker 本地 DSH session，用于从控制端继续已有的 DSH 会话。
- `provider`/`model` 可显式指定；否则使用 worker 配置或 worker 的 DSH 默认模型。
- `timeoutMs` 超时后 worker 中止当前 Agent，任务以失败结束。

### 4.3 调度与租约

默认权重（可配置）：

```text
score = 0.5 * load + 0.3 * queue + 0.2 * affinity
```

- 候选过滤：`targetNode` 匹配；节点 `online`；active leases 小于 `max_tasks`；required models/tools/tags 满足；`cwd` 在 allowedRoots 内。
- `load = max(cpu, memory, active_leases / max_tasks)`，各项 clamp 到 0..1。
- `queue = queueDepth / max_tasks`。
- `affinity = 1` 当 session 已有 owner 且不是当前节点，否则 0。
- 分数越低越优先；同分按 `node_id` 字典序。
- 每次决策记录 `candidates`、`filtered_out`（原因）、`scores`、`chosen_node`、`reason`；没有候选时记录 `task/waiting` 并把等待原因放在 `tasks.waiting`，不产生 dispatch decision。
- `dispatchTask` 在执行事务里再次校验目标、能力、工作区、容量、session 串行和队列先后。
- 每次派发生成新的 lease_epoch 和 active lease；任务状态 `queued -> dispatched`，session 状态 `pending` 并设置 owner。
- 调度器默认每 1 秒 sweep；注册、心跳、complete、cancel、retry、command 后也会立即尝试派发。

### 4.4 执行、续写与工作区

- worker claim 后任务变为 `running`，session 变为 `running`。
- `DshTaskExecutor` 使用 DSH 原生 Agent 循环，默认挂载 `agentPresets` 的 preset（可用 `agentPreset` 覆盖），并通过 `installModelSelection` 设置模型。
- session 解析顺序：
  - `resumeDshSessionId`：在 worker 本机查找/恢复该 session；找不到则任务失败；不允许恢复 subagent session。
  - 否则默认 `cluster-<cluster session id>`；持久化层存在时尝试恢复，不存在则新建。
- 同一 DSH session 若已有活动 Agent（例如 worker 自己的 DSH UI 打开了该 session），执行器优先复用 active Agent，不重复 resume，也不 dispose 复用来的 Agent；仅在不存在活动 Agent 时才 `agents.resume`。resume 竞态遇到 `SessionAlreadyOwnedError` 时会再次查找活动 Agent。
- 执行前会 `attachSessionToWorkspace`；如果 cwd 没有 workspace，会先 `workspaceRegistry.create(cwd)`，然后 attach。attach/create 失败只告警，不阻塞任务。
- 执行完成后把原始 session event 列表作为 `session-log`/`session.json` artifact 上传；摘要事件只发送 assistant 文本、tool call、tool error 等有限类型。
- 结果取决于 turn end：`completed`/`max-tokens` 视为成功；错误、取消、超时或未完成 turn 视为失败。
- 失败任务可手动 retry；worker 主动返回的普通失败不会自动重试。只有租约过期会触发自动重派。

### 4.5 租约过期、取消与重试

- `leaseDurationMs` 默认 30 秒；心跳只续当前节点、当前 epoch、状态为 dispatched/running 的 active lease。
- sweep 到期 lease 时：
  - 若 task 有 `cancel_requested_at`，转为 `failed` 并标记 `cancelled_at`；
  - 否则 task 转为 `retrying`，`attempt` 增加，清空 `target_node`，session 变为 `unassigned`，等待重新调度。
- 旧 epoch、非 active lease、已过期 lease、已结束 task 的 event/artifact/approval/complete 回写都会返回 409（或对应 404），不会产生二次副作用。
- 对 queued/retrying/dispatched 的取消立即结束；对 running 的取消先标记 `cancel_requested_at`，通过下一次心跳返回给 worker，worker abort 后以失败/`cancelled` 结束。取消会关闭该 task 的 pending approvals。
- 对 failed 的 task 可手动 retry：`attempt+1`，清空结果、错误、取消信息、target_node，状态回到 `queued`。
- 完成幂等：同一 task 同一 outcome/epoch/node 的重复 complete 返回 `idempotent: true`；冲突 outcome/旧 epoch 返回 409。

### 4.6 审批

- worker 的 `approvalPolicy` 默认 `ask`，也支持 `never`。
- 以 prepend 监听 DSH `approval/request`；只拦截当前活跃 cluster task 对应的 session，其他 DSH session 的审批继续走 DSH 原链。
- worker 发 `POST /cluster/workers/approvals` 创建审批（按 `(task_id, lease_epoch, client_approval_id)` 幂等），然后每 500ms 轮询 `/workers/approvals/poll`。
- session 进入 `waiting_approval`；没有 pending 审批时恢复 `running`。
- 面板 `POST /cluster/approvals/:id/decision` 做 approve/reject；重复相同决定返回幂等，冲突决定返回 409。
- task 取消、完成或租约过期时，其 pending approvals 自动关闭为 cancelled/expired。

### 4.7 事件、artifact 与 SSE

- 事件表保存节点、task、approval、artifact、session/task 状态变化；worker 回写事件通过 `client_event_id` 做幂等。
- 事件 payload 默认限制 32 KiB；事件批量默认最多 500 条。
- SSE `GET /cluster/events/stream` 支持 `after` query 或 `Last-Event-ID`；连接建立后先补发 cursor 之后的历史，再持续推送；默认 15 秒 ping；重连从 cursor 恢复。
- Artifact 上传走 worker 原始二进制 POST，默认单文件上限 16 MiB；校验 SHA-256；按 `(task_id, lease_epoch, kind, checksum)` 去重。
- artifact 内容保存在 `<profile>/cluster/artifacts/<artifact-id>`；数据库只存引用；API 以附件形式下载。
- 默认 full snapshot 包含内存 inventory；`?inventory=summary` 只保留节点 page-proxy/页面状态、session/subagent 计数等摘要字段。

### 4.8 inventory、历史与继续本地会话

- worker 每 30 秒上报：
  - 全部 DSH workspace；
  - 最多 200 个顶层 session 元数据；
  - 对前 60 个 session 各取最多 12 条最近 user/assistant/tool 消息，消息文本截断到 800 字符；
  - `session_total`、`subagent_total` 和 `truncated`。
- subagent session 不进入顶层 session 列表；只计入 `subagent_total`。子智能体不能作为继续目标。
- 历史默认只读最近部分；`POST /cluster/history` 会排队一次刷新。普通刷新按 worker 默认限制（最多 12 条，每条 800 字符）；`full: true` 请求最多 1000 条、每条 4000 字符。控制端对普通结果最多保留 50 条、对完整结果最多保留 1000 条。请求在 60 秒后过期，同一节点/会话同时只允许一个 pending 请求，队列上限 500。请求通过 worker 下一次 heartbeat 下发，worker 通过 `POST /cluster/workers/history` 回写，控制端把结果保留在内存；inventory 再次上报时保留已加载的完整历史。
- 工作台按 worker 选择 workspace/session，显示历史、live/persisted、历史是否完整、隐藏的 subagent 数量；历史长内容在 UI 中默认折叠（工具输出、注入上下文、超过 360 字符的普通消息），可展开。
- 工作台可以“继续会话”：把一个本地 DSH session 作为 `resumeDshSessionId` 创建新的 cluster task，前提是该 session 的 cwd 在 worker allowedRoots 内。
- 主面板 5 秒轮询摘要快照；工作台页签按需拉完整 inventory；工作台小窗自动刷新历史 10 秒；页面小窗每 2 秒刷新摘要快照以获取新 token。

### 4.9 完整 worker DSH 页面

这是相对 v0.1 新增的能力，和 worker 的 `pageAccess`（Tailscale Serve）是两条独立路径：

- **控制端页面代理**：
  - worker 注册后（`cluster-worker`）启动 `WorkerPageTunnel`，默认通过出站 `GET /cluster/workers/page-tunnel` 保持 NDJSON 流，并用 `POST /cluster/workers/page-tunnel/message` 回传 HTTP/WS 帧；`pageTransport: websocket` 时使用 `WS /cluster/workers/page-socket`，二进制帧承载既有帧 JSON，`id` 即 stream id。回传帧按请求 id 分链：同一请求内保序，跨请求并发，message POST 全局并发上限 8；单条 message POST 90 秒超时会重置隧道，HTTP body 按 1 MiB 分块；PageProxy 对新请求在隧道断开时最多等待 10 秒重连，超时才返回 503；大于 1 KiB 的消息体 gzip（`Content-Encoding: gzip`），页面隧道 message 端点的 body/解压上限为 32 MiB，避免远端慢链路下 token/静态资源互相阻塞及大 WebSocket 帧触发 413。已开始的响应在隧道失败时中止，不追加错误文本。session-log artifact 上传使用独立 120 秒超时。
  - 控制端 `PageProxy` 在 `/cluster-page/<node>/` 代理该 worker 的完整 DSH 页面；需要控制端 DSH 登录。HTTP body 默认上限 16 MiB；支持 `/api/remote.mux` WebSocket。
  - 代理会移除 `X-Frame-Options`，把 CSP 的 `frame-ancestors` 改写为 `'self'`，并重写 worker origin 和根路径的 `Location`。隧道断开或上游出错时，已经开始的响应会被中止，不会把错误文本追加进 JS/CSS；未开始的响应才返回错误文本。
  - worker 的 DSH launch token 从 `webserver/entry-url` 事件捕获；缺失时会主动触发 entry-url 兜底（最多 20 次/10 秒）；Worker 页有“重新获取页面登录 token”按钮调用 `POST /cluster-connect/page-token`。
  - 节点表“DSH 页面”按钮打开控制端浮动小窗；没有 token 时显示提示；有 token 时 iframe 首次带 token 登录。窗口提供“新标签页打开”和“弹出小窗”，打开外部页面后会关闭控制端内的临时浮窗。
  - 控制端可配置 `pageOrigin`（例如同域名不同端口）让 worker 页面使用独立 origin；未配置时使用控制端同源路径。独立 origin 可隔离 localStorage，并让 worker 端口不受主站全局 XFO 限制；Caddy/入口必须把该 origin 暴露并保留 `/cluster-page*` 鉴权。因为控制端 DSH 的登录 cookie 按 authority 绑定，入口通常把上游 `Host` 改成控制端 authority；同时必须把上游 `Origin` 也改成控制端 origin，否则 DSH 的 Host/Origin 校验会让 `crossorigin` 的 JS/CSS 请求返回 403（HTML 200 但页面空白）。注意：PageProxy 当前会把 worker 响应的 CSP `frame-ancestors` 改写为 `'self'`，该值指向 worker origin；跨 origin 时，worker 登录页/remote connection 等带 CSP 的页面仍可能拒绝被控制端页面内嵌，使用新标签页或弹出小窗。
- **worker pageAccess**：
  - `pageAccess.mode` 可取 `off`、`url`、`host-serve`、`sidecar`；向 inventory 上报 `page_url`、`page_login_url`、`page_error`、`page_mode`、`page_state`。
  - `sidecar` 使用随插件下发的 tsnet Serve sidecar，当前内置 Linux x64 / Windows x64 二进制；只监听 tailnet，不暴露 Funnel。
  - 工作台显示“打开 worker DSH”或 Tailscale 登录入口；页面访问权限由 DSH 和 tailnet 决定。

页面代理和 pageAccess 可以同时启用，但前者面向“浏览器只访问控制端”，后者面向“浏览器在 worker tailnet 内”。

### 4.10 Worker 入群与 remote panel

- 控制端通过 `POST /cluster/tailscale/invite` 生成 join 码；join 码带 scheduler URL 和节点级 token。
- Worker 的 `POST /cluster-connect/join` 写入 `<profile>/cluster/worker-join`（0600）；`/cluster-connect/leave` 删除；两者返回 `restartRequired`，当前版本要求完整重启 DSH 让角色切换生效。
- worker-only 页面检测 `/cluster-connect/state` 的 `workerMode`：只注册侧栏 Worker 页，不注册集群主面板和浮窗。
- Worker 页的本机配置表单可修改 `allowedRoots`、`maxTasks`、`approvalPolicy`、`agentPreset`、`provider`/`model`。`GET/POST /cluster-worker-config` 由根 `cluster-panel` host 注册（DSH 浏览器认证），保存通过 DSH config editor 写入完整 raw config，随后自动重载 `cluster-worker` 行；不修改其他字段。配置范围是当前 DSH 实例。
- Worker 页“立即上报”调用 `POST /cluster-connect/report`（DSH 浏览器认证），重新向调度器注册当前能力并立即上报 inventory；worker 运行时尚未启动时返回 unavailable；已有 inventory 上报正在进行时返回 `in_progress`，不报错。
- remote panel 配置 `schedulerUrl` + `panelToken` 时，根 `cluster-panel` 注册 `/cluster` 反向代理，复用本机浏览器 DSH 登录；代理带 panel token 转发 panel API，但拒绝 `/cluster/workers/*`。
- 当前没有在 join 时热切换角色、失败回滚或 worker 重连编排；重启是明确行为。

### 4.11 Tailscale 入口

- `ingress.mode` 默认 `tailscale`，也可配置 `external` + `publicUrl`；external 模式不启动 Tailscale Funnel sidecar，worker 使用稳定 HTTPS 入口。`tailscale.mode` 默认 `funnel`，也可配置 `host`（兼容旧配置；external 为外部入口别名）。
- external 模式必须在入口层只放行 worker-only 路径：`/cluster/workers`、`/cluster/workers/*`、`/cluster/leader/health`；`/auth*`、`/cluster-page*`、`/dsh-deployment.js` 和设置 API 继续由入口认证。单 FE 当前部署使用内层 Caddy 增量路由，完整 Caddyfile 和 compose 挂载见 [deploy/README.md](deploy/README.md)。
- `pageTransport: websocket` 使用 `WS /cluster/workers/page-socket`（二进制帧承载既有 JSON 帧，`id` 为 stream id）；当前页面 body 仍为 base64。WS 模式下 worker 对本地 DSH 请求 `Accept-Encoding: gzip` 并保留 `Content-Encoding`，gzip 页面资源端到端传给浏览器；WS body 按 64 KiB 分块，响应头带 `Server-Timing` 的 `page_wait`、`page_upstream`、`dsh` 诊断字段。PageProxy 对超长 `/plugins/??` 合并预加载标记 low，其他请求标记 high；worker WS 发送队列优先发送 high 帧并保持同一请求内顺序。worker 在 WS 模式下还会从 HTML 中移除超长 `/plugins/??` advisory preload，避免浏览器预取未使用的合并 bundle；HTTP 隧道回退不转换 HTML。HTTP 隧道回退仍使用 identity + message gzip。后续优化方向是直接二进制 body、服务端静态资源缓存。
- Funnel 模式复用 `dsh-mobile-funnel-*` 可选 sidecar；启用状态存 SQLite `settings.tailscale.enabled`，状态目录默认 `<profile>/cluster/funnel`；只把 worker-only HTTP handler 暴露到 Funnel，panel 路由不进入公网，且拒绝共享 worker token。
- host 模式使用宿主机 Tailscale CLI，绑定 Tailscale IPv4，用于高级/非容器部署。
- 控制端面板显示状态、登录/授权链接、刷新、启用开关、生成邀请；Funnel 授权缺失时会保留 `funnel-setup` 状态和入口链接。
- 当前未完成：Funnel 公网入口限流/ACL、节点 enrollment token 过期/清理、每节点 token 轮换策略。

## 5. 数据模型（SQLite schema v5）

`MetaStore` 使用 Node 内置 `node:sqlite`（`DatabaseSync`），WAL 模式、外键、busy_timeout 5 秒。数据库路径默认 `<profile>/cluster/cluster.sqlite`。

| 表 | 关键字段/约束 | 用途 |
|---|---|---|
| `nodes` | `node_id` PK, `capabilities`, `load`, `version`, `max_tasks`, `status`, `last_heartbeat` | 已注册节点；有效状态会按心跳超时计算为 offline。 |
| `hidden_nodes` | `node_id` PK, `hidden_at` | 已删除节点；snapshot/nodes 不返回，重新注册时清除。 |
| `sessions` | `session_id` PK, `owner_node`, `lease_epoch`, `status`, `title` | logical session 状态。 |
| `tasks` | `task_id` PK, `session_id`, `spec`, `status`, `target_node`, `lease_epoch`, `attempt`, `error`, `cancel_requested_at`, `cancelled_at`, `waiting` | task/attempt 与等待/取消信息。 |
| `leases` | `(task_id, lease_epoch)` PK, `node_id`, `expires_at`, `status` | 租约；唯一 active lease/task。 |
| `dispatch_decisions` | `task_id`, `lease_epoch`, `candidates`, `filtered_out`, `scores`, `chosen_node`, `reason` | 调度审计记录。 |
| `artifacts` | `artifact_id` PK, `task_id`, `lease_epoch`, `kind`, `name`, `uri`, `size`, `checksum` | artifact 元数据；内容在文件系统。 |
| `approvals` | `approval_id` PK, `task_id`, `lease_epoch`, `node_id`, `client_approval_id`, `status` | 审批状态。 |
| `settings` | `key` PK, `value` | 控制端设置（如 `tailscale.enabled`）。 |
| `node_tokens` | `token_hash` PK, `node_id`, `created_at`, `bound_at`, `revoked_at` | 节点级 enrollment token（哈希存储）。 |
| `events` | `event_id` 自增, `session_id`, `task_id`, `lease_epoch`, `type`, `payload`, `client_event_id` | 事件流与幂等；`events_worker_unique` 约束 task+epoch+client_event_id。 |

内存态（不在 SQLite 中，控制端重启会丢失）：

- `_nodeInventories`：最新 worker workspace/session inventory。
- `_historyRequests`：待下发/等待回写的 history 请求，60 秒过期。
- `_pendingEvents` 和订阅者：进程内 SSE 通知。
- 页面隧道 `PageProxy.tunnels`、pending HTTP/WS 状态。

文件态：

- `<profile>/cluster/cluster.sqlite`、`-wal`、`-shm`。
- `<profile>/cluster/artifacts/<artifact-id>`。
- `<profile>/cluster/worker-token`、`panel-token`（0600）；`worker-token` 与 `panel-token` 必须不同。
- `<profile>/cluster/node-id`（worker 默认身份）、`worker-join`（join 配置）、`funnel/`（Funnel sidecar 状态）、`serve/`（pageAccess sidecar 状态）。
- `cluster-worker` 的 `pageAccess` sidecar 默认使用 `<profile>/cluster/serve`（`pageAccess.stateDir` 可覆盖）。

当前 schema 从 v1 迁移时只补 `tasks` 的取消/等待列；其余表通过 `CREATE TABLE IF NOT EXISTS` 建立，当前版本直接升到 v5。没有 Postgres 实现。

## 6. HTTP/SSE 契约与鉴权

### 6.1 路由前缀

- `/cluster`：scheduler 的 worker/panel HTTP API；由 `cluster-scheduler` 注册为 prefix route。带 Bearer token 的请求在 DSH WebServer 层标记为 anonymous，由 handler 校验 token；浏览器请求仍走 DSH WebServer 会话鉴权。
- `/cluster/workers/*`：worker API。控制端自身、Funnel worker-only handler 和 remote panel 的权限范围不同。
- `/cluster-page/*`：控制端登录后代理完整 worker DSH 页面；需要 WebServer 会话鉴权。
- `/cluster-connect/*`：worker 本地入群/操作 API（state、join、leave、page-token、report），需要 DSH 会话/本机 connection 鉴权。
- `/cluster-worker-config`：Worker 页配置 API，由根 `cluster-panel` host 注册，需要 DSH 浏览器会话鉴权；GET 返回可编辑字段，POST 经 config editor 保存。
- remote panel（profile 只开 `cluster-panel`）的 `/cluster` 代理：复用本机浏览器登录，再带 panel token 访问控制端；拒绝 worker 路径。

鉴权层次：

1. **DSH WebServer 会话**：浏览器/cookie 登录控制端。
2. **Worker token**：共享 worker token 或节点级 `dshnode1.*` token；节点 token 首次注册绑定 node_id，后续必须匹配。
3. **Panel token**：remote panel 代访问控制端；与 worker token 必须不同。
4. **Caddy/反向代理**：部署方外部认证层，默认不属于插件代码；控制端 Caddy 若强制 `X-Frame-Options: DENY`，会拦住同源 iframe，需要按部署说明放行 `/cluster-page*` 或使用新标签/弹窗。
5. **页面代理 token**：worker DSH 的 launch token，由 browser 页面窗口首次带 query 登录；不是 control API 的 bearer token。

### 6.2 Worker API

以下路由需要 worker 鉴权（register 另外允许 JSON body 携带 token）：

| 方法与路径 | 用途 |
|---|---|
| `GET /cluster/workers/page-tunnel?node_id=` | 打开页面隧道 NDJSON 流；需要节点级/共享 token 与 node_id 匹配。 |
| `POST /cluster/workers/page-tunnel/message` | 回传 HTTP/WS 帧；body 含 `node_id`。 |
| `POST /cluster/workers/register` | 注册/恢复节点；节点级 token 未绑定时绑定。 |
| `POST /cluster/workers/heartbeat` | 续租、返回取消任务、下发 history 请求。 |
| `POST /cluster/workers/inventory` | 上报 workspace/session 快照（内存）。 |
| `POST /cluster/workers/history` | 回写 history 请求结果/错误；body 上限 8 MiB。 |
| `POST /cluster/workers/approvals` | 创建审批请求。 |
| `POST /cluster/workers/approvals/poll` | 查询审批状态（最多 100 个 id）。 |
| `POST /cluster/workers/claim` | 领取 dispatched 且 active lease 的任务；limit 1..64。 |
| `POST /cluster/workers/events` | 回写事件批次，必须匹配任务/epoch/active lease。 |
| `POST /cluster/workers/complete` | 成功/失败/取消完成回写，可附 artifact ids。 |
| `POST /cluster/workers/artifacts?node_id=&task_id=&lease_epoch=&kind=&name=&checksum=` | 上传 artifact 原始内容。 |

### 6.3 Panel API

以下路由需要 control browser 会话或 panel token；worker-only handler 上会 404：

| 方法与路径 | 用途 |
|---|---|
| `POST /cluster/commands` | 新建/追加 task；返回 `session_id`、`task_id`、task。 |
| `GET /cluster/snapshot` | 全量快照；`inventory=summary` 压缩 inventory；有 `pageOrigin` 时附 `page_origin`。 |
| `GET /cluster/events/stream` | SSE 事件流，支持 `after`/`Last-Event-ID`。 |
| `POST /cluster/history` | 排队刷新某节点/会话历史（可 `full`）。 |
| `GET /cluster/tasks/:id` | task + session + decisions + leases + artifacts + events + approvals。 |
| `GET /cluster/sessions/:id` | session + tasks + events + artifacts + approvals。 |
| `POST /cluster/tasks/:id/cancel` | 取消 task。 |
| `POST /cluster/tasks/:id/retry` | 重试 failed task。 |
| `POST /cluster/approvals/:id/decision` | 批准/拒绝。 |
| `GET /cluster/artifacts/:id` | 下载 artifact 内容。 |
| `GET /cluster/tailscale/status` | Tailscale/入口状态。 |
| `POST /cluster/tailscale/refresh` | 刷新/重启 sidecar 状态。 |
| `POST /cluster/tailscale/invite` | 生成 join 码（要求入口 listening）。 |
| `POST /cluster/tailscale/config` | 启用/禁用 Tailscale（受 locked 限制）。 |
| `POST /cluster/nodes/:id/status` | online/offline/draining。 |
| `POST /cluster/nodes/:id/revoke` | 撤销该节点 token 并置 offline。 |
| `DELETE /cluster/nodes/:id` | 删除满足条件的离线节点。 |

SSE 行为：先按 cursor 补发事件（每批 500），然后订阅新事件；连接关闭时清理定时器和订阅；客户端重连可以携带最后 event id。`pageOrigin` 不改变 API，只影响 browser 页面窗口的 URL 生成。

## 7. 状态机

### 7.1 Task

```text
queued ──dispatch──> dispatched ──claim──> running ──complete(success)──> succeeded
  │                       │                    │
  │                       │                    └─complete(fail)──> failed
  │                       ├─cancel (immediate)──> failed
  │                       └─lease expiry────────> retrying ──dispatch──> dispatched
  ├─cancel (immediate)──> failed
  └─lease expiry/cancel─> ...
failed ──manual retry──> queued
```

- `running` 的取消先写 `cancel_requested_at`，随后 worker 中止并以 `failed`/`cancelled` 回写。
- 租约过期且带取消请求时直接失败；否则 `retrying`，session `unassigned`。
- `failed` 可以手动 retry；普通 worker failure 不自动 retry。

### 7.2 Session

```text
pending ──dispatch/claim──> running ──complete──> completed / failed
   │                         │
   │                         └─approval──> waiting_approval ──decide/cancel──> running
   └─lease expiry/offline──> unassigned ──re-dispatch──> pending
```

session 状态是 task 状态的聚合视图，不替代 task/lease 状态。同一 session 的串行由 `listSchedulableTasks` 和 `dispatchTask` 双重检查保证。

### 7.3 Lease / Approval / Node

- Lease：`active -> expired`（租约过期或重派）、`active -> completed`（成功完成）、`active -> released`（失败/取消/retry）。
- Approval：`pending -> approved/rejected/cancelled/expired`；重复相同决定幂等。
- Node：`online <-> offline`；`online -> draining`，`draining -> online`；删除写 `hidden_nodes` 并撤销 token。

## 8. 配置参考

### 8.1 `cluster-meta`

| 配置 | 默认 | 说明 |
|---|---|---|
| `storageDir` | `<profile>/cluster` | SQLite/artifact/token 存储目录；profile 外必须显式配置。 |
| `leaseDurationMs` | 30000 | 租约时长。 |
| `heartbeatTimeoutMs` | 15000 | 节点心跳超时判定。 |
| `maxEventPayloadBytes` | 32768 | 单事件 payload 上限。 |
| `maxArtifactBytes` | 16777216 | 单 artifact 上限。 |
| `maxSummaryLength` | 16000 | 结果/错误摘要截断长度。 |
| `workerToken` | 自动生成 | 共享 worker token；写入 `worker-token`。 |
| `panelToken` | 自动生成 | 独立 panel token；写入 `panel-token`。 |

### 8.2 `cluster-scheduler`

| 配置 | 默认 | 说明 |
|---|---|---|
| `weights` | `{load:0.5, queue:0.3, affinity:0.2}` | 至少一个正数；未知 key 报错。 |
| `tickIntervalMs` | 1000 | sweep 间隔，最小 50。 |
| `sseHeartbeatMs` | 15000 | SSE ping 间隔，最小 100。 |
| `tailscale.mode` | `funnel` | `funnel` 或 `host`。 |
| `tailscale.enabled` | 面板开关/配置 | 写配置时锁定；否则状态来自 `settings.tailscale.enabled`。 |
| `tailscale.port` / `pollIntervalMs` | 3082 / 30000 | host 模式监听端口/轮询间隔。 |
| `tailscale.funnel.command` / `hostname` / `stateDir` | 可选 | Funnel sidecar 覆盖。 |
| `pageOrigin` | 未设置 | 控制端 worker 页面代理的独立 origin；规范化后是 `URL.origin`。 |

### 8.3 `cluster-worker`

| 配置 | 默认 | 说明 |
|---|---|---|
| `nodeId` | profile 持久化/`node-<host>-<profile>` | 显式优先；不写 node-id 文件。 |
| `join` | 无 | join 码；写入 join 文件。 |
| `schedulerUrl` / `token` / `workerToken` | join/本地 meta | 连接与鉴权；token 优先级见源码。 |
| `maxTasks` | 2 | 本机并发任务上限（1..64）。 |
| `allowedRoots` | profile cwd / 当前 cwd | 执行和工作区边界；必须是绝对路径。 |
| `approvalPolicy` | `ask` | `ask` 或 `never`。 |
| `agentPreset` | DSH 默认 | 任务 Agent preset。 |
| `provider` / `model` | DSH 默认 | 必须成对配置。 |
| `pageAccess` | `{mode:'off'}` | `off/url/host-serve/sidecar`；`url` 需 URL；sidecar 内置 Linux x64/Windows x64。 |
| `inventoryIntervalMs` | 30000 | inventory 上报间隔。 |
| `heartbeatIntervalMs` | 5000 | worker 心跳间隔。 |
| `claimIntervalMs` | 1000 | claim 间隔。 |
| `capabilities` | 自动探测 | 可覆盖 models/tools/tags/hardware；roots 取 allowedRoots。 |

### 8.4 `cluster-panel`（包根）

| 配置 | 默认 | 说明 |
|---|---|---|
| `schedulerUrl` | 无 | 仅 remote panel host 使用；没有时不做 remote proxy。 |
| `panelToken` | 无 | 与 schedulerUrl 同时设置；必须与控制端 panel token 一致。 |

`pageOrigin` 是控制端 scheduler 配置，不是 worker 的 `pageAccess`；`pageAccess` 只上报 worker 页面入口，不改变控制端页面代理 origin。

## 9. 安全与信任边界

- **Worker 出站**：worker 的任务控制通道全部出站 HTTP；页面代理也由 worker 主动建立出站长流和消息 POST。worker 不开放任务 API 入站端口。
- **令牌**：worker token/panel token 0600 文件、随机生成；加入节点使用节点级 token，Funnel worker-only handler 拒绝共享 token。token 哈希存 SQLite，撤销可立即拒绝。
- **权限**：remote panel 的浏览器鉴权由本机 DSH 登录承担，代理自动带 panel token；不暴露 `/cluster/workers/*`。
- **执行边界**：`allowedRoots` 在调度、派发和 worker 执行器三层检查；路径比较支持 POSIX/Windows 风格。它不是操作系统沙箱；worker 仍依赖 DSH 工具审批和自身权限。
- **页面代理**：需要控制端登录；WebSocket 升级也要求 DSH 鉴权；代理剥离 `Authorization` 等敏感上游头，不把浏览器 origin/referer 传给 worker；页面 token 是 DSH launch token，显示在控制端快照/URL 中，应视为敏感凭据。
- **Frame/CSP**：PageProxy 删除 XFO 并改写 worker 的 frame-ancestors 为 `'self'`；但控制端外层 Caddy 仍可能加全局 `frame-ancestors 'none'`，需要部署侧放行 `/cluster-page*`。独立 `pageOrigin` 端口应只暴露 `/cluster-page*` 并保留相同鉴权。
- **Remote panel**：必须使用独立 profile，避免 worker 模式下启用 remote proxy；代理只允许 `/cluster` 面板路径。
- **审计边界**：元数据库/事件保存摘要和引用，artifact 内容单独文件；worker inventory/history 在控制端内存中，不写 SQLite。

## 10. 可靠性、性能与已知限制

- 单 SQLite WAL 文件、单 scheduler；没有控制面 HA。控制端重启后从 SQLite 恢复 task/lease/decision/inventory 之外的持久数据；inventory 需等 worker 下次上报。
- 调度/执行是 at-least-once：同一个 task 可能被重派并重复执行；可重入性由任务内容/工作区保证。
- 同 session 串行是 cluster session 级别；两个不同 cluster session 指向同一 worker 本地 DSH session 时没有跨 session 互斥保护，不能并发交付同一本地 session。
- worker 报告失败不会自动重试；只有租约过期/人工 retry 会再次执行。
- history 请求通过心跳轮询，不是实时推送；完整读取依赖 DSH `sessionQuery` 语义，可能加载整个 logical log；inventory/history 有明确截断上限。
- `cluster-worker` 的 `pageAccess` sidecar 只内置 Linux x64 / Windows x64 二进制；其他平台报缺失。
- Funnel 公共入口仍按 token 保护，未提供限流、enrollment token 过期/清理、每节点独立轮换策略。
- `pageOrigin` 需要外部 Caddy/入口配置；插件不自动创建第二个 origin。Caddy 的 access token 过期会令新页面资源请求跳转到 `/auth`，控制端旧 WebSocket 存活不代表新 HTTP 资源仍可用。
- 当前 Caddy 默认的 `X-Frame-Options: DENY` / `frame-ancestors 'none'` 会阻止同源 iframe；新标签/弹窗是 fallback。独立端口可配置自己的头，但不是仓库自动完成的部署步骤。PageProxy 自身仍把 CSP `frame-ancestors` 改写为 `'self'`，所以在 `pageOrigin` 跨 origin 时，带 CSP 的 worker 登录/remote connection 页面可能只能新标签/弹窗打开。
- 主面板/客户端还有一个单文件 runtime 的耦合：`src/client/features/*` 目前是 composition metadata，主要 UI 代码集中在 `src/client/app/runtime.js`；这是结构债，不改变浏览器行为。
- 控制端快照/客户端采用 5 秒轮询、工作台历史 10 秒刷新、页面摘要 2 秒刷新；不是实时逐 token 流。
- 没有 artifact 清理/配额、task 长时间归档策略或 SQLite 在线迁移工具的完整实现。

## 11. 验收与可执行检查

当前测试命令（在 `dsh-cluster` 目录）：

```sh
pnpm test
# 展开为：node scripts/build-client.mjs && node --test --test-concurrency=1 test/*.test.js
```

覆盖范围包括：SQLite 状态机/重开恢复/旧 epoch、租约与重派、事件/artifact 幂等、HTTP/SSE、worker 注册/心跳/执行、审批、节点身份/删除/token、targetNode/工作区过滤、workspace attach、inventory/history、继续本地 session、页面代理 HTTP/WS、页面 token 兜底、Tailscale host/Funnel/sidecar、入群命令、Worker 配置 API/configEditor 保存、立即上报、Worker 页相对挂载路径、UI 角色分流、client 模块注册和错误隔离。文档结构由 `test/layout.test.js` 检查。

## 12. 配置/部署边界提示

- `cluster-panel` 根行必须保留才能加载浏览器 UI；只在 worker profile 开 `cluster-worker` 则用命令或配置文件入群。
- 控制端 Caddy 的 `/cluster-page*` header 必须由部署侧修改；插件不能覆盖外层代理头。
- 独立 origin 推荐**同域名不同端口**，因为控制端 DSH 的登录 cookie 是 host-only，子域不会自动共享；端口方式可共享 host cookie 并按端口隔离 localStorage。该建议的 Caddy 示例见 [README](../README.md#worker-页面独立-origin)。
- worker 页面代理的 token 由 worker DSH launch token 提供；如果 token 缺失，页面会落到 worker 登录页或提示 token 不可用，而不是控制端页面内容。
- 页面代理、workbench 和 `pageAccess` 是三个不同入口：workbench 是控制端数据视图；page proxy 是控制端网络转发完整 DSH 页面；pageAccess 是 worker 侧 Tailscale URL。

## 13. 与原始 SPEC v0.1 的偏移审计

原始 v0.1 见 [history/SPEC-v0.1.md](history/SPEC-v0.1.md)。下表以当前代码为准，明确区分“已实现/超出原设计”“未实现”“接受的结构变化”。

| 原始 v0.1 | 当前实现 | 判定 |
|---|---|---|
| 四个独立插件目录/包：`cluster-meta`、`cluster-scheduler`、`cluster-worker`、`cluster-panel`，共享协议包 | 一个 `dsh-cluster` bundle，四个 Cordis 行，入口为根 + 子路径；`src/runtime/common` 是共享协议 | **结构偏移，已接受**。 |
| SQLite 或 Postgres，单机 MVP | 只用 SQLite（`node:sqlite`），当前 schema v5 | **未实现 Postgres**。 |
| 接口为 `/workers/*`、`/commands`、`/snapshot` 等 | 全部在 `/cluster` 前缀下；新增 `/cluster-page`、`/cluster-connect`、page-tunnel、remote panel 等 | **路径/能力扩展**。 |
| 面板默认调度/会话摘要/原始会话三层 | 当前主面板标签为“调度/会话/工作区”，有 task/session 详情、审批、节点操作、工作台、页面代理；原始会话日志通过 artifact API/历史工作台查看 | **基本实现，入口重组**。 |
| worker 只出站，不开放入站端口 | 任务控制通道仍只出站；可选 pageAccess 通过 Tailscale Serve 暴露 worker 页面；页面代理也走 worker 出站隧道 | **控制通道符合；页面访问是新增的受控入口**。 |
| 自动选择节点，无目标节点/工作区约束 | 已增加 `targetNode`、`cwd`、`allowedRoots` 过滤、workspace attach、继续本地 DSH session | **超出原规格的新增功能**。 |
| 只有调度/租约/事件/artifact | 已增加节点级 token、Token 撤销、节点删除、审批转面板、Tailscale Funnel/host、remote panel、worker onboarding、inventory/history、workbench、完整页面代理 | **超出原规格的新增功能**。 |
| 审批点仅列为面板视图能力 | 已实现完整审批表、worker 轮询、面板决定、取消/过期自动关闭 | **已实现并扩展**。 |
| 原始 spec 的“面板不直连 worker” | 数据路径仍通过元数据/出站连接；完整页面代理通过控制端 PageProxy 和 worker 出站隧道，worker 不开放公共入站任务端口 | **数据边界保持；页面代理是新增路径**。 |
| 控制面 HA/选主为第二阶段 | 未实现，仍单控制端/单 SQLite | **未实现（保持原路线）**。 |
| 单一单调度器 + 多 worker | 仍单 scheduler；控制端可关闭 `cluster-worker` 做纯控制端，也可同时承担 worker | **符合核心形态**。 |
| 原始 spec 未定义 worker 页面、Tailscale、remote panel | 这些已进入当前实现和 UI/配置；旧 README 中若干“无 iframe/不代理页面”的句子已被页面代理实现超越 | **新增能力导致旧说明漂移，已在新文档纠正**。 |
| 原始 spec 未约束客户端源码组织 | 当前 client 以单文件 runtime 为主，features 目录仅为组合元数据；不是独立 feature 模块实现 | **结构债/架构偏移，已记录**。 |

结论：当前实现**没有偏离“单调度器 + 出站 worker + 元数据/租约/artifact”的核心**；偏移主要是**把原本未定的控制面能力（Tailscale、remote panel、节点 token、审批、inventory/history、完整 worker 页面）实现进来了**，并采用了一个 bundle 四行的打包方式。真正尚未实现的是 Postgres、控制面 HA、跨节点 session 迁移和若干安全/运维增强（限流、token 过期、清理、Caddy 配置自动化）。
