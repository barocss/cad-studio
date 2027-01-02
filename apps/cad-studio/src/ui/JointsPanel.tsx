import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { PartInstance, PhysicalOverride, StudioDoc } from '@barocss/cad-model/doc';
import { BASE, mateLabel, type Mate } from '@barocss/cad-model/assembly';
import type { FrameSettings, Joint, JointTree, JointType, RobotCollisionMode } from '@barocss/cad-model/robot';
import { jointSettingsOut } from '@barocss/cad-model/robot';
import { sliderRange } from '@barocss/cad-model/robot';
import type { LinkInertia } from '@barocss/cad-model/robot';
import { CONTROL, FIELD, TICK } from './panelStyles';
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
import { Slider } from '@/components/ui/slider';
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
import {
  clearRobotIkTarget,
  publishRobotIkTarget,
} from '../robot/robotIkTargetStore';
import { RobotXmlPasteImport } from '../robot/RobotXmlPasteImport';
import { useStudioT } from '../i18n/StudioLocaleContext';
import {
  jointLimitEditorInitialDraft,
  jointLimitUnitsFor,
  validateJointLimitDraft,
  type JointControlMode,
  type JointLimitDraft,
  type JointLimitValidationErrorCode,
  type JointSettingsWithActuator,
} from '../assembly/jointLimitEditor';
import {
  deepestRobotLink,
  defaultMovableIkTarget,
  extractInertiaTensor6,
  isMovableRobotLink,
  localizeIkErrorMessage,
  readCurrentTcpWorldMm,
  ROBOT_FRAME_PRESETS,
  solveAssemblyTcpIk,
  validateLinkInertiaOverrideDraft,
  validateRobotFrameDraft,
  type LinkInertiaOverrideDraft,
  type RobotFrameDraft,
} from '../assembly/robotPanelModel';
import { localizeJointProblemMessage, localizeLinkMassIssueMessage } from '../assembly/mateUx';
import { stripInternalAssemblyLabelSuffix } from '../assembly/instanceDisplayLabels';
import { checkDofParity, preflightDraftMotionLimits } from '../robotics/motionPreflight';
import { resolveClosedLoopJointRoles } from '../state/useJoints';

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
export function JointsPanel({ tree, instances, doc, onBase, values, onValue, onRecordPoseUndo, onApplyPose, onCheckIkCollision, onCommitJointPose, onHome, playing, onPlay, gears, frames, links, onExportUrdf, onExportMjcf, onImportRobotFile, onCheckPath, path, ready = true, holding, waypoints = 0, onAddWaypoint, onClearWaypoints, workspacePanel, onExportSdf, onExportUsd, collisionMode = 'convex_hull', onChangeCollisionMode, motion, motionControls, onEditLimit, onUpsertFrame, onRemoveFrame, onOverrideLinkInertia, solverDof, comOverlayEnabled = false, onToggleComOverlay, onEditMate, liveInterference }: {
  collisionMode?: RobotCollisionMode;
  onChangeCollisionMode?(mode: RobotCollisionMode): void;
  tree: JointTree; instances: PartInstance[]; doc?: StudioDoc; onBase(base: string): void;
  values: Record<string, number>; onValue(key: string, v: number): void; onRecordPoseUndo?(beforePose: Record<string, number>): void; onApplyPose?(pose: Record<string, number>): void; onCheckIkCollision?(absPose: Record<string, number>): { readonly clashCount: number; readonly totalOverlapVolumeMm3: number }; onCommitJointPose?(key: string, v: number): void; onHome(): void; playing: string | null; onPlay(key: string | null): void; gears: GearLine[];
  /** Each link's mass properties (RM3), in its link frame. */
  links?: LinkInertia[];
  /** Writes the robot as URDF (RM4), a zip of robot.urdf and its meshes. */
  onExportUrdf?(): void;
  /** Writes the robot as a MuJoCo MJCF model (RM5), a zip of robot.xml and its meshes. */
  onExportMjcf?(): void;
  /** Imports a pasted URDF or MJCF XML file through Studio's file importer (#1719). */
  onImportRobotFile?: (file: File) => void | Promise<boolean | void>;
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
  /** Saves (or clears, when null) per-joint limits/velocity/effort/actuator dynamics into `doc.robot.joints`. */
  onEditLimit?: (key: string, settings: JointSettingsWithActuator | null) => boolean | void;
  /** Upserts a tool or sensor frame in `doc.robot.frames` (#1482). */
  onUpsertFrame?: (name: string, settings: FrameSettings) => boolean | void;
  /** Removes a tool or sensor frame from `doc.robot.frames` (#1482). */
  onRemoveFrame?: (name: string) => boolean | void;
  /** Sets or clears a manual SI physical override on an assembly instance (#1482). */
  onOverrideLinkInertia?: (instanceId: string, override: PhysicalOverride | null) => boolean | void;
  /** Optional solver DOF count for parity display alongside movable joints. */
  solverDof?: number;
  /** Whether the 3D viewport Center-of-Mass (CoM) marker overlay is enabled (#1526). */
  comOverlayEnabled?: boolean;
  /** Toggles the 3D viewport Center-of-Mass (CoM) marker overlay (#1526). */
  onToggleComOverlay?: () => void;
  /** Edits a mate parameter directly when an assembly has multi-DOF mates (e.g. Angle 45°, -5 DOF) (#1625). */
  onEditMate?: (id: string, patch: Partial<Mate>) => string | null;
  /** Real-time interference badge and Contact Stop toggle inside Joints panel (#1625). */
  liveInterference?: {
    readonly clashCount: number;
    readonly totalOverlapVolumeMm3: number;
    readonly contactStopEnabled: boolean;
    readonly onToggleContactStop: () => void;
    readonly contactStoppedPart?: string | null;
  };
}) {
  const t = useStudioT();
  const [massesOpen, setMassesOpen] = useState(false);
  const [framesOpen, setFramesOpen] = useState(false);
  const [editingFrameName, setEditingFrameName] = useState<string | null>(null);
  const [ikOpen, setIkOpen] = useState(false);
  const [editingInertiaLink, setEditingInertiaLink] = useState<string | null>(null);
  const [homeReset, setHomeReset] = useState(0);
  const [editingLimitKey, setEditingLimitKey] = useState<string | null>(null);
  const sliderStartPoseRef = useRef<Record<string, number> | null>(null);
  const commitSliderPoseUndo = () => {
    const startPose = sliderStartPoseRef.current;
    if (!startPose) return;
    sliderStartPoseRef.current = null;
    onRecordPoseUndo?.(startPose);
  };
  const massLinks = links?.filter(l => l.part !== null) ?? [];
  const loopRoles = resolveClosedLoopJointRoles(tree, doc);
  const movableJoints = tree.joints.filter(j => j.type !== 'fixed' && !j.mimic);
  const independentMovableJoints = movableJoints.filter(j => !loopRoles.dependents.has(j.key));
  const estimatedTreeDof = (() => {
    if (tree.loops.length === 0) return movableJoints.length;
    if (loopRoles.drivers.size > 0) {
      const nonLoopMovable = movableJoints.filter(
        j => !loopRoles.drivers.has(j.key) && !loopRoles.dependents.has(j.key),
      ).length;
      return loopRoles.drivers.size + nonLoopMovable;
    }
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
    independentMovableJoints.map(j => {
      const continuousRated =
        j.type === 'continuous'
        && typeof j.limit?.velocity === 'number'
        && Number.isFinite(j.limit.velocity)
        && j.limit.velocity > 0;
      return {
        jointId: j.key,
        min: j.limit?.lower ?? (continuousRated ? -Math.PI : undefined),
        max: j.limit?.upper ?? (continuousRated ? Math.PI : undefined),
      };
    }),
  );
  const fallbackPartWord = t('assemble.instance.unnamedPart');
  const name = (link: string) => {
    if (link === BASE) return t('jointsPanel.basePart');
    const linkEntry = tree.links.find(l => l.id === link);
    if (linkEntry?.part === null) return t('jointsPanel.intermediateLink');
    const raw = linkEntry?.name ?? instances.find(i => i.id === link)?.name ?? link;
    return stripInternalAssemblyLabelSuffix(raw, fallbackPartWord);
  };
  const jointPairLabel = (jointKey: string) => {
    const found = tree.joints.find(x => x.key === jointKey);
    return found ? `${name(found.parent)} → ${name(found.child)}` : jointKey;
  };
  return (
    <aside className="card props" aria-label={t('jp.aria.panel')}>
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
      {liveInterference && (
        <div
          className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5 rounded border border-border/60 bg-muted/25 px-2 py-1.5 text-[11px]"
          data-joints-live-interference="true"
          data-joints-clash-count={liveInterference.clashCount}
        >
          <div className="flex items-center gap-1.5">
            <span className="font-medium text-foreground">{t('jointsPanel.liveInterference.title')}</span>
            <StatusPill tone={liveInterference.clashCount > 0 ? 'danger' : 'ok'} dot data-joints-interference-pill="true">
              {liveInterference.clashCount > 0
                ? t(
                    liveInterference.clashCount === 1
                      ? 'jointsPanel.liveInterference.clashOne'
                      : 'jointsPanel.liveInterference.clashes',
                    { count: liveInterference.clashCount },
                  )
                : t('jointsPanel.liveInterference.clear')}
            </StatusPill>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-1 text-[11px] text-foreground">
            <Checkbox
              aria-label={t('jointsPanel.liveInterference.contactStop')}
              data-joints-contact-stop="true"
              checked={liveInterference.contactStopEnabled}
              onCheckedChange={() => liveInterference.onToggleContactStop()}
            />
            <span>{t('jointsPanel.liveInterference.contactStop')}</span>
          </label>
          {liveInterference.contactStoppedPart && (
            <div className="basis-full text-[10.5px] text-amber-700 dark:text-amber-300" role="status" data-joints-contact-stopped="true">
              {t('jointsPanel.liveInterference.contactStopped', { part: liveInterference.contactStoppedPart })}
            </div>
          )}
        </div>
      )}
      {tree.loops.length > 0 && (
        <div
          className="mb-1.5 rounded border border-primary/40 bg-primary/10 px-2 py-1 text-[11px] leading-snug text-foreground"
          data-joints-closed-loop-badge="true"
        >
          <span className="font-semibold text-[var(--studio-accent-text)]">{t('jointsPanel.closedLoopBadge', { count: tree.loops.length })}</span>
          <span className="muted ml-1">{t('jointsPanel.closedLoopHint')}</span>
        </div>
      )}
      <label className={FIELD}><span>{t('jointsPanel.baseLink')}</span>
        <Select value={tree.base} onValueChange={v => onBase(v)}>
          <SelectTrigger className={CONTROL} aria-label={t('jp.aria.baseLink')} size="sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value={BASE}>{t('jointsPanel.basePart')}</SelectItem>
            {instances.map(i => <SelectItem key={i.id} value={i.id}>{i.name}</SelectItem>)}
          </SelectContent>
        </Select></label>
      {tree.joints.map(j => {
        const r = sliderRange(j), turn = j.type !== 'prismatic', v = values[j.key] ?? 0, shown = turn ? v * DEG : v;
        const limitOpen = editingLimitKey === j.key;
        const loopDriverKey = loopRoles.dependents.get(j.key);
        const isLoopDependent = loopDriverKey !== undefined;
        const isLockedFollower = Boolean(j.mimic) || isLoopDependent;
        return (
          <div key={j.key} data-joint-row={j.key} data-joint-dependent={isLockedFollower ? 'true' : undefined} aria-label={t('jp.aria.joint', { key: j.key })} title={`mates ${j.mates.join(', ') || 'none'}`}>
            <div className="flex flex-wrap items-start justify-between gap-x-1.5 gap-y-0.5 py-0.5 text-[11px]">
              <span className="min-w-[8rem] flex-1 break-words font-medium leading-snug" data-joint-name={j.key} title={`${name(j.parent)} → ${name(j.child)}`}>
                {name(j.parent)} → {name(j.child)}
              </span>
              {onEditLimit && j.type !== 'fixed' && !isLoopDependent && (
                <Button
                  type="button"
                  variant={limitOpen ? 'secondary' : 'ghost'}
                  size="xs"
                  className="h-5 shrink-0 px-1.5 text-[10.5px]"
                  aria-label={t('jointsPanel.editLimitsForAria', { key: j.key })}
                  aria-expanded={limitOpen}
                  data-joint-limit-toggle={j.key}
                  onClick={() => setEditingLimitKey(prev => (prev === j.key ? null : j.key))}
                >
                  {limitOpen ? t('jointsPanel.closeLimits') : t('jointsPanel.editLimits')}
                </Button>
              )}
            </div>
            <div className="muted flex flex-wrap items-center gap-1.5 text-[10.5px] leading-snug">
              <b className="shrink-0 rounded bg-muted/40 px-1.5 py-0.5 font-medium text-foreground/90">
                {t(`jointsPanel.type.${j.type}` as const)}
              </b>
              {j.type !== 'fixed' && (
                <span className="font-mono text-foreground/85 break-all">{axisText(j.axis)}</span>
              )}
              {isLockedFollower && (
                <span
                  className="shrink-0 rounded border border-primary/40 bg-primary/10 px-1.5 py-0.5 text-[10px] font-medium text-[var(--studio-accent-text)]"
                  data-joint-dependent-badge={j.key}
                >
                  {t('jointsPanel.loopDependentBadge')}
                </span>
              )}
            </div>
            {(j.mimic || isLoopDependent || j.limit) && (
              <div className="muted text-[11px] leading-snug" data-joint-limit-summary={j.key}>
                {j.mimic
                  ? (j.cam
                      ? t('jointsPanel.mimicFollowsCam', { joint: jointPairLabel(j.mimic.joint), mate: j.cam.mate })
                      : t('jointsPanel.mimicFollows', { joint: jointPairLabel(j.mimic.joint), ratio: j.mimic.multiplier.toFixed(4) }))
                  : isLoopDependent
                    ? t('jointsPanel.loopDependentFollows', { joint: jointPairLabel(loopDriverKey) })
                    : null}
                {(j.mimic || isLoopDependent) && j.limit ? ' · ' : null}
                {j.limit ? limitText(j.limit, j.type) : null}
              </div>
            )}
            {onEditLimit && j.type !== 'fixed' && !isLoopDependent && limitOpen && (
              <JointLimitEditor
                joint={j}
                doc={doc}
                onSave={settings => {
                  const accepted = onEditLimit(j.key, settings);
                  if (accepted !== false) setEditingLimitKey(null);
                }}
                onCancel={() => setEditingLimitKey(null)}
              />
            )}
            {holding && j.type !== 'fixed' && (
              <div className="kv muted" aria-label={t('jointsPanel.aria.holding', { key: j.key })}>
                {turn
                  ? t('jointsPanel.holdingGravityTorque', { value: fmtTorque((holding[j.key] ?? 0) * 1000), unit: 'N·mm' })
                  : t('jointsPanel.holdingGravityForce', { value: fmtTorque(holding[j.key] ?? 0), unit: 'N' })}
              </div>
            )}
            {j.type !== 'fixed' && !isLockedFollower && <div className={FIELD} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
              <Slider aria-label={t('jointsPanel.aria.jointValue', { key: j.key })} min={r.min} max={r.max} step="any" value={v} className="min-w-0 flex-1"
                onPointerDown={() => { if (!sliderStartPoseRef.current) sliderStartPoseRef.current = { ...values }; }}
                onKeyDown={() => { if (!sliderStartPoseRef.current) sliderStartPoseRef.current = { ...values }; }}
                onValueChange={next => {
                  if (!sliderStartPoseRef.current) sliderStartPoseRef.current = { ...values };
                  onValue(j.key, snapJointSliderValue(next, turn, r.min, r.max));
                }}
                onValueCommit={commitSliderPoseUndo}
                onKeyUp={commitSliderPoseUndo}
                onBlur={commitSliderPoseUndo} />
              <span className="muted" style={{ minWidth: 64, textAlign: 'right' }}>{shown.toFixed(1)} {turn ? '°' : 'mm'}</span>
              <Button variant="ghost" aria-label={t('jointsPanel.aria.playJoint', { key: j.key })} onClick={() => onPlay(playing === j.key ? null : j.key)}>{playing === j.key ? '■' : '▶'}</Button>
            </div>}
            {j.type !== 'fixed' && !isLockedFollower && <JointPoseInput joint={j} doc={doc} value={v} playing={playing === j.key || Boolean(motion?.playing)} resetKey={homeReset} onValue={onValue} onCommitJointPose={onCommitJointPose} />}
            {isLockedFollower && <div className="kv muted">{t('jointsPanel.mimicAt', { value: (turn ? (values[j.key] ?? 0) * DEG : values[j.key] ?? 0).toFixed(1), unit: turn ? '°' : 'mm' })}</div>}
          </div>
        );
      })}
      {/* Sensor / Tool Frames section (#1482) */}
      {(onUpsertFrame || (frames && frames.length > 0)) && (
        <div className="mt-1 border-t border-[var(--line-soft)] pt-1 text-[11px]" data-robot-section="frames">
          <div className="kv">
            <span className="font-medium text-[var(--fg)]">{t('jointsPanel.frames.heading')} <span className="muted">{frames?.length ?? Object.keys(doc?.robot?.frames ?? {}).length}</span></span>
            <Button type="button" variant="ghost" size="xs" aria-expanded={framesOpen} data-robot-frames-toggle="true" onClick={() => setFramesOpen(o => !o)}>
              {framesOpen ? t('jointsPanel.hide') : t('jointsPanel.show')}
            </Button>
          </div>
          {frames?.map(f => (
            <div key={f.name} className="py-0.5 text-[11px]" aria-label={t('jp.aria.frame', { name: f.name })} title={`${f.kind ?? 'frame'} on ${name(f.link)}: origin in mm, its Z axis as a unit vector`}>
              <div className="flex items-center justify-between gap-1">
                <div className="min-w-0 truncate">{f.name} <span className="muted">{f.kind ?? 'frame'} · {name(f.link)}</span></div>
                <div className="flex shrink-0 items-center gap-0.5">
                  {onUpsertFrame && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="h-5 px-1 text-[10px]"
                      data-robot-frame-edit={f.name}
                      onClick={() => {
                        setEditingFrameName(f.name);
                        setFramesOpen(true);
                      }}
                    >
                      {t('jointsPanel.frames.edit')}
                    </Button>
                  )}
                  {onRemoveFrame && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="h-5 px-1 text-[10px]"
                      data-robot-frame-remove={f.name}
                      onClick={() => {
                        if (editingFrameName === f.name) setEditingFrameName(null);
                        onRemoveFrame(f.name);
                      }}
                    >
                      {t('jointsPanel.frames.remove')}
                    </Button>
                  )}
                </div>
              </div>
              <b className="mono flex flex-wrap justify-end gap-x-1 [&>span]:whitespace-nowrap"><span>({f.o.map(mm1).join(', ')})</span>{' '}<span>· Z ({f.z.map(v => fix3(v)).join(', ')})</span></b>
            </div>
          ))}
          {framesOpen && onUpsertFrame && (
            <RobotFrameEditor
              tree={tree}
              nameOf={name}
              editingName={editingFrameName}
              existingSettings={editingFrameName ? doc?.robot?.frames?.[editingFrameName] : undefined}
              onCancelEdit={() => setEditingFrameName(null)}
              onSave={(frameName, settings) => {
                if (editingFrameName && editingFrameName !== frameName) {
                  onRemoveFrame?.(editingFrameName);
                }
                const res = onUpsertFrame(frameName, settings);
                if (res !== false) setEditingFrameName(null);
                return res;
              }}
            />
          )}
        </div>
      )}
      {/* Live Assembly TCP IK section (#1482) */}
      {movableJoints.length > 0 && onApplyPose && (
        <div className="mt-1 border-t border-[var(--line-soft)] pt-1 text-[11px]" data-robot-section="ik">
          <div className="kv">
            <span className="font-medium text-[var(--fg)]">{t('jointsPanel.ik.heading')}</span>
            <Button type="button" variant="ghost" size="xs" aria-expanded={ikOpen} data-robot-ik-toggle="true" onClick={() => setIkOpen(o => !o)}>
              {ikOpen ? t('jointsPanel.hide') : t('jointsPanel.show')}
            </Button>
          </div>
          {ikOpen && (
            <RobotTcpIkEditor
              tree={tree}
              doc={doc}
              resetKey={homeReset}
              currentPose={values}
              nameOf={name}
              onApplyPose={onApplyPose}
              onCheckCollision={onCheckIkCollision}
            />
          )}
        </div>
      )}
      {onImportRobotFile && <RobotXmlPasteImport onImportFile={onImportRobotFile} />}
      {gears.map(g => (
        <div key={g.follower} className="my-1 rounded border border-border/50 bg-muted/20 px-2 py-1 text-[11px]" aria-label={t('jp.aria.gearPair', { name: g.follower })} data-gear-pair={g.follower}>
          <div className="flex items-center justify-between gap-2">
            <span className="shrink-0 whitespace-nowrap font-medium text-foreground">{t('jointsPanel.gears.label')}</span>
            <b className="min-w-0 truncate text-right font-mono">{name(g.leader)} → {name(g.follower)} ×{g.multiplier.toFixed(4)}</b>
          </div>
          <div className={`mt-0.5 text-[10.5px] ${g.held ? 'muted' : 'hud-error'}`}>
            {g.held ? t('jointsPanel.gears.meshHeld') : t('jointsPanel.gears.outOfPhase')} · {t('jointsPanel.gears.backlash', { value: fix3(g.backlash) })}
          </div>
        </div>
      ))}
      {/* (RS2: the motion from home through the waypoints to the pose shown, played over time; a preview, nothing saved.) */}
      {motion && motionControls && <div className="flex flex-wrap items-center gap-x-2 gap-y-1 py-0.5 text-[11px]" aria-label={t('jp.aria.motion')}>
        <Select value={motionControls.choice || '__draft__'} onValueChange={v => motionControls.onChoose(v === '__draft__' ? null : v)}>
          <SelectTrigger className="w-full max-w-full truncate" style={{ flexBasis: '100%' }} aria-label={t('jp.aria.motionChoice')} size="sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="__draft__">{t('jointsPanel.draftMotion')}</SelectItem>
            {motionControls.saved.map(n => <SelectItem key={n} value={n}>{localizeSavedMotionName(n, key => t(key as Parameters<typeof t>[0]))}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button variant="ghost" aria-label={t(motion.playing ? 'jointsPanel.aria.pauseMotion' : 'jointsPanel.aria.playMotion')} disabled={!ready || !(motion.duration > 0)}
          title="Play the motion: from home through the waypoints to the pose shown, each move within the joints' velocity limits" onClick={motion.playing ? motionControls.onPause : motionControls.onPlay}>{motion.playing ? '⏸' : '▶'}</Button>
        <Slider aria-label={t('jointsPanel.aria.motionTime')} min={0} max={motion.duration || 1} step="any" value={Math.min(motion.t, motion.duration)} disabled={!(motion.duration > 0)}
          className="min-w-[80px] flex-1" onValueChange={next => motionControls.onTime(next)} />
        <span className="muted" aria-label={t('jointsPanel.aria.motionTimeReadout')} style={{ minWidth: 92, textAlign: 'right' }}>t {motion.t.toFixed(2)} / {motion.duration.toFixed(2)} s</span>
        <label className="inline-flex items-center gap-1.5"><Checkbox aria-label={t('jointsPanel.loopMotion')} checked={motion.loop} onCheckedChange={checked => motionControls.onLoop(checked)} /> {t('jointsPanel.loopMotion')}</label>
        <Select value={String(motion.speed)} onValueChange={v => motionControls.onSpeed(Number(v))}>
          <SelectTrigger className={CONTROL} style={{ width: 68 }} aria-label={t('jointsPanel.aria.motionSpeed')} data-playback-timescale-select="motion" size="sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            {SPEEDS.map(v => <SelectItem key={v} value={String(v)}>{formatTimeScaleMultiplier(v)}</SelectItem>)}
          </SelectContent>
        </Select>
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
        {motionControls.onExportVideo && <Button variant="secondary" size="sm" aria-label={t('jp.aria.exportVideo')} disabled={!ready || !(motion.duration > 0) || motionControls.exporting}
          title="A WebM video of the motion from its start to its end, at its own timing (30 frames a second)" onClick={motionControls.onExportVideo}>{motionControls.exporting ? t('jointsPanel.recording') : t('jointsPanel.video')}</Button>}
        {motion.contact && <div className="hud-error basis-full" role="status" aria-label={t('jp.aria.motionContact')}>{motion.contact}</div>}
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
                onClick={() => {
                  const targetKey = draftLimitPreflight.missingJointIds[0] ?? null;
                  setEditingLimitKey(targetKey);
                  if (targetKey && typeof document !== 'undefined') {
                    const scrollToEditor = () => {
                      const el = document.querySelector<HTMLElement>(
                        `[data-joint-limit-editor="${CSS.escape(targetKey)}"], [data-joint-row="${CSS.escape(targetKey)}"]`,
                      );
                      el?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
                    };
                    if (typeof requestAnimationFrame === 'function') {
                      requestAnimationFrame(() => requestAnimationFrame(scrollToEditor));
                    } else {
                      scrollToEditor();
                    }
                  }
                }}
              >
                {t('jointsPanel.preflight.setLimits')}
              </Button>
            )}
          </div>
        )}
        {motionControls.choice === null && <MotionSave saved={motionControls.saved} disabled={!(motion.duration > 0)} onSave={motionControls.onSave} />}
      </div>}
      {path && <div className={path.contact || path.uncertified ? 'hud-error' : 'kv muted'} role="status" aria-label={t('jp.aria.pathCheck')}>{path.text}</div>}
      {workspacePanel}
      <div className="flex flex-wrap gap-1">{tree.joints.some(j => j.type !== 'fixed') && <Button variant="secondary" size="sm" aria-label={t('jp.aria.home')} onClick={() => { setHomeReset(previous => previous + 1); onHome(); }}>{t('jointsPanel.home')}</Button>}
        {onAddWaypoint && tree.joints.some(j => j.type !== 'fixed') && <Button variant="secondary" size="sm" aria-label={t('jp.aria.addWaypoint')} title={t('jp.tip.addWaypoint')} onClick={onAddWaypoint}>{t('jointsPanel.addWaypoint')}</Button>}
        {onClearWaypoints && waypoints > 0 && <Button variant="secondary" size="sm" aria-label={t('jp.aria.clearWaypoints')} onClick={onClearWaypoints}>{t('jointsPanel.clearWaypoints', { count: waypoints })}</Button>}
        {onCheckPath && tree.joints.some(j => j.type !== 'fixed') && <Button variant="secondary" size="sm" aria-label={t('jp.aria.checkPath')} disabled={!ready} title={t('jp.tip.checkPath')} onClick={onCheckPath}>{t('jointsPanel.checkPath')}</Button>}
        {onChangeCollisionMode && (onExportUrdf || onExportMjcf || onExportSdf || onExportUsd) && (
          <Select value={collisionMode} onValueChange={v => onChangeCollisionMode(v as RobotCollisionMode)}>
            <SelectTrigger className="h-7 w-auto min-w-[116px] text-xs" aria-label={t('jointsPanel.collisionModeAria')} data-robot-collision-mode="true">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="convex_hull">{t('jointsPanel.collision.convexHull')}</SelectItem>
              <SelectItem value="multi_convex">{t('jointsPanel.collision.multiConvex')}</SelectItem>
              <SelectItem value="exact_mesh">{t('jointsPanel.collision.exactMesh')}</SelectItem>
              <SelectItem value="box">{t('jointsPanel.collision.box')}</SelectItem>
              <SelectItem value="cylinder">{t('jointsPanel.collision.cylinder')}</SelectItem>
              <SelectItem value="sphere">{t('jointsPanel.collision.sphere')}</SelectItem>
            </SelectContent>
          </Select>
        )}
        {onExportUrdf && <Button variant="secondary" size="sm" aria-label={t('jp.aria.exportUrdf')} disabled={!ready} title={ready ? undefined : t('jp.tip.evaluatingParts')} onClick={onExportUrdf}>{t('jointsPanel.exportUrdf')}</Button>}
        {onExportMjcf && <Button variant="secondary" size="sm" aria-label={t('jp.aria.exportMjcf')} disabled={!ready} title={ready ? undefined : t('jp.tip.evaluatingParts')} onClick={onExportMjcf}>{t('jointsPanel.exportMjcf')}</Button>}
        {onExportSdf && <Button variant="secondary" size="sm" aria-label={t('jp.aria.exportSdf')} disabled={!ready} title={ready ? t('jp.tip.exportSdf') : t('jp.tip.evaluatingParts')} onClick={onExportSdf}>{t('jointsPanel.exportSdf')}</Button>}
        {onExportUsd && <Button variant="secondary" size="sm" aria-label={t('jp.aria.exportUsd')} disabled={!ready} title={ready ? t('jp.tip.exportUsd') : t('jp.tip.evaluatingParts')} onClick={onExportUsd}>{t('jointsPanel.exportUsd')}</Button>}</div>
      {/* (O75: the links' masses as one line, the list on demand — a 6-link arm's ran past the viewport; a link's problem stays shown.) */}
      {massLinks.length > 0 && <div className="kv flex-wrap gap-x-1.5 gap-y-0.5 break-keep" aria-label={t('jp.aria.linkMasses')}><span className="whitespace-nowrap">{t('jointsPanel.links')}</span> <b className="whitespace-nowrap">{massLinks.length} · {mm1(massLinks.reduce((s, l) => s + Math.round(l.massKg * 10000) / 10, 0))} g</b>
        {massLinks.some(l => l.issues.some(i => i.code === 'MATERIAL_ASSUMED')) && <span className="muted whitespace-nowrap">{t('jointsPanel.materialAssumed')}</span>}
        {onToggleComOverlay && (
          <Button
            type="button"
            variant="outline"
            size="xs"
            className={comOverlayEnabled
              ? 'h-6 border-primary bg-primary/15 px-1.5 text-[11px] font-medium text-[var(--studio-accent-text)]'
              : 'h-6 px-1.5 text-[11px]'}
            data-robot-com-overlay-toggle="true"
            aria-pressed={comOverlayEnabled}
            onClick={onToggleComOverlay}
          >
            {comOverlayEnabled ? t('jointsPanel.inertia.hideCom3d') : t('jointsPanel.inertia.showCom3d')}
          </Button>
        )}
        <Button variant="ghost" aria-label={t(massesOpen ? 'jointsPanel.aria.hideLinkMasses' : 'jointsPanel.aria.showLinkMasses')} aria-expanded={massesOpen} onClick={() => setMassesOpen(!massesOpen)}>{massesOpen ? t('jointsPanel.hide') : t('jointsPanel.show')}</Button></div>}
      {massLinks.map(l => {
        const bad = l.issues.filter(i => i.code !== 'MATERIAL_ASSUMED'), assumed = l.issues.some(i => i.code === 'MATERIAL_ASSUMED');
        const isDummy = l.part === null;
        if (!massesOpen) return bad.map((i, k) => <div key={`${l.link}-${k}`} className="hud-error" role="status">{localizeLinkMassIssueMessage(i, name(l.link), isDummy, t)}</div>);
        const [ixx, iyy, izz, ixy, ixz, iyz] = extractInertiaTensor6(l.inertia);
        const inst = l.link !== BASE ? instances.find(item => item.id === l.link) : undefined;
        const isOverridden = Boolean(inst?.physicalOverride);
        const editingThis = editingInertiaLink === l.link;
        return <div key={l.link} className="border-t border-border/40 py-1" aria-label={`Link ${l.link} mass`} title={`inertia about the centre of mass, link frame (kg·m²): Ixx=${ixx.toExponential(3)}, Iyy=${iyy.toExponential(3)}, Izz=${izz.toExponential(3)}`}>
          <div className="kv gap-1">
            <span className="min-w-0 truncate">{name(l.link)} {isOverridden && <span className="rounded bg-primary/15 px-1 text-[10px] text-[var(--studio-accent-text)]">{t('jointsPanel.inertia.overriddenBadge')}</span>}</span>
            <div className="flex shrink-0 items-center gap-1">
              <b>{mm1(l.massKg * 1000)} g</b>
              {inst && onOverrideLinkInertia && (
                <Button
                  type="button"
                  variant={editingThis ? 'secondary' : 'ghost'}
                  size="xs"
                  className="h-5 px-1 text-[10px]"
                  data-link-inertia-override-toggle={l.link}
                  onClick={() => setEditingInertiaLink(prev => (prev === l.link ? null : l.link))}
                >
                  {editingThis ? t('jointsPanel.inertia.closeOverride') : t('jointsPanel.inertia.override')}
                </Button>
              )}
            </div>
          </div>
          <div className="kv muted">CoM ({l.comM.map(v => mm1(v * 1000)).join(', ')}) mm{assumed ? t('jointsPanel.materialAssumed') : ''}</div>
          <div className="muted font-mono text-[10px] leading-snug tabular-nums" data-link-inertia-tensor={l.link}>
            <div>{t('jointsPanel.inertia.tensorLabel')}:</div>
            <div className="flex flex-wrap gap-x-1.5 gap-y-0.5">
              <span className="whitespace-nowrap">Ixx {ixx.toExponential(3)}</span>
              <span className="whitespace-nowrap">Iyy {iyy.toExponential(3)}</span>
              <span className="whitespace-nowrap">Izz {izz.toExponential(3)}</span>
            </div>
            <div className="flex flex-wrap gap-x-1.5 gap-y-0.5">
              <span className="whitespace-nowrap">Ixy {ixy.toExponential(3)}</span>
              <span className="whitespace-nowrap">Ixz {ixz.toExponential(3)}</span>
              <span className="whitespace-nowrap">Iyz {iyz.toExponential(3)}</span>
            </div>
          </div>
          {inst && onOverrideLinkInertia && editingThis && (
            <LinkInertiaOverrideEditor
              link={l}
              existing={inst.physicalOverride}
              onSave={override => {
                const ok = onOverrideLinkInertia(inst.id, override);
                if (ok !== false) setEditingInertiaLink(null);
              }}
              onCancel={() => setEditingInertiaLink(null)}
            />
          )}
          {bad.map((i, k) => <div key={k} className="hud-error" role="status">{localizeLinkMassIssueMessage(i, name(l.link), isDummy, t)}</div>)}
        </div>;
      })}
      {tree.loops.map(l => <div key={l.parts.join('~')} className="kv" aria-label="Loop">{t('jointsPanel.loop')} <b>{name(l.parts[0])} – {name(l.parts[1])}</b> <span className="muted">{l.mates.join(', ')}</span></div>)}
      {ready && tree.problems.map((p, i) => <div key={i} className="hud-error" role="status" aria-label={`Joint problem ${p.code}`}>{localizeJointProblemMessage(p, name, t)}</div>)}
      {onEditMate && movableJoints.length === 0 && (doc?.mates?.length ?? 0) > 0 && (() => {
        // Never expose contradictory Multi-DOF mate drive sliders when the assembly is fully constrained (0 DOF / fixed) (#1815).
        const isFullyFixed = solverDof === 0
          || (tree.joints.length > 0 && tree.joints.every(j => j.type === 'fixed') && tree.problems.length === 0);
        if (isFullyFixed) return null;
        const drivableMates = (doc?.mates ?? []).filter(
          m => m.kind === 'angle' || m.kind === 'distance' || m.kind === 'path' || m.kind === 'slot' || m.kind === 'gear' || m.kind === 'rack-pinion' || m.kind === 'screw',
        );
        if (drivableMates.length === 0) return null;
        return (
          <div className="mt-1.5 grid gap-1.5 rounded border border-border/60 bg-muted/20 p-2" data-joints-multidof-controls="true">
            <div className="text-[11px] font-semibold text-foreground">{t('jointsPanel.multiDofDriveTitle')}</div>
            {drivableMates.map((m, idx) => {
              const isAngle = m.kind === 'angle';
              const isDist = m.kind === 'distance';
              const val = isAngle ? (m.angle ?? 0) : isDist ? (m.distance ?? 0) : (m.driveAngle ?? m.pathRatio ?? 0);
              const min = isAngle ? 0 : isDist ? -200 : 0;
              const max = isAngle ? 360 : isDist ? 200 : (m.kind === 'path' || m.kind === 'slot') ? 1 : 360;
              const step = (m.kind === 'path' || m.kind === 'slot') ? 0.01 : isDist ? 1 : 1;
              const unit = isAngle ? '°' : isDist ? 'mm' : (m.kind === 'path' || m.kind === 'slot') ? '' : '°';
              return (
                <div key={m.id} className="grid gap-1" data-multidof-mate-id={m.id}>
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="truncate font-medium">{mateLabel(m, idx)}</span>
                    <span className="font-mono tabular-nums text-muted-foreground">{val.toFixed(isAngle || isDist ? 1 : 2)}{unit}</span>
                  </div>
                  <Slider
                    aria-label={`${mateLabel(m, idx)} drive`}
                    min={min}
                    max={max}
                    step={step}
                    value={val}
                    onChange={e => {
                      const nextVal = Number(e.target.value);
                      if (!Number.isFinite(nextVal)) return;
                      if (isAngle) onEditMate(m.id, { angle: nextVal });
                      else if (isDist) onEditMate(m.id, { distance: nextVal });
                      else if (m.kind === 'path' || m.kind === 'slot') onEditMate(m.id, { pathRatio: nextVal });
                      else onEditMate(m.id, { driveAngle: nextVal });
                    }}
                  />
                </div>
              );
            })}
          </div>
        );
      })()}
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

