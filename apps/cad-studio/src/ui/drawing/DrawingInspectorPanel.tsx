import { memo, type ReactNode } from 'react';
import { useStudioT } from '../../i18n/StudioLocaleContext';
import type { StudioI18nKey } from '../../i18n/studioI18n';
import { DrawingInspectorTabs } from './DrawingInspectorTabs';
import type { DrawingInspectorTabId, DrawingSelectionIdentity } from './inspectorTabState';

const MemoDrawingInspectorTabs = memo(DrawingInspectorTabs);

export const DRAWING_INSPECTOR_ROLE_KEY: Readonly<Record<DrawingInspectorTabId, StudioI18nKey>> = Object.freeze({
  sheet: 'drawing.inspector.role.sheet',
  inspect: 'drawing.inspector.role.inspect',
  checks: 'drawing.inspector.role.checks',
  export: 'drawing.inspector.role.export',
});

export interface DrawingInspectorPanelProps {
  readonly activeTab: DrawingInspectorTabId;
  readonly onSelectTab: (tab: DrawingInspectorTabId) => void;
  readonly selection: DrawingSelectionIdentity;
  readonly issueCount: number;
  readonly activePanel: ReactNode;
  readonly referenceInspectionMessage?: string | null;
}

/**
 * Modular right-side inspector for the Draw workspace (#1000).
 * Separates the inspector shell, localized tab-role descriptions, and reference preview banner
 * out of DrawingWorkspace.tsx while preserving 4-tab role boundaries (sheet/inspect/checks/export).
 */
export const DrawingInspectorPanel = memo(function DrawingInspectorPanel({
  activeTab,
  onSelectTab,
  selection,
  issueCount,
  activePanel,
  referenceInspectionMessage,
}: DrawingInspectorPanelProps) {
  const t = useStudioT();
  return (
    <aside
      className="card dw-panel"
      data-focus-scope="inspector"
      data-drawing-inspector-panel="true"
      aria-label={t('drawing.inspector.aria')}
    >
      {referenceInspectionMessage && (
        <div role="status" aria-label="Reference preview" className="mb-2">
          {referenceInspectionMessage}
        </div>
      )}
      <div
        className="mb-1.5 text-[10.5px] leading-snug text-muted-foreground"
        data-drawing-inspector-role={activeTab}
      >
        {t(DRAWING_INSPECTOR_ROLE_KEY[activeTab])}
      </div>
      <MemoDrawingInspectorTabs
        activeTab={activeTab}
        onSelectTab={onSelectTab}
        selection={selection}
        issueCount={issueCount}
        activePanel={activePanel}
      />
    </aside>
  );
});
