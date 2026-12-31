/**
 * Jupick metrics collector (Google Apps Script, bound to a Google Sheet).
 * - doPost: appends events sent by the app to the "events" sheet.
 * - doGet?action=crowd: returns {crowd: {code: [seen, bought]}} for the "N%가 샀어요" bar.
 * - doGet?action=report: returns the MVP success metrics as JSON.
 * Setup steps: docs/metrics-setup.md
 */
const SHEET = 'events';
// Standalone script: the spreadsheet that stores events. Bound scripts can leave this empty.
const SPREADSHEET_ID = '15ss4RdVPy_BSYxkc0V4CGLu41KnSW8T5OJJHDqWW5Ow';
const COLS = ['ts', 'date', 'uid', 'type', 'day', 'code', 'dir', 'disc', 'round', 'style', 'extra'];

function sheet_() {
  const ss = SPREADSHEET_ID ? SpreadsheetApp.openById(SPREADSHEET_ID) : SpreadsheetApp.getActiveSpreadsheet();
  let sh = ss.getSheetByName(SHEET);
  if (!sh) { sh = ss.insertSheet(SHEET); sh.appendRow(COLS); sh.setFrozenRows(1); }
  return sh;
}

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const body = JSON.parse(e.postData.contents || '{}');
    if (body.action === 'kakao') return json_(kakao_(body));
    const events = (body.events || []).slice(0, 500);
    const rows = events.map((ev) => {
      const known = {};
      COLS.forEach((c) => (known[c] = ev[c] === undefined ? '' : ev[c]));
      const extra = {};
      Object.keys(ev).forEach((k) => { if (COLS.indexOf(k) < 0) extra[k] = ev[k]; });
      known.extra = Object.keys(extra).length ? JSON.stringify(extra) : '';
      return COLS.map((c) => String(known[c]).slice(0, 200));
    });
    if (rows.length) {
      const sh = sheet_();
      sh.getRange(sh.getLastRow() + 1, 1, rows.length, COLS.length).setValues(rows);
    }
    return json_({ ok: true, n: rows.length });
  } catch (err) {
    return json_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

function doGet(e) {
  const action = (e && e.parameter && e.parameter.action) || 'crowd';
  const cache = CacheService.getScriptCache();
  const hit = cache.get(action);
  if (hit) return ContentService.createTextOutput(hit).setMimeType(ContentService.MimeType.JSON);
  const out = action === 'report' ? report_() : crowd_();
  const text = JSON.stringify(out);
  cache.put(action, text, 300);
  return ContentService.createTextOutput(text).setMimeType(ContentService.MimeType.JSON);
}

function rows_() {
  const sh = sheet_();
  const n = sh.getLastRow();
  if (n < 2) return [];
  return sh.getRange(2, 1, n - 1, COLS.length).getValues().map((r) => {
    const o = {};
    COLS.forEach((c, i) => (o[c] = r[i] instanceof Date ? Utilities.formatDate(r[i], 'Asia/Seoul', c === 'date' ? 'yyyy-MM-dd' : "yyyy-MM-dd'T'HH:mm:ss") : r[i]));
    return o;
  });
}

function crowd_() {
  const crowd = {};
  rows_().forEach((r) => {
    if (r.type !== 'swipe' || !r.code) return;
    if (r.dir !== 'buy' && r.dir !== 'pass' && r.dir !== 'buy_fail') return;
    const c = (crowd[r.code] = crowd[r.code] || [0, 0]);
    c[0]++;
    if (r.dir === 'buy' || r.dir === 'buy_fail') c[1]++;
  });
  return { crowd: crowd };
}

/** MVP success metrics: swipes per user (goal 20+), next-day return (goal 30%+), survey. */
function report_() {
  const users = {};
  const survey = { very: 0, some: 0, no: 0 };
  rows_().forEach((r) => {
    const u = (users[r.uid] = users[r.uid] || { signup: null, days: {}, swipes: 0 });
    if (r.type === 'signup') u.signup = String(r.date).slice(0, 10);
    if (r.type === 'open' || r.type === 'visit_day' || r.type === 'swipe') u.days[String(r.date).slice(0, 10)] = 1;
    if (r.type === 'swipe') u.swipes++;
    if (r.type === 'survey') { try { const a = JSON.parse(r.extra || '{}').answer; if (a in survey) survey[a]++; } catch (_) {} }
  });
  const list = Object.keys(users).map((k) => users[k]).filter((u) => u.signup);
  const tz = 'Asia/Seoul';
  const todayStr = Utilities.formatDate(new Date(), tz, 'yyyy-MM-dd');
  const nextDay = (d) => { const t = new Date(d + 'T00:00:00+09:00'); t.setDate(t.getDate() + 1); return Utilities.formatDate(t, tz, 'yyyy-MM-dd'); };
  const eligible = list.filter((u) => u.signup < todayStr);
  const returned = eligible.filter((u) => u.days[nextDay(u.signup)]);
  const swipes = list.map((u) => u.swipes).sort((a, b) => a - b);
  const avg = swipes.length ? swipes.reduce((a, b) => a + b, 0) / swipes.length : 0;
  const median = swipes.length ? swipes[Math.floor(swipes.length / 2)] : 0;
  const answered = survey.very + survey.some + survey.no;
  return {
    users: list.length,
    swipesPerUser: { average: Math.round(avg * 10) / 10, median: median, goal: 20 },
    usersWith20PlusSwipes: swipes.filter((s) => s >= 20).length,
    nextDayReturn: { eligible: eligible.length, returned: returned.length, rate: eligible.length ? Math.round((returned.length / eligible.length) * 1000) / 10 : null, goalPct: 30 },
    survey: { answered: answered, veryDisappointed: survey.very, somewhat: survey.some, notReally: survey.no, veryPct: answered ? Math.round((survey.very / answered) * 1000) / 10 : null },
  };
}

function json_(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}

/**
 * Kakao login: swaps the one-time code for a token and returns the member id and nickname.
 * Keys live in Script Properties (Project Settings > Script properties), never in this file:
 *   KAKAO_REST_KEY   = REST API key of the Kakao app
 *   KAKAO_SECRET     = client secret of the Kakao app
 * Nothing about the member is written to the sheet.
 */
function kakao_(body) {
  const p = PropertiesService.getScriptProperties();
  const key = p.getProperty('KAKAO_REST_KEY'), secret = p.getProperty('KAKAO_SECRET');
  if (!key || !secret) return { ok: false, error: 'not_configured' };
  const tok = UrlFetchApp.fetch('https://kauth.kakao.com/oauth/token', {
    method: 'post', muteHttpExceptions: true,
    payload: { grant_type: 'authorization_code', client_id: key, client_secret: secret, redirect_uri: String(body.redirect_uri || ''), code: String(body.code || '') },
  });
  const t = JSON.parse(tok.getContentText() || '{}');
  if (!t.access_token) return { ok: false, error: t.error || 'token' };
  const me = UrlFetchApp.fetch('https://kapi.kakao.com/v2/user/me', { headers: { Authorization: 'Bearer ' + t.access_token }, muteHttpExceptions: true });
  const u = JSON.parse(me.getContentText() || '{}');
  if (!u.id) return { ok: false, error: 'user' };
  const prof = (u.kakao_account && u.kakao_account.profile) || {};
  return { ok: true, id: String(u.id), nick: prof.nickname || '' };
}
