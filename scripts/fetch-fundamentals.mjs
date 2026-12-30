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

const dec = (t) => String(t || '').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/<[^>]+>/g, '').trim();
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
  metrics.cnsPer = num(pick(infos, 'cnsPer', '추정PER'));
  metrics.dividend = pick(infos, 'dividend', '주당배당금');
  if (etf) {
    metrics.etf = true;
    metrics.fee = num(pick(infos, 'fundPay', '펀드보수')) ?? num(etf.totalFee);
    metrics.divYield = num(etf.dividendYieldTtm);
    metrics.baseIdx = pick(infos, 'etfBaseIdx', '기초지수');
    metrics.marketCap = etf.marketValue || null;
  }
  for (const k of Object.keys(metrics)) if (metrics[k] == null) delete metrics[k];
  // Three pages of the feed, so that about ten headlines survive the name filter below.
  const items = [];
  for (let pg = 1; pg <= 3; pg++) {
    const nw = await getJSON(`https://m.stock.naver.com/api/news/stock/${s.code}?pageSize=20&page=${pg}`);
    const before = items.length;
    for (const g of Array.isArray(nw) ? nw : []) for (const n of g.items || []) items.push(n);
    if (items.length === before) break;
    await sleep(120);
  }
  // Naver's per-stock feed is loose: keep only headlines that actually name the stock.
  const names = (s.alias && s.alias.length ? s.alias : [s.name]).map((n) => n.toLowerCase());
  const hit = (n) => { const tt = dec(n.titleFull || n.title).toLowerCase(); return names.some((nm) => (nm === 'kt' || nm === '기아' ? new RegExp('(^|[^a-z가-힣&])' + nm + '([^a-z&]|$)').test(tt) : tt.includes(nm))); };
  const seen = new Set();
  const news = items.filter(hit).filter((n) => { const k = dec(n.titleFull || n.title).slice(0, 14); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 10).map((n) => ({ t: dec(n.titleFull || n.title), o: n.officeName, d: String(n.datetime || '').slice(0, 8), u: n.officeId && n.articleId ? `https://n.news.naver.com/mnews/article/${n.officeId}/${n.articleId}` : null }));
  if (infos.length || news.length) ok++;
  out.stocks[s.code] = { m: metrics, news };
  await sleep(250);
}
console.log('fundamentals ok', ok, '/', stocks.length);
if (ok < stocks.length / 2) { console.error('too few'); process.exit(1); }
await writeFile(new URL('../data/fundamentals.json', import.meta.url), JSON.stringify(out));
