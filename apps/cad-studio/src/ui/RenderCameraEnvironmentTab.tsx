import type { RefObject } from 'react';
import type { Hex, RenderPost, RenderSettings, StudioKind } from '@barocss/cad-model/doc';
import { APERTURE_DOF_BOUNDS, sanitizeApertureDof, type ApertureBokehDofSettings } from '../viewport/post';
import { Icon } from './atoms';
import { CONTROL, FIELD, NUM } from './panelStyles';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
export interface RenderCameraEnvironmentTabProps {
  render: RenderSettings;
  onChange: (next: RenderSettings) => void;
  onSaveCamera: () => void;
  onUseCamera: () => void;
  available: boolean;
  fov: number;
  onFov: (degrees: number) => void;
  t: import("../i18n/StudioLocaleContext").StudioTranslateFn;
  unavailableId: string;
  tab: "look" | "camera";
  showPostControls: boolean;
  setShowPostControls: import("react").Dispatch<import("react").SetStateAction<boolean>>;
  env: import("@barocss/cad-model/doc").RenderEnvironment;
  setEnv: (patch: Partial<RenderSettings["environment"]>) => void;
  environmentRequest: RefObject<object | null>;
  importImage: (file: File, request: RefObject<object | null>, apply: (image: string) => void, most?: number) => Promise<void>;
  post: RenderPost;
  setPost: (patch: Partial<RenderPost>) => void;
  pickingFocus: boolean;
  pickFocus: () => void;
  slider: (label: string, value: number, set: (v: number) => void, min?: number, max?: number, step?: number, help?: { unit: string; text: string; }) => import("react").JSX.Element;
  color: (label: string, value: Hex, set: (v: Hex) => void) => import("react").JSX.Element;
  check: (label: string, value: boolean, set: (v: boolean) => void, name?: string) => import("react").JSX.Element;
  apertureDof?: ApertureBokehDofSettings;
  onApertureDofChange?: (next: ApertureBokehDofSettings) => void;
  onOpenAssemblyVideo?: () => void;
  assemblyVideoDisabledReason?: string;
}
export function RenderCameraEnvironmentTab(props: RenderCameraEnvironmentTabProps) {
  const { render, onChange, onSaveCamera, onUseCamera, available, fov, onFov, t, unavailableId, tab, showPostControls, setShowPostControls, env, setEnv, environmentRequest, importImage, post, setPost, pickingFocus, pickFocus, slider, color, check, apertureDof, onApertureDofChange, onOpenAssemblyVideo, assemblyVideoDisabledReason } = props;
  return (
    <>
      {tab === 'camera' && <div className="render-section [&>[data-slot=button]]:self-start">
        <div className="card-title">{t('render.environmentTitle')}</div>
        {color(t('render.env.top'), env.top, v => setEnv({ top: v }))}
        {color(t('render.env.bottom'), env.bottom, v => setEnv({ bottom: v }))}
        {slider(t('render.env.ambient'), env.ambient, v => setEnv({ ambient: v }), 0, 2)}
        <label className={FIELD}><span>{t('render.studioEnv')}</span>
          <Select
            value={env.map ? 'image' : env.studio?.kind ?? '__sky__'}
            onValueChange={raw => {
              const kind = (raw === '__sky__' ? '' : raw) as StudioKind | '' | 'image';
              if (kind === 'image') return;
              const rest = { ...env }; delete rest.map; delete rest.studio;
              onChange({ ...render, environment: kind ? { ...rest, studio: { kind, intensity: env.studio?.intensity ?? 1 } } : rest });
            }}
          >
            <SelectTrigger className={CONTROL} aria-label={t('render.studioEnv')}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="__sky__">{t('render.env.skyGround')}</SelectItem>
              <SelectItem value="softbox">{t('render.env.softbox')}</SelectItem>
              <SelectItem value="cyclorama">{t('render.env.cyclorama')}</SelectItem>
              {env.map && <SelectItem value="image">{t('render.env.image')}</SelectItem>}
            </SelectContent>
          </Select></label>
        <div className={FIELD}><span>{t('render.env.environment')}</span>
          <span className="texture-row">
            {env.map && <img className="texture-thumb" src={env.map.image} alt="" />}
            <Button variant="ghost" asChild><label className="file-button">{env.map ? t('render.texture.replace') : t('render.texture.image')}
              <input type="file" accept="image/*" aria-label={t('render.envImageAria')} hidden onChange={e => {
                const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
                void importImage(file, environmentRequest, image => {
                  const rest = { ...env }; delete rest.studio;
                  onChange({ ...render, environment: { ...rest, map: { image, intensity: env.map?.intensity ?? env.studio?.intensity ?? 1 } } });
                }, 2048);
              }} /></label></Button>
            {env.map && <Button variant="ghost" size="xs" aria-label={t('render.removeEnvAria')} onClick={() => setEnv({ map: undefined })}><Icon name="close" small /></Button>}
          </span></div>
        {env.map && slider(t('render.envStrength'), env.map.intensity, v => setEnv({ map: { ...env.map!, intensity: v } }), 0, 4)}
        {!env.map && env.studio && slider(t('render.envStrength'), env.studio.intensity, v => setEnv({ studio: { ...env.studio!, intensity: v } }), 0, 4)}
        {check(t('render.env.occlusion'), env.occlusion, v => setEnv({ occlusion: v }))}
        {check(t('render.env.ground'), env.ground, v => setEnv({ ground: v }))}
        {check(t('render.env.grid'), env.grid, v => setEnv({ grid: v }))}
        {check(t('render.env.edges'), env.edges, v => setEnv({ edges: v }))}

        <div className="card-title mt-2">{t('render.cameraTitle')}</div>
        {slider(t('render.fov'), fov, onFov, 10, 90, 1)}
        <label className={FIELD}><span>{t('render.focusDistance')}</span><span className={NUM}><Input type="number" aria-label={t('render.focusDistance')} className="tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" min={0.001} step={0.1} value={Math.round((post.depthOfField?.focus ?? render.camera?.distance ?? 160) * 10) / 10}
          onChange={e => { const focus = Number(e.target.value); if (Number.isFinite(focus) && focus > 0) setPost({ depthOfField: { focus, blur: post.depthOfField?.blur ?? 0 } }); }} onKeyDown={e => e.stopPropagation()} /><em>mm</em></span></label>
        <label className={FIELD}><span>{t('render.blurRadius')}</span><span className={NUM}><Input type="number" aria-label={t('render.blurRadius')} className="tabular-nums [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none" min={0} max={24} step={0.5} value={post.depthOfField?.blur ?? 0}
          onChange={e => { const blur = Number(e.target.value); if (Number.isFinite(blur) && blur >= 0 && blur <= 24) setPost({ depthOfField: { focus: post.depthOfField?.focus ?? render.camera?.distance ?? 160, blur } }); }} onKeyDown={e => e.stopPropagation()} /><em>px</em></span></label>
        <Button variant="ghost" disabled={!available} aria-describedby={!available ? unavailableId : undefined} aria-pressed={pickingFocus} onClick={pickFocus}>{pickingFocus ? t('render.cancelFocus') : t('render.pickFocus')}</Button>
        {pickingFocus && <div role="status" className="muted small">{t('render.camera.pickFocusHint')}</div>}
        {!available && <div role="status" className="muted small">{t('render.camera.unavailableHint')}</div>}
        {apertureDof && onApertureDofChange && (
          <div className="mt-1 flex flex-col gap-1.5 border-t border-border/50 pt-2" data-render-aperture-dof="true">
            {check(
              t('render.bokeh.enable'),
              apertureDof.enabled,
              enabled => onApertureDofChange(sanitizeApertureDof({ ...apertureDof, enabled })),
              t('render.bokeh.enable'),
            )}
            {apertureDof.enabled ? (
              <>
                {slider(
                  t('render.bokeh.focusDistance'),
                  apertureDof.focusDistance,
                  focusDistance => onApertureDofChange(sanitizeApertureDof({ ...apertureDof, focusDistance })),
                  APERTURE_DOF_BOUNDS.focusDistance.min,
                  2000,
                  1,
                  { unit: 'mm', text: t('render.bokeh.focusDistanceHint') },
                )}
                {slider(
                  t('render.bokeh.aperture'),
                  apertureDof.aperture,
                  aperture => onApertureDofChange(sanitizeApertureDof({ ...apertureDof, aperture })),
                  APERTURE_DOF_BOUNDS.aperture.min,
                  APERTURE_DOF_BOUNDS.aperture.max,
                  0.01,
                  { unit: 'f', text: t('render.bokeh.apertureHint') },
                )}
                {slider(
                  t('render.bokeh.maxBlurPx'),
                  apertureDof.maxBlurPx,
                  maxBlurPx => onApertureDofChange(sanitizeApertureDof({ ...apertureDof, maxBlurPx })),
                  APERTURE_DOF_BOUNDS.maxBlurPx.min,
                  APERTURE_DOF_BOUNDS.maxBlurPx.max,
                  0.5,
                  { unit: 'px', text: t('render.bokeh.maxBlurPxHint') },
                )}
              </>
            ) : (
              <div className="muted small">{t('render.bokeh.offHint')}</div>
            )}
          </div>
        )}
        <div className="flex flex-wrap gap-1">
          <Button variant="ghost" onClick={onSaveCamera}>{t('render.saveCamera')}</Button>
          <Button variant="ghost" disabled={!render.camera} onClick={onUseCamera}>{t('render.useCamera')}</Button>
        </div>
        {onOpenAssemblyVideo && (
          <div className="mt-1 flex flex-col gap-1 border-t border-border/50 pt-2">
            <Button
              type="button"
              variant="outline"
              size="xs"
              className="w-full justify-center"
              disabled={Boolean(assemblyVideoDisabledReason)}
              title={assemblyVideoDisabledReason ?? t('assemblyVideo.title')}
              data-assembly-video-trigger="true"
              onClick={onOpenAssemblyVideo}
            >
              {t('assemblyVideo.trigger')}
            </Button>
            {assemblyVideoDisabledReason && (
              <div role="status" className="muted small">{assemblyVideoDisabledReason}</div>
            )}
          </div>
        )}

        <div className="mt-2 w-full border-t border-border/60 pt-2" data-render-post-advanced="true">
          <Button
            type="button"
            size="xs"
            variant="outline"
            className="w-full justify-between text-[11px]"
            aria-expanded={showPostControls}
            data-render-post-toggle="true"
            onClick={() => setShowPostControls(v => !v)}
          >
            <span>{showPostControls ? t('render.post.toggleHide') : t('render.post.toggleShow')}</span>
            <span>{showPostControls ? '▾' : '▸'}</span>
          </Button>
          {showPostControls && (
            <div className="mt-2 flex flex-col gap-1.5">
              {slider(t('render.post.exposure'), env.exposure, v => setEnv({ exposure: v }), 0.1, 4)}
              <label className={FIELD}><span>{t('render.post.toneMap')}</span>
                <Select
                  value={env.toneMapping}
                  onValueChange={v => setEnv({ toneMapping: v as RenderSettings['environment']['toneMapping'] })}
                >
                  <SelectTrigger className={CONTROL} aria-label={t('render.post.toneMap')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="aces">{t('render.post.toneAces')}</SelectItem>
                    <SelectItem value="agx">{t('render.post.toneAgx')}</SelectItem>
                    <SelectItem value="none">{t('render.post.toneNone')}</SelectItem>
                  </SelectContent>
                </Select></label>
              <label className={FIELD}><span>{t('render.post.grade')}</span>
                <Select
                  value={post.grade}
                  onValueChange={v => setPost({ grade: v as RenderPost['grade'] })}
                >
                  <SelectTrigger className={CONTROL} aria-label={t('render.post.grade')}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="neutral">{t('render.post.gradeNeutral')}</SelectItem>
                    <SelectItem value="warm">{t('render.post.gradeWarm')}</SelectItem>
                    <SelectItem value="cool">{t('render.post.gradeCool')}</SelectItem>
                  </SelectContent>
                </Select></label>
              {slider(t('render.post.contrast'), post.contrast, v => setPost({ contrast: v }), 0.5, 1.5)}
              {slider(t('render.post.saturation'), post.saturation, v => setPost({ saturation: v }), 0, 2)}
              {slider(t('render.post.vignette'), post.vignette, v => setPost({ vignette: v }))}
              {slider(t('render.post.bloom'), post.bloom ?? 0, v => setPost({ bloom: v > 0 ? v : undefined }))}
            </div>
          )}
        </div>
      </div>}
    </>
  );
}
