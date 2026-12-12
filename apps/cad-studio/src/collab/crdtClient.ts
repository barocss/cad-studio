/**
 * Edge-safe Collaborative CAD CRDT Client (`src/collab/crdtClient.ts`).
 *
 * Implements the client-side Lamport-timestamped LWW-Element-Map CRDT replica and typed HTTP
 * client matching `barocss/cad-cloud` PR #9 (`/v1/collab/rooms`, `/ops`, `/state`).
 * Zero `node:*` imports — runs identically in browser, Tauri WebView, and Edge runtimes.
 */

export type CollabOpKind =
  | 'feature:upsert'
  | 'feature:delete'
  | 'parameter:set'
  | 'parameter:delete'
  | 'metadata:set'
  | 'presence:update';

export interface CollabPresencePayload {
  readonly displayName?: string;
  readonly color?: string;
  readonly cursor?: readonly [number, number, number] | null;
  readonly selectedIds?: readonly string[];
  readonly activeWorkspace?: string;
}

export interface CollabOperation {
  readonly opId: string;
  readonly actorId: string;
  readonly clock: number;
  readonly kind: CollabOpKind;
  readonly targetId?: string;
  readonly value?: unknown;
  readonly order?: number;
  readonly timestampMs: number;
}

export interface RecordedCollabOperation extends CollabOperation {
  readonly seq: number;
}

export interface CollaboratorPresence {
  readonly actorId: string;
  readonly displayName: string;
  readonly color: string;
  readonly cursor: readonly [number, number, number] | null;
  readonly selectedIds: readonly string[];
  readonly activeWorkspace: string | null;
  readonly clock: number;
  readonly updatedAtMs: number;
}

export interface MaterializedCollabDocument {
  readonly format: 'barocss-cad-part';
  readonly version: 1;
  readonly name: string;
  readonly units: string;
  readonly parameters: Readonly<Record<string, unknown>>;
  readonly features: readonly Readonly<Record<string, unknown>>[];
}

export interface CollabRoomSnapshot {
  readonly roomId: string;
  readonly organizationId: string;
  readonly name: string;
  readonly headClock: number;
  readonly serverSeq: number;
  readonly opCount: number;
  readonly document: MaterializedCollabDocument;
  readonly collaborators: readonly CollaboratorPresence[];
  readonly ops: readonly RecordedCollabOperation[];
  readonly createdAt: string;
  readonly updatedAt: string;
}

interface LwwRegister<T> {
  readonly value: T;
  readonly tombstone: boolean;
  readonly clock: number;
  readonly actorId: string;
  readonly opId: string;
  readonly order: number;
}

const DEFAULT_COLORS: readonly string[] = Object.freeze([
  '#38bdf8',
  '#34d399',
  '#f472b6',
  '#fbbf24',
  '#a78bfa',
  '#fb7185',
]);

function compareLwwStamp(
  a: { readonly clock: number; readonly actorId: string; readonly opId: string },
  b: { readonly clock: number; readonly actorId: string; readonly opId: string },
): number {
  if (a.clock !== b.clock) return a.clock - b.clock;
  if (a.actorId !== b.actorId) return a.actorId < b.actorId ? -1 : 1;
  if (a.opId !== b.opId) return a.opId < b.opId ? -1 : 1;
  return 0;
}

