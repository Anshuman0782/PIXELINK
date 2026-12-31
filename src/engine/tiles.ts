import { breathe } from './breathe';
import type { FontSpec } from './atlas';
import { isRTL, language, wordsOf, type Script } from '../translate/languages';

/** Whole words as tiles. Arabic joins its letters and Indic scripts stack them, so words are never cut into characters. */
export interface Tile { text: string; lang: number; adv: number; u: number; v: number; du: number; dv: number; wide: number }
export interface Tongue { code: string; family: string; up: number; down: number; rtl: boolean; line: string; tiles: number[]; /** How much of its boxes this script fills with ink, against bold Latin. */ ink: number }
export interface TileAtlas { tiles: Tile[]; tongues: Tongue[]; weights: [number, number, number]; sdf: Uint8Array; sdfSize: number; pad: number; padUV: number; inner: number }

export const PAD = 0.16; // around each word, as a share of its line height
const FAMILY: Record<Exclude<Script, 'latin' | 'greek' | 'cyrillic'>, [string, () => Promise<unknown>]> = {
  devanagari: ['Noto Sans Devanagari Variable', () => import('@fontsource-variable/noto-sans-devanagari/index.css')],
  bengali: ['Noto Sans Bengali Variable', () => import('@fontsource-variable/noto-sans-bengali/index.css')],
  arabic: ['Noto Sans Arabic Variable', () => import('@fontsource-variable/noto-sans-arabic/index.css')],
  hebrew: ['Noto Sans Hebrew Variable', () => import('@fontsource-variable/noto-sans-hebrew/index.css')],
  jp: ['Noto Sans JP Variable', () => import('@fontsource-variable/noto-sans-jp/index.css')],
  sc: ['Noto Sans SC Variable', () => import('@fontsource-variable/noto-sans-sc/index.css')],
  tc: ['Noto Sans TC Variable', () => import('@fontsource-variable/noto-sans-tc/index.css')],
  kr: ['Noto Sans KR Variable', () => import('@fontsource-variable/noto-sans-kr/index.css')],
  tamil: ['Noto Sans Tamil Variable', () => import('@fontsource-variable/noto-sans-tamil/index.css')],
  telugu: ['Noto Sans Telugu Variable', () => import('@fontsource-variable/noto-sans-telugu/index.css')],
  gujarati: ['Noto Sans Gujarati Variable', () => import('@fontsource-variable/noto-sans-gujarati/index.css')],
  kannada: ['Noto Sans Kannada Variable', () => import('@fontsource-variable/noto-sans-kannada/index.css')],
  malayalam: ['Noto Sans Malayalam Variable', () => import('@fontsource-variable/noto-sans-malayalam/index.css')],
  thai: ['Noto Sans Thai Variable', () => import('@fontsource-variable/noto-sans-thai/index.css')],
};
const REST_OF_WORLD = "'Noto Sans Variable','Segoe UI','Nirmala UI',system-ui,sans-serif";

/** The typeface that can write this language, loaded and ready. */
export async function familyFor(code: string, font: FontSpec, text: string, weights: readonly number[]): Promise<string> {
  const s = language(code).script;
  let family: string;
  if (s === 'latin' || s === 'greek' || s === 'cyrillic') {
    await Promise.all([font.load(), import('@fontsource-variable/noto-sans/wght.css')]);
    family = `${font.css},${REST_OF_WORLD}`;
  } else { const [name, load] = FAMILY[s]; await load(); family = `'${name}',${REST_OF_WORLD}`; }
  await Promise.all(weights.map((w) => document.fonts.load(`${w} 64px ${family}`, text).catch(() => [])));
  return family;
}

// ---------- distance fields, off the main thread ----------
let crew: Worker[] = [], serial = 0;
const jobs = new Map<number, (b: Uint8Array) => void>();
function field(bits: Uint8ClampedArray, w: number, h: number, spread: number): Promise<Uint8Array> {
  if (!crew.length) crew = Array.from({ length: Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 2) - 2)) }, () => {
    const k = new Worker(new URL('./sdf.worker.ts', import.meta.url), { type: 'module' });
    k.onmessage = ({ data }) => { jobs.get(data.id)?.(data.out); jobs.delete(data.id); };
    return k;
  });
  return new Promise((ok) => { const id = ++serial; jobs.set(id, ok); crew[id % crew.length].postMessage({ id, bits, w, h, spread }, [bits.buffer]); });
}

