import {
  refOf,
  type Command,
  type Ctx,
  type Field,
  type Values,
} from '@barocss/cad-model/app';
import {
  dimNumber,
  withNode,
  type Axis,
  type BodyRef,
  type DocPlane,
  type ModelNode,
  type StudioDoc,
} from '@barocss/cad-model/doc';
import { duplicateBody } from '@barocss/cad-model/chat/features';
import { loadStudioLocale, t as studioT } from '../../i18n/studioI18n';
import {
  evaluateDoc,
  refusal,
  type Vec3,
} from '@barocss/cad-model/engine';
import {
  EPS,
  OK,
  RAD2DEG,
  appendArbitraryAxisRotation,
  cross3,
  dot3,
  formatVec3Value,
  normalizeVec3,
  oneSelectedBody,
  parseVec3Value,
  r1,
  r2,
  r6,
  type CommandHandle,
} from './axisMathHelpers';

/** Classifies a unit 3D direction vector to a concise axis tag ('X' | 'Y' | 'Z' | '3D') for localized UI labels (#1470). */
export function formatPickedDirectionTag(dir: Vec3): string {
  const ax = Math.abs(dir[0]), ay = Math.abs(dir[1]), az = Math.abs(dir[2]);
  if (ax > 0.999) return 'X';
  if (ay > 0.999) return 'Y';
  if (az > 0.999) return 'Z';
  return '3D';
}

/**
 * Parses 1-based comma/space-separated instance indices to skip in a linear pattern (e.g. `"2, 5"`).
 * Instance `1` is the original seed body and is never skipped; indices outside `[2..totalCount]` are ignored (#1470).
 */
export function parsePatternSkipIndices(raw: unknown, totalCount: number): number[] {
  if (typeof raw !== 'string' && !Array.isArray(raw)) return [];
  const tokens = Array.isArray(raw)
    ? raw.map(v => String(v))
    : raw.split(/[\s,;]+/);
  const out = new Set<number>();
  for (const tok of tokens) {
    const trimmed = tok.trim();
    if (!trimmed) continue;
    const n = Number(trimmed);
    if (Number.isInteger(n) && n >= 2 && n <= totalCount) {
      out.add(n);
    }
  }
  return [...out].sort((a, b) => a - b);
}

/** Detects whether `nodes[index]` is part of a consecutive 2-direction linear pattern pair (`primary` -> `secondary`) (#1470). */
export function detect2DLinearPatternPair(
  nodes: readonly ModelNode[],
  index: number,
): { readonly primary: number; readonly secondary: number } | null {
  const cur = nodes[index];
  if (!cur || cur.kind !== 'linear-pattern') return null;
  if (index > 0) {
    const prev = nodes[index - 1];
    if (prev?.kind === 'linear-pattern' && cur.parent.side === 'solid' && cur.parent.node === index - 1) {
      return { primary: index - 1, secondary: index };
    }
  }
  if (index + 1 < nodes.length) {
    const next = nodes[index + 1];
    if (next?.kind === 'linear-pattern' && next.parent.side === 'solid' && next.parent.node === index) {
      return { primary: index, secondary: index + 1 };
    }
  }
  return null;
}

export function axisUnitVec(axis: Axis): Vec3 {
  return axis === 'y' ? [0, 1, 0] : axis === 'z' ? [0, 0, 1] : [1, 0, 0];
}

export function dominantAxisOf(dir: Vec3): Axis {
  const ax = Math.abs(dir[0]), ay = Math.abs(dir[1]), az = Math.abs(dir[2]);
  if (ax >= ay && ax >= az) return 'x';
  if (ay >= az) return 'y';
  return 'z';
}

export function buildSkippedLinearPatternDoc(
  baseDoc: StudioDoc,
  bodyRef: BodyRef,
  params: {
    dir1: Vec3;
    axis1: Axis;
    spacing1: number;
    count1: number;
    dir2: Vec3;
    axis2: Axis;
    spacing2: number;
    count2: number;
    skipSet: ReadonlySet<number>;
    separate: boolean;
    valuesSnapshot: Values;
  },
): StudioDoc {
  const { dir1, spacing1, count1, dir2, spacing2, count2, skipSet, separate, valuesSnapshot } = params;
  const startLen = baseDoc.nodes.length;
  let doc = baseDoc;
  let mergedRef: BodyRef = bodyRef;
  let instanceIdx = 0;
  for (let j = 0; j < count2; j++) {
    for (let i = 0; i < count1; i++) {
      instanceIdx++;
      if (i === 0 && j === 0) continue;
      if (skipSet.has(instanceIdx)) continue;
      const offset: [number, number, number] = [
        dir1[0] * spacing1 * i + dir2[0] * spacing2 * j,
        dir1[1] * spacing1 * i + dir2[1] * spacing2 * j,
        dir1[2] * spacing1 * i + dir2[2] * spacing2 * j,
      ];
      const dup = duplicateBody(doc, bodyRef, offset);
      doc = dup.doc;
      if (!separate) {
        doc = withNode(doc, { kind: 'union', left: mergedRef, right: { node: dup.top, side: 'solid' } });
        mergedRef = { node: doc.nodes.length - 1, side: 'solid' };
      }
    }
  }
  const addedNodes = doc.nodes.length - startLen;
  if (!separate && addedNodes > 0) {
    const lastIdx = doc.nodes.length - 1;
    const lastNode = doc.nodes[lastIdx];
    if (lastNode?.kind === 'union') {
      const nextNodes = doc.nodes.slice();
      nextNodes[lastIdx] = {
        ...lastNode,
        made: {
          command: 'linear-pattern',
          nodes: addedNodes,
          values: { ...valuesSnapshot },
        },
      };
      doc = { ...doc, nodes: nextNodes };
    }
  }
  return doc;
}

