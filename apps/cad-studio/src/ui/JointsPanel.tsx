import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { PartInstance } from '@barocss/cad-model/doc';
import { BASE } from '@barocss/cad-model/assembly';
import type { Joint, JointTree, JointType } from '@barocss/cad-model/robot';
import { jointSettingsOut } from '@barocss/cad-model/robot';
import { sliderRange } from '@barocss/cad-model/robot';
import type { LinkInertia } from '@barocss/cad-model/robot';
import type { JointSettings } from '@barocss/cad-model/robot';
import { CONTROL, FIELD, TICK } from './panelStyles';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
import { StatusPill } from '@/components/ui/status-pill';
import {
  formatTimeScaleBadge,
  formatTimeScaleMultiplier,
  PLAYBACK_TIME_SCALES,
  shouldShowTimeScaleBadge,
} from '../viewport/playbackTimeScale';
import type {
  PlaybackMetricBinding,
  PlaybackMetricSourceCatalog,
} from '../viewport/playbackMetricOverlay';
import { PlaybackMetricBindingsPopover } from './PlaybackMetricBindingsPopover';
import { useStudioT } from '../i18n/StudioLocaleContext';
import {
  jointLimitEditorInitialDraft,
  jointLimitUnitsFor,
  validateJointLimitDraft,
  type JointLimitDraft,
  type JointLimitValidationErrorCode,
} from '../assembly/jointLimitEditor';
import { localizeJointProblemMessage, localizeLinkMassIssueMessage } from '../assembly/mateUx';
import { checkDofParity, preflightDraftMotionLimits } from '../robotics/motionPreflight';

const axisText = (a: readonly number[]) => { const k = a.findIndex(x => Math.abs(Math.abs(x) - 1) < 1e-9); return k >= 0 ? `${a[k] < 0 ? '−' : '+'}${'XYZ'[k]}` : `[${a.map(x => x.toFixed(3)).join(', ')}]`; };
// (Conventions §2: a turning joint's range in degrees and its velocity in °/s, a slide's in mm and mm/s; each number to 4 significant figures.)
const sig4 = (v: number) => { const t = Number(v.toPrecision(4)); return Object.is(t, -0) ? 0 : t; };
const limitText = (raw: NonNullable<JointTree['joints'][number]['limit']>, type: JointType) => {
  const l = jointSettingsOut(type, raw), slide = type === 'prismatic';
  return [l.lower !== undefined && l.upper !== undefined ? (slide ? `${sig4(l.lower)} … ${sig4(l.upper)} mm` : `${sig4(l.lower)}° … ${sig4(l.upper)}°`) : '', l.effort !== undefined ? `${sig4(l.effort)} ${slide ? 'N' : 'N·mm'}` : '', l.velocity !== undefined ? `${sig4(l.velocity)} ${slide ? 'mm/s' : '°/s'}` : ''].filter(Boolean).join(' · ');
};

/** A gear pair at the pose shown: its phase against home, its backlash (RM2). */
export interface GearLine { leader: string; follower: string; multiplier: number; held: boolean; backlash: number }
const DEG = 180 / Math.PI;
/** One decimal, a rounding of zero shown as 0.0 (not −0.0). */
/** A torque or force to 4 significant figures, a rounding of zero as 0. */
const fmtTorque = (v: number) => (Math.abs(v) < 1e-12 ? '0' : Number(v.toPrecision(4)).toString());
const mm1 = (v: number) => { const t = v.toFixed(1); return t === '-0.0' ? '0.0' : t; };
const fix3 = (v: number) => { const t = v.toFixed(3); return t === '-0.000' ? '0.000' : t; };
/** The motion played (RS2): the time shown and the motion's length (s), play state, loop, speed, and a contact reached. */
export interface MotionReadout { t: number; duration: number; playing: boolean; loop: boolean; speed: number; contact: string | null }
export interface MotionControls {
  onPlay(): void; onPause(): void; onTime(t: number): void; onLoop(on: boolean): void; onSpeed(speed: number): void;
  /** The document's saved motions by name, the one chosen (null: the draft), and saving the draft under a name. */
  saved: readonly string[]; choice: string | null; onChoose(name: string | null): void; onSave(name: string): void;
  /** A WebM of the motion at its own timing (RS2), and whether one is being recorded. */
  onExportVideo?(): void; exporting?: boolean;
  includeTimeScaleOverlay?: boolean;
  onIncludeTimeScaleOverlay?(include: boolean): void;
  metricBindings?: readonly PlaybackMetricBinding[];
  onMetricBindingsChange?(next: PlaybackMetricBinding[]): void;
  metricSources?: PlaybackMetricSourceCatalog;
}
const SPEEDS = PLAYBACK_TIME_SCALES;
/** A frame as the card reads it out (O12). */
export interface FrameReadout { name: string; link: string; kind?: 'tool' | 'sensor'; o: readonly number[]; z: readonly number[] }

/**
 * The assembly as a robot (RM1): the base link, the joints the mates make, loops, gear couplings and what blocks a link;
 * and (RM2) a slider a moving joint to pose it — degrees for a turn, mm for a slide — Home, and one joint played back
 * and forth. A follower moves with its leader (no slider of its own). The pose is a preview: nothing is saved.
 */
