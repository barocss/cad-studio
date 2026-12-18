import {
  loadStudioLocale,
  t as studioT,
  type StudioLocale,
} from '../../i18n/studioI18n';

export type RemoteToolCategory =
  | 'modeling'
  | 'sketch'
  | 'assemblyRead'
  | 'projectData'
  | 'localOnly';

export type RemoteToolScope =
  | 'cad:model'
  | 'cad:read'
  | 'plm:read'
  | 'plm:write'
  | 'local:exec';

export interface RemoteToolDescriptor {
  name: string;
  category: RemoteToolCategory;
  requiredScope: RemoteToolScope;
  remoteAllowed: boolean;
  denyReasonKey?:
    | 'mcp.remote.denyLocalCommand'
    | 'mcp.remote.denyLocalFs'
    | 'mcp.remote.denyDefault';
}

export const REMOTE_TOOL_POLICIES: readonly RemoteToolDescriptor[] = [
  {
    name: 'cad_extrude_profile',
    category: 'modeling',
    requiredScope: 'cad:model',
    remoteAllowed: true,
  },
  {
    name: 'cad_sketch_add_profile',
    category: 'sketch',
    requiredScope: 'cad:model',
    remoteAllowed: true,
  },
  {
    name: 'cad_assembly_list_instances',
    category: 'assemblyRead',
    requiredScope: 'cad:read',
    remoteAllowed: true,
  },
  {
    name: 'cad_assembly_list_mates',
    category: 'assemblyRead',
    requiredScope: 'cad:read',
    remoteAllowed: true,
  },
  {
    name: 'cad_assembly_check_interference',
    category: 'assemblyRead',
    requiredScope: 'cad:read',
    remoteAllowed: true,
  },
  {
    name: 'cad_assembly_bom',
    category: 'assemblyRead',
    requiredScope: 'plm:read',
    remoteAllowed: true,
  },
  {
    name: 'project_list_files',
    category: 'projectData',
    requiredScope: 'plm:read',
    remoteAllowed: true,
  },
  {
    name: 'project_read_file',
    category: 'projectData',
    requiredScope: 'plm:read',
    remoteAllowed: true,
  },
  {
    name: 'project_share_invite',
    category: 'projectData',
    requiredScope: 'plm:write',
    remoteAllowed: true,
  },
  {
    name: 'local_exec_command',
    category: 'localOnly',
    requiredScope: 'local:exec',
    remoteAllowed: false,
    denyReasonKey: 'mcp.remote.denyLocalCommand',
  },
  {
    name: 'local_fs_write',
    category: 'localOnly',
    requiredScope: 'local:exec',
    remoteAllowed: false,
    denyReasonKey: 'mcp.remote.denyLocalFs',
  },
];

function resolveLocale(localeInput?: string): StudioLocale {
  const normalized = localeInput?.trim().toLowerCase();
  if (normalized === 'en' || normalized === 'ko') return normalized;
  return loadStudioLocale();
}

export function evaluateRemoteToolAccess(
  toolName: string,
  grantedScopes: ReadonlySet<string>,
  localeInput?: string,
): { allowed: boolean; reason: string | null; descriptor: RemoteToolDescriptor | null } {
  const locale = resolveLocale(localeInput);
  const descriptor =
    REMOTE_TOOL_POLICIES.find((item) => item.name === toolName) ?? null;
  if (!descriptor) {
    return {
      allowed: false,
      reason: studioT(locale, 'mcp.remote.unknownTool', { toolName }),
      descriptor: null,
    };
  }
  if (!descriptor.remoteAllowed || descriptor.category === 'localOnly') {
    return {
      allowed: false,
      reason: studioT(
        locale,
        descriptor.denyReasonKey ?? 'mcp.remote.denyDefault',
      ),
      descriptor,
    };
  }
  if (!grantedScopes.has(descriptor.requiredScope)) {
    return {
      allowed: false,
      reason: studioT(locale, 'mcp.remote.missingScope', {
        scope: descriptor.requiredScope,
      }),
      descriptor,
    };
  }
  return {
    allowed: true,
    reason: null,
    descriptor,
  };
}

export function listRemoteExposedTools(
  grantedScopes: ReadonlySet<string>,
): RemoteToolDescriptor[] {
  return REMOTE_TOOL_POLICIES.filter(
    (item) => item.remoteAllowed && grantedScopes.has(item.requiredScope),
  );
}

export {
  buildMcpHealthPayload,
  buildRemoteMcpClientGuide,
  createRemoteMcpConfig,
  evaluateMcpRequestAuth,
  type McpAuthEvaluation,
  type McpDeploymentMode,
  type McpHealthPayload,
  type McpLocale,
  type McpToolScope,
  type RemoteMcpGatewayConfig,
} from '../../utils/remoteMcpDeploymentConfig';
