import assert from 'node:assert/strict';
import { mkdtempSync, renameSync, rmSync, statSync, watch, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  AGENT_MCP_CLIENTS,
  AGENT_MCP_DEFAULT_OPTIONS,
  AGENT_MCP_DOCS_URL,
  AGENT_SKILL_TOPICS,
  buildAgentMcpServerSpec,
  buildAgentMcpSnippets,
  buildClaudeCodeCommand,
  buildCodexCommand,
  buildCodexToml,
  buildInitCommand,
  shellQuote,
  skillTopicUrl,
  suggestDocFileName,
  tomlString,
  validateAgentMcpOptions,
  type AgentMcpOptions,
} from '../src/ui/agentMcpSetupModel';
import {
  createSingleFlight,
  createWriteCoalescer,
  fileStampOf,
  isWatchedFileEvent,
  shouldEmitStamp,
  type CoalescerTimers,
} from '../src/storage/liveFileWatch';
import { clampHandleValueBoxPosition } from '../src/viewport/HandleValueBox';

interface FakeClock {
  readonly timers: CoalescerTimers;
  advance(ms: number): void;
}

function makeFakeClock(start = 1000): FakeClock {
  let now = start;
  let nextId = 1;
  const scheduled = new Map<number, { due: number; fn: () => void }>();

  return {
    timers: {
      now: () => now,
      setTimeout(fn: () => void, ms: number) {
        const id = nextId++;
        scheduled.set(id, { due: now + Math.max(0, ms), fn });
        return id;
      },
      clearTimeout(handle: unknown) {
        scheduled.delete(handle as number);
      },
    },
    advance(ms: number) {
      const target = now + ms;
      while (true) {
        let earliestId: number | null = null;
        let earliestDue = Infinity;
        for (const [id, entry] of scheduled) {
          if (entry.due <= target && entry.due < earliestDue) {
            earliestDue = entry.due;
            earliestId = id;
          }
        }
        if (earliestId === null) break;
        const entry = scheduled.get(earliestId)!;
        scheduled.delete(earliestId);
        now = entry.due;
        entry.fn();
      }
      now = target;
    },
  };
}

test('MCP setup generators produce canonical Claude Code, Codex, Cursor & Generic stdio configs', () => {
  const opts: AgentMcpOptions = {
    ...AGENT_MCP_DEFAULT_OPTIONS,
    docPath: './Bracket-01.bcad',
    stepLog: true,
    bridge: true,
    bridgeUrl: 'http://127.0.0.1:52024',
  };

  assert.equal(AGENT_MCP_CLIENTS.length, 4);
  assert.equal(AGENT_MCP_DOCS_URL, 'https://cad-docs.barocss.com/guide/claude-codex-mcp');
  assert.equal(AGENT_SKILL_TOPICS.length, 10);
  assert.ok(skillTopicUrl('sheet-metal').endsWith('/domains/sheet-metal.md'));

  const spec = buildAgentMcpServerSpec(opts);
  assert.equal(spec.command, 'npx');
  assert.deepEqual(spec.args, [
    '-y',
    '@barocss/cad-cli',
    'mcp',
    '--structured',
    '--doc',
    './Bracket-01.bcad',
    '--step-log',
    '--bridge-url',
    'http://127.0.0.1:52024',
  ]);

  // Claude Code CLI + JSON
  const claude = buildAgentMcpSnippets('claude', opts);
  assert.equal(
    claude.command,
    'claude mcp add barocss-cad -- npx -y @barocss/cad-cli mcp --structured --doc ./Bracket-01.bcad --step-log --bridge-url http://127.0.0.1:52024',
  );
  const claudeJson = JSON.parse(claude.config) as { mcpServers: Record<string, { type: string; command: string; args: string[] }> };
  assert.equal(claudeJson.mcpServers['barocss-cad'].type, 'stdio');
  assert.equal(claudeJson.mcpServers['barocss-cad'].command, 'npx');
  assert.equal(claude.configTarget, '~/.claude.json');

  // OpenAI Codex CLI + TOML
  const codex = buildAgentMcpSnippets('codex', opts);
  assert.equal(
    codex.command,
    'codex mcp add barocss_cad -- npx -y @barocss/cad-cli mcp --structured --doc ./Bracket-01.bcad --step-log --bridge-url http://127.0.0.1:52024',
  );
  assert.equal(codex.configLanguage, 'toml');
  assert.match(codex.config, /^\[mcp_servers\.barocss_cad\]/m);
  assert.match(codex.config, /command = "npx"/);
  assert.match(codex.config, /"--step-log"/);
  assert.equal(codex.configTarget, '~/.codex/config.toml');

  // Cursor JSON (project scope)
  const cursor = buildAgentMcpSnippets('cursor', { ...opts, scope: 'project' });
  assert.equal(cursor.command, null);
  assert.equal(cursor.configTarget, '<project>/.cursor/mcp.json');
  const cursorJson = JSON.parse(cursor.config) as { mcpServers: Record<string, { command: string; args: string[] }> };
  assert.deepEqual(cursorJson.mcpServers['barocss-cad'].args, [...spec.args]);

  // Generic stdio MCP JSON
  const generic = buildAgentMcpSnippets('generic', opts);
  assert.equal(generic.command, null);
  const genericJson = JSON.parse(generic.config) as { mcpServers: Record<string, { type: string; env: Record<string, string> }> };
  assert.equal(genericJson.mcpServers['barocss-cad'].type, 'stdio');
  assert.deepEqual(genericJson.mcpServers['barocss-cad'].env, {});
});

