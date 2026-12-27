import { useCallback, useEffect, useMemo, useState, type MutableRefObject } from 'react';
import { emptyDoc, type RenderSettings, type StudioDoc } from '@barocss/cad-model/doc';
import type {
  BarocadFlexPipeSpec,
  BarocadGearInstanceSpec,
  BarocadInstanceSpec,
  BarocadMateSpec,
  BarocadStudySpec,
} from '../barocadCompiler';
import { registerDocGearMetadata } from '../barocadRuntimeWiring';
import type {
  BuildLookPreset,
  BuildTranslateFn,
  BuildVersionSnapshot,
} from '../buildModeTypes';
import {
  appendVersionSnapshot,
  createInitialVersionSnapshot,
  findVersionSnapshotById,
} from '../BuildPartsAndVersionsPopover';

export interface RecordVersionSnapshotInput {
  readonly label: string;
  readonly doc: StudioDoc;
  readonly render: RenderSettings;
  readonly bodyCount: number;
  readonly barocadSource?: string | null;
  readonly lookPreset?: BuildLookPreset;
  readonly mates?: readonly BarocadMateSpec[];
  readonly studies?: readonly BarocadStudySpec[];
  readonly gears?: readonly BarocadGearInstanceSpec[];
  readonly flexPipes?: readonly BarocadFlexPipeSpec[];
  readonly instances?: readonly BarocadInstanceSpec[];
}

export interface UseBuildVersionHistoryOptions {
  readonly doc: StudioDoc;
  readonly render: RenderSettings;
  readonly bodyCount: number;
  readonly compiledGears?: readonly BarocadGearInstanceSpec[];
  readonly compiledFlexPipes?: readonly BarocadFlexPipeSpec[];
  readonly compiledInstances?: readonly BarocadInstanceSpec[];
  readonly pendingAutoFrameRef: MutableRefObject<boolean>;
  readonly onResetViewRef: MutableRefObject<() => void>;
  readonly onCommitDoc: (nextDoc: StudioDoc) => void;
  readonly onCommitRender: (nextRender: RenderSettings) => void;
  readonly onSetLookPreset: (preset: BuildLookPreset) => void;
  readonly onSetCurrentBarocadSource: (source: string | null) => void;
  readonly onSyncCompiledMatesAndStudies: (
    mates: readonly BarocadMateSpec[],
    studies: readonly BarocadStudySpec[],
    gears?: readonly BarocadGearInstanceSpec[],
    flexPipes?: readonly BarocadFlexPipeSpec[],
    instances?: readonly BarocadInstanceSpec[],
  ) => void;
  readonly onShowAllParts: () => void;
  readonly onNotify: (title: string, hint: string) => void;
  readonly t: BuildTranslateFn;
}

