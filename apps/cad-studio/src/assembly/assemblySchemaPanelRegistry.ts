export type AssemblySchemaSlot =
  | 'subassembly-nested'
  | 'design-table'
  | 'linked-design'
  | 'instance-mirror'
  | 'mate-connector'
  | 'replace-component';

export interface AssemblySchemaPanelEntry {
  id: AssemblySchemaSlot;
  surface: 'right-drawer' | 'bottom-dock';
  titleKey: string;
}

export const ASSEMBLY_SCHEMA_PANELS: readonly AssemblySchemaPanelEntry[] = [
  { id: 'subassembly-nested', surface: 'right-drawer', titleKey: 'assemble.schema.subassembly' },
  { id: 'design-table', surface: 'bottom-dock', titleKey: 'assemble.schema.designTable' },
  { id: 'linked-design', surface: 'right-drawer', titleKey: 'assemble.schema.linkedDesign' },
  { id: 'instance-mirror', surface: 'right-drawer', titleKey: 'assemble.schema.instanceMirror' },
  { id: 'mate-connector', surface: 'right-drawer', titleKey: 'assemble.schema.mateConnector' },
  { id: 'replace-component', surface: 'right-drawer', titleKey: 'assemble.schema.replaceComponent' },
];
