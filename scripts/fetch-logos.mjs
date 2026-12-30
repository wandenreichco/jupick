// Company and ETF brand logos, one PNG per stock code, kept in assets/logos.
// Runs in the deploy workflow; only fetches the ones that are missing.
// data/logos.json lists the codes that have a file, so the app can fall back to an initial.
import { readFile, writeFile, mkdir, access } from 'node:fs/promises';

const DIR = 'assets/logos';
// Logos of the long tail live in assets/lx: kept by the workflow cache, not git, so the repo stays small.
const XDIR = 'assets/lx';
const started = Date.now();
const src = (code) => `https://static.toss.im/png-icons/securities/icn-sec-fill-${code}.png`;
const exists = (p) => access(p).then(() => true, () => false);

const stocks = JSON.parse(await readFile('data/stocks.json', 'utf8'));
// The wider searchable universe gets logos too (name only matters for the log line).
try {
  const seen = new Set(stocks.map((s) => s.code));
  for (const [code, name] of JSON.parse(await readFile('data/universe.json', 'utf8')).stocks) if (!seen.has(code)) stocks.push({ code, name });
} catch {}
await mkdir(DIR, { recursive: true });
await mkdir(XDIR, { recursive: true });
const have = [], x = [];
let none = 0;
const miss = await readFile(`${XDIR}/_none.json`, 'utf8').then((t) => new Set(JSON.parse(t)), () => new Set());
for (const s of stocks) {
  const file = `${DIR}/${s.code}.png`;
  if (await exists(file)) { have.push(s.code); continue; }
  const xfile = `${XDIR}/${s.code}.png`;
  if (await exists(xfile)) { x.push(s.code); continue; }
  if (miss.has(s.code)) { none++; continue; }
  if (Date.now() - started > 4 * 60 * 1000) continue; // the next run continues
  try {
    const r = await fetch(src(s.code), { headers: { 'User-Agent': 'Mozilla/5.0' } });
    const type = r.headers.get('content-type') || '';
    if (!r.ok || !type.startsWith('image/')) throw new Error(`${r.status} ${type}`);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length < 200 || buf.length > 400000) throw new Error(`size ${buf.length}`);
    await writeFile(xfile, buf);
    x.push(s.code);
  } catch (e) {
    miss.add(s.code); none++;
  }
}
await writeFile(`${XDIR}/_none.json`, JSON.stringify([...miss]));
await writeFile('data/logos.json', JSON.stringify({ codes: have, x }));
console.log(`logos ${have.length} in git + ${x.length} cached, ${none} without, of ${stocks.length}`);
