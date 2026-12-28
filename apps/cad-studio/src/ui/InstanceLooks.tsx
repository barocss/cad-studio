import { BODY_COLOURS } from '@barocss/cad-model/app';
import type { HeldLook, InstanceLookPatch, LookSource } from '@barocss/cad-model/assembly';
import { MATERIALS } from '@barocss/cad-model/library/materials';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Checkbox } from '@/components/ui/checkbox';
import { Slider } from '@/components/ui/slider';
import type { InstanceLookRow } from '../state/useInstanceLooks';
import { AppearanceRows } from './AppearanceRows';
import { Icon } from './atoms';
import { CONTROL, FIELD } from './panelStyles';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

import { ToolIconButton } from '@/components/ui/tool-button';
import { useStudioT } from '../i18n/StudioLocaleContext';
// Roadmap 10 ① (#2233): the Appearance of one occurrence of a placed part. By default each body (or the whole part, when it has one)
// shows a Colour row and a Material row; a field this occurrence overrides carries a small accent dot and a Reset, an inherited one
// shows nothing. Visible, face colours, where each field comes from and held looks are under Details, closed. One edit is one undo step.

/** The words for where a field comes from. */
export const sourceText = (source: LookSource | undefined): string => source === 'occurrence' ? 'this occurrence' : 'from the definition';

/** The mark of an overridden field: an accent dot and a compact Reset; nothing for an inherited one. */
function Overridden({ source, label, onReset }: { source: LookSource | undefined; label: string; onReset?(): void }) {
  if (source !== 'occurrence') return null;
  return <span className="inline-flex items-center gap-0.5">
    <i className="inline-block size-1.5 rounded-full bg-primary" data-overridden="true" role="img" aria-label={`${label}: this occurrence; Reset`} title="This occurrence's own: Reset puts back the definition's" />
    {onReset && <ToolIconButton size="tiny" aria-label={`Reset ${label} to the definition`} title="Reset to the definition" onClick={onReset}><Icon name="restart_alt" small /></ToolIconButton>}
  </span>;
}

