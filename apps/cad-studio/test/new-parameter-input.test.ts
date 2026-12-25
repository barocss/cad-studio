import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server.edge';
import { emptyDoc } from '@barocss/cad-model/doc';
import { addParameters } from '@barocss/cad-model/engine';
import { newParameterInput } from '../src/ui/newParameterInput';
import { ParametersPanel } from '../src/ui/ParametersPanel';

test('blank/nonfinite new values refuse without modifying prior document; explicit zero and precision survive', () => {
  const doc = emptyDoc(), before = JSON.stringify(doc);
  for (const value of ['', ' ', '\t', 'NaN', 'Infinity', '-Infinity']) {
    const result = newParameterInput('BlankValue', value, doc.parameters);
    assert.ok(!result.ok); assert.equal(result.field, 'value'); assert.match(result.message, /Enter a number/);
  }
  for (const text of ['0', '-0', '44.721359549995796', '1.2345678901234567e-8', '-5']) {
    const input = newParameterInput('_Gap', text, doc.parameters); assert.ok(input.ok);
    assert.ok(Object.is(input.value, Number(text)));
    const next = addParameters(doc, { [input.name]: input.value });
    assert.equal(next.parameters._Gap, Number(text)); assert.deepEqual(next.nodes, doc.nodes);
  }
  assert.equal(JSON.stringify(doc), before);
});
test('name guidance matches actual underscore and length admission, preserving duplicates', () => {
  for (const name of ['3Gap', '', 'a'.repeat(33), 'a-b']) {
    const result = newParameterInput(name, '0', {}); assert.ok(!result.ok);
    assert.equal(result.field, 'name'); assert.match(result.message, /letter or underscore/);
  }
  assert.deepEqual(newParameterInput(' _Gap ', '0', {}), { ok: true, name: '_Gap', value: 0 });
  assert.equal(newParameterInput('a'.repeat(32), '0', {}).ok, true);
  const duplicate = newParameterInput('Width', '2', { Width: 1 }); assert.ok(!duplicate.ok); assert.match(duplicate.message, /already/);
});
test('empty panel stays concise and retains binding guidance in InfoTip', () => {
  const html = renderToString(createElement(ParametersPanel, { doc: emptyDoc(), onChange() {}, onError() {}, onClose() {} }));
  assert.match(html, /No parameters yet\./);
  assert.match(html, /data-cad-status="empty"/);
  assert.match(html, /data-cad-audit-id="parameters-usage-help"/);
  assert.match(html, /ƒ/);
  assert.match(html, /aria-label="New parameter value"/);
});

test('#1463 & #1466: newParameterInput accepts formulas, blocks negative length sizes, and localizes errors in KO', async () => {
  const { localizeKernelOrEquationError } = await import('../src/ui/parametersPanelHelpers');
  const eq = newParameterInput('depth', 'width / 2', { width: 80 });
  assert.equal(eq.ok, true);
  if (eq.ok) {
    assert.equal(eq.value, 40);
    assert.equal(eq.expression, 'width / 2');
  }
  const eqUnit = newParameterInput('outer_width', 'width + 5 mm', { width: 80 });
  assert.equal(eqUnit.ok, true);
  if (eqUnit.ok) {
    assert.equal(eqUnit.value, 85);
    assert.equal(eqUnit.expression, 'width + 5');
  }
  const negLen = newParameterInput('width', '-20', {}, 'ko');
  assert.equal(negLen.ok, false);
  if (!negLen.ok) {
    assert.equal(negLen.field, 'value');
    assert.match(negLen.message, /음수/);
  }
  const koName = newParameterInput('두께', '10', {}, 'ko');
  assert.equal(koName.ok, false);
  if (!koName.ok) {
    assert.equal(koName.field, 'name');
    assert.match(koName.message, /영문자/);
  }
  assert.match(localizeKernelOrEquationError('Invalid token in equation.', 'ko'), /토큰/);
  assert.match(localizeKernelOrEquationError('the hole removes the entire solid body', 'ko'), /구멍/);

  // #1920, #1916, #1893: unknown parameter reference, syntax error, and division by zero localize in KO with unified 매개변수 terminology
  const unknownRefKo = localizeKernelOrEquationError('parameter L references unknown parameter unknown_x', 'ko');
  assert.match(unknownRefKo, /매개변수 L/);
  assert.match(unknownRefKo, /unknown_x/);
  assert.doesNotMatch(unknownRefKo, /references unknown parameter/i);

  const badSyntax = newParameterInput('T1', 'L + * 5', { L: 60 }, 'ko');
  assert.equal(badSyntax.ok, false);
  if (!badSyntax.ok) {
    assert.doesNotMatch(badSyntax.message, /Invalid token/i);
    assert.match(badSyntax.message, /토큰|수식/);
  }

  const divZero = localizeKernelOrEquationError('Division by zero.', 'ko');
  assert.match(divZero, /0으로 나눌 수 없습니다/);
});
