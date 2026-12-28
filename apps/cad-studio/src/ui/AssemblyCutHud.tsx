import type { PartInstance } from '@barocss/cad-model/doc';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ToolIconButton } from '@/components/ui/tool-button';
import { CUT_DIRS, CUT_TARGETS_REQUIRED, type CutAxis, type CutDraft } from '../app/assemblyCutDraft';
import { useStudioT } from '../i18n/StudioLocaleContext';
import { Icon } from './atoms';
import { FIELD, TICK } from './panelStyles';

const NUMBER_FIELD = 'h-7! w-20 min-w-0 px-2! text-right font-mono text-[12px]! bg-[var(--studio-field)] border-[var(--studio-border)]';
const AXIS_FIELD = 'h-7! w-14 min-w-0 px-1.5! text-right font-mono text-[12px]! bg-[var(--studio-field)] border-[var(--studio-border)]';
const SELECT_FIELD = 'h-7! w-full px-2! text-[12px]! font-medium bg-[var(--studio-field)] border-[var(--studio-border)]';

export function AssemblyCutHud({
  draft,
  instances,
  problem,
  onChange,
  onAddSelected,
  onApply,
  onCancel,
  onHelp,
}: {
  draft: CutDraft;
  instances: readonly PartInstance[];
  /** Why the draft is not a cut yet (plain words), or undefined. */
  problem: string | undefined;
  onChange(patch: Partial<CutDraft>): void;
  /** Add the parts selected in the Browser or the view to the parts to cut (the ones already there stay). */
  onAddSelected(): void;
  onApply(): void;
  onCancel(): void;
  onHelp?(): void;
}) {
  const t = useStudioT();
  const nameOf = (id: string) => instances.find(i => i.id === id)?.name ?? id;
  const set = <K extends keyof CutDraft>(k: K, v: CutDraft[K]) => onChange({ [k]: v } as Partial<CutDraft>);
  const title = draft.editing ? t('assemblyCut.editTitle', { id: draft.editing }) : t('assemblyCut.title');
  const num = (label: string, ariaLabel: string, k: 'radius' | 'w' | 'd' | 'depth') => (
    <label className={FIELD}>
      <span>{label}</span>
      <Input
        aria-label={ariaLabel}
        className={NUMBER_FIELD}
        type="number"
        step="any"
        value={draft[k]}
        onChange={e => set(k, e.target.value)}
      />
    </label>
  );

  return (
    <aside className="card props inspector-command-drawer" aria-label={title} data-inspector-command-card="assembly-cut">
      <div className="inspector-drawer-header" data-inspector-drawer-header="true">
        <Icon name="cad-subtract" small className="text-primary" />
        <span className="inspector-drawer-title">{title}</span>
        <span className="grow" />
        {onHelp && (
          <ToolIconButton
            size="tiny"
            aria-label={t('hud.helpAria')}
            title={t('hud.helpAria')}
            onClick={onHelp}
          >
            <Icon name="help" small />
          </ToolIconButton>
        )}
        <ToolIconButton
          size="tiny"
          aria-label={t('hud.closeAria')}
          title={t('hud.closeAria')}
          onClick={onCancel}
        >
          <Icon name="close" small />
        </ToolIconButton>
      </div>

      <div className="inspector-drawer-body" data-inspector-drawer-body="true">
        <label className={FIELD}>
          <span>{t('assemblyCut.profile')}</span>
          <Select value={draft.profile} onValueChange={next => set('profile', next as CutDraft['profile'])}>
            <SelectTrigger
              className={SELECT_FIELD}
              aria-label={t('assemblyCut.profile')}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); }}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="circle">{t('assemblyCut.circle')}</SelectItem>
              <SelectItem value="rectangle">{t('assemblyCut.rectangle')}</SelectItem>
            </SelectContent>
          </Select>
        </label>

        {draft.profile === 'circle'
          ? num(t('assemblyCut.radius'), t('assemblyCut.radius'), 'radius')
          : (
            <>
              {num(t('assemblyCut.width'), t('assemblyCut.width'), 'w')}
              {num(t('assemblyCut.depth'), t('assemblyCut.depth'), 'd')}
            </>
          )}

        <div className={FIELD}>
          <span>{t('assemblyCut.centre')}</span>
          <span className="flex gap-1">
            {(['X', 'Y', 'Z'] as const).map((axis, k) => (
              <Input
                key={axis}
                aria-label={t('assemblyCut.centreAxisAria', { axis })}
                className={AXIS_FIELD}
                type="number"
                step="any"
                value={draft.at[k]}
                onChange={e => set('at', draft.at.map((v, j) => (j === k ? e.target.value : v)) as CutDraft['at'])}
              />
            ))}
          </span>
        </div>

        <label className={FIELD}>
          <span>{t('assemblyCut.direction')}</span>
          <Select value={draft.dir} onValueChange={next => set('dir', next as CutAxis)}>
            <SelectTrigger
              className={SELECT_FIELD}
              aria-label={t('assemblyCut.direction')}
              onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation(); }}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {draft.dir === 'Custom' && <SelectItem value="Custom">{t('assemblyCut.customDir')}</SelectItem>}
              {(Object.keys(CUT_DIRS) as CutAxis[]).map(a => (
                <SelectItem key={a} value={a}>{a.replace('-', '−')}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </label>

        <div className={FIELD}>
          <span>{draft.through ? t('assemblyCut.extent') : t('assemblyCut.depth')}</span>
          <span className="flex items-center gap-1.5">
            {!draft.through && (
              <Input
                aria-label={t('assemblyCut.cutDepthAria')}
                className={NUMBER_FIELD}
                type="number"
                step="any"
                value={draft.depth}
                onChange={e => set('depth', e.target.value)}
              />
            )}
            <label className="flex items-center gap-1 text-[12px] text-foreground">
              <Checkbox
                className={TICK}
                aria-label={t('assemblyCut.through')}
                checked={draft.through}
                onChange={e => set('through', e.target.checked)}
              />
              {t('assemblyCut.through')}
            </label>
          </span>
        </div>

        <div className="flex flex-col gap-1" role="group" aria-label={t('assemblyCut.partsGroupAria')}>
          <div className="flex items-center justify-between text-[11px]">
            <span className="font-semibold uppercase tracking-[0.04em] text-muted-foreground">{t('assemblyCut.parts')}</span>
            <Button variant="ghost" size="xs" title={t('assemblyCut.addSelectedTip')} onClick={onAddSelected}>
              {t('assemblyCut.addSelected')}
            </Button>
          </div>
          <div className="flex flex-wrap gap-1">
            {draft.targets.length
              ? draft.targets.map(id => (
                <span key={id} className="pick-target-chip" data-target={id}>
                  <span className="truncate">{nameOf(id)}</span>
                  <ToolIconButton
                    size="tiny"
                    aria-label={t('assemblyCut.removeTargetAria', { name: nameOf(id) })}
                    onClick={() => set('targets', draft.targets.filter(item => item !== id))}
                  >
                    <Icon name="close" small />
                  </ToolIconButton>
                </span>
              ))
              : <span className="text-[11px] text-muted-foreground">{t('assemblyCut.partsEmpty')}</span>}
          </div>
        </div>

        <Collapsible>
          <CollapsibleTrigger className="flex w-full cursor-pointer items-center gap-1 bg-transparent p-0 text-left text-[11px] text-foreground hover:text-[var(--studio-accent-text)] [&[data-state=open]_.ui-icon]:rotate-90">
            <Icon name="chevron_right" small />
            {t('assemblyCut.details')}
          </CollapsibleTrigger>
          <CollapsibleContent className="flex flex-col gap-1.5 pt-1.5">
            <label className={FIELD}>
              <span>{t('assemblyCut.name')}</span>
              <Input
                aria-label={t('assemblyCut.cutNameAria')}
                className="h-7! w-full min-w-0 px-2! text-[12px]! bg-[var(--studio-field)] border-[var(--studio-border)]"
                type="text"
                maxLength={60}
                value={draft.name}
                onChange={e => set('name', e.target.value)}
              />
            </label>
            <div className="text-[11px] leading-relaxed text-muted-foreground">
              {draft.through ? t('assemblyCut.helpThrough') : t('assemblyCut.helpDepth')}{' '}
              {draft.profile === 'rectangle' ? `${t('assemblyCut.helpRectangle')} ` : ''}
              {t('assemblyCut.helpMatesKeep')}
            </div>
          </CollapsibleContent>
        </Collapsible>

        {problem && !(draft.targets.length === 0 && problem === CUT_TARGETS_REQUIRED) && (
          <div className="hud-error" data-severity="danger" role="alert">
            <div className="hud-error-head">
              <div className="hud-error-title">
                <Icon name="warning" small />
                <span>{problem}</span>
              </div>
            </div>
          </div>
        )}
      </div>

      <div className="inspector-drawer-footer" data-inspector-drawer-footer="true">
        <span className="grow" />
        <Button variant="secondary" onClick={onCancel}>{t('assemblyCut.cancel')}</Button>
        <Button variant="default" disabled={!!problem} onClick={onApply}>
          {draft.editing ? t('assemblyCut.apply') : t('assemblyCut.cut')}
        </Button>
      </div>
    </aside>
  );
}
