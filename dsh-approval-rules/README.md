# dsh-approval-rules

DSH 插件的确定性审批规则层：按精确的工具名和动作自动放行少数低风险操作，并把反复出现、需要人工审批的 `plugin_manager` 写操作自动整理成带风险和用途说明的候选，由人决定是否启用。同类候选达到足够数量且已启用比例达到 80% 后，可以归纳成一条按 action 生效的规则。

本插件是 [DSH 插件工作区](../README.md) monorepo 的顶层插件，可单独安装。

## 架构

根 `index.js` 和 `client.js` 保留 DSH 公共入口。审批规则的 Host 组合、规则判定、状态持久化和 HTTP 管理接口都按能力归入 `src/runtime/approval/`；`src/runtime/index.js` 只负责组合并导出该能力。Client 源码位于 `src/client/app/index.js`，由 `scripts/build-client.mjs` 生成根 `client.js`。修改 Client 后运行 `pnpm build:client`，并把生成的入口一并纳入变更。

## 当前规则

内置只读规则模板：

- `plugin_manager.list_plugins`：默认启用
- `plugin_manager.list_bundles`：默认启用
- `plugin_manager.list_version_exemptions`：默认不启用，可在面板中显式添加

`install_bundle`、`remove_bundle`、`set_plugin`、`set_bundle`、`set_version_exemption` 等写操作不会自动放行，除非对应的**精确参数候选**被人在面板里显式启用，或由已启用比例达到 80% 的同类候选归纳成一条**动作级规则**（例如一条 `set_plugin` 规则会覆盖该 action 的任意参数）。归纳由人确认，完成后组内候选（含未启用项）归档并从高频列表中隐藏。

## 面板

在 **Plugins → Approval rules** 打开配置页，可以：

- 查看内置只读模板及其风险标签，添加未添加的模板、启停或移除已添加的规则
- 查看自动发现的 **高频审核请求**：用途说明、风险标签、参数摘要、出现次数、最近出现时间和开关
- 当同一工具+动作有至少 3 条活跃候选且启用率达到 80%（向上取整）时，在高频列表上方显示**推荐归纳**；确认后新增一条已归纳的动作级规则，并归档组内候选
- 在规则列表中查看并启停已归纳规则（带“已归纳”标记和风险标签）
- 查看已生效规则数（含已归纳规则）、累计自动放行次数和最近命中时间
- 查看每条规则的命中次数与占比条
- 查看最近 100 条自动放行记录（时间、规则或候选、调用、结果）

高风险候选在面板里启用前需要再次确认。所有修改立即生效；规则和候选均默认关闭自动放行，不能由 Agent 代为启用。数据由 3 秒轮询刷新，操作后立即更新。

## 高频审核请求怎么来

插件在每次审批请求进入 `approval/request` 时观察一次：

- 只观察 `plugin_manager` 的结构化写操作，且该 action 没有对应的内置只读模板
- 用工具名 + **精确参数**的稳定签名归并；同一签名重复出现只累加次数
- 自动生成一条 **disabled** 候选，记录参数、次数、首次/最近出现时间；不会自动启用，也不会给 Agent 提供添加规则的入口
- 面板按出现次数排序展示；人工启用后，只有后续调用的工具和参数与观察到的签名**完全相同**时才会自动放行；目标、开关或额外参数变了就重新交回人工
- 观察到的内置列表动作不进入候选；不会重复
- 同一 `plugin_manager` action 至少有 3 条活跃候选且**全部**已启用、且尚无该 action 的已归纳规则时，服务端计算出一条推荐归纳（证据包括候选数、总出现次数、自动放行次数）
- 人在面板确认归纳后：新增一条已启用、覆盖该 action 任意参数的动作级规则；组内活跃候选被归档（保留参数、统计和放行历史，但不再参与匹配）；动作级规则存在期间不再为该 action 观察新候选
- 归档候选不看开关，也不会因动作级规则停用而恢复匹配；当前第一版不提供撤销归纳或恢复归档的界面

风险标签由本插件维护，不是官方 Auto review 的分类：

| `plugin_manager` action | 风险 |
|---|---|
| `list_plugins`、`list_bundles`、`list_version_exemptions` | 低 |
| `set_plugin`、`set_bundle` | 中 |
| `install_bundle`、`remove_bundle`、`set_version_exemption` | 高 |

第一版自动发现仅覆盖 `plugin_manager`：它的参数小且结构化，适合做精确匹配。bash/文件提权等工具的参数可能敏感或体积很大，需要单独设计匹配、脱敏和展示规则。候选的参数摘要会保存在状态文件中（权限 0600），不保存其他工具的完整参数。

## 工作方式

