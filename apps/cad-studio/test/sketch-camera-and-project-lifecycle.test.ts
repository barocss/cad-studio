import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { emptyDoc, withNode } from '@barocss/cad-model/doc';
import type { RenderCamera } from '@barocss/cad-model/doc';
import {
  cameraEyeDirection,
  capturePreSketchCamera,
  isCameraAlignedToPlaneNormal,
  planSketchExitCamera,
  shouldAutoAlignSketchPlane,
  shouldFitFinishedSketchOnExit,
} from '../src/sketch/sketchCameraLifecycle';
import { classifyPartEmptyInspectorState } from '../src/ui/SelectionInspector';
import {
  DEFAULT_NAVIGATION_PREFERENCES,
  sanitizeNavigationPreferences,
} from '../src/viewport/navigationPreferences';
import { OrbitCamera } from '../src/viewport/camera';
import {
  getStudioCommand,
  type StudioCommandContext,
} from '../src/app/commands/commandRegistry';
import {
  detectKeybindingConflicts,
  getShortcutLabel,
  KEYMAP_PRESETS,
  resolveKeyEventToCommand,
} from '../src/app/commands/keymap';
import {
  duplicateBrowserProject,
  renameBrowserProject,
  suggestCopyProjectName,
  validateProjectName,
  withBrowserProjectMutationLock,
} from '../src/storage/access';
import type { DirHandle, FileHandle } from '../src/storage/handleStore';

function makeKeyEvent(key: string): KeyboardEvent {
  return {
    key,
    code: key.length === 1 ? `Key${key.toUpperCase()}` : key,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    repeat: false,
    defaultPrevented: false,
    target: null,
    preventDefault() {},
    stopPropagation() {},
  } as unknown as KeyboardEvent;
}

function makeSketchCtx(patch: Partial<StudioCommandContext> = {}): StudioCommandContext {
  return {
    mode: 'sketch',
    hasSelection: false,
    typing: false,
    numberBox: false,
    activeCommand: false,
    measurementActive: false,
    paletteOpen: false,
    dialogBlocked: false,
    drawing: false,
    focusScope: 'viewport',
    selectionKinds: [],
    ...patch,
  };
}

/** Minimal in-memory OPFS DirHandle mock with optional write-failure injection. */
class MockFileHandle implements FileHandle {
  readonly kind = 'file' as const;
  bytes: Uint8Array;
  lastModified = Date.now();
  constructor(
    readonly name: string,
    initial: Uint8Array | string = new Uint8Array(),
    private readonly failOnWrite?: () => boolean,
  ) {
    this.bytes = typeof initial === 'string' ? new TextEncoder().encode(initial) : new Uint8Array(initial);
  }
  async getFile() {
    const copy = this.bytes.slice();
    return {
      size: copy.byteLength,
      lastModified: this.lastModified,
      async arrayBuffer() {
        return copy.buffer;
      },
    };
  }
  async createWritable() {
    const chunks: Uint8Array[] = [];
    const fail = this.failOnWrite;
    return {
      write: async (data: Uint8Array) => {
        if (fail?.()) throw new Error('Simulated disk I/O error during copy');
        chunks.push(new Uint8Array(data));
      },
      close: async () => {
        const total = chunks.reduce((acc, c) => acc + c.byteLength, 0);
        const merged = new Uint8Array(total);
        let offset = 0;
        for (const chunk of chunks) {
          merged.set(chunk, offset);
          offset += chunk.byteLength;
        }
        this.bytes = merged;
        this.lastModified = Date.now();
      },
      abort: async () => {},
    };
  }
}

class MockDirHandle implements DirHandle {
  readonly kind = 'directory' as const;
  readonly dirs = new Map<string, MockDirHandle>();
  readonly files = new Map<string, MockFileHandle>();
  constructor(
    readonly name: string,
    private readonly failWriteForName?: (name: string) => boolean,
  ) {}
  async getDirectoryHandle(name: string, o?: { create?: boolean }): Promise<DirHandle> {
    const existing = this.dirs.get(name);
    if (existing) return existing;
    if (!o?.create) {
      const err = new Error(`Directory not found: ${name}`);
      err.name = 'NotFoundError';
      throw err;
    }
    const created = new MockDirHandle(name, this.failWriteForName);
    this.dirs.set(name, created);
    return created;
  }
  async getFileHandle(name: string, o?: { create?: boolean }): Promise<FileHandle> {
    const existing = this.files.get(name);
    if (existing) return existing;
    if (!o?.create) {
      const err = new Error(`File not found: ${name}`);
      err.name = 'NotFoundError';
      throw err;
    }
    const created = new MockFileHandle(name, new Uint8Array(), () => Boolean(this.failWriteForName?.(name)));
    this.files.set(name, created);
    return created;
  }
  async removeEntry(name: string): Promise<void> {
    if (!this.dirs.delete(name) && !this.files.delete(name)) {
      const err = new Error(`Not found: ${name}`);
      err.name = 'NotFoundError';
      throw err;
    }
  }
  async *entries(): AsyncIterable<[string, DirHandle | FileHandle]> {
    for (const [k, v] of this.dirs) yield [k, v];
    for (const [k, v] of this.files) yield [k, v];
  }
  async isSameEntry(other: DirHandle): Promise<boolean> {
    return other === this;
  }
}

