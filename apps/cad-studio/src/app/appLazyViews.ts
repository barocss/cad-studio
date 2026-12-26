import { lazyNamed } from './resilientLazy';

export const EMPTY_PROFILES: never[] = [];
export const EMPTY_MODEL_DIMS: never[] = [];

export const loadHud = () => import('../ui/Hud');
export const Hud = lazyNamed(loadHud, 'Hud');
export const NamedSectionViews = lazyNamed(() => import('../ui/NamedSectionViews'), 'NamedSectionViews');
export const ChatPanel = lazyNamed(() => import('../ui/ChatPanel'), 'ChatPanel');
export const loadModelExportDialogs = () => import('../files/ModelExportDialogs');
export const loadStepExportPanel = () => import('../files/StepExportPanel');
export const ModelExportDialogs = lazyNamed(loadModelExportDialogs, 'ModelExportDialogs');
export const StepExportPanel = lazyNamed(loadStepExportPanel, 'StepExportPanel');
export const ProposalBrowser = lazyNamed(() => import('../ui/ProposalBrowser'), 'ProposalBrowser');
export const QuickFitModeView = lazyNamed(() => import('../ui/QuickFitModeView'), 'QuickFitModeView');
export const BarocssBuildWorkspace = lazyNamed(() => import('../buildMode/BarocssBuildWorkspace'), 'BarocssBuildWorkspace');
export const CarveViewsPanel = lazyNamed(() => import('../ui/CarveViewsPanel'), 'CarveViewsPanel');
export const TpmsLatticePanel = lazyNamed(() => import('../ui/TpmsLatticePanel'), 'TpmsLatticePanel');
export const DesignPluginsPanel = lazyNamed(() => import('../ui/DesignPluginsPanel'), 'DesignPluginsPanel');
export const RouteBundlePanel = lazyNamed(() => import('../ui/RouteBundlePanel'), 'RouteBundlePanel');
export const VariantExplorerOverlay = lazyNamed(() => import('../ui/VariantExplorerOverlay'), 'VariantExplorerOverlay');
export const VariantParameterScrubber = lazyNamed(() => import('../ui/VariantParameterScrubber'), 'VariantParameterScrubber');
export const VerificationLabsDrawer = lazyNamed(() => import('../ui/VerificationLabsDrawer'), 'VerificationLabsDrawer');
export const PluginMarketplaceDialog = lazyNamed(() => import('../ui/PluginMarketplaceDialog'), 'PluginMarketplaceDialog');
export const AgentMcpSetupDialog = lazyNamed(() => import('../ui/AgentMcpSetupDialog'), 'AgentMcpSetupDialog');
export const PmiSheetBridge = lazyNamed(() => import('../viewport/PmiSheetBridge'), 'PmiSheetBridge');
