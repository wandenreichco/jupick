// Copies the web app into native/www for the store builds. The web files stay the single source.
// JUPICK_METRICS=0 turns usage events off, so test runs stay out of the real numbers.
// JUPICK_OPEN=1 treats every day as a trading day, so test runs can check buying on weekends and holidays.
// JUPICK_LOGOS=0 leaves the company logo images out (the app then shows a coloured initial).
import { cp, rm, mkdir, readFile, writeFile } from 'node:fs/promises';
import { build } from 'esbuild';

const ROOT = new URL('../', import.meta.url);
const OUT = new URL('./www/', import.meta.url);
const logos = process.env.JUPICK_LOGOS !== '0';

await rm(OUT, { recursive: true, force: true });
await mkdir(OUT, { recursive: true });
for (const f of ['app.js', 'style.css', 'config.js', 'privacy.html']) await cp(new URL(f, ROOT), new URL(f, OUT));
for (const d of ['assets', 'data']) await cp(new URL(d, ROOT), new URL(d, OUT), { recursive: true });

// Logos in assets/lx and the price history are not in the repository. The app runs on "localhost", where app.js
// expects them next to the page, so point it at the live site instead.
const change = async (from, to) => {
  const f = new URL('app.js', OUT), js = await readFile(f, 'utf8');
  if (!js.includes(from)) throw new Error('app.js no longer contains: ' + from);
  await writeFile(f, js.replace(from, () => to));
};
await change("const CB = /github\\.io$|^localhost$|^127\\./.test(location.hostname) ? '' : CFG.cacheBase;", 'const CB = CFG.cacheBase;');
if (!logos) {
  await change('<img src="assets/logos/003230.png" alt="" width="30" height="30">', '');
  await rm(new URL('assets/logos', OUT), { recursive: true, force: true });
  await writeFile(new URL('data/logos.json', OUT), '{"codes":[],"x":[]}');
}
if (process.env.JUPICK_OPEN === '1') await change('const marketDay = () => {', 'const marketDay = () => { return true;');

// Kakao login leaves the page and comes back to the website address, which cannot return to the app.
// Until the app has its own way back, the store builds ship without the login button.
const cfgFile = new URL('config.js', OUT), cfgText = await readFile(cfgFile, 'utf8');
// movedTo sends visitors of the old website address to the new one; the app must stay where it is.
let cfgOut = cfgText;
for (const k of ['kakaoRestKey', 'movedTo']) {
  const re = new RegExp(k + ": '[^']*'");
  if (!re.test(cfgOut)) throw new Error('config.js no longer contains ' + k);
  cfgOut = cfgOut.replace(re, k + ": ''");
}
await writeFile(cfgFile, cfgOut);
if (process.env.JUPICK_METRICS === '0') {
  const cfg = new URL('config.js', OUT);
  await writeFile(cfg, (await readFile(cfg, 'utf8')).replace(/metricsUrl: '[^']*'/, "metricsUrl: ''"));
}

await build({ entryPoints: [new URL('./native.js', import.meta.url).pathname], outfile: new URL('native.js', OUT).pathname, bundle: true, minify: true, format: 'iife', target: ['safari15', 'chrome90'] });

// native.js restores the saved game first and then starts config.js and app.js itself.
let html = await readFile(new URL('index.html', ROOT), 'utf8');
const scripts = /<script src="config\.js[^>]*><\/script>\s*<script src="app\.js[^>]*><\/script>/;
if (!scripts.test(html)) throw new Error('index.html no longer loads config.js and app.js the way this script expects');
html = html.replace(scripts, '<script src="native.js"></script>').replace(/<link rel="manifest"[^>]*>\s*/, '');
await writeFile(new URL('index.html', OUT), html);
console.log('native/www ready' + (logos ? '' : ' (without logos)'));
