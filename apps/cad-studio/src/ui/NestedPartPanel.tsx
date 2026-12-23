import { InstanceField } from './InstancePanel';
import { useStudioT } from '../i18n/StudioLocaleContext';
import type { PartInstance } from '@barocss/cad-model/doc';
import type { Evaluate } from '@barocss/cad-model/chat';
import { fmt, type StudioDoc } from '@barocss/cad-model/doc';
import { Button } from '@/components/ui/button';
import type { NestedCard } from '../assembly/nestedSelection';
import { NestedRequirementReadout, type AttachFaceDiagnosis } from './NestedRequirementReadout';

/** A part inside a sub-assembly (roadmap 10 ②c), read only: its path, bodies, definition and placement in its sub-assembly. */
export function NestedPartPanel({ card, doc, evaluate, onAttachFaceDiagnosis, onEditHostInPlace, placement }: {
  card: NestedCard; doc: StudioDoc; evaluate?: Evaluate; onAttachFaceDiagnosis?: AttachFaceDiagnosis;
  onEditHostInPlace?(): void;
  placement?: { leaf: PartInstance; change(field: 'position' | 'rotation', axis: number, value: number): void };
}) {
  const t = useStudioT();
  const num = (v: readonly number[]) => v.map(x => fmt(Math.round(x * 1000) / 1000)).join(', ');
  return (
    <aside className="card props" aria-label={t('nestedPart.panelAria')}>
      <div className="card-title">{t('nestedPart.heading')}</div>
      <div className="kv">{t('nestedPart.part')} <b>{card.title}</b></div>
      <div className="kv">{t('nestedPart.path')} <b data-testid="nested-path">{card.path}</b></div>
      <div className="kv">{t('nestedPart.bodies')} <b>{card.pending || card.unavailable ? '…' : card.bodies}</b></div>
      {card.unavailable && <div className="kv muted small" role="status">{t('nestedPart.unavailable')}</div>}
      {!card.pending && <div className="kv">{t('nestedPart.volume')} <b>{card.volume === null ? '…' : `${fmt(Math.round(card.volume))} mm³`}</b></div>}
      {!card.pending && card.worldBounds && (
        <>
          <div className="kv">{t('nestedPart.bounds')} <b>{[0, 1, 2].map(k => fmt(Math.round((card.worldBounds!.max[k] - card.worldBounds!.min[k]) * 100) / 100)).join(' × ')} mm</b></div>
          <div className="kv muted small">{t('nestedPart.world')} <b>X {fmt(Math.round(card.worldBounds.min[0] * 100) / 100)}..{fmt(Math.round(card.worldBounds.max[0] * 100) / 100)} · Y {fmt(Math.round(card.worldBounds.min[1] * 100) / 100)}..{fmt(Math.round(card.worldBounds.max[1] * 100) / 100)} · Z {fmt(Math.round(card.worldBounds.min[2] * 100) / 100)}..{fmt(Math.round(card.worldBounds.max[2] * 100) / 100)}</b></div>
        </>
      )}
      {card.part ? <>
        <div className="kv">{t('nestedPart.definition')} <b>{t('nestedPart.rev', { id: card.part.id, rev: card.part.rev })}</b></div>
        {card.part.source && <div className="kv muted small">{t('nestedPart.fromSource', { source: card.part.source })}</div>}
      </> : <div className="kv">{t('nestedPart.definition')} <b>{t('nestedPart.itsOwn')}</b></div>}
      {card.hasRequirements && evaluate && <NestedRequirementReadout doc={doc} part={card.path} evaluate={evaluate} onAttachFaceDiagnosis={onAttachFaceDiagnosis} />}
      <div className="card-title" style={{ marginTop: 8 }}>{t('nestedPart.placedIn', { target: card.placement.in.toUpperCase() })}</div>
      {placement ? (['position', 'rotation'] as const).map(field => <div key={field}>
        <div className="card-title">{field === 'position' ? t('nestedPart.positionMm') : t('nestedPart.rotationDeg')}</div>
        {['X', 'Y', 'Z'].map((axis, i) => <InstanceField key={axis} owner={placement.leaf} label={field === 'position' ? axis : t('nestedPart.rotateAxis', { axis })}
          value={placement.leaf[field][i]} onCommit={value => placement.change(field, i, Number(value))} />)}
      </div>) : <><div className="kv">{t('nestedPart.positionMm')} <b>{num(card.placement.position)}</b></div>
      <div className="kv">{t('nestedPart.rotationDeg')} <b>{num(card.placement.rotation)}</b></div></>}
      {onEditHostInPlace && <div className="row-actions" style={{ display: 'flex', gap: 6, marginTop: 6 }}>
        <Button size="sm" variant="secondary" onClick={onEditHostInPlace}>{t('nestedPart.editInPlace', { name: card.host.name })}</Button>
      </div>}
      {!placement && <div className="kv muted small">{t('nestedPart.notEditedDirectly', { name: card.host.name })}</div>}
    </aside>
  );
}
