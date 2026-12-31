import { mixShots, REST, type Shot } from './shot';

export type Ending = 'hold' | 'dissolve' | 'loop';
export interface FilmConfig { sequence: string; duration: number; ending: Ending; camera: number; hasSecret: boolean }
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
  seconds: number; hits: number[];
  play: (u: number) => Partial<Shot>;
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

export const sequence = (id: string) => SEQUENCES.find((s) => s.id === id) ?? SEQUENCES[0];
const tail = (c: FilmConfig) => (c.ending === 'hold' ? 0 : clamp((c.ending === 'loop' ? 2.4 : 3) / c.duration, 0.16, 0.34));
/** Seconds at which the big moments land. */
export const hitTimes = (c: FilmConfig) => sequence(c.sequence).hits.map((h) => h * (1 - tail(c)) * c.duration);

/** The film as a pure function of time: preview, scrubbing and export all call this. */
export function shotAt(t: number, c: FilmConfig, sound: Sound = { low: 0, high: 0 }): Shot {
  const q = clamp(t / c.duration), end = tail(c), u = Math.min(1, q / (1 - end)), s = sequence(c.sequence);
  const phase = q * Math.PI * 2 * Math.max(1, Math.round(c.duration / 13));
  let o: Shot = { ...REST, ...s.play(u) };
  if (end && q > 1 - end) {
    const e = (q - (1 - end)) / end;
    if (c.ending === 'loop') {
      const first = { ...REST, ...s.play(0) };
      // The opening is dark or scattered, so return there while the picture dips.
      o = mixShots({ ...o, outField: first.outField }, first, smooth(e));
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
  o.x += hand * 0.4 * Math.sin(phase * 4 + 3);
  if (o.dive < 0.02) o.dist = Math.exp(Math.log(o.dist) * (0.35 + 0.65 * k));
  o.beat = sound.low * (1 - o.dive); o.treble = sound.high;
  o.bloom += sound.low * 0.7 + sound.high * 0.25; o.rays += sound.low * 0.5; o.dist *= 1 - sound.low * 0.018;
  return o;
}

/** The finished portrait at rest, used while styling. */
export function restShot(time: number, lookX: number, lookY: number, sound: Sound = { low: 0, high: 0 }): Shot {
  const phase = time * 0.32;
  return { ...REST, phase, yaw: lookX * 0.3 + 0.03 * Math.sin(phase), pitch: lookY * 0.18 + 0.015 * Math.sin(phase * 1.7), lightAngle: 1.9 + lookX * 1.2 + 0.25 * Math.sin(phase * 0.8), beat: sound.low, bloom: 1 + sound.low * 0.6 };
}
