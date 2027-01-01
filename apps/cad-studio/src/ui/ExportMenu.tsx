import { useEffect, useLayoutEffect, useRef, useState, type Dispatch, type KeyboardEvent, type SetStateAction } from 'react';
import type { CacheSaveMode } from '@barocss/cad-model/engine';
import { Button } from '@/components/ui/button';
import { DropdownMenuItem } from '@/components/ui/dropdown-menu';
import { ToolIconButton } from '@/components/ui/tool-button';
import { useExclusivePopover } from '../app/popoverBus';
import { readCacheSaveMode, writeCacheSaveMode } from '../app/v0524DocumentStates';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../i18n/studioI18n';
import { validateExportFileStem } from '../files/exportFilename';
import {
  EXPORT_MESH_RESOLUTIONS,
  EXPORT_MESH_UNITS,
  exportMeshResolutionPreset,
  readExportMeshSettings,
  writeExportMeshResolution,
  writeExportMeshUnit,
  type ExportMeshResolution,
  type ExportMeshUnit,
} from '../files/exportMeshSettings';
import { Icon } from './atoms';

const EXPORT_ITEM_LABEL_KEYS: Readonly<Record<string, StudioI18nKey>> = Object.freeze({
  stl: 'export.item.stl',
  obj: 'export.item.obj',
  glb: 'export.item.glb',
  '3mf': 'export.item.3mf',
  'send-to-slicer': 'export.item.slicer',
  step: 'export.item.step',
  dxf: 'export.item.dxf',
  'pack-and-go': 'export.item.packAndGo',
  'release-evidence-bundle': 'export.item.releasePack',
  'editable-step-copy': 'export.item.editableCopy',
  iges: 'export.item.iges',
  urdf: 'export.item.urdf',
  mjcf: 'export.item.mjcf',
  sdf: 'export.item.sdf',
  usd: 'export.item.usd',
});

const EXPORT_ITEM_DESC_KEYS: Readonly<Record<string, StudioI18nKey>> = Object.freeze({
  stl: 'export.desc.stl',
  obj: 'export.desc.obj',
  glb: 'export.desc.glb',
  '3mf': 'export.desc.3mf',
  'send-to-slicer': 'export.desc.slicer',
  step: 'export.desc.step',
  dxf: 'export.desc.dxf',
  'pack-and-go': 'export.desc.packAndGo',
  'release-evidence-bundle': 'export.desc.releasePack',
  'editable-copy': 'export.desc.editableCopy',
  iges: 'export.desc.iges',
  urdf: 'export.desc.urdf',
  mjcf: 'export.desc.mjcf',
  sdf: 'export.desc.sdf',
  usd: 'export.desc.usd',
});

const CACHE_MODES: ReadonlyArray<readonly [CacheSaveMode, StudioI18nKey, StudioI18nKey]> = Object.freeze([
  ['embedded', 'v0524.cache.embedded', 'v0524.cache.hint.embedded'],
  ['store', 'v0524.cache.store', 'v0524.cache.hint.store'],
  ['none', 'v0524.cache.none', 'v0524.cache.hint.none'],
]);

const SEG_ACTIVE =
  'border border-primary/70 bg-primary/20 text-[var(--studio-accent-text)] font-semibold hover:bg-primary/25';
const SEG_IDLE =
  'border border-transparent bg-transparent text-muted-foreground hover:bg-secondary/70 hover:text-foreground font-medium';

export interface ExportMenuExchange {
  fileStem?: string;
  onFileStemChange?: (stem: string) => void;
  onOpenPreload?: () => void;
  stl(): void;
  obj?: () => Promise<void> | void;
  glb?: () => Promise<void> | void;
  threeMf(): Promise<void> | void;
  sendToSlicer?: { run(): Promise<void> | void; label?: string; disabled?: boolean; title?: string };
  step(): Promise<void> | void;
  dxf?: () => Promise<void> | void;
  packAndGo?: { run(): Promise<void> | void; disabled?: boolean; title?: string };
  releaseBundle?: { run(): Promise<void> | void; disabled?: boolean; title?: string };
  editableCopy?: { run(): Promise<void> | void; disabled: boolean };
  iges?: () => Promise<void> | void;
  urdf?: { run(): Promise<void> | void; disabled?: boolean; title?: string };
  mjcf?: { run(): Promise<void> | void; disabled?: boolean; title?: string };
  sdf?: { run(): Promise<void> | void; disabled?: boolean; title?: string };
  usd?: { run(): Promise<void> | void; disabled?: boolean; title?: string };
}

