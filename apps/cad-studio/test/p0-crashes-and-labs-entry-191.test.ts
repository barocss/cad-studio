import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import test from 'node:test';
import type * as TsModule from 'typescript';
import {
  resetTransientStudioUiState,
  TRANSIENT_UI_STORAGE_KEYS,
} from '../src/StudioErrorBoundary';
import { OPEN_VERIFICATION_LABS_COMMAND, PALETTE_EXTRA } from '../src/app/studioConstants';

const APP_ROOT = process.cwd();
const req = createRequire(resolve(APP_ROOT, 'package.json'));
const ts = req('typescript') as typeof TsModule;

function collectTopLevelHookViolations(filePath: string, componentName: string): string[] {
  const source = readFileSync(filePath, 'utf8');
  const sf = ts.createSourceFile(filePath, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const violations: string[] = [];

  const visit = (node: TsModule.Node) => {
    if (
      ts.isFunctionDeclaration(node)
      && node.name?.text === componentName
      && node.body
    ) {
      let seenConditionalReturn = false;
      for (const stmt of node.body.statements) {
        const containsReturn = (n: TsModule.Node): boolean => {
          if (ts.isReturnStatement(n)) return true;
          if (ts.isFunctionLike(n)) return false;
          let found = false;
          ts.forEachChild(n, child => {
            if (!found && containsReturn(child)) found = true;
          });
          return found;
        };

        const collectHookCalls = (n: TsModule.Node) => {
          if (ts.isFunctionLike(n)) return;
          if (ts.isCallExpression(n)) {
            const expr = n.expression;
            const calleeName = ts.isIdentifier(expr)
              ? expr.text
              : ts.isPropertyAccessExpression(expr)
                ? expr.name.text
                : '';
            if (/^use[A-Z]/.test(calleeName)) {
              const { line } = sf.getLineAndCharacterOfPosition(n.getStart(sf));
              violations.push(`${componentName}:${line + 1} calls hook ${calleeName}() after an early return`);
            }
          }
          ts.forEachChild(n, collectHookCalls);
        };

        if (seenConditionalReturn) {
          collectHookCalls(stmt);
        } else if (!ts.isReturnStatement(stmt) && containsReturn(stmt)) {
          seenConditionalReturn = true;
        }
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(sf);
  return violations;
}

test('App.tsx StudioShell invokes zero React hooks after any early return (#191 React #300)', () => {
  const violations = collectTopLevelHookViolations(resolve(APP_ROOT, 'src/App.tsx'), 'StudioShell');
  assert.deepEqual(violations, []);
});

test('vite.config.ts does not force a circular vendor-ai split group (#191 ChatPanel te is not a function)', () => {
  const viteConfig = readFileSync(resolve(APP_ROOT, 'vite.config.ts'), 'utf8');
  assert.equal(
    /\{\s*name:\s*['"]vendor-ai['"]/.test(viteConfig),
    false,
    'vendor-ai forced split group must not exist in CODE_SPLIT_GROUPS',
  );
});

test('StudioErrorBoundary resetTransientStudioUiState clears transient chatOpen while preserving autosave (#191)', () => {
  const backing = new Map<string, string>([
    ['studio.chatOpen', '1'],
    ['cad-studio.recovery', '{"nodes":[]}'],
    ['cad-studio-theme', 'dark'],
  ]);
  const storage = {
    removeItem(key: string) {
      backing.delete(key);
    },
  };
  assert.ok(TRANSIENT_UI_STORAGE_KEYS.includes('studio.chatOpen'));
  resetTransientStudioUiState(storage);
  assert.equal(backing.has('studio.chatOpen'), false, 'studio.chatOpen should be cleared on recovery');
  assert.equal(backing.get('cad-studio.recovery'), '{"nodes":[]}', 'autosave recovery must be preserved');
  assert.equal(backing.get('cad-studio-theme'), 'dark', 'user theme must be preserved');
});

test('Labs discoverability: Command Palette command + PluginDevKernelLabTab button + EN/KO i18n parity (#191)', () => {
  assert.ok(
    PALETTE_EXTRA.some(cmd => cmd.id === OPEN_VERIFICATION_LABS_COMMAND.id),
    'OPEN_VERIFICATION_LABS_COMMAND must be registered in PALETTE_EXTRA',
  );
  const tabSource = readFileSync(resolve(APP_ROOT, 'src/ui/PluginDevKernelLabTab.tsx'), 'utf8');
  assert.ok(
    tabSource.includes('data-open-labs-drawer-btn="true"'),
    'PluginDevKernelLabTab must render a 1-click Open Labs Drawer button',
  );
  const en = JSON.parse(readFileSync(resolve(APP_ROOT, 'src/i18n/locales/en.json'), 'utf8')) as Record<string, string>;
  const ko = JSON.parse(readFileSync(resolve(APP_ROOT, 'src/i18n/locales/ko.json'), 'utf8')) as Record<string, string>;
  for (const key of ['pluginLab.openLabsDrawerBtn', 'pluginLab.openLabsDrawerHint']) {
    assert.ok(typeof en[key] === 'string' && en[key].length > 0, `en.json missing ${key}`);
    assert.ok(typeof ko[key] === 'string' && ko[key].length > 0, `ko.json missing ${key}`);
  }
});
