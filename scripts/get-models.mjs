// Puts Mozilla's open translation models inside the site, so new sentences can be translated once it is online.
// npm run models                 the ten starting languages, to and from English
// npm run models -- hi bn ta     only these (English is always included)
// npm run models -- all          all 32 languages
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';

const REGISTRY = 'https://storage.googleapis.com/moz-fx-translations-data--303e-prod-translations-data/db/models.json';
const OUT = 'public/languages', PIECE = 20e6; // some free hosts refuse files over 25 MB
const known = [...readFileSync('src/translate/languages.ts', 'utf8').matchAll(/\bL\('([\w-]+)'/g)].map((m) => m[1]);
const asked = process.argv.slice(2);
const wanted = (asked.includes('all') ? known : asked.length ? asked : ['hi', 'bn', 'ar', 'ja', 'zh-Hans', 'es', 'fr', 'ko', 'ru']).filter((c) => c !== 'en');
const odd = wanted.filter((c) => !known.includes(c));
if (odd.length) { console.error(`Unknown language: ${odd.join(', ')}\nChoose from: ${known.join(' ')}`); process.exit(1); }

const get = async (url) => {
  for (let i = 0; ; i++) {
    try { const r = await fetch(url); if (!r.ok) throw new Error(`${r.status} for ${url}`); return Buffer.from(await r.arrayBuffer()); }
    catch (e) { if (i === 2) throw e; await new Promise((ok) => setTimeout(ok, 1500 * (i + 1))); }
  }
};
const tag = (c) => (c === 'zh-Hans' ? 'zh' : c === 'zh-Hant' ? 'zh_hant' : c);
const { baseUrl, models } = JSON.parse(await get(REGISTRY));
const rank = (e) => (e.releaseStatus?.startsWith('Release') ? 10 : 0) + ({ 'base-memory': 3, base: 2, tiny: 1 }[e.architecture] ?? 0);

mkdirSync(OUT, { recursive: true });
const old = existsSync(`${OUT}/index.json`) ? JSON.parse(readFileSync(`${OUT}/index.json`, 'utf8')).models : {};
const index = {}, jobs = [];
for (const c of wanted) for (const pair of [`en-${tag(c)}`, `${tag(c)}-en`]) {
  const best = [...(models[pair] ?? [])].filter((e) => e.files.model && e.files.lexicalShortlist && (e.files.vocab || (e.files.srcVocab && e.files.trgVocab))).sort((x, y) => rank(y) - rank(x))[0];
  if (!best) { console.warn(`No model for ${pair}; skipped.`); continue; }
  const files = {};
  index[pair] = [{ architecture: best.architecture, releaseStatus: best.releaseStatus, files }];
  for (const k of ['model', 'lexicalShortlist', 'vocab', 'srcVocab', 'trgVocab']) if (best.files[k]) jobs.push(async () => {
    const from = best.files[k], path = `${pair}-${k}`, had = old[pair]?.[0].files[k];
    if (had?.origin === from.path && Array.from({ length: had.pieces }, (_, i) => `${OUT}/${path}.${i}.bin`).every(existsSync)) { files[k] = had; return; }
    const packed = await get(`${baseUrl}/${from.path}`);
    if (from.uncompressedHash && createHash('sha256').update(gunzipSync(packed)).digest('hex') !== from.uncompressedHash) throw new Error(`${path} arrived damaged. Run this again.`);
    const pieces = Math.ceil(packed.length / PIECE);
    for (let i = 0; i < pieces; i++) writeFileSync(`${OUT}/${path}.${i}.bin`, packed.subarray(i * PIECE, (i + 1) * PIECE));
    files[k] = { path, pieces, size: packed.length, uncompressedHash: from.uncompressedHash, origin: from.path };
    console.log(`${path}  ${(packed.length / 1e6).toFixed(1)} MB`);
  });
}
await Promise.all([0, 1, 2, 3].map(async () => { for (let j; (j = jobs.shift()); ) await j(); }));
writeFileSync(`${OUT}/index.json`, JSON.stringify({ models: index }));
const total = Object.values(index).flatMap((e) => Object.values(e[0].files)).reduce((n, f) => n + f.size, 0);
console.log(`Ready: ${wanted.length} languages plus English, ${Math.round(total / 1e6)} MB in ${OUT}.`);
