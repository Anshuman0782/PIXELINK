/** Original soundtracks, synthesised on the spot and cut to the film's big moments. No samples, no licences. */
export const SCORES = [
  { id: 'none', name: 'Silent' }, { id: 'drift', name: 'Drift' }, { id: 'pulse', name: 'Pulse' }, { id: 'glass', name: 'Glass' }, { id: 'upload', name: 'Your track' },
] as const;

const RATE = 48000;
const hz = (n: number) => 440 * 2 ** ((n - 69) / 12);

function rng(seed: number) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

export async function compose(kind: string, duration: number, hits: number[]): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.ceil(RATE * duration), RATE), r = rng(97);
  const out = ctx.createDynamicsCompressor();
  out.threshold.value = -14; out.ratio.value = 4; out.attack.value = 0.004; out.release.value = 0.22;
  const master = ctx.createGain();
  master.gain.setValueAtTime(0, 0); master.gain.linearRampToValueAtTime(0.85, 0.25);
  const fade = Math.min(1.6, duration * 0.18);
  master.gain.setValueAtTime(0.85, duration - fade); master.gain.linearRampToValueAtTime(0, duration - 0.02);
  out.connect(master).connect(ctx.destination);

  // A long hall, made from decaying noise.
  const ir = ctx.createBuffer(2, RATE * 3.2, RATE);
  for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); let lp = 0; for (let i = 0; i < d.length; i++) { const t = i / d.length; lp += (r() * 2 - 1 - lp) * (0.75 - 0.6 * t); d[i] = lp * (1 - t) ** 2.6; } }
  const hall = ctx.createConvolver(); hall.buffer = ir;
  const wet = ctx.createGain(); wet.gain.value = 0.55; hall.connect(wet).connect(out);
  const bus = (dry: number, send: number) => { const g = ctx.createGain(), a = ctx.createGain(), b = ctx.createGain(); a.gain.value = dry; b.gain.value = send; g.connect(a).connect(out); g.connect(b).connect(hall); return g; };
  const noise = ctx.createBuffer(1, RATE * 2, RATE);
  { const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = r() * 2 - 1; }

  const tone = (type: OscillatorType, f: number, at: number, len: number, peak: number, to: AudioNode, attack = 0.01, pan = 0, detune = 0) => {
    if (at >= duration) return;
    const o = ctx.createOscillator(), g = ctx.createGain(), p = ctx.createStereoPanner();
    o.type = type; o.frequency.value = f; o.detune.value = detune; p.pan.value = pan;
    g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(peak, at + attack); g.gain.exponentialRampToValueAtTime(0.0001, at + len);
    o.connect(g).connect(p).connect(to); o.start(at); o.stop(at + len + 0.05);
  };
  const impact = (at: number, amt: number) => {
    const to = bus(1, 0.5), o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(120, at); o.frequency.exponentialRampToValueAtTime(32, at + 0.5);
    g.gain.setValueAtTime(0.0001, at); g.gain.linearRampToValueAtTime(0.95 * amt, at + 0.008); g.gain.exponentialRampToValueAtTime(0.0001, at + 2.4);
    o.connect(g).connect(to); o.start(at); o.stop(at + 2.5);
    const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), ng = ctx.createGain();
    n.buffer = noise; f.type = 'lowpass'; f.frequency.setValueAtTime(3800, at); f.frequency.exponentialRampToValueAtTime(160, at + 1.1);
    ng.gain.setValueAtTime(0.26 * amt, at); ng.gain.exponentialRampToValueAtTime(0.0001, at + 1.4);
    n.connect(f).connect(ng).connect(to); n.start(at); n.stop(at + 1.5);
  };
  const riser = (from: number, to: number, amt: number) => {
    if (to - from < 0.4) return;
    const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    n.buffer = noise; n.loop = true; f.type = 'bandpass'; f.Q.value = 1.4;
    f.frequency.setValueAtTime(180, from); f.frequency.exponentialRampToValueAtTime(4200, to);
    g.gain.setValueAtTime(0.0001, from); g.gain.exponentialRampToValueAtTime(0.2 * amt, to - 0.03); g.gain.linearRampToValueAtTime(0.0001, to + 0.02);
    n.connect(f).connect(g).connect(bus(0.7, 0.6)); n.start(from); n.stop(to + 0.05);
  };

  const main = hits[hits.length - 1] ?? duration * 0.7;
  hits.forEach((h, i) => { impact(h, i === hits.length - 1 ? 1 : 0.6); riser(Math.max(0.05, h - (i === hits.length - 1 ? 2.6 : 1.4)), h, i === hits.length - 1 ? 1 : 0.55); });

  if (kind === 'drift') {
    // Slow chords: tension until the reveal, then a resolve.
    const chords = [[38, 57, 60, 65], [34, 58, 62, 65], [41, 57, 60, 67], [36, 55, 64, 67], [38, 57, 62, 66]];
    const span = main / 4, pad = bus(0.5, 0.7), lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.Q.value = 0.6; lp.frequency.setValueAtTime(320, 0); lp.frequency.exponentialRampToValueAtTime(1900, main); lp.frequency.exponentialRampToValueAtTime(700, duration);
    lp.connect(pad);
    chords.forEach((ch, i) => {
      const at = i * span, len = (i === 4 ? duration - main : span) + 1.6;
      ch.forEach((n, j) => { for (const d of [-7, 6]) {
        const o = ctx.createOscillator(), g = ctx.createGain(), p = ctx.createStereoPanner();
        o.type = j ? 'sawtooth' : 'triangle'; o.frequency.value = hz(n); o.detune.value = d + r() * 3; p.pan.value = j ? (d < 0 ? -0.6 : 0.6) : 0;
        g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(j ? 0.05 : 0.2, at + Math.min(1.4, span * 0.6)); g.gain.linearRampToValueAtTime(0, at + len);
        o.connect(g).connect(p).connect(j ? lp : pad); o.start(at); o.stop(at + len + 0.1);
      } });
    });
    const bell = bus(0.3, 0.9);
    for (let t = main; t < duration; t += 0.42) tone('sine', hz(74 + [0, 4, 7, 12, 16][(r() * 5) | 0]), t + r() * 0.1, 2, 0.07, bell, 0.005, r() * 1.6 - 0.8);
  } else if (kind === 'pulse') {
    // The tempo is nudged so that a downbeat lands exactly on the reveal.
    const beats = Math.max(4, Math.round((main * 112) / 60 / 4) * 4), b = main / beats;
    const drum = bus(1, 0.08), pluck = bus(0.45, 0.4), bass = bus(0.8, 0.05), hat = bus(0.5, 0.1);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 5; lp.frequency.setValueAtTime(300, 0); lp.frequency.exponentialRampToValueAtTime(3600, main); lp.connect(pluck);
    const roots = [45, 41, 48, 43], arp = [0, 7, 12, 15, 19, 15, 12, 7];
    for (let i = 0, t = 0; t < duration - 0.1; i++, t = i * b) {
      const root = roots[((i / 4) | 0) % 4], q = t / main, gap = i >= beats - 2 && i < beats;
      if (!gap && (i >= 4 || i % 4 === 0)) {
        const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(44, t + 0.12);
        g.gain.setValueAtTime(0.8, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32); o.connect(g).connect(drum); o.start(t); o.stop(t + 0.35);
      }
      for (let s = 0; s < 4; s++) {
        const at = t + (s * b) / 4;
        tone('sawtooth', hz(root + 12 + arp[(i * 4 + s) % 8]), at, 0.24, 0.13, lp, 0.004, ((s % 2) * 2 - 1) * 0.4);
        if (s && !gap) tone('triangle', hz(root - 12), at, b * 0.24, 0.3, bass, 0.01);
        if (q > 0.45 || s === 2) {
          const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); n.buffer = noise; f.type = 'highpass'; f.frequency.value = 7500;
          g.gain.setValueAtTime(s === 2 ? 0.14 : 0.05, at); g.gain.exponentialRampToValueAtTime(0.0001, at + (s === 2 ? 0.11 : 0.04)); n.connect(f).connect(g).connect(hat); n.start(at, r()); n.stop(at + 0.13);
        }
      }
      if (i % 2 === 1 && q > 0.45 && !gap) { const n = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain(); n.buffer = noise; f.type = 'bandpass'; f.frequency.value = 1700; g.gain.setValueAtTime(0.4, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.17); n.connect(f).connect(g).connect(bus(0.8, 0.25)); n.start(t, r()); n.stop(t + 0.2); }
    }
  } else if (kind === 'glass') {
    const bell = bus(0.4, 0.9), scale = [64, 67, 69, 71, 74, 76, 79, 81, 83, 86];
    for (let t = 0.1; t < duration - 0.3;) {
      const q = t < main ? t / main : 0.55, n = scale[Math.min(9, (r() * (4 + q * 6)) | 0)], pan = r() * 1.6 - 0.8, v = 0.07 + 0.08 * q;
      tone('sine', hz(n), t, 2.6, v, bell, 0.003, pan); tone('sine', hz(n) * 2.756, t, 1.1, v * 0.35, bell, 0.002, pan); tone('sine', hz(n) * 5.404, t, 0.5, v * 0.18, bell, 0.002, pan);
      t += 0.5 - 0.38 * q * q + r() * 0.12;
    }
    const low = bus(0.5, 0.4);
    [40, 47].forEach((n, j) => tone('triangle', hz(n), 0, duration, 0.16 - j * 0.06, low, 2));
    tone('triangle', hz(45), main, duration - main + 0.1, 0.2, low, 0.4);
  }
  return ctx.startRendering();
}

