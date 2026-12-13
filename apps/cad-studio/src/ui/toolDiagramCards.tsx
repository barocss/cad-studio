import React from 'react';

import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';

export type ToolDiagramId =
  | 'sketch'
  | 'extrude'
  | 'revolve'
  | 'sweep'
  | 'loft'
  | 'carve'
  | 'fillet'
  | 'chamfer'
  | 'shell'
  | 'hole'
  | 'mirror'
  | 'pattern'
  | 'draft'
  | 'boolean'
  | 'offset'
  | 'rib'
  | 'section';

export interface ToolDiagramCardSpec {
  id: ToolDiagramId;
  label: string;
  aliases: readonly string[];
  shortcut?: string;
  steps: readonly string[];
  stepKeys?: readonly StudioI18nKey[];
  caption: string;
}

export const TOOL_DIAGRAM_CARDS: readonly ToolDiagramCardSpec[] = [
  {
    id: 'sketch',
    label: 'Sketch',
    aliases: ['sketch', 'new sketch', '2d sketch', 'start sketch', 'edit sketch'],
    shortcut: 'S',
    steps: ['Select planar face or datum plane', 'Draw profile entities', 'Add dimensions & finish'],
    caption: '2D parametric profile on plane',
  },
  {
    id: 'extrude',
    label: 'Extrude',
    aliases: ['extrude', 'extrude boss', 'extrude cut', 'pad', 'pocket'],
    shortcut: 'E',
    steps: ['Pick closed sketch profile', 'Drag depth handle or enter mm', 'Choose Join / Cut / New'],
    caption: 'Linear push/pull along normal',
  },
  {
    id: 'revolve',
    label: 'Revolve',
    aliases: ['revolve', 'revolve boss', 'revolve cut', 'lathe', '회전'],
    shortcut: 'R',
    steps: ['Select closed sketch or planar face', 'Use boundary hinge or click straight edge axis', 'Set revolution angle (deg) & Join/Cut/New'],
    stepKeys: ['tip.revolve.step1', 'tip.revolve.step2', 'tip.revolve.step3'],
    caption: 'Sweep sketch or flat face around an axis',
  },
  {
    id: 'sweep',
    label: 'Sweep',
    aliases: ['sweep', 'pipe', 'sweep boss'],
    steps: ['Select section profile', 'Pick 2D/3D guide path', 'Confirm twist & orientation'],
    caption: 'Profile carried along path',
  },
  {
    id: 'loft',
    label: 'Loft',
    aliases: ['loft', 'lofted boss', 'blend'],
    steps: ['Select 2+ cross-section profiles', 'Optionally add guide rails', 'Set start/end tangency'],
    caption: 'Smooth blend across profiles',
  },
  {
    id: 'carve',
    label: 'Carve Solid',
    aliases: ['carve', 'carve solid', 'silhouette carve', 'multi-view carve', '조각', '다방향 조각'],
    steps: ['Sketch Front (XZ) & Side (YZ) silhouettes', 'Optionally add Top (XY) planform', 'Intersect into live parametric 3D solid'],
    stepKeys: ['tip.carve.step1', 'tip.carve.step2', 'tip.carve.step3'],
    caption: 'Front ∩ Side ∩ Top → 3D carved solid',
  },
  {
    id: 'fillet',
    label: 'Fillet',
    aliases: ['fillet', 'edge fillet', 'round', 'variable fillet'],
    shortcut: 'F',
    steps: ['Select edges or face loops', 'Drag radius arrow or type mm', 'Apply constant or G2 smooth'],
    caption: 'Tangent arc rounding on edges',
  },
  {
    id: 'chamfer',
    label: 'Chamfer',
    aliases: ['chamfer', 'bevel', 'edge chamfer'],
    steps: ['Select sharp edges', 'Set distance or distance-angle', 'Confirm bevel'],
    caption: 'Angled planar edge bevel',
  },
  {
    id: 'shell',
    label: 'Shell',
    aliases: ['shell', 'hollow', 'thin wall'],
    steps: ['Select face(s) to remove', 'Set uniform wall thickness', 'Choose inside or outside offset'],
    caption: 'Hollow solid with uniform wall',
  },
  {
    id: 'hole',
    label: 'Hole',
    aliases: ['hole', 'drill', 'counterbore', 'countersink', 'tapped hole'],
    shortcut: 'H',
    steps: ['Pick planar placement face', 'Position center point', 'Set diameter, depth & head type'],
    caption: 'Standardized bore or tap',
  },
  {
    id: 'mirror',
    label: 'Mirror',
    aliases: ['mirror', 'mirror body', 'mirror feature', 'symmetry'],
    steps: ['Select bodies or features', 'Pick symmetry plane or face', 'Choose Merge or New body'],
    caption: 'Symmetric reflection across plane',
  },
  {
    id: 'pattern',
    label: 'Pattern',
    aliases: ['pattern', 'linear pattern', 'circular pattern', 'array', 'rectangular pattern'],
    steps: ['Select features or bodies', 'Pick direction edge or axis', 'Set instance count & spacing'],
    caption: 'Repeat instances along axis/grid',
  },
  {
    id: 'draft',
    label: 'Draft',
    aliases: ['draft', 'draft angle', 'taper'],
    steps: ['Select pull direction plane', 'Pick side faces to taper', 'Enter draft angle (deg)'],
    caption: 'Mold release face taper',
  },
  {
    id: 'boolean',
    label: 'Boolean / Combine',
    aliases: ['boolean', 'combine', 'union', 'subtract', 'intersect', 'cut'],
    steps: ['Select target body', 'Pick one or more tool bodies', 'Choose Union / Subtract / Intersect'],
    caption: 'CSG solid body combination',
  },
  {
    id: 'offset',
    label: 'Offset',
    aliases: ['offset', 'offset face', 'thicken', 'offset surface'],
    steps: ['Select faces or sketch loop', 'Drag normal offset distance', 'Flip direction if needed'],
    caption: 'Parallel surface or curve offset',
  },
  {
    id: 'rib',
    label: 'Rib',
    aliases: ['rib', 'web', 'stiffener'],
    steps: ['Select open sketch curve', 'Set rib thickness & direction', 'Extend automatically to body'],
    caption: 'Structural support wall to solid',
  },
  {
    id: 'section',
    label: 'Section / Split',
    aliases: ['section', 'section view', 'split', 'split body', 'slice'],
    steps: ['Pick cutting plane or face', 'Drag slice position along normal', 'Inspect interior or split bodies'],
    caption: 'Planar cross-section or body split',
  },
];

