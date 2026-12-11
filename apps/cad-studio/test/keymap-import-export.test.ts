import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_KEYMAP_PREFERENCES,
  getEffectiveChordsForCommand,
  type KeymapPreferences,
} from '../src/app/commands/keymap';
import {
  applyKeymapImport,
  BAROCSS_KEYMAP_EXPORT_SCHEMA,
  detectKeymapFormat,
  exportKeymapJson,
  previewKeymapImport,
} from '../src/app/commands/keymapImportExport';

describe('Keymap Export / Import & External App Keymap Converters', () => {
  it('exports deterministic barocss.keymap.v1 JSON and roundtrips cleanly in merge and replace modes', () => {
    const prefs: KeymapPreferences = {
      preset: 'fusion360',
      overrides: {
        'feature.extrude': ['F7'],
        'sketch.tool.rectangle': ['Shift+R'],
      },
    };
    const json = exportKeymapJson(prefs, { exportedAt: '2026-12-11T09:00:00.000Z' });
    const parsed = JSON.parse(json) as {
      schema: string;
      preset: string;
      overrides: Record<string, string[]>;
      exportedAt: string;
    };
    assert.equal(parsed.schema, BAROCSS_KEYMAP_EXPORT_SCHEMA);
    assert.equal(parsed.preset, 'fusion360');
    assert.deepEqual(Object.keys(parsed.overrides), ['feature.extrude', 'sketch.tool.rectangle']);
    assert.equal(parsed.exportedAt, '2026-12-11T09:00:00.000Z');
    assert.equal(detectKeymapFormat(json, 'team.json'), 'barocss-json');

    // Merge preserves existing unrelated override while adding imported ones
    const base: KeymapPreferences = {
      preset: 'barocss',
      overrides: { 'feature.hole': ['Alt+H'] },
    };
    const mergePreview = previewKeymapImport(json, base, { fileName: 'team.json', mode: 'merge' });
    assert.equal(mergePreview.detectedFormat, 'barocss-json');
    assert.equal(mergePreview.detectedPreset, 'fusion360');
    assert.equal(mergePreview.mapped.length, 2);
    assert.equal(mergePreview.unmapped.length, 0);
    const merged = applyKeymapImport(mergePreview, base, 'merge');
    assert.equal(merged.preset, 'barocss');
    assert.deepEqual(merged.overrides['feature.hole'], ['Alt+H']);
    assert.deepEqual(merged.overrides['feature.extrude'], ['F7']);

    // Replace switches to exported preset and drops prior overrides
    const replacePreview = previewKeymapImport(json, base, { fileName: 'team.json', mode: 'replace' });
    const replaced = applyKeymapImport(replacePreview, base, 'replace');
    assert.equal(replaced.preset, 'fusion360');
    assert.equal(replaced.overrides['feature.hole'], undefined);
    assert.deepEqual(replaced.overrides['feature.extrude'], ['F7']);
  });

  it('converts Blender (.py) keyconfig_data tuples including modifiers, special keys, and unmapped/system entries', () => {
    const blenderPy = `
keyconfig_data = [
  ("Mesh", {"space_type": 'EMPTY', "region_type": 'WINDOW'}, {
    "items": [
      ("mesh.extrude_region_move", {"type": 'F7', "value": 'PRESS'}, None),
      ("mesh.bevel", {"type": 'B', "value": 'PRESS', "ctrl": True}, None),
      ("object.delete", {"type": 'X', "value": 'PRESS'}, None),
      ("mesh.delete", {"type": 'DEL', "value": 'PRESS'}, None),
      ("view3d.view_selected", {"type": 'HOME', "value": 'PRESS'}, None),
      ("transform.translate", {"type": 'G', "value": 'PRESS'}, None),
      ("transform.rotate", {"type": 'R', "value": 'PRESS'}, None),
      ("object.duplicate_move", {"type": 'D', "value": 'PRESS', "shift": True}, None),
      ("mesh.loopcut_slide", {"type": 'R', "value": 'PRESS', "ctrl": True}, None),
      ("mesh.fill", {"type": 'F', "value": 'PRESS'}, None),
      ("mesh.bridge_edge_loops", {"type": 'B', "value": 'PRESS', "alt": True}, None),
      ("ed.undo", {"type": 'Z', "value": 'PRESS', "oskey": True}, None),
      ("wm.save_mainfile", {"type": 'S', "value": 'PRESS', "ctrl": True}, None),
      ("view3d.cursor3d", {"type": 'RIGHTMOUSE', "value": 'PRESS'}, None),
      ("custom.blender_only_op", {"type": 'K', "value": 'PRESS'}, None),
    ],
  }),
]
`;
    assert.equal(detectKeymapFormat(blenderPy, 'my_blender_keys.py'), 'blender-py');
    const preview = previewKeymapImport(blenderPy, DEFAULT_KEYMAP_PREFERENCES, {
      fileName: 'my_blender_keys.py',
      mode: 'merge',
    });
    assert.equal(preview.detectedFormat, 'blender-py');

    const byId = new Map(preview.mapped.map(m => [m.commandId, m]));
    assert.deepEqual(byId.get('feature.extrude')?.nextChords, ['F7']);
    assert.deepEqual(byId.get('subd.extrude')?.nextChords, ['F7']);
    assert.deepEqual(byId.get('feature.chamfer')?.nextChords, ['Ctrl+B']);
    assert.deepEqual(byId.get('model.deleteSelection')?.nextChords, ['X']);
    assert.deepEqual(byId.get('subd.delete')?.nextChords, ['Delete']);
    assert.deepEqual(byId.get('view.fit')?.nextChords, ['Home']);
    assert.deepEqual(byId.get('model.duplicate')?.nextChords, ['Shift+D']);
    assert.deepEqual(byId.get('subd.insertLoop')?.nextChords, ['Ctrl+R']);
    assert.deepEqual(byId.get('subd.bridge')?.nextChords, ['Alt+B']);

    // System non-rebindable commands (ed.undo, wm.save_mainfile) & unknown ops land cleanly in unmapped
    assert.ok(preview.unmapped.some(u => u.sourceCommand === 'ed.undo' && /not rebindable/i.test(u.reason)));
    assert.ok(preview.unmapped.some(u => u.sourceCommand === 'wm.save_mainfile' && /not rebindable/i.test(u.reason)));
    assert.ok(preview.unmapped.some(u => u.sourceCommand === 'custom.blender_only_op'));
    // Mouse-only RIGHTMOUSE item is ignored cleanly (not an error)
    assert.equal(preview.unmapped.some(u => u.sourceCommand === 'view3d.cursor3d'), false);

    const applied = applyKeymapImport(preview, DEFAULT_KEYMAP_PREFERENCES, 'merge');
    assert.deepEqual(getEffectiveChordsForCommand('feature.extrude', applied), ['F7']);
    assert.deepEqual(getEffectiveChordsForCommand('feature.chamfer', applied), ['Ctrl+B']);
  });

  it('converts FreeCAD user.cfg XML shortcuts cleanly', () => {
    const freecadCfg = `<?xml version="1.0" encoding="UTF-8" standalone="no" ?>
<FCParameters>
  <FCParamGroup Name="Root">
    <FCParamGroup Name="BaseApp">
      <FCParamGroup Name="Preferences">
        <FCParamGroup Name="Shortcut">
          <FCText Name="PartDesign_Pad">Alt+E</FCText>
          <FCText Name="PartDesign_Fillet">F</FCText>
          <FCText Name="Sketcher_CreateRectangle">Shift+R</FCText>
          <FCText Name="Sketcher_CreateCircle">C</FCText>
          <FCText Name="Std_ViewFitAll">V</FCText>
          <FCText Name="Std_Delete">Delete</FCText>
          <FCText Name="PartDesign_MultiStep">Z, R</FCText>
          <FCText Name="Unknown_Macro">F11</FCText>
        </FCParamGroup>
      </FCParamGroup>
    </FCParamGroup>
  </FCParamGroup>
</FCParameters>`;
    assert.equal(detectKeymapFormat(freecadCfg, 'user.cfg'), 'freecad-cfg');
    const preview = previewKeymapImport(freecadCfg, DEFAULT_KEYMAP_PREFERENCES, { fileName: 'user.cfg' });
    const byId = new Map(preview.mapped.map(m => [m.commandId, m]));
    assert.deepEqual(byId.get('feature.extrude')?.nextChords, ['Alt+E']);
    assert.deepEqual(byId.get('feature.fillet')?.nextChords, ['F']);
    assert.deepEqual(byId.get('sketch.tool.rectangle')?.nextChords, ['Shift+R']);
    assert.deepEqual(byId.get('view.fit')?.nextChords, ['V']);
    assert.deepEqual(byId.get('model.deleteSelection')?.nextChords, ['Delete']);
    assert.deepEqual(byId.get('sketch.deleteSelection')?.nextChords, ['Delete']);
    assert.ok(preview.unmapped.some(u => u.sourceCommand === 'Unknown_Macro'));
  });

  it('converts SolidWorks XML and .sldreg shortcut exports cleanly', () => {
    const swXml = `
<SolidWorksShortcuts>
  <Shortcut Command="Extrude" Key="E" Ctrl="0" Shift="0" Alt="0" />
  <Shortcut Command="Fillet" Key="F" Ctrl="0" Shift="1" Alt="0" />
  <Shortcut Command="SmartDimension" Key="D" Ctrl="0" Shift="0" Alt="0" />
  <Command Name="ZoomToFit" Shortcut="F6" />
  <Command Name="HoleWizard" Shortcut="Alt+H" />
</SolidWorksShortcuts>`;
    assert.equal(detectKeymapFormat(swXml, 'shortcuts.xml'), 'solidworks-xml');
    const xmlPreview = previewKeymapImport(swXml, DEFAULT_KEYMAP_PREFERENCES, { fileName: 'shortcuts.xml' });
    const xmlMap = new Map(xmlPreview.mapped.map(m => [m.commandId, m]));
    assert.deepEqual(xmlMap.get('feature.extrude')?.nextChords, ['E']);
    assert.deepEqual(xmlMap.get('feature.fillet')?.nextChords, ['Shift+F']);
    assert.deepEqual(xmlMap.get('sketch.tool.dimension')?.nextChords, ['D']);
    assert.deepEqual(xmlMap.get('view.fit')?.nextChords, ['F6']);
    assert.deepEqual(xmlMap.get('feature.hole')?.nextChords, ['Alt+H']);

    const sldreg = `Windows Registry Editor Version 5.00

[HKEY_CURRENT_USER\\Software\\SolidWorks\\SOLIDWORKS 2025\\User Interface\\Keyboard]
"CornerRectangle"="R"
"Chamfer"="Alt+C"
"Delete"="Del"
`;
    assert.equal(detectKeymapFormat(sldreg, 'my.sldreg'), 'solidworks-xml');
    const regPreview = previewKeymapImport(sldreg, DEFAULT_KEYMAP_PREFERENCES, { fileName: 'my.sldreg' });
    const regMap = new Map(regPreview.mapped.map(m => [m.commandId, m]));
    assert.deepEqual(regMap.get('sketch.tool.rectangle')?.nextChords, ['R']);
    assert.deepEqual(regMap.get('feature.chamfer')?.nextChords, ['Alt+C']);
    assert.deepEqual(regMap.get('model.deleteSelection')?.nextChords, ['Delete']);
  });

  it('converts VS Code / generic JSON keybindings, detects conflicts on merged result, and rejects malformed inputs safely', () => {
    const vscodeJson = JSON.stringify([
      { key: 'ctrl+shift+e', command: 'feature.extrude', when: 'modeling' },
      { key: 'e', command: 'feature.box', when: 'modeling' }, // conflicts with BaroCSS feature.extrude if not overwritten? Wait: extrude moved to Ctrl+Shift+E!
      { key: 'b', command: 'feature.cylinder', when: 'modeling' }, // conflicts with BaroCSS feature.box ('B') -> Wait: box moved to E!
      { key: 'h', command: 'feature.fillet', when: 'modeling' }, // conflicts with BaroCSS feature.hole ('H')!
      { key: 'cmd+f12', command: 'nonexistent.command' },
    ]);
    assert.equal(detectKeymapFormat(vscodeJson, 'keybindings.json'), 'vscode-json');
    const preview = previewKeymapImport(vscodeJson, DEFAULT_KEYMAP_PREFERENCES, { fileName: 'keybindings.json' });
    assert.equal(preview.mapped.length, 4);
    assert.equal(preview.unmapped.length, 1);
    // `feature.fillet` bound to `H` conflicts with existing `feature.hole` ('H') in candidate merged keymap!
    assert.ok(preview.conflicts.some(c => c.commandId === 'feature.fillet' && c.chord === 'H'));
    // `feature.box` moved to `E` does NOT conflict with `feature.extrude` because `feature.extrude` moved to `Ctrl+Shift+E` in the same import!
    assert.equal(preview.conflicts.some(c => c.commandId === 'feature.box' && c.chord === 'E'), false);

    // Malformed / unknown files return structured error without throwing
    const badJson = previewKeymapImport('{not valid json', DEFAULT_KEYMAP_PREFERENCES, { fileName: 'broken.json' });
    assert.ok(badJson.error);
    assert.equal(badJson.mapped.length, 0);

    const empty = previewKeymapImport('   ', DEFAULT_KEYMAP_PREFERENCES, { fileName: 'empty.txt' });
    assert.equal(empty.detectedFormat, 'unknown');
    assert.ok(empty.error);
  });
});
