# dsh-cluster

DSH 分布式 Agent 集群插件：**一个调度器（FE）+ 多个 worker（BE）**。调度器负责元数据、租约和调度决策；worker 只发起出站 HTTP 连接，用 DSH 原生 Agent 循环执行任务；侧边栏面板提供全局视图。

> 实现规格：[SPEC](docs/SPEC.md) · 架构：[ARCHITECTURE](docs/ARCHITECTURE.md) · 可视化导览（单文件、可离线打开）：[docs/guide.html](docs/guide.html)

## 最快路径

控制端：

1. 安装插件，在侧边栏打开 **集群 → Tailscale 连接**。
2. 点击“启用 Tailscale 入口”，打开登录页完成 Tailscale 登录；随后在 Tailscale 管理后台启用 HTTPS 和 Funnel 权限（见 [Funnel 授权排障](#funnel-授权排障)），再回到面板刷新。
3. 状态显示“Tailscale 入口已就绪”后，点“生成 worker 邀请”复制 join 码。

worker：

1. 安装插件（Funnel 模式下不需要安装 Tailscale）。
2. 打开侧栏 **Worker** 页（“作为 worker 加入集群”），粘贴 join 码，确认后保存。
3. 按提示重启 worker 的 DSH；控制端节点列表出现该节点后即可派任务。

## 组成

一个 bundle 内有四个角色行；页面代理所需的 DSH launch token 由 `cluster-worker` 内部自动捕获，不再单独占一个组件行：

| id | 子路径 | 职责 |
|---|---|---|
| `cluster-meta` | `dsh-cluster/meta` | SQLite 元数据、状态机、快照、事件流、artifact 内容存储、节点级 token。 |
| `cluster-scheduler` | `dsh-cluster/scheduler` | 注册/心跳/claim、调度评分与决策、租约与重派、`/cluster` HTTP/SSE、Tailscale 入口。 |
| `cluster-worker` | `dsh-cluster/worker` | 注册节点、拉任务、用 `ctx.agents` 执行、回写事件与 artifact、本地入群 API。 |
| `cluster-panel` | `dsh-cluster`（根） | 浏览器客户端入口；启用 `schedulerUrl` + `panelToken` 时作为 remote panel host。 |

控制 DSH（FE）保留 `meta + scheduler + panel`；worker 角色只需要 `cluster-worker`。同一台机器可以同时是 FE 和 BE。**worker 不开放入站端口**；所有 worker 请求都是出站到调度器。

源码按运行边界组织：根目录的 `index.js`、`meta.js`、`scheduler.js`、`worker.js`、`client.js` 和 `page-token.js` 仍是 DSH 公开入口；运行时实现位于 `src/runtime/`，按 `common`、`meta`、`scheduler`、`worker`、`panel` 能力归类。Client 源码入口位于 `src/client/app/runtime.js`；当前主要 React UI、样式和字典都集中在这个 runtime 中，`src/client/features/` 目前只提供任务/worker 的 feature 组合元数据，`src/client/shared/` 提供标识常量；`scripts/build-client.mjs` 将源码工厂包回根 `client.js`，使其继续是可直接由 DSH ModuleLoader 执行的发布 artifact。模块化拆分是后续结构工作，不改变当前浏览器行为。修改 Client 源码后应运行 `pnpm run build:client`，测试脚本会自动执行同一构建步骤。

> **UI 入口注意**：本插件的浏览器客户端只由包根行 `cluster-panel` 加载。侧栏有两个页面：**集群**（控制端面板）和 **Worker**（入群/查看/配置/移除 worker）。worker 加入后只显示 Worker 页；控制端启用 `cluster-worker` 时显示集群和 Worker 页，关闭 `cluster-worker`（纯控制端）时只显示集群页。集群主面板只应在控制端展示。如果严格只启用 `cluster-worker` 一行，则连这两个页面也不会加载；此时可用 `/cluster-join` 命令（见下）或手动 join 配置连接。想用侧栏 Worker 页，请保留 `cluster-panel` 作为 UI shell，并只停用 `cluster-meta` / `cluster-scheduler`。

### Worker 页面独立 origin

worker DSH 页面和主控制端共用浏览器 origin 时会共享 localStorage，Caddy 的 frame policy 也会拦住 iframe。推荐把页面代理放到**同域名不同端口**，由同一个 Caddy 认证入口暴露：

1. 在控制端的 `cluster-scheduler.config.pageOrigin` 配置独立 origin，例如 `https://dsh.agentloom.cn:8443`，然后重启控制端。
2. 让该端口只代理 `/cluster-page*`；不要在这里放开控制端其他 API。Caddy 示例：

```caddy
:8443 {
    route /auth* {
        authenticate with dsh_portal
    }
    route /dsh-deployment.js {
        authorize with dsh_policy
        header {
            Content-Type "application/javascript; charset=utf-8"
            Cache-Control "no-store"
        }
        respond "globalThis.__DSH_AUTHENTICATED_SETTINGS__ = true;" 200
    }
    route /cluster-page* {
        authorize with dsh_policy
        reverse_proxy 127.0.0.1:{$DSH_INTERNAL_PORT} {
            header_up Host {$AUTH_PUBLIC_AUTHORITY}
            header_up Origin "https://{$AUTH_PUBLIC_AUTHORITY}"
            header_up -Authorization
            header_up -Remote-User
            header_up -X-Auth-User
            header_up -X-Authenticated-User
            header_up -X-Email
            header_up -X-Forwarded-User
            header_up -X-Roles
            header_up -X-Remote-User
            header_up -X-User
            header_up -X-Webauth-User
        }
    }
    route {
        respond "Not Found" 404
    }
}
```

说明：

- 该端口必须同样经过 TLS；如果 Caddy 后面还有 TLS 入口，需要把 8443 也暴露/转发过去。
- 必须把上游 `Host` 设为控制端 authority（上面的 `AUTH_PUBLIC_AUTHORITY`），这样控制端 DSH 的 host-only 登录 cookie 才能匹配。还必须在同一个 `reverse_proxy` 里把 `Origin` 也改成控制端 origin：`header_up Origin "https://{$AUTH_PUBLIC_AUTHORITY}"`。页面 origin 是 8443 时，DSH 的 Host/Origin 校验会让带 `Origin` 的 JS/CSS 请求返回 403，表现为 HTML 200 但页面空白。
- 独立端口共享 Caddy 的 host-only `DSH_ACCESS_TOKEN` cookie，所以已登录控制端的浏览器可直接使用；但 localStorage 会按端口隔离。
- 如果要跨 origin 内嵌 iframe，这个 worker 端口不要像主站那样加 `X-Frame-Options: DENY` / `frame-ancestors 'none'`；只暴露 `/cluster-page*` 即可。PageProxy 当前把 worker 响应的 CSP `frame-ancestors` 改写为 `'self'`；跨 origin 时，worker 的登录页/remote connection 等带 CSP 的页面仍可能拒绝内嵌，使用新标签页/弹出小窗。
- 任意 worker 的页面都在同一个 `pageOrigin` 下用 `/cluster-page/<node>/` 路径访问。

独立 origin 需要一次 Caddy/入口端口配置；`pageOrigin` 未设置时仍保持原来的控制端同源路径行为。

## 安装

需要 Node 24；兼容范围为 DSH `0.2.2-rc.5` 至 `<0.4.0-0` / Node `24.22.3`。当前针对上游 `0.3.0-rc.4` 做过启动、`/cluster` 路由、worker 注册和 client module manifest 的 smoke；完整单测在 `0.2.2-rc.5` 上运行。上游公开版本中没有 `0.3.4`。本地安装：

```sh
dsh plugin --profile web add /workspace/dsh_plugins/dsh-cluster
```

从本 monorepo 的 Git 仓库安装时使用完整 commit 和子目录：

```sh
dsh plugin --profile web add \
  "github:<owner>/<repo>#<完整 commit>&path:/dsh-cluster"
```

也可以在 DSH 的 **Plugins → Add plugin** 中选择目录或粘贴同一 spec。安装后可在 Plugins 里按节点开关四个角色行；页面 token 会自动捕获，不需要单独的开关。

> **0.15.5 版本提示**：撤回 0.15.4 的 worker 页面 preload 删除。DSH 的 application combo 是 client module system 的实际 initial URL，不是可删除的无用预加载；删除只会推迟它们的请求。恢复 advisory preload，并新增 `/api`、`/rpc` 请求的 critical 优先级，优先于普通插件模块帧，降低接口 TTFB。HTTP 隧道回退不经过此队列。

> **0.15.3 版本提示**：WebSocket 页面发送增加高/低优先级队列：PageProxy 将 API、普通资源和单个 plugin 模块标记为 high，把超长 `/plugins/??` 合并预加载（超过 8 个模块或 URL 超过 512 字符）标记为 low；worker 以单帧回压方式优先发送 high 帧，并保持同一请求内帧顺序，降低小请求的 `page_upstream` 排队。

> **0.15.2 版本提示**：WebSocket 页面传输的 body 分块从 1 MiB 降为 64 KiB，降低大 bundle 帧对小请求的排队影响；页面响应新增 `Server-Timing` 诊断字段：`page_wait`（等待 page tunnel）、`page_upstream`（worker→control 响应）、`dsh`（worker 本地 DSH 响应）。这些字段只用于性能诊断，不改变页面内容。

> **0.15.1 版本提示**：WebSocket 页面连接现在会对本地 DSH 请求 `Accept-Encoding: gzip`，把压缩后的响应体和 `Content-Encoding` 原样经页面连接转给控制端，再由 PageProxy 交给浏览器；不再把解压后的页面资源经 worker→control 传输。HTTP 隧道回退仍使用身份编码 + message gzip。需要控制端和 worker 都升级；控制端 PageProxy 保留 `Content-Encoding`。

> **0.15.0 版本提示（单 FE 稳定入口与 WebSocket 页面连接）**：新增外部稳定入口模式（`ingress.mode: external` + `publicUrl`，或兼容的 `tailscale.mode: external` + `externalUrl`），不启动 Tailscale Funnel，worker 的 join/调度地址改为稳定 HTTPS 入口。新增 `POST/WS` 页面连接 `/cluster/workers/page-socket`：worker 配置 `pageTransport: websocket` 后，页面代理通过出站 WebSocket（二进制帧，沿用现有 `id` 作为 stream id）回传 HTTP/WS 帧；默认 `pageTransport: tunnel` 仍使用原 HTTP 页面隧道，可随时回退。控制端 PageProxy 已改用 `MemoryConnectionRegistry` 接口，连接与 `leaderEpoch` 目前固定为单 leader（epoch 0）；新增 `/cluster/leader/health`。**尚未实现** PostgreSQL 元数据存储、真实 3 FE 选主/fencing、共享登录态和共享 artifact。
> 当前单 FE 部署已验证：外部稳定入口 + Caddy worker 路由 + `pageTransport: websocket`，Funnel 已停止；部署步骤见 [docs/deploy/README.md](docs/deploy/README.md)。

> **0.14.5 版本提示**：worker 页面隧道对 `/workers/page-tunnel/message` 的并发 POST 加了上限（默认 8），控制端 PageProxy 在隧道断开时会等待最多 10 秒让 worker 重连，而不是立即向浏览器返回 503。DSH 页面加载大量插件模块时会同时产生几十条 `http-request`，无上限并发可能压垮 Funnel/控制端消息通道；重连等待也能吸收短暂的隧道抖动。需要控制端和 worker 都升级到 0.14.5。

> **0.14.4 版本提示**：控制端 `/cluster/workers/page-tunnel/message` 的 JSON/解压上限从 2 MiB 提高到 32 MiB。DSH 远端页面通过 `api/remote.mux` WebSocket 发送较大的启动/会话消息时，旧上限会返回 413，worker 随后重置整条页面隧道，页面正在加载的插件 bundle 就会集中出现 503 和 `Failed to load plugins`。该修复只需升级控制端（worker 0.14.3 兼容）。

> **0.14.3 版本提示**：worker 页面隧道的大帧消息现在会 gzip 压缩后再 POST 到控制端，控制端 `readJsonBody` 自动解压；单帧资源块从 256 KiB 提高到 1 MiB。远端 worker 经 Funnel 加载 6 MB 级插件 bundle 时，传输体积约降到原来的 1/3，页面不再因为几十个 256 KiB chunk 长时间停在 `Loading plugins`。需要控制端和 worker 都升级到 0.14.3。

> **0.14.2 版本提示**：控制端 PageProxy 在页面隧道中断时不再把 `worker DSH page tunnel disconnected` 错误文本追加到已经开始的 JS/CSS 响应，而是中止该响应。此前隧道在资源下载中途断开时，错误文本会拼进 JS，导致类似 `Uncaught SyntaxError: Unexpected identifier 'DSH'`，并可能被浏览器缓存为损坏脚本。单个页面隧道消息的超时也从 30 秒放宽到 90 秒，降低慢 Funnel 链路上误断开的概率。升级后建议对 worker 页面强制刷新/清一次缓存。

> **0.14.1 版本提示**：修复远端 worker DSH 页面首次加载时页面隧道消息串行发送造成的卡顿/空白：`WorkerPageTunnel` 现在按请求并发回传、同一请求内保持帧顺序，每块 256 KiB，单条消息 30 秒超时并重置隧道；页面登录 token 请求不再排在大资源后面。session-log artifact 上传使用独立 120 秒超时，避免慢链路下任务在结果已产出后被误标失败。worker 需要升级到 0.14.1；控制端建议同步到同一版本。

> **0.14.0 版本提示**：Worker 页新增“本机 Worker 配置”和“立即上报”。配置保存走 DSH config editor，自动重新加载 `cluster-worker`；立即上报会重新注册 worker 并刷新 inventory。Worker 页面和集群客户端的 API 请求改为相对 DSH 页面挂载点解析，因此通过 `/cluster-page/<node>/` 打开 worker 页面时也会命中 worker 自己的接口。控制端和 worker 都升级到 0.14.0 后可获得完整行为。

> **0.13.0 版本提示**：新增控制端浮动的“Worker 工作台”小窗和完整会话历史；工作台小窗本身只使用控制端数据、不使用 iframe，也不要求浏览器或 worker 加入同一个 tailnet。完整历史需要控制端和 worker 都升到 0.13.0；小窗本身对 0.11+ 的 inventory 兼容。完整 worker DSH 页面由另一条 `/cluster-page` 页面代理路径提供。

> **Worker DSH 页面小窗（控制端代理）**：worker 注册后会额外建立一条出站页面隧道，控制端通过 `/cluster-page/<node>/` 代理 worker 的 DSH 页面，并在节点表的“DSH 页面”按钮中用一个浮动 iframe 打开。浏览器只访问控制端，不安装 Tailscale；`pageAccess` 可以保持 `off`。这个功能需要控制端和 worker 都更新，并新增 `ws` 依赖。

> **DSH 0.3 服务注入**：DSH 0.3 起，插件上下文只暴露显式 inject 的服务。0.13.0 的 `cluster-worker` 因此 inject 了 `agents`、`webServer`、`sessionQuery`、`workspaceRegistry`、`agentPresets`、`agentDefaultModel`、`sessionPersistence`、`tools`；0.3 的 worker 必须运行在提供这些服务的 DSH Web profile 中。缺少这些服务时 worker 不会激活（不是静默降级）。

> **0.12.1 版本提示**：worker 主机没有 Tailscale 时使用 `pageAccess.mode: sidecar`；它使用随插件下发的 userspace tsnet sidecar，不再依赖宿主 Tailscale。当前内置 Linux x64 / Windows x64 二进制；其他平台会报 sidecar 缺失。首次启动 sidecar 需要在控制端“工作区”页点“登录 worker Tailscale”。0.12.1 的 sidecar 页面入口只通过 worker 自己的 Tailscale Serve 提供；0.13 起另有控制端 `/cluster-page` 页面代理，两条路径并存。

> **0.12.0 版本提示**：worker 页面入口（`pageAccess`）需要 worker 升到 0.12.0；控制端也需要 0.12.0 才会显示“打开 worker DSH”链接。0.12.0 的第一版使用 worker 主机的 Tailscale Serve 或手工配置 URL，不随插件下发新的 Serve sidecar。

> **0.11.0 版本提示**：worker 工作区/会话上报和“继续本地 DSH 会话”需要控制端和 worker 都升级到 0.11.0。旧 worker 仍可执行任务，但不会上报它的 DSH 工作区；控制面板的“工作区”页只有新版 worker 才会出现数据。

> **0.9.0 版本提示**：`targetNode`、工作区和分页需要控制端 scheduler 与 worker 都升级到 0.9.0，并重启/重载 DSH 让后端模块生效。只刷新浏览器会让新客户端与旧 scheduler 混用，典型报错是 `unknown task spec field: targetNode`。旧 worker 仍可被自动调度或指定为 target 执行，但不会上报 `allowedRoots`，工作区下拉会显示为空/只能用默认工作区；需要工作区选择时请同步升级 worker。

## 控制端配置

### 默认：容器内 Tailscale Funnel sidecar

`cluster-scheduler.config.tailscale.mode` 默认是 `funnel`。插件复用 dsh-mobile 的 `dsh-mobile-funnel-*` 可选 sidecar（userspace tsnet，无需 TUN 或 `NET_ADMIN`），因此不要求在宿主机安装 Tailscale。

- 启用状态保存在集群 SQLite 的 `settings` 表（schema v5）。
- 首次启用后，面板会出现 Tailscale 登录/授权链接；完成登录并授权 Funnel 后 sidecar 才会报告就绪。
- 设备出现在 Tailscale 里、能登录，**不等于** Funnel 已可用。HTTPS 和 Funnel ACL 的配置步骤、后台入口和错误码含义见下面的 [Funnel 授权排障](#funnel-授权排障)。
- Funnel 暴露为 `https://<hostname>.<tailnet>.ts.net`，只把 **worker 路由**转给本机 `worker-only` handler；panel 路由不经过 Funnel。
- sidecar 状态与 Tailscale 登录信息保存在 `<profile>/cluster/funnel`。
- 需要当前平台对应的 `dsh-mobile-funnel-*` 可选依赖；缺失时面板会显示组件缺失。

```yaml
- id: cluster-scheduler
  config:
    tailscale:
      mode: funnel       # 默认；可省略
      # enabled: true    # 可选；省略时由面板开关控制；写了则锁定
      # funnel:
      #   hostname: dsh-cluster-control
      #   command: /path/to/dsh-mobile-funnel-linux-x64
      #   stateDir: /path/to/funnel-state
    # 可选：控制端页面代理的独立 origin（建议同域名不同端口）
    # pageOrigin: "https://dsh.agentloom.cn:8443"
```

Funnel 是公网可达的 HTTPS 入口，安全和可用性取决于 token 管理以及 Tailscale Funnel 本身；公共入口限流/更细 ACL 尚未实现。登录成功但尚未启用 Funnel/HTTPS 时，sidecar 会退出并在面板保留 Tailscale 授权链接；修复授权后点“刷新”即可重启 sidecar。若仍失败，检查 Tailscale 管理后台中该设备（hostname 默认 `dsh-cluster-<profile hash>`）的 HTTPS/Funnel 授权。

### Funnel 授权排障

Funnel 要同时满足三件事：sidecar 已登录、tailnet 已启用 HTTPS Certificates、tailnet policy 里有 `funnel` 的 `nodeAttrs`。**只把设备加到 Tailscale 不够**；设备登录成功也不等于 HTTPS/Funnel 已启用。

1. **先分清“登录”和“授权”**
   - 面板上的“打开 Tailscale 授权页”可能实际是 `https://tailscale.com/s/https` 或 `https://tailscale.com/s/no-funnel` 这样的**文档快捷链接**；点进去看到文档不代表设备没连上。
   - sidecar 到达 `ready` 时能看到 `dsh-cluster-<hash>.<tailnet>.ts.net`，说明 tsnet 设备已经登录；接下来要做的是在 Tailscale 管理后台授权这个 tailnet/节点。
   - 常用后台页面：
     - DNS/HTTPS：<https://console.tailscale.com/admin/dns>
     - 设备：<https://console.tailscale.com/admin/machines>
     - Access controls：<https://console.tailscale.com/admin/acls>

2. **确认 tailnet 和设备**
   - 管理后台左上角选中的 tailnet 必须和面板状态里的 `*.ts.net` 域名一致（例如 `tail5a222e.ts.net`）。
   - 在 Machines 里搜索 sidecar 的主机名（默认 `dsh-cluster-<profile hash>`）；搜不到通常表示当前登录的是另一个 Tailscale 账号/tailnet。
   - 不要把设备重复加一遍；查到设备后只需继续启用 tailnet 级功能。

3. **启用 HTTPS Certificates**
   - 打开 DNS 页面，确认 **MagicDNS** 已启用。
   - 滚到页面底部（在 Search Domains / MagicDNS 下面）找到 **HTTPS Certificates**。
   - 如果按钮是 **Enable HTTPS...**，点击并确认公开证书日志提示；成功后按钮会变成 **Disable HTTPS...**。
   - 如果这里显示已启用但面板仍报 `funnel_https_required`，先确认 tailnet 是否选对，再等几十秒点刷新。

4. **添加 Funnel 权限**
   - 新版 Tailscale 后台的 Access controls 侧栏可能只有 Policies / Tests / Definitions / JSON editor，**Funnel 不一定在侧栏里**。
   - 有的后台版本在 **Settings → General → Funnel → Manage**；找不到时，打开 Access controls 的 **JSON editor**，在 policy 顶层合并以下字段（已有 `nodeAttrs` 就追加对象，不要删已有 `acls`）：

     ```json
     "nodeAttrs": [
       {
         "target": ["autogroup:member"],
         "attr": ["funnel"]
       }
     ]
     ```

   - 默认允许 tailnet 成员使用 Funnel；需要更严格权限时改 `target`。修改 ACL 需要 Owner / Admin / Network admin 权限。
   - 保存后回到 DSH 面板点“刷新”，sidecar 会重启。

5. **看错误码**
   - `funnel_https_required`：HTTPS Certificates 还没在该 tailnet 生效，或者后台选中的 tailnet 不对；先处理上面的第 2、3 步，不要先去改 Funnel ACL。
   - `funnel_permission_required`：HTTPS 已通过，但 `nodeAttrs` 里的 `funnel` 权限还没生效；处理第 4 步。
   - `sidecar-exited`：sidecar 已退出，查看卡片保留的 `reason` 和授权链接；sidecar 在报告配置错误后以 code 1 退出是正常的，不代表设备未登录。
   - 状态变为 `listening` 后，再从面板生成 worker 邀请。

官方文档：
- <https://tailscale.com/docs/how-to/set-up-https-certificates>
- <https://tailscale.com/docs/features/tailscale-funnel>

### 可选：宿主机 Tailscale 直连

设置 `mode: host` 后回到宿主 CLI 模式：要求 DSH 所在环境能调用 `tailscale status --json`，并能绑定本机 Tailscale IPv4；默认监听 `3082`。host 模式下控制端和 worker 都需要 Tailscale 客户端并加入同一 tailnet，不使用 Funnel。

```yaml
- id: cluster-scheduler
  config:
    tailscale:
      mode: host
      port: 3082
      # enabled: true
      # command: "tailscale"
```

### worker 配置（手动路径）

```yaml
# worker 节点：只保留 cluster-worker
- id: cluster-meta
  disabled: true
- id: cluster-scheduler
  disabled: true
- id: cluster-panel
  disabled: true
- id: cluster-worker
  config:
    join: "dshcluster1...."  # 从控制面板“生成 worker 邀请”复制
    nodeId: "worker-a"        # 可选；不写时首次生成并持久化到 <profile>/cluster/node-id
    allowedRoots: ["/srv/cluster-tasks"]
    # 可选：工作区/会话上报周期，默认 30000ms
    inventoryIntervalMs: 30000
    # 可选：把 worker 的完整 DSH 页面暴露到 tailnet；默认 off
    pageAccess:
      mode: sidecar      # off | sidecar | host-serve | url
      # hostname: "dsh-worker-my-name"
      # stateDir: "<profile>/cluster/serve"
      # url: "https://worker.tailnet.ts.net/"
      # command: "/path/to/custom-sidecar"   # sidecar 二进制覆盖；host-serve 下默认 tailscale
```

`pageAccess.mode`：

- `off`（默认）：不提供 worker 页面入口。
- `sidecar`：worker 主机不需要 Tailscale。插件启动随包下发的 userspace tsnet Serve sidecar，把本机 DSH Web origin 暴露到 tailnet；sidecar 首次需要在控制端“工作区”页点“登录 worker Tailscale”。登录后 inventory 会带 `page_url`，控制端出现“打开 worker DSH”按钮。sidecar 状态保存在 worker profile 的 `cluster/serve`。当前内置 Linux x64 / Windows x64 二进制。tailnet 仍需启用 HTTPS Certificates；否则 sidecar 会报 `serve_certificate_failed`。
- `host-serve`：要求 worker 主机已安装并登录 Tailscale；worker 用宿主 CLI 执行前台 `tailscale serve <DSH web origin>`，把页面入口上报为 `https://<Self.DNSName>`。插件停止时会回收前台进程。页面只对 tailnet 私有；DSH 本身仍需登录。
- `url`：不上报自动入口，直接使用配置的 `url`（例如你已手工配置的 Tailscale Serve、反向代理或 dsh-mobile 网关）。

Worker 入群向导：

1. 在 worker 的 DSH 打开侧栏 **Worker** 页（需要根行 `cluster-panel` 已启用以加载客户端）。
2. 粘贴控制端生成的 join 码；如果本机当前正在运行本地控制面，按提示勾选确认，然后保存。
3. 重启 worker 的 DSH。插件会写入 `<profile>/cluster/worker-join`（0600）；重启后本机的 `cluster-meta`、`cluster-scheduler`、`cluster-panel` host 会检测到该标记并跳过，`cluster-worker` 使用 join 文件连接。此后 worker 的 DSH 不再显示集群主面板，只显示 Worker 页供查看或撤销；请到控制端查看集群。
4. 控制端节点列表出现该 worker 后即可派任务。Worker 页上的“移除 worker 配置”可撤销；重启后恢复本机角色。

Worker 页下方的“本机 Worker 配置”可以直接修改常用设置：`allowedRoots`、`maxTasks`、`approvalPolicy`、`agentPreset`、`provider`/`model`。保存通过 DSH config editor 写入本机 profile，并自动重新加载 `cluster-worker`，不再需要手工改 `cordis.patch.yml` 或手动重启整个 DSH。配置属于当前页面所在的 DSH 实例；远端 worker 要在它自己的 Worker 页修改。旁边的“立即上报”会触发一次 worker 重新注册和 inventory 上报（`POST /cluster-connect/report`），用于让控制端马上看到新的能力或工作区；如果已有一轮上报正在进行，会返回“已有上报在进行中”而不是报错。

> **为什么入群需要重启 DSH**：DSH 本身支持插件行热重载（`hmr`/`pluginManager`），单独关闭或重新加载一个组件可以热生效。但 join 不是只建立一条网络连接，而是节点角色切换：要停掉本机的 `cluster-meta`（SQLite）、`cluster-scheduler`（本地 HTTP/SSE/Tailscale/页面代理），再让 `cluster-worker` 用新的 join 目标重连，同时保留 `cluster-panel` 客户端；这些行共享注入关系，且 `worker-join` 是启动时读取的标记。当前入群向导没有编排多行热切换，所以要求完整重启来避免半切换状态；worker-only 节点的“仅重连 worker 服务”可以作为单独功能实现，但不能解决控制端转 worker 的角色切换。

### 只有 `cluster-worker` 时（无面板）

当前 DSH 的浏览器客户端按包根行加载；只启用 `cluster-worker` 时没有集群面板，也没有入群向导页。两种连接方式：

- **命令（推荐）**：在 DSH 聊天输入框中使用

  ```text
  /cluster-join <join 码>
  ```

  保存后按提示重启；`/cluster-leave` 移除配置。命令设置 `recordInput: false`，不会把 join 码写进 session log；join 码也不会回显。节点正在运行本地 `cluster-meta` 时命令会拒绝，避免误把控制端转成 worker；先停用 `cluster-meta`/`cluster-scheduler`，或使用 Web 入群页。
- **手动配置**：使用上面的 `cluster-worker.config.join`，或把 join 码写入 `<profile>/cluster/worker-join`（0600）后重启。

命令来自 DSH 的 `commands` 服务；如果当前 profile 没有启用该服务，使用手动配置。`cluster-leave` 同样只在重启后生效。

手动配置时也可以直接禁用 meta/scheduler/panel、只保留 `cluster-worker`；此时没有集群 UI，用上面的 `/cluster-join` 或直接写配置即可。worker 入群后不显示集群主面板；remote panel 是给独立 DSH profile 的可选入口，不适用于已加入的 worker（join 标记会跳过 panel host）。

一个本地第二节点 profile 示例：在上述 worker 配置中写 `schedulerUrl: "http://127.0.0.1:3080"`、共享 `token`、`nodeId: "worker-2"`、`allowedRoots`、`provider`/`model`、`capabilities.tags`，然后用以下命令启动：

```sh
dsh --profile worker2 --host 127.0.0.1 --port 3081 --no-open
```

### 节点 token 与撤销

- 面板生成的 join 码使用**节点级 enrollment token**，不使用共享 worker token。
- 首次注册时，enrollment token 绑定到该节点的 `node_id`；之后所有 worker 请求都要求 token 绑定与请求的 `node_id` 一致。
- Funnel 的 worker-only handler 拒绝共享 worker token。
- 在面板节点列表点击“撤销 token”会调用 `POST /cluster/nodes/:id/revoke`，撤销该节点所有节点级 token 并置为 offline；之后需要重新生成邀请。
- 本地 worker、显式手工配置和旧配置仍可用共享 worker token（可在 `cluster-meta.config.workerToken` 覆盖）。panel 使用独立 `panelToken`，两者不能相同。
- 目前未做 token 自动过期/清理；建议控制好 join 码的传播范围。

### remote panel（可选，独立 profile）

另一个未加入 worker 模式的 DSH profile 只作为面板入口时：

```yaml
- id: cluster-panel
  config:
    schedulerUrl: "https://your-control-dsh.example"
    panelToken: "copy-of-control-panel-token"
```

`/cluster` 代理使用本机 DSH 浏览器登录后再带 `panelToken` 请求控制端，并阻止 `/cluster/workers/*`。控制 DSH 上不要同时配置 `cluster-panel.schedulerUrl`，否则代理路由会与本地调度器的 `/cluster` 冲突。

## 使用

打开侧边栏的**集群**：

- **调度视图**：节点状态/能力/负载/心跳/租约；节点可“排空/恢复在线”或“撤销 token”；任务队列、排队原因、调度决策、活跃租约与重试历史。
- **会话摘要**：会话 → 任务/时间线摘要；任务详情支持取消、重试和追加指令（同一 logical session 排队，优先回到原节点）。
- **审批点**：需要 approval 的工具调用进入 `waiting_approval`，在面板批准/拒绝；取消、完成或租约过期时自动关闭审批。
- **原始会话按需拉取**：每次任务捕获的根 DSH session 事件保存为 `session-log` artifact；子 agent 子会话日志暂不合并。
- **新建任务**：顶部折叠式 composer 只创建**新会话**。可以自动选择 worker，也可以指定 worker + 该 worker 上报的 `allowedRoots` 工作区；provider/model 放在高级选项里。POST `/cluster/commands` 创建任务并立即尝试派发。
- **指定 worker 与自动模式**：自动模式由调度器按能力/负载/亲和度选择，租约过期仍可按现有规则重派；指定了 worker 的任务带 `targetNode`，后续同会话追加会继续带这个 target，worker 离线时任务等待。
- **继续已有会话**：在“会话摘要”里展开对应 session 追加指令；不要回到“新建任务”表单里找已有会话。
- **工作区与会话（0.11.0）**：新增“工作区”页，按 worker 显示该 worker 上报的全部 DSH workspace 和 session（含未分组会话），可查看最近历史，并可点“刷新历史”按需向 worker 拉取该会话的最新有限历史；可以从某个工作区直接预填新任务，或从某个本地 DSH 会话继续派发任务。
- **外部稳定入口与 WebSocket 页面连接（0.15.0，单 FE 已验证）**：
  - 控制端配置 `ingress: { mode: external, publicUrl: https://... }` 后不启动 Tailscale Funnel；L7 网关必须把 `/cluster/*`、`/cluster/workers/page-socket`、`/cluster-page/*` 路由到当前 leader。
  - worker 使用 `schedulerUrl` 指向该稳定入口；配置 `pageTransport: websocket` 后建立出站 WebSocket 页面连接。当前使用 WS 二进制帧承载现有帧 JSON，`id` 即 stream id；HTTP body 仍沿用 base64 编码，尚未改为直接二进制 body。0.15.1 起 WS 页面连接会请求并转发 gzip 压缩后的页面资源，降低 worker→control 传输量；0.15.2 起页面 body 按 64 KiB 分块，并在响应头提供 `Server-Timing`；0.15.3 起对大型合并 plugin bundle 做低优先级调度，优先发送 API 和小模块响应；0.15.5 起 `/api`、`/rpc` 走 critical 队列，preload 保留。
  - 默认/回退 `pageTransport: tunnel` 仍使用现有 HTTP 页面隧道；`/cluster/workers/page-socket` 需要稳定入口支持 WebSocket Upgrade，不走 Funnel。
  - 控制端连接注册表使用内存接口实现；`leaderEpoch` 固定 0，`/cluster/leader/health` 恒为 leader。真实多 FE 选主、PostgreSQL 元数据、共享登录态和 artifact 尚未实现。
  - 完整部署示例、内层 Caddy 路由和 compose 挂载见 [docs/deploy/README.md](docs/deploy/README.md)。

  ```yaml
  cluster-scheduler:
    config:
      ingress:
        mode: external
        publicUrl: https://dsh-cluster.example.com
  cluster-worker:
    config:
      schedulerUrl: https://dsh-cluster.example.com
      pageTransport: websocket   # 回退用 tunnel
  ```

  L7 入口必须把 `/cluster/*`、`/cluster/workers/page-socket`、`/cluster-page/*` 以及控制端页面路由到当前 leader，并对 `/cluster/leader/health` 做 leader-aware 健康检查。控制端保持单 FE 时，先只放一个 FE 后端即可。

- **Worker 页面入口（0.12.0 第一版）**：worker 配置 `pageAccess: { mode: host-serve }`（或 `mode: url` + 手工 URL）后，控制端“工作区”页会出现“打开 worker DSH”链接，在新标签页打开该 worker 的完整 DSH 页面。浏览器必须能访问 worker 的 Tailscale tailnet；tailnet 外不可达。这不是嵌入面板的 iframe，也不是随插件下发的 Serve sidecar。
- **Worker 页面隧道负载（0.14.3）**：远端页面通过页面隧道回传资源时，每条 HTTP/WS 请求独立排队，同一请求内严格保序，但不同请求不再互相阻塞；worker 到控制端的消息每 90 秒超时会重建隧道，资源按 1 MiB 分块，并对大于 1 KiB 的消息体做 gzip（控制端自动解压），减少 Funnel 传输量。已开始的响应在隧道失败时中止，不追加错误文本。session-log artifact 上传使用独立 120 秒超时。
- **Worker DSH 页面小窗（控制端代理）**：节点表新增“DSH 页面”按钮，工作区页标题旁也有入口。worker 在注册后通过出站 `/cluster/workers/page-tunnel` 建立页面隧道；控制端注册需要登录的 `/cluster-page/<node>/` 代理路由，把 worker DSH 的 HTTP 和 `/api/remote.mux` WebSocket 转发到浏览器。iframe 使用 worker 自己的 DSH launch token 自动登录一次，之后使用 worker 自己的 DSH cookie；浏览器不需要安装 Tailscale，也不需要任何 worker 入站端口。完整页面里的所有导航、会话和插件交互都在控制端浮动窗口中工作。默认使用控制端同源 iframe，因此 worker DSH 与 dsh-cluster 共用控制端 origin 的浏览器存储；可以把 `cluster-scheduler.config.pageOrigin` 配成同域名不同端口来隔离 localStorage（见上文“Worker 页面独立 origin”）。代理会移除 worker 响应里的 `X-Frame-Options`，并把 CSP 的 `frame-ancestors` 改为 `'self'`，避免 DSH 登录页的 `frame-ancestors 'none'` 把 iframe 拦掉；如果控制端外层反向代理（例如 dsh.agentloom.cn 前的 Caddy）额外加了 `X-Frame-Options: DENY` 或 `frame-ancestors 'none'`，iframe 仍会被它拦截；要么为该代理的 `/cluster-page*` 路由去掉这两个 header（改成 `frame-ancestors 'self'`），要么使用页面窗口右上的“新标签页打开”/“弹出小窗”。Worker 页还提供“重新获取页面登录 token”按钮（`POST /cluster-connect/page-token`），用于手动重试当前节点的 token 捕获；它不替代自动获取。点击“新标签页打开”或“弹出小窗”后，控制端内的临时页面窗口会自动关闭，避免它留在会话页上；页面窗口打开期间每 2 秒刷新一次摘要快照以尽快取得新 token。
- **Worker 页本机配置与立即上报**：Worker 页可直接编辑 `allowedRoots`、`maxTasks`、`approvalPolicy`、`agentPreset`、`provider`/`model`；保存走 DSH config editor 并自动重载 `cluster-worker`，无需手改 profile 文件。`POST /cluster-connect/report` 会重新注册 worker 并立即上报 inventory。
- **Worker 工作台小窗（0.13.0）**：节点表每行新增“工作台”按钮，点击后在控制端右下角打开一个浮动小窗；小窗注册在 DSH 的 `shell.overlay`，切换 DSH 主页面后仍然保留。小窗按 worker 选择 DSH session，显示最近历史、live/persisted 状态；可手动刷新、加载完整历史（最多 1000 条消息），并默认每 10 秒自动刷新当前会话。工具输出和注入的系统/技能上下文默认折叠为一行摘要，点击“展开”查看全文；普通短消息默认展开，长消息折叠，避免一次渲染大量原文。“继续此会话”折叠在底部。浏览器只连控制端，不加载 worker DSH 页面、不依赖 tailnet；小窗是控制端渲染的数据视图，不是 iframe。DSH 子智能体是独立的 `origin: subagent` session，不会被当作顶层“未分组”会话列出；控制端只显示隐藏数量，工作台不能直接继续子会话。
- **纯控制端**：控制端可以关闭 `cluster-worker`，只保留 `cluster-panel`、`cluster-meta`、`cluster-scheduler`。远端 worker 仍可注册、接任务和提供 DSH 页面代理；本机不再是 worker，侧栏 Worker 页会隐藏，旧的本地节点可在节点表删除。关闭 worker 后仍可从 Plugins 重新启用本地 worker。
- **分页**：任务队列、调度决策、会话摘要、活跃租约均支持每页 10 条。

worker 会自动上报默认模型、可见工具（`ctx.tools.definitions()`）、硬件和实际的 `allowedRoots`（`capabilities.roots`）。`config.capabilities` 可覆盖 `models/tools/tags/hardware`；`roots` 始终反映真实的 `allowedRoots`，避免调度器和执行器认识不一致。任务执行时 worker 挂载 DSH agent preset（默认 preset，可用 `config.agentPreset` 指定），因此可用 preset 内的 bash/fs 等工具；这些工具不在根 `ctx.tools.definitions()` 自动列表里，若要用 `required.tools` 严格筛选，请在 `capabilities.tools` 中显式列出。

## API

API 前缀为 `/cluster`（挂在 DSH web server 上）：

- worker：`POST /cluster/workers/register|heartbeat|inventory|history|claim|events|complete|artifacts`、`GET /cluster/workers/page-tunnel`、`POST /cluster/workers/page-tunnel/message`（页面代理流和回传）、`POST /cluster/workers/approvals`、`POST /cluster/workers/approvals/poll`（`inventory` 每 30 秒上报一次工作区/会话快照；heartbeat 响应会携带按需 history 请求）
- 主调度视图默认请求 `/cluster/snapshot?inventory=summary`：节点表只拿页面代理摘要，不传输会话历史；切到工作台页签才请求完整 inventory。`GET /cluster/snapshot` 不带参数仍是完整快照，API 功能不变。
- 面板：`DELETE /cluster/nodes/:id`（只能删除离线、无活跃租约/待处理任务的节点；撤销节点 token 并从控制台隐藏）、`GET /cluster-page/<node>/*`（控制端登录后代理 worker DSH 页面；`/api/remote.mux` 的 upgrade 也代理）、`POST /cluster/commands`（任务 spec 支持 `targetNode`、`cwd`、`resumeDshSessionId`；`cwd` 必须是某个 worker 的 `allowedRoots` 内路径）、`POST /cluster/history`（`full: true` 请求完整历史，最多 1000 条；默认请求有限历史）、`GET /cluster/snapshot`、`GET /cluster/events/stream`（SSE，支持 `after` 与 `Last-Event-ID`）、`GET /cluster/tasks/:id`、`GET /cluster/sessions/:id`、`GET /cluster/artifacts/:id`、`POST /cluster/nodes/:id/status`、`POST /cluster/nodes/:id/revoke`、`POST /cluster/tasks/:id/cancel|retry`、`POST /cluster/approvals/:id/decision`、`GET /cluster/tailscale/status`、`POST /cluster/tailscale/refresh`、`POST /cluster/tailscale/invite`、`POST /cluster/tailscale/config`
- worker 本机入群与操作（DSH 浏览器认证，不走 worker/panel token）：`GET /cluster-connect/state`、`POST /cluster-connect/join`、`POST /cluster-connect/leave`、`POST /cluster-connect/page-token`、`POST /cluster-connect/report`；Worker 配置使用 `GET/POST /cluster-worker-config`（`cluster-panel` host 注册，DSH 浏览器认证）

`cluster-panel` 的 `/cluster` 面板路由使用本机 DSH 登录认证；`cluster-scheduler` 的 worker 路由使用 worker token。remote panel 代理不会转发 worker 端点。

## 语义与限制

- 单调度器 + SQLite（WAL），无控制面选主；高可用留到后续。
- 调度评分默认 `0.5*load + 0.3*queue + 0.2*affinity`（越低越好），可在 scheduler 的 `weights` 中覆盖；同分按 `node_id` 排序。
- **租约过期重派 = 任务重跑**，不是 DSH session 或工作区迁移；被重派的任务需要可重入，或使用共享工作区。旧 epoch 的 events/complete/artifact 回写返回 409。
- 同一 session 同时只允许一个活动 task；后续 task 排队，不同 session 可并行。DSH 原生子 agent 在 worker 内并行，不占集群任务槽。
- artifact 上传与 complete 幂等；完整会话日志默认上限 16 MiB（`maxArtifactBytes`）。
- 审批默认 `ask`；`approvalPolicy: "never"` 回到 fail-closed。审批只对活跃集群任务会话生效。
- worker 上报 `capabilities.roots`；调度器按 `cwd` 过滤工作区不匹配的节点，`meta.dispatchTask` 再校验一次；未指定 `cwd` 时 worker 使用自己的 `allowedRoots[0]`。支持 POSIX 和 Windows 绝对路径，跨平台节点不会互相匹配错工作区。
- 新建任务只创建新 cluster session；已有 session 的继续入口在会话摘要。带 `targetNode` 的会话固定目标 worker/工作区，自动模式仍保留租约过期重派。
- 同一 logical session 在 worker 上使用 `cluster-<cluster session id>` 作为 DSH session id；同一 worker 的后续 task 可续写；跨节点不迁移 DSH session。
- **节点身份与删除**：worker 未显式配置 `nodeId` 时，首次启动会生成 `node-<hostname>-<profile>` 并写入 `<profile>/cluster/node-id`（0600），之后即使宿主机名变化也复用同一个节点名；显式 `cluster-worker.config.nodeId` 优先且不写该文件。控制台对离线、无活跃租约且无待处理任务的节点提供“删除节点”：撤销节点 token、隐藏节点并移除 inventory；节点以新 token 重新注册时会重新显示。`DELETE /cluster/nodes/:id` 是控制端鉴权接口。
- **面板快照按需加载**：主调度视图不再拉取每个 worker 的完整 session/history inventory，只保留节点的 page-proxy 摘要；工作台页签、小窗在需要完整列表时才请求完整 inventory。当前数据实测快照体积约 153KB → 29KB（约 4.8 倍），完整快照仍可按需获取。
- **监控边界（0.13.0 更新）**：控制面板显示 worker 上报的 DSH workspace 和顶层 session 元数据（含未分组会话），以及有限的最近历史；可在工作台小窗按需加载完整历史（最多 1000 条消息）并自动刷新。DSH 子智能体是独立 session，控制端只上报 `subagent_total`，不把它们当顶层会话显示，也不能直接继续。完整 worker DSH 页面由控制端 `/cluster-page` 页面代理提供（需要控制端和 worker 都支持页面代理）；工作台小窗本身只有按需历史/会话摘要，完整实时 UI 状态和操作系统控制仍不在控制端；worker 本机独立 session 不会进入 cluster 状态机（不能直接归档、移动或恢复成 cluster session）。
- **工作区上报（0.11.0）**：worker 每 30 秒通过业务出站连接上报：全部 DSH workspace；最多 200 个顶层 session 元数据；最近 60 个顶层 session 的历史（每个最多 12 条用户/助手/工具消息，文本截断到 800 字符）；子智能体会话单独计入 `subagent_total`。控制端把快照放在内存中，不写入 SQLite；控制端重启后最多等一个上报周期恢复。上报范围可截断，界面会提示；所有 workspace 仍会先上报。
- **按需刷新历史**：面板的“刷新历史”调用 `POST /cluster/history`，控制端把请求排到该节点下一次 heartbeat 的响应中；worker 处理后再通过出站 `POST /cluster/workers/history` 回写。该流程不要求 worker 开放入站端口，也不是实时推送；控制端 5 秒轮询快照后显示新历史。
- **继续 worker 本地 DSH 会话（0.11.0）**：从“工作区”页选择会话后，可以发起一个新 cluster task，并带 `resumeDshSessionId`；worker 会 resume 那个本地 DSH session，而不是创建新的 DSH session。该 cluster session 的后续追加也会继续带这个 DSH session id。会话找不到时任务失败，不会新建同名 session。如果该 DSH session 已经在 worker 的 DSH 进程内打开/激活，执行器会复用现有 Agent 而不是再次 `resume`（DSH 的写入句柄是单写者，否则会报 `already owned by an active write handle`）；只有没有活动 Agent 时才从持久化恢复。
- **继续会话的并发语义**：同一 cluster session 仍然串行；但两个不同 cluster session 指向同一个 worker 本地 DSH session 时，暂时没有额外的跨 cluster-session 串行保护。不要把同一本地会话同时交给多个集群任务。
- **allowedRoots 仍是执行边界**：workspace/session 即使能上报历史，只要 cwd 不在 worker 的 `allowedRoots` 内，控制端会禁用“新建任务”和“继续此会话”。这和 DSH workspace 的注册路径是两回事；要让某个 DSH workspace 可在集群里执行，worker 的 `allowedRoots` 必须覆盖它。

- **DSH 工作区归属与自动归组**：worker 执行或恢复 cluster task 后，会把 `cluster-<session>` 的 DSH session attach 到 cwd 完全一致的 DSH workspace；如果该 cwd 还没有 workspace，worker 会先用 `workspaceRegistry.create(cwd)` 在 cwd 自动注册一个（标题默认取目录名），再 attach。这样未显式选择 workspace 的默认任务也会归到自己的 workspace，而不是落到“未分组”；创建或 attach 失败只记录警告，不阻塞任务。DSH 仍只接受 cwd 与 workspace 路径完全相等的 session，子目录任务会归到子目录自己的 workspace；要让多个任务落在同一个已有 workspace，把 worker 的 `allowedRoots` 和任务 cwd 调成该 workspace 的路径。
- Funnel 入口默认使用公开的 `*.ts.net`；host 模式需要两端都加入 tailnet。Funnel 的 worker-only 入口不接受共享 worker token。
- **Worker 页面入口（0.12.1）**：`pageAccess.mode: sidecar` 使用随插件下发的 userspace tsnet Serve sidecar（Linux x64 / Windows x64 内置），不需要 worker 主机安装 Tailscale；sidecar 首次输出登录 URL，控制端“工作区”页显示“登录 worker Tailscale”，登录后显示“打开 worker DSH”。`mode: host-serve` 仍复用 worker 主机 Tailscale CLI；`mode: url` 上报手工配置的页面 URL。页面链接在新标签页打开，浏览器必须在 worker 加入的 tailnet 内。`pageAccess` 路径本身不经过控制端代理；控制端另提供 `/cluster-page` 页面代理（见上文“Worker DSH 页面小窗”）。
- **Worker 页面权限边界**：Tailscale Serve 只限制网络到 tailnet；打开后仍是 worker 的完整 DSH 页面，页面本身的登录/权限由 DSH 决定。不要把 Tailscale Serve 配成 Funnel。tailnet 内其他设备也可能访问这个页面，建议用 Tailscale ACL 限制；`pageAccess` 这条路径本身不经过控制端代理或内嵌，控制端页面代理是独立配置的另一条路径。
- **小窗的数据来源**：0.13.0 的工作台小窗完全复用 worker 通过出站连接上报的 inventory/history；它不建立 iframe，不请求 worker 的 Web 页面，也不使用 DSH 的 worker 浏览器 cookie。浏览器只需要能打开控制端。完整历史通过 `POST /cluster/history` 的 `full: true` 请求，经 heartbeat 交给 worker，worker 回写最多 1000 条；自动刷新间隔 10 秒，可在小窗关闭。需要完整 DSH 页面时使用独立的“DSH 页面”窗口，它走 `/cluster-page` 隧道。
- 后续可选：支持更多平台的 Serve sidecar 二进制（当前只内置 Linux x64 / Windows x64）、工作台小窗的实时事件流（当前 10 秒刷新）、Funnel 公共入口限流/ACL、enrollment token 过期/清理。
- 不实现 Doris 的 tablet/副本/MPP 拆片；执行单位是完整 Agent 任务。

## 开发

```sh
node --test --test-concurrency=1 test/*.test.js
```

测试覆盖页面代理的出站隧道、HTTP/WebSocket 转发、worker 页面 token 登录和 iframe 路由鉴权、节点身份持久化、离线节点删除与 token 撤销、SQLite 状态机与重开恢复、schema v1→v5 迁移、租约/重派、旧 epoch、事件与 artifact 幂等、HTTP worker 流程、SSE 恢复、审批转发、panel token/remote panel、host Tailscale、Funnel sidecar、worker-only handler、节点级 token 绑定/撤销、join/worker 配置解析、worker 入群文件、无面板 `/cluster-join` / `/cluster-leave` 命令、worker 角色 UI 分流（隐藏集群主面板、只显示侧栏 Worker 页）、targetNode/工作区过滤（含 Windows 路径）、cluster session 的 DSH workspace attach（缺失 cwd 时自动创建）、worker 工作区/会话上报、按需/完整 history 请求、本地 DSH session 继续任务、worker 页面入口上报、自包含 Serve sidecar 协议、控制端浮动工作台数据、面板 client 注册、DSH 0.3 worker 服务注入声明和子智能体会话隔离。

测试还覆盖 Worker 配置 API、`configEditor` 保存、立即上报按钮和 worker 页面相对挂载路径。当前实现规格见 [docs/SPEC.md](docs/SPEC.md)，模块/运行流程见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)，可视化导览见 [docs/guide.html](docs/guide.html)，历史决策见 [DECISIONS.md](DECISIONS.md) 和 [EVALUATION.md](EVALUATION.md)。原始 v0.1 规格归档在 [docs/history/SPEC-v0.1.md](docs/history/SPEC-v0.1.md)。

## License

MIT。`native/serve-host` 的 Serve sidecar 源码从 dsh-mobile 的 `native/funnel-host` 改编，遵循 Apache-2.0；许可证和 NOTICE 随源码一起分发。
