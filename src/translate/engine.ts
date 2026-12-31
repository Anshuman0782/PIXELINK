import { language } from './languages';
/**
 * Translation that runs on the visitor's own device. The engine is Bergamot, the one inside Firefox.
 * Its open models come from this site's own copy, or from Mozilla's public store while developing, and are then kept by the browser.
 * Only model files are requested. The text itself never leaves the page.
 */
const REGISTRY = 'https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/db/models.json';
const CACHE = 'pixelink-translate-1';
const PACKED = 0.8; // files travel compressed; used only to estimate sizes before a download starts

interface Entry { architecture: string; releaseStatus: string | null; files: Record<string, { path: string; uncompressedSize?: number; uncompressedHash?: string; pieces?: number; size?: number }>; home?: string }
interface Registry { baseUrl: string; models: Record<string, Entry[]> }
interface Part { url: string; from: string[]; hash?: string; guess: number }
interface Model { from: string; to: string; bin: Part; lex: Part; vocabs: Part[]; parts: Part[] }

let registry: Promise<Registry> | null = null;
const openCache = async () => { try { return await caches.open(CACHE); } catch { return null; } };
/** Mozilla's store answers web pages on localhost only, so a published site has to carry its own copy (npm run models). */
const HOME = /^(localhost|.+\.localhost)$/.test(location.hostname);

async function listing(url: string): Promise<Registry | null> {
  const cache = await openCache();
  try {
    const r = await fetch(url);
    if (!r.ok || !/json/.test(r.headers.get('content-type') ?? '')) return null;
    await cache?.put(url, r.clone()).catch(() => {});
    return (await r.json()) as Registry;
  } catch { const kept = await cache?.match(url); return kept ? ((await kept.json()) as Registry) : null; }
}
function catalogue(): Promise<Registry> {
  registry ??= (async () => {
    const own = new URL('languages/', document.baseURI).href, [mine, theirs] = await Promise.all([listing(`${own}index.json`), HOME ? listing(REGISTRY) : null]);
    if (!mine && !theirs) { registry = null; throw new Error('No language files'); }
    for (const list of Object.values(mine?.models ?? {})) for (const x of list) x.home = own;
    return { baseUrl: theirs?.baseUrl ?? own, models: { ...theirs?.models, ...mine?.models } };
  })();
  return registry;
}

const tag = (c: string) => (c === 'zh-Hans' ? 'zh' : c === 'zh-Hant' ? 'zh_hant' : c);
/** Picks the best released model for one direction, preferring the build that needs less memory. */
async function model(from: string, to: string): Promise<Model> {
  const { baseUrl, models } = await catalogue();
  const rank = (e: Entry) => (e.releaseStatus?.startsWith('Release') ? 10 : 0) + ({ 'base-memory': 3, base: 2, tiny: 1 }[e.architecture] ?? 0);
  const best = [...(models[`${tag(from)}-${tag(to)}`] ?? [])].filter((e) => e.files.model && e.files.lexicalShortlist && (e.files.vocab || (e.files.srcVocab && e.files.trgVocab))).sort((x, y) => rank(y) - rank(x))[0];
  if (!best) throw new Error(`No model for ${language(from).name} to ${language(to).name}`);
  const part = (k: string, guess: number): Part => { const p = best.files[k]; const url = best.home ? `${best.home}${p.path}?${(p.uncompressedHash ?? String(p.size)).slice(0, 12)}` : `${baseUrl}/${p.path}`; return { url, from: best.home ? Array.from({ length: p.pieces ?? 1 }, (_, i) => `${best.home}${p.path}.${i}.bin`) : [url], hash: p.uncompressedHash, guess: p.size ?? (p.uncompressedSize ?? guess) * PACKED }; };
  const bin = part('model', 32e6), lex = part('lexicalShortlist', 2.5e6), vocabs = best.files.vocab ? [part('vocab', 6e5)] : [part('srcVocab', 6e5), part('trgVocab', 6e5)];
  return { from, to, bin, lex, vocabs, parts: [bin, lex, ...vocabs] };
}
const route = (from: string, to: string): [string, string][] => (from === to ? [] : from === 'en' || to === 'en' ? [[from, to]] : [[from, 'en'], ['en', to]]);

/** Roughly how many bytes are still to be downloaded (shared models count once), and the languages this site has no files for. */
export async function missingBytes(from: string, to: string[]): Promise<{ bytes: number; absent: string[] }> {
  const cache = await openCache(), seen = new Set<string>();
  const absent: string[] = [];
  let bytes = 0;
  await catalogue();
  for (const t of to) {
    let parts: Part[];
    try { parts = (await Promise.all(route(from, t).map(([a, b]) => model(a, b)))).flatMap((m) => m.parts); } catch { absent.push(t); continue; }
    for (const p of parts) {
      if (seen.has(p.url)) continue;
      seen.add(p.url);
      if (!(await cache?.match(p.url))) bytes += p.guess;
    }
  }
  return { bytes, absent };
}

