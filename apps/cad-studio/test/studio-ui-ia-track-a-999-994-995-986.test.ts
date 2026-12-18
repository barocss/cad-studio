import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import {
  DESIGN_RIBBON_DOMAINS,
  partitionDesignDomains,
  visibleDesignDomains,
} from '../src/app/designRibbonDomains.ts';
import { DOMAIN_PACKS, domainPackForCommand } from '../src/app/workspaceIa.ts';

const STUDIO_ROOT = process.cwd();

test('#999 DesignRibbon: visibleDesignDomains delegates to partitionDesignDomains and developer pack isolates dev commands', () => {
  // Empty document / no active packs => only Solid is primary; other 7 domains collapse to overflow
  const defaultVisible = visibleDesignDomains();
  assert.deepEqual(defaultVisible.map(d => d.id), ['solid']);

  const partitioned = partitionDesignDomains();
  assert.deepEqual(partitioned.primary.map(d => d.id), ['solid']);
  assert.equal(partitioned.overflow.length, 7);

  // Every non-solid domain is mapped to a DomainPackId
  for (const domain of DESIGN_RIBBON_DOMAINS) {
    if (domain.id === 'solid') continue;
    assert.ok(domain.pack, `domain ${domain.id} must map to a pack`);
  }

  // Activating specific packs reveals only those domains alongside solid
  const withPacks = visibleDesignDomains(new Set(['surface', 'sheet']));
  assert.deepEqual(withPacks.map(d => d.id), ['solid', 'surface', 'sheet']);

  // Developer pack expands beyond decimate to cover remove-history, labs, diagnostics, MCP/BYOK, plugin dev lab
  const devPack = DOMAIN_PACKS.find(p => p.id === 'developer');
  assert.ok(devPack, 'developer pack must exist');
  for (const cmdId of ['decimate', 'remove-history', 'labs', 'diagnostics', 'ai-mcp', 'ai-byok', 'plugin-dev-lab']) {
    assert.equal(domainPackForCommand(cmdId), 'developer', `${cmdId} must belong to developer pack`);
  }
});

test('#994 & #995 App shell: single right slot swaps Dock when AI Copilot opens, auto-collapses empty Properties dock, and localizes labs fallback', () => {
  const appSrc = readFileSync(path.join(STUDIO_ROOT, 'src/App.tsx'), 'utf8');
  assert.match(appSrc, /const dockHiddenByChatSlot = chatColumnShown;/);
  assert.match(appSrc, /\{!effectiveDockHidden && \(/);
  assert.match(appSrc, /hasInspectorSelection/);
  assert.match(appSrc, /t\('display\.loadingLabs'\)/);
  assert.doesNotMatch(appSrc, />Loading labs…</);
  assert.match(appSrc, /onSwitchToInspector=/);
  assert.match(appSrc, /developerMode=\{developerMode\}/);
});

test('#995 ChatPanel & LocalParametricCopilotPane: >=32px close target, developerMode gating for MCP/BYOK, and collapsible localized starter parts', () => {
  const chatSrc = readFileSync(path.join(STUDIO_ROOT, 'src/ui/ChatPanel.tsx'), 'utf8');
  assert.match(chatSrc, /data-chat-close-btn="true"/);
  assert.match(chatSrc, /h-8 w-8 min-h-8 min-w-8/);
  assert.match(chatSrc, /data-chat-swap-inspector="true"/);
  assert.match(chatSrc, /developerMode && props\.onOpenAgentMcpSetup/);

  const paneSrc = readFileSync(path.join(STUDIO_ROOT, 'src/ui/LocalParametricCopilotPane.tsx'), 'utf8');
  assert.match(paneSrc, /data-starter-parts-toggle="true"/);
  assert.match(paneSrc, /t\('chat\.starterParts'\)/);
  assert.doesNotMatch(paneSrc, />STARTER PARTS</);
});

test('#986 PluginMarketplaceDialog: fixes active tab border state, unifies SPI v3, gates Dev URL/Kernel Lab behind developerMode, and sanitizes permissions', () => {
  const pluginSrc = readFileSync(path.join(STUDIO_ROOT, 'src/ui/PluginMarketplaceDialog.tsx'), 'utf8');
  assert.doesNotMatch(pluginSrc, /@barocss\/cad\/plugin<\/code> v2/);
  assert.match(pluginSrc, /data-state=\{dialogTab === 'dev-kernel-lab' \? 'active' : 'inactive'\}/);
  assert.match(pluginSrc, /developerMode \|\| Boolean\(devPluginUrl\) \|\| Boolean\(devPluginError\)/);
  assert.match(pluginSrc, /t\('pluginMarketplace\.perm\.brepRead'\)/);
});

test('EN/KO core.json parity for Track A UI/IA keys (< 40 KB)', () => {
  const enPath = path.join(STUDIO_ROOT, 'src/i18n/locales/en/core.json');
  const koPath = path.join(STUDIO_ROOT, 'src/i18n/locales/ko/core.json');
  const enRaw = readFileSync(enPath, 'utf8');
  const koRaw = readFileSync(koPath, 'utf8');
  assert.ok(Buffer.byteLength(enRaw, 'utf8') < 40_000, 'en/core.json must stay under 40 KB');
  assert.ok(Buffer.byteLength(koRaw, 'utf8') < 40_000, 'ko/core.json must stay under 40 KB');
  const en = JSON.parse(enRaw) as Record<string, string>;
  const ko = JSON.parse(koRaw) as Record<string, string>;
  for (const key of [
    'display.loadingLabs',
    'ribbon.domains.more',
    'chat.panelTitle',
    'chat.starterParts',
    'pluginMarketplace.title',
    'pluginMarketplace.perm.brepRead',
  ]) {
    assert.ok(typeof en[key] === 'string' && en[key].length > 0, `en missing ${key}`);
    assert.ok(typeof ko[key] === 'string' && ko[key].length > 0, `ko missing ${key}`);
  }
});
