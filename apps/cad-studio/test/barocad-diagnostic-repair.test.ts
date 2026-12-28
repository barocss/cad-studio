import { BAROCAD_SYSTEM_PROMPT } from '@barocss/barocad';
import { tokenizeBarocadLine } from '../src/buildMode/barocadSyntaxTokenizer';
import assert from 'node:assert/strict';
import test from 'node:test';
import type { BarocadCompileResult, BarocadDiagnostic } from '../src/buildMode/barocadCompiler.ts';
import { verifyCompiledBarocad } from '../src/buildMode/barocadRuntimeWiring.ts';
import {
  formatBarocadDiagnosticLine,
  formatBarocadRepairPrompt,
  runBoundedCompileHealLoop,
} from '../src/buildMode/buildArchitectPrompt.ts';

test('formatBarocadDiagnosticLine formats unknown_parameter with suggestedParameter', () => {
  const diag: BarocadDiagnostic = {
    kind: 'unknown_parameter',
    line: 7,
    message: 'Unknown parameter "radis" on fillet',
    remediation: {
      action: 'replace_parameter',
      parameter: 'radis',
      suggestedParameter: 'r',
      candidates: ['r', 'radius'],
      hint: 'Replace "radis" with "r".',
    },
  };
  const line = formatBarocadDiagnosticLine(diag);
  assert.match(line, /\[unknown_parameter\] \(line 7\): Unknown parameter "radis" on fillet/);
  assert.match(line, /action=replace_parameter/);
  assert.match(line, /parameter=radis/);
  assert.match(line, /suggestedParameter=r/);
  assert.match(line, /candidates=\[r, radius\]/);
  assert.match(line, /Replace "radis" with "r"\./);
});

test('formatBarocadRepairPrompt formats unknown_reference and reduce_50 with suggestedValue', () => {
  const diagnostics: readonly BarocadDiagnostic[] = [
    {
      kind: 'unknown_reference',
      line: 12,
      message: 'Unknown body reference "chasis"',
      remediation: {
        action: 'replace_reference',
        suggestedReference: 'chassis',
        hint: 'Did you mean "chassis"?',
      },
    },
    {
      kind: 'geometry_refused',
      line: 18,
      message: 'Fillet radius r=6 exceeds safe wall limit',
      remediation: {
        action: 'reduce_50',
        parameter: 'r',
        suggestedValue: 3,
        hint: 'Reduce r by 50% to 3.',
      },
    },
  ];
  const prompt = formatBarocadRepairPrompt(
    ['Line 12: Unknown body reference "chasis"', 'Line 18: Fillet radius r=6 exceeds safe wall limit'],
    null,
    'box chassis size=[20,20,10]',
    false,
    { diagnostics },
  );
  assert.match(prompt, /Structured Diagnostics & Remediation Hints:/);
  assert.match(prompt, /\[unknown_reference\] \(line 12\):/);
  assert.match(prompt, /suggestedReference=chassis/);
  assert.match(prompt, /\[geometry_refused\] \(line 18\):/);
  assert.match(prompt, /action=reduce_50/);
  assert.match(prompt, /suggestedValue=3/);
});

test('formatBarocadRepairPrompt includes structured warningDiagnostics when provided', () => {
  const warningDiagnostics: readonly BarocadDiagnostic[] = [
    {
      kind: 'invalid_params',
      line: 4,
      message: 'Deprecated parameter value adjusted',
      remediation: {
        action: 'adjust_value',
        parameter: 'rim_w',
        suggestedValue: 0.8,
        hint: 'Use rim_w <= 0.8.',
      },
    },
  ];
  const prompt = formatBarocadRepairPrompt(
    ['Script evaluated to 0 solid bodies'],
    null,
    null,
    false,
    { warningDiagnostics },
  );
  assert.match(prompt, /Structured Warning Diagnostics:/);
  assert.match(prompt, /\[invalid_params\] \(line 4\):/);
  assert.match(prompt, /action=adjust_value/);
  assert.match(prompt, /suggestedValue=0\.8/);
});

test('formatBarocadRepairPrompt falls back cleanly when diagnostics are absent', () => {
  const prompt = formatBarocadRepairPrompt(['Line 4: bad radius']);
  assert.match(prompt, /- Line 4: bad radius/);
  assert.doesNotMatch(prompt, /Structured Diagnostics & Remediation Hints:/);
  assert.doesNotMatch(prompt, /Structured Warning Diagnostics:/);
});

test('verifyCompiledBarocad preserves compile failure diagnostic and warningDiagnostics', () => {
  const diag: BarocadDiagnostic = {
    kind: 'unknown_parameter',
    message: 'Unknown parameter "widht"',
    remediation: {
      action: 'replace_parameter',
      parameter: 'widht',
      suggestedParameter: 'width',
      hint: 'Use "width".',
    },
  };
  const failure: BarocadCompileResult = {
    ok: false,
    errors: ['Unknown parameter "widht"'],
    kernelErrors: [],
    diagnostic: diag,
  };
  const verifiedFail = verifyCompiledBarocad(failure);
  assert.equal(verifiedFail.ok, false);
  if (!verifiedFail.ok) {
    assert.deepEqual(verifiedFail.diagnostics, [diag]);
  }
});

