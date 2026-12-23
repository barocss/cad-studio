import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  brepFromTriangles,
  encodeAsciiStl,
  exportStep,
  writeDxf,
} from '@barocss/cad';
import {
  CHAT_FILE_INPUT_ACCEPT,
  classifyChatAttachmentFile,
  extractReferenceAttachmentsFromParts,
  formatChatReferenceChipMetrics,
  formatChatReferencePromptContext,
  parseChatReferenceFile,
  type ChatReferenceAttachment,
} from '../src/chat/chatReferenceAttachments';
import type { StudioMessage } from '../src/chat/transport';
import { sanitizeMessagesForVersionSnapshot } from '../src/storage/versionChatContext';

const ENCODER = new TextEncoder();

function makeBoxMesh(w: number, d: number, h: number): { positions: number[]; indices: number[] } {
  const positions = [
    0, 0, 0, // 0
    w, 0, 0, // 1
    w, d, 0, // 2
    0, d, 0, // 3
    0, 0, h, // 4
    w, 0, h, // 5
    w, d, h, // 6
    0, d, h, // 7
  ];
  // Outward-facing CCW triangles for a closed box
  const indices = [
    // bottom (z=0)
    0, 2, 1, 0, 3, 2,
    // top (z=h)
    4, 5, 6, 4, 6, 7,
    // front (y=0)
    0, 1, 5, 0, 5, 4,
    // back (y=d)
    2, 3, 7, 2, 7, 6,
    // left (x=0)
    0, 4, 7, 0, 7, 3,
    // right (x=w)
    1, 2, 6, 1, 6, 5,
  ];
  return { positions, indices };
}

function makeBoxObj(w: number, d: number, h: number): Uint8Array {
  const { positions, indices } = makeBoxMesh(w, d, h);
  const lines: string[] = ['# unit test box'];
  for (let i = 0; i < positions.length; i += 3) {
    lines.push(`v ${positions[i]} ${positions[i + 1]} ${positions[i + 2]}`);
  }
  for (let i = 0; i < indices.length; i += 3) {
    lines.push(`f ${indices[i] + 1} ${indices[i + 1] + 1} ${indices[i + 2] + 1}`);
  }
  return ENCODER.encode(lines.join('\n') + '\n');
}

function makeMinimalPdf(pageCount: number): Uint8Array {
  const parts: string[] = [
    '%PDF-1.7\n',
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    `2 0 obj\n<< /Type /Pages /Count ${pageCount} /Kids [`,
  ];
  for (let i = 0; i < pageCount; i++) {
    parts.push(`${3 + i} 0 R `);
  }
  parts.push('] >>\nendobj\n');
  for (let i = 0; i < pageCount; i++) {
    parts.push(`${3 + i} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] >>\nendobj\n`);
  }
  parts.push('%%EOF\n');
  return ENCODER.encode(parts.join(''));
}

test('parses valid ASCII STL model with exact bounding box, volume, counts, and prompt context', () => {
  const { positions, indices } = makeBoxMesh(40, 30, 10);
  const bytes = encodeAsciiStl(positions, indices, 'bracket');

  const res = parseChatReferenceFile({ name: 'bracket.stl', bytes });
  assert.equal(res.ok, true);
  if (!res.ok) return;

  assert.equal(res.attachment.kind, 'model');
  if (res.attachment.kind !== 'model') return;
  assert.equal(res.attachment.format, 'stl');
  assert.equal(res.attachment.fileName, 'bracket.stl');
  assert.equal(res.attachment.byteLength, bytes.byteLength);
  assert.deepEqual(res.attachment.bboxMm, { width: 40, depth: 30, height: 10 });
  assert.equal(res.attachment.volumeMm3, 12000);
  assert.equal(res.attachment.bodyCount, 1);
  assert.equal(res.attachment.faceOrTriangleCount, 12);
  assert.equal(formatChatReferenceChipMetrics(res.attachment), '40 × 30 × 10 mm');

  const prompt = formatChatReferencePromptContext([res.attachment]);
  assert.match(prompt, /bracket\.stl/);
  assert.match(prompt, /STL/);
  assert.match(prompt, /40 × 30 × 10 mm/);
  assert.match(prompt, /12000 mm³/);
  assert.match(prompt, /1 body/);
  assert.match(prompt, /12 triangles/);
});

