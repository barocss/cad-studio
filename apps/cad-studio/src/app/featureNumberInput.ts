import { DRAFT_EDIT } from '@barocss/cad-model/app';
import { PIVOT_FACE } from '@barocss/cad-model/app';
import type { Active } from './commandState';
import type { ModelNode } from '@barocss/cad-model/doc';
import { CadNumericPolicy, CadPartLimits } from '@barocss/cad';
import { isSketchAnchoredCut } from '@barocss/cad-model/app';
import { hasLineArcTurnSections } from '@barocss/cad-model/app/lineArcScrew';
import { pairedRacetrackCavityDepthKey, rectangularSweepCavityWidthKey } from '@barocss/cad-model/app/rectangularSweepCavityEdit';
import { smoothLoftHeightKey } from '@barocss/cad-model/app/smoothLoftHeight';
import { smoothScrewAngleKey, smoothScrewWindingRule, smoothScrewPitchAdvance, smoothScrewPitchKey, smoothScrewTurns, smoothTurnAngleKey, smoothTurnAngleLimit, smoothTurnWidthBounds, smoothTurnWidthInvalid, smoothTurnWidthKey } from '@barocss/cad-model/app/smoothLoftTurn';
import { loadStudioLocale, t as studioT, type StudioLocale } from '../i18n/studioI18n';
import { getCommandFieldBounds, getCommandFieldUnit } from './commandSpecRegistry';

export type FeatureNumberRule = 'pipe-angle' | 'nonzero' | 'thread-length' | 'nonnegative-mm' | 'nonnegative' | 'positive'
  | 'align-gap' | 'align-spin' | 'open-unit' | 'smooth-turn-width' | 'draft-angle' | 'chamfer-angle' | 'scale-factor'
  | { signedAngleLimit: number; nonzero?: boolean }
  | { rangeMin: number; rangeMax: number; unit: 'deg' | 'mm' | 'ratio' | 'unitless' }
  | { intMin: number; intMax: number }
  | { screwTurns: number }
  | { screwWinding: NonNullable<ReturnType<typeof smoothScrewWindingRule>> };

