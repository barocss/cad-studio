import { isStraightHexagonalExtrusion } from '@barocss/cad-model/doc';
import type { Ctx } from '@barocss/cad-model/app';
import { bodyKeyFor } from '@barocss/cad-model/doc';
import { friendlyCause } from '@barocss/cad-model/engine/errors';
import { type FriendlyError } from '@barocss/cad-model/engine';
import { isRefusal } from '@barocss/cad-model/engine';
import { closedFilletPerimeter } from './closedFilletPerimeter';
import { DRAFT_EDIT } from '@barocss/cad-model/app';
import { PIVOT_FACE } from '@barocss/cad-model/app';
import { formatMeshSubdFramesError, sanitizeInternalBodyIds } from '../features/mesh/meshSubdFramesErrorSanitizer';
import { loadStudioLocale, t as studioT } from '../i18n/studioI18n';
import { diagnoseFilletBottleneck, type FilletEdgeRef } from '../app/filletTangentAndBottleneck';

function collectSelectedEdgeRefsForDiagnostics(ctx?: Ctx): FilletEdgeRef[] {
  if (!ctx) return [];
  if (ctx.selection.edges.length > 0) {
    return ctx.selection.edges.map(e => ({ body: e.body, edge: e.edge }));
  }
  if (ctx.selection.faces.length > 0) {
    const refs: FilletEdgeRef[] = [];
    const seen = new Set<string>();
    for (const fSel of ctx.selection.faces) {
      const mesh = ctx.bodies[fSel.body]?.mesh;
      if (!mesh) continue;
      for (let ei = 0; ei < mesh.edges.length; ei++) {
        const edge = mesh.edges[ei];
        if (!edge || edge.boundary) continue;
        if (edge.faces[0] === fSel.face || edge.faces[1] === fSel.face) {
          const key = `${fSel.body}:${ei}`;
          if (!seen.has(key)) {
            seen.add(key);
            refs.push({ body: fSel.body, edge: ei });
          }
        }
      }
    }
    return refs;
  }
  return [];
}

/** Explicit, named rows that the existing Edit picked edges list can remove. */
function removablePickedEdgeCount(ctx: Ctx): number | null {
  const picked = ctx.selection.edges;
  if (picked.length < 2 || ctx.selection.faces.length || ctx.direct?.length) return null;
  const bodyIndex = picked[0].body, body = ctx.bodies[bodyIndex], ref = body?.ref;
  const node = ref && ctx.doc.nodes[ref.node];
  if (!Number.isInteger(bodyIndex) || !body || !ref || !node || node.suppressed || node.held
    || bodyKeyFor(ctx.doc.nodes, ref.node, ref.side) !== body.key
    || picked.some(p => p.body !== bodyIndex || !Number.isInteger(p.edge) || !body.mesh.edges[p.edge])
    || new Set(picked.map(p => p.edge)).size !== picked.length) return null;
  for (const pick of picked) {
    const edge = body.mesh.edges[pick.edge];
    if (!edge.names.length || new Set(edge.names).size !== edge.names.length
      || edge.names.some(name => !name || body.mesh.edges.filter(e => e.names.includes(name)).length !== 1)) return null;
  }
  return picked.length;
}

function stripRawErrorPrefix(raw: string): string {
  return raw
    .replace(/^Error:\s*/i, '')
    .replace(/^\[[A-Z0-9_]+\]\s*/, '')
    .replace(/\bBOOLEAN_REFUSED\b:?\s*/g, '')
    .trim();
}

