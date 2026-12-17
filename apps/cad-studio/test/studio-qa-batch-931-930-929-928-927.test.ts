import test from 'node:test';
import assert from 'node:assert/strict';

import {
  formatWorkspaceCatchError,
  sanitizeProgramName,
} from '../src/i18n/workspaceErrorFormatter.ts';
import { getDrawingWorkspaceCopy } from '../src/i18n/drawingWorkspaceI18n.ts';
import { getErrorBoundaryAndRenderCompareCopy } from '../src/i18n/errorBoundaryAndRenderCompareI18n.ts';
import { getSimulateFeaCopy } from '../src/i18n/simulateFeaI18n.ts';
import { getManufactureCamMcpCopy } from '../src/i18n/manufactureCamMcpI18n.ts';

test('workspaceErrorFormatter hides raw exceptions and sentinel codes like CAM_ERR', () => {
  assert.equal(
    formatWorkspaceCatchError('manufacture', new Error('TypeError: undefined is not a function'), 'ko'),
    'CAM 계산을 완료할 수 없습니다. 툴패스 파라미터를 확인한 뒤 다시 시도하세요.',
  );
  assert.equal(
    formatWorkspaceCatchError('manufacture', 'CAM_ERR', 'ko'),
    'CAM 툴패스 생성에 실패했습니다.',
  );
  assert.equal(sanitizeProgramName('CAM_ERR', 'ko'), '이름 없는 프로그램');
  assert.equal(sanitizeProgramName('Bracket_Op1', 'en'), 'Bracket_Op1');
});

test('drawingWorkspaceI18n provides complete EN/KO parity for Draw workspace labels', () => {
  assert.equal(getDrawingWorkspaceCopy('ko').fullSheet, '전체 시트');
  assert.equal(getDrawingWorkspaceCopy('en').breakViewTitle, 'Break View (ISO 128-24)');
});

test('errorBoundaryAndRenderCompareI18n localizes recovery screens and compare overlay', () => {
  assert.equal(getErrorBoundaryAndRenderCompareCopy('ko').retryWorkspace, '작업 공간 재시도');
  assert.equal(getErrorBoundaryAndRenderCompareCopy('en').compareSliderAria, 'Render compare wipe slider');
});

test('simulateFeaI18n localizes FEA panels while preserving standard units', () => {
  assert.equal(getSimulateFeaCopy('ko').fatigue, '피로');
  assert.equal(getSimulateFeaCopy('ko').enduranceLimitLabel, 'Se (MPa)');
});

test('manufactureCamMcpI18n localizes CAM, nesting, and MCP dialog labels', () => {
  assert.equal(getManufactureCamMcpCopy('ko').peckDrill, '펙 드릴');
  assert.equal(getManufactureCamMcpCopy('ko').connectMcpTitle, '외부 AI 에이전트 연결 (MCP)');
});
