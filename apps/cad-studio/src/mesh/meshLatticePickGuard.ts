export type PickIntentMode =
  | 'default'
  | 'mesh-lattice-fill'
  | 'mesh-repair'
  | 'edit-fillet';

export interface BodyPickEvent {
  bodyId: string;
  hasAssociatedFilletFeature: boolean;
  isHollowBody?: boolean;
}

export type RoutedPickAction =
  | { target: 'mesh-lattice-fill'; bodyId: string; requiresHollowWarning: boolean }
  | { target: 'mesh-repair'; bodyId: string }
  | { target: 'edit-fillet'; bodyId: string }
  | { target: 'select-body'; bodyId: string };

export function routeViewportBodyPick(
  activeMode: PickIntentMode,
  event: BodyPickEvent,
): RoutedPickAction {
  if (activeMode === 'mesh-lattice-fill') {
    return {
      target: 'mesh-lattice-fill',
      bodyId: event.bodyId,
      requiresHollowWarning: event.isHollowBody === false,
    };
  }
  if (activeMode === 'mesh-repair') {
    return { target: 'mesh-repair', bodyId: event.bodyId };
  }
  if (activeMode === 'edit-fillet' || event.hasAssociatedFilletFeature) {
    return { target: 'edit-fillet', bodyId: event.bodyId };
  }
  return { target: 'select-body', bodyId: event.bodyId };
}
