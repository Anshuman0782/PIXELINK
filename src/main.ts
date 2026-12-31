import '@fontsource-variable/instrument-sans/index.css';
import '@fontsource-variable/anybody/standard.css';
import './style.css';
import { FONTS } from './engine/atlas';
import { LANGUAGE_FILMS, SEQUENCES, WORD_FILMS, type Ending } from './engine/sequences';
import { SCORES } from './audio/score';
import { bitrateFor, exportVideo, save, videoSupported } from './export/video';
import { countFor, DEFAULTS, FORMATS, STYLES, surprise, withStyle, wordsFor, WORLD_DEFAULTS, type Settings } from './state';
import { FALLBACK_TEXT, SAMPLES, Studio, type Section } from './studio';
import { guessSource } from './translate/languages';
import { known, PHRASES } from './translate/phrases';
import { size as costOf, tongues } from './ui/tongues';
import { viewer } from './ui/viewer';
import { choice, colour, h, icon, slider, toggle, type Control } from './ui/dom';

const KEYS: Record<Section, string> = { words: 'pixelink.v1', languages: 'pixelink.languages.v1' };
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
const small = matchMedia('(max-width:899px) and (orientation:portrait),(max-width:560px)');
const view = document.getElementById('view') as HTMLCanvasElement, app = document.getElementById('app')!;
let studio: Studio;
try { studio = new Studio(view); } catch (e) {
  app.append(h('div', { class: 'intro' }, h('h1', {}, 'This browser can’t draw the portrait'), h('p', {}, 'PIXELINK needs WebGL 2. Turn on hardware acceleration in the browser settings, or open this page in a current version of Chrome, Edge, Firefox or Safari.')));
  throw e;
}

let mode: 'intro' | 'studio' = 'intro', page = 0, printing = false, cinema = false;
const controls: Control[] = [];
const use = (c: Control) => { controls.push(c); return c.el; };
const S = () => studio.settings;

// ---------- settings, undo, memory ----------
const phoneSet = { density: 0.42, langs: WORLD_DEFAULTS.langs.slice(0, 6), duration: 14 };
const baseFor = (k: Section): Settings => (k === 'words' ? { ...DEFAULTS, ...(small.matches ? { density: 0.42 } : {}) } : { ...WORLD_DEFAULTS, ...(small.matches ? phoneSet : {}) });
let past: Settings[] = [], future: Settings[] = [];
let committed: Settings = studio.settings, commitTimer = 0;
const stored = (k: Section): Partial<Settings> => { try { const o = JSON.parse(localStorage.getItem(KEYS[k]) ?? '{}') as Record<string, unknown>, d = DEFAULTS as unknown as Record<string, unknown>; return Object.fromEntries(Object.entries(o).filter(([k, v]) => k in d && typeof v === typeof d[k] && Array.isArray(v) === Array.isArray(d[k]))) as Partial<Settings>; } catch { return {}; } };
function commit() {
  clearTimeout(commitTimer);
  if (committed === S() || mode === 'intro') return;
  past.push(committed); if (past.length > 60) past.shift();
  future.length = 0; committed = S(); undoB.disabled = false;
  try { localStorage.setItem(KEYS[studio.section], JSON.stringify(committed)); } catch { /* private window */ }
}
function change(p: Partial<Settings>, sync = false) {
  studio.set(p);
  clearTimeout(commitTimer); commitTimer = window.setTimeout(commit, 450);
  if (sync) refresh();
  if (['sequence', 'duration', 'ending', 'camera'].some((k) => k in p) || page < 2) queueThumbs();
}
function step(from: Settings[], to: Settings[]) {
  commit();
  const s = from.pop();
  if (!s) return;
  to.push(S()); studio.set(s); committed = s; refresh(); queueThumbs();
  undoB.disabled = !past.length;
}
const refresh = () => { controls.forEach((c) => c.sync()); sizeNote(); emojiOnly.hidden = studio.section !== 'words' || !studio.hasEmoji; place(); };

// ---------- status ----------
const status = h('div', { class: 'status', role: 'status' });
let statusTimer = 0;
function say(text: string, progress?: number, bad = false) {
  clearTimeout(statusTimer);
  status.classList.toggle('on', !!text); status.classList.toggle('bad', bad);
  if (text) status.textContent = progress === undefined ? text : `${text} ${Math.round(progress * 100)}%`;
  status.style.setProperty('--w', `${(progress ?? 0) * 100}%`);
  if (bad) statusTimer = window.setTimeout(() => say(''), 6000);
}
studio.onStatus = (t, p) => { if (mode === 'studio') say(t, p); };
studio.renderer.onLost = () => say('The graphics card stopped responding. Reload the page to carry on.', undefined, true);

// ---------- photos ----------
const file = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: () => { const f = file.files?.[0]; if (f) void openPhoto(f); file.value = ''; } });
async function openPhoto(src: Blob | string) {
  if (printing) return;
  const first = mode === 'intro', section = studio.section, typed = section === 'words' ? introText.value.trim() : introPhrase.value.trim();
  if (typeof src !== 'string' && src.type && !src.type.startsWith('image/')) return say('That file isn’t a photo. Choose a JPG, PNG or WebP.', undefined, true);
  if (first) {
    mode = 'studio'; app.dataset.mode = mode;
    const saved = stored(section), s: Settings = { ...baseFor(section), ...saved };
    if (section === 'words') s.text = typed || s.text;
    else if (typed) { s.source = guessSource(typed, 'en'); if (s.phrase.trim() !== typed) s.lines = {}; s.phrase = typed; if (!s.langs.includes(s.source)) s.langs = [s.source, ...s.langs]; }
    studio.set(s); world.adopt();
    committed = S();
    paintSection(); refresh(); setPage(0);
  }
  app.classList.remove('comparing'); compareB.setAttribute('aria-pressed', 'false');
  place();
  try { await studio.open(src); refresh(); look.offer(); if (first && section === 'languages' && typed) void world.translate(); }
  catch (e) {
    console.error(e);
    say('This photo couldn’t be opened. Try a JPG, PNG or WebP.', undefined, true);
    if (first) await studio.open('pearl').catch(() => {});
  }
}
addEventListener('dragover', (e) => { e.preventDefault(); if (!printing) app.classList.add('dragging'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) app.classList.remove('dragging'); });
addEventListener('drop', (e) => { e.preventDefault(); app.classList.remove('dragging'); const f = e.dataTransfer?.files[0]; if (f) void openPhoto(f); });
addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files ?? [])].find((x) => x.type.startsWith('image/')); if (f) { e.preventDefault(); void openPhoto(f); } });

