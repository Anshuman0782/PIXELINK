/** One instant of the film. Every value is a plain number, so any two shots can be blended. */
export interface Shot {
  // camera
  yaw: number; pitch: number; roll: number; dist: number; x: number; y: number; z: number; look: number; fov: number; dive: number; focusPull: number; aperture: number;
  // letters
  in: number; inWidth: number; inField: number; inOrder: number; out: number; outWidth: number; outField: number; outOrder: number;
  spread: number; swirl: number; turb: number; tumble: number; phase: number; breathe: number; ripple: number; rippleAmp: number; secret: number; alpha: number; relief: number;
  // light and picture
  photo: number; sweep: number; sweepAmp: number; lightAngle: number; relight: number; dust: number; bloom: number; rays: number; flash: number; jolt: number; fade: number; beat: number; treble: number;
}

export const REST: Shot = {
  yaw: 0, pitch: 0, roll: 0, dist: 1, x: 0, y: 0, z: 0, look: 0, fov: 30, dive: 0, focusPull: 0, aperture: 0,
  in: 1, inWidth: 0.4, inField: 0, inOrder: 1, out: 0, outWidth: 0.4, outField: 6, outOrder: 4,
  spread: 1, swirl: 0, turb: 0.3, tumble: 5, phase: 0, breathe: 0.35, ripple: 0, rippleAmp: 0, secret: 0, alpha: 1, relief: 1,
  photo: 0, sweep: -3, sweepAmp: 0, lightAngle: 2.2, relight: 1, dust: 1, bloom: 1, rays: 0.25, flash: 0, jolt: 0, fade: 1, beat: 0, treble: 0,
};

const DISCRETE = new Set<keyof Shot>(['inField', 'inOrder', 'outField', 'outOrder']);
export function mixShots(a: Shot, b: Shot, t: number): Shot {
  if (t <= 0) return a;
  if (t >= 1) return b;
  const o = { ...b };
  for (const k in a) { const n = k as keyof Shot; o[n] = DISCRETE.has(n) ? (t < 0.5 ? a[n] : b[n]) : a[n] + (b[n] - a[n]) * t; }
  return o;
}
