/**
 * Sandboxed `target: 'studio'` UI Extension Host (`@barocss/cad/plugin` v2 `manifest.studioUi`).
 *
 * Security model:
 *   - Sandboxed `<iframe sandbox="allow-scripts">` (STRICTLY NO `allow-same-origin`!)
 *   - All host communication passes through `handleStudioExtensionBridgeMessage` enforcing
 *     declared `manifest.studioUi.capabilities` (`selection:read`, `mesh:import`, `feature:insert`, `document:export`).
 *   - Built 100% on `@barocss/studio-ui` primitives (0 raw HTML controls, 0 inline styles).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { CadPluginStudioUi, StudioBridgeCapability } from '@barocss/cad/plugin';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { PanelCard } from '@/components/ui/panel';
import {
  handleStudioExtensionBridgeMessage,
  isSafeStudioExtensionIframeUrl,
  STUDIO_EXTENSION_BRIDGE_CHANNEL,
  type StudioExtensionBridgeHandlers,
} from '../plugins/studioPluginHost';

export interface StudioExtensionHostPanelProps {
  readonly pluginId: string;
  readonly studioUi: CadPluginStudioUi;
  readonly doc: StudioDoc;
  readonly onBridgeEvent?: (summary: string) => void;
}

const SLOT_LABELS: Readonly<Record<CadPluginStudioUi['slot'], string>> = Object.freeze({
  'right-drawer': 'Right Drawer Slot',
  'bottom-panel': 'Bottom Panel Slot',
  modal: 'Modal Slot',
});

export function StudioExtensionHostPanel({
  pluginId,
  studioUi,
  doc,
  onBridgeEvent,
}: StudioExtensionHostPanelProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [lastBridgeLog, setLastBridgeLog] = useState<string | null>(null);
  const safeIframeUrl = isSafeStudioExtensionIframeUrl(studioUi.iframeEntry) ? studioUi.iframeEntry : undefined;

  const handlers = useMemo<StudioExtensionBridgeHandlers>(() => ({
    readSelection: () => ({
      nodeCount: doc.nodes.length,
      parameterCount: Object.keys(doc.parameters).length,
      canvasCount: (doc.canvases ?? []).length,
    }),
    exportDocument: () => ({
      nodeCount: doc.nodes.length,
      units: doc.units ?? 'mm',
      format: doc.format,
    }),
    insertFeature: payload => ({
      accepted: true,
      kind: typeof payload.kind === 'string' ? payload.kind : 'custom',
    }),
    importMesh: payload => ({
      accepted: true,
      meshFormat: typeof payload.format === 'string' ? payload.format : 'glb',
    }),
  }), [doc]);

  useEffect(() => {
    if (!safeIframeUrl) return;
    const onMessage = (event: MessageEvent) => {
      if (!iframeRef.current?.contentWindow || event.source !== iframeRef.current.contentWindow || event.origin !== 'null') return;
      const response = handleStudioExtensionBridgeMessage(event.data, studioUi.capabilities, handlers);
      if (!response) return;
      iframeRef.current?.contentWindow?.postMessage(response, '*');
      const summary = response.ok
        ? `Granted ${String((event.data as { capability?: string })?.capability ?? '')}`
        : response.error;
      setLastBridgeLog(summary);
      onBridgeEvent?.(summary);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [safeIframeUrl, studioUi.capabilities, handlers, onBridgeEvent]);

  const handleTestCapability = (capability: StudioBridgeCapability) => {
    const res = handleStudioExtensionBridgeMessage(
      {
        channel: STUDIO_EXTENSION_BRIDGE_CHANNEL,
        requestId: `probe-${Date.now()}`,
        capability,
        payload: {},
      },
      studioUi.capabilities,
      handlers,
    );
    if (!res) return;
    const summary = res.ok ? `${capability} → ${JSON.stringify(res.data)}` : res.error;
    setLastBridgeLog(summary);
    onBridgeEvent?.(summary);
  };

  return (
    <PanelCard
      className="flex flex-col gap-2"
      data-studio-extension-host={studioUi.panelId}
      data-studio-extension-slot={studioUi.slot}
      aria-label={`Studio Extension Host: ${studioUi.title}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5">
          <span className="text-xs font-semibold text-foreground">{studioUi.title}</span>
          <Badge variant="secondary" className="font-mono text-[9.5px]">
            Studio App
          </Badge>
          <Badge variant="outline" className="font-mono text-[9.5px]">
            {SLOT_LABELS[studioUi.slot]}
          </Badge>
        </div>
        <span className="font-mono text-[10px] text-muted-foreground">
          {pluginId} · #{studioUi.panelId}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-1" data-studio-extension-caps="true">
        {studioUi.capabilities.map(cap => (
          <Button
            key={cap}
            type="button"
            size="xs"
            variant="outline"
            data-studio-ext-cap={cap}
            onClick={() => handleTestCapability(cap)}
          >
            {cap}
          </Button>
        ))}
      </div>

      {safeIframeUrl ? (
        <iframe
          ref={iframeRef}
          title={studioUi.title}
          src={safeIframeUrl}
          sandbox="allow-scripts"
          referrerPolicy="no-referrer"
          data-studio-extension-iframe="true"
          className="h-56 w-full rounded border border-border/70 bg-background"
        />
      ) : (
        <div className="rounded border border-border/60 bg-muted/20 px-2.5 py-2 text-[11px] text-muted-foreground">
          Sandboxed capability bridge active (`sandbox=&quot;allow-scripts&quot;`, zero `allow-same-origin`). Click a declared capability chip above to inspect live host responses.
        </div>
      )}

      {lastBridgeLog && (
        <div
          className="rounded border border-border/60 bg-background/70 px-2 py-1 font-mono text-[10px] text-foreground break-all"
          data-studio-extension-bridge-log="true"
        >
          {lastBridgeLog}
        </div>
      )}
    </PanelCard>
  );
}
