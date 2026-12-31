# 案例：dsh-cluster 架构收敛盘点

> 这是 `arch-convergence-cleanup` 的一次只读应用，不是清理执行记录。
>
> 范围：`dsh-cluster`，版本 `0.15.3`，commit `b882a04025d8668b2965e72cf5ff04a448572770`。
>
> 基线：`dsh-cluster` 测试 `159/159`；当前单 FE 部署使用外部稳定入口与 WebSocket 页面连接。

## 当前有效架构

```text
控制端 DSH（FE）
  - cluster-panel：浏览器集群面板
  - cluster-meta：SQLite 状态机
  - cluster-scheduler：调度、租约、HTTP/SSE 路由、页面代理和入口适配

worker DSH（BE）
  - cluster-worker：注册、心跳、claim、执行任务
  - 所有控制面连接由 worker 主动出站

当前部署入口
  https://<control-host>/cluster/workers/*  -> 外部稳定入口 -> scheduler HTTP
  browser -> /cluster-page/<node>/* -> PageProxy -> worker page socket -> worker DSH
```

不可破坏项：worker 出站方向、节点/面板鉴权、页面代理的 HTTP/WS/XFO/CSP/Location 处理、任务状态机与租约/epoch、SQLite schema v5、现有兼容路径。

## 有效路径盘点

| ID | 有效路径 | 状态 | 证据 | 处置 | 规范替代 |
|---|---|---|---|---|---|
| P1 | worker 控制面：注册/心跳/claim/完成/事件/审批/inventory/history/artifact → scheduler HTTP → MetaStore | active-primary | `src/runtime/scheduler/http.js`；`test/worker.test.js`、`meta.test.js`、`http.test.js` | keep | — |
| P2 | 浏览器集群面板 → `/cluster/snapshot`、`/commands`、SSE、任务/会话/审批 API → MetaStore/ClusterScheduler | active-primary | `src/runtime/scheduler/http.js` 面板路由；`test/http.test.js`、`client.test.js` | keep | — |
| P3 | 浏览器 → `/cluster-page/<node>` → PageProxy → registry → `WS /cluster/workers/page-socket` → worker DSH | active-primary | `src/runtime/scheduler/index.js`、`panel/page-proxy.js`、`panel/page-socket.js`、`worker/worker-page-tunnel.js`；当前部署 `pageTransport=websocket` | keep | — |
| P4 | HTTP 页面隧道：worker 出站 NDJSON `/cluster/workers/page-tunnel` + message POST → PageProxy → worker DSH | supported-alternative | `panel/page-proxy.js`、`worker/worker-page-tunnel.js`；`pageTransport` 未配置时仍是默认值 | keep | P3 |
| P5 | worker `pageAccess`：worker 侧 Tailscale Serve/URL → 浏览器在 tailnet 内打开 worker DSH | supported-alternative | `worker/worker-page.js`、`scheduler/tailscale-serve.js`；`test/worker-page.test.js` | keep | — |
| P6 | 外部稳定入口：`ingress.mode=external` + `publicUrl` → `external-ingress` → scheduler HTTP | active-primary | `src/runtime/scheduler/external-ingress.js`；`docs/deploy/`；当前部署 | keep | — |
| P7 | Funnel/host 入口：`tailscale.mode=funnel`（默认）或 `host` → Tailscale 适配器 → scheduler HTTP | supported-alternative | `tailscale-funnel.js`、`tailscale-ingress.js`；`test/tailscale*.test.js` | keep | P6 |
| P8 | worker 入群：`/cluster-connect/*`、`/cluster-join`、join 文件、邀请/节点 token | active-primary | `worker/worker-onboarding.js`、`worker-join-commands.js`、`worker-join-file.js`；`test/worker-onboarding.test.js` | keep | — |
| P9 | remote panel：`cluster-panel` 配置 schedulerUrl/panelToken → `/cluster` 代理 | supported-alternative | `src/runtime/index.js`、`panel/panel-proxy.js`；`test/http.test.js` | keep | — |

说明：P4 的 HTTP 页面隧道、P5 的 pageAccess、P7 的 Funnel/host 都仍有实现和测试，属于当前仍需支持的备选/兼容路径，不应因为当前部署没走它们而删除。当前部署走 P3/P6，不改变这些路径的支持状态。

## 清理候选

本轮没有发现可以安全删除的主链路或已无调用方的生产路径。

