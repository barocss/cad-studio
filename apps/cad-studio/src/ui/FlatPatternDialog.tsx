// A sheet-metal body's flat pattern (R12.2, D117; D2026 #199 DXF roles & bend/included angles):
// drawn to scale — outer/inner cut contours, optional dashed bend centerlines and notes — and exported
// as DXF (2000 or R12) through the kernel's flat document and writer without mutating document state or Undo.
import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { DxfDocument, DxfVersion } from '@barocss/cad';
import {
  bendAllowance, bendDeduction, flatPatternDxf, includedBendAngle,
  type FlatPattern, type FlatPatternDxfOptions, type FlatPatternDxfProfile,
} from '@barocss/cad-sheet';
import { flatLoopPath, flatOpenPath } from './flatPatternPath';
import { layoutFlatPatternLabels, type FlatPatternLabelInput, type FlatPatternObstacleBox } from './flatPatternLabels';
import { downloadBytes } from './files';
import { Icon } from './atoms';
import { CONTROL } from './panelStyles';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import {
  formatBendDetailSummary,
  formatFlatPatternDimensionMm,
  formatFlatPatternPartLabel,
  getFlatPatternCopy,
  getFlatPatternModalFooterLayout,
} from '../sheet/flatPatternModalI18n';

const f2 = (v: number) => formatFlatPatternDimensionMm(v);
const fDeg = (v: number) => String(+v.toFixed(2));

export interface FlatBendAction {
  featureId: string;
  bend: FlatPattern['bends'][number];
  disabled: boolean;
  radiusSource: string;
  ruleSource: string;
  onEdit: () => void;
  onEditRules: () => void;
}

export interface FlatPatternDialogProps {
  flat: FlatPattern;
  name: string;
  onClose: () => void;
  onEditSharedRules?: () => void;
  onWriteDxf?: (document: DxfDocument, version: DxfVersion, fileNameHint?: string) => Promise<Uint8Array | { error: string } | null>;
  bendActions?: readonly FlatBendAction[];
}

