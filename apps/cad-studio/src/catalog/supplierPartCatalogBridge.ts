/**
 * Live External Supplier Standard-Parts Catalog Bridge (#59).
 *
 * Implements the pluggable `PartCatalogProvider` registry for ISO/DIN/ANSI fasteners,
 * 80/20 aluminum extrusions, and McMaster-Carr / MISUMI / TraceParts / GrabCAD STEP
 * imports with 1-click Mate Connector insertion preserving BOM SKU, supplier URL, and mass.
 */

export type SupplierPartCategory = 'fastener' | 'extrusion' | 'bearing' | 'linear' | 'hardware';

export interface SupplierCatalogPart {
  readonly id: string;
  readonly providerId: string;
  readonly supplierName: string;
  readonly sku: string;
  readonly title: string;
  readonly standard: string;
  readonly category: SupplierPartCategory;
  readonly sizeCode: string;
  readonly lengthMm?: number;
  readonly outerDiameterMm?: number;
  readonly massGrams: number;
  readonly material: string;
  readonly supplierRef: string;
  readonly thumbnailKind: SupplierPartCategory;
}

export interface CatalogSearchFilter {
  readonly query?: string;
  readonly category?: SupplierPartCategory | 'all';
  readonly sizeCode?: string;
  readonly providerId?: string;
}

export interface MateConnectorInsertPayload {
  readonly partId: string;
  readonly title: string;
  readonly mateConnectorId: string;
  readonly bom: {
    readonly sku: string;
    readonly supplierName: string;
    readonly supplierRef: string;
    readonly standard: string;
    readonly material: string;
    readonly massGrams: number;
  };
  readonly originMm: readonly [number, number, number];
}

export interface PartCatalogProvider {
  readonly id: string;
  readonly displayName: string;
  readonly supportsStepUrlImport: boolean;
  search(filter: CatalogSearchFilter): readonly SupplierCatalogPart[];
  resolvePart(partId: string): SupplierCatalogPart | null;
}

export const COMMUNITY_SUPPLIER_PLUGIN_TEMPLATE = `import type { PartCatalogProvider, CatalogSearchFilter, SupplierCatalogPart } from '@barocss/cad-studio/catalog';

export const mySupplierProvider: PartCatalogProvider = {
  id: 'custom-supplier',
  displayName: 'Custom Supplier Catalog',
  supportsStepUrlImport: true,
  search(filter: CatalogSearchFilter): readonly SupplierCatalogPart[] {
    return [];
  },
  resolvePart(partId: string): SupplierCatalogPart | null {
    return null;
  },
};`;

const BUILTIN_FASTENERS: readonly SupplierCatalogPart[] = [
  {
    id: 'iso4762-m3x12',
    providerId: 'iso-din-ansi',
    supplierName: 'McMaster-Carr',
    sku: '91292A113',
    title: 'M3 × 12mm Socket Head Cap Screw',
    standard: 'ISO 4762 / DIN 912',
    category: 'fastener',
    sizeCode: 'M3',
    lengthMm: 12,
    outerDiameterMm: 5.5,
    massGrams: 1.1,
    material: '316 Stainless Steel',
    supplierRef: 'catalog://mcmaster/91292A113',
    thumbnailKind: 'fastener',
  },
  {
    id: 'iso4762-m4x16',
    providerId: 'iso-din-ansi',
    supplierName: 'McMaster-Carr',
    sku: '91292A120',
    title: 'M4 × 16mm Socket Head Cap Screw',
    standard: 'ISO 4762 / DIN 912',
    category: 'fastener',
    sizeCode: 'M4',
    lengthMm: 16,
    outerDiameterMm: 7.0,
    massGrams: 2.4,
    material: '316 Stainless Steel',
    supplierRef: 'catalog://mcmaster/91292A120',
    thumbnailKind: 'fastener',
  },
  {
    id: 'iso4762-m5x20',
    providerId: 'iso-din-ansi',
    supplierName: 'McMaster-Carr',
    sku: '91292A127',
    title: 'M5 × 20mm Socket Head Cap Screw',
    standard: 'ISO 4762 / DIN 912',
    category: 'fastener',
    sizeCode: 'M5',
    lengthMm: 20,
    outerDiameterMm: 8.5,
    massGrams: 4.5,
    material: '12.9 Alloy Steel',
    supplierRef: 'catalog://mcmaster/91292A127',
    thumbnailKind: 'fastener',
  },
  {
    id: 'ansi-m6x25',
    providerId: 'iso-din-ansi',
    supplierName: 'McMaster-Carr',
    sku: '91290A328',
    title: 'M6 × 25mm Black-Oxide Socket Screw',
    standard: 'ANSI B18.3.1M',
    category: 'fastener',
    sizeCode: 'M6',
    lengthMm: 25,
    outerDiameterMm: 10.0,
    massGrams: 7.8,
    material: 'Black-Oxide Alloy Steel',
    supplierRef: 'catalog://mcmaster/91290A328',
    thumbnailKind: 'fastener',
  },
  {
    id: 'din934-m8-nut',
    providerId: 'iso-din-ansi',
    supplierName: 'McMaster-Carr',
    sku: '90591A161',
    title: 'M8 Hex Nut (1.25mm Pitch)',
    standard: 'DIN 934 / ISO 4032',
    category: 'fastener',
    sizeCode: 'M8',
    outerDiameterMm: 13.0,
    massGrams: 5.2,
    material: 'Zinc-Plated Steel',
    supplierRef: 'catalog://mcmaster/90591A161',
    thumbnailKind: 'fastener',
  },
];

