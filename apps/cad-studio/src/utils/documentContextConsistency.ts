export interface StudioDocumentDescriptor {
  readonly id: string;
  readonly title: string;
  readonly kind: 'part' | 'assembly' | 'drawing';
}

export interface SynchronizedDocumentChrome {
  readonly activeDocumentId: string;
  readonly headerTitle: string;
  readonly bomSourceDocumentId: string;
  readonly bomSourceLabel: string;
  readonly tabs: readonly {
    readonly id: string;
    readonly title: string;
    readonly kind: StudioDocumentDescriptor['kind'];
    readonly isActive: boolean;
    readonly ariaCurrent: 'page' | undefined;
  }[];
}

export function resolveSynchronizedDocumentChrome(
  documents: readonly StudioDocumentDescriptor[],
  activeDocumentId: string,
): SynchronizedDocumentChrome | null {
  const active = documents.find((doc) => doc.id === activeDocumentId);
  if (!active) return null;

  return {
    activeDocumentId: active.id,
    headerTitle: active.title,
    bomSourceDocumentId: active.id,
    bomSourceLabel: active.title,
    tabs: documents.map((doc) => ({
      id: doc.id,
      title: doc.title,
      kind: doc.kind,
      isActive: doc.id === active.id,
      ariaCurrent: doc.id === active.id ? 'page' : undefined,
    })),
  };
}
