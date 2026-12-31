import type { Stop } from './mosaic';
import { mixShots, REST, type Shot } from './shot';
import { zoomPath, type View } from './zoompath';

export type Ending = 'hold' | 'dissolve' | 'loop';
export interface FilmConfig { sequence: string; duration: number; ending: Ending; camera: number; hasSecret: boolean; world?: World }
/** What the language films need to know: where each language lives, and how much one frame can show. */
export interface World { stops: Stop[]; eye: Stop; span: number; aspect: number }
/** Loudness of the soundtrack at a moment, 0..1. */
export interface Sound { low: number; high: number }

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (t: number) => { t = clamp(t); return t * t * t * (t * (6 * t - 15) + 10); };
type Keys = [number, number][];
/** Eases to a stop on every key. For events. */
const step = (u: number, ...k: Keys) => {
  if (u <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) if (u < k[i][0]) return k[i - 1][1] + (k[i][1] - k[i - 1][1]) * smooth((u - k[i - 1][0]) / (k[i][0] - k[i - 1][0]));
  return k[k.length - 1][1];
};
const line = (u: number, ...k: Keys) => {
  if (u <= k[0][0]) return k[0][1];
  for (let i = 1; i < k.length; i++) if (u < k[i][0]) return k[i - 1][1] + ((k[i][1] - k[i - 1][1]) * (u - k[i - 1][0])) / (k[i][0] - k[i - 1][0]);
  return k[k.length - 1][1];
};
/** Flows through the keys without stopping, like a dolly on a curved track. */
const track = (u: number, ...k: Keys) => {
  const n = k.length;
  if (u <= k[0][0]) return k[0][1];
  if (u >= k[n - 1][0]) return k[n - 1][1];
  let i = 1;
  while (u > k[i][0]) i++;
  const tan = (j: number) => {
    if (j === 0 || j === n - 1) return 0;
    const a = (k[j][1] - k[j - 1][1]) / (k[j][0] - k[j - 1][0]), b = (k[j + 1][1] - k[j][1]) / (k[j + 1][0] - k[j][0]);
    return a * b <= 0 ? 0 : (2 * a * b) / (a + b);
  };
  const h = k[i][0] - k[i - 1][0], t = (u - k[i - 1][0]) / h, t2 = t * t, t3 = t2 * t;
  return (2 * t3 - 3 * t2 + 1) * k[i - 1][1] + (t3 - 2 * t2 + t) * h * tan(i - 1) + (3 * t2 - 2 * t3) * k[i][1] + (t3 - t2) * h * tan(i);
};
const pulse = (u: number, at: number, w: number) => (u < at ? 0 : Math.exp(-(u - at) / w) * Math.min(1, (u - at) / (w * 0.12)));

export interface Sequence {
  id: string; name: string; line: string;
  /** Best running time, and the moments the soundtrack should land on (0..1 of the main part). */
  seconds: number; hits: number[] | ((w: World, seconds: number) => number[]);
  /** Films that follow the languages need the word portrait. */
  world?: true;
  play: (u: number, w: World, seconds: number) => Partial<Shot>;
}

const reveal = (u: number, at: number): Partial<Shot> => ({
  ripple: line(u, [at, 0], [at + 0.2, 2.6]), rippleAmp: line(u, [at - 0.01, 0], [at, 1], [at + 0.2, 0]),
  flash: pulse(u, at, 0.035) * 0.16, jolt: pulse(u, at, 0.04) * 0.6, bloom: 1 + pulse(u, at, 0.07) * 0.6,
});
const glint = (u: number, a: number, b: number, amp = 1): Partial<Shot> => ({ sweep: line(u, [a, -1.9], [b, 1.9]), sweepAmp: u > a && u < b ? amp * Math.sin((Math.PI * (u - a)) / (b - a)) ** 0.5 : 0 });

