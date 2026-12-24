export const isPointCloudFile = (name: string) => /\.(ply|xyz|csv|pts|e57)$/i.test(name);
export const isImportedFile = (name: string) => /\.(dxf|dwg|step|stp|stl|3mf|obj|svg|igs|iges|barocad|ply|xyz|csv|pts|e57|kicad_pcb|emn|emp|idf|urdf|xml)$/i.test(name);
export const isCadOpenableFile = (name: string) =>
  isImportedFile(name) || /\.(bcad|json|bcad-task|bcad-run|bcad-candidate)$/i.test(name);