// ---------- first screen ----------
const introText = h('textarea', { rows: 2, id: 'intro-words', placeholder: 'A name, a lyric, or 🌻🌙💙🔥', oninput: () => { studio.set({ text: introText.value }); studio.rest(); } });
const introPhrase = h('textarea', { rows: 2, id: 'intro-phrase', maxLength: 600, placeholder: PHRASES[0], oninput: () => { clearTimeout(costTimer); costTimer = window.setTimeout(introCost, 400); } });
const introNote = h('p', { class: 'note' }), introTitle = h('h1'), introLine = h('p', { class: 'lead' });
let costTimer = 0;
function introCost() {
  const text = introPhrase.value.trim(), from = guessSource(text, 'en');
  if (studio.section === 'words') introNote.textContent = 'Your photo never leaves this device.';
  else if (!text || known(text, from)) introNote.textContent = 'Your photo and your words never leave this device.';
  else { introNote.textContent = 'Checking what is needed'; void costOf(from, baseFor('languages').langs.filter((c) => c !== from)).then((t) => { if (introPhrase.value.trim() === text) introNote.textContent = t; }); }
}
/** The two sections, offered on the first screen and in the top bar. */
const switcher = (where: string) => {
  const bs = (['words', 'languages'] as const).map((k) => h('button', { type: 'button', role: 'radio', onclick: () => void go_to(k) }, k === 'words' ? 'Words' : 'Languages'));
  const el = h('div', { class: `sections ${where}`, role: 'radiogroup', 'aria-label': 'What the portrait is made of' }, ...bs);
  el.addEventListener('keydown', (e) => { if (/^Arrow(Left|Right)$/.test(e.key)) { e.preventDefault(); e.stopPropagation(); const k = studio.section === 'words' ? 'languages' : 'words'; void go_to(k); bs[k === 'words' ? 0 : 1].focus(); } });
  controls.push({ el, sync: () => { el.style.setProperty('--at', studio.section === 'words' ? '0' : '1'); bs.forEach((b, i) => { const on = (i === 0) === (studio.section === 'words'); b.setAttribute('aria-checked', String(on)); b.tabIndex = on ? 0 : -1; }); } });
  return el;
};
const intro = h('section', { class: 'intro' },
  switcher('big'), introTitle, introLine,
  h('label', { class: 'field for-words' }, h('span', {}, 'Words or emoji'), introText),
  h('label', { class: 'field for-languages' }, h('span', {}, 'One sentence, in any language'), introPhrase),
  h('div', { class: 'start' }, h('button', { class: 'main', type: 'button', onclick: () => file.click() }, 'Choose a photo'),
    h('div', { class: 'samples' }, 'Or try', ...SAMPLES.map((s, i) => h('button', { type: 'button', title: s.name, 'aria-label': `Try ${s.name}`, onclick: () => void openPhoto(s.id) }, h('img', { src: `samples/${s.id}.webp`, alt: '', style: ['--at:36% 42%;--z:1.500', '--at:42% 38%;--z:1.350', '--at:48% 36%;--z:1.300'][i] }))))),
  introNote,
);
/** What the picture behind the first screen looks like in each section. */
const showcase = (k: Section): Settings => (k === 'words' ? { ...DEFAULTS, text: introText.value, score: 'none', ending: 'loop', density: small.matches ? 0.55 : 0.7, duration: 14 } : { ...WORLD_DEFAULTS, score: 'none', ending: 'loop', density: small.matches ? 0.36 : 0.5, sequence: 'arrival', duration: 20, captions: false });
function paintSection() {
  const words = studio.section === 'words';
  app.dataset.section = studio.section;
  introTitle.textContent = words ? 'Your portrait, written in your words' : 'One sentence, many languages, your face';
  introLine.textContent = words ? 'Type something that matters, add a photo, and watch the letters become a face.' : 'Your line is translated and set in every script. Zoom in until you can read each word.';
  tabButtons[0].textContent = words ? 'Words' : 'Languages'; tabButtons[0].setAttribute('aria-controls', words ? 'page-words' : 'page-languages');
  pages[0].classList.remove('on'); pages[0] = words ? wordsPage : worldPage; if (page === 0) pages[0].classList.add('on');
  filmsEl.replaceChildren(...filmsNow().map((q) => filmButtons[SEQUENCES.indexOf(q)]));
  introCost(); place();
}
const filmsNow = () => (studio.section === 'words' ? WORD_FILMS : LANGUAGE_FILMS);
const kept: Partial<Record<Section, { past: Settings[]; future: Settings[]; settings: Settings }>> = {};
async function go_to(k: Section) {
  if (k === studio.section || printing) return;
  look.drop();
  if (mode === 'intro') {
    const p = studio.enter(k, showcase(k));
    paintSection(); controls.forEach((c) => c.sync()); await p;
    if (!calm && studio.section === k && mode === 'intro') studio.play(k === 'words' ? 8.5 : 0);
    return;
  }
  commit(); world.stop();
  kept[studio.section] = { past, future, settings: S() };
  const back = kept[k], s = back?.settings ?? { ...baseFor(k), ...stored(k) };
  app.classList.remove('comparing'); compareB.setAttribute('aria-pressed', 'false');
  const p = studio.enter(k, s);
  past = back?.past ?? []; future = back?.future ?? []; undoB.disabled = !past.length;
  if (k === 'languages') world.adopt();
  committed = S(); paintSection(); refresh(); setPage(0); await p; look.offer();
}

