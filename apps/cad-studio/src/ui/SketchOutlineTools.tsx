import { useEffect, useId, useRef, useState } from 'react';
import type { SketchOffsetCornerStyle, SketchOffsetSide, SketchOffsetSpec } from '@barocss/cad-model/doc';
import type { SketchState } from '../viewport/Viewport';
import {
  formatSketchOffsetDimValue,
  localizeSketchOffsetError,
  parseOffsetInstancesOrExpr,
  parseOffsetMagnitudeOrExpr,
} from '../app/sketchOffsetDistance';
import { sketchOffsetReadiness, sketchOpenChainOffsetTarget } from '../app/sketchOffsetTarget';
import { MAKE_CURVES_HELP } from './sketchPresentation';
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
import { useStudioT } from '../i18n/StudioLocaleContext';

export interface SketchOffsetCreateInput {
  distance: string | number;
  instances?: string | number;
  side: SketchOffsetSide;
  cornerStyle?: SketchOffsetCornerStyle;
  symmetric?: boolean;
}

export interface SketchOffsetEditInput {
  distance?: string | number;
  instances?: string | number;
  side?: SketchOffsetSide;
  cornerStyle?: SketchOffsetCornerStyle;
  symmetric?: boolean;
}

interface Props {
  sketch: SketchState;
  parameters?: Readonly<Record<string, number>>;
  /** Offsets the active/latest shape parametrically (`1` or multiple copies). Refusals stay local to this draft. */
  onOffset?(distanceOrOptions: number | SketchOffsetCreateInput): string | undefined;
  /** Edits an existing associative offset relation in place (1 undo step). */
  onEditOffset?(offsetId: string, patch: SketchOffsetEditInput): string | undefined;
  /** Removes an associative offset relation (or detaches its link while keeping contours). */
  onRemoveOffset?(offsetId: string, keepGeometry?: boolean): void;
  onUseOutline?(asReferences: boolean): void;
  onLinkedInset?(insetMM: number): string | undefined;
  onToCurves?(): void;
  onExplodeText?(): void;
}

function revealOffsetField(input: HTMLInputElement | null) {
  if (!input) return;
  requestAnimationFrame(() => {
    if (document.activeElement === input) input.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  });
}

