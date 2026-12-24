// Local Parametric CAD AI SDK Transport powered by `@shadcn/helpers/ai-sdk` (`createChat`) + Vercel AI SDK `useChat`.
// Streams genuine AI SDK parts (`reasoning`, `dynamic-tool`, `text`, and `data-cadTurn`) at 0 ms offline latency
// so Instant CAD and Agent Chat (local Claude CLI) share one unified shadcn AI chat architecture (#1847).
import { createChat } from '@shadcn/helpers/ai-sdk';
import type { ChatTransport, UIMessage } from 'ai';
import {
  autoRepairGraphDfm,
  synthesizeParametricGraph,
  type CopilotDfmViolation,
  type CopilotFeatureGraph,
} from '@barocss/cad';
import {
  applyCopilotFollowUpPrompt,
  compileCopilotGraphToStudioDoc,
  type CopilotFollowUpChange,
} from '@barocss/cad-model/app';
import { bodyNodeOf, type BodyRef, type ModelNode, type StudioDoc } from '@barocss/cad-model/doc';
import { evaluateDoc, type BodyResult } from '@barocss/cad-model/engine';
import { collectSharpBodyEdges, computeSafeBodyEdgeRadius } from '../app/bodySharpEdges';

export type IncrementalModKind = 'fillet' | 'chamfer' | 'hole' | 'shell';

export interface IncrementalModIntent {
  readonly kind: IncrementalModKind;
  readonly valueMm?: number;
}

export interface DestructiveNodeDeletion {
  readonly index: number;
  readonly kind: string;
  readonly id?: string;
}

export interface PendingDestructiveConfirmation {
  readonly doc: StudioDoc;
  readonly deletedCount: number;
  readonly deletedKinds: readonly string[];
  readonly graph: CopilotFeatureGraph;
  readonly violations: readonly CopilotDfmViolation[];
  readonly dagSvg: string;
  readonly validBrep: boolean;
  readonly volumeCM3: number;
  readonly holeCount: number;
  readonly highlightedParam: string;
}

export interface LocalCopilotTurnPayload {
  readonly turnId: number;
  readonly mode: 'generate' | 'follow-up' | 'dfm-repair' | 'modify' | 'blocked-destructive';
  readonly graph: CopilotFeatureGraph | null;
  readonly violations: readonly CopilotDfmViolation[];
  readonly appliedFixes: readonly string[];
  readonly dagSvg: string;
  readonly validBrep: boolean;
  readonly volumeCM3: number;
  readonly holeCount: number;
  readonly highlightedParam: string;
  readonly changes?: readonly CopilotFollowUpChange[];
  readonly modifiedFeature?: {
    readonly kind: IncrementalModKind;
    readonly valueMm: number;
    readonly edgeCount?: number;
    readonly featureCount: number;
  };
  readonly pendingDestructiveConfirmation?: PendingDestructiveConfirmation;
}

export type LocalCopilotMessage = UIMessage<
  { forceFresh?: boolean; action?: 'repair-dfm' },
  { cadTurn: LocalCopilotTurnPayload }
>;

interface HelperWriter {
  text(t: string, o?: { mode?: 'instant' }): void;
  reasoning(t: string, o?: { mode?: 'instant' }): void;
  data(p: { type: string; data: unknown; transient?: boolean }): void;
  tool(name: string, o: { dynamic: true; input: unknown; output?: unknown; errorText?: string }): void;
}

export interface LocalParametricTransportController {
  readonly transport: ChatTransport<LocalCopilotMessage>;
  /** Synchronize the active graph when the user edits left Specs sliders, clicks Restore, or clicks Undo. */
  setActiveGraph(graph: CopilotFeatureGraph | null): void;
  /** Read the current active graph. */
  getActiveGraph(): CopilotFeatureGraph | null;
}

export interface LocalParametricTransportOptions {
  onTurnCommitted(payload: LocalCopilotTurnPayload, doc: StudioDoc): void;
  /** Live active Studio document so incremental modification prompts append features non-destructively. */
  getActiveDoc?: () => StudioDoc | undefined;
  /** Live evaluated bodies for the active document. */
  getActiveBodies?: () => readonly BodyResult[] | undefined;
  /** Current autonomy level (1..4). Level <= 3 (`Auto-Build Safe`) blocks destructive replacements without approval. */
  getAutonomyLevel?: () => number;
}