export function JointsPanel({ tree, instances, onBase, values, onValue, onHome, playing, onPlay, gears, frames, links, onExportUrdf, onExportMjcf, onCheckPath, path, ready = true, holding, waypoints = 0, onAddWaypoint, onClearWaypoints, workspacePanel, onExportSdf, onExportUsd, motion, motionControls, onEditLimit, solverDof }: {
  tree: JointTree; instances: PartInstance[]; onBase(base: string): void;
  values: Record<string, number>; onValue(key: string, v: number): void; onHome(): void; playing: string | null; onPlay(key: string | null): void; gears: GearLine[];
  /** Each link's mass properties (RM3), in its link frame. */
  links?: LinkInertia[];
  /** Writes the robot as URDF (RM4), a zip of robot.urdf and its meshes. */
  onExportUrdf?(): void;
  /** Writes the robot as a MuJoCo MJCF model (RM5), a zip of robot.xml and its meshes. */
  onExportMjcf?(): void;
  /** Writes the robot as SDF 1.11 (RM9c), a zip of robot.sdf and its meshes; and as a USD stage (UsdPhysics), one .usda. */
  onExportSdf?(): void; onExportUsd?(): void;
  /** Sweeps the path from the solved pose through the waypoints to the sliders' (RM6, RM9a: timed, its time of impact); the result to show. */
  onCheckPath?(): void;
  /** The waypoints recorded (RM9a), and recording one at the pose shown, or clearing them. */
  waypoints?: number; onAddWaypoint?(): void; onClearWaypoints?(): void;
  /** Domain-owned workspace controls, kept outside the live pose subscription. */
  workspacePanel?: ReactNode;
  path?: { text: string; contact: boolean; /** #2229: the sweep ran out of its sample budget: not certified, not a collision. */ uncertified?: boolean } | null;
  /** Every part evaluated: the masses, exports and the path check wait until then. */
  ready?: boolean;
  /** Each joint's static gravity torque (N·m) or force (N) at the pose shown (RD1). */
  holding?: Record<string, number>;
  /** The tool and sensor frames (O12) at the pose shown: each one's origin (mm) and its Z axis, in the assembly's coordinates. */
  frames?: FrameReadout[];
  /** The motion through the waypoints (RS2), when there is one to play, and its controls. */
  motion?: MotionReadout | null; motionControls?: MotionControls;
  /** Saves (or clears, when null) per-joint limits/velocity/effort in user units into `doc.robot.joints`. */
  onEditLimit?: (key: string, settings: JointSettings | null) => boolean | void;
  /** Optional solver DOF count for parity display alongside movable joints. */
  solverDof?: number;
}) {
  const t = useStudioT();
  const [massesOpen, setMassesOpen] = useState(false);
  const [homeReset, setHomeReset] = useState(0);
  const [editingLimitKey, setEditingLimitKey] = useState<string | null>(null);
  const massLinks = links?.filter(l => l.part !== null) ?? [];
  const movableJoints = tree.joints.filter(j => j.type !== 'fixed' && !j.mimic);
  const estimatedTreeDof = (() => {
    if (tree.loops.length === 0) return movableJoints.length;
    const allRevolute = movableJoints.length > 0 && movableJoints.every(j => j.type !== 'prismatic');
    let planarParallel = allRevolute;
    if (planarParallel && movableJoints.length > 1) {
      const a0 = movableJoints[0]!.axis;
      const len0 = Math.hypot(a0[0] ?? 0, a0[1] ?? 0, a0[2] ?? 0) || 1;
      for (let i = 1; i < movableJoints.length; i++) {
        const ai = movableJoints[i]!.axis;
        const leni = Math.hypot(ai[0] ?? 0, ai[1] ?? 0, ai[2] ?? 0) || 1;
        const dot = ((a0[0] ?? 0) * (ai[0] ?? 0) + (a0[1] ?? 0) * (ai[1] ?? 0) + (a0[2] ?? 0) * (ai[2] ?? 0)) / (len0 * leni);
        if (Math.abs(dot) < 0.999) {
          planarParallel = false;
          break;
        }
      }
    }
    return Math.max(0, movableJoints.length - (planarParallel ? 2 : 3) * tree.loops.length);
  })();
  const dofParity = checkDofParity(estimatedTreeDof, solverDof ?? estimatedTreeDof);
  const draftLimitPreflight = preflightDraftMotionLimits(
    movableJoints.map(j => ({ jointId: j.key, min: j.limit?.lower, max: j.limit?.upper })),
  );
  const name = (link: string) => (link === BASE ? t('jointsPanel.basePart') : tree.links.find(l => l.id === link)?.name ?? instances.find(i => i.id === link)?.name ?? link);
  return (
    <aside className="card props" aria-label="Joints">
      <div className="card-title flex items-center justify-between gap-1">
        <span>{t('jointsPanel.title')} <span className="muted">{tree.joints.length || ''}</span></span>
        {movableJoints.length > 0 && (
          <span
            className="muted font-mono text-[10px]"
            data-joints-dof={dofParity.canonicalDof}
            data-joints-dof-parity={dofParity.matches ? 'aligned' : 'mismatch'}
          >
            {t('jointsPanel.dofReadout', { dof: dofParity.canonicalDof })}
          </span>
        )}
      </div>
      <p className="muted py-0.5 text-[11px]">{t('jointsPanel.previewNote')}</p>
      <label className={FIELD}><span>{t('jointsPanel.baseLink')}</span>
        <NativeSelect className={CONTROL} aria-label="Base link" value={tree.base} onChange={e => onBase(e.target.value)}>
          <option value={BASE}>{t('jointsPanel.basePart')}</option>
          {instances.map(i => <option key={i.id} value={i.id}>{i.name}</option>)}
        </NativeSelect></label>
      {tree.joints.map(j => {
        const r = sliderRange(j), turn = j.type !== 'prismatic', v = values[j.key] ?? 0, shown = turn ? v * DEG : v;
        const limitOpen = editingLimitKey === j.key;
        return (
          <div key={j.key} aria-label={`Joint ${j.key}`} title={`mates ${j.mates.join(', ') || 'none'}`}>
            <div className="kv gap-2">
              <span className="min-w-0 truncate">{name(j.parent)} → {name(j.child)}</span>
              <div className="flex shrink-0 items-center gap-1">
                <b className="shrink-0 whitespace-nowrap">{t(`jointsPanel.type.${j.type}` as const)}{j.type !== 'fixed' ? ` ${axisText(j.axis)}` : ''}</b>
                {onEditLimit && j.type !== 'fixed' && (
                  <Button
                    type="button"
                    variant={limitOpen ? 'secondary' : 'ghost'}
                    size="xs"
                    className="h-5 px-1.5 text-[10.5px]"
                    aria-label={`Edit limits for joint ${j.key}`}
                    aria-expanded={limitOpen}
                    data-joint-limit-toggle={j.key}
                    onClick={() => setEditingLimitKey(prev => (prev === j.key ? null : j.key))}
                  >
                    {limitOpen ? t('jointsPanel.closeLimits') : t('jointsPanel.editLimits')}
                  </Button>
                )}
              </div>
            </div>
            {(j.mimic || j.limit) && (
              <div className="muted text-[11px] leading-snug" data-joint-limit-summary={j.key}>
                {j.mimic ? (j.cam ? `follows ${j.mimic.joint} on its cam (${j.cam.mate})` : `follows ${j.mimic.joint} ×${j.mimic.multiplier.toFixed(4)}`) : null}
                {j.mimic && j.limit ? ' · ' : null}
                {j.limit ? limitText(j.limit, j.type) : null}
              </div>
            )}
            {onEditLimit && j.type !== 'fixed' && limitOpen && (
              <JointLimitEditor
                joint={j}
                onSave={settings => {
                  const accepted = onEditLimit(j.key, settings);
                  if (accepted !== false) setEditingLimitKey(null);
                }}
                onCancel={() => setEditingLimitKey(null)}
              />
            )}
            {holding && j.type !== 'fixed' && <div className="kv muted" aria-label={`Joint ${j.key} holding`}>{t('jointsPanel.holdingGravity', { value: fmtTorque((holding[j.key] ?? 0) * (turn ? 1000 : 1)), unit: turn ? 'N·mm' : 'N' })}</div>}
            {j.type !== 'fixed' && !j.mimic && <div className={FIELD} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <input type="range" aria-label={`Joint ${j.key} value`} min={r.min} max={r.max} step="any" value={v} style={{ flex: 1 }}
                onChange={e => onValue(j.key, snapJointSliderValue(Number(e.target.value), turn, r.min, r.max))} />
              <span className="muted" style={{ minWidth: 64, textAlign: 'right' }}>{shown.toFixed(1)} {turn ? '°' : 'mm'}</span>
              <Button variant="ghost" aria-label={`Play joint ${j.key}`} onClick={() => onPlay(playing === j.key ? null : j.key)}>{playing === j.key ? '■' : '▶'}</Button>
            </div>}
            {j.type !== 'fixed' && !j.mimic && <JointPoseInput joint={j} value={v} playing={playing === j.key || Boolean(motion?.playing)} resetKey={homeReset} onValue={onValue} />}
            {j.mimic && <div className="kv muted">at {(turn ? (values[j.key] ?? 0) * DEG : values[j.key] ?? 0).toFixed(1)} {turn ? '°' : 'mm'}</div>}
          </div>
        );
      })}
      {/* (O12: each frame where the pose puts it — its origin and the way its Z axis points, the approach of a tool.) */}
      {frames?.map(f => <div key={f.name} className="py-0.5 text-[11px]" aria-label={`Frame ${f.name}`} title={`${f.kind ?? 'frame'} on ${name(f.link)}: origin in mm, its Z axis as a unit vector`}>
        <div className="truncate">{f.name} <span className="muted">{f.kind ?? 'frame'} · {name(f.link)}</span></div>
        <b className="mono flex flex-wrap justify-end gap-x-1 [&>span]:whitespace-nowrap"><span>({f.o.map(mm1).join(', ')})</span>{' '}<span>· Z ({f.z.map(v => fix3(v)).join(', ')})</span></b></div>)}
      {gears.map(g => <div key={g.follower} className="kv" aria-label={`Gear pair ${g.follower}`}>Gears <b>{g.leader} → {g.follower} ×{g.multiplier.toFixed(4)}</b> <span className={g.held ? 'muted' : 'hud-error'}>{g.held ? 'mesh held' : 'teeth out of phase'} · backlash {g.backlash.toFixed(3)} mm</span></div>)}
      {/* (RS2: the motion from home through the waypoints to the pose shown, played over time; a preview, nothing saved.) */}
      {motion && motionControls && <div className="flex flex-wrap items-center gap-x-2 gap-y-1 py-0.5 text-[11px]" aria-label="Motion">
        <NativeSelect className="w-full max-w-full truncate" aria-label="Motion choice" value={motionControls.choice ?? ''} onChange={e => motionControls.onChoose(e.target.value || null)} style={{ flexBasis: '100%' }}>
          <option value="">{t('jointsPanel.draftMotion')}</option>
          {motionControls.saved.map(n => <option key={n} value={n}>{n}</option>)}
        </NativeSelect>
        <Button variant="ghost" aria-label={motion.playing ? 'Pause motion' : 'Play motion'} disabled={!ready || !(motion.duration > 0)}
          title="Play the motion: from home through the waypoints to the pose shown, each move within the joints' velocity limits" onClick={motion.playing ? motionControls.onPause : motionControls.onPlay}>{motion.playing ? '⏸' : '▶'}</Button>
        <input type="range" aria-label="Motion time" min={0} max={motion.duration || 1} step="any" value={Math.min(motion.t, motion.duration)} disabled={!(motion.duration > 0)}
          style={{ flex: 1, minWidth: 80 }} onChange={e => motionControls.onTime(Number(e.target.value))} />
        <span className="muted" aria-label="Motion time readout" style={{ minWidth: 92, textAlign: 'right' }}>t {motion.t.toFixed(2)} / {motion.duration.toFixed(2)} s</span>
        <label className="inline-flex items-center gap-1"><input type="checkbox" className={TICK} aria-label="Loop motion" checked={motion.loop} onChange={e => motionControls.onLoop(e.target.checked)} /> {t('jointsPanel.loopMotion')}</label>
        <NativeSelect className={CONTROL} aria-label="Motion speed" data-playback-timescale-select="motion" value={String(motion.speed)} onChange={e => motionControls.onSpeed(Number(e.target.value))} style={{ width: 68 }}>
          {SPEEDS.map(v => <option key={v} value={String(v)}>{formatTimeScaleMultiplier(v)}</option>)}
        </NativeSelect>
        {shouldShowTimeScaleBadge(motion.speed) && (
          <StatusPill
            tone={motion.speed < 1 ? 'accent' : 'warn'}
            dot
            data-playback-timescale-badge={formatTimeScaleMultiplier(motion.speed)}
          >
            {formatTimeScaleBadge(motion.speed, t)}
          </StatusPill>
        )}
        {motionControls.onExportVideo && motionControls.onIncludeTimeScaleOverlay && (
          <label className="inline-flex items-center gap-1" title={t('playback.timeScale.exportOverlayTitle')}>
            <Checkbox
              aria-label={t('playback.timeScale.exportOverlayAria')}
              data-playback-timescale-overlay-toggle="motion"
              checked={motionControls.includeTimeScaleOverlay ?? true}
              onCheckedChange={motionControls.onIncludeTimeScaleOverlay}
            />
            {t('playback.timeScale.exportOverlay')}
          </label>
        )}
        {motionControls.onMetricBindingsChange && motionControls.metricSources && (
          <PlaybackMetricBindingsPopover
            surface="motion"
            bindings={motionControls.metricBindings ?? []}
            onChange={motionControls.onMetricBindingsChange}
            sources={motionControls.metricSources}
          />
        )}
        {motionControls.onExportVideo && <Button variant="secondary" size="sm" aria-label="Export motion video" disabled={!ready || !(motion.duration > 0) || motionControls.exporting}
          title="A WebM video of the motion from its start to its end, at its own timing (30 frames a second)" onClick={motionControls.onExportVideo}>{motionControls.exporting ? t('jointsPanel.recording') : t('jointsPanel.video')}</Button>}
        {motion.contact && <div className="hud-error basis-full" role="status" aria-label="Motion contact">{motion.contact}</div>}
        {motionControls.choice === null && !draftLimitPreflight.ok && (
          <div
            className="flex basis-full flex-wrap items-center justify-between gap-1 rounded border border-border/60 bg-muted/30 px-2 py-1 text-[11px]"
            role="status"
            data-motion-preflight-warning={draftLimitPreflight.code}
          >
            <span className="text-amber-700 dark:text-amber-300">
              {t('jointsPanel.preflight.limitsMissing', {
                joints: formatMissingLimitJoints(draftLimitPreflight.missingJointIds, tree.joints, name, key => t(key as Parameters<typeof t>[0])),
              })}
            </span>
            {onEditLimit && draftLimitPreflight.missingJointIds[0] && (
              <Button
                type="button"
                variant="secondary"
                size="xs"
                data-motion-preflight-jump="true"
                onClick={() => setEditingLimitKey(draftLimitPreflight.missingJointIds[0] ?? null)}
              >
                {t('jointsPanel.preflight.setLimits')}
              </Button>
            )}
          </div>
        )}
        {motionControls.choice === null && <MotionSave saved={motionControls.saved} disabled={!(motion.duration > 0)} onSave={motionControls.onSave} />}
      </div>}
      {path && <div className={path.contact || path.uncertified ? 'hud-error' : 'kv muted'} role="status" aria-label="Path check">{path.text}</div>}
      {workspacePanel}
      <div className="flex flex-wrap gap-1">{tree.joints.some(j => j.type !== 'fixed') && <Button variant="secondary" size="sm" aria-label="Joints home" onClick={() => { setHomeReset(previous => previous + 1); onHome(); }}>{t('jointsPanel.home')}</Button>}
        {onAddWaypoint && Object.values(values).some(v => v !== 0) && <Button variant="secondary" size="sm" aria-label="Add waypoint" title="Record this pose as a waypoint: Check path goes through the waypoints in order, then to the pose shown" onClick={onAddWaypoint}>{t('jointsPanel.addWaypoint')}</Button>}
        {onClearWaypoints && waypoints > 0 && <Button variant="secondary" size="sm" aria-label="Clear waypoints" onClick={onClearWaypoints}>{t('jointsPanel.clearWaypoints', { count: waypoints })}</Button>}
        {onCheckPath && (waypoints > 0 || Object.values(values).some(v => v !== 0)) && <Button variant="secondary" size="sm" aria-label="Check path" disabled={!ready} title="Sweep the timed path from the solved pose (through the waypoints) to this one for collisions between links: the time of impact, or the whole path certified" onClick={onCheckPath}>{t('jointsPanel.checkPath')}</Button>}
        {onExportUrdf && <Button variant="secondary" size="sm" aria-label="Export URDF" disabled={!ready} title={ready ? undefined : 'The parts are still being evaluated'} onClick={onExportUrdf}>{t('jointsPanel.exportUrdf')}</Button>}
        {onExportMjcf && <Button variant="secondary" size="sm" aria-label="Export MJCF" disabled={!ready} title={ready ? undefined : 'The parts are still being evaluated'} onClick={onExportMjcf}>{t('jointsPanel.exportMjcf')}</Button>}
        {onExportSdf && <Button variant="secondary" size="sm" aria-label="Export SDF" disabled={!ready} title={ready ? 'SDFormat 1.11 (Gazebo): links, inertia, meshes, joints, a loop as a ball joint' : 'The parts are still being evaluated'} onClick={onExportSdf}>{t('jointsPanel.exportSdf')}</Button>}
        {onExportUsd && <Button variant="secondary" size="sm" aria-label="Export USD" disabled={!ready} title={ready ? 'A USD stage (.usda) with UsdPhysics rigid bodies and joints' : 'The parts are still being evaluated'} onClick={onExportUsd}>{t('jointsPanel.exportUsd')}</Button>}</div>
      {/* (O75: the links' masses as one line, the list on demand — a 6-link arm's ran past the viewport; a link's problem stays shown.) */}
      {massLinks.length > 0 && <div className="kv flex-wrap gap-x-1.5 gap-y-0.5 break-keep" aria-label="Link masses"><span className="whitespace-nowrap">{t('jointsPanel.links')}</span> <b className="whitespace-nowrap">{massLinks.length} · {mm1(massLinks.reduce((s, l) => s + l.massKg, 0) * 1000)} g</b>
        {massLinks.some(l => l.issues.some(i => i.code === 'MATERIAL_ASSUMED')) && <span className="muted whitespace-nowrap">{t('jointsPanel.materialAssumed')}</span>}
        <Button variant="ghost" aria-label={massesOpen ? 'Hide link masses' : 'Show link masses'} aria-expanded={massesOpen} onClick={() => setMassesOpen(!massesOpen)}>{massesOpen ? t('jointsPanel.hide') : t('jointsPanel.show')}</Button></div>}
      {massLinks.map(l => {
        const bad = l.issues.filter(i => i.code !== 'MATERIAL_ASSUMED'), assumed = l.issues.some(i => i.code === 'MATERIAL_ASSUMED');
        const isDummy = l.part === null;
        if (!massesOpen) return bad.map((i, k) => <div key={`${l.link}-${k}`} className="hud-error" role="status">{localizeLinkMassIssueMessage(i, name(l.link), isDummy, t)}</div>);
        return <div key={l.link} aria-label={`Link ${l.link} mass`} title={`inertia about the centre of mass, link frame (g·mm²): ${l.principal.moments.map(m => (m * 1e9).toExponential(3)).join(', ')} principal`}>
          <div className="kv">{name(l.link)} <b>{mm1(l.massKg * 1000)} g</b></div>
          <div className="kv muted">CoM ({l.comM.map(v => mm1(v * 1000)).join(', ')}) mm{assumed ? t('jointsPanel.materialAssumed') : ''}</div>
          {bad.map((i, k) => <div key={k} className="hud-error" role="status">{localizeLinkMassIssueMessage(i, name(l.link), isDummy, t)}</div>)}
        </div>;
      })}
      {tree.loops.map(l => <div key={l.parts.join('~')} className="kv" aria-label="Loop">{t('jointsPanel.loop')} <b>{name(l.parts[0])} – {name(l.parts[1])}</b> <span className="muted">{l.mates.join(', ')}</span></div>)}
      {tree.problems.map((p, i) => <div key={i} className="hud-error" role="status" aria-label={`Joint problem ${p.code}`}>{localizeJointProblemMessage(p, name, t)}</div>)}
      {!tree.joints.length && !tree.problems.length && <div className="empty">{t('jointsPanel.empty')}</div>}
    </aside>
  );
}

