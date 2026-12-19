export interface SelfHostEnvInput {
  readonly dataDir: string;
  readonly port: number;
  readonly requireOAuth: boolean;
  readonly publicBaseUrl: string;
  readonly aiTokenMode: 'byot' | 'managed';
}

export interface SelfHostValidationResult {
  readonly valid: boolean;
  readonly errors: readonly string[];
}

export function validateSelfHostConfig(input: SelfHostEnvInput): SelfHostValidationResult {
  const errors: string[] = [];
  if (!input.dataDir.trim().startsWith('/')) {
    errors.push('dataDir must be an absolute path for persistent PLM vault storage.');
  }
  if (!Number.isInteger(input.port) || input.port < 1024 || input.port > 65535) {
    errors.push('port must be an integer between 1024 and 65535.');
  }
  if (!input.publicBaseUrl.startsWith('https://') && !input.publicBaseUrl.startsWith('http://localhost')) {
    errors.push('publicBaseUrl must use https:// (or http://localhost for local testing).');
  }
  if (input.publicBaseUrl.startsWith('https://') && !input.requireOAuth) {
    errors.push('requireOAuth must be enabled when serving over public https://.');
  }
  return {
    valid: errors.length === 0,
    errors,
  };
}

export function buildSelfHostBackupPaths(dataDir: string): {
  readonly vaultDir: string;
  readonly dbPath: string;
  readonly archiveName: string;
} {
  const cleanDir = dataDir.replace(/\/+$/, '');
  return {
    vaultDir: `${cleanDir}/vault`,
    dbPath: `${cleanDir}/plm.sqlite`,
    archiveName: 'barocss-studio-plm-backup.tar.gz',
  };
}