// ---------- stage ----------
const tool = (name: string, label: string, fn: () => void) => h('button', { class: 'tool', type: 'button', title: label, 'aria-label': label, onclick: fn }, icon(name));
const compareB = tool('compare', 'Compare with the photo (C)', () => setCompare(studio.compare === null)), undoB = tool('undo', 'Undo (Ctrl+Z)', () => step(past, future));
compareB.setAttribute('aria-pressed', 'false'); undoB.disabled = true;
const diceB = tool('dice', 'Surprise me (R)', () => {
  commit();
  diceB.classList.remove('roll'); void diceB.offsetWidth; diceB.classList.add('roll');
  const next = surprise(S(), filmsNow(), FONTS.map((f) => f.id));
  if (studio.section === 'languages') Object.assign(next, { leading: S().leading, wordGap: S().wordGap, faceDetail: S().faceDetail, tongue: Math.random() < 0.4 ? 0.35 + Math.random() * 0.5 : 0, duration: Math.max(next.duration, 14) });
  change(next, true); commit();
  if (!calm) { setTimeout(() => { setCompare(false); studio.play(0); }, 260); }
});
const tools = h('nav', { class: 'tools', 'aria-label': 'Tools' }, diceB, undoB, compareB, tool('full', 'Full screen (F)', () => setCinema(true)), tool('photo', 'Change photo', () => file.click()));
const split = h('div', { class: 'split', role: 'slider', tabIndex: 0, 'aria-label': 'Photo and artwork divider', 'aria-valuemin': 0, 'aria-valuemax': 100 });
const marks = h('div', { class: 'marks' }, h('b'), h('b'), h('b'), h('b'), split);
function setCompare(on: boolean, at = 0.5) {
  app.classList.toggle('comparing', on); compareB.setAttribute('aria-pressed', String(on));
  studio.setCompare(on ? at : null); split.style.left = `${at * 100}%`; split.setAttribute('aria-valuenow', String(Math.round(at * 100)));
}
split.addEventListener('pointerdown', (e) => { split.setPointerCapture(e.pointerId); e.preventDefault(); });
split.addEventListener('pointermove', (e) => { if (split.hasPointerCapture(e.pointerId)) setCompare(true, Math.min(1, Math.max(0, (e.clientX - studio.gate.x) / studio.gate.w))); });
split.addEventListener('keydown', (e) => { const d = e.key === 'ArrowLeft' ? -0.04 : e.key === 'ArrowRight' ? 0.04 : 0; if (d) { e.preventDefault(); e.stopPropagation(); setCompare(true, Math.min(1, Math.max(0, (studio.compare ?? 0.5) + d))); } });

const look = viewer(view, studio, () => printing || mode === 'intro');
view.addEventListener('pointermove', (e) => { if (!printing) studio.point(e.clientX, e.clientY, e.pointerType === 'mouse' ? !e.buttons : true); });
view.addEventListener('pointerleave', () => studio.point(0, 0, false));
for (const t of ['pointerup', 'pointercancel'] as const) view.addEventListener(t, (e) => { if (e.pointerType !== 'mouse') studio.point(0, 0, false); });

// ---------- film strip ----------
const go = h('button', { class: 'go', type: 'button', 'aria-label': 'Play', onclick: () => togglePlay() });
const frames = h('div', { class: 'frames' }), head = h('div', { class: 'head' }), clock = h('div', { class: 'clock' });
const reel = h('div', { class: 'reel', role: 'slider', tabIndex: 0, 'aria-label': 'Film position', 'aria-valuemin': 0 }, frames, head);
const strip = h('section', { class: 'strip', 'aria-label': 'Film' }, go, reel, clock);
const togglePlay = () => { look.drop(); if (studio.playing) studio.pause(); else { setCompare(false); studio.play(studio.mode === 'film' ? studio.time : 0); } };
const scrub = (e: PointerEvent) => { const r = reel.getBoundingClientRect(); if (app.classList.contains('comparing')) setCompare(false); studio.seek(((e.clientX - r.left) / r.width) * studio.duration); };
reel.addEventListener('pointerdown', (e) => { reel.setPointerCapture(e.pointerId); scrub(e); });
reel.addEventListener('pointermove', (e) => { if (reel.hasPointerCapture(e.pointerId)) scrub(e); });
reel.addEventListener('keydown', (e) => { const d = e.key === 'ArrowLeft' ? -0.25 : e.key === 'ArrowRight' ? 0.25 : 0; if (d) { e.preventDefault(); studio.seek(studio.time + d); } });
let shown = '';
studio.onTick = () => {
  if (mode === 'intro') return;
  look.tick();
  const film = studio.mode === 'film', t = film ? studio.time : 0;
  head.style.transform = `translateX(${(t / studio.duration) * reel.clientWidth}px)`; head.style.opacity = film ? '1' : '0';
  const state = `${studio.playing}|${t.toFixed(1)}|${studio.duration}`;
  if (state === shown) return;
  if (!shown.startsWith(String(studio.playing))) { go.replaceChildren(icon(studio.playing ? 'pause' : 'play')); go.setAttribute('aria-label', studio.playing ? 'Pause' : 'Play'); }
  shown = state;
  clock.textContent = `${t.toFixed(1)} / ${studio.duration.toFixed(1)}`;
  reel.setAttribute('aria-valuenow', t.toFixed(1)); reel.setAttribute('aria-valuemax', String(studio.duration)); reel.setAttribute('aria-valuetext', `${t.toFixed(1)} seconds`);
};
go.append(icon('play'));

