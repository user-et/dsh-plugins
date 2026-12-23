# 工作区规则（Agent）

> 本文件是给 AI coding agent 的工作区规则。文中提到的 `tdd-and-encode`、`dsh-doc` 是作者环境中可选的 agent workflow skills，不是本仓库的文件或插件运行时依赖；如果当前环境没有这些 skill，按同等流程执行即可：先写失败检查、最小实现、验证；DSH 插件结构与 API 以当前安装版本的文档和包源码为准。仓库的强制检查是 `scripts/` 和各插件测试。

- 插件开发约定见 [README.md](README.md)。
- 每个插件独占一个顶层目录。新建插件时，其目录内必须有独立的 `.gitignore`（从 `templates/plugin/.gitignore` 复制）。
- 插件结构以 `templates/plugin/ARCHITECTURE.md` 为准：根目录只保留 DSH 公共入口、包元数据、README、许可证和必要资源；Host 实现统一归入 `src/host/`，并提供 `src/host/index.js` 或 `index.ts` 作为组合入口。纯业务逻辑按需放入 `src/domain/`，外部副作用按需放入 `src/infrastructure/`，Client 源码按构建方式放入 `src/client/`；不需要的层不创建空目录。插件之间独立安装和运行，不新增跨插件运行时共享包。DSH 要求的根入口不为目录整洁而改路径，若调整公开入口必须同步更新 manifest、exports、打包清单和测试。
- 提交前检查总 README 和本次影响插件的 README 是否需要更新；插件清单/定位、安装方式、目录结构、用户可见功能或限制、验证命令变化时必须同步更新。纯内部改动经审查确认无需更新时，不要求机械修改 README。
- 任何代码、配置或文档改动按“先失败检查 → 最小实现 → 验证”执行；如果当前环境提供 `tdd-and-encode` skill，先加载它。
- 涉及 DSH 插件的结构与 API 时，以当前安装版本为准；如果当前环境提供 `dsh-doc` skill，先加载它。
- 根 `.gitignore` 只是兜底，不能替代插件目录自己的 `.gitignore`。

## 规则 ↔ 强制它的检查

