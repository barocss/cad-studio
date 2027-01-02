import { featureLabel, type ModelNode, type StudioDoc } from '@barocss/cad-model/doc';
import { bodyName, lookOf, refOf } from '@barocss/cad-model/app';
import type { BodyResult } from '@barocss/cad-model/engine';
import { loadStudioLocale, t as studioT, type StudioLocale } from '../i18n/studioI18n';
import { formatTreeFeatureLabel } from '../i18n/fieldsRibbonI18n';
import {
  detectHollowDrainHole,
  isHollowOwnedShellNode,
  resolveHollowFeatureLabel,
} from '../features/mesh/meshConversionAndHollowGuards';

const FACE_TOKEN_RE = /\b(?:Face\s+)?(n\d+(?:_p\d+)?\.[A-Za-z0-9_.[\]#+.|-]+)(?=$|[\s,;:)"'\]→·—])/g;
const UNDERSCORE_EDGE_ID_RE = /\b(n\d+)_e(\d+)\b/g;
const INTERNAL_NODE_ID_RE = /\b(extrude|sketch|fillet|chamfer|shell|revolve|loft|sweep|hole|box|cylinder|sphere|sheet|surface|body)_\d+\b/gi;
const BARE_NODE_ID_RE = /\b(n\d+)\b(?=\s*(?:·|$|[,;:)\]]))/g;
const BODY_KEY_PART_RE = /\bb(\d+)(?:_part(\d+)|_(neg|pos))?\b/g;
const COMPOSITE_SUFFIX_RE = /^(band[AB]|crown|patch|facet)/i;

const NODE_KIND_TITLES: Readonly<Record<string, string>> = Object.freeze({
  box: 'Box',
  cylinder: 'Cylinder',
  sphere: 'Sphere',
  cone: 'Cone',
  torus: 'Torus',
  prism: 'Prism',
  wedge: 'Wedge',
  tube: 'Tube',
  capsule: 'Capsule',
  coil: 'Coil',
  extrude: 'Extrude',
  'thin-extrude': 'Thin Extrude',
  'region-extrude': 'Extrude',
  'face-end-extrude': 'Extrude',
  revolve: 'Revolve',
  loft: 'Loft',
  'sweep-curve': 'Sweep',
  fillet: 'Fillet',
  chamfer: 'Chamfer',
  'face-dome': 'Dome',
  shell: 'Shell',
  'shell-walls': 'Shell',
  hole: 'Hole',
  'blind-drill-hole': 'Hole',
  draft: 'Draft',
  'offset-face': 'Offset Face',
  'transform-face': 'Transform Face',
  union: 'Union',
  difference: 'Subtract',
  intersect: 'Intersect',
  mirror: 'Mirror',
  'sheet-base': 'Sheet Base',
  'sheet-flange': 'Flange',
  'base-feature': 'Base Body',
  import: 'Imported Body',
});

function shortKindTitle(node: ModelNode): string {
  const madeCmd = (node as { made?: { command?: string } }).made?.command;
  if (madeCmd && NODE_KIND_TITLES[madeCmd]) return NODE_KIND_TITLES[madeCmd];
  if (NODE_KIND_TITLES[node.kind]) return NODE_KIND_TITLES[node.kind];
  return node.kind
    .split('-')
    .map(part => (part ? part[0].toUpperCase() + part.slice(1) : ''))
    .join(' ');
}