/** The appearance rows of an occurrence: per body a Colour row and a Material row; Details below. */
export function InstanceLooksControls({ occurrence, rows, held = [], readOnly = false, detailsOpen, onSet, onReset }: {
  occurrence?: string;
  rows: readonly InstanceLookRow[];
  /** Plain-word problems: looks whose body the part no longer has, or would not have once the waiting revision is accepted. */
  held?: readonly (string | HeldLook)[];
  /** A pattern's occurrence: its looks are its seed's. */
  readOnly?: boolean;
  /** Details open to begin with (closed when left out). */
  detailsOpen?: boolean;
  onSet(key: string, patch: InstanceLookPatch): void;
  onReset(key: string, field?: 'color' | 'material' | 'hidden' | 'ghost' | 'opacity' | `face:${string}`): void;
}) {
  const t = useStudioT();
  if (!rows.length && !held.length) return null;
  return (
    <div className="flex flex-col gap-1 rounded-md border border-border p-2" role="group" aria-label="Appearance (this occurrence)">
      <div className="card-title">{t('instancePanel.looks.title')}</div>
      {readOnly && <div className="text-[10px] text-muted-foreground">{t('instancePanel.looks.patternReadOnly')}</div>}
      <AppearanceRows key={occurrence} rows={rows} renderRow={({ key, name, look }) => {
        const label = rows.length > 1 ? `${name} ` : '';
        return (
          <div key={key} className="flex flex-col gap-0.5" role="group" aria-label={`Look of ${name}`}>
            {rows.length > 1 && <div className="text-[11px] font-medium">{name}</div>}
            <div className={FIELD}><span className="inline-flex items-center gap-1">{t('instancePanel.looks.colour')}<Overridden source={look.from.color} label={`${label}colour`} onReset={readOnly ? undefined : () => onReset(key, 'color')} /></span>
              <span className="swatches" role="group" aria-label={`${label}Colour`}>
                {BODY_COLOURS.map(c => <button key={c} className={'swatch' + (look.color === c ? ' on' : '')} style={{ background: c }} disabled={readOnly} aria-label={`${label}Colour ${c}`} onClick={() => onSet(key, { color: c })} />)}
                <label className="swatch pick" data-tip="Any colour" style={look.color && !(BODY_COLOURS as readonly string[]).includes(look.color) ? { background: look.color } : undefined}>
                  <input type="color" disabled={readOnly} aria-label={`${label}Any colour`} value={look.color ?? '#bcc0c7'} onChange={e => onSet(key, { color: e.target.value })} /></label>
              </span>
            </div>
            <label className={FIELD}><span className="inline-flex items-center gap-1">{t('instancePanel.looks.material')}<Overridden source={look.from.material} label={`${label}material`} onReset={readOnly ? undefined : () => onReset(key, 'material')} /></span>
              <Select disabled={readOnly} value={look.material || '__inherit__'} onValueChange={v => onSet(key, { material: v === '__inherit__' ? null : v })}>
                <SelectTrigger size="sm" className={`${CONTROL} min-w-0 flex-1`} aria-label={`${label}Material`}><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="__inherit__">{t('instancePanel.looks.inheritMaterial')}</SelectItem>
                  {MATERIALS.map(m => <SelectItem key={m.id} value={m.id}>{m.label}</SelectItem>)}
                </SelectContent>
              </Select>
              {look.material && (() => { const m = MATERIALS.find(x => x.id === look.material); return m ? <span className="muted small">{m.density} g/cm³</span> : null; })()}</label>
          </div>);
      }} />
      <Collapsible defaultOpen={detailsOpen}>
        <CollapsibleTrigger className="flex w-full cursor-pointer items-center gap-1 bg-transparent p-0 text-left text-[11px] text-foreground hover:text-[var(--studio-accent-text)] [&[data-state=open]_.ui-icon]:rotate-90">
          <Icon name="chevron_right" small />{t('instancePanel.looks.details')}{held.length ? ` · ${held.length} held` : ''}</CollapsibleTrigger>
        <CollapsibleContent className="flex flex-col gap-0.5 pt-1">
          <AppearanceRows key={occurrence} rows={rows} details renderRow={({ key, name, look }) => {
            const label = rows.length > 1 ? `${name} ` : '';
            return (
              <div key={key} className="flex flex-col gap-0.5" role="group" aria-label={`Details of ${name}`}>
                {rows.length > 1 && <div className="text-[11px] font-medium">{name}</div>}
                <label className={FIELD}><span className="inline-flex items-center gap-1">{t('instancePanel.looks.visible')}<Overridden source={look.from.hidden} label={`${label}visibility`} onReset={readOnly ? undefined : () => onReset(key, 'hidden')} /></span>
                  <Checkbox disabled={readOnly} aria-label={`${label}Visible`} checked={!look.hidden} onCheckedChange={checked => onSet(key, { hidden: !checked })} /></label>
                <label className={FIELD}><span className="inline-flex items-center gap-1">{t('instancePanel.looks.ghost')}<Overridden source={look.from.ghost} label={`${label}ghost`} onReset={readOnly ? undefined : () => onReset(key, 'ghost')} /></span>
                  <Checkbox disabled={readOnly} aria-label={`${label}Ghost`} checked={!!look.ghost} onCheckedChange={checked => onSet(key, { ghost: checked })} /></label>
                {(() => {
                  const pct = Math.round((look.opacity ?? 1) * 100);
                  return <label className={FIELD}><span className="inline-flex items-center gap-1">Opacity<Overridden source={look.from.opacity} label={`${label}opacity`} onReset={readOnly ? undefined : () => onReset(key, 'opacity')} /></span>
                    <span className="kv-opacity">
                      <Slider className="min-w-[82px] flex-1" disabled={readOnly} aria-label={`${label}Opacity`} min={10} max={100} step={1} value={pct}
                        onValueChange={next => onSet(key, { opacity: next / 100 })} />
                      <span className="mono">{pct}%</span>
                    </span></label>;
                })()}
                {look.faces && Object.entries(look.faces).map(([face, c]) => (
                  <div key={face} className={FIELD}><span className="inline-flex items-center gap-1">Face {face}<Overridden source={look.from.faces?.[face]} label={`face ${face}`} onReset={readOnly ? undefined : () => onReset(key, `face:${face}`)} /></span>
                    <span className="flex items-center gap-1 text-[10px] text-muted-foreground"><i className="inline-block size-3 rounded-sm border border-border" style={{ background: c }} />{sourceText(look.from.faces?.[face])}</span></div>))}
                <div className="text-[10px] text-muted-foreground">Colour: {sourceText(look.from.color)} · Material: {sourceText(look.from.material)} · Visible: {sourceText(look.from.hidden)}</div>
              </div>);
          }} />
          {held.map(h => <div key={typeof h === 'string' ? h : h.body} className="empty warn" role="alert">
            {typeof h === 'string' ? h : h.problem}
            {typeof h !== 'string' && <ToolIconButton size="tiny" disabled={readOnly} aria-label={`Reset held appearance for ${h.body}`} title="Remove all saved appearance overrides for this body on this occurrence" onClick={() => onReset(h.body)}>Reset held appearance</ToolIconButton>}
          </div>)}
        </CollapsibleContent>
      </Collapsible>
    </div>);
}
