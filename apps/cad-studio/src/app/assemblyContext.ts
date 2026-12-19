import {
  resolveWorkspaceEmptyStateCopy,
  type EmptyStateLocale,
  type EmptyWorkspaceKind,
  type WorkspaceEmptyStateCopy,
} from '../utils/assemblyEmptyStateCopy';

export {
  resolveWorkspaceEmptyStateCopy,
  type EmptyStateLocale,
  type EmptyWorkspaceKind,
  type WorkspaceEmptyStateCopy,
};

export type AssemblyContextMode = 'part' | 'assembly' | 'edit-in-place';

export interface AssemblyContextInput {
  readonly workspace: string;
  readonly partCount: number;
  readonly mateCount: number;
  readonly inPlaceSession: { readonly name: string; readonly shared?: number } | null;
}

export interface AssemblyContextState {
  readonly mode: AssemblyContextMode;
  /** Whether design domain tabs (Solid/Surface/Mesh/etc.) should be expanded by default. */
  readonly showDesignDomains: boolean;
  /** Whether the assembly command rail is active. */
  readonly showAssembleRail: boolean;
  /** Whether surrounding assembly bodies should remain ghosted for reference. */
  readonly ghostSurroundingParts: boolean;
  /** Persistent banner shown while editing a part inside an assembly. */
  readonly bannerLabel: string | null;
  /** Single-line context summary (e.g., "Assembly · 3 parts · 2 mates"). */
  readonly contextSummary: string;
  readonly canFinishInPlace: boolean;
  readonly canCancelInPlace: boolean;
}

function pluralize(count: number, singular: string, plural = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

/**
 * Resolves explicit separation between Assembly context and Part Design (or Edit-in-Place) context:
 * - In `assembly` mode: design domain tabs stay collapsed by default and the assembly rail leads.
 * - In `edit-in-place` mode: design domain tabs expand, surrounding parts stay ghosted, and a
 *   persistent banner surfaces the active part name with one-click Finish / Cancel return actions.
 * - Outside assembly workspaces (`part` mode): design domains remain expanded as usual.
 */
export function resolveAssemblyContext(input: AssemblyContextInput): AssemblyContextState {
  const partCount = Math.max(0, Math.floor(input.partCount));
  const mateCount = Math.max(0, Math.floor(input.mateCount));
  const isAssemblyWorkspace = input.workspace === 'assemble' || input.workspace === 'assembly';

  if (input.inPlaceSession) {
    const partName = input.inPlaceSession.name.trim() || 'Part';
    const sharedCount = input.inPlaceSession.shared ?? 1;
    const sharedNote = sharedCount > 1 ? ` · shared by ${sharedCount}` : '';
    return {
      mode: 'edit-in-place',
      showDesignDomains: true,
      showAssembleRail: false,
      ghostSurroundingParts: true,
      bannerLabel: `Editing part: ${partName}${sharedNote}`,
      contextSummary: `Editing part: ${partName}${sharedNote} · ${pluralize(partCount, 'part')}`,
      canFinishInPlace: true,
      canCancelInPlace: true,
    };
  }

  if (isAssemblyWorkspace) {
    return {
      mode: 'assembly',
      showDesignDomains: false,
      showAssembleRail: true,
      ghostSurroundingParts: false,
      bannerLabel: null,
      contextSummary: `Assembly · ${pluralize(partCount, 'part')} · ${pluralize(mateCount, 'mate')}`,
      canFinishInPlace: false,
      canCancelInPlace: false,
    };
  }

  return {
    mode: 'part',
    showDesignDomains: true,
    showAssembleRail: false,
    ghostSurroundingParts: false,
    bannerLabel: null,
    contextSummary: 'Part design',
    canFinishInPlace: false,
    canCancelInPlace: false,
  };
}
