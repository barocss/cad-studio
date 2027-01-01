import { CadPartLimits } from '@barocss/cad';
import { commandNumberRule } from '../app/featureNumberInput';
import { resolvePlasticSplitSectionTitle } from './modelToolsRibbonPortal';
import type { Active } from '../app/commandState';
import { resolveActiveTargetBodyIndex } from '../app/bodySharpEdges';
import {
  EXTEND_SURFACE_MAX_SAFE_MM,
  resolveDirectMoveEdgeSafeLimit,
  resolveHollowMaxSafeWallMm,
  resolveSheetCornerReliefMaxSafeSizeMm,
  resolveSheetHemMaxSafeLengthMm,
  resolveSheetLoftedFlangeMaxSafeThicknessMm,
  resolveSplitBedMaxSafePinLengthMm,
  resolveSurfaceEmbossMaxSafeDepthMm,
  validateHollowValues,
  validateSplitBedConnectorValues,
  validateSpringValues,
  validateSubdBoxValues,
  validateSubdFromBodyValues,
} from '../app/gizmoSafeLimits';
import {
  computeRibMaxAllowedMm,
  validateRibInput,
  type HostBounds3D,
  type RibValidationResult,
} from '../features/plastic/ribInputValidation';
import {
  formatPlasticUndoToast,
  getPlasticFloatingLabel,
  resolveBoreOverlayClearOfViewCube,
  resolveBossAutoStartState,
  sanitizePlasticTargetLabel,
  type BossAutoStartState,
  type PlasticFeatureKind,
  type PlasticFloatingLabelKey,
  type Rect2D,
} from '../features/plastic/plasticWorkspacePolish';
import {
  evaluateHollowWallThicknessInput,
  TO_BREP_PLANAR_ANGLE_MAX_DEG,
  TO_BREP_PLANAR_ANGLE_MIN_DEG,
  validateToBrepPlanarAngle,
  type HollowWallThicknessCheckResult,
  type PlanarAngleValidationResult,
} from '../features/mesh/meshConversionAndHollowGuards';
import { t as studioT, type StudioLocale } from '../i18n/studioI18n';

const PLASTIC_COMMAND_KIND_MAP: Readonly<Record<string, PlasticFeatureKind>> = Object.freeze({
  rib: 'rib',
  'mounting-boss': 'boss',
  boss: 'boss',
  'snap-fit': 'snapFit',
  vent: 'vent',
  'panel-cutout': 'panelCutout',
});

const PLASTIC_FLOATING_FIELD_MAP: Readonly<Record<string, PlasticFloatingLabelKey>> = Object.freeze({
  height: 'height',
  protrusion: 'height',
  length: 'beamLength',
  beamLength: 'beamLength',
  width: 'width',
  boreDiameter: 'boreDiameter',
  innerDiameter: 'boreDiameter',
});

function computeActiveHostBounds(active: Active): HostBounds3D | null {
  const bodyIdx = resolveActiveTargetBodyIndex(active.ctx.bodies, active.ctx.selection);
  const body = bodyIdx !== null ? active.ctx.bodies[bodyIdx] : active.ctx.bodies[0];
  const positions = body?.mesh?.positions;
  if (!positions || positions.length < 3) return null;
  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;
  for (let i = 0; i + 2 < positions.length; i += 3) {
    const x = positions[i], y = positions[i + 1], z = positions[i + 2];
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (z < minZ) minZ = z;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
    if (z > maxZ) maxZ = z;
  }
  const sizeX = maxX - minX;
  const sizeY = maxY - minY;
  const sizeZ = maxZ - minZ;
  if (!Number.isFinite(sizeX) || !Number.isFinite(sizeY) || !Number.isFinite(sizeZ)) return null;
  if (Math.max(sizeX, sizeY, sizeZ) <= 0) return null;
  return { sizeX, sizeY, sizeZ };
}

export interface KnurlOutOfRangeRepair {
  readonly fieldKey: 'count' | 'helixAngle' | 'depth';
  readonly min: number;
  readonly max: number;
  readonly clamped: number;
  readonly message: string;
}

export interface BossOversizeWarning {
  readonly outerDiameter: number;
  readonly faceSpanMm: number;
  readonly suggestedMaxMm: number;
  readonly message: string;
}

const SHEET_BEND_RADIUS_COMMAND_IDS: ReadonlySet<string> = new Set([
  'sheet-base',
  'sheet-plate',
  'sheet-profile',
  'sheet-contour',
  'sheet-convert',
  'sheet-flange',
  'sheet-bend',
]);

const SHEET_BEND_RADIUS_EDIT_ICONS: ReadonlySet<string> = new Set([
  'cad-sheet-plate',
  'cad-sheet-profile',
  'cad-sheet-convert',
  'cad-sheet-flange',
  'cad-sheet-bend',
]);

/**
 * Computes the safe upper bound (mm) for sheet-metal inner bend radius based on thickness,
 * host body planar span (when present), and flange length so extreme values like `50 mm` on
 * a `2 mm` sheet are refused proactively instead of silently expanding the slider (#1981, #1978).
 */
