import { TINTS } from '../engine/renderer';
import type { Settings } from '../state';
import type { Studio } from '../studio';
import { guessSource, isRTL, language, LANGUAGES } from '../translate/languages';
import { known, PHRASES } from '../translate/phrases';
import { h, icon, type Control } from './dom';

export const MAX_LANGUAGES = 16;
type State = { kind: 'wait' } | { kind: 'load'; share: number } | { kind: 'ready' } | { kind: 'failed' };
export const megabytes = (n: number) => `${Math.max(1, Math.round(n / 1e6))} MB`;

/** The sentence, the languages it goes into, and the translating itself. */
export function tongues(studio: Studio, change: (p: Partial<Settings>, sync?: boolean) => void, say: (t: string, p?: number, bad?: boolean) => void) {
  const S = () => studio.settings, state = new Map<string, State>();
  let run: AbortController | null = null, note = '';
  /** The sentence the current translations belong to. */
  let doneFor = '';
  const stampOf = (s: Settings) => `${s.source}|${s.phrase.trim()}`;

  const phrase = h('textarea', { rows: 3, id: 'phrase', placeholder: PHRASES[0], maxLength: 600, oninput: () => {
    const text = phrase.value, source = guessSource(text, S().source);
    change({ phrase: text, source, langs: S().langs.includes(source) ? S().langs : [source, ...S().langs].slice(0, MAX_LANGUAGES) }); source_.value = source; ready(); paint();
  } });
  const source_ = h('select', { id: 'source', onchange: () => { const c = source_.value; change({ source: c, langs: S().langs.includes(c) ? S().langs : [c, ...S().langs].slice(0, MAX_LANGUAGES) }); ready(); paint(); } }, ...LANGUAGES.map((l) => h('option', { value: l.code }, l.name)));
  const ideas = h('div', { class: 'ideas' }, ...PHRASES.map((p) => h('button', { type: 'button', onclick: () => { stop(); phrase.value = p; change({ phrase: p, source: 'en', langs: S().langs.includes('en') ? S().langs : ['en', ...S().langs].slice(0, MAX_LANGUAGES) }, true); ready(); paint(); } }, p)));
  const act = h('button', { class: 'main', type: 'button', onclick: () => { if (run) stop(); else void translate(); } }), info = h('p', { class: 'note' });
  const list = h('ul', { class: 'tongues' }), rest = h('div', { class: 'more-tongues' }), count = h('span', { class: 'count' });
  const adder = h('details', {}, h('summary', {}, 'Add languages'), rest);

  /** Uses the ready-made translations when the sentence is one of the bundled ones. */
  function ready(): boolean {
    const s = S(), k = known(s.phrase.trim() || PHRASES[0], s.phrase.trim() ? s.source : 'en');
    if (!k) return false;
    const lines = Object.fromEntries(s.langs.map((c) => [c, doneFor === stampOf(s) && s.lines[c] ? s.lines[c] : k[c]]));
    doneFor = stampOf(s); state.clear(); change({ lines });
    return true;
  }
  const missing = () => { const s = S(); return s.langs.filter((c) => c !== s.source && (doneFor !== stampOf(s) || !s.lines[c])); };
  function stop() { run?.abort(); run = null; for (const [c, x] of state) if (x.kind !== 'ready') state.delete(c); paint(); }

  async function translate(only?: string[]) {
    if (run || ready()) { paint(); return; }
    const s = S(), text = s.phrase.trim(), fresh = doneFor !== stampOf(s), todo = only ?? missing();
    if (!text || !todo.length) return;
    const job = (run = new AbortController()), mark = stampOf(s);
    doneFor = mark; note = '';
    todo.forEach((c) => state.set(c, { kind: 'wait' }));
    let lines: Record<string, string> = { ...(fresh ? {} : s.lines), [s.source]: text }, timer = 0, failed = 0, offline = false;
    const apply = () => { clearTimeout(timer); timer = 0; if (stampOf(S()) === mark) change({ lines: { ...S().lines, ...lines } }); };
    change({ lines }); paint();
    const overall = () => { let n = 0; for (const c of todo) { const x = state.get(c); n += x?.kind === 'ready' || x?.kind === 'failed' ? 1 : x?.kind === 'load' ? x.share * 0.94 : 0; } return n / todo.length; };
    const { translateAll } = await import('../translate/engine');
    say('Translating', 0);
    await translateAll(text, s.source, todo, {
      progress: (c, share) => { if (run === job) { state.set(c, { kind: 'load', share }); row(c); say('Translating', overall()); } },
      done: (c, out) => { if (run !== job) return; lines = { ...lines, [c]: out }; state.set(c, { kind: 'ready' }); row(c); say('Translating', overall()); if (!timer) timer = window.setTimeout(apply, 900); },
      failed: (c, why) => { if (run !== job || why.name === 'AbortError') return; console.warn(`Translation to ${c} failed.`, why); failed++; offline ||= !navigator.onLine || /fetch|network/i.test(why.message); state.set(c, { kind: 'failed' }); row(c); },
    }, job.signal);
    if (run !== job) { if (lines) apply(); say(''); return; }
    run = null; apply(); paint();
    if (failed) say(offline ? 'Some languages couldn’t be downloaded. Check the connection, then try again.' : `${failed} ${failed === 1 ? 'language' : 'languages'} couldn’t be translated. Try again, or type ${failed === 1 ? 'it' : 'them'} yourself.`, undefined, true);
    else say('');
  }

  const rows = new Map<string, HTMLElement>();
  /** Refreshes one language's progress without touching the rest, so typing is never interrupted. */
  function row(c: string) {
    const e = rows.get(c);
    if (!e) return;
    const x = state.get(c), s = S(), empty = doneFor !== stampOf(s) || !s.lines[c];
    const text = c === s.source ? 'your words' : x?.kind === 'wait' ? 'waiting' : x?.kind === 'load' ? (x.share < 1 ? `${Math.round(x.share * 100)}%` : 'translating') : x?.kind === 'failed' ? 'didn’t load' : empty && x?.kind !== 'ready' ? 'not translated yet' : '';
    e.querySelector('.state')!.textContent = text;
    e.style.setProperty('--p', x?.kind === 'load' ? String(x.share) : '0');
    e.classList.toggle('stale', empty && c !== s.source && x?.kind !== 'ready');
    const input = e.querySelector('textarea')!;
    if (document.activeElement !== input) { const v = c === s.source ? s.phrase.trim() || s.lines[c] || PHRASES[0] : empty ? '' : s.lines[c]; if (input.value !== v) input.value = v; }
  }
  let sizeJob = 0;
  function paint() {
    const s = S(), todo = missing(), able = !!known(s.phrase.trim() || PHRASES[0], s.phrase.trim() ? s.source : 'en');
    if (document.activeElement !== phrase) phrase.value = s.phrase;
    source_.value = s.source;
    const seen = [...rows.keys()].join(), want = s.langs.join();
    if (seen !== want) {
      rows.clear();
      list.replaceChildren(...s.langs.map((c, i) => {
        const l = language(c);
        const input = h('textarea', { rows: 1, 'aria-label': `${l.name} translation`, dir: isRTL(l.script) ? 'rtl' : 'ltr', placeholder: 'Type it yourself, or translate', oninput: () => { doneFor = stampOf(S()); state.set(c, { kind: 'ready' }); if (c === S().source) { phrase.value = input.value; change({ phrase: input.value, lines: { ...S().lines, [c]: input.value } }); doneFor = stampOf(S()); } else change({ lines: { ...S().lines, [c]: input.value } }); } });
        input.lang = l.voice;
        const e = h('li', { style: `--hue:${TINTS[i % TINTS.length]}`, onpointerenter: (ev: Event) => { if ((ev as PointerEvent).pointerType === 'mouse') studio.light(c); }, onpointerleave: () => studio.light(null) },
          h('button', { type: 'button', class: 'go-to', title: `Show ${l.name} in the picture`, onclick: () => studio.visit(c) }, h('i'), h('b', { lang: l.voice }, l.native), l.name !== l.native && h('span', {}, l.name)),
          h('span', { class: 'state' }),
          h('button', { type: 'button', class: 'take', 'aria-label': `Remove ${l.name}`, title: `Remove ${l.name}`, onclick: () => { studio.light(null); change({ langs: S().langs.filter((x) => x !== c) }); paint(); } }, icon('close')), input);
        rows.set(c, e);
        return e;
      }));
    }
    s.langs.forEach(row);
    list.querySelectorAll<HTMLElement>('.take').forEach((b, i) => { b.hidden = s.langs.length < 2 || s.langs[i] === s.source; });
    rest.replaceChildren(...LANGUAGES.filter((l) => !s.langs.includes(l.code)).map((l) => h('button', { type: 'button', disabled: s.langs.length >= MAX_LANGUAGES, onclick: () => { change({ langs: [...S().langs, l.code] }); if (!ready()) paint(); paint(); } }, h('b', { lang: l.voice }, l.native), l.name !== l.native && h('span', {}, l.name))));
    count.textContent = `${s.langs.length} of ${MAX_LANGUAGES}`;
    act.hidden = !run && (able || !todo.length || !s.phrase.trim());
    act.textContent = run ? 'Stop' : `Translate into ${todo.length} ${todo.length === 1 ? 'language' : 'languages'}`;
    act.classList.toggle('quiet', !!run); act.classList.toggle('main', !run);
    info.textContent = run ? 'You can keep working while the languages arrive.' : able ? 'This line is ready in all 32 languages.' : note;
    if (!able && !run && todo.length) {
      const id = ++sizeJob;
      void size(s.source, todo).then((t) => { if (id === sizeJob && !run) info.textContent = note = t; });
    } else if (!able && !run) info.textContent = 'Every translation can be edited by hand.';
  }
  return {
    phrase, source: source_, ideas, act, info, list, adder, count, translate, stop, ready, paint,
    adopt: () => { const s = S(); doneFor = Object.keys(s.lines).length > 1 ? stampOf(s) : ''; state.clear(); ready(); paint(); },
    control: { el: list, sync: paint } as Control,
  };
}

/** Says plainly what translating will cost before anything is downloaded. */
export async function size(source: string, to: string[]): Promise<string> {
  try {
    const { bytes, absent } = await (await import('../translate/engine')).missingBytes(source, to), rest = absent.length ? ` This site has no files for ${absent.map((c) => language(c).name).join(', ')}, so type ${absent.length > 1 ? 'those' : 'that one'} yourself.` : '';
    if (absent.length === to.length) return rest.trim();
    return (bytes ? `Translates on your device. Downloads free language files once, about ${megabytes(bytes)}.` : 'Translates on your device. The language files are already here.') + rest;
  } catch { return navigator.onLine ? 'This site can’t translate new sentences right now. The ready lines work, and you can type translations yourself.' : 'You’re offline. Translating a new sentence needs a connection the first time.'; }
}
