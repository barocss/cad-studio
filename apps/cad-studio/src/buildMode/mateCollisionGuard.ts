export {
  axisToIndex,
  bodyMatchesPartName,
  collectKinematicDescendantPartNames,
  findBridgedElasticSpringBodies,
  makeAxialScaleAroundAnchorMat4,
  type BridgedElasticSpringSpec,
} from './kinematics/elasticSpringCoupling';
export {
  findCoupledGearFollowers,
  findCoupledLinearFollowers,
  registerDocGearMetadata,
  type CoupledGearFollowerSpec,
  type CoupledLinearFollowerSpec,
} from './kinematics/coupledMateKinematics';
export {
  clampMateValuesAgainstCollision,
  type ClampMateValuesResult,
  type MateCollisionClampEntry,
} from './kinematics/rigidMeshCollider';
export {
  collectFlexPipeBodyIndices,
  computeDynamicFlexPipeGeometry,
  isBodyFlexPipe,
  type FlexPipeDynamicDiagnostic,
  type FlexPipeDynamicsResult,
} from './kinematics/flexPipeDynamics';