export function resolveSheetBendRadiusMaxSafeMm(params: {
  readonly thicknessMm?: number;
  readonly hostBounds?: HostBounds3D | null;
  readonly flangeLengthMm?: number;
}): number {
  const t = Number.isFinite(params.thicknessMm) && (params.thicknessMm as number) > 0
    ? (params.thicknessMm as number)
    : 2;
  let cap = Math.max(10 * t, 20);
  if (params.hostBounds) {
    const dims = [params.hostBounds.sizeX, params.hostBounds.sizeY, params.hostBounds.sizeZ]
      .filter(d => Number.isFinite(d) && d > 0)
      .sort((a, b) => b - a);
    if (dims.length >= 2) {
      const minPlanarSpan = dims[1]!;
      const planarCap = Math.max(2 * t, Math.floor((minPlanarSpan / 2) * 10) / 10);
      cap = Math.min(cap, planarCap);
    }
  }
  if (Number.isFinite(params.flangeLengthMm) && (params.flangeLengthMm as number) > 0) {
    cap = Math.min(cap, Math.max(1, Math.floor((params.flangeLengthMm as number) * 10) / 10));
  }
  return Math.max(1, Math.round(cap * 100) / 100);
}

export interface HudDomainGuardSnapshot {
  readonly plasticKind: PlasticFeatureKind | null;
  readonly plasticUndoToast: string | null;
  readonly ribMaxAllowedMm: number | null;
  readonly ribValidation: RibValidationResult | null;
  readonly bossAutoStart: BossAutoStartState | null;
  readonly boreOverlayClearRect: Rect2D | null;
  readonly bossOversizeWarning: BossOversizeWarning | null;
  readonly knurlOutOfRange: KnurlOutOfRangeRepair | null;
  readonly meshPlanarValidation: PlanarAngleValidationResult | null;
  readonly meshHollowValidation: HollowWallThicknessCheckResult | null;
  readonly embossMaxSafeDepthMm: number | null;
  readonly moveEdgeViolation: ReturnType<typeof resolveDirectMoveEdgeSafeLimit>;
  readonly domainBlocked: boolean;
  readonly domainErrorSummary: string | null;
}