/**
 * Wraps `circular-pattern` to unlock:
 *   - Arbitrary count (2..64), arbitrary span (1°..360°), and axis pivot on X, Y, and Z
 *   - Picking any 3D straight edge, circular edge, or cylindrical face as the rotation axis via `onPick`
 *   - Serializes as a SINGLE parametric `circular-pattern` node (never macro-exploding into +13 nodes, #1470)
 */
export function wrapCircularPatternCommand(base: Command): Command {
  return {
    ...base,
    hint: 'Copies of a body round X, Y, Z, or any picked edge/cylinder axis with arbitrary count and span',
    fields(_ctx: Ctx, values: Values): Field[] {
      const hasPicked = Boolean(parseVec3Value(values?.axisDir));
      const axisOptions = [
        { value: 'z', label: 'Z' },
        { value: 'x', label: 'X' },
        { value: 'y', label: 'Y' },
        ...(hasPicked ? [{ value: 'picked', label: String(values?.axisLabel || 'Picked axis') }] : []),
      ];
      return [
        { key: 'axis', label: 'Axis', kind: 'choice', options: axisOptions },
        { key: 'count', label: 'Count', kind: 'count', min: 2, max: 64 },
        { key: 'span', label: 'Spread over', kind: 'deg', min: 1, max: 360, step: 5 },
        { key: 'px', label: 'Axis at X', kind: 'mm', when: v => v.axis === 'z' || v.axis === 'y' },
        { key: 'py', label: 'Axis at Y', kind: 'mm', when: v => v.axis === 'z' || v.axis === 'x' },
        { key: 'pz', label: 'Axis at Z', kind: 'mm', when: v => v.axis === 'x' || v.axis === 'y' },
        { key: 'result', label: 'Result', kind: 'choice', options: [{ value: 'one', label: 'One body' }, { value: 'separate', label: 'Separate bodies' }] },
      ];
    },
    defaults(ctx: Ctx): Values {
      const baseDefaults = base.defaults ? base.defaults(ctx) : {};
      return {
        axis: 'z',
        count: 4,
        span: 360,
        px: 0,
        py: 0,
        pz: 0,
        result: 'one',
        ...baseDefaults,
      };
    },
    steps(_ctx: Ctx, values: Values) {
      if (values.axis === 'picked' && parseVec3Value(values.axisDir)) {
        return [{ label: 'Rotation axis', text: String(values.axisLabel || 'Picked 3D axis'), done: true }];
      }
      return [{ label: 'Rotation axis', text: `World ${String(values.axis || 'z').toUpperCase()} — or click any straight edge / cylinder to pick a custom axis`, done: true }];
    },
    onPick(ctx: Ctx, values: Values, hit): Values | { error: string } | null {
      const locale = loadStudioLocale();
      if (hit.edge) {
        const edge = ctx.bodies[hit.edge.body]?.mesh.edges[hit.edge.edge];
        if (edge?.nativeCircle) {
          const dir = normalizeVec3(edge.nativeCircle.normal);
          if (dir) {
            return {
              ...values,
              axis: 'picked',
              axisOrigin: formatVec3Value(edge.nativeCircle.centre),
              axisDir: formatVec3Value(dir),
              axisLabel: studioT(locale, 'pattern.axis.circularEdge', { dia: r1(edge.nativeCircle.radius * 2) }),
            };
          }
        }
        if (edge?.straight) {
          const dir = normalizeVec3([edge.b[0] - edge.a[0], edge.b[1] - edge.a[1], edge.b[2] - edge.a[2]]);
          if (dir) {
            return {
              ...values,
              axis: 'picked',
              axisOrigin: formatVec3Value(edge.a),
              axisDir: formatVec3Value(dir),
              axisLabel: studioT(locale, 'pattern.axis.pickedEdge', { dir: formatPickedDirectionTag(dir) }),
            };
          }
        }
      }
      if (hit.face) {
        const face = ctx.bodies[hit.face.body]?.mesh.faces[hit.face.face];
        if (face?.kind === 'curved') {
          const dir = normalizeVec3(face.normal);
          if (dir) {
            return {
              ...values,
              axis: 'picked',
              axisOrigin: formatVec3Value(face.centroid),
              axisDir: formatVec3Value(dir),
              axisLabel: face.radius
                ? studioT(locale, 'pattern.axis.cylinderFace', { dia: r1(face.radius * 2) })
                : studioT(locale, 'pattern.axis.pickedFace', { dir: formatPickedDirectionTag(dir) }),
            };
          }
        }
      }
      return { error: 'Pick a straight edge, circular edge, or cylindrical face to set the rotation axis.' };
    },
    build(ctx: Ctx, values: Values): StudioDoc {
      const axisStr = String(values.axis ?? 'z');
      const n = Number(values.count);
      if (!Number.isInteger(n) || n < 2 || n > 64) {
        throw refusal('VALUE', 'Circular pattern Count must be a whole number from 2 to 64.');
      }
      const span = Number(values.span ?? 360);
      if (!Number.isFinite(span) || span <= 0 || span > 360) {
        throw refusal('VALUE', 'Circular pattern Spread over must be between 1° and 360°.');
      }

      if (axisStr === 'z' && base.build) {
        return base.build(ctx, values);
      }

      const selected = oneSelectedBody(ctx);
      if (!selected) throw refusal('VALUE', 'Select one body to pattern.');
      const bodyRef = refOf(selected);
      const step = span >= 360 ? 360 / n : span / (n - 1);
      const normalizedSpan = span >= 360 ? 360 : span;
      const separate = values.result === 'separate';

      if (axisStr === 'x' || axisStr === 'y') {
        const px = Number(values.px ?? 0);
        const py = Number(values.py ?? 0);
        const pz = Number(values.pz ?? 0);
        const pivot: [number, number, number] = axisStr === 'x' ? [0, py, pz] : [px, 0, pz];
        const hasPivot = Math.hypot(pivot[0], pivot[1], pivot[2]) > EPS;
        if (!separate) {
          return withNode(ctx.doc, {
            kind: 'circular-pattern',
            parent: bodyRef,
            axis: axisStr,
            angle: step,
            count: n,
            span: normalizedSpan,
            ...(hasPivot ? { pivot } : {}),
          });
        }
        let doc = ctx.doc;
        for (let c = 1; c < n; c++) {
          const dup = duplicateBody(doc, bodyRef, copy => ({
            kind: 'rotate',
            parent: copy,
            axis: axisStr,
            angle: step * c,
            ...(hasPivot ? { pivot } : {}),
          }));
          doc = dup.doc;
        }
        return doc;
      }

      if (axisStr === 'picked') {
        const origin = parseVec3Value(values.axisOrigin);
        const dir = parseVec3Value(values.axisDir);
        if (!origin || !dir) {
          throw refusal('VALUE', 'Pick a valid straight edge or cylindrical face for the custom rotation axis.');
        }
        const hasOrigin = Math.hypot(origin[0], origin[1], origin[2]) > EPS;
        if (!separate) {
          return withNode(ctx.doc, {
            kind: 'circular-pattern',
            parent: bodyRef,
            axis: dominantAxisOf(dir),
            axisVector: dir,
            angle: step,
            count: n,
            span: normalizedSpan,
            ...(hasOrigin ? { pivot: origin } : {}),
          });
        }
        let doc = ctx.doc;
        for (let c = 1; c < n; c++) {
          const dup = duplicateBody(doc, bodyRef, [0, 0, 0]);
          const rotated = appendArbitraryAxisRotation(dup.doc, { node: dup.top, side: 'solid' }, origin, dir, step * c);
          doc = rotated.doc;
        }
        return doc;
      }

      return base.build!(ctx, values);
    },
  };
}