test('parses valid OBJ model with exact bounding box, volume, and prompt context', () => {
  const bytes = makeBoxObj(20, 15, 5);
  const res = parseChatReferenceFile({ name: 'housing.obj', bytes });
  assert.equal(res.ok, true);
  if (!res.ok || res.attachment.kind !== 'model') return;

  assert.equal(res.attachment.format, 'obj');
  assert.deepEqual(res.attachment.bboxMm, { width: 20, depth: 15, height: 5 });
  assert.equal(res.attachment.volumeMm3, 1500);
  assert.equal(res.attachment.bodyCount, 1);
  assert.equal(res.attachment.faceOrTriangleCount, 12);

  const prompt = formatChatReferencePromptContext([res.attachment]);
  assert.match(prompt, /housing\.obj/);
  assert.match(prompt, /20 × 15 × 5 mm/);
  assert.match(prompt, /1500 mm³/);
});

test('parses valid STEP solid with exact bounding box, volume, and face count', () => {
  const { positions, indices } = makeBoxMesh(50, 25, 12);
  const brep = brepFromTriangles(positions, indices, { id: 'flange' });
  const stepText = exportStep(brep, { name: 'flange' });
  const bytes = ENCODER.encode(stepText);

  const res = parseChatReferenceFile({ name: 'flange.step', bytes });
  assert.equal(res.ok, true);
  if (!res.ok || res.attachment.kind !== 'model') return;

  assert.equal(res.attachment.format, 'step');
  assert.deepEqual(res.attachment.bboxMm, { width: 50, depth: 25, height: 12 });
  assert.equal(res.attachment.volumeMm3, 15000);
  assert.equal(res.attachment.bodyCount, 1);
  assert.equal(res.attachment.faceOrTriangleCount, 6);

  const prompt = formatChatReferencePromptContext([res.attachment]);
  assert.match(prompt, /flange\.step/);
  assert.match(prompt, /STEP/);
  assert.match(prompt, /50 × 25 × 12 mm/);
  assert.match(prompt, /15000 mm³/);
  assert.match(prompt, /6 faces/);
});

test('parses valid 2D DXF drawing with exact 2D bounds and entity count', () => {
  const written = writeDxf({
    units: 'mm',
    entities: [
      { type: 'line', layer: '0', a: [0, 0], b: [100, 0] },
      { type: 'line', layer: '0', a: [100, 0], b: [100, 50] },
      { type: 'line', layer: '0', a: [100, 50], b: [0, 50] },
      { type: 'line', layer: '0', a: [0, 50], b: [0, 0] },
    ],
  });
  const bytes = ENCODER.encode(written.text);

  const res = parseChatReferenceFile({ name: 'plate.dxf', bytes });
  assert.equal(res.ok, true);
  if (!res.ok || res.attachment.kind !== 'model') return;

  assert.equal(res.attachment.format, 'dxf');
  assert.deepEqual(res.attachment.bboxMm, { width: 100, depth: 50, height: 0 });
  assert.equal(res.attachment.faceOrTriangleCount, 4);
  assert.equal(formatChatReferenceChipMetrics(res.attachment), '100 × 50 mm');
});

test('parses valid PDF drawing attachment with %PDF- validation, page count, and prompt context', () => {
  const bytes = makeMinimalPdf(3);
  const res = parseChatReferenceFile({
    name: 'assembly-drawing.pdf',
    bytes,
    mimeType: 'application/pdf',
  });
  assert.equal(res.ok, true);
  if (!res.ok || res.attachment.kind !== 'drawing-pdf') return;

  assert.equal(res.attachment.format, 'pdf');
  assert.equal(res.attachment.fileName, 'assembly-drawing.pdf');
  assert.equal(res.attachment.byteLength, bytes.byteLength);
  assert.equal(res.attachment.pageCount, 3);
  assert.equal(formatChatReferenceChipMetrics(res.attachment), '3 pages');

  const prompt = formatChatReferencePromptContext([res.attachment]);
  assert.match(prompt, /assembly-drawing\.pdf/);
  assert.match(prompt, /PDF/);
  assert.match(prompt, /3 pages/);
});

test('explicitly rejects unsupported formats (.exe, .zip, no extension) and never silently ignores them', () => {
  for (const name of ['payload.exe', 'archive.zip', 'README']) {
    assert.equal(classifyChatAttachmentFile({ name }), 'unsupported');
    const res = parseChatReferenceFile({ name, bytes: ENCODER.encode('hello') });
    assert.equal(res.ok, false);
    if (res.ok) continue;
    assert.equal(res.code, 'UNSUPPORTED_FORMAT');
    assert.equal(res.reasonKey, 'chat.refAttachment.errorUnsupported');
    assert.ok(res.supportedFormats.includes('.step'));
    assert.ok(res.supportedFormats.includes('.stl'));
    assert.ok(res.supportedFormats.includes('.pdf'));
  }

  // Verify accept string covers all required reference extensions
  for (const ext of ['.step', '.stp', '.stl', '.iges', '.igs', '.obj', '.dxf', '.pdf', '.json', '.bcad']) {
    assert.ok(CHAT_FILE_INPUT_ACCEPT.includes(ext), `CHAT_FILE_INPUT_ACCEPT must include ${ext}`);
  }
});

