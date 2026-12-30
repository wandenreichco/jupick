// Intraday closes for the "me vs KOSPI" chart: 30-minute bars for about a month and 5-minute bars for the latest session.
// Output: data/intra.json (KOSPI + the card pool on one shared timeline) and data/intra/{code}.json for the largest
// searchable stocks. Kept between runs by the workflow cache, not git. Times are bar END times, KST, as YYMMDDHHMM.
// Yahoo stops before the closing auction, so 15:30 is not here: the app takes it from the daily close.
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const ROOT = new URL('..', import.meta.url);
const json = async (p) => JSON.parse(await readFile(new URL(p, ROOT), 'utf8'));
const EXT = 200;                    // how many searchable stocks outside the pool get their own file
const BUDGET = 4 * 60 * 1000;       // never hold the deploy for long
const DIR = new URL('data/intra/', ROOT);
await mkdir(DIR, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const round = (v) => (v >= 1000 ? Math.round(v) : Math.round(v * 100) / 100);
const key = (sec) => +new Date(sec * 1000 + 9 * 3600 * 1000).toISOString().slice(2, 16).replace(/\D/g, '');

async function bars(symbol, range, min) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${min}m`;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (jupick price bot)' } });
      if (res.status === 429) { await sleep(8000); throw new Error('HTTP 429'); }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const r = (await res.json())?.chart?.result?.[0];
      const ts = r?.timestamp || [], cl = r?.indicators?.quote?.[0]?.close || [];
      const out = [];
      for (let i = 0; i < ts.length; i++) {
        if (cl[i] == null || ts[i] % (min * 60)) continue;            // the last row can be a live tick off the grid
        const end = ts[i] + min * 60;
        if (end * 1000 > Date.now()) continue;                        // bar still open
        if (key(end) % 10000 >= 1530) continue;                       // the official close owns 15:30
        out.push([key(end), round(cl[i])]);
      }
      return out;
    } catch (e) {
      if (attempt === 1) { console.warn(`skip ${symbol} ${min}m: ${e.message}`); return null; }
      await sleep(1200);
    }
  }
}
async function both(symbol) {
  const a = await bars(symbol, '1mo', 30); await sleep(120);
  const b = await bars(symbol, '1d', 5); await sleep(120);
  return a && a.length ? { a, b: b || [] } : null;
}

const started = Date.now();
const old = await json('data/intra.json').catch(() => null);
if (old && Date.now() - Date.parse(old.u) < 8 * 60 * 1000) { console.log('intraday: still fresh'); process.exit(0); }

const k = await both('^KS11');
if (!k) { console.error('intraday: no KOSPI, keeping the old file'); process.exit(1); }
const t30 = k.a.map((r) => r[0]), t5 = k.b.map((r) => r[0]);
const fit = (t, rows) => { const m = new Map(rows); return t.map((x) => m.get(x) ?? null); };
const out = { u: new Date().toISOString(), t30, t5, s: { KOSPI: [k.a.map((r) => r[1]), k.b.map((r) => r[1])] } };
let got = 0, ext = 0;
for (const s of await json('data/stocks.json')) {
  const r = await both(s.yf);
  if (r) { out.s[s.code] = [fit(t30, r.a), fit(t5, r.b)]; got++; }
}
await writeFile(new URL('data/intra.json', ROOT), JSON.stringify(out) + '\n');

const uni = await json('data/universe.json').then((u) => u.stocks, () => []);
const rest = uni.filter((r) => !out.s[r[0]]).sort((a, b) => (b[5] || 0) - (a[5] || 0)).slice(0, EXT);
for (const [code, , market] of rest) {
  if (Date.now() - started > BUDGET) break;
  const r = await both(code + (market === 1 ? '.KQ' : '.KS'));
  if (!r) continue;
  await writeFile(new URL(code + '.json', DIR), JSON.stringify({ t30: r.a.map((x) => x[0]), t5: r.b.map((x) => x[0]), s: [r.a.map((x) => x[1]), r.b.map((x) => x[1])] }));
  ext++;
}
console.log(`intraday: pool ${got}, others ${ext}, ${t30.length}+${t5.length} points, ${Math.round((Date.now() - started) / 1000)}s`);
