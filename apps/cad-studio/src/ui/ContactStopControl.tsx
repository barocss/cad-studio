import type { ChangeEvent, KeyboardEvent } from 'react';
import type { StudioDoc } from '@barocss/cad-model/doc';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Icon } from './atoms';
import { formatContactStopBadge } from '../viewport/gizmoContactStop';
import type { ContactStopController } from '../viewport/useContactStopController';
import {
  getDocumentContactSetsSummary,
  setDocumentContactAllComponents,
  toggleDocumentContactSets,
} from '../app/v0524DocumentStates';
import { useStudioT } from '../i18n/StudioLocaleContext';

const SEG_ACTIVE =
  'border border-primary/70 bg-primary/20 text-[var(--studio-accent-text)] font-semibold hover:bg-primary/25';
const SEG_IDLE =
  'border border-transparent bg-transparent text-muted-foreground hover:bg-secondary/70 hover:text-foreground font-medium';

function keepToggleKeys(event: KeyboardEvent<HTMLButtonElement>) {
  if (event.key === ' ' || event.key === 'Enter') event.stopPropagation();
}

/**
 * Viewport bottom-right toolbar chip for toggling Collision-Aware Contact Stop
 * and setting minimum clearance margin (mm).
 */
export function ContactStopToolbarChip({
  controller,
  doc,
  onCommitDoc,
}: {
  controller: ContactStopController;
  doc?: StudioDoc;
  onCommitDoc?: (next: StudioDoc) => void;
}) {
  const t = useStudioT();
  const { enabled, clearanceMm, toggle, setClearanceMm } = controller;
  const hasAssemblyInstances = Boolean(doc?.instances && doc.instances.length > 0);
  const contactSummary = doc && hasAssemblyInstances ? getDocumentContactSetsSummary(doc) : null;
  const onClearanceChange = (event: ChangeEvent<HTMLInputElement>) => {
    const raw = event.currentTarget.value;
    setClearanceMm(raw === '' ? 0 : Number(raw));
  };
  return (
    <div className={'contact-stop-group' + (enabled ? ' on' : '')} role="group" aria-label="Contact Stop">
      <Button
        size="sm"
        variant={enabled ? 'default' : 'secondary'}
        className={'chip snap contact-stop-toggle' + (enabled ? ' on' : '')}
        aria-label="Contact Stop"
        aria-pressed={enabled}
        data-contact-stop={enabled ? 'on' : 'off'}
        data-tip={t('contactStop.tip')}
        data-tip-desc={t('contactStop.tipDesc')}
        onKeyDown={keepToggleKeys}
        onClick={toggle}
      >
        <Icon name="gesture" small />
        Contact Stop
      </Button>
      {enabled && (
        <label className="contact-stop-clearance" title="Minimum clearance margin (mm)">
          <span className="sr">Contact clearance (mm)</span>
          <input
            type="number"
            min={0}
            step={0.5}
            aria-label="Contact clearance (mm)"
            data-contact-clearance="toolbar"
            className="contact-stop-clearance-input mono"
            value={String(clearanceMm)}
            onChange={onClearanceChange}
            onKeyDown={event => event.stopPropagation()}
          />
          <span className="contact-stop-clearance-unit mono">mm</span>
        </label>
      )}
      {doc && onCommitDoc && contactSummary && (
        <div
          className="flex flex-wrap items-center gap-1 rounded-md border border-border/70 bg-background/60 px-1.5 py-0.5"
          role="group"
          aria-label={t('v0524.contactSets.title')}
          data-assembly-contact-sets="true"
        >
          <Button
            type="button"
            size="xs"
            variant="ghost"
            aria-pressed={contactSummary.enabled}
            data-contact-sets-toggle={contactSummary.enabled ? 'on' : 'off'}
            className={`h-6 rounded px-1.5 text-[11.5px] ${contactSummary.enabled ? SEG_ACTIVE : SEG_IDLE}`}
            onKeyDown={keepToggleKeys}
            onClick={() => {
              const res = toggleDocumentContactSets(doc, !contactSummary.enabled, { clearanceMm });
              onCommitDoc(res.doc);
            }}
          >
            {contactSummary.enabled ? t('v0524.contactSets.disable') : t('v0524.contactSets.enable')}
          </Button>
          {contactSummary.enabled && (
            <>
              <div className="grid grid-cols-2 gap-0.5 rounded border border-border/70 bg-background/80 p-0.5">
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  aria-pressed={contactSummary.allComponents}
                  data-contact-sets-scope="all"
                  className={`h-5 rounded px-1.5 text-[11px] ${contactSummary.allComponents ? SEG_ACTIVE : SEG_IDLE}`}
                  onClick={() => onCommitDoc(setDocumentContactAllComponents(doc, true).doc)}
                >
                  {t('v0524.contactSets.allComponents')}
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  aria-pressed={!contactSummary.allComponents}
                  data-contact-sets-scope="pairs"
                  className={`h-5 rounded px-1.5 text-[11px] ${!contactSummary.allComponents ? SEG_ACTIVE : SEG_IDLE}`}
                  onClick={() => onCommitDoc(setDocumentContactAllComponents(doc, false).doc)}
                >
                  {t('v0524.contactSets.selectedPairs')}
                </Button>
              </div>
              <span className="font-mono text-[11px] text-muted-foreground" data-contact-sets-pairs={contactSummary.resolvedPairs.length}>
                {t('v0524.contactSets.activePairs', { count: contactSummary.resolvedPairs.length })}
              </span>
            </>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Inline Move HUD control row showing Contact Stop toggle, clearance margin input,
 * and live contact readout badge when stopped against a wall or part.
 */
export function ContactStopHudRow({ controller }: { controller: ContactStopController }) {
  const { enabled, clearanceMm, feedback, toggle, setClearanceMm } = controller;
  const onClearanceChange = (event: ChangeEvent<HTMLInputElement>) => {
    const raw = event.currentTarget.value;
    setClearanceMm(raw === '' ? 0 : Number(raw));
  };
  return (
    <div className="contact-stop-hud" role="group" aria-label="Move contact stop">
      <div className="contact-stop-hud-row">
        <span className="contact-stop-hud-label">Contact Stop</span>
        <Button
          size="sm"
          variant={enabled ? 'default' : 'ghost'}
          className={'contact-stop-hud-btn' + (enabled ? ' on' : '')}
          aria-pressed={enabled}
          data-hud-contact-stop={enabled ? 'on' : 'off'}
          onKeyDown={keepToggleKeys}
          onClick={toggle}
        >
          {enabled ? 'On' : 'Off'}
        </Button>
      </div>
      {enabled && (
        <label className="field contact-stop-hud-clearance">
          <span>Clearance</span>
          <span className="num">
            <span className="num-box">
              <Input
                className="h-[26px]! w-full px-1.5! pr-7! text-xs! font-medium [font-family:var(--mono)] bg-[var(--bg)] focus-visible:ring-1 focus-visible:ring-primary"
                type="number"
                min={0}
                step={0.5}
                aria-label="Clearance"
                data-contact-clearance="hud"
                value={String(clearanceMm)}
                onChange={onClearanceChange}
                onKeyDown={event => event.stopPropagation()}
              />
              <em>mm</em>
            </span>
          </span>
        </label>
      )}
      {enabled && feedback && (
        <div
          className={'contact-stop-hud-status' + (feedback.initiallyPenetrating ? ' overlap' : '')}
          role="status"
          data-hud-contact-status="stopped"
        >
          <span className="contact-stop-hud-dot" aria-hidden="true" />
          <span className="mono">{formatContactStopBadge(feedback)}</span>
        </div>
      )}
    </div>
  );
}
