/** The smoothest route between two views (van Wijk and Nuij): it backs away far enough to see where it is going. */
export interface View { x: number; y: number; w: number }
export function zoomPath(a: View, b: View, rho = 1.25): { at: (t: number) => View; length: number } {
  const dx = b.x - a.x, dy = b.y - a.y, d2 = dx * dx + dy * dy, r2 = rho * rho;
  if (d2 < 1e-9) {
    const s = Math.log(b.w / a.w) / rho;
    return { length: Math.abs(s), at: (t) => ({ x: a.x + t * dx, y: a.y + t * dy, w: a.w * Math.exp(rho * t * s) }) };
  }
  const d = Math.sqrt(d2), b0 = (b.w * b.w - a.w * a.w + r2 * r2 * d2) / (2 * a.w * r2 * d), b1 = (b.w * b.w - a.w * a.w - r2 * r2 * d2) / (2 * b.w * r2 * d);
  const r0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0), r1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1), S = (r1 - r0) / rho;
  return { length: S, at: (t) => { const s = t * S, u = (a.w / (r2 * d)) * (Math.cosh(r0) * Math.tanh(rho * s + r0) - Math.sinh(r0)); return { x: a.x + u * dx, y: a.y + u * dy, w: (a.w * Math.cosh(r0)) / Math.cosh(rho * s + r0) }; } };
}
