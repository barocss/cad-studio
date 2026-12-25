import { useState } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { BodyResult } from '@barocss/cad-model/engine';
import { materialIdOf } from '@barocss/cad-model/app';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { BODY_SELECTION_QUERY_MAX, bodySelectionQuery, type BodySelectionMaterial } from '../app/bodySelectionQuery';
import { useStudioT } from '../i18n/StudioLocaleContext';

/** Transient property review. Selection is an explicit capability, never a live filter. */
export function BodySelectionQuery({ doc, bodies, owner, blocked, onSelect }: {
  doc: StudioDoc; bodies: readonly BodyResult[]; owner: object; blocked: string | null;
  onSelect(indices: number[], owner: object): boolean;
}) {
  const t = useStudioT();
  const [name, setName] = useState('');
  const [material, setMaterial] = useState<BodySelectionMaterial>({ kind: 'any' });
  const [reviewed, setReviewed] = useState(owner);
  const [feedback, setFeedback] = useState('');
  const stale = reviewed !== owner;
  const result = bodySelectionQuery(doc, bodies, { name, material });
  const ids = [...new Set(bodies.map(b => materialIdOf(doc, b)).filter((id): id is string => typeof id === 'string'))].sort();
  if (material.kind === 'id' && !ids.includes(material.id)) ids.push(material.id);
  const value = material.kind === 'id' ? `id:${material.id}` : material.kind;
  const changed = () => { setReviewed(owner); setFeedback(''); };
  const resultReasonText = result.reasonCode === 'too-long'
    ? t('tree.query.reason.tooLong', { max: BODY_SELECTION_QUERY_MAX })
    : result.reasonCode === 'choose-material'
      ? t('tree.query.reason.chooseMaterial')
      : result.reasonCode === 'empty-query'
        ? t('tree.query.reason.emptyQuery')
        : result.reasonCode === 'no-matches'
          ? t('tree.query.reason.noMatches')
          : result.reason;
  return (
    <details className="small" onPointerDown={event => { if (blocked) event.preventDefault(); }} onKeyDown={event => event.stopPropagation()} onKeyUp={event => event.stopPropagation()}>
      <summary>{t('tree.selectByProperties')}</summary>
      <div className="mt-1.5 flex flex-col gap-1.5">
        <label className="field">
          <span>{t('tree.bodyNameContains')}</span>
          <Input
            aria-label={t('tree.bodyNameContains')}
            disabled={!!blocked}
            maxLength={BODY_SELECTION_QUERY_MAX}
            value={name}
            onChange={event => { setName(event.target.value); changed(); }}
          />
        </label>
        <div className="field">
          <span>{t('tree.bodyMaterial')}</span>
          <Select
            disabled={!!blocked}
            value={value}
            onValueChange={v => {
              setMaterial(v === 'any' ? { kind: 'any' } : v === 'unspecified' ? { kind: 'unspecified' } : { kind: 'id', id: v.slice(3) });
              changed();
            }}
          >
            <SelectTrigger size="sm" aria-label="Body material" className="h-7 text-[12px]">
              <SelectValue>
                {value === 'any' ? t('tree.any') : value === 'unspecified' ? t('tree.unspecified') : value.slice(3)}
              </SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="any">{t('tree.any')}</SelectItem>
              <SelectItem value="unspecified">{t('tree.unspecified')}</SelectItem>
              {ids.map(id => <SelectItem key={id} value={`id:${id}`}>{id}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
        <p className="muted m-0 text-[11px] leading-snug">{t('tree.query.hint')}</p>
        <div role="status" aria-label="Body query results" className="text-[11.5px] text-foreground/90">
          {blocked ? t('tree.query.unavailable', { reason: blocked }) : stale ? t('tree.query.stale') : resultReasonText ?? t('tree.query.matchCount', { count: result.matches.length })}
        </div>
        {!blocked && !stale && result.matches.length > 0 && (
          <ul className="m-0 list-disc pl-4 text-[11.5px] text-foreground/85">
            {result.matches.map(match => <li key={`${match.index}:${match.key}`}>{match.name} · {match.materialId ?? t('tree.unspecified')}</li>)}
          </ul>
        )}
        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
          {stale && <Button type="button" size="xs" variant="secondary" disabled={!!blocked} onClick={changed}>{t('tree.query.refreshMatches')}</Button>}
          <Button
            type="button"
            size="xs"
            variant="default"
            disabled={!!blocked || stale || result.reason !== null}
            title={blocked || stale || result.reason !== null ? (blocked || result.reason || t('tree.selectMatchesDisabled')) : t('tree.selectMatches')}
            onClick={() => {
              if (blocked || stale || result.reason !== null) return;
              setFeedback(onSelect(result.matches.map(match => match.index), owner) ? t('tree.query.selectedBodies', { count: result.matches.length }) : t('tree.query.stale'));
            }}
          >
            {t('tree.selectMatches')}
          </Button>
          <Button type="button" size="xs" variant="secondary" disabled={!!blocked} onClick={() => { setName(''); setMaterial({ kind: 'any' }); changed(); }}>
            {t('tree.clearQuery')}
          </Button>
        </div>
        {feedback && !stale && !blocked && <p role="status" className="m-0 text-[11.5px] text-foreground">{feedback}</p>}
      </div>
    </details>
  );
}
