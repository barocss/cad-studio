// Local Antigravity CLI (`agy`) adapter: default local chat server runtime.
// Runs `agy -p <prompt> --output-format stream-json --disable-slash-commands --mode auto`
// with per-session MCP server config (`--settings`) and streams unified `ChatServerEvent`s.
import { spawn as nodeSpawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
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
export const AGY_UNAVAILABLE = 'Antigravity CLI (agy) is unavailable. Check the installation, sign in with agy login, then restart the chat server.';
export const AGY_START_FAILED = 'Could not start Antigravity CLI (agy). Check the installation and restart the chat server.';
export const AGY_TURN_FAILED = 'Antigravity CLI (agy) could not complete the turn. Try again or check the local chat server log.';
export const AGY_EXITED = 'Antigravity CLI (agy) stopped before completing the turn. Try again or check the local chat server log.';

export interface AgyRunnerOptions {
  /** The `agy` executable (default: `agy` on PATH, `~/.local/bin/agy`, or `CAD_STUDIO_AGY`). */
  agy?: string;
  /** The bundled MCP server script run with Node (passed via per-session `--settings`). */
  mcpScript?: string;
  /** Optional model override (omit to use the account default). */
  model?: string;
  /** Optional custom spawn function for testing. */
  spawn?: CliSpawn;
  /** Default working directory (also used for `--version` checks). */
  workDir: string;
  /** Agent execution mode (default: `'auto'`). */
  mode?: 'auto' | 'accept-edits' | 'plan';
  /** Whether to pass `--dangerously-skip-permissions` for sandboxed MCP tools. */
  skipPermissions?: boolean;
}

export interface AgyArgsOptions {
  prompt: string;
  session?: string;
  model?: string;
  settingsPath?: string;
  mode?: 'auto' | 'accept-edits' | 'plan';
  skipPermissions?: boolean;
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

/** Builds CLI arguments for one `agy` print-mode streaming turn. */
export function agyArgs(o: AgyArgsOptions): string[] {
  const explicitModel = o.model && o.model !== AGY_DEFAULT_MODEL ? o.model : undefined;
  return [
    '-p', o.prompt,
    '--output-format', 'stream-json',
    '--disable-slash-commands',
    '--mode', o.mode ?? 'auto',
    ...(o.skipPermissions ? ['--dangerously-skip-permissions'] : []),
    ...(o.session ? ['--conversation', o.session] : []),
    ...(explicitModel ? ['--model', explicitModel] : []),
    ...(o.settingsPath ? ['--settings', o.settingsPath] : []),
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
    const isToolStep = stepType === 'tool_call'
      || stepType === 'tool_use'
      || stepType === 'mcp_tool_call'
      || stepType === 'tool_result'
      || stepType === 'function_call'
      || Boolean(u.tool_call || u.mcp_tool_call);

    let toolCompleted = false;
    if (isToolStep && (u.state === 'DONE' || stepType === 'tool_result')) {
      const rawToolObj = u.tool_call ?? u.mcp_tool_call ?? u;
      const toolObj = rawToolObj && typeof rawToolObj === 'object' ? (rawToolObj as Record<string, unknown>) : u;
      const rawName = String(toolObj.name ?? toolObj.tool_name ?? u.tool_name ?? 'tool');
      const name = rawName.replace(/^(?:mcp__cad__|cad[:./])/, '');
      const input = toolObj.input ?? toolObj.arguments ?? toolObj.args ?? u.tool_input ?? u.input ?? {};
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

      const imageBundle = writeTurnImages(request.workDir, request.images);
      const imageNote = imageBundle
        ? `\n\n[Attached viewport/reference images saved locally; inspect with view_file:\n${imageBundle.paths.map(p => `- ${p}`).join('\n')}]`
        : '';
      const prompt = `${request.prompt}${imageNote}`;

      let settingsPath: string | undefined;
      if (options.mcpScript) {
        settingsPath = join(dirname(request.statePath), 'agy-settings.json');
        const mcpSettings = {
          mcpServers: {
            cad: {
              command: process.execPath,
              args: [options.mcpScript],
              env: {
                CAD_CHAT_STATE: request.statePath,
                ...(request.selectedTools.nativeCheck && request.taskRunDir ? { CAD_CHAT_TASK_RUN_ROOT: request.taskRunDir } : {}),
                CAD_MAX_TURNS: String(maxTurns),
                CAD_MODEL: model ?? AGY_DEFAULT_MODEL,
                CAD_PROMPT: request.rawText.slice(0, PROMPT_CHARS),
                CAD_AUTONOMY: String(request.autonomyLevel),
                ...(robotL3() ? robotL3Env() : {}),
                ...(request.teamDir ? { CAD_TEAM_LIBRARIES: request.teamDir } : {}),
              },
            },
          },
        };
        writeFileSync(settingsPath, JSON.stringify(mcpSettings, null, 2));
      }

      const args = agyArgs({
        prompt,
        ...(request.session ? { session: request.session } : {}),
        ...(model ? { model } : {}),
        ...(settingsPath ? { settingsPath } : {}),
        mode: options.mode ?? 'auto',
        ...(options.skipPermissions ? { skipPermissions: true } : {}),
      });

      const read = (): StateFile | null => {
        try { return JSON.parse(readFileSync(request.statePath, 'utf8')); }
        catch { return null; }
      };

      try {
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

        const onAbort = () => {
          aborted = true;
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
        if (settingsPath) rmSync(settingsPath, { force: true });
        if (imageBundle) rmSync(imageBundle.dir, { recursive: true, force: true });
      }
    },
  };
}
