# Plugin Architecture

Each plugin is an independently installable package. Keep its runtime code and dependencies inside that package; do not import implementation files from sibling plugins.

## Package Layout

```text
plugin/
  index.js                 # public DSH Host entrypoint
  client.js                # public DSH Client entrypoint, when needed
  package.json
  cordis.patch.yml         # when the plugin needs a bundle patch
  src/
    host/
      index.js             # Host composition root
      <capability>/         # feature-specific Host integration
    domain/                 # optional pure business rules and data types
    infrastructure/         # optional storage, network, process, and DSH adapters
    client/                 # optional Client sources when a build emits client.js
    shared/                 # optional code shared only inside this plugin
  test/
    unit/
    integration/
    contract/
  locale/
  assets/
  docs/
```

Only create layers that contain real modules. A small plugin can start with `src/host/index.js` and add directories as responsibilities grow. Group related modules by capability inside a layer rather than by file extension or arbitrary file count.

## Responsibilities

- Root JavaScript files are public adapters required by DSH or declared in `exports`. They should delegate to package-local source and preserve the documented public paths.
- `src/host/` owns the Host composition root, Cordis lifecycle, service injection, event and route registration, and Host-facing feature adapters.
- `src/domain/` owns deterministic business rules and data transformations. It must not depend on Cordis, filesystem/network APIs, or browser globals.
- `src/infrastructure/` owns persistence and external-system adapters. It may implement contracts used by Host modules but must not register DSH plugins or UI.
- `src/client/` owns browser UI sources when the plugin has a build step. Keep the DSH-required root `client.js` as the public loader output or source entrypoint.
- `src/shared/` is private to one plugin and exists only when multiple modules in that package genuinely share a contract or helper.

Keep dependencies directed toward the domain: Host and Client adapters may use domain code; infrastructure may use domain contracts; domain code does not import Host, infrastructure, or Client modules. Avoid circular imports. Keep I/O at module boundaries and pass it into business logic through small functions or objects.

## Tests And Packaging

- `test/unit/` covers domain behavior without DSH services or real external systems.
- `test/integration/` covers Host and infrastructure interaction with controlled fakes or temporary storage.
- `test/contract/` covers public entrypoints, manifest exports, package contents, and DSH-facing shapes.
- Mirror source responsibilities where useful, but do not add empty test directories.
- Every path declared by `main`, `exports`, `dsh.bundle.patch`, or `files` must be present in the standalone package. Compiled plugins may publish generated output while keeping their source layout under `src/`.
