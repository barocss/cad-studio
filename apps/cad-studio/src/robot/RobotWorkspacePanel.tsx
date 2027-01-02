import { useId, useRef, useState } from 'react';
import { convexHullPositions } from './robotConvexHull';
import type { BodyResult } from '@barocss/cad-model/engine';
import type { PartInstance } from '@barocss/cad-model/doc';
import { BASE } from '@barocss/cad-model/assembly';
import type { Joint, JointSettings, JointTree } from '@barocss/cad-model/robot';
import { sweepLinks } from '@barocss/cad-model/robot';
import { workspaceMap, type WorkspaceMap } from '@barocss/cad-model/robot';
import type { FriendlyError } from '@barocss/cad-model/engine';
import { collectRobotPartMeshes, type EngineClient } from '../engine/client';
import { downloadBytes } from '../ui/files';
import { TICK } from '../ui/panelStyles';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useStudioLocale } from '../i18n/StudioLocaleContext';
import { t, type StudioLocale } from '../i18n/studioI18n';
import { stripInternalAssemblyLabelSuffix } from '../assembly/instanceDisplayLabels';
import {
  buildServoBracketDraftResult,
  filterServoCatalog,
  findServoById,
  HOBBY_SERVO_CATALOG,
  localizeServoLabel,
  SERVO_BRACKET_CLEARANCE_BOUNDS,
  SERVO_BRACKET_WALL_BOUNDS,
  servoSpecToJointSettings,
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
export function workspaceSampleProblem(n: number, locale: StudioLocale = 'en'): string | null {
  return Number.isInteger(n) && n >= 100 && n <= 200000 ? null : t(locale, 'robot.workspace.sampleRangeError');
}

function jointAxisLabel(a: readonly number[]): string {
  const k = a.findIndex(x => Math.abs(Math.abs(x) - 1) < 1e-9);
  return k >= 0 ? `${a[k]! < 0 ? '−' : '+'}${'XYZ'[k]}` : '';
}

/** Formats a joint key as a human-readable part-pair + axis label so internal IDs (inst1~inst2, p1~p2#2) never leak into UI (#1807, #1815). */
export function formatJointDisplayLabel(
  joint: Pick<Joint, 'key' | 'parent' | 'child' | 'type' | 'axis'>,
  tree: JointTree,
  instances: readonly PartInstance[] = [],
  locale: StudioLocale = 'en',
): string {
  const fallbackPartWord = t(locale, 'assemble.instance.unnamedPart');
  const linkName = (id: string): string => {
    if (id === BASE) return t(locale, 'jointsPanel.basePart');
    const link = tree.links.find(l => l.id === id);
    if (link?.part === null) return t(locale, 'jointsPanel.intermediateLink');
    const raw = link?.name ?? instances.find(i => i.id === id)?.name ?? id;
    return stripInternalAssemblyLabelSuffix(raw, fallbackPartWord);
  };
  const typeLabel = t(locale, `jointsPanel.type.${joint.type}` as Parameters<typeof t>[1]);
  const axis = joint.type !== 'fixed' ? jointAxisLabel(joint.axis) : '';
  const suffix = axis ? `${typeLabel} ${axis}` : typeLabel;
  return `${linkName(joint.parent)} → ${linkName(joint.child)} (${suffix})`;
}

const NO_LIMITS_RE = /^(?:slide|prismatic|revolute|continuous|joint)\s+([^\s:]+)\s+has no limits(?::\s*its range is not known)?\.?$/i;

/** Localizes raw kernel workspace mapping errors and replaces internal joint IDs (e.g. `p1~p2#1`) with human-readable labels (#1807). */
export function localizeWorkspaceError(
  raw: string,
  tree: JointTree,
  instances: readonly PartInstance[] = [],
  locale: StudioLocale = 'en',
): string {
  const cleaned = raw.replace(/^\[[A-Z_]+\]\s*/, '').trim();
  const match = NO_LIMITS_RE.exec(cleaned);
  if (match) {
    const jointKey = match[1]!;
    const joint = tree.joints.find(j => j.key === jointKey);
    const label = joint ? formatJointDisplayLabel(joint, tree, instances, locale) : jointKey;
    return t(locale, 'robot.workspace.noLimitsError', { joint: label });
  }
  return cleaned;
}

interface Props {
  tree: JointTree;
  instances?: readonly PartInstance[];
  readBodies: ReadBodies;
  ready: boolean;
  workspace: WorkspaceMap | null;
  onChange(workspace: WorkspaceMap | null): void;
  fileName: string;
  onNotice(notice: FriendlyError): void;
  engine?: EngineClient;
  onInsertBracketDraft?(draft: ServoBracketDraft): boolean | void;
  onApplyServoToJoint?(jointKey: string, settings: JointSettings, servo: HobbyServoSpec): boolean | void;
}
/** Workspace controls and evidence, composed into the live joints card without subscribing to the pose. */
export function RobotWorkspacePanel({ tree, instances = [], readBodies, ready, workspace, onChange, fileName, onNotice, engine, onInsertBracketDraft, onApplyServoToJoint }: Props) {
  const locale = useStudioLocale();
  const [wsN, setWsN] = useState(20000), [wsH, setWsH] = useState(10), [wsFree, setWsFree] = useState(false);
  const [servoCategory, setServoCategory] = useState<'all' | HobbyServoSpec['category']>('all');
  const [servoId, setServoId] = useState(HOBBY_SERVO_CATALOG[0]?.id ?? '');
  const revoluteJoints = tree.joints.filter(j => (j.type === 'revolute' || j.type === 'continuous') && !j.mimic);
  const [targetJointKey, setTargetJointKey] = useState<string>(() => revoluteJoints[0]?.key ?? '');
  const activeTargetJointKey = revoluteJoints.some(j => j.key === targetJointKey)
    ? targetJointKey
    : (revoluteJoints[0]?.key ?? '');
  const [bracketWall, setBracketWall] = useState(String(SERVO_BRACKET_WALL_BOUNDS.default));
  const [bracketClearance, setBracketClearance] = useState(String(SERVO_BRACKET_CLEARANCE_BOUNDS.default));
  const [servoError, setServoError] = useState<string | null>(null);
  const [servoStatus, setServoStatus] = useState<string | null>(null);
  const filteredServos = filterServoCatalog(
    servoCategory === 'all' ? {} : { category: servoCategory },
    locale,
  );
  const applyServoLimits = (selectedServoId: string, jointKey: string) => {
    const servo = findServoById(selectedServoId);
    if (!servo || !jointKey || !onApplyServoToJoint) return;
    const settings = servoSpecToJointSettings(servo);
    const accepted = onApplyServoToJoint(jointKey, settings, servo);
    if (accepted !== false) {
      setServoError(null);
      const targetJoint = tree.joints.find(j => j.key === jointKey);
      const jointLabel = targetJoint ? formatJointDisplayLabel(targetJoint, tree, instances, locale) : jointKey;
      setServoStatus(
        t(locale, 'servoCatalog.appliedNotice', {
          servo: localizeServoLabel(servo, locale),
          joint: jointLabel,
          lower: settings.lower ?? -90,
          upper: settings.upper ?? 90,
          effort: settings.effort ?? 0,
          velocity: settings.velocity ?? 0,
        }),
      );
    }
  };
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
    const inserted = onInsertBracketDraft?.(result.draft);
    if (inserted === false) return;
    setServoError(null);
    setServoStatus(
      t(locale, 'servoCatalog.insertedSolidHint', {
        partName: result.draft.partName,
        width: result.draft.widthMm,
        depth: result.draft.depthMm,
        height: result.draft.heightMm,
      }),
    );
  };
  const [busy, setBusy] = useState(false);
  const reqRef = useRef(0);
  const sampleHelp = useId(), sampleProblem = workspaceSampleProblem(wsN, locale);
  const map = () => {
    // Repeat admission at the action boundary; invalid edits retain the previous map.
    if (workspaceSampleProblem(wsN, locale) || !Number.isFinite(wsH) || wsH <= 0) return;
    const end = workspaceEndLink(tree); // Keep tree selection outside the existing mapping refusal boundary.
    if (engine) {
      const reqId = ++reqRef.current;
      setBusy(true);
      const partMeshes = collectRobotPartMeshes(tree, readBodies);
      void engine.robotWorkspace({ tree, partMeshes, samples: wsN, h: wsH, contactFree: wsFree, endLink: end }).then(reply => {
        if (reqRef.current !== reqId) return;
        setBusy(false);
        if ('error' in reply) {
          if (reply.error !== 'stopped') onNotice({ title: t(locale, 'robot.workspace.notMappedTitle'), hint: localizeWorkspaceError(reply.error, tree, instances, locale), detail: '' });
          return;
        }
        onChange(reply.workspace);
      });
      return;
    }
    try { onChange(mapRobotWorkspace(tree, readBodies, wsN, wsH, wsFree, end)); }
    catch (e) { onNotice({ title: t(locale, 'robot.workspace.notMappedTitle'), hint: localizeWorkspaceError(e instanceof Error ? e.message : String(e), tree, instances, locale), detail: '' }); }
  };
  const summary = workspace
    ? t(locale, workspace.excluded ? 'robot.workspace.summaryExcluded' : 'robot.workspace.summary', {
        samples: workspace.samples,
        excluded: workspace.excluded ?? 0,
        voxels: workspace.voxels.length,
        h: workspace.h,
        reach: workspace.reach.toFixed(1),
        manip: Math.max(0, ...workspace.voxels.map(v => v.w)).toExponential(3),
      })
    : null;
  const download = () => workspace && downloadBytes(new TextEncoder().encode(JSON.stringify(workspace)), `${fileName}-workspace.json`, 'application/json');
  return <>
      {tree.joints.some(j => j.type !== 'fixed') && <div className="flex flex-wrap items-center gap-x-2 gap-y-1 py-0.5 text-[11px] [&>label]:inline-flex [&>label]:items-center [&>label]:gap-1 [&>label]:whitespace-nowrap" aria-label={t(locale, 'rws.aria.panel')}>
        <label title={t(locale, 'rws.tip.samples')}>N <Input type="number" aria-label={t(locale, 'robot.workspace.samplesAria')} min={100} max={200000} step={1} aria-invalid={!!sampleProblem} aria-describedby={sampleProblem ? sampleHelp : undefined} value={wsN} onChange={e => setWsN(Number(e.target.value))} style={{ width: 70 }} /></label>
        <label title={t(locale, 'rws.tip.voxel')}> h <Input type="number" aria-label={t(locale, 'rws.aria.voxel')} min={0.5} step={1} value={wsH} onChange={e => setWsH(Number(e.target.value))} style={{ width: 48 }} /> mm</label>
        <label title={t(locale, 'rws.tip.contactFree')} className="inline-flex items-center gap-1.5"> <Checkbox aria-label={t(locale, 'rws.aria.contactFree')} checked={wsFree} onCheckedChange={checked => setWsFree(checked)} /> {t(locale, 'robot.workspace.contactFree')}</label>
        <Button variant="ghost" aria-label={t(locale, 'rws.aria.map')} disabled={!ready || busy || !!sampleProblem || !Number.isFinite(wsH) || wsH <= 0} title={t(locale, 'rws.tip.map')} onClick={() => map()}>{busy ? t(locale, 'robot.workspace.mapping') : t(locale, 'robot.workspace.run')}</Button></div>}
      {sampleProblem && <div id={sampleHelp} role="status" className="text-[11px] text-destructive">{sampleProblem}</div>}
      {workspace && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 py-0.5 text-[11px] text-muted-foreground" role="status" aria-label={t(locale, 'rws.aria.summary')}>
          <span className="min-w-0 leading-snug">{summary}</span>
          <div className="flex shrink-0 flex-wrap items-center gap-1">
            <Button variant="ghost" size="xs" className="shrink-0 whitespace-nowrap" aria-label={t(locale, 'rws.aria.download')} onClick={download}>{t(locale, 'robot.workspace.exportJson')}</Button>
            <Button variant="ghost" size="xs" className="shrink-0 whitespace-nowrap" aria-label={t(locale, 'rws.aria.hide')} onClick={() => onChange(null)}>{t(locale, 'robot.workspace.hide')}</Button>
          </div>
        </div>
      )}
      <div className="mt-1 flex flex-col gap-1 border-t border-[var(--line-soft)] pt-1.5 text-[11px]" role="group" aria-label={t(locale, 'servoCatalog.heading')}>
        <div className="flex flex-wrap items-center justify-between gap-1">
          <span className="font-medium text-[var(--fg)]">{t(locale, 'servoCatalog.heading')}</span>
          <Select
            value={servoCategory}
            onValueChange={v => {
              const nextCategory = v as 'all' | HobbyServoSpec['category'];
              setServoCategory(nextCategory);
              const nextList = filterServoCatalog(nextCategory === 'all' ? {} : { category: nextCategory }, locale);
              if (nextList.length > 0 && !nextList.some(s => s.id === servoId)) setServoId(nextList[0].id);
            }}
          >
            <SelectTrigger className="h-6 w-28 text-[11px]" aria-label={t(locale, 'servoCatalog.heading')} size="sm">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all" className="text-[11px]">{t(locale, 'servoCatalog.filterAll')}</SelectItem>
              <SelectItem value="micro" className="text-[11px]">{t(locale, 'servoCatalog.filterMicro')}</SelectItem>
              <SelectItem value="standard" className="text-[11px]">{t(locale, 'servoCatalog.filterStandard')}</SelectItem>
              <SelectItem value="high-torque" className="text-[11px]">{t(locale, 'servoCatalog.filterHighTorque')}</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {filteredServos.length === 0 ? (
          <div className="text-[11px] text-[var(--muted)]">{t(locale, 'servoCatalog.empty')}</div>
        ) : (
          <Select
            value={servoId}
            onValueChange={nextId => {
              setServoId(nextId);
              if (activeTargetJointKey && onApplyServoToJoint) {
                applyServoLimits(nextId, activeTargetJointKey);
              }
            }}
          >
            <SelectTrigger className="h-6 w-full text-[11px]" aria-label={t(locale, 'servoCatalog.heading')} data-servo-catalog-select="true" size="sm">
              <SelectValue>
                {(() => {
                  const selectedServo = filteredServos.find(s => s.id === servoId) ?? filteredServos[0];
                  return selectedServo
                    ? `${localizeServoLabel(selectedServo, locale)} (${selectedServo.stallTorqueKgCm} kg·cm · ${Math.round(60 / selectedServo.noLoadSpeedSecPer60Deg)} °/s)`
                    : undefined;
                })()}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              {filteredServos.map(servo => (
                <SelectItem key={servo.id} value={servo.id} className="text-[11px]">
                  {localizeServoLabel(servo, locale)} ({servo.stallTorqueKgCm} kg·cm · {Math.round(60 / servo.noLoadSpeedSecPer60Deg)} °/s)
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        {revoluteJoints.length > 0 && onApplyServoToJoint && (
          <div className="flex flex-wrap items-center gap-1">
            <Select
              value={activeTargetJointKey}
              onValueChange={v => setTargetJointKey(v)}
            >
              <SelectTrigger className="h-6 min-w-0 flex-1 text-[11px]" aria-label={t(locale, 'servoCatalog.targetJoint')} data-servo-target-joint="true" size="sm">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {revoluteJoints.map(j => (
                  <SelectItem key={j.key} value={j.key} className="text-[11px]">{formatJointDisplayLabel(j, tree, instances, locale)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button
              type="button"
              variant="secondary"
              size="xs"
              data-servo-apply-limits="true"
              disabled={!activeTargetJointKey || filteredServos.length === 0}
              onClick={() => applyServoLimits(servoId, activeTargetJointKey)}
            >
              {t(locale, 'servoCatalog.applyLimits')}
            </Button>
          </div>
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
            data-servo-insert-bracket="true"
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