test('explicitly rejects corrupted or empty STL, STEP, OBJ, DXF, and PDF files with PARSE_FAILED', () => {
  const cases: Array<{ name: string; bytes: Uint8Array }> = [
    { name: 'empty.stl', bytes: new Uint8Array(0) },
    { name: 'broken.stl', bytes: ENCODER.encode('solid broken\nnot-valid-stl-data\n') },
    { name: 'broken.obj', bytes: ENCODER.encode('# empty obj with no faces\nv 0 0 0\n') },
    { name: 'broken.step', bytes: ENCODER.encode('NOT A STEP FILE') },
    { name: 'broken.dxf', bytes: ENCODER.encode('0\nSECTION\n2\nENTITIES\n0\nENDSEC\n0\nEOF\n') },
    { name: 'fake.pdf', bytes: ENCODER.encode('<html>not a pdf</html>') },
    { name: 'nopages.pdf', bytes: ENCODER.encode('%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n') },
  ];

  for (const c of cases) {
    const res = parseChatReferenceFile(c);
    assert.equal(res.ok, false, `Expected PARSE_FAILED for ${c.name}`);
    if (res.ok) continue;
    assert.equal(res.code, 'PARSE_FAILED', `Expected PARSE_FAILED code for ${c.name}`);
    assert.equal(res.reasonKey, 'chat.refAttachment.errorParseFailed');
    assert.ok(res.detail.length > 0, `Expected non-empty detail for ${c.name}`);
  }
});

test('chat message serialization round-trip preserves reference attachment summaries', () => {
  const { positions, indices } = makeBoxMesh(40, 30, 10);
  const stlRes = parseChatReferenceFile({ name: 'part.stl', bytes: encodeAsciiStl(positions, indices) });
  const pdfRes = parseChatReferenceFile({ name: 'sheet.pdf', bytes: makeMinimalPdf(2) });
  assert.equal(stlRes.ok, true);
  assert.equal(pdfRes.ok, true);
  if (!stlRes.ok || !pdfRes.ok) return;

  const refs: readonly ChatReferenceAttachment[] = [stlRes.attachment, pdfRes.attachment];
  const msg: StudioMessage = {
    id: 'msg-ref-1',
    role: 'user',
    parts: [
      { type: 'data-references', data: { referenceAttachments: refs } },
      { type: 'text', text: 'Match this bracket footprint' },
    ],
  };

  const sanitized = sanitizeMessagesForVersionSnapshot([msg]);
  const restored = JSON.parse(JSON.stringify(sanitized)) as StudioMessage[];
  assert.equal(restored.length, 1);

  const extracted = extractReferenceAttachmentsFromParts(restored[0].parts);
  assert.deepEqual(extracted, refs);
});

test('EN/KO core.json locale shards have 100% key/placeholder parity for chat.refAttachment.* and stay under 40 KB', () => {
  const enPath = path.resolve(process.cwd(), 'src/i18n/locales/en/core.json');
  const koPath = path.resolve(process.cwd(), 'src/i18n/locales/ko/core.json');
  const enRaw = fs.readFileSync(enPath, 'utf8');
  const koRaw = fs.readFileSync(koPath, 'utf8');

  assert.ok(Buffer.byteLength(enRaw, 'utf8') < 40 * 1024, 'en/core.json must stay < 40 KB');
  assert.ok(Buffer.byteLength(koRaw, 'utf8') < 40 * 1024, 'ko/core.json must stay < 40 KB');

  const enJson = JSON.parse(enRaw) as Record<string, string>;
  const koJson = JSON.parse(koRaw) as Record<string, string>;

  const refKeys = Object.keys(enJson).filter(k => k.startsWith('chat.refAttachment.')).sort();
  assert.ok(refKeys.length >= 10, 'Expected chat.refAttachment.* i18n keys');

  const placeholders = (str: string) => [...str.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort();

  for (const key of refKeys) {
    assert.ok(Object.hasOwn(koJson, key), `Missing Korean key: ${key}`);
    assert.ok(koJson[key].trim().length > 0, `Empty Korean value for ${key}`);
    assert.deepEqual(
      placeholders(koJson[key]),
      placeholders(enJson[key]),
      `Placeholder mismatch for ${key}`,
    );
  }
});
