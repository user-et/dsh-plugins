# dsh-cluster 外部稳定入口部署（单 FE）

当前验证过的形态是单 FE 使用外部 HTTPS 入口，worker 通过同一个稳定入口出站连接，不再默认使用 Tailscale Funnel。

## 入口拓扑

```text
worker
  -> https://<control-host>/cluster/workers/*
  -> 外层反向代理 / 负载均衡
  -> 内层 Caddy
  -> 控制端 DSH /cluster/workers/*
```

浏览器页面仍然走控制端同源代理：

```text
浏览器 -> /cluster-page/<nodeId>/* -> 控制端 PageProxy
```

`pageOrigin`（例如 `https://<control-host>:8443`）仍然只用于浏览器页面隔离，不是 worker 稳定入口。

## 内层 Caddy 路由

需要在**执行登录鉴权的内层 Caddy** 中，在 `/auth*` 和通用 `authorize` 路由之前加入：

```caddy
@dsh_worker_paths path /cluster/workers /cluster/workers/* /cluster/leader/health

route @dsh_worker_paths {
    reverse_proxy 127.0.0.1:{$DSH_INTERNAL_PORT} {
        header_up Host {$DSH_UPSTREAM_HOST}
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
```

注意：

- 不要删除 `Authorization`：worker 请求使用节点 token，由 DSH 校验
- 只放行 worker 路径和 leader 健康检查；不要放行 `/cluster/commands` 等控制面接口
- `/auth*`、`/cluster-page*`、`/dsh-deployment.js` 继续走原来的 Caddy 鉴权
- 外层代理只负责路径转发，不需要再做一次鉴权绕过

完整参考配置见 [Caddyfile](Caddyfile)。

## 容器挂载

当前镜像内置的内层 Caddy 配置路径是 `/etc/caddy/Caddyfile`。在 docker-compose 中挂载修改后的配置：

```yaml
services:
  deepseek-harness:
    image: moelin/deepseek-harness:0.3.0-rc.2
    ports:
      - "127.0.0.1:56789:8080"
    volumes:
      - /home/dsh_data/data:/data
      - /home/dsh_data/workspace:/workspace
      - ./Caddyfile:/etc/caddy/Caddyfile:ro
```

重启容器：

```sh
docker compose up -d --force-recreate deepseek-harness
```

容器内 Caddy 配置了 `admin off`，不要依赖 `caddy reload`。

## 控制端配置

```yaml
cluster-scheduler:
  config:
    pageOrigin: "https://<control-host>:8443"
    ingress:
      mode: external
      publicUrl: "https://<control-host>"
```

worker 使用稳定入口：

```yaml
cluster-worker:
  config:
    pageTransport: websocket   # 回退：tunnel
```

worker join 文件中的 `schedulerUrl` 也必须是稳定 HTTPS 入口。

## 验证

```sh
curl -i https://<control-host>/cluster/leader/health
```

应返回：

```http
HTTP/1.1 200 OK
{"leader":true,"epoch":0}
```

无 token 访问：

```sh
curl -i https://<control-host>/cluster/workers/page-socket
```

应返回 DSH 的 400/401，而不是 Caddy 的 `/auth` 302。

同时确认：

- 内层 Caddy 日志没有 `/auth` 跳转到 worker 路径
- 控制端 ingress 为 `external`，schedulerUrl 为稳定 HTTPS
- worker `pageTransport` 为 `websocket` 或 `tunnel`
- Funnel sidecar 已停止，远端出站连接不再指向 `*.ts.net`
- 页面代理 `/cluster-page/<node>/` 仍能通过控制端登录访问

## 升级注意

这是对镜像内 Caddyfile 的增量挂载。升级 `deepseek-harness` 镜像时，应对比新镜像的 Caddyfile，只保留上面的 worker 路由增量，其他认证/安全修正继续使用上游版本。长期最好让基础镜像提供 `import` 钩子，避免整份 Caddyfile 被覆盖。

当前能力仍为单 FE：真实 3 FE leader 选举、共享 PostgreSQL、共享登录态和共享 artifact 尚未实现。0.15.1 起 WS 页面连接会透传本地 DSH 的 gzip 压缩页面资源，减少 worker→control 传输量。0.15.2 起 WS body 按 64 KiB 分块，并在页面响应中提供 `Server-Timing`（`page_wait`、`page_upstream`、`dsh`）用于定位首字节延迟。0.15.3 起对超长 `/plugins/??` 合并预加载做低优先级调度，优先发送 API 和小模块响应。0.15.5 恢复 advisory preload，并把 `/api`、`/rpc` 设为 critical 优先级；0.15.4 的 preload 删除已撤回。