test('MCP setup handles launchers, quoting, TOML escaping, validation & doc filename suggestions', () => {
  assert.equal(suggestDocFileName('Bracket 01 (Rev A)'), 'Bracket-01-Rev-A.bcad');
  assert.equal(suggestDocFileName('housing.bcad'), 'housing.bcad');
  assert.equal(suggestDocFileName('   '), 'part.bcad');

  assert.equal(shellQuote('./simple.bcad'), './simple.bcad');
  assert.equal(shellQuote("./team's bracket.bcad"), "'./team'\\''s bracket.bcad'");
  assert.equal(tomlString('C:\\parts\\"a".bcad'), '"C:\\\\parts\\\\\\"a\\".bcad"');

  // Global CLI + project scope + spaces in path
  const globalOpts: AgentMcpOptions = {
    ...AGENT_MCP_DEFAULT_OPTIONS,
    launcher: 'global',
    scope: 'project',
    bindDoc: true,
    docPath: './my bracket.bcad',
  };
  assert.equal(
    buildClaudeCodeCommand(globalOpts),
    "claude mcp add --scope project barocss-cad -- barocss-cad mcp --structured --doc './my bracket.bcad'",
  );
  assert.equal(
    buildCodexCommand(globalOpts),
    "codex mcp add barocss_cad -- barocss-cad mcp --structured --doc './my bracket.bcad'",
  );
  assert.match(buildInitCommand(globalOpts, ['claude', 'codex']), /^barocss-cad init --client claude,codex --scope project/);

  // Local repo `node` launcher + validation
  const badNode = validateAgentMcpOptions({
    ...AGENT_MCP_DEFAULT_OPTIONS,
    launcher: 'node',
    cliPath: '/tmp/not-js.txt',
    bindDoc: true,
    docPath: './wrong.step',
    bridge: true,
    bridgeUrl: 'ftp://invalid',
  });
  assert.ok(badNode.issues.cliPath);
  assert.ok(badNode.issues.docPath);
  assert.ok(badNode.issues.bridgeUrl);

  // Disabled options never raise issues
  const cleanDisabled = validateAgentMcpOptions({
    ...AGENT_MCP_DEFAULT_OPTIONS,
    launcher: 'npx',
    cliPath: '',
    bindDoc: false,
    docPath: 'bad-ext.txt',
    bridge: false,
    bridgeUrl: 'not-a-url',
  });
  assert.deepEqual(cleanDisabled.issues, {});
  assert.match(buildCodexToml({ ...AGENT_MCP_DEFAULT_OPTIONS, launcher: 'node', cliPath: '/abs/barocss-cad.mjs' }), /command = "node"/);
});