export const SEQUENCES: Sequence[] = [
  {
    id: 'constellation', name: 'Constellation', line: 'A galaxy of words falls into a face', seconds: 11, hits: [0.68],
    play: (u) => ({
      in: line(u, [0.1, 0], [0.7, 1]), inWidth: 0.42, inField: 1, inOrder: 1, swirl: 2.4, turb: 0.55, tumble: 5,
      dist: track(u, [0, 0.62], [0.3, 1.32], [0.68, 1.04], [1, 0.86]), yaw: track(u, [0, -0.85], [0.4, -0.38], [0.72, 0.1], [1, 0.16]), pitch: track(u, [0, 0.62], [0.42, 0.22], [0.75, 0], [1, -0.02]), roll: track(u, [0, 0.16], [0.6, 0]),
      look: step(u, [0.6, 0], [1, 0.4]), aperture: step(u, [0, 1.1], [0.62, 0.15]), relief: step(u, [0.4, 1.5], [0.9, 1]), rays: step(u, [0.1, 0.3], [0.62, 1], [0.85, 0.35]), dust: step(u, [0, 1.6], [0.7, 1]),
      lightAngle: 2.6 - u * 2.2, fade: line(u, [0, 0], [0.07, 1]), ...reveal(u, 0.68), ...glint(u, 0.78, 0.98),
    }),
  },
  {
    id: 'shatter', name: 'Shatter', line: 'The photo turns to words, breaks, and heals', seconds: 11, hits: [0.4, 0.8],
    play: (u) => ({
      photo: u < 0.34 ? 1 : 0, in: line(u, [0.07, 0], [0.34, 1]), inWidth: 0.3, inField: 5, inOrder: 1,
      out: u < 0.62 ? step(u, [0.395, 0], [0.5, 0.52], [0.62, 0.6]) : step(u, [0.62, 0.6], [0.82, 0]), outWidth: 0.55, outField: 3, outOrder: 1, spread: 0.62, swirl: 0.8, turb: 0.25, tumble: 7,
      dist: track(u, [0, 1.02], [0.36, 0.86], [0.52, 1.22], [0.8, 1.03], [1, 0.9]), yaw: track(u, [0, 0], [0.36, 0], [0.6, 0.5], [0.84, -0.06], [1, -0.12]), pitch: track(u, [0.36, 0], [0.58, -0.14], [0.82, 0]),
      look: step(u, [0.05, 0], [0.35, 0.45], [0.6, 0], [1, 0.35]), aperture: step(u, [0.38, 0], [0.5, 0.75], [0.78, 0.1]), relief: step(u, [0.25, 0], [0.42, 1.25], [0.9, 1]), relight: step(u, [0.25, 0], [0.42, 1]),
      rays: step(u, [0.3, 0], [0.45, 0.9], [0.8, 0.8], [0.92, 0.25]), dust: step(u, [0.05, 0], [0.4, 1.4]), lightAngle: 1.2 + u * 1.8, fade: line(u, [0, 0], [0.04, 1]),
      ...(u < 0.62 ? { flash: pulse(u, 0.4, 0.03) * 0.5, jolt: pulse(u, 0.4, 0.06) * 1.2, bloom: 1 + pulse(u, 0.4, 0.08) * 0.9 } : reveal(u, 0.8)), ...glint(u, 0.86, 1, 0.8),
    }),
  },
  {
    id: 'iris', name: 'Iris', line: 'Dive into the eye to find a hidden line', seconds: 13, hits: [0.18, 0.48, 0.84],
    play: (u) => ({
      breathe: 0, in: line(u, [0, 0.12], [0.18, 1]), inWidth: 0.5, inField: 3, inOrder: 7, spread: 1.2, swirl: 0.8, tumble: 6,
      dive: u < 0.55 ? step(u, [0.2, 0], [0.5, 1]) : step(u, [0.62, 1], [0.88, 0]), secret: u < 0.55 ? step(u, [0.34, 0], [0.47, 1]) : step(u, [0.66, 1], [0.76, 0]),
      dist: track(u, [0, 1.25], [0.2, 0.98], [0.6, 0.9], [1, 0.96]), yaw: track(u, [0, 0.35], [0.2, 0.05], [0.48, 0], [0.62, 0], [0.8, -0.28], [1, 0]), pitch: track(u, [0, 0.1], [0.25, 0], [0.64, 0], [0.8, 0.12], [1, 0]), roll: track(u, [0.2, 0], [0.42, 0.3], [0.52, 0], [0.62, 0], [0.75, -0.2], [0.9, 0]),
      look: step(u, [0, 0], [0.24, 1], [0.7, 1], [1, 0.15]), aperture: step(u, [0, 0.6], [0.18, 0.1], [0.3, 0.8], [0.5, 1.2], [0.7, 0.8], [0.9, 0.1]), relief: 1.1, rays: step(u, [0.15, 0.7], [0.3, 0.1], [0.75, 0.2], [0.86, 0.8], [1, 0.3]),
      lightAngle: 2.4 - u * 2, fade: line(u, [0, 0], [0.04, 1]), ...reveal(u, 0.84), jolt: pulse(u, 0.84, 0.04) * 0.5 + 0.8 * Math.exp(-(((u - 0.38) / 0.06) ** 2)) + 0.8 * Math.exp(-(((u - 0.74) / 0.06) ** 2)),
    }),
  },
  {
    id: 'ribbons', name: 'Orbit', line: 'Running text circles, then wraps the portrait', seconds: 12, hits: [0.76],
    play: (u) => ({
      in: line(u, [0.37, 0], [0.8, 1]), inWidth: 0.5, inField: 4, inOrder: 4, swirl: 0.5, turb: 0.25, tumble: 2,
      dist: track(u, [0, 1.0], [0.3, 1.34], [0.76, 1.03], [1, 0.9]), yaw: track(u, [0, 0.5], [0.45, 0.12], [0.8, -0.08], [1, -0.14]), pitch: track(u, [0, -0.3], [0.4, 0.16], [0.8, 0]), roll: track(u, [0, -0.1], [0.5, 0.05], [0.8, 0]),
      look: step(u, [0.7, 0], [1, 0.35]), aperture: step(u, [0, 0.4], [0.7, 0.1]), relief: step(u, [0.4, 1.4], [0.9, 1]), rays: step(u, [0.2, 0.2], [0.72, 0.9], [0.9, 0.3]), lightAngle: 0.6 + u * 2.2, fade: line(u, [0, 0], [0.08, 1]),
      ...reveal(u, 0.76), ...glint(u, 0.84, 1),
    }),
  },
  {
    id: 'monsoon', name: 'Monsoon', line: 'Letters rain down and pool into a likeness', seconds: 11, hits: [0.24, 0.47, 0.76],
    play: (u) => ({
      in: line(u, [0.16, 0], [0.78, 1]), inWidth: 0.34, inField: 2, inOrder: 6, turb: 0.1, tumble: 1, swirl: 0,
      dist: track(u, [0, 0.82], [0.4, 1.16], [0.78, 1], [1, 0.88]), yaw: track(u, [0, -0.32], [0.5, 0.2], [0.85, 0.04], [1, 0.08]), pitch: track(u, [0, -0.52], [0.45, -0.22], [0.8, 0]), roll: track(u, [0, 0.07], [0.7, 0]),
      look: step(u, [0.6, 0], [1, 0.4]), aperture: step(u, [0, 1], [0.7, 0.12]), relief: 1.1, dust: 0.5, rays: step(u, [0.5, 0.15], [0.76, 0.8], [0.92, 0.3]), lightAngle: 2.8 - u * 1.4, fade: line(u, [0, 0], [0.06, 1]),
      ...reveal(u, 0.76), flash: pulse(u, 0.24, 0.018) * 0.4 + pulse(u, 0.27, 0.02) * 0.35 + pulse(u, 0.47, 0.02) * 0.6 + pulse(u, 0.76, 0.04) * 0.18, ...glint(u, 0.84, 1, 0.8),
    }),
  },
  {
    id: 'dictation', name: 'Dictation', line: 'Follow the writing, then step back and see who it is', seconds: 13, hits: [0.72],
    play: (u) => ({
      in: line(u, [0.02, 0.1], [0.62, 1]), inWidth: 0.05, inField: 5, inOrder: 3, 
      dist: Math.exp(track(u, [0, -2.1], [0.36, -1.55], [0.72, 0.02], [1, -0.12])), x: track(u, [0, -0.42], [0.16, 0.2], [0.34, -0.14], [0.6, 0]), y: track(u, [0, 0.72], [0.36, 0.2], [0.66, 0], [1, 0]), yaw: track(u, [0, 0.62], [0.25, 0.42], [0.72, 0.04], [1, 0]), pitch: track(u, [0, -0.5], [0.3, -0.34], [0.72, 0]), roll: track(u, [0, -0.14], [0.6, 0]),
      look: step(u, [0.7, 0], [1, 0.3]), aperture: step(u, [0, 1], [0.4, 0.8], [0.72, 0.08]), relief: 1.15, rays: step(u, [0.4, 0], [0.72, 0.8], [0.9, 0.3]), lightAngle: 2.9 - u * 2, fade: line(u, [0, 0], [0.05, 1]),
      ...reveal(u, 0.72), ...glint(u, 0.8, 0.98),
    }),
  },
  {
    id: 'sculpture', name: 'Sculpture', line: 'Light circles a face carved in letters', seconds: 12, hits: [0.24, 0.82],
    play: (u) => ({
      in: line(u, [0, 0.05], [0.25, 1]), inWidth: 0.55, inField: 7, inOrder: 5, turb: 0.2, tumble: 3,
      dist: track(u, [0, 0.7], [0.24, 1.12], [0.6, 0.92], [0.85, 1.02], [1, 0.94]), yaw: track(u, [0, 0], [0.26, -0.62], [0.68, 0.62], [0.95, 0]), pitch: track(u, [0, 0], [0.3, 0.1], [0.6, -0.16], [0.95, 0]),
      look: step(u, [0.2, 0], [0.5, 0.35], [1, 0.1]), aperture: step(u, [0, 0.9], [0.25, 0.4], [0.9, 0.1]), relief: step(u, [0, 1], [0.35, 1.7], [0.75, 1.7], [0.95, 1]), relight: 1.35, rays: step(u, [0.1, 0.8], [0.3, 0.15], [0.82, 0.6], [1, 0.25]), lightAngle: 3.4 - u * 7.2, fade: line(u, [0, 0], [0.04, 1]),
      ...reveal(u, 0.82), ...glint(u, 0.4, 0.6, 0.6),
    }),
  },
];