export function evaluateHudDomainGuards(active: Active, locale: StudioLocale): HudDomainGuardSnapshot {
  const cmdId = active.cmd.id;
  const plasticKind = PLASTIC_COMMAND_KIND_MAP[cmdId] ?? null;
  const plasticSectionTitle = cmdId === 'rib' ? resolvePlasticSplitSectionTitle('solid-rib', locale) : null;
  const plasticUndoToast = plasticKind ? (formatPlasticUndoToast(plasticKind, locale) || plasticSectionTitle) : null;

  let ribMaxAllowedMm: number | null = null;
  let ribValidation: RibValidationResult | null = null;
  if (cmdId === 'rib') {
    const hostBounds = computeActiveHostBounds(active);
    ribMaxAllowedMm = computeRibMaxAllowedMm(hostBounds);
    const hasLength = active.values.length !== undefined;
    const hasWidth = active.values.width !== undefined || active.values.thickness !== undefined;
    const hasProtrusion = active.values.protrusion !== undefined || active.values.height !== undefined || active.values.depth !== undefined;
    if (hasLength || hasWidth || hasProtrusion) {
      const length = Number(active.values.length ?? 10);
      const width = Number(active.values.width ?? active.values.thickness ?? 2);
      const protrusion = Number(active.values.protrusion ?? active.values.height ?? active.values.depth ?? 5);
      const cx = Number(active.values.cx ?? 0);
      const cy = Number(active.values.cy ?? 0);
      const cz = Number(active.values.cz ?? 0);
      ribValidation = validateRibInput(
        { length, width, protrusion, center: { x: cx, y: cy, z: cz } },
        locale,
        { hostBounds },
      );
    }
  }

  let bossAutoStart: BossAutoStartState | null = null;
  let boreOverlayClearRect: Rect2D | null = null;
  let bossOversizeWarning: BossOversizeWarning | null = null;
  if (cmdId === 'mounting-boss' || cmdId === 'boss') {
    const selectedFace =
      typeof active.values.face === 'string' && active.values.face
        ? active.values.face
        : active.ctx.selection.faces.length > 0
          ? `${active.ctx.selection.faces[0].body}:${active.ctx.selection.faces[0].face}`
          : null;
    bossAutoStart = resolveBossAutoStartState(selectedFace, locale);
    boreOverlayClearRect = resolveBoreOverlayClearOfViewCube(
      { x: 980, y: 72, width: 220, height: 84 },
      { x: 1120, y: 56, width: 120, height: 120 },
    ).rect;
    // #1394: Warn when boss outerDiameter exceeds the selected planar face bounding span.
    const od = Number(active.values.outerDiameter);
    if (Number.isFinite(od) && od > 0) {
      let faceSpanMm: number | null = null;
      const picked = active.ctx.selection.faces[0];
      const body = picked ? active.ctx.bodies[picked.body] : active.ctx.bodies[0];
      if (body?.mesh) {
        const mesh = body.mesh;
        const fIdx = picked?.face ?? -1;
        if (fIdx >= 0 && mesh.faceOfVertex?.length) {
          let lx = Infinity, hx = -Infinity, ly = Infinity, hy = -Infinity, lz = Infinity, hz = -Infinity;
          let count = 0;
          for (let vi = 0; vi < mesh.faceOfVertex.length; vi++) {
            if (mesh.faceOfVertex[vi] !== fIdx) continue;
            const px = mesh.positions[3 * vi];
            const py = mesh.positions[3 * vi + 1];
            const pz = mesh.positions[3 * vi + 2];
            if (px < lx) lx = px;
            if (px > hx) hx = px;
            if (py < ly) ly = py;
            if (py > hy) hy = py;
            if (pz < lz) lz = pz;
            if (pz > hz) hz = pz;
            count++;
          }
          if (count >= 3) {
            const spans = [hx - lx, hy - ly, hz - lz].filter(s => s > 1e-4).sort((a, b) => a - b);
            if (spans.length >= 2) faceSpanMm = spans[0]!;
            else if (spans.length === 1) faceSpanMm = spans[0]!;
          }
        }
        if (faceSpanMm === null) {
          const hb = computeActiveHostBounds(active);
          if (hb) faceSpanMm = Math.min(hb.sizeX, hb.sizeY);
        }
      }
      if (faceSpanMm !== null && faceSpanMm > 0 && od > faceSpanMm + 1e-4) {
        const roundedSpan = Math.round(faceSpanMm * 10) / 10;
        const suggestedMaxMm = Math.max(0.4, Math.floor(faceSpanMm * 0.8 * 10) / 10);
        bossOversizeWarning = {
          outerDiameter: Math.round(od * 100) / 100,
          faceSpanMm: roundedSpan,
          suggestedMaxMm,
          message: studioT(locale, 'boss.validation.oversizedOuterDiameter', {
            dia: Math.round(od * 100) / 100,
            span: roundedSpan,
          }),
        };
      }
    }
  }

  let knurlOutOfRange: KnurlOutOfRangeRepair | null = null;
  if (cmdId === 'face-knurl') {
    const rawCount = active.values.count;
    if (rawCount !== undefined && rawCount !== '') {
      const c = Number(rawCount);
      if (Number.isFinite(c) && (!Number.isInteger(c) || c < 8 || c > 64)) {
        const clamped = Math.max(8, Math.min(64, Math.round(c)));
        knurlOutOfRange = {
          fieldKey: 'count',
          min: 8,
          max: 64,
          clamped,
          message: studioT(locale, 'knurl.validation.outOfRange', { min: 8, max: 64 }),
        };
      }
    }
    if (!knurlOutOfRange && active.values.pattern !== 'straight' && active.values.helixAngle !== undefined && active.values.helixAngle !== '') {
      const a = Number(active.values.helixAngle);
      if (Number.isFinite(a) && (a < 15 || a > 45)) {
        const clamped = Math.max(15, Math.min(45, Math.round(a * 10) / 10));
        knurlOutOfRange = {
          fieldKey: 'helixAngle',
          min: 15,
          max: 45,
          clamped,
          message: studioT(locale, 'knurl.validation.outOfRange', { min: 15, max: 45 }),
        };
      }
    }
    if (!knurlOutOfRange && active.values.depth !== undefined && active.values.depth !== '') {
      const d = Number(active.values.depth);
      if (Number.isFinite(d) && (d < 0.15 || d > 3)) {
        const clamped = Math.max(0.15, Math.min(3, Math.round(d * 100) / 100));
        knurlOutOfRange = {
          fieldKey: 'depth',
          min: 0.15,
          max: 3,
          clamped,
          message: studioT(locale, 'knurl.validation.outOfRange', { min: 0.15, max: 3 }),
        };
      }
    }
  }

  let torusErrorSummary: string | null = null;
  if (cmdId === 'torus') {
    const R = Number(active.values.R);
    const r = Number(active.values.r);
    if (Number.isFinite(R) && Number.isFinite(r) && R > 0 && r > 0 && r >= R) {
      torusErrorSummary = studioT(locale, 'torus.validation.tubeLessThanRing');
    }
  }

  let meshPlanarValidation: PlanarAngleValidationResult | null = null;
  if ((cmdId === 'convert-mesh-to-cad' || cmdId === 'mesh-to-brep') && active.values.planarAngle !== undefined) {
    meshPlanarValidation = validateToBrepPlanarAngle(active.values.planarAngle, locale);
  }

  let meshHollowValidation: HollowWallThicknessCheckResult | null = null;
  let hollowErrorSummary: string | null = null;
  if (cmdId === 'mesh-hollow' || cmdId === 'hollow') {
    const rawWall = active.values.t !== undefined ? active.values.t : active.values.wallThickness;
    if (rawWall !== undefined) {
      meshHollowValidation = evaluateHollowWallThicknessInput(String(rawWall), locale);
    }
    const maxSafeWallMm = resolveHollowMaxSafeWallMm(active.ctx.selection, active.ctx.bodies);
    const hollowIssue = validateHollowValues(active.values, maxSafeWallMm);
    if (hollowIssue) {
      hollowErrorSummary = hollowIssue.kind === 'wallNonPositive'
        ? studioT(locale, 'mesh.guard.hollowWallNonPositive')
        : hollowIssue.kind === 'wallTooThick'
          ? studioT(locale, 'diagnostic.print.hollowTooThick', {
              wall: String(Math.round(hollowIssue.value * 1000) / 1000),
              twice: String(Math.round((hollowIssue.limit ?? 0) * 2 * 1000) / 1000),
            })
          : studioT(locale, 'diagnostic.print.hollowParamsInvalid');
    }
  }

  let decimateErrorSummary: string | null = null;
  if (cmdId === 'decimate') {
    if (active.values.target === 'triangles') {
      const rawTri = active.values.triangles;
      if (rawTri !== undefined && rawTri !== '') {
        const triNum = Math.round(Number(rawTri));
        if (!Number.isFinite(triNum) || triNum < 4) {
          decimateErrorSummary = studioT(locale, 'decimate.validation.trianglesMin');
        }
      }
    } else {
      const rawKeep = active.values.keep;
      if (rawKeep !== undefined && rawKeep !== '') {
        const keepNum = Math.round(Number(rawKeep));
        if (!Number.isFinite(keepNum) || keepNum < 1 || keepNum > 99) {
          decimateErrorSummary = studioT(locale, 'decimate.validation.keepRange');
        }
      }
    }
    if (!decimateErrorSummary) {
      const rawMaxErr = active.values.maxError;
      if (rawMaxErr !== undefined && rawMaxErr !== '') {
        const errNum = Number(rawMaxErr);
        if (!Number.isFinite(errNum) || errNum < 0) {
          decimateErrorSummary = studioT(locale, 'decimate.validation.maxErrorNonNegative');
        }
      }
    }
  }

  let embossMaxSafeDepthMm: number | null = null;
  let embossErrorSummary: string | null = null;
  const isSurfaceEmboss = (cmdId === 'surface-emboss' || (cmdId === 'edit' && active.cmd.icon === 'cad-surface-emboss'))
    && active.values.mode !== 'split-face';
  if (isSurfaceEmboss) {
    const safeLimit = resolveSurfaceEmbossMaxSafeDepthMm(active, active.ctx.bodies);
    embossMaxSafeDepthMm = safeLimit?.maxMm ?? null;
    const rawDepth = active.values.depth;
    if (rawDepth !== undefined && rawDepth !== '') {
      const depthNum = Number(rawDepth);
      if (!Number.isFinite(depthNum) || depthNum < 0) {
        embossErrorSummary = studioT(locale, 'emboss.validation.positiveDepth');
      } else if (depthNum === 0) {
        // Clamp zero depth to a safe 0.05 mm visual floor warning instead of hard failing.
        embossMaxSafeDepthMm = embossMaxSafeDepthMm ?? 0.05;
      } else if (safeLimit && depthNum > safeLimit.maxMm + 1e-6) {
        const roundedDepth = Math.round(depthNum * 100) / 100;
        embossErrorSummary = safeLimit.isDeboss && safeLimit.bodyThicknessMm !== null
          ? studioT(locale, 'emboss.validation.debossExceedsThickness', {
              depth: roundedDepth,
              thickness: safeLimit.bodyThicknessMm,
              limit: safeLimit.maxMm,
            })
          : studioT(locale, 'emboss.validation.depthExceedsSafeLimit', {
              depth: roundedDepth,
              limit: safeLimit.maxMm,
            });
      }
    }
  }

  let sheetHemErrorSummary: string | null = null;
  const isSheetHem = (cmdId === 'sheet-hem' || (cmdId === 'edit' && active.cmd.icon === 'cad-sheet-hem'))
    && active.values.hemType !== 'rolled';
  if (isSheetHem && active.values.length !== undefined && active.values.length !== '') {
    const rawLen = Number(active.values.length);
    const maxHemLen = resolveSheetHemMaxSafeLengthMm(active, active.ctx.bodies);
    if (maxHemLen !== null && Number.isFinite(rawLen) && rawLen > maxHemLen + 1e-6) {
      sheetHemErrorSummary = studioT(locale, 'hud.hem.lengthLimitHint', {
        value: String(Math.round(rawLen * 100) / 100),
        max: String(maxHemLen),
      });
    }
  }

  let sheetFlangeErrorSummary: string | null = null;
  const isSheetFlange = cmdId === 'sheet-flange' || (cmdId === 'edit' && active.cmd.icon === 'cad-sheet-flange');
  if (isSheetFlange && active.values.angle !== undefined && active.values.angle !== '') {
    const rawAngle = Number(active.values.angle);
    if (!Number.isFinite(rawAngle) || rawAngle < 1 || rawAngle > 179) {
      sheetFlangeErrorSummary = studioT(locale, 'hud.flange.angleRangeHint', { min: '1', max: '179' });
    }
  }

  let sheetRuleErrorSummary: string | null = null;
  const isSheetRuleCommand = SHEET_BEND_RADIUS_COMMAND_IDS.has(cmdId)
    || (cmdId === 'edit' && typeof active.cmd.icon === 'string' && SHEET_BEND_RADIUS_EDIT_ICONS.has(active.cmd.icon));
  if (isSheetRuleCommand) {
    const rawThickness = active.values.t ?? active.values.thickness;
    if (rawThickness !== undefined && rawThickness !== '') {
      const tNum = Number(rawThickness);
      if (!Number.isFinite(tNum) || tNum <= 0) {
        sheetRuleErrorSummary = studioT(locale, 'sheet.validation.thicknessAndRadiusPositive');
      }
    }
    if (!sheetRuleErrorSummary) {
      const rawK = active.values.k ?? active.values.kFactor;
      if (rawK !== undefined && rawK !== '') {
        const kNum = Number(rawK);
        if (!Number.isFinite(kNum) || kNum < 0 || kNum > 1) {
          sheetRuleErrorSummary = studioT(locale, 'sheet.validation.kFactorRange');
        }
      }
    }
    if (!sheetRuleErrorSummary) {
      const rawRadius = active.values.r ?? active.values.bendRadius ?? active.values.ownBendRadius;
      if (rawRadius !== undefined && rawRadius !== '') {
        const rNum = Number(rawRadius);
        if (!Number.isFinite(rNum) || rNum <= 0) {
          sheetRuleErrorSummary = studioT(locale, 'sheet.validation.bendRadiusPositive');
        } else {
          let effectiveT = Number(rawThickness);
          if (!Number.isFinite(effectiveT) || effectiveT <= 0) {
            const existingSheet = [...active.ctx.doc.nodes].reverse().find(
              n => n.kind === 'sheet-base' || n.kind === 'sheet-contour' || n.kind === 'sheet-convert',
            );
            const nodeT = existingSheet && 'thickness' in existingSheet ? Number(existingSheet.thickness) : NaN;
            effectiveT = Number.isFinite(nodeT) && nodeT > 0 ? nodeT : 2;
          }
          const hostBounds = computeActiveHostBounds(active);
          const flangeLength = Number(active.values.length);
          const maxBendRadiusMm = resolveSheetBendRadiusMaxSafeMm({
            thicknessMm: effectiveT,
            hostBounds,
            flangeLengthMm: (cmdId === 'sheet-flange' || cmdId === 'sheet-bend') && Number.isFinite(flangeLength) && flangeLength > 0
              ? flangeLength
              : undefined,
          });
          if (rNum > maxBendRadiusMm + 1e-6) {
            sheetRuleErrorSummary = studioT(locale, 'sheet.validation.bendRadiusExceedsLimit', {
              radius: String(Math.round(rNum * 100) / 100),
              max: String(maxBendRadiusMm),
              thickness: String(Math.round(effectiveT * 100) / 100),
            });
          }
        }
      }
    }
  }

  let sheetCornerReliefErrorSummary: string | null = null;
  const isSheetCornerRelief = cmdId === 'sheet-corner-relief'
    || (cmdId === 'edit' && active.cmd.icon === 'cad-sheet-corner');
  if (isSheetCornerRelief && active.values.size !== undefined && active.values.size !== '') {
    const rawSize = Number(active.values.size);
    const maxSafeSize = resolveSheetCornerReliefMaxSafeSizeMm(active, active.ctx.bodies);
    if (maxSafeSize !== null && Number.isFinite(rawSize) && rawSize > maxSafeSize + 1e-6) {
      sheetCornerReliefErrorSummary = studioT(locale, 'hud.cornerRelief.sizeLimitHint', {
        value: String(Math.round(rawSize * 100) / 100),
        max: String(maxSafeSize),
      });
    }
  }

  let subdBoxErrorSummary: string | null = null;
  if (cmdId === 'subd-box' || (cmdId === 'edit' && (active.cmd.icon === 'cad-subd-box' || /^Edit\s+SubD\s+box\b/i.test(active.cmd.label)))) {
    const subdIssue = validateSubdBoxValues(active.values);
    if (subdIssue) {
      subdBoxErrorSummary = subdIssue.kind === 'dimensions'
        ? studioT(locale, 'subd.validation.positiveDimensions')
        : subdIssue.kind === 'dimensionsMax'
          ? studioT(locale, 'subd.validation.dimensionsMax', { max: String(subdIssue.max) })
          : studioT(locale, 'subd.validation.quadsRange', { min: subdIssue.min, max: subdIssue.max });
    }
  }

  let subdFromBodyErrorSummary: string | null = null;
  if (cmdId === 'subd-from-body') {
    const sfbIssue = validateSubdFromBodyValues(active.values);
    if (sfbIssue) {
      subdFromBodyErrorSummary = sfbIssue.kind === 'spansPerFace'
        ? studioT(locale, 'subd.validation.spansPerFaceRange', { min: sfbIssue.min, max: sfbIssue.max })
        : studioT(locale, 'subd.validation.creaseAngleRange', { min: sfbIssue.min, max: sfbIssue.max });
    }
  }

  let sheetLoftedFlangeErrorSummary: string | null = null;
  const isSheetLoftedFlange =
    cmdId === 'sheet-lofted-flange' || (cmdId === 'edit' && active.cmd.icon === 'cad-sheet-lofted-flange');
  if (isSheetLoftedFlange) {
    const rawThickness = active.values.t ?? active.values.thickness;
    if (rawThickness !== undefined && rawThickness !== '') {
      const tNum = Number(rawThickness);
      const limit = resolveSheetLoftedFlangeMaxSafeThicknessMm(active.values, active.ctx.doc);
      if (!Number.isFinite(tNum) || tNum <= 0) {
        sheetLoftedFlangeErrorSummary = studioT(locale, 'hud.loftedFlange.thicknessPositiveHint');
      } else if (limit && (tNum >= limit.minRadiusMm - 1e-6 || tNum > limit.maxMm + 1e-6)) {
        sheetLoftedFlangeErrorSummary = studioT(locale, 'hud.loftedFlange.thicknessLimitHint', {
          value: String(Math.round(tNum * 100) / 100),
          max: String(limit.maxMm),
          radius: String(limit.minRadiusMm),
        });
      }
    }
    if (!sheetLoftedFlangeErrorSummary && active.values.forming !== 'formed') {
      const rawBendR = active.values.r ?? active.values.bendRadius;
      if (rawBendR !== undefined && rawBendR !== '') {
        const rNum = Number(rawBendR);
        if (!Number.isFinite(rNum) || rNum <= 0) {
          sheetLoftedFlangeErrorSummary = studioT(locale, 'hud.loftedFlange.bendRadiusPositiveHint');
        }
      }
    }
  }

  let extendSurfaceErrorSummary: string | null = null;
  const isExtendSurface = cmdId === 'extend-surface' || (cmdId === 'edit' && active.cmd.icon === 'cad-extend-surface');
  if (isExtendSurface && active.values.distance !== undefined && active.values.distance !== '') {
    const rawDist = Number(active.values.distance);
    if (Number.isFinite(rawDist) && rawDist > EXTEND_SURFACE_MAX_SAFE_MM) {
      extendSurfaceErrorSummary = studioT(locale, 'surface.error.extendDistanceTooLarge', {
        value: String(Math.round(rawDist * 100) / 100),
        max: String(EXTEND_SURFACE_MAX_SAFE_MM),
      });
    }
  }

  let directMoveEdgeErrorSummary: string | null = null;
  const moveEdgeViolation = resolveDirectMoveEdgeSafeLimit(active, active.ctx.bodies);
  if (moveEdgeViolation) {
    directMoveEdgeErrorSummary = studioT(locale, 'hud.directMoveEdge.offsetLimitHint', {
      value: String(moveEdgeViolation.value),
      max: String(moveEdgeViolation.maxAbs),
    });
  }

  let splitBedErrorSummary: string | null = null;
  const isSplitBed = cmdId === 'split-bed' || (cmdId === 'edit' && active.cmd.label === 'Split to fit the bed');
  if (isSplitBed) {
    const connIssue = validateSplitBedConnectorValues(active.values);
    if (connIssue) {
      splitBedErrorSummary = connIssue.fieldKey === 'length'
        ? studioT(locale, 'hud.splitBed.pinLengthPositiveHint')
        : studioT(locale, 'diagnostic.print.bedSplitConnectorInvalid');
    } else if (active.values.length !== undefined && active.values.length !== '') {
      const rawPinLen = Number(active.values.length);
      const maxPinLen = resolveSplitBedMaxSafePinLengthMm(active, active.ctx.bodies);
      if (maxPinLen !== null && Number.isFinite(rawPinLen) && rawPinLen > maxPinLen + 1e-6) {
        splitBedErrorSummary = studioT(locale, 'hud.splitBed.pinLengthLimitHint', {
          value: String(Math.round(rawPinLen * 100) / 100),
          max: String(maxPinLen),
        });
      }
    }
  }

  let holeErrorSummary: string | null = null;
  if (cmdId === 'hole') {
    const rawD = active.values.d;
    if (rawD !== undefined && rawD !== '') {
      const dNum = Number(rawD);
      if (!Number.isFinite(dNum) || dNum <= 0) {
        holeErrorSummary = studioT(locale, 'hud.hole.validation.diameterPositive');
      } else {
        const holeType = String(active.values.type ?? 'simple');
        if (holeType === 'countersink' && active.values.csd !== undefined && active.values.csd !== '') {
          const csdNum = Number(active.values.csd);
          if (Number.isFinite(csdNum) && csdNum <= dNum) {
            holeErrorSummary = studioT(locale, 'hud.hole.validation.countersinkWider');
          }
        } else if (holeType === 'counterbore' && active.values.cd !== undefined && active.values.cd !== '') {
          const cdNum = Number(active.values.cd);
          if (Number.isFinite(cdNum) && cdNum <= dNum) {
            holeErrorSummary = studioT(locale, 'hud.hole.validation.counterboreWider');
          }
        }
      }
    }
    if (!holeErrorSummary && (active.values.end === 'blind' || active.values.tend === 'blind') && active.values.depth !== undefined && active.values.depth !== '') {
      const depthNum = Number(active.values.depth);
      if (!Number.isFinite(depthNum) || depthNum <= 0) {
        holeErrorSummary = studioT(locale, 'hud.hole.validation.depthPositive');
      }
    }
  }

  let linearPatternSpacingError: string | null = null;
  if (cmdId === 'linear-pattern' || cmdId === 'linear-feature-pattern' || (cmdId === 'edit' && active.cmd.icon === 'cad-pattern-linear')) {
    const rawSpacing = active.values.spacing;
    if (rawSpacing !== undefined && rawSpacing !== '') {
      const sNum = Number(rawSpacing);
      if (!Number.isFinite(sNum) || sNum <= 0) {
        linearPatternSpacingError = studioT(locale, 'hud.pattern.validation.spacingPositive');
      }
    }
    if (!linearPatternSpacingError && Number(active.values.count2 ?? 1) > 1 && active.values.spacing2 !== undefined && active.values.spacing2 !== '') {
      const s2Num = Number(active.values.spacing2);
      if (!Number.isFinite(s2Num) || s2Num <= 0) {
        linearPatternSpacingError = studioT(locale, 'hud.pattern.validation.spacingPositive');
      }
    }
  }

  let springErrorSummary: string | null = null;
  if (cmdId === 'spring') {
    const springViolation = validateSpringValues(active.values);
    if (springViolation) {
      springErrorSummary = springViolation.diagnosticCode === 'SPRING_WIRE_POSITIVE'
        ? studioT(locale, 'hud.spring.wireDiaPositive')
        : springViolation.diagnosticCode === 'SPRING_COIL_POSITIVE'
          ? studioT(locale, 'hud.spring.meanCoilDiaPositive')
          : springViolation.diagnosticCode === 'SPRING_COILS_RANGE'
            ? studioT(locale, 'hud.spring.activeCoilsRange')
            : studioT(locale, 'hud.spring.wireExceedsCoil', {
                wire: String(springViolation.measured),
                coil: String(active.values.D),
              });
    }
  }

  let gearTeethErrorSummary: string | null = null;
  if (
    (cmdId === 'gear' || cmdId === 'internal-gear' || cmdId === 'bevel-gear' || cmdId === 'worm-wheel')
    && active.values.teeth !== undefined
    && active.values.teeth !== ''
  ) {
    const rawTeeth = Number(active.values.teeth);
    const minTeeth = cmdId === 'internal-gear' ? 8 : 6;
    const maxTeeth = 200;
    if (!Number.isInteger(rawTeeth) || rawTeeth < minTeeth || rawTeeth > maxTeeth) {
      gearTeethErrorSummary = studioT(locale, 'hud.gear.teethRangeHint', { min: String(minTeeth), max: String(maxTeeth) });
    }
  }

  let bossHoleDepthError: string | null = null;
  if (cmdId === 'mounting-boss' || cmdId === 'boss') {
    const holeDia = Number(active.values.holeDiameter ?? 0);
    const holeDepth = Number(active.values.holeDepth ?? 0);
    const bossHeight = Number(active.values.height ?? 0);
    if (Number.isFinite(holeDia) && holeDia > 0 && Number.isFinite(holeDepth) && Number.isFinite(bossHeight) && bossHeight > 0 && holeDepth > bossHeight + 1e-6) {
      bossHoleDepthError = studioT(locale, 'plastic.boss.holeDepthExceedsHeight', {
        holeDepth: Math.round(holeDepth * 100) / 100,
        height: Math.round(bossHeight * 100) / 100,
      });
    }
  }

  let endCapErrorSummary: string | null = null;
  if (cmdId === 'end-cap') {
    const rawT = active.values.t !== undefined ? active.values.t : active.values.thickness;
    if (rawT !== undefined && rawT !== '') {
      const tNum = Number(rawT);
      if (!Number.isFinite(tNum) || tNum < 0.5 || tNum > 100) {
        endCapErrorSummary = studioT(locale, 'hud.endCap.thicknessRangeHint', { min: '0.5', max: '100' });
      }
    }
  }

  let frameMiterErrorSummary: string | null = null;
  if (cmdId === 'frame-miter') {
    const rawGap = active.values.gap;
    if (rawGap !== undefined && rawGap !== '') {
      const gNum = Number(rawGap);
      if (!Number.isFinite(gNum) || gNum < 0 || gNum > 50) {
        frameMiterErrorSummary = studioT(locale, 'hud.frameMiter.weldGapRange');
      }
    }
  }

  let frameErrorSummary: string | null = null;
  if (cmdId === 'frame' || cmdId === 'frame-member') {
    const section = String(active.values.section ?? 'rect-tube');
    const positiveKeys: string[] = [];
    if (cmdId === 'frame' && active.values.skeleton !== 'edges' && active.values.skeleton !== 'sketch') {
      positiveKeys.push('W', 'D');
      if (active.values.skeleton === 'table' || active.values.skeleton === 'box') positiveKeys.push('H');
    }
    if (section === 'rect-tube') positiveKeys.push('w', 'h', 't');
    else if (section === 'round-tube') positiveKeys.push('d', 't');
    else if (section === 'angle') positiveKeys.push('a', 'b', 'th');
    else if (section === 'channel' || section === 'i-beam') positiveKeys.push('w', 'h', 'tw', 'tf');

    for (const k of positiveKeys) {
      const raw = active.values[k];
      if (raw === undefined || raw === '') continue;
      const num = Number(raw);
      if (!Number.isFinite(num) || num <= 0) {
        frameErrorSummary = studioT(locale, 'hud.frame.dimensionPositive');
        break;
      }
      const isOverallDim = k === 'W' || k === 'D' || k === 'H';
      const maxLim = isOverallDim ? CadPartLimits.length : 1000;
      if (num > maxLim) {
        frameErrorSummary = studioT(locale, 'hud.frame.dimensionMax', { max: String(maxLim) });
        break;
      }
    }
    if (!frameErrorSummary && (section === 'rect-tube' || section === 'round-tube')) {
      const rawWall = active.values.t;
      if (rawWall !== undefined && rawWall !== '') {
        const wallNum = Number(rawWall);
        const minSpan = section === 'round-tube'
          ? Number(active.values.d)
          : Math.min(Number(active.values.w), Number(active.values.h));
        if (Number.isFinite(wallNum) && Number.isFinite(minSpan) && minSpan > 0 && wallNum >= minSpan / 2) {
          const halfSpan = Math.round((minSpan / 2) * 100) / 100;
          frameErrorSummary = studioT(locale, 'hud.frame.wallExceedsSection', { max: String(halfSpan) });
        }
      }
    }
    if (!frameErrorSummary && cmdId === 'frame' && active.values.gap !== undefined && active.values.gap !== '') {
      const gapNum = Number(active.values.gap);
      if (!Number.isFinite(gapNum) || gapNum < 0) {
        frameErrorSummary = studioT(locale, 'hud.frame.weldGapNonNegative');
      }
    }
  }

  const domainErrorSummary =
    holeErrorSummary
    ?? endCapErrorSummary
    ?? frameMiterErrorSummary
    ?? frameErrorSummary
    ?? bossHoleDepthError
    ?? linearPatternSpacingError
    ?? springErrorSummary
    ?? gearTeethErrorSummary
    ?? (ribValidation && !ribValidation.valid ? ribValidation.summary : null)
    ?? (meshPlanarValidation && !meshPlanarValidation.valid ? meshPlanarValidation.message : null)
    ?? hollowErrorSummary
    ?? (meshHollowValidation && !meshHollowValidation.valid ? meshHollowValidation.message : null)
    ?? knurlOutOfRange?.message
    ?? torusErrorSummary
    ?? decimateErrorSummary
    ?? embossErrorSummary
    ?? sheetHemErrorSummary
    ?? sheetFlangeErrorSummary
    ?? sheetRuleErrorSummary
    ?? sheetLoftedFlangeErrorSummary
    ?? extendSurfaceErrorSummary
    ?? sheetCornerReliefErrorSummary
    ?? subdBoxErrorSummary
    ?? subdFromBodyErrorSummary
    ?? directMoveEdgeErrorSummary
    ?? splitBedErrorSummary;

  return {
    plasticKind,
    plasticUndoToast,
    ribMaxAllowedMm,
    ribValidation,
    bossAutoStart,
    boreOverlayClearRect,
    bossOversizeWarning,
    knurlOutOfRange,
    meshPlanarValidation,
    meshHollowValidation,
    embossMaxSafeDepthMm,
    moveEdgeViolation,
    domainBlocked: Boolean(domainErrorSummary),
    domainErrorSummary,
  };
}

