/** Turns the alpha of a drawn tile into a distance field, which stays crisp when it is enlarged. */
const INF = 1e12;
function pass(f: Float32Array, o: number, st: number, n: number, v: Uint16Array, z: Float32Array, t: Float32Array) {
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
export function distanceField(rgba: Uint8ClampedArray, w: number, h: number, spread: number): Uint8Array {
  const n = w * h, m = Math.max(w, h), a = new Float32Array(n), b = new Float32Array(n), out = new Uint8Array(n);
  const v = new Uint16Array(m), z = new Float32Array(m + 1), t = new Float32Array(m), far = 1e8;
  for (let i = 0; i < n; i++) {
    const c = rgba[i * 4 + 3] / 255;
    if (c === 0) { a[i] = far; b[i] = 0; } else if (c === 1) { a[i] = 0; b[i] = far; } else { const d = 0.5 - c; a[i] = d > 0 ? d * d : 0; b[i] = d < 0 ? d * d : 0; }
  }
  for (const g of [a, b]) { for (let x = 0; x < w; x++) pass(g, x, w, h, v, z, t); for (let y = 0; y < h; y++) pass(g, y * w, 1, w, v, z, t); }
  for (let i = 0; i < n; i++) out[i] = Math.max(0, Math.min(255, 255 * (0.5 - (Math.sqrt(a[i]) - Math.sqrt(b[i])) / (2 * spread))));
  return out;
}
