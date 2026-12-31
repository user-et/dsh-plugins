# dsh-cluster 当前实现架构

> 状态：2026-12-31，对应仓库版本 `0.15.4`。
> 本文描述**当前代码的模块边界、运行时路径和耦合点**。功能/API/配置契约见 [SPEC.md](SPEC.md)；原始设计与现状偏移的审计见 [SPEC.md §13](SPEC.md#13-与原始-spec-v01-的偏移审计) 和本文 [§12](#12-架构偏移与已知结构债)。

## 1. 架构总览

```text
                         ┌─────────────────────────────────────────────┐
                         │ 控制端 DSH（FE profile，浏览器访问）          │
                         │                                             │
  Browser ──DSH UI──────▶│ cluster-panel（根）  ── 浏览器客户端         │
                         │ cluster-meta         ── SQLite / artifacts   │
                         │ cluster-scheduler    ── /cluster HTTP/SSE    │
                         │   ├─ PageProxy       ── /cluster-page/*      │
                         │   ├─ Tailscale 入口  ── worker-only Funnel   │
                         │   └─ pageOrigin 配置 ── 独立 origin 页面 URL  │
                         │ cluster-worker（可选本机 worker）             │
                         └───────────────┬─────────────────────────────┘
                                         ▲ 出站 HTTP/长连接
                                         │
              ┌──────────────────────────┼──────────────────────────┐
              │                          │                          │
   ┌──────────▼─────────┐    ┌──────────▼─────────┐    ┌──────────▼─────────┐
   │ worker DSH A        │    │ worker DSH B        │    │ worker DSH C        │
   │ cluster-worker      │    │ cluster-worker      │    │ cluster-worker      │
   │  ├─ ClusterWorker   │    │  ...                │    │  ...                │
   │  ├─ DshTaskExecutor │    │                     │    │                     │
   │  ├─ PageTunnel      │    │                     │    │                     │
   │  ├─ inventory       │    │                     │    │                     │
   │  └─ pageAccess      │    │                     │    │                     │
   │    (可选 Tailscale) │    │                     │    │                     │
   └─────────────────────┘    └─────────────────────┘    └─────────────────────┘
```

两条独立的浏览器访问路径：

1. **控制面**：浏览器访问控制端 DSH UI，调用 `/cluster` 面板 API、接收 SSE。
2. **worker 完整页面**：浏览器通过控制端 `/cluster-page/<node>/` 代理 worker DSH，或通过 worker 自己的 `pageAccess` 页面（Tailscale）直接访问。

控制端的 `cluster-worker` 是可选的；worker 的 `pageAccess` 和 `cluster-page` 页面代理也是两个独立功能，不存在“只有启用 pageAccess 才能代理页面”的硬依赖。

## 2. Bundle 与角色组成

`package.json` 的 `dsh.bundle.patch` 指向 `cordis.patch.yml`，插入四行：

```text
cluster-panel   name: dsh-cluster          （包根）
cluster-meta    name: dsh-cluster/meta
cluster-scheduler name: dsh-cluster/scheduler
cluster-worker  name: dsh-cluster/worker
```

这不是四个独立 npm 包；四个行共享一个运行时、一个 SQLite 目录和一个 package.json。根目录的 `index.js`、`meta.js`、`scheduler.js`、`worker.js`、`client.js` 和 `page-token.js` 是 DSH 公开入口，实际代码均委托到 `src/runtime/`（client 为构建产物）。

运行时角色判定：

- `cluster-meta` 和根 `cluster-panel` 在检测到 `<profile>/cluster/worker-join` 时跳过本地控制面；`cluster-worker` 仍启动并从 join 文件取连接。
- `cluster-scheduler` 显式 inject `clusterMeta`；worker-only profile 没有这个服务，因此 scheduler 不激活。
- 根 `cluster-panel` 只在配置了 `schedulerUrl` + `panelToken` 时注册 remote panel host；否则只作为浏览器 UI 包入口存在。
- 本机 worker 可以通过 `clusterMeta.workerToken` 自动启动；远程 worker 用 join 文件/config token 启动。

## 3. 运行时模块地图

### 3.1 入口和组合层

| 文件 | 职责 |
|---|---|
| [`../index.js`](../index.js) | 包根入口，导出 `src/runtime/index.js`；DSH 客户端由 package manifest 加载。 |
| [`../src/runtime/index.js`](../src/runtime/index.js) | `cluster-panel` host：在 worker-join 存在时跳过；有 `schedulerUrl`+`panelToken` 时注册 remote panel `/cluster` proxy。 |
| [`../meta.js`](../meta.js), [`../scheduler.js`](../scheduler.js), [`../worker.js`](../worker.js) | 分别委托到 `src/runtime/meta/index.js`、`scheduler/index.js`、`worker/index.js`。 |
| [`../page-token.js`](../page-token.js) | 公开兼容入口；导出 `src/runtime/panel/page-token.js`，不是独立 bundle 行。 |
| [`../client.js`](../client.js) | `scripts/build-client.mjs` 从 `src/client/app/runtime.js` 生成的 DSH ModuleLoader artifact。 |

### 3.2 `runtime/common`

- [`protocol.js`](../src/runtime/common/protocol.js)：DEFAULT 常量、`ProtocolError`、对象/ID/路径/负载规范化、workspace path 检查、任务/事件/approval 校验、摘要截断。
- 这是运行时共享协议层，但并不是独立 npm 包。

### 3.3 `runtime/meta`

| 文件 | 职责 |
|---|---|
| [`meta/index.js`](../src/runtime/meta/index.js) | 读取 profile、决定 storageDir、创建/提供 `clusterMeta` 服务、关闭 store。 |
| [`meta/meta-store.js`](../src/runtime/meta/meta-store.js) | SQLite schema v5、事务、节点/session/task/lease/approval/event/artifact、token、snapshot、inventory/history 内存态。 |

`MetaStore` 是状态机的中心：它在 SQLite 事务内完成状态转换和事件入队，在事务提交后通知 SSE 订阅者。`node:sqlite` 被直接使用；没有 ORM/迁移框架。

### 3.4 `runtime/scheduler`

| 文件 | 职责 |
|---|---|
| [`scheduler/index.js`](../src/runtime/scheduler/index.js) | 启动 scheduler、Tailscale、PageProxy；注册 `/cluster` 与 `/cluster-page` routes；管理 shutdown。 |
| [`scheduler/scheduler.js`](../src/runtime/scheduler/scheduler.js) | 候选排名、权重、sweep/tick；把 waiting decision 写入 meta。 |
| [`scheduler/http.js`](../src/runtime/scheduler/http.js) | worker/panel HTTP API、SSE、鉴权入口、pageOrigin 快照字段。 |
| [`scheduler/tailscale-ingress.js`](../src/runtime/scheduler/tailscale-ingress.js) | host 模式 Tailscale CLI/入口监听、状态/开关、共享 worker token 拒绝。 |
| [`scheduler/tailscale-funnel.js`](../src/runtime/scheduler/tailscale-funnel.js) | 默认 Funnel sidecar 生命周期、登录链接、状态。 |
| [`scheduler/external-ingress.js`](../src/runtime/scheduler/external-ingress.js) | 外部稳定入口配置解析（`ingress.mode=external`）和状态。 |
| [`scheduler/tailscale-serve.js`](../src/runtime/scheduler/tailscale-serve.js) | pageAccess 的 tsnet Serve sidecar（`native/serve-host`）。 |
| [`scheduler/tailscale.js`](../src/runtime/scheduler/tailscale.js) | join 码编解码/校验和 Tailscale 命令辅助。 |

`/cluster` route 的 auth 回调把 Bearer 请求交给 handler 内部鉴权，浏览器请求保留 DSH WebServer 鉴权；`/cluster-page` 则始终要求浏览器 DSH 会话。

### 3.5 `runtime/worker`

| 文件 | 职责 |
|---|---|
| [`worker/index.js`](../src/runtime/worker/index.js) | worker 启动编排：捕获 page token、onboarding、join 配置、能力探测、executor、pageAccess、ClusterWorker、PageTunnel。 |
| [`worker/worker-runtime.js`](../src/runtime/worker/worker-runtime.js) | 出站客户端：注册、心跳、claim、event 批处理、approval 轮询、artifact 上传、complete、inventory/history。 |
| [`worker/dsh-executor.js`](../src/runtime/worker/dsh-executor.js) | 通过 DSH Agent 执行 task、复用/恢复 session、审批 hook、summary event、session-log artifact。 |
| [`worker/worker-inventory.js`](../src/runtime/worker/worker-inventory.js) | DSH workspace/session/history 汇总与限制。 |
| [`worker/worker-page-tunnel.js`](../src/runtime/worker/worker-page-tunnel.js) | 出站页面隧道客户端；转发 HTTP/WS 帧到本机 DSH origin。 |
| [`worker/worker-page.js`](../src/runtime/worker/worker-page.js) | 可选 pageAccess：off/url/host-serve/sidecar 及 inventory 状态。 |
| [`worker/worker-onboarding.js`](../src/runtime/worker/worker-onboarding.js) | `/cluster-connect` 状态/join/leave/page-token/report 本地 API。 |
| [`worker/worker-join-file.js`](../src/runtime/worker/worker-join-file.js) | worker-join 文件读写/原子替换/权限。 |
| [`worker/worker-join-commands.js`](../src/runtime/worker/worker-join-commands.js) | `/cluster-join`、`/cluster-leave` 命令。 |
| [`worker/worker-config.js`](../src/runtime/worker/worker-config.js) | config/join/local 来源与优先级解析。 |
| [`worker/node-identity.js`](../src/runtime/worker/node-identity.js) | 默认 nodeId 生成和持久化。 |
| [`worker/workspace-attach.js`](../src/runtime/worker/workspace-attach.js) | resolve/create workspace 并 attach session。 |

### 3.6 `runtime/panel`

| 文件 | 职责 |
|---|---|
| [`panel/page-proxy.js`](../src/runtime/panel/page-proxy.js) | 控制端页面代理：tunnel map、HTTP 请求/响应帧、WebSocket 升级/帧、frame header 改写、per-node upgrade route。 |
| [`panel/page-token.js`](../src/runtime/panel/page-token.js) | 监听 `webserver/entry-url` 捕获 launch token；`refreshPageToken` 手动兜底。 |
| [`panel/connection-registry.js`](../src/runtime/panel/connection-registry.js) | 控制端内存连接注册表接口实现；leader-only 第一版。 |
| [`panel/page-socket.js`](../src/runtime/panel/page-socket.js) | 出站 WebSocket 页面连接服务端；认证、连接注册、页面帧收发。 |
| [`panel/page-token-store.js`](../src/runtime/panel/page-token-store.js) | 进程内 token 与订阅者。 |
| [`panel/panel-proxy.js`](../src/runtime/panel/panel-proxy.js) | remote panel host：浏览器登录后代理控制端 panel API，阻断 worker 端点。 |
| [`panel/worker-settings.js`](../src/runtime/panel/worker-settings.js) | Worker 页本机配置 API：读取/校验 `cluster-worker` raw config，通过 DSH config editor 保存。 |

### 3.7 客户端源码

- [`src/client/app/runtime.js`](../src/client/app/runtime.js) 是一个自包含的 `createClusterClient(require)` 工厂，包含全部 React 组件、样式、字典和 slot 注册。
- [`src/client/app/index.js`](../src/client/app/index.js) 只是 feature composition metadata。
- [`src/client/features/tasks/index.js`](../src/client/features/tasks/index.js) 和 `workers/index.js` 目前只导出 feature id/tab 列表，不承载 UI 实现。
- [`src/client/shared/index.js`](../src/client/shared/index.js) 导出 namespace/panel id/feature 顺序。
- [`scripts/build-client.mjs`](../scripts/build-client.mjs) 把 runtime 包装成 `window.__ModuleLoader__.load({ id, factory })` 写入 `client.js`；源码不能带 import/export。

### 3.8 已知跨能力依赖

以下耦合是当前实现的真实边界，架构上按能力分组，但在代码里不是严格隔离的运行时模块：

- `scheduler/http.js` 被 `panel/panel-proxy.js`、`worker/worker-onboarding.js`、`panel/page-proxy.js` 引用（共享 `readBody`/`ProtocolError`）。
- `scheduler/index.js` 直接实例化 `panel/PageProxy`。
- `worker/index.js` 依赖 `panel/page-token.js` 和 `panel/page-token-store.js` 捕获/读取页面 token。
- `worker/worker-page.js` 依赖 `scheduler/tailscale-serve.js`。
- 这些依赖没有反向导入 client，也不改变 package 的公开入口；若后续拆包，需要先把共享的 HTTP/body 和 page-token 契约抽出来。

## 4. 浏览器客户端架构

### 4.1 加载与角色 UI

`client.js` 由 DSH Client ModuleLoader 加载，执行 `createClusterClient(require)` 并返回：

```text
inject: ['slots', 'locale']
apply:
  locale.register('cluster', {zh, en})
  apiUrl('cluster-connect/state')  // 相对 DSH 页面挂载点；浏览器 DSH 会话鉴权
  if 成功:
    注册 main key=cluster-worker + sidebar.panellist id=cluster-worker (order 6)
  if workerMode:
    return  // worker-only：不再注册集群页
  注册 main key=cluster + sidebar.panellist id=cluster (order 5)
  注册 shell.overlay id=cluster.workerFloat
```

因此：

- 纯控制端没有 `cluster-worker` 行时，`/cluster-connect/state` 路由不存在，客户端只会注册集群页，没有 Worker 侧栏页。
- 控制端启用 worker 行时同时有“集群”和“Worker”页。
- worker-only 的 join 文件让 `workerMode=true`，只保留 Worker 页。
- 主面板和浮窗分别包在 `UiErrorBoundary` 中；单个 UI 渲染错误不拖垮整个 DSH 页面。

### 4.2 主面板

`ClusterPanel` 的主要状态与交互：

- 通过 `GET /cluster/snapshot?inventory=summary` 5 秒轮询；`workbenches` 标签使用完整 inventory。
- 三个标签：`scheduling`、`sessions`、`workbenches`。
- 调度页：统计、任务队列、调度决策、active leases、节点表、节点状态/撤销/删除、工作台/DSH 页面按钮、审批、Tailscale 绑定。
- 会话页：cluster session 列表、分页、任务/审批详情。
- 工作区页：worker inventory、workspace 列表、session 历史、继续会话、完整历史请求、pageAccess 链接。
- 任务/会话详情通过 `/cluster/tasks/:id`、`/cluster/sessions/:id` 获取；取消/重试走对应动作 API。
- 项目/工作区表单经过 allowedRoots 过滤；节点、任务、会话、决策、lease 分页大小为 10。

### 4.3 浮窗

`WorkerFloatHost` 注册在 `shell.overlay`，支持两种模式：

- **workbench**：数据小窗。每 5 秒拉完整快照；选择 worker/session；显示有限/完整历史、live/persisted、subagent 隐藏数量；可请求 history、自动刷新 10 秒、继续本地 DSH session。长历史/工具/系统上下文由 `HistoryMessage` 折叠。
- **page**：完整 worker DSH 页面。每 2 秒拉摘要快照；iframe 使用 `/cluster-page/<node>/?token=...`；token 缺失/代理断开时显示空状态；提供新标签页/弹出小窗；点击外部打开后关闭控制端内浮窗。`pageOrigin` 存在时以该 origin 构造绝对页面 URL。

### 4.4 Worker 页

`WorkerJoinPage` 通过相对挂载路径的 `/cluster-connect/state` 读取 join 状态和 `workerMode`；提供 join 码粘贴/保存、leave、显示 scheduler URL/worker 状态，以及“重新获取页面登录 token”按钮（`POST /cluster-connect/page-token`）。保存/移除后显示需要重启；当前没有热切换。

Worker 页还提供本机配置表单和“立即上报”：

- `GET/POST /cluster-worker-config` 由根 `cluster-panel` host 的 `worker-settings` 模块注册，先注册于 worker join 的早退之前，因此不影响本地控制面停用逻辑。它用 DSH 的 `configEditor.edit()` 保存 `allowedRoots`、`maxTasks`、`approvalPolicy`、`agentPreset`、`provider`/`model`；保存会由 DSH 自动重启 `cluster-worker`，路由本身留在 root host 中，不会随 worker 行一起消失。
- 配置 API 从 Loader entry 读取 `cluster-worker` 当前 raw config，校验路径、并发上限、审批策略、provider/model 成对约束，并保留其他字段（如 `pageAccess`、`capabilities`、`nodeId`）。缺失 entry 时返回 unavailable；worker 页隐藏表单。
- `POST /cluster-connect/report` 调用当前 `ClusterWorker.reportNow()`：重新注册能力和 `max_tasks`，随后立即上报 inventory。worker 行还没启动时，handler 通过 `ProtocolError(503)` 返回 unavailable；已有 inventory 上报进行时返回 `in_progress`，不把并发巡检当成失败。其他运行时错误会以 `report-failed` 返回，Worker 页显示具体原因。
- Worker 页只配置当前 DSH 实例；远端 worker 的配置要在它自己的 DSH Worker 页修改。页面 API 路径都相对当前 DSH 页面挂载点解析，因此通过 `/cluster-page/<node>/` 代理的 worker 页面也能访问自己的 `/cluster-connect` 和 `/cluster-worker-config`，不会落到控制端根路径。

## 5. 数据、存储与进程内状态

```text
<profile>/cluster/
  cluster.sqlite (+ -wal/-shm)   # schema v5; nodes/tasks/leases/...
  artifacts/<artifact-id>        # artifact 原始内容
  worker-token                   # 共享 worker token (0600)
  panel-token                    # remote panel token (0600)
  node-id                        # 默认 worker 身份
  worker-join                    # worker 模式/连接配置
  funnel/                        # Funnel sidecar 状态
  serve/                         # pageAccess sidecar 状态（默认）
```

进程内状态：

- `MetaStore._nodeInventories`：节点 inventory 快照，控制端重启丢失。
- `MetaStore._historyRequests`：60 秒过期的 history 请求队列。
- `MetaStore._pendingEvents` + listener：SSE 通知。
- `PageProxy.tunnels`：每个节点一个 NDJSON 隧道、pending HTTP 请求和 WebSocket 表。
- `page-token-store.token`：当前 worker 进程的 DSH launch token（进程全局）。
- `ClusterWorker._active`：活跃 task 状态；`DshTaskExecutor._active`：DSH session 执行上下文。
- `ClusterScheduler` timer；Tailscale ingress/funnel sidecar 子进程和状态。

SQLite 使用 WAL、外键、busy_timeout 5s；写入通过 `BEGIN IMMEDIATE` 事务；状态更新和事件入队在同一事务中。artifact 文件先写临时文件再 rename，数据库插入失败会清理文件。

## 6. 主要运行时流程

### 6.1 Worker 注册、心跳与 claim

```text
worker                                     control
  │ POST /cluster/workers/register ────────▶ auth token -> (bind node token) -> meta.registerNode
  │                                          scheduler.dispatchPending()
  │◀──── node + heartbeat/lease timings ─────│
  │ POST /cluster/workers/heartbeat ───────▶ meta.heartbeatNode (renew leases)
  │                                          scheduler.dispatchPending()
  │◀── cancelled_tasks + history_requests ──│
  │ POST /cluster/workers/claim ────────────▶ meta.claimTasks (dispatched, active lease)
  │◀──────────── tasks ─────────────────────│
```

`ClusterWorker` 启动时立即 register+claim；之后每 5 秒 heartbeat、每 1 秒 claim；心跳和 claim 都先确保已注册，404 会把 `_registered` 置 false。`register` 的能力、负载、最大并发由 worker 端产生；`heartbeat` 的 load/running_tasks 只来自当前活跃 task 和本地采样。

### 6.2 提交、调度、执行

```text
Browser POST /cluster/commands
  └─ meta.createCommand: 新建/追加 session，task queued
  └─ scheduler.dispatchPending()
       ├─ meta.listSchedulableTasks: 每个 session 只看队头、要求无 active task
       ├─ scheduler.rank: 过滤/评分
       ├─ no candidate -> meta.recordWaiting (task/waiting)
       └─ chosen -> meta.dispatchTask (epoch++, lease, session pending, decision)
worker claim
  └─ task running
worker executor
  └─ DshTaskExecutor.run: create/resume Agent -> workspace attach -> followup -> whenIdle
  └─ session/event -> session/summary events (assistant/tool/error)
  └─ session-log artifact -> /workers/artifacts
  └─ /workers/complete -> task succeeded/failed; session completed/failed
  └─ scheduler.dispatchPending() 再次尝试后续队列
```

### 6.3 租约 sweep 和重派

`scheduler.tick()` 每 1 秒执行 `meta.sweep()`，扫描过期 active lease：

1. lease -> expired；
2. 有 cancel 请求则 task failed + cancelled_at；否则 task retrying、attempt+1、target_node 清空、session unassigned；
3. 关闭该 epoch 的 pending approvals；
4. 标记心跳超时节点 offline；
5. scheduler 接着对队头任务重新 dispatch。

worker 的 heartbeat 只续当前 active lease；旧 epoch 的回写会因 task.target_node/lease_epoch/lease.active 校验失败返回 409。

### 6.4 审批

```text
DSH approval/request
  └─ DshTaskExecutor._onApprovalRequest (only active cluster task session)
       └─ ClusterWorker._requestApproval: POST /workers/approvals
            └─ meta creates approval, session waiting_approval
       └─ poll /workers/approvals/poll every 500ms
            └─ panel POST /cluster/approvals/:id/decision
                 └─ meta sets approved/rejected; session running if no pending
       └─ worker returns allowed-once / rejected / cancelled to DSH
```

审批自动关闭触发点：task 取消、complete、lease expiry、手动 retry。`pollApprovals` 只返回当前节点拥有的审批 id；不能跨节点查看/决策其他节点审批。

### 6.5 Inventory、history 和继续本地 session

```text
worker every 30s: POST /workers/inventory (workspaces + sessions + history)
control: meta.setNodeInventory (memory only)

Browser workbench
  ├─ POST /cluster/history (node_id, session_id, full)
  │    └─ meta._historyRequests; delivered on next heartbeat
  ├─ worker heartbeat response history_requests
  ├─ worker historyProvider -> DSH sessionQuery.readSurface
  └─ worker POST /workers/history -> meta.completeHistoryRequest -> memory

Continue local session
  Browser POST /cluster/commands { targetNode, cwd, resumeDshSessionId, prompt }
  └─ worker DshTaskExecutor:
       - reject subagent
       - prefer active agent via agents.get
       - else resume session; not found -> task failed
       - attach to workspace; followup prompt
```

### 6.6 完整页面代理

```text
worker                                      control                     browser
  │ GET /workers/page-tunnel (NDJSON) ─────▶ PageProxy.connect
  │ hello {origin} ─────────────────────────▶ stores workerOrigin
  │ POST /workers/page-tunnel/message ──────▶ frames
  │                                            │
  │                                    GET /cluster-page/<node>/...
  │◀── http-request {method,path,headers,body} │◀───────── browser iframe/new tab
  │ fetch local DSH origin ◀───────────────────│
  │── http-response/chunk/end/error ─────────▶ response to browser
  │
  │◀── ws-open path=/api/remote.mux ──────────│◀───────── browser WS upgrade
  │ local WS connect ─────────────────────────▶│
  │── ws-frame/close/... ─────────────────────▶│
```

- 页面 tunnel 由 worker 主动建立，控制端不主动连接 worker。
- tunnel 每个节点一条；重连/重注册会替换旧 tunnel；PageProxy 20 秒发送 ping keepalive。
- worker 回传帧按 HTTP/WS 请求 id 维护独立发送链：同一请求内严格保序，不同请求并发；页面隧道 message POST 全局并发上限 8，单个 POST 超时 90 秒会重置隧道，避免慢链路或突发插件加载把消息通道压垮。PageProxy 在新请求遇到隧道断开时最多等待 10 秒重连，超时才返回 503。HTTP body 分块上限 1 MiB，大于 1 KiB 的消息体在 worker 侧 gzip，控制端 `readJsonBody` 解压并限制解压后不超过 2 MiB；页面隧道 message 端点单独放宽到 32 MiB 以容纳较大的 `api/remote.mux` WebSocket 帧；session-log artifact 上传单独使用 120 秒超时。隧道断开或上游出错时，PageProxy 对已开始的响应直接中止连接，不把错误文本写进 JS/CSS；未开始的响应才返回 503/502 文本。
- 控制端 PageProxy 处理 HTTP 请求（请求/响应帧、`set-cookie` 数组）、WebSocket 升级和帧；`api/remote.mux` 的升级路由在每个 tunnel 建立时注册，断开时释放。
- PageProxy 移除 XFO、改写 CSP frame-ancestors、重写 Location；worker 页面 token 从 `webserver/entry-url` 捕获，缺失时主动触发 entry-url，客户端窗口首次带 token。
- `pageTransport: websocket` 时，worker 打开出站 `WS /cluster/workers/page-socket`；PageSocket 服务端校验节点 token 并把连接注册到 `MemoryConnectionRegistry`，PageProxy 按 `nodeId` 查找连接。当前 WS 帧是二进制帧承载既有 JSON 帧，`id` 即 stream id，页面 body 仍为 base64；`leaderEpoch` 预留为 0。原 HTTP 页面隧道仍作为默认/回退。WS 模式下 worker 对本地 DSH 请求 `Accept-Encoding: gzip`，并把压缩响应体和 `Content-Encoding` 经页面连接交给 PageProxy；WS body 按 64 KiB 分块。PageProxy 在响应中追加 `Server-Timing`: `page_wait`、`page_upstream`、`dsh`，用于区分排队、代理等待和本地 DSH 时间。PageProxy 将 API/普通资源和单个 plugin 模块标为 high，将超长 `/plugins/??` 合并预加载标为 low；worker 使用 high/low 发送队列，优先 drain high 并在同一请求内保序。WS 模式还在 worker 侧删除 HTML 中的超长 `/plugins/??` advisory preload，避免浏览器预取未使用的合并 bundle；HTTP 隧道回退不转换 HTML。HTTP 隧道回退仍用 identity + message gzip。
- 外部稳定入口由 `ingress.mode: external` + `publicUrl` 配置；内层 Caddy 在 `/auth*` 之前只放行 `/cluster/workers/*` 和 `/cluster/leader/health`，其余浏览器/设置/页面路径继续认证。单 FE 部署的 Caddyfile 和 compose 挂载见 [deploy/README.md](deploy/README.md)。
- `pageOrigin` 将浏览器页面 URL 从控制端 origin 改为另一个 origin；Caddy/入口仍需代理同一 `/cluster-page` 路径并共享控制端 cookie。详见 SPEC §4.9、§12。

### 6.7 Remote panel

```text
Remote DSH profile (only cluster-panel)
  browser -> DSH WebServer /cluster (auth required)
            -> root panel host proxy (connection auth)
            -> fetch schedulerUrl + /cluster with Bearer panelToken
            -> response/SSE
            rejects /cluster/workers/*
```

Remote panel 的 `schedulerUrl` 由配置提供；它不做 NAT 穿透。控制端 scheduler 必须对远程 profile 的网络可达，panelToken 必须匹配。

### 6.8 Tailscale 与入群

- scheduler 启动时根据 `tailscale.mode` 选择 host ingress 或 funnel sidecar；状态受 `settings.tailscale.enabled` 或配置锁定影响。
- Funnel 只把 `worker-only` handler 暴露到公网；worker-only handler `panelRoutes:false` 且 `allowSharedWorkerToken:false`。
- 面板 `POST /cluster/tailscale/invite` 检查 listening，签发 `node_tokens` 中的 unbound token，并编码 join 码。
- worker 通过 `/cluster-connect/join` 或 `/cluster-join` 保存 join 码；重启后从 join 文件取 schedulerUrl/token。`/cluster-connect/state` 返回 `workerMode` 驱动客户端 UI 分流。
- Worker 页的本机配置通过根 `cluster-panel` host 的 `/cluster-worker-config` 写入 DSH config editor；保存自动重载 `cluster-worker`。`/cluster-connect/report` 手动重新注册并 push inventory。

## 7. DSH 集成点

### 7.1 插件声明与版本

- `package.json` 的 `dsh.bundle.patch` 声明 bundle 行；`dsh.client.platform: web`, `immediately: true`, 注入 locale/layout/plugin-manager/sidebar。
- Node `>=24.0.0`，DSH `>=0.2.2-rc.5 <0.4.0-0`；当前测试以安装环境为准并在 README 记录 DSH 0.3 smoke 范围。
- `cluster-worker` 显式 inject：`agents`、`webServer`、`sessionQuery`、`workspaceRegistry`、`agentPresets`、`agentDefaultModel`、`sessionPersistence`、`tools`。这些服务在 DSH 0.3 不可隐式降级；缺失时 worker 不会激活。
- scheduler inject `webServer`、`clusterMeta`；meta/panel 按需 `ctx.inject(['webServer', 'connection'])`。

### 7.2 使用的 DSH API（当前）

- Agent：`ctx.agents.get`、`ctx.agents.resume`、`ctx.agents.create`，agent 的 `followup`/`whenIdle`/`cancel`、handle `dispose`。
- Agent preset/model：`agentPresets.resolve`/`mount`、`installModelSelection`、`agentDefaultModel.currentSelection`。
- 审批：`approval/request` 事件（prepend 监听）、`setApprovalPolicy`。
- Session/事件：`session/event` 事件、`sessionPersistence.stat`、`sessionQuery.listSessions`/`readSurface`/`readTitleSnapshots`。
- Workspace：`workspaceRegistry.list`/`resolveByPath`/`create`，workspace `attachSession`。
- WebServer：`register` prefix route、`registerUpgrade`、`getOrigin`；`connection.admit`/`requestRejection`；`webServer`/`webApp.getAdvertisedUrl` 兜底。
- 其他：`profileContext.dir/name/cwd`、`commands.register`、`tools.definitions`、`logger`。
- Client：DSH ModuleLoader、`slots`、`locale`；slot `main`、`sidebar.panellist`、`shell.overlay`。

### 7.3 DSH 能力与边界

- worker 的 DSH session 由 `ctx.agents` 直接创建，不经过 DSH 正常 session 创建路径；因此需要额外 `workspaceRegistry.attachSession` 才能归入 workspace。
- DSH session 是单写者；已在 worker UI 打开的 session 通过 `agents.get` 复用，只有无活动 Agent 时才 `agents.resume`。
- `sessionQuery.readSurface` 读取完整 logical log，因此 inventory 历史设置严格上限，完整历史也限制 1000 条/4000 字符。
- DSH 子智能体是 `origin: subagent` 的独立 session；inventory 和 executor 明确拒绝将其作为顶层会话或 resume 目标。

## 8. 安全、权限与信任边界

- `/cluster` 的浏览器入口使用 DSH WebServer 会话认证；worker/remote-panel 使用 Bearer token。`authorizeWorker` 接受共享 token 或节点 token；`authorizePanel` 接受匿名 peer 的条件由 route/auth 回调保证，并校验 panel token。
- `/cluster-page` 和页面 WebSocket 升级需要 DSH 会话认证；页面代理不把浏览器 `Authorization` 转发给 worker，也不透传 origin/referer。
- remote panel host 自身要求本机 connection 认证；它阻断 `/cluster/workers/*`，只代理 panel 路径。
- Worker token 与 panel token 必须不同；节点 token 哈希存 SQLite，Funnel worker-only 拒绝共享 token；节点 revoke/delete 实时影响后续鉴权。
- `allowedRoots` 在 scheduler 排序、meta dispatch、executor cwd 三处检查；不是 OS 沙箱。Worker 配置 API 也校验绝对路径。
- Worker 配置 API 和 `/cluster-connect/*` 使用 DSH 浏览器会话/本机 connection 认证，不接受 worker/panel bearer token；配置保存只能写 `cluster-worker` 的本地 raw config，不能插入其他行。
- Artifact 仅存本地 `storageDir/artifacts`，下载路径由 DB 记录校验；大文件上限和 SHA-256 校验。
- 页面代理的外层 Caddy/CSP 不是代码的一部分；同源页面的 XFO 无法被插件删除，需修改外层或使用独立 origin/新标签/弹窗。`PageProxy` 修改的是 worker 返回的帧头。
- 页面 token 是 worker DSH launch token，不应被当作公开配置；它通过 snapshot/inventory 显示给控制端浏览器。控制端页面代理本身需要控制端登录，但共享 snapshot/URL 时仍应保护该 token。

## 9. 部署拓扑与 origin

### 9.1 标准部署

1. 控制端 profile：安装 bundle，启用 meta/scheduler/panel；需要本机执行时再启用 worker。
2. Tailscale Funnel 或 host 入口启用后生成 join 码。
3. worker profile：安装 bundle，保留 worker 行并可选保留 panel UI shell，粘贴 join 码后重启。
4. 浏览器访问控制端；worker 通过出站连接控制端。

### 9.2 Worker 完整页面 origin

- 默认：页面 URL 使用控制端 origin 的 `/cluster-page/<node>/`；localStorage 与控制端共享，Caddy 的全局 frame 策略可能阻止 iframe。
- `cluster-scheduler.config.pageOrigin`：把页面 URL 的 authority 换成独立 origin；建议同域名不同端口。
- 推荐配置同域名不同端口的原因：控制端 DSH 登录 cookie 是 host-only，端口不影响 cookie 发送；本次部署的 Caddy access cookie（`DSH_ACCESS_TOKEN`）同样是 host-only；localStorage 按 origin（含端口）隔离。子域不会收到控制端 host-only 登录 cookie，需要额外网关认证。
- 外部 Caddy 需要暴露该端口，保留 `/cluster-page*` 鉴权，并设置上游 `Host` 为控制端 authority；worker 端口不应复用主站全局 XFO 限制。`/dsh-deployment.js` 也应由该端口提供（参考 README 的 Caddy 示例）。**必须同时把上游 `Origin` 改成控制端 origin**：DSH 的 Host/Origin 校验会在上游看到 `Host=dsh.agentloom.cn`、`Origin=https://dsh.agentloom.cn:8443` 时拒绝带 Origin 的 JS/CSS（403）；页面窗口只改 URL 不改 Origin，所以页面 HTML 可能 200 而资源 403、界面空白。PageProxy 当前仍将 worker CSP 的 `frame-ancestors` 改写为 `'self'`（等价于 worker origin），因此 `pageOrigin` 跨 origin 时带 CSP 的 worker 登录/remote connection 页面可能无法内嵌，需要新标签/弹窗；这不影响 localStorage 隔离。
- 该配置不是插件自动创建的；当前仓库只实现 URL 选择和快照字段 `page_origin`，Caddy 修改属于部署操作。

### 9.3 页面入口对照

| 路径 | 浏览器网络要求 | 控制端鉴权 | 页面来源 | 适用 |
|---|---|---|---|---|
| 控制端 workbench | 只需控制端 | 有 | worker 出站 inventory/history | 查看历史/继续会话 |
| 控制端 page proxy | 只需控制端 | 有 | worker 出站 page tunnel | 查看/操作完整 worker DSH |
| worker `pageAccess` | 需要在 worker tailnet（或手工 URL） | worker DSH 自身/网络 | worker DSH 直接入口 | worker 侧完整页面 |
| remote panel | 需要能到达控制端 | 本机 DSH + panel token | 控制端 panel proxy | 远程控制端 UI |

## 10. 故障、恢复与并发

- **控制端重启**：SQLite 恢复节点、task、lease、decision、event、artifact 和 token；inventory/history/page tunnels 内存态丢失；worker 下一次 inventory/heartbeat 恢复；页面 tunnel 由 worker 重连。
- **worker 重启/断开**：心跳超时 -> offline；active lease 到期 -> sweep -> retry；页面 tunnel 断开，客户端页面窗口显示代理不可用/空状态；worker 重新注册后进入正常调度。
- **旧 epoch**：event/artifact/complete/approval 回写均校验 task target/epoch/active lease；失败返回 409，不会污染新尝试。
- **重复 complete**：同一 outcome/epoch/node 幂等；冲突 outcome 409。
- **取消竞态**：queued/dispatched 立即失败；running 由心跳下发取消，worker abort 后 complete；过期/取消竞态由 sweep 兜底。
- **页面代理并发**：每个节点一条 tunnel；同一节点重连替换旧 tunnel；页面 HTTP/WS 都按 tunnel id 路由；断线会终止 pending/WS。
- **任务并发**：有界 `max_tasks`，每 task 独立 AbortController；executor 同 session 有 DSH 单写者约束，cluster session 串行由 meta 保证。
- **远程面板**：浏览器连接断开时 abort upstream；SSE 流透传；panel proxy 不重试/不缓存。
- **Tailscale**：Funnel/host 状态异步轮询；sidecar 退出保留登录/提示状态，面板可 refresh；worker-only handler 拒绝共享 token。

## 11. 测试与仓库检查

插件测试：

```sh
cd dsh-cluster
pnpm test
```

`test/*.test.js` 覆盖 meta/scheduler、HTTP/SSE、worker、executor resume、inventory、page proxy/tunnel/token、Tailscale、worker onboarding、client、layout 等；`test/layout.test.js` 检查源码路径、入口、旧 guide 链接以及当前 docs/SPEC/ARCHITECTURE 文件存在性。

仓库级检查：

```sh
node scripts/check-workspace.mjs
node scripts/check-packages.mjs
```

工作区规则和规则 ↔ 强制检查的对照表见根目录 [AGENTS.md](../../AGENTS.md)。

## 12. 架构偏移与已知结构债

以下不是“未完成功能”的简单重复，而是直接对应原始设计/旧文档与当前代码的差异，便于判断实现是否漂移：

1. **四插件 -> 一个 bundle 四行**：原 SPEC v0.1 的 `cluster-meta`/`scheduler`/`worker`/`panel` 独立包建议没有落地；当前为单一 `dsh-cluster` package、四行 Cordis 组合，共享同一个 SQLite/配置/发布包。这是已接受的部署简化。
2. **控制面能力扩张**：审批、节点级 token/撤销/删除、Tailscale Funnel/host、remote panel、worker onboarding、inventory/history、workbench、完整 worker 页面代理、`pageOrigin` 都超出原始 v0.1 的最小范围，且已进入 UI/配置/测试。阅读旧 SPEC 会漏掉这些实现。
3. **历史文案曾与页面代理实现不一致**：README/guide 的 0.12 说明曾写“控制端不做 iframe、不代理 worker 页面”或“完整 worker DSH 页面不在控制端”，但这些描述已被 0.13 的 `/cluster-page` 页面代理超越；本轮已按当前实现清理相关句子，历史时间线仍保留在 DECISIONS 中。
4. **页面代理/`pageAccess` 双入口**：0.12.x 的 Tailscale Serve 页面入口与 0.13.x 的控制端页面代理并存；它们有不同网络边界和安全语义，UI 同时暴露两个入口。当前没有统一成单一“页面访问”抽象，排障时容易混淆。
5. **客户端源码结构未真正模块化**：`src/client/features/*` 是 composition metadata，真正的 React 组件/样式/字典集中在一个 `runtime.js`；client.js 又是该文件的构建包装。这满足发布 contract，但不是原始“按特征/共享 UI 目录拆分”的实现。
6. **运行时共享层跨能力引用**：`panel/page-proxy`、`panel/panel-proxy`、`worker/worker-onboarding` 依赖 `scheduler/http` 的 body 读取/协议；worker 页面 token 依赖 panel 模块；worker 页面服务依赖 scheduler Tailscale Serve。若未来拆包，需要先抽出公共边界。
7. **Origin 隔离依赖外部 Caddy，且 iframe 仍有 CSP 细节**：代码支持 `pageOrigin`，但 Caddy 端口/header/auth 不在仓库；默认同源 iframe 受外部 XFO 影响。PageProxy 的 CSP 改写固定为 `'self'`，跨 origin 时带 CSP 的 worker 子页面可能仍拒绝内嵌，需要新标签/弹窗或后续让 PageProxy 感知控制端 origin。
8. **Postgres/HA/共识没有实现**：原始 SPEC 中列为第二阶段的能力仍然是空的；当前单 SQLite 文件是唯一控制面存储。
9. **inventory/history 的易失性**：控制端内存快照/history 是当前设计的明确限制；重启后需要 worker 下一周期重建，不能当作耐久审计数据。
10. **文档层次**：`docs/guide.html` 是单文件可视化导览，`docs/SPEC.md`/`docs/ARCHITECTURE.md` 是当前权威文字规格；旧的 `SPEC.md` 已归档为 v0.1 基线。修改行为时需同时更新这些文档或明确说明不适用。

## 13. 文件地图与阅读顺序

建议阅读顺序：

1. [SPEC.md](SPEC.md)：行为、API、配置、限制、偏移审计。
2. 本文：运行时的模块/流程/边界。
3. [README.md](../README.md)：安装、部署、常见操作和 Caddy/Funnel 排障。
4. [docs/guide.html](guide.html)：可视化导览（可离线打开）。
5. [history/SPEC-v0.1.md](history/SPEC-v0.1.md)：原始 v0.1 目标，作为漂移基线。
6. [DECISIONS.md](../DECISIONS.md)：按日期记录的设计决策（包含真实环境诊断）。

核心源码：

- [src/runtime/meta/meta-store.js](../src/runtime/meta/meta-store.js)
- [src/runtime/scheduler/scheduler.js](../src/runtime/scheduler/scheduler.js)
- [src/runtime/scheduler/http.js](../src/runtime/scheduler/http.js)
- [src/runtime/worker/worker-runtime.js](../src/runtime/worker/worker-runtime.js)
- [src/runtime/worker/dsh-executor.js](../src/runtime/worker/dsh-executor.js)
- [src/runtime/worker/worker-page-tunnel.js](../src/runtime/worker/worker-page-tunnel.js)
- [src/runtime/panel/page-proxy.js](../src/runtime/panel/page-proxy.js)
- [src/runtime/panel/panel-proxy.js](../src/runtime/panel/panel-proxy.js)
- [src/client/app/runtime.js](../src/client/app/runtime.js)