/** Explain only owned build refusals whose command and selection prove the recovery. */
export function commandBuildFailure(command: string, cause: unknown, ctx?: Ctx): FriendlyError {
  if (command === 'shell' && isRefusal(cause, 'SHELL_DISCONNECTED')) return friendlyCause(cause);
  if (command === 'fillet' && ctx && isRefusal(cause, 'FILLET_CHAIN')
    && cause.message === '[FILLET_CHAIN] An interior radius needs one original straight edge.') {
    const count = removablePickedEdgeCount(ctx);
    if (count !== null) return { title: 'An interior radius needs one original straight edge',
      hint: `${count} edges are picked. Open Edit picked edges and remove the extra edges, keeping one original straight edge.`,
      detail: cause.message, code: cause.code };
  }
  if (command === 'fillet' && ctx && isRefusal(cause, 'FILLET_CHAIN')
    && cause.message === '[FILLET_CHAIN] A varying radius needs the picked edges to form one open chain: its two ends take the two radii.') {
    const perimeter = closedFilletPerimeter(ctx);
    if (perimeter) {
      const locale = loadStudioLocale();
      return {
        title: studioT(locale, 'fillet.closedPerimeter.title'),
        hint: studioT(locale, 'fillet.closedPerimeter.hint') + (perimeter.individuallyPicked
          ? ` ${studioT(locale, 'fillet.closedPerimeter.removeHint')}` : ''),
        detail: cause.message,
        code: cause.code,
      };
    }
  }
  if ((command === 'draft' || command === DRAFT_EDIT || command === PIVOT_FACE) && isRefusal(cause, 'DRAFT_ANGLE')) return friendlyCause(cause);
  if (command === 'place-on-face' && isRefusal(cause)) return friendlyCause(cause);
  if (command === 'offset-face' && ctx && isRefusal(cause, 'VALUE')
    && cause.message === '[VALUE] Offset face: the other cap is not a congruent native right-prism cap.'
    && ctx.selection.faces.length === 1) {
    const picked = ctx.selection.faces[0], body = ctx.bodies[picked.body], ref = body?.ref;
    const node = ref && ctx.doc.nodes[ref.node];
    if (ref?.side === 'solid' && node?.kind === 'extrude' && node.draft
      && bodyKeyFor(ctx.doc.nodes, ref.node, ref.side) === body.key) {
      return { title: 'Offset face does not support this tapered cap',
        hint: 'Changing Offset distance will not enable this face. Cancel Offset face, then open the original Extrude in History and edit Distance to change its height.',
        detail: cause.message, code: cause.code };
    }
  }
  if (command === 'offset-face' && ctx && isRefusal(cause, 'VALUE')
    && cause.message === '[VALUE] Offset face: the current native topology is outside the unpartitioned cap profile.'
    && ctx.selection.faces.length === 1) {
    const picked = ctx.selection.faces[0], body = ctx.bodies[picked.body], ref = body?.ref;
    const node = ref && ctx.doc.nodes[ref.node], face = body?.mesh.faces[picked.face];
    const sketch = node?.kind === 'extrude' ? ctx.doc.nodes[node.sketch] : undefined;
    if (ref?.side === 'solid' && node?.kind === 'extrude' && isStraightHexagonalExtrusion(ctx.doc.nodes, node)
      && sketch?.kind === 'sketch' && !sketch.plane && face?.nativeAxisPlane && face.nativeAxisPlane.axis !== 'z'
      && bodyKeyFor(ctx.doc.nodes, ref.node, ref.side) === body.key) {
      return { title: 'Offset face does not support this prism side',
        hint: 'Changing Offset distance will not enable this face. Cancel Offset face and select a wall on a straight convex hexagonal prism.',
        detail: cause.message, code: cause.code };
    }
  }
  if (command === 'distribute' && isRefusal(cause, 'NO_ROOM', 'NO_CHANGE', 'ALIGN_PICK', 'PART_MATED', 'VALUE')) {
    const hint = cause.message.replace(/^\[[A-Z0-9_]+\]\s*/, '');
    const title = cause.code === 'NO_ROOM'
      ? 'Not enough room for equal gaps'
      : cause.code === 'NO_CHANGE'
        ? 'Already evenly distributed'
        : 'Cannot distribute selection';
    return { title, hint, detail: cause.message, code: cause.code };
  }
  if (command === 'curve-feature-pattern' && isRefusal(cause, 'VALUE')) {
    return friendlyCause(cause);
  }
  if (command === 'chamfer' && isRefusal(cause, 'VALUE', 'BAD_REFERENCE')) {
    const rawMsg = cause.message.replace(/^\[[A-Z0-9_]+\]\s*/, '');
    const chamferMatch = rawMsg.match(/(\d+)\s*\/\s*(\d+)\s+edges?\s+chamferable\s+at\s+([\d.]+)\s*mm/i);
    if (chamferMatch && ctx) {
      const locale = loadStudioLocale();
      const kernelChamferable = Number(chamferMatch[1]);
      const kernelTotal = Number(chamferMatch[2]);
      const requested = Number(chamferMatch[3]);
      const parsedSafeMatch = rawMsg.match(/safe\s+maximum\s*[≈~:=]?\s*([\d.]+)\s*mm/i);
      const parsedSafe = parsedSafeMatch ? Number(parsedSafeMatch[1]) : Infinity;
      const selectedRefs = collectSelectedEdgeRefsForDiagnostics(ctx);
      const effectiveTotal = selectedRefs.length > 0 ? selectedRefs.length : kernelTotal;
      const effectiveChamferable = Math.min(kernelChamferable, effectiveTotal);
      const bottleneck = selectedRefs.length > 0 && Number.isFinite(requested) && requested > 0
        ? diagnoseFilletBottleneck(ctx.bodies, selectedRefs, requested)
        : null;
      const geomSafe = bottleneck?.maxSafeRadiusMm ?? Infinity;
      const safeMaxRaw = Math.min(parsedSafe, geomSafe);
      const safeMax = Number.isFinite(safeMaxRaw) && safeMaxRaw > 0
        ? Math.round(safeMaxRaw * 100) / 100
        : (Number.isFinite(parsedSafe) ? parsedSafe : 0.1);
      return {
        title: studioT(locale, 'chamfer.error.oversizedDistanceTitle'),
        hint: studioT(locale, 'chamfer.error.oversizedDistanceHint', {
          chamferable: effectiveChamferable,
          total: effectiveTotal,
          requested: Number.isFinite(requested) ? requested : chamferMatch[3],
          safeMax,
        }),
        detail: cause.message,
        code: cause.code,
      };
    }
  }
  if (command === 'sheet-plate') {
    const rawSheet = cause instanceof Error ? cause.message : String(cause);
    if (
      (isRefusal(cause) && (String(cause.code) === 'CAPABILITY' || isRefusal(cause, 'VALUE', 'BAD_REFERENCE')))
      || /\b(?:CAPABILITY|no matching history step|multiple.*region|single.*loop|single.*profile)\b/i.test(rawSheet)
    ) {
      const locale = loadStudioLocale();
      return {
        title: studioT(locale, 'sheetPlate.error.singleRegionTitle'),
        hint: studioT(locale, 'sheetPlate.error.singleRegionHint'),
        detail: rawSheet,
        code: isRefusal(cause) ? cause.code : 'CAPABILITY',
      };
    }
  }
  if (command === 'fillet' && isRefusal(cause, 'VALUE') && cause.message.includes('open surface')) {
    const locale = loadStudioLocale();
    return {
      title: studioT(locale, 'surface.error.openSurfaceFilletTitle'),
      hint: studioT(locale, 'surface.error.openSurfaceFilletHint'),
      detail: cause.message,
      code: cause.code,
    };
  }
  if ((command === 'thicken' || command === 'edit') && isRefusal(cause) && /folds across a tight curve|tighter than this wall thickness/i.test(cause.message)) {
    const locale = loadStudioLocale();
    return {
      title: studioT(locale, 'surface.error.thickenFoldTitle'),
      hint: studioT(locale, 'surface.error.thickenFoldHint'),
      detail: cause.message,
      code: cause.code,
    };
  }
  if (command === 'sew' && isRefusal(cause) && /unmatched edges|could not be matched/i.test(cause.message)) {
    const locale = loadStudioLocale();
    const countMatch = /(\d+)\s+edges?\s+could\s+not\s+be\s+matched/i.exec(cause.message);
    return {
      title: studioT(locale, 'surface.error.sewUnmatchedTitle'),
      hint: studioT(locale, 'surface.error.sewUnmatchedHint', { count: countMatch?.[1] ?? '?' }),
      detail: cause.message,
      code: cause.code,
    };
  }
  if ((command === 'surface-emboss' || command === 'sew' || command === 'project-curve'
    || command === 'surface-extrude' || command === 'surface-revolve' || command === 'surface-loft' || command === 'surface-sweep' || command === 'offset-surface' || command === 'ruled-surface' || command === 'extend-surface' || command === 'cap-surface' || command === 'reverse-surface' || command === 'unstitch-surface' || command === 'untrim-surface' || command === 'trim-surface'
    || command === 'surface-patch' || command === 'chamfer')
    && isRefusal(cause, 'VALUE', 'BAD_REFERENCE')) {
    const mapped = friendlyCause(cause);
    if (mapped.title !== 'The kernel could not build this') return mapped;
    return {
      title: 'Invalid input',
      hint: cause.message.replace(/^\[[A-Z0-9_]+\]\s*/, ''),
      detail: cause.message,
      code: cause.code,
    };
  }
  if (command === 'split-bed'
    && isRefusal(cause, 'NOT_NEEDED', 'ONE_BODY', 'NO_PRINTER', 'DIRECTION_NOT_AXIS', 'TOO_BIG_TWO_WAYS', 'NO_ROOM', 'BAD_CONNECTOR')) {
    const locale = loadStudioLocale();
    const raw = sanitizeInternalBodyIds(cause.message.replace(/^\[[A-Z0-9_]+\]\s*/, ''), locale);
    const hint = raw ? raw[0].toUpperCase() + raw.slice(1) : raw;
    const title = cause.code === 'NOT_NEEDED'
      ? studioT(locale, 'mesh.splitBed.alreadyFitsBed')
      : studioT(locale, 'mesh.splitBed.cannotSplitTitle');
    return { title, hint, detail: cause.message, code: cause.code };
  }
  if ((command === 'weld-bead' || command === 'gusset' || command === 'end-cap')
    && isRefusal(cause)
    && (String(cause.code) === 'CAP_END' || String(cause.code) === 'BEAD_SEAM_NOT_PLANAR' || String(cause.code) === 'GUSSET_FIT' || String(cause.code) === 'BEAD_KIND')) {
    const locale = loadStudioLocale();
    const sanitized = formatMeshSubdFramesError(cause.code, locale);
    return {
      title: studioT(locale, 'hud.invalidInputTitle'),
      hint: sanitized.message,
      detail: cause.message,
      code: cause.code,
    };
  }
  if ((command === 'weld-bead' || command === 'gusset' || command === 'end-cap')
    && isRefusal(cause, 'VALUE', 'GUSSET_PICK', 'CAP_PICK', 'BAD_REFERENCE')) {
    const locale = loadStudioLocale();
    return {
      title: studioT(locale, 'hud.invalidInputTitle'),
      hint: sanitizeInternalBodyIds(cause.message.replace(/^\[[A-Z0-9_]+\]\s*/, ''), locale),
      detail: cause.message,
      code: cause.code,
    };
  }
  if (command === 'extrude' && isRefusal(cause, 'BAD_REFERENCE', 'VALUE')) {
    const raw = cause.message.replace(/^\[[A-Z0-9_]+\]\s*/, '');
    const title = raw.startsWith('Extrude region:') ? 'Cannot extrude this region' : 'Invalid input';
    const hint = raw.startsWith('Extrude region:')
      ? raw.replace(/^Extrude region:\s*/, '').replace(/^([a-z])/, (_, c: string) => c.toUpperCase())
      : raw;
    return { title, hint, detail: cause.message, code: cause.code };
  }
  if (command === 'transform-face' && isRefusal(cause, 'BAD_REFERENCE', 'VALUE')) {
    const hint = cause.message.replace(/^\[[A-Z0-9_]+\]\s*/, '');
    return {
      title: cause.code === 'BAD_REFERENCE' ? 'Invalid face selection' : 'Invalid input',
      hint,
      detail: cause.message,
      code: cause.code,
    };
  }
  if (isRefusal(cause, 'PRIMITIVE_SIZE')) {
    const locale = loadStudioLocale();
    const rawClean = cause.message.replace(/^\[[A-Z0-9_]+\]\s*/, '').trim();
    const localizedHint = /^the tube radius must be smaller than the ring radius\b/i.test(rawClean)
      ? studioT(locale, 'torus.validation.tubeLessThanRing')
      : sanitizeInternalBodyIds(rawClean, locale) || formatMeshSubdFramesError('PRIMITIVE_SIZE', locale).message;
    return {
      title: studioT(locale, 'primitive.invalidDimensionsTitle'),
      hint: localizedHint,
      detail: cause.message,
      code: cause.code,
    };
  }
  // Never expose raw internal BOOLEAN_REFUSED kernel codes directly to users (#666).
  const rawMessage = cause instanceof Error ? cause.message : String(cause);
  if (command === 'hollow' && (isRefusal(cause, 'ONE_BODY') || /select one solid body to hollow for printing/i.test(rawMessage))) {
    const locale = loadStudioLocale();
    return {
      title: studioT(locale, 'mesh.hollow.cannotHollowTitle'),
      hint: studioT(locale, 'prereq.reason.hollowSolidBody'),
      detail: rawMessage,
      code: 'ONE_BODY',
    };
  }
  if (isRefusal(cause, 'BOOLEAN_REFUSED') || /\bBOOLEAN_REFUSED\b/.test(rawMessage)) {
    if (command === 'hollow') {
      const locale = loadStudioLocale();
      return {
        title: studioT(locale, 'mesh.hollow.cannotHollowTitle'),
        hint: studioT(locale, 'mesh.hollow.cannotHollowHint'),
        detail: rawMessage,
        code: 'BOOLEAN_REFUSED',
      };
    }
    const cleaned = stripRawErrorPrefix(rawMessage);
    return {
      title: 'Boolean operation could not be completed',
      hint: cleaned || 'The shapes could not be combined cleanly with the current parameters. Adjust the dimensions or wall thickness and try again.',
      detail: rawMessage,
      code: 'BOOLEAN_REFUSED',
    };
  }
  const cleanedFallback = stripRawErrorPrefix(rawMessage);
  return { title: 'Invalid input', hint: cleanedFallback || 'Could not build this feature with the current parameters.', detail: '' };
}
