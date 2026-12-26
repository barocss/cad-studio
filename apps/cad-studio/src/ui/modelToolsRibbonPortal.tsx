import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import { commands, type Command } from '@barocss/cad-model/app';
import { resolveStudioCommand } from '../app/directFaceRevolve';
import { FRAME_MITER_COMMAND } from '../app/frameStudioCommands';
import { type DesignRibbonDomainId } from '../app/designRibbonDomains';
import { PROJECT_TO_SKETCH } from '../app/materialFootprint';
import { SKETCH_AT_MIDPOINT } from '../app/midpointSketch';
import { SKETCH3D_COMMAND } from '../skeleton/useSkeletonEditor';
import { FRAME_CUT_LIST_COMMAND, MESH_REPAIR_COMMAND, SHEET_FLAT_PATTERN_COMMAND, SHEET_UNFOLD_3D_COMMAND, SOLID_TO_MESH_COMMAND, SUBD_TO_NURBS_COMMAND } from '../app/studioConstants';
import type { SketchTool } from '../viewport/Viewport';
import type { StudioI18nKey, StudioLocale } from '../i18n/studioI18n';
import {
  getPlasticSplitHeader,
  resolveBoreOverlayClearOfViewCube,
  type PlasticSplitSectionKey,
} from '../features/plastic/plasticWorkspacePolish';
import {
  isImeComposingEvent,
  reducePartsDropdownState,
  resolvePartsDropdownKeyboardAction,
  resolvePartsFloatingClearOfViewCube,
  type PartsDropdownId,
} from '../features/parts/partsOverlayAndDropdownGuards';

export const DOMAIN_I18N_KEY: Readonly<Partial<Record<DesignRibbonDomainId, StudioI18nKey>>> = Object.freeze({
  solid: 'ribbon.solid',
  surface: 'ribbon.surface',
  sheet: 'ribbon.sheet',
  plastic: 'ribbon.plastic',
  mesh: 'ribbon.mesh',
  parts: 'ribbon.parts',
  frames: 'ribbon.frames',
  subd: 'ribbon.subd',
});

export const DOMAIN_DESC_I18N_KEY: Readonly<Partial<Record<DesignRibbonDomainId, StudioI18nKey>>> = Object.freeze({
  solid: 'ribbon.domainDesc.solid',
  surface: 'ribbon.domainDesc.surface',
  sheet: 'ribbon.domainDesc.sheet',
  plastic: 'ribbon.domainDesc.plastic',
  mesh: 'ribbon.domainDesc.mesh',
  parts: 'ribbon.domainDesc.parts',
  frames: 'ribbon.domainDesc.frames',
  subd: 'ribbon.domainDesc.subd',
});

export const RIBBON_GROUP_I18N_KEY: Readonly<Record<string, StudioI18nKey>> = Object.freeze({
  Create: 'ribbon.group.create',
  Edit: 'ribbon.group.edit',
  Detail: 'ribbon.group.detail',
  Base: 'ribbon.group.base',
  Bend: 'ribbon.group.bend',
  Form: 'ribbon.group.form',
  Joinery: 'ribbon.group.joinery',
  Unfold: 'ribbon.group.unfold',
  Enclosure: 'ribbon.group.enclosure',
  Openings: 'ribbon.group.openings',
  Reverse: 'ribbon.group.reverse',
  'Print Prep': 'ribbon.group.printPrep',
  Sketch: 'ribbon.group.sketch',
  Members: 'ribbon.group.members',
  Connections: 'ribbon.group.connections',
  Output: 'ribbon.group.output',
  Primitives: 'ribbon.group.primitives',
});

