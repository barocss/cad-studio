import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import {
  checkDesignDomainI18nParity,
  designDomainT,
  formatDesignDomainError,
} from '../src/i18n/designDomainErrorsI18n';
import { cageDoneReadiness } from '../src/subd/cageCommitReadiness';

const STUDIO_SRC = resolve(import.meta.dirname ?? process.cwd(), '../src');

test('#1046: design domain i18n dictionary maintains 1:1 EN/KO parity', () => {
  const parity = checkDesignDomainI18nParity();
  assert.equal(parity.ok, true);
  assert.deepEqual(parity.missingInKo, []);
  assert.deepEqual(parity.extraInKo, []);
  assert.deepEqual(parity.emptyValues, []);

  assert.equal(designDomainT('ko', 'cage.readiness.notEditing'), '적용하기 전에 케이지 편집을 시작하세요.');
  assert.equal(designDomainT('ko', 'meshCircle.sameBaseBody'), '현재 기준 바디와 동일한 바디에서 정점 3개를 선택하세요.');
});

test('#1046: formatDesignDomainError hides raw exceptions, stack traces, and internal IDs', () => {
  const koMsg = formatDesignDomainError(
    'ko',
    'mesh.error.repairFailed',
    new Error('BarocssError: [MESH_BAD] n3.leg0.a failed'),
  );
  assert.equal(koMsg, '메쉬 복구 또는 단순화를 완료할 수 없습니다.');
  assert.doesNotMatch(koMsg, /BarocssError|MESH_BAD|n3\.leg0\.a/);

  const enRawLeak = formatDesignDomainError(
    'en',
    'subd.error.insetFailed',
    new TypeError('Cannot read properties of undefined (reading b4.face)'),
  );
  assert.equal(enRawLeak, 'Could not preview cage inset with the entered distance.');

  const enClean = formatDesignDomainError(
    'en',
    'subd.error.insetFailed',
    new Error('SubD: Distance must be positive.'),
  );
  assert.equal(enClean, 'Distance must be positive.');
});

test('#1046: cageDoneReadiness supports EN default and KO localized reasons', () => {
  const doc = { revision: 1 };
  assert.equal(
    cageDoneReadiness(null, doc, false, null).reason,
    'Start editing a cage before applying.',
  );
  assert.equal(
    cageDoneReadiness(null, doc, false, null, 'ko').reason,
    '적용하기 전에 케이지 편집을 시작하세요.',
  );
  assert.equal(
    cageDoneReadiness({ id: 1 }, doc, true, null, 'ko').reason,
    '적용하기 전에 기즈모 이동을 완료하세요.',
  );
});

test('#1046: SubD draft helpers and mesh circle measurement wire localized errors without raw leaks', () => {
  const insetSrc = readFileSync(resolve(STUDIO_SRC, 'subd/cageInsetDraft.ts'), 'utf8');
  assert.match(insetSrc, /formatDesignDomainError\(/);
  assert.doesNotMatch(insetSrc, /String\(error\)/);

  const loopSrc = readFileSync(resolve(STUDIO_SRC, 'subd/cageLoopDraft.ts'), 'utf8');
  assert.match(loopSrc, /formatDesignDomainError\(/);
  assert.match(loopSrc, /designDomainT\(locale,\s*'cage\.loop\.invalidRatio'\)/);

  const circleSrc = readFileSync(resolve(STUDIO_SRC, 'app/useMeshCircleMeasurement.ts'), 'utf8');
  assert.match(circleSrc, /useStudioLocale\(/);
  assert.match(circleSrc, /designDomainT\(locale,\s*'meshCircle\.sameBaseBody'\)/);
});
