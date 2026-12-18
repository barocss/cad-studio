import { useId, useRef, useState } from 'react';
import { convexHullPositions } from './robotConvexHull';
import type { BodyResult } from '@barocss/cad-model/engine/evaluate';
import type { JointTree } from '@barocss/cad-model/robot/joints';
import { sweepLinks } from '@barocss/cad-model/robot/sweep';
import { workspaceMap, type WorkspaceMap } from '@barocss/cad-model/robot/workspace';
import type { FriendlyError } from '@barocss/cad-model/engine/errors';
import { collectRobotPartMeshes, type EngineClient } from '../engine/client';
import { downloadBytes } from '../ui/files';
import { TICK } from '../ui/panelStyles';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { useStudioLocale } from '../i18n/StudioLocaleContext';
import { t } from '../i18n/studioI18n';
import {
  buildServoBracketDraftResult,
  filterServoCatalog,
  HOBBY_SERVO_CATALOG,
  SERVO_BRACKET_CLEARANCE_BOUNDS,
  SERVO_BRACKET_WALL_BOUNDS,
  type HobbyServoSpec,
  type ServoBracketDraft,
} from '../robotics/servoCatalog';

type ReadBodies = (part: string) => readonly BodyResult[] | undefined;
/** Existing deepest-link/farthest-hull tool selection; no geometry or admission change. */
function workspaceEndLink(tree: JointTree): string {
  const depth = (l: string): number => { const j = tree.joints.find(x => x.child === l); return j ? 1 + depth(j.parent) : 0; };
  return tree.links.reduce((b, l) => depth(l.id) > depth(b.id) ? l : b, tree.links[0]).id;
}
export function mapRobotWorkspace(tree: JointTree, readBodies: ReadBodies, n: number, h: number, free: boolean, end = workspaceEndLink(tree)): WorkspaceMap {
  // (The tool point: the end link's farthest hull point from its joint at the solved pose — its tip.)
  const links = sweepLinks(tree, readBodies, convexHullPositions), own = tree.joints.find(j => j.child === end)?.origin ?? [0, 0, 0];
  const hull = links.find(l => l.link === end)?.hull; let tool: number[] | undefined, far = -1;
  if (hull) for (let i = 0; i < hull.length; i += 3) { const d = Math.hypot(hull[i] - own[0], hull[i + 1] - own[1], hull[i + 2] - own[2]); if (d > far) { far = d; tool = [hull[i], hull[i + 1], hull[i + 2]]; } }
  return workspaceMap(tree, { link: end, samples: n, h, ...(tool ? { tool } : {}), ...(free ? { links } : {}) });
}
export function workspaceSampleProblem(n: number): string | null {
  return Number.isInteger(n) && n >= 100 && n <= 200000 ? null : 'Enter a whole number from 100 to 200000.';
}
interface Props {
  tree: JointTree;
  readBodies: ReadBodies;
  ready: boolean;
  workspace: WorkspaceMap | null;
  onChange(workspace: WorkspaceMap | null): void;
  fileName: string;
  onNotice(notice: FriendlyError): void;
  engine?: EngineClient;
  onInsertBracketDraft?(draft: ServoBracketDraft): void;
}
/** Workspace controls and evidence, composed into the live joints card without subscribing to the pose. */
export function RobotWorkspacePanel({ tree, readBodies, ready, workspace, onChange, fileName, onNotice, engine, onInsertBracketDraft }: Props) {
  const locale = useStudioLocale();
  const [wsN, setWsN] = useState(20000), [wsH, setWsH] = useState(10), [wsFree, setWsFree] = useState(false);
  const [servoCategory, setServoCategory] = useState<'all' | HobbyServoSpec['category']>('all');
  const [servoId, setServoId] = useState(HOBBY_SERVO_CATALOG[0]?.id ?? '');
  const [bracketWall, setBracketWall] = useState(String(SERVO_BRACKET_WALL_BOUNDS.default));
  const [bracketClearance, setBracketClearance] = useState(String(SERVO_BRACKET_CLEARANCE_BOUNDS.default));
  const [servoError, setServoError] = useState<string | null>(null);
  const [servoStatus, setServoStatus] = useState<string | null>(null);
  const filteredServos = filterServoCatalog(
    servoCategory === 'all' ? {} : { category: servoCategory },
    locale,
  );
  const handleInsertServoBracket = () => {
    const result = buildServoBracketDraftResult(
      servoId,
      {
        wallThicknessMm: Number(bracketWall),
        clearanceMm: Number(bracketClearance),
      },
      locale,
    );
    if (!result.ok) {
      setServoError(result.error);
      setServoStatus(null);
      onNotice({ title: t(locale, 'servoCatalog.error.bracketFailedTitle'), hint: result.error, detail: '' });
      return;
    }
    setServoError(null);
    setServoStatus(
      t(locale, 'servoCatalog.insertedNotice', {
        partName: result.draft.partName,
        width: result.draft.widthMm,
        depth: result.draft.depthMm,
        height: result.draft.heightMm,
        mountFace: result.draft.suggestedMountFace,
      }),
    );
    onInsertBracketDraft?.(result.draft);
  };
  const [busy, setBusy] = useState(false);
  const reqRef = useRef(0);
  const sampleHelp = useId(), sampleProblem = workspaceSampleProblem(wsN);
  const map = () => {
    // Repeat admission at the action boundary; invalid edits retain the previous map.
    if (workspaceSampleProblem(wsN) || !Number.isFinite(wsH) || wsH <= 0) return;
    const end = workspaceEndLink(tree); // Keep tree selection outside the existing mapping refusal boundary.
    if (engine) {
      const reqId = ++reqRef.current;
      setBusy(true);
      const partMeshes = collectRobotPartMeshes(tree, readBodies);
      void engine.robotWorkspace({ tree, partMeshes, samples: wsN, h: wsH, contactFree: wsFree, endLink: end }).then(reply => {
        if (reqRef.current !== reqId) return;
        setBusy(false);
        if ('error' in reply) {
          if (reply.error !== 'stopped') onNotice({ title: 'Workspace not mapped', hint: reply.error.replace(/^\[[A-Z_]+\] /, ''), detail: '' });
          return;
        }
        onChange(reply.workspace);
      });
      return;
    }
    try { onChange(mapRobotWorkspace(tree, readBodies, wsN, wsH, wsFree, end)); }
    catch (e) { onNotice({ title: 'Workspace not mapped', hint: e instanceof Error ? e.message.replace(/^\[[A-Z_]+\] /, '') : String(e), detail: '' }); }
  };
  const summary = workspace ? `Workspace of ${workspace.samples} poses${workspace.excluded ? ` (${workspace.excluded} in self-contact left out)` : ''}: ${workspace.voxels.length} voxels of ${workspace.h} mm, reach ${workspace.reach.toFixed(1)} mm, best manipulability ${Math.max(0, ...workspace.voxels.map(v => v.w)).toExponential(3)}` : null;
  const download = () => workspace && downloadBytes(new TextEncoder().encode(JSON.stringify(workspace)), `${fileName}-workspace.json`, 'application/json');
  return <>
      {tree.joints.some(j => j.type !== 'fixed') && <div className="flex flex-wrap items-center gap-x-2 gap-y-1 py-0.5 text-[11px] [&>label]:inline-flex [&>label]:items-center [&>label]:gap-1 [&>label]:whitespace-nowrap" aria-label="Workspace">
        <label>N <Input type="number" aria-label="Workspace samples" min={100} max={200000} step={1} aria-invalid={!!sampleProblem} aria-describedby={sampleProblem ? sampleHelp : undefined} value={wsN} onChange={e => setWsN(Number(e.target.value))} style={{ width: 70 }} /></label>
        <label> h <Input type="number" aria-label="Workspace voxel" min={0.5} step={1} value={wsH} onChange={e => setWsH(Number(e.target.value))} style={{ width: 48 }} /> mm</label>
        <label title="Leave out poses where two links interpenetrate (RM6's exact test): slower"> <input type="checkbox" className={TICK} aria-label="Workspace contact-free" checked={wsFree} onChange={e => setWsFree(e.target.checked)} /> contact-free</label>
        <Button variant="ghost" aria-label="Map workspace" disabled={!ready || busy || !!sampleProblem || !Number.isFinite(wsH) || wsH <= 0} title="The positions the end link's joint point reaches over the joints' ranges, coloured by manipulability" onClick={() => map()}>{busy ? 'Mapping…' : 'Workspace'}</Button></div>}
      {sampleProblem && <div id={sampleHelp} role="status" className="text-[11px] text-destructive">{sampleProblem}</div>}
      {workspace && <div className="kv muted" role="status" aria-label="Workspace summary">{summary} <Button variant="ghost" aria-label="Download workspace" onClick={download}>JSON</Button><Button variant="ghost" aria-label="Hide workspace" onClick={() => onChange(null)}>Hide</Button></div>}
      <div className="mt-1 flex flex-col gap-1 border-t border-[var(--line-soft)] pt-1.5 text-[11px]" role="group" aria-label={t(locale, 'servoCatalog.heading')}>
        <div className="flex flex-wrap items-center justify-between gap-1">
          <span className="font-medium text-[var(--fg)]">{t(locale, 'servoCatalog.heading')}</span>
          <NativeSelect
            className="h-6 w-28 text-[11px]"
            aria-label={t(locale, 'servoCatalog.heading')}
            value={servoCategory}
            onChange={e => {
              const nextCategory = e.target.value as 'all' | HobbyServoSpec['category'];
              setServoCategory(nextCategory);
              const nextList = filterServoCatalog(nextCategory === 'all' ? {} : { category: nextCategory }, locale);
              if (nextList.length > 0 && !nextList.some(s => s.id === servoId)) setServoId(nextList[0].id);
            }}
          >
            <option value="all">{t(locale, 'servoCatalog.filterAll')}</option>
            <option value="micro">{t(locale, 'servoCatalog.filterMicro')}</option>
            <option value="standard">{t(locale, 'servoCatalog.filterStandard')}</option>
            <option value="high-torque">{t(locale, 'servoCatalog.filterHighTorque')}</option>
          </NativeSelect>
        </div>
        {filteredServos.length === 0 ? (
          <div className="text-[11px] text-[var(--muted)]">{t(locale, 'servoCatalog.empty')}</div>
        ) : (
          <NativeSelect
            className="h-6 w-full text-[11px]"
            aria-label={t(locale, 'servoCatalog.heading')}
            value={servoId}
            onChange={e => setServoId(e.target.value)}
          >
            {filteredServos.map(servo => (
              <option key={servo.id} value={servo.id}>
                {servo.label} ({servo.stallTorqueKgCm} kg·cm)
              </option>
            ))}
          </NativeSelect>
        )}
        <div className="flex flex-wrap items-center gap-1.5">
          <label className="inline-flex items-center gap-1">
            <span>{t(locale, 'servoCatalog.wallThickness')}</span>
            <Input
              type="number"
              className="h-6 w-16 text-right text-[11px]"
              step="any"
              aria-label={t(locale, 'servoCatalog.wallThickness')}
              value={bracketWall}
              onChange={e => setBracketWall(e.target.value)}
            />
          </label>
          <label className="inline-flex items-center gap-1">
            <span>{t(locale, 'servoCatalog.clearance')}</span>
            <Input
              type="number"
              className="h-6 w-16 text-right text-[11px]"
              step="any"
              aria-label={t(locale, 'servoCatalog.clearance')}
              value={bracketClearance}
              onChange={e => setBracketClearance(e.target.value)}
            />
          </label>
          <Button
            variant="outline"
            size="xs"
            disabled={filteredServos.length === 0}
            onClick={handleInsertServoBracket}
          >
            {t(locale, 'servoCatalog.insertBracket')}
          </Button>
        </div>
        {servoError && <div role="status" className="text-[11px] text-destructive">{servoError}</div>}
        {servoStatus && <div role="status" className="text-[11px] text-[var(--muted)]">{servoStatus}</div>}
      </div>
  </>;
}
