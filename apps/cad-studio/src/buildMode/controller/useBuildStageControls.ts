import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import type { Appearance, RenderSettings, StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import {
  compileBarocad,
  type BarocadMateSpec,
  type BarocadStudySpec,
} from '../barocadCompiler';
import {
  applyBarocadRenderSpec,
  applyBuildLookPreset,
  applyCritiqueItemsToRender,
  applyPartMaterialPreset,
  BUILD_PART_MATERIAL_PRESET_OPTIONS,
  type BuildPartMaterialPresetId,
} from '../buildLookPresets';
import type {
  BuildCameraPreset,
  BuildChatMessage,
  BuildCritiqueItem,
  BuildLookPreset,
  BuildPin,
  BuildTranslateFn,
  BuildVariantCard,
} from '../buildModeTypes';
import type { RecordVersionSnapshotInput } from './useBuildVersionHistory';

export interface UseBuildStageControlsOptions {
  readonly doc: StudioDoc;
  readonly bodies: readonly BodyResult[];
  readonly render: RenderSettings;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly currentBarocadSource: string | null;
  readonly compiledMates: readonly BarocadMateSpec[];
  readonly compiledStudies: readonly BarocadStudySpec[];
  readonly setMessages: Dispatch<SetStateAction<readonly BuildChatMessage[]>>;
  readonly recordVersionSnapshot: (input: RecordVersionSnapshotInput) => void;
  readonly onCommitRender: (nextRender: RenderSettings) => void;
  readonly onUndo: () => void;
  readonly onRedo: () => void;
  readonly onResetView: () => void;
  readonly onSetCameraView?: (preset: BuildCameraPreset) => void;
  readonly onTurntableChange?: (active: boolean) => void;
  readonly onCaptureViewportPng: () => Promise<string | null>;
  readonly t: BuildTranslateFn;
}

export function useBuildStageControls({
  doc,
  bodies,
  render,
  canUndo,
  canRedo,
  currentBarocadSource,
  compiledMates,
  compiledStudies,
  setMessages,
  recordVersionSnapshot,
  onCommitRender,
  onUndo,
  onRedo,
  onResetView,
  onSetCameraView,
  onTurntableChange,
  onCaptureViewportPng,
  t,
}: UseBuildStageControlsOptions) {
  const [lookPreset, setLookPreset] = useState<BuildLookPreset>('dark-rim');
  const [explodePct, setExplodePct] = useState(0);
  const [pinDropArmed, setPinDropArmed] = useState(false);
  const [pins, setPins] = useState<readonly BuildPin[]>([]);
  const [activePinId, setActivePinId] = useState<string | null>(null);
  const [beforeSnapshotUrl, setBeforeSnapshotUrl] = useState<string | null>(null);
  const [splitCompareOpen, setSplitCompareOpen] = useState(false);
  const [turntableActive, setTurntableActive] = useState(false);
  const [activeCameraPreset, setActiveCameraPreset] = useState<BuildCameraPreset | null>('iso');
  const pinCounterRef = useRef(0);
  const savedBodyAppearancesRef = useRef<Readonly<Record<string, Appearance>> | null>(null);

  useEffect(() => {
    if (Object.keys(render.appearances).length > 0) {
      savedBodyAppearancesRef.current = render.appearances;
    }
  }, [render.appearances]);

  const onTurntableChangeRef = useRef(onTurntableChange);
  onTurntableChangeRef.current = onTurntableChange;

  useEffect(() => {
    onTurntableChangeRef.current?.(turntableActive);
  }, [turntableActive]);

  useEffect(
    () => () => {
      onTurntableChangeRef.current?.(false);
    },
    [],
  );

  const bodiesSignature = useMemo(() => {
    if (bodies.length === 0) return '0';
    const first = bodies[0];
    const last = bodies[bodies.length - 1];
    const fMin = first.mesh.bounds.min;
    const fMax = first.mesh.bounds.max;
    const lMin = last.mesh.bounds.min;
    const lMax = last.mesh.bounds.max;
    return [
      bodies.length,
      first.key,
      last.key,
      fMin[0].toFixed(2), fMin[1].toFixed(2), fMin[2].toFixed(2),
      fMax[0].toFixed(2), fMax[1].toFixed(2), fMax[2].toFixed(2),
      lMin[0].toFixed(2), lMin[1].toFixed(2), lMin[2].toFixed(2),
      lMax[0].toFixed(2), lMax[1].toFixed(2), lMax[2].toFixed(2),
    ].join('|');
  }, [bodies]);

  const pendingAutoFrameRef = useRef(false);
  const prevBodiesSigRef = useRef(bodiesSignature);
  const onResetViewRef = useRef(onResetView);
  onResetViewRef.current = onResetView;
  const autoFrameRafRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (autoFrameRafRef.current != null) {
        window.cancelAnimationFrame(autoFrameRafRef.current);
        autoFrameRafRef.current = null;
      }
    },
    [],
  );

  useEffect(() => {
    if (prevBodiesSigRef.current === bodiesSignature) return;
    prevBodiesSigRef.current = bodiesSignature;
    if (!pendingAutoFrameRef.current || bodies.length === 0) return;
    pendingAutoFrameRef.current = false;
    if (autoFrameRafRef.current != null) {
      window.cancelAnimationFrame(autoFrameRafRef.current);
    }
    autoFrameRafRef.current = window.requestAnimationFrame(() => {
      autoFrameRafRef.current = window.requestAnimationFrame(() => {
        autoFrameRafRef.current = null;
        onResetViewRef.current();
      });
    });
  }, [bodies.length, bodiesSignature]);

  useEffect(
    () => () => {
      if (beforeSnapshotUrl && beforeSnapshotUrl.startsWith('blob:')) {
        URL.revokeObjectURL(beforeSnapshotUrl);
      }
    },
    [beforeSnapshotUrl],
  );

  const captureBefore = useCallback(async () => {
    const url = await onCaptureViewportPng();
    if (url) setBeforeSnapshotUrl(url);
  }, [onCaptureViewportPng]);

  const activePin = useMemo(
    () => pins.find(p => p.id === activePinId) ?? null,
    [pins, activePinId],
  );

  const handleToggleTurntable = useCallback(() => {
    setTurntableActive(prev => !prev);
  }, []);

  const handleSetCameraView = useCallback(
    (preset: BuildCameraPreset) => {
      setActiveCameraPreset(preset);
      onSetCameraView?.(preset);
    },
    [onSetCameraView],
  );

  const handleSelectLookPreset = useCallback(
    (preset: BuildLookPreset) => {
      void captureBefore();
      let sourceRender = render;
      if (preset === 'cad-clay') {
        if (Object.keys(render.appearances).length > 0) {
          savedBodyAppearancesRef.current = render.appearances;
        }
      } else if (Object.keys(render.appearances).length === 0) {
        if (savedBodyAppearancesRef.current && Object.keys(savedBodyAppearancesRef.current).length > 0) {
          sourceRender = {
            ...render,
            appearances: { ...savedBodyAppearancesRef.current },
          };
        } else if (currentBarocadSource) {
          const recompiled = compileBarocad(currentBarocadSource, 'LookRestore');
          if (recompiled.ok && recompiled.render?.bodyAppearances) {
            const { nextRender: restored } = applyBarocadRenderSpec(render, {
              bodyAppearances: recompiled.render.bodyAppearances,
            });
            sourceRender = { ...render, appearances: restored.appearances, materials: restored.materials };
            savedBodyAppearancesRef.current = restored.appearances;
          }
        }
      }
      const { nextRender } = applyBuildLookPreset(sourceRender, preset);
      if (preset !== 'cad-clay' && Object.keys(nextRender.appearances).length > 0) {
        savedBodyAppearancesRef.current = nextRender.appearances;
      }
      setLookPreset(preset);
      onCommitRender(nextRender);
      const lookLabelKey =
        preset === 'dark-rim'
          ? 'buildMode.look.darkRim'
          : preset === 'studio-white'
            ? 'buildMode.look.studioWhite'
            : preset === 'matte-black'
              ? 'buildMode.look.matteBlack'
              : 'buildMode.look.cadClay';
      recordVersionSnapshot({
        label: t('buildMode.version.lookUpdate', { look: t(lookLabelKey) }),
        doc,
        render: nextRender,
        bodyCount: bodies.length,
        barocadSource: currentBarocadSource,
        lookPreset: preset,
        mates: compiledMates,
        studies: compiledStudies,
      });
    },
    [
      bodies.length,
      captureBefore,
      compiledMates,
      compiledStudies,
      currentBarocadSource,
      doc,
      onCommitRender,
      recordVersionSnapshot,
      render,
      t,
    ],
  );

  const handleChangePartMaterial = useCallback(
    (bodyKey: string, presetId: BuildPartMaterialPresetId) => {
      void captureBefore();
      const nextRender = applyPartMaterialPreset(render, bodyKey, presetId);
      if (Object.keys(nextRender.appearances).length > 0) {
        savedBodyAppearancesRef.current = nextRender.appearances;
      }
      onCommitRender(nextRender);
      const partIdx = bodies.findIndex(b => b.key === bodyKey);
      const partName =
        doc.bodies?.[bodyKey]?.name?.trim()
        || t('buildMode.parts.fallbackName', { index: partIdx >= 0 ? partIdx + 1 : 1 });
      const opt = BUILD_PART_MATERIAL_PRESET_OPTIONS.find(o => o.id === presetId);
      const matLabel = opt ? t(opt.labelKey) : presetId;
      recordVersionSnapshot({
        label: t('buildMode.version.partMaterialUpdate', {
          part: partName,
          material: matLabel,
        }),
        doc,
        render: nextRender,
        bodyCount: bodies.length,
        barocadSource: currentBarocadSource,
        lookPreset,
        mates: compiledMates,
        studies: compiledStudies,
      });
    },
    [
      bodies,
      captureBefore,
      compiledMates,
      compiledStudies,
      currentBarocadSource,
      doc,
      lookPreset,
      onCommitRender,
      recordVersionSnapshot,
      render,
      t,
    ],
  );

  const handleSelectVariant = useCallback(
    (messageId: string, variant: BuildVariantCard) => {
      void captureBefore();
      const { nextRender } = applyBuildLookPreset(render, variant.lookPreset, variant.materialId);
      setLookPreset(variant.lookPreset);
      onCommitRender(nextRender);
      recordVersionSnapshot({
        label: variant.title,
        doc,
        render: nextRender,
        bodyCount: bodies.length,
        barocadSource: currentBarocadSource,
        lookPreset: variant.lookPreset,
        mates: compiledMates,
        studies: compiledStudies,
      });
      setMessages(prev =>
        prev.map(m => (m.id === messageId ? { ...m, activeVariantId: variant.id } : m)),
      );
    },
    [
      bodies.length,
      captureBefore,
      compiledMates,
      compiledStudies,
      currentBarocadSource,
      doc,
      onCommitRender,
      recordVersionSnapshot,
      render,
      setMessages,
    ],
  );

  const handleToggleCritiqueItem = useCallback(
    (messageId: string, itemId: string) => {
      setMessages(prev =>
        prev.map(m =>
          m.id !== messageId || !m.critiqueItems
            ? m
            : {
                ...m,
                critiqueItems: m.critiqueItems.map(i =>
                  i.id === itemId ? { ...i, checked: !i.checked } : i,
                ),
              },
        ),
      );
    },
    [setMessages],
  );

  const handleApplyCritique = useCallback(
    (messageId: string, items: readonly BuildCritiqueItem[]) => {
      void captureBefore();
      const { nextRender, diffs } = applyCritiqueItemsToRender(render, items);
      onCommitRender(nextRender);
      recordVersionSnapshot({
        label: t('buildMode.chat.critiqueTitle'),
        doc,
        render: nextRender,
        bodyCount: bodies.length,
        barocadSource: currentBarocadSource,
        lookPreset,
        mates: compiledMates,
        studies: compiledStudies,
      });
      setMessages(prev =>
        prev.map(m => (m.id === messageId ? { ...m, critiqueApplied: true, specDiffs: diffs } : m)),
      );
    },
    [
      bodies.length,
      captureBefore,
      compiledMates,
      compiledStudies,
      currentBarocadSource,
      doc,
      lookPreset,
      onCommitRender,
      recordVersionSnapshot,
      render,
      setMessages,
      t,
    ],
  );

  const handlePlacePin = useCallback((screenX: number, screenY: number) => {
    pinCounterRef.current += 1;
    const nextNumber = pinCounterRef.current;
    const nextPin: BuildPin = {
      id: `pin-${Date.now()}-${nextNumber}`,
      number: nextNumber,
      label: screenY < 0.38 ? 'Top Edge' : screenY > 0.65 ? 'Base Face' : 'Side Surface',
      screenX,
      screenY,
      worldHint: `${Math.round(screenX * 100)}%, ${Math.round(screenY * 100)}%`,
      createdAt: Date.now(),
    };
    setPins(prev => [...prev, nextPin]);
    setActivePinId(nextPin.id);
    setPinDropArmed(false);
  }, []);

  const handleToggleSplitCompare = useCallback(() => {
    if (splitCompareOpen) {
      setSplitCompareOpen(false);
      return;
    }
    if (beforeSnapshotUrl) {
      setSplitCompareOpen(true);
      return;
    }
    void onCaptureViewportPng().then(url => {
      if (url) {
        setBeforeSnapshotUrl(url);
        setSplitCompareOpen(true);
      }
    });
  }, [beforeSnapshotUrl, onCaptureViewportPng, splitCompareOpen]);

  const handleChangePartGroupMaterial = useCallback(
    (bodyKeys: readonly string[], presetId: BuildPartMaterialPresetId, groupLabel: string) => {
      if (bodyKeys.length === 0) return;
      void captureBefore();
      let nextRender = render;
      for (const key of bodyKeys) {
        nextRender = applyPartMaterialPreset(nextRender, key, presetId);
      }
      if (Object.keys(nextRender.appearances).length > 0) {
        savedBodyAppearancesRef.current = nextRender.appearances;
      }
      onCommitRender(nextRender);
      const opt = BUILD_PART_MATERIAL_PRESET_OPTIONS.find(o => o.id === presetId);
      const matLabel = opt ? t(opt.labelKey) : presetId;
      recordVersionSnapshot({
        label: t('buildMode.version.partMaterialUpdate', {
          part: `${groupLabel} (×${bodyKeys.length})`,
          material: matLabel,
        }),
        doc,
        render: nextRender,
        bodyCount: bodies.length,
        barocadSource: currentBarocadSource,
        lookPreset,
        mates: compiledMates,
        studies: compiledStudies,
      });
    },
    [
      bodies.length,
      captureBefore,
      compiledMates,
      compiledStudies,
      currentBarocadSource,
      doc,
      lookPreset,
      onCommitRender,
      recordVersionSnapshot,
      render,
      t,
    ],
  );

  const resetStageControls = useCallback(() => {
    pendingAutoFrameRef.current = false;
    savedBodyAppearancesRef.current = null;
    setPins([]);
    pinCounterRef.current = 0;
    setActivePinId(null);
    setSplitCompareOpen(false);
    setTurntableActive(false);
    setActiveCameraPreset('iso');
    setExplodePct(0);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === 'Escape' || event.key === 'Escape') {
        if (pinDropArmed) {
          event.preventDefault();
          setPinDropArmed(false);
        } else if (splitCompareOpen) {
          event.preventDefault();
          setSplitCompareOpen(false);
        }
        return;
      }
      const target = event.target as HTMLElement | null;
      if (
        target
        && (target.tagName === 'TEXTAREA' || target.tagName === 'INPUT' || target.isContentEditable)
      ) {
        return;
      }
      const mod = event.metaKey || event.ctrlKey;
      if (!mod) return;
      const isZ = event.code === 'KeyZ' || event.key.toLowerCase() === 'z';
      const isY = event.code === 'KeyY' || event.key.toLowerCase() === 'y';
      if (isZ && !event.shiftKey) {
        event.preventDefault();
        if (canUndo) onUndo();
      } else if ((isZ && event.shiftKey) || isY) {
        event.preventDefault();
        if (canRedo) onRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [canRedo, canUndo, onRedo, onUndo, pinDropArmed, splitCompareOpen]);

  return {
    lookPreset,
    setLookPreset,
    explodePct,
    setExplodePct,
    pinDropArmed,
    setPinDropArmed,
    pins,
    activePin,
    activePinId,
    setActivePinId,
    beforeSnapshotUrl,
    splitCompareOpen,
    turntableActive,
    setTurntableActive,
    activeCameraPreset,
    pendingAutoFrameRef,
    onResetViewRef,
    captureBefore,
    handleToggleTurntable,
    handleSetCameraView,
    handleSelectLookPreset,
    handleChangePartMaterial,
    handleChangePartGroupMaterial,
    handleSelectVariant,
    handleToggleCritiqueItem,
    handleApplyCritique,
    handlePlacePin,
    handleToggleSplitCompare,
    resetStageControls,
  };
}
