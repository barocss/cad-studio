export interface Point3D {
  x: number;
  y: number;
  z: number;
}

export interface ConnectorRef {
  partId: string;
  connectorId: string;
  position: Point3D;
  kind?: string;
}

export interface GridSnapConfig {
  enabled: boolean;
  gridSpacingMm: number;
  angleStepDeg: number;
  connectorSnapRadiusMm: number;
  continuousPlacement: boolean;
}

export interface ConnectorSnapCandidate {
  sourceConnector: ConnectorRef;
  targetConnector: ConnectorRef;
  distanceMm: number;
  offset: Point3D;
}

export interface PlacementMateRecord {
  id: string;
  sourcePartId: string;
  sourceConnectorId: string;
  targetPartId: string;
  targetConnectorId: string;
  snappedPosition: Point3D;
  rotationDeg: Point3D;
  persistent: true;
}

export const DEFAULT_GRID_SNAP_CONFIG: GridSnapConfig = {
  enabled: true,
  gridSpacingMm: 10,
  angleStepDeg: 90,
  connectorSnapRadiusMm: 12,
  continuousPlacement: true,
};

function snapValue(value: number, step: number): number {
  if (!Number.isFinite(step) || step <= 0) {
    return value;
  }
  const snapped = Math.round(value / step) * step;
  return Object.is(snapped, -0) ? 0 : snapped;
}

export function snapPointToGrid(point: Point3D, config: GridSnapConfig): Point3D {
  if (!config.enabled || config.gridSpacingMm <= 0) {
    return { ...point };
  }
  return {
    x: snapValue(point.x, config.gridSpacingMm),
    y: snapValue(point.y, config.gridSpacingMm),
    z: snapValue(point.z, config.gridSpacingMm),
  };
}

export function snapRotationToGrid(rotationDeg: Point3D, config: GridSnapConfig): Point3D {
  if (!config.enabled || config.angleStepDeg <= 0) {
    return { ...rotationDeg };
  }
  return {
    x: snapValue(rotationDeg.x, config.angleStepDeg),
    y: snapValue(rotationDeg.y, config.angleStepDeg),
    z: snapValue(rotationDeg.z, config.angleStepDeg),
  };
}

function distance3D(a: Point3D, b: Point3D): number {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  const dz = a.z - b.z;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}

export function findNearestConnectorCandidate(
  sourceConnectors: ConnectorRef[],
  targetConnectors: ConnectorRef[],
  config: GridSnapConfig,
): ConnectorSnapCandidate | null {
  if (!config.enabled || config.connectorSnapRadiusMm <= 0) {
    return null;
  }
  let best: ConnectorSnapCandidate | null = null;
  for (const source of sourceConnectors) {
    for (const target of targetConnectors) {
      if (source.partId === target.partId) {
        continue;
      }
      if (source.kind && target.kind && source.kind !== target.kind) {
        continue;
      }
      const dist = distance3D(source.position, target.position);
      if (dist <= config.connectorSnapRadiusMm && (!best || dist < best.distanceMm)) {
        best = {
          sourceConnector: source,
          targetConnector: target,
          distanceMm: dist,
          offset: {
            x: target.position.x - source.position.x,
            y: target.position.y - source.position.y,
            z: target.position.z - source.position.z,
          },
        };
      }
    }
  }
  return best;
}

export function commitGridConnectorPlacement(options: {
  partId: string;
  rawPosition: Point3D;
  rawRotationDeg: Point3D;
  config: GridSnapConfig;
  sourceConnectors: ConnectorRef[];
  targetConnectors: ConnectorRef[];
  mateId: string;
}): {
  position: Point3D;
  rotationDeg: Point3D;
  mate: PlacementMateRecord | null;
  keepActive: boolean;
} {
  const rotationDeg = snapRotationToGrid(options.rawRotationDeg, options.config);
  const candidate = findNearestConnectorCandidate(
    options.sourceConnectors,
    options.targetConnectors,
    options.config,
  );
  if (candidate) {
    const snappedPosition: Point3D = {
      x: options.rawPosition.x + candidate.offset.x,
      y: options.rawPosition.y + candidate.offset.y,
      z: options.rawPosition.z + candidate.offset.z,
    };
    return {
      position: snappedPosition,
      rotationDeg,
      mate: {
        id: options.mateId,
        sourcePartId: candidate.sourceConnector.partId,
        sourceConnectorId: candidate.sourceConnector.connectorId,
        targetPartId: candidate.targetConnector.partId,
        targetConnectorId: candidate.targetConnector.connectorId,
        snappedPosition,
        rotationDeg,
        persistent: true,
      },
      keepActive: options.config.continuousPlacement,
    };
  }
  return {
    position: snapPointToGrid(options.rawPosition, options.config),
    rotationDeg,
    mate: null,
    keepActive: options.config.continuousPlacement,
  };
}
