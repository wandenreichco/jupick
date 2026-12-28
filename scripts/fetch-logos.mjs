// Company and ETF brand logos, one PNG per stock code, kept in assets/logos.
// Runs in the deploy workflow; only fetches the ones that are missing.
// data/logos.json lists the codes that have a file, so the app can fall back to an initial.
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';

const DIR = 'assets/logos';
const src = (code) => `https://static.toss.im/png-icons/securities/icn-sec-fill-${code}.png`;
const exists = (p) => access(p).then(() => true, () => false);

const stocks = JSON.parse(await readFile('data/stocks.json', 'utf8'));
await mkdir(DIR, { recursive: true });
const have = [];
for (const s of stocks) {
  const file = `${DIR}/${s.code}.png`;
  if (await exists(file)) { have.push(s.code); continue; }
  try {
    const r = await fetch(src(s.code), { headers: { 'User-Agent': 'Mozilla/5.0' } });
    const type = r.headers.get('content-type') || '';
    if (!r.ok || !type.startsWith('image/')) throw new Error(`${r.status} ${type}`);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < 200 || buf.length > 400000) throw new Error(`size ${buf.length}`);
    await writeFile(file, buf);
    have.push(s.code);
  } catch (e) {
    console.log('no logo', s.code, s.name, String(e.message || e));
  }
}
await writeFile('data/logos.json', JSON.stringify({ codes: have }));
console.log(`logos ${have.length}/${stocks.length}`);
