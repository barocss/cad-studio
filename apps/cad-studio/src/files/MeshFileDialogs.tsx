import { useEffect, type ReactNode } from 'react';
import { fmt } from '@barocss/cad-model/doc';
import { MESH_UNITS, type MeshUnit } from '@barocss/cad-model/engine/meshImport';
import { Icon } from '../ui/atoms';
import { MeshRepairPanel } from '../ui/MeshRepairPanel';
import { computeMeshTriangleAreaMm2 } from '../ui/MeshToBrepConversionCard';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { MeshImportController } from './useMeshImport';

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
/** Existing unit and repair questions for an imported mesh. */
export function MeshFileDialogs({ controller, children }: { controller: MeshImportController; children?: ReactNode }) {
  const t = useStudioT();
  const { meshAsk, setMeshAsk, meshInUnit, openMesh, pinMeshAsGhostReference, repairAsk, setRepairAsk, stage,
    checkRepair, applyRepair, openMeshNode, removeRepair,
    highlightedDefectCategory, highlightedHoleIndex, toggleDefectCategory, toggleHoleHighlight } = controller;

  useEffect(() => {
    if (!meshAsk) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.code === 'Escape' || event.key === 'Escape') && !event.defaultPrevented) {
        event.preventDefault();
        setMeshAsk(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [meshAsk, setMeshAsk]);

  return <>
      {meshAsk && meshInUnit && <div className="toast card recovery" role="dialog" aria-modal="true" aria-label={t('mesh.import.unitsDialogAria')}>
        <Icon name="straighten" className="text-primary" />
        <div><div className="toast-title">{t('mesh.import.unitPromptTitle', { file: `${meshAsk.name}.${meshAsk.format.toLowerCase()}` })}</div>
          <div className="toast-hint">{t('mesh.import.unitPromptHint', { format: meshAsk.format, unit: meshAsk.unit, size: meshInUnit.size.map(fmt).join(' × ') })}</div>
          <div className="mt-1.5 mb-1">
            <Badge variant="secondary" className="text-[11px] font-medium text-foreground" data-ghost-import-exclusion-badge="true">
              {t('ghostRef.importExclusionBadge')}
            </Badge>
          </div>
          <div className="row-actions flex-wrap">
            <Select value={meshAsk.unit} onValueChange={v => setMeshAsk(m => m && { ...m, unit: v as MeshUnit })}>
              <SelectTrigger size="sm" className="min-w-[84px]" aria-label={t('mesh.import.unitSelectAria')}><SelectValue /></SelectTrigger>
              <SelectContent>{MESH_UNITS.map(u => <SelectItem key={u.value} value={u.value}>{u.label}</SelectItem>)}</SelectContent>
            </Select>
            <Button variant="default" size="sm" className="primary" onClick={() => void openMesh()}>{t('mesh.import.open')}</Button>
            <Button variant="secondary" size="sm" data-pin-ghost-reference="true" onClick={() => void pinMeshAsGhostReference()}>{t('ghostRef.pinAction')}</Button>
            <Button variant="outline" size="sm" onClick={() => setMeshAsk(null)}>{t('mesh.import.cancel')}</Button>
          </div></div>
      </div>}
      {children}
      {repairAsk && <MeshRepairPanel title={repairAsk.mode === 'import' ? t('mesh.import.needsRepairTitle', { file: `${repairAsk.name}${repairAsk.format ? `.${repairAsk.format.toLowerCase()}` : ''}` }) : `${t('mesh.repair.titlePrefix')} ${repairAsk.name}`}
        surfaceAreaMm2={computeMeshTriangleAreaMm2(repairAsk.positions, repairAsk.indices)}
        diagnosis={repairAsk.diagnosis} steps={repairAsk.steps} onSteps={steps => setRepairAsk(a => a && { ...a, steps, result: null })} report={repairAsk.result?.report ?? null} busy={stage !== null}
        onCheck={() => void checkRepair()} onApply={() => void applyRepair()}
        {...(repairAsk.diagnosis.closed ? { onAsIs: repairAsk.mode === 'import' ? () => void openMeshNode(repairAsk) : removeRepair } : {})}
        asIsLabel={repairAsk.mode === 'import' ? t('mesh.repair.openAsIs') : t('mesh.repair.removeRepair')}
        onCancel={() => setRepairAsk(null)}
        highlightedCategory={highlightedDefectCategory}
        highlightedHoleIndex={highlightedHoleIndex}
        onToggleCategory={toggleDefectCategory}
        onToggleHoleHighlight={toggleHoleHighlight} />}
  </>;
}
