export interface ReleaseSigningEnv {
  appleDeveloperIdSet: boolean;
  appleNotarizationSet: boolean;
  windowsAuthenticodeSet: boolean;
  updaterPublicKeySet: boolean;
}

export interface SignedUpdateManifest {
  version: string;
  url: string;
  signature: string;
}

export type UpdaterStatus =
  | 'idle'
  | 'available'
  | 'downloading'
  | 'ready-to-restart'
  | 'rejected-unsigned'
  | 'rejected-insecure-url';

export function evaluateSigningReadiness(env: ReleaseSigningEnv): {
  macReady: boolean;
  windowsReady: boolean;
  updaterReady: boolean;
  missing: string[];
} {
  const missing: string[] = [];
  if (!env.appleDeveloperIdSet) {
    missing.push('APPLE_DEVELOPER_ID');
  }
  if (!env.appleNotarizationSet) {
    missing.push('APPLE_NOTARIZATION');
  }
  if (!env.windowsAuthenticodeSet) {
    missing.push('WINDOWS_AUTHENTICODE');
  }
  if (!env.updaterPublicKeySet) {
    missing.push('TAURI_UPDATER_PUBLIC_KEY');
  }
  return {
    macReady: env.appleDeveloperIdSet && env.appleNotarizationSet,
    windowsReady: env.windowsAuthenticodeSet,
    updaterReady: env.updaterPublicKeySet,
    missing,
  };
}

export function validateSignedUpdateManifest(manifest: SignedUpdateManifest): {
  accepted: boolean;
  status: UpdaterStatus;
} {
  try {
    const parsed = new URL(manifest.url);
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
      return { accepted: false, status: 'rejected-insecure-url' };
    }
  } catch {
    return { accepted: false, status: 'rejected-insecure-url' };
  }
  if (!manifest.signature || manifest.signature.trim().length < 16) {
    return { accepted: false, status: 'rejected-unsigned' };
  }
  return { accepted: true, status: 'available' };
}