/**
 * Wraps `linear-pattern` to preserve 2D grid (`count2`, `axis2`, `spacing2`), add arbitrary 3D
 * straight-edge direction picking via `onPick`, and support optional `skipIndices` (#1470).
 */
export function wrapLinearPatternCommand(base: Command): Command {
  return {
    ...base,
    hint: 'Copies of a body in a row, 2D grid, or along any picked 3D straight edge',
    fields(ctx: Ctx, values: Values): readonly Field[] {
      const baseFields = base.fields ? base.fields(ctx, values) : [];
      const hasPicked = Boolean(parseVec3Value(values?.dirVec));
      const mapped = hasPicked
        ? baseFields.map(field => {
            if (field.key === 'axis' && field.kind === 'choice' && field.options) {
              return {
                ...field,
                options: [...field.options, { value: 'picked', label: String(values?.dirLabel || 'Picked edge') }],
              };
            }
            return field;
          })
        : [...baseFields];
      if (!mapped.some(f => f.key === 'skipIndices')) {
        const resultIdx = mapped.findIndex(f => f.key === 'result');
        const skipField: Field = {
          key: 'skipIndices',
          label: 'Skip instances',
          kind: 'text',
          maxLength: 64,
          optional: true,
          when: v => v.result !== 'join-plate' && v.distanceMode !== 'span',
        };
        if (resultIdx >= 0) mapped.splice(resultIdx, 0, skipField);
        else mapped.push(skipField);
      }
      return mapped;
    },
    defaults(ctx: Ctx): Values {
      const baseDefaults = base.defaults ? base.defaults(ctx) : {};
      return {
        skipIndices: '',
        reverseDir: 'no',
        ...baseDefaults,
      };
    },
    steps(_ctx: Ctx, values: Values) {
      if (values.axis === 'picked' && parseVec3Value(values.dirVec)) {
        return [{ label: 'Direction', text: String(values.dirLabel || 'Picked 3D edge direction'), done: true }];
      }
      return [];
    },
    onPick(ctx: Ctx, values: Values, hit): Values | { error: string } | null {
      if (!hit.edge) return null;
      const edge = ctx.bodies[hit.edge.body]?.mesh.edges[hit.edge.edge];
      if (!edge?.straight) {
        return { error: 'Pick a straight 3D edge to set the linear pattern direction.' };
      }
      const dir = normalizeVec3([edge.b[0] - edge.a[0], edge.b[1] - edge.a[1], edge.b[2] - edge.a[2]]);
      if (!dir) return { error: 'Picked edge has zero length.' };
      const locale = loadStudioLocale();
      return {
        ...values,
        axis: 'picked',
        dirVec: formatVec3Value(dir),
        dirLabel: studioT(locale, 'pattern.dir.pickedEdge', { dir: formatPickedDirectionTag(dir) }),
        distanceMode: 'spacing',
      };
    },
    handles(ctx: Ctx, values: Values): CommandHandle[] {
      const reversed = values.reverseDir === 'yes';
      if (values.axis !== 'picked') {
        const baseHandles = base.handles ? base.handles(ctx, { ...values, spacing: Math.abs(Number(values.spacing ?? 20)) }) : [];
        if (!reversed) return baseHandles;
        const b = oneSelectedBody(ctx);
        const c: Vec3 | null = b
          ? [
              (b.mesh.bounds.min[0] + b.mesh.bounds.max[0]) / 2,
              (b.mesh.bounds.min[1] + b.mesh.bounds.max[1]) / 2,
              (b.mesh.bounds.min[2] + b.mesh.bounds.max[2]) / 2,
            ]
          : null;
        return baseHandles.map(h => {
          if (h.key !== 'spacing') return h;
          const dir: Vec3 = [h.dir[0] === 0 ? 0 : -h.dir[0], h.dir[1] === 0 ? 0 : -h.dir[1], h.dir[2] === 0 ? 0 : -h.dir[2]];
          const s = Math.abs(Number(values.spacing ?? 20));
          return {
            ...h,
            dir,
            ...(c ? { at: [c[0] + dir[0] * s, c[1] + dir[1] * s, h.at[2]] as Vec3 } : {}),
          };
        });
      }
      const b = oneSelectedBody(ctx);
      const rawDir = parseVec3Value(values.dirVec);
      if (!b || !rawDir) return [];
      const dir: Vec3 = reversed ? [-rawDir[0], -rawDir[1], -rawDir[2]] : rawDir;
      const s = Math.abs(Number(values.spacing ?? 20));
      const c: Vec3 = [
        (b.mesh.bounds.min[0] + b.mesh.bounds.max[0]) / 2,
        (b.mesh.bounds.min[1] + b.mesh.bounds.max[1]) / 2,
        (b.mesh.bounds.min[2] + b.mesh.bounds.max[2]) / 2,
      ];
      return [{
        key: 'spacing',
        at: [c[0] + dir[0] * s, c[1] + dir[1] * s, c[2] + dir[2] * s],
        dir,
      }];
    },
    build(ctx: Ctx, values: Values): StudioDoc {
      const n = Number(values.count);
      const n2 = Math.max(1, Math.round(Number(values.count2 ?? 1)));
      const skipList = parsePatternSkipIndices(values.skipIndices, Math.max(1, n) * n2);

      if (skipList.length > 0 && values.result !== 'join-plate' && values.distanceMode !== 'span') {
        const selected = oneSelectedBody(ctx);
        if (!selected) throw refusal('VALUE', 'Select one body to pattern.');
        const s = Number(values.spacing);
        if (!Number.isInteger(n) || n < 2 || n > 24) {
          throw refusal('VALUE', 'Linear pattern Count must be a whole number from 2 to 24.');
        }
        if (!Number.isFinite(s) || s === 0) {
          throw refusal('VALUE', 'Linear pattern Spacing must be a finite nonzero distance.');
        }
        if (n2 > 1 && (!Number.isInteger(n2) || n2 > 20)) {
          throw refusal('VALUE', 'Linear pattern Count 2 must be a whole number from 1 to 20.');
        }
        const s2 = Number(values.spacing2 ?? 20);
        if (n2 > 1 && (!Number.isFinite(s2) || s2 === 0)) {
          throw refusal('VALUE', 'Linear pattern Spacing 2 must be a finite nonzero distance.');
        }
        const dir1: Vec3 = values.axis === 'picked'
          ? (parseVec3Value(values.dirVec) ?? [1, 0, 0])
          : axisUnitVec((values.axis === 'y' || values.axis === 'z' ? values.axis : 'x') as Axis);
        const axis2 = (values.axis2 === 'x' || values.axis2 === 'z' ? values.axis2 : 'y') as Axis;
        const dir2: Vec3 = axisUnitVec(axis2);
        return buildSkippedLinearPatternDoc(ctx.doc, refOf(selected), {
          dir1,
          axis1: dominantAxisOf(dir1),
          spacing1: s,
          count1: n,
          dir2,
          axis2,
          spacing2: s2,
          count2: n2,
          skipSet: new Set(skipList),
          separate: values.result === 'separate',
          valuesSnapshot: {
            axis: String(values.axis ?? 'x'),
            ...(values.dirVec ? { dirVec: String(values.dirVec) } : {}),
            spacing: s,
            count: n,
            count2: n2,
            axis2,
            spacing2: s2,
            skipIndices: skipList.join(', '),
            result: String(values.result ?? 'one'),
          },
        });
      }

      if (values.axis !== 'picked') {
        const rawSpacing = Number(values.spacing);
        const reversed = values.reverseDir === 'yes' || (Number.isFinite(rawSpacing) && rawSpacing < 0);
        const normalizedValues = Number.isFinite(rawSpacing) && rawSpacing < 0
          ? { ...values, spacing: Math.abs(rawSpacing) }
          : values;
        const built = base.build!(ctx, normalizedValues);
        if (!reversed) return built;
        const signDir: Vec3 = values.axis === 'y' ? [0, -1, 0] : values.axis === 'z' ? [0, 0, -1] : [-1, 0, 0];
        const firstNewIdx = ctx.doc.nodes.length;
        const firstNode = built.nodes[firstNewIdx];
        if (firstNode?.kind === 'linear-pattern') {
          const nextNodes = built.nodes.slice();
          nextNodes[firstNewIdx] = { ...firstNode, direction: signDir };
          return { ...built, nodes: nextNodes };
        }
        return built;
      }
      const selected = oneSelectedBody(ctx);
      if (!selected) throw refusal('VALUE', 'Select one body to pattern.');
      const rawDir = parseVec3Value(values.dirVec);
      if (!rawDir) throw refusal('VALUE', 'Pick a straight 3D edge for the custom pattern direction.');
      const rawS = Number(values.spacing);
      const reversed = values.reverseDir === 'yes' || (Number.isFinite(rawS) && rawS < 0);
      const dir: Vec3 = reversed ? [-rawDir[0], -rawDir[1], -rawDir[2]] : rawDir;
      const s = Math.abs(rawS);
      if (!Number.isInteger(n) || n < 2 || n > 24) {
        throw refusal('VALUE', 'Linear pattern Count must be a whole number from 2 to 24.');
      }
      if (!Number.isFinite(s) || s === 0) {
        throw refusal('VALUE', 'Linear pattern Spacing must be a finite nonzero distance.');
      }
      const separate = values.result === 'separate';
      const bodyRef = refOf(selected);
      let doc = withNode(ctx.doc, {
        kind: 'linear-pattern',
        parent: bodyRef,
        axis: dominantAxisOf(dir),
        direction: dir,
        spacing: s,
        count: n,
        ...(separate ? { result: 'separate' as const } : {}),
      });
      if (n2 > 1) {
        const axis2 = (values.axis2 === 'x' || values.axis2 === 'z' ? values.axis2 : 'y') as Axis;
        const s2 = Number(values.spacing2 ?? 20);
        if (!Number.isFinite(s2) || s2 === 0) {
          throw refusal('VALUE', 'Linear pattern Spacing 2 must be a finite nonzero distance.');
        }
        doc = withNode(doc, {
          kind: 'linear-pattern',
          parent: { node: doc.nodes.length - 1, side: 'solid' },
          axis: axis2,
          spacing: s2,
          count: n2,
          ...(separate ? { result: 'separate' as const } : {}),
        });
      }
      return doc;
    },
  };
}

