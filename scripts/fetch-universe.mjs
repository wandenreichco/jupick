// The searchable universe: every KOSPI and KOSDAQ stock with a delayed price each.
// Source: Naver's mobile stock API (market-cap ranking pages). Output: data/universe.json
// { updatedAt, stocks: [[code, name, market(0 KOSPI, 1 KOSDAQ), price, changePct, capEok, tradingValue], ...] }
import { readFile, writeFile } from 'node:fs/promises';

const OUT = new URL('../data/universe.json', import.meta.url);
const UA = { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148', Referer: 'https://m.stock.naver.com/' };
// Every listed common and preferred stock. A page is 100 rows; stop at the first short page.
const MAX_PAGES = 30;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const num = (v) => {
  if (v == null) return null;
  const m = String(v).replace(/,/g, '').match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
};

async function page(market, n) {
  const url = `https://m.stock.naver.com/api/stocks/marketValue/${market}?page=${n}&pageSize=100`;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: UA });
      if (r.ok) return await r.json();
      console.error(url, r.status);
    } catch (e) { console.error(url, e.message); }
    await sleep(1000 * (i + 1));
  }
  return null;
}

const rows = [];
let shown = false;
for (const [mi, market] of ['KOSPI', 'KOSDAQ'].entries()) {
  let got = 0;
  for (let n = 1; n <= MAX_PAGES; n++) {
    const j = await page(market, n);
    const list = (j && (j.stocks || j.result || j.items)) || [];
    if (n === 1 && j) console.log(market, 'totalCount', j.totalCount);
    got += list.length;
    if (!shown && list[0]) { console.log('sample', JSON.stringify(list[0])); shown = true; }
    for (const s of list) {
      const code = s.itemCode || s.code;
      const name = s.stockName || s.name;
      const price = num(s.closePrice);
      if (!/^[0-9A-Z]{6}$/.test(code || '') || !name || !price) continue;
      if (s.stockEndType && s.stockEndType !== 'stock') continue;
      let chg = num(s.fluctuationsRatio) || 0;
      const dir = s.compareToPreviousPrice && s.compareToPreviousPrice.name;
      if (chg > 0 && (dir === 'FALLING' || dir === 'LOWER_LIMIT')) chg = -chg;
      rows.push([code, String(name).trim(), mi, price, Math.round(chg * 100) / 100, Math.round(num(s.marketValue) || 0), Math.round(num(s.accumulatedTradingValue ?? s.tradingValue ?? s.accTradingValue) || 0)]);
    }
    await sleep(250);
    if (list.length < 100) break;
  }
  console.log(market, 'rows read', got);
}
console.log(`universe ${rows.length} stocks`);
if (rows.length < 200) {
  console.error('Too few rows; keeping the old file.');
  process.exit(1);
}
await writeFile(OUT, JSON.stringify({ updatedAt: new Date().toISOString(), stocks: rows }) + '\n');
