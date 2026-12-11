// Pure model for the External AI Agent MCP Setup dialog (AgentMcpSetupDialog.tsx): builds copy-ready
// registration commands and config snippets for Claude Code, OpenAI Codex, Cursor, and generic stdio
// MCP clients targeting `@barocss/cad-cli mcp`.
// Reference: https://cad-docs.barocss.com/guide/claude-codex-mcp

export type AgentMcpClient = 'claude' | 'codex' | 'cursor' | 'generic';
export type AgentMcpLauncher = 'npx' | 'global' | 'node';
export type AgentMcpScope = 'user' | 'project';

export interface AgentMcpOptions {
  /**
   * - `npx`: zero-install `npx -y @barocss/cad-cli mcp` (default)
   * - `global`: globally installed `barocss-cad mcp`
   * - `node`: local repo `node <cliPath> mcp`
   */
  readonly launcher: AgentMcpLauncher;
  /** Path to `packages/barocss-cad-cli/bin/barocss-cad.mjs` when `launcher === 'node'`. */
  readonly cliPath?: string;
  /** Structured JSON tool responses (`--structured`), recommended for coding agents. */
  readonly structured: boolean;
  /** Bind a default `.bcad` document (`--doc <file.bcad>`). */
  readonly bindDoc: boolean;
  readonly docPath?: string;
  /** Emit step-by-step agent modeling trace logs (`--step-log`). */
  readonly stepLog: boolean;
  /** Optional workspace folder for `workspace_list` (`--workspace <dir>`). */
  readonly workspaceDir?: string;
  /** Point `studio_selection` at a running live Studio bridge (`--bridge-url`). */
  readonly bridge: boolean;
  readonly bridgeUrl?: string;
  /** Claude Code / Codex registration scope. */
  readonly scope: AgentMcpScope;
}

export const AGENT_MCP_SERVER_NAME = 'barocss-cad';
/** Codex TOML table keys prefer underscores; `barocss-cad init --client codex` writes this key. */
export const AGENT_MCP_CODEX_SERVER_NAME = 'barocss_cad';
export const AGENT_MCP_NPX_PACKAGE = '@barocss/cad-cli';
export const AGENT_MCP_GLOBAL_COMMAND = 'barocss-cad';
export const AGENT_MCP_DEFAULT_BRIDGE_URL = 'http://127.0.0.1:52024';
export const AGENT_MCP_DOCS_URL = 'https://cad-docs.barocss.com/guide/claude-codex-mcp';
export const AGENT_MCP_SKILL_BASE_URL =
  'https://github.com/barocss/cad/blob/main/packages/barocss-cad-cli/skills/barocss-cad';
export const AGENT_SKILL_MAIN_URL = `${AGENT_MCP_SKILL_BASE_URL}/SKILL.md`;

export const AGENT_MCP_DEFAULT_OPTIONS: AgentMcpOptions = Object.freeze({
  launcher: 'npx',
  cliPath: '',
  structured: true,
  bindDoc: true,
  docPath: './part.bcad',
  stepLog: false,
  workspaceDir: '',
  bridge: false,
  bridgeUrl: AGENT_MCP_DEFAULT_BRIDGE_URL,
  scope: 'user',
});

export interface AgentMcpClientInfo {
  readonly id: AgentMcpClient;
  readonly label: string;
  readonly shortLabel: string;
  readonly configTarget: (scope: AgentMcpScope) => string;
  readonly configLanguage: 'json' | 'toml';
  readonly hasCliCommand: boolean;
}

export const AGENT_MCP_CLIENTS: readonly AgentMcpClientInfo[] = Object.freeze([
  Object.freeze({
    id: 'claude' as const,
    label: 'Claude Code',
    shortLabel: 'Claude Code',
    configTarget: (scope: AgentMcpScope) => (scope === 'project' ? '<project>/.mcp.json' : '~/.claude.json'),
    configLanguage: 'json' as const,
    hasCliCommand: true,
  }),
  Object.freeze({
    id: 'codex' as const,
    label: 'OpenAI Codex',
    shortLabel: 'Codex',
    configTarget: (scope: AgentMcpScope) => (scope === 'project' ? '<project>/.codex/config.toml' : '~/.codex/config.toml'),
    configLanguage: 'toml' as const,
    hasCliCommand: true,
  }),
  Object.freeze({
    id: 'cursor' as const,
    label: 'Cursor',
    shortLabel: 'Cursor',
    configTarget: (scope: AgentMcpScope) => (scope === 'project' ? '<project>/.cursor/mcp.json' : '~/.cursor/mcp.json'),
    configLanguage: 'json' as const,
    hasCliCommand: false,
  }),
  Object.freeze({
    id: 'generic' as const,
    label: 'Generic stdio MCP',
    shortLabel: 'Generic stdio',
    configTarget: () => 'MCP client stdio config (mcp.json)',
    configLanguage: 'json' as const,
    hasCliCommand: false,
  }),
]);

