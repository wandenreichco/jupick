// Latest headlines for the largest stocks outside the card pool (the pool's news comes with fundamentals).
// Source: Naver's mobile stock API. Output: data/newsx.json { updatedAt, stocks: { code: { news: [...] } } }
import { readFile, writeFile } from 'node:fs/promises';

const UA = { 'User-Agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Mobile/15E148', Referer: 'https://m.stock.naver.com/' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const dec = (t) => String(t || '').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/<[^>]+>/g, '').trim();
const pool = new Set(JSON.parse(await readFile('data/stocks.json', 'utf8')).map((s) => s.code));
const uni = JSON.parse(await readFile('data/universe.json', 'utf8')).stocks.filter((r) => !pool.has(r[0])).sort((a, b) => b[5] - a[5]).slice(0, 500);
const out = { updatedAt: new Date().toISOString(), stocks: {} };
const started = Date.now();
let ok = 0;
for (const [code, name] of uni) {
  if (Date.now() - started > 5 * 60 * 1000) break;
  try {
    const r = await fetch(`https://m.stock.naver.com/api/news/stock/${code}?pageSize=20&page=1`, { headers: UA });
    if (!r.ok) throw new Error('HTTP ' + r.status);
    const j = await r.json();
    const items = [];
    for (const g of Array.isArray(j) ? j : []) for (const n of g.items || []) items.push(n);
    // Keep only headlines that name the company; the feed is loose. Very short names match too much, so they need a word boundary.
    const nm = name.replace(/우[A-Z]?$|\d*우[A-Z]?$/, '').toLowerCase();
    const hit = (n) => { const t = dec(n.titleFull || n.title).toLowerCase(); return nm.length <= 2 ? new RegExp('(^|[^a-z가-힣&])' + nm.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^a-z&]|$)').test(t) : t.includes(nm); };
    const seen = new Set();
    const news = items.filter(hit).filter((n) => { const k = dec(n.titleFull || n.title).slice(0, 14); if (seen.has(k)) return false; seen.add(k); return true; }).slice(0, 6)
      .map((n) => ({ t: dec(n.titleFull || n.title), o: n.officeName, d: String(n.datetime || '').slice(0, 8), u: n.officeId && n.articleId ? `https://n.news.naver.com/mnews/article/${n.officeId}/${n.articleId}` : null }));
    if (news.length) { out.stocks[code] = { news }; ok++; }
  } catch (e) { console.warn('skip', code, e.message); }
  await sleep(120);
}
console.log(`newsx: ${ok} stocks with headlines of ${uni.length}`);
if (ok < 20) { console.error('Too few; keeping the old file.'); process.exit(1); }
await writeFile('data/newsx.json', JSON.stringify(out) + '\n');
