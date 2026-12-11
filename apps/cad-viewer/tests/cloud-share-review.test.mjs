import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const appRoot = fileURLToPath(new URL('../', import.meta.url));
const repoRoot = resolve(appRoot, '../..');

function resolvePackageExport(manifest, subpath) {
  const exportsField = manifest?.exports;
  if (!exportsField || typeof exportsField !== 'object') return null;
  const direct = exportsField[subpath];
  if (direct !== undefined) {
    return typeof direct === 'string' ? direct : direct?.import ?? null;
  }
  return null;
}

async function bundleEntry(t, entryRelPath) {
  const temp = await mkdtemp(join(tmpdir(), 'barocss-cloud-review-test-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const outfile = join(temp, 'bundle.mjs');
  await build({
    entryPoints: [resolve(repoRoot, entryRelPath)],
    outfile,
    bundle: true,
    format: 'esm',
    platform: 'node',
    target: 'es2022',
    logLevel: 'silent',
    plugins: [{
      name: 'studio-ui-resolver',
      setup(b) {
        b.onResolve({ filter: /^@barocss\/studio-ui(\/.*)?$/ }, async ({ path }) => {
          const dir = resolve(repoRoot, 'packages/barocss-studio-ui');
          const manifest = JSON.parse(await readFile(join(dir, 'package.json'), 'utf8'));
          const subpath = path === '@barocss/studio-ui' ? '.' : `./${path.slice('@barocss/studio-ui/'.length)}`;
          const target = resolvePackageExport(manifest, subpath);
          if (!target) throw new Error(`Missing export ${path}`);
          return { path: resolve(dir, target) };
        });
      },
    }],
  });
  return import(pathToFileURL(outfile).href);
}

test('Cloud share round-trip loads .bcad B-Rep review bundle and posts 3D anchored comments', async t => {
  const cloudMod = await bundleEntry(t, 'packages/barocss-studio-ui/src/cloud-client.ts');
  const reviewMod = await bundleEntry(t, 'apps/cad-viewer/src/review/studioReview.ts');

  const sampleDoc = reviewMod.createSampleReviewDocument();
  const projects = new Map();
  const shares = new Map();
  const commentsByShare = new Map();

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://127.0.0.1');
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const bodyText = Buffer.concat(chunks).toString('utf8');
    const body = bodyText ? JSON.parse(bodyText) : {};

    const send = (status, payload) => {
      res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(payload));
    };

    if (req.method === 'POST' && url.pathname === '/v1/projects') {
      assert.equal(req.headers.authorization, 'Bearer bcs_live_key');
      const project = {
        id: 'proj-cloud-1',
        organizationId: 'org-1',
        name: body.name,
        description: null,
        latestRevisionNumber: 1,
        createdAt: '2026-12-11T00:00:00.000Z',
        updatedAt: '2026-12-11T00:00:00.000Z',
      };
      const revision = {
        id: 'rev-1',
        projectId: project.id,
        revisionNumber: 1,
        message: body.message ?? null,
        contentHash: 'c'.repeat(64),
        createdAt: '2026-12-11T00:00:00.000Z',
      };
      projects.set(project.id, { project, revision, document: body.document });
      return send(201, { ok: true, project, revision });
    }

    if (req.method === 'POST' && url.pathname === '/v1/projects/proj-cloud-1/shares') {
      assert.equal(req.headers.authorization, 'Bearer bcs_live_key');
      const shareToken = 'bcs_share_0123456789abcdef';
      const share = {
        id: 'share-1',
        projectId: 'proj-cloud-1',
        revisionNumber: null,
        tokenPrefix: 'bcs_share_01234567',
        expiresAt: null,
        revokedAt: null,
        createdAt: '2026-12-11T00:01:00.000Z',
      };
      shares.set(shareToken, share);
      commentsByShare.set(share.id, []);
      return send(201, { ok: true, shareToken, sharePath: `/v1/shares/${shareToken}`, share });
    }

    if (req.method === 'GET' && url.pathname === '/v1/shares/bcs_share_0123456789abcdef') {
      assert.equal(req.headers.authorization, undefined);
      const share = shares.get('bcs_share_0123456789abcdef');
      const entry = projects.get(share.projectId);
      return send(200, {
        ok: true,
        share,
        project: {
          id: entry.project.id,
          name: entry.project.name,
          description: entry.project.description,
          latestRevisionNumber: entry.project.latestRevisionNumber,
          updatedAt: entry.project.updatedAt,
        },
        revision: {
          id: entry.revision.id,
          revisionNumber: entry.revision.revisionNumber,
          message: entry.revision.message,
          contentHash: entry.revision.contentHash,
          createdAt: entry.revision.createdAt,
        },
        document: entry.document,
        comments: commentsByShare.get(share.id),
      });
    }

    if (req.method === 'POST' && url.pathname === '/v1/shares/bcs_share_0123456789abcdef/comments') {
      assert.equal(req.headers.authorization, undefined);
      const share = shares.get('bcs_share_0123456789abcdef');
      const comment = {
        id: `cmt-${commentsByShare.get(share.id).length + 1}`,
        shareLinkId: share.id,
        projectId: share.projectId,
        revisionNumber: 1,
        author: body.author,
        body: body.body,
        anchor: body.anchor ?? null,
        createdAt: '2026-12-11T00:02:00.000Z',
      };
      commentsByShare.get(share.id).push(comment);
      return send(201, { ok: true, comment });
    }

    send(404, { ok: false, error: { code: 'NOT_FOUND', message: url.pathname } });
  });

  await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen));
  t.after(() => server.close());
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  // 1. Studio saves a .bcad project and mints a public review share link.
  const studioClient = cloudMod.createCloudClient({ baseUrl, apiKey: 'bcs_live_key' });
  const created = await studioClient.createProject({
    name: 'Mounting Bracket',
    message: 'Initial plate',
    document: sampleDoc,
  });
  assert.equal(created.project.id, 'proj-cloud-1');

  const minted = await studioClient.createShareLink(created.project.id);
  const reviewUrl = cloudMod.buildPublicReviewShareUrl({
    shareToken: minted.shareToken,
    cloudBaseUrl: baseUrl,
    appOrigin: 'https://cad.barocss.com',
  });

  // 2. Viewer parses ?share=&cloud= and fetches public share without any API key.
  const parsed = cloudMod.parseReviewShareParams(reviewUrl);
  assert.ok(parsed);
  assert.equal(parsed.shareToken, minted.shareToken);
  assert.equal(parsed.cloudBaseUrl, baseUrl);

  const publicClient = cloudMod.createCloudClient({ baseUrl: parsed.cloudBaseUrl });
  const shared = await publicClient.getPublicShare(parsed.shareToken);
  assert.equal(shared.project.name, 'Mounting Bracket');

  // 3. Viewer evaluates the shared .bcad B-Rep into display meshes & projection items.
  const bundle = await reviewMod.loadStudioReviewBundle(
    JSON.stringify(shared.document),
    `${shared.project.name} · r${shared.revision.revisionNumber}`,
  );
  assert.equal(bundle.evaluation.ok, true);
  assert.ok(bundle.evaluation.displayMeshes && bundle.evaluation.displayMeshes.bodies.length > 0);
  assert.ok(bundle.evaluation.projectionItems.length > 0);

  // 4. Reviewer posts a 3D anchored comment and reads it back on reload.
  const posted = await publicClient.postShareComment(parsed.shareToken, {
    author: 'QA Reviewer',
    body: 'Increase boss fillet to R3',
    anchor: { x: 25, y: 15, z: 8 },
  });
  assert.equal(posted.comment.author, 'QA Reviewer');
  assert.deepEqual(posted.comment.anchor, { x: 25, y: 15, z: 8 });

  const reloaded = await publicClient.getPublicShare(parsed.shareToken);
  assert.equal(reloaded.comments.length, 1);
  assert.equal(reloaded.comments[0].body, 'Increase boss fillet to R3');
});
