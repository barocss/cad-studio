import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import schemaJson from '../src/app/commands/keymaps/keymap.schema.json';
import barocssJson from '../src/app/commands/keymaps/barocss.json';
import cadStandardAJson from '../src/app/commands/keymaps/cad-standard-a.json';
import cadStandardBJson from '../src/app/commands/keymaps/cad-standard-b.json';
import dccStandardJson from '../src/app/commands/keymaps/dcc-standard.json';
import dccPythonAliases from '../src/app/commands/keymaps/aliases/dcc-python.json';
import externalCfgAliases from '../src/app/commands/keymaps/aliases/external-cfg.json';
import externalXmlAliases from '../src/app/commands/keymaps/aliases/external-xml.json';
import genericJsonAliases from '../src/app/commands/keymaps/aliases/generic-json.json';
import { getStudioCommand } from '../src/app/commands/commandRegistry';
import { DEFAULT_KEYMAP_PREFERENCES, parseKeyChord } from '../src/app/commands/keymap';
import {
  BAROCSS_KEYMAP_EXPORT_SCHEMA,
  exportKeymapJson,
  previewKeymapImport,
} from '../src/app/commands/keymapImportExport';

function validateAgainstKeymapSchema(doc: unknown, label: string): void {
  assert.ok(doc && typeof doc === 'object' && !Array.isArray(doc), `${label}: must be a JSON object`);
  const obj = doc as Record<string, unknown>;
  const allowedProps = new Set(Object.keys(schemaJson.properties));
  for (const key of Object.keys(obj)) {
    assert.ok(allowedProps.has(key), `${label}: unexpected top-level property '${key}'`);
  }
  for (const req of schemaJson.required) {
    assert.ok(req in obj, `${label}: missing required property '${req}'`);
  }
  assert.equal(obj.schema, schemaJson.properties.schema.const, `${label}: invalid schema const`);
  assert.ok(
    schemaJson.properties.preset.enum.includes(String(obj.preset)),
    `${label}: invalid preset '${String(obj.preset)}'`,
  );
  if (obj.extends !== undefined) {
    assert.ok(
      schemaJson.properties.extends.enum.includes(String(obj.extends)),
      `${label}: invalid extends '${String(obj.extends)}'`,
    );
  }
  if (obj.label !== undefined) {
    assert.ok(typeof obj.label === 'string' && obj.label.length > 0, `${label}: label must be non-empty string`);
  }
  if (obj.summary !== undefined) {
    assert.ok(typeof obj.summary === 'string' && obj.summary.length > 0, `${label}: summary must be non-empty string`);
  }
  assert.ok(
    obj.overrides && typeof obj.overrides === 'object' && !Array.isArray(obj.overrides),
    `${label}: overrides must be an object`,
  );
  for (const [cmdId, chords] of Object.entries(obj.overrides as Record<string, unknown>)) {
    assert.ok(getStudioCommand(cmdId), `${label}: unknown StudioCommandId '${cmdId}'`);
    assert.ok(Array.isArray(chords) && chords.length > 0, `${label}: '${cmdId}' must have >= 1 chord`);
    const seen = new Set<string>();
    for (const chord of chords) {
      assert.equal(typeof chord, 'string', `${label}: '${cmdId}' chord must be string`);
      assert.ok(parseKeyChord(chord), `${label}: '${cmdId}' has unparseable chord '${chord}'`);
      assert.equal(seen.has(chord), false, `${label}: '${cmdId}' has duplicate chord '${chord}'`);
      seen.add(chord);
    }
  }
}

describe('Keymap JSON Data Files & Schema Validation', () => {
  it('validates all 4 built-in preset JSON files strictly against keymap.schema.json and import pipeline', () => {
    assert.equal(schemaJson.properties.schema.const, BAROCSS_KEYMAP_EXPORT_SCHEMA);
    const presets = [
      ['barocss.json', barocssJson],
      ['cad-standard-a.json', cadStandardAJson],
      ['cad-standard-b.json', cadStandardBJson],
      ['dcc-standard.json', dccStandardJson],
    ] as const;

    for (const [name, data] of presets) {
      validateAgainstKeymapSchema(data, name);
      // Every built-in preset JSON is directly importable via previewKeymapImport!
      const preview = previewKeymapImport(JSON.stringify(data), DEFAULT_KEYMAP_PREFERENCES, {
        fileName: name,
        mode: 'replace',
      });
      assert.equal(preview.detectedFormat, 'barocss-json', `${name} should detect as barocss-json`);
      assert.equal(preview.error, undefined, `${name} should import without error`);
      assert.ok(preview.mapped.length > 0, `${name} should map >= 1 rebindable command`);
    }
  });

  it('validates exported JSON from exportKeymapJson() strictly against keymap.schema.json', () => {
    const exported = exportKeymapJson({
      preset: 'dcc-standard',
      overrides: { 'feature.extrude': ['F7'] },
    });
    validateAgainstKeymapSchema(JSON.parse(exported), 'exportKeymapJson()');
  });

  it('validates all 4 external alias JSON tables map exclusively to canonical StudioCommandIds and valid keys', () => {
    for (const [token, mappedKey] of Object.entries(dccPythonAliases.keys)) {
      assert.ok(
        parseKeyChord(mappedKey),
        `aliases/dcc-python.json key token '${token}' -> '${mappedKey}' is not a valid canonical key`,
      );
    }

    const aliasFiles = [
      ['aliases/dcc-python.json', dccPythonAliases.commands],
      ['aliases/external-cfg.json', externalCfgAliases.commands],
      ['aliases/external-xml.json', externalXmlAliases.commands],
      ['aliases/generic-json.json', genericJsonAliases.commands],
    ] as const;

    for (const [name, commandsMap] of aliasFiles) {
      assert.ok(Object.keys(commandsMap).length > 0, `${name}: must contain at least 1 alias`);
      for (const [sourceCmd, targetIds] of Object.entries(commandsMap)) {
        assert.ok(Array.isArray(targetIds) && targetIds.length > 0, `${name}: '${sourceCmd}' must map to >= 1 command`);
        for (const id of targetIds) {
          assert.ok(getStudioCommand(id), `${name}: '${sourceCmd}' maps to unknown StudioCommandId '${id}'`);
        }
      }
    }
  });
});
