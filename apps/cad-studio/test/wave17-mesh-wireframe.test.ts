import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server.edge';
import { emptyDoc, type StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { StudioLocaleProvider } from '../src/i18n/StudioLocaleContext';
import {
  extractMeshWireframeLines,
  isFacetedDisplayBody,
} from '../src/viewport/meshWireframeGeometry';
import { MeshToBrepConversionCard } from '../src/ui/MeshToBrepConversionCard';

/**
 * Builds a 10x10x10 box with flat-shaded split vertices (4 verts per quad = 24 verts for 6 faces)
 * so vertex welding is explicitly exercised.
 */
function buildFlatShadedBoxMesh(options: { readonly omitTopFace?: boolean } = {}): {
  readonly positions: Float32Array;
  readonly indices: Uint32Array;
} {
  const quads: readonly [
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
    readonly [number, number, number],
  ][] = [
    // Bottom (z = 0)
    [[0, 0, 0], [0, 10, 0], [10, 10, 0], [10, 0, 0]],
    // Front (y = 0)
    [[0, 0, 0], [10, 0, 0], [10, 0, 10], [0, 0, 10]],
    // Back (y = 10)
    [[10, 10, 0], [0, 10, 0], [0, 10, 10], [10, 10, 10]],
    // Left (x = 0)
    [[0, 10, 0], [0, 0, 0], [0, 0, 10], [0, 10, 10]],
    // Right (x = 10)
    [[10, 0, 0], [10, 10, 0], [10, 10, 10], [10, 0, 10]],
    ...(options.omitTopFace
      ? []
      : [([[0, 0, 10], [10, 0, 10], [10, 10, 10], [0, 10, 10]] as const)]),
  ];

  const pos: number[] = [];
  const idx: number[] = [];
  for (let q = 0; q < quads.length; q++) {
    const base = q * 4;
    for (const v of quads[q]) pos.push(v[0], v[1], v[2]);
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return {
    positions: new Float32Array(pos),
    indices: new Uint32Array(idx),
  };
}

function makeMockMeshBody(mesh: { readonly positions: Float32Array; readonly indices: Uint32Array }): BodyResult {
  const vertexCount = mesh.positions.length / 3;
  return {
    key: 'mesh_body_0',
    ref: { node: 0, output: 'body' },
    family: 'faceted',
    volume: 1000,
    centroid: [5, 5, 5],
    pieces: 1,
    mesh: {
      positions: mesh.positions,
      normals: new Float32Array(mesh.positions.length),
      indices: mesh.indices,
      faceOfVertex: new Float32Array(vertexCount),
      edgeLines: new Float32Array(0),
      edgeOfSegment: new Float32Array(0),
      faces: [],
      edges: [],
      bounds: { min: [0, 0, 0], max: [10, 10, 10] },
    },
  } as unknown as BodyResult;
}

test('extractMeshWireframeLines: closed 12-triangle flat-shaded box yields 8 unique vertices, 18 unique edges, and 0 open boundaries', () => {
  const box = buildFlatShadedBoxMesh();
  const data = extractMeshWireframeLines(box.positions, box.indices);

  assert.equal(data.triangleCount, 12);
  assert.equal(data.uniqueVertexCount, 8);
  assert.equal(data.openBoundaryEdgeCount, 0);
  assert.equal(data.openBoundaryEdges.length, 0);
  // 12 outer box edges + 6 face diagonals = 18 unique undirected edges
  assert.equal(data.triangleEdges.length, 18 * 6);
  assert.equal(data.truncated, false);
});

test('extractMeshWireframeLines: open 10-triangle box (missing top face) detects exactly 4 open boundary rim edges', () => {
  const openBox = buildFlatShadedBoxMesh({ omitTopFace: true });
  const data = extractMeshWireframeLines(openBox.positions, openBox.indices);

  assert.equal(data.triangleCount, 10);
  assert.equal(data.uniqueVertexCount, 8);
  assert.equal(data.openBoundaryEdgeCount, 4);
  assert.equal(data.openBoundaryEdges.length, 4 * 6);
  // 12 outer edges + 5 face diagonals = 17 unique undirected edges
  assert.equal(data.triangleEdges.length, 17 * 6);
  assert.equal(data.truncated, false);

  // Every open boundary segment should lie on the z = 10 top rim
  for (let i = 0; i < data.openBoundaryEdges.length; i += 6) {
    assert.equal(data.openBoundaryEdges[i + 2], 10);
    assert.equal(data.openBoundaryEdges[i + 5], 10);
  }
});

test('extractMeshWireframeLines: enforces maxTriangles cap and reports truncated=true', () => {
  const box = buildFlatShadedBoxMesh();
  const data = extractMeshWireframeLines(box.positions, box.indices, 4);

  assert.equal(data.triangleCount, 4);
  assert.equal(data.truncated, true);
});

test('isFacetedDisplayBody identifies mesh bodies deterministically without false positives on B-Rep solids', () => {
  const meshKeys = new Set(['mesh_1']);
  assert.equal(isFacetedDisplayBody({ family: 'faceted', key: 'any' }), true);
  assert.equal(isFacetedDisplayBody({ isMesh: true, key: 'any' }), true);
  assert.equal(isFacetedDisplayBody({ areaBasis: 'display mesh', key: 'any' }), true);
  assert.equal(isFacetedDisplayBody({ family: 'solid', key: 'mesh_1' }, meshKeys), true);
  assert.equal(isFacetedDisplayBody({ family: 'solid', key: 'brep_0' }, meshKeys), false);
  assert.equal(isFacetedDisplayBody(null), false);
});

test('MeshToBrepConversionCard SSR renders mesh stats, open boundary badge, wireframe toggle, and quick actions in ko and en', () => {
  const openBox = buildFlatShadedBoxMesh({ omitTopFace: true });
  const doc: StudioDoc = emptyDoc();
  const body = makeMockMeshBody(openBox);
  const noop = () => {};

  const renderForLocale = (locale: 'ko' | 'en') =>
    renderToStaticMarkup(
      createElement(
        StudioLocaleProvider,
        { initialLocale: locale },
        createElement(MeshToBrepConversionCard, {
          doc,
          body,
          commit: () => true,
          setSelection: noop,
          showMeshWireframe: true,
          onToggleMeshWireframe: noop,
          onRunMeshCommand: noop,
        }),
      ),
    );

  const koHtml = renderForLocale('ko');
  assert.match(koHtml, /data-mesh-wireframe-stats="true"/);
  assert.match(koHtml, /삼각형 10개 · 정점 8개/);
  assert.match(koHtml, /data-mesh-open-boundary-badge="true"/);
  assert.match(koHtml, /열린 경계 4개/);
  assert.match(koHtml, /data-mesh-wireframe-toggle="true"/);
  assert.match(koHtml, /aria-pressed="true"/);
  assert.match(koHtml, /삼각형 와이어프레임/);
  assert.match(koHtml, /data-mesh-quick-actions="true"/);
  assert.match(koHtml, /data-mesh-quick-action="mesh-repair"/);
  assert.match(koHtml, /data-mesh-quick-action="decimate"/);
  assert.match(koHtml, /data-mesh-quick-action="fit-mesh-section"/);
  assert.match(koHtml, /data-mesh-quick-action="hollow"/);

  const enHtml = renderForLocale('en');
  assert.match(enHtml, /10 triangles · 8 vertices/);
  assert.match(enHtml, /4 open edges/);
  assert.match(enHtml, /Triangle wireframe/);
  assert.match(enHtml, /Repair Mesh/);
  assert.match(enHtml, /Simplify/);
  assert.match(enHtml, /Fit Section/);
  assert.match(enHtml, /Hollow/);
});

test('mesh-overlay.json has 100% EN/KO key parity and stays under 40 KB', () => {
  const enPath = path.resolve('src/i18n/locales/en/mesh-overlay.json');
  const koPath = path.resolve('src/i18n/locales/ko/mesh-overlay.json');

  const enStat = fs.statSync(enPath);
  const koStat = fs.statSync(koPath);
  assert.ok(enStat.size < 40_000, `en/mesh-overlay.json too large: ${enStat.size} bytes`);
  assert.ok(koStat.size < 40_000, `ko/mesh-overlay.json too large: ${koStat.size} bytes`);

  const enJson = JSON.parse(fs.readFileSync(enPath, 'utf8')) as Record<string, string>;
  const koJson = JSON.parse(fs.readFileSync(koPath, 'utf8')) as Record<string, string>;

  const enKeys = Object.keys(enJson).sort();
  const koKeys = Object.keys(koJson).sort();
  assert.deepEqual(koKeys, enKeys, 'EN and KO mesh-overlay.json keys must match 100%');
});