// ---------- language films ----------
/** A view that frames one word, as wide or as tall as the frame allows. */
const frameWord = (s: Stop, w: World, fill: number): View => ({ x: s.x, y: s.y, w: Math.max((s.w / fill) , (s.h / 0.2) * w.aspect) });
const wide = (w: World) => w.span * w.aspect;
/** Letters of language i are all in place once the reveal has got this far. */
const settled = (i: number, n: number, width: number) => Math.min(1, ((i + 0.85) / n) * (1 - width) + width);
const windowed = (t: number, a: number, b: number, inn: number, out: number) => clamp((t - a) / inn) * clamp((b - t) / out);
const TOUR_END = 0.76;
const tourStops = (w: World, seconds: number) => Math.max(1, Math.min(w.stops.length, Math.round((seconds * TOUR_END) / 1.75)));

SEQUENCES.push(
  {
    id: 'tour', name: 'World tour', line: 'Fly from language to language, then see who they make', seconds: 20, world: true,
    hits: (w, sec) => { const k = tourStops(w, sec); return [...Array.from({ length: k - 1 }, (_, i) => ((i + 1.02) / k) * TOUR_END), 0.88]; },
    play: (u, w, sec) => {
      const n = w.stops.length, k = tourStops(w, sec), seg = TOUR_END / k, i = Math.min(k - 1, Math.floor(u / seg)), t = u < TOUR_END ? (u - i * seg) / seg : 1, width = 0.14;
      const here = w.stops[i], view = (j: number) => frameWord(w.stops[j], w, j % 3 === 1 ? 0.72 : j % 3 === 2 ? 0.5 : 0.6), full: View = { x: 0, y: 0, w: wide(w) * 0.98 };
      const lean = (j: number) => { const s = j % 2 ? 1 : -1; return [s * (0.34 + 0.12 * (j % 3)), (j % 3 - 1) * 0.24, s * 0.07]; };
      let v: View, go = 0, yaw: number, pitch: number, roll: number;
      if (u < TOUR_END && i < k - 1) {
        go = smooth((t - 0.42) / 0.58); v = zoomPath(view(i), view(i + 1)).at(go);
        const a = lean(i), b = lean(i + 1); [yaw, pitch, roll] = a.map((q, j) => q + (b[j] - q) * go);
      } else {
        const out = u < TOUR_END ? 0 : smooth((u - TOUR_END) / 0.15); v = zoomPath(view(k - 1), full, 1.1).at(out);
        [yaw, pitch, roll] = lean(k - 1).map((q) => q * (1 - out));
        const after = clamp((u - 0.88) / 0.12);
        return {
          x: v.x, y: v.y, dist: (v.w / wide(w)) * (1 - 0.1 * smooth(after)), depth: here.depth + (0.5 - here.depth) * out, yaw: yaw + 0.08 * after, pitch, roll, look: 0.25 * smooth(after),
          in: line(u, [TOUR_END - seg, settled(k - 1, n, width)], [TOUR_END, settled(k - 1, n, width)], [0.88, 1]), inWidth: width, inField: 3, inOrder: 8, spread: 0.7, tumble: 4, swirl: 0.5, turb: 0.2,
          lit: 0.72 * (1 - smooth((u - TOUR_END) / 0.09)), lang: i, lang2: i, aperture: 0.7 * (1 - out), relief: 1.15, rays: 0.25 + 0.6 * out * (1 - after), lightAngle: 2.4 - u * 2, drift: 0.4,
          cap: i, capA: windowed(t, 0.02, 2, 0.12, 1) * (1 - smooth((u - TOUR_END) / 0.05)), capT: t / 0.4, ...reveal(u, 0.88), ...glint(u, 0.9, 1, 0.8),
        };
      }
      const float = Math.sin(u * k * 3.1) * 0.05, rush = Math.sin(Math.PI * go), landed = settled(i, n, width), coming = settled(i + 1, n, width);
      return {
        x: v.x + v.w * float, y: v.y + v.w * 0.02 * Math.cos(u * k * 2.3), dist: (v.w / wide(w)) * (1 - 0.07 * Math.sin(Math.PI * clamp(t / 0.6))), depth: here.depth + (w.stops[i + 1].depth - here.depth) * go,
        yaw, pitch, roll: roll + rush * 0.1 * (i % 2 ? 1 : -1), aperture: 0.75 + 0.5 * rush, relief: 1.15, jolt: rush * 0.3,
        in: i === 0 && t < 0.42 ? line(t, [0, landed * 0.55], [0.3, landed]) : landed + (coming - landed) * smooth((t - 0.5) / 0.42), inWidth: width, inField: 3, inOrder: 8, spread: 0.7, tumble: 4, swirl: 0.5, turb: 0.2,
        lang: i, lang2: i + 1, mix: smooth((go - 0.35) / 0.4), lit: 0.72, lightAngle: 2.4 - u * 2, rays: 0.2, dust: 1.4, drift: 0.4, fade: line(u, [0, 0], [0.025, 1]), bloom: 1 + 0.25 * rush,
        cap: i, capA: windowed(t, 0.02, 0.62, 0.12, 0.14), capT: t / 0.4, sweep: here.x * 0.86 + here.y * 0.5 + line(t, [0.05, -0.5], [0.45, 0.5]), sweepAmp: 0.8 * windowed(t, 0.05, 0.45, 0.1, 0.1),
      };
    },
  },
  {
    id: 'arrival', name: 'Arrival', line: 'Each language sweeps in and finds its place', seconds: 16, hits: [0.76], world: true,
    play: (u, w) => {
      const n = w.stops.length, a = 0.05, b = 0.7, q = clamp((u - a) / (b - a)), i = Math.min(n - 1, Math.floor(q * n)), t = q * n - i, s = w.stops[i], far = 1 - smooth((u - 0.6) / 0.2);
      return {
        in: line(u, [a, 0], [0.76, 1]), inWidth: 0.24, inField: 1, inOrder: 8, swirl: 1.8, turb: 0.5, tumble: 4, spread: 0.9,
        dist: track(u, [0, 0.72], [0.35, 1.12], [0.76, 1.03], [1, 0.9]), yaw: track(u, [0, -0.6], [0.38, 0.35], [0.76, -0.1], [1, 0.06]), pitch: track(u, [0, 0.36], [0.4, -0.12], [0.78, 0]), roll: track(u, [0, 0.12], [0.5, -0.05], [0.78, 0]),
        x: s.cx * 0.16 * far, y: s.cy * 0.16 * far, look: step(u, [0.7, 0], [1, 0.35]), aperture: step(u, [0, 0.9], [0.7, 0.12]), relief: step(u, [0.4, 1.5], [0.9, 1]), tint: step(u, [0, 0.55], [0.66, 0.4], [0.86, 0]), rays: step(u, [0.1, 0.3], [0.7, 0.9], [0.9, 0.3]), dust: 1.4,
        lightAngle: 2.6 - u * 2.2, fade: line(u, [0, 0], [0.05, 1]), cap: i, capA: windowed(u, a, b + 0.03, 0.03, 0.03) * windowed(t, i ? 0 : -1, i < n - 1 ? 1 : 2, 0.16, 0.16), capT: t / 0.45, ...reveal(u, 0.76), ...glint(u, 0.84, 1),
      };
    },
  },
  {
    id: 'dive', name: 'Deep dive', line: 'One long zoom into the eye, down to a single word', seconds: 15, hits: [0.1, 0.47, 0.86], world: true,
    play: (u, w) => {
      const full: View = { x: 0, y: 0, w: wide(w) }, end = frameWord(w.eye, w, 0.62), down = smooth((u - 0.1) / 0.38), up = smooth((u - 0.64) / 0.23), e = down * (1 - up);
      // Zooming at a constant rate per second is what makes a dive feel endless.
      const W = Math.exp(Math.log(full.w) + (Math.log(end.w) - Math.log(full.w)) * e), k = (full.w - W) / (full.w - end.w), hold = clamp((u - 0.44) / 0.24), pan = end.w * 0.22 * (hold - 0.5) * (e > 0.9 ? 1 : 0) * smooth((e - 0.9) / 0.1);
      const rush = Math.exp(-(((u - 0.3) / 0.09) ** 2)) + Math.exp(-(((u - 0.74) / 0.07) ** 2)), lit = smooth((e - 0.72) / 0.28);
      return {
        x: full.x + (end.x - full.x) * k + pan, y: full.y + (end.y - full.y) * k, dist: (W / full.w) * (u > 0.87 ? 1 - 0.08 * smooth((u - 0.87) / 0.13) : 1), depth: 0.5 + (w.eye.depth - 0.5) * k, flat: 0.5 * e, drift: 1 - e,
        in: line(u, [0, 0.35], [0.1, 1]), inWidth: 0.4, inField: 0, inOrder: 1, swirl: 1, tumble: 3, yaw: track(u, [0, -0.2], [0.12, 0], [0.48, 0.26], [0.64, -0.2], [0.87, 0], [1, 0.08]), pitch: track(u, [0.1, 0], [0.48, -0.16], [0.64, 0.1], [0.87, 0]), roll: track(u, [0.1, 0], [0.34, -0.34], [0.5, 0], [0.62, 0], [0.75, 0.3], [0.88, 0]),
        aperture: 0.25 + 0.75 * e, jolt: rush * 0.55, lang: w.eye.lang, lang2: w.eye.lang, lit: lit * 0.5, rays: 0.3 + 0.4 * (1 - e), bloom: 1 + rush * 0.2, lightAngle: 2.2 - u * 1.6, fade: line(u, [0, 0], [0.03, 1]),
        cap: w.eye.lang, capA: windowed(u, 0.46, 0.68, 0.03, 0.04), capT: (u - 0.46) / 0.06, ...reveal(u, 0.86), sweep: w.eye.x * 0.86 + w.eye.y * 0.5 + line(u, [0.5, -0.4], [0.62, 0.4]), sweepAmp: windowed(u, 0.5, 0.62, 0.03, 0.03) * 0.7,
      };
    },
  },
  {
    id: 'chorus', name: 'Chorus', line: 'Every language takes its turn in the light', seconds: 18, world: true,
    hits: (w) => [...w.stops.map((_, i) => 0.06 + (0.72 * i) / w.stops.length), 0.84],
    play: (u, w) => {
      const n = w.stops.length, q = clamp((u - 0.06) / 0.72) * n, i = Math.min(n - 1, Math.floor(q)), t = q - i, j = Math.min(n - 1, i + 1), go = smooth((t - 0.55) / 0.45), a = w.stops[i], b = w.stops[j], on = smooth((u - 0.03) / 0.06) * (1 - smooth((u - 0.77) / 0.08));
      const cx = a.cx + (b.cx - a.cx) * go, cy = a.cy + (b.cy - a.cy) * go;
      return {
        in: line(u, [0, 0.2], [0.08, 1]), inWidth: 0.6, inField: 5, inOrder: 1, x: cx * 0.62 * on, y: cy * 0.62 * on, dist: 1.02 - 0.42 * on + 0.07 * Math.sin(q * Math.PI) * on - 0.1 * smooth((u - 0.86) / 0.14),
        yaw: 0.34 * Math.sin(q * 1.05 + 0.6) * on, pitch: 0.16 * Math.sin(q * 0.8 + 2) * on, roll: 0.05 * Math.sin(q * 0.7) * on, aperture: 0.25 * on + 0.05, relief: 1.1 + 0.35 * on, lang: i, lang2: j, mix: go, lit: 0.8 * on, tint: 0.62 * on,
        lightAngle: 2.6 - u * 3, rays: 0.25 + 0.2 * on, fade: line(u, [0, 0], [0.04, 1]), cap: i, capA: on * windowed(t, i ? 0 : -1, i < n - 1 ? 1 : 2, 0.14, 0.16), capT: t / 0.4, ...reveal(u, 0.84), ...glint(u, 0.88, 1),
      };
    },
  },
);
const NOWHERE: World = { stops: [{ lang: 0, x: 0, y: 0, depth: 0.5, w: 0.3, h: 0.06, cx: 0, cy: 0 }], eye: { lang: 0, x: 0, y: 0, depth: 0.5, w: 0.1, h: 0.02, cx: 0, cy: 0 }, span: 2.1, aspect: 0.8 };
/** Films for each section, in the order they are offered. */
export const WORD_FILMS = SEQUENCES.filter((s) => !s.world);
export const LANGUAGE_FILMS = ['tour', 'dive', 'arrival', 'chorus', 'constellation', 'shatter', 'monsoon', 'sculpture', 'dictation'].map((id) => SEQUENCES.find((s) => s.id === id)!);

