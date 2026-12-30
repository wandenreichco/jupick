// One year of daily closes for each universe stock that is not already in data/prices.json.
// Output: data/hist/{code}.json { u, dates: [YYMMDD], closes: [] }. A file younger than 20 hours is left alone,
// so only the first run of a day does the work. The folder is kept between runs by the workflow cache, not git.
import { readFile, writeFile, mkdir } from 'node:fs/promises';

const ROOT = new URL('..', import.meta.url);
const uni = JSON.parse(await readFile(new URL('data/universe.json', ROOT), 'utf8')).stocks;
const pool = new Set(JSON.parse(await readFile(new URL('data/stocks.json', ROOT), 'utf8')).map((s) => s.code));
const DIR = new URL('data/hist/', ROOT);
await mkdir(DIR, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const kstDate = (sec) => new Date(sec * 1000 + 9 * 3600 * 1000).toISOString().slice(0, 10);
const round = (v) => (v >= 1000 ? Math.round(v) : Math.round(v * 100) / 100);

async function chart(symbol) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1y&interval=1d`;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (jupick price bot)' } });
      if (res.status === 429) { await sleep(8000); throw new Error('HTTP 429'); }
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const r = (await res.json())?.chart?.result?.[0];
      const ts = r?.timestamp || [], cl = r?.indicators?.quote?.[0]?.close || [];
      const rows = [];
      for (let i = 0; i < ts.length; i++) if (cl[i] != null) rows.push([kstDate(ts[i]), cl[i]]);
      if (rows.length < 2) throw new Error('too little data');
      return rows;
    } catch (e) {
      if (attempt === 1) { console.warn(`skip ${symbol}: ${e.message}`); return null; }
      await sleep(1200);
    }
  }
}

let fresh = 0, got = 0, failed = 0;
const started = Date.now();
for (const [code, , market] of uni) {
  if (pool.has(code)) continue;
  const file = new URL(code + '.json', DIR);
  const age = await readFile(file, 'utf8').then((t) => Date.now() - Date.parse(JSON.parse(t).u), () => Infinity);
  if (age < 20 * 3600 * 1000) { fresh++; continue; } // NaN (unreadable file) falls through and is fetched again
  if (Date.now() - started > 9 * 60 * 1000) break; // never hold the deploy for long; the next run continues
  const rows = await chart(code + (market === 1 ? '.KQ' : '.KS'));
  if (!rows) { failed++; await sleep(300); continue; }
  await writeFile(file, JSON.stringify({ u: new Date().toISOString(), dates: rows.map((r) => r[0].slice(2).replace(/-/g, '')), closes: rows.map((r) => round(r[1])) }));
  got++;
  await sleep(200);
}
console.log(`history: ${got} fetched, ${fresh} fresh, ${failed} failed`);