export function commandNumberRule(
  command: string,
  key: string,
  operation?: unknown,
  fieldBounds?: unknown,
): FeatureNumberRule | undefined {
  const boundsObj = fieldBounds && typeof fieldBounds === 'object' ? (fieldBounds as { readonly min?: unknown; readonly max?: unknown }) : undefined;
  if (command === 'face-thread') {
    if (key === 'pitch' || key === 'd' || key === 'diameter') return 'positive';
    if (key === 'len') return 'thread-length';
    if (key === 'relief' || key === 'clear') return 'nonnegative-mm';
  }
  if (command === 'face-knurl') {
    if (key === 'count') return { intMin: 8, intMax: 64 };
    if (key === 'helixAngle') return { rangeMin: 15, rangeMax: 45, unit: 'deg' };
    if (key === 'depth') return { rangeMin: 0.15, rangeMax: 3, unit: 'mm' };
    if (key === 'len' || key === 'startOffset') return 'nonnegative-mm';
  }
  if (command === 'hole' && (key === 'd' || key === 'depth' || key === 'drillDepth' || key === 'csd' || key === 'cd' || key === 'ch')) return 'positive';
  if (command === 'pipe' && key === 'bendAngle') return 'pipe-angle';
  if (command === 'keyway' && (key === 'b' || key === 't2')) return 'positive';
  if (command === 'scale' && key === 'factor') return 'scale-factor';
  if ((command === 'draft' || command === DRAFT_EDIT || command === PIVOT_FACE) && (key === 'deg' || key === 'deg2')) return 'draft-angle';
  if (command === 'revolve' && (key === 'deg' || key === 'deg2' || key === 'angle' || key === 'angle2')) {
    const specBounds = getCommandFieldBounds(command, key);
    const rangeMin = typeof boundsObj?.min === 'number' && Number.isFinite(boundsObj.min)
      ? boundsObj.min
      : (specBounds?.min ?? 1);
    const rangeMax = typeof boundsObj?.max === 'number' && Number.isFinite(boundsObj.max)
      ? boundsObj.max
      : (specBounds?.max ?? 360);
    return { rangeMin, rangeMax, unit: 'deg' };
  }
  const specBounds = getCommandFieldBounds(command, key);
  const specUnit = getCommandFieldUnit(command, key);
  if (specBounds && specUnit === 'count' && specBounds.integer && specBounds.min !== undefined && specBounds.max !== undefined) {
    return { intMin: specBounds.min, intMax: specBounds.max };
  }
  if (specBounds && specUnit === 'deg' && specBounds.min !== undefined && specBounds.max !== undefined && command !== 'draft' && command !== 'chamfer' && command !== 'extrude') {
    return { rangeMin: specBounds.min, rangeMax: specBounds.max, unit: 'deg' };
  }
  if (command === 'align' && key === 'gap') return 'align-gap';
  if (command === 'align' && key === 'spinDeg') return 'align-spin';
  if (command === 'box' && (key === 'w' || key === 'd' || key === 'h')) return 'positive';
  if (command === 'subd-box') {
    if (key === 'w' || key === 'd' || key === 'h') return { rangeMin: 0.1, rangeMax: CadPartLimits.length, unit: 'mm' };
    if (key === 'n') return { intMin: 1, intMax: 10 };
  }
  if ((command === 'sphere' || command === 'subd-sphere') && key === 'r') return 'positive';
  if ((command === 'cylinder' || command === 'subd-cylinder') && (key === 'r' || key === 'h')) return 'positive';
  if (command === 'cone' && (key === 'r' || key === 'h')) return 'positive';
  if (command === 'cone' && key === 'rt') return 'nonnegative-mm';
  if (command === 'torus' && (key === 'R' || key === 'r')) return 'positive';
  if (command === 'tube' && (key === 'r' || key === 'ri' || key === 'h')) return 'positive';
  if (command === 'wedge' && (key === 'w' || key === 'd' || key === 'h')) return 'positive';
  if (command === 'prism' && (key === 's' || key === 'h')) return 'positive';
  if (command === 'capsule' && (key === 'r' || key === 'h')) return 'positive';
  if (command === 'ellipsoid' && (key === 'rx' || key === 'ry' || key === 'rz')) return 'positive';
  if (command === 'extrude' && key === 'h' && operation === 'cut') return 'positive';
  if (command === 'extrude' && key === 'h') return 'nonzero';
  if (command === 'thin-extrude' && key === 'wallThickness') return 'positive';
  if (command === 'thin-extrude' && key === 'h') return 'nonzero';
  if (command === 'thin-extrude' && key === 'height2') return 'nonnegative-mm';
  if (command === 'fillet' && key === 'endRadius') return 'nonnegative';
  if (command === 'chamfer' && (key === 'distance' || key === 'distance2')) return 'positive';
  if (command === 'chamfer' && key === 'angle') return 'chamfer-angle';
  if (command === 'fillet' && key === 'radius') return 'positive';
  if (command === 'fillet' && (key === 'rho' || key === 'tension')) return 'open-unit';
  if (command === 'mounting-boss' && (key === 'outerDiameter' || key === 'height' || key === 'holeDepth' || key === 'ribThickness' || key === 'ribHeight' || key === 'ribLength')) return 'positive';
  if (command === 'mounting-boss' && key === 'holeDiameter') return 'nonnegative-mm';
  if (command === 'lip-groove' && (key === 'lipHeight' || key === 'lipThickness')) return 'positive';
  if (command === 'lip-groove' && key === 'clearance') return 'nonnegative-mm';
  if (command === 'snap-fit') {
    if (key === 'width') return { rangeMin: 0.5, rangeMax: 100, unit: 'mm' };
    if (key === 'beamLength') return { rangeMin: 1, rangeMax: 200, unit: 'mm' };
    if (key === 'baseThickness' || key === 'tipThickness' || key === 'hookUndercut') return { rangeMin: 0.1, rangeMax: 50, unit: 'mm' };
  }
  if (command === 'snap-groove' && (key === 'width' || key === 'height' || key === 'depth' || key === 'wallThickness')) return 'positive';
  if (command === 'snap-groove' && key === 'leadIn') return 'nonnegative-mm';
  if (command === 'keyhole-slot' && (key === 'headDiameter' || key === 'neckWidth' || key === 'slotLength' || key === 'ledgeThickness')) return 'positive';
  if (command === 'keyhole-slot' && key === 'depth') return 'nonnegative-mm';
  if (command === 'captive-nut-slot' && (key === 'acrossFlats' || key === 'nutDepth' || key === 'seatDepth' || key === 'slotLength')) return 'positive';
  if (command === 'captive-nut-slot' && (key === 'boltDiameter' || key === 'depth')) return 'nonnegative-mm';
  if (command === 'panel-cutout' && (key === 'diameter' || key === 'flatSpan' || key === 'keyWidth' || key === 'keyDepth' || key === 'mountHoleSpacing')) return 'positive';
  if (command === 'panel-cutout' && (key === 'mountHoleDiameter' || key === 'depth')) return 'nonnegative-mm';
  if (command === 'cable-grommet' && (key === 'boreDiameter' || key === 'span' || key === 'flangeDiameter' || key === 'collarWall')) return 'positive';
  if (command === 'cable-grommet' && (key === 'flangeDepth' || key === 'collarHeight' || key === 'depth')) return 'nonnegative-mm';
  if (command === 'vent' && (key === 'width' || key === 'height' || key === 'sparWidth' || key === 'slotWidth')) return 'positive';
  if (command === 'vent' && (key === 'rimWidth' || key === 'depth')) return 'nonnegative-mm';
  if (command === 'web' && (key === 'ribThickness' || key === 'height')) return 'positive';
  if (command === 'web' && key === 'margin') return 'nonnegative-mm';
  if (command === 'plastic-rest' && (key === 'width' || key === 'length' || key === 'height' || key === 'rimWidth' || key === 'recessDepth')) return 'positive';
  if (command === 'plastic-rest' && key === 'cornerRadius') return 'nonnegative-mm';
  if (command === 'plastic-rest' && key === 'draft') return { rangeMin: 0, rangeMax: 25, unit: 'deg' };
  if (command === 'living-hinge' && (key === 'hingeLength' || key === 'hingeWidth' || key === 'slitWidth' || key === 'slitPitch' || key === 'bridgeWidth')) return 'positive';
  if (command === 'living-hinge' && key === 'depth') return 'nonnegative-mm';
  if (command === 'frame-base-plate') {
    if (key === 'width' || key === 'length') return { rangeMin: 5, rangeMax: 1000, unit: 'mm' };
    if (key === 'thickness') return { rangeMin: 1, rangeMax: 100, unit: 'mm' };
    if (key === 'boltHoleDiameter' || key === 'boltMargin') return { rangeMin: 0.5, rangeMax: 200, unit: 'mm' };
  }
  if (command === 'frame-base-plate' && key === 'cornerRadius') return 'nonnegative-mm';
  if (command === 'frame-miter' && key === 'gap') return { rangeMin: 0, rangeMax: 50, unit: 'mm' };
  if (command === 'frame-lug' && (key === 'width' || key === 'height' || key === 'thickness' || key === 'holeDiameter' || key === 'clevisGap')) return 'positive';
  if (command === 'frame-clamp' && (key === 'tubeDiameter' || key === 'bandWidth' || key === 'thickness' || key === 'earLength')) return 'positive';
  if (command === 'frame-clamp' && (key === 'boltHoleDiameter' || key === 'standoff')) return 'nonnegative-mm';
  if (command === 'frame-splice' && (key === 'length' || key === 'width' || key === 'thickness' || key === 'boltDiameter' || key === 'seamSpan' || key === 'boltPitch' || key === 'rowGauge')) return 'positive';
  if (command === 'pipe-flange' && (key === 'outerDiameter' || key === 'flangeThickness' || key === 'boreDiameter' || key === 'boltCircleDiameter' || key === 'boltHoleDiameter' || key === 'hubDiameter' || key === 'hubHeight' || key === 'neckDiameter')) return 'positive';
  if (command === 'pipe-flange' && (key === 'raisedFaceDiameter' || key === 'raisedFaceHeight')) return 'nonnegative-mm';
  if (command === 'lobed-knob' && (key === 'outerDiameter' || key === 'gripHeight' || key === 'scallopRadius' || key === 'scallopDepth' || key === 'hubDiameter' || key === 'hexAcrossFlats' || key === 'hexDepth')) return 'positive';
  if (command === 'lobed-knob' && (key === 'hubHeight' || key === 'boreDiameter' || key === 'boreDepth' || key === 'topChamfer')) return 'nonnegative-mm';
  if (command === 'ratchet-wheel' && (key === 'outerDiameter' || key === 'toothDepth' || key === 'thickness' || key === 'hubDiameter')) return 'positive';
  if (command === 'ratchet-wheel' && (key === 'tipLand' || key === 'hubHeight' || key === 'boreDiameter' || key === 'keywayWidth' || key === 'keywayDepth')) return 'nonnegative-mm';
  if (command === 'geneva-wheel' && (key === 'centerDistance' || key === 'pinDiameter' || key === 'thickness' || key === 'hubDiameter')) return 'positive';
  if (command === 'geneva-wheel' && (key === 'slotClearance' || key === 'lockingRadius' || key === 'hubHeight' || key === 'boreDiameter' || key === 'keywayWidth' || key === 'keywayDepth')) return 'nonnegative-mm';
  if (command === 'eye-bolt' && (key === 'eyeInnerDiameter' || key === 'ringDiameter' || key === 'shoulderDiameter' || key === 'shoulderHeight' || key === 'shankDiameter' || key === 'shankLength' || key === 'boreDiameter' || key === 'boreDepth')) return 'positive';
  if (command === 'shaft-collar' && (key === 'boreDiameter' || key === 'outerDiameter' || key === 'width' || key === 'screwDiameter' || key === 'slitWidth')) return 'positive';
  if (command === 'shaft-collar' && key === 'chamfer') return 'nonnegative-mm';
  if (command === 'bellcrank' && (key === 'arm1Length' || key === 'arm2Length' || key === 'thickness' || key === 'pivotOuterDiameter' || key === 'endOuterDiameter' || key === 'slotWidth')) return 'positive';
  if (command === 't-slot-nut' && (key === 'flangeWidth' || key === 'flangeThickness' || key === 'neckWidth' || key === 'neckHeight' || key === 'length')) return 'positive';
  if (command === 't-slot-nut' && (key === 'boreDiameter' || key === 'boreDepth' || key === 'neckBevel')) return 'nonnegative-mm';
  if (command === 'bellcrank' && (key === 'pivotBoreDiameter' || key === 'endBoreDiameter' || key === 'hubHeight' || key === 'slotLength' || key === 'keywayWidth' || key === 'keywayDepth')) return 'nonnegative-mm';
  if (command === 'clevis-fork' && (key === 'forkLength' || key === 'forkWidth' || key === 'forkHeight' || key === 'slotWidth' || key === 'slotDepth' || key === 'shankDiameter' || key === 'rodBoreDepth')) return 'positive';
  if (command === 'clevis-fork' && (key === 'pinBoreDiameter' || key === 'shankLength' || key === 'rodBoreDiameter')) return 'nonnegative-mm';
  if (command === 'turnbuckle' && (key === 'bodyLength' || key === 'bodyWidth' || key === 'bodyHeight' || key === 'windowLength' || key === 'bossDiameter')) return 'positive';
  if (command === 'turnbuckle' && (key === 'windowWidth' || key === 'bossLength' || key === 'boreDiameter')) return 'nonnegative-mm';
  if (command === 'jaw-coupling' && (key === 'outerDiameter' || key === 'hubLength' || key === 'jawHeight' || key === 'jawInnerDiameter')) return 'positive';
  if (command === 'jaw-coupling' && (key === 'boreDiameter' || key === 'keywayWidth' || key === 'keywayDepth' || key === 'setScrewDiameter')) return 'nonnegative-mm';
  if (command === 'pillow-block' && (key === 'boreDiameter' || key === 'housingOuterDiameter' || key === 'centerHeight' || key === 'housingWidth' || key === 'baseLength' || key === 'baseWidth' || key === 'baseThickness' || key === 'boltSpacing')) return 'positive';
  if (command === 'pillow-block' && (key === 'boltHoleDiameter' || key === 'boltSlotLength' || key === 'greaseBossHeight')) return 'nonnegative-mm';
  if (command === 'frame-corner-bracket' && (key === 'legLength' || key === 'legHeight' || key === 'width' || key === 'wallThickness' || key === 'gussetThickness')) return 'positive';
  if (command === 'frame-corner-bracket' && (key === 'boltDiameter' || key === 'slotLength')) return 'nonnegative-mm';
  if (command === 'wing-nut' && (key === 'hubDiameter' || key === 'hubHeight' || key === 'flangeDiameter' || key === 'wingSpan' || key === 'wingHeight' || key === 'wingThickness' || key === 'wingTipRadius')) return 'positive';
  if (command === 'wing-nut' && (key === 'boreDiameter' || key === 'boreDepth' || key === 'flangeHeight')) return 'nonnegative-mm';
  if (command === 'rod-end' && (key === 'boreDiameter' || key === 'ballWidth' || key === 'headDiameter' || key === 'headThickness' || key === 'centerToEnd' || key === 'shankDiameter' || key === 'shankBoreDiameter' || key === 'shankBoreDepth')) return 'positive';
  if (command === 'rod-end' && key === 'wrenchFlat') return 'nonnegative-mm';
  if (command === 'cell-grid' && (key === 'pitch' || key === 'pitchX' || key === 'pitchY' || key === 'cellSize' || key === 'wallWidth' || key === 'ribWidth' || key === 'web' || key === 'depth' || key === 'width' || key === 'height')) return 'positive';
  if (command === 'shell' && (key === 't' || key.startsWith('wall:'))) return 'positive';
  if (command === 'thicken' && (key === 't' || key === 'thickness')) return { rangeMin: 0.1, rangeMax: 500, unit: 'mm' };
  if (command === 'rib' && (key === 'length' || key === 'width' || key === 'height')) return 'positive';
  if (command === 'face-dome' && key === 'height') return 'positive';
  if (command === 'surface-emboss' && key === 'depth') return 'positive';
  if (command === 'surface-revolve' && (key === 'angle' || key === 'angle2')) return { rangeMin: 1, rangeMax: 360, unit: 'deg' };
  if (command === 'surface-sweep' && key === 'endScale') return { rangeMin: 0.05, rangeMax: 20, unit: 'ratio' };
  if (command === 'surface-sweep' && key === 'twistAngle') return { rangeMin: -720, rangeMax: 720, unit: 'deg' };
  if (command === 'sheet-jog' && (key === 'offset' || key === 'length')) return 'positive';
  if (command === 'sheet-jog' && key === 'angle') return { rangeMin: 15, rangeMax: 90, unit: 'deg' };
  if (command === 'sheet-base' || command === 'sheet-plate' || command === 'sheet-contour' || command === 'sheet-convert' || command === 'sheet-profile' || command === 'sheet-path-flange') {
    if (key === 't' || key === 'r' || key === 'thickness' || key === 'bendRadius') return 'positive';
    if (key === 'k' || key === 'kFactor') return { rangeMin: 0, rangeMax: 1, unit: 'unitless' };
  }
  if (command === 'sheet-flange' && key === 'angle') return { rangeMin: 1, rangeMax: 179, unit: 'deg' };
  if (command === 'sheet-flange' && key === 'length') return 'positive';
  if (command === 'sheet-hem' && (key === 'length' || key === 'gap' || key === 'radius')) return 'positive';
  if (command === 'sheet-hem' && key === 'angle') return { rangeMin: 185, rangeMax: 270, unit: 'deg' };
  if (command === 'sheet-hem' && (key === 'o0' || key === 'o1')) return 'nonnegative-mm';
  if (command === 'sheet-corner-relief' && key === 'size') return 'positive';
  if (command === 'offset-surface' && (key === 'distance' || key === 'd')) return { rangeMin: -1000, rangeMax: 1000, unit: 'mm' };
  if (command === 'end-cap' && (key === 't' || key === 'thickness')) return { rangeMin: 0.5, rangeMax: 100, unit: 'mm' };
  if (command === 'gusset' && (key === 'l1' || key === 'l2' || key === 't')) return 'positive';
  if (command === 'gusset' && key === 'clip') return 'nonnegative-mm';
  if (command === 'weld-bead' && key === 'leg') return 'positive';
  if (command === 'frame') {
    if (key === 'W' || key === 'D' || key === 'H' || key === 'w' || key === 'h' || key === 't' || key === 'd' || key === 'a' || key === 'b' || key === 'th' || key === 'tw' || key === 'tf') return 'positive';
    if (key === 'gap' || key === 'ro' || key === 'r1' || key === 'r2' || key === 'toe') return 'nonnegative-mm';
  }
  if (command === 'sheet-louver' && key === 'angle') return { rangeMin: -180, rangeMax: 180, unit: 'deg' };
  if (command === 'sheet-louver' && (key === 'length' || key === 'width' || key === 'height' || key === 'spacing')) return 'positive';
  if (command === 'sheet-bead' && (key === 'width' || key === 'depth')) return 'positive';
  if (command === 'sheet-bead' && key === 'filletRadius') return 'nonnegative-mm';
  if (command === 'sheet-bead' && key === 'draftAngle') return { rangeMin: 0, rangeMax: 84.9, unit: 'deg' };
  if (command === 'sheet-gusset' && (key === 'width' || key === 'leg1' || key === 'leg2' || key === 'spacing')) return 'positive';
  if (command === 'sheet-lofted-flange' && (key === 't' || key === 'thickness' || key === 'baseW' || key === 'baseD' || key === 'topD' || key === 'topDepth' || key === 'height')) return 'positive';
  if (command === 'sheet-lofted-flange' && (key === 'r' || key === 'bendRadius' || key === 'seamGap')) return 'nonnegative-mm';
  if (command === 'sheet-lofted-flange' && (key === 'k' || key === 'kFactor')) return { rangeMin: 0, rangeMax: 1, unit: 'unitless' };
  if (command === 'extend-surface' && key === 'distance') return 'positive';
  if (command === 'cell-grid' && key === 'margin') return 'nonnegative-mm';
  if (command === 'frame-member') {
    if (key === 'w' || key === 'h' || key === 'd' || key === 'a' || key === 'b') return { rangeMin: 1, rangeMax: 1000, unit: 'mm' };
    if (key === 't' || key === 'th' || key === 'tw' || key === 'tf') return { rangeMin: 0.2, rangeMax: 200, unit: 'mm' };
    if (key === 'radius') return { rangeMin: 0.1, rangeMax: 500, unit: 'mm' };
    if (key === 'ro' || key === 'r1' || key === 'r2' || key === 'toe') return 'nonnegative-mm';
  }
}