/** Format displayed pose values without IEEE-754 radian↔degree round-trip noise or sub-1e-6 scientific notation (#2038, #1807). */
export function formatJointPoseDraft(value: number): string {
  if (!Number.isFinite(value)) return '0';
  if (Math.abs(value) < 1e-6) return '0';
  const rounded = Math.round(value * 1e6) / 1e6;
  const clean = Math.abs(value - rounded) < 1e-9 ? rounded : value;
  return String(Object.is(clean, -0) ? 0 : clean);
}

const BUILTIN_PRESET_MOTION_KEYS: Readonly<Record<string, string>> = Object.freeze({
  wave: 'jointsPanel.presetMotion.wave',
  pick: 'jointsPanel.presetMotion.pick',
  reach: 'jointsPanel.presetMotion.reach',
  box: 'jointsPanel.presetMotion.box',
  'look around': 'jointsPanel.presetMotion.look_around',
  grip: 'jointsPanel.presetMotion.grip',
  crank: 'jointsPanel.presetMotion.crank',
  turn: 'jointsPanel.presetMotion.turn',
});

export function localizeSavedMotionName(rawName: string, t: (key: string) => string): string {
  const key = BUILTIN_PRESET_MOTION_KEYS[rawName.trim().toLowerCase()];
  if (!key) return rawName;
  const translated = t(key);
  return translated && translated !== key ? translated : rawName;
}

