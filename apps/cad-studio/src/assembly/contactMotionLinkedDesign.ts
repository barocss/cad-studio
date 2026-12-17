export interface ContactSetEntry {
  id: string;
  mode: 'pair' | 'all';
  partIds: string[];
  active: boolean;
}

export interface MotionTraceSample {
  timeSec: number;
  x: number;
  y: number;
  z: number;
  speedMmPerSec: number;
}

export interface LinkedComponentRef {
  instanceId: string;
  sourceDocId: string;
  linkedVersion: number;
  latestVersion: number;
  linked: boolean;
  bomPartNumber: string;
  displayName: string;
  jointRefIds: string[];
}

export function createContactSet(id: string, partIds: string[]): ContactSetEntry {
  const unique = Array.from(new Set(partIds));
  return {
    id,
    mode: unique.length === 0 ? 'all' : 'pair',
    partIds: unique,
    active: true,
  };
}

export function isPartPairInContactSet(set: ContactSetEntry, partA: string, partB: string): boolean {
  if (!set.active || partA === partB) {
    return false;
  }
  if (set.mode === 'all') {
    return true;
  }
  return set.partIds.includes(partA) && set.partIds.includes(partB);
}

export function exportMotionTraceCsv(samples: MotionTraceSample[]): string {
  const header = 'timeSec,x,y,z,speedMmPerSec';
  const rows = samples.map((s) => `${s.timeSec},${s.x},${s.y},${s.z},${s.speedMmPerSec}`);
  return [header, ...rows].join('\n');
}

export function convertMotionTraceToPolyline(samples: MotionTraceSample[]): Array<[number, number, number]> {
  return samples.map((s) => [s.x, s.y, s.z]);
}

export function isLinkedComponentOutOfDate(ref: LinkedComponentRef): boolean {
  return ref.linked && ref.latestVersion > ref.linkedVersion;
}

export function updateLinkedComponent(ref: LinkedComponentRef): LinkedComponentRef {
  if (!ref.linked) {
    return ref;
  }
  return {
    ...ref,
    linkedVersion: Math.max(ref.linkedVersion, ref.latestVersion),
  };
}

export function breakLinkPreserveMetadata(ref: LinkedComponentRef): LinkedComponentRef {
  return {
    ...ref,
    linked: false,
    jointRefIds: [...ref.jointRefIds],
  };
}
