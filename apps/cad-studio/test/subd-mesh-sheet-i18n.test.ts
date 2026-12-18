import test from 'node:test';
import assert from 'node:assert/strict';
import { formatSubdMeshSheetError, subdMeshSheetT } from '../src/i18n/subdMeshSheetI18n';
import { cageDoneReadiness } from '../src/subd/cageCommitReadiness';
import { previewCageLoop, previewCageSlide } from '../src/subd/cageLoopDraft';
import { appendMeshCircle, emptyMeshCircle } from '../src/app/useMeshCircleMeasurement';
import { startSession } from '@barocss/cad-model/subd/cageEdit';

test('subdMeshSheetT provides distinct EN and KO messages', () => {
  assert.equal(subdMeshSheetT('cage.notEditing', 'en'), 'Start editing a cage before applying.');
  assert.equal(subdMeshSheetT('cage.notEditing', 'ko'), '적용하기 전에 먼저 케이지 편집을 시작하세요.');
  assert.equal(subdMeshSheetT('mesh.circleSameBody', 'ko'), '현재 동일한 기본 바디 위의 꼭짓점 세 개를 선택하세요.');
});

test('formatSubdMeshSheetError sanitizes raw stack traces and localizes known errors', () => {
  const stackError = new Error('SubD: internal crash\n    at explode (/app/core.ts:10:2)');
  assert.equal(formatSubdMeshSheetError(stackError, 'cage', 'en'), subdMeshSheetT('cage.errorFallback', 'en'));
  assert.equal(formatSubdMeshSheetError(stackError, 'cage', 'ko'), subdMeshSheetT('cage.errorFallback', 'ko'));
  assert.equal(formatSubdMeshSheetError(new Error('SubD: pick an edge first'), 'cage', 'ko'), subdMeshSheetT('cage.pickEdge', 'ko'));
  assert.equal(formatSubdMeshSheetError(new Error('internal failure'), 'sheet', 'ko'), subdMeshSheetT('sheet.errorFallback', 'ko'));
  assert.equal(formatSubdMeshSheetError(new Error('internal failure'), 'surface', 'ko'), subdMeshSheetT('surface.errorFallback', 'ko'));
});

test('wired cageCommitReadiness and cageLoopDraft honor locale parameter', () => {
  const doc = { revision: 1 };
  const koNotEditing = cageDoneReadiness(null, doc, false, null, 'ko');
  assert.equal(koNotEditing.ok, false);
  assert.equal(koNotEditing.reason, subdMeshSheetT('cage.notEditing', 'ko'));

  const cage = { positions: [0, 0, 0, 10, 0, 0, 10, 4, 0, 0, 4, 0], faces: [[0, 1, 2, 3]] };
  const session = startSession(0, cage);
  assert.equal(previewCageLoop(session, '0', 'ko').error, subdMeshSheetT('cage.loopRatioRange', 'ko'));
  assert.equal(previewCageSlide(session, '1', 'ko').error, subdMeshSheetT('cage.slideRatioRange', 'ko'));
});

test('wired appendMeshCircle localizes precondition errors', () => {
  const sharedDoc = { rev: 1 } as never;
  const sharedMesh = {} as never;
  const p = (id: number, body: number, x: number) => ({
    doc: sharedDoc,
    mesh: sharedMesh,
    body,
    id,
    at: [x, 0, 0] as [number, number, number],
  });
  const s1 = appendMeshCircle(emptyMeshCircle(), p(1, 0, 0), 'ko');
  const sDiffBody = appendMeshCircle(s1, p(2, 1, 1), 'ko');
  assert.equal(sDiffBody.reason, subdMeshSheetT('mesh.circleSameBody', 'ko'));
  const sSameVertex = appendMeshCircle(s1, p(1, 0, 0), 'ko');
  assert.equal(sSameVertex.reason, subdMeshSheetT('mesh.circleDifferentVertex', 'ko'));
});