// ---------- panel: words ----------
const words = h('textarea', { rows: 4, id: 'words', placeholder: FALLBACK_TEXT, oninput: () => { studio.rest(); change({ text: words.value }); emojiOnly.hidden = !studio.hasEmoji; } });
controls.push({ el: words, sync: () => { if (document.activeElement !== words) words.value = S().text; } });
const secret = h('input', { class: 'line', type: 'text', id: 'secret', maxLength: 48, placeholder: 'I will always love you', oninput: () => change({ secret: secret.value }) });
controls.push({ el: secret, sync: () => { if (document.activeElement !== secret) secret.value = S().secret; } });
const SETS = ['❤️🧡💛💚💙💜🖤🤍🤎💖', '🌸🌻🌿🍂🍁🌾🌹🌲🍄🪵', '🌙⭐🌌☁️🌊🌑🔥🪐✨🌅', '🍕🍩🍓🍋🥑🍫🍇🥕🧀🍔', '😀😍😎🥳😭😡🥶😈🤖👻', '🐶🦊🐼🐸🦁🐙🦋🐝🐳🦜'];
const setsEl = h('div', { class: 'sets' }, ...SETS.map((s) => { const g = [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)].map((x) => x.segment); return h('button', { type: 'button', 'aria-label': `Use these emoji: ${s}`, onclick: () => { studio.rest(); words.value = s; change({ text: s }, true); } }, g.slice(0, 3).join('')); }));

type NumKey = { [K in keyof Settings]: Settings[K] extends number ? K : never }[keyof Settings];
const num = (key: NumKey, label: string, min: number, max: number, show?: (v: number) => string, film = false) =>
  use(slider({ label, min, max, ...(key === 'camera' ? { step: 0.05 } : {}), get: () => S()[key], set: (v) => { if (!film) studio.rest(); change({ [key]: v, ...(film || !styleKeys.has(key) ? {} : { style: 'custom' }) } as Partial<Settings>); if (styleKeys.has(key)) syncStyles(); }, show, reset: DEFAULTS[key] }));
const styleKeys = new Set<string>(['exposure', 'contrast', 'saturation', 'palette', 'blend', 'angle', 'glow', 'rays', 'grain', 'relight']);
const more = (title: string, open: boolean, ...kids: HTMLElement[]) => h('details', { open }, h('summary', {}, title), h('div', { class: 'group' }, ...kids));
const fontPicker = (label: string) => { const bs = FONTS.map((f) => h('button', { type: 'button', role: 'radio', title: f.name, 'aria-label': f.name, style: `font-family:${f.css}`, onclick: () => { studio.rest(); change({ font: f.id }, true); } }, 'Aa')); return use({ el: h('div', { class: 'pick' }, h('span', { class: 'name' }, label), h('div', { class: 'fonts', role: 'radiogroup', 'aria-label': 'Typeface' }, ...bs)), sync: () => bs.forEach((b, i) => b.setAttribute('aria-checked', String(FONTS[i].id === S().font))) }); };
const wordsPage = h('div', { class: 'page', role: 'tabpanel', id: 'page-words' },
  h('div', { class: 'group' }, h('label', { class: 'field' }, h('span', {}, 'Words or emoji'), words), setsEl),
  h('label', { class: 'field' }, h('span', {}, 'Hidden line inside the eye'), secret),
  h('div', { class: 'group' }, fontPicker('Typeface'), use(toggle({ label: 'All capitals', get: () => S().caps, set: (v) => { studio.rest(); change({ caps: v }); } }))),
  h('div', { class: 'group' },
    num('density', 'Density', 0, 1, (v) => `${countFor(v).toLocaleString()} letters`),
    num('faceDetail', 'Finer letters on the face', 0, 1),
    num('size', 'Letter size', 0.6, 1.6, (v) => `${Math.round(v * 100)}%`),
    use(slider({ label: 'Closeness', min: 0, max: 1, get: () => studio.framing, set: (v) => { studio.rest(); studio.setFraming(v); } }))),
  more('Spacing', false, num('tracking', 'Between letters', 0, 0.5), num('wordGap', 'Between words', 0, 1.2), num('leading', 'Between lines', 0, 0.7)),
);

// ---------- panel: languages ----------
const world = tongues(studio, (p, sync) => { studio.rest(); change(p, sync); }, (t, p, bad) => { if (mode === 'studio') say(t, p, bad); });
controls.push({ el: world.list, sync: () => { if (studio.section === 'languages') world.paint(); } });
const worldPage = h('div', { class: 'page', role: 'tabpanel', id: 'page-languages' },
  h('div', { class: 'group' }, h('label', { class: 'field' }, h('span', {}, 'Your sentence'), world.phrase), h('div', { class: 'from' }, h('label', { htmlFor: 'source' }, 'Written in'), world.source), world.act, world.info),
  more('Lines that are ready to use', false, world.ideas),
  h('div', { class: 'group' }, h('div', { class: 'heading' }, h('h2', {}, 'Languages'), world.count), world.list, world.adder),
  h('div', { class: 'group' }, h('h2', {}, 'Arrangement'),
    use(choice<string>({ label: 'Languages are', options: [{ value: 'areas', name: 'In their own areas' }, { value: 'woven', name: 'Woven together' }], get: () => (S().weave ? 'woven' : 'areas'), set: (v) => { studio.rest(); change({ weave: v === 'woven' }); } })),
    num('density', 'Density', 0, 1, (v) => `${wordsFor(v).toLocaleString()} words`), num('faceDetail', 'Finer words on the face', 0, 1), num('tongue', 'Colour each language', 0, 1),
    use(slider({ label: 'Closeness', min: 0, max: 1, get: () => studio.framing, set: (v) => { studio.rest(); studio.setFraming(v); } }))),
  h('div', { class: 'group' }, fontPicker('Typeface for Latin letters'), use(toggle({ label: 'All capitals', get: () => S().caps, set: (v) => { studio.rest(); change({ caps: v }); } }))),
  more('Spacing', false, num('wordGap', 'Between words', 0, 1.2), num('leading', 'Between lines', 0, 0.7)),
);

