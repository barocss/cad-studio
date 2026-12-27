// One tooltip for the whole app: any element with `data-tip` (its name) shows a card beside it after a
// short hover, with `data-tip-key` (its shortcut), `data-tip-desc` (what it does) and `data-tip-off` (why
// it cannot run now). Placed to the right of the left rail, below everything else. (G12f: drawn with shadcn's
// Tooltip — Radix's placement, kept inside the window — anchored on the hovered element's box; still one layer
// listening for hovers, so no element carries a tooltip of its own.)
import { useEffect, useId, useState } from 'react';
import { flushSync } from 'react-dom';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { ShortcutKeys } from './atoms';
import type * as ToolDiagramCardsModule from './toolDiagramCards';
import { useStudioT } from '../i18n/StudioLocaleContext';

let cachedDiagramModule: typeof ToolDiagramCardsModule | null = null;
let diagramModulePromise: Promise<typeof ToolDiagramCardsModule> | null = null;
function loadToolDiagramCards(): Promise<typeof ToolDiagramCardsModule> {
  if (cachedDiagramModule) return Promise.resolve(cachedDiagramModule);
  if (!diagramModulePromise) {
    diagramModulePromise = import('./toolDiagramCards').then(mod => {
      cachedDiagramModule = mod;
      return mod;
    });
  }
  return diagramModulePromise;
}

interface Tip {
  title: string;
  key?: string;
  desc?: string;
  off?: string;
  prereq?: string;
  ready?: boolean;
  cta?: string;
  noDiagram?: boolean;
  box: DOMRect;
  side: 'left' | 'right' | 'bottom';
}

export interface TooltipRectLike {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
  readonly width: number;
  readonly height: number;
}

export interface TooltipPlacement {
  readonly box: { readonly left: number; readonly top: number; readonly width: number; readonly height: number };
  readonly side: Tip['side'];
}

const PORTAL_TOOLTIP_MAX_WIDTH_PX = 296;
const LEFT_RAIL_MAX_X_PX = 80;
const RIBBON_TOOLTIP_BOTTOM_GAP_PX = 4;

/**
 * Computes the floating anchor box and preferred side for the shared hover tooltip.
 * Items inside a portaled ribbon dropdown (`[data-ribbon-portal="true"]`) anchor to the
 * menu's horizontal edges so the card opens cleanly beside the menu instead of covering
 * sibling commands underneath.
 */
export function computeTooltipPlacement(args: {
  readonly rawBox: TooltipRectLike;
  readonly portalMenuBox?: TooltipRectLike | null;
  readonly ribbonBottom?: number | null;
  readonly viewportWidth: number;
}): TooltipPlacement {
  const { rawBox, portalMenuBox, ribbonBottom, viewportWidth } = args;
  if (portalMenuBox) {
    const fitsRight = portalMenuBox.right + PORTAL_TOOLTIP_MAX_WIDTH_PX <= viewportWidth;
    return {
      box: {
        left: portalMenuBox.left,
        top: rawBox.top,
        width: portalMenuBox.width,
        height: rawBox.height,
      },
      side: fitsRight ? 'right' : 'left',
    };
  }
  if (ribbonBottom !== null && ribbonBottom !== undefined) {
    return {
      box: {
        left: rawBox.left,
        top: rawBox.top,
        width: rawBox.width,
        height: Math.max(rawBox.height, ribbonBottom - rawBox.top + RIBBON_TOOLTIP_BOTTOM_GAP_PX),
      },
      side: 'bottom',
    };
  }
  return {
    box: {
      left: rawBox.left,
      top: rawBox.top,
      width: rawBox.width,
      height: rawBox.height,
    },
    side: rawBox.left < LEFT_RAIL_MAX_X_PX ? 'right' : 'bottom',
  };
}

export interface TooltipMenuBlockTarget {
  getAttribute(name: string): string | null;
  closest(selector: string): { querySelector(selector: string): unknown } | null;
}