export const SPLIT_SECTION_TITLE_I18N_KEY: Readonly<Record<string, StudioI18nKey>> = Object.freeze({
  sketch: 'ribbon.splitSection.sketchCurves',
  extrude: 'cmd.extrude',
  loft: 'ribbon.splitSection.loftTurn',
  sweep: 'ribbon.splitSection.sweepPipe',
  fillet: 'ribbon.splitSection.filletRound',
  'face-edit': 'ribbon.splitSection.directFaceEdit',
  transform: 'ribbon.splitSection.moveAlign',
  'surface-sweep-split': 'ribbon.splitSection.surfaceCreate',
  'surface-create-split': 'ribbon.splitSection.surfaceCreate',
  'surface-patch-split': 'ribbon.splitSection.surfacePatch',
  'surface-blend-split': 'ribbon.splitSection.surfaceBlend',
  'surface-trim-split': 'ribbon.splitSection.surfaceTrim',
  'surface-sew-split': 'ribbon.splitSection.surfaceSew',
  'surface-solidify-split': 'ribbon.splitSection.surfaceSolidify',
  'sheet-flange-split': 'ribbon.splitSection.sheetFlange',
  'sheet-bend-split': 'ribbon.splitSection.sheetBend',
  'sheet-gusset-split': 'ribbon.splitSection.sheetGusset',
  'sheet-stamp-split': 'ribbon.splitSection.sheetStamp',
  'sheet-punch-split': 'ribbon.splitSection.sheetPunch',
  'sheet-joinery-split': 'ribbon.splitSection.sheetJoinery',
  'mesh-convert-split': 'ribbon.splitSection.meshReverse',
  'mesh-lattice-split': 'ribbon.splitSection.meshLattice',
  'solid-rib': 'ribbon.section.ribWeb',
  'parts-gear': 'parts.header.gears',
  'parts-drive': 'parts.header.drives',
  'parts-shaft': 'parts.header.shaftAndHub',
  'parts-bearing': 'parts.header.bearingsAndPins',
  'parts-fastener': 'parts.header.fastenersAndAnchors',
  'parts-handles': 'parts.header.knobsAndHandwheels',
  'parts-mounts': 'parts.header.mountsFlangesCollars',
  'parts-springs': 'parts.header.springs',
  'parts-cam': 'parts.header.cam',
  'parts-indexing': 'parts.header.indexingWheels',
  'parts-linkages': 'parts.header.linkagesCouplings',
});


const PLASTIC_SECTION_MAP: Readonly<Record<string, PlasticSplitSectionKey>> = Object.freeze({
  'solid-rib': 'ribs',
  'plastic-ribs-split': 'ribs',
  'plastic-bosses-split': 'bosses',
  'plastic-snap-fits-split': 'snapFits',
  'plastic-vents-split': 'vents',
  'plastic-cutouts-split': 'cutouts',
  'plastic-connectors-split': 'connectors',
  'plastic-text-relief-split': 'textRelief',
});

export function resolvePlasticSplitSectionTitle(sectionId: string, locale: StudioLocale): string | null {
  const key = PLASTIC_SECTION_MAP[sectionId];
  return key ? getPlasticSplitHeader(key, locale) : null;
}

export const SKETCH_LAUNCH_FEATURE_IDS = ['extrude', 'thin-extrude', 'revolve', 'loft', 'sweep-curve'] as const;
export const RIBBON_EXTRA_COMMANDS: readonly Command[] = [
  SKETCH3D_COMMAND,
  PROJECT_TO_SKETCH,
  SKETCH_AT_MIDPOINT,
  SHEET_UNFOLD_3D_COMMAND,
  SHEET_FLAT_PATTERN_COMMAND,
  FRAME_CUT_LIST_COMMAND,
  FRAME_MITER_COMMAND,
  SOLID_TO_MESH_COMMAND,
  MESH_REPAIR_COMMAND,
  SUBD_TO_NURBS_COMMAND,
];
export const SKETCH_LAUNCH_FEATURES = SKETCH_LAUNCH_FEATURE_IDS
  .map(id => commands.find(c => c.id === id))
  .filter((c): c is Command => Boolean(c))
  .map(resolveStudioCommand);

export const SKETCH_TOOL_SHORT_LABEL: Record<SketchTool, string> = {
  rectangle: 'Rect',
  circle: 'Circle',
  polygon: 'Line',
  arc: 'Arc',
  carc: 'Ctr Arc',
  slot: 'Slot',
  ellipse: 'Ellipse',
  spline: 'Spline',
  bezier: 'Bézier',
  'equation-curve': 'Equation',
  text: 'Text',
  band: 'Band',
  trim: 'Trim',
  extend: 'Extend',
  split: 'Split',
  select: 'Select',
  dimension: 'Dim',
};

export const SKETCH_CREATE_SHORT_LABEL: Record<(typeof SKETCH_LAUNCH_FEATURE_IDS)[number], string> = {
  extrude: 'Extrude',
  'thin-extrude': 'Thin',
  revolve: 'Revolve',
  loft: 'Loft',
  'sweep-curve': 'Sweep',
};