/**
 * Localizes raw kernel motion/path refusal strings (`[LIMITS_MISSING]`, `[LIMITS_BAD]`,
 * `[JOINT_LIMIT]`, `[JOINT_MIMIC]`, `[LOOP_OPEN]`, `[NO_CLOSURE]`, `[DEAD_POINT]`, `[BRANCH_FLIP]`)
 * and resolves raw internal joint IDs (`base~g2`, `p1~p2#0`) to human-readable part-pair labels (#2027).
 */
export function localizeMotionRefusalMessage(
  rawProblem: string,
  tree: JointTree,
  nameOf: (linkId: string) => string,
  t: (key: string, vars?: Record<string, string | number>) => string,
  withPrefix = false,
): string {
  const trimmed = rawProblem.trim();
  const codeMatch = /^\[([A-Z_]+)\]\s*(.*)$/.exec(trimmed);
  const code = codeMatch?.[1] ?? '';
  const body = (codeMatch ? codeMatch[2]! : trimmed).trim();
  const formatJointToken = (jointKey: string): string =>
    formatMissingLimitJoints([jointKey], tree.joints, nameOf, k => t(k));

  let localized = body;
  const limMissingMatch = /^joint\s+([^\s]+)\s+has no velocity and acceleration limits/i.exec(body);
  if (code === 'LIMITS_MISSING' || limMissingMatch) {
    const jointKey = limMissingMatch?.[1];
    const jointsLabel = jointKey ? formatJointToken(jointKey) : body;
    localized = t('jointsPanel.motionRefused.limitsMissing', { joints: jointsLabel });
  } else if (code === 'LIMITS_BAD') {
    const badKeyMatch = /^([^\s:.]+)/.exec(body);
    const jointsLabel = badKeyMatch?.[1] ? formatJointToken(badKeyMatch[1]) : body;
    localized = t('jointsPanel.motionRefused.limitsBad', { joints: jointsLabel });
  } else if (code === 'JOINT_LIMIT') {
    const jlMatch = /(?:follower\s+)?([^\s=]+)\s*=/.exec(body);
    const jointLabel = jlMatch?.[1] ? formatJointToken(jlMatch[1]) : body;
    localized = t('jointsPanel.motionRefused.jointLimit', { joint: jointLabel });
  } else if (code === 'JOINT_MIMIC') {
    const jmMatch = /(?::\s*)?([^\s:]+)\s+follows\s+([^\s(]+)/i.exec(body);
    localized = t('jointsPanel.motionRefused.jointMimic', {
      joint: jmMatch?.[1] ? formatJointToken(jmMatch[1]) : body,
      leader: jmMatch?.[2] ? formatJointToken(jmMatch[2]) : '',
    });
  } else if (code === 'LOOP_OPEN' || code === 'LOOP_PASSIVE') {
    localized = t('jointsPanel.motionRefused.loopOpen');
  } else if (code === 'NO_CLOSURE') {
    localized = t('jointsPanel.motionRefused.noClosure');
  } else if (code === 'BRANCH_FLIP' || code === 'DEAD_POINT') {
    localized = t('jointsPanel.motionRefused.branchFlip');
  }

  return withPrefix ? t('jointsPanel.motionRefused.prefix', { reason: localized }) : localized;
}

/** Explicit numeric preview input. Values and bounds arrive in core radians/mm. */
function JointPoseInput({ joint, doc, value, playing = false, resetKey, onValue, onCommitJointPose }: { joint: Joint; doc?: StudioDoc; value: number; playing?: boolean; resetKey: number; onValue(key: string, value: number): void; onCommitJointPose?(key: string, value: number): void }) {
  const t = useStudioT();
  const turn = joint.type !== 'prismatic', shown = turn ? value * DEG : value, unit = turn ? t('jointsPanel.unit.deg') : 'mm';
  const ariaUnit = turn ? 'degree' : 'mm';
  const shownDraft = playing
    ? formatJointPoseLive(shown)
    : formatJointPoseDraft(shown);
  const [draft, setDraft] = useState(shownDraft), [error, setError] = useState<string | null>(null);
  const baselineRef = useRef<number>(value);
  const wasPlayingRef = useRef<boolean>(playing);
  const errorId = useId(), lower = joint.limit?.lower, upper = joint.limit?.upper;
  useEffect(() => {
    baselineRef.current = 0;
  }, [resetKey, joint.key, doc]);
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
  useEffect(() => { setDraft(shownDraft); setError(null); }, [resetKey, doc, shownDraft, value, playing, joint.key, joint.type, lower, upper]);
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
    if (!draft.trim() || !Number.isFinite(Number(draft))) { setError(t('jointsPanel.poseError.notFinite', { unit })); return; }
    const entered = Number(draft);
    // Reuse exact core values for an unchanged display or an exactly displayed endpoint; no tolerance or clamp.
    const core = !turn ? entered : (draft.trim() === shownDraft || entered === shown) ? value
      : lower !== undefined && entered === lower * DEG ? lower
      : upper !== undefined && entered === upper * DEG ? upper : entered / DEG;
    if (!Number.isFinite(core)) { setError(t('jointsPanel.poseError.notFinite', { unit })); return; }
    if (lower !== undefined && core < lower) { setError(t('jointsPanel.poseError.belowMin', { min: formatJointPoseDraft(turn ? lower * DEG : lower), unit })); return; }
    if (upper !== undefined && core > upper) { setError(t('jointsPanel.poseError.aboveMax', { max: formatJointPoseDraft(turn ? upper * DEG : upper), unit })); return; }
    baselineRef.current = core;
    if (onCommitJointPose) onCommitJointPose(joint.key, core);
    else onValue(joint.key, core);
    setDraft(formatJointPoseDraft(turn ? core * DEG : core));
    setError(null);
  };
  return <div className="min-w-0 py-0.5 text-[11px]" onKeyDown={event => event.stopPropagation()} onKeyUp={event => event.stopPropagation()}>
    <div className="flex flex-wrap items-center gap-1">
      <label className="flex min-w-0 flex-1 items-center gap-1"><span className="shrink-0 whitespace-nowrap">{t('jointsPanel.pose', { unit })}</span>
        <Input type="number" step="any" autoComplete="off" data-1p-ignore="true" data-lpignore="true" data-form-type="other"
          className="min-w-[4.75rem] w-24 flex-1 font-mono tabular-nums" aria-label={`Joint ${joint.key} pose (${ariaUnit})`}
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
    <Input className="kv-input" aria-label={t('jointsPanel.aria.motionName')} placeholder={placeholder} value={name} onChange={e => setName(e.target.value)} onKeyDown={e => e.stopPropagation()} style={{ flex: 1 }} />
    <Button variant="secondary" size="sm" aria-label="Save as motion" disabled={disabled} title={saved.includes(n) ? `Replace the saved motion “${n}”` : 'Keep this motion in the document, to play again'} onClick={() => { onSave(n); setName(''); }}>{t('jointsPanel.saveMotion')}</Button>
  </div>;
}