// ---------- panel: look ----------
const styleCanvases = STYLES.map(() => h('canvas', { width: 1, height: 1 }));
const styleButtons = STYLES.map((s, i) => h('button', { type: 'button', role: 'radio', onclick: () => { studio.rest(); studio.set(withStyle(S(), s.id)); change({}, true); } }, styleCanvases[i], s.name));
const syncStyles = () => styleButtons.forEach((b, i) => b.setAttribute('aria-checked', String(STYLES[i].id === S().style)));
controls.push({ el: styleButtons[0], sync: syncStyles });
const swatch = (label: string, get: () => string, set: (v: string) => Partial<Settings>) => use(colour({ label, get, set: (v) => { studio.rest(); change({ ...set(v), style: 'custom' }); syncStyles(); } }));
const stop = (key: 'stops' | 'stops2', i: number) => swatch(`${key === 'stops' ? 'First' : 'Second'} gradient, ${['shadows', 'low tones', 'mid tones', 'highlights'][i]}`, () => S()[key][i], (v) => ({ [key]: S()[key].map((c, j) => (j === i ? v : c)), palette: Math.max(S().palette, 0.75) }));
const emojiOnly = h('div', { class: 'group' }, num('tint', 'Tint emoji to match', 0, 1), num('halftone', 'Emoji size follows light', 0, 1));
const lookPage = h('div', { class: 'page', role: 'tabpanel' },
  h('div', { class: 'styles', role: 'radiogroup', 'aria-label': 'Style' }, ...styleButtons),
  h('div', { class: 'group' }, num('exposure', 'Brightness', 0.5, 1.6, (v) => `${Math.round(v * 100)}%`), num('contrast', 'Contrast', -0.6, 1, (v) => `${v > 0 ? '+' : ''}${Math.round(v * 100)}`), num('backdrop', 'Background text', 0, 1), emojiOnly),
  more('Colour', false,
    num('palette', 'Photo colours to palette', 0, 1), num('saturation', 'Saturation', 0, 2, (v) => `${Math.round(v * 100)}%`),
    h('div', { class: 'swatches' }, h('span', {}, 'Palette'), ...[0, 1, 2, 3].map((i) => stop('stops', i))),
    h('div', { class: 'swatches' }, h('span', {}, 'Fades into'), ...[0, 1, 2, 3].map((i) => stop('stops2', i))),
    num('blend', 'Gradient strength', 0, 1), num('angle', 'Gradient angle', 0, 360, (v) => `${Math.round(v)}°`),
    h('div', { class: 'swatches' }, h('span', {}, 'Background, centre and edge'), swatch('Background centre', () => S().bg0, (v) => ({ bg0: v })), swatch('Background edge', () => S().bg1, (v) => ({ bg1: v }))),
    h('div', { class: 'swatches' }, h('span', {}, 'Light'), swatch('Light colour', () => S().accent, (v) => ({ accent: v }))),
    use(toggle({ label: 'Dark letters on light paper', get: () => S().light, set: (v) => { studio.rest(); change({ light: v, ...(v ? { bg0: '#efe5d1', bg1: '#d9cbb0' } : { bg0: '#1a1210', bg1: '#070505' }), style: 'custom' }, true); } }))),
  more('Light and air', false, num('glow', 'Glow', 0, 1), num('rays', 'Light rays', 0, 1), num('relight', 'Sculpting light', 0, 1), num('relief', '3D depth', 0, 1), num('dust', 'Floating dust', 0, 1), num('grain', 'Film grain', 0, 1), num('vignette', 'Dark corners', 0, 1), num('aberration', 'Lens fringe', 0, 1)),
  more('Letterforms', false, num('weight', 'Lightest weight', 0, 1), num('ink', 'Shading inside letters', 0, 1), num('halo', 'Letter halo', 0, 1), num('clarity', 'Clarity', 0, 1), num('edge', 'Edge fade', 0, 0.5)),
);

// ---------- panel: film ----------
const filmCanvases = SEQUENCES.map(() => h('canvas', { width: 1, height: 1 }));
const filmButtons = SEQUENCES.map((q, i) => h('button', { type: 'button', role: 'radio', onclick: () => { change({ sequence: q.id, duration: q.seconds }, true); setCompare(false); studio.play(0); } }, filmCanvases[i], h('div', {}, h('strong', {}, q.name), h('span', {}, q.line))));
const filmsEl = h('div', { class: 'films', role: 'radiogroup', 'aria-label': 'Film' });
controls.push({ el: filmsEl, sync: () => filmButtons.forEach((b, i) => b.setAttribute('aria-checked', String(SEQUENCES[i].id === S().sequence))) });
const trackFile = h('input', { type: 'file', accept: 'audio/*,video/mp4', hidden: true, onchange: () => { const f = trackFile.files?.[0]; trackFile.value = ''; if (f) void addTrack(f); } });
async function addTrack(f: File) {
  try { await studio.useTrack(f); commit(); refresh(); studio.play(0); } catch { say('This audio file couldn’t be read. Try an MP3, WAV or M4A.', undefined, true); }
}
const trackName = h('p', { class: 'note' });
const offsetInput = h('input', { type: 'range', id: 'offset', min: '0', max: '1', step: '0.5', value: '0', oninput: () => { studio.setTrackOffset(+offsetInput.value); paintOffset(); } }), offsetOut = h('output', { htmlFor: 'offset' });
const paintOffset = () => { offsetOut.textContent = `${Math.floor(studio.trackOffset / 60)}:${String(Math.floor(studio.trackOffset % 60)).padStart(2, '0')}`; offsetInput.style.setProperty('--p', `${(studio.trackOffset / Math.max(1, +offsetInput.max)) * 100}%`); };
const trackBox = h('div', { class: 'group' }, h('button', { class: 'quiet', type: 'button', onclick: () => trackFile.click() }, 'Choose an audio file'), trackName, h('div', { class: 'ctl' }, h('label', { htmlFor: 'offset' }, 'Start the track at'), offsetOut, offsetInput));
controls.push({ el: trackBox, sync: () => { trackBox.hidden = S().score !== 'upload'; trackName.textContent = studio.trackName; trackName.hidden = !studio.trackName; (trackBox.lastElementChild as HTMLElement).hidden = !studio.trackName; offsetInput.max = String(Math.max(1, Math.floor(studio.trackLength - 1))); offsetInput.value = String(studio.trackOffset); paintOffset(); } });
const captionsToggle = h('div', { class: 'for-languages' }, use(toggle({ label: 'Show language names', get: () => S().captions, set: (v) => { change({ captions: v }); } })));
const filmPage = h('div', { class: 'page', role: 'tabpanel' },
  filmsEl,
  h('div', { class: 'group' },
    use(slider({ label: 'Length', min: 4, max: 30, step: 0.5, get: () => S().duration, set: (v) => change({ duration: v }), show: (v) => `${v} s`, reset: 11 })),
    num('camera', 'Camera movement', 0, 1.4, (v) => `${Math.round(v * 100)}%`, true), captionsToggle,
    use(choice<Ending>({ label: 'Ending', options: [{ value: 'dissolve', name: 'Dissolve' }, { value: 'loop', name: 'Loop' }, { value: 'hold', name: 'Hold' }], get: () => S().ending, set: (v) => change({ ending: v }) }))),
  h('div', { class: 'group' },
    use(choice({ label: 'Soundtrack', options: SCORES.map((s) => ({ value: s.id as string, name: s.name })), get: () => S().score, set: (v) => { change({ score: v }, true); if (v === 'upload' && !studio.trackName) trackFile.click(); else if (v !== 'none') { setCompare(false); studio.play(0); } } })),
    trackBox, num('volume', 'Volume', 0, 1, undefined, true), num('react', 'Move to the music', 0, 1, undefined, true)),
);

