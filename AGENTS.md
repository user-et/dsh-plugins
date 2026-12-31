# 工作区规则（Agent）

> 本文件是给 AI coding agent 的工作区规则。文中提到的 `tdd-and-encode`、`dsh-doc` 是作者环境中可选的 agent workflow skills，不是本仓库的文件或插件运行时依赖；如果当前环境没有这些 skill，按同等流程执行即可：先写失败检查、最小实现、验证；DSH 插件结构与 API 以当前安装版本的文档和包源码为准。仓库的强制检查是 `scripts/` 和各插件测试。

- 插件开发约定见 [README.md](README.md)。
- `dsh-emotion-soul` 与 `dsh-rule-memory` 已在 README 标记为冻结历史插件；不纳入后续迁移、常规测试和文档维护，除非用户另行明确要求。
- 每个插件独占一个顶层目录。新建插件时，其目录内必须有独立的 `.gitignore`（从 `templates/plugin/.gitignore` 复制）。
- 插件目录结构以 `templates/plugin/ARCHITECTURE.md` 为本仓库模板；规划模块职责、依赖边界和代码放置时，以本仓库模板和公开接口约束为准。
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
| worker 入群后只显示侧栏 Worker 页，隐藏集群主面板；控制端启用 cluster-worker 时显示集群 + Worker 两个侧栏页，关闭 cluster-worker 时只显示集群页 | `dsh-cluster/test/client.test.js`、`dsh-cluster/test/worker-onboarding.test.js` |
| 任务按 targetNode/cwd 过滤节点并由 dispatch 二次校验；worker 上报 allowedRoots，兼容 Windows 路径 | `dsh-cluster/test/targeting.test.js` |
| cluster task 的 DSH session 执行/恢复后 attach 到 cwd 匹配的 DSH workspace（缺失时自动创建）；失败不阻塞任务 | `dsh-cluster/test/workspace-attach.test.js` |
| worker 上报全部 DSH workspace/顶层 session（含未分组）和有限历史；子智能体单独计数；面板按 worker 浏览；allowedRoots 外只读 | `dsh-cluster/test/worker-inventory.test.js`、`dsh-cluster/test/http.test.js`、`dsh-cluster/test/worker.test.js`、`dsh-cluster/test/client.test.js` |
| 继续本地 DSH session 用 `resumeDshSessionId`，找不到时不新建 session；session 已在 worker 进程内激活时复用现有 Agent，不重复 resume/不 dispose | `dsh-cluster/test/executor-resume.test.js`、`dsh-cluster/test/targeting.test.js` |
| worker 页面入口支持随插件下发的 tsnet Serve sidecar（仅 tailnet、非 Funnel），通过 inventory 上报登录 URL / 页面 URL；控制端只给新标签页链接 | `dsh-cluster/test/worker-page.test.js`、`dsh-cluster/test/tailscale-serve.test.js`、`dsh-cluster/test/http.test.js`、`dsh-cluster/test/client.test.js` |
| Worker 工作台小窗只使用控制端数据，不 iframe worker DSH；完整历史经 heartbeat 请求并保留在控制端 | `dsh-cluster/test/http.test.js`、`dsh-cluster/test/worker.test.js`、`dsh-cluster/test/client.test.js` |
| Worker DSH 页面代理只通过 worker 出站隧道，控制端登录后代理 HTTP/WebSocket，浏览器不需要 Tailscale；页面 token 捕获内置 `cluster-worker`，缺失时主动触发 DSH entry-url 机制补取；页面隧道按请求并发回传、同一请求保序，message POST 并发上限 8、超时重置连接；支持外部稳定入口（禁用 Funnel）和 `pageTransport: websocket` 的页面连接（二进制帧承载现有 JSON 帧、`id` 作 stream id，WS 模式透传本地 DSH gzip 页面资源、64 KiB 分块、Server-Timing 诊断，并对超长合并 plugin 预加载做低优先级排队，且 `/api`/`/rpc` 走 critical 优先级），保留 tunnel 回退，连接表使用内存接口实现；PageProxy 对无隧道的新请求最多等待 10 秒重连；消息体 gzip、1 MiB 分块；页面隧道 message 端点上限 32 MiB 并限制解压大小；已开始的响应在隧道失败时中止而不追加错误文本；artifact 上传使用独立超时；可通过 `pageOrigin` 把 worker 页面放到同域独立端口以隔离 localStorage | `dsh-cluster/test/page-proxy.test.js`、`dsh-cluster/test/http.test.js`、`dsh-cluster/test/page-token-fallback.test.js`、`dsh-cluster/test/worker-page-token.test.js`、`dsh-cluster/test/worker.test.js`、`dsh-cluster/test/client.test.js` |
| 主调度视图使用摘要快照，工作台按需拉完整 inventory；完整快照 API 默认值不变 | `dsh-cluster/test/http.test.js` |
| 默认 nodeId 持久化到 profile，显式 nodeId 优先；离线节点删除会撤销 token、隐藏并移除 inventory | `dsh-cluster/test/node-identity.test.js`、`dsh-cluster/test/meta.test.js`、`dsh-cluster/test/http.test.js` |
| DSH 子智能体会话不作为顶层 inventory/工作台会话，不能直接 resume；工作台显示隐藏数量 | `dsh-cluster/test/worker-inventory.test.js`、`dsh-cluster/test/executor-resume.test.js` |
| worker 显式 inject DSH 0.3 中直接读取的宿主服务，缺失时不静默降级 | `dsh-cluster/test/worker-services.test.js` |
| 审批规则只能来自内置只读模板、人工启用的精确参数候选或人工确认归纳的动作级规则；候选默认关闭，精确候选只匹配完全相同的工具参数；自动归纳要求至少 3 条同工具+action 活跃候选且启用率达到 80%（向上取整），归纳后候选归档不再匹配、动作级规则覆盖该 action 任意参数；Auto preset 会话完全退让；其他工具、其他动作和跨 agent 捕获必须回落人工；损坏状态 fail-closed | `dsh-approval-rules/test/rules.test.js`、`dsh-approval-rules/test/store.test.js`、`dsh-approval-rules/test/plugin.test.js` |
| 审批规则面板注册在 Plugins 的 bundle 配置页；管理 API（含候选启停与归纳）读取和写入需连接认证，写操作需同源 | `dsh-approval-rules/test/client.test.js`、`dsh-approval-rules/test/http.test.js` |
| 审批规则状态位于 `$DSH_HOME/storages/dsh-approval-rules/<profile>/state.json`；旧 `<profile>/approval-rules/state.json` 首次启动自动迁移并保留作备份；`storageDir` 显式配置优先 | `dsh-approval-rules/test/store.test.js`、`dsh-approval-rules/test/plugin.test.js` |
| 每个插件目录有自己的 `.gitignore` | `node scripts/check-workspace.mjs` |
| 每个活跃插件都有包内 `src/runtime` 组合入口，不使用顶层 `src/domain`、`src/infrastructure`、`src/host` 或 `src/shared`，且单独打包的 DSH 入口齐全；Emotion Soul 和 Rule Memory 是明确冻结例外 | `node scripts/check-workspace.test.mjs`、`node scripts/check-workspace.mjs`、`node scripts/check-packages.mjs` |
| Emotion Soul 和 Rule Memory 保持冻结并排除在活跃 runtime 布局要求外 | `node scripts/check-workspace.test.mjs` |
| 每个活跃插件都能只装自己：打包文件已入库且 manifest 入口齐全；冻结插件不参与常规包检查 | `node scripts/check-packages.test.mjs`、`node scripts/check-packages.mjs` |
| 插件实现留在包内，根目录只提供公开入口；模块按职责归层、测试按风险覆盖 | 各插件 `test/layout.test.js`、`node scripts/check-packages.mjs` |
| Approval Rules 的完整 Host 能力按 approval 归组，禁止顶层 domain / infrastructure / host / shared；Client 源码留在包内且 root 产物与源码一致 | `dsh-approval-rules/test/layout.test.js` |
| Client 按 app / feature / shared 的 UI 职责组织；`app/runtime.js`（或单模块 `app/index.js`）可复现构建成 root `client.js`，manifest 声明 Client 平台与依赖 | `scripts/check-workspace.test.mjs`、各插件 Client 布局/打包测试 |
| Agent Soul 架构导览覆盖包结构、DSH slots 和独立 Live2D overlay，并随包发布 | `dsh-agent-soul/test/architecture-doc.test.js`、`dsh-agent-soul/test/package.test.js` |
| Agent Soul 原生 AGENTS.md 编辑与治理规则批准迁移受版本保护；候选仅在写入成功后归档；旧 rules/constraints 迁移到 governanceRules 且 active/paused 降级 candidate；证据历史不按总数截断且重载保留；宿主 UI 写入 AGENTS.md 或项目 Skill 时显式携带目标根目录的沙箱写策略；证据不归档只显示提炼状态；审批后显示已写入 AGENTS.md，手动放弃才显示已归档；删除已写入规则先撤销 AGENTS.md 规则块再删除记录；新建规则使用右侧抽屉 | `dsh-agent-soul/test/host.test.js`、`dsh-agent-soul/test/memory.test.js`、`dsh-agent-soul/test/native-admin.test.js`、`dsh-agent-soul/test/client.test.js` |
| Agent Soul 自动捕获只累积 typed evidence、不创建或晋升治理规则；仅用户明确选择候选 ID 并确认长期化可晋升；手动与定时提炼共享有界来源上下文且只提案，不产生派生 evidence；标记逐条可撤销；午夜 schedule 幂等 | `dsh-agent-soul/test/extraction.test.js`、`dsh-agent-soul/test/memory.test.js` |
| Mind 治理规则统一为 governanceRules；概念、关系、证据是 Mind 一级资源，统一使用 `/agent-soul/mind/...`，不保留 rule/constraint 双轨或 active/paused 治理状态 | `dsh-agent-soul/test/host.test.js`、`dsh-agent-soul/test/mind-runtime.test.js`、`dsh-agent-soul/test/memory.test.js`、`dsh-agent-soul/test/client.test.js` |
| Agent Soul 概念/关系属于语义知识层而非 Memory；只作为不可信参考数据参与检索注入，不执行也不替代治理规则；提炼只提取可复用概念和稳定关系，界面状态显示已确认 | `dsh-agent-soul/test/client.test.js`、`dsh-agent-soul/test/extraction.test.js` |
| Mind 本体 schema 定义概念/关系类型并校验实例；知识页合并概念关系；本体当前是轻量规范，不做 OWL/RDF 推理 | `dsh-agent-soul/test/mind-runtime.test.js`、`dsh-agent-soul/test/client.test.js` |
| 本体新增类型只能以 candidate 提议并由人工确认；未确认类型不能参与实例校验或引用 | `dsh-agent-soul/test/extraction.test.js`、`dsh-agent-soul/test/mind-runtime.test.js`、`dsh-agent-soul/test/client.test.js` |
| 知识检索仅把已确认概念/关系按简单文本匹配写入有界 system prompt 段，标记为不可信参考数据，不检索 Memory | `dsh-agent-soul/test/retrieval.test.js`、`dsh-agent-soul/test/runtime-entry.test.js` |
| Cluster 的当前规格与架构文档位于 `dsh-cluster/docs/`，README 链接它们；原始 v0.1 规格归档保留作偏移基线 | `dsh-cluster/test/layout.test.js` |
| Worker 页本机配置通过 DSH config editor 保存 `cluster-worker` raw config，保留其他字段；根 `cluster-panel` 在 worker join 早退前注册配置路由；立即上报重新注册并 push inventory；Worker 页面 API 相对 DSH 挂载路径 | `dsh-cluster/test/worker-settings.test.js`、`dsh-cluster/test/worker-onboarding.test.js`、`dsh-cluster/test/panel-plugin.test.js`、`dsh-cluster/test/worker.test.js`、`dsh-cluster/test/client.test.js` |
