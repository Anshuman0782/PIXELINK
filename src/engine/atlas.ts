import { breathe } from './breathe';
/** Turns the user's characters into textures: a distance field per weight for text, colour art for emoji. */
export interface FontSpec { id: string; name: string; css: string; weights: [number, number, number]; stretch?: CanvasFontStretch; load: () => Promise<unknown> }

export const FONTS: FontSpec[] = [
  { id: 'archivo', name: 'Archivo', css: "'Archivo Variable'", weights: [200, 600, 900], load: () => import('@fontsource-variable/archivo/standard.css') },
  { id: 'shoulders', name: 'Big Shoulders', css: "'Big Shoulders Variable'", weights: [200, 600, 900], load: () => import('@fontsource-variable/big-shoulders/index.css') },
  { id: 'anybody', name: 'Anybody', css: "'Anybody Variable'", weights: [200, 600, 900], load: async () => { /* the interface already loads this one */ } },
  { id: 'fraunces', name: 'Fraunces', css: "'Fraunces Variable'", weights: [200, 600, 900], load: () => import('@fontsource-variable/fraunces/index.css') },
  { id: 'mono', name: 'JetBrains Mono', css: "'JetBrains Mono Variable'", weights: [200, 500, 800], load: () => import('@fontsource-variable/jetbrains-mono/index.css') },
];

export interface Glyph {
  kind: 0 | 1;
  /** Advance width relative to the line height. */
  adv: number;
  /** Atlas rectangle of the advance box, without padding. */
  u: number; v: number; du: number; dv: number;
  color: [number, number, number];
}
export interface Atlas {
  glyphs: Map<string, Glyph>;
  sdf: Uint8Array; sdfSize: number;
  /** Padding around each glyph as a share of its line height. */
  pad: number;
  /** The same padding in texture units. */
  padUV: number;
  emoji: HTMLCanvasElement; emojiPadUV: number;
}

const seg = typeof Intl !== 'undefined' && 'Segmenter' in Intl ? new Intl.Segmenter(undefined, { granularity: 'grapheme' }) : null;
export const graphemes = (s: string): string[] => (seg ? Array.from(seg.segment(s), (g) => g.segment) : Array.from(s));
export const isEmoji = (g: string) => /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u.test(g) && !/^[\d#*©®™]$/u.test(g);

const INF = 1e12;
function edt1d(f: Float64Array, o: number, st: number, n: number, v: Uint16Array, z: Float64Array, t: Float64Array) {
  v[0] = 0; z[0] = -INF; z[1] = INF; t[0] = f[o];
  for (let q = 1, k = 0, s = 0; q < n; q++) {
    t[q] = f[o + q * st];
    const q2 = q * q;
    do { const r = v[k]; s = (t[q] - t[r] + q2 - r * r) / (q - r) / 2; } while (s <= z[k] && --k > -1);
    k++; v[k] = q; z[k] = s; z[k + 1] = INF;
  }
  for (let q = 0, k = 0; q < n; q++) {
    while (z[k + 1] < q) k++;
    const r = v[k], d = q - r;
    f[o + q * st] = t[r] + d * d;
  }
}

function toSDF(img: Uint8ClampedArray, n: number, spread: number, out: Uint8Array, ox: number, oy: number, layer: number, size: number, tmp: { a: Float64Array; b: Float64Array; v: Uint16Array; z: Float64Array; t: Float64Array }) {
  const { a, b, v, z, t } = tmp, nn = n * n;
  for (let i = 0; i < nn; i++) {
    const c = img[i * 4 + 3] / 255;
    if (c === 0) { a[i] = INF; b[i] = 0; }
    else if (c === 1) { a[i] = 0; b[i] = INF; }
    else { const d = 0.5 - c; a[i] = d > 0 ? d * d : 0; b[i] = d < 0 ? d * d : 0; }
  }
  for (const g of [a, b]) {
    for (let x = 0; x < n; x++) edt1d(g, x, n, n, v, z, t);
    for (let y = 0; y < n; y++) edt1d(g, y * n, 1, n, v, z, t);
  }
  const base = layer * size * size;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const i = y * n + x, d = Math.sqrt(a[i]) - Math.sqrt(b[i]);
    out[base + (oy + y) * size + ox + x] = Math.max(0, Math.min(255, 255 * (0.5 - d / (2 * spread))));
  }
}

const EMOJI_FONT = '"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';

