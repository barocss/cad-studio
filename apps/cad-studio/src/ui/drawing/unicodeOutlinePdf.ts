import { PENS, hatch, pdfMissing, sheetsPdf, type Sheet } from '@barocss/cad-model/drawing';

const PT = 72 / 25.4;
const fmt = (v: number): string => {
  const r = Math.round(v * 1e4) / 1e4;
  return Object.is(r, -0) ? '0' : String(r);
};

// Minimal single-stroke vector fallback for Hangul Jamo when Canvas2D is unavailable (e.g. headless Node tests).
// Coordinates are normalized to [0..1] x [0..1] (x right, y up from baseline).
type StrokePoly = readonly (readonly [number, number])[];

const CHO_STROKES: readonly (readonly StrokePoly[])[] = [
  /* ㄱ */ [[[0.15, 0.85], [0.85, 0.85], [0.85, 0.15]]],
  /* ㄲ */ [[[0.1, 0.85], [0.45, 0.85], [0.45, 0.15]], [[0.55, 0.85], [0.9, 0.85], [0.9, 0.15]]],
  /* ㄴ */ [[[0.15, 0.85], [0.15, 0.15], [0.85, 0.15]]],
  /* ㄷ */ [[[0.85, 0.85], [0.15, 0.85], [0.15, 0.15], [0.85, 0.15]]],
  /* ㄸ */ [[[0.45, 0.85], [0.1, 0.85], [0.1, 0.15], [0.45, 0.15]], [[0.9, 0.85], [0.55, 0.85], [0.55, 0.15], [0.9, 0.15]]],
  /* ㄹ */ [[[0.15, 0.85], [0.85, 0.85], [0.85, 0.5], [0.15, 0.5], [0.15, 0.15], [0.85, 0.15]]],
  /* ㅁ */ [[[0.15, 0.85], [0.85, 0.85], [0.85, 0.15], [0.15, 0.15], [0.15, 0.85]]],
  /* ㅂ */ [[[0.15, 0.85], [0.15, 0.15], [0.85, 0.15], [0.85, 0.85]], [[0.15, 0.5], [0.85, 0.5]]],
  /* ㅃ */ [[[0.1, 0.85], [0.1, 0.15], [0.45, 0.15], [0.45, 0.85]], [[0.1, 0.5], [0.45, 0.5]], [[0.55, 0.85], [0.55, 0.15], [0.9, 0.15], [0.9, 0.85]], [[0.55, 0.5], [0.9, 0.5]]],
  /* ㅅ */ [[[0.5, 0.85], [0.15, 0.15]], [[0.5, 0.6], [0.85, 0.15]]],
  /* ㅆ */ [[[0.3, 0.85], [0.1, 0.15]], [[0.3, 0.6], [0.5, 0.15]], [[0.7, 0.85], [0.5, 0.15]], [[0.7, 0.6], [0.9, 0.15]]],
  /* ㅇ */ [[[0.5, 0.85], [0.8, 0.72], [0.85, 0.5], [0.8, 0.28], [0.5, 0.15], [0.2, 0.28], [0.15, 0.5], [0.2, 0.72], [0.5, 0.85]]],
  /* ㅈ */ [[[0.15, 0.85], [0.85, 0.85]], [[0.5, 0.85], [0.15, 0.15]], [[0.5, 0.6], [0.85, 0.15]]],
  /* ㅉ */ [[[0.1, 0.85], [0.45, 0.85]], [[0.28, 0.85], [0.1, 0.15]], [[0.28, 0.6], [0.45, 0.15]], [[0.55, 0.85], [0.9, 0.85]], [[0.72, 0.85], [0.55, 0.15]], [[0.72, 0.6], [0.9, 0.15]]],
  /* ㅊ */ [[[0.5, 0.95], [0.5, 0.82]], [[0.15, 0.75], [0.85, 0.75]], [[0.5, 0.75], [0.15, 0.15]], [[0.5, 0.52], [0.85, 0.15]]],
  /* ㅋ */ [[[0.15, 0.85], [0.85, 0.85], [0.85, 0.15]], [[0.15, 0.52], [0.85, 0.52]]],
  /* ㅌ */ [[[0.85, 0.85], [0.15, 0.85], [0.15, 0.15], [0.85, 0.15]], [[0.15, 0.5], [0.8, 0.5]]],
  /* ㅍ */ [[[0.1, 0.85], [0.9, 0.85]], [[0.3, 0.85], [0.3, 0.15]], [[0.7, 0.85], [0.7, 0.15]], [[0.1, 0.15], [0.9, 0.15]]],
  /* ㅎ */ [[[0.45, 0.95], [0.55, 0.95]], [[0.15, 0.78], [0.85, 0.78]], [[0.5, 0.65], [0.78, 0.52], [0.78, 0.28], [0.5, 0.15], [0.22, 0.28], [0.22, 0.52], [0.5, 0.65]]],
];

