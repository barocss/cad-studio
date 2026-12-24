import { installDevPerfTelemetry } from './devRenders';

async function start(): Promise<void> {
  if (import.meta.env.DEV) {
    installDevPerfTelemetry();
    const params = new URLSearchParams(window.location.search);
    const scanEnabled = params.get('scan') === '1' || window.localStorage.getItem('barocss.reactScan') === '1';
    if (scanEnabled) {
      // Load react-scan strictly before React is imported so it can instrument fiber commits.
      const { scan } = await import('react-scan');
      scan({
        enabled: true,
        showToolbar: true,
        trackUnnecessaryRenders: true,
      });
    }
  }
  const { mountCadStudio } = await import('./bootstrapApp');
  mountCadStudio();
}

void start();
