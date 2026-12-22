# dsh-cluster Serve sidecar

This is a tailnet-only Serve variant of the dsh-mobile Funnel host
(Apache-2.0, https://github.com/saya-ch/dsh-mobile). It joins Tailscale through
`tsnet` in userspace, reads `{"type":"serve","target":"http://127.0.0.1:..."}` from
stdin, and proxies that loopback target through `tsnet.Server.ListenTLS` on the
tailnet. It does not configure public Funnel.

The plugin ships built Linux x64 and Windows x64 binaries under `../../bin/`.
To rebuild from this directory:

```sh
GOOS=linux GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -buildvcs=false \
  -ldflags="-s -w -buildid=" -o ../../bin/dsh-cluster-serve-linux-x64 .

GOOS=windows GOARCH=amd64 CGO_ENABLED=0 go build -trimpath -buildvcs=false \
  -ldflags="-s -w -buildid=" -o ../../bin/dsh-cluster-serve-win32-x64.exe .
```

The sidecar uses the Tailscale Go module pinned in `go.mod`; license and NOTICE
are in this directory.
