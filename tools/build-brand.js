/* Generates original brand assets: app icon (SVG/PNG/ICO), tray icon and generated backgrounds. */
const sharp = require('sharp');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const ASSETS = path.join(ROOT, 'assets');
const BG = path.join(ASSETS, 'backgrounds');
const RESOURCES = path.join(ROOT, 'resources');
fs.mkdirSync(BG, { recursive: true });
fs.mkdirSync(RESOURCES, { recursive: true });

// ---------- Deterministic pseudo-random ----------
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- Icon ----------
// The X-GAME emblem artwork lives in assets/brand-emblem-source.png. Its dark backdrop is
// removed here so every icon ships with a transparent background, keeping the silver ring,
// the green winged X, the dark inner disc and the soft green glow around the emblem.
const EMBLEM_SOURCE = path.join(ASSETS, 'brand-emblem-source.png');
const SOURCE_BG = 20; // backdrop gray level of the source artwork
const SOURCE_CENTER = { x: 197.5, y: 230.5 };
const SOLID_RADIUS = 156; // everything inside the ring stays opaque (including the dark disc)
const GLOW_RADIUS = 188; // the green glow fades out by this radius
const ICON_HALF = 200; // crop half-size around the emblem before scaling

const clamp255 = (v) => Math.max(0, Math.min(255, v));

async function emblemMaster() {
  const { data, info } = await sharp(EMBLEM_SOURCE).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { width: W, height: H, channels: C } = info;
  const cut = (x, y) => {
    if (x < 0 || y < 0 || x >= W || y >= H) return [0, 0, 0, 0];
    const i = (y * W + x) * C;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const dist = Math.hypot(x - SOURCE_CENTER.x, y - SOURCE_CENTER.y);
    // Outside the ring keep only the green glow (the backdrop is neutral dark gray).
    let a = Math.max(0, Math.min(1, (g - Math.max(r, b) - 2) / 26));
    if (dist <= SOLID_RADIUS) a = 1;
    else if (dist < SOLID_RADIUS + 5) a = Math.max(1 - (dist - SOLID_RADIUS) / 5, a);
    if (dist >= GLOW_RADIUS) a = 0;
    let fr = r, fg = g, fb = b;
    if (a > 0.02 && a < 0.999) {
      // Undo the blend with the dark backdrop so the glow stays clean on any background.
      fr = clamp255((r - SOURCE_BG * (1 - a)) / a);
      fg = clamp255((g - SOURCE_BG * (1 - a)) / a);
      fb = clamp255((b - SOURCE_BG * (1 - a)) / a);
    }
    return [Math.round(fr), Math.round(fg), Math.round(fb), Math.round(a * 255)];
  };
  const N = ICON_HALF * 2;
  const buf = Buffer.alloc(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const [r, g, b, a] = cut(Math.round(x + SOURCE_CENTER.x - ICON_HALF), Math.round(y + SOURCE_CENTER.y - ICON_HALF));
    const o = (y * N + x) * 4;
    buf[o] = r; buf[o + 1] = g; buf[o + 2] = b; buf[o + 3] = a;
  }
  return sharp(buf, { raw: { width: N, height: N, channels: 4 } }).png().toBuffer();
}

async function resizeIcon(master, size) {
  let img = sharp(master).resize(size, size, { kernel: 'lanczos3' });
  if (size < 64) img = img.sharpen({ sigma: 0.8 });
  return img.png().toBuffer();
}