export function resolveHudStepPlasticLabel(cmdId: string, stepText: string, locale: StudioLocale): string {
  if (!(cmdId in PLASTIC_COMMAND_KIND_MAP)) return stepText;
  return sanitizePlasticTargetLabel(stepText, locale);
}

export function resolveHudFieldDomainMeta(
  cmdId: string,
  fieldKey: string,
  locale: StudioLocale,
  ribMaxAllowedMm: number | null,
): { floatingHint?: string; minOverride?: number; maxOverride?: number } {
  const floatingKey = cmdId in PLASTIC_COMMAND_KIND_MAP ? PLASTIC_FLOATING_FIELD_MAP[fieldKey] : undefined;
  const floatingHint = floatingKey ? getPlasticFloatingLabel(floatingKey, locale) : undefined;
  if (cmdId === 'rib' && ribMaxAllowedMm !== null && (fieldKey === 'length' || fieldKey === 'width' || fieldKey === 'height' || fieldKey === 'protrusion')) {
    return { floatingHint, maxOverride: ribMaxAllowedMm };
  }
  if ((cmdId === 'convert-mesh-to-cad' || cmdId === 'mesh-to-brep') && fieldKey === 'planarAngle') {
    return {
      floatingHint,
      minOverride: TO_BREP_PLANAR_ANGLE_MIN_DEG,
      maxOverride: TO_BREP_PLANAR_ANGLE_MAX_DEG,
    };
  }
  if (cmdId === 'decimate' && fieldKey === 'maxError') {
    return {
      floatingHint,
      minOverride: 0,
    };
  }
  return { floatingHint };
}

