#!/usr/bin/env node
// Deterministic Precision Graphite & Cobalt app icon generator for BaroCSS CAD Desktop (Tauri v2).
// Produces PNG sizes (32x32, 128x128, 128x128@2x, icon.png 512x512), Windows icon.ico, and macOS icon.icns.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { deflateSync } from 'node:zlib';

const desktopRoot = resolve(import.meta.dirname, '..');
const iconsDir = join(desktopRoot, 'src-tauri/icons');
mkdirSync(iconsDir, { recursive: true });

// CRC32 table for valid PNG chunks.
const CRC_TABLE = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC_TABLE[n] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const typeBytes = Buffer.from(type, 'ascii');
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([typeBytes, data])), 0);
  return Buffer.concat([len, typeBytes, data, crc]);
}

function encodePng(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = deflateSync(raw, { level: 9 });
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function pointInPoly(px, py, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    const intersect = ((yi > py) !== (yj > py)) && (px < ((xj - xi) * (py - yi)) / (yj - yi) + xi);
    if (intersect) inside = !inside;
  }
  return inside;
}

function distToSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const c1 = vx * wx + vy * wy;
  if (c1 <= 0) return Math.hypot(px - ax, py - ay);
  const c2 = vx * vx + vy * vy;
  if (c2 <= c1) return Math.hypot(px - bx, py - by);
  const t = c1 / c2;
  return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
}

function roundedRectSdf(x, y, half, radius) {
  const qx = Math.abs(x) - (half - radius);
  const qy = Math.abs(y) - (half - radius);
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - radius;
}

// Precision Graphite & Cobalt isometric CAD solid icon with 4x4 supersampling.
function renderIconRgba(size) {
  const out = Buffer.alloc(size * size * 4);
  const scale = 0.34;
  const cos30 = Math.sqrt(3) / 2;
  const top = [0, -scale];
  const rightTop = [scale * cos30, -scale * 0.5];
  const rightBot = [scale * cos30, scale * 0.5];
  const bottom = [0, scale];
  const leftBot = [-scale * cos30, scale * 0.5];
  const leftTop = [-scale * cos30, -scale * 0.5];
  const center = [0, 0];

  const topFace = [top, rightTop, center, leftTop];
  const leftFace = [leftTop, center, bottom, leftBot];
  const rightFace = [center, rightTop, rightBot, bottom];
  const edges = [
    [top, rightTop], [rightTop, rightBot], [rightBot, bottom],
    [bottom, leftBot], [leftBot, leftTop], [leftTop, top],
    [center, leftTop], [center, rightTop], [center, bottom],
  ];

  const sub = 4;
  const invSub = 1 / sub;
  const edgeWidth = Math.max(0.013, 1.35 / size);

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let rAcc = 0;
      let gAcc = 0;
      let bAcc = 0;
      let aAcc = 0;
      for (let sy = 0; sy < sub; sy++) {
        for (let sx = 0; sx < sub; sx++) {
          const nx = (px + (sx + 0.5) * invSub) / size - 0.5;
          const ny = (py + (sy + 0.5) * invSub) / size - 0.5;
          const sdf = roundedRectSdf(nx, ny, 0.455, 0.11);
          if (sdf > 0) continue;

          // Precision Graphite dark slate gradient background
          const grad = (ny + 0.5);
          let r = 20 + grad * 10;
          let g = 23 + grad * 11;
          let b = 31 + grad * 13;

          // Subtle inner border ring
          if (sdf > -0.014) {
            r = 56;
            g = 67;
            b = 88;
          }

          // Subtle blueprint crosshair grid inside tile
          const gridX = Math.abs(((nx + 0.5) * 8) - Math.round((nx + 0.5) * 8));
          const gridY = Math.abs(((ny + 0.5) * 8) - Math.round((ny + 0.5) * 8));
          if (sdf < -0.025 && (gridX < 0.032 || gridY < 0.032)) {
            r = r * 0.86 + 44 * 0.14;
            g = g * 0.86 + 56 * 0.14;
            b = b * 0.86 + 78 * 0.14;
          }

          // Isometric B-Rep solid faces (Cobalt highlight top, deep graphite/cobalt side planes)
          if (pointInPoly(nx, ny, topFace)) {
            const shade = 1 - (ny + scale) / (scale * 1.4) * 0.14;
            r = 59 * shade + 12;
            g = 130 * shade + 18;
            b = 246 * shade + 6;
          } else if (pointInPoly(nx, ny, leftFace)) {
            r = 37;
            g = 99;
            b = 235;
          } else if (pointInPoly(nx, ny, rightFace)) {
            r = 29;
            g = 62;
            b = 148;
          }

          // Precision bore accent on top face (ellipse)
          const ex = nx / 0.105;
          const ey = (ny + scale * 0.5) / 0.062;
          const eDist = ex * ex + ey * ey;
          if (eDist <= 1.0) {
            r = 19;
            g = 25;
            b = 38;
          } else if (eDist <= 1.28) {
            r = 191;
            g = 219;
            b = 254;
          }

          // Crisp B-Rep wireframe edge highlights
          let minEdge = 1;
          for (const [[ax, ay], [bx, by]] of edges) {
            const d = distToSegment(nx, ny, ax, ay, bx, by);
            if (d < minEdge) minEdge = d;
          }
          if (minEdge < edgeWidth) {
            const blend = 1 - minEdge / edgeWidth;
            r = r * (1 - blend) + 226 * blend;
            g = g * (1 - blend) + 239 * blend;
            b = b * (1 - blend) + 255 * blend;
          }

          rAcc += r;
          gAcc += g;
          bAcc += b;
          aAcc += 255;
        }
      }
      const samples = sub * sub;
      const idx = (py * size + px) * 4;
      if (aAcc > 0) {
        const count = aAcc / 255;
        out[idx] = Math.round(rAcc / count);
        out[idx + 1] = Math.round(gAcc / count);
        out[idx + 2] = Math.round(bAcc / count);
        out[idx + 3] = Math.round(aAcc / samples);
      }
    }
  }
  return out;
}

