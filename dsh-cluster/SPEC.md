# DSH 分布式 Agent 集群插件实现规格 v0.1

## 1. 目标

实现“一个大脑、多个身体”的 DSH 插件体系：任意入口登录后看到同一套全局视图，提交指令后由调度器派给最合适的在线 worker 执行，会话归属和任务状态可追溯、可迁移、可重派。

**MVP 不做控制面共识/自动选主**，采用单调度器 + 持久化数据库。高可用作为第二阶段。

## 2. 架构与插件划分

四个 Cordis 插件，集群层只新增元数据和调度，执行复用 DSH 原生 Agent 循环与工具服务。

| 插件 | 职责 | 依赖 |
|---|---|---|
| `cluster-meta` | 元数据存储、快照、事件流、状态机 | 数据库（SQLite/Postgres） |
| `cluster-scheduler` | 能力过滤、负载评分、派发决策、租约管理、重派 | `cluster-meta` |
| `cluster-worker` | 注册、心跳、拉任务、本地执行、回写增量事件 | DSH 原生 Agent 循环、`cluster-meta` 客户端 |
| `cluster-panel` | 统一面板：调度视图、会话摘要、按需拉取原始会话 | `cluster-meta` 事件流 |

worker 只出站连接调度器，不开放公网端口。面板通过调度器读元数据，不直连 worker。

## 3. 元数据 Schema（最小集）

**nodes**：`node_id`、`capabilities`（模型/工具/硬件标签）、`load`（队列深度、CPU/内存水位）、`version`、`last_heartbeat`、`status`（online/offline/draining）。

**sessions**：`session_id`、`owner_node`、`lease_epoch`、`status`（pending/running/waiting_approval/completed/failed/unassigned）、`updated_at`。

**tasks**：`task_id`、`session_id`、`spec`、`status`（queued/dispatched/running/succeeded/failed/retrying）、`target_node`、`lease_epoch`、`attempt`、`created_at`、`finished_at`。

**leases**：`task_id`、`node_id`、`lease_epoch`、`expires_at`、`status`。

**dispatch_decisions**：`task_id`、`candidates`、`filtered_out`（原因）、`scores`、`chosen_node`、`reason`、`decided_at`。

**artifacts**：`artifact_id`、`task_id`、`uri`、`kind`、`size`、`checksum`。

**events**：`event_id`、`session_id`、`task_id`、`type`、`payload`、`created_at`，用于面板增量流和审计。

## 4. 协议（HTTP + SSE）

**worker → 调度器**
- `POST /workers/register`：`node_id`、`capabilities`、`version`、`token`
- `POST /workers/heartbeat`：`node_id`、`load`、`running_tasks`
- `POST /workers/claim`：拉取已派发任务，返回 `task_spec + lease_epoch`
- `POST /workers/events`：回写增量事件，带 `task_id + lease_epoch` 幂等去重
- `POST /workers/complete`：成功/失败、摘要、artifact 引用

**面板/客户端 → 调度器**
- `POST /commands`：提交指令，生成待调度任务
- `GET /snapshot`：节点、会话归属、任务队列、最近结果摘要
- `GET /events/stream`（SSE）：元数据事件流
- `GET /tasks/:id`、`GET /sessions/:id`：调度审计与会话摘要
- `GET /artifacts/:id`：按需拉取原始会话/产物，权限控制

## 5. 调度与租约规则

1. 指令入库生成 `task`，状态 `queued`。
2. 调度器过滤：节点在线、能力满足、未 draining、租约未超限。
3. 评分：负载 0.5 + 队列深度 0.3 + 亲和性 0.2（可配置）。
4. **先写共识/元数据，再派发**：记录 `dispatch_decisions`，任务置 `dispatched`，`lease_epoch` 递增，写 `leases`。
5. worker claim 后置 `running`，心跳续租；回写事件必须匹配当前 `lease_epoch`，旧 epoch 拒绝。
6. 租约过期：任务置 `retrying`，`attempt+1`，重新进队列；`session.owner_node` 置 `unassigned` 后重派。
7. 幂等：`task_id + lease_epoch` 去重；worker 完成回写重复提交不产生二次副作用。

## 6. 面板三层视图

- **默认调度视图**：节点列表（能力/负载/心跳/租约）、任务队列、调度决策记录（候选、过滤原因、评分、选中理由）、租约与重试历史、审批点。
- **会话摘要视图**：按任务/会话展开，显示 owner、状态机阶段、时间线摘要（模型结论、工具名、错误、artifact 引用）。
- **原始会话按需拉取**：完整日志/工具原始输出走 artifact 引用，不进入全局元数据流。

## 7. 故障语义

- **worker 离线**：心跳超时 → 不可调度；其租约到期后任务重派。长任务需 checkpoint 或可重入，产物及时持久化。
- **调度器重启**：从 DB 恢复队列、租约、决策记录；未完成任务按租约状态重派。
- **重复派发防护**：`lease_epoch` 单调递增，旧租约回写被拒；面板标记“待重派”。
- **控制面 HA（第二阶段）**：3 节点 Raft/etcd 选主，元数据走共识；偶尔在线的 worker 不作为 leader 候选。

## 8. MVP 技术选型与目录建议

- 元数据：SQLite（单机）或 Postgres（后续）。
- 调度器：单进程，带持久化队列和定时租约扫描。
- worker：轻客户端，出站 HTTPS + 注册 token；自动探测能力标签，允许手动覆盖。
- 面板：复用 DSH Web UI，SSE 订阅事件流；移动端可访问。
- 目录：`plugins/cluster-meta`、`cluster-scheduler`、`cluster-worker`、`cluster-panel`，共享 `cluster-protocol` 类型包。

## 9. 验收清单

- 新 worker 注册后 10 秒内出现在面板，能力标签可见。
- 提交指令后自动选节点，决策记录包含候选、过滤原因、评分。
- worker 执行中回写事件，面板 SSE 实时更新会话摘要。
- kill worker：心跳超时 → 租约过期 → 任务重派 → 新节点完成；旧 worker 恢复后旧 epoch 回写被拒。
- 重启调度器：队列和租约恢复，不重复派发已完成任务。
- 重复 complete 回写不产生重复 artifact/事件。
- 面板断线重连后从快照 + 增量事件恢复一致视图。
- 完整会话通过 artifact 按需拉取，全局元数据流不含逐 token 内容。

## 10. 给 DSH 的实现约束

- 先确认当前 DSH 插件 API 版本、Cordis 服务注册方式、原生 Agent 循环和工具服务的注入点。
- 集群层不侵入核心；`cluster-worker` 只做“接收远程任务 + 上报状态”的薄包装。
- 首期明确 **单调度器、无自动选主**；接口预留后续替换 Raft/etcd 的边界。
- 安全：worker 出站连接、注册 token、面板登录、artifact 拉取权限分离。
- 交付顺序：MVP 调度视图 → 租约/重派/幂等 → 会话摘要与 artifact → 移动端/审批点 → 控制面 HA。