/**
 * Resolves the fallback numeric slider max cap for HUD quick-adjust sliders so invalid/refused
 * out-of-range values (such as a 50 mm bend radius on a 20 mm flange) never blow up the slider
 * range to `2.5×` (`0~125`), keeping it bounded to the safe geometric limit (#1821).
 */
export function resolveHudQuickSliderFallbackMax(params: {
  readonly cmdId: string;
  readonly fieldKey: string;
  readonly curNum: number;
  readonly previewError: boolean;
  readonly values?: Readonly<Record<string, unknown>>;
  readonly defaultNum?: number;
}): number {
  const { cmdId, fieldKey, curNum, previewError, values, defaultNum } = params;
  // Honor canonical commandNumberRule upper bounds so out-of-range inputs
  // (e.g. snap-fit width=99999, end-cap t=9999, frame-base-plate width=9999, offset-surface d=99999)
  // never expand HUD quick sliders beyond valid limits (#1984, #1985, #1991, #1992, #1993, #2000).
  const rule = commandNumberRule(cmdId, fieldKey, values?.op);
  const ruleMax =
    rule && typeof rule === 'object'
      ? ('rangeMax' in rule && Number.isFinite(rule.rangeMax) && rule.rangeMax > 0
          ? rule.rangeMax
          : 'intMax' in rule && Number.isFinite(rule.intMax) && rule.intMax > 0
            ? rule.intMax
            : null)
      : null;
  if (cmdId === 'thicken' && (fieldKey === 't' || fieldKey === 'thickness')) {
    if (previewError || !Number.isFinite(curNum)) return 25;
    return Math.min(200, Math.max(25, Math.ceil(Math.abs(curNum) * 2.5)));
  }
  const isSheetBendRadius =
    SHEET_BEND_RADIUS_COMMAND_IDS.has(cmdId)
    && (fieldKey === 'r' || fieldKey === 'bendRadius' || fieldKey === 'ownBendRadius');
  if (isSheetBendRadius) {
    const rawThickness = Number(values?.t ?? values?.thickness);
    const flangeLen = Number(values?.length);
    const geoCap = resolveSheetBendRadiusMaxSafeMm({
      thicknessMm: Number.isFinite(rawThickness) && rawThickness > 0 ? rawThickness : undefined,
      flangeLengthMm: (cmdId === 'sheet-flange' || cmdId === 'sheet-bend') && Number.isFinite(flangeLen) && flangeLen > 0
        ? flangeLen
        : undefined,
    });
    if (previewError || !Number.isFinite(curNum) || curNum <= 0) return geoCap;
    return Math.min(geoCap, Math.max(Math.min(25, geoCap), Math.ceil(Math.abs(curNum) * 2.5)));
  }
  if (cmdId === 'subd-box' && (fieldKey === 'w' || fieldKey === 'd' || fieldKey === 'h')) {
    const subdDefault = fieldKey === 'w' ? 30 : fieldKey === 'd' ? 20 : 16;
    const baseVal = Number.isFinite(defaultNum) && (defaultNum as number) > 0 ? (defaultNum as number) : subdDefault;
    const defaultCap = Math.ceil(baseVal * 2.5);
    if (previewError || !Number.isFinite(curNum) || curNum <= 0 || curNum > CadPartLimits.length) {
      return Math.min(CadPartLimits.length, defaultCap);
    }
    return Math.min(CadPartLimits.length, Math.max(defaultCap, Math.ceil(Math.abs(curNum) * 2.5)));
  }
  if ((cmdId === 'hollow' || cmdId === 'mesh-hollow') && (fieldKey === 't' || fieldKey === 'wallThickness')) {
    if (previewError || !Number.isFinite(curNum) || curNum <= 0) return 25;
    return Math.min(200, Math.max(25, Math.ceil(Math.abs(curNum) * 2.5)));
  }
  const maxBound = ruleMax !== null ? Math.min(CadPartLimits.length, ruleMax) : CadPartLimits.length;
  const floorCap = ruleMax !== null ? Math.min(25, ruleMax) : 25;
  if (previewError || !Number.isFinite(curNum)) {
    const safeBase = Number.isFinite(defaultNum) ? Math.abs(defaultNum as number) : 0;
    return Math.min(maxBound, Math.max(floorCap, Math.ceil(safeBase * 2.5)));
  }
  return Math.min(maxBound, Math.max(floorCap, Math.ceil(Math.abs(curNum) * 2.5)));
}
