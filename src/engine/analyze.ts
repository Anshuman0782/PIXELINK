import type { FaceData } from './vision';

/** Everything the engine knows about a photograph. All maps share one grid (mw x mh). */
export interface Analysis {
  photo: HTMLCanvasElement;
  aspect: number;
  mw: number;
  mh: number;
  rgb: Uint8ClampedArray;
  luma: Float32Array;
  soft: Float32Array;
  mask: Float32Array;
  depth: Float32Array;
  detail: Float32Array;
  /** Point between the eyes and one pupil, in 0..1 image space (y down). */
  focus: [number, number];
  pupil: [number, number];
  hasFace: boolean;
  face: FaceData | null;
}

const PHOTO_MAX = 1600;
const MAP_MAX = 448;

export async function decodeImage(src: Blob): Promise<HTMLCanvasElement> {
  let bmp: ImageBitmap | HTMLImageElement;
  try {
    bmp = await createImageBitmap(src, { imageOrientation: 'from-image' });
  } catch {
    // SVGs and a few camera formats only decode through an <img>.
    const url = URL.createObjectURL(src);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      bmp = img;
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }
  const w = bmp.width, h = bmp.height;
  if (!w || !h) throw new Error('empty image');
  const k = Math.min(1, PHOTO_MAX / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(2, Math.round(w * k));
  c.height = Math.max(2, Math.round(h * k));
  const x = c.getContext('2d')!;
  x.fillStyle = '#808080';
  x.fillRect(0, 0, c.width, c.height);
  x.imageSmoothingQuality = 'high';
  x.drawImage(bmp, 0, 0, c.width, c.height);
  if ('close' in bmp) bmp.close();
  return c;
}

/** Separable box blur run three times, which is close to a gaussian. */
export function blur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  r = Math.max(1, Math.round(r));
  let a = src.slice(), b = new Float32Array(src.length);
  const n = 2 * r + 1;
  for (let pass = 0; pass < 3; pass++) {
    for (let y = 0; y < h; y++) {
      const o = y * w;
      let s = 0;
      for (let i = -r; i <= r; i++) s += a[o + Math.min(w - 1, Math.max(0, i))];
      for (let x = 0; x < w; x++) {
        b[o + x] = s / n;
        s += a[o + Math.min(w - 1, x + r + 1)] - a[o + Math.max(0, x - r)];
      }
    }
    for (let x = 0; x < w; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) s += b[Math.min(h - 1, Math.max(0, i)) * w + x];
      for (let y = 0; y < h; y++) {
        a[y * w + x] = s / n;
        s += b[Math.min(h - 1, y + r + 1) * w + x] - b[Math.max(0, y - r) * w + x];
      }
    }
  }
  return a;
}

const clamp = (v: number, a = 0, b = 1) => (v < a ? a : v > b ? b : v);

function percentiles(v: Float32Array, weight: Float32Array, lo: number, hi: number): [number, number] {
  const bins = new Float64Array(512);
  let sum = 0;
  for (let i = 0; i < v.length; i++) {
    const w = 0.12 + weight[i];
    bins[Math.min(511, Math.max(0, (v[i] * 511) | 0))] += w;
    sum += w;
  }
  let acc = 0, a = 0, b = 1, gotA = false;
  for (let i = 0; i < 512; i++) {
    acc += bins[i];
    if (!gotA && acc >= sum * lo) { a = i / 511; gotA = true; }
    if (acc >= sum * hi) { b = i / 511; break; }
  }
  return [a, Math.max(a + 0.08, b)];
}