const LIMIT_ERROR_KEY: Record<
  JointLimitValidationErrorCode,
  | 'jointsPanel.limitError.notFinite'
  | 'jointsPanel.limitError.pairRequired'
  | 'jointsPanel.limitError.lowerGteUpper'
  | 'jointsPanel.limitError.velocityPositive'
  | 'jointsPanel.limitError.effortPositive'
  | 'jointsPanel.limitError.dampingNegative'
  | 'jointsPanel.limitError.frictionNegative'
  | 'jointsPanel.limitError.gearRatioPositive'
  | 'jointsPanel.limitError.estopPositive'
> = {
  not_finite: 'jointsPanel.limitError.notFinite',
  pair_required: 'jointsPanel.limitError.pairRequired',
  lower_gte_upper: 'jointsPanel.limitError.lowerGteUpper',
  velocity_non_positive: 'jointsPanel.limitError.velocityPositive',
  effort_non_positive: 'jointsPanel.limitError.effortPositive',
  damping_negative: 'jointsPanel.limitError.dampingNegative',
  friction_negative: 'jointsPanel.limitError.frictionNegative',
  gear_ratio_non_positive: 'jointsPanel.limitError.gearRatioPositive',
  estop_non_positive: 'jointsPanel.limitError.estopPositive',
};