// Encode PNG-backed Windows ICO container (supported by Windows Vista+ and Tauri v2 bundler).
function encodeIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2); // ICO
  header.writeUInt16LE(entries.length, 4);

  const dirEntries = [];
  let offset = 6 + entries.length * 16;
  for (const { size, png } of entries) {
    const dir = Buffer.alloc(16);
    dir[0] = size >= 256 ? 0 : size;
    dir[1] = size >= 256 ? 0 : size;
    dir[2] = 0;
    dir[3] = 0;
    dir.writeUInt16LE(1, 4);
    dir.writeUInt16LE(32, 6);
    dir.writeUInt32LE(png.length, 8);
    dir.writeUInt32LE(offset, 12);
    dirEntries.push(dir);
    offset += png.length;
  }
  return Buffer.concat([header, ...dirEntries, ...entries.map(e => e.png)]);
}

const pngBySize = new Map();
for (const size of [16, 32, 48, 64, 128, 256, 512]) {
  pngBySize.set(size, encodePng(size, size, renderIconRgba(size)));
}

writeFileSync(join(iconsDir, '32x32.png'), pngBySize.get(32));
writeFileSync(join(iconsDir, '128x128.png'), pngBySize.get(128));
writeFileSync(join(iconsDir, '128x128@2x.png'), pngBySize.get(256));
writeFileSync(join(iconsDir, 'icon.png'), pngBySize.get(512));
writeFileSync(
  join(iconsDir, 'icon.ico'),
  encodeIco([16, 32, 48, 64, 128, 256].map(size => ({ size, png: pngBySize.get(size) }))),
);

if (process.platform === 'darwin') {
  const tmp = mkdtempSync(join(tmpdir(), 'barocss-iconset-'));
  const iconset = join(tmp, 'icon.iconset');
  mkdirSync(iconset, { recursive: true });
  try {
    writeFileSync(join(iconset, 'icon_16x16.png'), pngBySize.get(16));
    writeFileSync(join(iconset, 'icon_16x16@2x.png'), pngBySize.get(32));
    writeFileSync(join(iconset, 'icon_32x32.png'), pngBySize.get(32));
    writeFileSync(join(iconset, 'icon_32x32@2x.png'), pngBySize.get(64));
    writeFileSync(join(iconset, 'icon_128x128.png'), pngBySize.get(128));
    writeFileSync(join(iconset, 'icon_128x128@2x.png'), pngBySize.get(256));
    writeFileSync(join(iconset, 'icon_256x256.png'), pngBySize.get(256));
    writeFileSync(join(iconset, 'icon_256x256@2x.png'), pngBySize.get(512));
    writeFileSync(join(iconset, 'icon_512x512.png'), pngBySize.get(512));
    execFileSync('iconutil', ['-c', 'icns', iconset, '-o', join(iconsDir, 'icon.icns')]);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

console.log('Generated BaroCSS CAD Desktop icons in', iconsDir);
