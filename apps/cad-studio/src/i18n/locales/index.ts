import enAssemble from './en/assemble.json';
import koAssemble from './ko/assemble.json';
import enAssembleSchema from './en/assemble-schema.json';
import koAssembleSchema from './ko/assemble-schema.json';
import enBuildMode from './en/build-mode.json';
import koBuildMode from './ko/build-mode.json';
import enBuildModeSamples from './en/build-mode-samples.json';
import koBuildModeSamples from './ko/build-mode-samples.json';
import enCommands from './en/commands.json';
import koCommands from './ko/commands.json';
import enCommandsPrefs from './en/commands-prefs.json';
import koCommandsPrefs from './ko/commands-prefs.json';
import enCore from './en/core.json';
import koCore from './ko/core.json';
import enCoreCollabChat from './en/core-collab-chat.json';
import koCoreCollabChat from './ko/core-collab-chat.json';
import enDesignPlugins from './en/design-plugins.json';
import koDesignPlugins from './ko/design-plugins.json';
import enDiagnostics from './en/diagnostics.json';
import koDiagnostics from './ko/diagnostics.json';
import enDiagnosticsPrereq from './en/diagnostics-prereq.json';
import koDiagnosticsPrereq from './ko/diagnostics-prereq.json';
import enDrawGdt from './en/draw-gdt.json';
import koDrawGdt from './ko/draw-gdt.json';
import enDrawWorkspace from './en/draw-workspace.json';
import koDrawWorkspace from './ko/draw-workspace.json';
import enDrawWorkspaceGdt from './en/draw-workspace-gdt.json';
import koDrawWorkspaceGdt from './ko/draw-workspace-gdt.json';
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
import enLabsFeatures from './en/labs-features.json';
import koLabsFeatures from './ko/labs-features.json';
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
import enModelingCage from './en/modeling-cage.json';
import enParts from './en/parts.json';
import koModeling from './ko/modeling.json';
import koModelingCage from './ko/modeling-cage.json';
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
import enViewportPlayback from './en/viewport-playback.json';
import koViewportPlayback from './ko/viewport-playback.json';

export const enMessages = {
  ...enAssemble,
  ...enAssembleSchema,
  ...enBuildMode,
  ...enBuildModeSamples,
  ...enCommands,
  ...enCommandsPrefs,
  ...enCore,
  ...enCoreCollabChat,
  ...enDesignPlugins,
  ...enDiagnostics,
  ...enDiagnosticsPrereq,
  ...enDrawGdt,
  ...enDrawWorkspace,
  ...enDrawWorkspaceGdt,
  ...enHelp,
  ...enHud,
  ...enInspector,
  ...enInspectorHistory,
  ...enLabs,
  ...enLabsFeatures,
  ...enLabsPanels,
  ...enManufactureCam,
  ...enMcp,
  ...enMeshLattice,
  ...enMeshOverlay,
  ...enMfgExport,
  ...enModeling,
  ...enModelingCage,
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
  ...enViewportPlayback,
} as const;

export const koMessages = {
  ...koAssemble,
  ...koAssembleSchema,
  ...koBuildMode,
  ...koBuildModeSamples,
  ...koCommands,
  ...koCommandsPrefs,
  ...koCore,
  ...koCoreCollabChat,
  ...koDesignPlugins,
  ...koDiagnostics,
  ...koDiagnosticsPrereq,
  ...koDrawGdt,
  ...koDrawWorkspace,
  ...koDrawWorkspaceGdt,
  ...koHelp,
  ...koHud,
  ...koInspector,
  ...koInspectorHistory,
  ...koLabs,
  ...koLabsFeatures,
  ...koLabsPanels,
  ...koManufactureCam,
  ...koMcp,
  ...koMeshLattice,
  ...koMeshOverlay,
  ...koMfgExport,
  ...koModeling,
  ...koModelingCage,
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
  ...koViewportPlayback,
} as const;