/** Snap joint slider drags to 0.1° (revolute) or 0.1 mm (prismatic) within [min, max] so Pose inputs stay clean. */
export function snapJointSliderValue(raw: number, turn: boolean, min: number, max: number): number {
  if (!Number.isFinite(raw)) return 0;
  const clamped = Math.min(max, Math.max(min, raw));
  const snapped = turn
    ? (Math.round(clamped * DEG * 10) / 10) / DEG
    : Math.round(clamped * 10) / 10;
  const bounded = Math.min(max, Math.max(min, snapped));
  return Object.is(bounded, -0) ? 0 : bounded;
}

/** Format missing-limit joint IDs into human-readable part pair + DOF axis labels (#1440). */
export function formatMissingLimitJoints(
  missingJointIds: readonly string[],
  joints: readonly Joint[],
  nameOf: (linkId: string) => string,
  t: (key: string) => string,
): string {
  const byKey = new Map<string, Joint>();
  for (const joint of joints) byKey.set(joint.key, joint);
  const grouped = new Map<string, { label: string; axes: string[] }>();
  const fallback: string[] = [];
  for (const id of missingJointIds) {
    const joint = byKey.get(id);
    if (!joint) {
      fallback.push(id);
      continue;
    }
    const pairKey = `${joint.parent}\0${joint.child}`;
    const typeLabel = t(`jointsPanel.type.${joint.type}`);
    const axisLabel = joint.type !== 'fixed' ? `${typeLabel} ${axisText(joint.axis)}` : typeLabel;
    const existing = grouped.get(pairKey);
    if (existing) {
      existing.axes.push(axisLabel);
    } else {
      grouped.set(pairKey, {
        label: `${nameOf(joint.parent)} ↔ ${nameOf(joint.child)}`,
        axes: [axisLabel],
      });
    }
  }
  const parts: string[] = [];
  for (const entry of grouped.values()) {
    parts.push(`${entry.label} (${entry.axes.join(', ')})`);
  }
  for (const id of fallback) parts.push(id);
  return parts.join(', ');
}