/** Inline editor for per-joint motion range, velocity, effort limits, and actuator dynamics (#747 / #1482). */
function JointLimitEditor({
  joint,
  doc,
  onSave,
  onCancel,
}: {
  joint: Joint;
  doc?: StudioDoc;
  onSave(settings: JointSettingsWithActuator | null): void;
  onCancel(): void;
}) {
  const t = useStudioT();
  const units = jointLimitUnitsFor(joint.type);
  const errorId = useId();
  const [draft, setDraft] = useState<JointLimitDraft>(() => jointLimitEditorInitialDraft(joint, doc));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setDraft(jointLimitEditorInitialDraft(joint, doc));
    setError(null);
  }, [joint.key, joint.type, joint.limit?.lower, joint.limit?.upper, joint.limit?.velocity, joint.limit?.effort, doc?.robot?.joints]);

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
        <label className="col-span-2 flex flex-col gap-0.5">
          <span className="muted">{t('jointsPanel.actuator.controlMode')}</span>
          <Select
            value={draft.controlMode || '__unset__'}
            onValueChange={v => updateField('controlMode', (v === '__unset__' ? '' : v) as '' | JointControlMode)}
          >
            <SelectTrigger
              className="h-7 w-full px-1.5 text-[11px]"
              data-joint-actuator-input="controlMode"
              aria-label={`Joint ${joint.key} control mode`}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__unset__" className="text-[11px]">{t('jointsPanel.actuator.modeUnset')}</SelectItem>
              <SelectItem value="motor" className="text-[11px]">{t('jointsPanel.actuator.modeMotor')}</SelectItem>
              <SelectItem value="position" className="text-[11px]">{t('jointsPanel.actuator.modePosition')}</SelectItem>
              <SelectItem value="velocity" className="text-[11px]">{t('jointsPanel.actuator.modeVelocity')}</SelectItem>
            </SelectContent>
          </Select>
        </label>
        <label className="flex flex-col gap-0.5">
          <span className="muted">{t('jointsPanel.actuator.damping')}</span>
          <Input
            type="number"
            step="any"
            min={0}
            className="h-7 px-1.5 text-[11px] font-mono"
            data-joint-actuator-input="damping"
            aria-label={`Joint ${joint.key} damping`}
            value={draft.damping ?? ''}
            placeholder="0.1"
            onChange={event => updateField('damping', event.target.value)}
            onKeyDown={onFieldKeyDown}
          />
        </label>
        <label className="flex flex-col gap-0.5">
          <span className="muted">{t('jointsPanel.actuator.friction')}</span>
          <Input
            type="number"
            step="any"
            min={0}
            className="h-7 px-1.5 text-[11px] font-mono"
            data-joint-actuator-input="friction"
            aria-label={`Joint ${joint.key} friction`}
            value={draft.friction ?? ''}
            placeholder="0.05"
            onChange={event => updateField('friction', event.target.value)}
            onKeyDown={onFieldKeyDown}
          />
        </label>
        <label className="flex flex-col gap-0.5">
          <span className="muted">{t('jointsPanel.actuator.gearRatio')}</span>
          <Input
            type="number"
            step="any"
            min={0}
            className="h-7 px-1.5 text-[11px] font-mono"
            data-joint-actuator-input="mechanicalReduction"
            aria-label={`Joint ${joint.key} gear ratio`}
            value={draft.mechanicalReduction ?? ''}
            placeholder="1"
            onChange={event => updateField('mechanicalReduction', event.target.value)}
            onKeyDown={onFieldKeyDown}
          />
        </label>
        <label className="flex flex-col gap-0.5">
          <span className="muted">{t('jointsPanel.actuator.estopLimit')}</span>
          <Input
            type="number"
            step="any"
            min={0}
            className="h-7 px-1.5 text-[11px] font-mono"
            data-joint-actuator-input="estopLimit"
            aria-label={`Joint ${joint.key} E-Stop limit`}
            value={draft.estopLimit ?? ''}
            placeholder="50"
            onChange={event => updateField('estopLimit', event.target.value)}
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

