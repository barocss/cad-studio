import { useLayoutEffect, useRef, type MouseEventHandler, type PointerEventHandler } from 'react';
import { Button } from '@/components/ui/button';
import type { InPlaceSession } from '../app/editInPlace';
import { useStudioT } from '../i18n/StudioLocaleContext';

interface InPlaceEditStatusProps {
  session: Pick<InPlaceSession, 'name' | 'shared'>;
  askDiscard: boolean;
  onFinish(): void;
  onCancel: MouseEventHandler<HTMLButtonElement>;
  onKeepEditing(): void;
  rememberFocus: PointerEventHandler<HTMLButtonElement>;
}

export function InPlaceEditStatus({ session, askDiscard, onFinish, onCancel, onKeepEditing, rememberFocus }: InPlaceEditStatusProps) {
  const t = useStudioT();
  const { name, shared } = session;
  const status = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const bar = status.current, stage = bar?.parentElement;
    if (!bar || !stage) return;
    const update = () => stage.style.setProperty('--in-place-status-bottom', `${bar.offsetTop + bar.offsetHeight}px`);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(bar);
    return () => {
      observer.disconnect();
      stage.style.removeProperty('--in-place-status-bottom');
    };
  }, []);

  return <div ref={status} className="card in-place-bar" role="status" aria-label={t('inPlace.aria')}>
    <span>{t('inPlace.editing', { name })}{shared > 1 ? t('inPlace.sharedBy', { count: shared }) : ''}</span>
    {askDiscard ? <>
      <span className="muted">{t('inPlace.discardQuestion')}</span>
      <Button size="sm" variant="default" onClick={onCancel}>{t('inPlace.discard')}</Button>
      <Button size="sm" variant="ghost" onClick={onKeepEditing}>{t('inPlace.keepEditing')}</Button>
    </> : <>
      <Button size="sm" variant="default" onClick={onFinish}>{t('inPlace.finish')}</Button>
      <Button size="sm" variant="ghost" onPointerDown={rememberFocus} onClick={onCancel}>{t('inPlace.cancel')}</Button>
    </>}
    <details className="in-place-details"><summary>{t('inPlace.details')}</summary>
      <div className="muted small">{shared > 1 ? t('inPlace.detailsBodyShared', { count: shared }) : t('inPlace.detailsBody')}</div>
    </details>
  </div>;
}
