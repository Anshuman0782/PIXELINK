import { resample, type Analysis } from './analyze';

/** One connected area of the picture per language. Areas follow the light, the outline and the depth of the photo. */
export interface Regions { w: number; h: number; of: Uint8Array; centre: [number, number][] }

export function regions(a: Analysis, n: number): Regions {
  const w = 84, h = Math.max(24, Math.round(w / a.aspect)), N = w * h;
  const of = new Uint8Array(N), get = (m: Float32Array) => resample(m, a.mw, a.mh, w, h);
  const soft = get(a.soft), mask = get(a.mask), depth = get(a.depth), detail = get(a.detail);
  const F = 5, f = new Float32Array(N * F), wt = new Float32Array(N);
  let total = 0;
  // The face counts for more than its size, so it is shared by several languages rather than given to one.
  const p = a.face?.points, box = [1, 1, 0, 0];
  if (p) for (let i = 0; i < p.length; i += 3) { box[0] = Math.min(box[0], p[i]); box[1] = Math.min(box[1], p[i + 1]); box[2] = Math.max(box[2], p[i]); box[3] = Math.max(box[3], p[i + 1]); }
  const mx = p ? (box[0] + box[2]) / 2 : a.focus[0], my = p ? (box[1] + box[3]) / 2 : a.focus[1] + 0.08, rx = p ? (box[2] - box[0]) / 2 : 0.17, ry = p ? (box[3] - box[1]) / 2 : 0.2;
  let share = 0; const faceAt = (i: number) => { const u = (((i % w) + 0.5) / w - mx) / rx, v = ((((i / w) | 0) + 0.5) / h - my) / ry; return Math.max(0, 1 - (u * u + v * v) ** 2 * 0.8); };
  for (let i = 0; i < N; i++) share += faceAt(i) / N;
  const extra = Math.min(7, 0.42 / Math.max(0.02, share));
  for (let i = 0; i < N; i++) {
    f[i * F] = (((i % w) + 0.5) / w - 0.5) * 2 * a.aspect; f[i * F + 1] = 1 - (((i / w) | 0) + 0.5) / h * 2;
    f[i * F + 2] = soft[i] * 0.55; f[i * F + 3] = mask[i] * 0.55; f[i * F + 4] = depth[i] * 0.4;
    if (n > 3 && faceAt(i) > 0) { f[i * F] = f[i * F] * 1.5 - (mx - 0.5) * a.aspect; f[i * F + 1] = f[i * F + 1] * 1.5 - (1 - my * 2) * 0.5; } // more room to divide within the face
    total += wt[i] = 0.3 + 0.7 * mask[i] + 0.7 * detail[i] + (n > 3 ? extra * faceAt(i) : 0);
  }
  const near = (i: number, c: Float32Array, k: number) => { let d = 0; for (let j = 0; j < F; j++) { const e = f[i * F + j] - c[k * F + j]; d += e * e; } return d; };
  // Seeds: the face first, then always the spot furthest from every seed so far.
  const c = new Float32Array(n * F), fx = Math.min(w - 1, (a.focus[0] * w) | 0), fy = Math.min(h - 1, (a.focus[1] * h) | 0);
  const far = new Float32Array(N).fill(1e9);
  let next = fy * w + fx;
  for (let k = 0; k < n; k++) {
    for (let j = 0; j < F; j++) c[k * F + j] = f[next * F + j];
    let best = -1;
    for (let i = 0; i < N; i++) { far[i] = Math.min(far[i], near(i, c, k)); const s = far[i] * (0.4 + wt[i]); if (s > best) { best = s; next = i; } }
  }
  const bias = new Float32Array(n), sum = new Float32Array(n * F), load = new Float32Array(n);
  for (let turn = 0; turn < 26; turn++) {
    sum.fill(0); load.fill(0);
    for (let i = 0; i < N; i++) {
      let b = 1e9, q = 0;
      for (let k = 0; k < n; k++) { const d = near(i, c, k) - bias[k]; if (d < b) { b = d; q = k; } }
      of[i] = q; load[q] += wt[i];
      for (let j = 0; j < F; j++) sum[q * F + j] += f[i * F + j] * wt[i];
    }
    for (let k = 0; k < n; k++) { if (load[k]) for (let j = 0; j < F; j++) c[k * F + j] = sum[k * F + j] / load[k]; bias[k] += 0.09 * (1 - (load[k] * n) / total); }
  }
  // Smooth the borders, then give stray islands to their neighbours so each language is one piece.
  for (let p = 0; p < 3; p++) {
    const old = of.slice(), tally = new Uint8Array(n);
    for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
      tally.fill(0);
      let b = old[y * w + x], m = 0;
      for (let j = -1; j < 2; j++) for (let i = -1; i < 2; i++) { const q = old[(y + j) * w + x + i]; if (++tally[q] > m) { m = tally[q]; b = q; } }
      of[y * w + x] = b;
    }
  }
  const comp = new Int32Array(N).fill(-1), sizes: number[] = [], who: number[] = [], stack: number[] = [];
  const around = (i: number) => [i % w ? i - 1 : -1, i % w < w - 1 ? i + 1 : -1, i - w, i + w < N ? i + w : -1];
  for (let i = 0; i < N; i++) if (comp[i] < 0) {
    const id = sizes.length; let s = 0;
    comp[i] = id; stack.push(i);
    while (stack.length) { const q = stack.pop()!; s++; for (const j of around(q)) if (j >= 0 && comp[j] < 0 && of[j] === of[i]) { comp[j] = id; stack.push(j); } }
    sizes.push(s); who.push(of[i]);
  }
  const keep = Array.from({ length: n }, (_, k) => who.reduce((b, q, id) => (q === k && (b < 0 || sizes[id] > sizes[b]) ? id : b), -1));
  let wave: number[] = [];
  const done = new Uint8Array(N);
  for (let i = 0; i < N; i++) if (keep[of[i]] === comp[i]) { done[i] = 1; wave.push(i); }
  while (wave.length) { const then: number[] = []; for (const i of wave) for (const j of around(i)) if (j >= 0 && !done[j]) { done[j] = 1; of[j] = of[i]; then.push(j); } wave = then; }

  const mid: [number, number][] = Array.from({ length: n }, () => [0, 0]), m = new Float32Array(n);
  for (let i = 0; i < N; i++) { const k = of[i]; mid[k][0] += (((i % w) + 0.5) / w - 0.5) * 2 * a.aspect * wt[i]; mid[k][1] += (1 - (((i / w) | 0) + 0.5) / h * 2) * wt[i]; m[k] += wt[i]; }
  mid.forEach((p, k) => { p[0] /= m[k] || 1; p[1] /= m[k] || 1; });
  // The first language takes the face; each following one is the nearest area left, so a camera can travel in order.
  const path: number[] = [], left = new Set(mid.keys());
  let at: [number, number] = [(a.focus[0] - 0.5) * 2 * a.aspect, 1 - a.focus[1] * 2];
  while (left.size) { let b = -1, bd = 1e9; for (const k of left) { const d = Math.hypot(mid[k][0] - at[0], mid[k][1] - at[1]); if (d < bd) { bd = d; b = k; } } left.delete(b); path.push(b); at = mid[b]; }
  const rank = new Uint8Array(n); path.forEach((k, i) => { rank[k] = i; });
  for (let i = 0; i < N; i++) of[i] = rank[of[i]];
  return { w, h, of, centre: path.map((k) => mid[k]) };
}