export function resample(src: Float32Array, sw: number, sh: number, w: number, h: number): Float32Array {
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) {
    const fy = clamp(((y + 0.5) / h) * sh - 0.5, 0, sh - 1), y0 = fy | 0, y1 = Math.min(sh - 1, y0 + 1), ty = fy - y0;
    for (let x = 0; x < w; x++) {
      const fx = clamp(((x + 0.5) / w) * sw - 0.5, 0, sw - 1), x0 = fx | 0, x1 = Math.min(sw - 1, x0 + 1), tx = fx - x0;
      const a = src[y0 * sw + x0] * (1 - tx) + src[y0 * sw + x1] * tx;
      const b = src[y1 * sw + x0] * (1 - tx) + src[y1 * sw + x1] * tx;
      out[y * w + x] = a * (1 - ty) + b * ty;
    }
  }
  return out;
}

export function analyze(photo: HTMLCanvasElement, face: FaceData | null): Analysis {
  const k = Math.min(1, MAP_MAX / Math.max(photo.width, photo.height));
  const w = Math.max(8, Math.round(photo.width * k)), h = Math.max(8, Math.round(photo.height * k));
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x2 = c.getContext('2d', { willReadFrequently: true })!;
  x2.imageSmoothingQuality = 'high';
  x2.drawImage(photo, 0, 0, w, h);
  const rgb = x2.getImageData(0, 0, w, h).data;
  const n = w * h;
  const raw = new Float32Array(n);
  for (let i = 0; i < n; i++) raw[i] = (rgb[i * 4] * 0.299 + rgb[i * 4 + 1] * 0.587 + rgb[i * 4 + 2] * 0.114) / 255;

  // Subject mask, or a soft oval if nobody was found.
  let mask: Float32Array;
  if (face?.mask) {
    mask = blur(resample(face.mask, face.maskW, face.maskH, w, h), w, h, 1);
    for (let i = 0; i < n; i++) mask[i] = clamp((mask[i] - 0.25) / 0.5);
    let cover = 0;
    for (let i = 0; i < n; i++) cover += mask[i];
    if (cover / n < 0.03) mask.fill(1);
  } else mask = new Float32Array(n).fill(1);

  // Levels are set from the subject, so a dark or washed-out photo still reads.
  const [lo, hi] = percentiles(raw, mask, 0.01, 0.99);
  const luma = new Float32Array(n);
  let mean = 0, mw = 0;
  for (let i = 0; i < n; i++) {
    luma[i] = clamp((raw[i] - lo) / (hi - lo));
    mean += luma[i] * mask[i]; mw += mask[i];
  }
  mean /= Math.max(1, mw);
  const gamma = clamp(Math.log(0.46) / Math.log(clamp(mean, 0.08, 0.9)), 0.62, 1.35);
  for (let i = 0; i < n; i++) luma[i] = Math.pow(luma[i], gamma);
  // Lift local contrast, so eyes in deep shadow still get drawn.
  const reach = Math.max(w, h) * 0.055, avg = blur(luma, w, h, reach);
  const sq = new Float32Array(n);
  for (let i = 0; i < n; i++) sq[i] = (luma[i] - avg[i]) ** 2;
  const vari = blur(sq, w, h, reach);
  for (let i = 0; i < n; i++) {
    const local = 0.5 + (luma[i] - avg[i]) / (Math.sqrt(vari[i]) * 3.4 + 0.12);
    luma[i] = clamp(luma[i] + (clamp(local) * 0.55 + avg[i] * 0.45 - luma[i]) * 0.42 * mask[i]);
  }
  const soft = blur(luma, w, h, Math.max(w, h) * 0.03);

  // Where should the smallest letters go? Edges first, then facial features.
  const fine = blur(luma, w, h, 1);
  let edge = new Float32Array(n);
  let emax = 1e-4;
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y * w + x;
    const e = Math.hypot(fine[i + 1] - fine[i - 1], fine[i + w] - fine[i - w]);
    edge[i] = e;
  }
  edge = blur(edge, w, h, 2) as Float32Array<ArrayBuffer>;
  const sorted = Float32Array.from(edge).sort();
  emax = Math.max(emax, sorted[(n * 0.97) | 0]);
  const detail = new Float32Array(n);
  for (let i = 0; i < n; i++) detail[i] = clamp(edge[i] / emax) * 0.42 * (0.35 + 0.65 * mask[i]);

  let focus: [number, number] = [0.5, 0.4], pupil: [number, number] = [0.5, 0.4];
  if (face?.points) {
    const p = face.points;
    const px = (i: number) => p[i * 3] * w, py = (i: number) => p[i * 3 + 1] * h;
    const fw = Math.hypot(px(454) - px(234), py(454) - py(234));
    const fh = Math.hypot(px(152) - px(10), py(152) - py(10));
    const size = Math.max(fw, fh * 0.75);
    const stamp = (cx: number, cy: number, r: number, v: number) => {
      for (let y = Math.max(0, (cy - r * 2.2) | 0); y < Math.min(h, cy + r * 2.2); y++)
        for (let x = Math.max(0, (cx - r * 2.2) | 0); x < Math.min(w, cx + r * 2.2); x++) {
          const d = ((x - cx) ** 2 + (y - cy) ** 2) / (r * r);
          const i = y * w + x;
          detail[i] = Math.max(detail[i], v * Math.exp(-d * 0.75));
        }
    };
    const fcx = (px(234) + px(454) + px(10) + px(152)) / 4, fcy = (py(234) + py(454) + py(10) + py(152)) / 4;
    stamp(fcx, fcy, size * 0.56, 0.52);
    for (const i of [33, 160, 158, 133, 144, 153, 263, 385, 387, 362, 373, 380]) stamp(px(i), py(i), size * 0.075, 1);
    for (const i of [61, 40, 37, 0, 267, 270, 291, 91, 84, 17, 314, 321, 13, 14]) stamp(px(i), py(i), size * 0.07, 0.95);
    for (const i of [70, 105, 107, 336, 334, 300, 1, 98, 327, 2]) stamp(px(i), py(i), size * 0.06, 0.8);
    const a = p.length > 473 * 3 ? 468 : 159, b = p.length > 473 * 3 ? 473 : 386;
    focus = [(p[a * 3] + p[b * 3]) / 2, (p[a * 3 + 1] + p[b * 3 + 1]) / 2];
    // Dive into the eye that faces the camera more, i.e. the wider one.
    const wa = Math.hypot(px(33) - px(133), py(33) - py(133)), wb = Math.hypot(px(263) - px(362), py(263) - py(362));
    const e = wa > wb ? a : b;
    pupil = [p[e * 3], p[e * 3 + 1]];
  } else {
    let sx = 0, sy = 0, s = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const v = mask[y * w + x] * detail[y * w + x];
      sx += v * x; sy += v * y; s += v;
    }
    if (s > 0) focus = [sx / s / w, sy / s / h];
    pupil = focus;
  }

  const a: Analysis = {
    photo, aspect: photo.width / photo.height, mw: w, mh: h, rgb, luma, soft, mask,
    depth: new Float32Array(n), detail, focus, pupil, hasFace: !!face?.points, face,
  };
  a.depth = guessDepth(a);
  return a;
}

