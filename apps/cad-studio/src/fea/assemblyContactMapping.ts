export type FeaContactKind = 'bonded' | 'sliding' | 'separation';

export interface AssemblyMateSummary {
  readonly id: string;
  readonly kind: string;
  readonly partA: string;
  readonly partB: string;
}

export interface FeaContactSpec {
  readonly mateId: string;
  readonly contactKind: FeaContactKind;
  readonly partA: string;
  readonly partB: string;
}

export interface AssemblyFeaConnectivity {
  readonly contacts: readonly FeaContactSpec[];
  readonly disconnectedPartIds: readonly string[];
  readonly isFullyConnected: boolean;
}

const BONDED_KINDS = new Set(['fastened', 'lock', 'coincident']);
const SLIDING_KINDS = new Set(['slot', 'path', 'cylindrical']);

/**
 * Translates an assembly mate kind into its corresponding FEA contact/connector type.
 */
export function translateMateToFeaContact(kind: string): FeaContactKind {
  const normalized = kind.trim().toLowerCase();
  if (BONDED_KINDS.has(normalized)) return 'bonded';
  if (SLIDING_KINDS.has(normalized)) return 'sliding';
  return 'separation';
}

/**
 * Builds FEA contact specs from assembly mates and flags any disconnected instances
 * that would float without load transfer in a multi-part analysis.
 */
export function buildAssemblyFeaConnectivity(
  instanceIds: readonly string[],
  mates: readonly AssemblyMateSummary[],
): AssemblyFeaConnectivity {
  const contacts: FeaContactSpec[] = mates.map(m => ({
    mateId: m.id,
    contactKind: translateMateToFeaContact(m.kind),
    partA: m.partA,
    partB: m.partB,
  }));

  const connected = new Set<string>();
  for (const mate of mates) {
    connected.add(mate.partA);
    connected.add(mate.partB);
  }

  const disconnectedPartIds = instanceIds.filter(id => !connected.has(id));
  return {
    contacts,
    disconnectedPartIds,
    isFullyConnected: disconnectedPartIds.length === 0,
  };
}
