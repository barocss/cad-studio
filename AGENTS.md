---
description: BaroCSS CAD Studio non-negotiable engineering completeness, analytic geometry, single-source-of-truth, and UI/production safety rules.
---

# BaroCSS CAD Studio Engineering Completeness & Quality Rules

## 1. Zero Half-Wired Features & Zero Dead Controls
- Never ship a button, menu item, toggle, or mode that only switches tool state or does nothing.
- Every user-facing control must complete the full 4-step loop before merge:
  `Trigger → Real Geometry/State Mutation → Clear Visual Feedback (active state / readout / toast) → ⌘Z Undo & ⌘⇧Z Redo`.
- Before claiming any sketch or 3D modeling feature is done, verify across ALL applicable shape types (`Rectangle`, `Circle`, `Slot`, `Closed Polygon`, `2-Vertex Curved Loop`, `Open Line`, `3-Pt/Center Arc` including `> 180°` major arcs, `Cubic Bézier`) AND across the full multi-step lifecycle (`Create → Edit #1 → Finish → Re-select via Viewport Face/Body & History Tree → Edit #2 → Shape Swap → Finish`) — never stop at a single-rectangle happy path.

## 2. Analytic Geometry First (No Destructive Polyline Approximation)
- Never approximate circular arcs or cubic Béziers with straight-line polylines when exact analytic math exists (`arcOf`, exact concentric arc offset `R ± t/2`, exact Line–Arc/Arc–Arc tangent circle fillet, `Math.tan(remainingSweep / 4)`, De Casteljau split, convex-hull-clamped Bézier handles).
- Always treat 2-vertex closed curved polygons (`points.length === 2 && hasBulge`, e.g. half-moons from Slice or split circles) as valid closed shapes — never drop them with `points.length >= 3`.
- Keep pure, framework-free 2D/3D computational geometry in `@barocss/cad-model` as the single mathematical source of truth.

## 3. Single Source of Truth for Shape Order, IDs, Metadata & History
- Always obtain canonical sketch shape order via `getSketchShapes(sketch)` (respecting `activeOutlineIndex`). Never hand-roll `[...sketch.done, sketch.shape]`.
- Reconcile region IDs cleanly across raw sketch state and `withIds(joined)` finish state (ID match with centroid+area fallback) so Paint Bucket (`selectedRegionIds`) never fails on Finish/Extrude.
- Preserve feature linkage metadata (e.g. `sweep-curve` `made` metadata linking `pathSketch` & `sectionSketch`) across `dropStaleMade` and parametric rebuilds so repeated edits never break re-entry.
- Never allow pure selection clicks, tool switches, or entering/exiting Path Edit Mode to clear or invalidate the 2D Sketch Undo stack (`draftHistory`). Clear transient queued history refs on React commit.

## 4. Ergonomic Pointer, Keyboard & IME Invariants
- All click+drag canvas targets (vertices, tangent handles, edges) MUST enforce a `3–4px` CSS pixel deadzone (`moved: false` until crossed) and delta-based motion (`startPos + (pt - startWorld)`), guaranteeing `0.00 mm` drift on clicks/double-clicks.
- Match keyboard shortcuts with `event.code` alongside `event.key` (e.g. `KeyZ`/`KeyY`) so Korean/non-Latin IMEs work identically to English.
- Normalize `WheelEvent.deltaMode` (pixel/line/page), provide responsive pinch & wheel zoom multipliers, and attach a native `{ passive: false }` wheel guard on viewports for pinch-zoom.

## 5. Design System, Tokens, Typography, i18n & Brand Hygiene
- **Dark Mode Token Safety**: In `@barocss/studio-ui` / Tailwind v4, `--color-accent` is the dark hover surface (`#2a303d`), NOT brand blue. Never use `stroke-accent`, `fill-accent`, `text-accent`, or `border-accent` for visible strokes/icons/badges; use `primary` or `--studio-accent-text` (`#7db4ff`).
- **Typography & Icons**: Minimum `12–13px` for interactive UI labels/menus/hints (`16px` crisp foreground modal titles); always set explicit `size-5` (`20px`) or `size-[18px]` on SVGs inside shadcn `<Button>`.
- **Shortcuts**: Render all shortcuts through shared `<ShortcutKeys>` (`font-sans`, OS-aware canonical modifier order: macOS `⌃ ⌥ ⇧ ⌘ Key`, Win/Linux `Ctrl Alt Shift Key`) — never duplicate shortcuts inside menu labels.
- **Segmented Toggles**: Option pairs (e.g. Round/Flat cap) must show unmistakable active visual contrast (`border-primary` + tinted highlight), never indistinguishable `secondary` vs `outline` buttons.
- **100% JSON i18n**: Put all EN/KO strings in `apps/cad-studio/src/i18n/locales/{en,ko}.json` with key parity test; zero inline `locale === 'ko'` maps.
- **Zero Third-Party Trademarks**: External commercial CAD or design product trademarks must return `0` matches across filenames, symbols, CSS, `data-*` attributes, skills, and UI copy.

## 6. Production Service Worker & Lazy Chunk Safety
- Service workers MUST enforce strict MIME guards before caching/serving static assets (never cache `text/html` SPA fallbacks under `.js`/`.css`/`.wasm` URLs) and fetch navigation HTML with `{ cache: 'no-store' }`.
- `vite:preloadError` handlers MUST only call `event.preventDefault()` when a reload is actually triggered; otherwise let the error propagate rather than resolving `React.lazy` to `undefined`.