/** A quick relief from the silhouette and face mesh, used until the depth model has run. */
function guessDepth(a: Analysis): Float32Array {
  const { mw: w, mh: h, mask, soft } = a, big = Math.max(w, h);
  const wide = blur(mask, w, h, big * 0.09), near = blur(mask, w, h, big * 0.03);
  const out = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x;
    let d = 0.12 + 0.3 * near[i] + 0.22 * wide[i] + 0.06 * soft[i];
    const dx = (x / w - a.focus[0]) * a.aspect, dy = y / h - (a.focus[1] + (a.hasFace ? 0.05 : 0));
    d += 0.26 * Math.exp(-(dx * dx + dy * dy) * 16) * mask[i];
    out[i] = clamp(d);
  }
  return blur(out, w, h, 2);
}

/** Replaces the guessed relief with a real depth estimate (larger = nearer). */
export function applyDepth(a: Analysis, d: Float32Array, dw: number, dh: number) {
  const { mw: w, mh: h } = a;
  let m = resample(d, dw, dh, w, h);
  m = blur(m, w, h, 1);
  const s = Float32Array.from(m).sort();
  const lo = s[(s.length * 0.02) | 0], hi = s[(s.length * 0.995) | 0], r = Math.max(1e-5, hi - lo);
  for (let i = 0; i < m.length; i++) m[i] = clamp((m[i] - lo) / r);
  a.depth = m;
}