export const PORTAL_VIEWPORT_MARGIN_PX = 8;
export const PORTAL_ANCHOR_GAP_PX = 5;
export const PORTAL_DEFAULT_WIDTH_PX = 240;
export const RIBBON_SCROLL_STEP_PX = 260;
export const RIBBON_OVERFLOW_TOLERANCE_PX = 2;
export const INITIAL_RIBBON_SCROLL_STATE = { canLeft: false, canRight: false } as const;
export const useIsomorphicLayoutEffect = typeof document !== 'undefined' ? useLayoutEffect : useEffect;

export interface RibbonPortalPosition {
  readonly top: number;
  readonly left: number;
  readonly maxHeight: number;
}

export const DEFAULT_PORTAL_POS: RibbonPortalPosition = {
  top: 0,
  left: PORTAL_VIEWPORT_MARGIN_PX,
  maxHeight: 420,
};

export function computePortalPosition(
  anchor: HTMLElement | null,
  menuWidth: number,
  align: 'left' | 'right',
): RibbonPortalPosition {
  if (!anchor || typeof window === 'undefined') return DEFAULT_PORTAL_POS;
  const rect = anchor.getBoundingClientRect();
  const top = Math.round(rect.bottom + PORTAL_ANCHOR_GAP_PX);
  const preferredLeft = align === 'right' ? rect.right - menuWidth : rect.left;
  const maxLeft = Math.max(PORTAL_VIEWPORT_MARGIN_PX, window.innerWidth - menuWidth - PORTAL_VIEWPORT_MARGIN_PX);
  const left = Math.round(Math.max(PORTAL_VIEWPORT_MARGIN_PX, Math.min(preferredLeft, maxLeft)));
  const maxHeight = Math.max(
    180,
    Math.min(Math.round(window.innerHeight * 0.62), Math.round(window.innerHeight - top - 12)),
  );
  const viewCubeLeft = window.innerWidth - 136;
  let safeLeft = left;
  if (menuWidth > 0 && viewCubeLeft > menuWidth + 24) {
    const partsSafe = resolvePartsFloatingClearOfViewCube(
      { x: left, y: top, width: menuWidth, height: Math.max(40, maxHeight) },
      { x: viewCubeLeft, y: 56, width: 120, height: 120 },
    );
    const boreSafe = resolveBoreOverlayClearOfViewCube(
      { x: partsSafe.box.x, y: top, width: menuWidth, height: Math.max(40, maxHeight) },
      { x: viewCubeLeft, y: 56, width: 120, height: 120 },
    );
    safeLeft = Math.round(Math.max(PORTAL_VIEWPORT_MARGIN_PX, boreSafe.rect.x));
  }
  return { top, left: safeLeft, maxHeight };
}

export interface RibbonFlyoutPortalProps {
  open: boolean;
  anchorRef: RefObject<HTMLElement | null>;
  align?: 'left' | 'right';
  className: string;
  ariaLabel: string;
  partsMenuId?: Exclude<PartsDropdownId, null>;
  onClose?: () => void;
  children: ReactNode;
}

export function RibbonFlyoutPortal({ open, anchorRef, align = 'left', className, ariaLabel, partsMenuId = 'gears', onClose, children }: RibbonFlyoutPortalProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<RibbonPortalPosition>(() =>
    computePortalPosition(anchorRef.current, PORTAL_DEFAULT_WIDTH_PX, align),
  );

  useIsomorphicLayoutEffect(() => {
    if (!open) return;
    const width = menuRef.current?.offsetWidth || PORTAL_DEFAULT_WIDTH_PX;
    setPos(computePortalPosition(anchorRef.current, width, align));
  }, [open, anchorRef, align]);

  useEffect(() => {
    if (!open || !onClose || typeof window === 'undefined') return;
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (isImeComposingEvent(ev)) return;
      const action = resolvePartsDropdownKeyboardAction(ev, partsMenuId);
      if (action && reducePartsDropdownState(partsMenuId, action) === null) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose, partsMenuId]);

  if (!open) return null;

  const content = (
    <div
      ref={menuRef}
      data-ribbon-portal="true"
      className={`ribbon-portal-menu ${className}`}
      role="group"
      aria-label={ariaLabel}
      style={typeof document !== 'undefined' ? { top: pos.top, left: pos.left, maxHeight: pos.maxHeight } : undefined}
    >
      {children}
    </div>
  );

  if (typeof document === 'undefined') return content;
  return createPortal(content, document.body);
}
