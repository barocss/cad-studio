import enAssemble from './en/assemble.json';
import koAssemble from './ko/assemble.json';
import enAssembleSchema from './en/assemble-schema.json';
import koAssembleSchema from './ko/assemble-schema.json';
import enBuildMode from './en/build-mode.json';
import koBuildMode from './ko/build-mode.json';
import enCommands from './en/commands.json';
import koCommands from './ko/commands.json';
import enCore from './en/core.json';
import koCore from './ko/core.json';
import enDesignPlugins from './en/design-plugins.json';
import koDesignPlugins from './ko/design-plugins.json';
import enDiagnostics from './en/diagnostics.json';
import koDiagnostics from './ko/diagnostics.json';
import enDrawGdt from './en/draw-gdt.json';
import koDrawGdt from './ko/draw-gdt.json';
import enDrawWorkspace from './en/draw-workspace.json';
import koDrawWorkspace from './ko/draw-workspace.json';
import enHelp from './en/help.json';
import koHelp from './ko/help.json';
import enHud from './en/hud.json';
import koHud from './ko/hud.json';
import enInspector from './en/inspector.json';
import koInspector from './ko/inspector.json';
import enInspectorHistory from './en/inspector-history.json';
import koInspectorHistory from './ko/inspector-history.json';
import enLabs from './en/labs.json';
import koLabs from './ko/labs.json';
import enLabsPanels from './en/labs-panels.json';
import koLabsPanels from './ko/labs-panels.json';
import enManufactureCam from './en/manufacture-cam.json';
import koManufactureCam from './ko/manufacture-cam.json';
import enMcp from './en/mcp.json';
import enMeshLattice from './en/mesh-lattice.json';
import enMeshOverlay from './en/mesh-overlay.json';
import koMcp from './ko/mcp.json';
import koMeshLattice from './ko/mesh-lattice.json';
import koMeshOverlay from './ko/mesh-overlay.json';
import enMfgExport from './en/mfg-export.json';
import koMfgExport from './ko/mfg-export.json';
import enModeling from './en/modeling.json';
import enParts from './en/parts.json';
import koModeling from './ko/modeling.json';
import koParts from './ko/parts.json';
import enPlastic from './en/plastic.json';
import enSheet from './en/sheet.json';
import enSimulateDynamics from './en/simulate-dynamics.json';
import koSimulateDynamics from './ko/simulate-dynamics.json';
import enSimulateForming from './en/simulate-forming.json';
import koSimulateForming from './ko/simulate-forming.json';
import enSimulateFea from './en/simulate-fea.json';
import koPlastic from './ko/plastic.json';
import koSheet from './ko/sheet.json';
import koSimulateFea from './ko/simulate-fea.json';
import enSketchCore from './en/sketch-core.json';
import koSketchCore from './ko/sketch-core.json';
import enSketchReasons from './en/sketch-reasons.json';
import koSketchReasons from './ko/sketch-reasons.json';
import enSketchTools from './en/sketch-tools.json';
import koSketchTools from './ko/sketch-tools.json';
import enStudioQa from './en/studio-qa.json';
import koStudioQa from './ko/studio-qa.json';
import enViewport from './en/viewport.json';
import koViewport from './ko/viewport.json';

export const enMessages = {
  ...enAssemble,
  ...enAssembleSchema,
  ...enBuildMode,
  ...enCommands,
  ...enCore,
  ...enDesignPlugins,
  ...enDiagnostics,
  ...enDrawGdt,
  ...enDrawWorkspace,
  ...enHelp,
  ...enHud,
  ...enInspector,
  ...enInspectorHistory,
  ...enLabs,
  ...enLabsPanels,
  ...enManufactureCam,
  ...enMcp,
  ...enMeshLattice,
  ...enMeshOverlay,
  ...enMfgExport,
  ...enModeling,
  ...enParts,
  ...enPlastic,
  ...enSheet,
  ...enSimulateDynamics,
  ...enSimulateForming,
  ...enSimulateFea,
  ...enSketchCore,
  ...enSketchReasons,
  ...enSketchTools,
  ...enStudioQa,
  ...enViewport,
} as const;

export const koMessages = {
  ...koAssemble,
  ...koAssembleSchema,
  ...koBuildMode,
  ...koCommands,
  ...koCore,
  ...koDesignPlugins,
  ...koDiagnostics,
  ...koDrawGdt,
  ...koDrawWorkspace,
  ...koHelp,
  ...koHud,
  ...koInspector,
  ...koInspectorHistory,
  ...koLabs,
  ...koLabsPanels,
  ...koManufactureCam,
  ...koMcp,
  ...koMeshLattice,
  ...koMeshOverlay,
  ...koMfgExport,
  ...koModeling,
  ...koParts,
  ...koPlastic,
  ...koSheet,
  ...koSimulateDynamics,
  ...koSimulateForming,
  ...koSimulateFea,
  ...koSketchCore,
  ...koSketchReasons,
  ...koSketchTools,
  ...koStudioQa,
  ...koViewport,
} as const;
