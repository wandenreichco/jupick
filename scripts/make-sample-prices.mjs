// Writes a placeholder data/prices.json (sample: true) so the app runs before
// the first real price fetch. The app shows a "샘플 시세" notice while sample is true.
import { readFile, writeFile } from 'node:fs/promises';
const ROOT = new URL('..', import.meta.url);
const stocks = JSON.parse(await readFile(new URL('data/stocks.json', ROOT), 'utf8'));
let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
function walk(start, vol) {
  const c = [start]; for (let i = 1; i < 22; i++) c.push(c[i - 1] * (1 + (rnd() - 0.48) * vol));
  const r = (v) => (v >= 1000 ? Math.round(v / 10) * 10 : Math.round(v * 100) / 100);
  const closes = c.map(r); const last = closes.at(-1);
  return { last, prevClose: closes.at(-2), lastDate: '2026-12-21', closes, high52: r(Math.max(...c) * 1.15), low52: r(Math.min(...c) * 0.8), ret1m: Math.round((last / closes[0] - 1) * 1000) / 10, ret3m: null, ret1y: null };
}
const vol = { trend: 0.06, theme: 0.06, growth: 0.04, value: 0.025, div: 0.015, etf: 0.015 };
const out = { updatedAt: new Date().toISOString(), sample: true, kospi: walk(2600, 0.012), stocks: {} };
for (const s of stocks) out.stocks[s.code] = walk(10000 + Math.floor(rnd() * 300) * 1000, vol[s.style]);
await writeFile(new URL('data/prices.json', ROOT), JSON.stringify(out) + '\n');
console.log('sample prices written');