function describeFaceSuffix(suffix: string, isPlanar?: boolean): string {
  const clean = suffix.replace(/#\d+$/g, '');
  if (clean === 'top') return 'Top face';
  if (clean === 'bottom') return 'Bottom face';
  if (clean === 'front') return 'Front face';
  if (clean === 'back') return 'Back face';
  if (clean === 'left') return 'Left face';
  if (clean === 'right') return 'Right face';
  if (clean === 'floor') return 'Floor face';
  if (clean === 'face') return 'Face';
  if (clean === 'cap' || clean === 'start' || clean === 'end') {
    return `${clean[0].toUpperCase()}${clean.slice(1)} cap`;
  }
  if (clean === 'cap.profile' || clean.endsWith('.profile')) {
    return clean.startsWith('cap') ? 'Cap profile' : 'Profile';
  }
  if (clean.startsWith('in.')) {
    const inner = clean.slice(3).replace(/^n\d+\./, '');
    const innerLabel = describeFaceSuffix(inner, isPlanar).replace(/ face$/i, '').toLowerCase();
    return `Inner ${innerLabel} face`;
  }
  const sideNum = clean.match(/^side(\d+)$/);
  if (sideNum) return `Side ${Number(sideNum[1]) + 1}`;
  const faceNum = clean.match(/^face(\d+)$/i);
  if (faceNum) return `Face ${Number(faceNum[1]) + 1}`;
  const sideEdge = clean.match(/^side\[e(\d+)\]$/i);
  if (sideEdge) return `Side ${Number(sideEdge[1]) + 1}`;
  const sideAny = clean.match(/^side\[([^\]]+)\]$/i);
  if (sideAny) return `Side ${sideAny[1]}`;
  if (clean.startsWith('hole') || clean.startsWith('bore')) return 'Hole wall';
  if (COMPOSITE_SUFFIX_RE.test(clean)) return isPlanar ? 'Planar face' : 'Curved face';
  return 'Face';
}

function collapseDuplicateMeshPrefix(label: string): string {
  return label.replace(/^(Mesh)\s+Mesh\s+/i, '$1 ');
}

const TRANSPARENT_BODY_MODIFIER_KINDS: ReadonlySet<string> = new Set([
  'circular-pattern',
  'linear-pattern',
  'curve-body-pattern',
  'translate',
  'rotate',
  'scale',
  'mirror',
  'fillet',
  'chamfer',
  'hole',
  'blind-drill-hole',
  'draft',
  'shell',
  'shell-walls',
  'thread',
  'face-thread',
  'face-knurl',
  'face-dome',
  'offset-face',
  'transform-face',
  'delete-face',
  'replace-face',
  'text-relief',
]);

const NAMED_PART_PRIMITIVE_KINDS: ReadonlySet<string> = new Set([
  'gear',
  'internal-gear',
  'bevel-gear',
  'worm-wheel',
  'worm',
  'rack',
  'bearing',
  'pulley',
  'sprocket',
  'spring',
  'shaft',
  'text',
]);

const TRANSPARENT_MADE_COMMANDS: ReadonlySet<string> = new Set([
  'linear-pattern',
  'circular-pattern',
  'curve-body-pattern',
  'mirror',
  'move',
  'rotate',
  'scale',
  'fillet',
  'chamfer',
  'hole',
  'draft',
  'shell',
]);

/**
 * Walks up transparent pattern/transform/detail parent links from `startNodeIdx` to preserve
 * multi-step part identities (`Bolt M6×20` from `fastener`, `Spur gear`, `Bearing`, user-renamed
 * bodies, etc.) instead of degrading to an internal primitive ancestor like `Extrude 4` (#2014).
 */
export function resolveAncestralNamedPartLabel(
  doc: StudioDoc | undefined,
  startNodeIdx: number,
): string | null {
  if (!Number.isFinite(startNodeIdx) || !doc?.nodes?.[startNodeIdx]) return null;
  const startNode = doc.nodes[startNodeIdx];
  if (!startNode || !TRANSPARENT_BODY_MODIFIER_KINDS.has(startNode.kind)) return null;

  let cursor: number | undefined = startNodeIdx;
  const seen = new Set<number>();
  let steps = 0;
  while (typeof cursor === 'number' && cursor >= 0 && cursor < doc.nodes.length && !seen.has(cursor)) {
    seen.add(cursor);
    const node: ModelNode | undefined = doc.nodes[cursor];
    if (!node) break;

    if (steps > 0) {
      const explicitBodyName = doc.bodies?.[`b${cursor}`]?.name?.trim();
      if (explicitBodyName) return collapseDuplicateMeshPrefix(explicitBodyName);
      const explicitNodeName = (node as { name?: string }).name?.trim();
      if (explicitNodeName && explicitNodeName !== 'cavity' && explicitNodeName !== 'lattice') {
        return collapseDuplicateMeshPrefix(explicitNodeName);
      }
      const madeCmd = (node as { made?: { command?: string } }).made?.command;
      if (madeCmd && !TRANSPARENT_MADE_COMMANDS.has(madeCmd)) {
        if (node.kind === 'union' || node.kind === 'rotate' || node.kind === 'thread' || node.kind === 'extrude' || node.kind === 'revolve') {
          try {
            const lbl = featureLabel(node, cursor, doc.nodes);
            if (lbl) return collapseDuplicateMeshPrefix(lbl);
          } catch { /* fall through */ }
        }
      }
      if (NAMED_PART_PRIMITIVE_KINDS.has(node.kind)) {
        try {
          const lbl = featureLabel(node, cursor, doc.nodes);
          if (lbl) return collapseDuplicateMeshPrefix(lbl);
        } catch { /* fall through */ }
      }
      if (!TRANSPARENT_BODY_MODIFIER_KINDS.has(node.kind)) {
        break;
      }
    }

    const parentRef: { node?: number } | undefined = (node as { parent?: { node?: number } }).parent;
    const leftRef: { node?: number } | undefined = (node as { left?: { node?: number } }).left;
    const nextNode: number | undefined = typeof parentRef?.node === 'number'
      ? parentRef.node
      : typeof leftRef?.node === 'number'
        ? leftRef.node
        : undefined;
    if (nextNode === undefined) break;
    cursor = nextNode;
    steps++;
  }
  return null;
}