function normalizeKey(input: string): string {
  return input
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function findToolDiagramCard(title?: string | null): ToolDiagramCardSpec | null {
  if (!title) return null;
  const norm = normalizeKey(title);
  if (!norm) return null;

  for (const card of TOOL_DIAGRAM_CARDS) {
    if (normalizeKey(card.label) === norm) return card;
    for (const alias of card.aliases) {
      if (normalizeKey(alias) === norm) return card;
    }
  }

  for (const card of TOOL_DIAGRAM_CARDS) {
    for (const alias of card.aliases) {
      const a = normalizeKey(alias);
      if (a.length >= 4 && (norm.startsWith(`${a} `) || norm.endsWith(` ${a}`))) {
        return card;
      }
    }
  }

  return null;
}

export function ToolDiagramSvg({ id }: { id: ToolDiagramId }) {
  switch (id) {
    case 'sketch':
      return (
        <svg viewBox="0 0 120 44" className="w-full h-11" fill="none" aria-hidden="true">
          <rect x="14" y="9" width="44" height="26" rx="1.5" className="stroke-[var(--studio-accent-text)] fill-primary/15" strokeWidth="1.4" />
          <circle cx="14" cy="9" r="2" className="fill-[var(--studio-accent-text)]" />
          <circle cx="58" cy="35" r="2" className="fill-[var(--studio-accent-text)]" />
          <line x1="14" y1="40" x2="58" y2="40" className="stroke-muted-foreground" strokeWidth="1" />
          <line x1="68" y1="9" x2="106" y2="9" className="stroke-muted-foreground/50" strokeWidth="1" strokeDasharray="2 2" />
          <circle cx="88" cy="22" r="11" className="stroke-[var(--studio-accent-text)]/80" strokeWidth="1.3" strokeDasharray="3 2" />
          <circle cx="88" cy="22" r="1.8" className="fill-[var(--studio-accent-text)]" />
        </svg>
      );
    case 'extrude':
      return (
        <svg viewBox="0 0 120 44" className="w-full h-11" fill="none" aria-hidden="true">
          <polygon points="16,32 38,24 52,30 30,38" className="stroke-muted-foreground fill-muted/30" strokeWidth="1.2" />
          <path d="M58 22 H72 M68 18 L72 22 L68 26" className="stroke-[var(--studio-accent-text)]" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          <polygon points="78,16 98,9 110,14 90,21" className="stroke-[var(--studio-accent-text)] fill-primary/20" strokeWidth="1.3" />
          <polygon points="78,16 90,21 90,36 78,31" className="stroke-[var(--studio-accent-text)]/80 fill-primary/10" strokeWidth="1.2" />
          <polygon points="90,21 110,14 110,29 90,36" className="stroke-[var(--studio-accent-text)]/80 fill-primary/15" strokeWidth="1.2" />
        </svg>
      );
    case 'revolve':
      return (
        <svg viewBox="0 0 120 44" className="w-full h-11" fill="none" aria-hidden="true">
          <line x1="34" y1="6" x2="34" y2="38" className="stroke-muted-foreground" strokeWidth="1.1" strokeDasharray="3 2" />
          <rect x="38" y="12" width="12" height="20" className="stroke-[var(--studio-accent-text)] fill-primary/15" strokeWidth="1.3" />
          <path d="M56 22 H68 M64 18 L68 22 L64 26" className="stroke-[var(--studio-accent-text)]" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          <ellipse cx="92" cy="13" rx="14" ry="4.5" className="stroke-[var(--studio-accent-text)] fill-primary/15" strokeWidth="1.3" />
          <path d="M78 13 V31 C78 33.5 84.3 35.5 92 35.5 C99.7 35.5 106 33.5 106 31 V13" className="stroke-[var(--studio-accent-text)]" strokeWidth="1.3" />
        </svg>
      );
    case 'sweep':
      return (
        <svg viewBox="0 0 120 44" className="w-full h-11" fill="none" aria-hidden="true">
          <circle cx="20" cy="30" r="6" className="stroke-[var(--studio-accent-text)] fill-primary/15" strokeWidth="1.3" />
          <path d="M20 30 C36 30 38 14 54 14" className="stroke-muted-foreground" strokeWidth="1.2" strokeDasharray="3 2" />
          <path d="M62 22 H72 M69 19 L72 22 L69 25" className="stroke-[var(--studio-accent-text)]" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M78 32 C92 32 92 14 108 14" className="stroke-primary/35" strokeWidth="9" strokeLinecap="round" />
          <path d="M78 32 C92 32 92 14 108 14" className="stroke-[var(--studio-accent-text)]" strokeWidth="1.4" strokeLinecap="round" />
        </svg>
      );
    case 'loft':
      return (
        <svg viewBox="0 0 120 44" className="w-full h-11" fill="none" aria-hidden="true">
          <rect x="16" y="15" width="14" height="16" className="stroke-muted-foreground" strokeWidth="1.2" />
          <ellipse cx="52" cy="23" rx="6" ry="10" className="stroke-[var(--studio-accent-text)]" strokeWidth="1.2" />
          <path d="M30 15 L52 13 M30 31 L52 33" className="stroke-muted-foreground/60" strokeWidth="1" strokeDasharray="2 2" />
          <path d="M64 22 H73 M70 19 L73 22 L70 25" className="stroke-[var(--studio-accent-text)]" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M80 14 L106 11 C110 15 110 29 106 33 L80 30 Z" className="stroke-[var(--studio-accent-text)] fill-primary/15" strokeWidth="1.3" />
        </svg>
      );
    case 'fillet':
      return (
        <svg viewBox="0 0 120 44" className="w-full h-11" fill="none" aria-hidden="true">
          <path d="M18 35 V12 H48" className="stroke-muted-foreground" strokeWidth="1.5" />
          <circle cx="18" cy="12" r="2.2" className="fill-[var(--studio-accent-text)]" />
          <path d="M56 22 H68 M64 18 L68 22 L64 26" className="stroke-[var(--studio-accent-text)]" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M78 35 V21 Q78 12 87 12 H108" className="stroke-[var(--studio-accent-text)]" strokeWidth="1.8" strokeLinecap="round" />
          <path d="M78 21 V12 H87" className="stroke-muted-foreground/50" strokeWidth="1" strokeDasharray="2 2" />
        </svg>
      );
    case 'chamfer':
      return (
        <svg viewBox="0 0 120 44" className="w-full h-11" fill="none" aria-hidden="true">
          <path d="M18 35 V12 H48" className="stroke-muted-foreground" strokeWidth="1.5" />
          <circle cx="18" cy="12" r="2.2" className="fill-[var(--studio-accent-text)]" />
          <path d="M56 22 H68 M64 18 L68 22 L64 26" className="stroke-[var(--studio-accent-text)]" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M78 35 V22 L88 12 H108" className="stroke-[var(--studio-accent-text)]" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M78 22 V12 H88" className="stroke-muted-foreground/50" strokeWidth="1" strokeDasharray="2 2" />
        </svg>
      );
    case 'shell':
      return (
        <svg viewBox="0 0 120 44" className="w-full h-11" fill="none" aria-hidden="true">
          <rect x="16" y="10" width="32" height="24" rx="2" className="stroke-muted-foreground fill-muted/30" strokeWidth="1.3" />
          <path d="M56 22 H68 M64 18 L68 22 L64 26" className="stroke-[var(--studio-accent-text)]" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          <rect x="76" y="10" width="32" height="24" rx="2" className="stroke-[var(--studio-accent-text)] fill-primary/15" strokeWidth="1.4" />
          <rect x="81" y="10" width="22" height="19" rx="1" className="stroke-[var(--studio-accent-text)] fill-background" strokeWidth="1.2" />
        </svg>
      );
    case 'hole':
      return (
        <svg viewBox="0 0 120 44" className="w-full h-11" fill="none" aria-hidden="true">
          <rect x="20" y="12" width="80" height="24" rx="2" className="stroke-muted-foreground fill-muted/20" strokeWidth="1.2" />
          <path d="M48 12 V28 L60 33 L72 28 V12" className="stroke-[var(--studio-accent-text)] fill-background" strokeWidth="1.4" strokeLinejoin="round" />
          <line x1="60" y1="6" x2="60" y2="38" className="stroke-[var(--studio-accent-text)]/70" strokeWidth="1" strokeDasharray="3 2" />
        </svg>
      );
    case 'mirror':
      return (
        <svg viewBox="0 0 120 44" className="w-full h-11" fill="none" aria-hidden="true">
          <polygon points="22,33 48,33 48,13" className="stroke-muted-foreground fill-muted/30" strokeWidth="1.3" />
          <line x1="60" y1="6" x2="60" y2="38" className="stroke-[var(--studio-accent-text)]" strokeWidth="1.3" strokeDasharray="3 2" />
          <polygon points="98,33 72,33 72,13" className="stroke-[var(--studio-accent-text)] fill-primary/15" strokeWidth="1.3" />
        </svg>
      );
    case 'pattern':
      return (
        <svg viewBox="0 0 120 44" className="w-full h-11" fill="none" aria-hidden="true">
          <rect x="16" y="14" width="16" height="16" rx="2" className="stroke-[var(--studio-accent-text)] fill-primary/20" strokeWidth="1.4" />
          <rect x="40" y="14" width="16" height="16" rx="2" className="stroke-[var(--studio-accent-text)]/75 fill-primary/15" strokeWidth="1.2" />
          <rect x="64" y="14" width="16" height="16" rx="2" className="stroke-[var(--studio-accent-text)]/65 fill-primary/10" strokeWidth="1.2" />
          <rect x="88" y="14" width="16" height="16" rx="2" className="stroke-[var(--studio-accent-text)]/55 fill-primary/5" strokeWidth="1.2" strokeDasharray="2 2" />
        </svg>
      );
    case 'draft':
      return (
        <svg viewBox="0 0 120 44" className="w-full h-11" fill="none" aria-hidden="true">
          <rect x="18" y="12" width="28" height="22" className="stroke-muted-foreground fill-muted/25" strokeWidth="1.2" />
          <path d="M54 22 H66 M62 18 L66 22 L62 26" className="stroke-[var(--studio-accent-text)]" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          <polygon points="82,12 100,12 106,34 76,34" className="stroke-[var(--studio-accent-text)] fill-primary/15" strokeWidth="1.4" />
        </svg>
      );
    case 'boolean':
      return (
        <svg viewBox="0 0 120 44" className="w-full h-11" fill="none" aria-hidden="true">
          <circle cx="34" cy="22" r="11" className="stroke-muted-foreground fill-muted/20" strokeWidth="1.2" />
          <circle cx="46" cy="22" r="11" className="stroke-[var(--studio-accent-text)]/80 fill-primary/15" strokeWidth="1.2" />
          <path d="M62 22 H72 M69 19 L72 22 L69 25" className="stroke-[var(--studio-accent-text)]" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M88 11 A11 11 0 1 0 88 33 A11 11 0 0 1 88 11 Z" className="stroke-[var(--studio-accent-text)] fill-primary/20" strokeWidth="1.4" />
        </svg>
      );
    case 'offset':
      return (
        <svg viewBox="0 0 120 44" className="w-full h-11" fill="none" aria-hidden="true">
          <rect x="26" y="14" width="68" height="16" rx="4" className="stroke-muted-foreground" strokeWidth="1.2" />
          <rect x="18" y="8" width="84" height="28" rx="7" className="stroke-[var(--studio-accent-text)] fill-primary/10" strokeWidth="1.4" strokeDasharray="3 2" />
        </svg>
      );
    case 'rib':
      return (
        <svg viewBox="0 0 120 44" className="w-full h-11" fill="none" aria-hidden="true">
          <path d="M22 10 V34 H98" className="stroke-muted-foreground" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          <polygon points="22,16 58,34 22,34" className="stroke-[var(--studio-accent-text)] fill-primary/15" strokeWidth="1.4" strokeLinejoin="round" />
        </svg>
      );
    case 'section':
      return (
        <svg viewBox="0 0 120 44" className="w-full h-11" fill="none" aria-hidden="true">
          <rect x="22" y="10" width="76" height="24" rx="2" className="stroke-muted-foreground fill-muted/20" strokeWidth="1.2" />
          <line x1="60" y1="5" x2="60" y2="39" className="stroke-[var(--studio-accent-text)]" strokeWidth="1.6" strokeDasharray="3 2" />
          <rect x="22" y="10" width="38" height="24" rx="2" className="stroke-[var(--studio-accent-text)] fill-primary/15" strokeWidth="1.3" />
        </svg>
      );
    case 'carve':
      return (
        <svg viewBox="0 0 120 44" className="w-full h-11" fill="none" aria-hidden="true">
          {/* Front XZ silhouette */}
          <path d="M10 31 H34 C33 21 28 14 22 14 C16 14 11 21 10 31 Z" className="stroke-muted-foreground fill-muted/25" strokeWidth="1.2" />
          <text x="22" y="39" textAnchor="middle" className="fill-muted-foreground text-[6px]">XZ</text>
          {/* Intersect glyph */}
          <text x="41" y="25" textAnchor="middle" className="fill-[var(--studio-accent-text)] text-[9px] font-semibold">∩</text>
          {/* Side YZ silhouette */}
          <path d="M48 31 H68 C67 22 63 14 58 14 C53 14 49 22 48 31 Z" className="stroke-muted-foreground fill-muted/25" strokeWidth="1.2" />
          <text x="58" y="39" textAnchor="middle" className="fill-muted-foreground text-[6px]">YZ</text>
          {/* Arrow -> Carved 3D Solid */}
          <path d="M74 22 H83 M80 19 L83 22 L80 25" className="stroke-[var(--studio-accent-text)]" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
          <path d="M90 30 Q91 16 101 13 Q111 16 112 30 Q101 34 90 30 Z" className="stroke-[var(--studio-accent-text)] fill-primary/25" strokeWidth="1.4" />
          <path d="M92 24 Q101 20 110 24" className="stroke-[var(--studio-accent-text)]/70" strokeWidth="1" strokeDasharray="2 2" />
        </svg>
      );
  }
}

export function ToolDiagramHoverBlock({ card }: { card: ToolDiagramCardSpec }) {
  const t = useStudioT();
  return (
    <div className="mt-1.5 pt-1.5 border-t border-border/60 space-y-1.5">
      <div className="rounded bg-muted/40 border border-border/50 px-1.5 py-1">
        <ToolDiagramSvg id={card.id} />
      </div>
      <ol className="space-y-0.5 text-[10px] leading-snug text-muted-foreground list-decimal list-inside">
        {card.steps.map((step, idx) => (
          <li key={idx}>{card.stepKeys?.[idx] ? t(card.stepKeys[idx]) : step}</li>
        ))}
      </ol>
    </div>
  );
}
