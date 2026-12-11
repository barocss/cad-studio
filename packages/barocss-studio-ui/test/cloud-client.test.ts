import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPublicReviewShareUrl,
  clearCloudWorkspaceSettings,
  CLOUD_SETTINGS_STORAGE_KEY,
  CloudApiError,
  createCloudClient,
  DEFAULT_CLOUD_API_BASE_URL,
  isValidShareToken,
  loadCloudWorkspaceSettings,
  loadSavedReviewAuthor,
  normalizeCloudBaseUrl,
  parseReviewShareParams,
  saveCloudWorkspaceSettings,
  saveReviewAuthor,
  type StorageLike,
} from '../src/cloud-client.ts';

function createMemoryStorage(): StorageLike {
  const data = new Map<string, string>();
  return {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
    removeItem: key => { data.delete(key); },
  };
}

describe('cloud-client URL & settings helpers', () => {
  it('normalizes cloud base URLs and rejects unsafe schemes', () => {
    assert.equal(normalizeCloudBaseUrl(), DEFAULT_CLOUD_API_BASE_URL);
    assert.equal(normalizeCloudBaseUrl('   '), DEFAULT_CLOUD_API_BASE_URL);
    assert.equal(normalizeCloudBaseUrl('https://api.barocss.com///'), 'https://api.barocss.com');
    assert.equal(normalizeCloudBaseUrl('http://127.0.0.1:18787/'), 'http://127.0.0.1:18787');
    assert.throws(() => normalizeCloudBaseUrl('javascript:alert(1)'), CloudApiError);
    assert.throws(() => normalizeCloudBaseUrl('not-a-url'), CloudApiError);
  });

  it('persists and clears cloud workspace settings safely in StorageLike', () => {
    const store = createMemoryStorage();
    const initial = loadCloudWorkspaceSettings('http://127.0.0.1:18787/', store);
    assert.equal(initial.baseUrl, 'http://127.0.0.1:18787');
    assert.equal(initial.apiKey, '');

    const saved = saveCloudWorkspaceSettings({
      baseUrl: 'https://cloud.example.com/',
      apiKey: '  bcs_live_secret_123  ',
    }, store);
    assert.equal(saved.baseUrl, 'https://cloud.example.com');
    assert.equal(saved.apiKey, 'bcs_live_secret_123');

    const loaded = loadCloudWorkspaceSettings(undefined, store);
    assert.equal(loaded.baseUrl, 'https://cloud.example.com');
    assert.equal(loaded.apiKey, 'bcs_live_secret_123');

    // Malformed storage JSON gracefully falls back to defaults.
    store.setItem(CLOUD_SETTINGS_STORAGE_KEY, '{bad json');
    assert.equal(loadCloudWorkspaceSettings(undefined, store).baseUrl, DEFAULT_CLOUD_API_BASE_URL);

    clearCloudWorkspaceSettings(store);
    assert.equal(store.getItem(CLOUD_SETTINGS_STORAGE_KEY), null);
  });

  it('persists review author preference', () => {
    const store = createMemoryStorage();
    assert.equal(loadSavedReviewAuthor(store), '');
    saveReviewAuthor('  Alice Chen  ', store);
    assert.equal(loadSavedReviewAuthor(store), 'Alice Chen');
    saveReviewAuthor('   ', store);
    assert.equal(loadSavedReviewAuthor(store), '');
  });

  it('builds and parses public review share URLs for production and custom cloud endpoints', () => {
    const prodUrl = buildPublicReviewShareUrl({
      shareToken: 'bcs_share_abcdef123456',
      cloudBaseUrl: DEFAULT_CLOUD_API_BASE_URL,
      appOrigin: 'https://cad.barocss.com',
    });
    assert.equal(prodUrl, 'https://cad.barocss.com/review/?share=bcs_share_abcdef123456');

    const prodParsed = parseReviewShareParams(prodUrl);
    assert.deepEqual(prodParsed, {
      shareToken: 'bcs_share_abcdef123456',
      cloudBaseUrl: DEFAULT_CLOUD_API_BASE_URL,
      hasCustomCloud: false,
    });

    const localUrl = buildPublicReviewShareUrl({
      shareToken: 'bcs_share_local999',
      cloudBaseUrl: 'http://127.0.0.1:18787/',
      appOrigin: 'http://127.0.0.1:4195',
    });
    assert.equal(
      localUrl,
      'http://127.0.0.1:4195/review/?share=bcs_share_local999&cloud=http%3A%2F%2F127.0.0.1%3A18787',
    );

    const localParsed = parseReviewShareParams('?share=bcs_share_local999&cloud=http%3A%2F%2F127.0.0.1%3A18787/');
    assert.deepEqual(localParsed, {
      shareToken: 'bcs_share_local999',
      cloudBaseUrl: 'http://127.0.0.1:18787',
      hasCustomCloud: true,
    });

    assert.equal(parseReviewShareParams(''), null);
    assert.equal(parseReviewShareParams('?foo=bar'), null);
    assert.equal(parseReviewShareParams('?share=bcs_share_x&cloud=ftp://evil.example'), null);
    assert.equal(isValidShareToken('bcs_share_abc123'), true);
    assert.equal(isValidShareToken('bcs_share_'), false);
    assert.equal(isValidShareToken('random_token'), false);
  });
});

