import { analyze, applyDepth, autoFraming, crop, cropMap, decodeImage, frameRect, type Analysis } from './engine/analyze';
import { buildAtlas, FONTS, graphemes, isEmoji, type Atlas } from './engine/atlas';
import { layout } from './engine/layout';
import { mosaic, type Mosaic } from './engine/mosaic';
import { regions, type Regions } from './engine/regions';
import { buildTiles, type TileAtlas } from './engine/tiles';
import { Fine } from './engine/fine';
import { drawCaption } from './engine/caption';
import { zoomPath } from './engine/zoompath';
import { language } from './translate/languages';
import { known, PHRASES } from './translate/phrases';
import { Renderer, type Gate, type Interaction } from './engine/renderer';
import { hitTimes, PLATE, restShot, sequence, shotAt, type FilmConfig } from './engine/sequences';
import { mixShots, REST, type Shot } from './engine/shot';
import { readDepth, readFace, type FaceData } from './engine/vision';
import { compose, Envelope, fit, Player } from './audio/score';
import { countFor, DEFAULTS, STYLES, withStyle, wordsFor, type Settings } from './state';

export const FALLBACK_TEXT = 'Every face is a story told in small letters';
export const SAMPLES = [
  { id: 'pearl', name: 'Girl with a Pearl Earring, Johannes Vermeer' },
  { id: 'gogh', name: 'Self-portrait, Vincent van Gogh' },
  { id: 'lincoln', name: 'Abraham Lincoln, photographed in 1863 by Alexander Gardner' },
];
interface Source { photo: HTMLCanvasElement; face: FaceData | null; depth: { data: Float32Array; w: number; h: number } | null }
type Mode = 'rest' | 'film';
type Thumb = { canvas: HTMLCanvasElement; shot: () => Shot; w: number; h: number; look?: Settings };

const ATLAS: (keyof Settings)[] = ['text', 'secret', 'caps', 'font', 'lines', 'langs'];
const LAYOUT: (keyof Settings)[] = ['density', 'faceDetail', 'tracking', 'leading', 'wordGap', 'weave'];
export type Section = 'words' | 'languages';
/** One word of the artwork, as the pointer finds it. */
export interface Found { index: number; word: string; code: string; line: string; x: number; y: number; hw: number; hh: number }
export const MAX_ZOOM = 90;
const SOUND: (keyof Settings)[] = ['score', 'sequence', 'duration', 'ending'];
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

/** Owns the portrait, the clock and the canvas. The interface only sets values on it. */
export class Studio {
  readonly renderer: Renderer;
  settings: Settings = { ...DEFAULTS };
  framing = 0;
  mode: Mode = 'rest';
  playing = false;
  /** Film position in seconds. */
  time = 0;
  compare: number | null = null;
  gate: Gate = { x: 0, y: 0, w: 1, h: 1 };
  dim = 0;
  busy = false;
  ready = false;
  readonly player = new Player();
  onStatus: (text: string, progress?: number) => void = () => {};
  onTick: () => void = () => {};
  onContent: () => void = () => {};

  section: Section = 'words';
  /** The part of the artwork on screen: centre in world units, and magnification. */
  view = { x: 0, y: 0, z: 1 }; private goal = { x: 0, y: 0, z: 1 };
  private flight: { at: (t: number) => { x: number; y: number; w: number }; from: number; for: number } | null = null;
  private tiles: TileAtlas | null = null; private piece: Mosaic | null = null; private areas: { of: Analysis; n: number; map: Regions } | null = null;
  private fine: Fine | null = null; private sharpAt = 0; private sharpTimer = 0;
  private pick = -1; private pickAmt = 0; private glow = { lang: 0, amt: 0, want: 0 };

