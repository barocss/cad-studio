export type MarkupStatus = 'open' | 'resolved';
export type MarkupFilter = 'all' | 'open' | 'resolved';
export type MbdAnnotationKind = 'datum' | 'fcf' | 'tolerance-dimension' | 'note';
export type ReviewLocale = 'en' | 'ko';

export interface CameraSnapshot {
  position: [number, number, number];
  target: [number, number, number];
  up: [number, number, number];
  zoom: number;
}

export interface SectionSnapshot {
  enabled: boolean;
  planeNormal?: [number, number, number];
  planeOffset?: number;
}

export interface ReviewMarkupPin {
  id: string;
  author: string;
  comment: string;
  status: MarkupStatus;
  anchor: [number, number, number];
  camera: CameraSnapshot;
  section: SectionSnapshot;
  createdAt: string;
}

export interface MbdAnnotationItem {
  id: string;
  kind: MbdAnnotationKind;
  planeId: string;
  label: string;
  offset2D: [number, number];
  visible: boolean;
}

export interface ReviewMarkupLabels {
  filterAll: string;
  filterOpen: string;
  filterResolved: string;
  datum: string;
  fcf: string;
  toleranceDimension: string;
  note: string;
}

const REVIEW_MARKUP_LABELS: Record<ReviewLocale, ReviewMarkupLabels> = {
  en: {
    filterAll: 'All',
    filterOpen: 'Open',
    filterResolved: 'Resolved',
    datum: 'Datum',
    fcf: 'Feature Control Frame',
    toleranceDimension: 'Tolerance Dimension',
    note: 'General Note',
  },
  ko: {
    filterAll: '전체',
    filterOpen: '미해결',
    filterResolved: '해결됨',
    datum: '데이텀',
    fcf: '기하공차 프레임',
    toleranceDimension: '공차 치수',
    note: '일반 노트',
  },
};

export function getReviewMarkupLabels(locale: ReviewLocale): ReviewMarkupLabels {
  return REVIEW_MARKUP_LABELS[locale];
}

export function createReviewMarkupPin(input: {
  id: string;
  author: string;
  comment: string;
  anchor: [number, number, number];
  camera: CameraSnapshot;
  section: SectionSnapshot;
  createdAt: string;
}): { pin: ReviewMarkupPin; recordsGeometryUndo: false } {
  return {
    pin: {
      id: input.id,
      author: input.author,
      comment: input.comment,
      status: 'open',
      anchor: [...input.anchor] as [number, number, number],
      camera: {
        position: [...input.camera.position] as [number, number, number],
        target: [...input.camera.target] as [number, number, number],
        up: [...input.camera.up] as [number, number, number],
        zoom: input.camera.zoom,
      },
      section: {
        enabled: input.section.enabled,
        planeNormal: input.section.planeNormal
          ? ([...input.section.planeNormal] as [number, number, number])
          : undefined,
        planeOffset: input.section.planeOffset,
      },
      createdAt: input.createdAt,
    },
    recordsGeometryUndo: false,
  };
}

export function restorePinSnapshot(pin: ReviewMarkupPin): {
  camera: CameraSnapshot;
  section: SectionSnapshot;
} {
  return {
    camera: {
      position: [...pin.camera.position] as [number, number, number],
      target: [...pin.camera.target] as [number, number, number],
      up: [...pin.camera.up] as [number, number, number],
      zoom: pin.camera.zoom,
    },
    section: {
      enabled: pin.section.enabled,
      planeNormal: pin.section.planeNormal
        ? ([...pin.section.planeNormal] as [number, number, number])
        : undefined,
      planeOffset: pin.section.planeOffset,
    },
  };
}

export function filterReviewMarkupPins(pins: ReviewMarkupPin[], filter: MarkupFilter): ReviewMarkupPin[] {
  if (filter === 'all') {
    return pins;
  }
  return pins.filter((pin) => pin.status === filter);
}

export function moveMbdAnnotation(
  items: MbdAnnotationItem[],
  itemId: string,
  nextOffset2D: [number, number],
): MbdAnnotationItem[] {
  return items.map((item) =>
    item.id === itemId
      ? { ...item, offset2D: [nextOffset2D[0], nextOffset2D[1]] }
      : item,
  );
}

export function deleteMbdAnnotation(items: MbdAnnotationItem[], itemId: string): MbdAnnotationItem[] {
  return items.filter((item) => item.id !== itemId);
}

export function toggleMbdKindVisibility(
  items: MbdAnnotationItem[],
  kind: MbdAnnotationKind,
  visible: boolean,
): MbdAnnotationItem[] {
  return items.map((item) => (item.kind === kind ? { ...item, visible } : item));
}