| 规则 | 强制检查 |
|---|---|
| 元数据、租约、重派与重启恢复状态机保持正确 | `dsh-cluster/test/meta.test.js`、`dsh-cluster/test/scheduler.test.js` |
| 同 session 串行，租约过期只重派可重入任务 | `dsh-cluster/test/meta.test.js`（same-session / lease expiry）、`dsh-cluster/test/scheduler.test.js`（lease expiry redispatches） |
| 旧 `lease_epoch` 的 events / complete / artifact 回写必须被拒绝 | `dsh-cluster/test/meta.test.js`（old epoch）、`dsh-cluster/test/worker.test.js`（stale lease） |
| worker/panel HTTP 鉴权与重复 complete 幂等 | `dsh-cluster/test/http.test.js` |
| 调度器 `/cluster` 路由只对 bearer token 客户端匿名（handler 校验 worker/panel token），浏览器请求仍走 DSH WebServer 会话鉴权并把 peer 交给 handler | `dsh-cluster/test/scheduler-route-auth.test.js` |
| SSE 断线后从 cursor / Last-Event-ID 恢复且不重放旧事件 | `dsh-cluster/test/http.test.js`（SSE test） |
| worker 自动注册、执行失败上报、心跳续租 | `dsh-cluster/test/worker.test.js` |
| 面板注册为全局 main + sidebar 条目，且中英文字典齐全 | `dsh-cluster/test/client.test.js` |
| worker 入群后只保留 Plugins 配置页，隐藏集群主面板和侧栏；控制端仍显示面板 | `dsh-cluster/test/client.test.js`、`dsh-cluster/test/worker-onboarding.test.js` |
| 任务按 targetNode/cwd 过滤节点并由 dispatch 二次校验；worker 上报 allowedRoots，兼容 Windows 路径 | `dsh-cluster/test/targeting.test.js` |
| cluster task 的 DSH session 执行/恢复后 attach 到 cwd 匹配的 DSH workspace（缺失时自动创建）；失败不阻塞任务 | `dsh-cluster/test/workspace-attach.test.js` |
| worker 上报全部 DSH workspace/顶层 session（含未分组）和有限历史；子智能体单独计数；面板按 worker 浏览；allowedRoots 外只读 | `dsh-cluster/test/worker-inventory.test.js`、`dsh-cluster/test/http.test.js`、`dsh-cluster/test/worker.test.js`、`dsh-cluster/test/client.test.js` |
| 继续本地 DSH session 用 `resumeDshSessionId`，找不到时不新建 session | `dsh-cluster/test/executor-resume.test.js`、`dsh-cluster/test/targeting.test.js` |
| worker 页面入口支持随插件下发的 tsnet Serve sidecar（仅 tailnet、非 Funnel），通过 inventory 上报登录 URL / 页面 URL；控制端只给新标签页链接 | `dsh-cluster/test/worker-page.test.js`、`dsh-cluster/test/tailscale-serve.test.js`、`dsh-cluster/test/http.test.js`、`dsh-cluster/test/client.test.js` |
| Worker 工作台小窗只使用控制端数据，不 iframe worker DSH；完整历史经 heartbeat 请求并保留在控制端 | `dsh-cluster/test/http.test.js`、`dsh-cluster/test/worker.test.js`、`dsh-cluster/test/client.test.js` |
| Worker DSH 页面代理只通过 worker 出站隧道，控制端登录后代理 HTTP/WebSocket，浏览器不需要 Tailscale | `dsh-cluster/test/page-proxy.test.js`、`dsh-cluster/test/http.test.js` |
| 主调度视图使用摘要快照，工作台按需拉完整 inventory；完整快照 API 默认值不变 | `dsh-cluster/test/http.test.js` |
| 默认 nodeId 持久化到 profile，显式 nodeId 优先；离线节点删除会撤销 token、隐藏并移除 inventory | `dsh-cluster/test/node-identity.test.js`、`dsh-cluster/test/meta.test.js`、`dsh-cluster/test/http.test.js` |
| DSH 子智能体会话不作为顶层 inventory/工作台会话，不能直接 resume；工作台显示隐藏数量 | `dsh-cluster/test/worker-inventory.test.js`、`dsh-cluster/test/executor-resume.test.js` |
| worker 显式 inject DSH 0.3 中直接读取的宿主服务，缺失时不静默降级 | `dsh-cluster/test/worker-services.test.js` |
| 审批规则只能来自内置只读模板、人工启用的精确参数候选或人工确认归纳的动作级规则；候选默认关闭，精确候选只匹配完全相同的工具参数；自动归纳要求至少 3 条同工具+action 活跃候选且全部已启用，归纳后候选归档不再匹配、动作级规则覆盖该 action 任意参数；Auto preset 会话完全退让；其他工具、其他动作和跨 agent 捕获必须回落人工；损坏状态 fail-closed | `dsh-approval-rules/test/rules.test.js`、`dsh-approval-rules/test/store.test.js`、`dsh-approval-rules/test/plugin.test.js` |
| 审批规则面板注册在 Plugins 的 bundle 配置页；管理 API（含候选启停与归纳）读取和写入需连接认证，写操作需同源 | `dsh-approval-rules/test/client.test.js`、`dsh-approval-rules/test/http.test.js` |
| 规则记忆自动捕获只创建候选；重复内容合并并累加次数；工具失败默认关闭；固化后不再检索/注入且不执行命令 | `dsh-rule-memory/test/store.test.js`、`dsh-rule-memory/test/plugin.test.js` |
| 规则记忆管理 API 读取和写入需连接认证，写操作需同源，状态流转与删除约束正确 | `dsh-rule-memory/test/http.test.js` |
| 规则记忆面板注册在 Plugins 的 bundle 配置页，中英文字典齐全 | `dsh-rule-memory/test/client.test.js` |
| 每个插件目录有自己的 `.gitignore` | `node scripts/check-workspace.mjs` |
| 每个 Host 插件都有包内 `src/host` 组合入口，且单独打包的 DSH 入口齐全 | `node scripts/check-workspace.mjs`、`node scripts/check-packages.mjs` |
| 每个插件都能只装自己：打包文件已入库且 manifest 入口齐全 | `node scripts/check-packages.mjs` |
| 插件实现留在包内，根目录只提供公开入口；模块按职责归层、测试按风险覆盖 | 各插件 `test/layout.test.js`、`node scripts/check-packages.mjs` |
| Agent Soul 架构导览覆盖包结构、DSH slots 和独立 Live2D overlay，并随包发布 | `dsh-agent-soul/test/architecture-doc.test.js`、`dsh-agent-soul/test/package.test.js` |
