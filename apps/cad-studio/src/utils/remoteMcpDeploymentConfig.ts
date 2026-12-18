export type McpLocale = 'en' | 'ko';

export type McpDeploymentMode = 'local' | 'public';

export type McpToolScope = 'cad:read' | 'cad:write' | 'cad:export';

export interface RemoteMcpGatewayConfig {
  readonly mode: McpDeploymentMode;
  readonly endpointUrl: string;
  readonly requireOAuth: boolean;
  readonly allowedScopes: readonly McpToolScope[];
}

export interface McpAuthEvaluation {
  readonly allowed: boolean;
  readonly statusCode: 200 | 401 | 403;
  readonly reason: string | null;
}

export interface McpHealthPayload {
  readonly ok: true;
  readonly service: 'remote-mcp-gateway';
  readonly mode: McpDeploymentMode;
  readonly version: string;
  readonly oauthRequired: boolean;
  readonly endpoint: string;
}

const DEFAULT_SCOPES: readonly McpToolScope[] = ['cad:read', 'cad:write', 'cad:export'];

const SNIPPET_TITLES: Readonly<Record<McpLocale, string>> = {
  en: 'Connect via Remote MCP URL (OAuth 2.1)',
  ko: '원격 MCP URL로 연결 (OAuth 2.1)',
};

const SNIPPET_HINTS: Readonly<Record<McpLocale, string>> = {
  en: 'Add this endpoint in your external AI client and complete OAuth sign-in.',
  ko: '외부 AI 클라이언트에 아래 엔드포인트를 등록하고 OAuth 인증을 완료하세요.',
};

export function createRemoteMcpConfig(params: {
  readonly mode: McpDeploymentMode;
  readonly endpointUrl: string;
  readonly requireOAuth?: boolean;
  readonly allowedScopes?: readonly McpToolScope[];
}): RemoteMcpGatewayConfig {
  const requireOAuth =
    params.mode === 'public' ? (params.requireOAuth ?? true) : (params.requireOAuth ?? false);

  return {
    mode: params.mode,
    endpointUrl: params.endpointUrl.replace(/\/+$/, ''),
    requireOAuth,
    allowedScopes: params.allowedScopes ?? DEFAULT_SCOPES,
  };
}

export function evaluateMcpRequestAuth(
  config: RemoteMcpGatewayConfig,
  requiredScope: McpToolScope,
  tokenScopes: readonly McpToolScope[] | null,
): McpAuthEvaluation {
  if (!config.requireOAuth) {
    return { allowed: true, statusCode: 200, reason: null };
  }

  if (!tokenScopes || tokenScopes.length === 0) {
    return {
      allowed: false,
      statusCode: 401,
      reason: 'OAuth authentication required for remote MCP endpoint.',
    };
  }

  if (!tokenScopes.includes(requiredScope)) {
    return {
      allowed: false,
      statusCode: 403,
      reason: `Missing required scope: ${requiredScope}`,
    };
  }

  return { allowed: true, statusCode: 200, reason: null };
}

export function buildMcpHealthPayload(
  config: RemoteMcpGatewayConfig,
  version: string,
): McpHealthPayload {
  return {
    ok: true,
    service: 'remote-mcp-gateway',
    mode: config.mode,
    version,
    oauthRequired: config.requireOAuth,
    endpoint: `${config.endpointUrl}/mcp`,
  };
}

export function buildRemoteMcpClientGuide(
  config: RemoteMcpGatewayConfig,
  locale: McpLocale = 'en',
): {
  readonly title: string;
  readonly hint: string;
  readonly mcpUrl: string;
  readonly snippetJson: string;
} {
  const mcpUrl = `${config.endpointUrl}/mcp`;
  return {
    title: SNIPPET_TITLES[locale],
    hint: SNIPPET_HINTS[locale],
    mcpUrl,
    snippetJson: JSON.stringify(
      {
        mcpServers: {
          'barocss-cad-studio': {
            transport: 'streamable-http',
            url: mcpUrl,
            auth: config.requireOAuth ? 'oauth2.1-pkce' : 'none',
          },
        },
      },
      null,
      2,
    ),
  };
}
