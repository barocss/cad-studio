import { useMemo, useState } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { Badge } from './labInspectorUi';
import { Button } from '@barocss/studio-ui/button';
import { InspectorSection, MetricCard, MetricGrid } from './labInspectorUi';
import { NativeSelect } from './labInspectorUi';
import { Textarea } from '@barocss/studio-ui/textarea';
import {
  KICAD_BOARD_PRESETS,
  buildKicadBoardStudioDoc,
  evaluateKicadPcbSource,
  getKicadBoardPreset,
  type KicadBoardPresetId,
} from './kicadPcbPanelModel';
import { translateLabText, useLabLocale } from './labI18n';

export interface KicadPcbSectionProps {
  readonly doc?: StudioDoc;
  readonly onCommit: (next: StudioDoc, reset?: boolean) => boolean;
}

export function KicadPcbSection({ doc, onCommit }: KicadPcbSectionProps) {
  const locale = useLabLocale();
  const lt = (text: string) => translateLabText(text, locale);
  const initPreset = KICAD_BOARD_PRESETS[0];
  const [presetId, setPresetId] = useState<KicadBoardPresetId>(initPreset.id);
  const [sourceText, setSourceText] = useState<string>(initPreset.source);
  const [loadedSourceText, setLoadedSourceText] = useState<string | null>(null);
  const [showEditor, setShowEditor] = useState<boolean>(false);
  const [heightOverrides, setHeightOverrides] = useState<Record<string, number>>({});
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmReplaceOpen, setConfirmReplaceOpen] = useState<boolean>(false);

  const evalRes = useMemo(() => evaluateKicadPcbSource(sourceText), [sourceText]);
  const hasUnloadedSourceEdits = Boolean(loadedSourceText !== null && loadedSourceText !== sourceText && doc?.pcb);
  const hasExistingNonPcbContent = Boolean(
    doc && !doc.pcb && ((doc.nodes?.length ?? 0) > 0 || (doc.instances?.length ?? 0) > 0),
  );

  const selectPreset = (nextId: KicadBoardPresetId) => {
    const p = getKicadBoardPreset(nextId);
    setPresetId(p.id);
    setSourceText(p.source);
    setHeightOverrides({});
    setStatusMsg(null);
    setErrorMsg(null);
    setConfirmReplaceOpen(false);
  };

  const commitBuiltPcb = (resetAsLabsDemo: boolean) => {
    setStatusMsg(null);
    setErrorMsg(null);
    setConfirmReplaceOpen(false);
    try {
      const built = buildKicadBoardStudioDoc(evalRes, { componentHeightOverrides: heightOverrides });
      onCommit(built.doc, resetAsLabsDemo);
      setLoadedSourceText(sourceText);
      const koSuffix = built.keepoutCount > 0 ? ` · ${built.keepoutCount} keep-out` : '';
      setStatusMsg(
        `Loaded 3D PCB "${built.boardName}" (${built.faceCount} faces · ${built.componentCount} cmp${koSuffix} · ${(built.volumeMM3 / 1000).toFixed(2)} cm³).`,
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const handleLoad3d = () => {
    if (hasExistingNonPcbContent) {
      setConfirmReplaceOpen(true);
      return;
    }
    commitBuiltPcb(false);
  };

  const handleHeightOverrideChange = (refdes: string, v: number) => {
    const clamped = Math.max(0.2, Math.min(200, Math.round(v * 100) / 100));
    setHeightOverrides((prev) => ({ ...prev, [refdes]: clamped }));
    // Sync live 3D PCB component height immediately when the board is already loaded (#1718).
    if (doc?.pcb) {
      const comp = doc.pcb.components.find((c) => c.refdes === refdes || c.id === refdes);
      if (comp) {
        const nextInstances = (doc.instances ?? []).map((inst) => {
          if (inst.id !== comp.instanceId) return inst;
          const nextNodes = inst.doc.nodes.map((n) =>
            n.kind === 'extrude' ? { ...n, height: clamped } : n,
          );
          return { ...inst, doc: { ...inst.doc, nodes: nextNodes } };
        });
        const nextPcb = {
          ...doc.pcb,
          components: doc.pcb.components.map((c) =>
            c.id === comp.id ? { ...c, heightMM: clamped } : c,
          ),
        };
        onCommit({ ...doc, instances: nextInstances, pcb: nextPcb }, false);
      }
    }
  };

  return (
    <div className="flex flex-col gap-2.5" data-kicad-pcb-panel="true">
      <InspectorSection
        title={lt('KiCad .kicad_pcb Importer & 3D Board')}
        meta={
          <Badge
            variant={evalRes.valid && evalRes.boardBrepValid ? 'secondary' : 'destructive'}
            className="font-mono text-[10px]"
          >
            {evalRes.valid ? `${evalRes.copperLayers}L · REV ${evalRes.revision}` : lt('PARSE ERR')}
          </Badge>
        }
      >
        <label className="flex flex-col gap-0.5 text-[10.5px] text-muted-foreground">
          <span>{lt('KiCad Board Preset')}</span>
          <NativeSelect
            value={presetId}
            onChange={(e) => selectPreset(e.target.value as KicadBoardPresetId)}
            className="h-7 text-[11px]"
            data-cad-field="kicad-board-preset"
          >
            {KICAD_BOARD_PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </NativeSelect>
        </label>

        <div className="rounded-md border border-[var(--line-soft)] bg-[var(--panel-2)] p-2">
          <div className="mb-1 flex items-center justify-between text-[10px] text-[var(--muted)]">
            <span>{lt('2D PCB · Copper · Drills')}</span>
            <span className="whitespace-nowrap font-mono text-[var(--ink)]">
              {evalRes.widthMM.toFixed(0)}×{evalRes.heightMM.toFixed(0)}×{evalRes.thicknessMM.toFixed(1)} mm
            </span>
          </div>
          <svg
            viewBox={`0 0 ${evalRes.diagram.width} ${evalRes.diagram.height}`}
            className="h-[108px] w-full"
            role="img"
            aria-label="KiCad PCB copper traces, components, and drill holes layout"
          >
            <rect
              x={evalRes.diagram.boardRect.x}
              y={evalRes.diagram.boardRect.y}
              width={evalRes.diagram.boardRect.w}
              height={evalRes.diagram.boardRect.h}
              rx={3}
              fill="var(--muted)"
              fillOpacity={0.16}
              stroke="var(--ink)"
              strokeOpacity={0.65}
              strokeWidth={1.1}
            />
            {evalRes.diagram.components.map((c, i) => (
              <rect
                key={`c-${i}`}
                x={c.x}
                y={c.y}
                width={c.w}
                height={c.h}
                fill="var(--muted)"
                fillOpacity={0.28}
                stroke="var(--muted)"
                strokeWidth={0.8}
              />
            ))}
            {evalRes.diagram.tracks.map((t, i) => (
              <line
                key={`t-${i}`}
                x1={t.x1}
                y1={t.y1}
                x2={t.x2}
                y2={t.y2}
                stroke="var(--accent)"
                strokeWidth={1.6}
                strokeLinecap="round"
              />
            ))}
            {evalRes.diagram.vias.map((v, i) => (
              <circle
                key={`v-${i}`}
                cx={v.cx}
                cy={v.cy}
                r={v.r}
                fill="var(--accent)"
              />
            ))}
            {evalRes.diagram.cutouts.map((cut, i) =>
              cut.kind === 'polygon' && cut.points ? (
                <polygon
                  key={`cut-${i}`}
                  points={cut.points}
                  fill="var(--panel-2)"
                  stroke="var(--ink)"
                  strokeWidth={1}
                  data-kicad-cutout="polygon"
                />
              ) : (
                <rect
                  key={`cut-${i}`}
                  x={cut.x}
                  y={cut.y}
                  width={cut.w}
                  height={cut.h}
                  fill="var(--panel-2)"
                  stroke="var(--ink)"
                  strokeWidth={1}
                  data-kicad-cutout="rect"
                />
              ),
            )}
            {evalRes.diagram.keepouts.map((ko, i) => (
              <polygon
                key={`ko-${i}`}
                points={ko.points}
                fill="rgba(239, 68, 68, 0.16)"
                stroke="#ef4444"
                strokeWidth={1}
                strokeDasharray="3 2"
                data-kicad-keepout="polygon"
              />
            ))}
            {evalRes.diagram.holes.map((h, i) => (
              <circle
                key={`h-${i}`}
                cx={h.cx}
                cy={h.cy}
                r={h.r}
                fill="var(--panel-2)"
                stroke="var(--ink)"
                strokeWidth={1}
              />
            ))}
          </svg>
        </div>

        <MetricGrid>
          <MetricCard
            label={lt('Board Size (mm)')}
            value={`${evalRes.widthMM.toFixed(0)}×${evalRes.heightMM.toFixed(0)}×${evalRes.thicknessMM.toFixed(1)}`}
          />
          <MetricCard
            label={lt('Traces / Vias')}
            value={`${evalRes.trackCount} trk · ${evalRes.viaCount} via`}
          />
          <MetricCard
            label={lt('Drills / Parts')}
            value={
              evalRes.keepoutCount > 0
                ? `${evalRes.holeCount}d · ${evalRes.componentCount} cmp · ${evalRes.keepoutCount} ko`
                : `${evalRes.holeCount}d · ${evalRes.componentCount} cmp`
            }
          />
          <MetricCard
            label={lt('GLB Payload')}
            value={`${(evalRes.glbBytes / 1024).toFixed(1)} KB`}
          />
        </MetricGrid>

        {evalRes.imported && evalRes.imported.components.length > 0 && (
          <div className="rounded-md border border-[var(--line-soft)] bg-[var(--panel-2)] p-2">
            <div className="mb-1 text-[10px] font-medium text-[var(--muted)]">
              {lt('3D Components & Height Override (mm)')}
            </div>
            <div className="flex flex-col gap-1">
              {evalRes.imported.components.slice(0, 8).map((c) => {
                const currentH = heightOverrides[c.refdes] ?? c.heightMM;
                return (
                  <label
                    key={c.id}
                    className="flex items-center justify-between gap-2 text-[10.5px] text-foreground"
                  >
                    <span className="truncate font-mono">
                      {c.refdes} {c.value || c.footprint}
                    </span>
                    <input
                      type="number"
                      min="0.2"
                      max="100"
                      step="0.2"
                      aria-label={`${c.refdes} height (mm)`}
                      value={currentH}
                      onChange={(e) => {
                        const v = Number(e.target.value);
                        if (Number.isFinite(v) && v > 0.1) {
                          handleHeightOverrideChange(c.refdes, v);
                        }
                      }}
                      className="h-5 w-16 rounded border border-border bg-background px-1 text-right font-mono text-[10.5px]"
                    />
                  </label>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-1.5">
          <Button
            type="button"
            size="xs"
            variant="default"
            disabled={!evalRes.valid}
            onClick={handleLoad3d}
            data-cad-action="load-3d-kicad-pcb"
          >
            {lt('Load 3D PCB Solid in Viewport')}
          </Button>
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => setShowEditor((v) => !v)}
          >
            {showEditor ? lt('Hide S-Expr') : lt('Edit .kicad_pcb')}
          </Button>
        </div>

        {showEditor && (
          <Textarea
            variant="code"
            aria-label="KiCad PCB S-expression source"
            value={sourceText}
            onChange={(e) => setSourceText(e.target.value)}
            rows={5}
            className="text-[10px]"
          />
        )}

        {evalRes.error && (
          <div
            role="alert"
            className="rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-[11px] text-destructive"
          >
            {evalRes.error}
          </div>
        )}
        {errorMsg && (
          <div
            role="alert"
            className="rounded-md border border-destructive/40 bg-destructive/10 px-2 py-1.5 text-[11px] text-destructive"
          >
            {errorMsg}
          </div>
        )}
        {confirmReplaceOpen && (
          <div
            role="alertdialog"
            aria-label={lt('Current document already has geometry. Loading this PCB will replace it.')}
            data-kicad-overwrite-confirm="true"
            className="flex flex-col gap-1.5 rounded-md border border-amber-500/50 bg-amber-500/10 px-2.5 py-2 text-[11px] text-foreground"
          >
            <span>{lt('Current document already has geometry. Loading this PCB will replace it.')}</span>
            <div className="flex flex-wrap gap-1.5">
              <Button
                type="button"
                size="xs"
                variant="default"
                data-cad-action="kicad-load-labs-demo"
                onClick={() => commitBuiltPcb(true)}
              >
                {lt('Open in Labs Demo (keep current doc)')}
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                data-cad-action="kicad-load-replace-doc"
                onClick={() => commitBuiltPcb(false)}
              >
                {lt('Replace current document')}
              </Button>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => setConfirmReplaceOpen(false)}
              >
                {lt('Cancel')}
              </Button>
            </div>
          </div>
        )}
        {hasUnloadedSourceEdits && (
          <div
            role="status"
            data-kicad-dirty-warning="true"
            className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1.5 text-[11px] text-amber-700 dark:text-amber-300"
          >
            {lt('Unapplied .kicad_pcb changes — click Load 3D PCB Solid to sync.')}
          </div>
        )}
        {statusMsg && (
          <div className="rounded-md border border-border/60 bg-[var(--studio-field)] px-2 py-1.5 text-[11px] text-foreground">
            {statusMsg}
          </div>
        )}
      </InspectorSection>
    </div>
  );
}
