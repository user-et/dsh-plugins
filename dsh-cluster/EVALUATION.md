# 规格评估（v0.1）

结论：**方向合理，能在当前 DSH 0.2.2-rc.5 上落地**；但按原文直接开工会有几处实现分歧，尤其是“会话迁移”的语义、artifact 的上传路径、以及“任意 DSH 都能看到”的部署预期。建议先确认文末的 5 个问题。

## 已验证的 DSH 能力（本机 0.2.2-rc.5，Node 24.22.3）

- **原生 Agent**：`ctx.agents.create({ sessionId, agentOptions, meta, setup })` 返回 handle，可 `followup()`、`whenIdle()`、取消、订阅 Agent/Session 事件；`dsh-base` 已挂载 `dsh-agent-loop`。worker 可用它执行任务。
- **HTTP 与 SSE**：`ctx.webServer.register({ kind: 'exact' | 'prefix', path, handler })` 注册路由，handler 拥有完整响应生命周期，可保持 SSE。DSH 的 web server 本身不做认证，路由所有者自己校验。worker 出站到调度器的 route 可以做 token 鉴权。
- **面板**：`sidebar.panellist` + layout 的 root-scoped `main` 可以挂全局页面；`client.js` 用 `window.__ModuleLoader__.load` 注册，React 由宿主提供。适合做集群的全局面板。
- **对话鉴权**：`ctx.connection.admit({ headers })` / `requestRejection({ headers })` 可复用 DSH 的浏览器认证；面板路由用它，worker 路由不要用它（worker 不是浏览器）。
- **存储**：`node:sqlite` 在当前 Node 可用，可零额外依赖落 SQLite；需要自己处理 DB 路径、WAL、插件重载时的关闭与恢复。
- **审批**：`ctx.approval` 默认 fail-closed，并支持 per-session 的 `never` 策略。worker 无人值守时可以让需要审批的工具明确失败，而不是悬空等待。
- **打包**：一个 DSH bundle 包可以导出多个子路径 Cordis 插件；但 browser client 只挂到**裸包名那一行**，所以 panel 需要作为包名对应的根插件，其余三个走子路径。或者四个插件各自成为独立 bundle。

## 必须补充/修正的地方

1. **“会话可迁移”在 MVP 里的边界**
   `lease_epoch` 重派只能保证任务在新节点**重跑**。旧 worker 的 DSH session 日志、工作区文件和工具副作用不会自动迁移。除非做 session 日志导入/导出 + 工作区快照/共享存储，否则这不是“会话续跑”。建议 MVP 明确为 **at-least-once 任务重派**，任务需可重入或部署在共享工作区；真正的会话迁移留到第二阶段。
2. **artifact 缺少上传协议**
   只有 `GET /artifacts/:id` 而没有 worker→调度器的上传路径，就无法实现“完整会话按需拉取”。建议增加 `POST /workers/artifacts`：流式上传、带 `task_id + lease_epoch`、`kind`、`size`、`checksum`，按 `(task_id, epoch, kind, checksum)` 幂等；调度器存到自己的 `storageDir`，记录 `uri`。面板/浏览器走 `GET /artifacts/:id` 并做 DSH 鉴权。仍保持“面板不直连 worker”。会话摘要走 events；原始完整日志只在 complete 时上传 artifact，不进入事件流。
3. **task spec 没有定义**
   调度器要按能力过滤，就需要明确的 spec 字段和 capability 命名。最小建议：
   `{ prompt: string, cwd?: string, provider?: string, model?: string, tools?: string[], preset?: string, timeoutMs?: number }`。
   worker 需要配置允许的工作区根目录，拒绝越界 `cwd`。capabilities 建议统一为 `{ models, tools, tags, hardware }`，评分要有归一化公式和稳定的 tie-break。
4. **同一 session 的多任务语义**
   规格没有说明一个 session 能否同时跑多个 task。DSH 的 Agent/Session 同一时间只适合一个活动轮次。建议 MVP：**同一 session 同时只允许一个活动 task，其余排队**；`session.owner_node` 只作为亲和性参考。
5. **waiting_approval 与审批点**
   状态和面板里都出现了审批点，但 MVP 协议没有审批回传通道。建议 MVP 保留状态字段但不使用：worker 以 `never` 策略运行，需要审批的工具调用明确失败并写事件/错误。审批回传面板放第二阶段（与交付顺序一致）。
6. **鉴权边界**
   worker：注册 token（至少每节点 token 或共享 secret）保护所有 `/workers/*`；面板：复用 DSH 浏览器认证，限制同源和连接认证。若面板还要跑在**别的 DSH 实例**上，需要额外的 scheduler 只读 token + 服务端代理；这是额外的部署模式，建议 MVP 先不做。
7. **“任意 DSH 都能看到”不是自动全局**
   DSH 插件按 **profile** 安装。装到当前 profile 后，同一 profile 的任意会话、浏览器/移动端入口共享同一个面板；**其他独立 DSH 实例**必须各自安装 bundle，并把调度器 URL 指向同一台调度器。worker 只需跑 worker 插件（出站连接调度器），不需要公网端口；调度器必须对 worker 可达。当前 profile 已有公网入口，可作为调度器入口，worker 用 HTTPS 出站即可。
8. **安全模型要写清楚**
   能提交指令并在 worker 上运行 Agent 工具，本质上就是远程执行。DP 侧必须限制 workspace 根、审批策略、任务超时，并保护 token；MVP 不做 per-user ACL 时，只要登录到调度器所在 DSH 就等同集群管理员。要按用户隔离 artifact/任务，必须接入 DSH 的身份/权限层，这超出 MVP。

## 建议的实施切分

- **M0**：meta 数据层 + SQLite schema + 状态机 + 约束（epoch 单调、幂等、租约、事务）与单测。
- **M1**：scheduler HTTP 路由 + 过滤/评分/决策记录 + claim/heartbeat/events/complete + worker token；先把无 UI 的协议跑通。
- **M2**：worker 执行器（`ctx.agents.create`、心跳续租、摘要事件、artifact 上传、审批策略）+ 使用假/真 worker 的集成测试。
- **M3**：panel（sidebar 全局页 + snapshot/SSE 增量 + 断线恢复 + 任务/会话/决策/租约视图）。
- **M4**：两个 DSH 实例端到端（kill worker、重启 scheduler、重复 complete、旧 epoch 拒绝），再做移动端。

验收清单第 9 节每条都应有对应的 `node --test`（调度/租约/幂等/恢复/SSE 一致性），再加一条真实 DSH 实例的端到端验证；UI 需要在安装后的页面里人工验证。

## 待你确认（会决定实现方式）

1. 面板部署：只要求调度器所在 DSH 可见，还是别的 DSH 实例也要能看？（后者加 panel→scheduler token/代理）
2. “可迁移”：接受 MVP 只是任务重派/重跑（工作区需可重入或共享），不迁移 DSH session 和文件？还是要真正的 session 续跑（显著加大范围）？
3. 打包：一个 bundle 含 4 个 Cordis 插件行（推荐，安装一次、按节点在 Plugins 里开关角色），还是 4 个独立 bundle/目录？
4. 审批：MVP 按 fail-closed（需要审批即失败）可以吗？
5. 同一 session 的多任务：按串行（推荐）吗？
