import { useEffect, useLayoutEffect, useRef, useState, type MouseEventHandler, type PointerEventHandler } from 'react';
import { Button } from '@/components/ui/button';
import type { InPlaceSession } from '../app/editInPlace';
import { computeHistoryEditOverlayLayout, resolveHistoryEditKeyAction } from '../app/historyEditOverlayLayout';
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
  const cancelButtonRef = useRef<HTMLButtonElement>(null);
  const [overlayLayout, setOverlayLayout] = useState(() =>
    computeHistoryEditOverlayLayout({
      viewportHeightPx: typeof window !== 'undefined' ? window.innerHeight : 900,
      bottomTabBarHeightPx: 44,
    }),
  );
  useLayoutEffect(() => {
    const bar = status.current, stage = bar?.parentElement;
    if (!bar || !stage) return;
    const update = () => {
      const tabBar = document.querySelector('[data-history-tab-bar], .history-bar, .doc-tabs, .document-tab-strip');
      const tabBarHeight = tabBar instanceof HTMLElement ? tabBar.getBoundingClientRect().height : 44;
      setOverlayLayout(computeHistoryEditOverlayLayout({
        viewportHeightPx: window.innerHeight,
        bottomTabBarHeightPx: tabBarHeight,
      }));
      stage.style.setProperty('--in-place-status-bottom', `${bar.offsetTop + bar.offsetHeight}px`);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(bar);
    window.addEventListener('resize', update);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', update);
      stage.style.removeProperty('--in-place-status-bottom');
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)) {
        return;
      }
      if (resolveHistoryEditKeyAction(event.key, true) !== 'cancel-edit') return;
      event.preventDefault();
      if (askDiscard) {
        onKeepEditing();
      } else {
        cancelButtonRef.current?.click();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [askDiscard, onKeepEditing]);

  return <div ref={status} className="card in-place-bar" role="status" aria-label={t('inPlace.aria')}
    style={{ top: 'auto', bottom: `${overlayLayout.bottomOffsetPx}px`, zIndex: overlayLayout.zIndex }}>
    <span>{t('inPlace.editing', { name })}{shared > 1 ? t('inPlace.sharedBy', { count: shared }) : ''}</span>
    {askDiscard ? <>
      <span className="muted">{t('inPlace.discardQuestion')}</span>
      <Button size="sm" variant="default" onClick={onCancel}>{t('inPlace.discard')}</Button>
      <Button size="sm" variant="ghost" onClick={onKeepEditing}>{t('inPlace.keepEditing')}</Button>
    </> : <>
      <Button size="sm" variant="default" onClick={onFinish}>{t('inPlace.finish')}</Button>
      <Button ref={cancelButtonRef} size="sm" variant="ghost" onPointerDown={rememberFocus} onClick={onCancel}>{t('inPlace.cancel')}</Button>
    </>}
    <details className="in-place-details"><summary>{t('inPlace.details')}</summary>
      <div className="muted small">{shared > 1 ? t('inPlace.detailsBodyShared', { count: shared }) : t('inPlace.detailsBody')}</div>
    </details>
  </div>;
}