function resolveFeatureName(doc: StudioDoc | undefined, nodeId: string): string | null {
  if (!doc?.nodes?.length) return null;
  const idx = doc.nodes.findIndex((node, i) => (node.id ?? `n${i + 1}`) === nodeId);
  if (idx < 0) return null;
  const target = doc.nodes[idx];
  const explicitName = (target as { name?: string }).name?.trim();
  if (explicitName) return collapseDuplicateMeshPrefix(explicitName);
  if (detectHollowDrainHole(doc.nodes, idx)) {
    return resolveHollowFeatureLabel(doc.nodes, idx, loadStudioLocale());
  }
  if (isHollowOwnedShellNode(doc.nodes, idx)) {
    const locale = loadStudioLocale();
    for (let i = idx + 1; i < doc.nodes.length; i++) {
      const match = detectHollowDrainHole(doc.nodes, i);
      if (match?.shellNodeIndex === idx) {
        return resolveHollowFeatureLabel(doc.nodes, i, locale) ?? studioT(locale, 'mesh.overlay.action.hollow');
      }
    }
    return studioT(locale, 'mesh.overlay.action.hollow');
  }
  const baseTitle = shortKindTitle(target);
  let ordinal = 0;
  for (let i = 0; i <= idx; i++) {
    if (shortKindTitle(doc.nodes[i]) === baseTitle) ordinal++;
  }
  return `${baseTitle} ${ordinal}`;
}

/**
 * Resolves a body key `b<nodeIdx>` to its owning body name (walking `parent` links past
 * unnamed Hollow drain holes, closed Hollow shells, or `decimate` nodes back to the
 * underlying mesh/solid name so `b4` resolves to `Mesh Box` rather than `Hole 1`, #2023).
 */
function resolveBodyNodeLabel(doc: StudioDoc | undefined, nodeIdx: number): string {
  if (!Number.isFinite(nodeIdx) || !doc?.nodes?.[nodeIdx]) {
    return `Body ${Number.isFinite(nodeIdx) ? nodeIdx + 1 : ''}`.trim();
  }
  const ancestralNamed = resolveAncestralNamedPartLabel(doc, nodeIdx);
  if (ancestralNamed) return ancestralNamed;
  let cursor: number | undefined = nodeIdx;
  const seen = new Set<number>();
  while (typeof cursor === 'number' && cursor >= 0 && cursor < doc.nodes.length && !seen.has(cursor)) {
    seen.add(cursor);
    const node: ModelNode | undefined = doc.nodes[cursor];
    if (!node) break;
    const explicit = (node as { name?: string }).name?.trim();
    if (explicit && explicit !== 'cavity' && explicit !== 'lattice') {
      return collapseDuplicateMeshPrefix(explicit);
    }
    const isUnnamedDerivedMeshOp =
      Boolean(detectHollowDrainHole(doc.nodes, cursor))
      || isHollowOwnedShellNode(doc.nodes, cursor)
      || node.kind === 'decimate';
    if (!isUnnamedDerivedMeshOp) {
      return resolveFeatureName(doc, node.id ?? `n${cursor + 1}`) ?? `Body ${cursor + 1}`;
    }
    const parentRef: { node?: number } | undefined = (node as { parent?: { node?: number } }).parent;
    if (parentRef && typeof parentRef.node === 'number') {
      cursor = parentRef.node;
      continue;
    }
    break;
  }
  const fallbackNode = doc.nodes[nodeIdx];
  return (fallbackNode && resolveFeatureName(doc, fallbackNode.id ?? `n${nodeIdx + 1}`)) ?? `Body ${nodeIdx + 1}`;
}

