// Daily fundamentals + latest news per stock from Naver's mobile stock API.
// Output: data/fundamentals.json { updatedAt, stocks: { code: { metrics: {...}, raw: [...], news: [...] } } }
import { readFile, writeFile } from 'node:fs/promises';

const stocks = JSON.parse(await readFile(new URL('../data/stocks.json', import.meta.url)));
const UA = { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148', Referer: 'https://m.stock.naver.com/' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getJSON(url) {
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: UA });
      if (r.ok) return await r.json();
      console.error(url, r.status);
    } catch (e) { console.error(url, e.message); }
    await sleep(800 * (i + 1));
  }
  return null;
}

const num = (v) => {
  if (v == null) return null;
  const m = String(v).replace(/,/g, '').match(/-?\d+(\.\d+)?/);
  return m ? Number(m[0]) : null;
};

function pick(infos, ...names) {
  for (const n of names) {
    const f = infos.find((x) => x.code === n || x.key === n);
    if (f && f.value != null && f.value !== '-' && f.value !== 'N/A') return f.value;
  }
  return null;
}

const out = { updatedAt: new Date().toISOString(), stocks: {} };
let ok = 0;
for (const s of stocks) {
  const it = await getJSON(`https://m.stock.naver.com/api/stock/${s.code}/integration`);
  const infos = (it && (it.totalInfos || [])) || [];
  const etf = (it && (it.etfKeyIndicator || null)) || null;
  const metrics = {
    marketCap: pick(infos, 'marketValue', '시총'),
    per: num(pick(infos, 'per', 'PER')),
    pbr: num(pick(infos, 'pbr', 'PBR')),
    divYield: num(pick(infos, 'dividendYieldRatio', '배당수익률')),
    foreignRate: num(pick(infos, 'foreignRate', '외인소진율')),
  };
  if (etf) {
    metrics.etfTotalFee = num(etf.totalFee ?? etf.totalExpenseRatio);
    metrics.etfNav = etf.nav ?? null;
    metrics.etfDiv = num(etf.dividendYieldTtm ?? etf.dividendYield);
  }
  const nw = await getJSON(`https://m.stock.naver.com/api/news/stock/${s.code}?pageSize=5&page=1`);
  const items = [];
  for (const g of Array.isArray(nw) ? nw : []) for (const n of g.items || []) items.push(n);
  const news = items.slice(0, 5).map((n) => ({ title: n.title || n.titleFull, office: n.officeName, dt: n.datetime, oid: n.officeId, aid: n.articleId }));
  if (infos.length || news.length) ok++;
  out.stocks[s.code] = { metrics, raw: infos.map((x) => ({ code: x.code, key: x.key, value: x.value })), etfKeys: etf ? Object.keys(etf) : null, news };
  await sleep(250);
}
console.log('fundamentals ok', ok, '/', stocks.length);
if (ok < stocks.length / 2) { console.error('too few'); process.exit(1); }
await writeFile(new URL('../data/fundamentals.json', import.meta.url), JSON.stringify(out));
