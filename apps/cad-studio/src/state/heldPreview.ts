import { HUD_BUSY_HOLD_MS, HUD_DRAG_BUSY_HOLD_MS, HUD_IN_HUD_BUSY_HOLD_MS, holdHudPreview, type HudPreview, type HudPreviewHold } from '../app/hudPreviewHold';
import type { Active } from '../app/commandState';
import { createValueStore, type ValueStore } from './valueStore';

// A viewport drag can open the HUD after pointerdown.
let heldOutsideHud = false;
let heldInsideHud = false;
let hudInteractionHoldUntil = 0;
const pointerListeners = new Set<() => void>();
const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
const notifyListeners = () => { for (const l of pointerListeners) l(); };
const setHeld = (nextOutside: boolean, nextInside = false) => {
  if (nextOutside === heldOutsideHud && nextInside === heldInsideHud) return;
  heldOutsideHud = nextOutside;
  heldInsideHud = nextInside;
  notifyListeners();
};

/** Mark a recent in-HUD edit (stepper click, slider drag, typing) so brief `< 250ms` previews never flash `'busy'`. */
export function markHudInteraction(at = now()): void {
  hudInteractionHoldUntil = Math.max(hudInteractionHoldUntil, at + HUD_IN_HUD_BUSY_HOLD_MS);
}

/** Reset the in-HUD interaction hold window (primarily for deterministic unit tests). */
export function clearHudInteraction(): void {
  heldInsideHud = false;
  hudInteractionHoldUntil = 0;
}

/** True when an in-HUD interaction is within its `250 ms` zero-flicker hold window. */
export function isHudInteractionHolding(at = now()): boolean {
  return heldInsideHud || at < hudInteractionHoldUntil;
}

if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
  const up = () => setHeld(false, false);
  const isInsideHud = (target: EventTarget | null) => target instanceof Element && Boolean(target.closest('.hud'));
  window.addEventListener('pointerdown', event => {
    const inside = isInsideHud(event.target);
    if (inside) markHudInteraction();
    setHeld(!inside, inside);
  }, true);
  window.addEventListener('input', event => {
    if (isInsideHud(event.target)) markHudInteraction();
  }, true);
  window.addEventListener('keydown', event => {
    if (isInsideHud(event.target)) markHudInteraction();
  }, true);
  window.addEventListener('pointerup', up, true);
  window.addEventListener('pointercancel', up, true);
  window.addEventListener('blur', up);
}
/** True while a pointer button is held down outside the HUD, false once it is released. */
export const pointerHeldOutsideHud = () => heldOutsideHud;

// Placement can follow a hovering pointer without a pressed button. Only the exact busy update published
// by the placement handler may hold its predecessor. Typing or fixing the position publishes a different update.
const hoverUpdates = new WeakSet<Active>();
export function placementHoverUpdate(next: Active): Active {
  hoverUpdates.add(next);
  return next;
}

const stores = new WeakMap<ValueStore<Active | null>, ValueStore<HudPreviewHold | null>>();

/**
 * The one presented preview state of the running command (see holdHudPreview), shared by everything that shows it —
 * the HUD's badge, notice and Apply look, the viewport's refusal callout and the Place on face indicator — so they agree
 * and none of them flips on a pointer-driven or in-HUD per-edit busy. One store per command store; it re-reads on each
 * command change, pointer press / release and when a held busy runs out. Display only: guards keep reading `active.preview`.
 */
export function heldPreviewOf(activeStore: ValueStore<Active | null>): ValueStore<HudPreviewHold | null> {
  const known = stores.get(activeStore);
  if (known) return known;
  const held = createValueStore<HudPreviewHold | null>(null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const sync = () => {
    const a = activeStore.get(), at = now();
    const inHudHolding = Boolean(a && !a.placing && isHudInteractionHolding(at));
    const holding = Boolean(a && (heldOutsideHud || hoverUpdates.has(a) || inHudHolding));
    const delay = heldOutsideHud ? HUD_DRAG_BUSY_HOLD_MS : inHudHolding ? HUD_IN_HUD_BUSY_HOLD_MS : HUD_BUSY_HOLD_MS;
    const next = a ? holdHudPreview(held.get(), a.cmd, a.ctx, a.preview, holding, at, delay, a.preview === 'busy' ? undefined : a) : null;
    held.set(next);
    if (timer !== undefined) { clearTimeout(timer); timer = undefined; }
    // (Still unanswered after the hold: show "evaluating…".)
    if (next && next.busySince !== null && next.shown !== 'busy')
      timer = setTimeout(() => { timer = undefined; sync(); }, Math.max(0, delay - (now() - next.busySince)) + 1);
  };
  sync();
  activeStore.subscribe(sync);
  if (typeof window !== 'undefined') pointerListeners.add(sync);
  stores.set(activeStore, held);
  return held;
}

/** The preview `active` presents through `hold`: the held state when it belongs to this command, else the real one. */
export function presentedPreview(active: Active, hold: HudPreviewHold | null): HudPreview {
  return hold && hold.cmd === active.cmd && hold.ctx === active.ctx ? hold.shown : active.preview;
}

/** The command as last answered while its busy is held, else null (its real state is shown). */
export function heldAnswer(active: Active, hold: HudPreviewHold | null): Active | null {
  return hold && hold.cmd === active.cmd && hold.ctx === active.ctx && hold.shown !== active.preview && hold.answer ? hold.answer : null;
}

/**
 * `active` as presented: its current values with the held preview state and, while held, the last answer's error (a
 * hover move clears the error with each busy). The same object when nothing is held. For display only.
 */
export function presentedActive(active: Active, hold: HudPreviewHold | null): Active {
  const preview = presentedPreview(active, hold);
  if (preview === active.preview) return active;
  const answer = heldAnswer(active, hold);
  return {
    ...active,
    preview,
    error: preview === 'error' ? answer?.error ?? active.error : active.error,
    extrudeResult: active.extrudeResult ?? (preview === 'ok' ? answer?.extrudeResult : undefined),
    filletScope: active.filletScope ?? (preview === 'ok' ? answer?.filletScope : undefined),
    chamferScope: active.chamferScope ?? (preview === 'ok' ? answer?.chamferScope : undefined),
    flangeFlatWarning: active.flangeFlatWarning ?? (preview === 'ok' ? answer?.flangeFlatWarning : undefined),
  };
}
