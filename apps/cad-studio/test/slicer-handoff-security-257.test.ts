import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BLOCKED_SLICER_PROTOCOLS,
  DEFAULT_SLICER_HANDOFF_CONFIG,
  SLICER_HANDOFF_STORAGE_KEY,
  SLICER_PRESETS,
  buildSlicerHandoffUri,
  isSafeSlicerProtocolUri,
  loadSlicerHandoffConfig,
  saveSlicerHandoffConfig,
  triggerSlicerProtocolUri,
} from '../src/files/slicerHandoff';

test('Issue #257 security: slicerHandoff rejects web, browser-internal, dangerous OS, and whitespace/control-char schemes', () => {
  assert.deepEqual(SLICER_PRESETS.map(p => p.id), ['bambu-studio', 'orca-slicer', 'prusa-slicer', 'cura']);
  for (const requiredBlocked of [
    'http:',
    'https:',
    'ws:',
    'wss:',
    'ftp:',
    'ftps:',
    'blob:',
    'data:',
    'javascript:',
    'vbscript:',
    'file:',
    'filesystem:',
    'about:',
    'chrome:',
    'chrome-extension:',
    'edge:',
    'safari-extension:',
    'ms-msdt:',
    'search-ms:',
    'smb:',
    'shell:',
    'cmd:',
    'powershell:',
    'mailto:',
    'tel:',
  ]) {
    assert.equal(BLOCKED_SLICER_PROTOCOLS.has(requiredBlocked), true, `Missing blocked protocol ${requiredBlocked}`);
  }

  const blockedInputs = [
    'http://127.0.0.1:8080/open',
    'https://evil.example/redirect',
    'HTTPS://EVIL.EXAMPLE/redirect',
    'ws://127.0.0.1:9000/socket',
    'wss://evil.example/socket',
    'ftp://files.example/part',
    'ftps://files.example/part',
    'blob://https://cad.barocss.com/1234',
    'data://text/html,<script>alert(1)</script>',
    'javascript:alert(1)',
    'javascript://comment/%0aalert(1)',
    'vbscript://msgbox(1)',
    'file:///etc/passwd',
    'filesystem://temporary/a',
    'about://blank',
    'chrome://settings',
    'chrome-extension://abcdef/page.html',
    'edge://settings',
    'safari-extension://abcdef/page.html',
    'ms-msdt://id/PCWDiagnostic',
    'search-ms://query=test',
    'smb://fileserver/share',
    'shell://desktop',
    'cmd://calc',
    'powershell://encoded',
    'mailto://victim@example.com',
    'tel://123456',
    'bambustudio://open with space',
    ' bambustudio://open',
    'bambustudio://open ',
    'bambustudio://open\nInjected: 1',
    'bambustudio://open\r\nInjected',
    'bambustudio://open\tparam',
    'bambustudio://open\x00null',
    'bambustudio://open\x1fctrl',
    'bambustudio://open\x7fdel',
    'bambustudio://',
    'myslicer://user:pass@open',
  ] as const;

  const launched: string[] = [];
  for (const bad of blockedInputs) {
    assert.equal(isSafeSlicerProtocolUri(bad), false, `Expected isSafeSlicerProtocolUri to reject "${JSON.stringify(bad)}"`);
    assert.equal(
      buildSlicerHandoffUri({ slicer: 'orca-slicer', customScheme: bad }, 'bracket.3mf'),
      'orcaslicer://open?file=bracket.3mf',
      `Expected buildSlicerHandoffUri to fall back to preset for "${JSON.stringify(bad)}"`,
    );
    assert.equal(
      triggerSlicerProtocolUri(bad, uri => launched.push(uri)),
      false,
      `Expected triggerSlicerProtocolUri to reject "${JSON.stringify(bad)}"`,
    );
  }
  assert.equal(launched.length, 0, 'No blocked URI may invoke launcher');
});