function defaultColorForActor(actorId: string): string {
  let hash = 2166136261;
  for (let i = 0; i < actorId.length; i++) {
    hash ^= actorId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return DEFAULT_COLORS[(hash >>> 0) % DEFAULT_COLORS.length];
}

/**
 * Local Lamport-timestamped LWW-Element-Map CRDT replica for offline-first & real-time collaborative CAD editing.
 * Commutative, associative, and idempotent: any two replicas applying the same operation set in any order
 * (even with duplicates or conflicting edits) converge to a byte-identical materialized CAD document.
 */
export class LocalCadCrdtReplica {
  readonly actorId: string;
  private clock = 0;
  private seqCounter = 0;
  private readonly seenOpIds = new Set<string>();
  private readonly features = new Map<string, LwwRegister<Readonly<Record<string, unknown>>>>();
  private readonly parameters = new Map<string, LwwRegister<unknown>>();
  private readonly metadata = new Map<string, LwwRegister<string>>();
  private readonly presence = new Map<string, CollaboratorPresence>();
  private readonly pendingOutbox: CollabOperation[] = [];

  constructor(actorId: string, initialName = 'Untitled Part', initialUnits = 'mm') {
    this.actorId = actorId;
    this.metadata.set('name', { value: initialName, tombstone: false, clock: 0, actorId: '', opId: '', order: 0 });
    this.metadata.set('units', { value: initialUnits, tombstone: false, clock: 0, actorId: '', opId: '', order: 0 });
  }

  getClock(): number {
    return this.clock;
  }

  private nextOp(
    kind: CollabOpKind,
    targetId: string | undefined,
    value: unknown,
    order?: number,
  ): CollabOperation {
    this.clock += 1;
    this.seqCounter += 1;
    const op: CollabOperation = Object.freeze({
      opId: `${this.actorId}:${this.clock}:${this.seqCounter}`,
      actorId: this.actorId,
      clock: this.clock,
      kind,
      ...(targetId !== undefined ? { targetId } : {}),
      ...(value !== undefined ? { value } : {}),
      ...(order !== undefined ? { order } : {}),
      timestampMs: Date.now(),
    });
    this.applyOp(op);
    this.pendingOutbox.push(op);
    return op;
  }

  upsertFeature(featureId: string, feature: Readonly<Record<string, unknown>>, order = 0): CollabOperation {
    return this.nextOp('feature:upsert', featureId, { id: featureId, ...feature }, order);
  }

  deleteFeature(featureId: string): CollabOperation {
    return this.nextOp('feature:delete', featureId, undefined);
  }

  setParameter(name: string, value: unknown): CollabOperation {
    return this.nextOp('parameter:set', name, value);
  }

  deleteParameter(name: string): CollabOperation {
    return this.nextOp('parameter:delete', name, undefined);
  }

  setMetadata(key: 'name' | 'units', value: string): CollabOperation {
    return this.nextOp('metadata:set', key, value);
  }

  updatePresence(payload: CollabPresencePayload): CollabOperation {
    return this.nextOp('presence:update', this.actorId, payload);
  }

  /** Apply a single remote or local CRDT operation (idempotent & commutative). */
  applyOp(op: CollabOperation): boolean {
    if (this.seenOpIds.has(op.opId)) return false;
    this.seenOpIds.add(op.opId);
    if (op.clock > this.clock) this.clock = op.clock;

    const stamp = { clock: op.clock, actorId: op.actorId, opId: op.opId };

    switch (op.kind) {
      case 'feature:upsert': {
        if (!op.targetId || typeof op.value !== 'object' || op.value === null) return false;
        const prev = this.features.get(op.targetId);
        if (!prev || compareLwwStamp(stamp, prev) > 0) {
          this.features.set(op.targetId, {
            value: Object.freeze({ ...(op.value as Record<string, unknown>), id: op.targetId }),
            tombstone: false,
            clock: op.clock,
            actorId: op.actorId,
            opId: op.opId,
            order: op.order ?? prev?.order ?? 0,
          });
        }
        return true;
      }
      case 'feature:delete': {
        if (!op.targetId) return false;
        const prev = this.features.get(op.targetId);
        if (!prev || compareLwwStamp(stamp, prev) > 0) {
          this.features.set(op.targetId, {
            value: prev?.value ?? Object.freeze({ id: op.targetId }),
            tombstone: true,
            clock: op.clock,
            actorId: op.actorId,
            opId: op.opId,
            order: prev?.order ?? 0,
          });
        }
        return true;
      }
      case 'parameter:set': {
        if (!op.targetId) return false;
        const prev = this.parameters.get(op.targetId);
        if (!prev || compareLwwStamp(stamp, prev) > 0) {
          this.parameters.set(op.targetId, {
            value: op.value,
            tombstone: false,
            clock: op.clock,
            actorId: op.actorId,
            opId: op.opId,
            order: 0,
          });
        }
        return true;
      }
      case 'parameter:delete': {
        if (!op.targetId) return false;
        const prev = this.parameters.get(op.targetId);
        if (!prev || compareLwwStamp(stamp, prev) > 0) {
          this.parameters.set(op.targetId, {
            value: undefined,
            tombstone: true,
            clock: op.clock,
            actorId: op.actorId,
            opId: op.opId,
            order: 0,
          });
        }
        return true;
      }
      case 'metadata:set': {
        if ((op.targetId !== 'name' && op.targetId !== 'units') || typeof op.value !== 'string') return false;
        const prev = this.metadata.get(op.targetId);
        if (!prev || compareLwwStamp(stamp, prev) > 0) {
          this.metadata.set(op.targetId, {
            value: op.value,
            tombstone: false,
            clock: op.clock,
            actorId: op.actorId,
            opId: op.opId,
            order: 0,
          });
        }
        return true;
      }
      case 'presence:update': {
        const payload = (typeof op.value === 'object' && op.value !== null ? op.value : {}) as CollabPresencePayload;
        const prev = this.presence.get(op.actorId);
        if (!prev || op.clock >= prev.clock) {
          this.presence.set(op.actorId, Object.freeze({
            actorId: op.actorId,
            displayName: payload.displayName ?? prev?.displayName ?? op.actorId,
            color: payload.color ?? prev?.color ?? defaultColorForActor(op.actorId),
            cursor: payload.cursor !== undefined ? payload.cursor : (prev?.cursor ?? null),
            selectedIds: payload.selectedIds ? [...payload.selectedIds] : (prev?.selectedIds ?? []),
            activeWorkspace: payload.activeWorkspace !== undefined ? payload.activeWorkspace : (prev?.activeWorkspace ?? null),
            clock: op.clock,
            updatedAtMs: op.timestampMs,
          }));
        }
        return true;
      }
    }
  }

  applyOps(ops: readonly CollabOperation[]): number {
    let applied = 0;
    for (const op of ops) {
      if (this.applyOp(op)) applied += 1;
    }
    return applied;
  }

  drainOutbox(): readonly CollabOperation[] {
    if (this.pendingOutbox.length === 0) return Object.freeze([]);
    const batch = this.pendingOutbox.splice(0, this.pendingOutbox.length);
    return Object.freeze(batch);
  }

  getCollaborators(): readonly CollaboratorPresence[] {
    return Object.freeze(
      [...this.presence.values()].sort((a, b) => (a.actorId < b.actorId ? -1 : a.actorId > b.actorId ? 1 : 0)),
    );
  }

  /** Materialize deterministic canonical CAD document state from current LWW registers. */
  materialize(): MaterializedCollabDocument {
    const paramEntries = [...this.parameters.entries()]
      .filter(([, reg]) => !reg.tombstone)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const parameters: Record<string, unknown> = {};
    for (const [k, reg] of paramEntries) parameters[k] = reg.value;

    const features = [...this.features.entries()]
      .filter(([, reg]) => !reg.tombstone)
      .sort(([idA, a], [idB, b]) => (a.order !== b.order ? a.order - b.order : idA < idB ? -1 : idA > idB ? 1 : 0))
      .map(([, reg]) => reg.value);

    return Object.freeze({
      format: 'barocss-cad-part',
      version: 1,
      name: this.metadata.get('name')?.value ?? 'Untitled Part',
      units: this.metadata.get('units')?.value ?? 'mm',
      parameters: Object.freeze(parameters),
      features: Object.freeze(features),
    });
  }
}

export interface CadCloudCollabClientOptions {
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly fetchImpl?: typeof fetch;
}

/** Typed HTTP client speaking `barocss/cad-cloud` `/v1/collab/rooms` endpoints. */
export class CadCloudCollabClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;
  private readonly fetchImpl: typeof fetch;

  constructor(options: CadCloudCollabClientOptions) {
    this.baseUrl = options.baseUrl.replace(/\/+$/, '');
    this.apiKey = options.apiKey;
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  private headers(): Record<string, string> {
    return {
      'content-type': 'application/json',
      authorization: `Bearer ${this.apiKey}`,
    };
  }

  async createRoom(input: { readonly roomId?: string; readonly name?: string; readonly document?: Partial<MaterializedCollabDocument> }): Promise<CollabRoomSnapshot> {
    const res = await this.fetchImpl(`${this.baseUrl}/v1/collab/rooms`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify(input),
    });
    if (!res.ok) throw new Error(`Collab createRoom failed (${res.status})`);
    return (await res.json()) as CollabRoomSnapshot;
  }

  async pushOps(roomId: string, ops: readonly CollabOperation[]): Promise<CollabRoomSnapshot> {
    const res = await this.fetchImpl(`${this.baseUrl}/v1/collab/rooms/${encodeURIComponent(roomId)}/ops`, {
      method: 'POST',
      headers: this.headers(),
      body: JSON.stringify({ ops }),
    });
    if (!res.ok) throw new Error(`Collab pushOps failed (${res.status})`);
    return (await res.json()) as CollabRoomSnapshot;
  }

  async pullState(roomId: string, sinceClock = 0, sinceSeq = 0): Promise<CollabRoomSnapshot> {
    const qs = new URLSearchParams();
    if (sinceClock > 0) qs.set('since', String(sinceClock));
    if (sinceSeq > 0) qs.set('sinceSeq', String(sinceSeq));
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    const res = await this.fetchImpl(`${this.baseUrl}/v1/collab/rooms/${encodeURIComponent(roomId)}/state${suffix}`, {
      method: 'GET',
      headers: this.headers(),
    });
    if (!res.ok) throw new Error(`Collab pullState failed (${res.status})`);
    return (await res.json()) as CollabRoomSnapshot;
  }

  async syncReplica(roomId: string, replica: LocalCadCrdtReplica, sinceSeq = 0): Promise<CollabRoomSnapshot> {
    const outbox = replica.drainOutbox();
    const snapshot = outbox.length > 0
      ? await this.pushOps(roomId, outbox)
      : await this.pullState(roomId, 0, sinceSeq);
    replica.applyOps(snapshot.ops);
    return snapshot;
  }
}
