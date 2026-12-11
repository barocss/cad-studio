# BaroCSS CAD SDK → `cad-studio` UI/UX & Settings Absorption Spec

> **Living Product Contract (`#94`)**: `barocss/cad-studio` must continuously absorb new capabilities landing in the MIT `barocss/cad` SDKs into first-class Pro-CAD UI controls, persistent Settings, `commandPrereq` unblocks, and actionable diagnostics—never letting Studio lag behind kernel/SDK breakthroughs.

---

## 1. Immediate `v0.2.0` Absorption (Landed in `cad-studio` PR #20)

| SDK Package & API (`v0.2.0`) | Studio Integration | UI / Settings Surface | Status |
| --- | --- | --- | --- |
| `@barocss/cad-projection/pdf` (`renderPdf`, `SHEET_SIZES_MM`, `DrawingTitleBlock`) | `apps/cad-studio/src/ui/drawing/projectionSheetBridge.ts`, `useDrawingExports.ts`, `ExportActions.tsx` | **Draw → Export → ISO / ANSI Vector Sheet**: sheet sizes `A4`/`A3`/`A2`/`A1`/`ANSI-A`..`D`, auto-centerlines toggle, 1-click **Vector PDF** download + live path/size telemetry readout | **Shipped (PR #20)** |
| `@barocss/cad-projection/dxf` (`exportDrawingDxf`, 6 ISO layers `VISIBLE`/`HIDDEN`/`CENTER`/`DIM`/`SECTION_HATCH`/`BORDER`) | `projectionSheetBridge.ts`, `useDrawingExports.ts`, `ExportActions.tsx` | **Draw → Export → ISO / ANSI Vector Sheet**: **DXF mode** (`Sheet (ISO/ANSI border)` vs `1:1 CNC Model Space`), **DXF units** (`mm` / `in`), **DXF version** (`AC1015` / `R12`), 1-click **Layered DXF** download + per-layer entity counts | **Shipped (PR #20)** |
| Title Block Metadata (`partNumber`, `material`, `mass`, `author`, `organization`) | `DrawingMetadata.tsx`, `SheetSettings.tsx`, `projectionSheetBridge.ts` | **Draw → Sheet → Title Block Fields**: promoted `Organization` inline beside `Drawing number`, `Material`, `Drawn by`, plus live auto-computed `Mass` badge synchronized directly into exported ISO/ANSI PDF & DXF title blocks | **Shipped (PR #20)** |

---

## 2. Next-SDK (`v0.3.0` / Next Tarball) UI & Settings Absorption Roadmap

Once `barocss/cad` cuts the next release tarballs (containing PRs `#3383`–`#3389` and active Wave 5/CAE PRs), absorb every capability in prioritized Studio PRs:

### A. Modeling & Manufacturing Parameters

| SDK Breakthrough (`barocss/cad`) | Target Studio Files | Proposed Pro-CAD UI & Settings | Visual QA Gate |
| --- | --- | --- | --- |
| **3D-Printable Thread Radial `clearance`** (`#3389`, `clearance?: number`, `internal?: boolean`) | `apps/cad-studio/src/ui/Hud.tsx`, feature parameter editors, `studioConstants.ts` | Add **Radial Clearance (mm)** numeric input + 1-click **3D-Print Fit Presets** (`Exact 0 mm`, `Tight 0.10 mm`, `Standard 0.15 mm`, `Loose 0.25 mm`) on Thread / Face-Thread HUD; display live pitch clearance hint | Live Metal-3 WebGPU section-cut screenshot of mating M10 bolt + nut showing clean flank gap |
| **Multi-Seam Face Fillet & Mixed-Convexity Vertex Blends** (`#3387`, `#3389`) | `apps/cad-studio/src/app/commandPrereq.ts`, `Hud.tsx` | Remove single-seam / 2-wave vertex-blend UI restriction hints; allow selecting multi-edge mixed convex/concave corners & multi-seam face pairs directly | Live WebGPU render of 4-seam slotted face-fillet & 4-edge stepped vertex blend |
| **Off-Axis Partial-Turn Curved Revolved Shells, Inline Ellipse Framed Lofts, Nested Island-in-Hole Extrusions, Exact `arc×arc` Draft** (`#3386`, `#3387`, Wave 5 PR 2) | `commandPrereq.ts`, `ModelTools.tsx`, `useStudioSketchSession.ts` | Unblock `commandPrereq` guards that previously rejected partial-turn revolved shells, inline ellipse loft profiles, nested island sketch profiles, closed sweep paths, general curved-face chamfers, curved-end fillets, and non-orthogonal cylinder resize | Live WebGPU render verifying 1-click HUD preview & commit for each unlocked geometry class |

### B. Actionable Kernel Diagnostics

| SDK Breakthrough (`barocss/cad`) | Target Studio Files | Proposed Pro-CAD UI & Settings | Visual QA Gate |
| --- | --- | --- | --- |
| **Structured `FACETED_MESH_FACE` `KernelDiagnostic.recoveryHint`** (`#3389`, all 13 exact-op paths) | `apps/cad-studio/src/app/useFeatureDiagnostic.ts`, `StudioStageOverlays.tsx` | Detect `diagnosticCode === 'FACETED_MESH_FACE'` (or `recoveryHint` pointing to `convert-mesh-to-cad`) and surface a **1-click `"Convert Mesh to CAD"`** CTA button inside the viewport error toast/popover that launches the mesh-to-CAD workflow directly | Live WebGPU screenshot of STL mesh face pick + Fillet attempt showing 1-click Convert Mesh CTA |

### C. Drawing Workspace, Imperial Units & Semantic PMI / GD&T

| SDK Breakthrough (`barocss/cad`) | Target Studio Files | Proposed Pro-CAD UI & Settings | Visual QA Gate |
| --- | --- | --- | --- |
| **Display Units `mm`/`in` + 8 Custom Title-Block Fields** (`#3384`, `@barocss/cad-projection`) | `ExportActions.tsx`, `DrawingMetadata.tsx`, `projectionSheetBridge.ts` | Wire `displayUnit: 'mm' | 'in'` (including imperial `MASS (lb)` header & DXF `$INSUNITS=1` scaling) and a compact repeatable **Custom Fields** editor (up to 8 key/value title-block rows) | Live Drawing Workspace screenshot + exported imperial PDF/DXF verification |
| **ISO 10303-242 Semantic PMI / GD&T Roundtrip + PDF Feature Control Frames** (`#3388`, `inspectStepSemanticPmi`, `drawingPmiFromStepSemanticReport`) | `ExportActions.tsx`, `DrawingWorkspace.tsx`, STEP import pipeline | Add **"Include Semantic PMI / GD&T"** toggle in Drawing Export (rendering ISO 1101 datum triangles, Feature Control Frames, and bottom-left PMI Schedule Table) + surface imported STEP AP242 semantic PMI badges in 3D PMI Inspector | Live screenshot of STEP AP242 imported part with 3D PMI overlay + Draw sheet PMI table |

### D. Assemblies — Named Part Anchors & Mate Connectors

| SDK Breakthrough (`barocss/cad`) | Target Studio Files | Proposed Pro-CAD UI & Settings | Visual QA Gate |
| --- | --- | --- | --- |
| **Named Part Anchors & Derived Mate Connectors** (`#3385`, `definePartAnchor`, `deriveFaceAnchor`, `placeByAnchor`, `mateFromAnchors`, `checkAssemblyInterference`) | `apps/cad-studio/src/assembly/`, `ModelTools.tsx` (Assemble workspace) | Add **Mate Connector / Part Anchor** authoring tool (click face/bbox → name anchor), **Snap by Anchor** placement (`opposed`/`aligned`, `spinDeg`, `offset`, `lateralOffset`), and live minimum clearance readout | Live WebGPU screenshot of multi-part anchor-mated assembly with anchor triads & clearance readout |

### E. Simulation, CAE Solver Bridge, Parametric Sweep & Midsurface

| SDK Breakthrough (`barocss/cad-cae`) | Target Studio Files | Proposed Pro-CAD UI & Settings | Visual QA Gate |
| --- | --- | --- | --- |
| **WebGPU FEA Solver Toggle + Modal & Linear Buckling FEA** (`#3371`, `solveStructuralModal`, `solveLinearBuckling`) | `apps/cad-studio/src/viewport/simulationFea.ts`, Simulate workspace panel | Add **Solver Backend** setting (`Auto (WebGPU)` / `CPU`) + study types **Static**, **Modal (Hz + mode shapes)**, and **Linear Buckling (`λ_cr`)** with animated mode-shape preview | Live WebGPU screenshot of modal/buckling contour overlay in Simulate workspace |
| **External Solver Bridge (`@barocss/cad-cae/solver-bridge`)** (`#3388`, CalculiX `.inp`, OpenFOAM case, Elmer `.sif`, VTK/FRD import) | Simulate workspace Export / Import controls | Add **Export External Solver Case** (`CalculiX .inp`, `OpenFOAM .zip`, `Elmer .sif`) + **Import VTK / CalculiX `.frd` Results** feeding directly into Studio's scalar map overlay & **Engineering Report PDF** | Live WebGPU screenshot of imported VTK stress field + Export Solver Case menu |
| **Deterministic Parametric Design Sweep (`runDesignSweep` + Pareto Frontier)** (`#3388`) | Simulate / Variant Explorer panel | Add **Design Sweep / DoE** tab (`Grid` / `Latin Hypercube`, parameter bounds, objective selectors) showing interactive **Pareto Frontier** table + 1-click apply of Utopia knee-point design | Live screenshot of Pareto frontier sweep results + applied optimal geometry |
| **Midsurface Analysis (`analyzeMidsurface`)** (T/X/L thin-wall joints) | Simulate / Inspect DFM panel | Add **Midsurface & Wall Joints** inspection mode highlighting opposing thin walls and color-coded **T / X / L** joint lines + wall thickness table | Live WebGPU screenshot of thin-wall ribbed bracket with T/X/L joint lines highlighted |

---

## 3. Standing Quality & Verification Checklist for Every Absorption PR

1. **Zero raw UI regressions**: Use `@/components/ui/{button,input,native-select}` (`pnpm check:ui` must stay at `0` raw `<select>` and within baseline ceilings).
2. **Curated SDK imports only**: Never introduce new deep internal `@barocss/cad-model/*` paths (`eslint` must exit `0`).
3. **Constant hoisting & purity**: Keep bridge/formatting logic in pure `*.ts` modules with `Object.freeze` / `readonly` and deterministic unit tests.
4. **Live Hardware WebGPU Visual QA**: Build `pnpm build:site`, exercise every new control in real Chrome (`--enable-unsafe-webgpu`), capture 2x Retina PNGs, visually inspect via `read_file`, upload to `barocss/cad` `pr-assets`, embed in PR body, and remove `/tmp/*` + `dist-site/`.