export interface AgentSkillTopic {
  readonly topic: string;
  readonly label: string;
}

/** The 10 modular domain skills an agent loads on demand via the `skill_reference` MCP tool. */
export const AGENT_SKILL_TOPICS: readonly AgentSkillTopic[] = Object.freeze([
  Object.freeze({ topic: 'modeling', label: 'Modeling' }),
  Object.freeze({ topic: 'sketching', label: 'Sketching' }),
  Object.freeze({ topic: 'assemblies', label: 'Assemblies' }),
  Object.freeze({ topic: 'sheet-metal', label: 'Sheet metal' }),
  Object.freeze({ topic: 'drawings', label: 'Drawings' }),
  Object.freeze({ topic: 'tolerances', label: 'Tolerances' }),
  Object.freeze({ topic: 'checking', label: 'Checking' }),
  Object.freeze({ topic: 'dfm-printing', label: 'DFM & printing' }),
  Object.freeze({ topic: 'fea-cae', label: 'FEA / CAE' }),
  Object.freeze({ topic: 'exchange', label: 'Exchange' }),
]);

export const skillTopicUrl = (topic: string): string =>
  `${AGENT_MCP_SKILL_BASE_URL}/domains/${encodeURIComponent(topic)}.md`;

const clean = (value: string | undefined): string => (value ?? '').trim();

export interface AgentMcpValidation {
  readonly issues: Readonly<Partial<Record<'cliPath' | 'docPath' | 'bridgeUrl', string>>>;
}

/** Validates only enabled options so disabled inputs never block copying. */
export function validateAgentMcpOptions(opts: AgentMcpOptions): AgentMcpValidation {
  const issues: Partial<Record<'cliPath' | 'docPath' | 'bridgeUrl', string>> = {};
  if (opts.launcher === 'node') {
    const cli = clean(opts.cliPath);
    if (!cli) issues.cliPath = 'Enter the path to bin/barocss-cad.mjs.';
    else if (!/\.(m?js|cjs)$/i.test(cli)) issues.cliPath = 'Expected a .mjs/.js file (bin/barocss-cad.mjs).';
  }
  if (opts.bindDoc) {
    const doc = clean(opts.docPath);
    if (doc && !/\.bcad$/i.test(doc)) issues.docPath = 'The bound document must end with .bcad.';
  }
  if (opts.bridge) {
    const url = clean(opts.bridgeUrl);
    let ok = false;
    try {
      const parsed = new URL(url);
      ok = parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      ok = false;
    }
    if (!ok) issues.bridgeUrl = 'Use an http(s) URL such as http://127.0.0.1:52024.';
  }
  return { issues };
}

export interface AgentMcpServerSpec {
  readonly command: string;
  readonly args: readonly string[];
}

/** The stdio MCP server launch spec shared by every client format. */
export function buildAgentMcpServerSpec(opts: AgentMcpOptions): AgentMcpServerSpec {
  const cliPath = clean(opts.cliPath);
  let command: string;
  const args: string[] = [];

  if (opts.launcher === 'node' && cliPath.length > 0) {
    command = 'node';
    args.push(cliPath, 'mcp');
  } else if (opts.launcher === 'global') {
    command = AGENT_MCP_GLOBAL_COMMAND;
    args.push('mcp');
  } else {
    command = 'npx';
    args.push('-y', AGENT_MCP_NPX_PACKAGE, 'mcp');
  }

  if (opts.structured) args.push('--structured');
  const workspace = clean(opts.workspaceDir);
  if (workspace) args.push('--workspace', workspace);
  const doc = clean(opts.docPath);
  if (opts.bindDoc && doc) args.push('--doc', doc);
  if (opts.stepLog) args.push('--step-log');
  const bridgeUrl = clean(opts.bridgeUrl);
  if (opts.bridge && bridgeUrl) args.push('--bridge-url', bridgeUrl);

  return Object.freeze({ command, args: Object.freeze(args) });
}

const SHELL_SAFE = /^[A-Za-z0-9_@%+=:,./-]+$/;