function ParametricOffsetRow({
  spec,
  index,
  parameters,
  onEditOffset,
  onRemoveOffset,
}: {
  spec: SketchOffsetSpec;
  index: number;
  parameters: Readonly<Record<string, number>>;
  onEditOffset(offsetId: string, patch: SketchOffsetEditInput): string | undefined;
  onRemoveOffset?(offsetId: string, keepGeometry?: boolean): void;
}) {
  const t = useStudioT();
  const num = index + 1;
  const specDistText = formatSketchOffsetDimValue(spec.distance, '2');
  const specInstText = formatSketchOffsetDimValue(spec.instances, '1');
  const [distText, setDistText] = useState(specDistText);
  const [instText, setInstText] = useState(specInstText);
  const [rowError, setRowError] = useState<string | null>(null);
  const errId = useId();

  useEffect(() => {
    setDistText(specDistText);
    setRowError(null);
  }, [spec.id, specDistText]);

  useEffect(() => {
    setInstText(specInstText);
    setRowError(null);
  }, [spec.id, specInstText]);

  const commitPatch = (patch: SketchOffsetEditInput) => {
    const err = onEditOffset(spec.id, patch);
    setRowError(err ?? null);
    return !err;
  };

  const commitDistance = () => {
    const parsed = parseOffsetMagnitudeOrExpr(distText, parameters);
    if ('error' in parsed) {
      setRowError(parsed.error);
      return;
    }
    if (distText.trim() !== specDistText) {
      commitPatch({ distance: distText });
    } else {
      setRowError(null);
    }
  };

  const commitInstances = () => {
    const parsed = parseOffsetInstancesOrExpr(instText, parameters);
    if ('error' in parsed) {
      setRowError(parsed.error);
      return;
    }
    if ((instText.trim() || '1') !== specInstText) {
      commitPatch({ instances: instText.trim() || '1' });
    } else {
      setRowError(null);
    }
  };

  return (
    <div role="listitem" className="sk-offset-item" style={{ borderTop: '1px solid var(--line, #2a2f3a)', paddingTop: 6, marginTop: 6 }}>
      <div className="sk-offset" style={{ alignItems: 'center', gap: 4 }}>
        <span style={{ fontSize: 11, opacity: 0.8 }}>#{num}</span>
        <span className="num">
          <Input
            aria-label={`Offset ${num} distance`}
            type="text"
            inputMode="decimal"
            value={distText}
            data-sketch-action
            aria-invalid={rowError ? true : undefined}
            aria-describedby={rowError ? errId : undefined}
            onChange={e => { setDistText(e.target.value); setRowError(null); }}
            onBlur={commitDistance}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.stopPropagation();
                commitDistance();
              }
            }}
          />
          <em>mm</em>
        </span>
        <span className="num">
          <Input
            aria-label={`Offset ${num} instances`}
            type="text"
            inputMode="numeric"
            value={instText}
            data-sketch-action
            onChange={e => { setInstText(e.target.value); setRowError(null); }}
            onBlur={commitInstances}
            onKeyDown={e => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                e.stopPropagation();
                commitInstances();
              }
            }}
          />
          <em>×</em>
        </span>
      </div>
      <div className="sk-offset" style={{ marginTop: 4, gap: 4, flexWrap: 'wrap' }}>
        <Select
          value={spec.side}
          onValueChange={v => commitPatch({ side: v as SketchOffsetSide })}
        >
          <SelectTrigger aria-label={`Offset ${num} direction`} size="sm" className="h-7 w-auto min-w-[92px] text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="out" className="text-xs">Outward</SelectItem>
            <SelectItem value="in" className="text-xs">Inward</SelectItem>
          </SelectContent>
        </Select>
        <Select
          value={spec.cornerStyle ?? 'miter'}
          onValueChange={v => commitPatch({ cornerStyle: v as SketchOffsetCornerStyle })}
        >
          <SelectTrigger aria-label={`Offset ${num} corners`} size="sm" className="h-7 w-auto min-w-[82px] text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="miter" className="text-xs">Miter</SelectItem>
            <SelectItem value="round" className="text-xs">Round</SelectItem>
            <SelectItem value="bevel" className="text-xs">Bevel</SelectItem>
          </SelectContent>
        </Select>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11 }}>
          <Checkbox
            aria-label={`Offset ${num} symmetric`}
            checked={Boolean(spec.symmetric)}
            onCheckedChange={checked => commitPatch({ symmetric: checked })}
          />
          Symmetric
        </label>
        {onRemoveOffset && <>
          <Button type="button" variant="ghost" aria-label={`Detach offset ${num}`} onClick={() => onRemoveOffset(spec.id, true)}>Detach</Button>
          <Button type="button" variant="ghost" aria-label={`Remove offset ${num}`} onClick={() => onRemoveOffset(spec.id, false)}>Remove</Button>
        </>}
      </div>
      {rowError && <p id={errId} className="sk-band-err" role="alert">{localizeSketchOffsetError(rowError, t)}</p>}
    </div>
  );
}

/** Owns outline-tool inputs, focus and draft-scoped refusals, not accepted-document changes.
 * Keep mounted for the sketch panel's whole lifetime, including temporarily unavailable tools. */