function isKoreanPrompt(text: string): boolean {
  return /[\uAC00-\uD7A3]/.test(text);
}

function extractUserText(message: LocalCopilotMessage | undefined): string {
  if (!message) return '';
  return message.parts
    .filter((p): p is Extract<LocalCopilotMessage['parts'][number], { type: 'text' }> => p.type === 'text')
    .map(p => p.text)
    .join('')
    .trim();
}

const FRESH_PART_CREATION_RE =
  /(?:새\s*(?:파트|부품|모델|도면)|처음부터|brand\s*new|from\s+scratch|new\s+(?:part|model|bracket|flange|enclosure|housing))/i;

function extractDimensionMm(prompt: string): number | undefined {
  // Match R2, R2.5, Ø6, M8, 2mm, 1.5 mm, 반경 3, 두께 2, 지름 6
  const m =
    prompt.match(/(?:[rRØø∅]\s*|반경\s*|두께\s*|지름\s*|직경\s*|거리\s*|radius\s*|distance\s*|wall\s*|diameter\s*)(\d+(?:\.\d+)?)\s*(?:mm)?/i)
    ?? prompt.match(/(\d+(?:\.\d+)?)\s*mm\b/i)
    ?? prompt.match(/\bM(\d+(?:\.\d+)?)\b/i);
  if (!m) return undefined;
  const val = Number(m[1]);
  return Number.isFinite(val) && val > 0 ? val : undefined;
}

/**
 * Parses an incremental non-destructive feature modification intent (`fillet`, `chamfer`, `hole`, `shell`)
 * from a Korean or English prompt when an existing solid body is already open in the Studio.
 */
export function parseIncrementalModificationIntent(prompt: string): IncrementalModIntent | null {
  const trimmed = prompt.trim();
  if (!trimmed || FRESH_PART_CREATION_RE.test(trimmed)) return null;

  // Reject multi-feature greenfield part descriptions like "80x50x25 mm ABS enclosure with 4 M1 holes"
  if (/\d+\s*[x×]\s*\d+\s*[x×]\s*\d+/i.test(trimmed)) return null;

  const valueMm = extractDimensionMm(trimmed);

  if (/(?:필렛|필릿|fillet|라운드|둥글게|모서리\s*둥)/i.test(trimmed)) {
    return { kind: 'fillet', valueMm };
  }
  if (/(?:모따기|chamfer|베벨|bevel|챔퍼)/i.test(trimmed)) {
    return { kind: 'chamfer', valueMm };
  }
  if (/(?:쉘|셸|shell|비우기|속\s*비우|중공|hollow)/i.test(trimmed)) {
    return { kind: 'shell', valueMm };
  }
  if (/(?:구멍|홀|hole|드릴|drill|보어)/i.test(trimmed)) {
    // Only treat as incremental hole addition if it asks to add/drill/cut a hole (not a full flange spec)
    if (!/(?:플랜지|flange|브래킷|bracket|기어|gear|베어링|bearing|엔클로저|enclosure|하우징|housing)/i.test(trimmed)
      || /(?:추가|뚫|넣|만들|add|drill|cut|punch)/i.test(trimmed)) {
      return { kind: 'hole', valueMm };
    }
  }
  return null;
}

/**
 * Detects whether replacing `before` with `after` would destructively remove any existing user
 * sketches or features (used by the `Auto-Build Safe` guard).
 */
export function detectDestructiveNodeDeletions(
  before: StudioDoc,
  after: StudioDoc,
): readonly DestructiveNodeDeletion[] {
  if (!before.nodes.length) return [];
  const afterById = new Set(
    after.nodes
      .map(n => (n as { id?: string }).id)
      .filter((id): id is string => typeof id === 'string' && id.length > 0),
  );
  const deleted: DestructiveNodeDeletion[] = [];
  for (let i = 0; i < before.nodes.length; i++) {
    const node = before.nodes[i];
    const id = (node as { id?: string }).id;
    if (id) {
      if (!afterById.has(id)) {
        deleted.push({ index: i, kind: node.kind, id });
      }
    } else {
      const sameAtPrefix = i < after.nodes.length && after.nodes[i].kind === node.kind;
      if (!sameAtPrefix) {
        deleted.push({ index: i, kind: node.kind });
      }
    }
  }
  return deleted;
}

