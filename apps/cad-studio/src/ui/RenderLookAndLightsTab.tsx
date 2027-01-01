import { renderRangeHint } from './renderRangeHint';
import type { RefObject } from 'react';
import { APPEARANCES, anglesOf, directionFrom, FINISH_KINDS, type Appearance, type Hex, type RenderLight, type RenderSettings, type FinishKind } from '@barocss/cad-model/doc';
import { shadowRadiusHint } from './renderShadowHint';
import { Icon } from './atoms';
import { CONTROL, FIELD, NUM, TICK } from './panelStyles';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ENGINEERING_MATERIAL_SWATCHES, FINISH_LABEL, FINISH_START, AXES, axisName } from './renderPanelPresets';
export interface RenderLookAndLightsTabProps {
  render: RenderSettings;
  note: string | undefined;
  lookDisabled: boolean | undefined;
  selectedKeys: string[];
  t: import("../i18n/StudioLocaleContext").StudioTranslateFn;
  tab: "look" | "camera";
  showLightControls: boolean;
  setShowLightControls: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  showShadowLimits: boolean;
  setShowShadowLimits: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  shadowErrors: Record<number, string>;
  lightError: string | null;
  radiusDrafts: Record<number, string>;
  setRadiusDrafts: import("react").Dispatch<import("react").SetStateAction<Record<number, string>>>;
  radiusErrors: Record<number, string>;
  setRadiusErrors: import("react").Dispatch<import("react").SetStateAction<Record<number, string>>>;
  current: Appearance;
  setLook: (patch: Partial<Appearance>) => void;
  clearLook: () => void;
  changeLights: (lights: readonly RenderLight[], radiusIndex?: number, shadowIndex?: number) => void;
  setLight: (i: number, l: RenderLight, radiusEdit?: boolean) => void;
  textureRequest: RefObject<object | null>;
  importImage: (file: File, request: RefObject<object | null>, apply: (image: string) => void, most?: number) => Promise<void>;
  preset: string;
  activeSwatchId: string | null;
  lightingPresetStrip: import("react").JSX.Element;
  slider: (label: string, value: number, set: (v: number) => void, min?: number, max?: number, step?: number, help?: { unit: string; text: string; }, numericInput?: boolean) => import("react").JSX.Element;
  color: (label: string, value: Hex, set: (v: Hex) => void) => import("react").JSX.Element;
  check: (label: string, value: boolean, set: (v: boolean) => void, name?: string) => import("react").JSX.Element;
}
export function RenderLookAndLightsTab(props: RenderLookAndLightsTabProps) {
  const { render, note, lookDisabled, selectedKeys, t, tab, showLightControls, setShowLightControls, showShadowLimits, setShowShadowLimits, shadowErrors, lightError, radiusDrafts, setRadiusDrafts, radiusErrors, setRadiusErrors, current, setLook, clearLook, changeLights, setLight, textureRequest, importImage, preset, activeSwatchId, lightingPresetStrip, slider, color, check } = props;
  return (
    <>
      {tab === 'look' && <>
        <fieldset disabled={lookDisabled} className="render-section m-0 min-w-0 border-0 p-0 [&>[data-slot=button]]:self-start">
          <div className="muted small" data-render-selection-target={selectedKeys.every(k => k.startsWith('face:')) && selectedKeys.length > 0 ? 'face' : selectedKeys.length > 0 ? 'body' : 'default'}>
            {selectedKeys.length === 0
              ? t('render.look.defaultTarget')
              : selectedKeys.every(k => k.startsWith('face:'))
                ? (selectedKeys.length > 1
                    ? t('render.look.selectedFacesMany', { count: selectedKeys.length })
                    : t('render.look.selectedFaceOne'))
                : (selectedKeys.length > 1
                    ? t('render.look.selectedMany', { count: selectedKeys.length })
                    : t('render.look.selectedOne'))}
          </div>
          {note && <div className="muted small" role="status">{note}</div>}
          <div className="flex flex-col gap-1" data-render-material-swatches>
            <div className="text-[10px] font-semibold uppercase tracking-[0.06em] text-muted-foreground">{t('render.quickMaterials')}</div>
            <div className="grid grid-cols-2 gap-1" role="group" aria-label={t('render.quickMaterials')}>
              {ENGINEERING_MATERIAL_SWATCHES.map(swatch => {
                const active = activeSwatchId === swatch.id;
                const swatchLabel = t(`render.swatch.${swatch.id}` as 'render.swatch.brushed-aluminum');
                return (
                  <button
                    key={swatch.id}
                    type="button"
                    data-material-swatch={swatch.id}
                    aria-pressed={active}
                    title={t('render.swatch.applyTitle', { label: swatchLabel })}
                    onClick={e => {
                      e.currentTarget.blur();
                      setLook({ finish: undefined, clearcoat: undefined, film: undefined, transmission: undefined, ior: undefined, ...swatch.appearance });
                    }}
                    className={
                      'flex h-7 items-center gap-1.5 rounded-md border px-2 text-left text-[11.5px] font-medium transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/60 '
                      + (active
                        ? 'border-[var(--studio-accent-border)] bg-[var(--studio-accent-soft)] text-[var(--studio-accent-text)] font-semibold'
                        : 'border-border bg-[var(--studio-field)] text-foreground/85 hover:border-[var(--studio-border-strong)] hover:bg-muted/60 hover:text-foreground')
                    }
                  >
                    <span
                      aria-hidden="true"
                      className="h-3 w-3 shrink-0 rounded-full border border-white/25 shadow-xs"
                      style={{ background: swatch.swatchBg }}
                    />
                    <span className="truncate">{swatchLabel}</span>
                  </button>
                );
              })}
            </div>
          </div>
          <label className={FIELD}><span>{t('render.preset')}</span>
            <Select
              value={preset || '__custom__'}
              onValueChange={val => {
                if (val === '__custom__') return;
                if (val.startsWith('swatch:')) {
                  const sw = ENGINEERING_MATERIAL_SWATCHES.find(x => `swatch:${x.id}` === val);
                  if (sw) setLook({ finish: undefined, clearcoat: undefined, film: undefined, transmission: undefined, ior: undefined, ...sw.appearance });
                  return;
                }
                const p = APPEARANCES.find(x => x.id === val);
                if (p) setLook({ finish: undefined, clearcoat: undefined, film: undefined, transmission: undefined, ior: undefined, ...p.appearance });
              }}
            >
              <SelectTrigger className={CONTROL} aria-label={t('render.preset')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__custom__">{t('render.custom')}</SelectItem>
                <SelectGroup>
                  <SelectLabel>{t('render.quickMaterials')}</SelectLabel>
                  {ENGINEERING_MATERIAL_SWATCHES.map(sw => (
                    <SelectItem key={`swatch:${sw.id}`} value={`swatch:${sw.id}`}>
                      {t(`render.swatch.${sw.id}` as 'render.swatch.brushed-aluminum') || sw.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
                {APPEARANCES.map(p => (
                  <SelectItem key={p.id} value={p.id}>
                    {t(`render.preset.${p.id}` as 'render.preset.look-aluminium') || p.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select></label>
          {color(t('render.colour'), current.color, v => setLook({ color: v }))}
          {slider(t('render.metallic'), current.metallic, v => setLook({ metallic: v }))}
          {slider(t('render.roughness'), current.roughness, v => setLook({ roughness: v }))}
          {slider(t('render.opacity'), current.opacity, v => setLook({ opacity: v }), 0.05)}
          {check(t('render.twoSided'), !!current.twoSided, v => setLook({ twoSided: v || undefined }))}
          <div className={FIELD}><span>{t('render.texture')}</span>
            <span className="texture-row">
              {current.texture && <img className="texture-thumb" src={current.texture.image} alt="" />}
              <Button variant="outline" size="xs" asChild><label className="file-button">{current.texture ? t('render.texture.replace') : t('render.texture.image')}
                <input type="file" accept="image/*" aria-label="Texture image" hidden onChange={e => {
                  const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
                  void importImage(file, textureRequest, image => setLook({ texture: { image, scale: current.texture?.scale ?? 20 } }));
                }} /></label></Button>
              {current.texture && <Button variant="ghost" size="xs" aria-label="Remove texture" onClick={() => setLook({ texture: undefined })}><Icon name="close" small /></Button>}
            </span></div>
          {current.texture && slider(t('render.texture.cutout'), current.cutout ?? 0, v => setLook({ cutout: v > 0 ? v : undefined }))}
          {current.texture && <label className={FIELD}><span>{t('render.texture.repeat')}</span><span className={NUM}><Input type="number" aria-label={t('render.texture.repeat')} min={0.1} step="any" value={current.texture.scale}
            onChange={e => { const v = Number(e.target.value); if (v > 0) setLook({ texture: { ...current.texture!, scale: v } }); }} onKeyDown={e => e.stopPropagation()} /><em>mm</em></span></label>}
          <label className={FIELD}><span>{t('render.finish')}</span>
            <Select
              value={current.finish?.kind ?? '__none__'}
              onValueChange={raw => {
                const kind = (raw === '__none__' ? '' : raw) as FinishKind | '';
                setLook({ finish: kind ? { ...(current.finish ?? FINISH_START), kind } : undefined });
              }}
            >
              <SelectTrigger className={CONTROL} aria-label={t('render.finish')}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">{t('render.finish.none')}</SelectItem>
                {FINISH_KINDS.map(k => (
                  <SelectItem key={k} value={k}>
                    {t(`render.finish.${k}` as 'render.finish.cast') || FINISH_LABEL[k]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select></label>
          {current.finish && <>
            {slider(t('render.finish.marks'), current.finish.scale, v => setLook({ finish: { ...current.finish!, scale: v } }), 0.05, 3, 0.05)}
            {slider(t('render.finish.depth'), current.finish.strength, v => setLook({ finish: { ...current.finish!, strength: v } }))}
            {current.finish.kind !== 'cast' && current.finish.kind !== 'sand-cast' && current.finish.kind !== 'blasted' && current.finish.kind !== 'bead_blasted' && current.finish.kind !== 'leather_grain' && current.finish.kind !== 'cast_grain' && <>
              <label className={FIELD}><span>{t('render.finish.along')}</span>
                <Select value={axisName(current.finish.axis)} onValueChange={v => setLook({ finish: { ...current.finish!, axis: AXES[v as keyof typeof AXES] } })}>
                  <SelectTrigger className={CONTROL} aria-label={t('render.finish.along')} data-render-finish-axis="true">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="x">X</SelectItem>
                    <SelectItem value="y">Y</SelectItem>
                    <SelectItem value="z">Z</SelectItem>
                  </SelectContent>
                </Select></label>
              <label className={FIELD}><span>{t('render.finish.mapping')}</span>
                <Select
                  value={current.finish.mapping ?? '__default__'}
                  onValueChange={v => setLook({ finish: { ...current.finish!, mapping: v === '__default__' ? undefined : (v as 'radial' | 'triplanar' | 'axis') } })}
                >
                  <SelectTrigger className={CONTROL} aria-label={t('render.finish.mapping')} data-render-finish-mapping="true">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__default__">{t('render.finish.mappingDefault')}</SelectItem>
                    <SelectItem value="radial">{t('render.finish.mappingRadial')}</SelectItem>
                    <SelectItem value="triplanar">{t('render.finish.mappingTriplanar')}</SelectItem>
                    <SelectItem value="axis">{t('render.finish.mappingAxis')}</SelectItem>
                  </SelectContent>
                </Select></label>
              {(current.finish.kind === 'brushed' || current.finish.kind === 'brushed_metal') && <label className={FIELD}><span>{t('render.finish.brushDir')}</span>
                <Select
                  value={current.finish.brushDir ?? 'u'}
                  onValueChange={v => setLook({ finish: { ...current.finish!, brushDir: v as 'u' | 'v' } })}
                >
                  <SelectTrigger className={CONTROL} aria-label={t('render.finish.brushDir')} data-render-finish-brush-dir="true">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="u">U</SelectItem>
                    <SelectItem value="v">V</SelectItem>
                  </SelectContent>
                </Select></label>}
            </>}
            {current.finish.kind === 'wire_mesh' && <div data-render-wire-mesh-cutout="true">
              {slider(t('render.finish.wireMeshOpenArea'), current.cutout ?? 0, v => setLook({ cutout: v > 0 ? Math.min(0.85, v) : undefined }), 0, 0.85, 0.05)}
            </div>}
          </>}
          {slider(t('render.clearCoat'), current.clearcoat ?? 0, v => setLook({ clearcoat: v > 0 ? v : undefined }))}
          {slider(t('render.oilFilm'), current.film ?? 0, v => setLook({ film: v > 0 ? v : undefined }))}
          <div data-render-transmission="true">
            {slider(t('render.transmission'), current.transmission ?? 0, v => setLook({ transmission: v > 0 ? v : undefined, ...(v > 0 ? {} : { ior: undefined }) }))}
          </div>
          {(current.transmission ?? 0) > 0 && (
            <div data-render-ior="true">
              {slider(t('render.ior'), current.ior ?? 1.5, v => setLook({ ior: v }), 1.0, 2.5, 0.05)}
            </div>
          )}
          {selectedKeys.some(k => render.appearances[k]) && <Button variant="ghost" onClick={clearLook}>{t('render.useDefault')}</Button>}
        </fieldset>

        <div className="mt-2 flex flex-col gap-2 border-t border-border/60 pt-2" data-render-lights-advanced="true">
          {lightingPresetStrip}
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="w-full justify-between text-[11px]"
            aria-expanded={showLightControls}
            data-render-lights-toggle="true"
            onClick={() => setShowLightControls(v => !v)}
          >
            <span>
              {showLightControls
                ? t('render.advancedLights.hide')
                : t('render.advancedLights.show', { count: render.lights.length })}
            </span>
            <span>{showLightControls ? '▾' : '▸'}</span>
          </Button>
          {showLightControls && (
            <div className="render-section mt-2 [&>[data-slot=button]]:self-start">
              <Button
                type="button"
                size="xs"
                variant="ghost"
                className="h-6 px-1 text-[10.5px] text-muted-foreground"
                aria-expanded={showShadowLimits}
                onClick={() => setShowShadowLimits(v => !v)}
              >
                {t('render.shadowLimits.toggle')}
              </Button>
              {showShadowLimits && <div className="muted small">{t('render.shadowLimits.body')}</div>}
              {lightError && <div className="diag sticky top-0 z-10 bg-card" role="alert">{lightError}</div>}
              {render.lights.map((l, i) => {
                const [az, el] = anglesOf(l.kind === 'point' ? [0, 0, -1] : l.direction);
                return <div className="light" key={i}>
                  <div className="card-title">{l.kind === 'directional' ? t('render.light.sun') : l.kind === 'point' ? t('render.light.point') : t('render.light.spot')} {i + 1}
                    <Button variant="ghost" size="xs" aria-label={`Remove light ${i + 1}`} onClick={() => changeLights(render.lights.filter((_, k) => k !== i))}><Icon name="close" small /></Button></div>
                  {l.kind !== 'point' && <>
                    {slider(t('render.light.azimuth'), az, v => setLight(i, { ...l, direction: directionFrom(v, el) }), -180, 180, 1)}
                    {slider(t('render.light.elevation'), el, v => setLight(i, { ...l, direction: directionFrom(az, v) }), -89, 89, 1)}
                  </>}
                  {l.kind !== 'directional' && ['X', 'Y', 'Z'].map((a, k) => (
                    <label className={FIELD} key={a}><span>{a}</span><span className={NUM}><Input type="number" step="any" aria-label={`Light ${i + 1} ${a}`} value={l.position[k]}
                      onChange={e => { const v = Number(e.target.value); if (Number.isFinite(v)) { const p = [...l.position] as [number, number, number]; p[k] = v; setLight(i, { ...l, position: p }); } }} /><em>mm</em></span></label>))}
                  {l.kind === 'spot' && slider(t('render.light.cone'), l.angle, v => setLight(i, { ...l, angle: v }), 5, 80, 1, { unit: '°', text: '' }, true)}
                  {l.kind !== 'directional' && slider(t('render.light.range'), l.range, v => setLight(i, { ...l, range: v }), 0, 1000, 5, { unit: 'mm', text: renderRangeHint }, true)}
                  {slider(t('render.light.intensity'), l.intensity, v => setLight(i, { ...l, intensity: v }), 0, 5, 0.05, undefined, true)}
                  {color(t('render.colour'), l.color, v => setLight(i, { ...l, color: v }))}
                  <label className={FIELD}><span>{t('render.light.shadow')}</span><Checkbox aria-label={`Light ${i + 1} shadow`} checked={!!l.castShadow}
                    aria-invalid={!!shadowErrors[i]} aria-describedby={shadowErrors[i] ? `light-shadow-error-${i}` : undefined}
                    onCheckedChange={checked => changeLights(render.lights.map((light, k) => k === i ? { ...light, castShadow: checked } : light), undefined, i)} /></label>
                  {shadowErrors[i] && <div className="diag" role="alert" id={`light-shadow-error-${i}`}>{shadowErrors[i]}</div>}
                  {l.kind !== 'directional' && <>
                    <label className={FIELD}><span>{t('render.light.shadowRadius')}</span><span className={NUM}><Input type="number" min={0} step="any" aria-label={`Light ${i + 1} shadow radius mm`}
                      aria-invalid={!!radiusErrors[i]} aria-describedby={`light-shadow-radius-${i}${radiusErrors[i] ? ` light-shadow-radius-error-${i}` : ''}`} placeholder={t('render.light.shadowRadiusDefault')} value={radiusDrafts[i] ?? (l.shadowRadius === undefined ? '' : String(l.shadowRadius))}
                      onChange={e => {
                        const text = e.target.value;
                        setRadiusDrafts(drafts => ({ ...drafts, [i]: text }));
                        if (!text.trim()) { setRadiusErrors(errors => ({ ...errors, [i]: `Enter a radius for light ${i + 1} in mm, or press Esc to keep the saved value.` })); return; }
                        setLight(i, { ...l, shadowRadius: Number(text) }, true);
                      }} onKeyDown={e => {
                        e.stopPropagation();
                        if (e.key === 'Escape') {
                          setRadiusDrafts(drafts => { const next = { ...drafts }; delete next[i]; return next; });
                          setRadiusErrors(errors => { const next = { ...errors }; delete next[i]; return next; });
                        }
                      }} /><em>mm</em></span></label>
                    <div className="muted small" id={`light-shadow-radius-${i}`}>{shadowRadiusHint(l)}</div>
                    {radiusErrors[i] && <div className="diag" role="alert" id={`light-shadow-radius-error-${i}`}>{radiusErrors[i]}</div>}
                  </>}
                </div>;
              })}
              <div className="flex flex-wrap gap-1">
                <Button variant="ghost" onClick={() => changeLights([...render.lights, { kind: 'directional', direction: directionFrom(45, 45), color: '#ffffff', intensity: 1, castShadow: false }])}>{t('render.light.addSun')}</Button>
                <Button variant="ghost" onClick={() => changeLights([...render.lights, { kind: 'point', position: [0, 0, 80], color: '#ffffff', intensity: 1, range: 0 }])}>{t('render.light.addPoint')}</Button>
                <Button variant="ghost" onClick={() => changeLights([...render.lights, { kind: 'spot', position: [0, -80, 80], direction: [0, 0.7, -0.7], color: '#ffffff', intensity: 1.5, range: 0, angle: 30, penumbra: 0.3 }])}>{t('render.light.addSpot')}</Button>
              </div>
            </div>
          )}
        </div>
      </>}
    </>
  );
}
