export type DesktopPlatform = 'darwin' | 'win32' | 'linux' | 'unknown';
export type KeychainBackendName =
  | 'macOS Keychain'
  | 'Windows Credential Manager'
  | 'Linux Secret Service'
  | 'in-memory-fallback';

export interface SecretVaultDescriptor {
  backend: KeychainBackendName;
  serviceName: string;
  persistent: boolean;
}

export interface SecretEntrySummary {
  keyId: string;
  maskedPreview: string;
  persistent: boolean;
}

const SERVICE_NAME = 'com.barocss.cad-studio.secrets';

export function resolveKeychainBackend(platform: DesktopPlatform): SecretVaultDescriptor {
  if (platform === 'darwin') {
    return { backend: 'macOS Keychain', serviceName: SERVICE_NAME, persistent: true };
  }
  if (platform === 'win32') {
    return { backend: 'Windows Credential Manager', serviceName: SERVICE_NAME, persistent: true };
  }
  if (platform === 'linux') {
    return { backend: 'Linux Secret Service', serviceName: SERVICE_NAME, persistent: true };
  }
  return { backend: 'in-memory-fallback', serviceName: SERVICE_NAME, persistent: false };
}

export function normalizeVaultKeyId(rawKey: string): string {
  return rawKey.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '_');
}

export function maskSecretValue(secret: string): string {
  const trimmed = secret.trim();
  if (trimmed.length <= 4) {
    return '****';
  }
  return `****${trimmed.slice(-4)}`;
}

export function summarizeSecretEntry(
  rawKey: string,
  secret: string,
  descriptor: SecretVaultDescriptor,
): SecretEntrySummary {
  return {
    keyId: normalizeVaultKeyId(rawKey),
    maskedPreview: maskSecretValue(secret),
    persistent: descriptor.persistent,
  };
}
