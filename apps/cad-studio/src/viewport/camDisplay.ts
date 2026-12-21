import type { CamPackage, SetupProgram, ToolShape } from '@barocss/cad-model/mfg';

export interface CamGeometry { positions: Float32Array; normals?: Float32Array; indices?: Uint32Array }
export interface CamRemoval {
  /** Setup-frame display mesh; never native Model geometry. */
  geometry: CamGeometry;
  /** Lowered cut floors and machined step walls highlighted distinctly from uncut stock (#1072). */
  machined?: CamGeometry;
  /** Setup-frame line segments tracing active cut boundary rims between cut and uncut stock (#1072). */
  cutRim?: Float32Array;
  /** Pristine stock volume (mm³) in the heightfield footprint for live removal ratio readouts (#1072). */
  totalStockVolume?: number;
  /** Cells cut below the part's surface (the tool entered the part): their tops, and the volume taken from the part. */
  overcut: CamGeometry; overcutVolume: number; overcutCells: number;
  cellPitch: number; sampleSpacing: number; nx: number; ny: number;
  removedVolume: number; lateralUncertainty: number;
  /** Cells where a cut reached deeper than the tool flute under the stock surface (height-field display limit). */
  buriedCells?: number;
  /** i18n message key emitted when buried cells are present without hiding stock/toolpath display. */
  limitWarningKey?: 'cam.warn.buriedCellOne' | 'cam.warn.buriedCellsMany';
}
export interface CamDisplay {
  request: number; packageKey: number;
  package: CamPackage; setupIndex: number; setup: SetupProgram;
  progress: number; position: [number, number, number];
  removal: CamRemoval;
}
export interface CamOptions {
  setup: number; progress: number; cellPitch: number;
  tool?: Partial<Omit<ToolShape, 'basis'>>;
}