// ---------- panel: save ----------
const RES = [720, 1080, 1440, 2160];
const dims = (short: number) => { const a = FORMATS[S().format]; const [w, x] = a >= 1 ? [short * a, short] : [short, short / a]; return [Math.round(w / 2) * 2, Math.round(x / 2) * 2] as const; };
const size = h('p', { class: 'note' }), stillNote = h('p', { class: 'note' });
let stillSide = 4096;
const phone = /iPad|iPhone|Android/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.platform));
const stillDims = () => { const a = FORMATS[S().format]; return a >= 1 ? [stillSide, Math.round(stillSide / a)] as const : [Math.round(stillSide * a), stillSide] as const; };
function sizeNote() {
  const s = S(), [w, x] = dims(s.resolution), mb = (bitrateFor(w, x, s.fps, s.quality) * s.duration) / 8e6;
  size.textContent = `${w} × ${x}, ${s.duration} seconds, up to ${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
  const [a, b] = stillDims(); stillNote.textContent = `${a} × ${b} PNG`;
}
const setting = <K extends keyof Settings>(k: K) => (v: Settings[K]) => { change({ [k]: v } as Partial<Settings>); sizeNote(); };
const videoB = h('button', { class: 'main', type: 'button', onclick: () => void makeVideo() }, 'Export video');
const savePage = h('div', { class: 'page', role: 'tabpanel' },
  use(choice({ label: 'Frame', options: Object.keys(FORMATS).map((f) => ({ value: f, name: f })), get: () => S().format, set: (v) => { change({ format: v }); sizeNote(); place(); } })),
  h('div', { class: 'group' }, h('h2', {}, 'Video'),
    use(choice({ label: 'Resolution', options: RES.map((r) => ({ value: r, name: r === 2160 ? '4K' : `${r}p` })), get: () => S().resolution, set: setting('resolution') })),
    use(choice({ label: 'Frames per second', options: [24, 30, 60].map((f) => ({ value: f, name: String(f) })), get: () => S().fps, set: setting('fps') })),
    use(choice<'mp4' | 'webm'>({ label: 'File type', options: [{ value: 'mp4', name: 'MP4' }, { value: 'webm', name: 'WebM' }], get: () => S().container, set: setting('container') })),
    use(slider({ label: 'Length', min: 4, max: 30, step: 0.5, get: () => S().duration, set: (v) => { change({ duration: v }); sizeNote(); }, show: (v) => `${v} s` })),
    use(slider({ label: 'Quality', min: 0, max: 1, get: () => S().quality, set: setting('quality') })),
    use(toggle({ label: 'Motion blur (takes about 5 times longer)', get: () => S().shutter, set: setting('shutter') })),
    size, videoB),
  h('div', { class: 'group' }, h('h2', {}, 'Picture'),
    use(choice({ label: 'Longest side', options: (phone ? [2048, 4096] : [2048, 4096, 8192]).map((v) => ({ value: v, name: `${v / 1024 | 0}K` })), get: () => stillSide, set: (v) => { stillSide = v; sizeNote(); } })),
    stillNote, h('div', { class: 'row' }, h('button', { class: 'quiet', type: 'button', onclick: () => void makeStill() }, 'Save PNG'), h('button', { class: 'quiet', type: 'button', title: 'Saves the part you have zoomed in on', onclick: () => void makeStill(false) }, 'Save this view'))),
);
if (!videoSupported()) { videoB.disabled = true; size.after(h('p', { class: 'note' }, 'This browser can’t encode video. Open PIXELINK in a current Chrome, Edge, Firefox or Safari to export.')); }

// ---------- panel frame ----------
const pages: HTMLElement[] = [wordsPage, lookPage, filmPage, savePage];
const tabButtons = ['Words', 'Look', 'Film', 'Save'].map((n, i) => h('button', { type: 'button', role: 'tab', id: `tab-${i}`, onclick: () => setPage(i) }, n));
const tabs = h('div', { class: 'tabs', role: 'tablist' }, ...tabButtons);
tabs.addEventListener('keydown', (e) => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { setPage((page + d + 4) % 4); tabButtons[page].focus(); } });
const scroller = h('div', { class: 'pages' }, ...pages, worldPage);
const panel = h('aside', { class: 'panel', 'aria-label': 'Controls' }, tabs, scroller);
pages.forEach((p, i) => p.setAttribute('aria-labelledby', `tab-${i}`)); worldPage.setAttribute('aria-labelledby', 'tab-0');
function setPage(i: number) {
  page = i; scroller.scrollTop = 0;
  tabs.style.setProperty('--tab', String(i));
  tabButtons.forEach((b, j) => { b.setAttribute('aria-selected', String(i === j)); b.tabIndex = i === j ? 0 : -1; });
  pages.forEach((p, j) => p.classList.toggle('on', i === j));
  // The two Length sliders share one value.
  controls.forEach((c) => c.sync());
  if (i < 2 && studio.mode === 'film' && !studio.playing) studio.rest();
  queueThumbs();
}

let thumbTimer = 0;
function queueThumbs() {
  clearTimeout(thumbTimer);
  thumbTimer = window.setTimeout(() => {
    if (mode === 'intro' || printing || !studio.ready) return;
    const n = small.matches ? 6 : 10;
    while (frames.childElementCount < n) frames.append(h('canvas', { width: 1, height: 1 }));
    while (frames.childElementCount > n) frames.lastElementChild!.remove();
    const cell = Math.max(40, reel.clientWidth / n), list = studio.stripThumbs([...frames.children] as HTMLCanvasElement[], Math.round(cell * 1.5), Math.round((reel.clientHeight - 18) * 1.5));
    if (page === 1) list.unshift(...studio.styleThumbs(styleCanvases, 156, 195));
    if (page === 2) list.unshift(...studio.sequenceThumbs(filmCanvases, SEQUENCES.map((q) => q.id), 160, 110).filter((_, i) => filmsNow().includes(SEQUENCES[i])));
    studio.queueThumbs(list);
  }, 320);
}
studio.onContent = () => { queueThumbs(); controls.forEach((c) => c.sync()); };

// ---------- export ----------
const jobText = h('strong', {}, 'Rendering'), jobEta = h('span'), bar = h('i');
let stopper: AbortController | null = null;
const jobBox = h('section', { class: 'job', 'aria-live': 'polite' }, h('div', {}, jobText, jobEta), h('div', { class: 'bar' }, bar), h('button', { class: 'quiet', type: 'button', onclick: () => stopper?.abort() }, 'Stop'));
const stamp = () => { const d = new Date(), p = (n: number) => String(n).padStart(2, '0'); return `pixelink-${S().sequence}-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`; };
const left = (s: number) => (s < 2 ? 'almost done' : s < 90 ? `about ${Math.ceil(s)} seconds left` : `about ${Math.round(s / 60)} minutes left`);

/** Shows the canvas as a screen in the middle of the page while it renders at full size. */
function screen(w: number, x: number, on: boolean) {
  printing = on; app.classList.toggle('printing', on);
  if (!on) { view.removeAttribute('style'); view.classList.add('on'); place(); return; }
  setCompare(false);
  const H = innerHeight - 200, k = Math.min((innerWidth - 40) / w, H / x);
  view.style.cssText = `width:${w * k}px;height:${x * k}px;left:${(innerWidth - w * k) / 2}px;top:${64 + (H - x * k) / 2}px`;
  marks.style.opacity = '0';
}
async function makeVideo() {
  if (printing || !studio.ready || studio.busy) return;
  commit();
  const s = S(), [w, x] = dims(s.resolution), began = performance.now();
  stopper = new AbortController();
  jobText.textContent = 'Preparing the soundtrack'; jobEta.textContent = ''; bar.style.transform = 'scaleX(0)'; (jobBox.lastElementChild as HTMLElement).hidden = false;
  let lock: WakeLockSentinel | null = null;
  try {
    lock = await navigator.wakeLock?.request('screen').catch(() => null) ?? null;
    await studio.prepareSound();
    const r = await studio.exclusive(async () => {
      screen(w, x, true);
      return exportVideo(studio.renderer, { width: w, height: x, fps: s.fps, duration: s.duration, container: s.container, quality: s.quality, shutter: s.shutter, audio: studio.player.buffer, volume: s.volume, shot: studio.filmShot, ready: studio.section === 'languages' ? (shots) => studio.sharpFor(shots, w, x) : undefined }, stopper!.signal, (i, n) => {
        bar.style.transform = `scaleX(${i / n})`;
        if (i % 5 && i !== n) return;
        jobText.textContent = i === n ? 'Finishing the file' : `Frame ${i} of ${n}`;
        jobEta.textContent = i > 8 && i < n ? left(((performance.now() - began) / 1000 / i) * (n - i)) : '';
      });
    });
    showResult(r.blob, `${stamp()}.${r.ext}`, r.silent, r.ext !== s.container);
  } catch (e) {
    if ((e as Error).name !== 'AbortError') { console.error(e); say(/encode/.test((e as Error).message) ? (e as Error).message : 'The video couldn’t be finished. Try a smaller resolution.', undefined, true); }
  } finally { void lock?.release(); screen(0, 0, false); }
}
async function makeStill(whole = true) {
  if (printing || !studio.ready || studio.busy) return;
  const [w, x] = stillDims();
  jobText.textContent = 'Drawing the picture'; jobEta.textContent = ''; bar.style.transform = 'scaleX(0)'; (jobBox.lastElementChild as HTMLElement).hidden = true;
  try {
    const shot = whole ? studio.stillShot() : studio.viewShot();
    const blob = await studio.exclusive(async () => {
      screen(1, 1, true); view.style.opacity = '0';
      await studio.sharpFor([shot], w, x);
      const c = await studio.renderer.still(shot, w, x, (p) => { bar.style.transform = `scaleX(${p})`; });
      const b = await new Promise<Blob | null>((ok) => c.toBlob(ok, 'image/png'));
      c.width = c.height = 1;
      if (!b) throw new Error('too large');
      return b;
    });
    save(blob, `${stamp()}.png`);
    say('Picture saved'); setTimeout(() => say(''), 2500);
  } catch (e) { console.error(e); say('This size is too large for the browser. Choose a smaller one.', undefined, true); }
  finally { screen(0, 0, false); }
}
const dialog = h('dialog', { 'aria-label': 'Your video' });
function showResult(blob: Blob, name: string, silent: boolean, swapped: boolean) {
  const url = URL.createObjectURL(blob), f = new File([blob], name, { type: blob.type }), share = !!navigator.canShare?.({ files: [f] });
  dialog.replaceChildren(
    h('h2', {}, 'Your film is ready'),
    h('video', { src: url, controls: true, autoplay: true, loop: true, playsInline: true }),
    h('p', { class: 'note' }, `${name}, ${(blob.size / 1e6).toFixed(1)} MB.${swapped ? ' This browser couldn’t make the file type you chose, so it used the other one.' : ''}${silent ? ' This browser can’t encode sound, so the film is silent.' : ''}`),
    h('div', { class: 'row' }, h('button', { class: 'main', type: 'button', onclick: () => save(blob, name) }, 'Save video'), share && h('button', { class: 'quiet', type: 'button', onclick: () => void navigator.share({ files: [f] }).catch(() => {}) }, 'Share'), h('button', { class: 'quiet', type: 'button', onclick: () => dialog.close() }, 'Close')));
  dialog.addEventListener('close', () => { URL.revokeObjectURL(url); dialog.replaceChildren(); }, { once: true });
  dialog.showModal();
}

// ---------- placement ----------
function setCinema(on: boolean) {
  cinema = on; app.classList.toggle('cinema', on);
  look.drop();
  if (on) { setCompare(false); void document.documentElement.requestFullscreen?.().catch(() => {}); if (studio.section === 'words') studio.play(0); }
  else if (document.fullscreenElement) void document.exitFullscreen();
  place();
}
document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement && cinema) setCinema(false); else place(); });

/** Fits the film frame into whatever space the panels leave free. */
function place() {
  if (printing) return;
  const W = innerWidth, H = innerHeight, phoneUI = small.matches;
  let x0: number, y0: number, x1: number, y1: number, a = FORMATS[S().format] ?? 0.8, w = W, hgt = H;
  if (mode === 'intro') { a = 0.84; if (phoneUI) { x0 = 0; x1 = W; y0 = 30; y1 = Math.max(160, H - intro.offsetHeight - 20); } else { x0 = W * 0.44; x1 = W; y0 = 0; y1 = H; } }
  else if (cinema) { x0 = 0; y0 = 0; x1 = W; y1 = H; }
  else if (phoneUI) { const top = strip.offsetTop; x0 = 12; x1 = W - 12; y0 = 110; y1 = top - 14; hgt = Math.min(H, top + strip.offsetHeight + 20); }
  else { w = panel.offsetLeft; x0 = 24; x1 = w - 24; y0 = 74; y1 = strip.offsetTop - 20; }
  const bw = Math.max(40, x1 - x0), bh = Math.max(40, y1 - y0), gw = Math.min(bw, bh * a), gh = gw / a;
  studio.gate = { x: x0 + (bw - gw) / 2, y: y0 + (bh - gh) / 2, w: gw, h: gh };
  studio.dim = mode === 'intro' ? 0 : cinema ? 0.0 : 0.72;
  view.style.width = `${w}px`; view.style.height = `${hgt}px`;
  studio.resize(w, hgt);
  Object.assign(marks.style, { left: `${studio.gate.x}px`, top: `${studio.gate.y}px`, width: `${gw}px`, height: `${gh}px`, opacity: '' });
}
addEventListener('resize', () => { place(); queueThumbs(); });

addEventListener('keydown', (e) => {
  if (mode === 'intro' || printing || dialog.open) return;
  const typing = /^(TEXTAREA|INPUT)$/.test((e.target as HTMLElement).tagName) && (e.target as HTMLInputElement).type !== 'range';
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !typing) { e.preventDefault(); if (e.shiftKey) step(future, past); else step(past, future); return; }
  if (e.key === 'Escape' && cinema) return setCinema(false);
  if (typing || e.ctrlKey || e.metaKey || e.altKey) return;
  if ((e.key.startsWith('Arrow') ? !(e.target as HTMLElement).closest('.panel,.strip,.split,.sections') : true) && look.key(e.key)) { e.preventDefault(); return; }
  if (e.key === ' ' && !(e.target as HTMLElement).closest('button')) { e.preventDefault(); togglePlay(); }
  else if (e.key === 'c') setCompare(studio.compare === null);
  else if (e.key === 'r') diceB.click();
  else if (e.key === 'f') setCinema(!cinema);
});

// ---------- start ----------
app.dataset.mode = mode;
app.append(
  h('div', { class: 'mark', 'aria-label': 'PIXELINK' }, ...[...'PIXELINK'].map((c) => h('i', { 'aria-hidden': true }, c))),
  switcher('top'), marks, tools, look.hud, look.hint, intro, strip, panel, look.tip, h('footer', { class: 'credit' }, 'Developed by Anshuman'), status, jobBox, h('div', { class: 'drop' }, 'Drop the photo here'),
  h('button', { class: 'tool leave', type: 'button', 'aria-label': 'Leave full screen', onclick: () => setCinema(false) }, icon('close')), file, trackFile, dialog);
FONTS.forEach((f) => void f.load());
paintSection(); refresh(); setPage(0);
studio.set(showcase('words'));
place();
void document.fonts.ready.then(place);
studio.open('pearl', false).then(() => { view.classList.add('on'); place(); if (!calm && mode === 'intro') studio.play(3); }).catch((e) => { console.error(e); view.classList.add('on'); });