export function SketchOutlineTools({
  sketch,
  parameters = {},
  onOffset,
  onEditOffset,
  onRemoveOffset,
  onUseOutline,
  onLinkedInset,
  onToCurves,
  onExplodeText,
}: Props) {
  const hasSketchText = sketch.shape?.kind === 'text' || (sketch.done ?? []).some(s => s.kind === 'text');
  const [offsetBy, setOffsetBy] = useState('2');
  const [instancesBy, setInstancesBy] = useState('1');
  const [cornerStyle, setCornerStyle] = useState<SketchOffsetCornerStyle>('miter');
  const [symmetric, setSymmetric] = useState(false);
  const [offsetRefusal, setOffsetRefusal] = useState<{ draft: SketchState; raw: string; instRaw: string; message: string } | null>(null);
  const offsetErrorId = useId();
  const [insetRefusal, setInsetRefusal] = useState<{ draft: SketchState; message: string } | null>(null);
  const offsetInput = useRef<HTMLInputElement>(null), insetErrorId = useId();
  // Linking adds rows above the field while it still has focus.
  useEffect(() => revealOffsetField(offsetInput.current), [sketch.association]);
  const insetError = onLinkedInset && insetRefusal?.draft === sketch ? insetRefusal : null;
  const { target: offsetTarget, canLinkInset, showDistance } = sketchOffsetReadiness(sketch, !!onLinkedInset);
  const openTarget = offsetTarget ? null : sketchOpenChainOffsetTarget(sketch);
  const activeTarget = offsetTarget ?? openTarget;
  const showOffsetFields = showDistance || !!openTarget;
  const parsedDist = activeTarget ? parseOffsetMagnitudeOrExpr(offsetBy, parameters) : null;
  const parsedInst = activeTarget ? parseOffsetInstancesOrExpr(instancesBy, parameters) : null;
  const isZeroOffsetDraft = offsetBy.trim() !== '' && Number(offsetBy.trim()) === 0;
  const invalidMagnitude = !!activeTarget && !!parsedDist && 'error' in parsedDist;
  const invalidInstances = !!activeTarget && !!parsedInst && 'error' in parsedInst;
  const offsetError = invalidMagnitude && !isZeroOffsetDraft
    ? (parsedDist as { error: string }).error
    : invalidInstances
      ? (parsedInst as { error: string }).error
      : offsetRefusal?.draft === sketch && offsetRefusal.raw === offsetBy && offsetRefusal.instRaw === instancesBy
        ? offsetRefusal.message
        : null;

  useEffect(() => {
    offsetInput.current?.setCustomValidity(activeTarget ? offsetError ?? '' : '');
  }, [activeTarget, offsetError]);

  const applyOffset = (direction: 'in' | 'out') => {
    if (!onOffset) return;
    if (parsedDist && 'error' in parsedDist) {
      setOffsetRefusal({ draft: sketch, raw: offsetBy, instRaw: instancesBy, message: parsedDist.error });
      offsetInput.current?.focus();
      return;
    }
    if (parsedInst && 'error' in parsedInst) {
      setOffsetRefusal({ draft: sketch, raw: offsetBy, instRaw: instancesBy, message: parsedInst.error });
      return;
    }
    const instTrim = instancesBy.trim() || '1';
    const message = instTrim === '1' && cornerStyle === 'miter' && !symmetric && parsedDist && typeof parsedDist.dim === 'number'
      ? onOffset(direction === 'in' ? -parsedDist.dim : parsedDist.dim)
      : onOffset({
          distance: offsetBy,
          instances: instTrim,
          side: direction,
          cornerStyle,
          symmetric,
        });
    setOffsetRefusal(message ? { draft: sketch, raw: offsetBy, instRaw: instancesBy, message } : null);
    if (message) offsetInput.current?.focus();
  };

  const linkInset = () => {
    const message = onLinkedInset?.(Number(offsetBy));
    setInsetRefusal(message ? { draft: sketch, message } : null);
    if (message) offsetInput.current?.focus();
  };

  const t = useStudioT();
  const localizeLinkHint = (hint: string) => {
    if (hint === 'Linked inset needs a face without holes.') return t('sketch.outline.insetNoHoles');
    if (hint === 'Linked inset needs a straight outer boundary.') return t('sketch.outline.insetStraightOuter');
    if (hint === 'Linked inset needs one native straight outline without holes.') return t('sketch.outline.insetSingleStraight');
    return hint;
  };
  const activeOffsets = sketch.offsets ?? [];

  return <>
      {onUseOutline && <>
        <div className="card-title" style={{ marginTop: 10 }}>{t('sketch.outline.faceSection')}</div>
        {sketch.anchor?.face?.linkSourceHint && <p>{localizeLinkHint(sketch.anchor.face.linkSourceHint)}</p>}
        <div className="sk-offset">
          <Button variant="ghost" aria-label={t('sketch.outline.useTip')} data-tip={t('sketch.outline.useTip')} data-tip-desc={t('sketch.outline.useDesc')} onClick={() => onUseOutline(false)}>{t('sketch.outline.useTip')}</Button>
          <Button variant="ghost" aria-label={t('sketch.outline.refTip')} data-tip={t('sketch.outline.refTip')} data-tip-desc={t('sketch.outline.refDesc')} onClick={() => onUseOutline(true)}>{t('sketch.outline.refTip')}</Button>
        </div>
      </>}
      {canLinkInset && <><Button type="button" variant="ghost" data-sketch-action onClick={linkInset}>{t('sketch.outline.linkFaceInset')}</Button><p>{t('sketch.outline.linkFaceInsetHint')}</p></>}
      {onOffset && (showOffsetFields || sketch.association || activeOffsets.length > 0) && <>
        <div className="card-title" style={{ marginTop: 10 }}>{t('sketch.outline.offsetSection')}</div>
        {sketch.association && <>
          <p role="status">{t('sketch.outline.linkedInsetStatus', { mm: sketch.association.insetMM })}</p>
          <p>{sketch.editNode === undefined
            ? t('sketch.outline.linkedFinishHint')
            : t('sketch.outline.linkedReturnHint')}</p>
          <p>{t('sketch.outline.linkedDetachHint')}</p>
        </>}
        {showOffsetFields && <>
          <div className="sk-offset">
            <span className="num"><Input ref={offsetInput} aria-label={t('sketch.outline.offsetDistanceAria')} type="text" inputMode="decimal" value={offsetBy}
              data-sketch-action
              className="scroll-my-1"
              onFocus={event => revealOffsetField(event.currentTarget)}
              aria-invalid={insetError || offsetError ? true : undefined} aria-describedby={insetError ? insetErrorId : offsetError ? offsetErrorId : undefined}
              onKeyDown={event => {
                if (event.key !== 'Enter' || event.nativeEvent.isComposing) return;
                event.preventDefault();
                event.stopPropagation();
                if (canLinkInset && !event.repeat) linkInset();
              }}
              onChange={e => { setOffsetBy(e.target.value); setInsetRefusal(null); setOffsetRefusal(null); }} /><em>mm</em></span>
            {activeTarget && <Button variant="outline" size="xs" aria-label={t('sketch.outline.offsetOutAria')} data-tip={t('sketch.outline.offsetOutTip')} data-tip-focus data-tip-desc={t('sketch.outline.offsetOutDesc', { index: activeTarget.index + 1 })} disabled={invalidMagnitude || invalidInstances} onClick={() => applyOffset('out')}>{t('sketch.outline.out')}</Button>}
            {activeTarget && <Button variant="outline" size="xs" aria-label={t('sketch.outline.offsetInAria')} data-tip={t('sketch.outline.offsetInTip')} data-tip-focus data-tip-desc={t('sketch.outline.offsetInDesc', { index: activeTarget.index + 1 })} disabled={invalidMagnitude || invalidInstances} onClick={() => applyOffset('in')}>{t('sketch.outline.in')}</Button>}
          </div>
          {activeTarget && <div className="sk-offset mt-1 gap-1.5 flex-wrap items-center">
            <span className="num">
              <Input
                aria-label={t('sketch.outline.offsetInstancesAria')}
                type="text"
                inputMode="numeric"
                value={instancesBy}
                data-sketch-action
                aria-invalid={invalidInstances ? true : undefined}
                onChange={e => { setInstancesBy(e.target.value); setOffsetRefusal(null); }}
              />
              <em>×</em>
            </span>
            <Select
              value={cornerStyle}
              onValueChange={v => setCornerStyle(v as SketchOffsetCornerStyle)}
            >
              <SelectTrigger aria-label={t('sketch.outline.cornerStyleAria')} size="sm" className="h-7 w-auto min-w-[82px] text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="miter" className="text-xs">{t('sketch.outline.cornerMiter')}</SelectItem>
                <SelectItem value="round" className="text-xs">{t('sketch.outline.cornerRound')}</SelectItem>
                <SelectItem value="bevel" className="text-xs">{t('sketch.outline.cornerBevel')}</SelectItem>
              </SelectContent>
            </Select>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11 }}>
              <Checkbox
                aria-label={t('sketch.outline.symmetricAria')}
                checked={symmetric}
                onCheckedChange={checked => setSymmetric(checked)}
              />
              {t('sketch.outline.symmetricLabel')}
            </label>
          </div>}
        </>}
        {insetError && <p id={insetErrorId} className="sk-band-err" role="alert">{localizeSketchOffsetError(insetError.message, t)}</p>}
        {offsetError && <p id={offsetErrorId} className="sk-band-err" role="alert">{localizeSketchOffsetError(offsetError, t)}</p>}
        {activeOffsets.length > 0 && onEditOffset && (
          <div role="list" aria-label={t('sketch.outline.parametricListAria')}>
            {activeOffsets.map((spec, idx) => (
              <ParametricOffsetRow
                key={spec.id}
                spec={spec}
                index={idx}
                parameters={parameters}
                onEditOffset={onEditOffset}
                onRemoveOffset={onRemoveOffset}
              />
            ))}
          </div>
        )}
      </>}
      {hasSketchText && onExplodeText && <>
        <div className="card-title" style={{ marginTop: 10 }}>{t('sketch.outline.textSection')}</div>
        <Button variant="secondary" size="sm" className="w-full" aria-label={t('sketch.outline.explodeTextTip')} data-tip={t('sketch.outline.explodeTextTip')} data-tip-focus data-tip-desc={t('sketch.outline.explodeTextDesc')} onClick={onExplodeText}>{t('sketch.outline.explodeTextBtn')}</Button>
      </>}
      {onToCurves && <>
        <div className="card-title" style={{ marginTop: 12 }}>{t('sketch.outline.curvesSection')}</div>
        <Button variant="secondary" size="sm" className="w-full" aria-label={t('sketch.outline.makeCurvesTip')} data-tip={t('sketch.outline.makeCurvesTip')} data-tip-focus data-tip-desc={MAKE_CURVES_HELP} onClick={onToCurves}>{t('sketch.outline.makeCurvesBtn')}</Button>
      </>}
    </>;
}