/** Format live motion/joint playback pose values rounded to 2 decimal places (#1440). */
export function formatJointPoseLive(value: number): string {
  if (!Number.isFinite(value)) return '0.00';
  const rounded = Math.round(value * 100) / 100;
  return (Object.is(rounded, -0) ? 0 : rounded).toFixed(2);
}

/** Format displayed pose values without IEEE-754 radian↔degree round-trip noise (e.g. -59.99999999999999 → "-60"). */
export function formatJointPoseDraft(value: number): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Math.round(value * 1e6) / 1e6;
  const clean = Math.abs(value - rounded) < 1e-9 ? rounded : value;
  return String(Object.is(clean, -0) ? 0 : clean);
}

/** Explicit numeric preview input. Values and bounds arrive in core radians/mm. */
function JointPoseInput({ joint, value, playing = false, resetKey, onValue }: { joint: Joint; value: number; playing?: boolean; resetKey: number; onValue(key: string, value: number): void }) {
  const t = useStudioT();
  const turn = joint.type !== 'prismatic', shown = turn ? value * DEG : value, unit = turn ? 'degree' : 'mm';
  const shownDraft = playing
    ? formatJointPoseLive(shown)
    : formatJointPoseDraft(shown);
  const [draft, setDraft] = useState(shownDraft), [error, setError] = useState<string | null>(null);
  const baselineRef = useRef<number>(value);
  const wasPlayingRef = useRef<boolean>(playing);
  const errorId = useId(), lower = joint.limit?.lower, upper = joint.limit?.upper;
  useEffect(() => {
    baselineRef.current = 0;
  }, [resetKey, joint.key]);
  useEffect(() => {
    // When joint playback stops, snap the displayed pose to 0.1°/0.1mm so badge and input stay in 1:1 sync (#1411).
    if (wasPlayingRef.current && !playing) {
      const r = sliderRange(joint);
      const snapped = snapJointSliderValue(value, turn, r.min, r.max);
      if (Math.abs(snapped - value) > 1e-9) {
        onValue(joint.key, snapped);
      }
    }
    wasPlayingRef.current = playing;
  }, [playing, joint, value, turn, onValue]);
  useEffect(() => { setDraft(shownDraft); setError(null); }, [resetKey, shownDraft, value, playing, joint.key, joint.type, lower, upper]);
  const cancel = () => {
    setError(null);
    if (draft !== shownDraft) {
      setDraft(shownDraft);
      return;
    }
    const target = Math.abs(value - baselineRef.current) > 1e-9 ? baselineRef.current : 0;
    if (Math.abs(value - target) > 1e-9) {
      onValue(joint.key, target);
      setDraft(formatJointPoseDraft(turn ? target * DEG : target));
    } else {
      setDraft(shownDraft);
    }
  };
  const apply = () => {
    if (!draft.trim() || !Number.isFinite(Number(draft))) { setError(`Enter a finite value in ${unit}.`); return; }
    const entered = Number(draft);
    // Reuse exact core values for an unchanged display or an exactly displayed endpoint; no tolerance or clamp.
    const core = !turn ? entered : (draft.trim() === shownDraft || entered === shown) ? value
      : lower !== undefined && entered === lower * DEG ? lower
      : upper !== undefined && entered === upper * DEG ? upper : entered / DEG;
    if (!Number.isFinite(core)) { setError('The converted joint value must be finite.'); return; }
    if (lower !== undefined && core < lower) { setError(`The value must be at least ${formatJointPoseDraft(turn ? lower * DEG : lower)} ${unit}.`); return; }
    if (upper !== undefined && core > upper) { setError(`The value must be at most ${formatJointPoseDraft(turn ? upper * DEG : upper)} ${unit}.`); return; }
    baselineRef.current = core;
    onValue(joint.key, core);
    setDraft(formatJointPoseDraft(turn ? core * DEG : core));
    setError(null);
  };
  return <div className="min-w-0 py-0.5 text-[11px]" onKeyDown={event => event.stopPropagation()} onKeyUp={event => event.stopPropagation()}>
    <div className="flex flex-wrap items-center gap-1">
      <label className="flex min-w-0 flex-1 items-center gap-1"><span>{t('jointsPanel.pose', { unit })}</span>
        <Input type="number" step="any" className="min-w-0 w-24" aria-label={`Joint ${joint.key} pose (${unit})`}
          aria-invalid={error !== null} aria-describedby={error ? errorId : undefined} value={draft}
          onChange={event => { setDraft(event.target.value); setError(null); }} onKeyDown={event => {
            event.stopPropagation();
            if (event.key === 'Enter') { event.preventDefault(); apply(); }
            else if (event.key === 'Escape') { event.preventDefault(); cancel(); }
          }} />
      </label>
      <Button type="button" variant="secondary" size="sm" aria-label={`Apply joint ${joint.key} pose`} onClick={apply}>{t('jointsPanel.apply')}</Button>
      <Button type="button" variant="ghost" size="sm" aria-label={`Cancel joint ${joint.key} pose edit`} onClick={cancel}>{t('jointsPanel.cancel')}</Button>
    </div>
    {error && <div id={errorId} className="hud-error" role="alert">{error}</div>}
  </div>;
}