test('runBoundedCompileHealLoop forwards structured diagnostics into repair prompt', async () => {
  let capturedPrompt = '';
  const diag: BarocadDiagnostic = {
    kind: 'geometry_refused',
    line: 5,
    message: 'Fillet radius too large',
    remediation: {
      action: 'reduce_50',
      parameter: 'r',
      suggestedValue: 1.5,
      hint: 'Try r=1.5.',
    },
  };
  const warningDiag: BarocadDiagnostic = {
    kind: 'unknown_parameter',
    line: 2,
    message: 'Unused param alias',
    remediation: {
      action: 'replace_parameter',
      suggestedParameter: 'len',
      hint: 'Use len.',
    },
  };
  const res = await runBoundedCompileHealLoop({
    initialCode: 'box b size=[10,10,10]\nfillet b r=3',
    initialText: 'Initial draft',
    initialVerified: {
      ok: false,
      errors: ['Line 5: Fillet radius too large'],
      diagnostics: [diag],
      warningDiagnostics: [warningDiag],
    },
    runRepairTurn: async repairPrompt => {
      capturedPrompt = repairPrompt;
      return { ok: true, text: 'Fixed draft\n```barocad\nbox b size=[10,10,10]\n```' };
    },
    applyRepairResponse: () => ({
      code: 'box b size=[10,10,10]',
      verified: { ok: true },
      patchWarnings: [],
    }),
    stripFences: text => text,
  });
  assert.equal(res.verified.ok, true);
  assert.equal(res.attemptsUsed, 1);
  assert.match(capturedPrompt, /Structured Diagnostics & Remediation Hints:/);
  assert.match(capturedPrompt, /action=reduce_50/);
  assert.match(capturedPrompt, /suggestedValue=1\.5/);
  assert.match(capturedPrompt, /Structured Warning Diagnostics:/);
  assert.match(capturedPrompt, /suggestedParameter=len/);
});

test('v0.5.137: kind=info diagnostics are separated as non-blocking notes', () => {
  const infoDiag: BarocadDiagnostic = {
    kind: 'info',
    message: 'Mate anchor auto-resolved from center',
    line: 4,
  };
  const prompt = formatBarocadRepairPrompt(
    ['Line 8: Unknown parameter'],
    null,
    null,
    false,
    {
      diagnostics: [infoDiag],
      warningDiagnostics: [
        { kind: 'info', message: 'Ring fastener sized to M4' },
        { kind: 'invalid_params', message: 'Wall thickness near minimum' },
      ],
    },
  );
  assert.doesNotMatch(prompt, /Structured Diagnostics & Remediation Hints:/);
  const warningSection = prompt.split('Structured Warning Diagnostics:\n')[1]?.split('\n\n')[0] ?? '';
  assert.match(warningSection, /invalid_params/);
  assert.doesNotMatch(warningSection, /Ring fastener sized/);
  assert.match(prompt, /Informational Notes \(non-blocking/);
  assert.match(prompt, /Mate anchor auto-resolved from center/);
  assert.match(prompt, /Ring fastener sized to M4/);
});

test('v0.5.142: coplanar_overlap is classified as non-blocking warning with plane/area metadata', () => {
  const coplanarDiag: BarocadDiagnostic = {
    kind: 'coplanar_overlap',
    severity: 'warning',
    message: 'Same-facing coplanar overlap detected between lid and housing',
    line: 14,
    coplanarOverlap: {
      bodies: ['lid', 'housing'],
      plane: { axis: 'z', offset: 20 },
      areaMm2: 120.5,
    },
  };
  const prompt = formatBarocadRepairPrompt(
    ['Warning: z-fighting detected'],
    null,
    null,
    false,
    { diagnostics: [coplanarDiag] },
  );
  assert.doesNotMatch(prompt, /Structured Diagnostics & Remediation Hints:/);
  const warningSection = prompt.split('Structured Warning Diagnostics:\n')[1]?.split('\n\n')[0] ?? '';
  assert.match(warningSection, /\[coplanar_overlap\/warning\] \(line 14\):/);
  assert.match(warningSection, /coplanarOverlap\(bodies=\[lid, housing\], plane=z@20mm, area=120\.5mm\^2\)/);
});

test('v0.5.142: BAROCAD_SYSTEM_PROMPT includes scale_ticks and tokenizer recognizes it', () => {
  assert.match(BAROCAD_SYSTEM_PROMPT, /scale_ticks/);
  assert.match(BAROCAD_SYSTEM_PROMPT, /mode=decal\|engrave/);
  const tokens = tokenizeBarocadLine('  scale_ticks dial count=24 major_every=6 mode=engrave axis=z');
  const cmdToken = tokens.find(t => t.text === 'scale_ticks');
  assert.ok(cmdToken, 'expected scale_ticks token');
  assert.notEqual(cmdToken.kind, 'identifier');
});