describe('createCloudClient Phase 3.1 API methods', () => {
  it('routes authenticated project/revision/share calls and public share/comment calls accurately', async () => {
    const calls: Array<{ url: string; method: string; headers: Record<string, string>; body?: string }> = [];
    const client = createCloudClient({
      baseUrl: 'http://127.0.0.1:18787/',
      apiKey: 'bcs_live_testkey',
      fetch: async (url, init = {}) => {
        const headers = (init.headers ?? {}) as Record<string, string>;
        const method = init.method ?? 'GET';
        const body = typeof init.body === 'string' ? init.body : undefined;
        calls.push({ url, method, headers, body });

        if (url.endsWith('/v1/projects') && method === 'POST') {
          return new Response(JSON.stringify({
            ok: true,
            project: {
              id: 'proj-1',
              organizationId: 'org-1',
              name: 'Mounting Plate',
              description: null,
              latestRevisionNumber: 1,
              createdAt: '2026-12-11T00:00:00.000Z',
              updatedAt: '2026-12-11T00:00:00.000Z',
            },
            revision: {
              id: 'rev-1',
              projectId: 'proj-1',
              revisionNumber: 1,
              message: 'Initial rev',
              contentHash: 'a'.repeat(64),
              createdAt: '2026-12-11T00:00:00.000Z',
            },
          }), { status: 201 });
        }
        if (url.endsWith('/v1/projects') && method === 'GET') {
          return new Response(JSON.stringify({ ok: true, projects: [] }), { status: 200 });
        }
        if (url.endsWith('/v1/projects/proj-1') && method === 'GET') {
          return new Response(JSON.stringify({
            ok: true,
            project: { id: 'proj-1', organizationId: 'org-1', name: 'Mounting Plate', description: null, latestRevisionNumber: 2, createdAt: '2026-12-11T00:00:00.000Z', updatedAt: '2026-12-11T00:01:00.000Z' },
            revision: { id: 'rev-2', projectId: 'proj-1', revisionNumber: 2, message: 'Add fillet', contentHash: 'b'.repeat(64), createdAt: '2026-12-11T00:01:00.000Z' },
            document: { format: 'barocss-cad-model', schema: 3, units: 'mm', parameters: {}, nodes: [], outputs: {}, nextId: 0 },
          }), { status: 200 });
        }
        if (url.endsWith('/v1/projects/proj-1/revisions') && method === 'POST') {
          return new Response(JSON.stringify({
            ok: true,
            project: { id: 'proj-1', organizationId: 'org-1', name: 'Mounting Plate', description: null, latestRevisionNumber: 2, createdAt: '2026-12-11T00:00:00.000Z', updatedAt: '2026-12-11T00:01:00.000Z' },
            revision: { id: 'rev-2', projectId: 'proj-1', revisionNumber: 2, message: 'Add fillet', contentHash: 'b'.repeat(64), createdAt: '2026-12-11T00:01:00.000Z' },
          }), { status: 201 });
        }
        if (url.endsWith('/v1/projects/proj-1/revisions') && method === 'GET') {
          return new Response(JSON.stringify({ ok: true, projectId: 'proj-1', revisions: [] }), { status: 200 });
        }
        if (url.endsWith('/v1/projects/proj-1/shares') && method === 'POST') {
          return new Response(JSON.stringify({
            ok: true,
            shareToken: 'bcs_share_deadbeef00112233',
            sharePath: '/v1/shares/bcs_share_deadbeef00112233',
            share: {
              id: 'share-1',
              projectId: 'proj-1',
              revisionNumber: null,
              tokenPrefix: 'bcs_share_deadbeef',
              expiresAt: null,
              revokedAt: null,
              createdAt: '2026-12-11T00:02:00.000Z',
            },
          }), { status: 201 });
        }
        if (url.endsWith('/v1/shares/bcs_share_deadbeef00112233') && method === 'GET') {
          return new Response(JSON.stringify({
            ok: true,
            share: { id: 'share-1', projectId: 'proj-1', revisionNumber: null, tokenPrefix: 'bcs_share_deadbeef', expiresAt: null, revokedAt: null, createdAt: '2026-12-11T00:02:00.000Z' },
            project: { id: 'proj-1', name: 'Mounting Plate', description: null, latestRevisionNumber: 2, updatedAt: '2026-12-11T00:01:00.000Z' },
            revision: { id: 'rev-2', revisionNumber: 2, message: 'Add fillet', contentHash: 'b'.repeat(64), createdAt: '2026-12-11T00:01:00.000Z' },
            document: { format: 'barocss-cad-model', schema: 3, units: 'mm', parameters: {}, nodes: [], outputs: {}, nextId: 0 },
            comments: [],
          }), { status: 200 });
        }
        if (url.endsWith('/v1/shares/bcs_share_deadbeef00112233/comments') && method === 'GET') {
          return new Response(JSON.stringify({ ok: true, projectId: 'proj-1', shareId: 'share-1', comments: [] }), { status: 200 });
        }
        if (url.endsWith('/v1/shares/bcs_share_deadbeef00112233/comments') && method === 'POST') {
          return new Response(JSON.stringify({
            ok: true,
            comment: {
              id: 'cmt-1',
              shareLinkId: 'share-1',
              projectId: 'proj-1',
              revisionNumber: 2,
              author: 'Reviewer',
              body: 'Check boss fillet radius',
              anchor: { x: 10, y: 20, z: 5 },
              createdAt: '2026-12-11T00:03:00.000Z',
            },
          }), { status: 201 });
        }
        return new Response(JSON.stringify({ ok: false, error: { code: 'NOT_FOUND', message: 'nope' } }), { status: 404 });
      },
    });

    const created = await client.createProject({ name: 'Mounting Plate', document: { format: 'barocss-cad-model' }, message: 'Initial rev' });
    assert.equal(created.project.id, 'proj-1');
    await client.listProjects();
    const fetched = await client.getProject('proj-1');
    assert.equal(fetched.revision.revisionNumber, 2);
    await client.createRevision('proj-1', { document: { format: 'barocss-cad-model' }, message: 'Add fillet' });
    await client.listRevisions('proj-1');
    const shared = await client.createShareLink('proj-1');
    assert.equal(shared.shareToken, 'bcs_share_deadbeef00112233');
    const pub = await client.getPublicShare(shared.shareToken);
    assert.equal(pub.project.name, 'Mounting Plate');
    await client.listShareComments(shared.shareToken);
    const comment = await client.postShareComment(shared.shareToken, {
      author: 'Reviewer',
      body: 'Check boss fillet radius',
      anchor: { x: 10, y: 20, z: 5 },
    });
    assert.deepEqual(comment.comment.anchor, { x: 10, y: 20, z: 5 });

    // Authenticated endpoints include Bearer token; public share routes never send API keys.
    assert.equal(calls[0].headers.Authorization, 'Bearer bcs_live_testkey');
    assert.equal(calls[5].body, '{}');
    assert.equal(calls[6].headers.Authorization, undefined);
    assert.equal(calls[7].headers.Authorization, undefined);
    assert.equal(calls[8].headers.Authorization, undefined);
    assert.deepEqual(JSON.parse(calls[8].body ?? '{}'), {
      author: 'Reviewer',
      body: 'Check boss fillet radius',
      anchor: { x: 10, y: 20, z: 5 },
    });
  });

  it('surfaces typed CloudApiError for HTTP errors and network failures', async () => {
    const expiredClient = createCloudClient({
      baseUrl: 'http://127.0.0.1:18787',
      fetch: async () => new Response(JSON.stringify({
        ok: false,
        error: { code: 'SHARE_EXPIRED', message: 'Share link has expired' },
      }), { status: 410 }),
    });

    await assert.rejects(
      () => expiredClient.getPublicShare('bcs_share_expired'),
      (error: unknown) => error instanceof CloudApiError && error.status === 410 && error.code === 'SHARE_EXPIRED',
    );

    const offlineClient = createCloudClient({
      baseUrl: 'http://127.0.0.1:18787',
      fetch: async () => { throw new TypeError('Failed to fetch'); },
    });

    await assert.rejects(
      () => offlineClient.listProjects(),
      (error: unknown) => error instanceof CloudApiError && error.status === 0 && error.code === 'NETWORK_ERROR',
    );
  });
});