const unpack = async (b: Blob) => {
  const [x, y] = new Uint8Array(await b.slice(0, 2).arrayBuffer());
  return x === 0x1f && y === 0x8b ? new Response(b.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer() : b.arrayBuffer(); // some servers unpack on the way
};
/** Two languages may need the same file at once (the first leg through English), so it is fetched a single time. */
const flights = new Map<string, { done: Promise<ArrayBuffer>; watch: ((got: number, size: number) => void)[] }>();
function grab(p: Part, on: (got: number, size: number) => void, signal: AbortSignal): Promise<ArrayBuffer> {
  const now = flights.get(p.url);
  if (now) { now.watch.push(on); return now.done; }
  const watch = [on], done = fetchPart(p, (g, n) => watch.forEach((w) => w(g, n)), signal).finally(() => flights.delete(p.url));
  flights.set(p.url, { done, watch });
  return done;
}
async function fetchPart(p: Part, on: (got: number, size: number) => void, signal: AbortSignal): Promise<ArrayBuffer> {
  const cache = await openCache(), kept = await cache?.match(p.url);
  if (kept) { const b = await kept.blob(); on(b.size, b.size); return unpack(b); }
  const bits: BlobPart[] = [];
  let at = 0;
  for (const url of p.from) {
    const res = await fetch(url, { signal });
    if (!res.ok || !res.body || /html/.test(res.headers.get('content-type') ?? '')) throw new Error(`Download failed (${res.status})`);
    const size = p.from.length > 1 ? p.guess : +(res.headers.get('content-length') ?? 0) || p.guess, reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bits.push(value as Uint8Array<ArrayBuffer>); at += value.length; on(Math.min(at, size), size);
    }
  }
  const packed = new Blob(bits), raw = await unpack(packed);
  // The registry publishes a checksum for each model, so a damaged download is never kept.
  if (p.hash && crypto.subtle) {
    const sum = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', raw)), (b) => b.toString(16).padStart(2, '0')).join('');
    if (sum !== p.hash) throw new Error('Download was damaged');
  }
  await cache?.put(p.url, new Response(packed)).catch(() => {});
  return raw;
}

// ---------- worker ----------
let worker: Worker | null = null, serial = 0, ready: Promise<unknown> | null = null;
const waiting = new Map<number, { ok: (v: never) => void; no: (e: Error) => void }>();
function call<R>(name: string, ...args: unknown[]): Promise<R> {
  if (!worker) {
    worker = new Worker(new URL('runtime/translate/translator-worker.js', document.baseURI));
    worker.onmessage = ({ data }) => { const p = waiting.get(data.id); waiting.delete(data.id); if (data.error) p?.no(new Error(data.error.message ?? 'Translation failed')); else p?.ok(data.result as never); };
    worker.onerror = (e) => { e.preventDefault(); reset(new Error('The translator stopped')); };
  }
  return new Promise<R>((ok, no) => { const id = ++serial; waiting.set(id, { ok: ok as (v: never) => void, no }); worker!.postMessage({ id, name, args }); });
}
function reset(e: Error) { worker?.terminate(); worker = null; ready = null; loaded.clear(); waiting.forEach((p) => p.no(e)); waiting.clear(); }
const loaded = new Set<string>();

async function load(m: Model, on: (part: Part, got: number, size: number) => void, signal: AbortSignal) {
  const key = `${m.from}>${m.to}`;
  if (loaded.has(key)) { m.parts.forEach((p) => on(p, 1, 1)); return; }
  const [bin, lex, ...v] = await Promise.all(m.parts.map((p) => grab(p, (got, size) => on(p, got, size), signal)));
  return async () => {
    ready ??= call('initialize', { cacheSize: 0 });
    await ready;
    if (loaded.has(key)) return;
    await call('loadTranslationModel', { from: m.from, to: m.to }, { model: bin, shortlist: lex, vocabs: v });
    loaded.add(key);
  };
}

export interface TranslateEvents { progress: (code: string, share: number) => void; done: (code: string, text: string) => void; failed: (code: string, why: Error) => void }

/** Translates into every language asked for. Downloads overlap; the translating itself takes turns. */
export async function translateAll(text: string, from: string, to: string[], on: TranslateEvents, signal: AbortSignal) {
  let turn: Promise<unknown> = Promise.resolve();
  const queue = [...to];
  const one = async (code: string) => {
    try {
      const legs = await Promise.all(route(from, code).map(([a, b]) => model(a, b))), sizes = new Map(legs.flatMap((m) => m.parts).map((p) => [p.url, [0, p.guess]]));
      const tick = (p: Part, got: number, size: number) => {
        sizes.set(p.url, [got, size]);
        let a = 0, b = 0;
        for (const [g, n] of sizes.values()) { a += g; b += n; }
        on.progress(code, Math.min(1, a / b));
      };
      const mounts: ((() => Promise<void>) | undefined)[] = [];
      for (const m of legs) mounts.push(await load(m, tick, signal));
      const mine = turn.then(async () => {
        if (signal.aborted) throw new DOMException('Stopped', 'AbortError');
        for (const mount of mounts) await mount?.();
        const r = await call<{ target: { text: string } }[]>('translate', { models: legs.map((m) => ({ from: m.from, to: m.to })), texts: text.split('\n').map((t) => ({ text: t, html: false })) });
        // Memory inside the engine is limited, so a finished target language makes room for the next.
        const last = legs[legs.length - 1];
        if (last.from === 'en' && last.to !== 'en') { await call('freeTranslationModel', { from: last.from, to: last.to }); loaded.delete(`${last.from}>${last.to}`); }
        return r.map((x) => x.target.text.trim()).join('\n');
      });
      turn = mine.catch(() => {});
      const out = await mine;
      if (!out) throw new Error(`Nothing came back for ${language(code).name}`);
      on.done(code, out);
    } catch (e) { on.failed(code, e as Error); }
  };
  await Promise.all([0, 1, 2].map(async () => { for (;;) { const c = queue.shift(); if (!c || signal.aborted) return; await one(c); } }));
}
/** Forgets every downloaded model. */
export const clearModels = () => caches.delete(CACHE).catch(() => false);
