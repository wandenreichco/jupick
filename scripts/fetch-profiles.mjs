// Company profiles for every listed company: industry and main products.
// Source: KRX KIND's public list of listed companies (the "download" table, EUC-KR HTML).
// Output: data/profiles.json { updatedAt, profiles: { code: [industry, products] } }
import { writeFile } from 'node:fs/promises';

const OUT = new URL('../data/profiles.json', import.meta.url);
const URL_LIST = 'https://kind.krx.co.kr/corpgeneral/corpList.do?method=download&searchType=13';
const strip = (h) => h.replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/\s+/g, ' ').trim();

const r = await fetch(URL_LIST, { headers: { 'User-Agent': 'Mozilla/5.0', Referer: 'https://kind.krx.co.kr/corpgeneral/corpList.do?method=loadInitPage' } });
if (!r.ok) { console.error('KIND', r.status); process.exit(1); }
const html = new TextDecoder('euc-kr').decode(await r.arrayBuffer());
const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => [...m[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => strip(c[1])));
const head = rows.find((x) => x.includes('종목코드'));
if (!head) { console.error('No header row. First 300 chars:', html.slice(0, 300)); process.exit(1); }
console.log('header', head.join(' | '));
const iCode = head.indexOf('종목코드'), iInd = head.indexOf('업종'), iProd = head.indexOf('주요제품');
const profiles = {};
for (const x of rows) {
  if (x === head || x.length < head.length) continue;
  const code = String(x[iCode] || '').padStart(6, '0');
  if (!/^[0-9A-Z]{6}$/.test(code)) continue;
  const ind = (x[iInd] || '').slice(0, 60), prod = (x[iProd] || '').slice(0, 120);
  if (ind || prod) profiles[code] = [ind, prod];
}
const n = Object.keys(profiles).length;
console.log(`profiles ${n}`, JSON.stringify(Object.entries(profiles).slice(0, 3)));
if (n < 1500) { console.error('Too few profiles; keeping the old file.'); process.exit(1); }
await writeFile(OUT, JSON.stringify({ updatedAt: new Date().toISOString(), profiles }) + '\n');