export async function buildAtlas(chars: string[], font: FontSpec): Promise<Atlas> {
  await font.load();
  const text = [...new Set(chars.filter((c) => c.trim() && !isEmoji(c)))].slice(0, 900);
  const emo = [...new Set(chars.filter(isEmoji))].slice(0, 220);
  const family = `${font.css},'Noto Sans Devanagari Variable','Segoe UI','Nirmala UI',system-ui,sans-serif`;
  if (text.some((c) => /[\u0900-\u097f]/.test(c))) await import('@fontsource-variable/noto-sans-devanagari/index.css');
  const probe = text.join('') || 'A';
  await Promise.all(font.weights.map((w) => document.fonts.load(`${w} 64px ${family}`, probe).catch(() => [])));

  const cell = text.length <= 200 ? 128 : 64;
  const cols = Math.ceil(Math.sqrt(Math.max(1, text.length)));
  let size = 256;
  while (size < cols * cell) size *= 2;
  const perRow = Math.floor(size / cell);
  const pad = Math.round(cell * 0.14), inner = cell - pad * 2;

  const c = document.createElement('canvas');
  c.width = c.height = cell;
  const x = c.getContext('2d', { willReadFrequently: true })!;
  const setFont = (w: number, px: number) => { x.font = `${w} ${px}px ${family}`; };

  // The line box is the ink height of the letters actually used, so rows pack tightly.
  setFont(font.weights[1], 100);
  let up = 0, down = 0;
  const solid = text.filter((t) => /[\p{L}\p{N}]/u.test(t));
  for (const t of solid.length ? solid : text) {
    const m = x.measureText(t);
    up = Math.max(up, m.actualBoundingBoxAscent); down = Math.max(down, m.actualBoundingBoxDescent);
  }
  if (up + down < 5) { up = 72; down = 2; }
  const fpx = (100 * inner) / (up + down), baseY = pad + (up / (up + down)) * inner;

  const sdf = new Uint8Array(size * size * 3);
  const tmp = { a: new Float64Array(cell * cell), b: new Float64Array(cell * cell), v: new Uint16Array(cell), z: new Float64Array(cell + 1), t: new Float64Array(cell) };
  const glyphs = new Map<string, Glyph>();
  const last = Math.min(text.length, perRow * perRow);
  let stamp = performance.now();
  for (let i = 0; i < last; i++) {
    const ch = text[i], gx = (i % perRow) * cell, gy = ((i / perRow) | 0) * cell;
    setFont(font.weights[1], fpx);
    const ref = Math.max(inner * 0.12, x.measureText(ch).width);
    const wpx = Math.min(ref, inner);
    for (let l = 0; l < 3; l++) {
      setFont(font.weights[l], fpx);
      const own = Math.max(1, x.measureText(ch).width);
      x.setTransform(1, 0, 0, 1, 0, 0);
      x.clearRect(0, 0, cell, cell);
      x.setTransform(wpx / own, 0, 0, 1, pad, baseY);
      x.fillText(ch, 0, 0);
      toSDF(x.getImageData(0, 0, cell, cell).data, cell, pad, sdf, gx, gy, l, size, tmp);
    }
    glyphs.set(ch, { kind: 0, adv: ref / inner, u: (gx + pad) / size, v: (gy + pad) / size, du: wpx / size, dv: inner / size, color: [1, 1, 1] });
    if (performance.now() - stamp > 30) { await breathe(); stamp = performance.now(); }
  }

  const ec = emo.length <= 64 ? 128 : 96, en = Math.ceil(Math.sqrt(Math.max(1, emo.length)));
  let es = 128;
  while (es < en * ec) es *= 2;
  const e = document.createElement('canvas');
  e.width = e.height = es;
  const ex = e.getContext('2d', { willReadFrequently: true })!;
  const eper = Math.floor(es / ec), epad = 6, ein = ec - epad * 2;
  emo.forEach((ch, i) => {
    const gx = (i % eper) * ec, gy = ((i / eper) | 0) * ec;
    ex.font = `100px ${EMOJI_FONT}`;
    const m = ex.measureText(ch);
    const w = Math.max(1, m.actualBoundingBoxLeft + m.actualBoundingBoxRight), h = Math.max(1, m.actualBoundingBoxAscent + m.actualBoundingBoxDescent);
    const k = ein / Math.max(w, h);
    ex.save();
    ex.beginPath(); ex.rect(gx, gy, ec, ec); ex.clip();
    ex.translate(gx + ec / 2, gy + ec / 2); ex.scale(k, k);
    ex.fillStyle = '#fff';
    ex.fillText(ch, (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2, (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
    ex.restore();
    const d = ex.getImageData(gx, gy, ec, ec).data;
    let r = 0, g = 0, b = 0, a = 0;
    for (let j = 0; j < d.length; j += 16) { const q = d[j + 3]; r += d[j] * q; g += d[j + 1] * q; b += d[j + 2] * q; a += q; }
    a = Math.max(1, a) * 255;
    glyphs.set(ch, { kind: 1, adv: 1, u: (gx + epad) / es, v: (gy + epad) / es, du: ein / es, dv: ein / es, color: [r / a, g / a, b / a] });
  });
  return { glyphs, sdf, sdfSize: size, pad: pad / inner, padUV: pad / size, emoji: e, emojiPadUV: epad / es };
}
