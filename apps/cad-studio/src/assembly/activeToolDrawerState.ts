export type AssemblyDrawerId =
  | 'properties'
  | 'library'
  | 'mates'
  | 'joints'
  | 'steps'
  | 'measure'
  | 'bom'
  | 'display';

export function resolveActiveToolDrawer(
  current: AssemblyDrawerId,
  event: { type: 'open'; drawer: AssemblyDrawerId } | { type: 'escape' } | { type: 'close-steps' },
): AssemblyDrawerId {
  if (event.type === 'escape' || event.type === 'close-steps') {
    return 'properties';
  }
  return event.drawer === current ? 'properties' : event.drawer;
}
