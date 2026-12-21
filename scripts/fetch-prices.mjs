// Fetches delayed daily prices for every stock in data/stocks.json plus KOSPI,
// and writes data/prices.json. Runs in GitHub Actions (Node 20+), no API key.
// Source: Yahoo Finance chart endpoint (unofficial, delayed quotes).
import { readFile, writeFile } from 'node:fs/promises';

const ROOT = new URL('..', import.meta.url);
const stocks = JSON.parse(await readFile(new URL('data/stocks.json', ROOT), 'utf8'));
const OUT = new URL('data/prices.json', ROOT);

const kstDate = (sec) =>
  new Date(sec * 1000 + 9 * 3600 * 1000).toISOString().slice(0, 10);

async function chart(symbol) {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=1y&interval=1d`;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { headers: { 'User-Agent': 'Mozilla/5.0 (jupick price bot)' } });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const json = await res.json();
      const r = json?.chart?.result?.[0];
      if (!r) throw new Error('no result');
      const ts = r.timestamp || [];
      const cl = r.indicators?.quote?.[0]?.close || [];
      const rows = [];
      for (let i = 0; i < ts.length; i++) if (cl[i] != null) rows.push([kstDate(ts[i]), cl[i]]);
      const last = r.meta?.regularMarketPrice ?? rows.at(-1)?.[1];
      const lastDate = kstDate(r.meta?.regularMarketTime ?? ts.at(-1));
      // Make sure today's live price is the last row.
      if (rows.length && rows.at(-1)[0] === lastDate) rows[rows.length - 1][1] = last;
      else rows.push([lastDate, last]);
      if (rows.length < 2) throw new Error('too little data');
      return { rows, last, lastDate, high52: r.meta?.fiftyTwoWeekHigh, low52: r.meta?.fiftyTwoWeekLow };
    } catch (e) {
      if (attempt === 2) { console.warn(`skip ${symbol}: ${e.message}`); return null; }
      await new Promise((ok) => setTimeout(ok, 1500));
    }
  }
}

const back = (rows, n) => rows[Math.max(0, rows.length - 1 - n)][1];
const ret = (a, b) => (b ? Math.round((a / b - 1) * 1000) / 10 : null);
const round = (v) => (v >= 1000 ? Math.round(v) : Math.round(v * 100) / 100);

function summarize(c) {
  const { rows, last } = c;
  const closes = rows.map((r) => r[1]);
  return {
    last: round(last),
    prevClose: round(rows[rows.length - 2][1]),
    lastDate: c.lastDate,
    // About one year of daily closes; dates as YYMMDD to keep the file small.
    dates: rows.map((r) => r[0].slice(2).replace(/-/g, '')),
    closes: closes.map(round),
    high52: round(c.high52 ?? Math.max(...closes)),
    low52: round(c.low52 ?? Math.min(...closes)),
    ret1m: ret(last, back(rows, 21)),
    ret3m: ret(last, back(rows, 63)),
    ret1y: ret(last, rows[0][1]),
  };
}

let previous = {};
try { previous = JSON.parse(await readFile(OUT, 'utf8')); } catch {}

const out = { updatedAt: new Date().toISOString(), sample: false, kospi: null, stocks: {} };
const k = await chart('^KS11');
out.kospi = k ? summarize(k) : previous.kospi ?? null;
for (const s of stocks) {
  const c = await chart(s.yf);
  if (c) out.stocks[s.code] = summarize(c);
  else if (previous.stocks?.[s.code] && !previous.sample) out.stocks[s.code] = previous.stocks[s.code];
  await new Promise((ok) => setTimeout(ok, 250));
}
const got = Object.keys(out.stocks).length;
console.log(`prices for ${got}/${stocks.length} stocks, kospi ${out.kospi ? 'ok' : 'missing'}`);
if (got < stocks.length / 2 || !out.kospi) {
  console.error('Too many failures; keeping the old file.');
  process.exit(1);
}
await writeFile(OUT, JSON.stringify(out) + '\n');
