// Local Antigravity CLI (`agy`) adapter: default local chat server runtime.
// Registers the studio's stdio MCP server via `agy mcp add` and runs
// `agy -p <prompt> --output-format stream-json --disable-slash-commands --mode auto`,
// streaming unified `ChatServerEvent`s and live `state { doc }` updates.
import { spawn as nodeSpawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, watch, writeFileSync, type FSWatcher } from 'node:fs';
import { homedir } from 'node:os';
import { basename, delimiter, dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import type { StateFile } from './cadMcp';
import { robotL3, robotL3Env } from './robotL3/tool';
import { SELECTED_FOLLOW_UP_REPAIR } from './selectedApprovalEvidence';
import {
  PROMPT_CHARS,
  readyTaskRunOffer,
  summarize,
  v1NameOf,
  type AgentRunnerStatus,
  type AgentTurnContext,
  type AgentTurnRequest,
  type AgentTurnRunner,
  type ChatServerEvent,
  type TurnImage,
  type TurnUsage,
} from './agentRunner';
import { isToolResultErrorText, MAX_TURNS, type CliSpawn } from './cliRunner';

export const AGY_DEFAULT_MODEL = 'default';
export const AGY_MCP_SERVER_NAME = 'barocss-cad';
export const AGY_UNAVAILABLE = 'Antigravity CLI (agy) is unavailable. Check the installation, sign in with agy login, then restart the chat server.';
export const AGY_START_FAILED = 'Could not start Antigravity CLI (agy). Check the installation and restart the chat server.';
export const AGY_MCP_REGISTER_FAILED = 'Could not register the BaroCSS CAD MCP server with Antigravity CLI (agy).';
export const AGY_TURN_FAILED = 'Antigravity CLI (agy) could not complete the turn. Try again or check the local chat server log.';
export const AGY_EXITED = 'Antigravity CLI (agy) stopped before completing the turn. Try again or check the local chat server log.';

const AGY_CAD_PREAMBLE = [
  '[BaroCSS CAD Studio Mode]',
  `You are connected to the active 3D CAD document via the \`${AGY_MCP_SERVER_NAME}\` MCP server.`,
  `You MUST use the \`${AGY_MCP_SERVER_NAME}\` MCP tools (prefer \`model\` for CAD scripts or \`features\` / \`query\` / \`describe\`) to actually create or modify the 3D B-Rep geometry in the active document — do not only describe it in text.`,
  'Build incrementally so the user sees the 3D model update live, then briefly summarize what was built.',
].join(' ');

const CAD_TOOL_NAMES = new Set([
  'assembly', 'describe', 'drawing', 'features', 'history', 'image',
  'library', 'model', 'print', 'proposals', 'query', 'requirements', 'subd',
]);

export interface AgyMcpRegisterOptions {
  serverName?: string;
  mcpScript: string;
  statePath: string;
  env: Record<string, string>;
  workDir: string;
}

export type AgyMcpRegister = (options: AgyMcpRegisterOptions) => Promise<void>;

export interface AgyRunnerOptions {
  /** The `agy` executable (default: `agy` on PATH, `~/.local/bin/agy`, or `CAD_STUDIO_AGY`). */
  agy?: string;
  /** The bundled MCP server script run with Node (registered via `agy mcp add`). */
  mcpScript?: string;
  /** Optional model override (omit to use the account default). */
  model?: string;
  /** Optional custom spawn function for testing. */
  spawn?: CliSpawn;
  /** Optional custom MCP registration hook for testing (defaults to running `agy mcp add`). */
  registerMcp?: AgyMcpRegister;
  /** Default working directory (also used for `--version` checks). */
  workDir: string;
  /** Agent execution mode (default: `'auto'`). */
  mode?: 'auto' | 'accept-edits' | 'plan';
  /** Whether to pass `--dangerously-skip-permissions` for sandboxed MCP tools (defaults to `Boolean(mcpScript)`). */
  skipPermissions?: boolean;
  /** Interval in ms to poll `statePath` for live viewport updates (default: 250). */
  statePollMs?: number;
}

export interface AgyArgsOptions {
  prompt: string;
  session?: string;
  model?: string;
  mode?: 'auto' | 'accept-edits' | 'plan';
  skipPermissions?: boolean;
  codeFirst?: boolean;
  hasImages?: boolean;
}

export interface AgyParsedLine {
  sessionId?: string;
  events: ChatServerEvent[];
  usage?: TurnUsage;
  status?: 'SUCCESS' | 'ERROR';
  error?: string;
  finalResponse?: string;
  toolCompleted?: boolean;
}

/** Resolves the `agy` binary from explicit option, `CAD_STUDIO_AGY`, `PATH`, or `~/.local/bin/agy`. */
export function resolveAgyBinary(explicit?: string, env: NodeJS.ProcessEnv = process.env): string {
  if (explicit?.trim()) return explicit.trim();
  const fromEnv = env.CAD_STUDIO_AGY?.trim();
  if (fromEnv) return fromEnv;

  const binName = process.platform === 'win32' ? 'agy.exe' : 'agy';
  const pathDirs = (env.PATH ?? '').split(delimiter).filter(Boolean);
  for (const dir of pathDirs) {
    if (existsSync(join(dir, binName))) return 'agy';
  }

  const localBin = join(homedir(), '.local', 'bin', binName);
  if (existsSync(localBin)) return localBin;

  return 'agy';
}

/** Builds `agy mcp add` arguments (all flags strictly precede `<name>`). */
export function agyMcpAddArgs(o: Omit<AgyMcpRegisterOptions, 'workDir'>): string[] {
  const envArgs: string[] = [];
  for (const [k, v] of Object.entries(o.env)) {
    envArgs.push('-e', `${k}=${v}`);
  }
  return [
    'mcp', 'add',
    '-t', 'stdio',
    ...envArgs,
    o.serverName ?? AGY_MCP_SERVER_NAME,
    process.execPath,
    o.mcpScript,
    o.statePath,
  ];
}

/** Builds CLI arguments for one `agy` print-mode streaming turn. */
export function agyArgs(o: AgyArgsOptions): string[] {
  const explicitModel = o.model && o.model !== AGY_DEFAULT_MODEL ? o.model : undefined;
  return [
    '-p', o.prompt,
    '--output-format', 'stream-json',
    '--disable-slash-commands',
    ...(o.codeFirst
      ? [
          ...(o.hasImages ? ['--mode', o.mode ?? 'auto'] : []),
          '--effort', 'low',
        ]
      : ['--mode', o.mode ?? 'auto']),
    ...(!o.codeFirst && o.skipPermissions ? ['--dangerously-skip-permissions'] : []),
    ...(o.session ? ['--conversation', o.session] : []),
    ...(explicitModel ? ['--model', explicitModel] : []),
  ];
}

function imageExt(mediaType: string): string {
  switch (mediaType) {
    case 'image/jpeg': return 'jpg';
    case 'image/webp': return 'webp';
    case 'image/gif': return 'gif';
    default: return 'png';
  }
}

function writeTurnImages(workDir: string, images: TurnImage[]): { dir: string; paths: string[] } | null {
  if (!images.length) return null;
  const dir = mkdtempSync(join(workDir, 'agy-images-'));
  const paths: string[] = [];
  for (let i = 0; i < images.length; i++) {
    const img = images[i];
    const filePath = join(dir, `attachment-${i + 1}.${imageExt(img.media_type)}`);
    writeFileSync(filePath, Buffer.from(img.data, 'base64'));
    paths.push(filePath);
  }
  return { dir, paths };
}

function stringifyToolOutput(value: unknown): string {
  if (typeof value === 'string') return value;
  if (value === undefined || value === null) return '';
  try { return JSON.stringify(value); } catch { return String(value); }
}

/** Parses one NDJSON line emitted by `agy --output-format stream-json`. */
export function parseAgyStreamLine(line: string): AgyParsedLine | null {
  const trimmed = line.trim();
  if (!trimmed) return null;
  let m: Record<string, unknown>;
  try { m = JSON.parse(trimmed) as Record<string, unknown>; } catch { return null; }
  if (!m || typeof m !== 'object') return null;

  const events: ChatServerEvent[] = [];
  let sessionId: string | undefined = typeof m.conversation_id === 'string' && m.conversation_id
    ? m.conversation_id
    : undefined;

  if (m.event === 'init') {
    const initObj = m.init && typeof m.init === 'object' ? (m.init as Record<string, unknown>) : undefined;
    const initId = initObj?.conversation_id;
    if (!sessionId && typeof initId === 'string' && initId) sessionId = initId;
    return { ...(sessionId ? { sessionId } : {}), events };
  }

  if (m.event === 'step_update' && m.step_update && typeof m.step_update === 'object') {
    const u = m.step_update as Record<string, unknown>;
    if (!sessionId && typeof u.conversation_id === 'string' && u.conversation_id) sessionId = u.conversation_id;

    if (typeof u.thinking_delta === 'string' && u.thinking_delta.length > 0) {
      events.push({ type: 'reasoning', delta: u.thinking_delta });
    }
    if (typeof u.text_delta === 'string' && u.text_delta.length > 0) {
      events.push({ type: 'text', delta: u.text_delta });
    }

    const stepType = typeof u.step_type === 'string' ? u.step_type.toLowerCase() : '';
    const toolInfo = u.tool_info && typeof u.tool_info === 'object' ? (u.tool_info as Record<string, unknown>) : undefined;
    const isLegacyToolStep = stepType === 'tool_call'
      || stepType === 'tool_use'
      || stepType === 'mcp_tool_call'
      || stepType === 'tool_result'
      || stepType === 'function_call'
      || Boolean(u.tool_call || u.mcp_tool_call);
    const isAgyToolStep = stepType === 'tool' || Boolean(toolInfo);

    let toolCompleted = false;
    if ((isLegacyToolStep || isAgyToolStep) && (u.state === 'DONE' || stepType === 'tool_result')) {
      const rawToolObj = u.tool_call ?? u.mcp_tool_call ?? toolInfo ?? u;
      const toolObj = rawToolObj && typeof rawToolObj === 'object' ? (rawToolObj as Record<string, unknown>) : u;
      let rawName = String(toolObj.name ?? toolObj.tool_name ?? u.tool_name ?? 'tool');
      let input: unknown = toolObj.input ?? toolObj.arguments ?? toolObj.args ?? toolObj.parameters ?? u.tool_input ?? u.input ?? {};
      let shouldEmit = isLegacyToolStep;

      if (rawName === 'call_mcp_tool' && input && typeof input === 'object') {
        const params = input as Record<string, unknown>;
        const serverName = typeof params.ServerName === 'string' ? params.ServerName : '';
        const mcpToolName = typeof params.ToolName === 'string' ? params.ToolName : '';
        if (mcpToolName && (!serverName || serverName === AGY_MCP_SERVER_NAME || serverName === 'cad')) {
          rawName = mcpToolName;
          input = params.Arguments ?? {};
          shouldEmit = true;
        }
      } else if (isAgyToolStep && !isLegacyToolStep) {
        const stripped = rawName.replace(/^(?:mcp__(?:barocss-cad|cad)__|cad[:./])/, '');
        if (stripped !== rawName || CAD_TOOL_NAMES.has(stripped)) {
          shouldEmit = true;
        }
      }

      if (shouldEmit) {
        const name = rawName.replace(/^(?:mcp__(?:barocss-cad|cad)__|cad[:./])/, '');
        const outputText = stringifyToolOutput(toolObj.output ?? toolObj.result ?? u.tool_output ?? u.output ?? u.result);
        const handler = v1NameOf(name, input);
        const isError = Boolean(toolObj.is_error || u.is_error || u.error || (outputText && isToolResultErrorText(outputText)));
        const offer = !isError && handler === 'inspect_local_task_plan' ? readyTaskRunOffer(outputText, input) : null;
        events.push({
          type: 'tool',
          name,
          input,
          summary: summarize(handler, outputText || '{}', isError),
          isError,
          ...(offer ? { taskRunOffer: offer } : {}),
        });
        toolCompleted = true;
      }
    }

    return {
      ...(sessionId ? { sessionId } : {}),
      events,
      ...(toolCompleted ? { toolCompleted: true } : {}),
    };
  }

  if (m.event === 'result' && m.result && typeof m.result === 'object') {
    const r = m.result as Record<string, unknown>;
    if (!sessionId && typeof r.conversation_id === 'string' && r.conversation_id) sessionId = r.conversation_id;

    let usage: TurnUsage | undefined;
    if (r.usage && typeof r.usage === 'object') {
      const u = r.usage as Record<string, unknown>;
      const parsed: TurnUsage = {
        ...(typeof u.input_tokens === 'number' ? { input_tokens: u.input_tokens } : {}),
        ...(typeof u.output_tokens === 'number' ? { output_tokens: u.output_tokens } : {}),
        ...(typeof u.cache_read_tokens === 'number'
          ? { cache_read_input_tokens: u.cache_read_tokens }
          : typeof u.cache_read_input_tokens === 'number'
            ? { cache_read_input_tokens: u.cache_read_input_tokens }
            : {}),
      };
      if (Object.keys(parsed).length > 0) usage = parsed;
    }

    const status: 'SUCCESS' | 'ERROR' = r.status === 'ERROR' || r.is_error === true ? 'ERROR' : 'SUCCESS';
    const finalResponse = typeof r.response === 'string' && r.response.length > 0 ? r.response : undefined;
    const error = status === 'ERROR'
      ? (typeof r.error === 'string' && r.error ? r.error : finalResponse ?? AGY_TURN_FAILED)
      : undefined;

    return {
      ...(sessionId ? { sessionId } : {}),
      events,
      ...(usage ? { usage } : {}),
      status,
      ...(error ? { error } : {}),
      ...(finalResponse ? { finalResponse } : {}),
    };
  }

  return null;
}

/** Creates the Local Antigravity CLI (`agy`) `AgentTurnRunner` adapter. */
export function createAgyRunner(options: AgyRunnerOptions): AgentTurnRunner {
  const agy = resolveAgyBinary(options.agy);
  const configuredModel = options.model ?? process.env.CAD_STUDIO_CHAT_MODEL;
  const statusModel = configuredModel || AGY_DEFAULT_MODEL;
  const spawn: CliSpawn = options.spawn ?? ((c, a, o) => nodeSpawn(c, a, { cwd: o.cwd, env: o.env, stdio: ['ignore', 'pipe', 'pipe'] }));
  const workDir = options.workDir;

  let version: Promise<string | null> | null = null;
  const agyVersion = () => version ??= new Promise(resolve => {
    try {
      const p = spawn(agy, ['--version'], { cwd: workDir, env: process.env });
      let out = '';
      p.stdout?.on('data', d => { out += d; });
      p.on('error', () => resolve(null));
      p.on('close', code => resolve(code === 0 ? out.trim() : null));
    } catch { resolve(null); }
  });

  return {
    runtime: 'agy',

    async status(): Promise<AgentRunnerStatus> {
      const v = await agyVersion();
      return v
        ? { enabled: true, model: statusModel, via: 'agy CLI', runtime: 'agy' }
        : { enabled: false, model: statusModel, runtime: 'agy', reason: AGY_UNAVAILABLE };
    },

    async runTurn(request: AgentTurnRequest, ctx: AgentTurnContext): Promise<void> {
      const model = request.model ?? configuredModel;
      const maxTurns = request.maxTurns ?? MAX_TURNS;
      const codeFirst = request.codeFirst === true;

      const imageBundle = writeTurnImages(request.workDir, request.images);
      const imageNote = imageBundle
        ? `\n\n[Attached viewport/reference images saved locally; inspect with view_file:\n${imageBundle.paths.map(p => `- ${p}`).join('\n')}]`
        : '';
      const cadPreamble = !codeFirst && options.mcpScript ? `${AGY_CAD_PREAMBLE}\n\n` : '';
      const prompt = `${cadPreamble}${request.prompt}${imageNote}`;

      const defaultRegisterMcp: AgyMcpRegister = async regOpts => {
        const regArgs = agyMcpAddArgs(regOpts);
        await new Promise<void>((resolve, reject) => {
          let proc: ChildProcess;
          try {
            proc = spawn(agy, regArgs, { cwd: regOpts.workDir, env: { ...process.env } });
          } catch (err) {
            reject(err);
            return;
          }
          let regStderr = '';
          proc.stderr?.on('data', d => { regStderr = (regStderr + d).slice(-1000); });
          proc.on('error', err => reject(err));
          proc.on('close', code => {
            if (code === 0) resolve();
            else reject(new Error(`agy mcp add exited with code ${code}: ${regStderr.trim()}`));
          });
        });
      };

      const read = (): StateFile | null => {
        try { return JSON.parse(readFileSync(request.statePath, 'utf8')); }
        catch { return null; }
      };

      let watcher: FSWatcher | null = null;
      let pollTimer: ReturnType<typeof setInterval> | null = null;
      const stopStateWatch = () => {
        if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
        if (watcher) { try { watcher.close(); } catch { /* ignore */ } watcher = null; }
      };

      try {
        if (!codeFirst && options.mcpScript) {
          const mcpEnv: Record<string, string> = {
            CAD_CHAT_STATE: request.statePath,
            ...(request.selectedTools.nativeCheck && request.taskRunDir ? { CAD_CHAT_TASK_RUN_ROOT: request.taskRunDir } : {}),
            CAD_MAX_TURNS: String(maxTurns),
            CAD_MODEL: model ?? AGY_DEFAULT_MODEL,
            CAD_PROMPT: request.rawText.slice(0, PROMPT_CHARS),
            CAD_AUTONOMY: String(request.autonomyLevel),
            ...(robotL3() ? robotL3Env() : {}),
            ...(request.teamDir ? { CAD_TEAM_LIBRARIES: request.teamDir } : {}),
          };
          const registerMcp = options.registerMcp ?? defaultRegisterMcp;
          try {
            await registerMcp({
              serverName: AGY_MCP_SERVER_NAME,
              mcpScript: options.mcpScript,
              statePath: request.statePath,
              env: mcpEnv,
              workDir: request.workDir,
            });
          } catch (error) {
            console.error('[cad-studio chat] Failed to register barocss-cad MCP server with agy:', error);
            ctx.emit({ type: 'done', end: 'error', error: AGY_MCP_REGISTER_FAILED });
            return;
          }
        }

        const skipPermissions = codeFirst ? false : (options.skipPermissions ?? Boolean(options.mcpScript));
        const args = agyArgs({
          prompt,
          ...(request.session ? { session: request.session } : {}),
          ...(model ? { model } : {}),
          mode: options.mode ?? 'auto',
          ...(skipPermissions ? { skipPermissions: true } : {}),
          ...(codeFirst ? { codeFirst: true } : {}),
          ...(imageBundle ? { hasImages: true } : {}),
        });

        let child: ChildProcess;
        try {
          child = spawn(agy, args, { cwd: request.workDir, env: { ...process.env } });
        } catch (error) {
          console.error('[cad-studio chat] Could not start Antigravity CLI (agy):', error);
          ctx.emit({ type: 'done', end: 'error', error: AGY_START_FAILED });
          return;
        }

        let aborted = false;
        let session: string | undefined = request.session;
        let failure: string | undefined;
        let stderr = '';
        let streamedText = false;
        let finalResponse: string | undefined;
        let sentVersion = 0;
        let sentOps = 0;
        let usage: TurnUsage | undefined;

        const newOps = (f: StateFile | null) => {
          const all = f?.ops ?? [];
          const out = all.slice(sentOps);
          sentOps = all.length;
          return out.length ? { ops: out } : {};
        };

        const emitStateIfChanged = (f: StateFile | null) => {
          if (f?.changed && (f.version === undefined || f.version > sentVersion)) {
            sentVersion = f.version ?? (sentVersion + 1);
            ctx.emit({ type: 'state', doc: f.doc, ...newOps(f) });
          }
        };

        const stateDir = dirname(request.statePath);
        const stateFileName = basename(request.statePath);
        try {
          watcher = watch(stateDir, (_eventType, filename) => {
            if (!aborted && (!filename || filename === stateFileName)) {
              emitStateIfChanged(read());
            }
          });
          watcher.on('error', () => { /* fallback to interval polling */ });
        } catch {
          // Directory watch unavailable; interval polling still runs
        }
        const pollMs = Math.max(50, options.statePollMs ?? 250);
        pollTimer = setInterval(() => {
          if (!aborted) emitStateIfChanged(read());
        }, pollMs);

        const onAbort = () => {
          aborted = true;
          stopStateWatch();
          child.kill('SIGTERM');
        };
        ctx.signal.addEventListener('abort', onAbort, { once: true });
        if (ctx.signal.aborted) onAbort();

        child.stderr?.on('data', d => { stderr = (stderr + d).slice(-2000); });

        const lines = createInterface({ input: child.stdout! });
        lines.on('line', line => {
          const parsed = parseAgyStreamLine(line);
          if (!parsed) return;
          if (parsed.sessionId) session = parsed.sessionId;
          if (parsed.usage) usage = parsed.usage;
          if (parsed.finalResponse) finalResponse = parsed.finalResponse;
          if (parsed.status === 'ERROR') {
            console.error('[cad-studio chat] Antigravity CLI (agy) turn failed:', parsed.error);
            failure = parsed.error ?? AGY_TURN_FAILED;
          }
          for (const ev of parsed.events) {
            if (ev.type === 'text') streamedText = true;
            if (ev.type === 'tool') {
              const s = read();
              const handler = v1NameOf(ev.name, ev.input);
              const op = handler === SELECTED_FOLLOW_UP_REPAIR && !ev.isError ? s?.ops?.at(-1) : undefined;
              const proposal = op?.tool === handler ? op.effect.proposals.find(p => p.follow_up_repair) : undefined;
              ctx.emit(proposal ? { ...ev, proposalRef: { id: proposal.id, at: proposal.at } } : ev);
              emitStateIfChanged(s);
            } else {
              ctx.emit(ev);
            }
          }
        });

        const code = await new Promise<number | null>(resolve => {
          child.on('error', error => {
            console.error('[cad-studio chat] Antigravity CLI (agy) process error:', error);
            failure = AGY_START_FAILED;
            resolve(null);
          });
          child.on('close', resolve);
        });
        ctx.signal.removeEventListener('abort', onAbort);
        stopStateWatch();

        if (!aborted && !failure && !streamedText && finalResponse) {
          ctx.emit({ type: 'text', delta: finalResponse });
        }

        const s = read();
        if (!aborted && code !== 0 && !failure) {
          console.error('[cad-studio chat] Antigravity CLI (agy) stopped before completing the turn:', code, stderr.trim());
          failure = AGY_EXITED;
        }

        if (!aborted) emitStateIfChanged(s);

        ctx.emit({
          type: 'done',
          ...(s?.changed ? { doc: s.doc } : {}),
          ...newOps(s),
          ...(s?.versionsChanged && s.versions ? { versions: s.versions } : {}),
          ...(s?.versionsWanted?.length ? { versionsWanted: s.versionsWanted } : {}),
          ...(s?.selection ? { selection: s.selection } : {}),
          ...(session ? { session } : {}),
          end: aborted ? 'aborted' : failure ? 'error' : 'done',
          ...(failure ? { error: failure } : {}),
          ...(usage ? { usage } : {}),
        });
      } finally {
        stopStateWatch();
        if (imageBundle) rmSync(imageBundle.dir, { recursive: true, force: true });
      }
    },
  };
}
