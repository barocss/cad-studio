# BaroCSS CAD `v0.5.61` SDK → `cad-studio` Absorption Spec & Live Tracker

> **Standing Mandate (`#94`, `#219`, `#239`, `#267`, `#916`, `#1122`)**: `barocss/cad-studio` tracks all **13 MIT `@barocss/*` packages** from [`barocss/cad`](https://github.com/barocss/cad) (`v0.5.61`) and continuously burns down gaps into first-class Pro-CAD UI controls, persistent Settings, zero-refusal capability gates, and live WebGPU / CPU E2E verification.
>
> Run `pnpm check:sdk --verbose` to audit installed SDK versions and live subpath coverage across `apps/*` and `packages/*`.

---

## 1. 13-Package `v0.5.61` SDK Inventory & Live Status Matrix

| Status Legend | Meaning |
|---|---|
| `✅ Absorbed & Live E2E` | Shipped in live `cad.barocss.com` UI, unit-tested, and verified via browser visual QA |
| `🟡 Partial` | Core SDK wired in Studio, with specific `v0.5.61` sub-capabilities still being refined |
| `🔴 Not Yet in Studio UI` | Exported by `barocss/cad` `v0.5.61` SDK, queued for upcoming Studio absorption PRs |

| # | Package (`v0.5.61`) | Key Public Subpaths | Studio Surface | Status |
|---|---|---|---|---|
| 1 | `@barocss/cad` | `.`, `./api`, `./assembly`, `./brep`, `./io`, `./mesh`, `./worker`, `./plugin`, `./spi` | Core B-Rep kernel (`v0.5.61` G1 seam pinch guard, planar wall Draft fallback, sub-ULP NURBS restriction), Assemble Solver / `#29179` Intentional Press-Fit vs Collision + Depth / `#30863` Material-Accurate BOM / Explode / AP242, Fluent Topology Selectors, `@barocss/cad/plugin` v2/v3 Sandboxed Host | `✅ Absorbed & Live E2E` |
| 2 | `@barocss/cad-model` | `./api`, `./doc`, `./engine`, `./sketch`, `./assembly`, `./drawing`, `./chat`, `./versions`, `./app`, `./mfg`, `./robot` | Parametric feature tree, Smart Direct Gizmos (`direct-move-edge`, `offset-face`), Freeform Surfaces (`rail-revolve`, `network-surface`, `blend-surface`), Mechanical Transmission & ISO 286 Fits (`worm-wheel`, `fit-class`, `fit-pair`), `bodySteps` Boolean ancestry | `✅ Absorbed & Live E2E` |
| 3 | `@barocss/cad-projection` | `.`, `./pdf`, `./dxf`, `./break-view`, `./detail`, `./render`, `./views`, `./inspect`, `./diff`, `./explode` | Draw Workspace: ISO 128-24 Break View, `parseDrawingScale` + `dimensionTextHeightMm`, `DETAIL A 2:1`, ISO 128 Section Hatch, BOM & Balloons 1:1 SVG/PDF/DXF | `✅ Absorbed & Live E2E` |
| 4 | `@barocss/cad-cae` | `.`, `./dfm`, `./fea`, `./thermal`, `./cam`, `./five-axis-cam`, `./mold`, `./tolerance`, `./robotics`, `./manufacturing`, `./solver-bridge` | Manufacture → Cost 6-Process DFM & `1/10/100` Quote + 3D finding focus, Sustainability LCA, Simulate Static / Modal / Linear Buckling FEA + CalculiX / OpenFOAM / Elmer / VTK External Solver Bridge | `✅ Absorbed & Live E2E` |
| 5 | `@barocss/cad-interop` | `.`, `./native`, `./glb`, `./three`, `./babylon`, `./pixi3d`, `./step-healing`, `./kicad-pcb`, `./point-cloud`, `./assembly` | STEP AP242 (+ ISO 10303-242 Semantic PMI badges & PDF/SVG Feature Control Frames), IGES 5.3, STL, 3MF, GLB, KiCad PCB (`pcb_import` / `pcb_fit_check` / `pcb_revision_diff`), Point Cloud, Live Drawing Interchange | `✅ Absorbed & Live E2E` |
| 6 | `@barocss/cad-frames` | `.`, `./sections`, `./cutlist`, `./weldment`, `./registry` | Manufacture → Frame 56 EN/AISC structural profile picker (IPE/HEA/SHS/RHS/CHS/W/HSS), section area/mass telemetry & weldment cut-list CSV export | `✅ Absorbed & Live E2E` |
| 7 | `@barocss/cad-sheet` | `.`, `./flat`, `./bend-table`, `./nesting`, `./registry` | Manufacture → Sheet + Design → Sheet tab (flanges, bends, cutout-aware louvers/beads, bend-table, flat pattern DXF) | `✅ Absorbed & Live E2E` |
| 8 | `@barocss/cad-parts` | `.`, `./gears`, `./drives`, `./shafts`, `./hardware`, `./mechanisms`, `./fits`, `./anchors`, `./registry` | Design → Parts tab (`gear`, `worm-pair`, `worm-wheel`, `shaft`, `fit-class`, `fit-pair`) + Library panel (`FitTables`, fasteners, bearings, O-ring glands, springs) | `✅ Absorbed & Live E2E` |
| 9 | `@barocss/gpu` | `.`, `./source`, `./viewer`, `./api`, `./experimental` | Apple Metal-3 WebGPU PBR viewport, AO, selection highlight, gizmo overlays, WebGL2 & CPU fallback | `✅ Absorbed & Live E2E` |
| 10 | `@barocss/viewer` | `.` | `apps/cad-viewer` (`/review/`) interactive 3D share & comment viewer, section plane, surface analysis | `✅ Absorbed & Live E2E` |
| 11 | `@barocss/cad-react` | `.` | `<CadDrawing>` interactive 2D HLR preview in `apps/cad-viewer` | `✅ Absorbed & Live E2E` |
| 12 | `@barocss/cad-cli` | `.`, `./mcp` | `apps/cad-desktop` Tauri v2 sidecar + 1-click MCP setup (structured KiCad PCB, external mesh check/repair, native `image/png` vision blocks) | `✅ Absorbed & Live E2E` |
| 13 | `@barocss/physics` | `.` | `apps/casual-studio` & Studio robotics/gravity simulation experiments | `✅ Absorbed & Live E2E` |

---

## 2. Granular `v0.5.61` Capability Burn-Down Matrix

### A. Shipped & Verified Live E2E (`✅`)
- **Complete `@barocss/cad-model` Design Command Wiring (`#916`)**:
  - `direct-move-edge` (`Solid → Face ▾`), `rail-revolve` (`Surface → Create ▾`), `worm-wheel` (`Parts → Gears ▾`), and `fit-class` / `fit-pair` (`Parts → Shafts & Keys ▾` + Command Palette `⌘K` + `Library → Fit tables` 1-click sample table loader).
- **Parametric Assembly Solver, Exact Interference, Material-Accurate BOM, Explode & STEP AP242 (`#744`, `#745`)**:
  - Per-body, occurrence-override (`looksDocOf`), and COTS `physicalOverride` mass/density resolution in `sdkAssemblyBridge.ts`, independent `Interference` vs `Clearance` worker pipelines with `8s` watchdog recovery, and 100% EN/KO JSON localization across Assemble surfaces.
- **Hybrid 2+3 UI/IA Architecture (`#1110`, `#1122`)**:
  - `40px` slim top header, floating pill toolbars with `248px` standard popovers, `52px` workbench rail + `240px` tree card, `300px` single-slot active-edit inspector drawer, and node-stepper history bar.
- **6-Process Manufacturing DFM & Automated `1/10/100` Quote** (`@barocss/cad-cae/dfm` `analyzeDfm`).
- **Production 2D Engineering Sheet** (`@barocss/cad-projection` `renderDrawingSheetSvg`, `renderPdf`, `exportDrawingDxf`, Semantic PMI / GD&T Feature Control Frames).
- **Modal & Linear Buckling FEA + External Solver Bridge** (`@barocss/cad-cae/fea`, `@barocss/cad-cae/solver-bridge`).

### B. Remaining Commercial Core Hardening Tracks (`🟡` — `#1122`)
| Track (`v0.5.61`) | SDK Entrypoint | Current Studio State | Next Burn-Down Scope |
|---|---|---|---|
| **Named Part Anchors & Mate Connector Authoring** | `@barocss/cad/assembly` (`definePartAnchor`, `deriveFaceAnchor`) | Hover Mate Connector triad live (`F`/`Q`) | Persistent named Mate Connector authoring & 1-click snap-by-anchor placement (`#747`) |
| **Deterministic Parametric Design Sweep & Pareto Table** | `@barocss/cad-cae` (`runDesignSweep`) | Variant Explorer wired | DoE parameter sweep table & Pareto frontier filter in `Simulate` / `Variants` |

---

## 3. Standing Quality & Verification Gates for Every PR

1. **Design System Ratchet (`pnpm check:ui`)**: Zero raw `<select>`, zero raw `<textarea>`, strict non-regressing ceilings on raw `<button>`, `<input>`, `<details>`, and inline `style={{}}` across `apps/cad-studio` & `apps/cad-viewer`.
2. **SDK Absorption Audit (`pnpm check:sdk`)**: All 13 MIT `@barocss/*` packages installed at lockstep `v0.5.61`, documented, and audited for subpath coverage.
3. **Curated Imports & Purity (`eslint`, `pnpm type-check`, `check:i18n`)**: Zero new deep internal `@barocss/cad-model/*` paths, 100% EN/KO JSON locale parity, zero inline `locale === 'ko'`, zero third-party trademarks.
4. **Live Browser Visual & Interactive QA**: Verify live at `1440×900` in Korean & English locales with `0` console/page errors across create, edit, undo/redo, and save/reopen flows.