export const sequence = (id: string) => SEQUENCES.find((s) => s.id === id) ?? SEQUENCES[0];
const tail = (c: FilmConfig) => (c.ending === 'hold' ? 0 : clamp((c.ending === 'loop' ? 2.4 : 3) / c.duration, 0.16, 0.34));
/** Seconds at which the big moments land. */
export const hitTimes = (c: FilmConfig) => ((s) => (typeof s.hits === 'function' ? s.hits(c.world ?? NOWHERE, c.duration * (1 - tail(c))) : s.hits))(sequence(c.sequence)).map((h) => h * (1 - tail(c)) * c.duration);

/** The film as a pure function of time: preview, scrubbing and export all call this. */
export function shotAt(t: number, c: FilmConfig, sound: Sound = { low: 0, high: 0 }): Shot {
  const q = clamp(t / c.duration), end = tail(c), u = Math.min(1, q / (1 - end)), s = sequence(c.sequence), w = c.world ?? NOWHERE, long = c.duration * (1 - end);
  const phase = q * Math.PI * 2 * Math.max(1, Math.round(c.duration / 13));
  let o: Shot = { ...REST, ...s.play(u, w, long) };
  if (end && q > 1 - end) {
    const e = (q - (1 - end)) / end;
    if (c.ending === 'loop') {
      const first = { ...REST, ...s.play(0, w, long) };
      // The opening is dark or scattered, so return there while the picture dips.
      o = mixShots({ ...o, outField: first.outField }, first, smooth(e)); o.capA = 0;
      o.inField = first.inField; o.inOrder = first.inOrder;
      o.fade = first.fade >= 1 ? 1 : 1 - smooth((e - 0.55) / 0.45);
    } else {
      o.out = e; o.outField = 6; o.outOrder = 4; o.outWidth = 0.5; o.spread = 1; o.swirl = 0.25; o.turb = 0.5;
      o.dist *= 1 - 0.1 * smooth(e); o.yaw += 0.12 * smooth(e); o.dust += e; o.bloom += 0.5 * Math.sin(e * Math.PI); o.fade *= 1 - smooth((e - 0.8) / 0.2);
    }
  }
  o.phase = phase;
  const k = c.camera, hand = 0.011 * k * (1 - o.dive);
  o.yaw = o.yaw * k + hand * (Math.sin(phase * 2 + 1) + 0.6 * Math.sin(phase * 5 + 2.2));
  o.pitch = o.pitch * k + hand * (Math.sin(phase * 3 + 0.4) + 0.5 * Math.sin(phase * 7 + 4));
  o.roll *= k;
  o.x += hand * 0.4 * Math.min(1, o.dist) * Math.sin(phase * 4 + 3);
  if (o.dive < 0.02 && !s.world) o.dist = Math.exp(Math.log(o.dist) * (0.35 + 0.65 * k));
  o.beat = sound.low * (1 - o.dive); o.treble = sound.high;
  o.bloom += sound.low * 0.7 + sound.high * 0.25; o.rays += sound.low * 0.5; o.dist *= 1 - sound.low * 0.018;
  return o;
}

/** The finished portrait at rest, used while styling. */
/** The artwork held perfectly still and square to the viewer, for looking around in. */
export const PLATE: Shot = { ...REST, breathe: 0, drift: 0, flat: 1, dust: 0, lightAngle: 1.9 };

export function restShot(time: number, lookX: number, lookY: number, sound: Sound = { low: 0, high: 0 }): Shot {
  const phase = time * 0.32;
  return { ...REST, phase, yaw: lookX * 0.3 + 0.03 * Math.sin(phase), pitch: lookY * 0.18 + 0.015 * Math.sin(phase * 1.7), lightAngle: 1.9 + lookX * 1.2 + 0.25 * Math.sin(phase * 0.8), beat: sound.low, bloom: 1 + sound.low * 0.6 };
}