/**
 * Convert a raw kernel topological face identifier (e.g. `n1.side0`, `n11.side[e3]`,
 * `n3.bandA_0_0+n3.bandB_0_0`) into a clean, human-readable CAD face label.
 */
export function humanizeFaceName(rawFaceName: string, doc?: StudioDoc, options?: { readonly isPlanar?: boolean }): string {
  const trimmed = rawFaceName.trim();
  if (!trimmed) return rawFaceName;

  // Handle `edge-end:<bodyIdx>:<edgeName>:(start|end)` tokens emitted by 3-point plane (#1763)
  const edgeEndMatch = /^edge-end:\d+:(.+):(start|end)$/i.exec(trimmed);
  if (edgeEndMatch) {
    const locale = loadStudioLocale();
    const edgeLabel = formatTreeFeatureLabel(humanizeFaceName(edgeEndMatch[1]!, doc), locale);
    const endLabel = studioT(locale, edgeEndMatch[2]!.toLowerCase() === 'start' ? 'plane.ref.edgeStart' : 'plane.ref.edgeEnd');
    return `${edgeLabel} (${endLabel})`;
  }

  // Handle composite merged display faces (e.g., dome bands separated by '+')
  const firstPart = trimmed.includes('+') ? trimmed.split('+')[0] : trimmed;
  // Handle edge tokens `n1.side0|n1.top`
  if (firstPart.includes('|')) {
    const parts = firstPart.split('|').filter(Boolean);
    if (parts.length === 2) {
      const locale = loadStudioLocale();
      const a = formatTreeFeatureLabel(humanizeFaceName(parts[0], doc), locale);
      const b = formatTreeFeatureLabel(humanizeFaceName(parts[1], doc), locale);
      return studioT(locale, 'entity.edgePair', { a, b });
    }
  }

  const dot = firstPart.indexOf('.');
  if (dot <= 0) {
    const bodyMatch = /^b(\d+)(?:_part(\d+)|_(neg|pos))?$/.exec(trimmed);
    if (bodyMatch) {
      const customName = doc?.bodies?.[trimmed]?.name?.trim();
      if (customName) return collapseDuplicateMeshPrefix(customName);
      const nodeIdx = Number(bodyMatch[1]);
      const base = formatTreeFeatureLabel(resolveBodyNodeLabel(doc, nodeIdx), loadStudioLocale());
      if (bodyMatch[2] !== undefined) return `${base} #${Number(bodyMatch[2]) + 1}`;
      if (bodyMatch[3] === 'neg') return `${base} (-)`;
      if (bodyMatch[3] === 'pos') return `${base} (+)`;
      return base;
    }
    return trimmed;
  }
  const nodeId = firstPart.slice(0, dot);
  const nodeMatch = /^(n\d+)(?:_p(\d+))?$/.exec(nodeId);
  if (!nodeMatch) return trimmed;

  const locale = loadStudioLocale();
  const baseNodeId = nodeMatch[1];
  const partOrdinal = nodeMatch[2] !== undefined ? Number(nodeMatch[2]) + 1 : null;
  const suffix = firstPart.slice(dot + 1);
  const feat = resolveFeatureName(doc, baseNodeId);
  const rawFeatLabel = feat
    ? (partOrdinal !== null ? `${feat} #${partOrdinal}` : feat)
    : (partOrdinal !== null ? `Body #${partOrdinal}` : null);
  const featLabel = rawFeatLabel ? formatTreeFeatureLabel(rawFeatLabel, locale) : null;
  const rawFaceDesc = trimmed.includes('+') && COMPOSITE_SUFFIX_RE.test(suffix)
    ? (options?.isPlanar ? 'Planar face' : 'Curved face')
    : describeFaceSuffix(suffix, options?.isPlanar);
  let faceDesc = rawFaceDesc;
  if (locale !== 'en') {
    const sideNumMatch = /^Side (\d+)$/.exec(rawFaceDesc);
    if (sideNumMatch) {
      faceDesc = studioT(locale, 'mate.face.side', { n: sideNumMatch[1]! });
    } else {
      const faceDescMap: Readonly<Record<string, Parameters<typeof studioT>[1]>> = {
        'Top face': 'mate.face.top',
        'Bottom face': 'mate.face.bottom',
        'Front face': 'mate.face.front',
        'Back face': 'mate.face.back',
        'Left face': 'mate.face.left',
        'Right face': 'mate.face.right',
        'Floor face': 'mate.face.floor',
        'Planar face': 'mate.face.planar',
        'Curved face': 'mate.face.curved',
        'Hole wall': 'mate.face.holeWall',
        'Start cap': 'mate.face.startCap',
        'End cap': 'mate.face.endCap',
        Face: 'mate.face.generic',
      };
      const key = Object.hasOwn(faceDescMap, rawFaceDesc) ? faceDescMap[rawFaceDesc] : undefined;
      if (key) faceDesc = studioT(locale, key);
    }
  }

  return featLabel ? `${featLabel} · ${faceDesc}` : faceDesc;
}

