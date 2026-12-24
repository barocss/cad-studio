import { Profiler } from 'react';
import { createRoot } from 'react-dom/client';
import { registerDefaultCadExtensions } from '@barocss/cad-worker';
import { App } from './App';
import { registerOfflinePwa } from './app/registerOfflinePwa';
import { installDevPerfTelemetry, onBlockRender } from './devRenders';
import { registerVitePreloadErrorRecovery, StudioErrorBoundary } from './StudioErrorBoundary';
import './styles.css';
import './tailwind.css';
import './ui/viewport-hud-layout.css';

if (import.meta.env.DEV) {
  installDevPerfTelemetry();
  const params = new URLSearchParams(window.location.search);
  const scanEnabled = params.get('scan') === '1' || window.localStorage.getItem('barocss.reactScan') === '1';
  if (scanEnabled) {
    const { scan } = await import('react-scan');
    scan({
      enabled: true,
      showToolbar: true,
      trackUnnecessaryRenders: true,
    });
  }
}

registerDefaultCadExtensions();
registerVitePreloadErrorRecovery();

const rootEl = document.getElementById('root');
if (!rootEl) throw new Error('Missing CAD Studio root container.');

// Gate React <Profiler> strictly to DEV builds so production avoids profiling overhead (#2877).
const appTree = import.meta.env.DEV
  ? <Profiler id="app" onRender={onBlockRender}><App /></Profiler>
  : <App />;

createRoot(rootEl).render(
  <StudioErrorBoundary>
    {appTree}
  </StudioErrorBoundary>,
);

registerOfflinePwa();
