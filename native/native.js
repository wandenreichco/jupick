// Runs only inside the iOS/Android app, before app.js.
import { Capacitor, SystemBars, SystemBarsStyle } from '@capacitor/core';
import { App } from '@capacitor/app';
import { Haptics, ImpactStyle } from '@capacitor/haptics';
import { Preferences } from '@capacitor/preferences';
import { Share } from '@capacitor/share';

// SITE serves the data files; HOME is the address people get when someone shares the app.
const SITE = 'https://wandenreichco.github.io/jupick/';
const HOME = 'https://jupick.vercel.app/';
const KEYS = ['jupick.v1', 'jupick.queue.v1'];

// Market data comes from the live site; the copy inside the app is the offline fallback.
// logos.json is always the bundled one, because the images it lists are bundled too.
const LIVE = { 'data/stocks.json': Array.isArray, 'data/prices.json': (j) => !!(j && j.stocks), 'data/fundamentals.json': (j) => !!(j && j.stocks), 'data/newsx.json': (j) => !!(j && j.stocks), 'data/profiles.json': (j) => !!(j && j.profiles), 'data/universe.json': (j) => !!(j && Array.isArray(j.stocks)) };
// These exist only on the live site, not in the repository; without them the app leaves that part out.
const LIVE_ONLY = /^data\/(hist\/\w+|intra|intra\/\w+)\.json$/;
const webFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  const path = typeof input === 'string' ? input.split('?')[0] : '';
  if (LIVE_ONLY.test(path)) return webFetch(SITE + input, init);
  if (LIVE[path]) {
    const stop = new AbortController();
    const timer = setTimeout(() => stop.abort(), 6000);
    try {
      const r = await webFetch(SITE + input, { ...init, signal: stop.signal });
      if (r.ok && LIVE[path](await r.clone().json())) return r;
    } catch {} finally { clearTimeout(timer); }
    return webFetch(path, init);
  }
  return webFetch(input, init);
};

const define = (name, value) => { try { Object.defineProperty(navigator, name, { value, configurable: true }); } catch {} };
// Only on a phone: in a browser these plugins call navigator.share/vibrate themselves and would loop.
if (Capacitor.isNativePlatform()) {
  define('share', (d) => Share.share({ title: d.title, text: d.text, url: HOME }));
  // iPhones have no web vibration at all, so every buzz app.js asks for becomes a native tap: longer ask, firmer tap.
  define('vibrate', (p) => {
    const ms = Math.max(0, ...[].concat(p || 0));
    if (ms) Haptics.impact({ style: ms > 25 ? ImpactStyle.Heavy : ms > 12 ? ImpactStyle.Medium : ImpactStyle.Light }).catch(() => {});
    return true;
  });
}

// The system may clear web storage when the phone runs low on space, so keep a copy in app storage.
let last = '';
async function backup() {
  try {
    const value = JSON.stringify(KEYS.map((k) => localStorage.getItem(k)));
    if (value === last) return;
    await Preferences.set({ key: 'backup', value });
    last = value;
  } catch {}
}
async function restore() {
  try {
    if (localStorage.getItem(KEYS[0])) return;
    const { value } = await Preferences.get({ key: 'backup' });
    if (value) JSON.parse(value).forEach((v, i) => { if (v) localStorage.setItem(KEYS[i], v); });
  } catch {}
}
document.addEventListener('visibilitychange', () => { if (document.hidden) backup(); });
setInterval(backup, 15000);

// Offline, a logo from the live site cannot load: leave its place empty instead of a broken-image mark.
document.addEventListener('error', (e) => { if (e.target.matches && e.target.matches('img.logo')) e.target.style.visibility = 'hidden'; }, true);

// Android back button: close what is open, otherwise leave the app.
App.addListener('backButton', () => {
  const close = document.querySelector('[data-act^="close"]');
  if (close) close.click(); else App.minimizeApp();
});

// White clock and battery icons over the red header, dark ones over the light first screens.
// Older Android web views draw below the status bar, on a light strip, so the icons stay dark there.
const probe = document.createElement('div');
probe.style.cssText = 'position:fixed;visibility:hidden;top:0;width:1px;height:env(safe-area-inset-top,0px)';
document.body.appendChild(probe);
const underBar = () => probe.offsetHeight > 0;
let bars = '';
const paintBars = () => {
  const style = underBar() && document.querySelector('#app .top') ? SystemBarsStyle.Dark : SystemBarsStyle.Light;
  if (style !== bars) { bars = style; SystemBars.setStyle({ style }).catch(() => {}); }
};
if (Capacitor.isNativePlatform()) {
  new MutationObserver(paintBars).observe(document.getElementById('app'), { childList: true });
  paintBars();
}

// The safe area can arrive after the first card is drawn; let the app fit the card again when it does.
new ResizeObserver(() => { window.dispatchEvent(new Event('resize')); if (Capacitor.isNativePlatform()) paintBars(); }).observe(probe);

const load = (src) => new Promise((ok, no) => {
  const s = document.createElement('script');
  s.src = src; s.onload = ok; s.onerror = no;
  document.body.appendChild(s);
});
Promise.race([restore(), new Promise((ok) => setTimeout(ok, 2000))]).then(() => load('config.js?v=dev')).then(() => load('app.js?v=dev'));