function writeIco(pngBuffers) {
  const count = pngBuffers.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(count, 4);
  const entries = [];
  let offset = 6 + count * 16;
  for (const { size, buffer } of pngBuffers) {
    const e = Buffer.alloc(16);
    e.writeUInt8(size >= 256 ? 0 : size, 0);
    e.writeUInt8(size >= 256 ? 0 : size, 1);
    e.writeUInt8(0, 2);
    e.writeUInt8(0, 3);
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(buffer.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += buffer.length;
    entries.push(e);
  }
  return Buffer.concat([header, ...entries, ...pngBuffers.map((p) => p.buffer)]);
}

async function buildIcons() {
  const master = await emblemMaster();
  fs.writeFileSync(path.join(ASSETS, 'icon.png'), await resizeIcon(master, 512));
  fs.writeFileSync(path.join(RESOURCES, 'icon.png'), await resizeIcon(master, 256));
  fs.writeFileSync(path.join(RESOURCES, 'tray.png'), await resizeIcon(master, 32));
  fs.writeFileSync(path.join(ASSETS, 'icon-64.png'), await resizeIcon(master, 64));
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const frames = [];
  for (const size of sizes) {
    frames.push({ size, buffer: await resizeIcon(master, size) });
  }
  fs.writeFileSync(path.join(ASSETS, 'icon.ico'), writeIco(frames));
  fs.writeFileSync(path.join(RESOURCES, 'icon.ico'), writeIco(frames));
  console.log('Icons written');
}

// ---------- Backgrounds ----------
const W = 1920, H = 1080;

const THEMES = {
  emerald: {
    seed: 11,
    bg: ['#0b3a1d', '#052012', '#020805', '#010302'],
    ribbons: [
      ['#0a5c2c', '#1fbf52', '#0b6e35', 0.55],
      ['#0f8a3f', '#7dff6a', '#0e9a4f', 0.5],
      ['#064a26', '#16a34a', '#064e3b', 0.55],
      ['#1fae52', '#b9ff5c', '#0f7a3e', 0.42],
      ['#04331d', '#0d8f4a', '#042c1a', 0.6],
    ],
    glow: '#38ff7a',
    spark: '#c8ff7a',
  },
  midnight: {
    seed: 23,
    bg: ['#0b1636', '#070d20', '#040812', '#02030a'],
    ribbons: [
      ['#14275c', '#3d6bff', '#101b44', 0.42],
      ['#1b2f6e', '#7aa2ff', '#0d1840', 0.35],
      ['#0c1a44', '#2b4bd0', '#0a1230', 0.45],
    ],
    glow: '#5b8cff',
    spark: '#bcd4ff',
  },
  violet: {
    seed: 37,
    bg: ['#2a0f4a', '#170a30', '#0b0518', '#04020a'],
    ribbons: [
      ['#4c1d95', '#c084fc', '#3b0f7a', 0.5],
      ['#6d28d9', '#f0abfc', '#4c1d95', 0.42],
      ['#2e1065', '#8b5cf6', '#1e0a4a', 0.55],
      ['#7c3aed', '#fbcfe8', '#5b21b6', 0.3],
    ],
    glow: '#b06bff',
    spark: '#f0abfc',
  },
  ember: {
    seed: 53,
    bg: ['#4a1608', '#280b05', '#140503', '#080201'],
    ribbons: [
      ['#7c2d12', '#ffb020', '#7c2d12', 0.5],
      ['#b45309', '#ffd166', '#9a3412', 0.42],
      ['#431407', '#f97316', '#3b0a06', 0.55],
      ['#c2410c', '#fde68a', '#7c2d12', 0.3],
    ],
    glow: '#ff8a3d',
    spark: '#ffd166',
  },
  arctic: {
    seed: 71,
    bg: ['#0a3550', '#061f33', '#03101c', '#01060c'],
    ribbons: [
      ['#0e5a7a', '#67e8f9', '#0c4a6e', 0.48],
      ['#0891b2', '#cffafe', '#155e75', 0.38],
      ['#082f49', '#22d3ee', '#0c4a6e', 0.52],
      ['#0e7490', '#a5f3fc', '#164e63', 0.3],
    ],
    glow: '#4ce3ff',
    spark: '#cffafe',
  },
};

function ribbonPath(rnd, bias) {
  const startX = -160 - rnd() * 120;
  const startY = H * (0.08 + rnd() * 0.84);
  const endX = W + 160 + rnd() * 120;
  const endY = H * (0.05 + rnd() * 0.9);
  const dx = endX - startX;
  const c1x = startX + dx * (0.2 + rnd() * 0.12);
  const c1y = startY + (rnd() - 0.5) * H * 1.25 * bias;
  const c2x = startX + dx * (0.62 + rnd() * 0.16);
  const c2y = endY + (rnd() - 0.5) * H * 1.25 * bias;
  const c3x = startX + dx * 0.42;
  const c3y = startY + (endY - startY) * 0.5 + (rnd() - 0.5) * H * 0.9 * bias;
  const c4x = startX + dx * 0.82;
  const c4y = startY + (endY - startY) * 0.5 + (rnd() - 0.5) * H * 0.9 * bias;
  return {
    d: `M ${startX.toFixed(0)} ${startY.toFixed(0)} C ${c1x.toFixed(0)} ${c1y.toFixed(0)}, ${c2x.toFixed(0)} ${c2y.toFixed(0)}, ${endX.toFixed(0)} ${endY.toFixed(0)} S ${c4x.toFixed(0)} ${c4y.toFixed(0)}, ${(endX + 160).toFixed(0)} ${(endY + (rnd() - 0.5) * 320).toFixed(0)}`,
  };
}

function buildBackgroundSvg(name, theme) {
  const rnd = mulberry32(theme.seed);
  const defs = [];
  const body = [];
  defs.push(`<radialGradient id="bg" cx="62%" cy="38%" r="90%"><stop offset="0" stop-color="${theme.bg[0]}"/><stop offset="0.42" stop-color="${theme.bg[1]}"/><stop offset="0.8" stop-color="${theme.bg[2]}"/><stop offset="1" stop-color="${theme.bg[3]}"/></radialGradient>`);
  defs.push(`<radialGradient id="vig" cx="50%" cy="48%" r="72%"><stop offset="0.55" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.72"/></radialGradient>`);
  defs.push(`<filter id="soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="46"/></filter>`);
  defs.push(`<filter id="silk" x="-10%" y="-10%" width="120%" height="120%"><feGaussianBlur stdDeviation="1.2"/></filter>`);
  body.push(`<rect width="${W}" height="${H}" fill="url(#bg)"/>`);

  // Ambient colored clouds.
  for (let i = 0; i < 5; i++) {
    const cx = 200 + rnd() * 1500;
    const cy = 100 + rnd() * 850;
    const r = 320 + rnd() * 420;
    const col = theme.ribbons[i % theme.ribbons.length][1];
    body.push(`<circle cx="${cx.toFixed(0)}" cy="${cy.toFixed(0)}" r="${r.toFixed(0)}" fill="${col}" opacity="${(0.1 + rnd() * 0.1).toFixed(2)}" filter="url(#soft)"/>`);
  }

  // Flowing silk ribbons.
  theme.ribbons.forEach((palette, idx) => {
    const [c1, c2, c3, alpha] = palette;
    const gradId = `rb${idx}`;
    const ang = rnd();
    defs.push(`<linearGradient id="${gradId}" x1="${(ang * 0.3).toFixed(2)}" y1="0" x2="${(0.7 + ang * 0.3).toFixed(2)}" y2="1"><stop offset="0" stop-color="${c1}" stop-opacity="0.25"/><stop offset="0.35" stop-color="${c2}"/><stop offset="0.7" stop-color="${c3}"/><stop offset="1" stop-color="${c1}" stop-opacity="0.35"/></linearGradient>`);
    const bias = 0.75 + rnd() * 0.5;
    const paths = [];
    for (let k = 0; k < 2; k++) paths.push(ribbonPath(rnd, bias));
    const main = paths[0].d;
    const secondary = paths[1].d;
    const width = 90 + idx * 26 + rnd() * 60;
    // Wide glow underlay.
    body.push(`<g filter="url(#soft)" opacity="${(alpha * 0.9).toFixed(2)}"><path d="${main}" fill="none" stroke="url(#${gradId})" stroke-width="${(width * 1.9).toFixed(0)}" stroke-linecap="round"/></g>`);
    // Ribbon body with varying widths: thick core + bright edge + thin highlight (silk fold illusion).
    body.push(`<g filter="url(#silk)">`);
    body.push(`<path d="${main}" fill="none" stroke="url(#${gradId})" stroke-width="${width.toFixed(0)}" stroke-linecap="round" opacity="${alpha.toFixed(2)}"/>`);
    body.push(`<path d="${main}" fill="none" stroke="${theme.glow}" stroke-opacity="${(0.22 + rnd() * 0.18).toFixed(2)}" stroke-width="${(width * 0.16).toFixed(0)}" stroke-linecap="round" transform="translate(0 ${(-width * 0.2).toFixed(0)})"/>`);
    body.push(`<path d="${main}" fill="none" stroke="#ffffff" stroke-opacity="${(0.08 + rnd() * 0.1).toFixed(2)}" stroke-width="${(width * 0.07).toFixed(0)}" stroke-linecap="round" transform="translate(0 ${(-width * 0.32).toFixed(0)})"/>`);
    body.push(`<path d="${main}" fill="none" stroke="#000000" stroke-opacity="${(0.22 + rnd() * 0.15).toFixed(2)}" stroke-width="${(width * 0.2).toFixed(0)}" stroke-linecap="round" transform="translate(0 ${(width * 0.34).toFixed(0)})"/>`);
    body.push(`<path d="${secondary}" fill="none" stroke="url(#${gradId})" stroke-width="${(width * 0.45).toFixed(0)}" stroke-linecap="round" opacity="${(alpha * 0.75).toFixed(2)}"/>`);
    body.push(`<path d="${secondary}" fill="none" stroke="${theme.spark}" stroke-opacity="${(0.1 + rnd() * 0.12).toFixed(2)}" stroke-width="${(width * 0.08).toFixed(0)}" stroke-linecap="round"/>`);
    body.push(`</g>`);
  });

  // Thin luminous accent lines (energy trails).
  for (let i = 0; i < 4; i++) {
    const p = ribbonPath(rnd, 1.1).d;
    body.push(`<path d="${p}" fill="none" stroke="${theme.spark}" stroke-opacity="${(0.12 + rnd() * 0.14).toFixed(2)}" stroke-width="${(1.4 + rnd() * 1.8).toFixed(1)}" stroke-linecap="round"/>`);
  }

  // Soft top-left light bloom + vignette.
  defs.push(`<radialGradient id="bloom" cx="${(25 + rnd() * 25).toFixed(0)}%" cy="${(15 + rnd() * 20).toFixed(0)}%" r="55%"><stop offset="0" stop-color="${theme.glow}" stop-opacity="0.26"/><stop offset="1" stop-color="${theme.glow}" stop-opacity="0"/></radialGradient>`);
  body.push(`<rect width="${W}" height="${H}" fill="url(#bloom)"/>`);
  body.push(`<rect width="${W}" height="${H}" fill="url(#vig)"/>`);
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" preserveAspectRatio="xMidYMid slice"><defs>${defs.join('')}</defs>${body.join('')}</svg>`;
}

async function buildBackgrounds() {
  for (const [name, theme] of Object.entries(THEMES)) {
    const svg = buildBackgroundSvg(name, theme);
    fs.writeFileSync(path.join(BG, `${name}.svg`), svg, 'utf8');
    console.log(`Background ${name}.svg (${Math.round(svg.length / 1024)} KB)`);
  }
}

(async () => {
  await buildIcons();
  await buildBackgrounds();
  // Contact sheet preview for visual review.
  const names = Object.keys(THEMES);
  const sheet = [];
  for (let i = 0; i < names.length; i++) {
    const buf = await sharp(path.join(BG, `${names[i]}.svg`)).resize(640, 360).png().toBuffer();
    sheet.push({ input: buf, left: (i % 3) * 640, top: Math.floor(i / 3) * 360 });
  }
  const previewDir = process.env.PREVIEW_DIR || path.join(ROOT, '.cache');
  fs.mkdirSync(previewDir, { recursive: true });
  await sharp({ create: { width: 1920, height: 720, channels: 3, background: '#000' } }).composite(sheet).jpeg({ quality: 86 }).toFile(path.join(previewDir, 'backgrounds-preview.jpg'));
})().catch((err) => { console.error(err); process.exit(1); });