export interface ExportMenuItemDef {
  id: string;
  group: 'cad' | 'robot';
  label: string;
  description: string;
  icon: string;
  disabled: boolean;
  title?: string;
  run(): void;
}

export function buildExportMenuItems(exchange: ExportMenuExchange): ExportMenuItemDef[] {
  const items: ExportMenuItemDef[] = [
    {
      id: 'stl',
      group: 'cad',
      label: 'Export STL',
      description: 'Mesh · .stl',
      icon: 'download',
      disabled: false,
      run: () => exchange.stl(),
    },
    ...(exchange.obj ? [{
      id: 'obj',
      group: 'cad' as const,
      label: 'Export OBJ',
      description: 'Wavefront mesh · .obj',
      icon: 'deployed_code',
      disabled: false,
      run: () => void exchange.obj!(),
    }] : []),
    ...(exchange.glb ? [{
      id: 'glb',
      group: 'cad' as const,
      label: 'Export GLB',
      description: 'glTF 2.0 3D · .glb',
      icon: 'view_in_ar',
      disabled: false,
      run: () => void exchange.glb!(),
    }] : []),
    {
      id: '3mf',
      group: 'cad',
      label: 'Export 3MF',
      description: 'Slicer + colours · .3mf',
      icon: 'print',
      disabled: false,
      run: () => void exchange.threeMf(),
    },
    ...(exchange.sendToSlicer ? [{
      id: 'send-to-slicer',
      group: 'cad' as const,
      label: exchange.sendToSlicer.label ? `Send to ${exchange.sendToSlicer.label}` : 'Send to Slicer',
      description: 'Oriented slicer handoff',
      icon: 'print',
      disabled: Boolean(exchange.sendToSlicer.disabled),
      title: exchange.sendToSlicer.title,
      run: () => void exchange.sendToSlicer!.run(),
    }] : []),
    {
      id: 'step',
      group: 'cad',
      label: 'Export STEP',
      description: 'Exact solids (auto AP214/AP242) · .step',
      icon: 'deployed_code_update',
      disabled: false,
      run: () => void exchange.step(),
    },
    ...(exchange.dxf ? [{
      id: 'dxf',
      group: 'cad' as const,
      label: 'Export DXF',
      description: '2D CAD profiles (1:1 mm) · .dxf',
      icon: 'polyline',
      disabled: false,
      run: () => void exchange.dxf!(),
    }] : []),
  ];
  if (exchange.packAndGo) {
    const packAndGo = exchange.packAndGo;
    items.push({
      id: 'pack-and-go',
      group: 'cad',
      label: 'Pack & Go (.bcad-pkg.zip)',
      description: 'Self-contained project archive (parts, drawings, canvases, materials & plugins.lock)',
      icon: 'inventory_2',
      disabled: Boolean(packAndGo.disabled),
      title: packAndGo.title,
      run: () => void packAndGo.run(),
    });
  }
  if (exchange.releaseBundle) {
    const releaseBundle = exchange.releaseBundle;
    items.push({
      id: 'release-evidence-bundle',
      group: 'cad',
      label: 'Export Release Evidence Pack',
      description: 'BCAD, STEP, 2D SVG/PDF, BOM CSV & SHA-256 certificate (.zip)',
      icon: 'check_circle',
      disabled: Boolean(releaseBundle.disabled),
      title: releaseBundle.title,
      run: () => void releaseBundle.run(),
    });
  }
  if (exchange.editableCopy) {
    const editableCopy = exchange.editableCopy;
    items.push({
      id: 'editable-step-copy',
      group: 'cad',
      label: 'Review editable STEP copy',
      description: 'Editable .bcad copy',
      icon: 'file_copy',
      disabled: editableCopy.disabled,
      run: () => void editableCopy.run(),
    });
  }
  if (exchange.iges) {
    const iges = exchange.iges;
    items.push({
      id: 'iges',
      group: 'cad',
      label: 'Export IGES',
      description: 'Curves & surfaces · .igs',
      icon: 'polyline',
      disabled: false,
      run: () => void iges(),
    });
  }
  if (exchange.urdf) {
    const urdf = exchange.urdf;
    items.push({
      id: 'urdf',
      group: 'robot',
      label: 'Export URDF',
      description: 'Robotics package · .zip',
      icon: 'account_tree',
      disabled: Boolean(urdf.disabled),
      title: urdf.title ?? (urdf.disabled ? 'Parts are still evaluating' : undefined),
      run: () => void urdf.run(),
    });
  }
  if (exchange.mjcf) {
    const mjcf = exchange.mjcf;
    items.push({
      id: 'mjcf',
      group: 'robot',
      label: 'Export MJCF',
      description: 'MuJoCo XML · .zip',
      icon: 'widgets',
      disabled: Boolean(mjcf.disabled),
      title: mjcf.title ?? (mjcf.disabled ? 'Parts are still evaluating' : undefined),
      run: () => void mjcf.run(),
    });
  }
  if (exchange.sdf) {
    const sdf = exchange.sdf;
    items.push({
      id: 'sdf',
      group: 'robot',
      label: 'Export SDF',
      description: 'SDFormat 1.11 · .zip',
      icon: 'deployed_code',
      disabled: Boolean(sdf.disabled),
      title: sdf.title ?? (sdf.disabled ? 'Parts are still evaluating' : undefined),
      run: () => void sdf.run(),
    });
  }
  if (exchange.usd) {
    const usd = exchange.usd;
    items.push({
      id: 'usd',
      group: 'robot',
      label: 'Export USD',
      description: 'OpenUSD stage · .usda',
      icon: 'view_in_ar',
      disabled: Boolean(usd.disabled),
      title: usd.title ?? (usd.disabled ? 'Parts are still evaluating' : undefined),
      run: () => void usd.run(),
    });
  }
  return items;
}