export function FlatPatternDialog({ flat, name, onClose, onEditSharedRules, onWriteDxf, bendActions = [] }: FlatPatternDialogProps) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const footerLayout = getFlatPatternModalFooterLayout();
  const [version, setVersion] = useState<DxfVersion>('AC1015');
  const [profile, setProfile] = useState<FlatPatternDxfProfile>('default');
  const [includeBendLines, setIncludeBendLines] = useState<boolean>(true);
  const [includeBendNotes, setIncludeBendNotes] = useState<boolean>(true);
  const [includeIncludedAngle, setIncludeIncludedAngle] = useState<boolean>(false);

  // #679: Allow dismissing Flat Pattern modal with Escape without leaking the key to the viewport.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.isComposing && (e.code === 'Escape' || e.key === 'Escape')) {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const rawMax = flat.box?.max;
  const w = Number.isFinite(rawMax?.[0]) && rawMax![0] > 0 ? rawMax![0] : 100;
  const h = Number.isFinite(rawMax?.[1]) && rawMax![1] > 0 ? rawMax![1] : 100;
  const m = Math.max(w, h) * 0.06 + 2;
  const flatBends = Array.isArray(flat.bends) ? flat.bends : [];
  const flatLoops = Array.isArray(flat.loops) ? flat.loops : [];
  const isCutOnly = profile === 'cut-only';
  const showBendLines = !isCutOnly && includeBendLines;
  const showBendNotes = !isCutOnly && includeBendNotes;

  const onProfileChange = (next: FlatPatternDxfProfile) => {
    setProfile(next);
    if (next === 'cut-only') {
      setIncludeBendLines(false);
      setIncludeBendNotes(false);
      setIncludeIncludedAngle(false);
    } else if (next === 'shop') {
      setIncludeBendLines(true);
      setIncludeBendNotes(true);
      setIncludeIncludedAngle(true);
    } else {
      setIncludeBendLines(true);
      setIncludeBendNotes(true);
      setIncludeIncludedAngle(false);
    }
  };

  const dxfOptions = (): FlatPatternDxfOptions => {
    if (profile === 'cut-only') return { profile: 'cut-only' };
    if (profile === 'default' && includeBendLines && includeBendNotes && !includeIncludedAngle) return {};
    return {
      profile,
      includeBendLines,
      includeBendNotes,
      includeIncludedAngle,
    };
  };

  const exportDxf = async () => {
    if (!onWriteDxf) return;
    const suffix = profile === 'default' ? '' : `-${profile}`;
    const outFileName = `${name}-flat${suffix}.dxf`;
    const result = await onWriteDxf(flatPatternDxf(flat, dxfOptions()), version, outFileName);
    if (result instanceof Uint8Array) {
      downloadBytes(result, outFileName, 'image/vnd.dxf');
    }
  };

  const bendFontSize = Math.max(w, h) / 42;
  const formFontSize = Math.max(w, h) / 46;
  const copy = getFlatPatternCopy(locale);
  const localizeDir = (d: string | undefined) => (String(d ?? 'up').toLowerCase() === 'down' ? copy.down : copy.up);
  const localizeEndCond = (cond: string) => {
    const c = cond.toLowerCase();
    if (c === 'lance') return t('flatPattern.condLance');
    if (c === 'closed') return t('flatPattern.condClosed');
    if (c === 'open') return t('flatPattern.condOpen');
    if (c === 'rounded') return t('flatPattern.condRounded');
    return cond;
  };
  const localizeFormKind = (kind: string | undefined): string | null => {
    if (!kind) return null;
    const k = kind.toLowerCase();
    if (k === 'louver' || k === 'sheet-louver') return t('flatPattern.kindLouver');
    if (k === 'bridge-lance' || k === 'sheet-bridge-lance') return t('flatPattern.kindBridgeLance');
    if (k === 'lance-tab' || k === 'sheet-lance-tab') return t('flatPattern.kindLanceTab');
    if (k === 'dimple' || k === 'sheet-dimple') return t('flatPattern.kindDimple');
    if (k === 'extruded-hole' || k === 'sheet-extruded-hole') return t('flatPattern.kindExtrudedHole');
    if (k === 'knockout' || k === 'sheet-knockout') return t('flatPattern.kindKnockout');
    if (k === 'half-shear' || k === 'sheet-half-shear') return t('flatPattern.kindHalfShear');
    if (k === 'card-guide' || k === 'sheet-card-guide') return t('flatPattern.kindCardGuide');
    return null;
  };
  const formatFormNoteText = (fm: NonNullable<FlatPattern['forms']>[number]) => {
    const explicitKind = localizeFormKind((fm as { kind?: string }).kind);
    if (explicitKind) {
      return t('flatPattern.formNoteTyped', {
        dir: localizeDir(fm.direction),
        kind: explicitKind,
        w: f2(fm.width),
        d: f2(fm.depth),
      });
    }
    return t('flatPattern.formNote', {
      dir: localizeDir(fm.direction),
      cond: localizeEndCond(fm.endCondition),
      w: f2(fm.width),
      d: f2(fm.depth),
    });
  };
  const formatFormRowText = (fm: NonNullable<FlatPattern['forms']>[number]) => {
    const explicitKind = localizeFormKind((fm as { kind?: string }).kind);
    if (explicitKind) {
      return t('flatPattern.formRowTyped', {
        id: fm.id,
        kind: explicitKind,
        w: f2(fm.width),
        d: f2(fm.depth),
        dir: localizeDir(fm.direction),
        path: fm.closed ? t('flatPattern.pathClosed') : t('flatPattern.pathOpen'),
      });
    }
    return t('flatPattern.formRow', {
      id: fm.id,
      cond: localizeEndCond(fm.endCondition),
      w: f2(fm.width),
      d: f2(fm.depth),
      dir: localizeDir(fm.direction),
      path: fm.closed ? t('flatPattern.pathClosed') : t('flatPattern.pathOpen'),
    });
  };
  const labelInputs: FlatPatternLabelInput[] = [];
  if (showBendNotes) {
    flatBends.forEach((b, k) => {
      const owner = bendActions.find(action => action.bend === b);
      const [p, q] = b.centre ?? [[0, 0], [0, 0]];
      const mid = b.arc
        ? [(b.arc.start[0] + b.arc.end[0]) / 2, (b.arc.start[1] + b.arc.end[1]) / 2]
        : [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      const angleDeg = Number.isFinite(b.angle) ? b.angle : 0;
      const radiusMm = Number.isFinite(b.radius) ? b.radius : 0;
      const dirText = localizeDir(b.direction);
      const hasIncluded = angleDeg <= 180 + 1e-6;
      const incl = hasIncluded ? (typeof b.includedAngle === 'number' ? b.includedAngle : includedBendAngle(angleDeg)) : null;
      const noteText = includeIncludedAngle && incl !== null
        ? `${owner ? owner.featureId + ' · ' : ''}${dirText} ${copy.bendWord} ${fDeg(angleDeg)}° (${copy.includedWord} ${fDeg(incl)}°) R${f2(radiusMm)}`
        : `${owner ? owner.featureId + ' · ' : ''}${dirText} ${fDeg(angleDeg)}° R${f2(radiusMm)}`;
      labelInputs.push({ id: `bend-${k}`, x: mid[0], y: h - mid[1], text: noteText, fontSize: bendFontSize });
    });
    (flat.forms ?? []).forEach((fm, k) => {
      const text = formatFormNoteText(fm);
      labelInputs.push({ id: `form-${k}`, x: fm.labelAt[0], y: h - fm.labelAt[1], text, fontSize: formFontSize });
    });
  }
  // Compute bounding boxes of inner cutout loops (e.g. Flat Cut holes/slots) so bend notes
  // offset cleanly clear of cut outlines instead of overlapping them (#1397).
  const cutoutObstacles: FlatPatternObstacleBox[] = [];
  for (let li = 1; li < flatLoops.length; li++) {
    const segs = flatLoops[li]?.segments ?? [];
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const expand = (px: number, py: number) => {
      if (!Number.isFinite(px) || !Number.isFinite(py)) return;
      const sy = h - py;
      if (px < minX) minX = px;
      if (px > maxX) maxX = px;
      if (sy < minY) minY = sy;
      if (sy > maxY) maxY = sy;
    };
    for (const seg of segs) {
      if ('from' in seg && seg.from) expand(seg.from[0], seg.from[1]);
      if ('to' in seg && seg.to) expand(seg.to[0], seg.to[1]);
      if ('center' in seg && seg.center && 'radius' in seg && typeof seg.radius === 'number') {
        expand(seg.center[0] - seg.radius, seg.center[1] - seg.radius);
        expand(seg.center[0] + seg.radius, seg.center[1] + seg.radius);
      }
    }
    if (Number.isFinite(minX) && Number.isFinite(maxX)) {
      const pad = Math.max(0.5, bendFontSize * 0.35);
      cutoutObstacles.push({ x0: minX - pad, y0: minY - pad, x1: maxX + pad, y1: maxY + pad });
    }
  }
  const placedLabels = layoutFlatPatternLabels(labelInputs, cutoutObstacles);
  const flatAreaMm2 = (() => {
    let signedTotal = 0;
    let hasLoopArea = false;
    for (const loop of flatLoops) {
      const pts: [number, number][] = [];
      for (const seg of loop.segments) {
        if ('from' in seg && seg.from) pts.push([seg.from[0], seg.from[1]]);
        else if ('center' in seg && seg.center && 'radius' in seg && typeof seg.radius === 'number') {
          const area = Math.PI * seg.radius * seg.radius;
          signedTotal += loop.hole ? -area : area;
          hasLoopArea = true;
        }
      }
      if (pts.length >= 3) {
        let a2 = 0;
        for (let i = 0; i < pts.length; i++) {
          const [x0, y0] = pts[i]!;
          const [x1, y1] = pts[(i + 1) % pts.length]!;
          a2 += x0 * y1 - x1 * y0;
        }
        const loopArea = Math.abs(a2) * 0.5;
        signedTotal += loop.hole ? -loopArea : loopArea;
        hasLoopArea = true;
      }
    }
    const resolved = hasLoopArea && signedTotal > 1e-3 ? signedTotal : w * h;
    return Number.isFinite(resolved) && resolved > 0 ? resolved : w * h;
  })();

  const modal = (
    <>
      <div className="flat-pattern-backdrop" aria-hidden="true" onClick={onClose} />
      <div className="toast card recovery flat-pattern" role="dialog" aria-modal="true" aria-label={t('flatPattern.dialogAria')}>
    <Icon name="straighten" className="text-primary" />
    <div style={{ flex: 1, minWidth: 0 }}>
      <div className="toast-title">{t('flatPattern.title', { name })}</div>
      <div className="toast-hint" data-flat-pattern-summary="true">{t('flatPattern.blankSummary', { w: f2(w), h: f2(h), bends: flatBends.length, t: f2(Number.isFinite(flat.thickness) ? flat.thickness : 0), k: flat.kFactor ?? '—' })} · {t('flatPattern.areaSummary', { area: f2(flatAreaMm2) })} · {formatFlatPatternPartLabel(String(flat.fixedFace ?? ''), 0, locale)}</div>
      {onEditSharedRules && <div className="toast-hint">{t('flatPattern.sharedRulesHint')}
        <Button variant="ghost" onClick={onEditSharedRules}>{t('flatPattern.editSharedRules')}</Button>
      </div>}
      {bendActions.length > 0 && <div aria-label="Flange bend sources">
        {bendActions.map(action => <div className="toast-hint" key={action.featureId} aria-label={`Bend source ${action.featureId}`}>
          <span>{action.featureId} · {t('flatPattern.radiusLabel')}: {action.radiusSource} · {action.ruleSource}</span>
          <Button variant="ghost" disabled={action.disabled} onClick={action.onEdit} aria-label={`Open Flange ${action.featureId} in History`}>{t('flatPattern.openInHistory')}</Button>
          <Button variant="ghost" disabled={action.disabled} onClick={action.onEditRules} aria-label={`Open sheet rules for ${action.featureId} in History`}>{t('flatPattern.openSheetRules')}</Button>
        </div>)}
      </div>}
      <svg aria-label={t('flatPattern.drawingAria')} viewBox={`${f2(-m)} ${f2(-m)} ${f2(w + 2 * m)} ${f2(h + 2 * m)}`} style={{ width: '100%', maxHeight: '42vh', margin: '8px 0', background: 'var(--surface-2, transparent)' }}>
        <path d={flatLoops.map(l => flatLoopPath(l.segments, h)).join('')} fillRule="evenodd" fill="currentColor" fillOpacity={0.08} stroke="currentColor" strokeWidth={Math.max(w, h) / 400} />
        {flatBends.map((b, k) => {
          const owner = bendActions.find(action => action.bend === b);
          const [p, q] = b.centre ?? [[0, 0], [0, 0]], up = b.direction === 'up', mid = b.arc
            ? [(b.arc.start[0] + b.arc.end[0]) / 2, (b.arc.start[1] + b.arc.end[1]) / 2]
            : [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
          const angleDeg = Number.isFinite(b.angle) ? b.angle : 0;
          const radiusMm = Number.isFinite(b.radius) ? b.radius : 0;
          const dirText = localizeDir(b.direction);
          const hasIncluded = angleDeg <= 180 + 1e-6;
          const incl = hasIncluded ? (typeof b.includedAngle === 'number' ? b.includedAngle : includedBendAngle(angleDeg)) : null;
          const noteText = includeIncludedAngle && incl !== null
            ? `${owner ? owner.featureId + ' · ' : ''}${dirText} ${copy.bendWord} ${fDeg(angleDeg)}° (${copy.includedWord} ${fDeg(incl)}°) R${f2(radiusMm)}`
            : `${owner ? owner.featureId + ' · ' : ''}${dirText} ${fDeg(angleDeg)}° R${f2(radiusMm)}`;
          let bendGeom: ReactNode = null;
          if (showBendLines) {
            if (b.arc) {
              const a0 = Math.atan2(b.arc.start[1] - b.arc.center[1], b.arc.start[0] - b.arc.center[0]);
              const a1 = Math.atan2(b.arc.end[1] - b.arc.center[1], b.arc.end[0] - b.arc.center[0]);
              let sw = a1 - a0;
              if (b.arc.ccw) { while (sw <= 0) sw += 2 * Math.PI; } else { while (sw >= 0) sw -= 2 * Math.PI; }
              const arcD = `M${f2(b.arc.start[0])} ${f2(h - b.arc.start[1])}A${f2(b.arc.radius)} ${f2(b.arc.radius)} 0 ${Math.abs(sw) > Math.PI ? 1 : 0} ${b.arc.ccw ? 0 : 1} ${f2(b.arc.end[0])} ${f2(h - b.arc.end[1])}`;
              bendGeom = <path d={arcD} fill="none" stroke={up ? '#3fb950' : '#f85149'} strokeWidth={Math.max(w, h) / 400} strokeDasharray={`${f2(Math.max(w, h) / 80)} ${f2(Math.max(w, h) / 160)}`} />;
            } else {
              bendGeom = <line x1={f2(p[0])} y1={f2(h - p[1])} x2={f2(q[0])} y2={f2(h - q[1])} stroke={up ? '#3fb950' : '#f85149'} strokeWidth={Math.max(w, h) / 400} strokeDasharray={`${f2(Math.max(w, h) / 80)} ${f2(Math.max(w, h) / 160)}`} />;
            }
          }
          const bendLabelPos = placedLabels.get(`bend-${k}`);
          return <g key={k} aria-label={owner ? `Bend ${b.direction}, Flange ${owner.featureId}` : `Bend ${b.direction}`}>
            {bendGeom}
            {showBendNotes && <text x={f2(bendLabelPos?.x ?? mid[0])} y={f2(bendLabelPos?.y ?? (h - mid[1]))} fontSize={f2(bendFontSize)} textAnchor="middle" fill={up ? '#3fb950' : '#f85149'} dy="-0.4em">{noteText}</text>}
          </g>;
        })}
        {(flat.forms ?? []).map((fm, k) => {
          const color = fm.direction === 'up' ? '#58a6ff' : '#d29922';
          const centerPath = flatOpenPath(fm.centerline, h);
          const outlinePath = fm.outline.map(segs => flatLoopPath(segs, h)).join('');
          const lancePath = (fm.lanceCuts ?? []).map(segs => flatOpenPath(segs, h)).join('');
          const formLabelPos = placedLabels.get(`form-${k}`);
          return <g key={`form-${k}`} aria-label={`Form ${fm.id} ${fm.endCondition} ${fm.direction}`}>
            {outlinePath && <path d={outlinePath} fill={color} fillOpacity={0.12} stroke={color} strokeWidth={Math.max(w, h) / 450} />}
            {centerPath && <path d={centerPath} fill="none" stroke={color} strokeWidth={Math.max(w, h) / 500} strokeDasharray={`${f2(Math.max(w, h) / 100)} ${f2(Math.max(w, h) / 140)}`} />}
            {lancePath && <path d={lancePath} fill="none" stroke="#f85149" strokeWidth={Math.max(w, h) / 380} />}
            {showBendNotes && <text x={f2(formLabelPos?.x ?? fm.labelAt[0])} y={f2(formLabelPos?.y ?? (h - fm.labelAt[1]))} fontSize={f2(formFontSize)} textAnchor="middle" fill={color} dy="-0.4em">{formatFormNoteText(fm)}</text>}
          </g>;
        })}
      </svg>
      {flatBends.length > 0 && (
        <div role="list" aria-label="Flat bend angles" style={{ marginBottom: 6, fontSize: 11, opacity: 0.9 }}>
          {flatBends.map((b, k) => {
            const angleDeg = Number.isFinite(b.angle) ? b.angle : 0;
            const radiusMm = Number.isFinite(b.radius) ? b.radius : 0;
            const kFactorVal = Number.isFinite(b.kFactor) ? b.kFactor : (Number.isFinite(flat.kFactor) ? flat.kFactor! : 0.5);
            const thickMm = Number.isFinite(flat.thickness) ? flat.thickness : 0;
            const th = angleDeg * Math.PI / 180;
            const hasIncluded = angleDeg <= 180 + 1e-6;
            const incl = hasIncluded ? (typeof b.includedAngle === 'number' ? b.includedAngle : includedBendAngle(angleDeg)) : null;
            const ba = bendAllowance(th, radiusMm, thickMm, kFactorVal);
            const bd = bendDeduction(th, radiusMm, thickMm, kFactorVal);
            return (
              <div key={k} role="listitem" data-bend-row={b.name ?? `bend-${k}`}>
                <b>{formatFlatPatternPartLabel(String(b.name ?? ''), k, locale)}</b> · {formatBendDetailSummary({ direction: String(b.direction ?? 'up').toUpperCase() === 'UP' ? 'UP' : 'DOWN', bendAngleDeg: angleDeg, includedAngleDeg: incl, locale })} · R{f2(radiusMm)} · K {f2(kFactorVal)} · BA {f2(ba)}{Number.isFinite(bd) ? ` · BD ${f2(bd)}` : ''}
                {b.table ? ` · ${b.table.table} row ${b.table.rows.join(', ')}${b.table.estimate ? ' (estimate)' : ''}` : ''}
              </div>
            );
          })}
        </div>
      )}
      {(flat.forms ?? []).length > 0 && (
        <div role="list" aria-label="Flat formed features" style={{ marginBottom: 6, fontSize: 11, opacity: 0.9 }}>
          {(flat.forms ?? []).map((fm, k) => (
            <div key={k} role="listitem" data-form-row={fm.id}>
              {formatFormRowText(fm)}
            </div>
          ))}
        </div>
      )}
      <div className="flex flex-wrap items-center gap-2" style={{ marginBottom: 6 }}>
        <Select
          value={profile}
          onValueChange={v => onProfileChange(v as FlatPatternDxfProfile)}
        >
          <SelectTrigger
            size="sm"
            className={`${CONTROL} w-auto min-w-[116px]`}
            aria-label={t('flatPattern.dxfProfileAria')}
            title={t('flatPattern.dxfProfileTip')}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="default">{t('flatPattern.profile.default')}</SelectItem>
            <SelectItem value="shop">{t('flatPattern.profile.shop')}</SelectItem>
            <SelectItem value="cut-only">{t('flatPattern.profile.cutOnly')}</SelectItem>
          </SelectContent>
        </Select>
        <label className="inline-flex items-center gap-1.5 text-[11px] whitespace-nowrap cursor-pointer">
          <Checkbox aria-label={t('flatPattern.bendLines')} checked={showBendLines} disabled={isCutOnly} onCheckedChange={checked => setIncludeBendLines(checked)} />
          <span>{t('flatPattern.bendLines')}</span>
        </label>
        <label className="inline-flex items-center gap-1.5 text-[11px] whitespace-nowrap cursor-pointer">
          <Checkbox aria-label={t('flatPattern.bendNotes')} checked={showBendNotes} disabled={isCutOnly} onCheckedChange={checked => setIncludeBendNotes(checked)} />
          <span>{t('flatPattern.bendNotes')}</span>
        </label>
        <label className="inline-flex items-center gap-1.5 text-[11px] whitespace-nowrap cursor-pointer">
          <Checkbox aria-label={t('flatPattern.includedAngle')} checked={includeIncludedAngle} disabled={isCutOnly || !includeBendNotes} onCheckedChange={checked => setIncludeIncludedAngle(checked)} />
          <span>{t('flatPattern.includedAngle')}</span>
        </label>
      </div>
      <div className="toast-hint" role="note" aria-label={t('flatPattern.dxfRoleAria')} style={{ marginBottom: 6 }}>
        {t('flatPattern.dxfRoleNote')}
      </div>
      <div className="flex flex-wrap gap-1" style={{ position: footerLayout.position, bottom: footerLayout.bottom, flexShrink: footerLayout.flexShrink, background: 'var(--surface-1, inherit)', paddingTop: 6 }}>
        <Button variant="default" aria-label={t('flatPattern.exportDxfAria')} onClick={() => void exportDxf()} title={t('flatPattern.exportDxfTip')}>DXF</Button>
        <Select value={version} onValueChange={v => setVersion(v as DxfVersion)}>
          <SelectTrigger
            size="sm"
            className={`${CONTROL} w-auto min-w-[78px]`}
            aria-label={t('flatPattern.dxfVersionAria')}
            title={t('flatPattern.dxfVersionTip')}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="AC1015">2000</SelectItem>
            <SelectItem value="AC1009">R12</SelectItem>
          </SelectContent>
        </Select>
        <Button variant="ghost" aria-label={t('common.close')} onClick={onClose}>{t('common.close')}</Button>
      </div>
    </div>
  </div>
    </>
  );
  return typeof document !== 'undefined' && document.body ? createPortal(modal, document.body) : modal;
}