/**
 * Prevents hover/focus tooltips from popping up over/behind an open ribbon dropdown menu
 * (`aria-expanded="true"` or a mounted `[data-ribbon-portal="true"]` menu).
 */
export function isTooltipBlockedByOpenMenu(
  el: TooltipMenuBlockTarget,
  hasOpenPortal: boolean,
): boolean {
  return (
    el.getAttribute('aria-expanded') === 'true'
    || Boolean(el.closest('.ribbon-split-group')?.querySelector('[aria-expanded="true"]'))
    || (hasOpenPortal && Boolean(el.closest('.command-ribbon')) && !el.closest('[data-ribbon-portal="true"]'))
  );
}

export function TooltipLayer() {
  const t = useStudioT();
  const descriptionId = useId();
  const [tip, setTip] = useState<Tip | null>(null);
  useEffect(() => {
    let timer = 0, current: HTMLElement | null = null, described: HTMLElement | null = null;
    const detach = () => {
      if (!described) return;
      const remaining = (described.getAttribute('aria-describedby') ?? '').split(/\s+/).filter(id => id && id !== descriptionId);
      if (remaining.length) described.setAttribute('aria-describedby', remaining.join(' '));
      else described.removeAttribute('aria-describedby');
      described = null;
    };
    const show = (el: HTMLElement) => {
      if (!el.isConnected) { hide(); return; }
      const rawBox = el.getBoundingClientRect();
      if (rawBox.width <= 0 || rawBox.height <= 0) { hide(); return; }
      const portalMenu = el.closest('[data-ribbon-portal="true"]');
      const ribbon = portalMenu ? null : el.closest('.command-ribbon');
      const placement = computeTooltipPlacement({
        rawBox,
        portalMenuBox: portalMenu ? portalMenu.getBoundingClientRect() : null,
        ribbonBottom: ribbon ? ribbon.getBoundingClientRect().bottom : null,
        viewportWidth: window.innerWidth,
      });
      setTip({
        title: el.dataset.tip ?? '',
        key: el.dataset.tipKey || undefined,
        desc: el.dataset.tipDesc || undefined,
        off: el.dataset.tipOff || undefined,
        prereq: el.dataset.tipPrereq || undefined,
        ready: el.dataset.tipReady === '1',
        cta: el.dataset.tipCta || undefined,
        noDiagram: el.dataset.tipNoDiagram === 'true',
        box: new DOMRect(placement.box.left, placement.box.top, placement.box.width, placement.box.height),
        side: placement.side,
      });
    };
    const isBlockedNow = (el: HTMLElement) =>
      isTooltipBlockedByOpenMenu(el, Boolean(document.querySelector('[data-ribbon-portal="true"]')));
    const focusIn = (event: FocusEvent) => {
      if (described) hide();
      const el = event.target;
      if (!(el instanceof HTMLElement) || !el.matches('[data-tip-focus]') || !el.matches(':focus-visible')) return;
      if (isBlockedNow(el)) return;
      hide();
      current = el;
      described = el;
      const previous = el.getAttribute('aria-describedby');
      el.setAttribute('aria-describedby', previous ? previous + ' ' + descriptionId : descriptionId);
      show(el);
    };
    let lastInteractionAt = 0;
    let lastInteractionX = 0;
    let lastInteractionY = 0;
    const hide = () => { detach(); current = null; window.clearTimeout(timer); setTip(null); };
    const markInteraction = (e: Event) => {
      lastInteractionAt = Date.now();
      if (e instanceof PointerEvent || e instanceof MouseEvent) {
        lastInteractionX = e.clientX;
        lastInteractionY = e.clientY;
      }
      hide();
    };
    const over = (e: MouseEvent) => {
      if (described) return;
      // Ignore synthetic mouseover fired immediately after a click/DOM transition (e.g. Finish Sketch
      // mounting Design ribbon directly under a stationary pointer — #1840, #1866).
      if (
        lastInteractionAt > 0
        && Date.now() - lastInteractionAt < 350
        && Math.hypot(e.clientX - lastInteractionX, e.clientY - lastInteractionY) < 3
      ) {
        return;
      }
      const raw = (e.target as HTMLElement | null)?.closest?.('[data-tip]') as HTMLElement | null;
      const el = raw && isBlockedNow(raw) ? null : raw;
      if (el === current) return;
      current = el; window.clearTimeout(timer); setTip(null);
      if (el) timer = window.setTimeout(() => {
        if (el.isConnected && !isBlockedNow(el)) show(el);
      }, 280);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Enter' || event.code === 'Enter' || event.code === 'NumpadEnter') {
        lastInteractionAt = Date.now();
        if (current) hide();
        return;
      }
      if (event.key !== 'Escape' || !current) return;
      // Remove the hover layer before Radix routes Escape to the active menu or dialog,
      // falling back safely if invoked during an active React render/commit lifecycle.
      try {
        flushSync(hide);
      } catch {
        hide();
      }
    };
    const focusOut = (event: FocusEvent) => { if (event.target === described) hide(); };
    const onVisibility = () => { if (document.hidden) hide(); };
    document.addEventListener('focusin', focusIn);
    document.addEventListener('focusout', focusOut);
    document.addEventListener('mouseover', over);
    document.addEventListener('pointerdown', markInteraction, true);
    document.addEventListener('click', markInteraction, true);
    document.addEventListener('mousedown', markInteraction);
    document.addEventListener('pointerleave', hide);
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('wheel', hide, { passive: true });
    window.addEventListener('scroll', hide, true);
    window.addEventListener('blur', hide);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      detach();
      document.removeEventListener('focusin', focusIn);
      document.removeEventListener('focusout', focusOut);
      document.removeEventListener('mouseover', over);
      document.removeEventListener('pointerdown', markInteraction, true);
      document.removeEventListener('click', markInteraction, true);
      document.removeEventListener('mousedown', markInteraction);
      document.removeEventListener('pointerleave', hide);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('wheel', hide);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('blur', hide);
      window.removeEventListener('keydown', onKeyDown, true);
      window.clearTimeout(timer);
    };
  }, [descriptionId]);
  const [diagramMod, setDiagramMod] = useState<typeof ToolDiagramCardsModule | null>(() => cachedDiagramModule);
  useEffect(() => {
    if (!tip || diagramMod) return;
    let alive = true;
    void loadToolDiagramCards().then(mod => { if (alive) setDiagramMod(mod); });
    return () => { alive = false; };
  }, [tip, diagramMod]);
  if (!tip) return null;
  const { box } = tip;
  const diagramCard = !tip.noDiagram && diagramMod ? diagramMod.findToolDiagramCard(tip.title) : null;
  const ToolDiagramBlock = diagramMod?.ToolDiagramHoverBlock;
  const shortcutKey = tip.key || diagramCard?.shortcut;
  return <TooltipProvider>
    <Tooltip open>
      {/* (The anchor: the hovered element's box, taking no pointer events.) */}
      <TooltipTrigger asChild><span className="tooltip-anchor" style={{ left: box.left, top: box.top, width: box.width, height: box.height }} /></TooltipTrigger>
      <TooltipContent side={tip.side} className="tooltip z-[80] pointer-events-none">
        <div id={descriptionId} className="tooltip-card">
          <div className="tooltip-head">
            <b>{tip.title}</b>
            {shortcutKey && <ShortcutKeys keys={shortcutKey} />}
            {tip.prereq
              ? <span className="tooltip-pill tooltip-pill-prereq">{tip.prereq}</span>
              : tip.ready ? <span className="tooltip-pill tooltip-pill-ready">{t('tooltip.ready')}</span> : null}
          </div>
          {tip.desc && <div className="tooltip-desc">{tip.desc}</div>}
          {diagramCard && ToolDiagramBlock && <ToolDiagramBlock card={diagramCard} />}
          {tip.off && <div className="tooltip-off">{tip.off}</div>}
          {tip.cta && <div className="tooltip-cta">{tip.cta}</div>}
        </div>
      </TooltipContent>
    </Tooltip>
  </TooltipProvider>;
}
