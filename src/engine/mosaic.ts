import type { Analysis } from './analyze';
import type { Layout } from './layout';
import type { Regions } from './regions';
import type { TileAtlas } from './tiles';

/** A place worth visiting with the camera: one word, and the area its language fills. */
export interface Stop { lang: number; x: number; y: number; depth: number; w: number; h: number; cx: number; cy: number }
export interface MosaicOptions { count: number; faceDetail: number; leading: number; wordGap: number; weave: boolean }
export interface Mosaic extends Layout { stops: Stop[]; eye: Stop; order: Uint32Array }

function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

/**
 * Sets the portrait in whole words. Rows start tall and are split in half wherever the photo has more to say,
 * so quiet areas get large words and the eyes and mouth get tiny ones. A word is never cut.
 */
export function mosaic(a: Analysis, atlas: TileAtlas, areas: Regions, o: MosaicOptions): Mosaic {
  const { mw, mh, detail, depth, mask } = a, { tiles, tongues } = atlas, H = 2, W = 2 * a.aspect, n = tongues.length;
  const cellAt = (x: number, y: number, w: number, h: number) => Math.min(h - 1, Math.max(0, ((0.5 - y / H) * h) | 0)) * w + Math.min(w - 1, Math.max(0, ((x / W + 0.5) * w) | 0));
  const smooth = (m: Float32Array, x: number, y: number) => {
    const fx = Math.min(mw - 1.001, Math.max(0, (x / W + 0.5) * mw - 0.5)), fy = Math.min(mh - 1.001, Math.max(0, (0.5 - y / H) * mh - 0.5));
    const i = fx | 0, j = fy | 0, u = fx - i, v = fy - j, k = j * mw + i;
    return (m[k] * (1 - u) + m[k + 1] * u) * (1 - v) + (m[k + mw] * (1 - u) + m[k + mw + 1] * u) * v;
  };
  const DEEP = 3, fd = o.faceDetail, t1 = 0.3 - 0.24 * fd, t2 = 0.56 - 0.34 * fd, t3 = 1.12 - 0.5 * fd;
  const level = (d: number) => (fd <= 0.01 ? 1 : d > t3 ? 3 : d > t2 ? 2 : d > t1 ? 1 : 0);
  const X: number[] = [], Y: number[] = [], Wd: number[] = [], Ht: number[] = [], T: number[] = [];
  const cur = new Uint32Array(n), began = new Map<number, number>();

  /** Sets one line of a language between two edges, choosing words that fill it with next to no stretching. */
  const run = (x0: number, x1: number, y: number, line: number, lang: number) => {
    const len = x1 - x0, g = tongues[lang], bag = g.tiles, em = line / (1 + o.leading), space = o.wordGap * em, pick: number[] = [];
    let used = 0;
    // Lines that start alike would line up into columns, so each one starts somewhere new.
    const spot = lang * 512 + Math.round((x0 / W + 0.5) * 60);
    if (bag.length > 2) {
      const above = [-1, 0, 1].map((d) => began.get(spot + d));
      for (let i = 0; i < bag.length && above.includes(bag[cur[lang] % bag.length]); i++) cur[lang]++;
    }
    began.set(spot, bag[cur[lang] % bag.length]);
    const width = (t: number) => tiles[t].adv * em + space;
    for (let guard = 0; guard < 400; guard++) {
      const t = bag[cur[lang] % bag.length], w = width(t);
      if (used + w > len * 1.1 && pick.length) break;
      pick.push(t); used += w; cur[lang]++;
      if (used >= len * 0.93) break;
    }
    if (used < len * 0.93) { // close the line with whichever word fits the space best
      let best = -1, bd = Math.abs(len - used);
      for (const t of bag) { if (t === pick[pick.length - 1] && bag.length > 1) continue; const d = Math.abs(len - used - width(t)); if (d < bd && used + width(t) < len * 1.18) { bd = d; best = t; } }
      if (best >= 0) { pick.push(best); used += width(best); }
    }
    const k = len / used, sx = Math.min(1.24, Math.max(k, 0.8)), shrink = k < 0.8 ? k / 0.8 : 1, slack = (len - used * sx * shrink) / pick.length;
    let x = x0;
    if (g.rtl) pick.reverse();
    for (const t of pick) {
      const w = tiles[t].adv * em * sx * shrink, step = width(t) * sx * shrink + slack;
      X.push(x + step / 2); Y.push(y); Wd.push(w); Ht.push(em * shrink); T.push(t);
      x += step;
    }
  };
  let woven = 0;
  const strip = (x0: number, x1: number, top: number, h: number, lv: number) => {
    const cols = Math.max(1, Math.round((x1 - x0) / h)), c = (x1 - x0) / cols, want = new Uint8Array(cols), who = new Uint8Array(cols);
    for (let i = 0; i < cols; i++) {
      let m = 0;
      for (let q = 0; q < 9; q++) m = Math.max(m, detail[cellAt(x0 + (i + 0.17 + 0.33 * (q % 3)) * c, top - (0.17 + 0.33 * ((q / 3) | 0)) * h, mw, mh)]);
      want[i] = level(m); who[i] = areas.of[cellAt(x0 + (i + 0.5) * c, top - h / 2, areas.w, areas.h)];
    }
    if (o.weave) for (let i = 0; i < cols; i++) who[i] = 0;
    if (lv === DEEP) for (let i = 0; i < cols;) { // nothing finer to fall back on: short pieces join a neighbour
      let e = i + 1; while (e < cols && who[e] === who[i]) e++;
      if (e - i < 3 && (i > 0 || e < cols)) who.fill(i > 0 ? who[i - 1] : who[e], i, e);
      i = e;
    }
    for (let i = 0; i < cols;) {
      const rough = lv < DEEP && want[i] > lv;
      let e = i + 1;
      while (e < cols && (lv < DEEP && want[e] > lv) === rough && (rough || who[e] === who[i])) e++;
      if (!rough && (e - i >= 4 || lv === DEEP)) {
        run(x0 + i * c, x0 + e * c, top - h / 2, h, o.weave ? woven++ % n : who[i]);
        i = e; continue;
      }
      // Too detailed, or too short to hold a word: extend over the next short piece and split the row.
      while (e < cols) {
        let f = e + 1; const r = want[e] > lv;
        while (f < cols && (want[f] > lv) === r && (r || who[f] === who[e])) f++;
        if (!r && f - e >= 4) break;
        e = f;
      }
      strip(x0 + i * c, x0 + e * c, top, h / 2, lv + 1); strip(x0 + i * c, x0 + e * c, top - h / 2, h / 2, lv + 1);
      i = e;
    }
  };

  // Find the row height that lands on the number of words asked for.
  let rows = 24;
  for (let pass = 0; pass < 5; pass++) {
    X.length = Y.length = Wd.length = Ht.length = T.length = 0; cur.fill(0); began.clear(); woven = 0;
    for (let r = 0; r < rows; r++) strip(-W / 2, W / 2, H / 2 - (r * H) / rows, H / rows, 0);
    const next = Math.min(150, Math.max(5, Math.round(rows * Math.sqrt(o.count / X.length))));
    if (pass === 4 || Math.abs(next - rows) < 1) break;
    rows = next;
  }

  const m = X.length, rnd = rng(7), order = new Uint32Array(m), z = new Float32Array(m);
  for (let i = 0; i < m; i++) { order[i] = i; z[i] = smooth(depth, X[i], Y[i]); }
  order.sort((p, q) => z[p] - z[q]);
  const home = new Float32Array(m * 4), size = new Float32Array(m * 4), uv = new Float32Array(m * 4), rand = new Float32Array(m * 4), info = new Float32Array(m * 4), word = new Float32Array(m);
  const ex = (2 * W) / mw, ey = (2 * H) / mh;
  for (let k = 0; k < m; k++) {
    const i = order[k], x = X[i], y = Y[i], t = tiles[T[i]];
    home.set([x, y, z[i], 4 * t.lang], k * 4);
    size.set([Wd[i] / 2, Ht[i] / 2, (smooth(depth, x + ex, y) - smooth(depth, x - ex, y)) / (2 * ex), (smooth(depth, x, y + ey) - smooth(depth, x, y - ey)) / (2 * ey)], k * 4);
    uv.set([t.u, t.v, t.du, t.dv], k * 4);
    rand.set([rnd(), rnd(), rnd(), rnd()], k * 4);
    info.set([i / m, i / m, detail[cellAt(x, y, mw, mh)], smooth(mask, x, y)], k * 4);
    word[k] = T[i];
  }

  const px = (a.pupil[0] - 0.5) * W, py = (0.5 - a.pupil[1]) * H;
  const mid = (l: number): [number, number] => (o.weave ? [0, 0] : areas.centre[l]);
  const visit = (score: (k: number) => number): Stop => {
    let b = 0, bs = -1e9;
    for (let k = 0; k < m; k++) { const s = score(k); if (s > bs) { bs = s; b = k; } }
    const q = b * 4, l = tiles[word[b]].lang;
    return { lang: l, x: home[q], y: home[q + 1], depth: home[q + 2], w: size[q] * 2, h: size[q + 1] * 2, cx: mid(l)[0], cy: mid(l)[1] };
  };
  const stops = tongues.map((_, l) => visit((k) => {
    const t = tiles[word[k]], q = k * 4;
    if (t.lang !== l) return -1e9;
    const d = Math.hypot(home[q] - mid(l)[0], home[q + 1] - mid(l)[1]), edge = Math.min(W / 2 - Math.abs(home[q]) - size[q], H / 2 - Math.abs(home[q + 1])) < 0.1 ? 0.25 : 1;
    return Math.sqrt(size[q + 1]) * (0.35 + info[q + 3]) * (t.adv > 1.6 && t.adv < 7 ? 1 : 0.45) * Math.exp(-d * d * 1.6) * edge * (o.weave ? rand[q] : 1);
  }));
  const eye = visit((k) => -Math.hypot(home[k * 4] - px, home[k * 4 + 1] - py) - Math.abs(tiles[word[k]].adv - 3) * 0.004);
  return { n: m, home, size, uv, rand, info, word, langs: n, ribbonLines: 1, ribbonH: 0.05, secretW: 0.05, secretH: 0.02, pupil: [px, py, smooth(depth, px, py)], stops, eye, order };
}