test('liveFileWatch filters parent-dir events, coalesces bursts with maxWait cap, and deduplicates single-flight reloads', async () => {
  // Event filtering
  assert.equal(isWatchedFileEvent('bracket.bcad', 'bracket.bcad'), true);
  assert.equal(isWatchedFileEvent('bracket.bcad', null), true);
  assert.equal(isWatchedFileEvent('bracket.bcad', 'bracket.bcad.1234.tmp'), false);
  assert.equal(isWatchedFileEvent('bracket.bcad', '.#bracket.bcad'), false);
  assert.equal(isWatchedFileEvent('bracket.bcad', '.~lock.bracket.bcad#'), false);
  assert.equal(isWatchedFileEvent('bracket.bcad', 'bracket.bcad.swp'), false);
  assert.equal(isWatchedFileEvent('bracket.bcad', 'sibling.bcad'), false);

  // Stamp comparison
  assert.equal(fileStampOf({ mtimeMs: 1700000000123.4, size: 4096 }), '1700000000123:4096');
  assert.equal(fileStampOf(null), null);
  assert.equal(shouldEmitStamp('100:50', '100:50'), false);
  assert.equal(shouldEmitStamp(null, '100:50'), false);
  assert.equal(shouldEmitStamp('200:55', '100:50'), true);

  // Coalescer trailing quiet + maxWait cap
  const clock = makeFakeClock(0);
  const flushes: number[] = [];
  const coalescer = createWriteCoalescer(count => flushes.push(count), {
    quietMs: 100,
    maxWaitMs: 300,
    timers: clock.timers,
  });

  coalescer.notify();
  clock.advance(80);
  coalescer.notify();
  clock.advance(80);
  coalescer.notify();
  clock.advance(80);
  coalescer.notify();
  assert.deepEqual(flushes, []);
  // Total elapsed reaches 300ms (maxWaitMs), forcing a flush even though last event was 60ms ago.
  clock.advance(60);
  assert.deepEqual(flushes, [4]);
  assert.equal(coalescer.pending, false);

  // Cancel drops pending burst
  coalescer.notify();
  coalescer.cancel();
  clock.advance(500);
  assert.deepEqual(flushes, [4]);

  // Single-flight reload: N arrivals during an active reload collapse to 1 in-flight + 1 trailing latest
  const started: string[] = [];
  let releaseFirst!: () => void;
  const firstGate = new Promise<void>(resolve => { releaseFirst = resolve; });
  const flight = createSingleFlight<string>(async stamp => {
    started.push(stamp);
    if (stamp === 'v1') await firstGate;
  });

  const p1 = flight.run('v1');
  void flight.run('v2');
  void flight.run('v3');
  void flight.run('v4');
  assert.equal(flight.busy, true);
  assert.deepEqual(started, ['v1']);
  releaseFirst();
  await p1;
  assert.equal(flight.busy, false);
  assert.deepEqual(started, ['v1', 'v4']);
});

test('parent-directory fs.watch survives atomic temp+rename writes and coalesces rapid agent bursts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'bcad-studio-live-watch-'));
  const target = join(dir, 'live.bcad');
  writeFileSync(target, '{"v":0}');

  let lastBroadcast = fileStampOf(statSync(target));
  const broadcasts: string[] = [];
  const coalescer = createWriteCoalescer(() => {
    let next: string | null = null;
    try { next = fileStampOf(statSync(target)); } catch { next = null; }
    if (!shouldEmitStamp(next, lastBroadcast)) return;
    lastBroadcast = next;
    broadcasts.push(next!);
  }, { quietMs: 80, maxWaitMs: 350 });

  const watcher = watch(dir, { persistent: false }, (_eventType, filename) => {
    if (!isWatchedFileEvent('live.bcad', filename === null ? null : String(filename))) return;
    coalescer.notify();
  });

  const atomicSave = (n: number) => {
    const tmp = `${target}.${n}.tmp`;
    writeFileSync(tmp, JSON.stringify({ v: n, pad: 'x'.repeat(n * 3) }));
    renameSync(tmp, target);
  };

  try {
    await new Promise(r => setTimeout(r, 120));
    // Burst 1: 6 rapid atomic temp+rename writes
    for (let n = 1; n <= 6; n++) {
      atomicSave(n);
      await new Promise(r => setTimeout(r, 8));
    }
    await new Promise(r => setTimeout(r, 450));
    assert.ok(broadcasts.length >= 1 && broadcasts.length <= 2, `expected burst to coalesce into 1-2 broadcasts, got ${broadcasts.length}`);
    const afterBurst1 = broadcasts.length;

    // Burst 2: post-rename write must still trigger without losing the watch handle
    atomicSave(99);
    await new Promise(r => setTimeout(r, 450));
    assert.equal(broadcasts.length, afterBurst1 + 1, 'watch handle must survive atomic rename');
    assert.equal(broadcasts[broadcasts.length - 1], fileStampOf(statSync(target)));

    // Sibling / temp writes must not trigger broadcasts
    writeFileSync(join(dir, 'other.bcad'), '{}');
    writeFileSync(join(dir, 'live.bcad.77.tmp'), '{}');
    await new Promise(r => setTimeout(r, 300));
    assert.equal(broadcasts.length, afterBurst1 + 1);
  } finally {
    coalescer.cancel();
    watcher.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('clampHandleValueBoxPosition keeps popover safely inside viewport edges with 12px padding', () => {
  // Near right/bottom edge: flips left and clamps inside viewport width/height (even if bounds exceed width).
  const nearRight = clampHandleValueBoxPosition([890, 590], 900, 600, { left: 0, top: 0, right: 980, bottom: 640 });
  assert.ok(nearRight.left + 216 <= 900 - 12, `right edge must stay inside viewport: left=${nearRight.left}`);
  assert.ok(nearRight.top + 56 <= 600 - 12, `bottom edge must stay inside viewport: top=${nearRight.top}`);

  // Near left/top edge: stays >= 12px from bounds
  const nearLeft = clampHandleValueBoxPosition([-10, -5], 900, 600, { left: 20, top: 40, right: 880, bottom: 580 });
  assert.equal(nearLeft.left, 32);
  assert.equal(nearLeft.top, 52);
});