export function historyNumberRule(nodes: readonly ModelNode[], index: number, key: string): FeatureNumberRule | undefined {
  const node = nodes[index];
  if (node?.kind === 'loft' && key === smoothScrewPitchKey) {
    const screwTurns = smoothScrewTurns(nodes, index);
    if (screwTurns) return { screwTurns };
  }
  if (node?.kind === 'loft' && key === smoothScrewAngleKey) {
    const screwWinding = smoothScrewWindingRule(nodes, index);
    if (screwWinding) return { screwWinding };
  }
  if (node?.kind === 'loft' && key === smoothLoftHeightKey) return 'positive';
  if (node?.kind === 'loft' && key === smoothTurnWidthKey) return 'smooth-turn-width';
  if (node?.kind === 'loft' && key === smoothTurnAngleKey) {
    const signedAngleLimit = smoothTurnAngleLimit(node.sections.length);
    return hasLineArcTurnSections(nodes, index) ? { signedAngleLimit, nonzero: true } : { signedAngleLimit };
  }
  if (node?.kind === 'sweep-curve' && (key === rectangularSweepCavityWidthKey || key === pairedRacetrackCavityDepthKey)) return 'positive';
  if (node?.kind === 'surface-revolve') return commandNumberRule('surface-revolve', key);
  if (node?.kind === 'surface-sweep') return commandNumberRule('surface-sweep', key);
  if (node?.kind === 'offset-surface') return commandNumberRule('offset-surface', key);
  if (node?.kind === 'sheet-base') return commandNumberRule('sheet-base', key);
  if (node?.kind === 'sheet-contour') return commandNumberRule('sheet-contour', key);
  if (node?.kind === 'sheet-convert') return commandNumberRule('sheet-convert', key);
  if (node?.kind === 'sheet-path-flange') return commandNumberRule('sheet-path-flange', key);
  if (node?.kind === 'sheet-jog') return commandNumberRule('sheet-jog', key);
  if (node?.kind === 'sheet-flange' && key === 'ownBendRadius') return 'positive';
  if (node?.kind === 'sheet-flange' && key === 'angle') return { rangeMin: 1, rangeMax: 179, unit: 'deg' };
  if (node?.kind === 'sheet-flange' && key === 'length') return 'positive';
  if (node?.kind === 'sheet-hem') return commandNumberRule('sheet-hem', key);
  if (node?.kind === 'sheet-corner-relief') return commandNumberRule('sheet-corner-relief', key);
  if (node?.kind === 'end-cap') return commandNumberRule('end-cap', key);
  if (node?.kind === 'gusset') return commandNumberRule('gusset', key);
  if (node?.kind === 'weld-bead') return commandNumberRule('weld-bead', key);
  if (node?.kind === 'sheet-louver') return commandNumberRule('sheet-louver', key);
  if (node?.kind === 'sheet-bead') return commandNumberRule('sheet-bead', key);
  if (node?.kind === 'sheet-gusset') return commandNumberRule('sheet-gusset', key);
  if (node?.kind === 'sheet-lofted-flange') return commandNumberRule('sheet-lofted-flange', key);
  if (node?.kind === 'extend-surface' && key === 'distance') return 'positive';
  if (node?.kind === 'keyway') return commandNumberRule('keyway', key);
  if (node?.kind === 'face-thread') return commandNumberRule('face-thread', key);
  if (node?.kind === 'face-knurl') return commandNumberRule('face-knurl', key);
  if (node?.kind === 'rib') return commandNumberRule('rib', key);
  if (node?.kind === 'thicken') return commandNumberRule('thicken', key);
  if (node?.kind === 'face-dome') return commandNumberRule('face-dome', key);
  if (node?.kind === 'surface-emboss' && node.mode !== 'split-face') return commandNumberRule('surface-emboss', key);
  if (node?.kind === 'scale' && (key === 'k' || key === 'kx' || key === 'ky' || key === 'kz' || key === 'sx' || key === 'sy' || key === 'sz')) return 'scale-factor';
  if (node?.kind === 'draft' && (key === 'deg' || key === 'deg2')) return 'draft-angle';
  if (node?.kind === 'revolve' && node.made?.command === 'torus' && (key === 'R' || key === 'r')) {
    return commandNumberRule('torus', key);
  }
  if (node?.kind === 'revolve' && node.made?.command === 'sphere' && key === 'r') {
    return commandNumberRule('sphere', key);
  }
  if (node?.kind === 'revolve' && node.made?.command === 'cone' && (key === 'r' || key === 'rt' || key === 'h')) {
    return commandNumberRule('cone', key);
  }
  if (node?.kind === 'revolve' && (key === 'deg' || key === 'deg2' || key === 'angle' || key === 'angle2')) {
    const specBounds = getCommandFieldBounds('revolve', key);
    return { rangeMin: specBounds?.min ?? 1, rangeMax: specBounds?.max ?? 360, unit: 'deg' };
  }
  if (node?.kind === 'circular-pattern' && (key === 'span' || key === 'step' || key === 'spacing' || key === 'angle')) {
    const specBounds = getCommandFieldBounds('circular-pattern', key);
    return { rangeMin: specBounds?.min ?? 1, rangeMax: specBounds?.max ?? 360, unit: 'deg' };
  }
  if (node?.kind === 'fillet' && ((node.section?.kind === 'conic' && key === 'rho') || (node.section?.kind === 'g2' && key === 'tension'))) return 'open-unit';
  if (node?.kind === 'chamfer' && (key === 'd' || key === 'd2')) return 'positive';
  if (node?.kind === 'chamfer' && key === 'angle') return 'chamfer-angle';
  if (node?.kind === 'align' && key === 'gap') return 'align-gap';
  if (node?.kind === 'align' && key === 'spinDeg') return 'align-spin';
  if (node?.kind === 'blind-drill-hole' && (key === 'depth' || key === 'dia')) return 'positive';
  if (node?.kind === 'mounting-boss' || node?.kind === 'lip-groove' || node?.kind === 'snap-fit' || node?.kind === 'snap-groove' || node?.kind === 'keyhole-slot' || node?.kind === 'captive-nut-slot' || node?.kind === 'panel-cutout' || node?.kind === 'cable-grommet' || node?.kind === 'vent' || node?.kind === 'web' || node?.kind === 'plastic-rest' || node?.kind === 'living-hinge' || node?.kind === 'frame-base-plate' || node?.kind === 'frame-lug' || node?.kind === 'frame-clamp' || node?.kind === 'frame-splice' || node?.kind === 'pipe-flange' || node?.kind === 'lobed-knob' || node?.kind === 'ratchet-wheel' || node?.kind === 'geneva-wheel' || node?.kind === 'handwheel' || node?.kind === 'eye-bolt' || node?.kind === 'shaft-collar' || node?.kind === 'bellcrank' || node?.kind === 't-slot-nut' || node?.kind === 'clevis-fork' || node?.kind === 'turnbuckle' || node?.kind === 'jaw-coupling' || node?.kind === 'pillow-block' || node?.kind === 'frame-corner-bracket' || node?.kind === 'wing-nut' || node?.kind === 'rod-end' || node?.kind === 'cell-grid') {
    return commandNumberRule(node.kind, key);
  }
  if (node?.kind === 'hole') {
    if (key === 'dia' || key === 'd' || key === 'cbDia' || key === 'cbDepth' || key === 'csk' || key === 'drillDepth') return 'positive';
    if (node.depth !== undefined && key === 'depth') return 'positive';
  }
  if (key.endsWith('linkedInsetMM')) return 'positive';
  if (node?.kind === 'extrude' && key === 'h') return isSketchAnchoredCut(nodes, index) ? 'positive' : commandNumberRule('extrude', key);
  if (node?.kind === 'thin-extrude' && (key === 'wallThickness' || key === 'h' || key === 'height2' || key === 'draft' || key === 'draft2')) return commandNumberRule('thin-extrude', key);
  if (node?.kind === 'extrude' && node.made?.command === 'box') return commandNumberRule('box', key);
  if (node?.kind === 'subd' && node.made?.command === 'subd-box') return commandNumberRule('subd-box', key);
  if (node?.kind === 'fillet' && !node.radii?.length && key === 'r') return commandNumberRule('fillet', 'radius');
  if (node?.kind === 'shell-walls' && key.startsWith('wall:')) return 'positive';
  if (node?.kind === 'frame') {
    if (key === 'roll') return { rangeMin: -360, rangeMax: 360, unit: 'deg' };
    if (key === 'gap' || key === 's.outerRadius' || key === 's.rootRadius' || key === 's.toeRadius') return 'nonnegative-mm';
    if (key === 's.width' || key === 's.height' || key === 's.wall' || key === 's.diameter'
      || key === 's.legX' || key === 's.legY' || key === 's.thickness'
      || key === 's.web' || key === 's.flange' || key === 's.size') return 'positive';
  }
  if (node?.kind === 'frame-member') {
    if (key === 'roll') return { rangeMin: -360, rangeMax: 360, unit: 'deg' };
    if (key === 'len') return 'positive';
    if (key === 's.width' || key === 's.height' || key === 's.wall' || key === 's.diameter'
      || key === 's.legX' || key === 's.legY' || key === 's.thickness'
      || key === 's.web' || key === 's.flange' || key === 's.size') return 'positive';
    if (key === 's.outerRadius' || key === 's.rootRadius' || key === 's.toeRadius') return 'nonnegative-mm';
  }
}