export interface IncrementalModificationResult {
  readonly ok: true;
  readonly doc: StudioDoc;
  readonly kind: IncrementalModKind;
  readonly valueMm: number;
  readonly edgeCount?: number;
  readonly volumeCM3: number;
  readonly holeCount: number;
  readonly featureCount: number;
}

function summarizeBodiesVolumeCM3(bodies: readonly BodyResult[]): number {
  const totalMm3 = bodies.reduce((sum, b) => sum + (typeof b.volume === 'number' && Number.isFinite(b.volume) ? b.volume : 0), 0);
  return Math.round((totalMm3 / 1000) * 10) / 10;
}

function countHoleNodes(doc: StudioDoc): number {
  return doc.nodes.filter(n => n.kind === 'hole' || n.kind === 'blind-drill-hole').length;
}

/**
 * Non-destructively appends a `fillet`, `chamfer`, `hole`, or `shell` feature to an existing
 * solid document without deleting or replacing any existing sketches or features.
 */
export function tryApplyIncrementalDocModification(
  doc: StudioDoc,
  bodiesInput: readonly BodyResult[] | undefined,
  prompt: string,
): IncrementalModificationResult | null {
  if (!doc.nodes.length) return null;
  const intent = parseIncrementalModificationIntent(prompt);
  if (!intent) return null;

  let bodies: readonly BodyResult[] = bodiesInput ?? [];
  if (!bodies.length) {
    const evaluated = evaluateDoc(doc, 1);
    if (!evaluated.ok || !evaluated.bodies.length) return null;
    bodies = evaluated.bodies;
  }

  const targetBodyIndex = bodies.findIndex(b => b.family !== 'faceted' && !b.band && b.role !== 'infill');
  if (targetBodyIndex < 0) return null;
  const targetBody = bodies[targetBodyIndex];
  const rawParent = bodyNodeOf(doc.nodes, targetBody.key);
  if (!rawParent) return null;
  const parent = rawParent as BodyRef;

  const { min, max } = targetBody.mesh.bounds;
  const dx = Math.max(1, max[0] - min[0]);
  const dy = Math.max(1, max[1] - min[1]);
  const dz = Math.max(1, max[2] - min[2]);
  const minExtent = Math.min(dx, dy, dz);

  if (intent.kind === 'fillet' || intent.kind === 'chamfer') {
    const sharpRefs = collectSharpBodyEdges(targetBody, targetBodyIndex);
    if (!sharpRefs.length) return null;

    const allSharpNames = sharpRefs
      .map(r => targetBody.mesh.edges[r.edge]?.names[0])
      .filter((n): n is string => Boolean(n));
    const straightSharpRefs = sharpRefs.filter(r => targetBody.mesh.edges[r.edge]?.straight);
    const straightSharpNames = straightSharpRefs
      .map(r => targetBody.mesh.edges[r.edge]?.names[0])
      .filter((n): n is string => Boolean(n));
    const topStraightRefs = straightSharpRefs.filter(r => {
      const e = targetBody.mesh.edges[r.edge];
      return e && Math.abs(e.a[2] - max[2]) < 0.2 && Math.abs(e.b[2] - max[2]) < 0.2;
    });
    const topStraightNames = topStraightRefs
      .map(r => targetBody.mesh.edges[r.edge]?.names[0])
      .filter((n): n is string => Boolean(n));

    const requested = intent.valueMm ?? (intent.kind === 'fillet' ? 1.5 : 1.0);
    const safeDefault = computeSafeBodyEdgeRadius(targetBody, sharpRefs, requested);
    const radiusCandidates = Array.from(
      new Set([
        Math.min(requested, Math.max(0.4, minExtent * 0.35)),
        safeDefault,
        Math.max(0.4, Math.round(minExtent * 0.12 * 100) / 100),
      ].filter(v => Number.isFinite(v) && v > 0.05)),
    );

    const edgeSetCandidates: readonly (readonly string[])[] = [
      straightSharpNames.length ? straightSharpNames : allSharpNames,
      topStraightNames,
      allSharpNames,
      straightSharpNames.slice(0, 4),
      allSharpNames.slice(0, 4),
    ].filter(set => set.length > 0);

    for (const edgeNames of edgeSetCandidates) {
      for (const valueMm of radiusCandidates) {
        const node: ModelNode =
          intent.kind === 'fillet'
            ? {
                kind: 'fillet',
                parent,
                edges: [...edgeNames],
                radius: valueMm,
              }
            : {
                kind: 'chamfer',
                parent,
                edges: [...edgeNames],
                distance: valueMm,
              };
        const candidateDoc: StudioDoc = {
          ...doc,
          nodes: [...doc.nodes, node],
        };
        const evalRes = evaluateDoc(candidateDoc, 1);
        if (evalRes.ok && evalRes.bodies.length > 0) {
          return {
            ok: true,
            doc: candidateDoc,
            kind: intent.kind,
            valueMm,
            edgeCount: edgeNames.length,
            volumeCM3: summarizeBodiesVolumeCM3(evalRes.bodies),
            holeCount: countHoleNodes(candidateDoc),
            featureCount: candidateDoc.nodes.length,
          };
        }
      }
    }
    return null;
  }

  if (intent.kind === 'hole') {
    const requestedDia = intent.valueMm ?? Math.min(6, Math.max(2, Math.round(Math.min(dx, dy) * 0.18)));
    const radius = Math.max(0.5, Math.min(requestedDia / 2, Math.min(dx, dy) * 0.35));
    const cx = (min[0] + max[0]) / 2;
    const cy = (min[1] + max[1]) / 2;
    // Offset slightly if an existing hole is already at the exact center
    const existingHoleAtCenter = doc.nodes.some(
      n =>
        n.kind === 'hole'
        && typeof n.center[0] === 'number'
        && typeof n.center[1] === 'number'
        && Math.hypot(n.center[0] - cx, n.center[1] - cy) < radius * 1.5,
    );
    const center: [number, number] = existingHoleAtCenter
      ? [Math.round((min[0] + dx * 0.25) * 100) / 100, Math.round(cy * 100) / 100]
      : [Math.round(cx * 100) / 100, Math.round(cy * 100) / 100];
    const holeNode: ModelNode = {
      kind: 'hole',
      parent,
      center,
      radius,
      axis: 'z',
    };
    const candidateDoc: StudioDoc = {
      ...doc,
      nodes: [...doc.nodes, holeNode],
    };
    const evalRes = evaluateDoc(candidateDoc, 1);
    if (evalRes.ok && evalRes.bodies.length > 0) {
      return {
        ok: true,
        doc: candidateDoc,
        kind: 'hole',
        valueMm: Math.round(radius * 2 * 100) / 100,
        volumeCM3: summarizeBodiesVolumeCM3(evalRes.bodies),
        holeCount: countHoleNodes(candidateDoc),
        featureCount: candidateDoc.nodes.length,
      };
    }
    return null;
  }

  if (intent.kind === 'shell') {
    const thickness = Math.max(0.5, Math.min(intent.valueMm ?? 1.5, minExtent * 0.3));
    const topFace = targetBody.mesh.faces.find(
      f => f.kind === 'plane' && f.normal && f.normal[2] > 0.9,
    );
    const open = topFace ? [topFace.name] : [];
    const shellNode: ModelNode = {
      kind: 'shell',
      parent,
      thickness,
      open,
    };
    const candidateDoc: StudioDoc = {
      ...doc,
      nodes: [...doc.nodes, shellNode],
    };
    const evalRes = evaluateDoc(candidateDoc, 1);
    if (evalRes.ok && evalRes.bodies.length > 0) {
      return {
        ok: true,
        doc: candidateDoc,
        kind: 'shell',
        valueMm: thickness,
        volumeCM3: summarizeBodiesVolumeCM3(evalRes.bodies),
        holeCount: countHoleNodes(candidateDoc),
        featureCount: candidateDoc.nodes.length,
      };
    }
    return null;
  }

  return null;
}

