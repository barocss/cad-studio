/**
 * Studio Enclosure Hardware Library & Multilingual Search Aliases (#1501).
 *
 * Registers a built-in `Hex Standoff` (`육각 스탠드오프`) part with M2.5 / M3 / M4
 * variants, provides Korean/English search aliases (`스탠드오프`, `스페이서`, `spacer`,
 * `hex standoff`, `육각 스탠드오프`, `기판 지지대`), and resolves BOM `spec` (`규격`)
 * labels for PCB / Hex standoffs so BOM rows never display `—`.
 */
import { registerLibrary, libraryEntry } from '@barocss/cad-model/library/libraries';

export const ENCLOSURE_HARDWARE_LIBRARY_ID = 'enclosure-hardware';

export const ENCLOSURE_HARDWARE_MANIFEST = {
  format: 'barocss-cad-library',
  version: 1,
  id: ENCLOSURE_HARDWARE_LIBRARY_ID,
  name: 'Enclosure Hardware (Standoffs & Spacers)',
  libraryVersion: '1.0.0',
  units: 'mm',
  license: 'CC0-1.0',
  provenance:
    'Parametric hex PCB standoffs and spacers for electronic enclosures (M2.5 / M3 / M4 metric across-flats estimates).',
  parts: [
    {
      id: 'hex-standoff',
      name: 'Hex Standoff M3 (육각 스탠드오프)',
      category: 'enclosure',
      simplified: true,
      description:
        'Hexagonal PCB standoff / spacer (female-female M2.5/M3/M4, across-flats hex prism with through-bore). 스탠드오프 · 스페이서 · 기판 지지대.',
      parameters: {
        d: {
          value: 3,
          unit: 'mm',
          source: 'nominal metric thread size',
          description: 'thread size',
        },
        bore: {
          value: 2.5,
          unit: 'mm',
          estimate: true,
          source: 'tapping drill estimate for M3 hex standoff',
          description: 'bore diameter',
        },
        af: {
          value: 5.5,
          unit: 'mm',
          estimate: true,
          source: 'standard metric hex across-flats estimate',
          description: 'across flats',
        },
        h: {
          value: 8,
          unit: 'mm',
          min: 2,
          max: 60,
          source: 'board elevation height',
          description: 'standoff length',
        },
      },
      variants: [
        { id: 'M2.5-L6', name: 'M2.5 × L6', values: { d: 2.5, bore: 2.05, af: 5.0, h: 6 } },
        { id: 'M3-L6', name: 'M3 × L6', values: { d: 3, bore: 2.5, af: 5.5, h: 6 } },
        { id: 'M3-L8', name: 'M3 × L8', values: { d: 3, bore: 2.5, af: 5.5, h: 8 } },
        { id: 'M3-L10', name: 'M3 × L10', values: { d: 3, bore: 2.5, af: 5.5, h: 10 } },
        { id: 'M4-L10', name: 'M4 × L10', values: { d: 4, bore: 3.3, af: 7.0, h: 10 } },
      ],
      recipe: [
        {
          id: 'hex',
          kind: 'sketch',
          profile: 'polygon',
          points: [
            [{ expr: 'af / 1.73205' }, 0],
            [{ expr: 'af / 3.4641' }, { expr: 'af / 2' }],
            [{ expr: '-af / 3.4641' }, { expr: 'af / 2' }],
            [{ expr: '-af / 1.73205' }, 0],
            [{ expr: '-af / 3.4641' }, { expr: '-af / 2' }],
            [{ expr: 'af / 3.4641' }, { expr: '-af / 2' }],
          ],
        },
        {
          id: 'body',
          kind: 'extrude',
          sketch: 'hex',
          height: { expr: 'h' },
        },
        {
          id: 'boreHole',
          kind: 'hole',
          target: 'body',
          center: [0, 0],
          diameter: { expr: 'bore' },
          through: true,
        },
      ],
      tags: ['standoff', 'hex', 'hex standoff', 'spacer', 'pcb', '스탠드오프', '육각 스탠드오프', '스페이서', '기판 지지대'],
    },
  ],
} as const;