/** The draft kept in the document under a name (RS2): a new name, or one saved before, which it replaces. */
function MotionSave({ saved, disabled, onSave }: { saved: readonly string[]; disabled: boolean; onSave(name: string): void }) {
  const t = useStudioT();
  const [name, setName] = useState('');
  const placeholder = t('jointsPanel.motionPlaceholder', { n: saved.length + 1 });
  const n = name.trim() || placeholder;
  return <div className="flex basis-full items-center gap-1">
    <Input className="kv-input" aria-label="Motion name" placeholder={placeholder} value={name} onChange={e => setName(e.target.value)} onKeyDown={e => e.stopPropagation()} style={{ flex: 1 }} />
    <Button variant="secondary" size="sm" aria-label="Save as motion" disabled={disabled} title={saved.includes(n) ? `Replace the saved motion “${n}”` : 'Keep this motion in the document, to play again'} onClick={() => { onSave(n); setName(''); }}>{t('jointsPanel.saveMotion')}</Button>
  </div>;
}

const LIMIT_ERROR_KEY: Record<JointLimitValidationErrorCode, 'jointsPanel.limitError.notFinite' | 'jointsPanel.limitError.pairRequired' | 'jointsPanel.limitError.lowerGteUpper' | 'jointsPanel.limitError.velocityPositive' | 'jointsPanel.limitError.effortPositive'> = {
  not_finite: 'jointsPanel.limitError.notFinite',
  pair_required: 'jointsPanel.limitError.pairRequired',
  lower_gte_upper: 'jointsPanel.limitError.lowerGteUpper',
  velocity_non_positive: 'jointsPanel.limitError.velocityPositive',
  effort_non_positive: 'jointsPanel.limitError.effortPositive',
};