/** Inline editor for attaching Tool/TCP and Sensor (Camera/LiDAR/IMU) frames to assembly links (#1482). */
function RobotFrameEditor({
  tree,
  nameOf,
  editingName,
  existingSettings,
  onCancelEdit,
  onSave,
}: {
  tree: JointTree;
  nameOf(linkId: string): string;
  editingName?: string | null;
  existingSettings?: FrameSettings;
  onCancelEdit?(): void;
  onSave(name: string, settings: FrameSettings): boolean | void;
}) {
  const t = useStudioT();
  const defaultLink = deepestRobotLink(tree);
  const [draft, setDraft] = useState<RobotFrameDraft>({
    name: 'tcp',
    link: defaultLink,
    kind: 'tool',
    x: '0',
    y: '0',
    z: '20',
    rx: '0',
    ry: '0',
    rz: '0',
  });
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!editingName || !existingSettings) return;
    setDraft({
      name: editingName,
      link: existingSettings.link,
      kind: existingSettings.kind === 'sensor' ? 'sensor' : 'tool',
      x: String(existingSettings.position?.[0] ?? 0),
      y: String(existingSettings.position?.[1] ?? 0),
      z: String(existingSettings.position?.[2] ?? 0),
      rx: String(existingSettings.rotation?.[0] ?? 0),
      ry: String(existingSettings.rotation?.[1] ?? 0),
      rz: String(existingSettings.rotation?.[2] ?? 0),
    });
    setError(null);
  }, [editingName, existingSettings]);
  const update = (field: keyof RobotFrameDraft, value: string) => {
    setDraft(prev => ({ ...prev, [field]: value }));
    setError(null);
  };
  const submit = () => {
    const validated = validateRobotFrameDraft(draft);
    if (!validated.ok) {
      setError(
        validated.code === 'name_invalid'
          ? t('jointsPanel.frames.errorName')
          : validated.code === 'link_missing'
            ? t('jointsPanel.frames.errorLink')
            : t('jointsPanel.frames.errorPose'),
      );
      return;
    }
    const ok = onSave(validated.name, validated.settings);
    if (ok !== false) setError(null);
  };
  return (
    <div className="mt-1 space-y-1.5 rounded border border-border/70 bg-secondary/20 p-2" onKeyDown={e => e.stopPropagation()} onKeyUp={e => e.stopPropagation()}>
      <div className="flex flex-wrap gap-1">
        {ROBOT_FRAME_PRESETS.map(p => (
          <Button
            key={p.id}
            type="button"
            variant="outline"
            size="xs"
            className="h-5 px-1.5 text-[10px]"
            onClick={() => {
              setDraft({
                name: p.defaultName,
                link: draft.link || defaultLink,
                kind: p.kind,
                x: String(p.position[0]),
                y: String(p.position[1]),
                z: String(p.position[2]),
                rx: String(p.rotation[0]),
                ry: String(p.rotation[1]),
                rz: String(p.rotation[2]),
              });
              setError(null);
            }}
          >
            {p.id.toUpperCase()}
          </Button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-1">
        <label className="flex flex-col gap-0.5">
          <span className="muted">{t('jointsPanel.frames.name')}</span>
          <Input className="h-6 px-1.5 font-mono text-[11px]" data-robot-frame-input="name" value={draft.name} onChange={e => update('name', e.target.value)} />
        </label>
        <label className="flex flex-col gap-0.5">
          <span className="muted">{t('jointsPanel.frames.kind')}</span>
          <Select value={draft.kind} onValueChange={v => update('kind', v)}>
            <SelectTrigger className="h-6 w-full px-1.5 text-[11px]" data-robot-frame-input="kind" size="sm"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value="tool" className="text-[11px]">{t('jointsPanel.frames.kindTool')}</SelectItem>
              <SelectItem value="sensor" className="text-[11px]">{t('jointsPanel.frames.kindSensor')}</SelectItem>
            </SelectContent>
          </Select>
        </label>
        <label className="col-span-2 flex flex-col gap-0.5">
          <span className="muted">{t('jointsPanel.frames.link')}</span>
          <Select value={draft.link} onValueChange={v => update('link', v)}>
            <SelectTrigger className="h-6 w-full px-1.5 text-[11px]" data-robot-frame-input="link" size="sm"><SelectValue /></SelectTrigger>
            <SelectContent>
              {tree.links.filter(l => l.part !== null).map(l => (
                <SelectItem key={l.id} value={l.id} className="text-[11px]">{nameOf(l.id)}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>
      </div>
      <div className="muted text-[10px]">{t('jointsPanel.frames.positionMm')}</div>
      <div className="grid grid-cols-3 gap-1">
        {(['x', 'y', 'z'] as const).map(axis => (
          <Input key={axis} type="number" step="any" className="h-6 px-1 font-mono text-[11px]" aria-label={`Frame ${axis.toUpperCase()} mm`} value={draft[axis]} onChange={e => update(axis, e.target.value)} />
        ))}
      </div>
      <div className="muted text-[10px]">{t('jointsPanel.frames.rotationDeg')}</div>
      <div className="grid grid-cols-3 gap-1">
        {(['rx', 'ry', 'rz'] as const).map(axis => (
          <Input key={axis} type="number" step="any" className="h-6 px-1 font-mono text-[11px]" aria-label={`Frame ${axis.toUpperCase()} deg`} value={draft[axis]} onChange={e => update(axis, e.target.value)} />
        ))}
      </div>
      {error && <div className="hud-error" role="alert">{error}</div>}
      <div className="flex items-center gap-1">
        <Button type="button" variant="secondary" size="xs" className="flex-1" data-robot-frame-save="true" onClick={submit}>
          {t(editingName ? 'jointsPanel.frames.update' : 'jointsPanel.frames.save')}
        </Button>
        {editingName && onCancelEdit && (
          <Button type="button" variant="ghost" size="xs" onClick={onCancelEdit}>
            {t('jointsPanel.cancel')}
          </Button>
        )}
      </div>
    </div>
  );
}

/** Live Assembly TCP Inverse Kinematics (IK) target editor (#1482, #1719). */
function RobotTcpIkEditor({
  tree,
  doc,
  resetKey = 0,
  currentPose,
  nameOf,
  onApplyPose,
  onCheckCollision,
}: {
  tree: JointTree;
  doc?: StudioDoc;
  resetKey?: number;
  currentPose: Readonly<Record<string, number>>;
  nameOf(linkId: string): string;
  onApplyPose(pose: Record<string, number>): void;
  onCheckCollision?: (absPose: Record<string, number>) => { readonly clashCount: number; readonly totalOverlapVolumeMm3: number };
}) {
  const t = useStudioT();
  const defaultTarget = defaultMovableIkTarget(tree);
  const [targetKey, setTargetKey] = useState(defaultTarget);
  const [x, setX] = useState('0');
  const [y, setY] = useState('0');
  const [z, setZ] = useState('0');
  const [avoidCollisions, setAvoidCollisions] = useState(true);
  const [prevPose, setPrevPose] = useState<Record<string, number> | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const parseRef = (key: string): { kind: 'frame'; name: string } | { kind: 'link'; id: string } =>
    key.startsWith('frame:') ? { kind: 'frame', name: key.slice(6) } : { kind: 'link', id: key.slice(5) };

  const currentPoseRef = useRef(currentPose);
  currentPoseRef.current = currentPose;
  const lastResetKeyRef = useRef(resetKey);

  // Reset stale IK convergence banner / undo pose when Home Pose is clicked or document switches (#2025).
  useEffect(() => {
    const isHomeReset = resetKey !== lastResetKeyRef.current;
    lastResetKeyRef.current = resetKey;
    setPrevPose(null);
    setStatus(null);
    setError(null);
    const pos = readCurrentTcpWorldMm(tree, parseRef(targetKey), isHomeReset ? {} : currentPoseRef.current);
    if (pos) {
      setX(mm1(pos[0]));
      setY(mm1(pos[1]));
      setZ(mm1(pos[2]));
    }
  }, [resetKey, doc]);

  // When the kinematic tree updates (e.g. a new frame is saved or base link changes) and the
  // currently selected target no longer exists or is stuck on a fixed link while a movable target exists,
  // auto-select the distal movable target (#1526).
  useEffect(() => {
    const parsed = parseRef(targetKey);
    const exists = parsed.kind === 'frame'
      ? (tree.frames ?? []).some(f => f.name === parsed.name)
      : tree.links.some(l => l.id === parsed.id);
    if (!exists) {
      setTargetKey(defaultMovableIkTarget(tree));
      return;
    }
    const attachedLink = parsed.kind === 'frame'
      ? tree.frames?.find(f => f.name === parsed.name)?.link
      : parsed.id;
    if (attachedLink && !isMovableRobotLink(tree, attachedLink)) {
      const next = defaultMovableIkTarget(tree);
      if (next !== targetKey) {
        const nextParsed = parseRef(next);
        const nextLink = nextParsed.kind === 'frame'
          ? tree.frames?.find(f => f.name === nextParsed.name)?.link
          : nextParsed.id;
        if (nextLink && isMovableRobotLink(tree, nextLink)) {
          setTargetKey(next);
        }
      }
    }
  }, [tree]);

  const readCurrent = () => {
    const pos = readCurrentTcpWorldMm(tree, parseRef(targetKey), currentPoseRef.current);
    if (!pos) return;
    setX(mm1(pos[0]));
    setY(mm1(pos[1]));
    setZ(mm1(pos[2]));
    setError(null);
  };

  useEffect(() => {
    const pos = readCurrentTcpWorldMm(tree, parseRef(targetKey), currentPoseRef.current);
    if (pos) {
      setX(mm1(pos[0]));
      setY(mm1(pos[1]));
      setZ(mm1(pos[2]));
    }
  }, [tree, targetKey]);

  const solveAt = (coords: readonly [number, number, number]) => {
    const outcome = solveAssemblyTcpIk(tree, {
      targetRef: parseRef(targetKey),
      targetMm: coords,
      mode: 'position',
      currentPose: currentPoseRef.current,
    });
    if (!outcome.ok) {
      setError(localizeIkErrorMessage(outcome.message, t));
      setStatus(null);
      return;
    }
    const cleanedQ: Record<string, number> = {};
    for (const [k, v] of Object.entries(outcome.result.q)) {
      cleanedQ[k] = Number.isFinite(v) && Math.abs(v) < 1e-6 ? 0 : v;
    }
    const nextAbsPose = { ...currentPoseRef.current, ...cleanedQ };
    const errMmNum = outcome.result.errorM * 1000;
    const errMm = errMmNum.toFixed(2);
    if (!outcome.result.reached && errMmNum > 5) {
      setError(t('jointsPanel.ik.unreachableBlocked', { errMm, iters: outcome.result.iterations }));
      setStatus(null);
      return;
    }
    if (avoidCollisions && onCheckCollision) {
      const collision = onCheckCollision(nextAbsPose);
      if (collision.clashCount > 0) {
        setError(t('jointsPanel.ik.selfCollisionBlocked', { count: collision.clashCount }));
        setStatus(null);
        return;
      }
    }
    setPrevPose({ ...currentPoseRef.current });
    onApplyPose(nextAbsPose);
    setError(null);
    const baseMsg = outcome.result.reached
      ? t('jointsPanel.ik.reached', { errMm, iters: outcome.result.iterations })
      : t('jointsPanel.ik.unreached', { errMm, iters: outcome.result.iterations });
    setStatus(baseMsg + (outcome.result.singular ? t('jointsPanel.ik.singular') : ''));
  };

  const solve = () => solveAt([Number(x), Number(y), Number(z)]);

  const solveAtRef = useRef(solveAt);
  solveAtRef.current = solveAt;
  const dragOriginRef = useRef<[number, number, number] | null>(null);

  useEffect(() => {
    const nx = Number(x);
    const ny = Number(y);
    const nz = Number(z);
    if (!Number.isFinite(nx) || !Number.isFinite(ny) || !Number.isFinite(nz)) {
      clearRobotIkTarget();
      return;
    }
    publishRobotIkTarget({
      active: true,
      origin: [nx, ny, nz],
      targetLabel: targetKey,
      onMove: (nextOrigin, done) => {
        if (!dragOriginRef.current) dragOriginRef.current = [nx, ny, nz];
        setX(mm1(nextOrigin[0]));
        setY(mm1(nextOrigin[1]));
        setZ(mm1(nextOrigin[2]));
        if (done) {
          dragOriginRef.current = null;
          solveAtRef.current(nextOrigin);
        }
      },
      onCancel: () => {
        const orig = dragOriginRef.current;
        dragOriginRef.current = null;
        if (orig) {
          setX(mm1(orig[0]));
          setY(mm1(orig[1]));
          setZ(mm1(orig[2]));
        }
      },
    });
  }, [x, y, z, targetKey]);

  useEffect(() => () => {
    clearRobotIkTarget();
  }, []);

  return (
    <div className="mt-1 space-y-1.5 rounded border border-border/70 bg-secondary/20 p-2" onKeyDown={e => e.stopPropagation()} onKeyUp={e => e.stopPropagation()}>
      <label className="flex flex-col gap-0.5">
        <span className="muted">{t('jointsPanel.ik.targetRef')}</span>
        <Select value={targetKey || undefined} onValueChange={v => setTargetKey(v)}>
          <SelectTrigger className="h-6 w-full px-1.5 text-[11px]" data-robot-ik-target="true" size="sm"><SelectValue /></SelectTrigger>
          <SelectContent>
            {(tree.frames ?? []).map(f => (
              <SelectItem key={`frame:${f.name}`} value={`frame:${f.name}`} className="text-[11px]">{f.name} ({f.kind ?? 'frame'})</SelectItem>
            ))}
            {tree.links.filter(l => l.part !== null).map(l => (
              <SelectItem key={`link:${l.id}`} value={`link:${l.id}`} className="text-[11px]">{nameOf(l.id)}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </label>
      <div className="grid grid-cols-3 gap-1">
        <label className="flex flex-col gap-0.5"><span className="muted">X (mm)</span><Input type="number" step="any" className="h-6 px-1 font-mono text-[11px]" data-robot-ik-input="x" value={x} onChange={e => setX(e.target.value)} /></label>
        <label className="flex flex-col gap-0.5"><span className="muted">Y (mm)</span><Input type="number" step="any" className="h-6 px-1 font-mono text-[11px]" data-robot-ik-input="y" value={y} onChange={e => setY(e.target.value)} /></label>
        <label className="flex flex-col gap-0.5"><span className="muted">Z (mm)</span><Input type="number" step="any" className="h-6 px-1 font-mono text-[11px]" data-robot-ik-input="z" value={z} onChange={e => setZ(e.target.value)} /></label>
      </div>
      {onCheckCollision && (
        <label className="flex cursor-pointer items-center gap-1.5 text-[10.5px] text-muted-foreground">
          <Checkbox checked={avoidCollisions} onCheckedChange={checked => setAvoidCollisions(checked)} data-robot-ik-collision-guard="true" />
          <span>{t('jointsPanel.ik.collisionGuard')}</span>
        </label>
      )}
      <div className="muted text-[10px]" data-robot-ik-gizmo-hint="true">{t('jointsPanel.ik.gizmoHint')}</div>
      <div className="flex flex-wrap gap-1">
        <Button type="button" variant="default" size="xs" data-robot-ik-solve="true" onClick={solve}>{t('jointsPanel.ik.solveApply')}</Button>
        <Button type="button" variant="outline" size="xs" onClick={readCurrent}>{t('jointsPanel.ik.readCurrent')}</Button>
        {prevPose && (
          <Button type="button" variant="ghost" size="xs" data-robot-ik-undo="true" onClick={() => { onApplyPose(prevPose); setPrevPose(null); setStatus(null); }}>
            {t('jointsPanel.ik.undoPose')}
          </Button>
        )}
      </div>
      {error && <div className="hud-error" role="alert">{error}</div>}
      {status && <div className="muted" role="status" data-robot-ik-status="true">{status}</div>}
    </div>
  );
}

/** Manual SI mass/CoM/6-component inertia tensor override editor for an assembly link (#1482). */
function LinkInertiaOverrideEditor({
  link,
  existing,
  onSave,
  onCancel,
}: {
  link: LinkInertia;
  existing?: PhysicalOverride;
  onSave(override: PhysicalOverride | null): void;
  onCancel(): void;
}) {
  const t = useStudioT();
  const [ixx0, iyy0, izz0, ixy0, ixz0, iyz0] = extractInertiaTensor6(link.inertia);
  const [draft, setDraft] = useState<LinkInertiaOverrideDraft>(() => ({
    massKg: String(existing?.massKg ?? Number(link.massKg.toPrecision(4))),
    comX: String(existing?.centerOfMassLocal?.[0] ?? Number((link.comM[0] * 1000).toFixed(2))),
    comY: String(existing?.centerOfMassLocal?.[1] ?? Number((link.comM[1] * 1000).toFixed(2))),
    comZ: String(existing?.centerOfMassLocal?.[2] ?? Number((link.comM[2] * 1000).toFixed(2))),
    ixx: String(Array.isArray(existing?.inertiaTensorLocal) ? existing.inertiaTensorLocal[0] : Number(ixx0.toPrecision(4))),
    iyy: String(Array.isArray(existing?.inertiaTensorLocal) ? existing.inertiaTensorLocal[1] : Number(iyy0.toPrecision(4))),
    izz: String(Array.isArray(existing?.inertiaTensorLocal) ? existing.inertiaTensorLocal[2] : Number(izz0.toPrecision(4))),
    ixy: String(Array.isArray(existing?.inertiaTensorLocal) ? existing.inertiaTensorLocal[3] : Number(ixy0.toPrecision(4))),
    ixz: String(Array.isArray(existing?.inertiaTensorLocal) ? existing.inertiaTensorLocal[4] : Number(ixz0.toPrecision(4))),
    iyz: String(Array.isArray(existing?.inertiaTensorLocal) ? existing.inertiaTensorLocal[5] : Number(iyz0.toPrecision(4))),
    provenance: existing?.provenance ?? 'measured',
  }));
  const [error, setError] = useState<string | null>(null);
  const update = (field: keyof LinkInertiaOverrideDraft, value: string) => {
    setDraft(prev => ({ ...prev, [field]: value }));
    setError(null);
  };
  const submit = () => {
    const res = validateLinkInertiaOverrideDraft(draft);
    if (!res.ok) {
      setError(res.message);
      return;
    }
    onSave(res.override);
  };
  return (
    <div className="mt-1 space-y-1 rounded border border-border/70 bg-secondary/20 p-2 text-[11px]" data-link-inertia-editor={link.link} onKeyDown={e => e.stopPropagation()} onKeyUp={e => e.stopPropagation()}>
      <label className="flex flex-col gap-0.5">
        <span className="muted">{t('jointsPanel.inertia.massKg')}</span>
        <Input type="number" step="any" min={0} className="h-6 px-1 font-mono text-[11px]" value={draft.massKg} onChange={e => update('massKg', e.target.value)} />
      </label>
      <div className="muted text-[10px]">{t('jointsPanel.inertia.comMm')}</div>
      <div className="grid grid-cols-3 gap-1">
        {(['comX', 'comY', 'comZ'] as const).map(k => (
          <Input key={k} type="number" step="any" className="h-6 px-1 font-mono text-[11px]" value={draft[k]} onChange={e => update(k, e.target.value)} />
        ))}
      </div>
      <div className="muted text-[10px]">{t('jointsPanel.inertia.tensorLabel')} (Ixx, Iyy, Izz, Ixy, Ixz, Iyz)</div>
      <div className="grid grid-cols-3 gap-1">
        {(['ixx', 'iyy', 'izz', 'ixy', 'ixz', 'iyz'] as const).map(k => (
          <Input key={k} type="number" step="any" className="h-6 px-1 font-mono text-[11px]" aria-label={k.toUpperCase()} value={draft[k]} onChange={e => update(k, e.target.value)} />
        ))}
      </div>
      {error && <div className="hud-error" role="alert">{error}</div>}
      <div className="flex flex-wrap gap-1 pt-0.5">
        <Button type="button" variant="default" size="xs" data-link-inertia-save={link.link} onClick={submit}>{t('jointsPanel.inertia.saveOverride')}</Button>
        {existing && <Button type="button" variant="outline" size="xs" data-link-inertia-clear={link.link} onClick={() => onSave(null)}>{t('jointsPanel.inertia.clearOverride')}</Button>}
        <Button type="button" variant="ghost" size="xs" onClick={onCancel}>{t('jointsPanel.cancel')}</Button>
      </div>
    </div>
  );
}