/**
 * Replace raw kernel entity IDs inside Command HUD step text (such as Loft
 * `Face n1.side0 -> Face n11.side[e3] (station order)` or Offset face `n1.top`)
 * with human-readable feature & face names.
 */
export function humanizeHudStepText(text: string, doc?: StudioDoc): string {
  if (!text) return text;
  let out = text;
  if (out.includes('.')) {
    out = out.replace(FACE_TOKEN_RE, (_match, rawToken: string) => {
      const trailingDot = rawToken.endsWith('.');
      const token = trailingDot ? rawToken.slice(0, -1) : rawToken;
      return `${humanizeFaceName(token, doc)}${trailingDot ? '.' : ''}`;
    });
  }
  if (out.includes('_')) {
    out = out.replace(INTERNAL_NODE_ID_RE, (full, kind: string) => {
      const matched = resolveFeatureName(doc, full);
      if (matched) return matched;
      const lower = kind.toLowerCase();
      return NODE_KIND_TITLES[lower] ?? `${lower[0].toUpperCase()}${lower.slice(1)}`;
    });
  }
  out = out.replace(BARE_NODE_ID_RE, (_m, nodeId: string) => resolveFeatureName(doc, nodeId) ?? 'Feature');
  out = out.replace(UNDERSCORE_EDGE_ID_RE, (_m, _nodeId: string, edgeNum: string) => `Edge ${Number(edgeNum) + 1}`);
  out = out.replace(BODY_KEY_PART_RE, (full, idxStr: string, partStr?: string, sideStr?: string) => {
    const customName = doc?.bodies?.[full]?.name?.trim();
    if (customName) return collapseDuplicateMeshPrefix(customName);
    const nodeIdx = Number(idxStr);
    const base = resolveBodyNodeLabel(doc, nodeIdx);
    if (partStr !== undefined) return `${base} #${Number(partStr) + 1}`;
    if (sideStr === 'neg') return `${base} (-)`;
    if (sideStr === 'pos') return `${base} (+)`;
    return base;
  });
  return out;
}

/**
 * Strips raw internal topology IDs (e.g. ` · n3.top@m`) from plane/rib attachment labels (#1443).
 */