const JUNG_STROKES: readonly (readonly StrokePoly[])[] = [
  /* ㅏ */ [[[0.35, 0.9], [0.35, 0.1]], [[0.35, 0.5], [0.85, 0.5]]],
  /* ㅐ */ [[[0.25, 0.9], [0.25, 0.1]], [[0.25, 0.5], [0.65, 0.5]], [[0.75, 0.9], [0.75, 0.1]]],
  /* ㅑ */ [[[0.35, 0.9], [0.35, 0.1]], [[0.35, 0.65], [0.85, 0.65]], [[0.35, 0.35], [0.85, 0.35]]],
  /* ㅒ */ [[[0.25, 0.9], [0.25, 0.1]], [[0.25, 0.65], [0.65, 0.65]], [[0.25, 0.35], [0.65, 0.35]], [[0.75, 0.9], [0.75, 0.1]]],
  /* ㅓ */ [[[0.65, 0.9], [0.65, 0.1]], [[0.15, 0.5], [0.65, 0.5]]],
  /* ㅔ */ [[[0.5, 0.9], [0.5, 0.1]], [[0.15, 0.5], [0.5, 0.5]], [[0.8, 0.9], [0.8, 0.1]]],
  /* ㅕ */ [[[0.65, 0.9], [0.65, 0.1]], [[0.15, 0.65], [0.65, 0.65]], [[0.15, 0.35], [0.65, 0.35]]],
  /* ㅖ */ [[[0.5, 0.9], [0.5, 0.1]], [[0.15, 0.65], [0.5, 0.65]], [[0.15, 0.35], [0.5, 0.35]], [[0.8, 0.9], [0.8, 0.1]]],
  /* ㅗ */ [[[0.1, 0.3], [0.9, 0.3]], [[0.5, 0.3], [0.5, 0.85]]],
  /* ㅘ */ [[[0.1, 0.3], [0.55, 0.3]], [[0.32, 0.3], [0.32, 0.7]], [[0.7, 0.9], [0.7, 0.1]], [[0.7, 0.5], [0.95, 0.5]]],
  /* ㅙ */ [[[0.1, 0.3], [0.45, 0.3]], [[0.28, 0.3], [0.28, 0.7]], [[0.6, 0.9], [0.6, 0.1]], [[0.6, 0.5], [0.85, 0.5]], [[0.9, 0.9], [0.9, 0.1]]],
  /* ㅚ */ [[[0.1, 0.3], [0.6, 0.3]], [[0.35, 0.3], [0.35, 0.75]], [[0.8, 0.9], [0.8, 0.1]]],
  /* ㅛ */ [[[0.1, 0.3], [0.9, 0.3]], [[0.35, 0.3], [0.35, 0.8]], [[0.65, 0.3], [0.65, 0.8]]],
  /* ㅜ */ [[[0.1, 0.7], [0.9, 0.7]], [[0.5, 0.7], [0.5, 0.15]]],
  /* ㅝ */ [[[0.1, 0.65], [0.55, 0.65]], [[0.32, 0.65], [0.32, 0.2]], [[0.75, 0.9], [0.75, 0.1]], [[0.5, 0.5], [0.75, 0.5]]],
  /* ㅞ */ [[[0.1, 0.65], [0.45, 0.65]], [[0.28, 0.65], [0.28, 0.2]], [[0.68, 0.9], [0.68, 0.1]], [[0.48, 0.5], [0.68, 0.5]], [[0.88, 0.9], [0.88, 0.1]]],
  /* ㅟ */ [[[0.1, 0.65], [0.6, 0.65]], [[0.35, 0.65], [0.35, 0.2]], [[0.8, 0.9], [0.8, 0.1]]],
  /* ㅠ */ [[[0.1, 0.7], [0.9, 0.7]], [[0.35, 0.7], [0.35, 0.2]], [[0.65, 0.7], [0.65, 0.2]]],
  /* ㅡ */ [[[0.1, 0.5], [0.9, 0.5]]],
  /* ㅢ */ [[[0.1, 0.45], [0.62, 0.45]], [[0.8, 0.9], [0.8, 0.1]]],
  /* ㅣ */ [[[0.5, 0.9], [0.5, 0.1]]],
];