/** Returns true when `nodes[index]` is a linear/circular pattern or a skipped-instance linear pattern group root (#1509). */
export function isPatternHistoryEditTarget(nodes: readonly ModelNode[], index: number): boolean {
  const node = nodes[index];
  if (!node) return false;
  return (
    node.kind === 'linear-pattern'
    || node.kind === 'circular-pattern'
    || (node.kind === 'union' && node.made?.command === 'linear-pattern')
  );
}

/**
 * Resolves all contiguous document node indices belonging to a grouped linear pattern feature
 * (either a 2D `linear-pattern` pair or a skipped-instance `union` macro with `made.command === 'linear-pattern'`).
 * Deleting the grouped timeline chip must remove every returned index atomically (#1509).
 */
export function resolveLinearPatternGroupIndices(nodes: readonly ModelNode[], index: number): number[] {
  const node = nodes[index];
  if (!node) return [];
  const pair = detect2DLinearPatternPair(nodes, index);
  if (pair) {
    return [pair.primary, pair.secondary];
  }
  if (node.kind === 'union' && node.made?.command === 'linear-pattern' && typeof node.made.nodes === 'number' && node.made.nodes > 1) {
    const startIdx = Math.max(0, index - (node.made.nodes - 1));
    const indices: number[] = [];
    for (let k = startIdx; k <= index; k++) indices.push(k);
    return indices;
  }
  return [index];
}

