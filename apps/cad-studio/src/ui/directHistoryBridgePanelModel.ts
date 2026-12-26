import { prefixDoc, type Dim, type ModelNode, type StudioDoc } from '@barocss/cad-model/doc';
import { loadStudioLocale, t as studioT, type StudioLocale } from '../i18n/studioI18n';
import {
  applyDirectEditToHistory,
  evaluateDoc,
  freezeHistoryToBaseFeature,
  promoteDirectEditToParameter,
  type BodyResult,
  type DirectHistoryResult,
  type FreezeHistoryResult,
} from '@barocss/cad-model/engine';

export interface OutputFaceOption {
  readonly nativeName: string;
  readonly label: string;
}

export interface PromotableDirectNode {
  readonly index: number;
  readonly kind: 'transform-face' | 'fillet' | 'chamfer';
  readonly label: string;
  readonly defaultParamName: string;
}

export interface MainWorkspacePromotableNode {
  readonly index: number;
  readonly kind: 'offset-face' | 'transform-face' | 'fillet' | 'chamfer';
  readonly label: string;
  readonly defaultParamName: string;
}

export const PUSH_PULL_STEP_PRESETS: readonly number[] = [-4, -2, 2, 4] as const;

const PROMOTABLE_KINDS: ReadonlySet<string> = new Set([
  'transform-face',
  'fillet',
  'chamfer',
]);

const MAIN_PROMOTABLE_KINDS: ReadonlySet<string> = new Set([
  'offset-face',
  'transform-face',
  'fillet',
  'chamfer',
]);

const DEFAULT_PARAM_PREFIX: Readonly<Record<MainWorkspacePromotableNode['kind'], string>> = {
  'offset-face': 'PULL',
  'transform-face': 'PULL',
  fillet: 'R_FIL',
  chamfer: 'C_CHF',
};

/**
 * Formats auto-generated direct-edit parameter codes (e.g. `C_CHF_1`, `R_FIL_2`, `PULL_1`)
 * into localized human-readable UI labels while keeping the underlying parameter key intact (#2042).
 */
export function humanizePromotableParamLabel(
  paramName: string,
  locale: StudioLocale = loadStudioLocale(),
): string {
  const chf = /^C_CHF_(\d+)$/.exec(paramName);
  if (chf) return studioT(locale, 'directMain.paramChamfer', { n: chf[1]! });
  const fil = /^R_FIL_(\d+)$/.exec(paramName);
  if (fil) return studioT(locale, 'directMain.paramFillet', { n: fil[1]! });
  const pull = /^PULL_(\d+)$/.exec(paramName);
  if (pull) return studioT(locale, 'directMain.paramPull', { n: pull[1]! });
  return paramName;
}

type FaceLabelTranslator = (
  key: 'mate.face.top' | 'mate.face.bottom' | 'mate.face.side' | 'plastic.face.side',
  vars?: Record<string, string | number>,
) => string;