/** POSIX shell quoting: bare when safe, otherwise single-quoted with embedded `'` escaped. */
export function shellQuote(arg: string): string {
  if (arg === '') return "''";
  if (SHELL_SAFE.test(arg)) return arg;
  return `'${arg.replace(/'/g, `'\\''`)}'`;
}

const shellLine = (parts: readonly string[]): string => parts.map(shellQuote).join(' ');

/** `claude mcp add [--scope project] barocss-cad -- <command> <args…>` */
export function buildClaudeCodeCommand(opts: AgentMcpOptions): string {
  const spec = buildAgentMcpServerSpec(opts);
  const scopeArgs = opts.scope === 'project' ? ['--scope', 'project'] : [];
  return shellLine(['claude', 'mcp', 'add', ...scopeArgs, AGENT_MCP_SERVER_NAME, '--', spec.command, ...spec.args]);
}

/** `codex mcp add barocss_cad -- <command> <args…>` */
export function buildCodexCommand(opts: AgentMcpOptions): string {
  const spec = buildAgentMcpServerSpec(opts);
  return shellLine(['codex', 'mcp', 'add', AGENT_MCP_CODEX_SERVER_NAME, '--', spec.command, ...spec.args]);
}

/** One-command `barocss-cad init` installing SKILL.md + registering Claude Code / Codex. */
export function buildInitCommand(opts: AgentMcpOptions, clients: readonly ('claude' | 'codex')[] = ['claude', 'codex']): string {
  const cliPath = clean(opts.cliPath);
  const head =
    opts.launcher === 'node' && cliPath
      ? ['node', cliPath]
      : opts.launcher === 'global'
        ? [AGENT_MCP_GLOBAL_COMMAND]
        : ['npx', '-y', AGENT_MCP_NPX_PACKAGE];
  const parts = [...head, 'init', '--client', clients.join(','), '--scope', opts.scope];
  const workspace = clean(opts.workspaceDir);
  if (workspace) parts.push('--workspace', workspace);
  const doc = clean(opts.docPath);
  if (opts.bindDoc && doc) parts.push('--doc', doc);
  const bridgeUrl = clean(opts.bridgeUrl);
  if (opts.bridge && bridgeUrl) parts.push('--bridge-url', bridgeUrl);
  return shellLine(parts);
}

/** TOML basic string with `\`, `"` and control characters escaped. */
export function tomlString(value: string): string {
  const escaped = value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\n/g, '\\n')
    .replace(/\r/g, '\\r')
    .replace(/\t/g, '\\t');
  return `"${escaped}"`;
}

export function buildCodexToml(opts: AgentMcpOptions): string {
  const spec = buildAgentMcpServerSpec(opts);
  const args = spec.args.map(a => `  ${tomlString(a)},`).join('\n');
  return `[mcp_servers.${AGENT_MCP_CODEX_SERVER_NAME}]\ncommand = ${tomlString(spec.command)}\nargs = [\n${args}\n]\n`;
}

function mcpServersJson(entry: Record<string, unknown>): string {
  return `${JSON.stringify({ mcpServers: { [AGENT_MCP_SERVER_NAME]: entry } }, null, 2)}\n`;
}

export function buildClaudeCodeJson(opts: AgentMcpOptions): string {
  const spec = buildAgentMcpServerSpec(opts);
  return mcpServersJson({ type: 'stdio', command: spec.command, args: [...spec.args] });
}

export function buildCursorJson(opts: AgentMcpOptions): string {
  const spec = buildAgentMcpServerSpec(opts);
  return mcpServersJson({ command: spec.command, args: [...spec.args] });
}

export function buildGenericJson(opts: AgentMcpOptions): string {
  const spec = buildAgentMcpServerSpec(opts);
  return mcpServersJson({ type: 'stdio', command: spec.command, args: [...spec.args], env: {} });
}

export interface AgentMcpSnippets {
  /** One-line registration CLI command, when supported by the client. */
  readonly command: string | null;
  /** Config file snippet (JSON or TOML). */
  readonly config: string;
  readonly configLanguage: 'json' | 'toml';
  readonly configTarget: string;
}

export function buildAgentMcpSnippets(client: AgentMcpClient, opts: AgentMcpOptions): AgentMcpSnippets {
  const info = AGENT_MCP_CLIENTS.find(c => c.id === client) ?? AGENT_MCP_CLIENTS[0];
  const config =
    client === 'claude' ? buildClaudeCodeJson(opts)
      : client === 'codex' ? buildCodexToml(opts)
        : client === 'cursor' ? buildCursorJson(opts)
          : buildGenericJson(opts);
  const command = client === 'claude' ? buildClaudeCodeCommand(opts) : client === 'codex' ? buildCodexCommand(opts) : null;
  return Object.freeze({
    command,
    config,
    configLanguage: info.configLanguage,
    configTarget: info.configTarget(opts.scope),
  });
}

/** A filesystem-safe `<name>.bcad` suggestion from the open document's title. */
export function suggestDocFileName(title: string | null | undefined): string {
  const base = (title ?? '')
    .trim()
    .replace(/\.bcad$/i, '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return `${base || 'part'}.bcad`;
}