/** Inline editor for per-joint motion range, velocity, and effort limits in user units (#747 / ASM-08). */
function JointLimitEditor({
  joint,
  onSave,
  onCancel,
}: {
  joint: Joint;
  onSave(settings: JointSettings | null): void;
  onCancel(): void;
}) {
  const t = useStudioT();
  const units = jointLimitUnitsFor(joint.type);
  const errorId = useId();
  const [draft, setDraft] = useState<JointLimitDraft>(() => jointLimitEditorInitialDraft(joint));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(jointLimitEditorInitialDraft(joint));
    setError(null);
  }, [joint.key, joint.type, joint.limit?.lower, joint.limit?.upper, joint.limit?.velocity, joint.limit?.effort]);

  const updateField = (field: keyof JointLimitDraft, value: string) => {
    setDraft(prev => ({ ...prev, [field]: value }));
    setError(null);
  };

  const commit = () => {
    const validated = validateJointLimitDraft(joint.type, draft);
    if (!validated.ok) {
      setError(t(LIMIT_ERROR_KEY[validated.code]));
      return;
    }
    onSave(validated.settings);
  };

  const onFieldKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    event.stopPropagation();
    if (event.key === 'Enter') {
      event.preventDefault();
      commit();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      onCancel();
    }
  };

  return (
    <div
      className="my-1.5 rounded-md border border-border/80 bg-secondary/25 p-2 text-[11px]"
      data-joint-limit-editor={joint.key}
      onKeyDown={event => event.stopPropagation()}
      onKeyUp={event => event.stopPropagation()}
    >
      <div className="grid grid-cols-2 gap-1.5">
        <label className="flex flex-col gap-0.5">
          <span className="muted">{t('jointsPanel.limitMin', { unit: units.range })}</span>
          <Input
            type="number"
            step="any"
            className="h-7 px-1.5 text-[11px] font-mono"
            data-joint-limit-input="lower"
            aria-label={`Joint ${joint.key} lower limit (${units.range})`}
            aria-invalid={error !== null}
            aria-describedby={error ? errorId : undefined}
            value={draft.lower}
            placeholder={joint.type === 'prismatic' ? '-50' : '-90'}
            onChange={event => updateField('lower', event.target.value)}
            onKeyDown={onFieldKeyDown}
          />
        </label>
        <label className="flex flex-col gap-0.5">
          <span className="muted">{t('jointsPanel.limitMax', { unit: units.range })}</span>
          <Input
            type="number"
            step="any"
            className="h-7 px-1.5 text-[11px] font-mono"
            data-joint-limit-input="upper"
            aria-label={`Joint ${joint.key} upper limit (${units.range})`}
            aria-invalid={error !== null}
            aria-describedby={error ? errorId : undefined}
            value={draft.upper}
            placeholder={joint.type === 'prismatic' ? '50' : '90'}
            onChange={event => updateField('upper', event.target.value)}
            onKeyDown={onFieldKeyDown}
          />
        </label>
        <label className="flex flex-col gap-0.5">
          <span className="muted">{t('jointsPanel.limitVelocity', { unit: units.velocity })}</span>
          <Input
            type="number"
            step="any"
            min={0}
            className="h-7 px-1.5 text-[11px] font-mono"
            data-joint-limit-input="velocity"
            aria-label={`Joint ${joint.key} velocity limit (${units.velocity})`}
            aria-invalid={error !== null}
            aria-describedby={error ? errorId : undefined}
            value={draft.velocity}
            placeholder={joint.type === 'prismatic' ? '100' : '90'}
            onChange={event => updateField('velocity', event.target.value)}
            onKeyDown={onFieldKeyDown}
          />
        </label>
        <label className="flex flex-col gap-0.5">
          <span className="muted">{t('jointsPanel.limitEffort', { unit: units.effort })}</span>
          <Input
            type="number"
            step="any"
            min={0}
            className="h-7 px-1.5 text-[11px] font-mono"
            data-joint-limit-input="effort"
            aria-label={`Joint ${joint.key} effort limit (${units.effort})`}
            aria-invalid={error !== null}
            aria-describedby={error ? errorId : undefined}
            value={draft.effort}
            placeholder={joint.type === 'prismatic' ? '50' : '5000'}
            onChange={event => updateField('effort', event.target.value)}
            onKeyDown={onFieldKeyDown}
          />
        </label>
      </div>
      {error && (
        <div id={errorId} className="hud-error mt-1" role="alert" data-joint-limit-error={joint.key}>
          {error}
        </div>
      )}
      <div className="mt-2 flex flex-wrap items-center gap-1">
        <Button
          type="button"
          variant="default"
          size="xs"
          className="h-6 px-2 text-[11px]"
          data-joint-limit-save={joint.key}
          aria-label={`Save limits for joint ${joint.key}`}
          onClick={event => {
            event.preventDefault();
            event.stopPropagation();
            commit();
          }}
        >
          {t('jointsPanel.saveLimits')}
        </Button>
        {joint.limit && (
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="h-6 px-2 text-[11px]"
            data-joint-limit-clear={joint.key}
            aria-label={`Clear limits for joint ${joint.key}`}
            onClick={event => {
              event.preventDefault();
              event.stopPropagation();
              onSave(null);
            }}
          >
            {t('jointsPanel.clearLimits')}
          </Button>
        )}
        <Button
          type="button"
          variant="ghost"
          size="xs"
          className="h-6 px-2 text-[11px]"
          data-joint-limit-cancel={joint.key}
          aria-label={`Cancel limit edit for joint ${joint.key}`}
          onClick={event => {
            event.preventDefault();
            event.stopPropagation();
            onCancel();
          }}
        >
          {t('jointsPanel.cancel')}
        </Button>
      </div>
    </div>
  );
}