function friendlyFaceLabel(nativeName: string, index: number, t?: FaceLabelTranslator): string {
  const suffix = nativeName.split('.').slice(1).join('.') || nativeName;
  const cleaned = suffix.replace(/#\d+$/g, '');
  if (cleaned === 'top') return t ? t('mate.face.top') : 'Top face';
  if (cleaned === 'bottom') return t ? t('mate.face.bottom') : 'Bottom face';
  if (/^side\d*$/.test(cleaned)) {
    const n = cleaned.replace('side', '');
    if (n) return t ? t('mate.face.side', { n: Number(n) + 1 }) : `Side face ${Number(n) + 1}`;
    return t ? t('plastic.face.side') : 'Side face';
  }
  return `Face ${index + 1} (${cleaned})`;
}

/** Return output keys present in the active document. */
export function listDocumentOutputKeys(doc: StudioDoc): readonly string[] {
  return Object.keys(doc.outputs);
}

/**
 * Resolves the canonical `doc.outputs` key owning `body`, even after direct edits or history freeze
 * rewrite `body.key` while keeping the logical output entry bound to `body.ref` (#1061).
 */
export function resolveOutputKeyForBody(doc: StudioDoc, body: BodyResult | undefined): string | null {
  if (!body) return null;
  if (doc.outputs[body.key]) return body.key;
  const ref = body.ref;
  if (ref) {
    for (const [key, outRef] of Object.entries(doc.outputs)) {
      if (outRef.node === ref.node && outRef.side === ref.side) return key;
    }
  }
  const keys = Object.keys(doc.outputs);
  return keys.length === 1 ? keys[0] : null;
}

/** Discover distinct native face names on a given output body for live direct push-pull. */
export function listOutputFaceOptions(
  doc: StudioDoc,
  outputKey: string,
  t?: FaceLabelTranslator,
): readonly OutputFaceOption[] {
  if (!outputKey || !doc.outputs[outputKey]) return [];
  const ev = evaluateDoc(doc, 1, 4, false);
  if (!ev.ok) return [];
  const body = ev.bodies.find((b) => b.key === outputKey) ?? ev.bodies[0];
  if (!body) return [];

  const seen = new Set<string>();
  const out: OutputFaceOption[] = [];
  for (const f of body.mesh.faces) {
    if (f.kind !== 'plane') continue;
    const nativeName = f.nativePlaneName ?? f.name.split('+')[0];
    if (!nativeName || seen.has(nativeName)) continue;
    seen.add(nativeName);
    out.push({
      nativeName,
      label: friendlyFaceLabel(nativeName, out.length, t),
    });
  }
  return out;
}

/** Find numeric direct-edit nodes in `doc.nodes` eligible for 1-click promotion to a named parameter. */
export function findPromotableDirectNodes(doc: StudioDoc): readonly PromotableDirectNode[] {
  const out: PromotableDirectNode[] = [];
  const existingParams = new Set(Object.keys(doc.parameters ?? {}));

  for (let i = 0; i < doc.nodes.length; i++) {
    const node = doc.nodes[i] as ModelNode & { readonly name?: string };
    if (!PROMOTABLE_KINDS.has(node.kind)) continue;
    if (node.kind === 'transform-face' && (node.mode !== 'normal-offset' || node.faces.length < 2)) continue;

    // Skip nodes already bound to a named parameter
    if (node.kind === 'fillet' && typeof node.radius !== 'number') continue;
    if (node.kind === 'chamfer' && typeof node.distance !== 'number') continue;
    if (node.kind === 'transform-face' && typeof node.distance !== 'number') continue;

    const kind = node.kind as PromotableDirectNode['kind'];
    const prefix = DEFAULT_PARAM_PREFIX[kind];
    let n = 1;
    while (existingParams.has(`${prefix}_${n}`)) n++;
    const defaultParamName = `${prefix}_${n}`;
    existingParams.add(defaultParamName);

    const customName = typeof node.name === 'string' && node.name.trim() ? node.name.trim() : null;
    const label = customName ?? `${kind.replace('-', ' ')} (${i + 1})`;
    out.push({ index: i, kind, label, defaultParamName });
  }
  return out;
}

/**
 * Finds all numeric direct-edit nodes in `doc.nodes` eligible for 1-click parameter promotion
 * in the main Design workspace & History context menu (including single-face `offset-face` and
 * `transform-face(normal-offset)` produced by `runDirectPushPull`, #1061).
 */
export function findAllPromotableDirectNodes(doc: StudioDoc): readonly MainWorkspacePromotableNode[] {
  const out: MainWorkspacePromotableNode[] = [];
  const existingParams = new Set(Object.keys(doc.parameters ?? {}));

  for (let i = 0; i < doc.nodes.length; i++) {
    const node = doc.nodes[i] as ModelNode & { readonly name?: string };
    if (!MAIN_PROMOTABLE_KINDS.has(node.kind)) continue;
    if (node.kind === 'transform-face' && node.mode !== 'normal-offset') continue;

    if (node.kind === 'offset-face' && typeof node.distance !== 'number') continue;
    if (node.kind === 'fillet' && typeof node.radius !== 'number') continue;
    if (node.kind === 'chamfer' && typeof node.distance !== 'number') continue;
    if (node.kind === 'transform-face' && typeof node.distance !== 'number') continue;

    const kind = node.kind as MainWorkspacePromotableNode['kind'];
    const prefix = DEFAULT_PARAM_PREFIX[kind];
    let n = 1;
    while (existingParams.has(`${prefix}_${n}`)) n++;
    const defaultParamName = `${prefix}_${n}`;
    existingParams.add(defaultParamName);

    const customName = typeof node.name === 'string' && node.name.trim() ? node.name.trim() : null;
    const label = customName ?? `${kind.replace('-', ' ')} (${i + 1})`;
    out.push({ index: i, kind, label, defaultParamName });
  }
  return out;
}

/** Checks whether a specific history node index can be promoted to a live parameter (#1061). */
export function canPromoteDirectNode(
  doc: StudioDoc,
  nodeIndex: number,
): MainWorkspacePromotableNode | null {
  return findAllPromotableDirectNodes(doc).find(item => item.index === nodeIndex) ?? null;
}

/** Formats raw JSON kernel error payloads into clean human-readable messages (#1970). */
export function formatDirectBridgeError(err: unknown, locale: 'en' | 'ko' = 'en'): string {
  const raw = (err instanceof Error ? err.message : String(err)).trim();
  if (!raw) return studioT(locale, 'directBridge.error.fallback');
  if (raw === 'Push/pull distance must be a non-zero number.') {
    return studioT(locale, 'directBridge.error.nonZero');
  }
  if (raw === 'Select an output body first.') {
    return studioT(locale, 'directBridge.error.selectBody');
  }
  if (raw === 'Select a planar face to push/pull.') {
    return studioT(locale, 'directBridge.error.selectFace');
  }
  // Parse embedded JSON kernel refusal payloads (e.g. `Direct-to-History edit failed evaluation: {"title":...,"detail":...}`).
  const jsonStart = raw.indexOf('{');
  const jsonEnd = raw.lastIndexOf('}');
  if (jsonStart >= 0 && jsonEnd > jsonStart) {
    try {
      const parsed = JSON.parse(raw.slice(jsonStart, jsonEnd + 1)) as {
        readonly title?: unknown;
        readonly detail?: unknown;
        readonly hint?: unknown;
        readonly code?: unknown;
      };
      const detail = typeof parsed.detail === 'string' ? parsed.detail.trim() : '';
      const hint = typeof parsed.hint === 'string' ? parsed.hint.trim() : '';
      if (detail) {
        const cleaned = detail.replace(/^\[[A-Z_]+\]\s*/, '').trim();
        if (/distance must be a finite nonzero native length/i.test(cleaned)) {
          return studioT(locale, 'directBridge.error.offsetRange');
        }
        return hint ? `${cleaned} (${hint})` : cleaned;
      }
      if (typeof parsed.title === 'string' && parsed.title.trim()) {
        return parsed.title.trim();
      }
    } catch {
      // Fall through to plain message cleanup below.
    }
  }
  return raw.replace(/^\[[A-Z_]+\]\s*/, '').trim();
}

/** Apply a coalescing direct face push-pull into History (with optional named parameter binding). */
export function runDirectPushPull(
  doc: StudioDoc,
  input: {
    readonly outputKey: string;
    readonly faceName: string;
    readonly distance: number;
    readonly parameterName?: string;
  },
): DirectHistoryResult {
  if (!input.outputKey) throw new Error('Select an output body first.');
  if (!input.faceName) throw new Error('Select a planar face to push/pull.');
  if (!Number.isFinite(input.distance) || Math.abs(input.distance) < 1e-6) {
    throw new Error('Push/pull distance must be a non-zero number.');
  }
  const param = input.parameterName?.trim() || undefined;
  return applyDirectEditToHistory(
    doc,
    {
      kind: 'push-pull-face',
      outputKey: input.outputKey,
      faces: [input.faceName],
      distance: input.distance,
      ...(param ? { parameterName: param } : {}),
    },
    { coalesce: true, validateEval: true },
  );
}

/** Promote an existing direct-edit node to a live named parameter on `doc.parameters`. */
export function runPromoteDirectNode(
  doc: StudioDoc,
  nodeIndex: number,
  parameterName: string,
): StudioDoc {
  const trimmed = parameterName.trim();
  if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(trimmed)) {
    throw new Error('Parameter name must start with a letter or underscore (e.g. PULL_1).');
  }
  const targetNode = doc.nodes[nodeIndex];
  if (targetNode?.kind === 'offset-face' && typeof targetNode.distance === 'number' && targetNode.faces.length === 1) {
    const faceTarget = targetNode.faces[0];
    let normal: [number, number, number] = [0, 0, 1];
    const parentEv = evaluateDoc(prefixDoc(doc, nodeIndex), 0);
    if (parentEv.ok) {
      const parentBody = parentEv.bodies.find(b => b.ref?.node === targetNode.parent.node && b.ref.side === targetNode.parent.side)
        ?? parentEv.bodies[0];
      const matchedFace = parentBody?.mesh.faces.find(
        f => (f.nativePlaneName ?? f.name.split('+')[0]) === faceTarget || f.name === faceTarget,
      );
      if (matchedFace?.normal) {
        const [nx, ny, nz] = matchedFace.normal;
        const nLen = Math.hypot(nx, ny, nz);
        if (nLen > 1e-9) normal = [nx / nLen, ny / nLen, nz / nLen];
      }
    }
    const axisDim = (c: number): Dim => {
      if (Math.abs(c) <= 1e-7) return 0;
      if (Math.abs(c - 1) <= 1e-6) return { parameter: trimmed };
      if (Math.abs(c + 1) <= 1e-6) return { expr: `-${trimmed}` };
      return { expr: `${Number(c.toFixed(8))} * ${trimmed}` };
    };
    const nextNodes = [...doc.nodes];
    nextNodes[nodeIndex] = {
      ...(targetNode.id ? { id: targetNode.id } : {}),
      kind: 'transform-face',
      parent: targetNode.parent,
      faces: [...targetNode.faces],
      mode: 'translate',
      offset: [axisDim(normal[0]), axisDim(normal[1]), axisDim(normal[2])],
    };
    return {
      ...doc,
      parameters: { ...doc.parameters, [trimmed]: targetNode.distance },
      nodes: nextNodes,
    };
  }
  const promoted = promoteDirectEditToParameter(doc, nodeIndex, trimmed);
  const updated = promoted.nodes[nodeIndex] as (ModelNode & { readonly name?: string }) | undefined;
  if (updated && updated.kind === 'transform-face' && 'name' in updated) {
    const rest = { ...updated } as Record<string, unknown>;
    delete rest.name;
    const nodes = [...promoted.nodes];
    nodes[nodeIndex] = rest as unknown as ModelNode;
    return { ...promoted, nodes };
  }
  return promoted;
}

/** Collapse an output body's feature history into a single exact lossless `base-feature` B-rep. */
export function runFreezeHistory(
  doc: StudioDoc,
  outputKey: string,
  baseName?: string,
): FreezeHistoryResult {
  if (!outputKey) throw new Error('Select an output body to freeze.');
  return freezeHistoryToBaseFeature(doc, outputKey, baseName?.trim() || undefined);
}