const JONG_TO_CHO: readonly (readonly number[])[] = [
  [], [0], [1], [0, 9], [2], [2, 12], [2, 18], [3], [5], [5, 0], [5, 6], [5, 7],
  [5, 9], [5, 16], [5, 17], [5, 18], [6], [7], [7, 9], [9], [10], [11], [12], [14], [15], [16], [17], [18],
];

const HORIZONTAL_JUNG = new Set([8, 12, 13, 17, 18]);

function isHangulSyllable(code: number): boolean {
  return code >= 0xac00 && code <= 0xd7a3;
}

function mapBox(strokes: readonly StrokePoly[], x0: number, y0: number, w: number, h: number): [number, number][][] {
  return strokes.map(poly => poly.map(([x, y]) => [x0 + x * w, y0 + y * h] as [number, number]));
}

function hangulVectorStrokes(ch: string): [number, number][][] | null {
  const code = ch.charCodeAt(0);
  if (!isHangulSyllable(code)) return null;
  const idx = code - 0xac00;
  const cho = Math.floor(idx / 588);
  const jung = Math.floor((idx % 588) / 28);
  const jong = idx % 28;
  const hasJong = jong > 0;
  const isHoriz = HORIZONTAL_JUNG.has(jung);
  const topY = hasJong ? 3.2 : 0.4;
  const topH = hasJong ? 4.6 : 7.4;

  const out: [number, number][][] = [];
  if (isHoriz) {
    out.push(...mapBox(CHO_STROKES[cho], 0.5, topY + topH * 0.45, 5.0, topH * 0.55));
    out.push(...mapBox(JUNG_STROKES[jung], 0.3, topY, 5.4, topH * 0.45));
  } else {
    out.push(...mapBox(CHO_STROKES[cho], 0.3, topY, 3.0, topH));
    out.push(...mapBox(JUNG_STROKES[jung], 3.3, topY, 2.5, topH));
  }
  if (hasJong) {
    const parts = JONG_TO_CHO[jong];
    if (parts.length === 1) {
      out.push(...mapBox(CHO_STROKES[parts[0]], 0.8, 0.2, 4.4, 2.8));
    } else if (parts.length === 2) {
      out.push(...mapBox(CHO_STROKES[parts[0]], 0.3, 0.2, 2.5, 2.8));
      out.push(...mapBox(CHO_STROKES[parts[1]], 3.1, 0.2, 2.5, 2.8));
    }
  }
  return out;
}

interface RasterizedTextImage {
  readonly widthPx: number;
  readonly heightPx: number;
  readonly widthMm: number;
  readonly heightMm: number;
  readonly baselineFromTopMm: number;
  readonly grayBytes: Uint8Array;
}

function rasterizeTextMarkCanvas(text: string, sizeMm: number, bold: boolean): RasterizedTextImage | null {
  if (typeof document === 'undefined' || !text.trim()) return null;
  let canvas: HTMLCanvasElement;
  let ctx: CanvasRenderingContext2D | null;
  try {
    canvas = document.createElement('canvas');
    ctx = canvas.getContext('2d');
  } catch {
    return null;
  }
  if (!ctx) return null;

  // Render at ~305 DPI (12 px/mm, clamped to sensible pixel sizes for sharp Hangul strokes)
  const pxPerMm = Math.max(8, Math.min(18, Math.round(48 / Math.max(1.5, sizeMm))));
  const fontPx = Math.max(18, Math.round(sizeMm * pxPerMm * 1.15));
  const fontSpec = `${bold ? '700 ' : ''}${fontPx}px "Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif`;
  ctx.font = fontSpec;
  const metrics = ctx.measureText(text);
  const padX = Math.ceil(fontPx * 0.2);
  const ascent = Math.ceil(metrics.actualBoundingBoxAscent || fontPx * 0.85);
  const descent = Math.ceil(metrics.actualBoundingBoxDescent || fontPx * 0.25);
  const widthPx = Math.max(4, Math.ceil(metrics.width + padX * 2));
  const heightPx = Math.max(4, ascent + descent + Math.ceil(fontPx * 0.2));

  canvas.width = widthPx;
  canvas.height = heightPx;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, widthPx, heightPx);
  ctx.fillStyle = '#000000';
  ctx.font = fontSpec;
  ctx.textBaseline = 'alphabetic';
  const baselinePx = ascent + Math.ceil(fontPx * 0.1);
  ctx.fillText(text, padX, baselinePx);

  const imgData = ctx.getImageData(0, 0, widthPx, heightPx).data;
  const grayBytes = new Uint8Array(widthPx * heightPx);
  for (let i = 0; i < grayBytes.length; i++) {
    const r = imgData[i * 4];
    const g = imgData[i * 4 + 1];
    const b = imgData[i * 4 + 2];
    grayBytes[i] = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
  }
  return {
    widthPx,
    heightPx,
    widthMm: widthPx / pxPerMm,
    heightMm: heightPx / pxPerMm,
    baselineFromTopMm: baselinePx / pxPerMm,
    grayBytes,
  };
}

