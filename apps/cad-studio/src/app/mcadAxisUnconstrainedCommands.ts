/**
 * Commercial MCAD Axis-Alignment Constraint Unlocks (#1173):
 *   1. `hole` — accepts any oblique/tilted planar face (`face.kind === 'plane'`), unlocks
 *      `blind-drill` on all faces (not just +Z), and supports concentric edge/cylinder snap via `onPick`.
 *   2. `circular-pattern` — removes the X/Y 90° step restriction (full count 2..64, span 1..360°,
 *      pivot offset on X/Y/Z) and supports arbitrary 3D straight-edge / circular-edge / cylindrical-face
 *      axis picking via exact analytic ZYZ rotation decomposition.
 *   3. `linear-pattern` — preserves 2D grid (`count2`, `axis2`, `spacing2`) and adds arbitrary 3D
 *      straight-edge direction vector picking via exact `translate` + optional `union`.
 *   4. `mirror` — accepts oblique planar faces and associative Construction Plane nodes (`planeRef:N`,
 *      including `plane-at-angle`, `midplane`, `offset-plane`, `three-point-plane`, `tangent-plane`,
 *      `plane-along-path`) via exact analytic reflection (`translate → rotate → mirror('xy') → invRotate → invTranslate`).
 */
export {
  classifyCardinalAxis,
  resolveHolePlaneFrame,
  computeAxisToZAngles,
  appendArbitraryAxisRotation,
  appendArbitraryPlaneReflection,
  type HolePlaneFrame,
} from './mcadCommands/axisMathHelpers';
export { wrapHoleCommand } from './mcadCommands/holeCommandWrapper';
export {
  formatPickedDirectionTag,
  parsePatternSkipIndices,
  detect2DLinearPatternPair,
  wrapCircularPatternCommand,
  wrapLinearPatternCommand,
  isPatternHistoryEditTarget,
  resolveLinearPatternGroupIndices,
  wrapLinearFeaturePatternCommand,
  wrapRectangularFeaturePatternCommand,
  wrapCircularFeaturePatternCommand,
} from './mcadCommands/patternCommandWrappers';
export { createPatternHistoryEditCommand } from './mcadCommands/patternHistoryEditCommand';
export {
  listAssociativeConstructionPlanes,
  wrapMirrorCommand,
  type AssociativeConstructionPlaneOption,
} from './mcadCommands/mirrorPlaneCommandWrapper';
