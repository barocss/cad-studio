import { useEffect, type RefObject } from 'react';
import { boundsOf } from '@barocss/cad-model/engine';
import type { StudioDoc } from '@barocss/cad-model/doc';
import {
  EMBED_CHANNEL,
  isAllowedEmbedOrigin,
  parseHostMessage,
  type EmbedChildToHost,
} from './embedMode';
import type { ViewportHandle } from '../viewport/Viewport';

export interface UseAppEmbedBridgeOptions {
  readonly embed: boolean;
  readonly renderer: 'webgpu' | 'webgl2' | 'auto' | string;
  readonly quickFitPreset: string | null | undefined;
  readonly doc: StudioDoc;
  readonly bodies: Parameters<typeof boundsOf>[0];
  readonly fresh: boolean;
  readonly modelUnavailable: boolean;
  readonly viewport: RefObject<ViewportHandle | null>;
  readonly handleQuickParameterChange: (name: string, value: number) => void;
  readonly selectQuickFitPreset: (preset: never) => void;
}

export function useAppEmbedBridge({
  embed,
  renderer,
  quickFitPreset,
  doc,
  bodies,
  fresh,
  modelUnavailable,
  viewport,
  handleQuickParameterChange,
  selectQuickFitPreset,
}: UseAppEmbedBridgeOptions): void {
  useEffect(() => {
    if (!embed || typeof window === 'undefined' || window.parent === window) return;
    const post = (msg: EmbedChildToHost) => {
      try { window.parent.postMessage(msg, '*'); } catch { /* detached */ }
    };
    post({
      channel: EMBED_CHANNEL,
      type: 'ready',
      renderer: renderer === 'webgl2' || !('gpu' in navigator) ? 'webgl2' : 'webgpu',
      preset: (quickFitPreset ?? 'nema17') as never,
    });
    const onMessage = (event: MessageEvent) => {
      if (!isAllowedEmbedOrigin(event.origin, window.location.origin)) return;
      const msg = parseHostMessage(event.data);
      if (!msg) return;
      if (msg.type === 'setParam') handleQuickParameterChange(msg.name, msg.value);
      else if (msg.type === 'setPreset') selectQuickFitPreset(msg.preset as never);
      else if (msg.type === 'fitCamera') viewport.current?.fit();
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [embed, renderer, handleQuickParameterChange, quickFitPreset, selectQuickFitPreset, viewport]);

  useEffect(() => {
    if (!embed || !fresh || typeof window === 'undefined' || window.parent === window) return;
    let vol = 0, mass = 0, hasVol = false, hasMass = false;
    for (const b of bodies as ReadonlyArray<{ volume?: number; mass?: number }>) {
      if (typeof b.volume === 'number' && Number.isFinite(b.volume)) { vol += b.volume; hasVol = true; }
      if (typeof b.mass === 'number' && Number.isFinite(b.mass)) { mass += b.mass; hasMass = true; }
    }
    const box = bodies.length ? boundsOf([...bodies]) : null;
    const boundsMm: [number, number, number] | null = box
      ? [
          Number((box.max[0] - box.min[0]).toFixed(2)),
          Number((box.max[1] - box.min[1]).toFixed(2)),
          Number((box.max[2] - box.min[2]).toFixed(2)),
        ]
      : null;
    const numericParams: Record<string, number> = {};
    for (const [k, v] of Object.entries(doc.parameters)) {
      if (typeof v === 'number' && Number.isFinite(v)) numericParams[k] = v;
    }
    const payload: EmbedChildToHost = {
      channel: EMBED_CHANNEL,
      type: 'metrics',
      volumeMm3: hasVol ? Number(vol.toFixed(2)) : null,
      massG: hasMass ? Number(mass.toFixed(2)) : null,
      boundsMm,
      health: modelUnavailable ? 'error' : 'healthy',
      parameters: numericParams,
    };
    try { window.parent.postMessage(payload, '*'); } catch { /* detached */ }
  }, [bodies, doc.parameters, embed, fresh, modelUnavailable]);
}