export function featureNumberInvalid(value: string | number, rule: FeatureNumberRule): boolean {
  const number = Number(value);
  if (!Number.isFinite(number)) return true;
  if (typeof rule === 'object') {
    if ('screwTurns' in rule) return smoothScrewPitchAdvance(number, rule.screwTurns) === undefined;
    if ('screwWinding' in rule) return !rule.screwWinding.accepts(number);
    if ('intMin' in rule) return !Number.isInteger(number) || number < rule.intMin || number > rule.intMax;
    if ('rangeMin' in rule) return number < rule.rangeMin || number > rule.rangeMax;
    return Math.abs(number) > rule.signedAngleLimit || (rule.nonzero === true && number === 0);
  }
  if (rule === 'pipe-angle') return number <= 0 || number > 180;
  if (rule === 'scale-factor') return number <= 0 || number > 1000;
  if (rule === 'draft-angle') return number === 0 || Math.abs(number) >= 45;
  if (rule === 'chamfer-angle') return number <= 0 || number >= 90;
  if (rule === 'nonnegative' || rule === 'nonnegative-mm' || rule === 'thread-length') return number < 0;
  if (rule === 'open-unit') return number <= 0 || number >= 1;
  if (rule === 'smooth-turn-width') return smoothTurnWidthInvalid(number);
  if (rule === 'align-gap') return Math.abs(number) > CadPartLimits.length;
  if (rule === 'align-spin') return Math.abs(number) > 360;
  return rule === 'positive' ? number <= 0 : number === 0;
}

