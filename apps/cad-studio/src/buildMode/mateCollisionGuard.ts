export {
  axisToIndex,
  bodyMatchesPartName,
  findBridgedElasticSpringBodies,
  makeAxialScaleAroundAnchorMat4,
  type BridgedElasticSpringSpec,
} from './kinematics/elasticSpringCoupling';
export {
  findCoupledGearFollowers,
  findCoupledLinearFollowers,
  type CoupledGearFollowerSpec,
  type CoupledLinearFollowerSpec,
} from './kinematics/coupledMateKinematics';
export {
  clampMateValuesAgainstCollision,
  type ClampMateValuesResult,
  type MateCollisionClampEntry,
} from './kinematics/rigidMeshCollider';