/**
 * Wraps `linear-feature-pattern` so `Flip direction (⇄)` reverses the direction sign (`reverseDir`)
 * while keeping `spacing > 0` (preventing the self-contradictory `"Spacing must be positive"` error #1498).
 */
export function wrapLinearFeaturePatternCommand(base: Command): Command {
  return {
    ...base,
    defaults(ctx: Ctx): Values {
      const baseDefaults = base.defaults ? base.defaults(ctx) : {};
      return {
        reverseDir: 'no',
        ...baseDefaults,
      };
    },
    handles(ctx: Ctx, values: Values): CommandHandle[] {
      const rawSpacing = Number(values.spacing ?? 20);
      const reversed = values.reverseDir === 'yes' || (Number.isFinite(rawSpacing) && rawSpacing < 0);
      const absSpacing = Number.isFinite(rawSpacing) ? Math.abs(rawSpacing) : 20;
      const baseHandles = base.handles ? base.handles(ctx, { ...values, spacing: absSpacing }) : [];
      if (!reversed) return baseHandles;
      const b = oneSelectedBody(ctx);
      const c: Vec3 | null = b
        ? [
            (b.mesh.bounds.min[0] + b.mesh.bounds.max[0]) / 2,
            (b.mesh.bounds.min[1] + b.mesh.bounds.max[1]) / 2,
            b.mesh.bounds.max[2],
          ]
        : null;
      return baseHandles.map(h => {
        if (h.key !== 'spacing') return h;
        const dir: Vec3 = [h.dir[0] === 0 ? 0 : -h.dir[0], h.dir[1] === 0 ? 0 : -h.dir[1], h.dir[2] === 0 ? 0 : -h.dir[2]];
        return {
          ...h,
          dir,
          min: 1,
          ...(c ? { at: [c[0] + dir[0] * absSpacing, c[1] + dir[1] * absSpacing, c[2] + dir[2] * absSpacing] as Vec3 } : {}),
        };
      });
    },
    build(ctx: Ctx, values: Values): StudioDoc {
      const rawSpacing = Number(values.spacing);
      const reversed = values.reverseDir === 'yes' || (Number.isFinite(rawSpacing) && rawSpacing < 0);
      const absSpacing = Math.abs(rawSpacing);
      if (!Number.isFinite(rawSpacing) || absSpacing === 0 || absSpacing > 10000) {
        throw refusal('VALUE', 'Spacing must be positive and at most 10000 mm.');
      }
      const built = base.build!(ctx, { ...values, spacing: absSpacing });
      if (!reversed) return built;
      const lastIdx = built.nodes.length - 1;
      const lastNode = built.nodes[lastIdx];
      if (lastNode?.kind === 'linear-feature-pattern') {
        const nextNodes = built.nodes.slice();
        nextNodes[lastIdx] = { ...lastNode, spacing: -absSpacing };
        return { ...built, nodes: nextNodes };
      }
      return built;
    },
  };
}

