# BaroCSS CAD `v0.4.0` SDK → `cad-studio` Absorption Spec & Live Tracker

> **Standing Mandate (`#94`, `#219`, `#239`, `#267`)**: `barocss/cad-studio` tracks all **13 MIT `@barocss/*` packages** from [`barocss/cad`](https://github.com/barocss/cad) (`v0.4.0`) and continuously burns down `🔴` gaps into first-class Pro-CAD UI controls, persistent Settings, zero-refusal capability gates, and live Metal-3 WebGPU E2E verification.
>
> Run `pnpm check:sdk --verbose` to audit installed SDK versions and live subpath coverage across `apps/*` and `packages/*`.

---

## 1. 13-Package `v0.4.0` SDK Inventory & Live Status Matrix

| Status Legend | Meaning |
|---|---|
| `✅ Absorbed & Live E2E` | Shipped in live `cad.barocss.com` UI, unit-tested, and verified via Chrome Metal-3 WebGPU visual QA |
| `🟡 Partial` | Core SDK wired in Studio, with specific `v0.4.0` sub-capabilities still to be surfaced in UI |
| `🔴 Not Yet in Studio UI` | Exported by `barocss/cad` `v0.4.0` SDK, queued for upcoming Studio absorption PRs |

| # | Package (`v0.4.0`) | Key Public Subpaths | Studio Surface | Status |
|---|---|---|---|---|
| 1 | `@barocss/cad` | `.`, `./api`, `./assembly`, `./brep`, `./io`, `./mesh`, `./worker`, `./plugin` | Core B-Rep kernel, Assemble Solver/`#29179` Intentional Press-Fit vs Collision + Depth/`#30863` BOM/Explode/AP242 (PR #30, #37), Fluent Topology Selectors + `FACETED_MESH_FACE` CTA (PR #33), Schema-Driven `@barocss/cad/plugin` v2 + `target: 'studio'` Sandboxed UI Extension Host (PR #34, #35, #37) | `✅ Absorbed & Live E2E` |
| 2 | `@barocss/cad-model` | `./api`, `./doc`, `./engine`, `./sketch`, `./assembly`, `./drawing`, `./chat`, `./versions`, `./app`, `./mfg`, `./robot` | Parametric feature tree, Smart Direct Gizmos (`1,322/1,322` @ `0.0% FP`), single-node `sketchEdges` extrude (PR #28), `Overflow: Auto` Fillet/Chamfer (PR #27) | `✅ Absorbed & Live E2E` |
| 3 | `@barocss/cad-projection` | `.`, `./pdf`, `./dxf`, `./break-view`, `./detail`, `./render`, `./views`, `./inspect`, `./diff`, `./explode` | Draw Workspace: ISO 128-24 Break View (PR #28), `parseDrawingScale` + `dimensionTextHeightMm` (PR #29), `DETAIL A 2:1`, ISO 128 Section Hatch, BOM & Balloons 1:1 SVG/PDF/DXF (PR #30) | `✅ Absorbed & Live E2E` |
| 4 | `@barocss/cad-cae` | `.`, `./dfm`, `./fea`, `./thermal`, `./cam`, `./five-axis-cam`, `./mold`, `./tolerance`, `./robotics`, `./manufacturing`, `./solver-bridge` | Manufacture → Cost 1-call 6-Process DFM & `1/10/100` Quote + 3D finding focus (PR #30), Sustainability LCA, Simulate Static / Modal / Linear Buckling FEA + CalculiX / OpenFOAM / Elmer / VTK External Solver Bridge (PR #36) | `✅ Absorbed & Live E2E` |
| 5 | `@barocss/cad-interop` | `.`, `./native`, `./glb`, `./three`, `./babylon`, `./pixi3d`, `./step-healing`, `./kicad-pcb`, `./point-cloud`, `./assembly` | STEP AP242 (+ ISO 10303-242 Semantic PMI badges & PDF/SVG Feature Control Frames, PR #36), IGES 5.3, STL, 3MF, GLB, KiCad PCB, Point Cloud, Live Drawing Interchange (PR #27) | `✅ Absorbed & Live E2E` |
| 6 | `@barocss/cad-frames` | `.`, `./sections`, `./cutlist`, `./weldment`, `./registry` | Manufacture → Frame 56 EN/AISC structural profile picker (IPE/HEA/SHS/RHS/CHS/W/HSS), section area/mass telemetry & weldment cut-list CSV export (PR #36) | `✅ Absorbed & Live E2E` |
| 7 | `@barocss/cad-sheet` | `.`, `./flat`, `./bend-table`, `./nesting`, `./registry` | Manufacture → Sheet + Design → Sheet tab (flanges, bends, bend-table, flat pattern DXF) | `✅ Absorbed & Live E2E` |
| 8 | `@barocss/cad-parts` | `.`, `./gears`, `./drives`, `./shafts`, `./hardware`, `./mechanisms`, `./fits`, `./anchors`, `./registry` | Design → Parts tab + Library panel (fasteners, gears, bearings, O-ring glands, springs) | `✅ Absorbed & Live E2E` |
| 9 | `@barocss/gpu` | `.`, `./source`, `./viewer`, `./api`, `./experimental` | Apple Metal-3 WebGPU PBR viewport, AO, selection highlight, gizmo overlays, WebGL2 fallback | `✅ Absorbed & Live E2E` |
| 10 | `@barocss/viewer` | `.` | `apps/cad-viewer` (`/review/`) interactive 3D share & comment viewer, section plane, surface analysis | `✅ Absorbed & Live E2E` |
| 11 | `@barocss/cad-react` | `.` | `<CadDrawing>` interactive 2D HLR preview in `apps/cad-viewer` | `✅ Absorbed & Live E2E` |
| 12 | `@barocss/cad-cli` | `.`, `./mcp` | `apps/cad-desktop` Tauri v2 sidecar + 1-click MCP setup (Claude Code / Codex / Cursor across 30 tools, PR #24) | `✅ Absorbed & Live E2E` |
| 13 | `@barocss/physics` | `.` | `apps/casual-studio` & Studio robotics/gravity simulation experiments | `✅ Absorbed & Live E2E` |

---

## 2. Granular `v0.3.0` Capability Burn-Down Matrix

### A. Shipped & Verified Live E2E (`✅`)
- **6-Process Manufacturing DFM & Automated `1/10/100` Quote** (`@barocss/cad-cae/dfm` `analyzeDfm`) — PR #30 (`Manufacture → Cost`, clickable 3D finding highlights).
- **Production 2D Engineering Sheet** (`@barocss/cad-projection` `renderDrawingSheetSvg`, `renderPdf`, `exportDrawingDxf`) — PR #20, #28, #29, #30 (`DETAIL A 2:1`, ISO 128 Material Hatch, BOM + Balloons, ISO 128-24 Break View, `parseDrawingScale`, `dimensionTextHeightMm`).
- **Parametric Assembly Solver, Exact Interference, `#30863` BOM, Explode & STEP AP242** (`@barocss/cad/assembly`) — PR #30 (`Assemble` workspace & `BOM` surface).
- **Zero-Refusal Smart Direct Gizmos & Contextual Action Chips** (`1,322/1,322` @ `0.0% FP`) + Single-Node `Selection.sketchEdges` Selective Edge Extrude + `Overflow: Auto` Fillet/Chamfer — PR #26, #27, #28, #29.
- **Cone Base-Rim Chamfer, Drafted Ellipse Shell, Macro `5,000 mm` Shell, Revolved Open Sheet Thicken** — verified on `v0.3.0` kernel in `studio-capability-matrix.test.ts` & live WebGPU QA (PR #29).
- **External AI Agent 1-Click MCP Setup (30 tools) & Live File-Watch** — PR #24.
- **Fluent Topology Selector Commands** (`@barocss/cad` `selectFaces`/`selectEdges`) — PR #33 (`Select Convex Edges`, `Select Concave Edges`, `Select Cylindrical Bores`, `Select Tangent Chain`, `Select Coplanar Faces` in Viewport Context Menu & Command Palette `⌘⇧K`).
- **3D-Printable Thread Radial `clearance` Presets** (`Exact 0`, `Tight 0.10`, `Standard 0.15`, `Loose 0.25 mm`) & **`FACETED_MESH_FACE` 1-Click `"Convert Mesh to CAD"` CTA** — PR #33 (`Hud.tsx`, `StudioNoticeStack.tsx`).
- **Schema-Driven `@barocss/cad/plugin` v2 Host, Live `cad-plugins.barocss.com` 1-Click Store & Wave A Diagnostics** — PR #34 & #35 (`StudioTopBar` Plugins button, `?installPlugin=<id>`, loopback-only `?devPlugin=`, `Official Verified`/`Community` badges, `SDK Package` copy, high-contrast blueprint previews, `*_BUDGET_EXCEEDED` / `SELF_INTERSECTING_RAIL` structured notices).
- **56 EN/AISC Structural Frames Profile Picker & Weldment Cut-List CSV Export** (`@barocss/cad-frames/{sections,cutlist,weldment}`) — PR #36 (`Manufacture → Frame`).
- **ISO 10303-242 Semantic PMI / GD&T Draw Export & Badges** (`@barocss/cad-projection/pdf` `drawingPmiFromStepSemanticReport`) — PR #36 (`Draw → Production Sheet` `"Include Semantic PMI"` toggle + PDF/SVG Feature Control Frames).
- **Modal & Linear Buckling FEA + External Solver Bridge** (`@barocss/cad-cae`, `./fea`, `./solver-bridge`: CalculiX `.inp`, OpenFOAM, Elmer `.sif`, VTK import) — PR #36 (`Simulate` workspace `Static | Modal | Buckling` switcher).
- **Photo-to-CAD UX Polish** — PR #36 (Auto-`Fit` viewport after 2-point calibration + `Arc / Circle fit` analytic hole tracing in `ReferenceCanvasPanel`).
- **Cloud Workspace Sync & Public `/review/?share=` Commenting** — PR #21.

### B. Partially Absorbed — Next Burn-Down Targets (`🟡`)
| Capability (`v0.3.0`) | SDK Entrypoint | Current Studio State | Next Burn-Down PR Scope |
|---|---|---|---|
| **56 EN/AISC Structural Frames + Weldment Cut-List** | `@barocss/cad-frames` (`./sections`, `./cutlist`, `./weldment`) | Core commands present | Add interactive EN/AISC profile picker (IPE/HEA/HEB/W/HSS/L/C) + weldment mass/cut-list CSV export inside `Manufacture → Frame` |
| **IGES 5.3 Open Sheets & Multi-Surface Stitching** | `@barocss/cad-interop/native` | Import wired | Surface open-sheet stitch tolerance + sew-to-solid 1-click CTA after IGES open-sheet import |
| **3+ Rail Lofts, Analytic Closed Sweeps & Scaled Ellipsoid Shell** | `@barocss/cad` / `@barocss/cad-model` | Kernel supports natively | Unblock multi-rail Loft & closed-path Sweep selection UI in Command HUD + add matrix coverage |

### C. Not Yet in Studio UI — Prioritized Backlog (`🔴`)
| Priority | Capability (`v0.3.0`) | SDK Entrypoint | Target Studio Surface |
|---|---|---|---|
| **P1** | **ISO 10303-242 Semantic PMI / GD&T Roundtrip + PDF Feature Control Frames** | `@barocss/cad-projection/pdf` (`drawingPmiFromStepSemanticReport`) | `Draw → Export` "Include Semantic PMI" toggle + 3D PMI Inspector badges on STEP AP242 import |
| **P1** | **Modal & Linear Buckling FEA + External Solver Bridge (CalculiX `.inp` / OpenFOAM / Elmer `.sif` / VTK import)** | `@barocss/cad-cae/fea`, `@barocss/cad-cae/solver-bridge` | `Simulate` workspace study switcher (`Static | Modal | Buckling`) + External Solver Case export/import |
| **P2** | **Named Part Anchors & Mate Connector Authoring** | `@barocss/cad/assembly` (`definePartAnchor`, `deriveFaceAnchor`) | `Assemble` workspace anchor triad authoring & 1-click snap-by-anchor placement |
| **P2** | **Deterministic Parametric Design Sweep (`runDesignSweep` + Pareto Frontier) & Midsurface T/X/L Wall Joints** | `@barocss/cad-cae` | `Simulate` / `Variant Explorer` DoE Pareto table + `Manufacture` midsurface joint overlay |

---

## 3. Standing Quality & Verification Gates for Every PR

1. **Design System Ratchet (`pnpm check:ui`)**: Zero raw `<select>`, zero raw `<textarea>`, strict non-regressing ceilings on raw `<button>`, `<input>`, `<details>`, and inline `style={{}}` across `apps/cad-studio` & `apps/cad-viewer`.
2. **SDK Absorption Audit (`pnpm check:sdk`)**: All 13 MIT `@barocss/*` packages installed, documented, and audited for subpath coverage.
3. **Curated Imports & Purity (`eslint`, `pnpm type-check`)**: Zero new deep internal `@barocss/cad-model/*` paths, hoisted `Object.freeze` constants, deterministic unit tests.
4. **Live Hardware WebGPU Visual QA**: Build `pnpm build:site`, verify in Chrome (`--enable-unsafe-webgpu`), inspect 2× Retina PNGs via `read_file`, upload to `barocss/cad` `pr-assets`, embed in PR body, and clean `/tmp/*` + `dist-site/`.
