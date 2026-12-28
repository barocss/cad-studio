import { WORKSPACE_PALETTE_COMMAND_EVENT, type WorkspacePaletteTarget } from '../app/workspacePaletteCommands';
import { ROBOT_SAMPLES, robotSampleFile } from '../app/samples';
import { useEffect, useRef, useState, type ComponentProps, type MouseEvent, type PointerEvent, type ReactNode, type Ref } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ToolIconButton } from '@/components/ui/tool-button';
import { type LegacyWorkspaceMode, type StudioWorkspace } from '../app/workspaceIa';
import { useExclusivePopover } from '../app/popoverBus';
import { getShortcutLabel } from '../app/commands/keymap';
import { useActiveKeymap } from '../app/commands/useKeymapPreferences';
import { useSetStudioLocale, useStudioLocale, useStudioT } from '../i18n/StudioLocaleContext';
import { shouldConfirmSketchExit } from '../sketch/sketchInputGuards';
import type { StudioI18nKey } from '../i18n/studioI18n';
import { Icon, ShortcutKeys } from './atoms';
import type { RibbonSketchDofSummary } from '../sketch/sketchRibbonDof';
import type { SketchHealthJumpItem, SketchHealthSummary } from '../sketch/constraintContextBar';
import {
  formatExplainableDiagnosticSummary,
  type SketchDiagnosticIssue,
  type SketchDiagnosticRepairAction,
  type SketchDiagnosticsReport,
} from '../sketch/sketchDiagnostics';
import { DesignHealthPill, type DesignHealthPillProps } from './DesignHealthPill';
import { ExportMenu, type ExportMenuExchange } from './ExportMenu';
import { McpLiveBadge, type McpLiveBadgeProps } from './McpLiveBadge';
import { TemplatePicker } from './TemplatePicker';
import { ToolsTray } from './ToolsTray';

type ButtonClick = (event: MouseEvent<HTMLButtonElement>) => void;
type PanelToggle = { open: boolean; toggle(): void };
type TemplateActions = Pick<ComponentProps<typeof TemplatePicker>, 'doc' | 'onTemplate' | 'onNotice'>;

export interface StudioTopBarProps {
  file: {
    name: string;
    dirty: boolean;
    rename(name: string): void;
    newPart: ButtonClick;
    open(file: File, focus?: HTMLElement | null): Promise<boolean | void>;
    save(): void;
    saveHint?: string;
    insertPart(file: File): Promise<void>;
  };
  workspace: {
    /** Active 5-workspace mode (#934). Falls back to rendering/drawing flags for legacy callers. */
    active?: StudioWorkspace;
    sketchPlane?: string;
    sketchDof?: RibbonSketchDofSummary | null;
    sketchHealth?: SketchHealthSummary | null;
    sketchDiagnostics?: SketchDiagnosticsReport | null;
    onFocusSketchHealthTarget?(item: SketchHealthJumpItem): void;
    onFocusSketchDiagnostic?(issue: SketchDiagnosticIssue): void;
    onApplySketchDiagnosticRepair?(repair: SketchDiagnosticRepairAction): void;
    requireFullyDefined?: boolean;
    onToggleRequireFullyDefined?(enabled: boolean): void;
    sketchElementCount?: number;
    treePeekOpen?: boolean;
    onToggleTreePeek?(): void;
    rendering: boolean;
    drawing: boolean;
    sketchButton: Ref<HTMLButtonElement>;
    requestMode(mode: LegacyWorkspaceMode, event: MouseEvent<HTMLButtonElement>): void;
    requestSketch: ButtonClick;
    lookAtSketch?(): void;
    sketchWorkPlane?: 'xy' | 'xz' | 'yz' | '3d';
    onChangeSketchWorkPlane?(preset: 'xy' | 'xz' | 'yz'): void;
    finishSketch(): void;
    finishAndExtrude?(): void;
    extrudePreviewOpen?: boolean;
    onToggleExtrudePreview?(): void;
    closedProfileReady?: boolean;
    selectedEdgeCount?: number;
    extrudeSelectedEdges?(kind: 'surface-extrude' | 'thin-extrude'): void;
    cancelSketch?(): void;
    finishBlocked: boolean;
    focus: {
      remember(event: PointerEvent<HTMLButtonElement>): void;
      take(event: MouseEvent<HTMLButtonElement>): HTMLElement | null;
      dialog: ReactNode;
    };
  };
  history: {
    undo: { text: string; disabled: boolean };
    redo: { text: string; disabled: boolean };
    replay(forward: boolean, event: MouseEvent<HTMLButtonElement>): void;
  };
  panels: {
    chat: PanelToggle;
    inspector?: PanelToggle;
    library: PanelToggle;
    plugins?: PanelToggle;
    parameters: PanelToggle;
    versions: PanelToggle;
    quickFit?: { active: boolean; enter(): void };
    buildMode?: { active: boolean; toggle(): void };
    route?: { open: boolean; disabled: boolean; show(): void };
  };
  template: TemplateActions;
  exchange: ExportMenuExchange;
  health?: DesignHealthPillProps;
  mcpLive?: McpLiveBadgeProps;
}

