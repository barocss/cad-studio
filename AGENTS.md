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
- **Zero Third-Party Trademarks**: `git grep -niE 'figma|solidworks|fusion360|shapr|plasticity'` must return `0` in filenames, symbols, CSS, `data-*`, and UI copy.

## 6. Production Service Worker & Lazy Chunk Safety
- Service workers MUST enforce strict MIME guards before caching/serving static assets (never cache `text/html` SPA fallbacks under `.js`/`.css`/`.wasm` URLs) and fetch navigation HTML with `{ cache: 'no-store' }`.
- `vite:preloadError` handlers MUST only call `event.preventDefault()` when a reload is actually triggered; otherwise let the error propagate rather than resolving `React.lazy` to `undefined`.