1. 插件在 `tools/pre-execute` 阶段按 `agent + callId` 记录工具名和参数，不改变该阶段的结果。
2. 审批请求到达时，如果会话当前 permission preset 是官方的 **Auto**，本插件完全退让，直接调用 `next()`，既不放行也不记录候选；preset 服务缺失或读取失败时同样退让。Auto review 仍是该会话的唯一审批权威。
3. 否则，本插件对 `plugin_manager` 非内置模板的写请求先观察并生成/更新默认关闭的候选；如果该 action 已有已归纳规则，则跳过候选生成。
4. 匹配顺序：已启用的内置模板 → 已启用的已归纳动作级规则 → 已启用的精确参数候选；未命中调用 `next()`，仍是人工审批。
5. 归纳：同一工具+action 至少有 3 条活跃候选、启用率达到 80%（向上取整）且尚无该 action 的已归纳规则时，服务端展示推荐；人在面板确认后，在一次状态提交中写入已启用的动作级规则并归档组内候选（含未启用项）。
6. 命中时返回 `allowed-once`，每次只批准一次；命中统计和最近记录写入 `$DSH_HOME/storages/dsh-approval-rules/<profile>/state.json`。审批服务仍会写入 `approval/asked`、`approval/decided` 审计事件。会话策略为 `never` 时，DSH 会在进入本插件前直接拒绝。

状态文件位于 DSH storages 下、按插件名和 profile 分层：`$DSH_HOME/storages/dsh-approval-rules/<profile>/state.json`。首次启动时，如果新位置还没有状态文件而旧 `<profile>/approval-rules/state.json` 存在，会先校验旧状态再迁移到新位置，**旧文件保留作备份**；如果显式设置了 `storageDir`，该配置优先且不自动迁移。规则配置、已归纳规则、候选（含归档标记）和计数原子写入；文件缺失时会写入默认规则（两条列表规则启用），损坏或校验失败的状态文件会 **fail-closed**（不再自动放行，也不会被候选观察悄悄覆盖），并在面板显示错误，可从面板添加规则或启停候选修复。没有 profileContext 时退化为内存模式。

状态接口会返回实际的 `statePath` 和旧路径 `legacyStatePath`；加载错误信息也会带出实际文件路径，方便在插件异常时直接定位。（旧 DSH 缺少 `profileContext.home` / `name` 时继续使用旧路径。）

## 管理与 API

浏览器面板通过同源 API 读取和修改状态，API 要求 DSH 连接认证；写操作还会校验浏览器 `Origin` 与请求 `Host` 一致。

- `GET /approval-rules/state`
- `POST /approval-rules/rules`，body：`{ "template": "<template-id>" }`
- `POST /approval-rules/rules/<template-id>/enabled`，body：`{ "enabled": true | false }`
- `DELETE /approval-rules/rules/<template-id>`
- `POST /approval-rules/candidates/<candidate-id>/enabled`，body：`{ "enabled": true | false }`
- `POST /approval-rules/promotions`，body：`{ "tool": "plugin_manager", "action": "<action>" }`
- `POST /approval-rules/promoted/<rule-id>/enabled`，body：`{ "enabled": true | false }`

没有给 Agent 提供添加规则、启用候选或归纳候选的工具；这些操作只能由人和受认证的面板完成。

## 边界

- 只改变这一次审批的结果，不修改会话的 sandbox、approval 设置或权限 preset。
- 授权一次生效，不提供持久授权。
- 规则按 profile 生效；使用 Auto preset 的会话例外，本插件会完全退让。
- 当前不支持任意工具或任意参数 JSON 的规则构建器；新增工具种类需要先定义精确匹配器、风险/用途文案和测试。自动归纳目前只针对 `plugin_manager` 的结构化 action，动作级规则会覆盖该 action 的任意参数，因此必须由人确认。
- 归纳门槛为每个工具+action 至少 3 条活跃候选且启用率达到 80%（向上取整）；未达门槛时不会推荐归纳。确认归纳后，组内未启用的候选也会被动作级规则覆盖并归档。
- 已归纳规则当前只支持启停，不支持在面板删除；归档候选会保留统计和放行历史，但不会参与匹配，也不会在动作级规则停用后恢复。
- 高风险精确参数候选和动作级归纳都在面板里要求二次确认；API 本身只做连接认证和同源校验。
- 状态里累计命中次数仍包含已归档候选的历史放行；待处理候选列表只显示活跃项。
- 同一个 profile 的 `$DSH_HOME/storages/dsh-approval-rules/<profile>/state.json` 不要由多个 DSH 进程同时写入；写入使用临时文件替换，但没有跨进程锁。
- 统计只记录规则或候选自动放行；被委托给人工的请求不计入自动放行次数，但 `plugin_manager` 写请求的出现次数会计入候选。

## 安装

在 DSH 的 **Plugins → Add plugin** 选择本目录，或执行：

```sh
# 本地目录
dsh plugin --profile web add /absolute/path/to/dsh_plugins/dsh-approval-rules

# 从 monorepo 的 Git 仓库安装单个插件
dsh plugin --profile web add \
  "github:<owner>/<repo>#<完整 commit>&path:/dsh-approval-rules"
```

安装后无需配置；禁用或卸载插件即恢复由人工审批。

## 开发

```sh
node --test --test-concurrency=1 test/*.test.js
```
