import { useSyncExternalStore } from 'react';

export type SixDofConnectionState = 'idle' | 'connecting' | 'connected' | 'error';

export interface SixDofRuntimeStatus {
  readonly active: boolean;
  readonly connectionState: SixDofConnectionState;
  readonly activeTransport: 'webhid' | 'openaxis' | null;
  readonly deviceCount: number;
  readonly activeDeviceName: string | null;
}

const INITIAL_STATUS: SixDofRuntimeStatus = Object.freeze({
  active: false,
  connectionState: 'idle',
  activeTransport: null,
  deviceCount: 0,
  activeDeviceName: null,
});

let currentStatus: SixDofRuntimeStatus = INITIAL_STATUS;
let pairWebHidHandler: (() => Promise<number>) | null = null;
const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

export function publishSixDofRuntimeStatus(next: SixDofRuntimeStatus): void {
  currentStatus = next;
  emit();
}

export function registerSixDofWebHidRequester(handler: (() => Promise<number>) | null): void {
  pairWebHidHandler = handler;
}

export async function requestSixDofWebHidPairing(): Promise<number> {
  if (!pairWebHidHandler) return 0;
  return pairWebHidHandler();
}

export function getSixDofRuntimeStatus(): SixDofRuntimeStatus {
  return currentStatus;
}

export function subscribeSixDofRuntimeStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSixDofRuntimeStatus(): SixDofRuntimeStatus {
  return useSyncExternalStore(
    subscribeSixDofRuntimeStatus,
    getSixDofRuntimeStatus,
    () => INITIAL_STATUS,
  );
}