export function StudioTopBar({ file, workspace, history, panels, template, exchange, health, mcpLive }: StudioTopBarProps) {
  const t = useStudioT();
  const locale = useStudioLocale();
  const setLocale = useSetStudioLocale();
  const partInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const fileOpenFocus = useRef<HTMLElement | null>(null);
  useEffect(() => {
    const onOpenPicker = () => {
      fileOpenFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      fileInput.current?.click();
    };
    window.addEventListener('barocss:open-file-picker', onOpenPicker);
    return () => window.removeEventListener('barocss:open-file-picker', onOpenPicker);
  }, []);
  useEffect(() => {
    const onWorkspaceCmd = (event: Event) => {
      const detail = (event as CustomEvent<WorkspacePaletteTarget>).detail;
      if (!detail) return;
      if (detail.subAction === 'open-parameters') {
        if (!panels.parameters.open) panels.parameters.toggle();
        return;
      }
      if (detail.subAction === 'open-design-table') {
        if (!panels.parameters.open) panels.parameters.toggle();
        window.dispatchEvent(new CustomEvent('barocss:open-design-table'));
        return;
      }
      if (detail.subAction === 'open-bom-tab') {
        window.dispatchEvent(new CustomEvent('barocss:open-bom-tab'));
        return;
      }
      if (detail.subAction === 'file-import') {
        fileOpenFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        fileInput.current?.click();
        return;
      }
      if (detail.subAction === 'file-new-document') {
        file.newPart({ currentTarget: null } as unknown as MouseEvent<HTMLButtonElement>);
        return;
      }
      if (detail.subAction === 'file-project-versions') {
        if (!panels.versions.open) panels.versions.toggle();
        return;
      }
      if (detail.subAction === 'export-step') {
        void exchange.step();
        return;
      }
      if (detail.subAction === 'export-stl') {
        exchange.stl();
        return;
      }
      if (detail.subAction === 'export-3mf') {
        void exchange.threeMf();
        return;
      }
      if (detail.subAction === 'export-dxf') {
        void exchange.dxf?.();
        return;
      }
      if (detail.subAction === 'export-obj') {
        void exchange.obj?.();
        return;
      }
      if (detail.subAction === 'export-glb') {
        void exchange.glb?.();
        return;
      }
      if (detail.subAction === 'export-send-to-slicer') {
        if (exchange.sendToSlicer && !exchange.sendToSlicer.disabled) {
          void exchange.sendToSlicer.run();
        }
        return;
      }
      if (detail.subAction === 'export-pack-and-go') {
        if (exchange.packAndGo && !exchange.packAndGo.disabled) {
          void exchange.packAndGo.run();
        }
        return;
      }
      if (detail.subAction === 'export-release-bundle') {
        if (exchange.releaseBundle && !exchange.releaseBundle.disabled) {
          void exchange.releaseBundle.run();
        }
        return;
      }
      const activateWorkspace = (targetWs: StudioWorkspace) => {
        const railBtn = document.querySelector<HTMLButtonElement>(`[data-rail-mode="${targetWs}"]`);
        if (railBtn) {
          railBtn.click();
          return;
        }
        workspace.requestMode(targetWs, { currentTarget: null } as unknown as MouseEvent<HTMLButtonElement>);
      };
      if (detail.subAction === 'robot-open-samples') {
        setTemplatesOpen(true);
        return;
      }
      if (detail.subAction === 'labs-robotics' || detail.subAction === 'labs-ecad-harness') {
        // Handled in App.tsx: opens the right Verification Labs Drawer and focuses the target lab (#1525).
        return;
      }
      if (detail.subAction === 'ecad-auto-enclosure' || detail.subAction === 'ecad-fit-check') {
        return;
      }
      if (
        detail.subAction === 'assembly-bom'
        || detail.subAction === 'assembly-motion'
        || detail.subAction === 'robot-tcp-ik'
        || detail.subAction === 'robot-export-urdf'
        || detail.subAction === 'robot-workspace'
        || detail.subAction === 'robot-sensor-frames'
        || detail.subAction === 'robot-actuator-inertia'
      ) {
        if ((workspace.active ?? 'Design') !== detail.workspace) {
          activateWorkspace(detail.workspace);
        }
        return;
      }
      activateWorkspace(detail.workspace);
    };
    window.addEventListener(WORKSPACE_PALETTE_COMMAND_EVENT, onWorkspaceCmd);
    return () => window.removeEventListener(WORKSPACE_PALETTE_COMMAND_EVENT, onWorkspaceCmd);
  }, [workspace, panels.parameters, panels.versions, file, exchange]);
  // The template picker and export menu can remount when ToolsTray moves them into or out of the overflow menu.
  const [projectsMenuOpen, setProjectsMenuOpen] = useState(false);
  const [templatesOpen, setTemplatesOpen] = useState(false);
  const [templateName, setTemplateName] = useState('');
  const [exportOpen, setExportOpen] = useState(false);
  const [dofPopoverOpen, setDofPopoverOpen] = useState(false);
  useExclusivePopover('sketch-dof', dofPopoverOpen, () => setDofPopoverOpen(false));
  const { sketchPlane, rendering, drawing, focus } = workspace;
  const activeKeymap = useActiveKeymap();
  const lookAtKeyLabel = getShortcutLabel('sketch.lookAt', activeKeymap) || 'N';
  const activeWorkspace: StudioWorkspace = workspace.active ?? (rendering ? 'Render' : drawing ? 'Draw' : 'Design');
  const sketching = sketchPlane !== undefined;
  const [exitConfirmOpen, setExitConfirmOpen] = useState(false);
  useEffect(() => {
    if (!sketching && exitConfirmOpen) setExitConfirmOpen(false);
  }, [sketching, exitConfirmOpen]);
  const [titleEditing, setTitleEditing] = useState(false);
  const [titleDraft, setTitleDraft] = useState(file.name);
  const titleInitialRef = useRef(file.name);
  const titleEscapedRef = useRef(false);
  const titleComposingRef = useRef(false);
  const titleSelectOnMouseUpRef = useRef(false);
  useEffect(() => {
    if (!titleEditing) {
      setTitleDraft(file.name);
      titleInitialRef.current = file.name;
    }
  }, [file.name, titleEditing]);
  const rawTitle = file.name.trim();
  const partMatch = /^Part Studio\s+(\d+)$/.exec(rawTitle);
  const asmMatch = /^Assembly\s+(\d+)$/.exec(rawTitle);
  const dwgMatch = /^Drawing\s+(\d+)$/.exec(rawTitle);
  const localizedFileName = partMatch
    ? t('tabs.default.partStudio', { n: partMatch[1]! })
    : asmMatch
      ? t('tabs.default.assembly', { n: asmMatch[1]! })
      : dwgMatch
        ? t('tabs.default.drawing', { n: dwgMatch[1]! })
        : rawTitle === 'Variables & BOM'
          ? t('tabs.default.variablesBom')
          : !rawTitle || rawTitle === 'Untitled'
            ? t('file.untitled')
            : file.name;
  const displayedFileName = titleEditing ? titleDraft : localizedFileName;
  const hideModelTools = sketching || activeWorkspace === 'Render' || activeWorkspace === 'Draw';
  const { chat, inspector, library, plugins, parameters, versions, quickFit, buildMode, route } = panels;

  return <header className={sketching ? 'topbar is-sketching' : 'topbar'}>
    <button
      type="button"
      className="brand cursor-pointer border-0 bg-transparent p-0 text-inherit"
      aria-label={t('topbar.projectsMenuAria')}
      data-topbar-brand-btn="true"
      onClick={() => setProjectsMenuOpen(open => !open)}
    >
      <Icon name="deployed_code" className="text-primary" />barocss
    </button>
    <span className="topbar-crumb-prefix">
      <span className="topbar-brand-sep" aria-hidden="true" />
      <DropdownMenu open={projectsMenuOpen} onOpenChange={setProjectsMenuOpen}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="inline-flex h-6 cursor-pointer items-center gap-0.5 rounded px-1.5 text-[12px] text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground"
            aria-label={t('topbar.projectsMenuAria')}
            aria-haspopup="menu"
            aria-expanded={projectsMenuOpen}
            data-topbar-projects-menu="true"
          >
            <span>{t('topbar.projectsCrumb')}</span>
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" sideOffset={6} className="w-64">
          <DropdownMenuItem
            data-projects-menu-item="new-document"
            onSelect={() => file.newPart({ currentTarget: null } as unknown as MouseEvent<HTMLButtonElement>)}
          >
            <Icon name="add_box" small />
            <span className="flex-1">{t('topbar.newDocument')}</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            data-projects-menu-item="import-file"
            onSelect={() => {
              fileOpenFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
              fileInput.current?.click();
            }}
          >
            <Icon name="folder_open" small />
            <span className="flex-1">{t('topbar.importFile')}</span>
            <ShortcutKeys keys="⌘O" />
          </DropdownMenuItem>
          <DropdownMenuItem
            data-projects-menu-item="insert-part"
            onSelect={() => partInput.current?.click()}
          >
            <Icon name="add_to_photos" small />
            <span className="flex-1">{t('topbar.insertPart')}</span>
          </DropdownMenuItem>
          <DropdownMenuItem
            data-projects-menu-item="save-file"
            onSelect={() => file.save()}
          >
            <Icon name="save" small />
            <span className="flex-1">{t('file.save')}</span>
            <ShortcutKeys keys="⌘S" />
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <div className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
            {t('robot.samples.menuTitle')}
          </div>
          {ROBOT_SAMPLES.map(sample => {
            const titleKey = `robot.sample.${sample.id}.title` as Parameters<typeof t>[0];
            const aboutKey = `robot.sample.${sample.id}.about` as Parameters<typeof t>[0];
            const label = t(titleKey) || sample.title;
            const about = t(aboutKey) || sample.about;
            return (
              <DropdownMenuItem
                key={sample.id}
                data-projects-menu-robot-sample={sample.id}
                onSelect={() => {
                  void robotSampleFile(sample).then(f => file.open(f, null));
                }}
              >
                <Icon name="precision_manufacturing" small />
                <span className="flex-1 truncate" title={about}>{label}</span>
              </DropdownMenuItem>
            );
          })}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            data-projects-menu-item="documents-versions"
            onSelect={() => versions.toggle()}
          >
            <Icon name="history" small />
            <span className="flex-1">{t('topbar.documentsAndVersions')}</span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      <span className="topbar-crumb-arrow" aria-hidden="true">›</span>
    </span>
    <div className="doc-tab" data-dirty={file.dirty ? 'true' : 'false'}>
      <label className="doc-tab-label"><span className="sr">{t('topbar.fileNameSr')}</span>
        <input
          data-topbar-title-input="true"
          value={displayedFileName}
          onFocus={event => {
            titleInitialRef.current = file.name;
            titleEscapedRef.current = false;
            setTitleEditing(true);
            setTitleDraft(localizedFileName);
            titleSelectOnMouseUpRef.current = true;
            event.currentTarget.select();
          }}
          onMouseUp={event => {
            if (titleSelectOnMouseUpRef.current) {
              titleSelectOnMouseUpRef.current = false;
              event.preventDefault();
            }
          }}
          onCompositionStart={() => {
            titleComposingRef.current = true;
          }}
          onCompositionEnd={event => {
            titleComposingRef.current = false;
            const next = event.currentTarget.value;
            setTitleDraft(next);
            if (next.trim().length > 0) {
              file.rename(next);
            }
          }}
          onChange={event => {
            const next = event.target.value;
            setTitleDraft(next);
            if (!titleComposingRef.current && next.trim().length > 0) {
              file.rename(next);
            }
          }}
          onBlur={() => {
            titleComposingRef.current = false;
            titleSelectOnMouseUpRef.current = false;
            if (titleEscapedRef.current) {
              titleEscapedRef.current = false;
              setTitleEditing(false);
              setTitleDraft(titleInitialRef.current);
              return;
            }
            const trimmed = titleDraft.trim();
            if (trimmed && trimmed !== file.name) {
              file.rename(trimmed);
            }
            setTitleEditing(false);
            setTitleDraft(trimmed || titleInitialRef.current || file.name);
          }}
          onKeyDown={event => {
            if (event.nativeEvent.isComposing || event.keyCode === 229) return;
            if (event.key === 'Enter') {
              event.preventDefault();
              event.currentTarget.blur();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              titleEscapedRef.current = true;
              const original = titleInitialRef.current;
              setTitleDraft(original);
              setTitleEditing(false);
              if (original !== file.name) {
                file.rename(original);
              }
              event.currentTarget.blur();
            }
          }}
          size={Math.max(8, displayedFileName.length)}
        />
      </label>
      {file.dirty && (
        <span
          className="dot"
          role="status"
          aria-label={t('tb.aria.unsaved')}
          title={t('topbar.unsavedChanges')}
          data-dirty-indicator="true"
        />
      )}
    </div>
    <div id="studio-topbar-doctabs-slot" className="topbar-doctabs-slot" />
    {!sketching && health && <DesignHealthPill {...health} />}
    {!sketching && mcpLive?.active && <McpLiveBadge {...mcpLive} />}
    <div className="grow" />
    {sketching && (
      <div className="sketch-focus-pill" role="status" aria-label={`Sketching on ${sketchPlane}`} data-sketch-focus data-sketch-focus-topbar="true">
        {workspace.onToggleTreePeek && (
          <Button
            variant={workspace.treePeekOpen ? 'secondary' : 'ghost'}
            size="sm"
            className="sketch-tree-peek-btn w-auto shrink-0"
            data-sketch-tree-peek="true"
            aria-label={workspace.treePeekOpen ? t('topbar.hideModelTree') : t('topbar.peekModelTree')}
            aria-pressed={Boolean(workspace.treePeekOpen)}
            title={t('topbar.toggleTreeNavTip')}
            onClick={workspace.onToggleTreePeek}
          >
            <span aria-hidden="true" className="text-[13px] leading-none">≡</span>
            {(workspace.sketchElementCount ?? 0) > 0 && (
              <span
                className="ml-1 rounded bg-sky-500/20 px-1.5 py-0.5 font-mono text-[12px] font-medium leading-none text-sky-300"
                data-sketch-elements-badge="true"
              >
                {t('sketch.layers.badge', { count: workspace.sketchElementCount ?? 0 })}
              </span>
            )}
          </Button>
        )}
        <Icon name="draw" small />
        <span>← {t('cmd.sketch')} ({sketchPlane})</span>
        {(workspace.sketchHealth || workspace.sketchDof) && (() => {
          const health = workspace.sketchHealth;
          const diag = workspace.sketchDiagnostics;
          const diagCount = diag?.totalIssueCount ?? 0;
          const tone = health?.tone ?? workspace.sketchDof?.tone ?? 'idle';
          const dof = health?.dof ?? workspace.sketchDof?.dof ?? 0;
          const entityCount = health?.entityCount ?? workspace.sketchDof?.entityCount ?? 0;
          const openEnds = health?.openEndCount ?? diag?.openEndCount ?? 0;
          const rawRegions = health?.regionCount ?? diag?.regionCount ?? 0;
          const canExtrude = health?.canExtrude ?? Boolean(workspace.closedProfileReady);
          const regions = canExtrude && rawRegions === 0 ? 1 : rawRegions;
          const toneIcon =
            tone === 'over-constrained' || (diag && diag.selfIntersections.length > 0)
              ? '⚠'
              : tone === 'fully-defined' && diagCount === 0
                ? '✓'
                : '○';
          const localizedDofLabel =
            tone === 'over-constrained'
              ? t('sketch.dof.overConstrained')
              : tone === 'fully-defined'
                ? t('sketch.dof.fullyDefined')
                : tone === 'idle'
                  ? t('sketch.dof.ready')
                  : t('sketch.dof.underDefined', { count: dof });
          const chipMetrics = tone === 'idle' && diagCount === 0
            ? localizedDofLabel
            : `${t('sketch.dof.chipSummary', { dof, open: openEnds, regions })} · ${
                canExtrude ? t('sketch.dof.extrudeReady') : t('sketch.dof.extrudeNotReady')
              }`;
          const explainableSummary = diag
            ? formatExplainableDiagnosticSummary(diag, (k, vars) => t(k as StudioI18nKey, vars))
            : null;
          return (
          <div className="relative inline-flex items-center">
            <Button
              type="button"
              variant="ghost"
              size="xs"
              className={`sketch-dof-pill sketch-dof-${tone}`}
              data-sketch-dof-pill="true"
              data-sketch-dof-chip="true"
              data-sketch-dof-tone={tone}
              data-sketch-dof-count={dof}
              data-sketch-open-ends={openEnds}
              data-sketch-region-count={regions}
              data-sketch-diag-count={diagCount}
              data-sketch-extrude-ready={canExtrude ? 'true' : 'false'}
              aria-expanded={dofPopoverOpen}
              title={explainableSummary && diagCount > 0 ? `${localizedDofLabel} — ${explainableSummary}` : `${localizedDofLabel} — ${chipMetrics}`}
              onClick={() => setDofPopoverOpen(o => !o)}
            >
              <span className="sketch-dof-dot" aria-hidden="true" />
              <span className="mr-0.5 text-[11px] font-semibold" aria-hidden="true">{toneIcon}</span>
              <span>{chipMetrics}</span>
              {diagCount > 0 && (
                <span
                  className="ml-1 rounded-full bg-amber-500/20 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-amber-800 dark:text-amber-300"
                  data-sketch-diag-badge="true"
                  aria-label={t('sketch.dof.diagCountAria', { count: diagCount })}
                >
                  {`⚠ ${t('sketch.dof.diagBadge', { count: diagCount })}`}
                </span>
              )}
              <span className="ml-0.5 opacity-70" aria-hidden="true">▾</span>
            </Button>
            {dofPopoverOpen && typeof document !== 'undefined' && createPortal(
              <div
                className="sketch-dof-popover fixed top-[116px] left-1/2 z-[90] w-[390px] max-w-[calc(100vw-24px)] max-h-[calc(100vh-140px)] -translate-x-1/2 overflow-y-auto rounded-lg border border-primary/50 bg-[var(--studio-surface)]/98 p-3 text-xs shadow-2xl backdrop-blur-md"
                role="dialog"
                aria-label={t('sketch.dof.solverTitle')}
                data-sketch-dof-popover="true"
              >
                <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-border/60">
                  <span className="font-semibold text-[13px] text-foreground">{t('sketch.dof.solverTitle')}</span>
                  <Button type="button" variant="ghost" size="xs" aria-label={t('sketch.dof.closeSolverStatus')} onClick={() => setDofPopoverOpen(false)}>✕</Button>
                </div>
                <div className="mt-2 space-y-1 text-[12px] text-muted-foreground">
                  <div>{t('sketch.dof.statusLabel')} <strong className="text-foreground">{toneIcon} {localizedDofLabel}</strong></div>
                  <div className="font-mono text-[11.5px] text-foreground/90">{chipMetrics}</div>
                  {explainableSummary && (diagCount > 0 || entityCount > 0) && (
                    <div
                      data-sketch-diag-summary="true"
                      className={
                        diagCount > 0
                          ? 'mt-1.5 rounded-md border border-amber-400/50 bg-amber-500/15 px-2 py-1.5 text-[12px] font-medium text-amber-200 [:root[data-theme="light"]_&]:border-amber-500/50 [:root[data-theme="light"]_&]:text-amber-900'
                          : 'mt-1.5 rounded-md border border-emerald-400/50 bg-emerald-500/15 px-2 py-1 text-[12px] font-medium text-emerald-300 [:root[data-theme="light"]_&]:border-emerald-500/50 [:root[data-theme="light"]_&]:text-emerald-800'
                      }
                    >
                      {explainableSummary}
                    </div>
                  )}
                  <div>{t('sketch.dof.activeEntitiesLabel')} <strong className="text-foreground">{entityCount}</strong></div>
                </div>
                {diag && diag.issues.length > 0 && (
                  <div className="mt-2.5 border-t border-border/60 pt-2" data-sketch-diagnostics-list="true">
                    <div className="mb-1.5 text-[12px] font-semibold text-foreground">{t('sketch.diag.sectionTitle')}</div>
                    <div className="max-h-52 space-y-1.5 overflow-y-auto pr-0.5" role="list">
                      {diag.issues.slice(0, 12).map(issue => {
                        const markerGlyph =
                          issue.kind === 'self-intersection'
                            ? '×'
                            : issue.kind === 'duplicate-segment'
                              ? '≡'
                              : issue.kind === 'solver-conflict'
                                ? '⚠'
                                : '◌';
                        const markerColorClass =
                          issue.kind === 'self-intersection'
                            ? 'text-red-600 dark:text-red-400'
                            : issue.kind === 'duplicate-segment'
                              ? 'text-purple-600 dark:text-purple-400'
                              : issue.kind === 'solver-conflict'
                                ? 'text-red-600 dark:text-red-400'
                                : 'text-orange-600 dark:text-orange-400';
                        return (
                          <div
                            key={issue.id}
                            role="listitem"
                            data-sketch-diag-item={issue.id}
                            data-sketch-diag-kind={issue.kind}
                            className="flex items-center justify-between gap-1.5 rounded-md border border-border/70 bg-background/50 px-2 py-1.5"
                          >
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              data-sketch-diag-focus={issue.id}
                              className="h-auto min-h-7 min-w-0 flex-1 justify-start gap-1.5 px-1 py-0.5 text-left text-[12px]"
                              onClick={() => {
                                workspace.onFocusSketchDiagnostic?.(issue);
                              }}
                            >
                              <span className={`shrink-0 font-bold ${markerColorClass}`} aria-hidden="true">{markerGlyph}</span>
                              <span className="truncate font-medium text-foreground">
                                {t(issue.labelKey as StudioI18nKey, issue.labelVars)}
                              </span>
                              <span className="ml-auto shrink-0 font-mono text-[11px] text-muted-foreground">{issue.detailText}</span>
                            </Button>
                            {workspace.onApplySketchDiagnosticRepair
                              && ((issue.primaryRepair && issue.repairLabelKey) || (issue.secondaryRepair && issue.secondaryRepairLabelKey)) && (
                              <div className="flex shrink-0 items-center gap-1">
                                {issue.primaryRepair && issue.repairLabelKey && (
                                  <Button
                                    type="button"
                                    variant="secondary"
                                    size="xs"
                                    data-sketch-diag-repair={issue.id}
                                    className="h-7 border border-primary/60 px-2 text-[12px] font-medium text-[var(--studio-accent-text)]"
                                    onClick={() => workspace.onApplySketchDiagnosticRepair?.(issue.primaryRepair!)}
                                  >
                                    {t(issue.repairLabelKey as StudioI18nKey)}
                                  </Button>
                                )}
                                {issue.secondaryRepair && issue.secondaryRepairLabelKey && (
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="xs"
                                    data-sketch-diag-repair-secondary={issue.id}
                                    className="h-7 border border-border/80 px-2 text-[12px] text-foreground"
                                    onClick={() => workspace.onApplySketchDiagnosticRepair?.(issue.secondaryRepair!)}
                                  >
                                    {t(issue.secondaryRepairLabelKey as StudioI18nKey)}
                                  </Button>
                                )}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}
                {health && health.jumpItems.length > 0 && (
                  <div className="mt-2.5 border-t border-border/60 pt-2">
                    <div className="mb-1.5 text-[11.5px] text-muted-foreground">{t('sketch.dof.jumpHint')}</div>
                    <div className="max-h-36 space-y-1 overflow-y-auto pr-0.5" role="list">
                      {health.jumpItems.slice(0, 12).map(item => (
                        <Button
                          key={item.id}
                          type="button"
                          variant="ghost"
                          size="xs"
                          data-sketch-health-jump={item.id}
                          data-sketch-health-category={item.category}
                          className="h-7 w-full justify-between gap-2 px-2 text-left text-[12px]"
                          onClick={() => {
                            workspace.onFocusSketchHealthTarget?.(item);
                            setDofPopoverOpen(false);
                          }}
                        >
                          <span className="truncate font-medium">
                            {item.category === 'conflict' ? '⚠ ' : item.category === 'open-end' ? '◌ ' : item.category === 'region' ? '▣ ' : '○ '}
                            {item.label}
                          </span>
                          <span className="shrink-0 font-mono text-[11px] text-muted-foreground">{item.detail}</span>
                        </Button>
                      ))}
                    </div>
                  </div>
                )}
                {workspace.onToggleRequireFullyDefined && (
                  <label className="mt-2.5 flex cursor-pointer items-center gap-2 border-t border-border/60 pt-2 text-[12px] text-muted-foreground">
                    <Checkbox
                      data-require-fully-defined-toggle="true"
                      checked={Boolean(workspace.requireFullyDefined)}
                      onCheckedChange={checked => workspace.onToggleRequireFullyDefined?.(checked === true)}
                    />
                    <span>{t('sketch.dof.requireFullyDefinedLabel')}</span>
                  </label>
                )}
              </div>,
              document.body,
            )}
          </div>
          );
        })()}
        {workspace.onChangeSketchWorkPlane && (
          <div
            className="inline-flex items-center rounded-md border border-border/70 bg-background/60 p-0.5"
            role="group"
            aria-label={t('sketch.workPlane.aria')}
            data-sketch-work-plane-switcher="true"
          >
            {(['xy', 'xz', 'yz'] as const).map(preset => {
              const isActive = workspace.sketchWorkPlane === preset;
              return (
                <Button
                  key={preset}
                  type="button"
                  variant={isActive ? 'secondary' : 'ghost'}
                  size="xs"
                  aria-pressed={isActive}
                  data-sketch-work-plane={preset}
                  className={
                    isActive
                      ? 'h-6 border border-primary/80 bg-primary/15 px-2 text-[12px] font-semibold text-[var(--studio-accent-text)]'
                      : 'h-6 px-2 text-[12px] text-muted-foreground hover:text-foreground'
                  }
                  title={t('sketch.workPlane.switchTip')}
                  onClick={() => workspace.onChangeSketchWorkPlane?.(preset)}
                >
                  {preset.toUpperCase()}
                </Button>
              );
            })}
          </div>
        )}
        {workspace.lookAtSketch && (
          <Button
            variant="ghost"
            size="sm"
            className="sketch-look-at-btn"
            data-sketch-look-at
            title={t('topbar.lookAtTip', { key: lookAtKeyLabel })}
            onClick={workspace.lookAtSketch}
          >
            <Icon name="filter_center_focus" small /><span className="sketch-pill-aux-label">{t('topbar.lookAt')}</span> <ShortcutKeys keys={lookAtKeyLabel} className="sketch-aux-shortcut" />
          </Button>
        )}
        {workspace.onToggleExtrudePreview && (
          <Button
            variant={workspace.extrudePreviewOpen ? 'secondary' : 'ghost'}
            size="sm"
            className={
              'sketch-extrude-preview-btn disabled:opacity-70 disabled:text-muted-foreground disabled:border-border/60 ' +
              (workspace.extrudePreviewOpen
                ? 'border border-primary/70 bg-primary/15 text-[var(--studio-accent-text)]'
                : '')
            }
            data-sketch-extrude-preview-btn="true"
            aria-pressed={Boolean(workspace.extrudePreviewOpen)}
            disabled={workspace.finishBlocked || !workspace.closedProfileReady}
            title={
              workspace.closedProfileReady
                ? t('sketch.extrudePreview.buttonTip')
                : (workspace.sketchElementCount ?? 0) === 0
                  ? t('sketch.emptyProfileTip')
                  : workspace.sketchDiagnostics && workspace.sketchDiagnostics.totalIssueCount > 0
                    ? formatExplainableDiagnosticSummary(workspace.sketchDiagnostics, (k, vars) => t(k as StudioI18nKey, vars))
                    : t('diag.openProfile')
            }
            onClick={workspace.onToggleExtrudePreview}
          >
            <Icon name="cad-extrude" small /><span className="sketch-pill-aux-label">{t('sketch.extrudePreview.button')}</span> <ShortcutKeys keys="⇧⌘E" className="sketch-aux-shortcut" />
          </Button>
        )}
        {workspace.finishAndExtrude && (
          <Button
            variant="secondary"
            size="sm"
            className="sketch-quick-extrude disabled:opacity-70 disabled:text-muted-foreground disabled:border-border/60"
            data-sketch-quick-extrude
            disabled={workspace.finishBlocked || !workspace.closedProfileReady}
            title={
              workspace.closedProfileReady
                ? t('sketch.extrudePreview.finishAndExtrudeTip')
                : (workspace.sketchElementCount ?? 0) === 0
                  ? t('sketch.emptyProfileTip')
                  : workspace.sketchDiagnostics && workspace.sketchDiagnostics.totalIssueCount > 0
                    ? formatExplainableDiagnosticSummary(workspace.sketchDiagnostics, (k, vars) => t(k as StudioI18nKey, vars))
                    : t('diag.openProfile')
            }
            onClick={workspace.finishAndExtrude}
          >
            <Icon name="cad-extrude" small />{t('cmd.extrude')} <ShortcutKeys keys="E" className="sketch-aux-shortcut" />
          </Button>
        )}
        <Button
          variant="default"
          size="sm"
          className="finish"
          disabled={workspace.finishBlocked}
          onClick={workspace.finishSketch}
        >
          <Icon name="check" small />{t('topbar.finish')} <ShortcutKeys keys="⌘⏎" chipClassName="bg-white/20! border-white/35! text-white!" />
        </Button>
        {(workspace.selectedEdgeCount ?? 0) > 0 && workspace.extrudeSelectedEdges && (
          <>
            <Button
              variant="secondary"
              size="sm"
              className="sketch-quick-extrude disabled:opacity-70 disabled:text-muted-foreground disabled:border-border/60"
              data-sketch-extrude-edge="surface"
              disabled={workspace.finishBlocked}
              title={t('topbar.edgeSurfaceTip')}
              onClick={() => workspace.extrudeSelectedEdges?.('surface-extrude')}
            >
              <Icon name="cad-surface-extrude" small />{t('topbar.edgeSurface')}
            </Button>
            <Button
              variant="secondary"
              size="sm"
              className="sketch-quick-extrude disabled:opacity-70 disabled:text-muted-foreground disabled:border-border/60"
              data-sketch-extrude-edge="thin"
              disabled={workspace.finishBlocked}
              title={t('topbar.edgeThinTip')}
              onClick={() => workspace.extrudeSelectedEdges?.('thin-extrude')}
            >
              <Icon name="cad-thin-extrude" small />{t('topbar.edgeThin')}
            </Button>
          </>
        )}
        {workspace.cancelSketch && (
          <div className="relative inline-flex items-center">
            <Button
              variant="ghost"
              size="sm"
              className="sketch-exit-btn gap-1 text-foreground/85 hover:text-foreground"
              data-sketch-exit-btn="true"
              onClick={() => {
                if (shouldConfirmSketchExit(workspace.sketchElementCount ?? 0)) {
                  setExitConfirmOpen(v => !v);
                } else {
                  workspace.cancelSketch?.();
                }
              }}
              aria-label={t('topbar.exitSketch')}
              title={t('topbar.exitSketch')}
            >
              <Icon name="close" small />
              <span>{t('common.cancel')}</span>
            </Button>
            {exitConfirmOpen && (
              <div
                role="alertdialog"
                aria-label={t('topbar.exitSketch')}
                data-sketch-exit-confirm="true"
                className="absolute right-0 top-full z-50 mt-1.5 flex min-w-[240px] flex-col gap-2 rounded-md border border-border bg-popover p-2.5 text-popover-foreground shadow-lg"
              >
                <span className="text-[11px] font-medium leading-snug">
                  {t('topbar.exitSketchConfirmTitle', { count: workspace.sketchElementCount ?? 0 })}
                </span>
                <div className="flex items-center justify-end gap-1.5">
                  <Button variant="ghost" size="xs" onClick={() => setExitConfirmOpen(false)}>
                    {t('topbar.exitSketchStay')}
                  </Button>
                  <Button
                    variant="destructive"
                    size="xs"
                    data-sketch-exit-discard="true"
                    onClick={() => {
                      setExitConfirmOpen(false);
                      workspace.cancelSketch?.();
                    }}
                  >
                    {t('topbar.exitSketchDiscard')}
                  </Button>
                  {workspace.finishSketch && (
                    <Button
                      variant="default"
                      size="xs"
                      data-sketch-exit-save="true"
                      onClick={() => {
                        setExitConfirmOpen(false);
                        workspace.finishSketch?.();
                      }}
                    >
                      {t('topbar.exitSketchSave')}
                    </Button>
                  )}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    )}
    {focus.dialog}
    <div className="grow" />
    <ToolIconButton
      className="tool-labeled topbar-search-pill"
      state="idle"
      aria-label={t('palette.title')}
      data-topbar-palette-btn="true"
      data-tip={t('palette.title')}
      data-tip-key="⌘K"
      onClick={() => {
        if (typeof window !== 'undefined') {
          window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, shiftKey: true, bubbles: true }));
        }
      }}
    >
      <Icon name="search" small />
      <span className="topbar-search-label">{t('topbar.quickSearch')}</span>
      <ShortcutKeys keys="⌘K" />
    </ToolIconButton>
    <div id="studio-topbar-collab-slot" className="topbar-collab-slot" />
    <ExportMenu key="topbar-export" exchange={exchange} state={{ open: exportOpen, setOpen: setExportOpen }} />
    <ToolsTray maxInline={2} items={[
      <ToolIconButton key="tool1" className={history.undo.disabled ? 'opacity-40' : 'text-foreground'} aria-label={t('topbar.undo')} title={history.undo.text} data-tip={history.undo.text} data-tip-key="⌘Z" disabled={history.undo.disabled}
        onPointerDown={focus.remember} onClick={event => history.replay(false, event)}><Icon name="undo" /></ToolIconButton>,
      <ToolIconButton key="tool2" className={history.redo.disabled ? 'opacity-40' : 'text-foreground'} aria-label={t('topbar.redo')} title={history.redo.text} data-tip={history.redo.text} data-tip-key="⇧⌘Z" disabled={history.redo.disabled}
        onPointerDown={focus.remember} onClick={event => history.replay(true, event)}><Icon name="redo" /></ToolIconButton>,
      <ToolIconButton key="tool3" className="tool-group-start" aria-label={t('topbar.newDocument')} data-tip={t('topbar.newDocument')} data-tip-desc={t('topbar.newDocumentDesc')} onPointerDown={focus.remember}
        onClick={file.newPart}><Icon name="add_box" /></ToolIconButton>,
      <TemplatePicker key="tool4" {...template} state={{ templatesOpen, setTemplatesOpen, templateName, setTemplateName }} open={file.open} />,
      quickFit && <ToolIconButton key="tool-quickfit" state={quickFit.active ? 'on' : 'idle'} aria-label={t('tb.aria.quickFit')} data-tip={t('topbar.quickFitTip')}
        data-tip-desc={t('topbar.quickFitDesc')} onClick={quickFit.enter} hidden={hideModelTools}><Icon name="tune" /></ToolIconButton>,
      <ToolIconButton key="tool5" state={library.open ? 'on' : 'idle'} aria-label={t('tb.aria.library')} data-tip={t('topbar.library')}
        data-tip-desc={t('topbar.libraryDesc')}
        onClick={library.toggle} hidden={hideModelTools}><Icon name="menu_book" /></ToolIconButton>,
      plugins && <ToolIconButton key="tool-plugins" state={plugins.open ? 'on' : 'idle'} aria-label={t('tb.aria.plugins')} data-tip={t('topbar.plugins')}
        data-tip-desc={t('topbar.pluginsDesc')}
        data-open-plugins="true"
        onClick={plugins.toggle} hidden={hideModelTools}><Icon name="extension" /></ToolIconButton>,
      <ToolIconButton key="tool6" state={parameters.open ? 'on' : 'idle'} aria-label={t('tb.aria.parameters')} data-tip={t('topbar.parameters')}
        data-tip-desc={t('topbar.parametersDesc')}
        onClick={parameters.toggle} hidden={hideModelTools}><Icon name="function" /></ToolIconButton>,
      <ToolIconButton key="tool7" className="tool-group-start" aria-label={t('topbar.importFile')} data-studio-action="open-file" data-tip={t('topbar.importFile')} data-tip-key="⌘O" data-tip-desc={t('topbar.importFileDesc')}
        onPointerDown={focus.remember} onClick={event => { fileOpenFocus.current = focus.take(event); fileInput.current?.click(); }}>
        <Icon name="folder_open" />
      </ToolIconButton>,
      <ToolIconButton key="tool8" aria-label={t('tb.aria.save')} data-tip={t('file.save')} data-tip-key="⌘S" data-tip-desc={file.saveHint}
        onClick={file.save}><Icon name="save" /></ToolIconButton>,
      <ToolIconButton key="tool8b" state={versions.open ? 'on' : 'idle'} aria-label={t('tb.aria.versions')} data-tip={t('topbar.versions')}
        data-tip-desc={t('topbar.versionsDesc')}
        onClick={versions.toggle} hidden={hideModelTools}><Icon name="history" /></ToolIconButton>,
      route && <ToolIconButton key="route-bundle" state={route.open ? 'on' : 'idle'} aria-label={t('tb.aria.routeBundle')} data-tip={t('topbar.routeBundle')}
        data-tip-desc={t('topbar.routeBundleDesc')} disabled={route.disabled} onClick={route.show}>
        <Icon name="conversion_path" />
      </ToolIconButton>,
      <ToolIconButton key="tool13" aria-label={t('tb.aria.insertPart')} data-tip={t('topbar.insertPart')} data-tip-desc={t('topbar.insertPartDesc')}
        onClick={() => partInput.current?.click()}><Icon name="add_to_photos" /></ToolIconButton>,
    ]} />
    {inspector && (
      <ToolIconButton
        className="inspector-nav-btn"
        state="idle"
        aria-label={inspector.open ? t('dock.closeAria') : t('dock.openAria')}
        title={inspector.open ? t('dock.closeAria') : t('dock.openAria')}
        aria-pressed={inspector.open}
        data-tip={t('dock.inspectorTip')}
        data-tip-desc={t('dock.inspectorTipDesc')}
        data-tip-side="left"
        onClick={inspector.toggle}
      >
        <Icon name={inspector.open ? 'right_panel_close' : 'right_panel_open'} small />
      </ToolIconButton>
    )}

    <ToolIconButton
      className="tool-labeled topbar-locale-btn"
      state="idle"
      aria-label={t('common.language')}
      data-locale-toggle="true"
      data-tip={t('common.language')}
      onClick={() => setLocale(locale === 'en' ? 'ko' : 'en')}
    >
      <span>{t('common.localeShort')}</span>
    </ToolIconButton>
    {buildMode && (
      <ToolIconButton
        className="tool-labeled"
        state={buildMode.active ? 'on' : 'idle'}
        aria-label={t('buildMode.topbarButton')}
        aria-pressed={buildMode.active}
        data-topbar-build-mode-btn="true"
        data-tip={t('buildMode.topbarButtonTip')}
        onClick={buildMode.toggle}
      >
        <Icon name="deployed_code" small />
        <span>{t('buildMode.topbarButton')}</span>
      </ToolIconButton>
    )}
    <ToolIconButton
      className="tool-labeled ai-nav-btn"
      state={chat.open ? 'on' : 'idle'}
      aria-label={t('topbar.aiCopilotTip')}
      aria-pressed={chat.open}
      data-tip={t('topbar.aiCopilotTip')}
      data-tip-key="⌘L"
      data-tip-desc={t('topbar.aiCopilotTipDesc')}
      onClick={chat.toggle}
    >
      <Icon name="chat" small />
      <span>AI</span>
      <ShortcutKeys keys="⌘L" />
    </ToolIconButton>
    <input ref={partInput} type="file" accept=".bcad,.json" hidden aria-label={t('topbar.partFileAria')} onChange={event => {
      const selected = event.target.files?.[0];
      if (selected) void file.insertPart(selected);
      event.target.value = '';
    }} />
    <input ref={fileInput} data-studio-file-input="model" aria-label={t('topbar.modelFileAria')} type="file" accept=".bcad,.bcad-pkg.zip,.zip,.bcad-task,.bcad-run,.bcad-candidate,.json,.step,.stp,.stl,.3mf,.obj,.svg,.igs,.iges,.barocad,.dxf,.dwg,.ply,.xyz,.csv,.pts,.e57,.kicad_pcb,.emn,.emp,.idf,.urdf,.mjcf,.xml"
      hidden onChange={event => {
        const selected = event.target.files?.[0], origin = fileOpenFocus.current;
        fileOpenFocus.current = null;
        if (selected) void file.open(selected, origin);
        event.target.value = '';
      }} />
  </header>;
}
