import type { ReactNode } from 'react';
import { ToolIconButton } from '@/components/ui/tool-button';
import type { Recovery } from '../app/recovery';
import type { StudioNotice } from '../app/studioNotice';
import { Icon } from './atoms';

import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { isFacetedMeshDiagnostic } from './threadClearancePresets';
interface StudioNoticeStackProps {
  recovery: Pick<Recovery, 'savedAt' | 'fileName'> | null;
  notice: StudioNotice | null;
  restoreRecovery(): void;
  discardRecovery(): void;
  dismissNotice?(): void;
  onConvertMeshToCad?(): void;
  children: ReactNode;
}

export function StudioNoticeStack({ recovery, notice, restoreRecovery, discardRecovery, dismissNotice, onConvertMeshToCad, children }: StudioNoticeStackProps) {
  const showConvertMeshCta = Boolean(notice && !notice.action && onConvertMeshToCad && isFacetedMeshDiagnostic(notice));
  return <div className="toast-stack">
    {recovery && <div className="toast card recovery" role="dialog" aria-label="Recover unsaved work">
      <Icon name="history" className="accent" />
      <div>
        <div className="toast-title">Unsaved work from {new Date(recovery.savedAt).toLocaleString()}</div>
        <div className="toast-hint">“{recovery.fileName}” was not saved. Restore it, or discard the copy.</div>
        <div className="row-actions">
          <Button variant="default" size="sm" className="primary" onClick={restoreRecovery}>Restore</Button>
          <Button variant="outline" size="sm" onClick={discardRecovery}>Discard</Button>
        </div>
      </div>
    </div>}
    {children}
    {notice && <div className="toast card" role="alert">
      <Icon name="info" className="accent" />
      <div>
        <div className="toast-title">{notice.title}</div>
        <div className="toast-hint">{notice.hint}</div>
        {notice.detail && (
          <Collapsible>
            <CollapsibleTrigger asChild>
              <Button type="button" variant="ghost" size="xs" className="mt-1 h-5 px-1 text-[10.5px] text-muted-foreground">
                Details
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <code className="mt-1 block break-all text-[10.5px]">{notice.detail}</code>
            </CollapsibleContent>
          </Collapsible>
        )}
        {notice.action && <div className="row-actions"><Button variant="outline" size="sm" onClick={notice.action.run}>{notice.action.label}</Button></div>}
        {showConvertMeshCta && (
          <div className="row-actions">
            <Button
              type="button"
              variant="default"
              size="sm"
              data-convert-mesh-cta="true"
              onClick={() => {
                dismissNotice?.();
                onConvertMeshToCad?.();
              }}
            >
              Convert Mesh to CAD
            </Button>
          </div>
        )}
      </div>
      {dismissNotice && <ToolIconButton aria-label="Dismiss" onClick={dismissNotice}><Icon name="close" small /></ToolIconButton>}
    </div>}
  </div>;
}