describe('Sketch Camera Auto-Align & Look At (cadrs #680)', () => {
  it('defaults autoLookAtSketch to false (3D-space sketching) and preserves explicit toggles in navigationPreferences', () => {
    assert.equal(DEFAULT_NAVIGATION_PREFERENCES.autoLookAtSketch, false);
    assert.equal(sanitizeNavigationPreferences({}).autoLookAtSketch, false);
    assert.equal(sanitizeNavigationPreferences({ autoLookAtSketch: false }).autoLookAtSketch, false);
    assert.equal(sanitizeNavigationPreferences({ autoLookAtSketch: true }).autoLookAtSketch, true);
  });

  it('deep-clones pre-sketch 3D camera and plans exit restore cleanly', () => {
    const original: RenderCamera = {
      target: [10, 20, 30],
      distance: 150,
      yaw: -0.9,
      pitch: 0.6,
      fovY: 0.7,
      ortho: false,
    };
    const captured = capturePreSketchCamera(original);
    assert.ok(captured);
    assert.deepEqual(captured, original);

    // Mutating original must not mutate captured snapshot
    original.target[0] = 999;
    assert.equal(captured.target[0], 10);

    assert.equal(capturePreSketchCamera(null), null);
    assert.equal(capturePreSketchCamera(undefined), null);

    // Restores when autoLookAtSketch is enabled, skips when disabled
    assert.deepEqual(planSketchExitCamera(captured, true), captured);
    assert.equal(planSketchExitCamera(captured, false), null);
    assert.equal(planSketchExitCamera(null, true), null);

    // #1357: In 3D-space sketching (autoLookAtSketch = false), finishing a sketch must NOT reset/fit camera
    assert.equal(shouldFitFinishedSketchOnExit({ bodyCount: 0, isEmpty: false, autoLookAtSketch: false }), false);
    assert.equal(shouldFitFinishedSketchOnExit({ bodyCount: 0, isEmpty: false, autoLookAtSketch: true }), true);
  });

  it('classifies Part Studio inspector as sketch-only (not empty) after undoing Extrude when Sketch remains (#1357)', () => {
    const empty = emptyDoc();
    assert.deepEqual(classifyPartEmptyInspectorState(empty, 0), { kind: 'empty', sketchCount: 0, datumCount: 0 });

    const withSketch = withNode(empty, {
      kind: 'sketch',
      profile: 'rectangle',
      plane: { origin: [0, 0, 0], normal: [0, 0, 1], xAxis: [1, 0, 0] },
      a: [0, 0],
      b: [60, 40],
    });
    assert.deepEqual(classifyPartEmptyInspectorState(withSketch, 0), { kind: 'sketches-only', sketchCount: 1, datumCount: 0 });
    assert.deepEqual(classifyPartEmptyInspectorState(withSketch, 1), { kind: 'has-bodies', sketchCount: 1, datumCount: 0 });

    const withDatum = withNode(empty, {
      kind: 'offset-plane',
      plane: 'xy',
      offset: 20,
    });
    assert.deepEqual(classifyPartEmptyInspectorState(withDatum, 0), { kind: 'sketches-only', sketchCount: 0, datumCount: 1 });
  });

  it('decides auto-align accurately for new and reopened sketches', () => {
    assert.equal(shouldAutoAlignSketchPlane({ autoLookAtSketch: true, isReopen: false }), true);
    assert.equal(shouldAutoAlignSketchPlane({ autoLookAtSketch: false, isReopen: false }), false);
    assert.equal(shouldAutoAlignSketchPlane({ autoLookAtSketch: true, autoFrameReopened: true, isReopen: true }), true);
    assert.equal(shouldAutoAlignSketchPlane({ autoLookAtSketch: true, autoFrameReopened: false, isReopen: true }), false);
    assert.equal(shouldAutoAlignSketchPlane({ autoLookAtSketch: false, autoFrameReopened: true, isReopen: true }), false);
  });

  it('aligns OrbitCamera square to XY, XZ, YZ, and oblique planar normals', () => {
    const planes: ReadonlyArray<{ label: string; normal: readonly [number, number, number] }> = [
      { label: 'XY (+Z)', normal: [0, 0, 1] },
      { label: 'XZ (-Y)', normal: [0, -1, 0] },
      { label: 'YZ (+X)', normal: [1, 0, 0] },
      { label: 'Oblique 45°', normal: [Math.SQRT1_2, 0, Math.SQRT1_2] },
    ];
    for (const { label, normal } of planes) {
      const cam = new OrbitCamera();
      cam.setView('iso');
      cam.faceNormal([normal[0], normal[1], normal[2]]);
      assert.equal(
        isCameraAlignedToPlaneNormal({ yaw: cam.yaw, pitch: cam.pitch }, normal),
        true,
        `expected camera to align square to ${label} (eye dir=${JSON.stringify(cameraEyeDirection(cam))})`,
      );
      assert.equal(cam.roll, 0, `${label} should zero roll`);
    }
  });

  it('registers sketch.lookAt bound to N across all 4 presets without keybinding conflicts', () => {
    const cmd = getStudioCommand('sketch.lookAt');
    assert.ok(cmd);
    assert.equal(cmd.category, 'sketch');
    assert.equal(cmd.rebindable, true);

    for (const preset of KEYMAP_PRESETS) {
      const prefs = { preset: preset.id, overrides: {} };
      assert.equal(getShortcutLabel('sketch.lookAt', prefs), 'N', `preset ${preset.id} should show N`);

      const sketchMatch = resolveKeyEventToCommand(makeKeyEvent('n'), makeSketchCtx(), prefs);
      assert.equal(sketchMatch, 'sketch.lookAt', `preset ${preset.id} should dispatch sketch.lookAt on N in sketch mode`);

      const modelMatch = resolveKeyEventToCommand(makeKeyEvent('n'), makeSketchCtx({ mode: 'modeling' }), prefs);
      assert.notEqual(modelMatch, 'sketch.lookAt', `preset ${preset.id} must not trigger sketch.lookAt in modeling mode`);

      const conflicts = detectKeybindingConflicts(prefs);
      assert.equal(
        conflicts.some(c => c.commands.includes('sketch.lookAt')),
        false,
        `preset ${preset.id} must not have conflicts on sketch.lookAt`,
      );
    }
  });
});

