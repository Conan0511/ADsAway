#!/usr/bin/env node
/**
 * Zero-dependency PNG icon generator for ADsAway iOS App & Safari Web Extension.
 * Renders a crisp, modern vector-rasterized shield emblem with a deep indigo-to-cyan gradient.
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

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
    raw[y * (stride + 1)] = 0; // filter: None
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }

  const compressed = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([
    signature,
    makeChunk('IHDR', ihdr),
    makeChunk('IDAT', compressed),
    makeChunk('IEND', Buffer.alloc(0)),
  ]);
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep(edge0, edge1, x) {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Signed distance field for a sleek shield silhouette centered at (0, 0) in [-1, 1] coords.
 */
function insideShield(nx, ny, scale = 1.0) {
  const x = Math.abs(nx) / scale;
  const y = ny / scale;
  if (y < -0.68 || y > 0.72) return false;
  // Top gentle curve
  const topY = -0.66 + 0.14 * (x * x);
  if (y < topY) return false;
  // Side contour tapering smoothly to bottom point
  let maxX;
  if (y < 0.0) {
    maxX = 0.62 - 0.04 * ((y + 0.66) / 0.66);
  } else {
    const t = y / 0.72;
    maxX = 0.58 * (1 - t * t * 0.92) * (1 - t * 0.25);
  }
  return x <= maxX;
}

/**
 * Distance to a line segment for rendering the bold clean diagonal "block" slash + checkmark accent.
 */
function distToSegment(px, py, ax, ay, bx, by) {
  const vx = bx - ax;
  const vy = by - ay;
  const wx = px - ax;
  const wy = py - ay;
  const c1 = wx * vx + wy * vy;
  if (c1 <= 0) return Math.hypot(px - ax, py - ay);
  const c2 = vx * vx + vy * vy;
  if (c2 <= c1) return Math.hypot(px - bx, py - by);
  const b = c1 / c2;
  return Math.hypot(px - (ax + b * vx), py - (ay + b * vy));
}

function renderIcon(size, roundedAlpha = false) {
  const buf = Buffer.alloc(size * size * 4);
  const aa = 2.2 / size;

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const u = (px + 0.5) / size;
      const v = (py + 0.5) / size;
      const nx = u * 2 - 1;
      const ny = v * 2 - 1;

      // Rich deep-space indigo to vibrant electric-blue gradient background
      const grad = clamp(u * 0.45 + v * 0.75, 0, 1);
      let r = 18 + grad * 28;
      let g = 24 + grad * 58;
      let b = 68 + grad * 135;
      let a = 255;

      // Subtle radial glow behind shield
      const rad = Math.hypot(nx, ny + 0.08);
      const glow = 1 - smoothstep(0.15, 0.95, rad);
      r += glow * 26;
      g += glow * 62;
      b += glow * 95;

      // Outer white/ice-cyan shield silhouette
      const inOuter = insideShield(nx, ny, 0.92);
      const inInner = insideShield(nx, ny, 0.76);

      if (inOuter) {
        if (!inInner) {
          // Crisp luminous shield border
          r = 238;
          g = 248;
          b = 255;
        } else {
          // Inner shield gradient (vibrant purple-indigo -> cyan, nodding to Private Safari!)
          const sg = clamp((ny + 0.65) / 1.35, 0, 1);
          r = 98 * (1 - sg) + 24 * sg;
          g = 62 * (1 - sg) + 188 * sg;
          b = 234 * (1 - sg) + 235 * sg;
        }
      }

      // Clean white "no-ads" emblem inside shield: crisp circle + diagonal slash
      const ringDist = Math.abs(Math.hypot(nx, ny - 0.02) - 0.25);
      const slashDist = distToSegment(nx, ny - 0.02, -0.17, -0.17, 0.17, 0.17);
      const stroke = 0.068;
      const emblemAlpha = Math.max(
        1 - smoothstep(stroke - aa, stroke + aa, ringDist),
        1 - smoothstep(stroke - aa, stroke + aa, slashDist)
      );

      if (emblemAlpha > 0 && inInner) {
        r = r * (1 - emblemAlpha) + 255 * emblemAlpha;
        g = g * (1 - emblemAlpha) + 255 * emblemAlpha;
        b = b * (1 - emblemAlpha) + 255 * emblemAlpha;
      }

      // Optional rounded-square mask for browser toolbar PNG icons
      if (roundedAlpha) {
        const corner = 0.56;
        const qx = Math.max(Math.abs(nx) - corner, 0);
        const qy = Math.max(Math.abs(ny) - corner, 0);
        const cornerDist = Math.hypot(qx, qy) - (1 - corner);
        const mask = 1 - smoothstep(-aa, aa, cornerDist);
        a = Math.round(mask * 255);
      }

      const idx = (py * size + px) * 4;
      buf[idx] = clamp(Math.round(r), 0, 255);
      buf[idx + 1] = clamp(Math.round(g), 0, 255);
      buf[idx + 2] = clamp(Math.round(b), 0, 255);
      buf[idx + 3] = a;
    }
  }

  return encodePNG(size, size, buf);
}

function main() {
  // 1. iOS App Icon (1024x1024 opaque per Apple Human Interface Guidelines)
  const appIconDir = path.join(ROOT, 'ADsAwayApp', 'Assets.xcassets', 'AppIcon.appiconset');
  fs.mkdirSync(appIconDir, { recursive: true });
  fs.writeFileSync(path.join(appIconDir, 'AppIcon-1024.png'), renderIcon(1024, false));

  const appIconContents = {
    images: [
      {
        filename: 'AppIcon-1024.png',
        idiom: 'universal',
        platform: 'ios',
        size: '1024x1024',
      },
    ],
    info: {
      author: 'xcode',
      version: 1,
    },
  };
  fs.writeFileSync(
    path.join(appIconDir, 'Contents.json'),
    JSON.stringify(appIconContents, null, 2) + '\n',
    'utf8'
  );

  // Assets root & AccentColor
  const assetsRoot = path.join(ROOT, 'ADsAwayApp', 'Assets.xcassets');
  fs.writeFileSync(
    path.join(assetsRoot, 'Contents.json'),
    JSON.stringify({ info: { author: 'xcode', version: 1 } }, null, 2) + '\n',
    'utf8'
  );
  const accentDir = path.join(assetsRoot, 'AccentColor.colorset');
  fs.mkdirSync(accentDir, { recursive: true });
  fs.writeFileSync(
    path.join(accentDir, 'Contents.json'),
    JSON.stringify(
      {
        colors: [
          {
            color: {
              'color-space': 'srgb',
              components: { alpha: '1.000', blue: '0.941', green: '0.420', red: '0.384' },
            },
            idiom: 'universal',
          },
        ],
        info: { author: 'xcode', version: 1 },
      },
      null,
      2
    ) + '\n',
    'utf8'
  );

  // 2. Safari Web Extension Icons (rounded-square transparent PNGs)
  const webIconDir = path.join(ROOT, 'Extensions', 'WebExtension', 'Resources', 'images');
  fs.mkdirSync(webIconDir, { recursive: true });

  for (const size of [16, 32, 48, 96, 128, 256, 512]) {
    fs.writeFileSync(path.join(webIconDir, `icon-${size}.png`), renderIcon(size, true));
  }

  console.log('[ADsAway] Generated iOS AppIcon (1024x1024) and Web Extension icons (16..512px)');
}

main();