export function useBuildVersionHistory({
  doc,
  render,
  bodyCount,
  compiledGears,
  compiledFlexPipes,
  compiledInstances,
  pendingAutoFrameRef,
  onResetViewRef,
  onCommitDoc,
  onCommitRender,
  onSetLookPreset,
  onSetCurrentBarocadSource,
  onSyncCompiledMatesAndStudies,
  onShowAllParts,
  onNotify,
  t,
}: UseBuildVersionHistoryOptions) {
  const [historyVersion, setHistoryVersion] = useState(1);
  const [versionSnapshots, setVersionSnapshots] = useState<readonly BuildVersionSnapshot[]>(() => [
    createInitialVersionSnapshot({
      doc,
      render,
      bodyCount,
      label: t('buildMode.version.initial'),
      lookPreset: 'dark-rim',
    }),
  ]);
  const [activeVersionId, setActiveVersionId] = useState<string>('');

  useEffect(() => {
    if (
      bodyCount > 0
      && versionSnapshots.length === 1
      && versionSnapshots[0]?.versionNumber === 1
      && versionSnapshots[0]?.bodyCount === 0
    ) {
      setVersionSnapshots(prev =>
        prev.length === 1 && prev[0]?.versionNumber === 1 && prev[0]?.bodyCount === 0
          ? [{ ...prev[0], doc, render, bodyCount }]
          : prev,
      );
    }
  }, [bodyCount, doc, render, versionSnapshots]);

  const activeSnapshot = useMemo(
    () =>
      (activeVersionId ? findVersionSnapshotById(versionSnapshots, activeVersionId) : null)
      ?? versionSnapshots[versionSnapshots.length - 1]
      ?? null,
    [activeVersionId, versionSnapshots],
  );
  const effectiveActiveVersionId = activeSnapshot?.id ?? null;
  const activeVersionNumber = activeSnapshot?.versionNumber ?? Math.max(1, historyVersion);

  const recordVersionSnapshot = useCallback(
    (input: RecordVersionSnapshotInput) => {
      const withGears =
        input.gears !== undefined || !compiledGears || compiledGears.length === 0
          ? input
          : { ...input, gears: compiledGears };
      const withFlex =
        withGears.flexPipes !== undefined || !compiledFlexPipes || compiledFlexPipes.length === 0
          ? withGears
          : { ...withGears, flexPipes: compiledFlexPipes };
      const mergedInput =
        withFlex.instances !== undefined || !compiledInstances || compiledInstances.length === 0
          ? withFlex
          : { ...withFlex, instances: compiledInstances };
      setVersionSnapshots(prev => {
        const next = appendVersionSnapshot(prev, mergedInput);
        const newest = next[next.length - 1];
        if (newest) setActiveVersionId(newest.id);
        return next;
      });
      setHistoryVersion(v => v + 1);
    },
    [compiledFlexPipes, compiledGears, compiledInstances],
  );

  const handleRestoreVersion = useCallback(
    (snapshotId: string) => {
      const snap = findVersionSnapshotById(versionSnapshots, snapshotId);
      if (!snap) return;
      setActiveVersionId(snap.id);
      pendingAutoFrameRef.current = true;
      const restoredDoc: StudioDoc = { ...snap.doc, render: snap.render };
      registerDocGearMetadata(restoredDoc, snap.gears);
      onCommitDoc(restoredDoc);
      onCommitRender(snap.render);
      if (snap.lookPreset) onSetLookPreset(snap.lookPreset);
      onSetCurrentBarocadSource(snap.barocadSource);
      onSyncCompiledMatesAndStudies(
        snap.mates ?? [],
        snap.studies ?? [],
        snap.gears ?? [],
        snap.flexPipes ?? [],
        snap.instances ?? [],
      );
      onShowAllParts();
      window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => {
          onResetViewRef.current();
        });
      });
      onNotify(
        t('buildMode.versionPill', { version: snap.versionNumber }),
        t('buildMode.version.restoredToast', { version: snap.versionNumber, label: snap.label }),
      );
    },
    [
      onCommitDoc,
      onCommitRender,
      onNotify,
      onResetViewRef,
      onSetCurrentBarocadSource,
      onSetLookPreset,
      onShowAllParts,
      onSyncCompiledMatesAndStudies,
      pendingAutoFrameRef,
      t,
      versionSnapshots,
    ],
  );

  const resetVersionHistory = useCallback(() => {
    setHistoryVersion(1);
    const seed = createInitialVersionSnapshot({
      doc: emptyDoc(),
      render,
      bodyCount: 0,
      label: t('buildMode.version.initial'),
      lookPreset: 'dark-rim',
    });
    setVersionSnapshots([seed]);
    setActiveVersionId(seed.id);
  }, [render, t]);

  return {
    historyVersion,
    setHistoryVersion,
    versionSnapshots,
    activeVersionId: effectiveActiveVersionId,
    activeVersionNumber,
    recordVersionSnapshot,
    handleRestoreVersion,
    resetVersionHistory,
  };
}
