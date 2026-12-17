export type AiPermissionCeiling = 'ask' | 'edits' | 'all';

export interface ManagedPolicyProfile {
  organizationName?: string;
  aiFeatures?: 0 | 1;
  aiPermissions?: AiPermissionCeiling;
  agentTurnLimit?: number;
  agentControl?: 0 | 1;
  checkForUpdates?: 0 | 1;
  updateFeedUrl?: string;
  allowCrashReports?: 0 | 1;
  allowProblemReports?: 0 | 1;
  usageStatistics?: 0 | 1;
  pluginAllowlist?: string[];
  allowLocalDevPlugins?: 0 | 1;
}

export interface LinuxPolicyFileMeta {
  ownerUid: number;
  modeOctal: number;
}

export function isTrustedLinuxPolicyFile(meta: LinuxPolicyFileMeta): boolean {
  const isRootOwned = meta.ownerUid === 0;
  const isWorldWritable = (meta.modeOctal & 0o002) !== 0;
  return isRootOwned && !isWorldWritable;
}

export function validateUpdateFeedUrl(url: string | undefined): { valid: boolean; reason?: string } {
  if (!url) {
    return { valid: true };
  }
  try {
    const parsed = new URL(url);
    if (parsed.protocol !== 'https:') {
      return { valid: false, reason: 'updateFeedUrl must use HTTPS' };
    }
    if (parsed.username || parsed.password) {
      return { valid: false, reason: 'updateFeedUrl must not contain embedded credentials' };
    }
    return { valid: true };
  } catch {
    return { valid: false, reason: 'updateFeedUrl is not a valid URL' };
  }
}

export function normalizeManagedPolicy(raw: ManagedPolicyProfile): {
  policy: ManagedPolicyProfile;
  badgeText: string | null;
  errors: string[];
} {
  const errors: string[] = [];
  const policy: ManagedPolicyProfile = {};

  if (typeof raw.organizationName === 'string') {
    const cleaned = raw.organizationName.replace(/[\r\n]+/g, ' ').trim().slice(0, 64);
    if (cleaned.length > 0) {
      policy.organizationName = cleaned;
    }
  }
  if (raw.aiFeatures === 0 || raw.aiFeatures === 1) {
    policy.aiFeatures = raw.aiFeatures;
  }
  if (raw.aiPermissions === 'ask' || raw.aiPermissions === 'edits' || raw.aiPermissions === 'all') {
    policy.aiPermissions = raw.aiPermissions;
  }
  if (typeof raw.agentTurnLimit === 'number' && Number.isInteger(raw.agentTurnLimit)) {
    policy.agentTurnLimit = Math.max(0, Math.min(200, raw.agentTurnLimit));
  }
  if (raw.agentControl === 0 || raw.agentControl === 1) {
    policy.agentControl = raw.agentControl;
  }
  if (raw.checkForUpdates === 0 || raw.checkForUpdates === 1) {
    policy.checkForUpdates = raw.checkForUpdates;
  }
  if (raw.updateFeedUrl !== undefined) {
    const urlCheck = validateUpdateFeedUrl(raw.updateFeedUrl);
    if (urlCheck.valid) {
      policy.updateFeedUrl = raw.updateFeedUrl;
    } else if (urlCheck.reason) {
      errors.push(urlCheck.reason);
    }
  }
  if (raw.allowCrashReports === 0 || raw.allowCrashReports === 1) {
    policy.allowCrashReports = raw.allowCrashReports;
  }
  if (raw.allowProblemReports === 0 || raw.allowProblemReports === 1) {
    policy.allowProblemReports = raw.allowProblemReports;
  }
  if (raw.usageStatistics === 0 || raw.usageStatistics === 1) {
    policy.usageStatistics = raw.usageStatistics;
  }
  if (Array.isArray(raw.pluginAllowlist)) {
    policy.pluginAllowlist = raw.pluginAllowlist.filter((id) => typeof id === 'string' && id.trim().length > 0);
  }
  if (raw.allowLocalDevPlugins === 0 || raw.allowLocalDevPlugins === 1) {
    policy.allowLocalDevPlugins = raw.allowLocalDevPlugins;
  }

  const badgeText = policy.organizationName ? `Managed by ${policy.organizationName}` : null;
  return { policy, badgeText, errors };
}

export function resolveLockedPreference<T>(
  localValue: T,
  managedValue: T | undefined,
): { effectiveValue: T; locked: boolean; preservedLocalValue: T } {
  if (managedValue !== undefined) {
    return { effectiveValue: managedValue, locked: true, preservedLocalValue: localValue };
  }
  return { effectiveValue: localValue, locked: false, preservedLocalValue: localValue };
}

export function canOpenLocalMcpPort(policy: ManagedPolicyProfile, cliFlagRequested: boolean): boolean {
  if (policy.agentControl === 0) {
    return false;
  }
  return cliFlagRequested;
}