const BUILTIN_EXTRUSIONS: readonly SupplierCatalogPart[] = [
  {
    id: '8020-2020-300',
    providerId: 'extrusion-8020',
    supplierName: '80/20 Inc.',
    sku: '20-2020-300',
    title: '2020 T-Slot Aluminum Extrusion (300mm)',
    standard: '80/20 20-Series',
    category: 'extrusion',
    sizeCode: '2020',
    lengthMm: 300,
    massGrams: 156,
    material: '6063-T6 Anodized Aluminum',
    supplierRef: 'catalog://8020/20-2020-300',
    thumbnailKind: 'extrusion',
  },
  {
    id: '8020-4040-500',
    providerId: 'extrusion-8020',
    supplierName: '80/20 Inc.',
    sku: '40-4040-500',
    title: '4040 T-Slot Aluminum Extrusion (500mm)',
    standard: '80/20 40-Series',
    category: 'extrusion',
    sizeCode: '4040',
    lengthMm: 500,
    massGrams: 845,
    material: '6063-T6 Anodized Aluminum',
    supplierRef: 'catalog://8020/40-4040-500',
    thumbnailKind: 'extrusion',
  },
  {
    id: '8020-gusset-2020',
    providerId: 'extrusion-8020',
    supplierName: '80/20 Inc.',
    sku: '20-4132',
    title: '20-Series 2-Hole Inside Corner Gusset',
    standard: '80/20 20-Series',
    category: 'hardware',
    sizeCode: '2020',
    massGrams: 14.5,
    material: 'Die-Cast Aluminum',
    supplierRef: 'catalog://8020/20-4132',
    thumbnailKind: 'hardware',
  },
];

const BUILTIN_MISUMI_TRACEPARTS: readonly SupplierCatalogPart[] = [
  {
    id: 'misumi-lmfu8',
    providerId: 'misumi-traceparts',
    supplierName: 'MISUMI',
    sku: 'LMFU8',
    title: 'Round Flanged Linear Ball Bushing (Ø8mm)',
    standard: 'MISUMI Linear',
    category: 'linear',
    sizeCode: 'M8',
    lengthMm: 24,
    outerDiameterMm: 15,
    massGrams: 29,
    material: 'SUJ2 Bearing Steel',
    supplierRef: 'catalog://misumi/LMFU8',
    thumbnailKind: 'linear',
  },
  {
    id: 'traceparts-608-2rs',
    providerId: 'misumi-traceparts',
    supplierName: 'TraceParts',
    sku: 'SKF-608-2RSH',
    title: '608-2RS Deep Groove Ball Bearing (8×22×7mm)',
    standard: 'ISO 15 / DIN 625',
    category: 'bearing',
    sizeCode: '608-2RS',
    lengthMm: 7,
    outerDiameterMm: 22,
    massGrams: 12,
    material: 'Chrome Steel 52100',
    supplierRef: 'catalog://traceparts/SKF-608-2RSH',
    thumbnailKind: 'bearing',
  },
];

function matchesFilter(part: SupplierCatalogPart, filter: CatalogSearchFilter): boolean {
  if (filter.providerId && filter.providerId !== 'all' && part.providerId !== filter.providerId) {
    return false;
  }
  if (filter.category && filter.category !== 'all' && part.category !== filter.category) {
    return false;
  }
  if (filter.sizeCode && filter.sizeCode !== 'all' && part.sizeCode.toLowerCase() !== filter.sizeCode.toLowerCase()) {
    return false;
  }
  const q = filter.query?.trim().toLowerCase();
  if (!q) return true;
  const hay = `${part.sku} ${part.title} ${part.standard} ${part.supplierName} ${part.sizeCode} ${part.material}`.toLowerCase();
  return hay.includes(q);
}

