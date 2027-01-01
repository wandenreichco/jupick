/* Jupick MVP: swipe to pick Korean stocks with daily virtual money. */
(() => {
  'use strict';

  const CFG = Object.assign({ metricsUrl: '', buyAmount: 10000, cardsPerRound: 10, kakaoRestKey: '', cacheBase: '', movedTo: '' }, window.JUPICK_CONFIG || {});
  // Price history, long-tail logos and intraday bars are not in git (GitHub Actions cache only), so another host reads them from GitHub Pages.
  const CB = /github\.io$|^localhost$|^127\./.test(location.hostname) ? '' : CFG.cacheBase;
  // ?next=1 opens a sandbox for trying bigger changes: its own save and no metrics,
  // so it never touches a real user's portfolio or the test numbers.
  const PREVIEW = /[?&]next=1/.test(location.search);
  if (PREVIEW) CFG.metricsUrl = '';
  const KEY = PREVIEW ? 'jupick.next.v1' : 'jupick.v1';
  const QKEY = PREVIEW ? 'jupick.next.queue.v1' : 'jupick.queue.v1';
  // Try-before-sign-up and the calmer card front went live on 2026-12-25.
  const NEXT = true;
  // Card design candidates, only in the sandbox: ?next=1&card=a|b|c
  const SKINS = [['d', '종목색 입힌 카드'], ['a', '지금 카드']];
  let SKIN = 'd';
  if (PREVIEW) {
    const m = /[?&]card=([abcd])/.exec(location.search);
    try { const sv = localStorage.getItem('jupick.skin2'); SKIN = m ? m[1] : sv === null ? 'd' : sv; } catch { SKIN = m ? m[1] : 'd'; }
  }
  const MONO = ['#3B5BDB', '#0C8599', '#2B8A3E', '#D9480F', '#7048E8', '#C2255C', '#495057'];
  const monoColor = (t) => MONO[[...String(t)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % MONO.length];
  // Company logo when we have the file, otherwise a coloured initial.
  // Preferred shares (code not ending in 0) borrow the common share's logo when they have none.
  const logoCode = (code) => { if (LOGOS.has(code) || LOGOSX.has(code)) return code; const b = String(code).slice(0, 5) + '0'; return b !== code && (LOGOS.has(b) || LOGOSX.has(b)) ? b : ''; };
  const logoHTML = (s) => logoCode(s.code)
    ? `<img class="mono logo" src="${LOGOS.has(logoCode(s.code)) ? 'assets/logos' : CB + 'assets/lx'}/${esc(logoCode(s.code))}.png" alt="" width="44" height="44" decoding="async">`
    : `<i class="mono" style="background:${monoColor(s.sector)}" aria-hidden="true">${esc([...s.name][0])}</i>`;
  const UP = '#CC0000';
  const DOWN = '#1F5FD1';

  const STYLES = [
    { id: 'trend', name: '추세추종', desc: '오르는 흐름에 짧게 올라타기' },
    { id: 'value', name: '가치투자', desc: '싸게 사서 오래 들고 가기' },
    { id: 'growth', name: '성장주', desc: '앞으로 크게 클 회사' },
    { id: 'div', name: '배당', desc: '꼬박꼬박 배당금 받기' },
    { id: 'theme', name: '테마', desc: '요즘 뉴스에 자주 나오는 이슈' },
    { id: 'etf', name: 'ETF', desc: '여러 종목을 한 번에 담아 분산' },
  ];
  const INCOMES = [
    { id: 'none', label: '소득 없음 · 학생', daily: 100000 },
    { id: 'lt200', label: '월 200만원 미만', daily: 100000 },
    { id: '200', label: '월 200~300만원', daily: 125000 },
    { id: '300', label: '월 300~400만원', daily: 175000 },
    { id: '400', label: '월 400~500만원', daily: 225000 },
    { id: '500', label: '월 500만원 이상', daily: 250000 },
  ];

  // ---------- helpers ----------
  const $app = document.getElementById('app');
  const $toast = document.getElementById('toast');
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const won = (n) => Math.round(n).toLocaleString('ko-KR') + '원';
  const man = (n) => {
    const v = Math.round(n / 1000) / 10;
    return (Number.isInteger(v) ? v : v.toFixed(1)) + '만원';
  };
  const pct = (v) => (v > 0 ? '+' : '') + (Math.round(v * 10) / 10).toFixed(1) + '%';
  const priceTxt = (p) => (p >= 1000 ? won(p) : p.toLocaleString('ko-KR', { maximumFractionDigits: 2 }) + '원');
  const colorOf = (v) => (v > 0.05 ? UP : v < -0.05 ? DOWN : '#3A3F4A');
  const styleName = (id) => (STYLES.find((s) => s.id === id) || {}).name || '';
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() : 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2));

  function kstParts(d = new Date()) {
    const k = new Date(d.getTime() + 9 * 3600 * 1000);
    return { date: k.toISOString().slice(0, 10), dow: k.getUTCDay(), min: k.getUTCHours() * 60 + k.getUTCMinutes() };
  }
  const today = () => kstParts().date;
  // Korea Exchange closed days that fall on weekdays (public holidays, substitutes, year-end closing). Update once a year.
  const KRX_CLOSED = ['2026-12-31', '2027-01-01', '2027-02-08', '2027-02-09', '2027-03-01', '2027-05-03', '2027-05-05', '2027-05-13', '2027-07-19', '2027-08-16', '2027-09-14', '2027-09-15', '2027-09-16', '2027-10-04', '2027-10-11', '2027-12-27', '2027-12-31'];
  const isTradingDay = (date, dow) => dow >= 1 && dow <= 5 && !KRX_CLOSED.includes(date);
  const marketDay = () => { const p = kstParts(); return isTradingDay(p.date, p.dow); };
  // the next day the market opens, counted from tomorrow: { date, label '1/4(월)' }
  function nextTradingDay() {
    for (let i = 1; i < 15; i++) {
      const p = kstParts(new Date(Date.now() + i * 86400000));
      if (isTradingDay(p.date, p.dow)) return { date: p.date, days: i, label: +p.date.slice(5, 7) + '/' + +p.date.slice(8, 10) + '(' + '일월화수목금토'[p.dow] + ')' };
    }
    return { date: '', days: 0, label: '' };
  }
  const closedMsg = () => '오늘은 주식시장이 쉬는 날이에요. ' + nextTradingDay().label + '부터 사고팔 수 있어요';
  function marketOpen() {
    const p = kstParts();
    return isTradingDay(p.date, p.dow) && p.min >= 9 * 60 && p.min < 15 * 60 + 30;
  }
  const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 86400000);

  function seeded(str) {
    let h = 2166136261;
    for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
    return () => { h += 0x6D2B79F5; let t = h; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  function shuffle(arr, rnd) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  // ---------- state ----------
  function blank() {
    return {
      v: 1, uid: uuid(), createdAt: null, signupDate: null, screen: 'welcome', tab: 'cards',
      income: null, styles: [], cash: 0, received: 0, lastGrantDate: null, visitDays: [],
      holdings: {}, realized: 0, kRealized: 0, investedEver: 0, trades: [],
      deckDate: null, deck: [], pos: 0, round: 1, seen: {},
      holdDate: null, holdQueue: [], holdTotal: 0,
      swipes: 0, surveyDone: false, day: null,
    };
  }
  let S;
  try { S = Object.assign(blank(), JSON.parse(localStorage.getItem(KEY) || 'null') || {}); } catch { S = blank(); }
  // The Kakao profile name is not kept any more: names are nicknames people choose (S.nick).
  if (S.kakao && S.kakao.nick) { delete S.kakao.nick; try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} };

  let STOCKS = [];
  let PRICES = null;
  let FUND = {}, NEWSX = {};
  let LOGOS = new Set(), LOGOSX = new Set();
  let PROFILES = {};
  let CROWD = {};
  const view = { detail: null, flipped: false, period: '6m', toastTimer: 0, busy: false };

  // ---------- metrics ----------
  function track(type, data = {}) {
    const ev = { uid: S.uid, type, ts: new Date().toISOString(), date: today(), day: S.signupDate ? daysBetween(S.signupDate, today()) : null, ...data };
    let q = [];
    try { q = JSON.parse(localStorage.getItem(QKEY) || '[]'); } catch {}
    q.push(ev);
    if (q.length > 500) q = q.slice(-500);
    try { localStorage.setItem(QKEY, JSON.stringify(q)); } catch {}
    scheduleFlush();
  }
  let flushTimer = 0;
  function scheduleFlush() { clearTimeout(flushTimer); flushTimer = setTimeout(flush, 1500); }
  function flush() {
    if (!CFG.metricsUrl) return;
    let q = [];
    try { q = JSON.parse(localStorage.getItem(QKEY) || '[]'); } catch {}
    if (!q.length) return;
    const body = JSON.stringify({ events: q });
    let ok = false;
    try { ok = navigator.sendBeacon && navigator.sendBeacon(CFG.metricsUrl, new Blob([body], { type: 'text/plain' })); } catch {}
    if (!ok) {
      try { fetch(CFG.metricsUrl, { method: 'POST', mode: 'no-cors', body, headers: { 'Content-Type': 'text/plain' }, keepalive: true }); ok = true; } catch {}
    }
    if (ok) localStorage.setItem(QKEY, '[]');
  }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });

  async function loadCrowd() {
    if (!CFG.metricsUrl) return;
    try {
      const r = await fetch(CFG.metricsUrl + (CFG.metricsUrl.includes('?') ? '&' : '?') + 'action=crowd');
      const j = await r.json();
      if (j && typeof j === 'object') { CROWD = j.crowd || {}; render(); }
    } catch {}
  }

  // ---------- data ----------
  // The wider universe: stocks that can be searched and traded but are not in the swipe deck.
  let UNI = [];
  let UNIMAP = {};
  const HIST = {};
  const EXTPR = {};
  const capTxt = (eok) => (!eok ? '' : eok >= 10000 ? (eok >= 1e6 ? Math.round(eok / 10000).toLocaleString('ko-KR') : (Math.round(eok / 1000) / 10).toLocaleString('ko-KR')) + '조' : Math.round(eok).toLocaleString('ko-KR') + '억');
  const inPool = (code) => STOCKS.some((s) => s.code === code);
  // KRX industry names are long legal categories ("그 외 기타 ... 제조업"); trim them to something readable.
  const shortInd = (v) => String(v || '').replace(/^(그 외 |기타 )+/, '').replace(/\s*\([^)]*\)\s*$/, '').trim();
  function stock(code) {
    const s = STOCKS.find((x) => x.code === code);
    if (s) return s;
    const u = UNIMAP[code];
    if (!u) return undefined;
    const mk = u.market ? '코스닥' : '코스피';
    if (u.s) return u.s;
    const pf = PROFILES[code] || [];
    const ind = shortInd(pf[0]), prod = String(pf[1] || '').trim();
    const about = [ind && '업종: ' + ind, prod && '주요 제품: ' + prod.replace(/\s*[,;]\s*/g, ', ').replace(/[ .]+$/, '')].filter(Boolean).join('\n');
    return (u.s = { code, name: u.name, what: ind || (mk + (u.cap ? ' · 시가총액 ' + capTxt(u.cap) : '')), about, sector: ind || mk, market: mk, style: null, ext: true });
  }
  // Price data in the same shape as data/prices.json: live price from the universe, daily closes from data/hist.
  function extPr(code) {
    const u = UNIMAP[code];
    if (!u) return undefined;
    const h = HIST[code] && HIST[code].closes ? HIST[code] : null;
    const c = EXTPR[code];
    if (c && c.h === h && c.last === u.last) return c.p;
    const p = { last: u.last, prevClose: u.chg > -100 ? u.last / (1 + u.chg / 100) : u.last, lastDate: (PRICES && PRICES.kospi && PRICES.kospi.lastDate) || '', dates: [], closes: [] };
    if (h) {
      const d6 = p.lastDate.replace(/-/g, '').slice(2);
      p.dates = h.dates.slice(); p.closes = h.closes.slice();
      if (d6 && p.dates[p.dates.length - 1] < d6) { p.dates.push(d6); p.closes.push(u.last); } else p.closes[p.closes.length - 1] = u.last;
      const cl = p.closes, at = (n) => cl[Math.max(0, cl.length - 1 - n)], r = (b) => (b ? Math.round((u.last / b - 1) * 1000) / 10 : null);
      p.high52 = Math.max(...cl); p.low52 = Math.min(...cl);
      p.ret1m = r(at(21)); p.ret3m = r(at(63)); p.ret1y = r(cl[0]);
    }
    EXTPR[code] = { h, last: u.last, p };
    return p;
  }
  const pr = (code) => (PRICES && PRICES.stocks && PRICES.stocks[code]) || extPr(code);
  function loadHist(code) {
    if (inPool(code) || !UNIMAP[code] || HIST[code]) return Promise.resolve();
    HIST[code] = { loading: true };
    return fetch(CB + 'data/hist/' + code + '.json?t=' + Math.floor(Date.now() / 3600000)).then((r) => (r.ok ? r.json() : null)).then((j) => {
      HIST[code] = j && j.closes && j.closes.length > 1 ? j : { none: true };
    }, () => { HIST[code] = { none: true }; });
  }
  function setUniverse(u) {
    UNI = ((u && u.stocks) || []).map((r) => ({ code: r[0], name: r[1], market: r[2], last: r[3], chg: r[4], cap: r[5], tv: r[6] || 0 }));
    UNIMAP = {};
    for (const x of UNI) UNIMAP[x.code] = x;
    SINDEX = null;
  }
  const priceOf = (code) => (pr(code) ? pr(code).last : null);
  const kospiNow = () => (PRICES && PRICES.kospi ? PRICES.kospi.last : null);
  const tradable = () => STOCKS.filter((s) => pr(s.code));
  const daily = () => (INCOMES.find((x) => x.id === S.income) || INCOMES[0]).daily;

  // ---------- daily flow ----------
  function grantIfNewDay() {
    const d = today();
    if (S.lastGrantDate === d) return false;
    S.cash += daily();
    S.received += daily();
    S.lastGrantDate = d;
    return true;
  }
  function streak() {
    const set = new Set(S.visitDays);
    let n = 0;
    const t = new Date(today() + 'T00:00:00Z');
    while (set.has(t.toISOString().slice(0, 10))) { n++; t.setUTCDate(t.getUTCDate() - 1); }
    return n;
  }
  function recordVisit() {
    const d = today();
    if (!S.visitDays.includes(d)) {
      S.visitDays.push(d);
      if (S.visitDays.length > 60) S.visitDays = S.visitDays.slice(-60);
      track('visit_day', { visits: S.visitDays.length });
    }
    track('open');
  }

  function buildRound() {
    const d = today();
    if (S.deckDate !== d) { S.deckDate = d; S.round = 1; S.seen = {}; }
    const rnd = seeded(S.uid + d + S.round);
    const picked = S.styles.length ? S.styles : STYLES.map((s) => s.id);
    const recent = new Set(Object.keys(S.seen));
    const held = new Set(Object.keys(S.holdings));
    const fresh = tradable().filter((s) => !recent.has(s.code) && !held.has(s.code));
    let mine = shuffle(fresh.filter((s) => picked.includes(s.style)), rnd);
    let other = shuffle(fresh.filter((s) => !picked.includes(s.style)), rnd);
    if (mine.length + other.length < CFG.cardsPerRound) {
      // Pools ran out today: allow cards seen earlier today, still skipping holdings.
      const again = shuffle(tradable().filter((s) => !held.has(s.code)), rnd);
      mine = mine.concat(again.filter((s) => picked.includes(s.style) && !mine.includes(s)));
      other = other.concat(again.filter((s) => !picked.includes(s.style) && !other.includes(s)));
    }
    const discSlots = new Set([2, 6]);
    if (rnd() < 0.5) discSlots.add(9);
    const deck = [];
    for (let i = 0; i < CFG.cardsPerRound; i++) {
      let s = discSlots.has(i) ? other.shift() : mine.shift();
      if (!s) s = mine.shift() || other.shift();
      if (!s) break;
      deck.push({ code: s.code, disc: !picked.includes(s.style) });
    }
    S.deck = deck;
    S.pos = 0;
  }

  function startDay() {
    const granted = grantIfNewDay();
    const d = today();
    if (S.deckDate !== d) buildRound();
    if (S.holdDate !== d) {
      S.holdDate = d;
      S.holdQueue = Object.keys(S.holdings).filter((c) => inPool(c) && pr(c));
      S.holdTotal = S.holdQueue.length;
    }
    save();
    recordVisit();
    if (granted && S.received > daily()) {
      if (Object.keys(S.holdings).length) { view.report = true; S.tab = 'cards'; track('report_shown', { holds: Object.keys(S.holdings).length, streak: streak() }); }
      else if (S.trial && S.swipes >= 3) view.ask = true;
      else toast('오늘 가상머니 ' + man(daily()) + ' 들어왔어요');
    }
  }

  // ---------- trading ----------
  function current() {
    if (S.holdQueue.length) {
      const s = stock(S.holdQueue[0]);
      if (s && S.holdings[s.code]) return { s, hold: true };
      S.holdQueue.shift();
      return current();
    }
    const c = S.deck[S.pos];
    return c && stock(c.code) ? { s: stock(c.code), disc: c.disc } : null;
  }

  function fillNote(price) {
    return (marketOpen() ? '지연 시세 ' : '종가 ') + priceTxt(price);
  }

  function act(dir) {
    const cur = current();
    if (!cur) return;
    const s = cur.s;
    const price = priceOf(s.code);
    const k = kospiNow();
    const snap = JSON.stringify(S);
    if (S.swipes >= PICK_FREE && gate('pick')) return;
    if (dir === 'right' && !marketDay()) { charge.amt = 0; toast(closedMsg()); track('swipe', { code: s.code, dir: 'closed' }); render(); return; }
    view.flipped = false;
    S.swipes++;
    if (S.trial && (S.swipes === 3 || S.swipes === 10)) view.ask = true;
    const d = today();
    if (!S.day || S.day.date !== d) S.day = { date: d, buy: 0, pass: 0, bought: [] };
    if (cur.hold) {
      S.holdQueue.shift();
      if (dir === 'right') {
        const h = S.holdings[s.code];
        const val = h.shares * price;
        const kVal = k && h.kUnits ? h.kUnits * k : h.invested;
        S.cash += val;
        S.realized += val - h.invested;
        S.kRealized += kVal - h.invested;
        delete S.holdings[s.code];
        S.trades.push({ t: 'sell', code: s.code, amt: Math.round(val), price, k, at: Date.now() });
        toast(s.name + ' 매도했어요 · ' + won(val) + ' (' + pct((val / h.invested - 1) * 100) + ')', { undo: snap, kind: 'sell' });
        track('swipe', { code: s.code, dir: 'sell', ret: Math.round((val / h.invested - 1) * 1000) / 10 });
      } else {
        toast(s.name + ' 계속 보유해요', { undo: snap, quick: true });
        track('swipe', { code: s.code, dir: 'keep' });
      }
    } else {
      S.pos++;
      S.seen[s.code] = 1;
      const amt = takeAmt();
      if (dir === 'right') {
        if (S.cash < amt) {
          toast('오늘 쓸 가상머니를 다 썼어요. 내일 ' + man(daily()) + '이 또 들어와요');
          track('swipe', { code: s.code, dir: 'buy_fail', disc: !!cur.disc, round: S.round });
        } else {
          const h = S.holdings[s.code] || { invested: 0, shares: 0, kUnits: 0, since: Date.now() };
          h.invested += amt;
          h.shares += amt / price;
          h.kUnits += k ? amt / k : 0;
          S.holdings[s.code] = h;
          S.cash -= amt;
          S.investedEver += amt;
          S.trades.push({ t: 'buy', code: s.code, amt, price, k, at: Date.now() });
          if (S.trades.length > 3000) S.trades = S.trades.slice(-3000);
          S.day.buy++; S.day.bought.push(s.code);
          toast(s.name + ' ' + man(amt) + '어치 매수했어요', { undo: snap, kind: 'buy' });
          view.spent = amt;
          if (navigator.vibrate) try { navigator.vibrate(15); } catch {}
          track('swipe', { code: s.code, dir: 'buy', disc: !!cur.disc, round: S.round, style: s.style });
        }
      } else {
        S.day.pass++;
        clearTimeout(view.toastTimer); $toast.hidden = true; view.undo = null; // a pass needs no announcement
        track('swipe', { code: s.code, dir: 'pass', disc: !!cur.disc, round: S.round, style: s.style });
      }
    }
    save();
    render();
    if (view.spent) { spendFx(view.spent); view.spent = 0; }
  }

  // Buy or sell from search or the portfolio: same fill rules as a swipe, without touching the deck.
  // hold the buy button to buy more: 1만 -> 3만 -> 5만, bought on release
  const CHARGE = [3, 5, 10, 30, 50, 100];
  const chargeStep = (i) => (i < CHARGE.length ? CHARGE[i] : 100 * (i - CHARGE.length + 2));
  let charge = { amt: 0, el: null, timers: [] };
  function takeAmt() {
    const a = charge.amt || CFG.buyAmount; charge.amt = 0;
    return a > CFG.buyAmount && S.cash >= a ? a : CFG.buyAmount;
  }
  function chargeEnd(keep) {
    charge.timers.forEach(clearTimeout); charge.timers = [];
    if (charge.el) { charge.el.classList.remove('charging', 'c3', 'c5', 'bump'); const bd = charge.el.querySelector('.xn'); if (bd) bd.remove(); const sp = charge.el.querySelector('span'); if (sp && charge.label) sp.textContent = charge.label; }
    charge.el = null;
    if (!keep) charge.amt = 0;
  }
  function chargeStart(el) {
    chargeEnd(false);
    if (S.cash < CFG.buyAmount * 3 || !marketDay()) return;
    const sp = el.querySelector('span') || el;
    charge.el = el; charge.label = sp.textContent; charge.amt = 0;
    el.classList.add('charging');
    const step = (i) => {
      const m = chargeStep(i), a = CFG.buyAmount * m;
      if (S.cash < a || charge.el !== el) return;
      charge.amt = a; sp.textContent = man(a) + ' 매수';
      el.classList.remove('bump'); void el.offsetWidth; el.classList.add(i ? 'c5' : 'c3', 'bump');
      let bd = el.querySelector('.xn'); if (!bd) { bd = document.createElement('i'); bd.className = 'xn num'; el.appendChild(bd); }
      bd.textContent = '×' + m;
      if (navigator.vibrate) try { navigator.vibrate(i ? [25, 40, 30] : 25); } catch {}
      charge.timers.push(setTimeout(() => step(i + 1), 520));
    };
    charge.timers.push(setTimeout(() => step(0), 450));
  }
  document.addEventListener('pointerdown', (e) => { charge.amt = 0; const el = e.target.closest && e.target.closest('.act.go:not(.sell):not([data-short])'); if (el) chargeStart(el); }, true);
  // Android Chrome sends no click after a long press, so a charged buy fires on pointerup and the click that may follow is dropped
  let chargeFire = false, chargeMute = 0;
  document.addEventListener('pointerup', () => {
    if (!charge.el) return;
    const el = charge.el, had = charge.amt > 0;
    chargeEnd(true);
    if (had && el.isConnected) { chargeMute = Date.now() + 500; chargeFire = true; try { el.click(); } finally { chargeFire = false; } }
  });
  document.addEventListener('click', (e) => { if (!chargeFire && Date.now() < chargeMute && e.target.closest && e.target.closest('.act')) { e.stopPropagation(); e.preventDefault(); } }, true);
  document.addEventListener('pointercancel', () => chargeEnd(false));
  document.addEventListener('pointerout', (e) => { if (charge.el && e.target === charge.el && !charge.el.contains(e.relatedTarget)) chargeEnd(false); });
  document.addEventListener('contextmenu', (e) => { if (e.target.closest && e.target.closest('.act')) e.preventDefault(); });

  function trade(code, side) {
    const s = stock(code), price = priceOf(code), k = kospiNow();
    if (!s || !price) return;
    if (!marketDay()) { charge.amt = 0; toast(closedMsg()); track('trade', { code, dir: side + '_closed' }); return; }
    const snap = JSON.stringify(S);
    const d = today();
    if (!S.day || S.day.date !== d) S.day = { date: d, buy: 0, pass: 0, bought: [] };
    if (side === 'buy') {
      const amt = takeAmt();
      if (S.cash < amt) { toast('가상머니가 모자라요. 내일 ' + man(daily()) + '이 또 들어와요'); track('trade', { code, dir: 'buy_fail' }); return; }
      const h = S.holdings[code] || { invested: 0, shares: 0, kUnits: 0, since: Date.now() };
      h.invested += amt; h.shares += amt / price; h.kUnits += k ? amt / k : 0;
      S.holdings[code] = h;
      S.cash -= amt; S.investedEver += amt;
      S.trades.push({ t: 'buy', code, amt, price, k, at: Date.now() });
      if (S.trades.length > 3000) S.trades = S.trades.slice(-3000);
      S.day.buy++; S.day.bought.push(code);
      toast(s.name + ' ' + man(amt) + '어치 매수했어요', { undo: snap, kind: 'buy' });
      view.spent = amt;
      if (navigator.vibrate) try { navigator.vibrate(15); } catch {}
      track('trade', { code, dir: 'buy', ext: !!s.ext, src: S.tab });
    } else {
      const h = S.holdings[code];
      if (!h) return;
      const val = h.shares * price;
      const kVal = k && h.kUnits ? h.kUnits * k : h.invested;
      S.cash += val; S.realized += val - h.invested; S.kRealized += kVal - h.invested;
      delete S.holdings[code];
      S.holdQueue = S.holdQueue.filter((c) => c !== code);
      S.trades.push({ t: 'sell', code, amt: Math.round(val), price, k, at: Date.now() });
      toast(s.name + ' 매도했어요 · ' + won(val) + ' (' + pct((val / h.invested - 1) * 100) + ')', { undo: snap, kind: 'sell' });
      track('trade', { code, dir: 'sell', ext: !!s.ext, src: S.tab, ret: Math.round((val / h.invested - 1) * 1000) / 10 });
    }
    save();
    render();
    if (view.spent) { spendFx(view.spent); view.spent = 0; }
  }

  function undo() {
    if (!view.undo) return;
    const prev = JSON.parse(view.undo);
    view.undo = null;
    S = Object.assign(blank(), prev);
    view.flipped = false;
    save();
    track('undo', {});
    clearTimeout(view.toastTimer);
    $toast.hidden = true;
    render();
  }

  function spendFx(amt) {
    const pill = document.querySelector('.top .pill.money');
    if (!pill) return;
    pill.classList.remove('bump'); void pill.offsetWidth; pill.classList.add('bump');
    const f = document.createElement('span');
    f.className = 'spend num';
    f.textContent = '-' + man(amt);
    pill.appendChild(f);
    setTimeout(() => f.remove(), 900);
  }

  // ---------- portfolio math ----------
  function portfolio() {
    const k = kospiNow();
    let value = 0, invested = 0, kValue = 0;
    const rows = Object.keys(S.holdings).map((code) => {
      const h = S.holdings[code];
      const s = stock(code);
      const p = priceOf(code);
      const v = p ? h.shares * p : h.invested;
      value += v; invested += h.invested;
      kValue += k && h.kUnits ? h.kUnits * k : h.invested;
      return { code, name: s ? s.name : code, invested: h.invested, value: v, ret: (v / h.invested - 1) * 100, kret: k && h.kUnits ? ((h.kUnits * k) / h.invested - 1) * 100 : null };
    }).sort((a, b) => b.value - a.value);
    const pnl = value - invested + S.realized;
    const kPnl = kValue - invested + S.kRealized;
    const base = S.investedEver || 0;
    return { rows, value, invested, pnl, my: base ? (pnl / base) * 100 : 0, kospi: base ? (kPnl / base) * 100 : 0, total: S.cash + value };
  }

  // ---------- me vs KOSPI ----------
  // Times are numbers, YYMMDDHHMM in KST. Values come from intraday bars where there are any, else from daily closes.
  let INTRA = null;
  const INTRAX = {};
  const tkey = (ts) => +new Date(ts + 9 * 3600 * 1000).toISOString().slice(2, 16).replace(/\D/g, '');
  const dayOf = (k) => Math.floor(k / 10000);
  const mdOf = (d) => Math.floor(d / 100) % 100 + '/' + (d % 100);
  const hmOf = (k) => String(Math.floor(k / 100) % 100).padStart(2, '0') + ':' + String(k % 100).padStart(2, '0');
  const lastDay = () => +PRICES.kospi.lastDate.replace(/-/g, '').slice(2);
  // The moment the current prices were taken: 15:30 once the session is over.
  function nowKey() {
    const d = lastDay(), u = tkey(Date.parse(PRICES.updatedAt) || Date.now());
    return dayOf(u) === d && u % 10000 < 1530 ? u : d * 10000 + 1530;
  }
  function loadIntra(code) {
    if (inPool(code) || !UNIMAP[code] || INTRAX[code]) return Promise.resolve();
    INTRAX[code] = {};
    return fetch(CB + 'data/intra/' + code + '.json?t=' + Math.floor(Date.now() / 600000)).then((r) => (r.ok ? r.json() : null)).then((j) => { if (j && j.s) INTRAX[code] = j; }, () => {});
  }
  const upto = (arr, k) => { let a = 0, b = arr.length; while (a < b) { const m = (a + b) >> 1; if (arr[m] <= k) a = m + 1; else b = m; } return a - 1; };
  // Price of a stock (or 'KOSPI') at a time; five picks the 5-minute bars.
  function pxAt(code, k, five) {
    const D = code === 'KOSPI' ? PRICES.kospi : pr(code);
    if (!D) return null;
    if (k >= nowKey()) return D.last;
    const d = dayOf(k);
    const daily = (day) => { const i = D.dates ? upto(D.dates, String(day)) : -1; return i >= 0 ? D.closes[i] : null; };
    if (k % 10000 >= 1530) return daily(d);
    const own = INTRAX[code], n = five ? 1 : 0;
    const t = own && own.s ? own[five ? 't5' : 't30'] : INTRA && INTRA[five ? 't5' : 't30'];
    const v = own && own.s ? own.s[n] : INTRA && INTRA.s[code] && INTRA.s[code][n];
    if (t && v) {
      let seen = false;
      for (let i = upto(t, d * 10000 + 9999); i >= 0 && dayOf(t[i]) === d; i--) if (v[i] != null) { if (t[i] <= k) return v[i]; seen = true; }
      if (seen) return daily(d - 1);
    }
    // No bars for this stock that day: show the day's close throughout, so the move lands on the open like a gap.
    return daily(d);
  }
  // Every time worth a point: intraday bars plus each day's close, or closes alone when bars don't reach back far enough.
  function raceTimes(mode) {
    const now = nowKey(), closes = (PRICES.kospi.dates || []).map((d) => +d * 10000 + 1530);
    let t = closes;
    if (mode === 'day') t = closes.filter((k) => dayOf(k) < lastDay()).slice(-1).concat((INTRA && INTRA.t5 || []).filter((k) => dayOf(k) === lastDay()));
    else if (mode === 'bars' && INTRA && INTRA.t30.length) t = closes.concat(INTRA.t30).sort((a, b) => a - b);
    return t.filter((k) => k < now).concat(now);
  }
  // Replays the trades over those times. Returns won amounts, in total and per stock, starting from zero.
  function raceData(P, period) {
    const T = S.trades.filter((t) => t.at).map((t) => ({ ...t, key: tkey(t.at) }));
    if (!T.length || !PRICES || !PRICES.kospi) return null;
    const barsFrom = INTRA && INTRA.t30.length ? dayOf(INTRA.t30[0]) : 1e9;
    const old = dayOf(T[0].key) < barsFrom;
    const all = raceTimes(period === 'd' ? 'day' : period === 'a' && old ? 'close' : 'bars');
    let from = Math.max(0, upto(all, T[0].key));
    if (period !== 'a') {
      const back = period === 'd' ? 1 : period === 'w' ? 5 : 21;
      const days = (PRICES.kospi.dates || []).filter((d) => +d < lastDay()).slice(-back);
      if (days.length) from = Math.max(from, all.indexOf(+days[0] * 10000 + 1530));
    }
    let times = all.slice(from);
    if (times.length < 2) times = [all[Math.max(0, all.length - 2)], all[all.length - 1]];
    const codes = [...new Set(T.map((t) => t.code))];
    const per = {};
    for (const c of codes) {
      const mine = T.filter((t) => t.code === c);
      let h = null, me = 0, ks = 0, n = 0;
      per[c] = times.map((k, i) => {
        // A trade made after the latest price still counts at the last point: that is the position held now.
        for (; n < mine.length && (mine[n].key < k || i === times.length - 1); n++) {
          const t = mine[n], kk = t.k || pxAt('KOSPI', t.key) || PRICES.kospi.last;
          if (t.t === 'buy') { h = h || { sh: 0, inv: 0, ku: 0 }; h.sh += t.amt / t.price; h.inv += t.amt; h.ku += t.amt / kk; }
          else if (h) { me += t.amt - h.inv; ks += h.ku * kk - h.inv; h = null; }
        }
        if (!h) return [me, ks];
        const px = pxAt(c, k, period === 'd') || h.inv / h.sh;
        return [me + h.sh * px - h.inv, ks + h.ku * pxAt('KOSPI', k, period === 'd') - h.inv];
      });
    }
    // What the return is measured against: all money ever invested, or for a shorter period the money at work in it.
    let base = S.investedEver;
    if (period !== 'a') {
      const held = {};
      base = 0;
      for (const t of T) {
        if (t.key < times[0]) { if (t.t === 'buy') held[t.code] = (held[t.code] || 0) + t.amt; else delete held[t.code]; }
        else if (t.t === 'buy') base += t.amt;
      }
      base += Object.values(held).reduce((a, v) => a + v, 0);
      for (const c of codes) { const [m0, k0] = per[c][0]; per[c] = per[c].map(([m, k]) => [m - m0, k - k0]); }
    }
    if (!base) return null;
    const pc = 100 / base;
    for (const c of codes) per[c] = per[c].map(([m, k]) => [m * pc, k * pc]);
    const pts = times.map((k, i) => ({ k, me: codes.reduce((a, c) => a + per[c][i][0], 0), ks: codes.reduce((a, c) => a + per[c][i][1], 0) }));
    // The last point of the full period is the same figure the rest of the page shows, never a second calculation.
    if (period === 'a') Object.assign(pts[pts.length - 1], { me: P.my, ks: P.kospi });
    const end = times.length - 1, monthAgo = (PRICES.kospi.dates || []).slice(-22)[0];
    const parts = codes.map((code) => ({ code, x: per[code][end][0] - per[code][end][1] })).filter((c) => per[c.code].some((v) => v[0] || v[1])).sort((a, b) => b.x - a.x);
    const buys = T.filter((t) => t.t === 'buy' && t.key >= times[0]).map((t) => ({ code: t.code, i: Math.max(0, upto(times, t.key)) }));
    return { pts, per, parts, buys, old: dayOf(T[0].key) < +monthAgo, slots: period === 'd' ? 79 : pts.length };
  }

  // KOSPI's own colour: far from the black line and from the red/blue that mean up and down.
  const KS = '#F08C00';
  const raceState = { p: 'a', sel: null, more: false };
  const pp = (v) => Math.abs(v).toFixed(1) + '%p';
  const r1 = (v) => Math.round(v * 10) / 10;
  const objOf = (w) => { const c = w.charCodeAt(w.length - 1) - 0xAC00; return w + (c >= 0 && c <= 11171 && c % 28 ? '을' : '를'); };
  const nameOf = (code) => (stock(code) || { name: code }).name;

  function raceHTML() { return '<div class="race"></div>'; }
  function drawRace() {
    const el = document.querySelector('.race');
    if (!el) return;
    const P = portfolio(), st = raceState, d = raceData(P, st.p);
    if (!d) { el.innerHTML = ''; return; }
    const pts = d.pts, end = pts[pts.length - 1];
    // Nothing has moved since the first buy: a flat line says nothing, so wait for the first real price.
    if (st.p === 'a' && pts.length < 3 && Math.abs(P.my) < 0.05 && Math.abs(P.kospi) < 0.05) {
      el.innerHTML = '<div class="race-t">나 vs 코스피</div><div class="race-h">이제 막 출발했어요</div>';
      return;
    }
    if (st.sel && !d.parts.some((c) => c.code === st.sel)) st.sel = null;
    const sel = st.sel && d.per[st.sel] ? st.sel : null;
    const extra = sel ? pts.map((q, i) => q.me - d.per[sel][i][0] + d.per[sel][i][1]) : null;
    const now = lastDay() === +today().replace(/-/g, '').slice(2);
    const tabs = [['d', now ? '오늘' : mdOf(lastDay())], ['w', '1주'], ...(d.old ? [['m', '1개월']] : []), ['a', '전체']].filter((t) => t[0] !== 'd' || (INTRA && INTRA.t5.some((k) => dayOf(k) === lastDay())));
    const many = d.parts.length > 6 && !st.more;
    const list = many ? d.parts.slice(0, 3).concat(d.parts.slice(-3)) : d.parts;
    const mx = Math.max(0.01, ...d.parts.map((c) => Math.abs(c.x)));
    el.innerHTML = `<div class="race-t">나 vs 코스피</div><div class="race-h" aria-live="off"></div><div class="race-lg num"></div>
      <svg class="race-svg" tabindex="0" role="img" aria-label="나와 코스피의 수익률 그래프. 좌우 화살표로 시각별로 볼 수 있어요"></svg>
      <div class="race-tabs" role="group" aria-label="기간">${tabs.map(([k, t]) => `<button type="button" data-race="p" data-v="${k}" aria-pressed="${k === st.p}">${t}</button>`).join('')}</div>
      ${d.parts.length > 1 ? `<div class="race-sh"><b>격차를 만든 종목</b><span>${sel ? '다시 누르면 돌아가요' : '누르면 뺐을 때를 보여줘요'}</span></div>
      ${list.map((c) => `<button type="button" class="race-row num" data-race="sel" data-v="${esc(c.code)}" aria-pressed="${c.code === sel}">${logoHTML(stock(c.code) || { code: c.code, name: c.code, sector: '' })}<span class="nm">${esc(nameOf(c.code))}</span><span class="dv" aria-hidden="true"><i style="${c.x >= 0 ? 'left' : 'right'}:50%;width:${(Math.abs(c.x) / mx * 50).toFixed(1)}%;background:${c.x >= 0 ? UP : DOWN}"></i></span><b style="color:${colorOf(c.x)}">${pct(c.x)}p</b></button>`).join('')}
      ${d.parts.length > 6 ? `<button type="button" class="race-more" data-race="more">${st.more ? '접기' : `나머지 ${d.parts.length - 6}개 보기`}</button>` : ''}` : ''}`;
    const read = (q, on) => {
      const g = r1(q.me) - r1(q.ks), h = el.querySelector('.race-h');
      const val = (v) => `<em style="color:${colorOf(v)}">${pp(v)}</em>`;
      const when = mdOf(dayOf(q.k)) + (pts.length > 1 && q.k % 10000 === 1530 ? ' 마감' : ' ' + hmOf(q.k));
      if (on) h.innerHTML = `${when}에는<br>${Math.abs(g) < 0.05 ? '코스피와 비슷했어요' : val(g) + (g > 0 ? ' 앞섰어요' : ' 뒤처졌어요')}`;
      else if (sel) { const w = end.me - end.ks - d.parts.find((c) => c.code === sel).x; h.innerHTML = `${esc(objOf(nameOf(sel)))} 뺐다면<br>${Math.abs(w) < 0.05 ? '코스피와 비슷해요' : val(w) + (w > 0 ? ' 앞서요' : ' 뒤처져요')}`; }
      else h.innerHTML = Math.abs(g) < 0.05 ? '코스피와<br>비슷하게 가고 있어요' : `코스피보다<br>${val(g)} ${g > 0 ? '앞서고 있어요' : '뒤처지고 있어요'}`;
      el.querySelector('.race-lg').innerHTML = `<span><i></i>나 <b style="color:${colorOf(q.me)}">${pct(q.me)}</b></span><span><i class="ks"></i>코스피 <b style="color:${colorOf(q.ks)}">${pct(q.ks)}</b></span>${sel ? '<span><i class="ex"></i>뺐을 때</span>' : ''}`;
    };
    read(end, false);
    raceChart(el.querySelector('.race-svg'), d, extra, sel, read);
  }

  function raceChart(svg, d, extra, sel, read) {
    const pts = d.pts, e = pts.length - 1, W = svg.clientWidth || 320, H = 226, R = 52, top = 10, bottom = 48;
    const pw = W - R, ph = H - top - bottom, n = Math.max(d.slots, pts.length) - 1;
    const vals = pts.flatMap((q) => [q.me, q.ks]).concat(extra || [], 0);
    let mx = Math.max(...vals), mn = Math.min(...vals);
    if (mx - mn < 1) { const c = (mx + mn) / 2; mx = c + 0.5; mn = c - 0.5; }
    const pad = (mx - mn) * 0.08; mx += pad; mn -= pad;
    const X = (i) => (i / n) * pw, Y = (v) => top + ((mx - v) / (mx - mn)) * ph;
    const line = (f) => pts.map((q, i) => (i ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(f(q, i)).toFixed(1)).join('');
    // Value tags on the axis, nudged apart when the two lines end close together.
    let ym = Y(pts[e].me), yk = Y(pts[e].ks);
    if (Math.abs(ym - yk) < 19) { const c = (ym + yk) / 2, s = ym <= yk ? -1 : 1; ym = c + s * 9.5; yk = c - s * 9.5; }
    const step = [0.5, 1, 2, 5, 10, 20, 50, 100].find((x) => (mx - mn) / x <= 4) || 200;
    let grid = '';
    for (let g = Math.ceil(mn / step) * step; g <= mx; g += step) {
      const y = Y(g);
      grid += `<line x1="0" x2="${pw}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="${Math.abs(g) < 1e-9 ? '#B4BAC4' : '#EDEFF2'}" shape-rendering="crispEdges"/>`;
      if (Math.min(Math.abs(y - ym), Math.abs(y - yk)) > 16) grid += `<text x="${W}" y="${(y + 4).toFixed(1)}" text-anchor="end">${Math.abs(g) < 1e-9 ? '0' : pct(g)}</text>`;
    }
    let days = '';
    if (d.slots === 79) days = [['09:00', 0, 'start'], ['12:00', 36, 'middle'], ['15:30', 78, 'end']].map(([t, i, a]) => `<text x="${X(i).toFixed(1)}" y="${H - 6}" text-anchor="${a}">${t}</text>`).join('');
    else {
      let lx = -99;
      const marksDays = new Set(pts.map((q) => dayOf(q.k))).size <= 25;
      const start = pts[0].k % 10000 === 1530 && pts.length > 2 ? 1 : 0;
      pts.forEach((q, i) => {
        if (i !== start && (i < start || dayOf(q.k) === dayOf(pts[i - 1].k))) return;
        const x = X(i === start ? 0 : i - 0.5);
        if (x && marksDays) days += `<line x1="${x.toFixed(1)}" x2="${x.toFixed(1)}" y1="${top}" y2="${top + ph}" stroke="#F3F4F6" shape-rendering="crispEdges"/>`;
        if (x - lx > 40 && x < pw - 14) { days += `<text x="${x.toFixed(1)}" y="${H - 6}">${mdOf(dayOf(q.k))}</text>`; lx = x; }
      });
    }
    // Logos where each stock was bought. The stocks that moved the gap most get the room first.
    const weight = Object.fromEntries(d.parts.map((c) => [c.code, Math.abs(c.x)]));
    const seen = new Set(), placed = [];
    d.buys.filter((b) => { const id = b.code + dayOf(pts[b.i].k); if (seen.has(id) || (sel && b.code !== sel)) return false; seen.add(id); return true; })
      .sort((a, b) => (weight[b.code] || 0) - (weight[a.code] || 0))
      .forEach((b) => { for (const o of [0, 19]) { const x = Math.min(pw - 9, Math.max(9, X(b.i) + o)); if (placed.every((q) => Math.abs(q.x - x) >= 19)) { placed.push({ ...b, x }); return; } } });
    const by = top + ph + 14;
    const marks = placed.map((b, i) => {
      const s = stock(b.code) || { name: b.code, sector: '' }, has = LOGOS.has(b.code) || LOGOSX.has(b.code);
      const face = has ? `<clipPath id="rl${i}"><circle cx="${b.x.toFixed(1)}" cy="${by}" r="8.5"/></clipPath><image href="${LOGOS.has(b.code) ? 'assets/logos' : CB + 'assets/lx'}/${esc(b.code)}.png" x="${(b.x - 8.5).toFixed(1)}" y="${by - 8.5}" width="17" height="17" clip-path="url(#rl${i})"/>`
        : `<circle cx="${b.x.toFixed(1)}" cy="${by}" r="8.5" fill="${monoColor(s.sector)}"/><text x="${b.x.toFixed(1)}" y="${by + 3.5}" text-anchor="middle" class="mk">${esc([...s.name][0])}</text>`;
      return `<line x1="${X(b.i).toFixed(1)}" x2="${X(b.i).toFixed(1)}" y1="${Y(pts[b.i].me).toFixed(1)}" y2="${by - 10}" stroke="#C3C8D0" stroke-dasharray="2 2"/>${face}`;
    }).join('');
    const ks = line((q) => q.ks).replace('M', 'L');
    const area = line((q) => q.me) + pts.map((q, i) => 'L' + X(i).toFixed(1) + ' ' + Y(q.ks).toFixed(1)).reverse().join('') + 'Z';
    const tag = (y, fill, v, cls = '') => `<rect x="${pw + 3}" y="${(y - 9).toFixed(1)}" width="${R - 3}" height="18" rx="3" fill="${fill}"/><text x="${pw + 3 + (R - 3) / 2}" y="${(y + 4).toFixed(1)}" text-anchor="middle" class="tag${cls}">${pct(v)}</text>`;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('height', H);
    svg.innerHTML = `<defs><clipPath id="rcu"><path d="M0 -50${ks}L${X(e).toFixed(1)} -50Z"/></clipPath><clipPath id="rcd"><path d="M0 ${H + 50}${ks}L${X(e).toFixed(1)} ${H + 50}Z"/></clipPath></defs>
      ${days}${grid}
      <path d="${area}" fill="${UP}" opacity=".1" clip-path="url(#rcu)"/><path d="${area}" fill="${DOWN}" opacity=".12" clip-path="url(#rcd)"/>
      <path d="${line((q) => q.ks)}" fill="none" stroke="${KS}" stroke-width="1.75" stroke-linejoin="round"/>${marks}
      ${extra ? `<path d="${line((q, i) => extra[i])}" fill="none" stroke="#191C22" stroke-width="1.25" stroke-dasharray="4 3"/>` : ''}
      <path d="${line((q) => q.me)}" fill="none" stroke="#191C22" stroke-width="1.75" stroke-linejoin="round" opacity="${extra ? 0.35 : 1}"/>
      ${tag(yk, KS, pts[e].ks, ' dark')}${tag(ym, '#191C22', pts[e].me)}
      <g visibility="hidden"><line y1="${top}" y2="${top + ph}" stroke="#191C22"/><circle r="4" fill="${KS}" stroke="#fff" stroke-width="1.5"/><circle r="4" fill="#191C22" stroke="#fff" stroke-width="1.5"/></g>`;
    // Touch, drag or arrow keys read any moment.
    const cur = svg.lastElementChild, [bar, dk, dm] = cur.children;
    let at = e, used = false;
    const show = (i) => {
      at = Math.max(0, Math.min(e, i));
      const x = X(at), q = pts[at];
      if (!used) { used = true; track('race_scrub'); }
      cur.setAttribute('visibility', 'visible');
      bar.setAttribute('x1', x); bar.setAttribute('x2', x);
      dk.setAttribute('cx', x); dk.setAttribute('cy', Y(q.ks)); dm.setAttribute('cx', x); dm.setAttribute('cy', Y(q.me));
      read(q, true);
    };
    const off = () => { at = e; cur.setAttribute('visibility', 'hidden'); read(pts[e], false); };
    const move = (ev) => { const r = svg.getBoundingClientRect(); show(Math.round(((ev.clientX - r.left) / (r.width * pw / W)) * n)); };
    svg.onpointerdown = move;
    svg.onpointermove = (ev) => { if (ev.pointerType === 'mouse' || ev.buttons) move(ev); };
    svg.onpointerleave = svg.onpointercancel = svg.onblur = off;
    svg.onpointerup = (ev) => { if (ev.pointerType !== 'mouse') off(); };
    svg.onkeydown = (ev) => { const s = { ArrowLeft: -1, ArrowRight: 1 }[ev.key]; if (s) { ev.preventDefault(); show(at + s); } };
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest && e.target.closest('[data-race]');
    if (!b) return;
    const act = b.dataset.race, v = b.dataset.v;
    if (act === 'p') { raceState.p = v; track('race_period', { p: v }); }
    else if (act === 'more') raceState.more = !raceState.more;
    else { raceState.sel = raceState.sel === v ? null : v; if (raceState.sel) track('race_without', { code: v }); }
    drawRace();
    const again = [...document.querySelectorAll('[data-race="' + act + '"]')].find((x) => x.dataset.v === v);
    if (again) again.focus({ preventScroll: true });
  });
  window.addEventListener('resize', drawRace);

  // ---------- UI pieces ----------
  const COIN = '<svg class="coin" width="22" height="22" viewBox="0 0 24 24" aria-hidden="true"><defs><linearGradient id="cg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFE27A"/><stop offset=".55" stop-color="#F5B700"/><stop offset="1" stop-color="#C98A00"/></linearGradient></defs><circle cx="12" cy="12" r="11" fill="url(#cg)" stroke="#A86F00" stroke-width="1"/><circle cx="12" cy="12" r="7.8" fill="none" stroke="#FFF3B8" stroke-width="1.2" opacity=".9"/><text x="12" y="16" text-anchor="middle" font-size="10.5" font-weight="900" fill="#8A5A00" font-family="inherit">₩</text></svg>';
  const logo = (size) => `<img src="assets/icon.svg" alt="" width="${size}" height="${size}">`;

  const PERIODS = [
    { id: '1m', label: '1개월', n: 22 },
    { id: '3m', label: '3개월', n: 64 },
    { id: '6m', label: '6개월', n: 127 },
    { id: '1y', label: '1년', n: 9999 },
  ];
  const axisPrice = (v) => (v >= 10000 ? (Math.round(v / 1000) / 10).toLocaleString('ko-KR', { maximumFractionDigits: v >= 1e6 ? 0 : 1 }) + '만' : Math.round(v).toLocaleString('ko-KR'));
  const ymd = (d) => (d && d.length === 6 ? { m: +d.slice(2, 4), d: +d.slice(4, 6) } : null);

  function periodSeries(p) {
    const per = PERIODS.find((x) => x.id === view.period) || PERIODS[2];
    const n = Math.min(per.n, p.closes.length);
    return { per, closes: p.closes.slice(-n), dates: (p.dates || []).slice(-n) };
  }

  function chart(p) {
    const { per, closes, dates } = periodSeries(p);
    if (closes.length < 2) return '';
    const W = 300, H = 100, T = 8, B = 96;
    let mn = Math.min(...closes), mx = Math.max(...closes);
    if (mx === mn) { mx += 1; mn -= 1; }
    const pad = (mx - mn) * 0.06; mn -= pad; mx += pad;
    const X = (i) => (i * W) / (closes.length - 1);
    const Y = (v) => B - ((v - mn) / (mx - mn)) * (B - T);
    const first = closes[0], last = closes[closes.length - 1];
    const r = (last / first - 1) * 100;
    const color = colorOf(r);
    const pts = closes.map((v, i) => X(i).toFixed(1) + ',' + Y(v).toFixed(1)).join(' ');
    // y labels as HTML so the line can stretch to any height without distorting text
    const ylab = [mx - pad, (mx + mn) / 2, mn + pad].map((v) => `<span style="top:${((Y(v) / H) * 100).toFixed(1)}%">${axisPrice(v)}</span>`).join('');
    let xlab = '';
    if (dates.length === closes.length) {
      const ticks = 4;
      for (let t = 0; t < ticks; t++) {
        const i = Math.round((t * (closes.length - 1)) / (ticks - 1));
        const d = ymd(dates[i]);
        if (!d) continue;
        xlab += `<span>${per.id === '1m' ? d.m + '/' + d.d : (per.id === '1y' ? String(dates[i]).slice(0, 2) + '.' : '') + d.m + '월'}</span>`;
      }
    }
    const label = per.label + ' 주가 흐름, ' + pct(r) + ', 최고 ' + priceTxt(Math.max(...closes)) + ', 최저 ' + priceTxt(Math.min(...closes));
    const chips = PERIODS.map((x) => `<button type="button" class="pchip" data-act="period" data-v="${x.id}" aria-pressed="${x.id === per.id}">${x.label}</button>`).join('');
    const lastY = ((Y(last) / H) * 100).toFixed(1);
    return `<div class="chart-head"><div class="pchips" role="group" aria-label="차트 기간">${chips}</div><span class="pret num" style="color:${color}">${per.label} ${pct(r)}</span></div>
      <div class="chart" role="img" aria-label="${esc(label)}">
        <div class="plot"><svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" aria-hidden="true"><polygon points="0,${H} ${pts} ${W},${H}" fill="${color}" opacity="0.07"/><polyline points="${pts}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"/></svg>
          <i class="dot" style="top:${lastY}%;background:${color}"></i><div class="ylab num">${ylab}</div></div>
        <div class="xlab num">${xlab}</div>
      </div>`;
  }

  function insightHTML(p) {
    const c = p.closes;
    const tail = c.slice(-61);
    const rets = [];
    for (let i = 1; i < tail.length; i++) rets.push(Math.abs(tail[i] / tail[i - 1] - 1) * 100);
    const avgMove = rets.length ? rets.reduce((a, b) => a + b, 0) / rets.length : 0;
    const mood = avgMove < 1 ? ['잔잔한 편', '#2E7D5B'] : avgMove < 2.2 ? ['보통', '#8A6100'] : ['출렁이는 편', '#B3261E'];
    const lo = p.low52, hi = p.high52;
    const posPct = hi > lo ? Math.max(0, Math.min(100, ((p.last - lo) / (hi - lo)) * 100)) : 50;
    const fromHigh = hi ? (p.last / hi - 1) * 100 : 0;
    const fromLow = lo ? (p.last / lo - 1) * 100 : 0;
    const where = fromHigh > -3 ? '1년 중 가장 비싼 구간이에요'
      : posPct < 20 ? '1년 중 싼 구간이에요'
      : '최고가보다 ' + Math.abs(fromHigh).toFixed(0) + '% 낮아요';
    return `<div class="insight">
      <div class="range">
        <div class="irow"><span>1년 가격대 속 지금</span><b>${esc(where)}</b></div>
        <div class="range-bar" aria-hidden="true"><i style="left:${posPct.toFixed(0)}%"></i></div>
        <div class="range-ends num"><span><em>1년 최저</em>${priceTxt(lo)}</span><span><em>1년 최고</em>${priceTxt(hi)}</span></div>
        <div class="irow"><span>하루 평균 움직임</span><b class="num">±${avgMove.toFixed(1)}% <em style="color:${mood[1]}">${mood[0]}</em></b></div>
      </div>
    </div>`;
  }

  function cardHTML(cur) {
    const s = cur.s;
    const p = pr(s.code);
    const ch = (p.last / p.prevClose - 1) * 100;
    const color = colorOf(ch);
    const tag = cur.hold ? '<span class="tag hold">내 보유종목</span>' : cur.disc ? '<span class="tag disc">새로운 발견</span>' : '<span class="tag mine">내 스타일</span>';
    let mid = '';
    if (cur.hold) {
      const h = S.holdings[s.code];
      const v = h.shares * p.last;
      const r = (v / h.invested - 1) * 100;
      mid = SKIN
        ? `<div class="myrow num"><span>내 수익률</span><b style="color:${colorOf(r)}">${pct(r)}</b><em>${won(h.invested)} → ${won(v)}</em></div>`
        : `<div class="holdbox" style="background:${Math.abs(r) < 0.05 ? '#F2F3F6' : r > 0 ? '#FCE8E8' : '#E7EEFB'}"><div class="t">내가 산 가격 대비</div><div class="r num" style="color:${colorOf(r)}">${pct(r)}</div><div class="t num">${won(h.invested)} 샀는데 지금 ${won(v)}</div></div>`;
    }
    let bottom = '';
    if (cur.hold) bottom += kpisHTML(s.code) + newsHTML(s.code, false);
    if (!cur.hold) {
      bottom += NEXT
        ? `<div class="take"><div class="tk good"><b>좋은 점</b><span>${esc((s.good || s.hl || [''])[0])}</span></div><div class="tk risk"><b>조심할 점</b><span>${esc((s.risk || [''])[0])}</span></div></div><div class="more">탭하면 숫자·뉴스·1년 흐름</div>`
        : kpisHTML(s.code) + prosHTML(s) + newsHTML(s.code, false);
      const c = CROWD[s.code];
      if (c && c[0] >= 5) {
        const bp = Math.round((c[1] / c[0]) * 100);
        bottom += `<div class="crowd"><div class="row"><span>이 카드 본 사람 중</span><b>${bp}%가 샀어요</b></div><div class="bar"><i style="width:${bp}%"></i></div></div>`;
      }
    }
    const stamps = cur.hold
      ? '<div class="stamp r sell">매도</div><div class="stamp l keep">보류</div>'
      : '<div class="stamp r">매수</div><div class="stamp l">패스</div>';
    if (view.flipCode !== s.code) view.flipped = false;
    const h = S.holdings[s.code];
    const bt = view.backTab === 'news' ? 'news' : 'nums';
    const nNews = ((FUND[s.code] || {}).news || []).length;
    const back = `<div class="face back" aria-hidden="${!view.flipped}">
      <div class="bhead">${logoHTML(s)}<div class="sh-t"><div class="cname">${esc(s.name)}</div><div class="cwhat">${esc(s.sector)} · ${esc(styleName(s.style))}</div></div>
        <button type="button" class="flipbtn" data-act="flip" aria-label="카드 앞면으로 돌아가기"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 3.5L5.5 8l4.5 4.5"/></svg>앞면</button></div>
      <div class="btabs" role="group" aria-label="자세히 보기"><button type="button" data-act="backTab" data-v="nums" aria-pressed="${bt === 'nums'}">분석</button><button type="button" data-act="backTab" data-v="news" aria-pressed="${bt === 'news'}">뉴스${nNews ? ` <i>${nNews}</i>` : ''}</button></div>
      <div class="bbody">${bt === 'news'
        ? (newsHTML(s.code, true) || '<p class="bempty">요즘 이 종목 이름이 들어간 새 뉴스가 없어요.</p>')
        : `${h ? `<div class="bmine num"><span>내가 산 금액 ${won(h.invested)}</span><b>지금 ${won(h.shares * p.last)}</b></div>` : ''}
           ${kpisHTML(s.code)}${statsHTML(s.code)}${insightHTML(p)}${prosHTML(s)}`}
        <p class="small bdate num">시세 기준 ${esc(p.lastDate || '')}</p>
      </div>
    </div>`;
    const nudge = !cur.hold && !S.swipes && !view.nudged;
    if (nudge) view.nudged = true;
    return `<div class="card${view.flipped ? ' flipped' : ''}${nudge ? ' nudge' : ''}" id="card" role="group" aria-label="${esc(s.name)} 카드. 탭하면 뒤집혀요">
      <div class="flip">${SKIN ? skinFront(s, p, cur, mid, ch) : `<div class="face front${NEXT ? ' focus' : ''}" aria-hidden="${!!view.flipped}">
      <div class="tags">${tag}<span class="tag plain">${esc(styleName(s.style))}</span><span class="tag plain">${esc(s.sector)}</span></div>
      <div><div class="cname">${esc(s.name)}</div><div class="cwhat">${esc(s.what)}</div></div>
      ${mid}
      ${chart(p)}
      <div class="price-row num"><span class="p">${priceTxt(p.last)}</span><span class="c" style="color:${color}">${ch >= 0 ? '▲' : '▼'} ${pct(ch)}</span><span class="s">${marketOpen() ? '오늘 · 지연 시세' : '마지막 종가'}</span></div>
      ${bottom}
    </div>`}${back}</div>
      ${stamps}
    </div>`;
  }

  // Sandbox card fronts. Same content in every candidate, so the choice is about look alone.
  function skinFront(s, p, cur, mid, ch) {
    const dir = Math.abs(ch) < 0.005 ? 'flat' : ch > 0 ? 'up' : 'down';
    const badge = cur.hold ? '보유 중' : cur.disc ? '새로운 발견' : S.trial ? styleName(s.style) : '내 스타일 · ' + styleName(s.style);
    const head = `<div class="shead">${logoHTML(s)}
        <div class="sh-t"><div class="cname">${esc(s.name)}</div><div class="cwhat">${esc(s.what)}</div></div>
        <button type="button" class="flipbtn" data-act="flip" aria-label="분석과 뉴스 자세히 보기">자세히<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 3.5L10.5 8 6 12.5"/></svg></button></div>`;
    const longPx = priceTxt(p.last).length >= 10;
    const price = `<div class="sprice num${longPx ? ' long' : ''}"><span class="p">${priceTxt(p.last)}</span><span class="chg ${dir}">${ch >= 0 ? '▲' : '▼'} ${pct(ch)}</span><span class="s">${marketOpen() ? '오늘' : '마지막 종가'}</span><span class="sbadge${cur.disc ? ' disc' : ''}">${longPx ? String(badge).replace('내 스타일 · ', '') : badge}</span></div>`;
    const good = esc((s.good || s.hl || [''])[0]), risk = esc((s.risk || [''])[0]);
    const nw0 = ((FUND[s.code] || {}).news || [])[0];
    const about = (s.about ? `<p class="lead2">${esc(s.about)}</p>` : '') + (nw0 ? `<div class="now"><b>요즘 뉴스</b><span>${esc(nw0.t)}</span><em class="num">${esc(newsDate(nw0.d))}</em></div>` : '');
    const take = SKIN === 'c'
        ? `<div class="duo"><div class="du good"><b>좋은 점</b><span>${good}</span></div><div class="du risk"><b>조심할 점</b><span>${risk}</span></div></div>`
        : `<div class="take"><div class="tk good"><b>좋은 점</b><span>${good}</span></div><div class="tk risk"><b>조심할 점</b><span>${risk}</span></div></div>`;
    const more = '<div class="more">카드를 탭하면 분석·뉴스가 나와요</div>';
    const lum = (hex) => { const n = parseInt(String(hex).slice(1), 16); return (0.299 * (n >> 16) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255; };
    const bc = s.color || monoColor(s.sector);
    const top = SKIN === 'c' ? `<div class="cpanel">${head}${price}${chart(p)}</div>${mid}`
      : SKIN === 'd' ? `<div class="cband${lum(bc) > 0.62 ? ' light' : ''}" style="--bc:${esc(bc)}">${head}</div>${price}${about}${mid}${chart(p)}`
      : `${head}${price}${mid}${chart(p)}`;
    return `<div class="face front focus skin skin-${SKIN} ${dir}" aria-hidden="${!!view.flipped}">${top}${take}${more}</div>`;
  }
  function skinBar() {
    return `<div class="skinbar" role="group" aria-label="카드 디자인 시안"><span>카드 시안</span>${SKINS.map(([id, name]) => `<button type="button" data-act="skin" data-v="${id}" aria-pressed="${SKIN === id}">${name}</button>`).join('')}</div>`;
  }

  function topBar() {
    return `<header class="top"><div class="logo">${logo(26)}Jupick</div><div class="pill money num" aria-label="남은 가상머니 ${won(S.cash)}">${COIN}<span>${won(S.cash)}</span></div></header>
      ${PRICES && PRICES.sample ? '<p class="notice">지금은 샘플 시세예요. 실제 시세 연결 전 테스트 화면이에요.</p>' : ''}`;
  }

  function tabs() {
    const cur = (t) => (S.tab === t ? ' aria-current="page"' : '');
    return `<nav class="tabs" aria-label="메뉴">
      <button type="button" data-act="tab" data-v="cards"${cur('cards')}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="6" y="3" width="12" height="18" rx="3"/></svg>픽</button>
      <button type="button" data-act="tab" data-v="search"${cur('search')}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>검색</button>
      <button type="button" data-act="tab" data-v="port"${cur('port')}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 19h16M7 15v-4M12 15V7M17 15v-6"/></svg>포트폴리오</button>
      <button type="button" data-act="tab" data-v="agora"${cur('agora')}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h12a2 2 0 0 1 2 2v6a2 2 0 0 1-2 2H9l-4 3.5V15H4a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z" transform="translate(2 0)"/></svg>아고라</button>
      <button type="button" data-act="tab" data-v="help"${cur('help')}><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.6 2.2c-.7.4-1.1.9-1.1 1.8"/><path d="M12 17h.01"/></svg>고객센터</button>
    </nav>${S.tab === 'me' || (S.tab === 'agora' && view.agWrite) ? '' : `<button type="button" class="fab${S.tab === 'cards' ? ' up' : ''}" data-act="tab" data-v="me" aria-label="내 프로필"><svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="12" cy="8.2" r="4.2"/><path d="M3.8 20.6c.9-4.3 4.2-6.6 8.2-6.6s7.3 2.3 8.2 6.6c.1.5-.3.9-.8.9H4.6c-.5 0-.9-.4-.8-.9z"/></svg></button>`}`;
  }

  const HELP_MAIL = 'wandenreich.co@gmail.com';
  const FAQ = [
    ['진짜 돈이 나가나요?', '아니요. Jupick은 가상머니로 하는 모의투자예요. 실제 돈은 오가지 않고, 실제 주식이 사지지도 않아요.'],
    ['가상머니는 언제 들어오나요?', '앱에 들어온 날마다 한 번 들어와요. 안 들어온 날 몫은 없고, 쓰고 남은 돈은 다음 날로 그대로 넘어가요.'],
    ['한 번에 얼마씩 사나요?', '카드를 오른쪽으로 넘기거나 매수를 누르면 1만원어치를 사요. 매수 버튼을 꾹 누르고 있으면 3만원, 5만원, 10만원으로 올라가고 손을 떼면 그 금액만큼 사요.'],
    ['산 종목은 어떻게 파나요?', '다음에 들어오면 보유 종목 카드가 먼저 나와요. 거기서 매도를 누르거나, 포트폴리오 탭에서 종목을 눌러 팔 수 있어요.'],
    ['시세는 실시간인가요?', '아니요. 조금 늦은 시세예요. 장이 끝난 뒤에 사면 그날 종가로 사져요.'],
    ['주말이나 공휴일에는 왜 못 사나요?', '실제 주식시장이 쉬는 날에는 Jupick에서도 사고팔 수 없어요. 카드를 넘겨보는 건 그대로 돼요.'],
    ['수익률은 어떻게 계산하나요?', '주식을 산 금액을 기준으로 계산해요. 코스피와 비교할 때는 같은 날 같은 돈으로 코스피를 샀다면 어땠을지와 견줘요.'],
    ['로그인하면 다른 폰에서도 이어지나요?', '아직은 안 돼요. 포트폴리오는 지금 쓰는 기기에만 저장돼요. 브라우저 기록을 지우면 함께 지워질 수 있어요.'],
  ];
  // Agora: one place where people talk, each post can carry one stock tag.
  // Posts live on the server (api/agora.js -> jupick-agora function). Reading is open,
  // writing needs the session made at Kakao login (S.agoraSession).
  const AG = { posts: null, loading: false, err: false, at: 0, busy: false, open: null, cm: {} };
  const AG_URL = /github\.io$/.test(location.hostname) ? 'https://jupick.vercel.app/api/agora' : '/api/agora';
  async function agoraLoad(force) {
    if (AG.loading || (!force && AG.posts && Date.now() - AG.at < 30000)) return;
    // Show what this device saw last time straight away, then swap in the fresh list.
    if (!AG.posts) { try { const c = JSON.parse(localStorage.getItem('jupick.agcache') || 'null'); if (c && Array.isArray(c.posts) && c.who === (S.kakao ? S.kakao.id : '')) AG.posts = c.posts; } catch {} }
    AG.loading = true; AG.err = false;
    try {
      const r = await fetch(AG_URL + (S.agoraSession ? '?s=' + encodeURIComponent(S.agoraSession) : ''), { cache: 'no-store' });
      const j = await r.json();
      if (!j || !j.ok) throw new Error('load');
      AG.posts = j.posts || []; AG.at = Date.now();
      try { localStorage.setItem('jupick.agcache', JSON.stringify({ who: S.kakao ? S.kakao.id : '', posts: AG.posts })); } catch {}
      if (S.agoraSession && typeof j.nick === 'string' && j.nick !== (S.nick || '')) { S.nick = j.nick; save(); if (!view.agWrite) render(); }
    } catch { AG.err = !AG.posts; }
    AG.loading = false;
    if (S.tab === 'agora' && !view.loginAsk && !view.detail && !view.agWrite) agoraDraw();
  }
  async function agoraCall(body) {
    const r = await fetch(AG_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(Object.assign({ session: S.agoraSession }, body)) });
    const j = await r.json().catch(() => null);
    if (j && j.error === 'login') { S.agoraSession = ''; save(); }
    return j || { ok: false, error: 'network' };
  }
  const AG_KIND = { buy: '매수', sell: '매도', analysis: '분석' };
  function agoWhen(iso) {
    const m = Math.max(0, Math.round((Date.now() - Date.parse(iso)) / 60000));
    if (m < 1) return '방금'; if (m < 60) return m + '분 전'; if (m < 1440) return Math.floor(m / 60) + '시간 전';
    if (m < 10080) return Math.floor(m / 1440) + '일 전';
    const d = new Date(iso); return (d.getMonth() + 1) + '/' + d.getDate();
  }
  function agoraList() {
    if (!AG.posts) return AG.err ? '<div class="empty">글을 불러오지 못했어요. <button type="button" class="linkbtn" data-act="agoraReload">다시 불러오기</button></div>' : '<div class="empty">글을 불러오는 중이에요.</div>';
    if (!AG.posts.length) return '<div class="empty">아직 글이 없어요. 첫 글을 남겨 보세요.</div>';
    const hid = new Set((S.agHidden || []).map(String));
    const f = view.agKind || '';
    const list = AG.posts.filter((p) => !hid.has(String(p.id)) && (!f || p.pinned || p.kind === f));
    if (f && !list.some((p) => !p.pinned)) return '<div class="empty">아직 ' + AG_KIND[f] + ' 글이 없어요. 첫 글을 남겨 보세요.</div>';
    const top = (view.agSort || 'top') === 'top';
    list.sort((a, b) => (b.pinned - a.pinned) || (top ? (b.likes || 0) - (a.likes || 0) : 0) || (Date.parse(b.at) - Date.parse(a.at)));
    return list.map((p) => `<article class="ag-post${p.pinned ? ' pin' : ''}">
        <div class="ag-top">${p.kind && AG_KIND[p.kind] ? `<span class="ag-kind ${p.kind}">${AG_KIND[p.kind]}</span>` : ''}<b>${esc(p.nick)}</b>${p.pinned ? '<span class="ag-pin">고정</span>' : `<span class="ag-when">${agoWhen(p.at)}</span>`}${p.pinned ? '' : p.mine ? `<button type="button" class="linkbtn ag-act" data-act="agoraDel" data-v="${p.id}">삭제</button>` : `<button type="button" class="linkbtn ag-act" data-act="agoraReport" data-v="${p.id}">신고</button>`}</div>
        <p class="ag-body">${agoraBody(p)}</p>
        <div class="ag-foot"><span class="ag-left"><button type="button" class="ag-like" data-act="agoraLike" data-v="${p.id}" aria-pressed="${p.liked ? 'true' : 'false'}" aria-label="좋아요 ${p.likes || 0}개"><svg width="16" height="16" viewBox="0 0 24 24" fill="${p.liked ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 20s-7-4.4-7-9.6A4 4 0 0 1 12 8a4 4 0 0 1 7 2.4C19 15.6 12 20 12 20z"/></svg><span class="num">${p.likes || 0}</span></button><button type="button" class="ag-like ag-cbtn" data-act="agoraOpen" data-v="${p.id}" aria-expanded="${String(AG.open) === String(p.id)}" aria-label="댓글 ${p.comments || 0}개"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M5 5h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-8l-4 3v-3H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z"/></svg><span class="num">${p.comments || 0}</span></button>${p.tag_code && !agoraPostTags(p).some((t) => String(p.body).includes('#' + t.name)) ? `<button type="button" class="ag-tag" data-act="agoraTag" data-v="${esc(p.tag_code)}">${esc(p.tag_name || p.tag_code)}</button>` : ''}</span></div>
        ${String(AG.open) === String(p.id) ? agoraComments(p) : ''}
      </article>`).join('');
  }
  function agoraComments(p) {
    const list = AG.cm[p.id];
    const rows = !list ? '<p class="ag-cnote">' + (list === false ? '댓글을 불러오지 못했어요.' : '댓글을 불러오는 중이에요.') + '</p>'
      : !list.length ? '<p class="ag-cnote">아직 댓글이 없어요.</p>'
      : list.map((c) => `<div class="ag-c"><div class="ag-ctop"><b>${esc(c.nick)}</b><span class="ag-when">${agoWhen(c.at)}</span>${c.mine ? `<button type="button" class="linkbtn" data-act="agoraCDel" data-v="${c.id}">삭제</button>` : ''}</div><p>${esc(c.body)}</p></div>`).join('');
    const can = S.kakao && S.agoraSession;
    return `<div class="ag-cs">${rows}${can
      ? `<form class="ag-cform" data-post="${p.id}"><input type="text" class="ag-cin" maxlength="300" placeholder="댓글 남기기" aria-label="댓글 내용" value="${esc(view.agC || '')}"><button type="submit" class="btn">등록</button></form>`
      : `<button type="button" class="linkbtn ag-clogin" data-act="agoraNeed">로그인하고 댓글 남기기</button>`}</div>`;
  }
  async function agoraOpen(id) {
    if (String(AG.open) === String(id)) { AG.open = null; agoraDraw(); return; }
    AG.open = id; view.agC = ''; agoraDraw();
    try {
      const r = await fetch(AG_URL + '?post=' + encodeURIComponent(id) + (S.agoraSession ? '&s=' + encodeURIComponent(S.agoraSession) : ''), { cache: 'no-store' });
      const j = await r.json();
      AG.cm[id] = j && j.ok ? j.comments || [] : false;
    } catch { AG.cm[id] = false; }
    if (String(AG.open) === String(id)) agoraDraw();
  }
  async function agoraComment(form) {
    const id = form.getAttribute('data-post'), inp = form.querySelector('.ag-cin');
    const body = (inp ? inp.value : '').trim();
    if (!body) { toast('내용을 적어 주세요'); return; }
    if (AG.busy) return; AG.busy = true;
    const j = await agoraCall({ action: 'comment', id: Number(id), body }).catch(() => ({ ok: false }));
    AG.busy = false;
    if (!j.ok) { if (j.error === 'login') { render(); return; } if (j.error === 'nick') { S.nick = ''; view.nickSkip = false; view.nickAsk = true; save(); render(); return; } toast(j.error === 'slow' ? '조금 있다가 다시 남겨 주세요' : j.error === 'gone' ? '지워졌거나 가려진 글이에요' : '댓글을 남기지 못했어요. 잠시 뒤 다시 해 주세요'); return; }
    view.agC = '';
    if (Array.isArray(AG.cm[id])) AG.cm[id].push(j.comment); else AG.cm[id] = [j.comment];
    const p = (AG.posts || []).find((x) => String(x.id) === String(id)); if (p) p.comments = j.comments;
    track('agora_comment'); agoraDraw();
  }
  function agoraDraw() {
    const box = document.getElementById('aglist');
    if (box) box.innerHTML = agoraList(); else render();
  }
  function agoraTags() {
    const seen = new Set(), out = [];
    const add = (code) => { const st = stock(code); if (st && !seen.has(code)) { seen.add(code); out.push(st); } };
    Object.keys(S.holdings || {}).forEach(add); (S.recent || []).forEach(add); STOCKS.forEach((x) => add(x.code));
    return out.slice(0, 80);
  }
  function agoraPostTags(p) { return Array.isArray(p.tags) && p.tags.length ? p.tags : (p.tag_code ? [{ code: p.tag_code, name: p.tag_name }] : []); }
  function agoraBody(p) {
    let b = esc(p.body);
    // Longest names first, so "#삼성전자우" is not cut at "#삼성전자".
    agoraPostTags(p).filter((t) => t && t.name).sort((x, y) => y.name.length - x.name.length).forEach((t, n) => { b = b.split('#' + esc(t.name)).join('\u0001' + n + '\u0002'); });
    agoraPostTags(p).filter((t) => t && t.name).sort((x, y) => y.name.length - x.name.length).forEach((t, n) => { b = b.split('\u0001' + n + '\u0002').join(`<button type="button" class="ag-hash" data-act="agoraTag" data-v="${esc(t.code)}">#${esc(t.name)}</button>`); });
    return b;
  }
  function agoraCompose() {
    const k = view.agPostKind || 'analysis';
    return `<div class="scroll agora ag-compose">
      <form id="agform">
        <div class="ag-ctopbar"><button type="button" class="linkbtn" data-act="agoraCancel">취소</button><b>글쓰기</b><button type="submit" class="btn ag-send">올리기</button></div>
        <div class="ag-kinds" role="radiogroup" aria-label="글 종류">${['buy', 'sell', 'analysis'].map((x) => `<button type="button" class="${x}" role="radio" data-act="agoraKind" data-v="${x}" aria-checked="${k === x}">${AG_KIND[x]}</button>`).join('')}</div>
        <textarea id="agtext" maxlength="500" rows="7" placeholder="오늘 고른 종목, 어떻게 보세요?&#10;#을 치면 종목을 찾아 태그할 수 있어요." aria-label="글 내용">${esc(view.agText || '')}</textarea>
        <div class="ag-crow"><button type="button" class="ag-hashbtn" data-act="agoraHash"># 종목 태그</button><span class="ag-count" id="agcount">${(view.agText || '').length} / 500</span></div>
        <div class="ag-sug" id="agsug" aria-label="종목 찾기 결과"></div>
        <p class="ag-cnote2">${k === 'analysis' ? '분석 글은 종목 태그 없이도 올릴 수 있어요.' : AG_KIND[k] + ' 글은 #으로 종목을 하나 이상 태그해 주세요.'} 태그는 3개까지 달 수 있어요.</p>
      </form>
    </div>`;
  }
  // The "#word" being typed just before the caret, or null.
  function agoraHashAt(t) {
    if (!t) return null;
    const pos = t.selectionStart == null ? t.value.length : t.selectionStart;
    const m = /#([^\s#]{0,20})$/.exec(t.value.slice(0, pos));
    return m ? { q: m[1], start: pos - m[0].length, end: pos } : null;
  }
  function agoraSuggest() {
    const box = document.getElementById('agsug'), t = document.getElementById('agtext');
    const c = document.getElementById('agcount'); if (c && t) c.textContent = t.value.length + ' / 500';
    if (!box) return;
    const h = agoraHashAt(t);
    if (!h) { box.innerHTML = ''; return; }
    const q = normQ(h.q);
    let list;
    if (!q) list = agoraTags().slice(0, 6);
    else {
      const onlyCho = [...q].every((ch) => CHO.includes(ch));
      list = searchIndex().filter((x) => (onlyCho ? x.cho.includes(q) : x.key.includes(q)) || x.code.startsWith(q))
        .sort((a, b) => (b.key.startsWith(q) - a.key.startsWith(q)) || (b.cap - a.cap)).slice(0, 6);
    }
    box.innerHTML = list.length
      ? list.map((x) => `<button type="button" data-act="agoraPick" data-v="${esc(x.code)}">${logoHTML(stock(x.code) || x)}<b>#${esc(x.name)}</b></button>`).join('')
      : `<p class="ag-cnote2">'${esc(h.q)}'에 맞는 종목이 없어요.</p>`;
  }
  // Tagged stocks whose #name is still in the text, in the order they appear.
  function agoraUsed(body) {
    return (view.agTags || []).filter((x) => body.includes('#' + x.name)).sort((a, b) => body.indexOf('#' + a.name) - body.indexOf('#' + b.name)).map((x) => ({ code: x.code, name: x.name }));
  }
  function agoraPick(code) {
    const t = document.getElementById('agtext'), st = stock(code);
    if (!t || !st) return;
    const h = agoraHashAt(t) || { start: t.value.length, end: t.value.length };
    const used = agoraUsed(t.value);
    if (used.length >= 3 && !used.some((x) => x.code === st.code)) { toast('종목 태그는 3개까지 달 수 있어요'); return; }
    const ins = '#' + st.name + ' ';
    t.value = (t.value.slice(0, h.start) + ins + t.value.slice(h.end)).slice(0, 500);
    view.agText = t.value;
    view.agTags = (view.agTags || []).filter((x) => x.code !== st.code).concat([{ code: st.code, name: st.name }]);
    const pos = Math.min(h.start + ins.length, t.value.length);
    t.focus(); t.setSelectionRange(pos, pos); agoraSuggest();
  }
  function agoraTab() {
    agoraLoad(false);
    const can = S.kakao && S.agoraSession;
    if (view.agWrite && can) return agoraCompose();
    const write = S.kakao && !can
      ? `<section class="panel ag-write off"><p>글을 쓰려면 카카오 로그인을 한 번 더 해 주세요. 아고라가 열리기 전에 로그인한 계정이라 그래요.</p>${KAKAO_BTN}</section>`
      : `<button type="button" class="ag-new" data-act="agoraWrite"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20h4L19 9l-4-4L4 16v4z"/><path d="M13.5 6.5l4 4"/></svg>${view.agText ? '쓰던 글 이어 쓰기' : '글쓰기'}</button>`;
    return `<div class="scroll agora">
      <div class="ag-h"><h2 class="help-h">아고라</h2><button type="button" class="ag-reload" data-act="agoraReload" aria-label="새로 고침"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 6.3"/><path d="M20 4v7h-7"/></svg></button></div>
      <p class="agora-lead">가상 투자 의견을 나누는 곳이에요. 글은 각자의 생각이고, 투자 권유가 아니에요.</p>
      ${write}
      <div class="ag-filter" role="group" aria-label="글 종류로 보기">${[['', '전체'], ['buy', '매수'], ['sell', '매도'], ['analysis', '분석']].map(([k, n]) => `<button type="button" data-act="agoraFilter" data-v="${k}" aria-pressed="${(view.agKind || '') === k}">${n}</button>`).join('')}</div>
      <div class="ag-sort" role="group" aria-label="정렬"><button type="button" data-act="agoraSort" data-v="top" aria-pressed="${(view.agSort || 'top') === 'top'}">좋아요순</button><button type="button" data-act="agoraSort" data-v="new" aria-pressed="${view.agSort === 'new'}">최신</button></div>
      <div class="ag-list" id="aglist">${agoraList()}</div>
    </div>`;
  }
  async function agoraSend() {
    const t = document.getElementById('agtext');
    const body = (t ? t.value : '').trim();
    if (!body) { toast('내용을 적어 주세요'); return; }
    // The post's tag is the first tagged stock whose #name is still in the text.
    const tags = agoraUsed(body);
    if (tags.length > 3) { toast('종목 태그는 3개까지 달 수 있어요'); return; }
    const st = tags[0] || null;
    const kind = view.agPostKind || 'analysis';
    if (kind !== 'analysis' && !st) { toast(AG_KIND[kind] + ' 글은 #으로 종목을 태그해 주세요'); if (t) t.focus(); return; }
    if (AG.busy) return; AG.busy = true;
    const j = await agoraCall({ action: 'post', body, kind: view.agPostKind || 'analysis', tags, tag_code: st ? st.code : '', tag_name: st ? st.name : '' }).catch(() => ({ ok: false, error: 'network' }));
    AG.busy = false;
    if (j.ok) { view.agText = ''; view.agTags = []; view.agWrite = false; track('agora_post', { tag: st ? st.code : '' }); await agoraLoad(true); render(); toast('글을 올렸어요'); return; }
    if (j.error === 'login') { render(); return; }
    if (j.error === 'nick') { S.nick = ''; view.nickSkip = false; view.nickAsk = true; save(); render(); return; }
    toast(j.error === 'slow' ? '조금 있다가 다시 올려 주세요' : '글을 올리지 못했어요. 잠시 뒤 다시 해 주세요');
  }
  function helpTab() {
    return `<div class="scroll help">
      <h2 class="help-h">고객센터</h2>
      <div class="sec-title"><b>자주 묻는 질문</b></div>
      <section class="panel help-faq" aria-label="자주 묻는 질문">${FAQ.map(([q, a]) => `<details><summary><i class="qa q" aria-hidden="true">Q</i><span>${q}</span><svg class="chev" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M6 9l6 6 6-6"/></svg></summary><div class="ans"><i class="qa a" aria-hidden="true">A</i><p>${a}</p></div></details>`).join('')}</section>
      <div class="sec-title"><b>문의하기</b></div>
      <section class="panel help-ask" aria-label="문의하기">
        <p>궁금한 점이나 불편한 점을 메일로 보내 주세요.</p>
        <a class="btn" href="mailto:${HELP_MAIL}?subject=${encodeURIComponent('Jupick 문의')}">메일로 문의하기</a>
        <span class="help-mail">${HELP_MAIL}</span>
      </section>
      <a class="help-link" href="privacy.html" target="_blank" rel="noopener">개인정보처리방침</a>
      <p class="small">가상머니로 하는 모의투자예요. 실제 돈은 오가지 않고, 시세는 지연될 수 있어요. 투자 권유가 아니에요.</p>
    </div>`;
  }

  function cardsTab() {
    const cur = current();
    let head;
    if (cur && cur.hold) {
      const at = S.holdTotal - S.holdQueue.length + 1;
      head = `<div class="deck-head hold"><div class="hh"><em>내 보유종목</em><b class="num">${at}<i>/${S.holdTotal}</i></b><span>팔지, 들고 갈지 정해요</span></div><button type="button" class="chip-btn" data-act="skipHolds">건너뛰기</button></div>
        <div class="hprog" aria-hidden="true">${Array.from({ length: Math.min(S.holdTotal, 12) }, (_, i) => `<i class="${i < Math.round(at * Math.min(S.holdTotal, 12) / S.holdTotal) ? 'on' : ''}"></i>`).join('')}</div>`;
    } else {
      head = `<div class="deck-head"><span>오늘의 카드 <b class="num dh-n">${Math.min(S.pos + 1, S.deck.length)}<i>/${S.deck.length}</i></b></span><span class="sub">${marketDay() ? '매수를 꾹 누르면 더 많이 사요' : '오늘은 휴장 · ' + nextTradingDay().label + '부터 매매'}</span></div>`;
    }
    let stage;
    if (cur) {
      stage = `<div class="under"></div>${cardHTML(cur)}`;
    } else {
      const D = S.day && S.day.date === today() ? S.day : { buy: 0, pass: 0, bought: [] };
      const names = [...new Set(D.bought)].map((c) => stock(c)).filter(Boolean);
      stage = `<div class="done">
        <div class="done-k">오늘의 기록</div>
        <b>${D.buy ? `오늘 ${D.buy}종목 샀어요` : '오늘은 다 패스했어요'}</b>
        <div class="done-stats num"><span>매수 <b>${D.buy}</b></span><span>패스 <b>${D.pass}</b></span><span>남은 돈 <b>${man(S.cash)}</b></span></div>
        ${names.length ? `<div class="done-chips">${names.slice(0, 8).map((x) => `<span>${esc(x.name)}</span>`).join('')}</div>` : ''}
        <p class="lead">${D.buy ? nextOpen() + ' 장이 열리면 <b>첫 성적표</b>가 나와요. 내 감이 코스피를 이길까요?' : '내일 새 카드 10장과 가상머니가 와요.'}<br>내일 가상머니 ${man(daily())}이 또 들어와요.</p>
        <div class="btns"><button type="button" class="btn" data-act="more">카드 ${CFG.cardsPerRound}장 더 보기</button><button type="button" class="btn ghost" data-act="tab" data-v="port">내 포트폴리오 보기</button></div></div>`;
    }
    const actions = cur
      ? `<div class="actions${!cur.hold && S.holdings[cur.s.code] ? ' three' : ''}">
          <button type="button" class="act pass${cur.hold ? ' keep' : ''}" data-act="left" aria-label="${cur.hold ? '계속 보유하기' : '이 종목 넘기기'}"><svg class="ox" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg><span>${cur.hold ? '보류' : '패스'}</span></button>
          ${!cur.hold && S.holdings[cur.s.code] ? '<button type="button" class="act have" data-act="sellCur" aria-label="가진 만큼 전부 팔기"><span>매도</span></button>' : ''}
          <button type="button" class="act go${cur.hold ? ' sell' : ''}" data-act="right" aria-label="${cur.hold ? '이 종목 팔기' : '이 종목 사기'}"${!cur.hold && S.cash < CFG.buyAmount ? ' data-short="1"' : ''}>${!marketDay() || (!cur.hold && S.cash < CFG.buyAmount) ? '' : '<svg class="ox" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" aria-hidden="true"><circle cx="12" cy="12" r="8"/></svg>'}<span>${!marketDay() ? '휴장 · ' + nextTradingDay().label + '에 열려요' : cur.hold ? '매도' : S.cash < CFG.buyAmount ? '오늘 돈 다 썼어요' : '매수'}</span></button>
        </div>`
      : '<div style="height:12px"></div>';
    return `<div class="deck-wrap${SKIN ? ' sk-' + SKIN : ''}">${PREVIEW ? skinBar() : ''}${head}<div class="stage">${stage}</div>${actions}</div>`;
  }

  // ---------- search ----------
  const CHO = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
  const choOf = (t) => [...t].map((ch) => { const c = ch.charCodeAt(0) - 0xAC00; return c >= 0 && c < 11172 ? CHO[Math.floor(c / 588)] : ch; }).join('');
  const normQ = (t) => String(t || '').toLowerCase().replace(/\s+/g, '');
  let SINDEX = null;
  function searchIndex() {
    if (SINDEX) return SINDEX;
    const list = UNI.map((u) => ({ code: u.code, name: u.name, cap: u.cap, tv: u.tv || 0, market: u.market ? '코스닥' : '코스피' }));
    for (const s of STOCKS) if (!UNIMAP[s.code] && pr(s.code)) list.push({ code: s.code, name: s.name, cap: 0, tv: 0, market: s.style === 'etf' ? 'ETF' : '코스피' });
    for (const x of list) { x.key = normQ(x.name); x.cho = choOf(x.key); }
    return (SINDEX = list);
  }
  const chgOf = (code) => { const p = pr(code); return p && p.prevClose ? (p.last / p.prevClose - 1) * 100 : 0; };
  // A small three-month line beside each search row; drawn once the stock's history is in memory.
  function sparkSVG(code) {
    const p = pr(code);
    const cl = p && p.closes ? p.closes.slice(-60) : [];
    if (cl.length < 5) return '';
    const mn = Math.min(...cl), mx = Math.max(...cl), sp = mx - mn || 1;
    const pts = cl.map((v, i) => (i / (cl.length - 1) * 56).toFixed(1) + ',' + (2 + (1 - (v - mn) / sp) * 20).toFixed(1)).join(' ');
    const d = cl[cl.length - 1] - cl[0];
    return `<svg viewBox="0 0 56 24" width="56" height="24" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${d > 0 ? '#CC0000' : d < 0 ? '#1F5FD1' : '#9AA0AA'}" stroke-width="1.4" stroke-linejoin="round" stroke-linecap="round"/></svg>`;
  }
  function fillSparks() {
    document.querySelectorAll('.spark:empty').forEach((el) => {
      const code = el.dataset.c;
      if (inPool(code)) return;
      if (HIST[code]) { if (HIST[code].loading) { clearTimeout(view.sparkT); view.sparkT = setTimeout(fillSparks, 500); } else if (!HIST[code].none) el.innerHTML = sparkSVG(code); return; }
      loadHist(code).then(() => { if (el.isConnected) el.innerHTML = sparkSVG(code); });
    });
  }
  // Browse tabs. "issue" = traded unusually heavily for its size today (trading value / market cap), from the day's own data.
  const SORTS = [['recent', '최근 본'], ['issue', '지금 이슈'], ['tv', '거래 많은'], ['up', '많이 오른'], ['down', '많이 내린'], ['cap', '시가총액']];
  const SORT_NOTE = { issue: '오늘 회사 크기에 비해 거래가 유난히 몰린 종목이에요', tv: '오늘 거래대금이 큰 순서예요', recent: '' };
  function searchResults() {
    const all = searchIndex();
    const q = normQ(view.q);
    let list, head = '', onlyCho = false;
    if (q) {
      onlyCho = [...q].every((ch) => CHO.includes(ch));
      list = all.filter((x) => (onlyCho ? x.cho.includes(q) : x.key.includes(q)) || x.code.startsWith(q))
        .sort((a, b) => (b.key.startsWith(q) - a.key.startsWith(q)) || (b.cap - a.cap)).slice(0, 40);
      if (!list.length) return `<div class="empty">'${esc(view.q.trim())}'에 맞는 종목이 없어요. 코스피·코스닥 ${all.length.toLocaleString('ko-KR')}종목 중에서 찾고 있어요.</div>`;
    } else {
      const recent = (S.recent || []).map((c) => all.find((x) => x.code === c)).filter(Boolean);
      const hasTv = all.some((x) => x.tv > 0);
      const tabs = SORTS.filter(([id]) => (id !== 'recent' || recent.length) && ((id !== 'issue' && id !== 'tv') || hasTv));
      let sort = view.sort || (recent.length ? 'recent' : hasTv ? 'issue' : 'cap');
      if (!tabs.some(([id]) => id === sort)) sort = tabs[0][0];
      list = all.slice();
      if (sort === 'recent') list = recent;
      else if (sort === 'cap') list.sort((a, b) => b.cap - a.cap);
      else if (sort === 'tv') list.sort((a, b) => b.tv - a.tv);
      else if (sort === 'issue') list = list.filter((x) => x.cap >= 1000 && x.tv > 0).sort((a, b) => b.tv / b.cap - a.tv / a.cap);
      else { list = list.filter((x) => x.cap >= 300 || !x.cap); list.sort((a, b) => (sort === 'up' ? chgOf(b.code) - chgOf(a.code) : chgOf(a.code) - chgOf(b.code))); }
      list = list.slice(0, 30);
      head = `<div class="schips" role="group" aria-label="목록 고르기">${tabs.map(([id, label]) => `<button type="button" class="pchip" data-act="sort" data-v="${id}" aria-pressed="${id === sort}">${label}</button>`).join('')}</div>${SORT_NOTE[sort] ? `<p class="snote">${SORT_NOTE[sort]}</p>` : ''}`;
    }
    setTimeout(fillSparks, 0);
    const raw = String(view.q || '').trim();
    const mark = (name) => {
      if (!q || onlyCho) return esc(name);
      const i = name.toLowerCase().indexOf(raw.toLowerCase());
      return i < 0 ? esc(name) : esc(name.slice(0, i)) + '<mark>' + esc(name.slice(i, i + raw.length)) + '</mark>' + esc(name.slice(i + raw.length));
    };
    return head + '<div class="slist">' + list.map((x) => {
      const p = priceOf(x.code), c = chgOf(x.code);
      const s = stock(x.code) || { code: x.code, name: x.name, sector: x.market };
      const sub = s.ext ? (s.sector && s.sector !== s.market ? s.sector : x.market) : (s.sector || x.market);
      return `<button type="button" class="srow" data-act="detailCode" data-v="${esc(x.code)}">${logoHTML(s)}<div class="hmain"><div class="n"><span class="nm">${mark(x.name)}</span></div><div class="m">${S.holdings[x.code] ? '<em class="own">보유</em>' : ''}${esc(sub)}</div></div><span class="spark" data-c="${esc(x.code)}">${sparkSVG(x.code, c)}</span><div class="rt num"><div class="n">${p ? priceTxt(p) : '-'}</div><div class="m ${c > 0.005 ? 'up' : c < -0.005 ? 'down' : ''}">${c > 0.005 ? '▲ ' : c < -0.005 ? '▼ ' : ''}${pct(c).replace(/^[+-]/, '')}</div></div></button>`;
    }).join('') + '</div>';
  }
  function searchTab() {
    return `<div class="scroll search">
      <label class="sbox"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg><input id="q" type="search" enterkeyhint="search" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="종목 이름이나 코드로 찾기" aria-label="종목 검색" value="${esc(view.q || '')}"></label>
      <div id="sres" class="sres">${UNI.length || STOCKS.length ? searchResults() : '<div class="empty">종목을 불러오는 중이에요…</div>'}</div>
      <p class="small">한 번에 ${man(CFG.buyAmount)}씩 사고, 매수를 꾹 누르면 3만, 5만, 10만원… 가진 현금까지 크게 사요. 팔 때는 가진 만큼 전부 팔아요. 가상머니로 하는 모의투자예요.</p>
    </div>`;
  }

  function portTab() {
    const P = portfolio();
    const gap = P.my - P.kospi;
    const fresh = S.investedEver && !S.realized && Object.values(S.holdings).every((h) => h.since && Date.now() - h.since < 864e5) && Math.abs(P.my) < 0.05;
    const vs = !S.investedEver ? '종목을 사면 같은 날 같은 돈으로 코스피를 샀을 때와 비교해 드려요'
      : fresh ? '아직 시작 전이에요. ' + nextOpen() + ' 장이 열리면 첫 성적이 나와요'
      : Math.abs(gap) < 0.05 ? '코스피와 비슷하게 가고 있어요'
      : gap > 0 ? '코스피보다 ' + gap.toFixed(1) + '%p 앞서고 있어요' : '코스피보다 ' + (-gap).toFixed(1) + '%p 뒤처지고 있어요';
    const PIEC = ['#CC0000', '#1F5FD1', '#F5A300', '#0B8A5A', '#7048E8'];
    const multi = P.rows.length >= 2 && P.value > 0;
    const rows = P.rows.length
      ? P.rows.map((r, i) => `<button type="button" class="hrow" data-act="detailCode" data-v="${esc(r.code)}">${multi ? `<i class="hkey" style="background:${PIEC[i] || '#C5CAD3'}" aria-hidden="true"></i>` : ''}${logoHTML(stock(r.code) || { code: r.code, name: r.name, sector: '' })}<div class="hmain"><div class="n">${esc(r.name)}</div><div class="m num">${multi ? '비중 ' + ((r.value / P.value) * 100).toFixed(0) + '% · ' + man(r.invested) + ' 매수' : '산 금액 ' + won(r.invested)}</div></div><div class="rt num"><div class="n">${won(r.value)}</div><div class="m" style="color:${colorOf(r.ret)};font-weight:700">${pct(r.ret)}</div>${r.kret === null || fresh ? '' : `<div class="vk ${r.ret - r.kret > 0.05 ? 'w' : r.ret - r.kret < -0.05 ? 'l' : ''}">코스피 대비 ${(r.ret - r.kret >= 0 ? '+' : '') + (r.ret - r.kret).toFixed(1)}%p</div>`}</div></button>`).join('')
      : '<div class="empty">아직 산 종목이 없어요. 카드를 오른쪽으로 넘기거나 검색에서 골라 사보세요.</div>';
    const survey = '';
    let donut = '';
    if (P.rows.length >= 2 && P.value > 0) {
      const R = 42, C = 2 * Math.PI * R;
      const top5 = P.rows.slice(0, 5), rest = P.rows.slice(5);
      const PIE = ['#CC0000', '#1F5FD1', '#F5A300', '#0B8A5A', '#7048E8'];
      const parts = top5.map((r, i) => ({ name: r.name, v: r.value, c: PIE[i] }));
      if (rest.length) parts.push({ name: `그 외 ${rest.length}종목`, v: rest.reduce((a, r) => a + r.value, 0), c: '#C5CAD3' });
      let off = 0;
      const arcs = parts.map((q) => { const len = (q.v / P.value) * C; const a = `<circle cx="50" cy="50" r="${R}" fill="none" stroke="${esc(q.c)}" stroke-width="13" stroke-dasharray="${Math.max(0, len - 1.2).toFixed(2)} ${(C - Math.max(0, len - 1.2)).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}"/>`; off += len; return a; }).join('');
      donut = `<div class="mix" aria-label="보유 비중">
        <div class="mix-pie"><svg viewBox="0 0 100 100" aria-hidden="true"><g transform="rotate(-90 50 50)">${arcs}</g></svg><div class="mix-c num"><span>주식</span><b>${man(P.value)}</b></div></div>
        <div class="mix-l num">${parts.map((q) => `<div><i style="background:${esc(q.c)}"></i><span>${esc(q.name)}</span><b>${((q.v / P.value) * 100).toFixed(0)}%</b></div>`).join('')}</div>
      </div>`;
    }
    return `<div class="scroll port">
      ${survey}
      <section class="panel" aria-label="내 수익률">
        <div class="rethead">
          <div class="rh-l"><div class="label">내 수익률</div><div class="ret num" style="color:${colorOf(P.my)}">${pct(P.my)}</div></div>
          <dl class="rh-r num">
            <div><dt>손익</dt><dd style="color:${colorOf(P.pnl)}">${(P.pnl >= 0 ? '+' : '') + won(P.pnl)}</dd></div>
            <div><dt>산 금액</dt><dd>${won(S.investedEver)}</dd></div>
            ${asOf() ? `<p class="asof">${asOf()}</p>` : ''}
          </dl>
        </div>
        <div class="sep"></div>
        ${S.investedEver ? raceHTML() : `<div class="vs num"><span>나</span><b>${pct(P.my)}</b></div><div class="vs num"><span>코스피 (같은 날 샀다면)</span><b>${pct(P.kospi)}</b></div>`}
        ${!S.investedEver || fresh ? `<div class="vsline">${vs}</div>` : ''}
      </section>
      <div class="sec-title"><b>보유 종목</b><span class="num">남은 가상머니 ${won(S.cash)}</span></div>
      ${P.rows.length ? `<section class="panel hold" aria-label="보유 종목">${donut}<div class="hlist">${rows}</div><div class="mix-f num">가상머니 ${won(S.cash)} 포함 총자산 <b>${won(P.total)}</b></div></section>` : rows}
      <p class="small">가상머니로 하는 모의투자예요. 실제 돈은 오가지 않고, 시세는 지연될 수 있어요. 투자 권유가 아니에요.</p>
    </div>`;
  }

  // ---------- profile ----------
  function profileTab() {
    const inc = INCOMES.find((x) => x.id === S.income);
    const days = S.signupDate ? Math.max(1, Math.round((Date.parse(today()) - Date.parse(S.signupDate)) / 86400000) + 1) : 1;
    const buys = S.trades.filter((t) => t.t === 'buy').length, sells = S.trades.filter((t) => t.t !== 'buy').length;
    const P = portfolio();
    const styleBox = S.trial
      ? `<p class="pf-p">아직 스타일을 고르지 않았어요. 고르면 그 스타일 종목이 더 많이 나와요.</p><button type="button" class="btn" data-act="askGo">내 스타일 고르기</button>`
      : `<div class="pf-styles">${STYLES.map((x) => `<button type="button" class="pf-style" data-act="pstyle" data-v="${x.id}" aria-pressed="${S.styles.includes(x.id)}"><b>${x.name}</b><span>${x.desc}</span></button>`).join('')}</div><p class="small">여러 개 골라도 돼요. 다음 카드 묶음부터 반영돼요.</p>`;
    const moneyBox = S.trial ? '' : `<section class="panel pf" aria-label="하루 가상머니">
        <div class="pf-row"><div><div class="label">하루 가상머니</div><b class="pf-big num">${man(daily())}</b></div><button type="button" class="chip-btn" data-act="pincome">${view.pincome ? '닫기' : '바꾸기'}</button></div>
        <p class="pf-p">${inc ? esc(inc.label.replace(' · ', ', ')) + ' 기준이에요. ' : ''}접속한 날마다 들어오고, 안 쓴 돈은 계속 쌓여요.</p>
        ${view.pincome ? `<div class="pf-inc" role="radiogroup" aria-label="한 달 소득">${INCOMES.map((x) => `<button type="button" role="radio" data-act="pincomeSet" data-v="${x.id}" aria-checked="${S.income === x.id}"><span>${esc(x.label.replace(' · ', ', '))}</span><b class="num">하루 ${man(x.daily)}</b></button>`).join('')}</div><p class="small">소득 정보는 지급액 계산에만 써요. 바꾸면 내일 들어오는 돈부터 달라져요.</p>` : ''}
      </section>`;
    return `<div class="scroll profile">
      <section class="panel pf pf-top" aria-label="내 프로필">
        <div class="pf-id">${logo(44)}<div><b>${S.kakao && S.nick ? esc(S.nick) + '님 · ' + days + '일째' : 'Jupick ' + days + '일째'}</b><span class="num">${S.investedEver ? '수익률 ' + pct(P.my) : '아직 산 종목이 없어요'}</span></div></div>
        ${kakaoOn() && !S.kakao ? KAKAO_BTN : ''}
        <div class="pf-asset"><div class="label">내 자산</div><b class="pf-big num">${won(P.total)}</b>
          <div class="pf-bar" aria-hidden="true"><i style="width:${P.total ? Math.round((S.cash / P.total) * 100) : 100}%"></i></div>
          <dl class="pf-split num"><div><dt><i class="d c"></i>현금</dt><dd>${won(S.cash)}</dd></div><div><dt><i class="d s"></i>주식</dt><dd>${won(P.total - S.cash)}</dd></div></dl>
        </div>
        <dl class="pf-stats num">
          <div><dt>연속 접속</dt><dd>${streak()}일</dd></div>
          <div><dt>넘긴 카드</dt><dd>${S.swipes}장</dd></div>
          <div><dt>매수</dt><dd>${buys}번</dd></div>
          <div><dt>매도</dt><dd>${sells}번</dd></div>
        </dl>
      </section>
      <div class="sec-title"><b>내 투자 스타일</b></div>
      <section class="panel pf" aria-label="내 투자 스타일">${styleBox}</section>
      ${moneyBox}
      <button type="button" class="btn dark" data-act="share">친구에게 Jupick 보내기</button>
      <p class="small">가상머니로 하는 모의투자예요. 실제 돈은 오가지 않고, 시세는 지연될 수 있어요. 투자 권유가 아니에요.</p>
      ${kakaoOn() && S.kakao && S.agoraSession ? `<button type="button" class="linkbtn" data-act="nickEdit">${S.nick ? '닉네임 바꾸기' : '닉네임 정하기'}</button>` : ''}
      ${kakaoOn() && S.kakao ? '<button type="button" class="linkbtn" data-act="kakaoOut">카카오 로그아웃</button>' : ''}
      <button type="button" class="linkbtn" data-act="reset">처음부터 다시 하기</button>
      <a class="linkbtn" href="privacy.html" style="display:block;line-height:44px;text-align:center">개인정보처리방침</a>
    </div>`;
  }

  // ---------- fundamentals ----------
  function capShort(v) {
    if (!v) return null;
    const t = String(v).replace(/,/g, '');
    const jo = t.match(/([\d.]+)조/), eok = t.match(/([\d.]+)억/);
    const n = (jo ? +jo[1] * 10000 : 0) + (eok ? +eok[1] : 0);
    if (!n) return null;
    if (n >= 1e6) return Math.round(n / 10000).toLocaleString('ko-KR') + '조';
    if (n >= 10000) return (Math.round(n / 1000) / 10).toLocaleString('ko-KR') + '조';
    return Math.round(n).toLocaleString('ko-KR') + '억';
  }
  function kpisHTML(code) {
    const f = FUND[code];
    if (!f || !f.m) return '';
    const m = f.m;
    const tiles = [];
    if (m.etf) {
      tiles.push({ k: '따라가는 지수', v: m.baseIdx || '-', d: '', wide: true });
      tiles.push({ k: '1년 수수료', v: m.fee != null ? m.fee + '%' : '-', d: m.fee != null ? (m.fee <= 0.1 ? '아주 낮아요' : m.fee <= 0.3 ? '낮은 편' : '높은 편') : '' });
      tiles.push({ k: '배당(분배)', v: m.divYield ? m.divYield.toFixed(1) + '%' : '없음', d: '1년 기준' });
    } else {
      const cap = capShort(m.marketCap);
      const per = m.per;
      tiles.push({ k: '시가총액', v: cap || '-', d: '회사 전체의 값' });
      tiles.push({ k: 'PER', v: per != null ? per.toFixed(1) + '배' : '-', d: per == null ? '계산 안 돼요(적자 등)' : per < 10 ? '이익 대비 싼 편' : per < 25 ? '보통' : '이익 대비 비싼 편' });
      tiles.push({ k: '배당', v: m.divYield ? m.divYield.toFixed(1) + '%' : '없음', d: m.divYield ? '1년 기준' : '배당을 안 줘요' });
    }
    return `<div class="kpis">${tiles.map((t, i) => `<div class="kpi k${i}${t.wide ? ' wide' : ''}"><div class="k">${esc(t.k)}</div><div class="v num">${esc(t.v)}</div>${t.d ? `<div class="d">${esc(t.d)}</div>` : ''}</div>`).join('')}</div>`;
  }
  const newsDate = (d) => (d && d.length === 8 ? +d.slice(4, 6) + '/' + +d.slice(6, 8) : '');
  function newsHTML(code, all) {
    const f = FUND[code];
    const n = f && f.news && f.news.length ? (all ? f.news : f.news.slice(0, 1)) : [];
    if (!n.length) return '';
    if (!all) return `<div class="news one"><span class="news-k">요즘 이슈</span><span class="nt">${esc(n[0].t)}</span><span class="nm num">${esc(newsDate(n[0].d))}</span></div>`;
    return `<div class="news${all ? ' all' : ''}"><div class="news-k">요즘 이슈</div>${n.map((x) => (all && x.u
      ? `<a class="nrow" href="${esc(x.u)}" target="_blank" rel="noopener"><span class="nt">${esc(x.t)}</span><span class="nm num">${esc(newsDate(x.d))} · ${esc(x.o || '')}</span></a>`
      : `<div class="nrow"><span class="nt">${esc(x.t)}</span><span class="nm num">${esc(newsDate(x.d))} · ${esc(x.o || '')}</span></div>`)).join('')}</div>`;
  }
  function prosHTML(s) {
    if (!s.good) return `<div class="hl-title">Investment Highlight</div>${(s.hl || []).map((t) => `<div class="hl">${esc(t)}</div>`).join('')}`;
    return `<div class="pros">
      <div class="pc good"><div class="pt">좋은 점</div>${s.good.map((t) => `<div class="pl">${esc(t)}</div>`).join('')}</div>
      <div class="pc risk"><div class="pt">조심할 점</div>${s.risk.map((t) => `<div class="pl">${esc(t)}</div>`).join('')}</div>
    </div>`;
  }

  function statsHTML(code) {
    const p = pr(code);
    const fmtR = (v) => (v == null ? '-' : pct(v));
    const fromHigh = p.high52 ? ((p.last / p.high52 - 1) * 100) : null;
    const stats = [
      { k: '1개월 수익률', v: fmtR(p.ret1m), d: '한 달 전에 샀다면' },
      { k: '3개월 수익률', v: fmtR(p.ret3m), d: '세 달 전에 샀다면' },
      { k: '1년 수익률', v: fmtR(p.ret1y), d: '1년 전에 샀다면' },
      { k: '1년 최고가 대비', v: fromHigh == null ? '-' : pct(fromHigh), d: '최고점에서 얼마나 내려왔나' },
    ];
    return `<div class="stats">${stats.map((x) => `<div class="stat${/^\+\d/.test(x.v) ? ' up' : /^-\d/.test(x.v) ? ' down' : ''}"><div class="k">${esc(x.k)}</div><div class="v num" style="${/^[+-]\d/.test(x.v) ? 'color:' + (x.v.startsWith('-') ? DOWN : UP) : ''}">${esc(x.v)}</div><div class="d">${esc(x.d)}</div></div>`).join('')}</div>`;
  }

  function askSheet() {
    return `<div class="sheet-bg"><div class="sheet report" role="dialog" aria-label="내 스타일 맞추기">
      <div class="done-k">카드 3장 넘겨봤어요</div>
      <b style="font-size:22px;font-weight:800;letter-spacing:-0.02em">이제 나한테 맞춰볼까요?</b>
      <p class="lead">소득 구간과 끌리는 스타일을 고르면 매일 받는 가상머니와 나오는 카드가 달라져요. 20초면 돼요.</p>
      <button type="button" class="btn" data-act="askGo">내 스타일 고르기</button>
      <button type="button" class="btn ghost" data-act="askLater" style="background:transparent;color:var(--ink2);height:44px">조금 더 넘겨볼게요</button>
    </div></div>`;
  }

  function reportSheet() {
    const P = portfolio();
    const rows = P.rows.slice().sort((a, b) => b.ret - a.ret);
    const best = rows[0], worst = rows[rows.length - 1];
    const gap = P.my - P.kospi;
    const verdict = Math.abs(gap) < 0.05 ? '코스피와 막상막하예요' : gap > 0 ? `코스피를 ${gap.toFixed(1)}%p 이기고 있어요` : `코스피에 ${(-gap).toFixed(1)}%p 지고 있어요`;
    const st = streak();
    const line = (label, r) => `<div class="rp-row"><span>${label}</span><b>${esc(r.name)}</b><b class="num" style="color:${colorOf(r.ret)}">${pct(r.ret)}</b></div>`;
    return `<div class="sheet-bg"><div class="sheet report" role="dialog" aria-modal="true" aria-label="오늘의 성적표">
      <div class="rp-head"><span class="rp-date num">${(() => { const d = new Date(today() + 'T00:00:00Z'); return (d.getUTCMonth() + 1) + '월 ' + d.getUTCDate() + '일 ' + '일월화수목금토'[d.getUTCDay()] + '요일'; })()}</span><h2 class="rp-title">오늘의 성적표</h2>${st > 1 ? `<span class="rp-streak num">${st}일 연속 접속</span>` : ''}</div>
      <div class="rp-big num" style="color:${colorOf(P.my)}">${pct(P.my)}</div>
      <div class="rp-verdict ${gap > 0.05 ? 'win' : gap < -0.05 ? 'lose' : ''}">${verdict}</div>
      <div class="rp-vs num"><div><span>나</span><b style="color:${colorOf(P.my)}">${pct(P.my)}</b></div><div><span>코스피</span><b style="color:${colorOf(P.kospi)}">${pct(P.kospi)}</b></div><div><span>보유</span><b>${P.rows.length}종목</b></div></div>
      ${rows.length > 1 && best.ret - worst.ret >= 0.05 ? `<div class="rp-list">${line('제일 잘한 선택', best)}${line('제일 아쉬운 선택', worst)}</div>` : rows.length === 1 ? `<div class="rp-list">${line('내 종목', best)}</div>` : ''}
      <p class="lead" style="font-size:14px">오늘 가상머니 <b>${man(daily())}</b>이 들어왔어요. 포트폴리오를 보고, 픽 탭에서 팔지 들고 갈지 정해요.</p>
      <button type="button" class="btn" data-act="closeReport">내 포트폴리오 보기</button>
    </div></div>`;
  }

  function detailSheet(code) {
    const s = stock(code);
    const p = pr(code);
    if (!s || !p) return '';
    const h = S.holdings[code];
    const c = p.prevClose ? (p.last / p.prevClose - 1) * 100 : 0;
    const hasHist = p.closes && p.closes.length > 1;
    const waiting = s.ext && HIST[code] && HIST[code].loading;
    const val = h ? h.shares * p.last : 0;
    const mine = h ? `<div class="mybox num"><div><span>내가 산 금액</span><b>${won(h.invested)}</b></div><div><span>지금</span><b>${won(val)}</b></div><div><span>수익률</span><b style="color:${colorOf((val / h.invested - 1) * 100)}">${pct((val / h.invested - 1) * 100)}</b></div></div>` : '';
    const short = S.cash < CFG.buyAmount;
    const nNews = ((FUND[code] || {}).news || []).length;
    return `<div class="sheet-bg" data-act="closeDetail"><div class="sheet stock" role="dialog" aria-modal="true" aria-label="${esc(s.name)}">
      <div class="sheet-head"><div class="sh-id">${logoHTML(s)}<div><b>${esc(s.name)}</b><span class="num">${esc(code)} · ${esc(s.what)}</span></div></div><button type="button" class="close" data-act="closeDetail">닫기</button></div>
      <div class="sh-price num"><b>${priceTxt(p.last)}</b><span class="chg" style="color:${colorOf(c)}">${c > 0.05 ? '▲ ' : c < -0.05 ? '▼ ' : ''}${pct(c)}</span></div>
      ${s.about ? `<div class="about"><b>어떤 회사</b><p>${esc(s.about)}</p>${s.ext && UNIMAP[code] && UNIMAP[code].cap ? `<em class="num">${esc(s.market)} · 시가총액 ${capTxt(UNIMAP[code].cap)}</em>` : ''}</div>` : ''}
      ${hasHist ? chart(p) : waiting ? '<div class="empty">차트를 불러오는 중이에요…</div>' : ''}
      ${mine}
      <div class="btabs sh-tabs" role="tablist"><button type="button" role="tab" data-act="sheetTab" data-v="nums" aria-pressed="${view.sheetTab !== 'news'}">분석</button><button type="button" role="tab" data-act="sheetTab" data-v="news" aria-pressed="${view.sheetTab === 'news'}">뉴스${nNews ? `<i class="num">${nNews}</i>` : ''}</button></div>
      ${view.sheetTab === 'news' ? (newsHTML(code, true) || '<div class="empty">최근에 이 종목 이름이 들어간 기사를 찾지 못했어요.</div>') : `${kpisHTML(code)}
      ${hasHist ? statsHTML(code) + insightHTML(p) : ''}
      ${s.good ? prosHTML(s) : ''}`}
      <p class="small">${marketDay() ? (asOf() ? esc(asOf()) + ' · ' : '') + '한 번에 ' + man(CFG.buyAmount) + ', 꾹 누르면 더 크게 사요' : closedMsg()}</p>
      <div class="sh-acts">${h ? '<button type="button" class="act go sell" data-act="trade" data-v="sell">전부 매도</button>' : ''}<button type="button" class="act go" data-act="trade" data-v="buy"${short ? ' data-short="1"' : ''}>${h ? man(CFG.buyAmount) + ' 더 매수' : man(CFG.buyAmount) + ' 매수'}</button></div>
    </div></div>`;
  }

  // ---------- screens ----------
  function render() {
    document.body.classList.toggle('mkt-closed', !marketDay());
    if (!STOCKS.length || !PRICES) { $app.innerHTML = '<div class="loading">불러오는 중…</div>'; return; }
    let html = '';
    if (S.screen === 'welcome') {
      html = `<main class="screen">
        <div class="brand">${logo(36)}Jupick</div>
        <div class="grow" style="display:flex;flex-direction:column;justify-content:center;gap:18px">
          <div class="hero" aria-hidden="true"><div class="back"></div><div class="front"><div class="hband"><img src="assets/logos/003230.png" alt="" width="30" height="30"><b>삼양식품</b></div><p>불닭볶음면을 만드는 라면 회사</p><svg width="140" height="52" viewBox="0 0 140 52"><polyline points="0,44 18,40 34,43 52,30 70,33 88,20 106,24 122,12 140,6" fill="none" stroke="#CC0000" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/></svg><i class="hstamp">매수</i></div></div>
          <h1>주식, 넘기면서<br>골라보세요</h1>
          <p class="lead">매일 받는 가상머니로 사고팔아 보고, 내 감이 코스피보다 나은지 확인해요. 진짜 돈은 안 들어요.</p>
        </div>
        ${NEXT ? (kakaoOn() ? KAKAO_BTN + '<button type="button" class="linkbtn wl-skip" data-act="try">로그인 없이 둘러보기</button>' : '<p class="small" style="text-align:center">가입 없이 카드부터 넘겨봐요</p><button type="button" class="btn" data-act="try">바로 넘겨보기</button>') : '<button type="button" class="btn" data-act="go" data-v="income">시작하기</button>'}
      </main>`;
    } else if (S.screen === 'income') {
      html = `<main class="screen">
        <div class="steps" aria-hidden="true"><i class="on"></i><i></i></div>
        <div style="display:flex;flex-direction:column;gap:8px"><h2>한 달 소득이 어느 정도예요?</h2>
        <p class="lead">월소득을 20일로 나눈 만큼 매일 가상머니를 드려요. 실제 내 돈 감각으로 연습하기 위해서예요.</p></div>
        <div class="opts grow" role="radiogroup" aria-label="월 소득">
          ${INCOMES.map((x) => `<button type="button" class="opt" role="radio" aria-checked="${S.income === x.id}" data-act="income" data-v="${x.id}"><span>${x.label}</span><b class="num">하루 ${man(x.daily)}</b></button>`).join('')}
        </div>
        <p class="small">소득 정보는 지급액 계산에만 써요.</p>
        <button type="button" class="btn" data-act="go" data-v="style" aria-disabled="${!S.income}">다음</button>
      </main>`;
    } else if (S.screen === 'style') {
      const n = S.styles.length;
      html = `<main class="screen" style="gap:18px">
        <div class="steps" aria-hidden="true"><i class="on"></i><i class="on"></i></div>
        <div style="display:flex;flex-direction:column;gap:8px"><h2>어떤 스타일이 끌려요?</h2>
        <p class="lead">여러 개 골라도 돼요. 고른 스타일 위주로 카드를 보여드려요.</p></div>
        <div class="style-grid">${STYLES.map((x) => `<button type="button" class="style-opt" aria-pressed="${S.styles.includes(x.id)}" data-act="style" data-v="${x.id}"><b>${x.name}</b><span>${x.desc}</span></button>`).join('')}</div>
        <div class="grow"></div>
        <button type="button" class="btn" data-act="go" data-v="ready" aria-disabled="${!n}">${n ? n + '개 골랐어요 · 다음' : '하나 이상 골라주세요'}</button>
      </main>`;
    } else if (S.screen === 'ready') {
      html = `<main class="screen" style="gap:22px">
        <div style="display:flex;flex-direction:column;gap:8px"><p class="lead">오늘 받을 가상머니</p><div class="big-money num">${won(daily())}</div>
        <p class="lead">매일 들어오고, 안 쓴 돈은 사라지지 않고 계속 쌓여요.</p></div>
        <div class="grow" style="display:flex;flex-direction:column;gap:12px">
          <div class="how"><div class="ic red"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#CC0000" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></div><div><b>오른쪽으로 넘기면 매수</b><span>가상머니 ${man(CFG.buyAmount)}어치를 바로 사요</span></div></div>
          <div class="how"><div class="ic"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#3A3F4A" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><path d="M19 12H5M11 6l-6 6 6 6"/></svg></div><div><b>왼쪽으로 넘기면 패스</b><span>관심 없으면 넘겨요</span></div></div>
          <div class="how"><div class="ic"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#3A3F4A" stroke-width="2.4" stroke-linecap="round" aria-hidden="true"><rect x="5" y="4" width="10" height="15" rx="2"/><path d="M19 8v10a2 2 0 0 1-2 2H9"/></svg></div><div><b>카드를 탭하면 뒤집혀요</b><span>뒷면에서 최근 수익률, 1년 최고·최저가를 봐요</span></div></div>
        </div>
        <button type="button" class="btn" data-act="start">카드 넘기러 가기</button>
      </main>`;
    } else {
      html = `${topBar()}<div class="body">${S.tab === 'port' ? (gated() && !S.investedEver ? samplePort() : portTab()) : S.tab === 'search' ? searchTab() : S.tab === 'me' ? profileTab() : S.tab === 'help' ? helpTab() : S.tab === 'agora' ? agoraTab() : cardsTab()}</div>${tabs()}${view.detail ? detailSheet(view.detail) : ''}${view.loginAsk && !view.ask && !view.detail ? loginSheet() : nickNeeded() && !view.ask && !view.detail ? nickSheet() : ''}${view.report ? reportSheet() : ''}${view.ask ? askSheet() : ''}`;
    }
    $app.innerHTML = html;
    fitCard();
    bindCard();
    drawRace();
  }

  function toast(msg, o = {}) {
    clearTimeout(view.toastTimer);
    view.undo = o.undo || null;
    $toast.className = 'toast' + (o.kind ? ' ' + o.kind : '');
    const ic = (o.kind === 'buy' || o.kind === 'sell') ? '<i class="tic" aria-hidden="true"><svg viewBox="0 0 20 20"><path d="M5.5 10.5l3 3 6-7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg></i>' : '';
    $toast.innerHTML = ic + '<span>' + esc(msg) + '</span>' + (o.undo ? '<button type="button" class="undo" data-act="undo">되돌리기</button>' : '');
    $toast.hidden = false;
    view.toastTimer = setTimeout(() => { $toast.hidden = true; view.undo = null; }, o.quick ? 1500 : o.undo ? 3000 : 2600);
  }
  $toast.addEventListener('click', (e) => { if (e.target.closest('[data-act="undo"]')) undo(); });

  // Short screens: drop the least important parts until the card front fits.
  // Fits the card front to whatever height the phone gives it. Runs again whenever that height or
  // the font changes (address bar sliding away, rotation, web font arriving), so it starts from a
  // clean card each time: hide the least important parts until it fits, then give spare room to the chart.
  function fitCard() {
    const face = document.querySelector('.face.front');
    if (!face) return;
    face.querySelectorAll('[data-fit]').forEach((e) => { e.style.display = ''; e.style.height = ''; e.removeAttribute('data-fit'); });
    face.classList.remove('compact');
    const over = () => face.scrollHeight > face.clientHeight + 1;
    const hide = (sel) => () => face.querySelectorAll(sel).forEach((e) => { e.style.display = 'none'; e.setAttribute('data-fit', ''); });
    const plot = face.querySelector('.plot');
    const plotH = (h) => () => { if (plot && plot.offsetHeight > h) { plot.style.height = h + 'px'; plot.setAttribute('data-fit', ''); } };
    const steps = [
      hide('.crowd'), plotH(120), hide('.more'), hide('.kpi .d'), plotH(92), plotH(78), hide('.news'), hide('.cwhat'),
      hide('.pc .pl:nth-of-type(n+3)'), hide('.kpis'), plotH(60), hide('.hl:nth-of-type(n+2)'),
      () => face.classList.add('compact'), hide('.pchips'), hide('.pros'), hide('.xlab'), plotH(44), hide('.tags'), hide('.tk.risk'), hide('.range, .ranges'), hide('.now'),
    ];
    for (const step of steps) { if (!over()) break; step(); }
    if (plot && !over()) {
      const cs = getComputedStyle(face);
      const kids = [...face.children].filter((e) => e.offsetParent !== null && e.offsetHeight > 0);
      const used = kids.reduce((a, e) => a + e.offsetHeight, 0) + (parseFloat(cs.rowGap) || 0) * Math.max(0, kids.length - 1);
      const free = face.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom) - used;
      if (free > 8) {
        const before = plot.style.height;
        plot.style.height = Math.min(300, plot.offsetHeight + free - 2) + 'px'; plot.setAttribute('data-fit', '');
        if (over()) plot.style.height = before;
      }
    }
    const back = document.querySelector('.face.back');
    if (back) back.classList.toggle('tight', back.scrollHeight > back.clientHeight + 1);
  }
  let fitRaf = 0;
  const refit = () => { cancelAnimationFrame(fitRaf); fitRaf = requestAnimationFrame(fitCard); };
  window.addEventListener('resize', refit);
  window.addEventListener('orientationchange', refit);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', refit);
  if (document.fonts) {
    if (document.fonts.ready) document.fonts.ready.then(refit);
    if (document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', refit);
  }
  if (window.ResizeObserver) new ResizeObserver(refit).observe($app);

  // ---------- swipe gesture ----------
  function bindCard() {
    const el = document.getElementById('card');
    if (!el) return;
    const stR = el.querySelector('.stamp.r'), stL = el.querySelector('.stamp.l');
    let sx = 0, sy = 0, dx = 0, dy = 0, drag = false, t0 = 0, armed = 0;
    const acts = document.querySelector('.actions');
    // The buttons follow the drag: the side you pull toward grows, the other fades.
    const pull = (r, l, arm) => {
      if (stR) { stR.style.opacity = r; stR.style.scale = (0.7 + 0.3 * r).toFixed(3); }
      if (stL) { stL.style.opacity = l; stL.style.scale = (0.7 + 0.3 * l).toFixed(3); }
      el.style.setProperty('--pr', r); el.style.setProperty('--pl', l);
      if (acts) {
        acts.style.setProperty('--pr', r); acts.style.setProperty('--pl', l);
        acts.classList.toggle('pulling', r > 0 || l > 0);
        acts.classList.toggle('arm-r', arm > 0); acts.classList.toggle('arm-l', arm < 0);
      }
      if (arm && arm !== armed && navigator.vibrate) { try { navigator.vibrate(8); } catch {} }
      armed = arm;
    };
    el.addEventListener('pointerdown', (e) => {
      if (view.busy || (e.target.closest && e.target.closest('button, a'))) return;
      el.classList.remove('nudge');
      drag = true; sx = e.clientX; sy = e.clientY; dx = dy = 0; t0 = performance.now();
      el.classList.remove('back');
      try { el.setPointerCapture(e.pointerId); } catch {}
    });
    el.addEventListener('pointermove', (e) => {
      if (!drag) return;
      dx = e.clientX - sx; dy = e.clientY - sy;
      el.style.transform = `translate(${dx}px, ${Math.min(dy, 0) * 0.5}px) rotate(${(dx / 18).toFixed(1)}deg)`;
      const far0 = Math.min(90, (el.offsetWidth || 340) * 0.26);
      const r = Math.max(0, Math.min(1, dx / far0)), l = Math.max(0, Math.min(1, -dx / far0));
      pull(+r.toFixed(3), +l.toFixed(3), r >= 1 ? 1 : l >= 1 ? -1 : 0);
    });
    const end = (e) => {
      if (!drag) return;
      drag = false;
      const w = el.offsetWidth || 340;
      const cancelled = e && e.type === 'pointercancel';
      // A quick flick counts even when it is short; a slow drag needs about a quarter of the card.
      const speed = Math.abs(dx) / Math.max(1, performance.now() - t0);
      const far = Math.min(90, w * 0.26);
      const go = !cancelled && Math.abs(dx) > Math.abs(dy) && (Math.abs(dx) > far || (Math.abs(dx) > 36 && speed > 0.45));
      if (go && dx > 0) fly(el, 'right', w);
      else if (go && dx < 0) fly(el, 'left', w);
      else {
        el.classList.add('back');
        el.style.transform = '';
        pull(0, 0, 0);
        if (!cancelled && Math.abs(dx) < 8 && Math.abs(dy) < 8) flipCard();
      }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  function fly(el, dir, w) {
    if (view.busy) return;
    if (S.swipes >= PICK_FREE && gated()) { el.style.transform = ''; el.style.opacity = ''; gate('pick'); return; }
    if (dir === 'right' && !marketDay()) { el.style.transform = ''; el.style.opacity = ''; act(dir); return; }
    view.busy = true;
    const x = (dir === 'right' ? 1 : -1) * (w * 1.4);
    el.classList.add('fly');
    el.style.transform = `translate(${x}px, -20px) rotate(${dir === 'right' ? 22 : -22}deg)`;
    el.style.opacity = '0';
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setTimeout(() => { view.busy = false; act(dir); }, reduce ? 0 : 230);
  }

  function flipCard() {
    const el = document.getElementById('card');
    if (!el) return;
    view.flipped = !view.flipped;
    const c0 = current(); view.flipCode = c0 ? c0.s.code : null;
    el.classList.toggle('flipped', view.flipped);
    el.querySelector('.face.front').setAttribute('aria-hidden', String(view.flipped));
    el.querySelector('.face.back').setAttribute('aria-hidden', String(!view.flipped));
    if (view.flipped) { const c = current(); if (c) track('detail', { code: c.s.code }); }
  }

  function openDetail(code) {
    const cur = current();
    view.detail = code || (cur && cur.s.code);
    if (view.detail) { track('detail', { code: view.detail }); S.recent = [view.detail].concat((S.recent || []).filter((c) => c !== view.detail)).slice(0, 20); save(); view.sheetTab = 'nums'; }
    render();
    const want = view.detail;
    if (want && !inPool(want) && !HIST[want]) loadHist(want).then(() => { if (view.detail === want) render(); });
  }

  // ---------- events ----------
  $app.addEventListener('click', (e) => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const a = b.dataset.act, v = b.dataset.v;
    if (a === 'closeDetail') {
      if (b.classList.contains('sheet-bg') && e.target !== b) return;
      view.detail = null; render(); return;
    }
    if (a === 'go') {
      if (b.getAttribute('aria-disabled') === 'true') { toast(v === 'style' ? '소득 구간을 골라주세요' : '스타일을 하나 이상 골라주세요'); return; }
      S.screen = v; save(); render(); window.scrollTo(0, 0);
      if (v === 'income') track('start');
      return;
    }
    if (a === 'income') { S.income = v; save(); render(); return; }
    if (a === 'style') { S.styles = S.styles.includes(v) ? S.styles.filter((x) => x !== v) : S.styles.concat(v); save(); render(); return; }
    if (a === 'try') { if (kakaoOn() && !S.kakao) { S.loginAsked = true; track('login_later'); } startTrial(); return; }
    if (a === 'pstyle') {
      const next = S.styles.includes(v) ? S.styles.filter((x) => x !== v) : S.styles.concat(v);
      if (!next.length) { toast('스타일은 하나 이상 골라주세요'); return; }
      S.styles = next; save(); track('profile', { what: 'style', styles: next.join(',') }); render(); return;
    }
    if (a === 'pincome') { view.pincome = !view.pincome; render(); return; }
    if (a === 'pincomeSet') { S.income = v; view.pincome = false; save(); track('profile', { what: 'daily' }); render(); toast('내일부터 하루 ' + man(daily()) + '이 들어와요'); return; }
    if (a === 'skin') { SKIN = v || ''; try { localStorage.setItem('jupick.skin2', SKIN); } catch {} view.flipped = false; render(); return; }
    if (a === 'askLater') { view.ask = false; render(); return; }
    if (a === 'askGo') { view.ask = false; S.screen = 'income'; clearTimeout(view.toastTimer); $toast.hidden = true; view.undo = null; save(); render(); return; }
    if (a === 'start' && S.trial) {
      // Came back from the trial: top the money up to the chosen bracket and deal cards for the chosen styles.
      const extra = daily() - (S.trialDaily || 0);
      S.cash += extra; S.received += extra; S.trial = false; S.screen = 'app'; S.tab = 'cards';
      S.round += 1; buildRound(); save();
      track('signup', { styles: S.styles.join(','), after: S.swipes });
      render();
      toast('내 스타일 카드로 바꿨어요' + (extra > 0 ? ' · 가상머니 +' + man(extra) : ''), { quick: true });
      return;
    }
    if (a === 'start') {
      S.screen = 'app'; S.tab = 'cards'; S.createdAt = new Date().toISOString(); S.signupDate = today();
      track('signup', { styles: S.styles.join(',') });
      startDay(); render(); return;
    }
    if (a === 'tab') { clearTimeout(view.toastTimer); $toast.hidden = true; view.undo = null; if (v === 'me' && gate('me')) return; S.tab = v; save(); render(); return; }
    if (a === 'sellCur') { const c = current(); if (c && !c.hold) trade(c.s.code, 'sell'); return; }
    if (a === 'left' || a === 'right') {
      const el = document.getElementById('card');
      if (el) fly(el, a, el.offsetWidth); else act(a);
      return;
    }
    if (a === 'sampleGo') { gate('port'); return; }
    if (a === 'agoraSort') { view.agSort = v; render(); return; }
    if (a === 'agoraFilter') { view.agKind = v; render(); return; }
    if (a === 'agoraWrite') {
      if (!(S.kakao && S.agoraSession)) { if (!gate('agora')) toast('글은 카카오로 로그인하고 쓸 수 있어요'); return; }
      view.agWrite = true; render(); const t = document.getElementById('agtext'); if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } return;
    }
    if (a === 'agoraCancel') { view.agWrite = false; render(); return; }
    if (a === 'agoraPick') { agoraPick(v); return; }
    if (a === 'agoraHash') {
      const t = document.getElementById('agtext'); if (!t) return;
      const pos = t.selectionStart == null ? t.value.length : t.selectionStart;
      if (!agoraHashAt(t)) { const pre = t.value.slice(0, pos); const ins = (pre && !/\s$/.test(pre) ? ' ' : '') + '#'; t.value = (pre + ins + t.value.slice(pos)).slice(0, 500); view.agText = t.value; const p2 = Math.min(pos + ins.length, t.value.length); t.focus(); t.setSelectionRange(p2, p2); } else t.focus();
      agoraSuggest(); return;
    }
    if (a === 'agoraKind') { view.agPostKind = v; render(); const t = document.getElementById('agtext'); if (t && view.agText) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } return; }
    if (a === 'agoraReload') { b.classList.add('spin'); agoraLoad(true).then(() => b.classList.remove('spin')); return; }
    if (a === 'agoraTag') { if (gate('search')) return; openDetail(v); return; }
    if (a === 'agoraOpen') { agoraOpen(v); return; }
    if (a === 'agoraNeed') { if (!gate('agora')) toast('카카오 로그인을 한 번 더 해 주세요'); return; }
    if (a === 'agoraCDel') {
      agoraCall({ action: 'cdelete', cid: Number(v) }).then((j) => {
        if (!j.ok) { toast('지우지 못했어요. 잠시 뒤 다시 해 주세요'); if (j.error === 'login') render(); return; }
        const id = AG.open; if (Array.isArray(AG.cm[id])) AG.cm[id] = AG.cm[id].filter((c) => String(c.id) !== String(v));
        const p = (AG.posts || []).find((x) => String(x.id) === String(id)); if (p && j.comments != null) p.comments = j.comments;
        agoraDraw(); toast('댓글을 지웠어요');
      }).catch(() => toast('잠시 뒤 다시 해 주세요'));
      return;
    }
    if (a === 'agoraLike') {
      if (!S.kakao || !S.agoraSession) { if (!gate('agora')) toast('카카오 로그인을 한 번 더 해 주세요'); return; }
      const p = (AG.posts || []).find((x) => String(x.id) === String(v));
      if (!p || p.liking) return;
      const was = !!p.liked, n0 = p.likes || 0;
      p.liked = !was; p.likes = Math.max(0, n0 + (was ? -1 : 1)); p.liking = true; agoraDraw();   // show it at once, put it back if the server says no
      agoraCall({ action: 'like', id: Number(v), on: !was }).then((j) => {
        p.liking = false;
        if (j.ok) { p.likes = j.likes; p.liked = j.liked; } else { p.liked = was; p.likes = n0; toast('잠시 뒤 다시 해 주세요'); if (j.error === 'login') { render(); return; } }
        agoraDraw();
      }).catch(() => { p.liking = false; p.liked = was; p.likes = n0; agoraDraw(); });
      return;
    }
    if (a === 'agoraDel' || a === 'agoraReport') {
      if (!S.kakao || !S.agoraSession) { if (!gate('agora')) toast('카카오 로그인을 한 번 더 해 주세요'); return; }
      const del = a === 'agoraDel';
      agoraCall({ action: del ? 'delete' : 'report', id: Number(v) }).then((j) => {
        if (!j.ok) { toast(del ? '지우지 못했어요. 잠시 뒤 다시 해 주세요' : '신고하지 못했어요. 잠시 뒤 다시 해 주세요'); if (j.error === 'login') render(); return; }
        if (del && AG.posts) AG.posts = AG.posts.filter((p) => String(p.id) !== String(v));
        if (!del) { S.agHidden = (S.agHidden || []).concat(String(v)).slice(-200); save(); }   // gone from the reporter's own list at once
        agoraDraw(); toast(del ? '글을 지웠어요' : '신고했어요. 이 글은 이제 안 보여요');
      }).catch(() => toast('잠시 뒤 다시 해 주세요'));
      return;
    }
    if (a === 'kakao') { kakaoLogin(); return; }
    if (a === 'loginLater') { view.loginAsk = false; view.loginWhy = ''; charge.amt = 0; save(); track('login_later'); render(); return; }
    if (a === 'nickEdit') { view.nickAsk = true; view.nickDraft = null; view.nickErr = ''; render(); const n = document.getElementById('nickin'); if (n) n.focus(); return; }
    if (a === 'nickClose') { view.nickAsk = false; view.nickSkip = true; render(); return; }
    if (a === 'kakaoOut') { S.kakao = null; S.nick = ''; view.nickAsk = false; S.agoraSession = ''; AG.posts = null; save(); track('logout'); render(); toast('로그아웃했어요. 포트폴리오는 그대로 있어요'); return; }
    if (a === 'closeReport') { view.report = false; S.tab = 'port'; save(); track('report_closed'); render(); return; }
    if (a === 'detailCode') { if ((S.tab === 'port' || S.tab === 'search') && gate(S.tab)) return; openDetail(v); return; }
    if (a === 'trade') { if (view.detail && S.tab !== 'cards' && gated()) { const w = S.tab === 'port' ? 'port' : 'search'; view.detail = null; charge.amt = 0; gate(w); return; } if (view.detail) trade(view.detail, v); return; }
    if (a === 'sort') { view.sort = v; const box = document.getElementById('sres'); if (box) box.innerHTML = searchResults(); return; }
    if (a === 'flip') { flipCard(); return; }
    if (a === 'sheetTab') { view.sheetTab = v; render(); return; }
    if (a === 'backTab') { view.backTab = v; track('back_tab', { v }); render(); return; }
    if (a === 'period') { view.period = v; track('period', { v }); render(); return; }
    if (a === 'skipHolds') { track('skip_holds', { left: S.holdQueue.length }); S.holdQueue = []; save(); toast('보유종목은 그대로 두고 새 카드로 갈게요'); render(); return; }
    if (a === 'more') { S.round++; buildRound(); save(); track('more_cards', { round: S.round }); render(); return; }
    if (a === 'survey') { S.surveyDone = true; save(); track('survey', { answer: v }); toast('답해주셔서 고마워요!'); render(); return; }
    if (a === 'share') {
      track('share');
      const data = { title: 'Jupick', text: '주식, 넘기면서 골라보세요. 가상머니로 하는 모의투자 앱이에요.', url: location.origin + location.pathname };
      if (navigator.share) navigator.share(data).catch(() => {});
      else if (navigator.clipboard) navigator.clipboard.writeText(data.url).then(() => toast('링크를 복사했어요'), () => {});
      return;
    }
    if (a === 'reset') {
      if (!confirm('지금까지 산 종목과 가상머니가 모두 지워져요. 처음부터 할까요?')) return;
      track('reset');
      const uid = S.uid;
      S = blank(); S.uid = uid; save(); render(); return;
    }
  });

  $app.addEventListener('submit', (e) => { if (e.target.id === 'nickform') { e.preventDefault(); nickSave(); } else if (e.target.id === 'agform') { e.preventDefault(); agoraSend(); } else if (e.target.classList.contains('ag-cform')) { e.preventDefault(); agoraComment(e.target); } });
  $app.addEventListener('change', (e) => { if (e.target.id === 'agtag') view.agTag = e.target.value; });
  $app.addEventListener('input', (e) => {
    if (e.target.id === 'agtext') { view.agText = e.target.value; agoraSuggest(); return; }
    if (e.target.id === 'nickin') { view.nickDraft = e.target.value; return; }
    if (e.target.classList.contains('ag-cin')) { view.agC = e.target.value; return; }
    if (e.target.id !== 'q') return;
    view.q = e.target.value;
    const box = document.getElementById('sres');
    if (box) { box.innerHTML = searchResults(); box.parentElement.scrollTop = 0; }
    clearTimeout(view.qNudge);
    if (view.q.trim() && gated()) view.qNudge = setTimeout(() => { if (S.tab === 'search' && !view.detail && view.q.trim()) { view.q = ''; gate('search'); } }, 700);
  });
  $app.addEventListener('keydown', (e) => { if (e.target.id === 'q' && e.key === 'Enter') e.target.blur(); });

  document.addEventListener('keydown', (e) => {
    if (S.screen !== 'app' || S.tab !== 'cards') return;
    if (e.target.closest && e.target.closest('input, textarea')) return;
    if (e.key === 'Escape' && view.detail) { view.detail = null; render(); return; }
    if (view.detail || view.report || view.ask) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const el = document.getElementById('card');
      if (el) { e.preventDefault(); fly(el, e.key === 'ArrowRight' ? 'right' : 'left', el.offsetWidth); }
    } else if (e.key === 'ArrowUp' || e.key === ' ' || e.key === 'Enter') { if (e.target.closest && e.target.closest('button')) return; e.preventDefault(); flipCard(); }
  });

  // A new day can start while the tab stays open.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && S.screen === 'app' && PRICES) {
      if (S.lastGrantDate !== today()) { startDay(); render(); }
    }
  });

  // ---------- boot ----------
  // Some in-app browsers (KakaoTalk on Android) enlarge every font by the phone's text-size setting.
  // Past about 10% the cards stop fitting, so shrink the page until text is back to +10%.
  function fitTextZoom() {
    const d = document.createElement('div');
    d.className = 'zprobe';
    document.body.appendChild(d);
    const sc = d.offsetWidth / 100;
    d.remove();
    if (!(sc > 1.13) || sc > 3) return;
    const z = (1.1 / sc).toFixed(3);
    document.body.style.zoom = z;
    document.documentElement.style.setProperty('--zf', z);
  }

  // "내일" is wrong on a Friday night: name the day the market next opens.
  function nextOpen() {
    const k = kstParts();
    const dow = k.dow;
    const beforeOpen = k.min < 9 * 60 && isTradingDay(k.date, dow);
    if (beforeOpen) return '오늘 아침 9시';
    const n = nextTradingDay();
    return n.days === 1 ? '내일 아침 9시' : n.label + ' 아침 9시';
  }
  function asOf() {
    const d = PRICES && PRICES.kospi && PRICES.kospi.lastDate;
    return d ? +d.slice(5, 7) + '/' + +d.slice(8, 10) + (marketOpen() ? ' 장중 시세 기준' : ' 종가 기준') : '';
  }

  // If a newer build is live, load it: checked on open and whenever the app comes back to the front.
  const BUILD = (/[?&]v=([^&]+)/.exec((document.currentScript && document.currentScript.src) || '') || [])[1] || 'dev';
  async function checkBuild() {
    if (BUILD === 'dev') return;
    try {
      const j = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' }).then((r) => r.json());
      if (!j || !j.v || j.v === BUILD) return;
      if (sessionStorage.getItem('jupick.reloaded') === j.v) return;
      sessionStorage.setItem('jupick.reloaded', j.v);
      const u = new URL(location.href); u.searchParams.set('b', j.v);
      location.replace(u.toString());
    } catch {}
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) checkBuild(); });

  function startTrial() {
    S.trial = true; S.income = null; S.styles = []; S.screen = 'app'; S.tab = 'cards';
    S.createdAt = new Date().toISOString(); S.signupDate = today();
    track('start'); track('try');
    startDay(); S.trialDaily = daily(); save(); render();
  }

  // ---------- Kakao login ----------
  // The browser only starts the login and hands the one-time code to the Apps Script web app,
  // which holds the client secret, swaps the code for a token and returns the member id and nickname.
  // On Vercel the code is swapped by the site's own function (api/kakao.js); elsewhere by the Apps Script web app.
  const kakaoSwapUrl = () => (/github\.io$/.test(location.hostname) ? CFG.metricsUrl : '/api/kakao');
  // The login only shows once the server side says its keys are in place, so nobody meets a login that cannot finish.
  let KREADY = false;
  try { KREADY = !!CFG.kakaoRestKey && localStorage.getItem('jupick.kready') === '1'; } catch {}
  // People who were already playing get the login offer once, when they open the app.
  function kakaoOffer() {
    if (!kakaoOn() || S.kakao || S.loginAsked || S.screen !== 'app' || /[?&]code=/.test(location.search)) return;
    S.loginAsked = true; view.loginAsk = true; save(); render();
  }
  function kakaoProbe() {
    if (!CFG.kakaoRestKey || /github\.io$/.test(location.hostname)) return;
    if (KREADY) kakaoOffer();
    fetch('/api/kakao', { cache: 'no-store' }).then((r) => r.json()).then((j) => {
      const was = KREADY; KREADY = !!(j && j.ready);
      try { localStorage.setItem('jupick.kready', KREADY ? '1' : '0'); } catch {}
      if (KREADY !== was) render();
      if (KREADY) kakaoOffer();
    }).catch(() => {});
  }
  const kakaoOn = () => !!(CFG.kakaoRestKey && kakaoSwapUrl() && KREADY);
  const kakaoRedirect = () => location.origin + location.pathname;
  function kakaoLogin() {
    if (!kakaoOn()) return;
    const state = Math.random().toString(36).slice(2) + Date.now().toString(36);
    try { sessionStorage.setItem('jupick.kstate', state); } catch {}
    save();
    track('login_start');
    location.href = 'https://kauth.kakao.com/oauth/authorize?response_type=code&client_id=' + encodeURIComponent(CFG.kakaoRestKey) + '&redirect_uri=' + encodeURIComponent(kakaoRedirect()) + '&state=' + state;
  }
  async function kakaoReturn() {
    const q = new URLSearchParams(location.search);
    const code = q.get('code'), err = q.get('error'), state = q.get('state');
    if (!code && !err) return;
    let want = '';
    try { want = sessionStorage.getItem('jupick.kstate') || ''; sessionStorage.removeItem('jupick.kstate'); } catch {}
    q.delete('code'); q.delete('state'); q.delete('error'); q.delete('error_description');
    history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash);
    if (err || !CFG.kakaoRestKey) { if (err) track('login_cancel'); return; }
    if (!want || want !== state) { toast('로그인을 확인하지 못했어요. 다시 해 주세요'); return; }
    try {
      const r = await fetch(kakaoSwapUrl(), { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ action: 'kakao', code, redirect_uri: kakaoRedirect() }) });
      const j = await r.json();
      if (!j || !j.ok || !j.id) throw new Error((j && j.error) || 'no id');
      S.kakao = { id: String(j.id), at: Date.now() };
      S.nick = j.session ? String(j.nick || '').slice(0, 12) : ''; view.nickSkip = false; view.nickErr = '';
      S.agoraSession = j.session ? String(j.session) : ''; AG.posts = null;
      S.loginAsked = true; view.loginAsk = false; view.loginWhy = '';
      save(); track('login');
      // the deck needs the stock list: if it has not arrived yet, start as soon as it does
      if (S.screen === 'welcome') { if (STOCKS && STOCKS.length) startTrial(); else { view.startOnLoad = true; render(); } } else render();
      if (S.nick) toast(S.nick + '님, 카카오로 로그인했어요');
    } catch (e) {
      track('login_fail');
      S.loginFail = today(); view.loginAsk = false; view.loginWhy = ''; save(); render();
      toast('카카오 로그인에 실패했어요. 잠시 뒤 다시 해 주세요');
    }
  }
  const KAKAO_BTN = '<button type="button" class="btn kakao" data-act="kakao"><svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true"><path fill="#191600" d="M12 4C7 4 3 7.1 3 11c0 2.5 1.7 4.7 4.2 5.9L6.4 20l3.7-2.2c.6.1 1.2.2 1.9.2 5 0 9-3.1 9-7s-4-7-9-7z"/></svg>카카오로 로그인</button>';
  // Looking around without logging in is fine up to a line: the 6th pick, typing a search,
  // doing something in the portfolio, opening the profile. Past it, login is required.
  // Off where Kakao login is off (store build), and for the rest of the day after a login
  // attempt failed on our side, so a broken login never locks people out.
  const GATE = {
    pick: ['여기서부터는 로그인이 필요해요', '5개까지는 그냥 골라볼 수 있어요. 카카오로 로그인하면 지금까지 고른 그대로 이어서 할 수 있어요.'],
    search: ['검색은 로그인하고 쓸 수 있어요', '카카오로 로그인하면 종목을 찾아서 바로 사고팔 수 있어요. 지금까지 고른 건 그대로 있어요.'],
    port: ['내 포트폴리오는 로그인하면 시작돼요', '카카오로 로그인하면 종목을 사고, 내 수익률을 코스피와 비교해 볼 수 있어요. 지금까지 고른 건 그대로 있어요.'],
    agora: ['글은 로그인하고 쓸 수 있어요', '카카오로 로그인하고 닉네임을 정하면 글을 쓸 수 있어요. 읽는 건 누구나 돼요.'],
    me: ['내 프로필은 로그인하면 열려요', '카카오로 로그인하면 내 프로필이 만들어져요. 지금까지 고른 건 그대로 있어요.'],
  };
  const PICK_FREE = 5;
  // Not logged in and nothing bought yet: an example portfolio, clearly marked as one.
  // Any tap on it asks for login. Numbers are made up and fixed.
  function samplePort() {
    const ex = [['005930', '삼성전자', 30000, 6.1], ['003230', '삼양식품', 20000, 9.4], ['064350', '현대로템', 10000, -2.3]];
    const rows = ex.map(([code, name, amt, r]) => `<button type="button" class="hrow" data-act="sampleGo">${logoHTML(stock(code) || { code, name, sector: '' })}<div class="hmain"><div class="n">${esc(name)}</div><div class="m num">산 금액 ${won(amt)}</div></div><div class="rt num"><div class="n">${won(Math.round(amt * (1 + r / 100)))}</div><div class="m ${r >= 0 ? 'up' : 'down'}">${r >= 0 ? '+' : ''}${r.toFixed(1)}%</div></div></button>`).join('');
    const me = [0, 0.4, 0.2, 1.1, 1.6, 1.3, 2.4, 3.1, 2.8, 3.9, 4.6, 5.2], ks = [0, 0.2, -0.1, 0.3, 0.6, 0.9, 0.7, 1.2, 1.5, 1.3, 1.8, 2.1];
    const pts = (a) => a.map((v, i) => `${(i * 300 / 11).toFixed(1)},${(70 - v * 11).toFixed(1)}`).join(' ');
    return `<div class="scroll sample">
      <div class="sample-h"><span class="sample-tag">예시 화면</span><b>코스피를 이긴 포트폴리오는 이렇게 보여요</b><p>아래 숫자는 보여주기용이에요. 종목을 사면 내 포트폴리오로 바뀌어요.</p></div>
      <button type="button" class="panel sample-top" data-act="sampleGo">
        <div class="label">수익률 <span class="sample-tag">예시</span></div><div class="sample-ret num up">+5.2%</div>
        <div class="sample-vs">코스피보다 3.1%p 앞서고 있어요</div>
        <svg viewBox="0 0 300 80" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts(ks)}" fill="none" stroke="#8A93A3" stroke-width="1.5" stroke-dasharray="4 3"/><polyline points="${pts(me)}" fill="none" stroke="#CC0000" stroke-width="2"/></svg>
        <div class="sample-key"><span><i style="background:#CC0000"></i>나</span><span><i style="background:#8A93A3"></i>코스피</span></div>
      </button>
      <div class="sec-title"><b>보유 종목</b><span class="sample-tag">예시</span></div>
      <section class="panel hold" aria-label="예시 보유 종목"><div class="hlist">${rows}</div></section>
      <button type="button" class="btn primary" data-act="sampleGo">내 포트폴리오 만들기</button>
    </div>`;
  }
  function gated() { return kakaoOn() && !S.kakao && S.screen === 'app' && S.loginFail !== today(); }
  function gate(why) {
    if (!gated()) return false;
    view.loginAsk = true; view.loginWhy = why; S.loginAsked = true;
    save(); track('login_gate', { why });
    render();
    return true;
  }
  // After login a nickname has to be chosen: it is the name shown in the agora, never the Kakao profile name.
  function nickNeeded() { return !!(S.kakao && S.agoraSession && S.screen === 'app' && (view.nickAsk || (!S.nick && !view.nickSkip))); }
  function nickSheet() {
    const first = !S.nick;
    return `<div class="sheet-bg"><form class="sheet login nick" id="nickform" role="dialog" aria-modal="true" aria-label="닉네임 정하기">
      <h2>${first ? '닉네임을 정해 주세요' : '닉네임 바꾸기'}</h2>
      <p class="lead">아고라에 이 이름으로 보여요. 실명 대신 쓰는 이름이라, 본명은 피해 주세요.</p>
      <input type="text" id="nickin" maxlength="12" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="한글·영문·숫자 2~12자" aria-label="닉네임" value="${esc(view.nickDraft != null ? view.nickDraft : S.nick || '')}">
      <p class="nick-err" id="nickerr" role="alert">${esc(view.nickErr || '')}</p>
      <button type="submit" class="btn">${first ? '이 닉네임으로 시작' : '바꾸기'}</button>
      ${first ? '' : '<button type="button" class="linkbtn" data-act="nickClose">돌아가기</button>'}
    </form></div>`;
  }
  async function nickSave() {
    const inp = document.getElementById('nickin'), err = document.getElementById('nickerr');
    const nick = (inp ? inp.value : '').trim();
    const say = (m) => { view.nickErr = m; if (err) err.textContent = m; };
    if (!/^[가-힣a-zA-Z0-9_]{2,12}$/.test(nick)) { say('한글·영문·숫자로 2~12자로 적어 주세요. 띄어쓰기는 안 돼요.'); return; }
    if (view.nickBusy) return; view.nickBusy = true; say('');
    const j = await agoraCall({ action: 'nick', nick }).catch(() => ({ ok: false, error: 'network' }));
    view.nickBusy = false;
    if (j.ok) { S.nick = j.nick; view.nickAsk = false; view.nickDraft = null; view.nickErr = ''; AG.posts = null; save(); track('nick_set'); render(); toast(S.nick + '님, 반가워요'); return; }
    if (j.error === 'taken') { say('이미 쓰는 사람이 있어요. 다른 이름으로 해 주세요.'); return; }
    if (j.error === 'reserved') { say('쓸 수 없는 낱말이 들어 있어요. 다른 이름으로 해 주세요.'); return; }
    if (j.error === 'format') { say('한글·영문·숫자로 2~12자로 적어 주세요.'); return; }
    if (j.error === 'login') { view.nickAsk = false; render(); return; }
    // our side failed: do not trap the person on this sheet
    view.nickAsk = false; view.nickSkip = true; render(); toast('닉네임을 저장하지 못했어요. 내 프로필에서 다시 정할 수 있어요');
  }
  function loginSheet() {
    const t = GATE[view.loginWhy];
    return `<div class="sheet-bg"><div class="sheet login" role="dialog" aria-modal="true" aria-label="카카오 로그인">
      <h2>${t ? t[0] : '카카오로 로그인할까요?'}</h2>
      <p class="lead">${t ? t[1] : '로그인한 뒤 쓸 닉네임을 정해요. 포트폴리오는 지금처럼 이 기기에 저장돼요.'}</p>
      ${KAKAO_BTN}
      <button type="button" class="linkbtn" data-act="loginLater">${t ? '돌아가기' : '나중에 할게요'}</button>
    </div></div>`;
  }

  // ---------- moving to a new address ----------
  // localStorage belongs to one address, so the old site hands its state to the new one in the URL fragment
  // (the fragment never reaches a server). The new site takes it only if nothing has been played there yet.
  const b64u = (bytes) => { let t = ''; for (let i = 0; i < bytes.length; i += 0x8000) t += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(t).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
  const unb64u = (t) => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  async function pipe(bytes, T) { const st = new Blob([bytes]).stream().pipeThrough(new T('gzip')); return new Uint8Array(await new Response(st).arrayBuffer()); }
  async function moveOut() {
    if (!CFG.movedTo || PREVIEW || !/github\.io$/.test(location.hostname)) return false;
    let to; try { to = new URL(CFG.movedTo); } catch { return false; }
    if (to.origin === location.origin) return false;
    let frag = '';
    try {
      if (S.swipes || S.trades.length) {
        const raw = new TextEncoder().encode(JSON.stringify(S));
        frag = typeof CompressionStream === 'function' ? '#mvz=' + b64u(await pipe(raw, CompressionStream)) : '#mv=' + b64u(raw);
        if (frag.length > 60000) frag = '';
      }
    } catch { frag = ''; }
    flush();
    location.replace(to.toString() + frag);
    return true;
  }
  async function moveIn() {
    const m = /^#(mvz|mv)=([\w-]+)$/.exec(location.hash);
    if (!m) return;
    history.replaceState(null, '', location.pathname + location.search);
    if (S.swipes || S.trades.length) return;
    try {
      let bytes = unb64u(m[2]);
      if (m[1] === 'mvz') bytes = await pipe(bytes, DecompressionStream);
      const old = JSON.parse(new TextDecoder().decode(bytes));
      if (!old || typeof old !== 'object' || !old.uid || !Array.isArray(old.trades) || typeof old.cash !== 'number') return;
      S = Object.assign(S, old);
      save(); track('moved_in', { trades: S.trades.length });
      render();
      toast('쓰던 기록을 그대로 옮겨왔어요');
    } catch {}
  }

  async function boot() {
    if (await moveOut()) return;
    await moveIn();
    checkBuild();
    kakaoProbe();
    kakaoReturn();
    fitTextZoom();
    render();
    const bust = '?t=' + Math.floor(Date.now() / 600000);
    try {
      const [st, px] = await Promise.all([
        fetch('data/stocks.json' + bust).then((r) => r.json()),
        fetch('data/prices.json' + bust).then((r) => r.json()),
      ]);
      STOCKS = st; PRICES = px;
      if (view.startOnLoad && S.screen === 'welcome') { view.startOnLoad = false; startTrial(); }
      // warm the agora list (and the two servers behind it) before the tab is opened
      setTimeout(() => { if (S.screen === 'app') agoraLoad(false); }, 1200);
      fetch('data/universe.json' + bust).then((r) => r.json()).then((u) => {
        setUniverse(u);
        // Sold stocks too: the me vs KOSPI chart replays every trade.
        const held = [...new Set(Object.keys(S.holdings).concat(S.trades.map((t) => t.code)))].filter((c) => !inPool(c));
        render();
        if (held.length) Promise.all(held.map(loadHist).concat(held.map(loadIntra))).then(render);
      }).catch(() => {});
      fetch('data/newsx.json' + bust).then((r) => r.json()).then((j) => { const x = (j && j.stocks) || {}; for (const c in x) if (!FUND[c]) FUND[c] = x[c]; NEWSX = x; render(); }).catch(() => {});
      fetch('data/profiles.json' + bust).then((r) => r.json()).then((j) => { PROFILES = (j && j.profiles) || {}; UNI.forEach((u) => { u.s = null; }); render(); }).catch(() => {});
      fetch(CB + 'data/intra.json' + bust).then((r) => (r.ok ? r.json() : null)).then((j) => { if (j && j.s && j.t30) { INTRA = j; drawRace(); } }).catch(() => {});
      fetch('data/logos.json' + bust).then((r) => r.json()).then((l) => { LOGOS = new Set((l && l.codes) || []); LOGOSX = new Set((l && l.x) || []); render(); }).catch(() => {});
      fetch('data/fundamentals.json' + bust).then((r) => r.json()).then((f) => { FUND = Object.assign({}, NEWSX, (f && f.stocks) || {}); render(); }).catch(() => {});
    } catch (err) {
      $app.innerHTML = '<div class="loading">시세를 불러오지 못했어요. 잠시 뒤 새로고침해 주세요.</div>';
      return;
    }
    if (PREVIEW && S.screen === 'welcome') {
      // The sandbox opens straight on a card so a design can be judged in one tap.
      S.trial = true; S.screen = 'app'; S.tab = 'cards'; S.createdAt = new Date().toISOString(); S.signupDate = today();
      S.trialDaily = daily();
    }
    if (S.screen === 'app') startDay();
    render();
    loadCrowd();
    flush();
  }
  boot();
})();