| ID | 候选 | 类型 | 理由/替代 | 建议 |
|---|---|---|---|---|
| D1 | `http.js` 的 worker token 校验与 `page-socket.js` 的 WS 握手 token 校验 | duplicate policy | 两处都实现共享 token + 节点 token 校验；后续若统一，能减少行为漂移 | 先保留；确认后可抽共享内部 helper |
| D2 | `ingress.mode=external` 与兼容别名 `tailscale.mode=external` 的 URL 解析/校验 | compatibility duplicate | 同一外部入口能力有两套配置入口和两份 URL 校验；旧别名需要兼容窗口 | 保留别名；后续可合并校验逻辑 |
| D3 | `/cluster/tailscale/*` 路由与 UI “Tailscale 连接”命名 | 命名债务 | 外部入口模式下能力已不限于 Tailscale，但重命名会影响现有 UI/API 调用方 | 不重命名；在文档中注明为兼容 API 名称 |
| D4 | README“Worker 页面隧道负载（0.14.3）”段落 | 文档漂移候选 | 该段按 HTTP 隧道的 1 MiB 分块/message gzip 描述；当前 WS 路径使用 64 KiB 分块、gzip 透传和优先级调度 | 仅文档澄清：标明 HTTP 隧道，并补充 WS 当前行为 |
| D5 | README 配置章节以“默认 Funnel”开头，当前部署 external | 文档展示顺序 | 默认值仍是 Funnel，但读者可能误以为当前部署也走 Funnel；`docs/deploy` 已有说明 | 视需要增加“当前部署形态”入口，不删除默认值说明 |
| D6 | `docs/history/SPEC-v0.1.md` | 历史归档 | 作为 v0.1 偏移基线明确保留 | 保留，不清理 |

## 未来空位

| ID | 未来变化 | 是否预留 | 当前实现 | 说明 |
|---|---|---|---|---|
| S1 | 连接注册表从内存变为共享存储 | yes，已存在 | `MemoryConnectionRegistry` 接口，PageProxy 可注入 | 保留接口，不实现共享存储 |
| S2 | 多 FE leader/fencing | partial | `leaderEpoch` 字段存在，但固定 0；`/cluster/leader/health` 固定 leader | 不为当前单 FE 引入选主；未来 HA 时补 |
| S3 | 元数据存储改为 PostgreSQL/异步 | no，暂不 | `MetaStore` 同步 SQLite API | 未来需要先做异步接口，不在本轮 |
| S4 | 页面 transport 与业务解耦 | yes，已存在 | PageProxy/ConnectionRegistry；HTTP/WS 页面连接并存 | 保留 |
| S5 | 稳定入口配置化 | yes，已存在 | `ingress.mode=external` + `publicUrl` | 保留，禁止硬编码域名 |
| S6 | 页面帧协议版本/二进制多路复用 | no，暂不 | WS 二进制帧承载 JSON；`id` 为 stream id | 当前没有跨版本协议需求，不先加版本层 |
| S7 | 降级路径可观测性 | no，暂不 | Funnel/HTTP 隧道 fallback 存在 | 若 fallback 长期保留，再补计数/告警 |
| S8 | 共享登录态/artifact | no，暂不 | 目前本地/单 FE 状态 | 属于未来 HA 工作，不在本轮 |

## 建议执行计划

### 本轮先只确认盘点（不改代码）

- 用户确认 P1–P9 的保留结论。
- 确认 D1/D2 是否列入后续内部去重；确认 D4/D5 是否列入文档收敛。
- 不改 Funnel、HTTP tunnel、pageAccess、远程面板；不删除兼容别名。

### 后续可选小步

1. **文档收敛**：修正 README 的 HTTP 隧道/WS 当前行为描述，补充当前部署入口链接；验收 `test/layout.test.js`；回退只回滚文档。
2. **内部去重**：抽取 worker token 校验和外部入口 URL 校验 helper；验收对应 `http`/`page-socket`/ingress 测试；回退单 commit。
3. **命名收敛（延后）**：若需要把 `/cluster/tailscale/*` 改为入口中立命名，先增加兼容 alias、调用方迁移和 deprecated 窗口，再删旧名。
4. **HA/异步存储**：不混入本次清理，单独设计。

### 不可逆项

无。本轮不删除任何路径；后续如果删除兼容路径，必须先确认兼容窗口、升级矩阵和回退方式。
