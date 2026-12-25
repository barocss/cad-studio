// Private Studio preparation state. Bytes stay here until the explicit download action.
import type { StudioStep, StudioStepRootScope } from '@barocss/cad-model/engine';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { loadStudioLocale, t as studioT, type StudioLocale } from '../i18n/studioI18n';
import { stripGhostReferencesFromDoc } from '../assembly/ghostReferenceWorkflow';
export type StepMeshes = 'auto' | 'tessellated' | 'planar';
export interface StepOwner { doc: StudioDoc; shown: StudioDoc; evaluated: StudioDoc; name: string; fresh: boolean; hasBody: boolean; hasMeshes: boolean; hasVisibleMeshes: boolean }
export interface StepPreview {
  name: string;
  meshes: StepMeshes;
  rootScope: StudioStepRootScope;
  hasMeshes: boolean;
  stage: 'preparing' | 'ready' | 'error';
  profile: string;
  losses: readonly string[];
  omittedRootDatums?: StudioStep['omittedRootDatums'];
  source?: string;
  error?: string;
  size?: number;
  scope?: StudioStep['scope'];
  verification?: StudioStep['verification'];
}
type StepResult = Pick<StudioStep, 'text' | 'omitted' | 'omittedRootDatums'> & { source?: string; scope?: StudioStep['scope']; verification?: StudioStep['verification'] } | { error: string };
interface Options {
  current(): StepOwner;
  step(doc: StudioDoc, name: string, meshes: StepMeshes, rootScope: StudioStepRootScope): Promise<StepResult>;
  changed(value: StepPreview | null): void;
  notice(hint: string): void;
  download(bytes: Uint8Array, name: string, doc: StudioDoc, verification?: StudioStep['verification']): void;
}
function sameOwner(a: StepOwner, b: StepOwner): boolean { return b.fresh && b.hasBody && a.doc === b.doc && a.evaluated === b.evaluated && a.shown === b.shown && a.name === b.name; }
const STEP_TESSELLATED_ENTITY_RE = /\bTESSELLATED_(?:SOLID|SHELL|SHAPE_REPRESENTATION|SURFACE_SET)\b|\bTRIANGULATED_FACE\b/;

/**
 * Derives the localized STEP profile subtitle dynamically from actual exported bodies and STEP text (#1899).
 * Pure B-Rep solid(s) map to AP214; mixed B-Rep/mesh or assemblies map to AP242 so the panel subtitle
 * stays consistent with `stepExport.schemaAutoNote` and the completion toast.
 */
export function deriveStepProfile(
  text: string,
  options?: { readonly hasMeshes?: boolean; readonly hasAssembly?: boolean; readonly locale?: StudioLocale },
): string {
  const locale = options?.locale ?? loadStudioLocale();
  const schema = /FILE_SCHEMA\s*\(\s*\(\s*'([^']+)'/.exec(text)?.[1] ?? '';
  const isAssembly = Boolean(options?.hasAssembly) || text.includes('NEXT_ASSEMBLY_USAGE_OCCURRENCE');
  const hasTessellated = STEP_TESSELLATED_ENTITY_RE.test(text);
  const isMixedOrMesh = Boolean(options?.hasMeshes) || hasTessellated;
  if (schema.startsWith('AUTOMOTIVE_DESIGN')) {
    return studioT(locale, isAssembly ? 'stepExport.profile.ap214Assembly' : 'stepExport.profile.ap214Brep');
  }
  if (schema.startsWith('AP242_')) {
    if (isAssembly) return studioT(locale, 'stepExport.profile.ap242Assembly');
    if (isMixedOrMesh) return studioT(locale, 'stepExport.profile.ap242Mixed');
    return studioT(locale, 'stepExport.profile.ap214Brep');
  }
  return studioT(locale, 'stepExport.profile.generic');
}
export function createStepPreparation(options: Options) {
  let generation = 0, captured: StepOwner | null = null, bytes: Uint8Array | null = null;
  let preview: StepPreview | null = null;
  const publish = (value: StepPreview | null) => { preview = value; options.changed(value); };
  const discard = () => { generation++; captured = null; bytes = null; preview = null; };
  const cancel = () => { discard(); options.changed(null); };
  const reconcile = () => { if (captured && !sameOwner(captured, options.current())) cancel(); };
  const prepare = async (meshes: StepMeshes = 'auto', rootScope: StudioStepRootScope = 'all') => {
    discard(); const owner = options.current(), ticket = generation;
    if (!owner.fresh || !owner.hasBody) { options.changed(null); options.notice(!owner.fresh ? 'Wait for the current design and its placed parts to finish evaluating.' : 'There is no exportable body in the current design.'); return; }
    captured = owner;
    const pending: StepPreview = { name: owner.name, meshes, rootScope, hasMeshes: rootScope === 'visible' ? owner.hasVisibleMeshes : owner.hasMeshes,
      stage: 'preparing', profile: studioT(loadStudioLocale(), 'stepExport.profile.preparing'), losses: [] };
    publish(pending);
    try {
      const exportDoc = stripGhostReferencesFromDoc({ ...owner.shown, nodes: owner.evaluated.nodes, outputs: owner.evaluated.outputs });
      const result = await options.step(exportDoc, owner.name, meshes, rootScope);
      if (generation !== ticket) return;
      if (!sameOwner(owner, options.current())) { cancel(); return; }
      if ('error' in result) { publish({ ...pending, stage: 'error', error: result.error }); return; }
      const visible = result.scope?.excludedHiddenRootBodies !== undefined;
      if (visible !== (rootScope === 'visible') || visible && result.scope?.hiddenRootBodies !== 0) {
        publish({ ...pending, stage: 'error', error: 'Prepared STEP geometry does not match the selected root body scope.' }); return;
      }
      bytes = new TextEncoder().encode(result.text);
      const hasAssembly = (result.scope?.placedBodies ?? 0) > 0;
      publish({ ...pending, stage: 'ready', profile: deriveStepProfile(result.text, { hasMeshes: pending.hasMeshes, hasAssembly }), losses: [...(result.omitted ?? [])],
        ...(result.omittedRootDatums?.length ? { omittedRootDatums: result.omittedRootDatums } : {}),
        ...(result.source ? { source: result.source } : {}),
        ...(result.verification ? { verification: result.verification } : {}),
        size: bytes.byteLength, scope: result.scope ? { ...result.scope } : undefined });
    } catch (error) {
      if (generation !== ticket) return;
      if (!sameOwner(owner, options.current())) { cancel(); return; }
      publish({ ...pending, stage: 'error', error: error instanceof Error ? error.message : String(error) });
    }
  };
  const download = () => {
    if (!captured || !bytes || preview?.stage !== 'ready') return;
    if (!sameOwner(captured, options.current())) { cancel(); options.notice(studioT(loadStudioLocale(), 'stepExport.staleHint')); return; }
    const owner = captured, prepared = bytes, verification = preview.verification; discard(); options.changed(null);
    options.download(prepared, `${owner.name}.step`, owner.doc, verification);
  };
  return { prepare, download, cancel, reconcile, dispose: discard };
}
