import type { RefObject } from 'react';
import type { Hex, RenderPost, RenderSettings, StudioKind } from '@barocss/cad-model/engine/render';
import { Icon } from './atoms';
import { CONTROL, FIELD, NUM } from './panelStyles';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { NativeSelect } from '@/components/ui/native-select';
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
}
export function RenderCameraEnvironmentTab(props: RenderCameraEnvironmentTabProps) {
  const { render, onChange, onSaveCamera, onUseCamera, available, fov, onFov, t, unavailableId, tab, showPostControls, setShowPostControls, env, setEnv, environmentRequest, importImage, post, setPost, pickingFocus, pickFocus, slider, color, check } = props;
  return (
    <>
      {tab === 'camera' && <div className="render-section [&>[data-slot=button]]:self-start">
        <div className="card-title">{t('render.environmentTitle')}</div>
        {color('Top', env.top, v => setEnv({ top: v }))}
        {color('Bottom', env.bottom, v => setEnv({ bottom: v }))}
        {slider('Ambient', env.ambient, v => setEnv({ ambient: v }), 0, 2)}
        <label className={FIELD}><span>{t('render.studioEnv')}</span>
          <NativeSelect className={CONTROL} aria-label="Studio environment" value={env.map ? 'image' : env.studio?.kind ?? ''} onChange={e => {
            const kind = e.target.value as StudioKind | '' | 'image';
            if (kind === 'image') return;
            const rest = { ...env }; delete rest.map; delete rest.studio;
            onChange({ ...render, environment: kind ? { ...rest, studio: { kind, intensity: env.studio?.intensity ?? 1 } } : rest });
          }}>
            <option value="">Sky and ground</option><option value="softbox">Softboxes</option><option value="cyclorama">Cyclorama</option>
            {env.map && <option value="image">Image</option>}
          </NativeSelect></label>
        <div className={FIELD}><span>Environment</span>
          <span className="texture-row">
            {env.map && <img className="texture-thumb" src={env.map.image} alt="" />}
            <Button variant="ghost" asChild><label className="file-button" title="An equirectangular image (its top row overhead) that lights the part in place of the sky and ground">{env.map ? 'Replace…' : 'Image…'}
              <input type="file" accept="image/*" aria-label="Environment image" hidden onChange={e => {
                const file = e.target.files?.[0]; e.target.value = ''; if (!file) return;
                void importImage(file, environmentRequest, image => {
                  const rest = { ...env }; delete rest.studio;
                  onChange({ ...render, environment: { ...rest, map: { image, intensity: env.map?.intensity ?? env.studio?.intensity ?? 1 } } });
                }, 2048);
              }} /></label></Button>
            {env.map && <Button variant="ghost" size="xs" aria-label="Remove environment" onClick={() => setEnv({ map: undefined })}><Icon name="close" small /></Button>}
          </span></div>
        {env.map && slider('Environment strength', env.map.intensity, v => setEnv({ map: { ...env.map!, intensity: v } }), 0, 4)}
        {!env.map && env.studio && slider('Environment strength', env.studio.intensity, v => setEnv({ studio: { ...env.studio!, intensity: v } }), 0, 4)}
        {check('Occlusion', env.occlusion, v => setEnv({ occlusion: v }))}
        {check('Ground', env.ground, v => setEnv({ ground: v }))}
        {check('Grid', env.grid, v => setEnv({ grid: v }))}
        {check('Edges', env.edges, v => setEnv({ edges: v }))}

        <div className="card-title mt-2">{t('render.cameraTitle')}</div>
        {slider(t('render.fov'), fov, onFov, 10, 90, 1)}
        <label className={FIELD}><span>{t('render.focusDistance')}</span><span className={NUM}><Input type="number" aria-label="Focus distance" min={0.001} step="any" value={post.depthOfField?.focus ?? render.camera?.distance ?? 160}
          onChange={e => { const focus = Number(e.target.value); if (Number.isFinite(focus) && focus > 0) setPost({ depthOfField: { focus, blur: post.depthOfField?.blur ?? 0 } }); }} onKeyDown={e => e.stopPropagation()} /><em>mm</em></span></label>
        <label className={FIELD}><span>{t('render.blurRadius')}</span><span className={NUM}><Input type="number" aria-label="Blur radius" min={0} max={24} step={0.5} value={post.depthOfField?.blur ?? 0}
          onChange={e => { const blur = Number(e.target.value); if (Number.isFinite(blur) && blur >= 0 && blur <= 24) setPost({ depthOfField: { focus: post.depthOfField?.focus ?? render.camera?.distance ?? 160, blur } }); }} onKeyDown={e => e.stopPropagation()} /><em>px</em></span></label>
        <Button variant="ghost" disabled={!available} aria-describedby={!available ? unavailableId : undefined} aria-pressed={pickingFocus} onClick={pickFocus}>{pickingFocus ? t('render.cancelFocus') : t('render.pickFocus')}</Button>
        {pickingFocus && <div role="status" className="muted small">Click a surface to set focus. A background click cancels.</div>}
        {!available && <div role="status" className="muted small">Focus and blur values can still be edited and saved; they do not change this modelling preview.</div>}
        <div className="flex flex-wrap gap-1">
          <Button variant="ghost" onClick={onSaveCamera}>{t('render.saveCamera')}</Button>
          <Button variant="ghost" disabled={!render.camera} onClick={onUseCamera}>{t('render.useCamera')}</Button>
        </div>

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
              {slider('Exposure', env.exposure, v => setEnv({ exposure: v }), 0.1, 4)}
              <label className={FIELD}><span>Tone map</span>
                <NativeSelect className={CONTROL} aria-label="Tone mapping" value={env.toneMapping} onChange={e => setEnv({ toneMapping: e.target.value as RenderSettings['environment']['toneMapping'] })}>
                  <option value="aces">Filmic (ACES)</option><option value="agx">Soft highlights (AgX)</option><option value="none">None</option></NativeSelect></label>
              <label className={FIELD}><span>Grade</span>
                <NativeSelect className={CONTROL} aria-label="Colour grade" value={post.grade} onChange={e => setPost({ grade: e.target.value as RenderPost['grade'] })}>
                  <option value="neutral">Neutral</option><option value="warm">Warm studio</option><option value="cool">Cool daylight</option></NativeSelect></label>
              {slider('Contrast', post.contrast, v => setPost({ contrast: v }), 0.5, 1.5)}
              {slider('Saturation', post.saturation, v => setPost({ saturation: v }), 0, 2)}
              {slider('Vignette', post.vignette, v => setPost({ vignette: v }))}
              {slider('Bloom', post.bloom ?? 0, v => setPost({ bloom: v > 0 ? v : undefined }))}
            </div>
          )}
        </div>
      </div>}
    </>
  );
}