/** Fits an uploaded track to the film: starts at `offset`, fades at the end. */
export async function fit(track: AudioBuffer, duration: number, offset: number): Promise<AudioBuffer> {
  const ctx = new OfflineAudioContext(2, Math.ceil(RATE * duration), RATE), s = ctx.createBufferSource(), g = ctx.createGain();
  s.buffer = track; s.loop = track.duration - offset < duration;
  g.gain.setValueAtTime(0, 0); g.gain.linearRampToValueAtTime(0.9, 0.06);
  g.gain.setValueAtTime(0.9, Math.max(0.1, duration - 1.2)); g.gain.linearRampToValueAtTime(0, duration - 0.02);
  s.connect(g).connect(ctx.destination); s.start(0, offset);
  return ctx.startRendering();
}

/** Loudness of the lows and highs over time, read by the picture. */
export class Envelope {
  static RATE = 60;
  private low: Float32Array; private high: Float32Array;
  constructor(b: AudioBuffer) {
    const a = b.getChannelData(0), c = b.numberOfChannels > 1 ? b.getChannelData(1) : a, hop = b.sampleRate / Envelope.RATE, n = Math.ceil(a.length / hop);
    this.low = new Float32Array(n); this.high = new Float32Array(n);
    const kl = 1 - Math.exp((-2 * Math.PI * 130) / b.sampleRate), kh = 1 - Math.exp((-2 * Math.PI * 3000) / b.sampleRate);
    let l = 0, h = 0, el = 0, eh = 0, f = 0;
    for (let i = 0; i < a.length; i++) {
      const x = (a[i] + c[i]) / 2; l += (x - l) * kl; h += (x - h) * kh;
      el += l * l; eh += (x - h) ** 2;
      if (i >= (f + 1) * hop - 1 && f < n) { this.low[f] = Math.sqrt(el / hop); this.high[f] = Math.sqrt(eh / hop); el = eh = 0; f++; }
    }
    // Keep the attacks: subtract the slow-moving level, then let each peak ring out.
    for (const e of [this.low, this.high]) {
      let slow = 0, held = 0, max = 1e-4;
      for (let i = 0; i < n; i++) { slow += (e[i] - slow) * 0.045; const p = Math.max(0, e[i] - slow * 0.85); held = Math.max(p, held * 0.86); e[i] = held; max = Math.max(max, held); }
      for (let i = 0; i < n; i++) e[i] = Math.min(1, e[i] / max) ** 1.2;
    }
  }
  at(t: number) {
    const f = Math.max(0, Math.min(this.low.length - 1.001, t * Envelope.RATE)), i = f | 0, k = f - i, j = Math.min(this.low.length - 1, i + 1);
    return { low: this.low[i] * (1 - k) + this.low[j] * k, high: this.high[i] * (1 - k) + this.high[j] * k };
  }
}

/** Plays a prepared soundtrack in step with the preview. */
export class Player {
  private ctx: AudioContext | null = null; private src: AudioBufferSourceNode | null = null; private gain: GainNode | null = null;
  buffer: AudioBuffer | null = null;
  private make() { if (!this.ctx) { this.ctx = new AudioContext(); this.gain = this.ctx.createGain(); this.gain.connect(this.ctx.destination); } return this.ctx; }
  decode(d: ArrayBuffer) { return this.make().decodeAudioData(d); }
  start(at: number, volume: number) {
    this.stop();
    if (!this.buffer || at >= this.buffer.duration) return;
    const c = this.make();
    void c.resume();
    this.gain!.gain.value = volume;
    this.src = c.createBufferSource(); this.src.buffer = this.buffer; this.src.connect(this.gain!); this.src.start(0, at);
  }
  set volume(v: number) { if (this.gain) this.gain.gain.value = v; }
  stop() { try { this.src?.stop(); } catch { /* already ended */ } this.src?.disconnect(); this.src = null; }
}