function rotatePointAroundAxis(p: Vec3, pivot: Vec3, axis: Axis, angleDeg: number): Vec3 {
  const rad = (angleDeg * Math.PI) / 180;
  const c = Math.cos(rad);
  const s = Math.sin(rad);
  const x = p[0] - pivot[0];
  const y = p[1] - pivot[1];
  const z = p[2] - pivot[2];
  if (axis === 'x') {
    return [r6(p[0]), r6(pivot[1] + y * c - z * s), r6(pivot[2] + y * s + z * c)];
  }
  if (axis === 'y') {
    return [r6(pivot[0] + x * c + z * s), r6(p[1]), r6(pivot[2] - x * s + z * c)];
  }
  return [r6(pivot[0] + x * c - y * s), r6(pivot[1] + x * s + y * c), r6(p[2])];
}

function rotateDirAroundAxis(v: Vec3, axis: Axis, angleDeg: number): Vec3 {
  return rotatePointAroundAxis(v, [0, 0, 0], axis, angleDeg);
}

function appendTranslatedFeatureInstance(
  doc: StudioDoc,
  currentParent: BodyRef,
  srcNode: ModelNode,
  offset: Vec3,
): { doc: StudioDoc; parent: BodyRef } | null {
  if (srcNode.kind === 'hole') {
    const cx = dimNumber(srcNode.center[0], doc.parameters);
    const cy = dimNumber(srcNode.center[1], doc.parameters);
    if (!Number.isFinite(cx) || !Number.isFinite(cy)) return null;
    if (srcNode.plane) {
      const nextPlane: DocPlane = {
        ...srcNode.plane,
        origin: [
          r6(srcNode.plane.origin[0] + offset[0]),
          r6(srcNode.plane.origin[1] + offset[1]),
          r6(srcNode.plane.origin[2] + offset[2]),
        ],
      };
      const { id: _id, ...rest } = srcNode;
      const nextNode: ModelNode = { ...rest, parent: currentParent, plane: nextPlane, made: undefined };
      const nextDoc = withNode(doc, nextNode);
      return { doc: nextDoc, parent: { node: nextDoc.nodes.length - 1, side: 'solid' } };
    }
    const holeAxis: Axis = srcNode.axis ?? 'z';
    const [du, dv] = holeAxis === 'x'
      ? [offset[1], offset[2]]
      : holeAxis === 'y'
        ? [offset[0], offset[2]]
        : [offset[0], offset[1]];
    const { id: _id, ...rest } = srcNode;
    const nextNode: ModelNode = {
      ...rest,
      parent: currentParent,
      center: [r6(cx + du), r6(cy + dv)],
      made: undefined,
    };
    const nextDoc = withNode(doc, nextNode);
    return { doc: nextDoc, parent: { node: nextDoc.nodes.length - 1, side: 'solid' } };
  }
  if (srcNode.kind === 'blind-drill-hole') {
    const cx = dimNumber(srcNode.center[0], doc.parameters);
    const cy = dimNumber(srcNode.center[1], doc.parameters);
    if (!Number.isFinite(cx) || !Number.isFinite(cy)) return null;
    const { id: _id, ...rest } = srcNode;
    const nextNode: ModelNode = {
      ...rest,
      parent: currentParent,
      center: [r6(cx + offset[0]), r6(cy + offset[1])],
    };
    const nextDoc = withNode(doc, nextNode);
    return { doc: nextDoc, parent: { node: nextDoc.nodes.length - 1, side: 'solid' } };
  }
  if (srcNode.kind === 'difference') {
    const dup = duplicateBody(doc, srcNode.tool, [offset[0], offset[1], offset[2]]);
    const nextDoc = withNode(dup.doc, {
      kind: 'difference',
      parent: currentParent,
      tool: { node: dup.top, side: 'solid' },
    });
    return { doc: nextDoc, parent: { node: nextDoc.nodes.length - 1, side: 'solid' } };
  }
  if (srcNode.kind === 'union') {
    const dup = duplicateBody(doc, srcNode.right, [offset[0], offset[1], offset[2]]);
    const nextDoc = withNode(dup.doc, {
      kind: 'union',
      left: currentParent,
      right: { node: dup.top, side: 'solid' },
    });
    return { doc: nextDoc, parent: { node: nextDoc.nodes.length - 1, side: 'solid' } };
  }
  return null;
}

