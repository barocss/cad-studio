import type { BodyResult } from '@barocss/cad-model/engine';

/**
 * Builds an in-place 3D unfolded flat-plate preview `BodyResult` from a sheet-metal body's
 * evaluated `flat` pattern (`outer` contour / `box` extents + `thickness`, #1441).
 *
 * Keeps the original `key`, `ref`, `flat`, `thickness`, and `volume` intact so selection,
 * bounding-box fit, and inspector readouts remain consistent while toggled between
 * 3D Unfolded and Refolded states.
 */
export function buildUnfoldedSheet3DBody(body: BodyResult): BodyResult | null {
  const flat = body.flat;
  if (!flat) return null;
  const minX = flat.box.min[0];
  const minY = flat.box.min[1];
  const maxX = flat.box.max[0];
  const maxY = flat.box.max[1];
  const w = maxX - minX;
  const h = maxY - minY;
  if (!(Number.isFinite(w) && Number.isFinite(h) && w > 1e-6 && h > 1e-6)) return null;
  const t = Number.isFinite(flat.thickness) && flat.thickness > 1e-6 ? flat.thickness : 1.5;

  // Align the unfolded blank's XY center with the original body's XY center at z = body.mesh.bounds.min[2].
  const origBounds = body.mesh.bounds;
  const origCx = origBounds ? (origBounds.min[0] + origBounds.max[0]) * 0.5 : 0;
  const origCy = origBounds ? (origBounds.min[1] + origBounds.max[1]) * 0.5 : 0;
  const z0 = origBounds && Number.isFinite(origBounds.min[2]) ? origBounds.min[2] : 0;
  const z1 = z0 + t;
  const x0 = origCx - w * 0.5;
  const x1 = origCx + w * 0.5;
  const y0 = origCy - h * 0.5;
  const y1 = origCy + h * 0.5;

  // 6 faces of the unfolded 3D flat plate (24 vertices, 12 triangles) with outward unit normals.
  const positions = new Float32Array([
    // Top (+Z) — face 0
    x0, y0, z1,  x1, y0, z1,  x1, y1, z1,  x0, y1, z1,
    // Bottom (-Z) — face 1
    x0, y1, z0,  x1, y1, z0,  x1, y0, z0,  x0, y0, z0,
    // Front (-Y) — face 2
    x0, y0, z0,  x1, y0, z0,  x1, y0, z1,  x0, y0, z1,
    // Back (+Y) — face 3
    x1, y1, z0,  x0, y1, z0,  x0, y1, z1,  x1, y1, z1,
    // Left (-X) — face 4
    x0, y1, z0,  x0, y0, z0,  x0, y0, z1,  x0, y1, z1,
    // Right (+X) — face 5
    x1, y0, z0,  x1, y1, z0,  x1, y1, z1,  x1, y0, z1,
  ]);

  const normals = new Float32Array([
    0, 0, 1,   0, 0, 1,   0, 0, 1,   0, 0, 1,
    0, 0, -1,  0, 0, -1,  0, 0, -1,  0, 0, -1,
    0, -1, 0,  0, -1, 0,  0, -1, 0,  0, -1, 0,
    0, 1, 0,   0, 1, 0,   0, 1, 0,   0, 1, 0,
    -1, 0, 0,  -1, 0, 0,  -1, 0, 0,  -1, 0, 0,
    1, 0, 0,   1, 0, 0,   1, 0, 0,   1, 0, 0,
  ]);

  const indices = new Uint32Array([
    0, 1, 2,   0, 2, 3,
    4, 5, 6,   4, 6, 7,
    8, 9, 10,  8, 10, 11,
    12, 13, 14, 12, 14, 15,
    16, 17, 18, 16, 18, 19,
    20, 21, 22, 20, 22, 23,
  ]);

  const faceOfVertex = new Float32Array([
    0, 0, 0, 0,
    1, 1, 1, 1,
    2, 2, 2, 2,
    3, 3, 3, 3,
    4, 4, 4, 4,
    5, 5, 5, 5,
  ]);

  // 12 outer edges + bend lines on the top face so bend locations remain clearly visible in 3D.
  const edgeSegs: number[] = [
    x0, y0, z1, x1, y0, z1,
    x1, y0, z1, x1, y1, z1,
    x1, y1, z1, x0, y1, z1,
    x0, y1, z1, x0, y0, z1,
    x0, y0, z0, x1, y0, z0,
    x1, y0, z0, x1, y1, z0,
    x1, y1, z0, x0, y1, z0,
    x0, y1, z0, x0, y0, z0,
    x0, y0, z0, x0, y0, z1,
    x1, y0, z0, x1, y0, z1,
    x1, y1, z0, x1, y1, z1,
    x0, y1, z0, x0, y1, z1,
  ];
  const bendList = Array.isArray(flat.bends) ? flat.bends : [];
  for (const bend of bendList) {
    if (!bend?.a || !bend?.b) continue;
    const bx0 = x0 + (bend.a[0] - minX);
    const by0 = y0 + (bend.a[1] - minY);
    const bx1 = x0 + (bend.b[0] - minX);
    const by1 = y0 + (bend.b[1] - minY);
    if ([bx0, by0, bx1, by1].every(Number.isFinite)) {
      edgeSegs.push(bx0, by0, z1 + 0.02, bx1, by1, z1 + 0.02);
    }
  }
  const edgeCount = edgeSegs.length / 6;
  const edgeOfVertex = new Float32Array(edgeCount * 2);
  const edges = [];
  for (let ei = 0; ei < edgeCount; ei++) {
    edgeOfVertex[ei * 2] = ei;
    edgeOfVertex[ei * 2 + 1] = ei;
    const o = ei * 6;
    edges.push({
      id: `unfold.e${ei}`,
      name: `unfold.e${ei}`,
      kind: 'straight' as const,
      length: Math.hypot(edgeSegs[o + 3] - edgeSegs[o], edgeSegs[o + 4] - edgeSegs[o + 1], edgeSegs[o + 5] - edgeSegs[o + 2]),
      faces: ei < 12 ? [0, 2] : [0],
      boundary: false,
    });
  }

  const areaTop = w * h;
  const faces = [
    { name: 'unfold.top', kind: 'planar' as const, normal: [0, 0, 1] as [number, number, number], area: areaTop, centroid: [origCx, origCy, z1] as [number, number, number] },
    { name: 'unfold.bottom', kind: 'planar' as const, normal: [0, 0, -1] as [number, number, number], area: areaTop, centroid: [origCx, origCy, z0] as [number, number, number] },
    { name: 'unfold.front', kind: 'planar' as const, normal: [0, -1, 0] as [number, number, number], area: w * t, centroid: [origCx, y0, (z0 + z1) * 0.5] as [number, number, number] },
    { name: 'unfold.back', kind: 'planar' as const, normal: [0, 1, 0] as [number, number, number], area: w * t, centroid: [origCx, y1, (z0 + z1) * 0.5] as [number, number, number] },
    { name: 'unfold.left', kind: 'planar' as const, normal: [-1, 0, 0] as [number, number, number], area: h * t, centroid: [x0, origCy, (z0 + z1) * 0.5] as [number, number, number] },
    { name: 'unfold.right', kind: 'planar' as const, normal: [1, 0, 0] as [number, number, number], area: h * t, centroid: [x1, origCy, (z0 + z1) * 0.5] as [number, number, number] },
  ];

  const unfoldedBounds = { min: [x0, y0, z0] as [number, number, number], max: [x1, y1, z1] as [number, number, number] };
  return {
    ...body,
    // Override folded nativeBounds so inspector & fitBounds read the unfolded blank's exact extents (#1603).
    nativeBounds: unfoldedBounds,
    centroid: [origCx, origCy, (z0 + z1) * 0.5] as [number, number, number],
    mesh: {
      ...body.mesh,
      positions,
      normals,
      indices,
      faceOfVertex,
      edgeLines: new Float32Array(edgeSegs),
      edgeOfSegment: edgeOfVertex,
      // Clear folded detail overrides (cylinderDetail / smoothDetail / loftDetail / bandDetail / arcSweepDetail)
      // so Viewport renders the unfolded flat plate instead of re-substituting the bent mesh (#1603, #1550).
      smoothDetail: undefined,
      loftDetail: undefined,
      cylinderDetail: undefined,
      bandDetail: undefined,
      arcSweepDetail: undefined,
      arcSweepExteriorDetail: undefined,
      bounds: unfoldedBounds,
      faces: faces as unknown as BodyResult['mesh']['faces'],
      edges: edges as unknown as BodyResult['mesh']['edges'],
    },
  };
}

/**
 * Substitutes 3D unfolded sheet bodies for any body keys currently toggled into 3D Unfold mode (#1441).
 * Returns the original array reference when `unfoldedKeys` is empty.
 */
export function applyUnfoldedSheet3DOverride(
  bodies: BodyResult[],
  unfoldedKeys: ReadonlySet<string>,
): BodyResult[] {
  if (unfoldedKeys.size === 0) return bodies;
  let changed = false;
  const next = bodies.map(b => {
    if (!unfoldedKeys.has(b.key)) return b;
    const unfolded = buildUnfoldedSheet3DBody(b);
    if (!unfolded) return b;
    changed = true;
    return unfolded;
  });
  return changed ? next : bodies;
}
