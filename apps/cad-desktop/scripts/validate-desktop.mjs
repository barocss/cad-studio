#!/usr/bin/env node
// Validates Tauri v2 desktop configuration, icons, capabilities, file associations, and Rust entrypoints.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const conf = JSON.parse(readFileSync(join(root, 'src-tauri/tauri.conf.json'), 'utf8'));
const caps = JSON.parse(readFileSync(join(root, 'src-tauri/capabilities/default.json'), 'utf8'));
const cargoToml = readFileSync(join(root, 'src-tauri/Cargo.toml'), 'utf8');
const libRs = readFileSync(join(root, 'src-tauri/src/lib.rs'), 'utf8');

assert.equal(conf.productName, 'BaroCSS CAD');
assert.equal(conf.identifier, 'dev.barocss.cad');
assert.equal(conf.build.frontendDist, '../../cad-studio/dist');
assert.ok(conf.bundle.externalBin.includes('binaries/barocss-cad-daemon'));
assert.ok(Array.isArray(conf.bundle.icon) && conf.bundle.icon.length >= 4, 'bundle.icon must list PNG/ICNS/ICO icons');
for (const iconRel of conf.bundle.icon) {
  assert.equal(existsSync(join(root, 'src-tauri', iconRel)), true, `Missing desktop icon: ${iconRel}`);
}
assert.ok(conf.bundle.fileAssociations.some(a => a.ext.includes('bcad')));
assert.ok(conf.bundle.fileAssociations.some(a => a.ext.includes('step')));
assert.ok(conf.bundle.fileAssociations.some(a => a.ext.includes('iges')));
assert.ok(conf.bundle.fileAssociations.some(a => a.ext.includes('dxf')));
assert.equal(caps.identifier, 'default');
assert.ok(caps.windows.includes('main'));
assert.match(cargoToml, /tauri = \{ version = "2"/);
assert.match(libRs, /fn read_local_cad_file/);
assert.match(libRs, /fn write_local_cad_file/);
assert.match(libRs, /fn get_desktop_runtime_info/);
assert.match(libRs, /fn watch_local_cad_file/);
assert.match(libRs, /fn unwatch_local_cad_file/);
assert.match(libRs, /CAD_FILE_CHANGED_EVENT: &str = "cad-file-changed"/);
assert.match(cargoToml, /^notify = "8"/m);
assert.match(libRs, /struct SidecarState/);
assert.match(libRs, /RunEvent::Exit/);
assert.match(conf.app.security.csp, /worker-src 'self' blob:/);
assert.match(libRs, /"iges"/);
assert.match(libRs, /"pdf"/);
assert.equal(existsSync(join(root, 'src-tauri/src/main.rs')), true);
assert.equal(existsSync(join(root, 'src-tauri/build.rs')), true);
assert.equal(existsSync(join(root, 'scripts/build-sidecar.mjs')), true);
assert.equal(existsSync(join(root, 'scripts/generate-icons.mjs')), true);

console.log(JSON.stringify({
  ok: true,
  productName: conf.productName,
  identifier: conf.identifier,
  icons: conf.bundle.icon,
  fileAssociations: conf.bundle.fileAssociations.flatMap(a => a.ext),
  sidecar: conf.bundle.externalBin,
}));
