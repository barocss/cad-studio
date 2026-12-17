export type TreeNodeKind = 'body' | 'feature' | 'sketch' | 'component';

export interface TreeContextMenuItem {
  id: 'edit' | 'rename' | 'toggle-lock' | 'toggle-visibility' | 'delete';
  labelKey: string;
  disabled: boolean;
}

export function buildModelTreeContextMenu(
  nodeKind: TreeNodeKind,
  isLocked: boolean,
): TreeContextMenuItem[] {
  const canEdit = nodeKind === 'feature' || nodeKind === 'sketch' || nodeKind === 'body';

  return [
    {
      id: 'edit',
      labelKey: 'tree.menu.edit',
      disabled: !canEdit || isLocked,
    },
    {
      id: 'rename',
      labelKey: 'tree.menu.rename',
      disabled: false,
    },
    {
      id: 'toggle-lock',
      labelKey: isLocked ? 'tree.menu.unlock' : 'tree.menu.lock',
      disabled: false,
    },
    {
      id: 'toggle-visibility',
      labelKey: 'tree.menu.toggleVisibility',
      disabled: false,
    },
    {
      id: 'delete',
      labelKey: 'tree.menu.delete',
      disabled: isLocked,
    },
  ];
}
