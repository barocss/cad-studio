import type { MouseEvent } from 'react';
import type { StudioDoc } from '@barocss/cad-model/engine/doc';
import type { FriendlyError } from '@barocss/cad-model/engine/errors';
import type { BodyResult } from '@barocss/cad-model/engine/evaluate';
import { loadStudioLocale, t as translateStudioKey, type StudioI18nKey } from '../i18n/studioI18n';
import { instanceEvaluationSources, type InstanceEvaluationSource } from '../viewport/instanceEvaluation';
import {
  beginInPlace, editInPlaceRefusal, elsewhereOf, finishInPlace, inPlaceBlock, inPlaceContextCurrent, sessionChanged, stacksAfter,
  type AssemblySaved, type InPlaceSession, type PlacedContextEntry,
} from './editInPlace';

type SessionEvent = MouseEvent<HTMLButtonElement>;
type Stacks = Pick<AssemblySaved, 'undo' | 'redo'>;

/** Apply the edit-in-place transaction through the App's document and history owners. */
export function editInPlaceActions(options: {
  model: {
    doc: StudioDoc;
    bodies: readonly BodyResult[];
    instanceBodies: ReadonlyMap<string, PlacedContextEntry>;
    instanceSources?: ReadonlyMap<string, InstanceEvaluationSource>;
    fresh: boolean;
  };
  document: { read(): StudioDoc; beginOpen(): void; replace(next: StudioDoc): void };
  session: { current: InPlaceSession | null; read(): InPlaceSession | null; set(next: InPlaceSession | null): void;
    askDiscard: boolean; setAskDiscard(next: boolean): void };
  history: { current: AssemblySaved; setStacks(stacks: Stacks): void; setStatus(marker: number | null, dirty: boolean): void };
  work: { busy: boolean; toolOpen(): boolean; elsewhere(): Parameters<typeof elsewhereOf>[0] };
  ui: { notice(error: FriendlyError): void; entered(): void; returned(owner: string): void;
    workspaceExit: { hasDraft(): boolean; switchWhenReady(action: () => void, options: { event: SessionEvent; title: string }): void } };
}) {
  const { model, document, session, history, work, ui } = options;
  const msg = (key: StudioI18nKey, vars?: Record<string, string | number>) =>
    translateStudioKey(loadStudioLocale(), key, vars);

  const sessionBlocked = (doing: string) => {
    const why = inPlaceBlock(session.read(), doing);
    if (why) ui.notice({ title: msg('inPlace.notice.editingTitle'), hint: why, detail: '' });
    return !!why;
  };

  const startInPlace = (owner: string) => {
    const sources = model.instanceSources ?? instanceEvaluationSources(model.doc);
    const contextFresh = inPlaceContextCurrent(model.doc, owner, model.instanceBodies, sources);
    const why = editInPlaceRefusal(model.doc, owner, {
      session: !!(session.read() ?? session.current),
      working: work.busy || work.toolOpen(),
      fresh: model.fresh,
      contextFresh,
      elsewhere: elsewhereOf(work.elsewhere()),
    });
    if (why) { ui.notice({ title: msg('inPlace.notice.cannotEditNow'), hint: why, detail: '' }); return; }
    const next = beginInPlace(model.doc, owner, model.bodies, model.instanceBodies, history.current, sources);
    if (!next) return;
    document.beginOpen();
    document.replace(next.base);
    if (document.read() !== next.base) return;
    history.setStacks({ undo: [], redo: [] });
    session.set(next);
    session.setAskDiscard(false);
    ui.entered();
  };

  const leave = (current: InPlaceSession, next: StudioDoc, changed: boolean) => {
    document.beginOpen();
    document.replace(next);
    if (document.read() !== next) return false;
    history.setStacks(stacksAfter(current, changed));
    history.setStatus(changed ? null : current.saved.marker, changed || current.saved.dirty);
    session.set(null);
    session.setAskDiscard(false);
    ui.returned(current.owner);
    return true;
  };

  const finishInPlaceSession = () => {
    const current = session.read();
    if (!current) return;
    const why = editInPlaceRefusal(current.assembly, current.owner, { session: false, working: work.toolOpen(), fresh: model.fresh });
    if (why) { ui.notice({ title: msg('inPlace.notice.cannotFinishYet'), hint: why, detail: '' }); return; }
    const result = finishInPlace(current, document.read());
    if ('error' in result) {
      ui.notice({ title: msg('inPlace.notice.notTakenTitle'), hint: result.error, detail: msg('inPlace.notice.stillEditing') });
      return;
    }
    if (!leave(current, result.doc, result.changed)) return;
    if (result.held.length) {
      ui.notice({ title: result.held.length > 1 ? msg('inPlace.notice.looksHeldMany', { count: result.held.length }) : msg('inPlace.notice.looksHeldOne'),
        hint: result.held.map(look => look.problem).join(' '), detail: '' });
    } else if (result.problems?.length) {
      ui.notice({ title: result.problems.length > 1 ? msg('inPlace.notice.updatedWithConflictsMany', { name: current.name, count: result.problems.length }) : msg('inPlace.notice.updatedWithConflictsOne', { name: current.name }),
        hint: result.problems[0].reason, detail: '' });
    } else if (result.changed) {
      ui.notice({ title: msg('inPlace.notice.updatedTitle', { name: current.name }),
        hint: current.shared > 1 ? msg('inPlace.notice.updatedHintShared', { count: current.shared }) : msg('inPlace.notice.updatedHintSingle'),
        detail: '' });
    }
  };

  const cancelInPlaceSession = (event: SessionEvent) => {
    const current = session.read();
    if (!current) return;
    if (!session.askDiscard && ui.workspaceExit.hasDraft()) {
      ui.workspaceExit.switchWhenReady(() => {
        if (session.read() === current) leave(current, current.assembly, false);
      }, { event, title: msg('inPlace.notice.discardTitle') });
      return;
    }
    if (!session.askDiscard && sessionChanged(current, document.read())) {
      session.setAskDiscard(true);
      return;
    }
    leave(current, current.assembly, false);
  };

  return { sessionBlocked, startInPlace, finishInPlaceSession, cancelInPlaceSession };
}