let registered = false;

/** Registers the built-in Studio Enclosure Hardware library once (idempotent). */
export function ensureEnclosureHardwareCatalogRegistered(): void {
  if (registered && libraryEntry(ENCLOSURE_HARDWARE_LIBRARY_ID)) return;
  try {
    registerLibrary(ENCLOSURE_HARDWARE_MANIFEST, 'built-in');
    registered = true;
  } catch {
    // Ignore if already registered or schema differs in isolated test harness
  }
}

const PART_SEARCH_ALIASES: Readonly<Record<string, readonly string[]>> = Object.freeze({
  'pcb-standoff': ['스탠드오프', '스페이서', '기판 지지대', 'spacer', 'standoff', 'pcb standoff', 'm3'],
  'hex-standoff': ['스탠드오프', '육각 스탠드오프', '스페이서', '기판 지지대', 'spacer', 'hex', 'hex standoff', 'standoff', 'm3'],
  'screw-boss': ['스크류 보스', '보스', 'boss'],
  'heat-set-insert': ['인서트', '열압입 인서트', 'insert'],
});

/**
 * Multilingual search matcher for LibraryPanel parts, including Korean aliases
 * (`스탠드오프`, `스페이서`, `육각 스탠드오프`, `기판 지지대`) and `spacer`/`hex`.
 */
export function matchesLibraryPartQuery(
  part: { readonly id: string; readonly name: string; readonly description?: string; readonly tags?: readonly string[] },
  libraryName: string,
  normalizedQuery: string,
): boolean {
  if (!normalizedQuery) return true;
  if (
    part.name.toLowerCase().includes(normalizedQuery)
    || part.id.toLowerCase().includes(normalizedQuery)
    || (part.description ?? '').toLowerCase().includes(normalizedQuery)
    || libraryName.toLowerCase().includes(normalizedQuery)
  ) {
    return true;
  }
  if (part.tags?.some(tag => tag.toLowerCase().includes(normalizedQuery))) {
    return true;
  }
  const aliases = PART_SEARCH_ALIASES[part.id];
  if (aliases?.some(alias => alias.toLowerCase().includes(normalizedQuery))) {
    return true;
  }
  return false;
}

/**
 * Resolves a human-readable BOM `spec` (`규격`) string for library/standoff parts
 * when `@barocss/cad-model`'s `line.row` and `line.catalogue` are empty (#1501).
 */
export function resolveBomSpecFallback(line: {
  readonly item: string;
  readonly row?: string | null;
  readonly catalogue?: string | null;
  readonly size?: string | null;
  readonly source?: string | null;
}): string {
  const direct = [line.row, line.catalogue].filter(Boolean).join(' · ');
  if (direct) return direct;
  const src = line.source ?? '';
  const item = line.item ?? '';
  // e.g. source "enclosure-hardware / hex-standoff · M3-L8" or item "Hex Standoff M3 (육각 스탠드오프) M3-L8"
  const hexMatch = /(M\d+(?:\.\d+)?)[-×x\s]+L(\d+(?:\.\d+)?)/i.exec(`${item} ${src}`);
  if (hexMatch && /hex|육각/i.test(`${item} ${src}`)) {
    return `${hexMatch[1].toUpperCase()} Hex × L${hexMatch[2]}`;
  }
  if (/pcb\s*standoff|standoff|스탠드오프/i.test(`${item} ${src}`)) {
    const mSize = /\b(M\d+(?:\.\d+)?)\b/i.exec(`${item} ${src}`);
    const heightMatch = /\b(\d+(?:\.\d+)?)\s*mm\b/i.exec(line.size ?? '');
    if (mSize) {
      return `${mSize[1].toUpperCase()} × L${heightMatch ? heightMatch[1] : '6'}`;
    }
    return line.size || 'M3 × L6';
  }
  return '—';
}
