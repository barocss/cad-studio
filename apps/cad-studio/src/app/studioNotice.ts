import type { Command } from '@barocss/cad-model/app';
import type { StudioDoc } from '@barocss/cad-model/doc';
import type { FriendlyError } from '@barocss/cad-model/engine';

/** Notice ownership stays with App; controllers may only publish or retire their own notice. */
export type StudioNotice = FriendlyError & {
  action?: { label: string; run(): void };
  bodyCopy?: true;
  inputPick?: Command;
  /** True when the armed `inputPick` command requires multiple targets (plain click toggles/accumulates without Shift, #1169). */
  inputPickMulti?: boolean;
  /** A refusal about the exact draft that attempted Finish. */
  sketchGeneration?: number;
  /** A document-scoped open/import notice cleared when another document replaces it. */
  documentOpen?: true;
  /** Optional auto-dismiss delay (ms) for transient status/history replay notices (#440). */
  autoDismissMs?: number;
  documentSource?: { doc: StudioDoc; name?: string; evaluated?: StudioDoc; placed?: { view: StudioDoc; workerSession: number } };
};

/** Retire one controller's exact notice without dismissing a newer or unrelated alert. */
export function retireStudioNotice(current: StudioNotice | null, owned: FriendlyError): StudioNotice | null {
  return current === owned ? null : current;
}

/** Retire a previous document's open/import notice without dismissing newer or unrelated alerts. */
export function retireDocumentOpenNotice(current: StudioNotice | null): StudioNotice | null {
  return current?.documentOpen ? null : current;
}
