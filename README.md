# BaroCSS CAD Studio (`barocss/cad-studio`)

Standalone product application monorepo for BaroCSS CAD Studio, CAD Viewer, Casual Studio, and CAD Desktop consuming published MIT SDK packages (`@barocss/*@^0.1.0`) from [`barocss/cad`](https://github.com/barocss/cad).

## Quickstart

```sh
pnpm install
pnpm check:ui
pnpm dev
```

## Workspace Layout

- `apps/cad-studio` — Flagship web CAD Studio (`@barocss/cad-studio-app`)
- `apps/cad-viewer` — Lightweight 3D/drawing review viewer (`@barocss/cad-viewer-app`)
- `apps/casual-studio` — Guided parametric studio (`@barocss/casual-studio-app`)
- `apps/cad-desktop` — Tauri v2 desktop wrapper + sidecar (`@barocss/cad-desktop`)
- `packages/barocss-studio-ui` — Precision Graphite & Cobalt UI component library
- `packages/barocss-cad-model` — Parametric document graph, history, commands, and domain models
- `packages/barocss-cad-worker` — Web Worker CAD evaluation & analysis lanes
- `packages/barocss-cad-cli` — Headless CLI & stdio MCP server (`barocss-cad`)

## Release Sync

Automatically notified via `repository_dispatch` (`event_type: sdk-released`) whenever [`barocss/cad`](https://github.com/barocss/cad) publishes a new lockstep SemVer SDK release.
