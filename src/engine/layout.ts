import type { Analysis } from './analyze';
import { graphemes, isEmoji, type Atlas, type Glyph } from './atlas';

export interface LayoutOptions { text: string; secret: string; count: number; faceDetail: number; tracking: number; leading: number; wordGap: number }

/** Struct-of-arrays, one entry per character, ready to upload. */
export interface Layout {
  n: number;
  home: Float32Array;   // x, y, depth, kind (0 text, 1 emoji, 2 secret text, 3 secret emoji)
  size: Float32Array;   // half width, half height, normal x, normal y
  uv: Float32Array;     // atlas rect of the advance box
  rand: Float32Array;
  info: Float32Array;   // reading order, ribbon position, detail, mask
  /** Lines of text needed when the whole piece is wrapped into ribbons, and their letter height. */
  ribbonLines: number; ribbonH: number;
  secretW: number; secretH: number;
  pupil: [number, number, number];
  /** Which tile each entry shows, and how many languages there are. Only set when whole words are used. */
  word?: Float32Array; langs?: number;
}

export const RIBBON_R = 1.5;

function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

type Token = { g: Glyph | null; adv: number };

export function layout(a: Analysis, atlas: Atlas, o: LayoutOptions): Layout {
  const { mw, mh, detail, depth, mask, rgb } = a;
  const H = 2, W = 2 * a.aspect;
  const tokens: Token[] = [];
  let gap = false;
  for (const ch of graphemes(o.text)) {
    if (!ch.trim()) { if (tokens.length) gap = true; continue; }
    const g = atlas.glyphs.get(ch);
    if (!g) continue;
    if (gap && o.wordGap > 0) tokens.push({ g: null, adv: o.wordGap });
    gap = false;
    tokens.push({ g, adv: g.adv });
  }
  if (!tokens.length) throw new Error('Nothing to write with.');
  if (o.wordGap > 0) tokens.push({ g: null, adv: o.wordGap });
  const emojis = tokens.filter((t) => t.g?.kind === 1).map((t) => t.g!);
  const matchColour = emojis.length > 1 && tokens.every((t) => !t.g || t.g.kind === 1);
  if (matchColour) for (let i = tokens.length - 1; i >= 0; i--) if (!tokens[i].g) tokens.splice(i, 1);
  const distinct = [...new Set(emojis)];

  const at = (m: Float32Array, x: number, y: number) => {
    const i = Math.min(mw - 1, Math.max(0, ((x / W + 0.5) * mw) | 0)), j = Math.min(mh - 1, Math.max(0, ((0.5 - y / H) * mh) | 0));
    return m[j * mw + i];
  };
  const smooth = (m: Float32Array, x: number, y: number) => {
    const fx = Math.min(mw - 1.001, Math.max(0, (x / W + 0.5) * mw - 0.5)), fy = Math.min(mh - 1.001, Math.max(0, (0.5 - y / H) * mh - 0.5));
    const i = fx | 0, j = fy | 0, u = fx - i, v = fy - j, k = j * mw + i;
    return (m[k] * (1 - u) + m[k + 1] * u) * (1 - v) + (m[k + mw] * (1 - u) + m[k + mw + 1] * u) * v;
  };

  // Three letter sizes. More face detail lowers the thresholds for the small ones.
  const t1 = 0.42 - 0.24 * o.faceDetail, t2 = 0.98 - 0.42 * o.faceDetail;
  const level = (d: number) => (o.faceDetail <= 0.01 ? 0 : d > t2 ? 2 : d > t1 ? 1 : 0);
  let cost = 0;
  for (let i = 0; i < detail.length; i++) cost += 4 ** level(detail[i]);
  cost /= detail.length;
  const avg = tokens.reduce((s, t) => s + t.adv + (t.g ? o.tracking : 0), 0) / tokens.filter((t) => t.g).length;
  const rowGuess = Math.sqrt((W * H * cost) / (o.count * avg * (1 + o.leading)));
  const rows = Math.max(6, Math.round(H / rowGuess)), row = H / rows;
  const cols = Math.max(4, Math.round(W / row)), col = W / cols;

  const cap = Math.ceil(o.count * 1.9) + 4000;
  const home = new Float32Array(cap * 4), size = new Float32Array(cap * 4), uv = new Float32Array(cap * 4), info = new Float32Array(cap * 4);
  let n = 0, cur = 0, arc = 0;
  const rnd = rng(7);
  const ex = (2 * W) / mw, ey = (2 * H) / mh;

  const put = (g: Glyph, x: number, y: number, w: number, h: number, kind: number) => {
    if (n >= cap) return;
    const k = n * 4, z = smooth(depth, x, y);
    home[k] = x; home[k + 1] = y; home[k + 2] = z; home[k + 3] = kind;
    size[k] = w / 2; size[k + 1] = h / 2;
    size[k + 2] = (smooth(depth, x + ex, y) - smooth(depth, x - ex, y)) / (2 * ex);
    size[k + 3] = (smooth(depth, x, y + ey) - smooth(depth, x, y - ey)) / (2 * ey);
    uv[k] = g.u; uv[k + 1] = g.v; uv[k + 2] = g.du; uv[k + 3] = g.dv;
    info[k + 1] = arc; info[k + 2] = at(detail, x, y); info[k + 3] = smooth(mask, x, y);
    arc += g.adv + 0.08;
    n++;
  };
  const recent: Glyph[] = [];
  const closest = (x: number, y: number) => {
    const i = Math.min(mw - 1, Math.max(0, ((x / W + 0.5) * mw) | 0)), j = Math.min(mh - 1, Math.max(0, ((0.5 - y / H) * mh) | 0)), p = (j * mw + i) * 4;
    const r = rgb[p] / 255, g = rgb[p + 1] / 255, b = rgb[p + 2] / 255;
    let best = distinct[0], bd = 1e9;
    for (const e of distinct) {
      const [er, eg, eb] = e.color;
      const d = (er - r) ** 2 * 0.9 + (eg - g) ** 2 * 1.4 + (eb - b) ** 2 * 0.7 + rnd() * 0.05 + (recent.includes(e) ? 0.05 : 0);
      if (d < bd) { bd = d; best = e; }
    }
    recent.push(best); if (recent.length > 2) recent.shift();
    return best;
  };

  const lv = new Uint8Array(cols);
  for (let r = 0; r < rows; r++) {
    const top = H / 2 - r * row;
    for (let c = 0; c < cols; c++) {
      let m = 0;
      for (let q = 0; q < 9; q++) m = Math.max(m, at(detail, -W / 2 + (c + 0.17 + 0.33 * (q % 3)) * col, top - (0.17 + 0.33 * ((q / 3) | 0)) * row));
      lv[c] = level(m);
    }
    // Very short runs would chop words up, so they join the finer neighbour.
    for (let c = 0; c < cols;) {
      let e = c + 1;
      while (e < cols && lv[e] === lv[c]) e++;
      if (e - c < 3 && (c > 0 || e < cols)) {
        const v = Math.max(c > 0 ? lv[c - 1] : 0, e < cols ? lv[e] : 0);
        for (let i = c; i < e; i++) lv[i] = v;
      }
      c = e;
    }
    for (let c = 0; c < cols;) {
      let e = c + 1;
      while (e < cols && lv[e] === lv[c]) e++;
      const x0 = -W / 2 + c * col, len = (e - c) * col, sub = 2 ** lv[c], line = row / sub, h = line / (1 + o.leading);
      for (let s = 0; s < sub; s++) {
        // Fill the run with whole characters, then stretch slightly so both edges are flush.
        const y = top - (s + 0.5) * line, from = cur;
        let used = 0, cnt = 0;
        for (;;) {
          const t = tokens[cur % tokens.length], w = (t.adv + (t.g ? o.tracking : 0)) * h;
          if (used + w * 0.5 > len && cnt > 0) break;
          used += w; cur++; cnt++;
          if (cnt > 4000) break;
        }
        const k = len / used;
        let x = x0;
        for (let i = from; i < cur; i++) {
          const t = tokens[i % tokens.length], w = (t.adv + (t.g ? o.tracking : 0)) * h * k;
          if (t.g) {
            const cx = x + w / 2, g = matchColour ? closest(cx, y) : t.g;
            put(g, cx, y, Math.max(h * 0.05, w - o.tracking * h * k), h, g.kind);
          } else arc += t.adv;
          x += w;
        }
        cur %= tokens.length;
      }
      c = e;
    }
  }

  // The hidden line, written at microscopic size inside the pupil.
  const main = n, arcTotal = arc;
  const px = (a.pupil[0] - 0.5) * W, py = (0.5 - a.pupil[1]) * H;
  const pupil: [number, number, number] = [px, py, smooth(depth, px, py)];
  const words = o.secret.trim().split(/\s+/).filter(Boolean);
  const wide = (s: string) => graphemes(s).reduce((q, ch) => q + (atlas.glyphs.get(ch)?.adv ?? 0.45) + 0.07, 0);
  const lines: string[] = [];
  const maxLine = Math.max(5, Math.sqrt(wide(words.join(' ')) * 3.2), ...words.map(wide));
  for (const w of words) {
    const l = lines[lines.length - 1];
    if (l !== undefined && wide(l + ' ' + w) <= maxLine) lines[lines.length - 1] = l + ' ' + w; else lines.push(w);
  }
  const em = lines.length ? 0.05 / Math.max(...lines.map(wide)) : 0;
  const secretW = 0.05, secretH = lines.length * em * 1.5;
  lines.forEach((l, i) => {
    let x = px - (wide(l) * em) / 2;
    const y = py + ((lines.length - 1) / 2 - i) * em * 1.5;
    for (const ch of graphemes(l)) {
      const g = atlas.glyphs.get(ch), w = (g?.adv ?? 0.45) * em;
      if (g) { put(g, x + w / 2, y, w, em, isEmoji(ch) ? 3 : 2); home[(n - 1) * 4 + 2] = pupil[2]; }
      x += w + 0.07 * em;
    }
  });

  const rand = new Float32Array(n * 4);
  for (let i = 0; i < rand.length; i++) rand[i] = rnd();
  for (let i = 0; i < n; i++) { info[i * 4] = Math.min(1, i / Math.max(1, main - 1)); info[i * 4 + 1] = Math.min(1, info[i * 4 + 1] / arcTotal); }

  // Draw far letters first so near ones sit on top; the hidden line goes last.
  const order = new Uint32Array(n);
  for (let i = 0; i < n; i++) order[i] = i;
  order.subarray(0, main).sort((p, q) => home[p * 4 + 2] - home[q * 4 + 2]);
  const pick = (src: Float32Array) => {
    const out = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) { const s = order[i] * 4; out[i * 4] = src[s]; out[i * 4 + 1] = src[s + 1]; out[i * 4 + 2] = src[s + 2]; out[i * 4 + 3] = src[s + 3]; }
    return out;
  };
  const ring = 2 * Math.PI * RIBBON_R, ribbonH = 0.05;
  const ribbonLines = Math.max(1, Math.ceil((arcTotal * ribbonH) / ring));
  return { n, home: pick(home), size: pick(size), uv: pick(uv), rand, info: pick(info), ribbonLines, ribbonH, secretW, secretH, pupil };
}