export interface ExportMenuProps {
  exchange: ExportMenuExchange;
  state?: { open: boolean; setOpen: Dispatch<SetStateAction<boolean>> };
  defaultOpen?: boolean;
  inOverflow?: boolean;
  onCloseOverflow?: () => void;
}

function enabledMenuButtons(container: HTMLElement | null): HTMLButtonElement[] {
  return [...(container?.querySelectorAll<HTMLButtonElement>('button[role="menuitem"]:not(:disabled)') ?? [])];
}

const MESH_RES_LABEL_KEYS: Readonly<Record<ExportMeshResolution, StudioI18nKey>> = Object.freeze({
  draft: 'export.meshRes.draft',
  standard: 'export.meshRes.standard',
  fine: 'export.meshRes.fine',
});

export function ExportMenu({ exchange, state, defaultOpen = false, inOverflow, onCloseOverflow }: ExportMenuProps) {
  const t = useStudioT();
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const [cacheMode, setCacheMode] = useState<CacheSaveMode>(() => readCacheSaveMode());
  const [meshSettings, setMeshSettings] = useState(() => readExportMeshSettings());
  const open = state ? state.open : internalOpen;
  const setOpen = state ? state.setOpen : setInternalOpen;
  const anchor = useRef<HTMLSpanElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const focusOnOpen = useRef(false);

  const selectCacheMode = (mode: CacheSaveMode) => {
    setCacheMode(mode);
    writeCacheSaveMode(mode);
  };
  const selectMeshUnit = (unit: ExportMeshUnit) => {
    setMeshSettings(prev => ({ ...prev, unit }));
    writeExportMeshUnit(unit);
  };
  const selectMeshResolution = (resolution: ExportMeshResolution) => {
    setMeshSettings(prev => ({ ...prev, resolution }));
    writeExportMeshResolution(resolution);
  };
  const activeMeshPreset = exportMeshResolutionPreset(meshSettings.resolution);
  const activeCacheHint = CACHE_MODES.find(([m]) => m === cacheMode)?.[2] ?? 'v0524.cache.hint.embedded';

  const items = buildExportMenuItems(exchange);
  const cadItems = items.filter(item => item.group === 'cad');
  const robotItems = items.filter(item => item.group === 'robot');
  const hasFileStemInput = Boolean(exchange.onFileStemChange);
  const fileStemValidation = hasFileStemInput ? validateExportFileStem(exchange.fileStem) : ({ ok: true as const, stem: '' });
  const fileStemInvalid = !fileStemValidation.ok;
  const fileStemErrorMessage = !fileStemValidation.ok
    ? t(fileStemValidation.reason === 'empty' ? 'export.fileNameErrorEmpty' : 'export.fileNameErrorReserved')
    : null;

  useEffect(() => {
    if (inOverflow) return () => setOpen(false);
  }, [inOverflow, setOpen]);

  useExclusivePopover('export', open && !inOverflow, () => setOpen(false));

  useLayoutEffect(() => {
    if (open) {
      exchange.onOpenPreload?.();
    }
    if (open && focusOnOpen.current) {
      focusOnOpen.current = false;
      enabledMenuButtons(panel.current)[0]?.focus({ preventScroll: true });
    }
  }, [exchange, open, inOverflow]);

  useEffect(() => {
    if (!open || inOverflow) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (target instanceof Node && !anchor.current?.contains(target)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [open, inOverflow, setOpen]);

  const handleMenuKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      setOpen(false);
      if (!inOverflow) {
        event.stopPropagation();
        trigger.current?.focus({ preventScroll: true });
      }
      return;
    }
    if (inOverflow) event.stopPropagation();
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') return;
    const buttons = enabledMenuButtons(panel.current);
    if (!buttons.length) return;
    event.preventDefault();
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    if (event.key === 'Home') buttons[0].focus({ preventScroll: true });
    else if (event.key === 'End') buttons[buttons.length - 1].focus({ preventScroll: true });
    else if (event.key === 'ArrowDown') buttons[(current + 1 + buttons.length) % buttons.length].focus({ preventScroll: true });
    else buttons[(current - 1 + buttons.length) % buttons.length].focus({ preventScroll: true });
  };

  const choose = (item: ExportMenuItemDef) => {
    if (item.disabled || fileStemInvalid) return;
    setOpen(false);
    onCloseOverflow?.();
    item.run();
  };

  const triggerButton = <ToolIconButton
    ref={trigger}
    className={inOverflow ? 'export-trigger' : 'export-trigger tool-labeled'}
    state={open ? 'on' : 'idle'}
    aria-label={t('topbar.exportAria')}
    aria-haspopup="menu"
    aria-expanded={open}
    data-tip={t('export.tip')}
    data-tip-desc={t('export.tipDesc')}
    onKeyDown={event => {
      if (!inOverflow && event.key === 'ArrowDown') {
        event.preventDefault();
        focusOnOpen.current = true;
        setOpen(true);
      }
    }}
    onClick={event => {
      focusOnOpen.current = event.detail === 0;
      setOpen(value => !value);
    }}
  >
    <Icon name="download" small={!inOverflow} />
    {!inOverflow && <span>{t('topbar.exportBtn')}</span>}
    <span className="export-caret" aria-hidden="true">▾</span>
  </ToolIconButton>;

  const renderItem = (item: ExportMenuItemDef) => {
    const labelKey = EXPORT_ITEM_LABEL_KEYS[item.id];
    const descKey = EXPORT_ITEM_DESC_KEYS[item.id];
    const displayLabel = labelKey ? t(labelKey) : item.label;
    const displayDesc = descKey ? t(descKey) : item.description;
    const isDisabled = item.disabled || fileStemInvalid;
    return (
      <button
        key={item.id}
        type="button"
        role="menuitem"
        className="export-item"
        aria-label={displayLabel}
        disabled={isDisabled}
        title={fileStemInvalid ? (fileStemErrorMessage ?? undefined) : item.title}
        onClick={() => choose(item)}
      >
        <Icon name={item.icon} small />
        <span className="export-item-copy">
          <span className="export-item-title">{displayLabel}</span>
          <span className="export-item-desc">{displayDesc}</span>
        </span>
      </button>
    );
  };

  return (
    <span ref={anchor} className="export-anchor">
      {inOverflow
        ? <DropdownMenuItem asChild className="p-0" textValue={t('topbar.exportBtn')} onSelect={event => event.preventDefault()}>{triggerButton}</DropdownMenuItem>
        : triggerButton}
      {open && (
        <div
          ref={panel}
          className="card export-menu"
          role="menu"
          aria-label={t('topbar.exportAria')}
          onKeyDown={handleMenuKeyDown}
        >
          <div className="card-title">{t('export.heading.cad')}</div>
          {exchange.onFileStemChange && (
            <div className="flex flex-col gap-1 px-2.5 pb-1.5" onKeyDown={e => e.stopPropagation()}>
              <div className="flex items-center gap-1.5">
                <span className="shrink-0 text-[11px] font-medium text-muted-foreground">{t('export.fileNameLabel')}</span>
                <input
                  type="text"
                  aria-label={t('export.fileNameAria')}
                  aria-invalid={fileStemInvalid || undefined}
                  data-export-filename-input="menu"
                  className={`h-6 min-w-0 flex-1 rounded border bg-background px-1.5 text-[12px] text-foreground outline-none ${
                    fileStemInvalid ? 'border-destructive focus:border-destructive' : 'border-border focus:border-primary'
                  }`}
                  value={exchange.fileStem ?? ''}
                  onChange={e => exchange.onFileStemChange?.(e.target.value)}
                />
              </div>
              {fileStemErrorMessage && (
                <p
                  role="alert"
                  data-export-filename-error={!fileStemValidation.ok ? fileStemValidation.reason : undefined}
                  className="text-[11px] leading-snug text-destructive"
                >
                  {fileStemErrorMessage}
                </p>
              )}
            </div>
          )}
          <div className="export-group" role="group" aria-label={t('export.group.cadAndMesh')}>
            {cadItems.map(renderItem)}
          </div>
          {robotItems.length > 0 && (
            <>
              <div className="export-sep" role="separator" />
              <div className="card-title">{t('export.heading.robotics')}</div>
              <div className="export-group" role="group" aria-label={t('export.group.robot')}>
                {robotItems.map(renderItem)}
              </div>
            </>
          )}
          <div className="export-sep" role="separator" />
          <div className="flex flex-col gap-1.5 px-2.5 py-2" data-mesh-export-options="true">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              {t('export.meshOptions.title')}
            </span>
            <div className="flex items-center justify-between gap-2">
              <span className="shrink-0 text-[11px] font-medium text-muted-foreground">
                {t('export.meshOptions.unitLabel')}
              </span>
              <div
                className="grid flex-1 grid-cols-3 gap-0.5 rounded-md border border-border/70 bg-background/80 p-0.5"
                role="radiogroup"
                aria-label={t('export.meshOptions.unitAria')}
              >
                {EXPORT_MESH_UNITS.map((unit) => (
                  <Button
                    key={unit}
                    type="button"
                    role="radio"
                    variant="ghost"
                    size="xs"
                    aria-checked={meshSettings.unit === unit}
                    data-export-mesh-unit={unit}
                    className={`h-6 rounded px-1.5 font-mono text-[11.5px] ${meshSettings.unit === unit ? SEG_ACTIVE : SEG_IDLE}`}
                    onClick={() => selectMeshUnit(unit)}
                  >
                    {unit}
                  </Button>
                ))}
              </div>
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="shrink-0 text-[11px] font-medium text-muted-foreground">
                {t('export.meshOptions.resolutionLabel')}
              </span>
              <div
                className="grid flex-1 grid-cols-3 gap-0.5 rounded-md border border-border/70 bg-background/80 p-0.5"
                role="radiogroup"
                aria-label={t('export.meshOptions.resolutionAria')}
              >
                {EXPORT_MESH_RESOLUTIONS.map((preset) => (
                  <Button
                    key={preset.id}
                    type="button"
                    role="radio"
                    variant="ghost"
                    size="xs"
                    aria-checked={meshSettings.resolution === preset.id}
                    data-export-mesh-resolution={preset.id}
                    className={`h-6 rounded px-1.5 text-[11.5px] ${meshSettings.resolution === preset.id ? SEG_ACTIVE : SEG_IDLE}`}
                    onClick={() => selectMeshResolution(preset.id)}
                  >
                    {t(MESH_RES_LABEL_KEYS[preset.id])}
                  </Button>
                ))}
              </div>
            </div>
            <p className="text-[11px] leading-snug text-muted-foreground" data-export-mesh-tolerance="true">
              {t('export.meshOptions.toleranceHint', {
                unit: meshSettings.unit,
                chord: activeMeshPreset.chordToleranceMm,
                angle: activeMeshPreset.angleToleranceDeg,
              })}
            </p>
          </div>
          <div className="export-sep" role="separator" />
          <div className="flex flex-col gap-1.5 px-2.5 py-2" data-trusted-cache-section="true">
            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              {t('v0524.cache.title')}
            </span>
            <div
              className="grid grid-cols-3 gap-0.5 rounded-md border border-border/70 bg-background/80 p-0.5"
              role="radiogroup"
              aria-label={t('v0524.cache.title')}
            >
              {CACHE_MODES.map(([mode, labelKey]) => (
                <Button
                  key={mode}
                  type="button"
                  role="radio"
                  variant="ghost"
                  size="xs"
                  aria-checked={cacheMode === mode}
                  data-cache-save-mode={mode}
                  className={`h-6 rounded px-1.5 text-[11.5px] ${cacheMode === mode ? SEG_ACTIVE : SEG_IDLE}`}
                  onClick={() => selectCacheMode(mode)}
                >
                  {t(labelKey)}
                </Button>
              ))}
            </div>
            <p className="text-[11px] leading-snug text-muted-foreground" data-cache-save-hint={cacheMode}>
              {t(activeCacheHint)}
            </p>
          </div>
        </div>
      )}
    </span>
  );
}
