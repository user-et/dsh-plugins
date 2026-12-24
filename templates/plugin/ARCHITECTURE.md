# Plugin Architecture

Each plugin is an independently installable package. Keep its runtime code and dependencies inside that package; do not import implementation files from sibling plugins.

## Package Layout

```text
plugin/
  index.js                 # public DSH runtime entrypoint
  client.js                # public DSH Client entrypoint, when needed
  package.json
  cordis.patch.yml         # when the plugin needs a bundle patch
  src/
    runtime/
      index.js             # runtime composition root
      common/              # runtime code shared by multiple capabilities
      <capability>/         # complete Host-side capability, including rules and I/O
    client/
      app/
        index.js             # application composition metadata and feature order
        runtime.js           # Client runtime factory source, when split from app/index.js
      features/
        <capability>/
          index.js           # capability-owned UI and feature metadata
      shared/
        index.js             # Client-only code shared by multiple features
  test/
    <capability>.test.js
    layout.test.js
  locale/
  assets/
  docs/
```

Only create directories that contain real modules. Every plugin with DSH runtime integration starts at `src/runtime/index.js`; add capability directories as responsibilities grow. Never create `src/host/`, `src/domain/`, `src/infrastructure/`, or a top-level `src/shared/`. Group related modules by capability rather than by runtime layer, file extension, or arbitrary file count.

## Responsibilities

- Root JavaScript files are public adapters required by DSH or declared in `exports`. They should delegate to package-local source and preserve the documented public paths.
- `src/runtime/` owns the Host composition root and all Host-side capabilities. A capability directory contains its own composition, deterministic rules, state, persistence, HTTP routes, and other external I/O as needed; keep I/O at the capability boundary. `common/` is only for runtime code genuinely shared by multiple capabilities.
- `src/client/app/index.js` owns application composition metadata and feature order. `app/runtime.js` contains the browser Client runtime factory when that implementation is kept separate; a single self-contained Client module may use `app/index.js` directly as its source entry.
- `src/client/features/<capability>/` owns each UI capability. `src/client/shared/` is only for Client-side code genuinely shared by multiple features; it is separate from Host runtime code.
- The package-root `client.js` is the public DSH Client entrypoint. When `src/client/app/runtime.js` exists, generate the DSH loader artifact reproducibly from it; a single self-contained Client module may instead build from `app/index.js`. Include the root artifact in the standalone package and test that it comes from the declared source. Declare `dsh.client.platform` and required `inject` entries in `package.json`; use `dsh.client.external` for compiled non-baseline runtime imports.

Keep dependencies inside a capability where possible. Cross-capability dependencies should use a narrow contract in `runtime/common/` or an explicit capability export; avoid circular imports and generic catch-all modules. Runtime code must not import Client modules, and Client code must not import Host-only runtime modules.

## Tests And Packaging

- Tests should cover capability behavior with controlled fakes or temporary storage, plus public entrypoints, manifest exports, package contents, and DSH-facing shapes.
- Keep tests grouped by behavior or capability; do not add empty test directories to mirror a retired layer structure.
- Every path declared by `main`, `exports`, `dsh.bundle.patch`, or `files` must be present in the standalone package. Compiled plugins may publish generated output while keeping their source layout under `src/`.
