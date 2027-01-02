// Draws every store/app icon size from assets/icon.svg. Run after changing the logo: node make-icons.mjs
// Needs Playwright with Chromium.
import { createRequire } from 'node:module';
import { readFileSync, mkdirSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright');
const svg = readFileSync(new URL('../assets/icon.svg', import.meta.url), 'utf8');
const inner = svg.replace(/^[\s\S]*?<rect[^>]*\/>/, '').replace('</svg>', '');
const at = (p) => new URL(p, import.meta.url).pathname;
// scale = share of the canvas that the 100-unit logo square takes up
const art = (bg, scale, round) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" style="display:block;width:100vw;height:100vh">${bg ? (round ? '<circle cx="50" cy="50" r="50" fill="#CC0000"/>' : '<rect width="100" height="100" fill="#CC0000"/>') : ''}<g transform="translate(${50 - 50 * scale} ${50 - 50 * scale}) scale(${scale})">${inner}</g></svg>`;
const b = await chromium.launch();
const page = await b.newPage();
async function draw(file, size, html, clear) {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent('<style>*{margin:0}body{background:transparent;overflow:hidden}</style>' + html);
  await page.screenshot({ path: at(file), omitBackground: !!clear });
}
const res = 'android/app/src/main/res/mipmap-';
for (const [d, k] of [['mdpi', 1], ['hdpi', 1.5], ['xhdpi', 2], ['xxhdpi', 3], ['xxxhdpi', 4]]) {
  await draw(`${res}${d}/ic_launcher.png`, 48 * k, `<div style="width:100vw;height:100vh">${svg.replace('<svg ', '<svg style="display:block;width:100vw;height:100vh" ')}</div>`, true);
  await draw(`${res}${d}/ic_launcher_round.png`, 48 * k, art(true, 0.86, true), true);
  await draw(`${res}${d}/ic_launcher_foreground.png`, 108 * k, art(false, 0.72), true);
}
await draw('ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png', 1024, art(true, 1));
for (const n of ['', '-1', '-2']) await draw(`ios/App/App/Assets.xcassets/Splash.imageset/splash-2732x2732${n}.png`, 2732, art(true, 0.16));
mkdirSync(at('store'), { recursive: true });
await draw('store/play-icon-512.png', 512, art(true, 1));
await b.close();
