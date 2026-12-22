import assert from "node:assert/strict";
import test from "node:test";
import type { Command, Ctx, Selection } from "@barocss/cad-model/app";
import { emptyDoc, withNode } from "@barocss/cad-model/doc";
import type { Active } from "../src/app/commandState";
import {
  collectRetainedRegionMasterSketches,
  computeNextProfilePickSelection,
  resolveActiveProfilePick,
} from "../src/app/commandFirstProfile";

const EMPTY: Selection = { faces: [], edges: [], bodies: [] };

const mockMultiRegionExtrudeCmd: Command = {
  id: "extrude",
  label: "Extrude",
  icon: "cad-extrude",
  group: "create",
  available: ctx =>
    (ctx.selection.sketches?.length ?? 0) === 1
      ? { ok: true }
      : { ok: false, reason: "Select one sketch." },
  defaults: ctx => {
    const indices = ctx.selection.profileRegions?.indices ?? [];
    return {
      direction: "one-side",
      h: 10,
      region: indices.length > 0 ? [...indices].sort((a, b) => a - b).join(",") : "all",
    };
  },
};

test("#1191: plain clicks while Extrude or Revolve HUD is active toggle multiple regions on the same sketch without Shift", () => {
  const baseCtx: Ctx = {
    doc: emptyDoc(),
    bodies: [],
    selection: { ...EMPTY, sketches: [0] },
  };
  let active: Active = {
    cmd: mockMultiRegionExtrudeCmd,
    ctx: baseCtx,
    values: { direction: "one-side", h: 15, region: "all" },
    preview: "idle",
  };

  // 1. Click Region 0 on Sketch 0 -> narrows from whole sketch to [0], preserves user h = 15
  const pick0 = resolveActiveProfilePick(active, prev =>
    computeNextProfilePickSelection(prev, 0, false, 0, active.cmd.id),
  );
  assert.equal(pick0.kind, "retarget");
  assert.deepEqual(pick0.selection.profileRegions, { sketch: 0, indices: [0] });
  assert.equal(pick0.active.values.region, "0");
  assert.equal(pick0.active.values.h, 15);
  active = pick0.active;

  // 2. Plain click Region 2 on Sketch 0 (no Shift!) -> accumulates [0, 2]
  const pick2 = resolveActiveProfilePick(active, prev =>
    computeNextProfilePickSelection(prev, 0, false, 2, active.cmd.id),
  );
  assert.equal(pick2.kind, "retarget");
  assert.deepEqual(pick2.selection.profileRegions, { sketch: 0, indices: [0, 2] });
  assert.equal(pick2.active.values.region, "0,2");
  assert.equal(pick2.active.values.h, 15);
  active = pick2.active;

  // 3. Plain click Region 0 again -> toggles off Region 0, leaving [2]
  const unpick0 = resolveActiveProfilePick(active, prev =>
    computeNextProfilePickSelection(prev, 0, false, 0, active.cmd.id),
  );
  assert.equal(unpick0.kind, "retarget");
  assert.deepEqual(unpick0.selection.profileRegions, { sketch: 0, indices: [2] });
  assert.equal(unpick0.active.values.region, "2");
  active = unpick0.active;

  // 4. Plain click Region 2 again -> unpicking last region returns cleanly to whole Sketch 0 ("all")
  const unpick2 = resolveActiveProfilePick(active, prev =>
    computeNextProfilePickSelection(prev, 0, false, 2, active.cmd.id),
  );
  assert.equal(unpick2.kind, "retarget");
  assert.equal(unpick2.selection.profileRegions, undefined);
  assert.deepEqual(unpick2.selection.sketches, [0]);
  assert.equal(unpick2.active.values.region, "all");
  active = unpick2.active;

  // 5. Clicking a region on a DIFFERENT sketch (Sketch 1, Region 1) switches cleanly to Sketch 1
  const switchSketch = resolveActiveProfilePick(active, prev =>
    computeNextProfilePickSelection(prev, 1, false, 1, "revolve"),
  );
  assert.equal(switchSketch.kind, "retarget");
  assert.deepEqual(switchSketch.selection.sketches, [1]);
  assert.deepEqual(switchSketch.selection.profileRegions, { sketch: 1, indices: [1] });
});

test("#1191: pre-selection (no active command) replaces on plain click and accumulates regions with Shift-click", () => {
  let sel = computeNextProfilePickSelection(EMPTY, 0, false, 1, null);
  assert.deepEqual(sel.profileRegions, { sketch: 0, indices: [1] });

  // Plain click without Shift when idle replaces with new region
  sel = computeNextProfilePickSelection(sel, 0, false, 2, null);
  assert.deepEqual(sel.profileRegions, { sketch: 0, indices: [2] });

  // Shift-click when idle accumulates [2, 0]
  sel = computeNextProfilePickSelection(sel, 0, true, 0, null);
  assert.deepEqual(sel.profileRegions, { sketch: 0, indices: [2, 0] });
});

test("#1191: collectRetainedRegionMasterSketches retains master sketches consumed by subset extrude and revolve nodes", () => {
  let doc = withNode(emptyDoc(), { kind: "sketch", profile: "rectangle", min: [0, 0], max: [20, 20] });
  const extrudeSubset = { kind: "extrude" as const, sketch: 0, height: 10, regions: [0, 2] };
  const revolveSubset = { kind: "revolve" as const, sketch: 0, axis: "y" as const, angle: 360, regions: [1] };
  doc = withNode(withNode(doc, extrudeSubset as StudioDocNode), revolveSubset as StudioDocNode);
  type StudioDocNode = Parameters<typeof withNode>[1];
  assert.deepEqual([...new Set(collectRetainedRegionMasterSketches(doc.nodes))], [0]);
});