export type Rect = [number, number, number, number]; // x, y, w, h in 0..1 of the original

/** The crop for a framing amount: 0 is the whole photo, 1 is a tight head and shoulders. */
export function frameRect(aspect: number, face: FaceData | null, amount: number): Rect {
  if (!face?.points) {
    const k = 1 - amount * 0.5;
    return [(1 - k) / 2, (1 - k) * 0.35, k, k];
  }
  const p = face.points;
  let x0 = 1, x1 = 0, y0 = 1, y1 = 0;
  for (let i = 0; i < p.length; i += 3) { x0 = Math.min(x0, p[i]); x1 = Math.max(x1, p[i]); y0 = Math.min(y0, p[i + 1]); y1 = Math.max(y1, p[i + 1]); }
  // Work in units of the photo height so the crop is not distorted.
  const fh = Math.max(y1 - y0, (x1 - x0) * aspect), cx = ((x0 + x1) / 2) * aspect, cy = (y0 + y1) / 2;
  const th = Math.min(1, fh * 2.3), tw = Math.min(aspect, th * 0.8);
  const mix = (a: number, b: number) => a + (b - a) * amount;
  const w = mix(aspect, tw), h = mix(1, th);
  const x = Math.min(aspect - w, Math.max(0, mix(0, cx - tw / 2))), y = Math.min(1 - h, Math.max(0, mix(0, cy - th * 0.5)));
  return [x / aspect, y, w / aspect, h];
}

/** How tight to frame by default: leave close portraits alone, move in on small faces. */
export function autoFraming(aspect: number, face: FaceData | null): number {
  if (!face?.points) return 0;
  const full = frameRect(aspect, face, 1)[3];
  return full > 0.85 ? 0 : Math.min(1, (0.85 - full) * 2.2);
}

export function crop(photo: HTMLCanvasElement, face: FaceData | null, r: Rect): [HTMLCanvasElement, FaceData | null] {
  const [x, y, w, h] = r;
  if (w > 0.999 && h > 0.999) return [photo, face];
  const c = document.createElement('canvas');
  c.width = Math.max(2, Math.round(photo.width * w)); c.height = Math.max(2, Math.round(photo.height * h));
  c.getContext('2d')!.drawImage(photo, x * photo.width, y * photo.height, w * photo.width, h * photo.height, 0, 0, c.width, c.height);
  if (!face) return [c, null];
  let points: Float32Array | null = null;
  if (face.points) { points = face.points.slice(); for (let i = 0; i < points.length; i += 3) { points[i] = (points[i] - x) / w; points[i + 1] = (points[i + 1] - y) / h; } }
  const m = face.mask ? cropMap(face.mask, face.maskW, face.maskH, r) : null;
  return [c, { points, mask: m?.data ?? null, maskW: m?.w ?? 0, maskH: m?.h ?? 0 }];
}

export function cropMap(d: Float32Array, dw: number, dh: number, [x, y, w, h]: Rect) {
  const cw = Math.max(2, Math.round(dw * w)), ch = Math.max(2, Math.round(dh * h)), out = new Float32Array(cw * ch);
  const ox = Math.round(x * dw), oy = Math.round(y * dh);
  for (let j = 0; j < ch; j++) for (let i = 0; i < cw; i++) out[j * cw + i] = d[Math.min(dh - 1, j + oy) * dw + Math.min(dw - 1, i + ox)];
  return { data: out, w: cw, h: ch };
}