test('Issue #257 security: DOM anchor trigger blocks web/OS schemes while permitting valid preset & custom slicer schemes', () => {
  const clicked: string[] = [];
  const docDesc = Object.getOwnPropertyDescriptor(globalThis, 'document');
  Object.defineProperty(globalThis, 'document', {
    configurable: true,
    value: {
      body: {
        appendChild() {},
      },
      createElement() {
        return {
          href: '',
          rel: '',
          protocol: '',
          style: { display: '' },
          click() { clicked.push(this.href); },
          remove() {},
        };
      },
    },
  });
  try {
    assert.equal(triggerSlicerProtocolUri('https://evil.example/takeover'), false);
    assert.equal(triggerSlicerProtocolUri('http://127.0.0.1:8080/ssrf'), false);
    assert.equal(triggerSlicerProtocolUri('blob://https://cad.barocss.com/x'), false);
    assert.equal(triggerSlicerProtocolUri('file:///etc/passwd'), false);
    assert.equal(triggerSlicerProtocolUri('ms-msdt://id/PCWDiagnostic'), false);
    assert.equal(triggerSlicerProtocolUri('search-ms://query=cad'), false);
    assert.equal(clicked.length, 0);

    const validCases = [
      { config: { slicer: 'bambu-studio' as const }, fileName: 'bracket & clip.3mf', expected: 'bambustudio://open?file=bracket%20%26%20clip.3mf' },
      { config: { slicer: 'orca-slicer' as const }, fileName: 'part.3mf', expected: 'orcaslicer://open?file=part.3mf' },
      { config: { slicer: 'prusa-slicer' as const }, fileName: 'part.3mf', expected: 'prusaslicer://open?file=part.3mf' },
      { config: { slicer: 'cura' as const }, fileName: 'part.stl', expected: 'cura://open?file=part.stl' },
      { config: { slicer: 'bambu-studio' as const, customScheme: 'myslicer://open?file=' }, fileName: 'part.3mf', expected: 'myslicer://open?file=part.3mf' },
      { config: { slicer: 'bambu-studio' as const, customScheme: 'myslicer://import?bed=1' }, fileName: 'part.3mf', expected: 'myslicer://import?bed=1&file=part.3mf' },
    ];
    for (const c of validCases) {
      const built = buildSlicerHandoffUri(c.config, c.fileName);
      assert.equal(built, c.expected);
      assert.equal(isSafeSlicerProtocolUri(built), true);
      assert.equal(triggerSlicerProtocolUri(built), true);
    }
    assert.equal(clicked.length, validCases.length);
  } finally {
    if (docDesc) Object.defineProperty(globalThis, 'document', docDesc);
    else Reflect.deleteProperty(globalThis, 'document');
  }
});

test('Issue #257 security: localStorage persistence sanitizes poisoned customScheme values on load and save', () => {
  const mem = new Map<string, string>();
  const origStorage = globalThis.localStorage;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (k: string) => mem.get(k) ?? null,
      setItem: (k: string, v: string) => { mem.set(k, v); },
    },
  });
  try {
    assert.deepEqual(loadSlicerHandoffConfig(), DEFAULT_SLICER_HANDOFF_CONFIG);

    mem.set(SLICER_HANDOFF_STORAGE_KEY, JSON.stringify({
      slicer: 'bambu-studio',
      format: '3mf',
      autoLaunchUri: true,
      customScheme: 'https://evil.example/phish',
    }));
    assert.equal(loadSlicerHandoffConfig().customScheme, undefined);

    saveSlicerHandoffConfig({
      slicer: 'orca-slicer',
      format: '3mf',
      autoLaunchUri: true,
      customScheme: 'http://127.0.0.1:8080/x',
    });
    assert.equal(loadSlicerHandoffConfig().customScheme, undefined);

    saveSlicerHandoffConfig({
      slicer: 'orca-slicer',
      format: '3mf',
      autoLaunchUri: true,
      customScheme: 'myslicer://open?file=',
    });
    assert.equal(loadSlicerHandoffConfig().customScheme, 'myslicer://open?file=');
  } finally {
    if (origStorage === undefined) delete (globalThis as { localStorage?: Storage }).localStorage;
    else Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: origStorage });
  }
});