## 7. Desktop-Only Live QA, Theme Contrast Parity & Labs Isolation
- **Desktop-Only QA (`1440×900` & `1024×768`)**: CAD Studio is a desktop engineering workspace — verify live production (`https://cad.barocss.com/`) strictly at desktop viewports (`1440×900` and `1024×768`) with `0` console/page/404 errors; do NOT run mobile (`390×844`) QA or prioritize mobile-only layout issues.
- **GitHub Issues Only**: Track all QA intake, reproduction notes, and release verification strictly on GitHub Issues/PRs (no local inbox/relay files).
- **Light & Dark Contrast Parity**: Never hardcode dark-only text colors (e.g. `text-amber-300`) on neutral light surfaces — pair theme variants (`text-amber-700 dark:text-amber-300`) so both themes meet WCAG AA contrast.
- **SPI v3 Labs Plugin Isolation & Bundle Budget**: Keep optional CAE/Showcase/Kernel QA labs isolated in `packages/studio-plugin-labs-*` and enforce `pnpm check:bundle` (`< 5,000 KB gz`, `0` duplicate workers) on every SDK bump and UI PR.

## 8. Someday Exclusion & Roadmap Stage
- **Someday Exclusion**: Issues labeled `someday` are intentionally deferred and excluded from the active backlog. Loop lanes and agents must not select, implement, or close `someday` issues; every issue-selection query must exclude them (`-label:someday`). Only the maintainer removes the label to reactivate an issue.
- **Roadmap Stage**: Active-backlog issues carry a roadmap stage (M1 solo-usable → M2 others-usable → M3 chargeable → M4 team-usable; current sellable workflow is agent CAD). An issue with no stage, or staged beyond the current milestone, is a `someday` candidate, not loop work.
- **Monthly Review**: Review the `someday` set monthly; an issue deferred through two reviews is closed with a rationale comment or split into a smaller active issue.

## 9. Done Means User Flow Completed, Not Module Exists
- **Completion criterion**: A feature is done only when a user can complete the whole flow in Studio — entry point visible, steps connected, result visible and undoable. A kernel/SDK module existing, exporting, or passing unit tests is NOT done by itself.
- **No unconnected exports**: Do not add a new public export/module without a consumer. Every new module must land with its Studio entry point and flow connection in the same change, or state the explicit exception (e.g. CLI/MCP-only surface, staged rollout with a tracking issue) in the PR body.
- **Flow-unit QA**: QA must include end-to-end flow cases (e.g. insert part → place → mate → joint motion → interference/BOM; new document → sketch → solid → assembly → drawing → export), not only feature-unit checks. A flow that breaks mid-way is a FAIL even if each unit passes alone.
- **Visual judgment**: Numeric results (interference volume, DOF, BOM rows) never substitute for looking at the screen. FAIL states and sample initial states need a screenshot and a visual note (parts overlapping, edges crossing faces, broken shapes). A numeric PASS with a visibly wrong screen is a FAIL/observation.
- **Registration**: New FAILs found in QA are reported as registration candidates and filed in a user-present batch; they must not accumulate silently in local files.

## 10. Structural Engineering, Spec Lock-In & Core Quality Gates
- **Command SSOT First**: Never hardcode create/re-edit field units, bounds, or gizmo handles separately in `Hud.tsx`, `NodeEditor.tsx`, or `historyEditGizmo.ts`. Declare every modeling command's canonical fields, units, bounds (`min`/`max`/`zeroNeutral`/`signedOffset`), required create/re-edit handles & wrapper (`reeditGizmo`), and localized undo label first in `apps/cad-studio/src/app/commandSpecRegistry.ts` (**Phase 2: 40 commands** — 12 Core + 9 Sheet Metal + 4 Surface + 5 Plastics + 5 Structural Frames + 5 Secondary Modeling) and keep `apps/cad-studio/test/command-spec-parity.test.ts` at 100% PASS.
- **Session Controller Modularity**: Never grow `apps/cad-studio/src/app/controllers/useStudioSessionController.ts` back into a monolith (keep it a `<= 500`-line thin orchestrator). Place new session state and handlers in cohesive `apps/cad-studio/src/app/controllers/session/*.ts` hooks with zero circular imports.
- **5 Core Golden Flows Gate**: `apps/cad-studio/test/core-5-golden-flows.test.ts` (2D Sketch Lifecycle, 3D Solid + Parent Chamfer TNP Re-Bind, Direct Edit & Re-Edit Lifecycle, Assembly & BOM, 2D Drawing Isolation & View Alignment) MUST pass 100% on every PR before merge. Prioritize M1/M2 core modeling workflows ahead of M3/M4 Labs.
- **Real 3-Step Undo/Redo Round-Trip Gate**: Any PR adding or modifying a document commit path MUST include a real 3-step Undo/Redo round-trip test (`Before → Action → 1st Undo [exact before restored, Redo enabled] → 1st Redo [exact after restored]`) exercised against real `commitStudioModel` / `adoptStudioDocument` / history stacks — never mock `pushUndo` or `setDoc` as no-ops.
- **Fast Type-Check & UI Guardrails**: Run `pnpm --filter @barocss/cad-studio-app type-check` (`tsgo`, ~1s warm / ~11s cold; `type-check:tsc` fallback for release verification), `pnpm check:ui` (`0` raw `<input>`/`<button>` regressions), and EN/KO JSON i18n parity before pushing.