function appendRotatedFeatureInstance(
  doc: StudioDoc,
  currentParent: BodyRef,
  srcNode: ModelNode,
  axis: Axis,
  pivot: Vec3,
  angleDeg: number,
): { doc: StudioDoc; parent: BodyRef } | null {
  const hasPivot = Math.hypot(pivot[0], pivot[1], pivot[2]) > EPS;
  if (srcNode.kind === 'hole') {
    const cx = dimNumber(srcNode.center[0], doc.parameters);
    const cy = dimNumber(srcNode.center[1], doc.parameters);
    if (!Number.isFinite(cx) || !Number.isFinite(cy)) return null;
    if (srcNode.plane) {
      const nextPlane: DocPlane = {
        ...srcNode.plane,
        origin: rotatePointAroundAxis(srcNode.plane.origin, pivot, axis, angleDeg),
        normal: rotateDirAroundAxis(srcNode.plane.normal, axis, angleDeg),
        xAxis: rotateDirAroundAxis(srcNode.plane.xAxis, axis, angleDeg),
      };
      const { id: _id, ...rest } = srcNode;
      const nextNode: ModelNode = { ...rest, parent: currentParent, plane: nextPlane, made: undefined };
      const nextDoc = withNode(doc, nextNode);
      return { doc: nextDoc, parent: { node: nextDoc.nodes.length - 1, side: 'solid' } };
    }
    const holeAxis: Axis = srcNode.axis ?? 'z';
    if (holeAxis !== axis) return null;
    const rad = (angleDeg * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const [pu, pv] = axis === 'x' ? [pivot[1], pivot[2]] : axis === 'y' ? [pivot[0], pivot[2]] : [pivot[0], pivot[1]];
    const du = cx - pu;
    const dv = cy - pv;
    const nextCenter: [number, number] = axis === 'y'
      ? [r6(pu + du * c + dv * s), r6(pv - du * s + dv * c)]
      : [r6(pu + du * c - dv * s), r6(pv + du * s + dv * c)];
    const { id: _id, ...rest } = srcNode;
    const nextNode: ModelNode = {
      ...rest,
      parent: currentParent,
      center: nextCenter,
      made: undefined,
    };
    const nextDoc = withNode(doc, nextNode);
    return { doc: nextDoc, parent: { node: nextDoc.nodes.length - 1, side: 'solid' } };
  }
  if (srcNode.kind === 'blind-drill-hole' && axis === 'z') {
    const cx = dimNumber(srcNode.center[0], doc.parameters);
    const cy = dimNumber(srcNode.center[1], doc.parameters);
    if (!Number.isFinite(cx) || !Number.isFinite(cy)) return null;
    const rad = (angleDeg * Math.PI) / 180;
    const c = Math.cos(rad);
    const s = Math.sin(rad);
    const du = cx - pivot[0];
    const dv = cy - pivot[1];
    const { id: _id, ...rest } = srcNode;
    const nextNode: ModelNode = {
      ...rest,
      parent: currentParent,
      center: [r6(pivot[0] + du * c - dv * s), r6(pivot[1] + du * s + dv * c)],
    };
    const nextDoc = withNode(doc, nextNode);
    return { doc: nextDoc, parent: { node: nextDoc.nodes.length - 1, side: 'solid' } };
  }
  if (srcNode.kind === 'difference') {
    const dup = duplicateBody(doc, srcNode.tool, copy => ({
      kind: 'rotate',
      parent: copy,
      axis,
      angle: angleDeg,
      ...(hasPivot ? { pivot: [pivot[0], pivot[1], pivot[2]] as [number, number, number] } : {}),
    }));
    const nextDoc = withNode(dup.doc, {
      kind: 'difference',
      parent: currentParent,
      tool: { node: dup.top, side: 'solid' },
    });
    return { doc: nextDoc, parent: { node: nextDoc.nodes.length - 1, side: 'solid' } };
  }
  if (srcNode.kind === 'union') {
    const dup = duplicateBody(doc, srcNode.right, copy => ({
      kind: 'rotate',
      parent: copy,
      axis,
      angle: angleDeg,
      ...(hasPivot ? { pivot: [pivot[0], pivot[1], pivot[2]] as [number, number, number] } : {}),
    }));
    const nextDoc = withNode(dup.doc, {
      kind: 'union',
      left: currentParent,
      right: { node: dup.top, side: 'solid' },
    });
    return { doc: nextDoc, parent: { node: nextDoc.nodes.length - 1, side: 'solid' } };
  }
  return null;
}

/**
 * Wraps `rectangular-feature-pattern` so the Studio panel exposes optional `skipIndices`
 * (1-based grid instance indices to omit, e.g. `"2, 5"`, #1614) while delegating cleanly
 * to the single parametric `rectangular-feature-pattern` node when no instances are skipped.
 */
export function wrapRectangularFeaturePatternCommand(base: Command): Command {
  return {
    ...base,
    fields(ctx: Ctx, values: Values): readonly Field[] {
      const baseFields = base.fields ? [...base.fields(ctx, values)] : [];
      if (!baseFields.some(f => f.key === 'skipIndices')) {
        baseFields.push({
          key: 'skipIndices',
          label: 'Skip instances',
          kind: 'text',
          maxLength: 64,
          optional: true,
        });
      }
      return baseFields;
    },
    defaults(ctx: Ctx): Values {
      const baseDefaults = base.defaults ? base.defaults(ctx) : {};
      return {
        skipIndices: '',
        ...baseDefaults,
      };
    },
    build(ctx: Ctx, values: Values): StudioDoc {
      const count1 = Number(values.count);
      const count2 = Number(values.count2);
      const total = Number.isInteger(count1) && Number.isInteger(count2) && count1 > 0 && count2 > 0
        ? count1 * count2
        : 64;
      const skipList = parsePatternSkipIndices(values.skipIndices, total);
      const built = base.build!(ctx, values);
      if (skipList.length === 0) return built;

      const patternNode = built.nodes[built.nodes.length - 1];
      if (!patternNode || patternNode.kind !== 'rectangular-feature-pattern') return built;
      const srcRef = patternNode.source ?? patternNode.parent;
      const srcNode = ctx.doc.nodes[srcRef.node];
      if (!srcNode) return built;

      const dir1 = axisUnitVec(patternNode.axis);
      const dir2 = axisUnitVec(patternNode.axis2);
      const s1 = dimNumber(patternNode.spacing, ctx.doc.parameters);
      const s2 = dimNumber(patternNode.spacing2, ctx.doc.parameters);
      const skipSet = new Set(skipList);

      const startLen = ctx.doc.nodes.length;
      let doc = ctx.doc;
      let currentParent: BodyRef = patternNode.parent;
      let instanceIdx = 0;
      for (let j = 0; j < patternNode.count2; j++) {
        for (let i = 0; i < patternNode.count; i++) {
          instanceIdx++;
          if (i === 0 && j === 0) continue;
          if (skipSet.has(instanceIdx)) continue;
          const offset: Vec3 = [
            dir1[0] * s1 * i + dir2[0] * s2 * j,
            dir1[1] * s1 * i + dir2[1] * s2 * j,
            dir1[2] * s1 * i + dir2[2] * s2 * j,
          ];
          const step = appendTranslatedFeatureInstance(doc, currentParent, srcNode, offset);
          if (!step) return built;
          doc = step.doc;
          currentParent = step.parent;
        }
      }
      const addedNodes = doc.nodes.length - startLen;
      if (addedNodes > 0) {
        const lastIdx = doc.nodes.length - 1;
        const lastNode = doc.nodes[lastIdx];
        if (lastNode && (lastNode.kind === 'hole' || lastNode.kind === 'difference' || lastNode.kind === 'union')) {
          const nextNodes = doc.nodes.slice();
          nextNodes[lastIdx] = {
            ...lastNode,
            made: {
              command: 'rectangular-feature-pattern',
              nodes: addedNodes,
              values: { ...values, skipIndices: skipList.join(', ') },
            },
          };
          doc = { ...doc, nodes: nextNodes };
        }
      }
      return doc;
    },
  };
}

/**
 * Wraps `circular-feature-pattern` so the Studio panel exposes optional `skipIndices`
 * (1-based radial instance indices to omit, e.g. `"2, 4"`, #1614) while delegating cleanly
 * to the single parametric `circular-feature-pattern` node when no instances are skipped.
 */
export function wrapCircularFeaturePatternCommand(base: Command): Command {
  return {
    ...base,
    fields(ctx: Ctx, values: Values): readonly Field[] {
      const baseFields = base.fields ? [...base.fields(ctx, values)] : [];
      if (!baseFields.some(f => f.key === 'skipIndices')) {
        baseFields.push({
          key: 'skipIndices',
          label: 'Skip instances',
          kind: 'text',
          maxLength: 64,
          optional: true,
        });
      }
      return baseFields;
    },
    defaults(ctx: Ctx): Values {
      const baseDefaults = base.defaults ? base.defaults(ctx) : {};
      return {
        skipIndices: '',
        ...baseDefaults,
      };
    },
    build(ctx: Ctx, values: Values): StudioDoc {
      const count = Number(values.count);
      const total = Number.isInteger(count) && count > 0 ? count : 64;
      const skipList = parsePatternSkipIndices(values.skipIndices, total);
      const built = base.build!(ctx, values);
      if (skipList.length === 0) return built;

      const patternNode = built.nodes[built.nodes.length - 1];
      if (!patternNode || patternNode.kind !== 'circular-feature-pattern') return built;
      const srcRef = patternNode.source ?? patternNode.parent;
      const srcNode = ctx.doc.nodes[srcRef.node];
      if (!srcNode) return built;

      const span = patternNode.span !== undefined ? dimNumber(patternNode.span, ctx.doc.parameters) : 360;
      const full = patternNode.full ?? span >= 360;
      const stepDeg = full || span >= 360 ? 360 / patternNode.count : span / (patternNode.count - 1);
      const pivot: Vec3 = patternNode.pivot
        ? [
            dimNumber(patternNode.pivot[0], ctx.doc.parameters),
            dimNumber(patternNode.pivot[1], ctx.doc.parameters),
            dimNumber(patternNode.pivot[2], ctx.doc.parameters),
          ]
        : [0, 0, 0];
      const skipSet = new Set(skipList);

      const startLen = ctx.doc.nodes.length;
      let doc = ctx.doc;
      let currentParent: BodyRef = patternNode.parent;
      for (let k = 1; k < patternNode.count; k++) {
        const instanceIdx = k + 1;
        if (skipSet.has(instanceIdx)) continue;
        const step = appendRotatedFeatureInstance(doc, currentParent, srcNode, patternNode.axis, pivot, stepDeg * k);
        if (!step) return built;
        doc = step.doc;
        currentParent = step.parent;
      }
      const addedNodes = doc.nodes.length - startLen;
      if (addedNodes > 0) {
        const lastIdx = doc.nodes.length - 1;
        const lastNode = doc.nodes[lastIdx];
        if (lastNode && (lastNode.kind === 'hole' || lastNode.kind === 'difference' || lastNode.kind === 'union')) {
          const nextNodes = doc.nodes.slice();
          nextNodes[lastIdx] = {
            ...lastNode,
            made: {
              command: 'circular-feature-pattern',
              nodes: addedNodes,
              values: { ...values, skipIndices: skipList.join(', ') },
            },
          };
          doc = { ...doc, nodes: nextNodes };
        }
      }
      return doc;
    },
  };
}