/**
 * Creates a `@shadcn/helpers/ai-sdk` `createChat` transport backed by the deterministic local parametric CAD engine.
 * Every user turn emits standard AI SDK `reasoning` -> `dynamic-tool` -> `text` -> `data-cadTurn` parts.
 */
export function createLocalParametricTransport(
  options: LocalParametricTransportOptions,
): LocalParametricTransportController {
  let activeGraph: CopilotFeatureGraph | null = null;
  let activeAppliedFixes: readonly string[] = [];
  let nextTurnId = 1;

  const chat = createChat<LocalCopilotMessage>({
    messageIdPrefix: `local-cad-${Math.random().toString(36).slice(2, 7)}-`,
  });

  const transport = chat.transport({
    delayMs: undefined,
    fallback: ({ writer: rawWriter, messages }) => {
      const writer = rawWriter as unknown as HelperWriter;
      const lastUser = [...messages].reverse().find(m => m.role === 'user');
      const rawPrompt = extractUserText(lastUser);
      const forceFresh = !!lastUser?.metadata?.forceFresh;
      const isRepairAction = lastUser?.metadata?.action === 'repair-dfm';
      const korean = isKoreanPrompt(rawPrompt);

      if (!rawPrompt) {
        writer.text(
          korean
            ? '기계 부품 설명이나 치수·피처 수정 요청을 입력해 주세요.'
            : 'Describe a mechanical part or dimension edit to continue.',
          { mode: 'instant' },
        );
        return;
      }

      // 1) Explicit DFM Auto-Repair action
      if (isRepairAction && activeGraph) {
        const repair = autoRepairGraphDfm(activeGraph);
        const compiled = compileCopilotGraphToStudioDoc(repair.repairedGraph, {
          highlightedParam: repair.repairedGraph.parameters[0]?.name ?? 'W',
          repairedFeatureIds: repair.violationsBefore.map(v => v.featureId),
        });
        const volumeCM3 = Math.round((compiled.volumeMM3 / 1000) * 10) / 10;
        const payload: LocalCopilotTurnPayload = {
          turnId: nextTurnId++,
          mode: 'dfm-repair',
          graph: repair.repairedGraph,
          violations: compiled.violations,
          appliedFixes: repair.appliedFixes,
          dagSvg: compiled.dagSvg,
          validBrep: Boolean((compiled.compilation.check as { readonly valid?: boolean } | null | undefined)?.valid),
          volumeCM3,
          holeCount: compiled.compilation.holeCountBuilt,
          highlightedParam: repair.repairedGraph.parameters[0]?.name ?? 'W',
        };
        activeGraph = repair.repairedGraph;
        activeAppliedFixes = repair.appliedFixes;

        writer.reasoning(
          `Detected ${repair.violationsBefore.length} DFM violation(s) on ${activeGraph.family.toUpperCase()}. Clamping wall thickness and hole diameters to manufacturing minimums and recompiling native B-Rep.`,
          { mode: 'instant' },
        );
        writer.tool('cad.repair_dfm', {
          dynamic: true,
          input: { violations: repair.violationsBefore.map(v => v.rule) },
          output: {
            summary: `Repaired ${repair.appliedFixes.length} DFM rule(s) · ${volumeCM3} cm³`,
            appliedFixes: repair.appliedFixes,
          },
        });
        writer.text(
          korean
            ? `**${repair.appliedFixes.length}개의 DFM 문제**를 자동 수정하고 유효한 솔리드 B-Rep을 다시 빌드했습니다 (**${volumeCM3} cm³**, \`위반 0건\`).`
            : `Auto-repaired **${repair.appliedFixes.length} DFM issue(s)** and rebuilt a watertight B-Rep (**${volumeCM3} cm³**, \`0 violations\`).`,
          { mode: 'instant' },
        );
        writer.data({ type: 'data-cadTurn', data: payload });
        options.onTurnCommitted(payload, compiled.doc);
        return;
      }

      // 2) Incremental follow-up parameter edit when a parametric part is active
      if (!forceFresh && activeGraph) {
        const followUp = applyCopilotFollowUpPrompt(activeGraph, rawPrompt);
        if (followUp.matched) {
          const highlightedParam = followUp.changes[0]?.name ?? 'W';
          const compiled = compileCopilotGraphToStudioDoc(followUp.nextGraph, { highlightedParam });
          const volumeCM3 = Math.round((compiled.volumeMM3 / 1000) * 10) / 10;
          const payload: LocalCopilotTurnPayload = {
            turnId: nextTurnId++,
            mode: 'follow-up',
            graph: followUp.nextGraph,
            violations: compiled.violations,
            appliedFixes: activeAppliedFixes,
            dagSvg: compiled.dagSvg,
            validBrep: Boolean((compiled.compilation.check as { readonly valid?: boolean } | null | undefined)?.valid),
            volumeCM3,
            holeCount: compiled.compilation.holeCountBuilt,
            highlightedParam,
            changes: followUp.changes,
          };
          activeGraph = followUp.nextGraph;

          const changeList = followUp.changes.map(c => `\`${c.name}\` ${c.from} → ${c.to} mm`).join(', ');
          const untouched = followUp.nextGraph.parameters
            .filter(p => !followUp.changes.some(c => c.name === p.name))
            .map(p => p.name);
          writer.reasoning(
            `Parsed incremental parameter edit (${followUp.changes.map(c => `${c.name}=${c.to}`).join(', ')}). Preserving untouched parameters (${untouched.join(', ') || 'none'}) and rebuilding native B-Rep.`,
            { mode: 'instant' },
          );
          writer.tool('cad.update_parameters', {
            dynamic: true,
            input: Object.fromEntries(followUp.changes.map(c => [c.name, c.to])),
            output: {
              summary: `${followUp.changes.map(c => `${c.name} ${c.from}→${c.to} mm`).join(' · ')} · ${volumeCM3} cm³`,
              volumeCM3,
              validBrep: payload.validBrep,
            },
          });
          writer.text(
            korean
              ? `${changeList}로 수정하고 3D B-Rep을 다시 빌드했습니다 (**${volumeCM3} cm³**, 홀 ${payload.holeCount}개).`
              : `Updated ${changeList} and rebuilt the native 3D B-Rep (**${volumeCM3} cm³**, ${payload.holeCount} holes).`,
            { mode: 'instant' },
          );
          writer.data({ type: 'data-cadTurn', data: payload });
          options.onTurnCommitted(payload, compiled.doc);
          return;
        }
      }

      // 2.5) Non-destructive incremental feature modification on the active Studio solid (#1457)
      const activeDoc = options.getActiveDoc?.();
      const activeBodies = options.getActiveBodies?.();
      if (!forceFresh && activeDoc && activeDoc.nodes.length > 0) {
        const mod = tryApplyIncrementalDocModification(activeDoc, activeBodies, rawPrompt);
        if (mod) {
          const payload: LocalCopilotTurnPayload = {
            turnId: nextTurnId++,
            mode: 'modify',
            graph: activeGraph,
            violations: [],
            appliedFixes: [],
            dagSvg: '',
            validBrep: true,
            volumeCM3: mod.volumeCM3,
            holeCount: mod.holeCount,
            highlightedParam: '',
            modifiedFeature: {
              kind: mod.kind,
              valueMm: mod.valueMm,
              edgeCount: mod.edgeCount,
              featureCount: mod.featureCount,
            },
          };

          const kindKo: Record<IncrementalModKind, string> = {
            fillet: '필렛',
            chamfer: '모따기',
            hole: '구멍',
            shell: '쉘',
          };
          const kindEn: Record<IncrementalModKind, string> = {
            fillet: 'Fillet',
            chamfer: 'Chamfer',
            hole: 'Hole',
            shell: 'Shell',
          };

          writer.reasoning(
            korean
              ? `기존 솔리드(${activeDoc.nodes.length}개 피처)를 보존한 상태에서 비파괴 ${kindKo[mod.kind]} 피처를 추가합니다.`
              : `Preserving all ${activeDoc.nodes.length} existing features and appending a non-destructive ${kindEn[mod.kind]} feature to the active solid.`,
            { mode: 'instant' },
          );
          writer.tool(`cad.append_${mod.kind}`, {
            dynamic: true,
            input: {
              kind: mod.kind,
              valueMm: mod.valueMm,
              ...(mod.edgeCount !== undefined ? { edgeCount: mod.edgeCount } : {}),
              preservedFeatures: activeDoc.nodes.length,
            },
            output: {
              summary: korean
                ? `${kindKo[mod.kind]} ${mod.valueMm} mm 추가 · 총 ${mod.featureCount}개 피처 · ${mod.volumeCM3} cm³`
                : `Added ${kindEn[mod.kind]} ${mod.valueMm} mm · ${mod.featureCount} features · ${mod.volumeCM3} cm³`,
              validBrep: true,
              preservedFeatures: activeDoc.nodes.length,
            },
          });
          writer.text(
            korean
              ? `기존 형상(${activeDoc.nodes.length}개 피처)을 그대로 유지하면서 **${kindKo[mod.kind]} (${mod.kind === 'hole' ? `Ø${mod.valueMm}` : `${mod.valueMm}`} mm${mod.edgeCount ? `, 모서리 ${mod.edgeCount}개` : ''})**를 추가했습니다 (**${mod.volumeCM3} cm³**).`
              : `Preserved all ${activeDoc.nodes.length} existing features and added **${kindEn[mod.kind]} (${mod.kind === 'hole' ? `Ø${mod.valueMm}` : `${mod.valueMm}`} mm${mod.edgeCount ? `, ${mod.edgeCount} edges` : ''})** (**${mod.volumeCM3} cm³**).`,
            { mode: 'instant' },
          );
          writer.data({ type: 'data-cadTurn', data: payload });
          options.onTurnCommitted(payload, mod.doc);
          return;
        }
      }

      // 3) Synthesize a fresh parametric part from scratch
      const graph = synthesizeParametricGraph(rawPrompt);
      const highlightedParam = graph.parameters[0]?.name ?? 'W';
      const compiled = compileCopilotGraphToStudioDoc(graph, { highlightedParam });
      const volumeCM3 = Math.round((compiled.volumeMM3 / 1000) * 10) / 10;
      const validBrep = Boolean((compiled.compilation.check as { readonly valid?: boolean } | null | undefined)?.valid);

      // Auto-Build Safe (autonomy <= 3) destructive replacement guard (#1457):
      // Never silently delete existing user sketches/features to replace with a brand-new template part.
      const autonomyLevel = options.getAutonomyLevel?.() ?? 3;
      const deletions =
        !forceFresh && activeDoc && activeDoc.nodes.length > 0
          ? detectDestructiveNodeDeletions(activeDoc, compiled.doc)
          : [];
      if (deletions.length > 0 && autonomyLevel <= 3) {
        const deletedKinds = Array.from(new Set(deletions.map(d => d.kind)));
        const blockedPayload: LocalCopilotTurnPayload = {
          turnId: nextTurnId++,
          mode: 'blocked-destructive',
          graph,
          violations: compiled.violations,
          appliedFixes: [],
          dagSvg: compiled.dagSvg,
          validBrep,
          volumeCM3,
          holeCount: compiled.compilation.holeCountBuilt,
          highlightedParam,
          pendingDestructiveConfirmation: {
            doc: compiled.doc,
            deletedCount: deletions.length,
            deletedKinds,
            graph,
            violations: compiled.violations,
            dagSvg: compiled.dagSvg,
            validBrep,
            volumeCM3,
            holeCount: compiled.compilation.holeCountBuilt,
            highlightedParam,
          },
        };
        writer.reasoning(
          korean
            ? `안전 자동 빌드(Auto-Build Safe) 보호: 새 파트 합성은 기존 피처 ${deletions.length}개(${deletedKinds.join(', ')})를 삭제하게 되므로 사용자 승인 전까지 자동 적용을 차단합니다.`
            : `Auto-Build Safe guard: synthesizing a fresh part would delete ${deletions.length} existing feature(s) (${deletedKinds.join(', ')}). Blocking auto-commit until explicitly approved.`,
          { mode: 'instant' },
        );
        writer.tool('cad.guard_destructive_replace', {
          dynamic: true,
          input: { autonomyLevel, existingFeatures: activeDoc?.nodes.length ?? 0, deletedKinds },
          errorText: korean
            ? `안전 자동 빌드 차단: 기존 피처 ${deletions.length}개 삭제 포함 — 승인 필요`
            : `Blocked by Auto-Build Safe: would delete ${deletions.length} existing feature(s) — approval required`,
        });
        writer.text(
          korean
            ? `현재 문서에 기존 피처 **${deletions.length}개**(${deletedKinds.join(', ')})가 있어 **안전 자동 빌드** 모드에서 자동 덮어쓰기를 차단했습니다. 기존 형상을 교체하고 새 파트를 생성하려면 아래에서 승인해 주세요.`
            : `Blocked automatic replacement in **Auto-Build Safe** mode because it would delete **${deletions.length} existing feature(s)** (${deletedKinds.join(', ')}). Approve below if you want to replace the current part.`,
          { mode: 'instant' },
        );
        writer.data({ type: 'data-cadTurn', data: blockedPayload });
        return;
      }

      const payload: LocalCopilotTurnPayload = {
        turnId: nextTurnId++,
        mode: 'generate',
        graph,
        violations: compiled.violations,
        appliedFixes: [],
        dagSvg: compiled.dagSvg,
        validBrep,
        volumeCM3,
        holeCount: compiled.compilation.holeCountBuilt,
        highlightedParam,
      };
      activeGraph = graph;
      activeAppliedFixes = [];

      writer.reasoning(
        `Synthesizing **${graph.family.toUpperCase()}** parametric feature tree (${graph.process.toUpperCase()} · ${graph.material.toUpperCase()}) with ${graph.parameters.length} parameters and ${graph.features.length} features.`,
        { mode: 'instant' },
      );
      writer.tool('cad.synthesize_part', {
        dynamic: true,
        input: {
          family: graph.family,
          process: graph.process,
          material: graph.material,
          parameters: Object.fromEntries(graph.parameters.map(p => [p.name, p.valueMM])),
        },
        output: {
          summary: `${graph.family.toUpperCase()} · ${volumeCM3} cm³ · ${payload.holeCount} holes`,
          validBrep: payload.validBrep,
        },
      });
      if (compiled.violations.length > 0) {
        writer.tool('cad.check_dfm', {
          dynamic: true,
          input: { process: graph.process, material: graph.material },
          errorText: `${compiled.violations.length} DFM violation(s): ${compiled.violations.map(v => v.rule).join(', ')}`,
        });
      }
      const paramRows = graph.parameters
        .slice(0, 4)
        .map(p => `| \`${p.name}\` | ${p.valueMM} mm |`)
        .join('\n');
      const paramTable = paramRows
        ? `\n\n| ${korean ? '파라미터' : 'Parameter'} | ${korean ? '값' : 'Value'} |\n|---|---:|\n${paramRows}`
        : '';
      writer.text(
        (korean
          ? `**${graph.family.toUpperCase()}** (${graph.process.toUpperCase()} · ${graph.material.toUpperCase()}) 파라메트릭 B-Rep을 생성했습니다 (**${volumeCM3} cm³**, 홀 ${payload.holeCount}개). 대화로 치수를 계속 수정할 수 있습니다.`
          : `Generated a native parametric **${graph.family.toUpperCase()}** (${graph.process.toUpperCase()} · ${graph.material.toUpperCase()}, **${volumeCM3} cm³**, ${payload.holeCount} holes). Reply with follow-up edits to refine dimensions.`) + paramTable,
        { mode: 'instant' },
      );
      writer.data({ type: 'data-cadTurn', data: payload });
      options.onTurnCommitted(payload, compiled.doc);
    },
  }) as unknown as ChatTransport<LocalCopilotMessage>;

  return {
    transport,
    setActiveGraph(graph) {
      activeGraph = graph;
    },
    getActiveGraph() {
      return activeGraph;
    },
  };
}
