import { lazy } from 'react';
import { lazyNamed } from './resilientLazy';

export const EMPTY_PROFILES: never[] = [];
export const EMPTY_MODEL_DIMS: never[] = [];

export const loadHud = () => import('../ui/Hud');
export const Hud = lazyNamed(loadHud, 'Hud');
export const NamedSectionViews = lazy(() =>
  import('../ui/NamedSectionViews').then(m => ({ default: m.NamedSectionViews })),
);
export const ChatPanel = lazy(() =>
  import('../ui/ChatPanel').then(m => ({ default: m.ChatPanel })),
);
export const loadModelExportDialogs = () => import('../files/ModelExportDialogs');
export const loadStepExportPanel = () => import('../files/StepExportPanel');
export const ModelExportDialogs = lazyNamed(loadModelExportDialogs, 'ModelExportDialogs');
export const StepExportPanel = lazyNamed(loadStepExportPanel, 'StepExportPanel');
export const ProposalBrowser = lazy(() =>
  import('../ui/ProposalBrowser').then(m => ({ default: m.ProposalBrowser })),
);
export const QuickFitModeView = lazy(() =>
  import('../ui/QuickFitModeView').then(m => ({ default: m.QuickFitModeView })),
);
export const BarocssBuildWorkspace = lazy(() =>
  import('../buildMode/BarocssBuildWorkspace').then(m => ({ default: m.BarocssBuildWorkspace })),
);
export const CarveViewsPanel = lazy(() =>
  import('../ui/CarveViewsPanel').then(m => ({ default: m.CarveViewsPanel })),
);
export const TpmsLatticePanel = lazy(() =>
  import('../ui/TpmsLatticePanel').then(m => ({ default: m.TpmsLatticePanel })),
);
export const DesignPluginsPanel = lazy(() =>
  import('../ui/DesignPluginsPanel').then(m => ({ default: m.DesignPluginsPanel })),
);
export const RouteBundlePanel = lazy(() =>
  import('../ui/RouteBundlePanel').then(m => ({ default: m.RouteBundlePanel })),
);
export const VariantExplorerOverlay = lazy(() =>
  import('../ui/VariantExplorerOverlay').then(m => ({ default: m.VariantExplorerOverlay })),
);
export const VariantParameterScrubber = lazy(() =>
  import('../ui/VariantParameterScrubber').then(m => ({ default: m.VariantParameterScrubber })),
);
export const VerificationLabsDrawer = lazy(() =>
  import('../ui/VerificationLabsDrawer').then(m => ({ default: m.VerificationLabsDrawer })),
);
export const PluginMarketplaceDialog = lazy(() =>
  import('../ui/PluginMarketplaceDialog').then(m => ({ default: m.PluginMarketplaceDialog })),
);
export const AgentMcpSetupDialog = lazy(() =>
  import('../ui/AgentMcpSetupDialog').then(m => ({ default: m.AgentMcpSetupDialog })),
);
export const PmiSheetBridge = lazy(() =>
  import('../viewport/PmiSheetBridge').then(m => ({ default: m.PmiSheetBridge })),
);