export function humanizePlaneAttachmentLabel(
  sourceLabel: string,
  locale: StudioLocale = loadStudioLocale(),
): string {
  if (!sourceLabel) return sourceLabel;
  return sourceLabel
    .replace(/\s*·\s*n\d+\.[A-Za-z0-9_.|@#-]+/g, '')
    .replace(/\bn\d+\.[A-Za-z0-9_.|@#-]+\b/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .replace(/\bTop\b/g, studioT(locale, 'attachment.face.top'))
    .replace(/\bBottom\b/g, studioT(locale, 'attachment.face.bottom'))
    .replace(/\bFront\b/g, studioT(locale, 'attachment.face.front'))
    .replace(/\bBack\b/g, studioT(locale, 'attachment.face.back'))
    .replace(/\bLeft\b/g, studioT(locale, 'attachment.face.left'))
    .replace(/\bRight\b/g, studioT(locale, 'attachment.face.right'))
    .replace(/\bAttachment\b/g, studioT(locale, 'attachment.label'));
}

/**
 * Resolves a human-readable, disambiguated body display name across the document (#1443):
 * - Respects explicit user-authored names (`doc.bodies[key].name`).
 * - Names Loft-created bodies after Loft (`로프트 1` / `Loft 1`) instead of an ancestor seed (`Extrude 8`).
 * - Uniquely numbers duplicate primitive/feature bodies (`Box 1`, `Box 2`, etc.) across `allBodies`.
 * - Localizes split side suffixes (`· pos` / `· neg`) in Korean.
 */
export function formatStudioBodyName(
  doc: StudioDoc,
  body: BodyResult,
  allBodies?: readonly BodyResult[],
  locale: StudioLocale = loadStudioLocale(),
): string {
  const custom = lookOf(doc, body).name?.trim();
  if (custom) return custom;

  const baseNameFor = (b: BodyResult): string => {
    const own = lookOf(doc, b).name?.trim();
    if (own) return own;
    const ref = refOf(b);
    const top = doc.nodes[ref.node];
    let raw: string;
    if (top && (top.kind === 'loft' || top.kind === 'surface-loft')) {
      raw = studioT(locale, 'body.name.loft');
    } else if (top && top.kind === 'blend-surface') {
      raw = studioT(locale, 'body.name.blendSurface');
    } else if (top && top.kind === 'sew') {
      raw = studioT(locale, b.topology?.kind === 'solid' ? 'body.name.sewSolid' : 'body.name.sew');
    } else if (
      top
      && (top.kind === 'frame-base-plate' || top.kind === 'frame-lug' || top.kind === 'frame-clamp' || top.kind === 'frame-splice')
      && !top.join
    ) {
      raw = formatTreeFeatureLabel(featureLabel(top, ref.node, doc.nodes), locale);
    } else {
      const ancestralNamed = resolveAncestralNamedPartLabel(doc, ref.node);
      if (ancestralNamed) {
        const side = ref.side === 'solid' ? undefined : ref.side;
        raw = side
          ? `${ancestralNamed} · ${side.startsWith('part') ? `solid ${Number(side.slice(4)) + 1}` : side}`
          : ancestralNamed;
      } else {
        raw = bodyName(doc, b);
        if (/^b\d+(?:_part\d+|_(?:neg|pos))?$/.test(raw.trim())) {
          raw = resolveBodyNodeLabel(doc, ref.node);
        }
      }
      if (top && top.kind === 'pulley' && typeof top.grooves === 'number' && top.grooves > 1 && !/\bgrooves?\b|홈/.test(raw)) {
        raw = `${raw} · ${studioT(locale, 'parts.body.pulleyGrooves', { count: top.grooves })}`;
      }
    }
    return collapseDuplicateMeshPrefix(raw)
      .replace(/\s*·\s*n\d+\.[A-Za-z0-9_.|@#-]+/g, '')
      .replace(/\bn\d+\.[A-Za-z0-9_.|@#-]+\b/g, '')
      .replace(/\bTop\b/g, studioT(locale, 'attachment.face.top'))
      .replace(/\bBottom\b/g, studioT(locale, 'attachment.face.bottom'))
      .replace(/\bsolid\s+(\d+)\b/gi, (_m, n: string) => studioT(locale, 'body.name.solidOrdinal', { n }))
      .replace(/·\s*(?:positive|pos)\b/gi, studioT(locale, 'body.side.pos'))
      .replace(/·\s*(?:negative|neg)\b/gi, studioT(locale, 'body.side.neg'))
      .replace(/\s{2,}/g, ' ')
      .trim();
  };

  const base = baseNameFor(body);
  const top = doc.nodes[refOf(body).node];
  const isNumberedDefault = Boolean(top && (top.kind === 'loft' || top.kind === 'surface-loft' || top.kind === 'sew' || top.kind === 'blend-surface'));
  if (!allBodies || allBodies.length === 0) {
    return isNumberedDefault ? `${base} 1` : base;
  }

  let totalSame = 0;
  let ordinal = 0;
  for (const candidate of allBodies) {
    if (baseNameFor(candidate) === base) {
      totalSame++;
      if (candidate.key === body.key && ordinal === 0) {
        ordinal = totalSame;
      }
    }
  }
  if (totalSame > 1 || isNumberedDefault) {
    return `${base} ${ordinal || 1}`;
  }
  return base;
}