describe('Safe Project File Lifecycle — Make a Copy vs Rename (SOMA #34)', () => {
  it('validates project names and rejects empty, reserved chars, and case-insensitive collisions', () => {
    const existing = ['Bracket-01', 'Enclosure'];

    assert.equal(validateProjectName('', existing).ok, false);
    assert.equal(validateProjectName('   ', existing).ok, false);
    assert.equal(validateProjectName('foo/bar', existing).ok, false);
    assert.equal(validateProjectName('foo\\bar', existing).ok, false);
    assert.equal(validateProjectName('bad:name', existing).ok, false);
    assert.equal(validateProjectName('..', existing).ok, false);
    assert.equal(validateProjectName('a'.repeat(101), existing).ok, false);

    // Exact & case-insensitive overwrite protection
    assert.equal(validateProjectName('Bracket-01', existing).ok, false);
    assert.equal(validateProjectName('bracket-01', existing).ok, false);
    assert.equal(validateProjectName('ENCLOSURE', existing).ok, false);

    // Rename must also reject same name and case-only self-rename (prevents case-insensitive OPFS self-deletion)
    assert.equal(validateProjectName('Bracket-01', existing, { allowSameAs: 'Bracket-01' }).ok, false);
    assert.equal(validateProjectName('bracket-01', existing, { allowSameAs: 'Bracket-01' }).ok, false);
    assert.equal(validateProjectName('enclosure', existing, { allowSameAs: 'Bracket-01' }).ok, false);

    const ok = validateProjectName('  Bracket-01 Rev B  ', existing, { allowSameAs: 'Bracket-01' });
    assert.deepEqual(ok, { ok: true, name: 'Bracket-01 Rev B' });
  });

  it('suggests non-colliding copy names incrementally', () => {
    assert.equal(suggestCopyProjectName('Bracket', ['Bracket']), 'Bracket Copy');
    assert.equal(suggestCopyProjectName('Bracket', ['Bracket', 'bracket copy']), 'Bracket Copy 2');
    assert.equal(
      suggestCopyProjectName('Bracket', ['Bracket', 'Bracket Copy', 'Bracket Copy 2']),
      'Bracket Copy 3',
    );
  });

  it('duplicateBrowserProject copies nested files, skips .crswap, and keeps source untouched', async () => {
    const root = new MockDirHandle('projects');
    const src = (await root.getDirectoryHandle('Bracket', { create: true })) as MockDirHandle;
    src.files.set('part.bcad', new MockFileHandle('part.bcad', '{"name":"Bracket"}'));
    src.files.set('part.bcad.crswap', new MockFileHandle('part.bcad.crswap', 'temp-swap'));
    const meta = (await src.getDirectoryHandle('.barocss', { create: true })) as MockDirHandle;
    meta.files.set('versions.json', new MockFileHandle('versions.json', '{"v":1}'));

    const res = await duplicateBrowserProject('Bracket', 'Bracket Copy', root);
    assert.equal(res.name, 'Bracket Copy');

    // Source remains intact
    assert.ok(root.dirs.has('Bracket'));
    const copy = root.dirs.get('Bracket Copy');
    assert.ok(copy);
    assert.equal(new TextDecoder().decode(copy.files.get('part.bcad')?.bytes), '{"name":"Bracket"}');
    assert.equal(copy.files.has('part.bcad.crswap'), false);
    assert.equal(new TextDecoder().decode(copy.dirs.get('.barocss')?.files.get('versions.json')?.bytes), '{"v":1}');

    // Refuses to overwrite existing project case-insensitively
    await assert.rejects(
      () => duplicateBrowserProject('Bracket', 'bracket copy', root),
      /already exists/i,
    );
  });

  it('renameBrowserProject moves atomically via copy-then-remove and rolls back cleanly on mid-copy failure', async () => {
    // 1. Mid-copy I/O failure must leave original intact and remove partial destination
    const failingRoot = new MockDirHandle('projects', name => name === 'versions.json');
    const srcFail = (await failingRoot.getDirectoryHandle('Motor', { create: true })) as MockDirHandle;
    srcFail.files.set('motor.bcad', new MockFileHandle('motor.bcad', '{"ok":true}'));
    const metaFail = (await srcFail.getDirectoryHandle('.barocss', { create: true })) as MockDirHandle;
    metaFail.files.set('versions.json', new MockFileHandle('versions.json', '{"v":2}'));

    await assert.rejects(
      () => renameBrowserProject('Motor', 'Motor Renamed', failingRoot),
      /Simulated disk I\/O error/,
    );
    assert.equal(failingRoot.dirs.has('Motor'), true, 'original project must stay untouched on failure');
    assert.equal(failingRoot.dirs.has('Motor Renamed'), false, 'partial target dir must be cleaned up on failure');

    // 2. Successful rename copies everything then removes source
    const okRoot = new MockDirHandle('projects');
    const srcOk = (await okRoot.getDirectoryHandle('Motor', { create: true })) as MockDirHandle;
    srcOk.files.set('motor.bcad', new MockFileHandle('motor.bcad', '{"ok":true}'));
    await okRoot.getDirectoryHandle('Existing', { create: true });

    await assert.rejects(
      () => renameBrowserProject('Motor', 'existing', okRoot),
      /already exists/i,
    );
    await assert.rejects(
      () => renameBrowserProject('Motor', 'motor', okRoot),
      /different name/i,
    );

    const renamed = await renameBrowserProject('Motor', 'Motor v2', okRoot);
    assert.deepEqual(renamed, { from: 'Motor', to: 'Motor v2' });
    assert.equal(okRoot.dirs.has('Motor'), false);
    assert.equal(okRoot.dirs.has('Motor v2'), true);
    assert.equal(new TextDecoder().decode(okRoot.dirs.get('Motor v2')?.files.get('motor.bcad')?.bytes), '{"ok":true}');
  });

  it('serializes concurrent project lifecycle mutations via withBrowserProjectMutationLock', async () => {
    const order: string[] = [];
    const p1 = withBrowserProjectMutationLock(async () => {
      order.push('start-1');
      await new Promise(resolve => setTimeout(resolve, 25));
      order.push('end-1');
    });
    const p2 = withBrowserProjectMutationLock(async () => {
      order.push('start-2');
      order.push('end-2');
    });
    await Promise.all([p1, p2]);
    assert.deepEqual(order, ['start-1', 'end-1', 'start-2', 'end-2']);
  });
});