function bytesToLatin1(bytes: Uint8Array): string {
  const chunks: string[] = [];
  for (let i = 0; i < bytes.length; i += 8192) {
    chunks.push(String.fromCharCode(...bytes.subarray(i, i + 8192)));
  }
  return chunks.join('');
}

function escapePdfAscii(s: string): string {
  let out = '';
  for (const ch of s) {
    const c = ch.charCodeAt(0);
    const b = c >= 0x20 && c <= 0x7e ? c : 0x3f;
    out += b === 0x28 || b === 0x29 || b === 0x5c ? '\\' + String.fromCharCode(b) : String.fromCharCode(b);
  }
  return out;
}

type SheetMark = Sheet['groups'][number]['marks'][number];
type TextMark = Extract<SheetMark, { kind: 'text' }>;

function hasNonOutlineChars(text: string): boolean {
  const dummySheet = { size: [100, 100], groups: [{ id: 't', marks: [{ kind: 'text', text, at: [0, 0], size: 3 }] }] } as unknown as Sheet;
  return pdfMissing(dummySheet, { textMode: 'outline' }).length > 0;
}

function renderNonAsciiTextFallbackVectorOps(m: TextMark): { ops: string; unresolved: string[] } {
  const a = ((m.angle ?? 0) * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const scale = m.size / 8;
  const charAdv = (ch: string) => (isHangulSyllable(ch.charCodeAt(0)) ? m.size * 0.92 : m.size * 0.62);
  let totalW = 0;
  for (const ch of m.text) totalW += charAdv(ch);
  const shift = m.anchor === 'middle' ? totalW / 2 : m.anchor === 'end' ? totalW : 0;
  const x0 = m.at[0] - shift * c;
  const y0 = m.at[1] + shift * s;
  const strokeW = m.size * (m.bold ? 0.1 : 0.065);
  let ops = `${fmt(strokeW)} w [] 0 d `;
  let cursor = 0;
  const unresolved: string[] = [];

  for (const ch of m.text) {
    const adv = charAdv(ch);
    const hangul = hangulVectorStrokes(ch);
    if (hangul) {
      for (const poly of hangul) {
        if (poly.length < 2) continue;
        ops += poly.map(([gx, gy], idx) => {
          const lx = cursor + gx * scale * 1.15;
          const ly = -gy * scale;
          const px = x0 + lx * c + ly * s;
          const py = y0 - lx * s + ly * c;
          return `${fmt(px)} ${fmt(py)} ${idx ? 'l' : 'm'}`;
        }).join(' ') + ' S ';
      }
    } else if (ch !== ' ') {
      // Delegate any character supported by sheetsPdf's built-in outline glyphs (ASCII, ±, Ø, °, ×, etc.)
      if (!hasNonOutlineChars(ch)) {
        const subSheet = { size: [100, 100], groups: [{ id: 's', marks: [{ ...m, text: ch, at: [x0 + cursor * c, y0 - cursor * s], anchor: 'start' }] }] } as unknown as Sheet;
        const subPdf = new TextDecoder('latin1').decode(sheetsPdf([subSheet], '', { textMode: 'outline' }));
        const streamMatch = /stream\n([\s\S]*?)\nendstream/.exec(subPdf);
        if (streamMatch) {
          const lines = streamMatch[1].split('\n').slice(2).join('\n');
          ops += lines + ' ';
        }
      } else {
        unresolved.push(ch);
      }
    }
    cursor += adv;
  }
  return { ops: ops + '\n', unresolved };
}

export interface UnicodeOutlinePdfResult {
  readonly bytes: Uint8Array;
  readonly rasterizedTextCount: number;
  readonly vectorHangulCount: number;
  readonly unresolvedChars: readonly string[];
}

/**
 * Generates a vector PDF in `'outline'` mode that renders Korean / Unicode text marks
 * cleanly via high-DPI Canvas2D `/DeviceGray` Image XObjects (in browser) or Hangul Jamo
 * vector strokes (in headless/Node environments) instead of substituting tofu boxes.
 */
export function sheetsPdfWithUnicodeOutlines(
  sheets: readonly Sheet[],
  title: string,
): UnicodeOutlinePdfResult {
  const missingAny = sheets.some(page => pdfMissing(page, { textMode: 'outline' }).length > 0);
  if (!missingAny) {
    return {
      bytes: sheetsPdf(sheets, title, { textMode: 'outline' }),
      rasterizedTextCount: 0,
      vectorHangulCount: 0,
      unresolvedChars: [],
    };
  }

  const imageXObjects: { readonly name: string; readonly img: RasterizedTextImage }[] = [];
  const unresolvedSet = new Set<string>();
  let rasterizedTextCount = 0;
  let vectorHangulCount = 0;

  const renderMark = (m: SheetMark): string => {
    if (m.kind === 'fill') {
      return `${m.points.map((p, k) => `${fmt(p[0])} ${fmt(p[1])} ${k ? 'l' : 'm'}`).join(' ')} h f\n`;
    }
    if (m.kind === 'hatch') {
      return hatch(m.rings, m.spacing, m.angle).map(k => renderMark(k)).join('');
    }
    if (m.kind === 'text') {
      if (!hasNonOutlineChars(m.text)) {
        const subSheet = { size: [100, 100], groups: [{ id: 's', marks: [m] }] } as unknown as Sheet;
        const subPdf = new TextDecoder('latin1').decode(sheetsPdf([subSheet], '', { textMode: 'outline' }));
        const sm = /stream\n([\s\S]*?)\nendstream/.exec(subPdf);
        if (sm) return sm[1].split('\n').slice(2).join('\n') + '\n';
        return '';
      }
      const raster = rasterizeTextMarkCanvas(m.text, m.size, !!m.bold);
      if (raster) {
        const imgName = `Im${imageXObjects.length + 1}`;
        imageXObjects.push({ name: imgName, img: raster });
        rasterizedTextCount += 1;
        const a = ((m.angle ?? 0) * Math.PI) / 180;
        const c = Math.cos(a);
        const s = Math.sin(a);
        const shift = m.anchor === 'middle' ? raster.widthMm / 2 : m.anchor === 'end' ? raster.widthMm : 0;
        // Origin of text baseline in y-down sheet coordinates
        const bx = m.at[0] - shift * c;
        const by = m.at[1] + shift * s;
        // Bottom-left of image box in local coords (where local +x is text dir, local +y is down):
        // top of image is at local y = -baselineFromTopMm, bottom is at local y = heightMm - baselineFromTopMm
        const bottomOffset = raster.heightMm - raster.baselineFromTopMm;
        const ox = bx + bottomOffset * s;
        const oy = by + bottomOffset * c;
        // Map unit square [0,1]x[0,1] (PDF image space: (0,0)=bottom-left, (0,1)=top-left) into y-down sheet space:
        // u-axis -> widthMm * (c, -s)
        // v-axis -> heightMm * (-s, -c)
        return `q ${fmt(raster.widthMm * c)} ${fmt(-raster.widthMm * s)} ${fmt(-raster.heightMm * s)} ${fmt(-raster.heightMm * c)} ${fmt(ox)} ${fmt(oy)} cm /${imgName} Do Q\n`;
      }
      const fallback = renderNonAsciiTextFallbackVectorOps(m);
      vectorHangulCount += 1;
      for (const ch of fallback.unresolved) unresolvedSet.add(ch);
      return fallback.ops;
    }
    const pen = PENS[m.pen];
    const style = `${pen.width} w ${pen.dash ? `[${pen.dash.join(' ')}] 0 d` : '[] 0 d'}`;
    if (m.kind === 'line') {
      return `${style} ${fmt(m.a[0])} ${fmt(m.a[1])} m ${fmt(m.b[0])} ${fmt(m.b[1])} l S\n`;
    }
    if (m.kind === 'polyline') {
      return `${style} ${m.points.map((p, k) => `${fmt(p[0])} ${fmt(p[1])} ${k ? 'l' : 'm'}`).join(' ')} S\n`;
    }
    const span = m.t1 - m.t0;
    const at = (t: number) => [
      m.center[0] + m.u[0] * Math.cos(t) + m.v[0] * Math.sin(t),
      m.center[1] + m.u[1] * Math.cos(t) + m.v[1] * Math.sin(t),
    ];
    const tan = (t: number) => [
      -m.u[0] * Math.sin(t) + m.v[0] * Math.cos(t),
      -m.u[1] * Math.sin(t) + m.v[1] * Math.cos(t),
    ];
    const pieces = Math.max(1, Math.ceil(Math.abs(span) / (Math.PI / 2) - 1e-9));
    const dt = span / pieces;
    const k = (4 / 3) * Math.tan(dt / 4);
    const s0 = at(m.t0);
    let ops = `${style} ${fmt(s0[0])} ${fmt(s0[1])} m`;
    for (let i = 0; i < pieces; i++) {
      const a0 = m.t0 + i * dt;
      const b0 = a0 + dt;
      const pa = at(a0);
      const pb = at(b0);
      const ta = tan(a0);
      const tb = tan(b0);
      ops += ` ${fmt(pa[0] + k * ta[0])} ${fmt(pa[1] + k * ta[1])} ${fmt(pb[0] - k * tb[0])} ${fmt(pb[1] - k * tb[1])} ${fmt(pb[0])} ${fmt(pb[1])} c`;
    }
    return ops + ' S\n';
  };

  const pages = sheets.map(sheet => {
    const [W, H] = sheet.size;
    const content = `1 J 1 j 0 G 0 g\n${fmt(PT)} 0 0 ${fmt(-PT)} 0 ${fmt(H * PT)} cm\n`
      + sheet.groups.flatMap(g => g.marks.map(m => renderMark(m))).join('');
    return { W, H, content };
  });

  // PDF object layout:
  // 1: Catalog, 2: Pages
  // 3..3+2*P-1: Page_k, Content_k
  // next M objects: Image XObjects
  // last object: Info
  const pageObjNums: number[] = [];
  const objects: string[] = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '', // placeholder for Pages
  ];

  const firstImageObjNum = 3 + pages.length * 2;
  const xObjectDict = imageXObjects.length
    ? ` /XObject << ${imageXObjects.map((x, i) => `/${x.name} ${firstImageObjNum + i} 0 R`).join(' ')} >>`
    : '';

  for (let k = 0; k < pages.length; k++) {
    const pObj = 3 + k * 2;
    const cObj = pObj + 1;
    pageObjNums.push(pObj);
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${fmt(pages[k].W * PT)} ${fmt(pages[k].H * PT)}] /Resources <<${xObjectDict} >> /Contents ${cObj} 0 R >>`,
      `<< /Length ${pages[k].content.length} >>\nstream\n${pages[k].content}endstream`,
    );
  }
  objects[1] = `<< /Type /Pages /Kids [${pageObjNums.map(n => `${n} 0 R`).join(' ')}] /Count ${pages.length} >>`;

  for (const { img } of imageXObjects) {
    const raw = bytesToLatin1(img.grayBytes);
    objects.push(
      `<< /Type /XObject /Subtype /Image /Width ${img.widthPx} /Height ${img.heightPx} /ColorSpace /DeviceGray /BitsPerComponent 8 /Length ${img.grayBytes.length} >>\nstream\n${raw}\nendstream`,
    );
  }
  objects.push(`<< /Title (${escapePdfAscii(title)}) /Producer (barocss cad-studio) >>`);

  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const offsets: number[] = [];
  objects.forEach((o, i) => {
    offsets.push(out.length);
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = out.length;
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
    + offsets.map(o => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info ${objects.length} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;

  return {
    bytes: Uint8Array.from(out, ch => ch.charCodeAt(0) & 0xff),
    rasterizedTextCount,
    vectorHangulCount,
    unresolvedChars: [...unresolvedSet],
  };
}