export function featureNumberRange(rule: FeatureNumberRule, locale: StudioLocale = loadStudioLocale()): string {
  if (typeof rule === 'object') {
    if ('screwWinding' in rule) {
      return studioT(locale, 'numberRange.screwWinding', { limit: rule.screwWinding.limit });
    }
    if ('screwTurns' in rule) {
      return studioT(locale, 'numberRange.screwTurns', { tolerance: CadNumericPolicy.linearTolerance });
    }
    if ('intMin' in rule) {
      return studioT(locale, 'numberRange.integerRange', { min: rule.intMin, max: rule.intMax });
    }
    if ('rangeMin' in rule) {
      return studioT(
        locale,
        rule.unit === 'mm'
          ? 'numberRange.mmRange'
          : rule.unit === 'unitless'
            ? 'numberRange.unitlessRange'
            : rule.unit === 'ratio'
              ? 'numberRange.ratioRange'
              : 'numberRange.degreeRange',
        { min: rule.rangeMin, max: rule.rangeMax },
      );
    }
    return studioT(
      locale,
      rule.nonzero ? 'numberRange.signedAngleNonzero' : 'numberRange.signedAngle',
      { limit: rule.signedAngleLimit },
    );
  }
  if (rule === 'pipe-angle') return studioT(locale, 'numberRange.pipeAngle');
  if (rule === 'scale-factor') return studioT(locale, 'numberRange.scaleFactor');
  if (rule === 'draft-angle') return studioT(locale, 'numberRange.draftAngle');
  if (rule === 'chamfer-angle') return studioT(locale, 'numberRange.chamferAngle');
  if (rule === 'thread-length') return studioT(locale, 'numberRange.threadLength');
  if (rule === 'nonnegative-mm') return studioT(locale, 'numberRange.nonnegativeMm');
  if (rule === 'nonnegative') return studioT(locale, 'numberRange.nonnegative');
  if (rule === 'open-unit') return studioT(locale, 'numberRange.openUnit');
  if (rule === 'smooth-turn-width') {
    return studioT(locale, 'numberRange.smoothTurnWidth', {
      min: smoothTurnWidthBounds.min,
      max: smoothTurnWidthBounds.max,
    });
  }
  if (rule === 'align-gap') return studioT(locale, 'numberRange.alignGap', { limit: CadPartLimits.length });
  if (rule === 'align-spin') return studioT(locale, 'numberRange.alignSpin');
  return studioT(locale, rule === 'positive' ? 'numberRange.positive' : 'numberRange.nonzero');
}

