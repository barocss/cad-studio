import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import {
  buildMcpHealthPayload,
  buildRemoteMcpClientGuide,
  createRemoteMcpConfig,
  evaluateMcpRequestAuth,
} from '../src/utils/remoteMcpDeploymentConfig.ts';
import {
  getMeasurePromoteCopy,
  promoteMeasurementToParameter,
  refreshPromotedVariableFromReading,
  sanitizeParameterName,
  syncPromotedVariablesFreshness,
} from '../src/utils/measuredVariablePromoteBridge.ts';

describe('remoteMcpDeploymentConfig', () => {
  it('enforces OAuth by default in public mode and rejects unauthenticated or under-scoped calls', () => {
    const publicConfig = createRemoteMcpConfig({
      mode: 'public',
      endpointUrl: 'https://mcp.barocss.com/',
    });
    assert.equal(publicConfig.requireOAuth, true);
    assert.equal(publicConfig.endpointUrl, 'https://mcp.barocss.com');

    const unauth = evaluateMcpRequestAuth(publicConfig, 'cad:read', null);
    assert.equal(unauth.allowed, false);
    assert.equal(unauth.statusCode, 401);

    const forbidden = evaluateMcpRequestAuth(publicConfig, 'cad:write', ['cad:read']);
    assert.equal(forbidden.allowed, false);
    assert.equal(forbidden.statusCode, 403);

    const ok = evaluateMcpRequestAuth(publicConfig, 'cad:write', ['cad:read', 'cad:write']);
    assert.equal(ok.allowed, true);
    assert.equal(ok.statusCode, 200);
  });

  it('builds health payload and localized remote client connection snippet', () => {
    const config = createRemoteMcpConfig({
      mode: 'public',
      endpointUrl: 'https://mcp.barocss.com',
    });
    const health = buildMcpHealthPayload(config, '1.2.3');
    assert.equal(health.ok, true);
    assert.equal(health.oauthRequired, true);
    assert.equal(health.endpoint, 'https://mcp.barocss.com/mcp');

    const guideKo = buildRemoteMcpClientGuide(config, 'ko');
    assert.equal(guideKo.mcpUrl, 'https://mcp.barocss.com/mcp');
    assert.match(guideKo.title, /OAuth 2\.1/);
    assert.match(guideKo.snippetJson, /streamable-http/);
  });
});

describe('measuredVariablePromoteBridge', () => {
  it('promotes measurements into formula-ready parameters and tracks stale/fresh transitions', () => {
    assert.equal(sanitizeParameterName('Hole Pitch 1'), 'Hole_Pitch_1');
    assert.equal(sanitizeParameterName('12mm gap'), 'm_12mm_gap');

    const promoted = promoteMeasurementToParameter({
      id: 'dist-1',
      name: 'Wall Gap',
      value: 12.5,
      unit: 'mm',
      geometryVersion: 4,
    });
    assert.equal(promoted.name, 'Wall_Gap');
    assert.equal(promoted.formulaRef, 'Wall_Gap');
    assert.equal(promoted.freshness, 'fresh');

    const [afterModelChange] = syncPromotedVariablesFreshness([promoted], 5);
    assert.equal(afterModelChange.freshness, 'stale');

    const refreshed = refreshPromotedVariableFromReading(afterModelChange, {
      id: 'dist-1',
      name: 'Wall Gap',
      value: 14.0,
      unit: 'mm',
      geometryVersion: 5,
    });
    assert.equal(refreshed.value, 14.0);
    assert.equal(refreshed.freshness, 'fresh');

    const copyKo = getMeasurePromoteCopy('ko');
    assert.equal(copyKo.promoteLabel, '파라미터로 승격');
    assert.equal(copyKo.badgeLabels.stale, '낡음');
  });
});