  private src: Source | null = null;
  private art: Analysis | null = null;
  private atlas: Atlas | null = null;
  private track: AudioBuffer | null = null; trackName = ''; trackOffset = 0;
  private envelope: Envelope | null = null; private soundKey = '';
  private atlasJob = 0; private loadJob = 0;
  private css: [number, number] = [1, 1];
  private scale = 1; private economy = false; private tick = 0; private cost = 16; private slow = 0; private fast = 0;
  private last = 0; private restTime = 0;
  private held = false; private develop = -1; private developFor = 3.2;
  private from: Shot | null = null; private fromAt = 0;
  private now: Shot = REST;
  private want: [number, number, number, number] = [0, 0, 0, 0]; private ptr: [number, number, number, number] = [0, 0, 0, 0];
  private lean: [number, number] = [0, 0]; private leanTo: [number, number] = [0, 0];
  private shocks: [number, number, number, number][] = [];
  private thumbs: Thumb[] = [];
  private dirty = true;
  private layoutQueued = false; private atlasTimer = 0; private soundTimer = 0; private frameTimer = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new Renderer(canvas);
    this.renderer.setLook(this.settings);
    requestAnimationFrame(this.loop);
  }

  get film(): FilmConfig { const s = this.settings; return { sequence: s.sequence, duration: s.duration, ending: s.ending, camera: s.camera, hasSecret: true, world: this.worldFor(this.gate.w / this.gate.h) }; }
  private worldFor(aspect: number) { return this.section === 'languages' && this.piece ? { stops: this.piece.stops, eye: this.piece.eye, span: this.renderer.span(aspect), aspect } : undefined; }
  get aspect() { return this.art?.aspect ?? 0.8; }
  get hasEmoji() { return graphemes(this.settings.text).some(isEmoji); }
  get duration() { return this.settings.duration; }

  // ---------- photo ----------

  async open(source: Blob | string, animate = true) {
    const id = ++this.loadJob;
    this.busy = true;
    try {
      const sample = typeof source === 'string';
      this.onStatus('Opening the photo');
      let blob: Blob;
      if (sample) { const r = await fetch(`samples/${source}.webp`); if (!r.ok) throw new Error('sample missing'); blob = await r.blob(); } else blob = source;
      const photo = await decodeImage(blob);
      if (id !== this.loadJob) return;
      if (!sample && this.atlas) { // show the photograph straight away while it is being read
        this.pause(); this.mode = 'rest'; this.compare = null; this.from = null; this.develop = 0; this.held = true;
        this.src = { photo, face: null, depth: null }; this.framing = 0; this.reframe();
      }
      let src: Source;
      if (sample) src = { photo, ...(await readBaked(source)) };
      else {
        this.onStatus('Finding the face');
        await new Promise((r) => setTimeout(r, 30));
        src = { photo, face: await readFace(photo), depth: null };
      }
      if (id !== this.loadJob) return;
      this.src = src;
      this.framing = autoFraming(photo.width / photo.height, src.face);
      this.compare = null;
      this.onStatus('Setting the type');
      this.reframe();
      await this.rebuildAtlas();
      if (id !== this.loadJob) return;
      this.ready = true;
      if (animate) { this.mode = 'rest'; this.playing = false; this.player.stop(); this.develop = 0; this.held = false; this.from = null; }
      this.onContent();
      this.onStatus('');
      if (!sample) void this.deepen(id, src);
    } finally { if (id === this.loadJob) this.busy = false; }
  }

  /** Real depth arrives a few seconds later and is blended in without stopping anything. */
  private async deepen(id: number, src: Source) {
    try {
      const d = await readDepth(src.photo, (p) => { if (id === this.loadJob) this.onStatus(p < 1 ? 'Loading the depth model' : 'Sculpting in 3D', p < 1 ? p : undefined); });
      if (!d || id !== this.loadJob) return;
      src.depth = d;
      this.reframe(); this.relayout(); this.onContent(); this.onStatus('');
    } catch (e) { console.warn('Depth estimate skipped, using the simple relief.', e); if (id === this.loadJob) this.onStatus(''); }
  }

  private reframe() {
    const s = this.src;
    if (!s) return;
    const rect = frameRect(s.photo.width / s.photo.height, s.face, this.framing);
    this.art = analyze(...crop(s.photo, s.face, rect));
    if (s.depth) { const d = cropMap(s.depth.data, s.depth.w, s.depth.h, rect); applyDepth(this.art, d.data, d.w, d.h); }
    this.renderer.setPhoto(this.art);
    this.dirty = true;
  }

  setFraming(v: number) {
    this.framing = v;
    clearTimeout(this.frameTimer);
    this.frameTimer = window.setTimeout(() => { this.reframe(); this.relayout(); this.onContent(); }, 70);
  }

  // ---------- settings ----------

  /** Moves between the two sections. Each keeps its own words, look and film. */
  async enter(section: Section, settings: Settings) {
    if (section === this.section && settings === this.settings) return;
    this.pause(); this.mode = 'rest'; this.time = 0; this.compare = null; this.from = null; this.unpick(); this.light(null);
    this.section = section; this.settings = settings; this.soundKey = '';
    this.view = { x: 0, y: 0, z: 1 }; this.goal = { ...this.view }; this.flight = null;
    this.renderer.setLook(settings); clearTimeout(this.atlasTimer);
    if (this.src) { this.held = true; this.develop = 0; await this.rebuildAtlas(); this.held = false; this.onContent(); }
  }

  set(patch: Partial<Settings>) {
    const old = this.settings;
    this.settings = { ...old, ...patch };
    const changed = (k: (keyof Settings)[]) => k.some((n) => old[n] !== this.settings[n]);
    this.renderer.setLook(this.settings);
    if (changed(ATLAS)) { clearTimeout(this.atlasTimer); this.atlasTimer = window.setTimeout(() => void this.rebuildAtlas().then(this.onContent), 140); }
    else if (changed(LAYOUT)) this.queueLayout();
    if (changed(SOUND)) { this.soundKey = ''; clearTimeout(this.soundTimer); this.soundTimer = window.setTimeout(() => void this.prepareSound(), 200); }
    if (old.volume !== this.settings.volume) this.player.volume = this.settings.volume;
    this.time = Math.min(this.time, this.settings.duration);
    this.dirty = true;
  }

  /** The line inside the eye: the user's own, or the opening words of the text. */
  private hidden() { return this.settings.secret.trim() || this.words().split(/\s+/).slice(0, 3).join(' ').slice(0, 24); }
  private words() { const s = this.settings, t = s.text.trim() || FALLBACK_TEXT; return s.caps ? t.toLocaleUpperCase() : t; }

  private async rebuildAtlas() {
    const id = ++this.atlasJob, s = this.settings, font = FONTS.find((f) => f.id === s.font) ?? FONTS[0];
    if (this.section === 'languages') {
      const spare = known(PHRASES[0], 'en')!, lines = s.langs.map((code) => ({ code, text: s.lines[code] || (Object.keys(s.lines).length ? '' : spare[code]) })).filter((l) => l.text);
      const tiles = await buildTiles(lines.length ? lines : [{ code: 'en', text: PHRASES[0] }], font, s.caps);
      if (id !== this.atlasJob) return;
      this.tiles = tiles; this.fine = new Fine(this.renderer.gl, tiles); this.fine.onReady = () => { this.dirty = true; };
      this.renderer.setTiles(tiles, this.fine); this.renderer.clearCaptions();
      this.renderer.captionArt = (i, w, h) => { const g = tiles.tongues[Math.min(i, tiles.tongues.length - 1)], l = language(g.code); return drawCaption({ title: l.native, name: l.name, line: g.line, family: g.family, code: g.code, rtl: g.rtl }, w, h, this.settings.light, this.settings.accent); };
      this.unpick(); this.relayout();
      return;
    }
    this.renderer.captionArt = null; this.fine = null; this.piece = null;
    const atlas = await buildAtlas([...graphemes(this.words()), ...graphemes(this.hidden())], font);
    if (id !== this.atlasJob) return;
    this.atlas = atlas;
    this.renderer.setAtlas(atlas);
    this.relayout();
  }

  private queueLayout() {
    if (this.layoutQueued) return;
    this.layoutQueued = true;
    requestAnimationFrame(() => { this.layoutQueued = false; this.relayout(); });
  }

  private relayout() {
    if (this.section === 'languages') {
      if (!this.art || !this.tiles) return;
      const s = this.settings, n = this.tiles.tongues.length;
      if (this.areas?.of !== this.art || this.areas.n !== n) this.areas = { of: this.art, n, map: regions(this.art, n) };
      this.piece = mosaic(this.art, this.tiles, this.areas.map, { count: wordsFor(s.density), faceDetail: s.faceDetail, leading: s.leading, wordGap: s.wordGap, weave: s.weave });
      this.renderer.setLayout(this.piece); this.unpick(); this.sharpAt = 0; this.dirty = true;
      return;
    }
    if (!this.art || !this.atlas || !this.atlas.glyphs.size) return;
    const s = this.settings;
    this.renderer.setLayout(layout(this.art, this.atlas, { text: this.words(), secret: this.hidden(), count: countFor(s.density), faceDetail: s.faceDetail, tracking: s.tracking, leading: s.leading, wordGap: s.wordGap }));
    this.dirty = true;
  }

  // ---------- sound ----------

  async useTrack(file: File) {
    this.track = await this.player.decode(await file.arrayBuffer());
    this.trackName = file.name; this.trackOffset = 0; this.soundKey = '';
    if (this.settings.score === 'upload') await this.prepareSound(); else this.set({ score: 'upload' });
  }
  get trackLength() { return this.track?.duration ?? 0; }
  setTrackOffset(v: number) { this.trackOffset = v; this.soundKey = ''; clearTimeout(this.soundTimer); this.soundTimer = window.setTimeout(() => void this.prepareSound(), 200); }

  /** Builds the soundtrack for the current film if needed; preview and export share it. */
  prepareSound(): Promise<void> {
    const key = this.soundName();
    if (key === this.soundKey) return Promise.resolve();
    if (this.soundPending?.key === key) return this.soundPending.done;
    const done = this.buildSound(key).finally(() => { if (this.soundPending?.done === done) this.soundPending = null; });
    this.soundPending = { key, done };
    return done;
  }
  private soundName() { const s = this.settings; return [s.score, s.sequence, s.duration, s.ending, this.trackName, this.trackOffset].join('|'); }
  private soundPending: { key: string; done: Promise<void> } | null = null;
  private async buildSound(key: string): Promise<void> {
    const s = this.settings;
    let b: AudioBuffer | null = null;
    if (s.score === 'upload') b = this.track ? await fit(this.track, s.duration, this.trackOffset) : null;
    else if (s.score !== 'none') b = await compose(s.score, s.duration, hitTimes(this.film));
    if (key !== this.soundName()) return this.prepareSound(); // the film changed meanwhile
    this.soundKey = key;
    this.player.buffer = b;
    this.envelope = b ? new Envelope(b) : null;
    if (this.playing && this.mode === 'film') this.player.start(this.time, s.volume);
  }

  soundAt(t: number) {
    const e = this.envelope?.at(t), k = this.settings.react;
    return e ? { low: e.low * k, high: e.high * k } : { low: 0, high: 0 };
  }
  filmShot = (t: number): Shot => { const s = shotAt(t, this.film, this.soundAt(t)); return this.settings.captions ? s : { ...s, capA: 0 }; };

  // ---------- transport ----------

  private blendFrom() { this.from = this.now; this.fromAt = performance.now(); this.dirty = true; }

  play(at = this.time) {
    if (!this.ready) return;
    this.unpick(); this.light(null);
    this.develop = -1;
    this.compare = null;
    if (at >= this.duration - 0.05) at = 0;
    this.mode = 'film'; this.playing = true; this.time = at; this.from = null;
    void this.prepareSound().then(() => { if (this.playing) this.player.start(this.time, this.settings.volume); });
  }
  pause() { this.playing = false; this.player.stop(); this.dirty = true; }
  seek(t: number) { this.pause(); this.develop = -1; this.compare = null; this.mode = 'film'; this.time = Math.min(this.duration, Math.max(0, t)); this.from = null; this.dirty = true; }
  rest() { if (this.mode === 'rest') return; this.view = { x: 0, y: 0, z: 1 }; this.goal = { ...this.view }; this.flight = null; this.pause(); this.mode = 'rest'; this.blendFrom(); }
  setCompare(v: number | null) { if (v !== null) this.rest(); this.compare = v; this.dirty = true; }

  // ---------- looking around ----------

  get zoom() { return this.view.z; }
  get wordCount() { return this.piece?.n ?? 0; }
  /** World units per screen pixel at the current magnification. */
  private unit(z = this.goal.z) { return this.renderer.span(this.gate.w / this.gate.h) / this.gate.h / z; }
  private aim(x: number, y: number, z: number) {
    const k = Math.min(MAX_ZOOM, Math.max(1, z)), a = this.aspect, room = 1 - 1 / k;
    this.goal = { z: k, x: Math.max(-a * room - 0.02 * room, Math.min(a * room + 0.02 * room, x)), y: Math.max(-room * 1.02, Math.min(room * 1.02, y)) };
    this.flight = null; this.dirty = true;
  }
  /** Magnifies around a point on screen, which stays under the pointer. */
  zoomAt(x: number, y: number, by: number) {
    if (this.mode === 'film') this.rest();
    const g = this.goal, dx = x - this.gate.x - this.gate.w / 2, dy = -(y - this.gate.y - this.gate.h / 2), z = Math.min(MAX_ZOOM, Math.max(1, g.z * by)), u0 = this.unit(g.z), u1 = this.unit(z);
    this.aim(g.x + dx * (u0 - u1), g.y + dy * (u0 - u1), z);
  }
  panBy(dx: number, dy: number) { const u = this.unit(); this.aim(this.goal.x - dx * u, this.goal.y + dy * u, this.goal.z); }
  /** Glides to a view, backing away first when it is far. */
  flyTo(x: number, y: number, z: number) {
    if (this.mode === 'film') this.rest();
    const from = { x: this.view.x, y: this.view.y, w: 2.4 / this.view.z };
    this.aim(x, y, z);
    const p = zoomPath(from, { x: this.goal.x, y: this.goal.y, w: 2.4 / this.goal.z });
    this.flight = { at: p.at, from: performance.now(), for: Math.min(2400, 420 + p.length * 330) };
  }
  fit() { this.flyTo(0, 0, 1); }

  /** The word at a point on screen, if there is one. */
  find(x: number, y: number, slack = 3): Found | null {
    if (!this.piece || !this.tiles || this.mode !== 'rest' || this.develop >= 0) return null;
    const i = this.renderer.hit(x, y, this.css[0], this.css[1], slack / (this.gate.h / 2));
    return i < 0 ? null : this.describe(i);
  }
  private describe(i: number): Found {
    const t = this.tiles!.tiles[this.piece!.word![i]], g = this.tiles!.tongues[t.lang], [x, y, hw, hh] = this.renderer.place(i, this.css[0], this.css[1]);
    return { index: i, word: t.text, code: g.code, line: g.line, x, y, hw, hh };
  }
  /** Marks a word; the rest of the picture steps back a little. */
  mark(f: Found | null) { if (f) this.pick = f.index; this.pickWant = f ? 1 : 0; this.dirty = true; }
  private pickWant = 0;
  private unpick() { this.pick = -1; this.pickAmt = this.pickWant = 0; }
  marked(): Found | null { return this.pick >= 0 && this.pickWant ? this.describe(this.pick) : null; }
  flyToWord(f: Found) { const q = f.index * 4, p = this.piece!, w = p.size[q] * 2, h = p.size[q + 1] * 2, span = this.renderer.span(this.gate.w / this.gate.h); this.flyTo(p.home[q], p.home[q + 1], Math.min(span * (this.gate.w / this.gate.h) / (w / 0.55), span / (h / 0.24))); }
  /** Lights one language and lets the others fall dark; null brings them all back. */
  light(code: string | null) {
    const i = code === null || !this.tiles ? -1 : this.tiles.tongues.findIndex((g) => g.code === code);
    if (i >= 0) this.glow.lang = i;
    this.glow.want = i >= 0 ? 1 : 0; this.dirty = true;
  }
  /** Travels to the area a language fills. */
  visit(code: string) {
    const i = this.tiles?.tongues.findIndex((g) => g.code === code) ?? -1;
    if (i < 0 || !this.piece) return;
    const s = this.piece.stops[i]; this.flyTo(s.cx * 0.4 + s.x * 0.6, s.cy * 0.4 + s.y * 0.6, 3.4);
  }
  /** Moves the view and the highlights; true while anything is still in motion. */
  private settle(dt: number) {
    const v = this.view, g = this.goal, k = 1 - Math.exp(-dt * 13);
    let moving = false;
    if (this.flight) {
      const t = Math.min(1, (performance.now() - this.flight.from) / this.flight.for), p = this.flight.at(ease(t));
      this.view = { x: p.x, y: p.y, z: 2.4 / p.w }; moving = true;
      if (t >= 1) { this.view = { ...g }; this.flight = null; }
    } else if (v.x !== g.x || v.y !== g.y || v.z !== g.z) {
      moving = true;
      // Blend the scale and the centre together, so the point being zoomed at does not swim.
      const z = Math.exp(Math.log(v.z) + (Math.log(g.z) - Math.log(v.z)) * k), a = Math.abs(g.z - v.z) < 1e-4 * g.z ? k : (1 / v.z - 1 / z) / (1 / v.z - 1 / g.z);
      this.view = { z, x: v.x + (g.x - v.x) * a, y: v.y + (g.y - v.y) * a };
      if (Math.abs(g.z / z - 1) < 4e-4 && Math.hypot(g.x - this.view.x, g.y - this.view.y) * z < 4e-4) this.view = { ...g };
    }
    for (const [o, key, want, rate] of [[this, 'pickAmt', this.pickWant, 12], [this.glow, 'amt', this.glow.want, 6]] as [Record<string, number>, string, number, number][]) {
      if (o[key] === want) continue;
      moving = true; o[key] += (want - o[key]) * (1 - Math.exp(-dt * rate));
      if (Math.abs(o[key] - want) < 0.004) o[key] = want;
    }
    return moving;
  }
  /** Fetches sharp tiles for the words that are large on screen. */
  private sharpen(s: Shot, now: number) {
    if (!this.fine) return;
    if (this.fine.busy || now < this.sharpAt) { clearTimeout(this.sharpTimer); this.sharpTimer = window.setTimeout(() => { this.dirty = true; }, 180); return; }
    this.sharpAt = now + 160;
    const k = Math.min(devicePixelRatio || 1, 2);
    void this.renderer.sharpen(this.renderer.large(s, this.gate.w * k, this.gate.h * k, this.tiles!.inner * 0.8));
  }
  /** Makes sure every word that will be large in this frame is drawn from a sharp tile. Used while exporting. */
  async sharpFor(shots: Shot[], w: number, h: number) {
    if (!this.fine || !this.tiles) return;
    const need = new Map<number, number>();
    for (const s of shots) this.renderer.large(s, w, h, this.tiles.inner * 0.8, need);
    await this.renderer.sharpen(need);
  }

  // ---------- pointer ----------

  private world(x: number, y: number) { return this.renderer.pick(x, y, this.css[0], this.css[1]); }
  point(x: number, y: number, on: boolean) {
    this.leanTo = on ? [((x - this.gate.x) / this.gate.w - 0.5) * 2, ((y - this.gate.y) / this.gate.h - 0.5) * 2] : [0, 0];
    this.leanTo = this.leanTo.map((v) => Math.max(-1.2, Math.min(1.2, v))) as [number, number];
    if (on && this.ready) { const [a, b] = this.world(x, y); this.want = [a, b, 0.2 / this.view.z, this.section === 'words' ? 1 : 0]; } else this.want[3] = 0;
  }
  burst(x: number, y: number) { if (this.section === 'words' && this.ready && this.compare === null) { const [a, b] = this.world(x, y); this.shocks.unshift([a, b, 0, 0.34 / this.view.z ** 0.7]); this.shocks.length = Math.min(3, this.shocks.length); } }

  // ---------- picture ----------

  resize(w: number, h: number) { this.css = [w, h]; this.dirty = true; }

  queueThumbs(list: Thumb[]) { this.thumbs = list; }
  stripThumbs(cs: HTMLCanvasElement[], w: number, h: number): Thumb[] {
    return cs.map((canvas, i) => ({ canvas, w, h, shot: () => ({ ...shotAt(((i + 0.5) / cs.length) * this.duration, this.film), capA: 0 }) }));
  }
  styleThumbs(cs: HTMLCanvasElement[], w: number, h: number): Thumb[] {
    return cs.map((canvas, i) => ({ canvas, w, h, look: withStyle(this.settings, STYLES[i].id), shot: () => ({ ...(this.section === 'words' ? REST : PLATE), dist: 0.62, look: 1 }) }));
  }
  sequenceThumbs(cs: HTMLCanvasElement[], ids: string[], w: number, h: number): Thumb[] {
    const at: Record<string, number> = { constellation: 0.3, shatter: 0.27, iris: 0.36, ribbons: 0.32, monsoon: 0.42, dictation: 0.3, sculpture: 0.3, tour: 0.44, dive: 0.3, arrival: 0.42, chorus: 0.4 };
    return cs.map((canvas, i) => ({ canvas, w, h, shot: () => shotAt((at[ids[i]] ?? 0.4) * 10, { sequence: ids[i], duration: 10, ending: 'hold', camera: 1, hasSecret: true, world: this.worldFor(w / h) }) }));
  }

  private compose(dt: number): Shot {
    this.restTime += dt;
    for (let i = 0; i < 2; i++) this.lean[i] += (this.leanTo[i] - this.lean[i]) * Math.min(1, dt * 3.5);
    let s: Shot;
    if (this.mode === 'film') s = this.filmShot(this.time);
    else {
      const v = this.view, near = 1 / v.z;
      if (this.section === 'languages') s = PLATE;
      else if (this.compare !== null) s = { ...REST, relief: 0, relight: 0, breathe: 0 };
      else { s = restShot(this.restTime, this.lean[0] * near, this.lean[1] * near); if (v.z > 1) s = { ...s, yaw: s.yaw * near, pitch: s.pitch * near, breathe: s.breathe * near * near, drift: near * near, flat: 1 - near * near }; }
      s = { ...s, x: v.x, y: v.y, dist: near, dust: s.dust * near, lang: this.glow.lang, lang2: this.glow.lang, lit: this.glow.amt * 0.8, tint: this.glow.amt * 0.3 };
    }
    if (this.develop >= 0) {
      // First look at a new photo: it stays a photograph for a breath, then turns to letters.
      if (!this.held) this.develop += dt;
      const q = Math.min(1, Math.max(0, (this.develop - 0.55) / this.developFor)), e = ease(q);
      s = { ...s, photo: 1, in: q, inWidth: 0.3, inField: 5, inOrder: this.section === 'words' ? 1 : 8, relief: s.relief * e, relight: s.relight * e, yaw: s.yaw * e, pitch: s.pitch * e, dist: s.dist * (1 - 0.07 * Math.sin(Math.PI * q)), rays: s.rays + 0.8 * Math.sin(Math.PI * q), sweep: -1.9 + 3.8 * Math.max(0, (q - 0.7) / 0.3), flash: this.held ? 0 : 0.8 * Math.exp(-this.develop * 8), sweepAmp: q > 0.7 ? Math.sin((Math.PI * (q - 0.7)) / 0.3) : 0 };
      if (q >= 1) this.develop = -1;
    }
    if (this.from) {
      const k = (performance.now() - this.fromAt) / 1100;
      if (k >= 1) this.from = null; else s = mixShots(this.from, s, ease(k));
    }
    return s;
  }

  private loop = (t: number) => {
    requestAnimationFrame(this.loop);
    const dt = Math.min(0.1, (t - this.last) / 1000 || 0.016);
    if (t - this.last > 400) this.cost = Math.min(this.cost, 28); // a background tab, not a slow computer
    this.last = t;
    if (this.busyExport || document.hidden) return;
    if (this.playing) {
      this.time += dt;
      if (this.time >= this.duration) { this.time = 0; if (this.player.buffer) this.player.start(0, this.settings.volume); }
    }
    if (!this.ready) return;
    const moving = this.settle(dt);
    const still = !this.playing && !this.from && (this.mode === 'film' || (this.section === 'languages' && !moving && this.develop < 0));
    if (still && !this.dirty && !this.thumbs.length) return;
    this.dirty = false;
    this.pace(dt, still);

    // Thumbnails wait their turn while something is moving.
    const lively = this.playing || this.develop >= 0 || !!this.from, job = !lively || ++this.tick % 4 === 0 ? this.thumbs.shift() : undefined;
    if (job && this.renderer.canvas.width >= job.w && this.renderer.canvas.height >= job.h) {
      if (job.look) this.renderer.setLook(job.look);
      this.renderer.frame([job.shot()], job.w, job.h, { x: 0, y: 0, w: job.w, h: job.h }, { thumb: true });
      this.renderer.grab(job.canvas, job.w, job.h);
      if (job.look) this.renderer.setLook(this.settings);
    }

    for (let i = 0; i < 4; i++) this.ptr[i] += (this.want[i] - this.ptr[i]) * Math.min(1, dt * (i === 3 ? 4 : 14));
    this.shocks.forEach((s) => (s[2] += dt)); this.shocks = this.shocks.filter((s) => s[2] < 3.4);
    this.now = this.compose(dt);
    this.draw(this.now, this.section === 'languages' && this.mode === 'rest' && this.develop < 0 ? 0 : t);
    if (this.develop < 0) this.sharpen(this.now, t);
    this.onTick();
  };

  private draw(s: Shot, seed: number) {
    const k = Math.min(devicePixelRatio || 1, 2) * this.scale, w = Math.max(2, Math.round(this.css[0] * k)), h = Math.max(2, Math.round(this.css[1] * k)), g = this.gate;
    const touch: Interaction = {
      pointer: this.compare === null && this.mode === 'rest' && this.develop < 0 ? this.ptr : [0, 0, 0.2, 0],
      shocks: this.shocks, split: this.compare === null ? null : Math.round((g.x + g.w * this.compare) * k),
      pick: this.mode === 'rest' ? [this.pick, this.pickAmt] : [-1, 0],
    };
    this.renderer.frame([s], w, h, { x: g.x * k, y: g.y * k, w: g.w * k, h: g.h * k }, { seed: Math.floor(seed / 42), dim: this.mode === 'rest' ? this.dim * (1 - 0.72 * Math.min(1, Math.max(0, this.view.z - 1) / 0.8)) : this.dim, interaction: touch, economy: this.economy && this.dim > 0 });
  }

  /** Lowers preview resolution on slow machines and restores it when there is room. Export is unaffected. */
  private pace(dt: number, still: boolean) {
    if (still) { this.scale = 1; return; }
    if (dt >= 0.1 && document.hasFocus() === false) return;
    this.cost += (dt * 1000 - this.cost) * 0.08;
    if (this.cost > 36) { this.fast = 0; if (++this.slow > (this.cost > 50 ? 8 : 20) && (this.scale > 0.55 || !this.economy)) { if (!this.economy && this.dim) this.economy = true; else this.scale = Math.max(0.55, this.scale * 0.8); this.slow = 0; this.cost = 28; } }
    else if (this.cost < 19) { this.slow = 0; if (++this.fast > 240 && this.scale < 1) { this.scale = Math.min(1, this.scale * 1.12); this.fast = 0; } }
    else { this.slow = 0; this.fast = 0; }
  }

  // ---------- export ----------

  busyExport = false;
  /** Hands the canvas to an exporter, then puts the preview back as it was. */
  async exclusive<R>(run: () => Promise<R>): Promise<R> {
    this.pause();
    this.busyExport = true;
    try { return await run(); } finally { this.busyExport = false; this.dirty = true; }
  }
  /** What a saved picture shows: the paused film frame, or the finished portrait. */
  stillShot(): Shot { return this.mode === 'film' ? this.filmShot(this.time) : this.section === 'languages' ? PLATE : restShot(0, 0, 0); }
  /** The part of the artwork on screen right now. */
  viewShot(): Shot { return { ...this.stillShot(), ...(this.mode === 'rest' ? { x: this.view.x, y: this.view.y, dist: 1 / this.view.z, flat: 1 } : {}) }; }
  get bestDuration() { return sequence(this.settings.sequence).seconds; }
}

/** Samples ship with their face, mask and depth already worked out, so the first screen needs no models. */
async function readBaked(id: string): Promise<{ face: FaceData; depth: Source['depth'] }> {
  const r = await fetch(`samples/${id}.bin`);
  if (!r.ok) throw new Error('sample missing');
  const b = await r.arrayBuffer(), [n, mw, mh, dw, dh] = new Uint32Array(b, 0, 5);
  const p = new Uint16Array(b, 20, n * 2), d = new Uint16Array(b, 20 + n * 4, dw * dh), m = new Uint8Array(b, 20 + n * 4 + dw * dh * 2, mw * mh);
  const points = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { points[i * 3] = p[i * 2] / 65535; points[i * 3 + 1] = p[i * 2 + 1] / 65535; }
  return { face: { points, mask: Float32Array.from(m, (v) => v / 255), maskW: mw, maskH: mh }, depth: { data: Float32Array.from(d, (v) => v / 65535), w: dw, h: dh } };
}
