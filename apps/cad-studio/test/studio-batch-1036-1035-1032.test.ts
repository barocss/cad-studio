import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  formatSketchReason,
  sanitizeSweepBridgeError,
} from '../src/i18n/sketchReasonsI18n.ts';
import { formatSolidReason } from '../src/i18n/solidReasonsI18n.ts';
import {
  buildSelfHostBackupPaths,
  validateSelfHostConfig,
} from '../src/utils/selfHostPackageContract.ts';

describe('sketchReasonsI18n', () => {
  it('localizes sketch validation reasons and wraps raw sweep errors', () => {
    assert.match(formatSketchReason('offset_collapsed_contour', 'ko'), /오프셋 거리/);
    assert.match(formatSketchReason('weld_vertex_self', 'en'), /Cannot weld/);
    assert.equal(
      sanitizeSweepBridgeError(new Error('Rectangle sketch has zero area'), 'ko'),
      '면적이 0인 사각형 스케치는 스윕 경로로 사용할 수 없습니다.',
    );
    assert.match(sanitizeSweepBridgeError(new Error('internal stack trace'), 'ko'), /스윕 작업을 완료/);
  });
});

describe('solidReasonsI18n', () => {
  it('localizes all 8 solid helper reasons in EN and KO', () => {
    assert.match(formatSolidReason('shell_face_replacement_unavailable', 'ko'), /쉘 개방면 교체/);
    assert.match(formatSolidReason('fillet_endpoint_loading', 'en'), /Reading original edge/);
    assert.match(formatSolidReason('fillet_family_requires_solid', 'ko'), /솔리드 바디/);
    assert.match(formatSolidReason('shared_hole_layout_source_changed', 'ko'), /공유 레이아웃/);
  });
});

describe('selfHostPackageContract', () => {
  it('validates persistent vault directory, OAuth requirement, and backup paths', () => {
    const valid = validateSelfHostConfig({
      dataDir: '/var/lib/barocss',
      port: 52022,
      requireOAuth: true,
      publicBaseUrl: 'https://cad.internal.example',
      aiTokenMode: 'byot',
    });
    assert.equal(valid.valid, true);
    assert.equal(valid.errors.length, 0);

    const invalid = validateSelfHostConfig({
      dataDir: 'relative/path',
      port: 80,
      requireOAuth: false,
      publicBaseUrl: 'https://cad.internal.example',
      aiTokenMode: 'byot',
    });
    assert.equal(invalid.valid, false);
    assert.equal(invalid.errors.length, 3);

    const backup = buildSelfHostBackupPaths('/var/lib/barocss/');
    assert.equal(backup.vaultDir, '/var/lib/barocss/vault');
    assert.equal(backup.dbPath, '/var/lib/barocss/plm.sqlite');
  });
});