export function featureNumberBounds(rule: FeatureNumberRule | undefined): { min?: number; max?: number } {
  if (typeof rule === 'object') {
    if ('screwTurns' in rule) return {
      min: CadNumericPolicy.linearTolerance / rule.screwTurns,
      max: CadNumericPolicy.coordinateAbs / Math.max(1, rule.screwTurns),
    };
    if ('intMin' in rule) return { min: rule.intMin, max: rule.intMax };
    if ('rangeMin' in rule) return { min: rule.rangeMin, max: rule.rangeMax };
    const limit = 'screwWinding' in rule ? rule.screwWinding.limit : rule.signedAngleLimit;
    return { min: -limit, max: limit };
  }
  if (rule === 'pipe-angle') return { min: 0, max: 180 };
  if (rule === 'scale-factor') return { min: 0, max: 1000 };
  if (rule === 'draft-angle') return { min: -44, max: 44 };
  if (rule === 'chamfer-angle') return { min: 0, max: 90 };
  if (rule === 'open-unit') return { min: 0, max: 1 };
  if (rule === 'smooth-turn-width') return smoothTurnWidthBounds;
  if (rule === 'align-gap') return { min: -CadPartLimits.length, max: CadPartLimits.length };
  if (rule === 'align-spin') return { min: -360, max: 360 };
  return rule === 'positive' || rule === 'nonnegative' || rule === 'nonnegative-mm' || rule === 'thread-length' ? { min: 0 } : {};
}

/** Only the active section participates; hidden section drafts are not Apply inputs. */
export function filletSectionNumberProblem(active: Pick<Active, 'cmd' | 'values'>): { key: 'rho' | 'tension'; text: string } | undefined {
  if (active.cmd.id !== 'fillet') return;
  const key = active.values.shape === 'conic' ? 'rho' : active.values.shape === 'g2' ? 'tension' : undefined;
  if (key && featureNumberInvalid(active.values[key], 'open-unit')) return { key, text: featureNumberRange('open-unit') + '.' };
}
