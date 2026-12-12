<div align="center">

# BaroCSS CAD Studio

**Pure-TypeScript Parametric & Direct B-Rep/NURBS CAD Studio — Browser & Native Desktop (Tauri v2)**

Zero WASM · `<50 ms` Cold Start · Apple Metal / WebGPU PBR Renderer · Local-First · AI Copilot & MCP Native

[![Launch CAD Studio](https://img.shields.io/badge/Launch_Live_App-cad.barocss.com-2563eb?style=for-the-badge&logo=googlechrome&logoColor=white)](https://cad.barocss.com/)
[![SDK Docs](https://img.shields.io/badge/SDK_Docs-cad--docs.barocss.com-0f172a?style=for-the-badge&logo=readthedocs&logoColor=white)](https://cad-docs.barocss.com/)
[![Core SDK v0.3.0](https://img.shields.io/badge/Core_SDK-barocss%2Fcad_v0.3.0-0ea5e9?style=for-the-badge&logo=typescript&logoColor=white)](https://github.com/barocss/cad)
[![Studio CI](https://github.com/barocss/cad-studio/actions/workflows/studio-ci.yml/badge.svg?branch=main)](https://github.com/barocss/cad-studio/actions/workflows/studio-ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-10b981.svg?style=flat-square)](https://github.com/barocss/cad/blob/main/LICENSE)

<br />

<img
  src="https://raw.githubusercontent.com/barocss/cad/pr-assets/studio-pr-29-v030-beta2-sync/qa-pr29-4-smart-direct-gizmos.png"
  alt="BaroCSS CAD Studio — Design Workspace with Smart Direct Face Extrude Gizmo, Zero-FP Contextual Action Chips, and Live Mass/Bounds Inspector rendered in Apple Metal-3 WebGPU"
  width="100%"
/>

<sub><i>Design Workspace rendered live on Apple Metal-3 WebGPU — Smart Face <code>[Extrude | Offset]</code> 3D gizmo, pre-qualified zero-false-positive contextual action chips, and real-time physical mass &amp; bounds telemetry.</i></sub>

</div>

---

## Why BaroCSS CAD Studio?

Most browser CAD tools ship tens of megabytes of opaque C++/WASM blobs or require remote cloud servers for every boolean and fillet. **BaroCSS CAD Studio** runs an **exact analytical B-Rep & NURBS CAD kernel entirely in pure TypeScript**:

- **Zero WASM & `<50 ms` Cold Start** — Powered by all 13 MIT-licensed `@barocss/*` packages from [`barocss/cad`](https://github.com/barocss/cad), running deterministically across Web Workers, browsers, Node.js, and desktop sidecars.
- **Hardware-Accelerated WebGPU PBR Viewport** — Real-time Apple Metal / Vulkan / D3D12 WebGPU rendering (`@barocss/gpu`) with ambient occlusion, sharp B-Rep silhouette edges, selection overlays, and automatic WebGL2/2D fallback.
- **100% Local-First (Browser & Native Desktop)** — Open directly at **[cad.barocss.com](https://cad.barocss.com/)** with zero account required, or build the native **Tauri v2** desktop app (`apps/cad-desktop`) with bundled MCP sidecar and live file-watch reload.
- **Zero-Refusal Smart Interaction** — Pre-qualified capability gates evaluate live kernel geometry before surfacing contextual chips or 3D direct manipulation handles — verified at **`1,322 / 1,322` actions (`0.0%` false positives)** across a 29-geometry multi-step audit matrix.

---

## Feature Gallery

<table>
  <tr>
    <td width="50%" valign="top">
      <a href="https://raw.githubusercontent.com/barocss/cad/pr-assets/studio-pr-30-v030-flagship-pillars/qa-pr30-1-dfm-6process-quote.png">
        <img src="https://raw.githubusercontent.com/barocss/cad/pr-assets/studio-pr-30-v030-flagship-pillars/qa-pr30-1-dfm-6process-quote.png" alt="1-Call 6-Process Manufacturing DFM and Automated Quote UI" />
      </a>
      <br />
      <b>6-Process DFM &amp; Instant Quote</b> — 1-call B-Rep manufacturability audit (<code>0..100</code> score), clickable findings that highlight &amp; frame violated faces in 3D, and <code>1 / 10 / 100</code> quote tiers.
    </td>
    <td width="50%" valign="top">
      <a href="https://raw.githubusercontent.com/barocss/cad/pr-assets/studio-pr-30-v030-flagship-pillars/qa-pr30-2-production-drawing-sheet.png">
        <img src="https://raw.githubusercontent.com/barocss/cad/pr-assets/studio-pr-30-v030-flagship-pillars/qa-pr30-2-production-drawing-sheet.png" alt="ISO 128 Production 2D Engineering Drawing Sheet with Detail A, Section Hatch, BOM and Balloons" />
      </a>
      <br />
      <b>Production ISO 128 2D Drawings</b> — Circular <code>DETAIL A · 2:1</code> crops, ISO 128 material section hatching, automatic non-overlapping Balloons &amp; BOM tables exported 1:1 to SVG, Vector PDF 1.4 &amp; Layered DXF.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="https://raw.githubusercontent.com/barocss/cad/pr-assets/studio-pr-30-v030-flagship-pillars/qa-pr30-3-assembly-solver-interference-bom.png">
        <img src="https://raw.githubusercontent.com/barocss/cad/pr-assets/studio-pr-30-v030-flagship-pillars/qa-pr30-3-assembly-solver-interference-bom.png" alt="Parametric Assembly Solver, Exact B-Rep Interference, Per-Parent BOM and Explode" />
      </a>
      <br />
      <b>Parametric Assembly Solver &amp; Interference</b> — Exact B-Rep clash volumes (<code>mm³</code>), minimum clearance, <code>Per-Parent (#30863)</code> / Flat / Indented BOM, explode slider &amp; STEP AP242 export.
    </td>
    <td width="50%" valign="top">
      <a href="https://raw.githubusercontent.com/barocss/cad/pr-assets/studio-pr-29-v030-beta2-sync/qa-pr29-1-draw-scale-dimtext-break.png">
        <img src="https://raw.githubusercontent.com/barocss/cad/pr-assets/studio-pr-29-v030-beta2-sync/qa-pr29-1-draw-scale-dimtext-break.png" alt="ISO 128-24 Break View with Flexible Scale and Dimension Text Height" />
      </a>
      <br />
      <b>ISO 128-24 Break Views &amp; Scale UX</b> — Zig-Zag, Curved &amp; Straight shaft breaks, flexible scale parser (<code>1:4</code>, <code>1/4</code>, <code>2:1</code>, <code>0.5</code>), and <code>1–50 mm</code> dimension text height synced across SVG/PDF/DXF.
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <a href="https://raw.githubusercontent.com/barocss/cad/pr-assets/studio-pr-29-v030-beta2-sync/qa-pr29-3-drafted-ellipse-shell.png">
        <img src="https://raw.githubusercontent.com/barocss/cad/pr-assets/studio-pr-29-v030-beta2-sync/qa-pr29-3-drafted-ellipse-shell.png" alt="Drafted Ellipse Open-Top Shell rendered in WebGPU" />
      </a>
      <br />
      <b>Analytic B-Rep Shell, Fillet &amp; Surface Kernel</b> — Drafted ellipse shells, pipe manifolds, macro <code>5,000 mm</code> shells, sharp cone base chamfers, and Plasticity-style <code>Overflow: Auto</code> fillets.
    </td>
    <td width="50%" valign="top">
      <a href="https://raw.githubusercontent.com/barocss/cad/pr-assets/studio-pr-24-mcp-setup-and-watch/mcp-setup-claude.png">
        <img src="https://raw.githubusercontent.com/barocss/cad/pr-assets/studio-pr-24-mcp-setup-and-watch/mcp-setup-claude.png" alt="1-Click External AI Agent MCP Setup for Claude Code, OpenAI Codex and Cursor" />
      </a>
      <br />
      <b>AI Copilot &amp; 1-Click MCP Agent Setup</b> — Connect Claude Code, OpenAI Codex, or Cursor across 30 structured MCP tools with live Tauri file-watch reload &amp; viewport-to-chat selection handoff.
    </td>
  </tr>
</table>

---

## Complete Feature Breakdown

### 1. Parametric & Direct 3D Modeling
- **Sketching & Constraints**: 2D & 3D sketches with parametric dimensions, constraints, DOF badges, live edge/arc-rim dragging, and single-node `Selection.sketchEdges` (`edgeIndices`) selective edge extrude.
- **Solid & Surface Generators**: Extrude, Thin Extrude, Revolve, Sweep, Loft, Ruled / Patch / Blend / Network / Trim / Extend Surfaces, Revolved Sheet Thicken, and SubD organic cages.
- **Analytic Booleans & Modifiers**: Exact Union / Subtract / Intersect, Plasticity-style **`Overflow: Auto`** Fillet & Chamfer, thin-wall Fillet clamp, dense 96-segment & drafted Ellipse Shell, Pipe-Tee manifold Shell, macro `5,000 mm` Shell, sharp Cone base-rim Chamfer, Draft, Hole, Thread, and Patterning.
- **Vertical Domain Packs**: Sheet Metal (flanges, bends, flat pattern & DXF), 56 EN/AISC Structural Frames + cut-list, Mould/Casting parting analysis, and Robotics URDF/MJCF kinematics.

### 2. Zero-Refusal Smart Direct Manipulation
- **Smart Face Gizmo (`Smart Face [Extrude | Offset]`)**: Drag planar faces outward to Join, inward to Cut, or toggle/Shift-drag for exact Offset Face.
- **Smart Edge Gizmo (`Smart Edge [Fillet | Chamfer]`) & Face Slide**: Direct edge rounding, chamfering, and ruled-surface extrusion directly from 3D edge picks.
- **Cylindrical & Bore Resize**: Drag cylindrical shafts or holes to resize radially with live numeric readouts and HUD value clamping.
- **Pre-Qualified Capability Gate**: Verified at **`861 / 861` Contextual Action Chips (`0.0% FP`)** and **`461 / 461` Smart Direct Gizmos (`0.0% FP`)** = **`1,322 / 1,322` (`0.0% FP`)**.

### 3. Parametric Assembly Workspace (`@barocss/cad/assembly`)
- **6 Mechanical Mates**: Rigid, Coincident, Concentric, Distance, Revolute (with angular limits), and Slider (with travel limits) solved via SE(3) Levenberg–Marquardt.
- **Exact B-Rep Interference & Clearance**: Computes exact Boolean intersection volumes (`mm³`), minimum surface-to-surface clearance (`mm`), and clickable clash pair highlighting in 3D.
- **Hierarchical BOM (`#30863`) & Exploded STEP AP242**: Instant switching across **`Per-Parent (#30863)`**, **`Flat Rollup`**, and **`Indented Tree`** BOM modes, interactive `0–100%` exploded transform slider, and 1-click multi-level **STEP AP242** export.

### 4. Production 2D Engineering Drawings (`@barocss/cad-projection`)
- **4-View & 6-View Exact HLR**: First-angle & third-angle projection, automatic centerlines, tangent edges, and live silhouette extrema.
- **ISO 128-24 Break Views**: Vertical & horizontal shaft/beam breaks (`Zig-Zag`, `Curved`, `Straight`) with live SVG preview and exact collapsed length readouts.
- **Detail Views, Hatching, BOM & Balloons**: Magnified circular **`DETAIL A · 2:1 / 3:1 / 4:1`** crops, **ISO 128 material section hatching** (`Steel`, `Aluminum`, `Plastic`, `Brass`), and **Assembly BOM Tables + Automatic Non-Overlapping Balloon Callouts**.
- **Precision Scale & Typography**: Flexible scale parser (`parseDrawingScale` accepting `1:4`, `1/4`, `2:1`, `0.5`) and configurable **`1–50 mm` dimension text height** exported **1:1 across live SVG (`renderDrawingSheetSvg`), pure-TS Vector PDF 1.4, and Layered AC1015/R12 DXF**.

### 5. 1-Call 6-Process DFM & Instant Quote (`@barocss/cad-cae/dfm`)
- **6 Manufacturing Processes**: `CNC 3-Axis`, `CNC 5-Axis`, `Injection Mold`, `Sheet Metal`, `FDM 3D Print`, and `SLA 3D Print`.
- **Actionable 3D Diagnostics**: `0..100` manufacturability score (`PASS` / `REVIEW`), min/max wall thickness & bore metrics, and **clickable findings that highlight & frame exact violated faces/edges in the 3D WebGPU viewport**.
- **Instant Cost & Volume Tiers**: Itemized `Material`, `Machine`, `Setup`, and `Tooling` breakdown across **`Qty 1 / 10 / 100`** pricing tiers, lead times, What-If DFM savings, and ISO 14040 Sustainability LCA.

### 6. AI Copilot & External AI Agent MCP Integration
- **Viewport-to-Chat Context Handoff**: SOMA-style selection, measurement, and 3D spatial pin handoff directly into the in-app AI Copilot composer.
- **1-Click External Agent Setup**: Built-in setup modal for **Claude Code**, **OpenAI Codex**, **Cursor**, and generic stdio MCP clients covering all **30 structured MCP tools** (`@barocss/cad-cli`).
- **Live File-Watch Reload (Tauri v2)**: External MCP agent edits to local `.bcad` / `.step` files stream straight into the live WebGPU viewport.

### 7. Pro Keymap & Input Architecture
- **5-Layer `StudioInputArbitrator`**: Clean priority separation across Text Input → Active Dialog/HUD → Sketch/Tool Mode → Viewport Camera/Navigation → Global Shortcuts with zero shortcut collisions.
- **Industry Keymap Presets & Importer**: Switch between **BaroCSS**, **Fusion 360**, **Blender**, and **SolidWorks** presets, export/import portable JSON keymaps, or convert existing Blender, FreeCAD, SolidWorks, and VS Code bindings.

### 8. Full CAD Interchange & Cloud Review
- **Native Import & Export**: **STEP AP242 + Semantic PMI**, **IGES 5.3**, **DXF (AC1015/R12)**, **STL**, **OBJ**, **3MF** (with slicer handoff), **GLB**, **Vector PDF 1.4**, **SVG**, and native **`.bcad`**.
- **Cloud Workspace & Public Share Review**: Sync revisions with the BaroCSS Cloud CAD API (`barocss/cad-cloud`) and mint read-only `/review/?share=<token>` links with 3D anchored comments in `apps/cad-viewer`.

---

## Architecture & Ecosystem

```mermaid
flowchart LR
  subgraph Apps["barocss/cad-studio (Product Monorepo)"]
    Studio["apps/cad-studio<br/>Web CAD Studio (cad.barocss.com)"]
    Viewer["apps/cad-viewer<br/>Share & Review (/review/)"]
    Casual["apps/casual-studio<br/>Guided Studio (/casual/)"]
    Desktop["apps/cad-desktop<br/>Tauri v2 + MCP Sidecar"]
    UI["packages/barocss-studio-ui<br/>Precision Graphite & Cobalt UI"]
    Worker["packages/barocss-cad-worker<br/>Web Worker Eval & Analysis"]
  end

  subgraph SDK["barocss/cad (13 MIT Pure-TS SDK Packages)"]
    Core["@barocss/cad &amp; /assembly"]
    Model["@barocss/cad-model"]
    Proj["@barocss/cad-projection"]
    Cae["@barocss/cad-cae &amp; /dfm"]
    Interop["@barocss/cad-interop"]
    Gpu["@barocss/gpu &amp; @barocss/viewer"]
    Cli["@barocss/cad-cli (30 MCP Tools)"]
  end

  Studio --> UI & Worker & Gpu & Proj & Cae
  Viewer --> UI & Interop & Gpu
  Casual --> Worker & Model
  Desktop --> Studio & Cli
  Worker --> Core & Model & Interop & Cae
```

### Workspace Layout

| Path | Package | Role |
|---|---|---|
| `apps/cad-studio` | `@barocss/cad-studio-app` | Flagship Web CAD Studio ([cad.barocss.com](https://cad.barocss.com/)) |
| `apps/cad-viewer` | `@barocss/cad-viewer-app` | Lightweight 3D B-Rep & public share review viewer (`/review/`) |
| `apps/casual-studio` | `@barocss/casual-studio-app` | Guided parametric CAD studio (`/casual/`) |
| `apps/cad-desktop` | `@barocss/cad-desktop` | Native Tauri v2 desktop app + bundled MCP/file-watch sidecar |
| `packages/barocss-studio-ui` | `@barocss/studio-ui` | Precision Graphite & Cobalt shadcn/ui component primitives |
| `packages/barocss-cad-worker` | `@barocss/cad-worker` | Multi-lane Web Worker B-Rep evaluation, HLR, & analysis engine |

### 4-Repo BaroCSS CAD Ecosystem

| Repository | Visibility | Live / Purpose |
|---|---|---|
| **[`barocss/cad`](https://github.com/barocss/cad)** | Public (MIT) | 13 publishable pure-TypeScript B-Rep/NURBS CAD SDK packages (`v0.3.0`) |
| **[`barocss/cad-studio`](https://github.com/barocss/cad-studio)** | Public (MIT) | This monorepo — live at **[cad.barocss.com](https://cad.barocss.com/)** |
| **[`barocss/cad-docs`](https://github.com/barocss/cad-docs)** | Public (MIT) | Full SDK & Studio documentation + `llms.txt` — live at **[cad-docs.barocss.com](https://cad-docs.barocss.com/)** |
| **`barocss/cad-cloud`** | Private | Zero-`node:*` Edge/Worker Cloud CAD API (`/v1/projects`, `/v1/shares`, `/v1/drawing`, `/v1/dfm-quote`) |

---

## Quickstart & Scripts

**Prerequisites**: Node.js `22.19+` and `pnpm 9.15+`.

```bash
# 1. Install dependencies
pnpm install

# 2. Launch flagship CAD Studio locally (Vite + WebGPU)
pnpm dev

# Optional: launch Share Review Viewer or Casual Studio
pnpm dev:viewer
pnpm dev:casual
```

### Verification & Build Commands

```bash
# UI hygiene guard (0 raw <select>, 0 legacy amber regressions)
pnpm check:ui

# Monorepo TypeScript check (5 parallel workspace targets)
pnpm type-check

# Production unified static site build (/ Studio + /review/ Viewer + /casual/ Casual)
pnpm build:site

# Targeted Studio unit & 29-geometry Capability Matrix tests
cd apps/cad-studio
node scripts/test.mjs v030-flagship-pillars drawing-break-view smart-direct-manipulator studio-capability-matrix
```

### Native Desktop Build (Tauri v2)

```bash
# Validate Tauri bundle config, icons, file associations & sidecar manifest
pnpm --filter @barocss/cad-desktop validate

# Build sidecar daemon + native macOS / Windows / Linux installer (requires Rust >= 1.92)
pnpm --filter @barocss/cad-desktop build
```

---

## SDK Release Sync & Contributing

- **Automated SDK Lockstep Sync**: This repository receives `repository_dispatch` (`event_type: sdk-released`) whenever [`barocss/cad`](https://github.com/barocss/cad) publishes a new lockstep SemVer release across all 13 `@barocss/*` packages.
- **Pull Requests**: Keep all UI components on `packages/barocss-studio-ui` (`shadcn/ui` primitives, `pnpm check:ui` clean), use curated `@barocss/*` public entrypoints (`eslint` 0 errors), pass `pnpm type-check && pnpm build:site`, and verify interactive 3D/drawing flows in a WebGPU-capable browser.
- **License**: MIT — see [`barocss/cad` LICENSE](https://github.com/barocss/cad/blob/main/LICENSE).
