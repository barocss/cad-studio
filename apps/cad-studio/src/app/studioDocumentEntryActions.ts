import type { MouseEvent } from 'react';
import { emptyDoc, type StudioDoc } from '@barocss/cad-model/doc';
import type { useWorkspaceModeExit } from '../ui/useWorkspaceModeExit';
import type { createDocumentReplacement } from './documentReplacement';
import type { StudioNotice } from './studioNotice';

export interface NewPartReplacementSnapshot {
  hadContent: boolean;
  fileName: string;
  preserveNotice: StudioNotice | null;
}

export function studioDocHasAuthoredContent(doc: StudioDoc): boolean {
  return (
    doc.nodes.length > 0 ||
    (doc.instances?.length ?? 0) > 0 ||
    (doc.direct?.objects.length ?? 0) > 0
  );
}

interface DocumentEntryOptions {
  sessionBlocked(operation: string): boolean;
  switchWhenReady: ReturnType<typeof useWorkspaceModeExit>['switchWhenReady'];
  replace: ReturnType<typeof createDocumentReplacement>;
  drafts: { cage(): object | null; feature(): object | null };
  template: { setFileName(name: string): void; fit(): void };
  versions: { open: boolean; toggle(): void; cancelCandidateReview(): void };
  beforeNewPart?(): NewPartReplacementSnapshot;
  onNewPartReplaced?(snapshot: NewPartReplacementSnapshot): void;
}

export function createStudioDocumentEntryActions({
  sessionBlocked,
  switchWhenReady,
  replace,
  drafts,
  template,
  versions,
  beforeNewPart,
  onNewPartReplaced,
}: DocumentEntryOptions) {
  return {
    newPart(event?: MouseEvent<HTMLButtonElement>) {
      if (sessionBlocked('starting a new part')) return;
      switchWhenReady(() => {
        const snapshot = beforeNewPart?.();
        if (!replace(emptyDoc(), 'new-part')) return;
        if (snapshot) onNewPartReplaced?.(snapshot);
      }, {
        event,
        readFeature: () => drafts.cage() ?? drafts.feature(),
        title: drafts.cage() ? 'Discard cage draft and start a new part?' : undefined,
      });
    },
    chooseTemplate(next: StudioDoc, focus: HTMLElement | null, title?: string) {
      if (sessionBlocked('starting from a template')) return;
      switchWhenReady(() => {
        if (!replace(next)) return;
        const cleanTitle = title?.trim();
        template.setFileName(cleanTitle && cleanTitle !== 'Blank part' ? cleanTitle : 'Untitled');
      }, { originFocus: focus });
    },
    toggleVersions() {
      if (sessionBlocked('opening the project')) return;
      if (versions.open) versions.cancelCandidateReview();
      versions.toggle();
    },
  };
}