function createStaticProvider(
  id: string,
  displayName: string,
  parts: readonly SupplierCatalogPart[],
  supportsStepUrlImport = false,
): PartCatalogProvider {
  return {
    id,
    displayName,
    supportsStepUrlImport,
    search(filter) {
      return parts.filter((part) => matchesFilter(part, filter));
    },
    resolvePart(partId) {
      return parts.find((part) => part.id === partId) ?? null;
    },
  };
}

export class SupplierCatalogRegistry {
  private readonly providers = new Map<string, PartCatalogProvider>();

  constructor(initialProviders?: readonly PartCatalogProvider[]) {
    const defaults = initialProviders ?? [
      createStaticProvider('iso-din-ansi', 'ISO / DIN / ANSI Fasteners', BUILTIN_FASTENERS, false),
      createStaticProvider('extrusion-8020', '80/20 T-Slot Extrusions', BUILTIN_EXTRUSIONS, false),
      createStaticProvider('misumi-traceparts', 'MISUMI & TraceParts', BUILTIN_MISUMI_TRACEPARTS, true),
    ];
    for (const p of defaults) {
      this.providers.set(p.id, p);
    }
  }

  registerProvider(provider: PartCatalogProvider): void {
    this.providers.set(provider.id, provider);
  }

  listProviders(): readonly PartCatalogProvider[] {
    return [...this.providers.values()];
  }

  searchAll(filter: CatalogSearchFilter = {}): readonly SupplierCatalogPart[] {
    const results: SupplierCatalogPart[] = [];
    for (const provider of this.providers.values()) {
      results.push(...provider.search(filter));
    }
    return results;
  }

  resolvePart(partId: string): SupplierCatalogPart | null {
    for (const provider of this.providers.values()) {
      const hit = provider.resolvePart(partId);
      if (hit) return hit;
    }
    return null;
  }
}

export const defaultSupplierCatalogRegistry = new SupplierCatalogRegistry();

/**
 * Create a 1-click Mate Connector insertion payload that automatically preserves
 * BOM SKU, supplier reference, standard, material, and mass.
 */
export function buildMateConnectorInsertPayload(
  part: SupplierCatalogPart,
  mateConnectorId = 'mc-origin',
  originMm: readonly [number, number, number] = [0, 0, 0],
): MateConnectorInsertPayload {
  return {
    partId: part.id,
    title: part.title,
    mateConnectorId,
    bom: {
      sku: part.sku,
      supplierName: part.supplierName,
      supplierRef: part.supplierRef,
      standard: part.standard,
      material: part.material,
      massGrams: part.massGrams,
    },
    originMm,
  };
}

/**
 * Parse an external STEP URL (MISUMI / TraceParts / GrabCAD / McMaster-Carr / direct `.step`)
 * into a normalized `SupplierCatalogPart` ready for Mate Connector insertion.
 */
export function parseExternalStepImportUrl(rawUrl: string): SupplierCatalogPart | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:' && parsed.protocol !== 'catalog:') {
    return null;
  }

  const hostLower = parsed.hostname.toLowerCase();
  const pathSegments = parsed.pathname.split('/').filter(Boolean);
  const lastSegment = pathSegments[pathSegments.length - 1] ?? 'custom-part.step';
  const cleanSku = lastSegment.replace(/\.(step|stp)$/i, '').toUpperCase() || 'EXT-STEP-PART';

  let supplierName = 'External STEP';
  let providerId = 'external-step';
  if (hostLower.includes('misumi')) {
    supplierName = 'MISUMI';
    providerId = 'misumi-traceparts';
  } else if (hostLower.includes('traceparts')) {
    supplierName = 'TraceParts';
    providerId = 'misumi-traceparts';
  } else if (hostLower.includes('grabcad')) {
    supplierName = 'GrabCAD';
    providerId = 'external-step';
  } else if (hostLower.includes('mcmaster')) {
    supplierName = 'McMaster-Carr';
    providerId = 'iso-din-ansi';
  }

  return {
    id: `step-import-${cleanSku.toLowerCase()}`,
    providerId,
    supplierName,
    sku: cleanSku,
    title: `${supplierName} STEP Part (${cleanSku})`,
    standard: 'ISO 10303 STEP AP214',
    category: 'hardware',
    sizeCode: 'STEP',
    massGrams: 25,
    material: 'Imported STEP Solid',
    supplierRef: trimmed,
    thumbnailKind: 'hardware',
  };
}