const pen = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
/** Draws one word in one weight and returns its distance field. All weights share the width of the middle one. */
export function drawTile(t: Tile, g: Tongue, weight: number, inner: number): { w: number; h: number; field: Promise<Uint8Array> } {
  const pad = Math.round(inner * PAD), wide = Math.max(1, Math.round(t.adv * inner)), w = wide + pad * 2, h = inner + pad * 2;
  if (pen.canvas.width < w || pen.canvas.height < h) { pen.canvas.width = Math.max(pen.canvas.width, w); pen.canvas.height = Math.max(pen.canvas.height, h); }
  pen.setTransform(1, 0, 0, 1, 0, 0); pen.clearRect(0, 0, w, h);
  pen.font = `${weight} ${(100 * inner) / (g.up + g.down)}px ${g.family}`; pen.direction = g.rtl ? 'rtl' : 'ltr'; pen.textAlign = 'left';
  const own = Math.max(1, pen.measureText(t.text).width);
  pen.setTransform(wide / own, 0, 0, 1, pad, pad + (g.up / (g.up + g.down)) * inner);
  pen.fillText(t.text, 0, 0);
  return { w, h, field: field(pen.getImageData(0, 0, w, h).data, w, h, pad) };
}

export async function buildTiles(lines: { code: string; text: string }[], font: FontSpec, caps: boolean): Promise<TileAtlas> {
  const each = Math.max(8, Math.floor(560 / Math.max(1, lines.length)));
  const tongues: Tongue[] = [], tiles: Tile[] = [];
  const families = await Promise.all(lines.map((l) => familyFor(l.code, font, caps ? l.text.toLocaleUpperCase(language(l.code).voice) : l.text, font.weights)));
  lines.forEach((l, i) => {
    const words = wordsOf(caps ? l.text.toLocaleUpperCase(language(l.code).voice) : l.text, l.code).slice(0, 400), seen = new Map<string, number>(), family = families[i], own: number[] = [];
    pen.setTransform(1, 0, 0, 1, 0, 0); pen.font = `${font.weights[1]} 100px ${family}`; pen.textAlign = 'left';
    let up = 0, down = 0;
    for (const w of words) {
      let k = seen.get(w);
      if (k === undefined) {
        if (seen.size >= each) continue;
        const m = pen.measureText(w);
        up = Math.max(up, m.actualBoundingBoxAscent); down = Math.max(down, m.actualBoundingBoxDescent);
        k = tiles.length; seen.set(w, k);
        tiles.push({ text: w, lang: tongues.length, adv: 1, u: 0, v: 0, du: 0, dv: 0, wide: Math.max(m.width, m.actualBoundingBoxRight + m.actualBoundingBoxLeft) });
      }
      own.push(k);
    }
    if (!own.length) return;
    if (up + down < 5) { up = 72; down = 2; }
    seen.forEach((k) => { tiles[k].adv = Math.max(0.3, tiles[k].wide / (up + down)); });
    tongues.push({ code: l.code, family, up, down, rtl: isRTL(language(l.code).script), line: l.text, tiles: own, ink: 1 });
  });
  if (!tiles.length) throw new Error('Nothing to write with.');

  // The largest tile height at which every word fits in one texture.
  const size = 2048;
  const order = tiles.map((_, i) => i).sort((a, b) => tiles[b].adv - tiles[a].adv);
  let inner = 100, spots: [number, number][] = [];
  for (; inner > 14; inner -= inner > 48 ? 6 : 3) {
    const pad = Math.round(inner * PAD), h = inner + pad * 2, rows: number[] = [];
    let ok = true;
    spots = [];
    for (const i of order) {
      const w = Math.max(1, Math.round(tiles[i].adv * inner)) + pad * 2;
      let r = rows.findIndex((x) => x + w <= size);
      if (r < 0) { if (w > size || (rows.length + 1) * h > size) { ok = false; break; } r = rows.push(0) - 1; }
      spots[i] = [rows[r], r * h]; rows[r] += w;
    }
    if (ok) break;
  }
  const pad = Math.round(inner * PAD), sdf = new Uint8Array(size * size * 3), work: Promise<void>[] = [];
  let stamp = performance.now();
  const ink = tongues.map(() => [0, 0]);
  for (let i = 0; i < tiles.length; i++) {
    const t = tiles[i], [x, y] = spots[i];
    for (let l = 0; l < 3; l++) {
      const d = drawTile(t, tongues[t.lang], font.weights[l], inner);
      work.push(d.field.then((f) => { if (l === 1) { let on = 0; for (let k = 0; k < f.length; k++) if (f[k] > 127) on++; ink[t.lang][0] += on; ink[t.lang][1] += (d.w - pad * 2) * inner; } for (let r = 0; r < d.h; r++) sdf.set(f.subarray(r * d.w, (r + 1) * d.w), l * size * size + (y + r) * size + x); }));
    }
    Object.assign(t, { u: (x + pad) / size, v: (y + pad) / size, du: Math.round(t.adv * inner) / size, dv: inner / size });
    if (performance.now() - stamp > 24) { await breathe(); stamp = performance.now(); }
  }
  await Promise.all(work);
  tongues.forEach((g, i) => { g.ink = Math.min(1, Math.max(0.3, ink[i][0] / Math.max(1, ink[i][1]) / 0.42)); });
  return { tiles, tongues, weights: font.weights, sdf, sdfSize: size, pad: pad / inner, padUV: pad / size, inner };
}
