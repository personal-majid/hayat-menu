/* THE DAY SIMULATION - a real day's bills, replayed on the REAL staff screens, to WATCH.

   Two simulations, one script:

     MODE=dining    the waiters. Phone-sized windows of the captain app (captain.html), one per waiter,
                    plus a wide window showing the floor. Each dine-in bill of the day is taken the way a
                    waiter takes it: tap the table, pick the guests, search each dish, tap its size,
                    Send KOT; later rounds go as add-ons; Due bill; Pay with the bill's own pay mode.

     MODE=counter   the cashier. One window of the counter (index.html#/admin/pos). Each counter and
                    delivery bill of the day: pick Takeaway / Delivery, search each dish, tap its size,
                    Send KOT, then "Pay a bill" with the bill's own pay mode.

   The bills come from the day log of the date you pick (vm_daylog/<date>, read only).
   NOTHING is written to Firebase. The pages run on pretend stores held in this program:
     - the captain app gets tests/day-sim-store-stub.js in place of hayat-auth.js (a pretend Firestore);
     - the counter gets a config with no Firebase project, so shop.js stays on its browser-only store;
     - every request a window makes to anything but this program is refused.

   Run:   node tests/day-sim.js DATE=2026-12-04 MODE=dining
          (or double-click tests\DINING-SIM.bat / tests\COUNTER-SIM.bat)
   Settings (as NAME=value after the file name, or as environment variables):
     DATE=YYYY-MM-DD   the business day to replay (default: yesterday; a business day starts 05:00 India time)
     MODE=dining|counter
     SPEED=60          how many times faster than life (60 = one restaurant minute per second)
     MAX=40            at most this many bills
     FROM=HH:MM        start at this clock time (default: the first bill)
     KEEP=20           seconds the windows stay open at the end
     HEADLESS=1        no windows (a quick check)
     MENU=file         counter only: use the menu file in the repo, not the menu the website serves today
     PW_CHROMIUM=path  a chromium to use, if Playwright's own is not installed
   Exit 0 = every bill that was tried went through. */
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const ARG = {};
process.argv.slice(2).forEach(a => { const m = a.match(/^([A-Za-z_]+)=(.*)$/); if (m) ARG[m[1].toUpperCase()] = m[2]; });
const opt = (k, d) => (ARG[k] != null && ARG[k] !== '' ? ARG[k] : process.env[k] != null && process.env[k] !== '' ? process.env[k] : d);

const IST = 5.5 * 3600e3;
const pad = n => String(n).padStart(2, '0');
const ymdUTC = d => d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
const yesterday = () => ymdUTC(new Date(Date.now() + IST - 5 * 3600e3 - 86400e3));   /* the business day before the one running now */
const DATE = String(opt('DATE', '') || yesterday()).trim();
const MODE = /^c/i.test(opt('MODE', 'dining')) ? 'counter' : 'dining';
const SPEED = Math.max(1, +opt('SPEED', 60) || 60);
const MAX = Math.max(1, +opt('MAX', 40) || 40);
const FROM = String(opt('FROM', '')).trim();
const HEADLESS = !!opt('HEADLESS', '') && opt('HEADLESS', '') !== '0';
const KEEP = +opt('KEEP', 20) || 0;
const MENU_SRC = String(opt('MENU', 'live')).toLowerCase();
const DEBUG = !!opt('DEBUG', '');
const PROJECT = 'h-menu';
const KEY = 'hayat_shop_v1';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const TAP = HEADLESS ? 25 : Math.max(110, Math.min(550, 24000 / SPEED));     /* a breath between taps, so the eye can follow */
const KEYMS = HEADLESS ? 0 : Math.max(8, Math.min(55, 2400 / SPEED));        /* typing speed in the search box */
const pause = (k = 1) => sleep(TAP * k);

/* ---------------- the clock: the restaurant's day, running fast ---------------- */
const T0 = Date.now();
let BASE = 0, SKIP = 0;
const simNow = () => BASE + (Date.now() - T0) * SPEED + SKIP;
const clock = t => new Date(t).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' }).toLowerCase();
const rs = n => '₹' + Math.round(+n || 0).toLocaleString('en-IN');
const title = s => String(s || '').toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase()).replace(/\b(Ml|Ltr|Pcs)\b/g, x => x.toLowerCase());

/* ---------------- reading the day (Firestore REST, read only) ---------------- */
function dv(v) {
  if (v == null) return null;
  if ('stringValue' in v) return v.stringValue;
  if ('integerValue' in v) return +v.integerValue;
  if ('doubleValue' in v) return v.doubleValue;
  if ('booleanValue' in v) return v.booleanValue;
  if ('nullValue' in v) return null;
  if ('timestampValue' in v) return v.timestampValue;
  if ('mapValue' in v) { const o = {}; for (const k in (v.mapValue.fields || {})) o[k] = dv(v.mapValue.fields[k]); return o; }
  if ('arrayValue' in v) return (v.arrayValue.values || []).map(dv);
  return null;
}
async function readDoc(p) {
  const u = 'https://firestore.googleapis.com/v1/projects/' + PROJECT + '/databases/(default)/documents/' + p;
  const r = await fetch(u, { signal: AbortSignal.timeout(30000) });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('the database answered ' + r.status + ' for ' + p);
  const j = await r.json();
  return j.fields ? dv({ mapValue: { fields: j.fields } }) : null;
}
/* "2026-12-04 13:31:14" is India time; numbers are milliseconds (or seconds); anything else is a normal date string */
function ts(v) {
  if (v == null || v === '') return 0;
  if (typeof v === 'number') return v < 1e11 ? v * 1000 : v;
  const s = String(v).trim();
  const m = s.match(/^(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d)(:\d\d)?(\.\d+)?$/);
  const t = m ? Date.parse(m[1] + 'T' + m[2] + (m[3] || ':00') + '+05:30') : Date.parse(s);
  return isNaN(t) ? 0 : t;
}
const DELIV_WORDS = /^(d\.?m+\w*|hd|h\.d|deliver\w*|zomato|swiggy)/i;   /* the cashier's notes that mean "home delivery" (owner app, v238) */
function readBills(doc) {
  const out = [];
  Object.keys(doc.records || {}).forEach(k => {
    const r = doc.records[k]; if (!r) return;
    const items = (r.items || []).filter(i => i && (i.n || i.name)).map(i => {
      const q = +(i.q != null ? i.q : i.qty) || 1, a = +(i.a != null ? i.a : i.amount) || 0;
      const p = +(i.p != null ? i.p : i.price) || (a && q ? a / q : 0);
      return { n: String(i.n || i.name).replace(/\s+/g, ' ').trim(), q: Math.max(1, Math.round(q)), p, kotAt: ts(i.kotAt), kit: i.kit || '' };
    });
    const rem = String(r.remarks || '').trim();
    out.push({
      key: r.key || k, kot: r.kot, kind: r.kind || '', status: r.status || '', createdAt: ts(r.createdAt), settledAt: ts(r.settledAt), dueAt: ts(r.dueAt),
      table: r.table == null ? '' : String(r.table), section: String(r.section || ''), waiter: String(r.waiter || '').trim(), pax: +r.pax || 0, token: r.token,
      payMode: String(r.payMode || '').toLowerCase(), cash: +r.cash || 0, card: +r.card || 0, total: +r.total || 0, items,
      delivery: r.kind === 'delivery' || (r.kind !== 'dine' && DELIV_WORDS.test(rem))
    });
  });
  return out;
}

/* ---------------- the captain app's menu, built from the day's own dishes ----------------
   Same shape the app learns for itself (captain.js buildPosMenu / parseName): families with their sizes. */
const DR_SOFT = /7 ?UP|SPRITE|PEPSI|COCA|COCO ?COLA|COKE|\bSLICE\b|MIRINDA|FANTA|THUMS ?UP|LIMCA|MAAZA|FROOTI|\bDEW\b|RED ?BULL|\bSTING\b|BISLERI|KINLEY|AQUAFINA|MINERAL|MENIRAL|WATER BOTTLE|BOTTLE WATER|\bCAN\b|\bPET\b|\d+ ?ML\b|\d ?LTR\b/i;
const DR_JUICE = /JUICE|LIME|LEMON|MOJITO|SHAKE|FALOODA|LASSI|SMOOTHIE|AVIL ?MILK|SHARJAH|COOLER|PUNCH|MOCKTAIL|SQUASH|SARBATH|SHARBAT|NANNARI|SODA/i;
const CATS = [['Mandi', /MANDI|KABSA|MAJBOOS|MANDHI/], ['Juices & shakes', null, 'juice'], ['Bottled drinks', null, 'soft'],
  ['Fish & seafood', /FISH|PRAWN|SQUID|CRAB|POMFRET|AILA|AYALA|MATHI|NEYMEEN|SEER|KOONTHAL|CHEMMEEN|KALLUMMAKKAYA|ANCHOVY|NATHOLI/],
  ['Alfaham & grill', /ALFAHAM|ALFAM|ALFHAM|SHAWAYA|GRILL|TANDOOR|TIKKA|KEBAB|KABAB|BBQ|SHAWARMA/],
  ['Broast & fried', /BROAST|\bFRY\b|FRIED(?! RICE)|\b65\b|CRISPY|POPCORN|NUGGET|WINGS|STRIPS|LOLLIPOP/],
  ['Biriyani & rice', /BIRIYANI|BIRYANI|RICE|MEALS|PULAO|GHEE/],
  ['Breads', /POROTTA|PORATTA|PAROTTA|CHAPATI|CHAPPATHI|KUBOOS|KHUBOOS|NAAN|ROTI|APPAM|PATHIRI|IDIYAPPAM|PUTTU|BUN\b/],
  ['Curries & gravy', /CURRY|MASALA|ROAST|BUTTER CHICKEN|CHILLI|PEPPER|KADAI|GRAVY|STEW|KURMA|KORMA|\bDRY\b|MAPPAS|THORAN|MANCHURIAN/],
  ['Tea & coffee', /\bTEA\b|COFFEE/], ['Desserts', /ICE ?CREAM|PUDDING|KUNAFA|SWEET|CAKE|HALWA|PAYASAM|BURFI|BARFI/], ['Salads & sides', /SALAD|MAYO|RAITA|PICKLE|FRIES|SOUP/]];
function catName(u) { u = String(u || '').toUpperCase(); const k = DR_SOFT.test(u) ? 'soft' : DR_JUICE.test(u) ? 'juice' : '';
  for (const c of CATS) { if (c[2] && k === c[2]) return c[0]; if (c[1] && c[1].test(u)) return c[0]; } return 'Others'; }
const slug = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
function parseName(raw) {
  let n = String(raw || '').replace(/\s+/g, ' ').trim().toUpperCase();
  n = n.replace(/(ML|LTR|L|\))\s+\d{1,3}$/, '$1');
  let m, fam = n, size = '';
  if ((m = n.match(/^(.*?)[\s(]+(QTR|QUARTER|HALF|FULL)\)?$/))) { fam = m[1]; size = { QTR: 'Qtr', QUARTER: 'Qtr', HALF: 'Half', FULL: 'Full' }[m[2]]; }
  else if ((m = n.match(/^(.*?)\s*\((\d+)\s*PCS?\)$/))) { fam = m[1]; size = m[2] + ' pcs'; }
  else if ((m = n.match(/^(.*?)\s*\(?(\d+(?:\.\d+)?)\s*(ML|LTR|LT|L)\)?$/))) { fam = m[1]; size = m[2] + (m[3] === 'ML' ? 'ml' : ' ltr'); }
  else if ((m = n.match(/^(.*?)\s+(CAN|\d{2})$/)) && DR_SOFT.test(n)) { fam = m[1]; size = m[2] === 'CAN' ? 'Can' : 'Small'; }
  fam = fam.replace(/[\s(]+$/, '').trim() || n;
  return { fam, size };
}
const SZ_ORDER = { qtr: 1, half: 2, full: 3 };
function sizeRank(l) { const k = String(l).toLowerCase(); if (SZ_ORDER[k]) return SZ_ORDER[k]; const m = k.match(/[\d.]+/); if (!m) return 50; let v = +m[0]; if (/ltr/.test(k)) v *= 1000; return 10 + v / 10; }
function buildPosMenu(bills, at) {
  const names = {};
  bills.forEach(b => { const h = b.createdAt ? new Date(b.createdAt + IST).getUTCHours() : -1;
    b.items.forEach(it => { const t = names[it.n] = names[it.n] || { n: it.n, q: 0, prices: {}, kit: '', h: Array(24).fill(0) };
      t.q += it.q; if (it.p > 0) t.prices[it.p] = (t.prices[it.p] || 0) + it.q; if (it.kit) t.kit = it.kit; if (h >= 0) t.h[h] += it.q; }); });
  const fams = {};
  Object.values(names).forEach(t => {
    const price = +Object.keys(t.prices).sort((a, b) => t.prices[b] - t.prices[a])[0] || 0; if (!(price > 0)) return;   /* the price most plates were billed at */
    const pn = parseName(t.n), id = 'v-' + slug(pn.fam);
    const f = fams[id] = fams[id] || { id, name: title(pn.fam), cat: catName(t.n), kit: t.kit || '', q: 0, h: Array(24).fill(0), ch: [] };
    f.q += t.q; t.h.forEach((v, i) => { f.h[i] += v; }); if (t.kit && !f.kit) f.kit = t.kit;
    let label = pn.size; while (f.ch.some(c => c.label === label)) label = (label ? label + ' ' : '') + rs(price);   /* two names, one size: keep both findable */
    f.ch.push({ label, price, vn: t.n, q: t.q, kit: t.kit || '' });
  });
  const list = Object.values(fams); list.forEach(f => f.ch.sort((a, b) => sizeRank(a.label) - sizeRank(b.label)));
  return { v: 1, at, by: 'simulation', days: [DATE], months: [], bills: bills.length, fams: list, pairs: {}, famBills: {} };
}

/* ---------------- the counter: a day-log dish name against the website menu ----------------
   Names are compared letter for letter after tidying both sides (spelling twins, Qtr = Quarter, & = and).
   A few known habits of the till are allowed for: "PERI PERI MANDI" is "Peri Peri Alfaham Mandi" on the menu,
   "... ALFAHAM ONLY" is "... Alfaham", and "BLUEBERRY MOJITO" is "Blueberry" under Mojito. */
const TWINS = { QUARTER: 'QTR', POROTTA: 'PAROTTA', PORATTA: 'PAROTTA', PAROTA: 'PAROTTA', PARATHA: 'PAROTTA', ROTTI: 'ROTI', ALFHAM: 'ALFAHAM', ALFAM: 'ALFAHAM',
  BIRYANI: 'BIRIYANI', KHUBOOS: 'KUBOOS', KHUBBUS: 'KUBOOS', CHAPPATHI: 'CHAPATI', CHAPATHI: 'CHAPATI', PIECES: 'PCS', PIECE: 'PCS', PC: 'PCS', NOODLE: 'NOODLES', MANCHOORIAN: 'MANCHURIAN', CHILLY: 'CHILLI' };
function toks(s) {
  return String(s || '').toUpperCase().replace(/&/g, ' AND ').replace(/(\d)([A-Z])/g, '$1 $2').replace(/([A-Z])(\d)/g, '$1 $2').replace(/[^A-Z0-9]+/g, ' ').trim().split(/\s+/)
    .filter(Boolean).map(w => TWINS[w] || w).filter(w => w !== 'AND');
}
const joined = T => T.join('');
const sorted = T => T.slice().sort().join(' ');
const CATWORDS = ['MOJITO', 'SHAKE', 'JUICE', 'SOUP', 'SALAD', 'SHAWARMA'];
function variants(vn) {
  const V = toks(vn), out = [V];
  if (V.indexOf('ONLY') >= 0) out.push(V.filter(w => w !== 'ONLY'));
  if (V.indexOf('MANDI') > 0 && V.indexOf('ALFAHAM') < 0 && V.indexOf('SHAWAYA') < 0) { const i = V.indexOf('MANDI'); out.push(V.slice(0, i).concat(['ALFAHAM'], V.slice(i))); }
  const noCat = V.filter(w => CATWORDS.indexOf(w) < 0); if (noCat.length && noCat.length < V.length) out.push(noCat);
  return out;
}
function sameDish(vn, tile) {
  const W = toks(tile.name + ' ' + tile.label);
  return variants(vn).some(V => joined(V) === joined(W) || sorted(V) === sorted(W));
}
const SIZE_T = ['QTR', 'HALF', 'FULL'];
function searchWords(vn) {   /* what a cashier would type: the dish's words, website spelling, no size */
  const q = [];
  variants(vn).forEach(V => { const w = V.filter(x => SIZE_T.indexOf(x) < 0 && !/^\d+$/.test(x) && x !== 'PCS'); if (w.length) q.push(w.join(' ').toLowerCase()); });
  const V0 = toks(vn).filter(x => SIZE_T.indexOf(x) < 0 && x.length > 2 && !/^\d+$/.test(x));
  if (V0.length > 1) q.push(V0.slice().sort((a, b) => b.length - a.length)[0].toLowerCase());   /* last try: the longest word alone */
  return q.filter((x, i, a) => a.indexOf(x) === i);
}

/* ---------------- the cloud: one store, every captain window ---------------- */
const MASTER = {};
function applyOps(ops) {
  for (const o of ops) {
    const col = MASTER[o.c] = MASTER[o.c] || {};
    if (o.f === '-') delete col[o.id];
    else if (o.f === '*') col[o.id] = o.v;
    else { const d = col[o.id] = col[o.id] || {}; if (o.del) delete d[o.f]; else d[o.f] = o.v; }
  }
}
const PAGES = [];
function push(ops, from) {
  applyOps(ops);
  const json = JSON.stringify(ops);
  for (const p of PAGES) if (p.page !== from && !p.page.isClosed()) p.page.evaluate(j => { if (window.__simApply) window.__simApply(j); }, json).catch(() => {});
}
const seed = (c, id, v) => { (MASTER[c] = MASTER[c] || {})[id] = v; };
async function until(fn, what, ms = 12000) {
  const t = Date.now();
  for (;;) { let v; try { v = await fn(); } catch (e) {} if (v) return v; if (Date.now() - t > ms) throw new Error('waited too long for: ' + what); await sleep(60); }
}

/* ---------------- the server: the repo as it sits on disk ---------------- */
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.webmanifest': 'application/manifest+json', '.mp4': 'video/mp4', '.ico': 'image/x-icon' };
const STUB = fs.readFileSync(path.join(__dirname, 'day-sim-store-stub.js'), 'utf8');
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  if (p === '/__sim/blank') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<!doctype html><title>Hayat simulation</title>'); return; }
  if (p === '/__sim/state') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(MASTER)); return; }
  if (p === '/hayat-auth.js') { res.writeHead(200, { 'Content-Type': 'application/javascript', 'Cache-Control': 'no-store' }); res.end(STUB); return; }   /* the captain app's door to Firestore -> the pretend store */
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nope'); return; }
  let body = fs.readFileSync(f);
  if (p === '/index.html' || p === '/config.js') {   /* no Firebase project = shop.js stays on its browser-only store */
    const txt = body.toString('utf8'), cut = txt.replace(/projectId:\s*"h-menu"/g, 'projectId: ""');
    if (cut === txt) { console.error('Could not take the Firebase project out of ' + p + ' - stopping so nothing reaches the live shop.'); process.exit(2); }
    body = Buffer.from(cut, 'utf8');
  }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(body);
});

/* ---------------- what every window gets before its page runs ---------------- */
function initScript(a) {
  if (location.protocol !== 'http:') return;
  const RD = Date;
  const skip = () => { try { return +sessionStorage.getItem('daysim-skip') || 0; } catch (e) { return 0; } };
  let SK = skip();
  window.__simSkip = v => { SK = v; try { sessionStorage.setItem('daysim-skip', String(v)); } catch (e) {} };
  const now = () => a.BASE + (RD.now() - a.T0) * a.SPEED + SK;
  class SimDate extends RD { constructor(...x) { if (x.length) super(...x); else super(now()); } static now() { return now(); } }
  window.Date = SimDate;                                      /* the restaurant's clock, running fast */
  window.open = () => null;
  try { window.Notification = { permission: 'denied', requestPermission: () => Promise.resolve('denied') }; } catch (e) {}
  if (navigator.serviceWorker) { try { navigator.serviceWorker.register = () => Promise.reject(new Error('off in the simulation')); } catch (e) {} }
  window.__posNoTour = true;
  window.__simErrors = [];
  window.addEventListener('error', e => window.__simErrors.push(String(e.message)));
  if (a.admin) { try { sessionStorage.setItem('hayat_admin', '1'); } catch (e) {} }
  if (a.shop) { try { if (!localStorage.getItem(a.KEY)) localStorage.setItem(a.KEY, a.shop); } catch (e) {} }   /* the counter's own browser store, with today's website menu in it */

  /* the caption bar along the top: who this window is, what is happening, the restaurant's clock */
  const H = 46;
  const bar = () => {
    let b = document.getElementById('simbar'); if (b) return b;
    b = document.createElement('div'); b.id = 'simbar';
    b.style.cssText = 'position:fixed;left:0;right:0;top:0;height:' + H + 'px;box-sizing:border-box;z-index:2147483647;pointer-events:none;display:flex;gap:8px;align-items:center;' +
      'padding:4px 10px;background:rgba(20,22,30,.95);color:#fff;font:600 12.5px/1.25 system-ui,Segoe UI,sans-serif;box-shadow:0 4px 14px rgba(0,0,0,.3);overflow:hidden';
    b.innerHTML = '<span id="simwho" style="flex:none;padding:2px 8px;border-radius:999px;background:' + a.colour + ';font-weight:800;font-size:11px;letter-spacing:.03em;max-width:38%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis"></span>' +
      '<span id="simtxt" style="flex:1;max-height:' + (H - 8) + 'px;overflow:hidden"></span><span id="simclk" style="flex:none;text-align:right;font-variant-numeric:tabular-nums;font-weight:800"></span>';
    document.documentElement.appendChild(b);
    b.querySelector('#simwho').textContent = a.who;
    const st = document.createElement('style');
    st.textContent = a.captain ? 'html{--safe-t:' + H + 'px !important}'                       /* the captain app already knows how to sit below a phone's notch */
      : 'body{margin-top:' + H + 'px !important}';
    document.documentElement.appendChild(st);
    const tick = () => { const c = document.getElementById('simclk'); if (!c) return; const d = new Date();
      c.textContent = d.toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }).toLowerCase() + (a.wide ? '  ·  ' + a.day + '  ·  ' + a.SPEED + '× speed' : ''); };
    setInterval(tick, 250); tick();
    return b;
  };
  window.__cap = (t, here) => {
    const go = () => { const b = bar(); b.querySelector('#simtxt').textContent = t || ''; b.style.background = here ? 'rgba(176,60,20,.97)' : 'rgba(20,22,30,.95)'; };
    if (document.documentElement) go(); else document.addEventListener('DOMContentLoaded', go);
  };
  document.addEventListener('DOMContentLoaded', () => { bar(); if (window.__capNow) window.__cap(window.__capNow[0], window.__capNow[1]); });
}

/* =====================================================================================================
   THE RUN
   ===================================================================================================== */
const report = { tried: 0, ok: 0, failed: [], skipped: [], unmatched: {}, notes: [], real: 0, sim: 0, steps: { kot: 0, due: 0, pay: 0 } };
function listItems(items, n = 4) { const L = items.slice(0, n).map(i => i.q + ' ' + title(i.n)); return L.join(' + ') + (items.length > n ? ' + ' + (items.length - n) + ' more' : ''); }

(async () => {
  console.log('\nHayat day simulation · ' + (MODE === 'dining' ? 'DINING (waiters, captain app)' : 'COUNTER (cashier, the till)') + ' · ' + DATE + ' · ' + SPEED + '× speed · at most ' + MAX + ' bills');
  if (!/^\d{4}-\d\d-\d\d$/.test(DATE)) { console.log('\nThe date must look like 2026-12-04 (year-month-day). You gave: ' + DATE); process.exit(2); }

  /* ---- 1. the day ---- */
  let doc;
  try { doc = await readDoc('vm_daylog/' + DATE); }
  catch (e) { console.log('\nCould not read the day from the internet: ' + (e && e.message || e) + '\nCheck the connection and try again.'); process.exit(2); }
  if (!doc || !doc.records || !Object.keys(doc.records).length) { console.log('\nThere is no day log for ' + DATE + ' (the shop PC saves one for every open day). Try another date.'); process.exit(2); }
  const all = readBills(doc);
  const mine = all.filter(b => MODE === 'dining' ? b.kind === 'dine' : (b.kind !== 'dine' && b.kind !== 'staff'));
  const good = mine.filter(b => b.createdAt && b.items.length && ['settled', 'open', 'due'].indexOf(b.status) >= 0).sort((a, b) => a.createdAt - b.createdAt);
  const dropped = mine.length - good.length;
  let fromT = 0;
  if (FROM) { const m = FROM.match(/^(\d{1,2})[:.](\d\d)$/); if (!m) { console.log('\nFROM must look like 19:30. You gave: ' + FROM); process.exit(2); }
    fromT = Date.parse(DATE + 'T' + pad(+m[1]) + ':' + m[2] + ':00+05:30'); if (+m[1] < 5) fromT += 86400e3; }   /* 00:30 belongs to the same business day */
  const bills = good.filter(b => b.createdAt >= fromT).slice(0, MAX);
  console.log('The day has ' + all.length + ' bills: ' + mine.length + ' ' + (MODE === 'dining' ? 'dine-in' : 'counter / delivery') + (dropped ? ' (' + dropped + ' cancelled or empty, left out)' : '') +
    '. Replaying ' + bills.length + (FROM ? ' from ' + FROM : '') + '.');
  if (!bills.length) { console.log('\nNothing to replay for that date' + (FROM ? ' after ' + FROM : '') + '.'); process.exit(2); }

  /* ---- 2. the events, in time order ---- */
  const EV = [];
  bills.forEach((b, i) => {
    b.no = i + 1; b.label = (MODE === 'dining' ? 'Bill ' : 'Bill ') + b.no + ' (KOT ' + (b.kot != null ? b.kot : b.key) + ', ' + clock(b.createdAt) + ')';
    if (MODE === 'dining') {
      const rounds = {}; b.items.forEach(it => { const t = it.kotAt || b.createdAt; (rounds[t] = rounds[t] || []).push(it); });
      const T = Object.keys(rounds).map(Number).sort((x, y) => x - y); let last = 0;
      T.forEach((t, r) => { const merged = {}; rounds[t].forEach(it => { const k = it.n + '|' + it.p; if (merged[k]) merged[k].q += it.q; else merged[k] = Object.assign({}, it); });
        EV.push({ t: Math.max(t, r ? last : Math.min(t, b.createdAt)), k: 'kot', o: 1, b, round: r + 1, items: Object.values(merged) }); last = t; });
      const paid = b.status === 'settled' && b.settledAt;
      if (b.dueAt && b.dueAt > last && (!paid || b.dueAt < b.settledAt - 20e3)) EV.push({ t: b.dueAt, k: 'due', o: 2, b });
      if (paid) EV.push({ t: Math.max(b.settledAt, last + 1000, b.dueAt || 0), k: 'pay', o: 3, b });
    } else {
      const merged = {}; b.items.forEach(it => { const k = it.n + '|' + it.p; if (merged[k]) merged[k].q += it.q; else merged[k] = Object.assign({}, it); });
      EV.push({ t: b.createdAt, k: 'ring', o: 1, b, items: Object.values(merged) });
      if (b.status === 'settled' && b.settledAt) EV.push({ t: Math.max(b.settledAt, b.createdAt + 1000), k: 'settle', o: 3, b });
    }
  });
  EV.sort((x, y) => x.t - y.t || x.b.no - y.b.no || x.o - y.o);
  BASE = (fromT && fromT < EV[0].t ? Math.max(fromT, EV[0].t - 5 * 60e3) : EV[0].t) - 90e3;

  /* ---- 3. the browser ---- */
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  const browser = await chromium.launch({ headless: HEADLESS, args: ['--mute-audio', '--window-position=0,0', '--disable-infobars'],
    ...(opt('PW_CHROMIUM', '') ? { executablePath: opt('PW_CHROMIUM', '') } : {}) });
  const errors = [], blocked = [];

  async function win(name, who, colour, o = {}) {
    const ctx = await browser.newContext({ viewport: { width: o.w || 390, height: o.h || 800 }, serviceWorkers: 'block', timezoneId: 'Asia/Kolkata', locale: 'en-IN' });
    await ctx.exposeBinding('__simPush', ({ page }, json) => push(JSON.parse(json), page));
    await ctx.addInitScript(initScript, { T0, BASE, SPEED, KEY, who, colour, day: DATE, captain: !!o.captain, wide: (o.w || 390) >= 700, admin: !!o.admin, shop: o.shop || '' });
    await ctx.route('**/*', route => {   /* nothing leaves this computer: only this program's own pages are answered */
      let h = ''; try { h = new URL(route.request().url()).hostname; } catch (e) {}
      if (h === '127.0.0.1' || /^(data|blob|about):/.test(route.request().url())) return route.continue();
      blocked.push(h); return route.abort();
    });
    const page = await ctx.newPage();
    page.setDefaultTimeout(9000);
    page.on('pageerror', e => errors.push(name + ': ' + String(e).split('\n')[0]));
    page.on('dialog', d => d.accept().catch(() => {}));
    if (DEBUG) page.on('console', m => { if (m.type() === 'warning' || m.type() === 'error') console.log('   [' + name + ' ' + m.type() + '] ' + m.text().slice(0, 300)); });
    const w = { name, who, ctx, page, w: o.w || 390, h: o.h || 800 };
    PAGES.push(w);
    return w;
  }
  async function place(w, x, y) {
    if (HEADLESS) return;
    try { const s = await w.ctx.newCDPSession(w.page); const { windowId } = await s.send('Browser.getWindowForTarget');
      await s.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
      await s.send('Browser.setWindowBounds', { windowId, bounds: { left: x, top: y, width: w.w + 16, height: w.h + 88 } }); } catch (e) {}
  }
  let lastSay = '';
  const say = async (text, here) => {
    const line = clock(simNow()) + ' · ' + text;
    if (line !== lastSay) console.log('  ' + line); lastSay = line;
    await Promise.all(PAGES.map(p => p.page.evaluate(([t, h]) => { window.__capNow = [t, h]; if (window.__cap) window.__cap(t, h); },
      [line, !!here && [].concat(here).indexOf(p.name) >= 0]).catch(() => {})));
  };
  async function waitFor(t, what) {   /* wait for the restaurant clock; a long quiet stretch is jumped over */
    let left = (t - simNow()) / SPEED;
    if (left > (HEADLESS ? 0.3 : 7000)) {
      if (!HEADLESS) { await say('Quiet until ' + clock(t) + ' — jumping ahead. Next: ' + what); await sleep(1800); }
      const keepMs = HEADLESS ? 50 : 1500;
      SKIP += Math.max(0, (t - simNow()) - keepMs * SPEED);
      await Promise.all(PAGES.map(p => p.page.evaluate(v => { if (window.__simSkip) window.__simSkip(v); }, SKIP).catch(() => {})));
      left = (t - simNow()) / SPEED;
    }
    if (left > 0) await sleep(left);
    else if (t - simNow() < -20e3) {   /* the taps took longer than the real waiter did: hold the clock at the bill's own time */
      SKIP += t - simNow();
      await Promise.all(PAGES.map(p => p.page.evaluate(v => { if (window.__simSkip) window.__simSkip(v); }, SKIP).catch(() => {})));
    }
  }
  let scr = { w: 1920, h: 1040 };
  const failBill = (b, step, e) => { const why = String(e && e.message || e).split('\n')[0].slice(0, 220); b.failed = step + ': ' + why; report.failed.push(b.label + ' — ' + step + ' — ' + why); console.log('    ✗ ' + b.label + ' · ' + step + ' · ' + why); };

  try {
    if (MODE === 'dining') await dining(); else await counter();
  } catch (e) {
    report.failed.push('The simulation stopped early: ' + String(e && e.stack || e).split('\n').slice(0, 3).join(' | '));
    console.log('\n  The simulation stopped early: ' + (e && e.message || e));
  }

  /* ---------------- the end ---------------- */
  for (const p of PAGES) { try { const pe = await p.page.evaluate(() => window.__simErrors || []); pe.forEach(m => { if (!/ResizeObserver/.test(m)) errors.push(p.name + ': ' + m); }); } catch (e) {} }
  const uniqE = [...new Set(errors)], un = Object.keys(report.unmatched);
  const sent = [...new Set(blocked)].filter(Boolean);
  console.log('\n===============================================================');
  console.log(' ' + (MODE === 'dining' ? 'DINING' : 'COUNTER') + ' simulation · ' + DATE);
  console.log('===============================================================');
  console.log(' Bills tried:            ' + report.tried);
  console.log(' Went through:           ' + report.ok);
  if (MODE === 'dining') console.log(' Steps on the phones:    ' + report.steps.kot + ' KOTs sent · ' + report.steps.due + ' bills printed (Due bill) · ' + report.steps.pay + ' payments');
  else console.log(' Steps on the till:      ' + report.steps.kot + ' bills rung up · ' + report.steps.pay + ' settled');
  console.log(' Failed:                 ' + report.failed.length); report.failed.forEach(f => console.log('    - ' + f));
  if (report.skipped.length) { console.log(' Left out:               ' + report.skipped.length); report.skipped.forEach(f => console.log('    - ' + f)); }
  console.log(' Dishes not found:       ' + un.length + (un.length ? ' name(s), ' + un.reduce((n, k) => n + report.unmatched[k], 0) + ' plate(s)' : ''));
  if (un.length) console.log('    ' + un.sort().map(k => k + ' ×' + report.unmatched[k]).join(' · '));
  console.log(' Money of these bills:   replayed ' + rs(report.sim) + '  ·  the real day ' + rs(report.real) + (report.real ? '  (' + (report.sim >= report.real ? '+' : '−') + rs(Math.abs(report.sim - report.real)) + ')' : ''));
  report.notes.forEach(n => console.log(' Note: ' + n));
  if (uniqE.length) { console.log(' Page errors:            ' + uniqE.length); uniqE.slice(0, 6).forEach(m => console.log('    - ' + m)); }
  console.log(' Nothing was written to Firebase. ' + (sent.length ? blocked.length + ' request(s) to outside addresses were refused (' + sent.slice(0, 6).join(', ') + ').' : 'No window asked for anything outside this computer.'));
  const green = report.failed.length === 0 && report.tried > 0;
  console.log('===============================================================');
  console.log(green ? ' DONE - every bill that was tried went through.' : ' NOT CLEAN - see "Failed" above.');
  console.log('===============================================================\n');
  try { await say((green ? '✅ Done — ' : '⚠ Finished with problems — ') + report.ok + ' of ' + report.tried + ' bills went through. ' + (HEADLESS ? '' : 'Windows close in ' + KEEP + ' s.'), PAGES.map(p => p.name)); } catch (e) {}
  if (!HEADLESS && KEEP) await sleep(KEEP * 1000);
  await browser.close().catch(() => {}); server.close();
  process.exit(green ? 0 : 1);

  /* =====================================================================================================
     DINING - the waiters, on the captain app
     ===================================================================================================== */
  async function dining() {
    /* who works today: one waiter per name on the day's dine-in bills; the three busiest get a phone */
    const cnt = {}; bills.forEach(b => { const n = b.waiter || 'WAITER'; b.waiter = n; cnt[n] = (cnt[n] || 0) + 1; });
    const names = Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a]);
    const crew = names.map((n, i) => ({ id: 'w' + (i + 1) + '-' + slug(n), name: title(n), role: /cashier/i.test(n) ? 'cashier' : 'waiter', raw: n }));
    const floorMan = { id: 'floor-screen', name: 'Floor screen', role: 'captain' };
    const CODE = '1111';   /* a made-up code for the pretend staff list; the real codes are never read */
    seed('crew', '_list', { people: crew.concat([floorMan]).map(p => ({ id: p.id, name: p.name, role: p.role })) });
    crew.concat([floorMan]).forEach(p => seed('crew', p.id, { name: p.name, role: p.role, code: CODE }));
    seed('settings', 'captain', { trial: false, printKot: false, printBill: false, cleanAfter: false, uxLog: false, menuSrc: 'pos', payDefault: 'cash' });
    seed('settings', 'pos_menu', buildPosMenu(all, Date.parse(DATE + 'T23:59:00+05:30') + 12 * 3600e3));   /* the whole day's dishes, so every bill's dish can be found */
    seed('settings', 'pos_edits', {});

    /* the windows */
    const COL = ['#2d7a3e', '#1d6f8f', '#8a4fb0'];
    const phones = [];
    for (let i = 0; i < Math.min(3, crew.length); i++) phones.push(Object.assign(await win('phone' + (i + 1), 'WAITER · ' + crew[i].name, COL[i], { captain: true, w: 390, h: 800 }), { person: crew[i], load: 0 }));
    const tablet = await win('floor', 'THE FLOOR · every table', '#a8580c', { captain: true, w: 1000, h: 800 });
    await tablet.page.goto(base + '/__sim/blank').catch(() => {});
    try { scr = await tablet.page.evaluate(() => ({ w: screen.availWidth, h: screen.availHeight })); } catch (e) {}
    if (!HEADLESS) {
      const ph = Math.max(560, Math.min(800, scr.h - 100)), pw = 390;
      for (const p of phones) { p.h = ph; await p.page.setViewportSize({ width: pw, height: ph }); }
      const used = phones.length * (pw + 16);
      tablet.w = Math.max(640, Math.min(1100, scr.w - used - 16)); tablet.h = ph; await tablet.page.setViewportSize({ width: tablet.w, height: ph });
      for (let i = 0; i < phones.length; i++) await place(phones[i], i * (pw + 16), 0);
      await place(tablet, Math.min(used, Math.max(0, scr.w - tablet.w - 16)), 0);
    }
    const phoneOf = {}; phones.forEach(p => { phoneOf[p.person.raw] = p; });
    const winFor = b => { if (phoneOf[b.waiter]) return phoneOf[b.waiter]; if (!b.win) { b.win = phones.slice().sort((x, y) => x.load - y.load)[0]; b.borrow = true; } return b.win; };
    bills.forEach(b => { const w = winFor(b); w.load++; });
    if (crew.length > phones.length) report.notes.push('The day had ' + crew.length + ' waiters; three phones are shown. Bills of ' + crew.slice(phones.length).map(c => c.name).join(', ') + ' were taken on the other phones.');

    /* sign in through the real login screen: name tile, then the keypad */
    const P = w => w.page;
    async function signIn(w, person) {
      await P(w).goto(base + '/captain.html');
      await P(w).locator('.person[data-id="' + person.id + '"]').click();
      for (const d of CODE) { await P(w).locator('.pad [data-k="' + d + '"]').click(); await pause(0.4); }
      await P(w).locator('.pad [data-k="go"]').click();
      await P(w).locator('[data-a="spall"]').click();           /* "Where are you working?" -> All halls */
      await P(w).locator('.tgrid .tb').first().waitFor();
    }
    await say('Opening the captain app on ' + phones.length + ' waiter phone' + (phones.length > 1 ? 's' : '') + ' and the floor screen. Nothing here touches the real shop.', PAGES.map(p => p.name));
    for (const p of phones) await signIn(p, p.person);
    await signIn(tablet, floorMan);
    await until(() => tablet.page.evaluate(() => Object.keys(window.CAPTAIN_MENU()).length > 0 && window.CAPTAIN.menuSrc === 'pos'), 'the menu on the phones');
    for (const p of phones) await until(() => p.page.evaluate(() => Object.keys(window.CAPTAIN_MENU()).length > 0 && window.CAPTAIN.menuSrc === 'pos'), 'the menu on ' + p.who);

    /* the tables, read off the floor screen */
    const TABLES = await tablet.page.evaluate(() => [].slice.call(document.querySelectorAll('.space')).reduce((out, sp) => {
      const h = sp.querySelector('h3'), name = h ? h.childNodes[0].textContent.trim() : '';
      sp.querySelectorAll('.tb[data-t]').forEach(b => { const tn = b.querySelector('.tn'); out.push({ id: b.dataset.t, name: tn ? tn.childNodes[0].textContent.trim() : b.dataset.t, space: name }); });
      return out; }, []));
    if (!TABLES.length) throw new Error('the floor screen shows no tables');
    const nz = s => String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    const busy = {};
    function pickTable(b) {
      const sec = nz(b.section), inSec = TABLES.filter(t => nz(t.space) === sec);
      const pool = inSec.length ? inSec : TABLES;
      const num = (String(b.table).match(/(\d+)\s*$/) || [])[1];
      const same = num && pool.filter(t => (t.name.match(/(\d+)\s*$/) || [])[1] === num && !busy[t.id])[0];
      return same || pool.filter(t => !busy[t.id])[0] || TABLES.filter(t => !busy[t.id])[0] || null;
    }
    const orderOf = b => b.oid && (MASTER.orders || {})[b.oid];
    const openAt = tid => Object.values(MASTER.orders || {}).filter(o => o.tableId === tid && o.status !== 'delivered' && o.status !== 'cancelled')[0];

    /* ---- the taps ---- */
    const state = w => P(w).evaluate(() => ({ v: window.CAPTAIN.view, scrim: !!document.getElementById('scrim'), typing: !!(document.activeElement && document.activeElement.id === 'q'), table: window.CAPTAIN.table }));
    const closeSheet = async w => { await P(w).locator('#scrim').click({ position: { x: 6, y: 6 }, timeout: 3000 }).catch(() => {}); await sleep(120); };   /* a tap outside the sheet */
    async function toFloor(w) {
      for (let i = 0; i < 12; i++) {
        const s = await state(w);
        if (s.scrim) { await closeSheet(w); continue; }
        if (s.v === 'floor') return;
        if (s.v === 'spaces') { await P(w).locator('[data-a="spall"]').click(); continue; }
        if (s.v === 'order') {
          const done = P(w).locator('[data-a="qdone"]');
          if (s.typing && await done.isVisible().catch(() => false)) { await done.click(); await sleep(150); continue; }
          if (s.typing) { await P(w).locator('#q').press('Escape').catch(() => {}); await sleep(150); }
          await P(w).locator('#dock .srow .back').click(); await sleep(150); continue;                    /* ‹ : menu -> bill -> tables, one step a tap */
        }
        await P(w).locator('.nav [data-v="floor"]').first().click().catch(() => {}); await sleep(150);
      }
      throw new Error('could not get back to the tables');
    }
    async function openTable(w, b, guests) {
      await toFloor(w);
      await P(w).locator('.tb[data-t="' + b.tid + '"]').click();
      await P(w).locator('.ohead').waitFor();
      await sleep(150);
      if (await P(w).locator('#scrim [data-gn]').count()) {                                                /* a free table asks: how many guests? */
        await pause();
        const g = P(w).locator('#scrim [data-gn="' + guests + '"]');
        if (guests && await g.count()) await g.click(); else await P(w).locator('#gSkip').click();
        await sleep(150);
      }
    }
    const resolve = (w, vn) => P(w).evaluate(n => { const M = window.CAPTAIN_MENU(); for (const id in M) { const x = M[id]; for (let i = 0; i < x.ch.length; i++) if (x.ch[i].vn === n) return { id, i, name: x.name, label: x.ch[i].label || '', price: x.ch[i].price }; } return null; }, vn);
    async function typeQ(w, text) {
      const q = P(w).locator('#q');
      await q.fill('');
      if (KEYMS) await q.pressSequentially(text, { delay: KEYMS }); else await q.fill(text);
    }
    async function addItems(w, b, items) {
      if (!await P(w).locator('#q').count()) await P(w).locator('#dock [data-a="omode"][data-m="search"]').click();   /* "Search to add dishes" */
      await P(w).locator('#q').waitFor();
      let added = 0;
      for (const it of items) {
        const x = await resolve(w, it.n);
        if (!x) { report.unmatched[it.n] = (report.unmatched[it.n] || 0) + it.q; continue; }
        const sz = { Qtr: 'qtr', Half: 'half', Full: 'full' }[x.label] || '';
        const words = x.name.toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
        const btn = P(w).locator('#sres [data-a="add"][data-id="' + x.id + '"][data-i="' + x.i + '"]');
        let found = false;
        for (const text of [words + (sz ? ' ' + sz : ''), words, words.split(' ').slice(0, 2).join(' ')]) {
          await typeQ(w, text); await sleep(80);
          if (await btn.count()) { found = true; break; }
        }
        if (!found) { report.unmatched[it.n] = (report.unmatched[it.n] || 0) + it.q; report.notes.push('The search on the phone did not show "' + it.n + '" in its first results.'); continue; }
        for (let n = 0; n < it.q; n++) { await btn.click(); await pause(it.q > 3 ? 0.35 : 0.7); }
        it.simPrice = x.price; added += it.q;
        await pause(0.5);
      }
      const done = P(w).locator('[data-a="qdone"]');
      if (await done.isVisible().catch(() => false)) { await done.click(); await sleep(150); }                    /* Done: the keyboard drops, the bill tray comes back */
      return added;
    }
    async function doKot(ev) {
      const b = ev.b, w = winFor(b), first = !b.oid;
      if (first) {
        const t = pickTable(b); if (!t) throw new Error('every table was busy at ' + clock(ev.t));
        b.tid = t.id; b.tname = t.name; busy[t.id] = b;
      }
      const who = w.person.name + (b.borrow ? ' (for ' + title(b.waiter) + ')' : '');
      await say(who + ' · table ' + b.tname + ' · ' + listItems(ev.items) + (first ? ' → kitchen' : ' → kitchen (add-on, KOT ' + ev.round + ')'), [w.name, 'floor']);
      const guests = b.pax > 0 ? Math.min(12, b.pax) : Math.max(1, Math.min(6, Math.round(b.total / 350)));
      await openTable(w, b, guests);
      const before = orderOf(b) ? (orderOf(b).kotN || 1) : 0;
      const n = await addItems(w, b, ev.items);
      if (!n) throw new Error('none of its dishes could be added');
      await pause();
      await P(w).locator('#dock .ordbar [data-a="kot"]').click();                                               /* Send KOT */
      await until(() => { const o = orderOf(b) || openAt(b.tid); if (o && (o.kotN || 1) > before) { b.oid = o.id; return true; } }, 'the KOT to reach the store');
      report.steps.kot++;
      await pause(1.5);
      await toFloor(w);
    }
    async function doDue(ev) {
      const b = ev.b, w = winFor(b), o = orderOf(b); if (!o || o.dueAt) return;
      await say(w.person.name + ' · table ' + b.tname + ' asks for the bill · ' + rs(o.total) + ' → Due bill', [w.name, 'floor']);
      await openTable(w, b);
      await P(w).locator('#dock [data-a="due"]').first().click();
      await until(() => orderOf(b).dueAt, 'the bill to be marked printed');
      report.steps.due++;
      await P(w).locator('#payBody').waitFor().catch(() => {});                                                  /* the pay sheet opens by itself; the guest is not paying yet */
      await pause(1.5);
      await toFloor(w);
    }
    async function keys(w, n) { for (const c of String(n)) { await P(w).locator('#payBody .kpad [data-k="' + c + '"]').click(); await pause(0.3); } }
    async function doPay(ev) {
      const b = ev.b, w = winFor(b); let o = orderOf(b);
      if (!o) throw new Error('the bill was never opened');
      let mode = b.payMode === 'multi' || b.payMode === 'split' ? 'split' : b.payMode === 'card' ? 'card' : b.payMode === 'upi' ? 'upi' : 'cash';
      const off = b.total > 0 && o.total > b.total ? Math.round(o.total - b.total) : 0;                           /* the real bill was cut: an offer or a round-off */
      const pay = o.total - off;
      let cashPart = Math.round(Math.min(b.cash, pay));
      if (mode === 'split' && !(cashPart > 0 && cashPart < pay)) mode = b.card >= b.cash ? 'card' : 'cash';
      const word = { cash: 'cash', card: 'card', upi: 'UPI', split: 'cash ' + rs(cashPart) + ' + card ' + rs(pay - cashPart) }[mode];
      await say(w.person.name + ' · table ' + b.tname + ' pays ' + rs(pay) + ' · ' + word + (off ? ' · ' + rs(off) + ' off, as on the real bill' : ''), [w.name, 'floor']);
      await openTable(w, b);
      await P(w).locator('#dock [data-a="' + (o.dueAt ? 'pay' : 'due') + '"]').first().click();                  /* never billed: Due bill prints it and opens Pay */
      await P(w).locator('#payBody').waitFor();
      await pause();
      if (off) {
        await P(w).locator('#payBody [data-pf="disc"]').click(); await pause(0.5);
        await keys(w, off);
        await P(w).locator('#payBody [data-kdone]').click(); await pause(0.6);
      }
      await P(w).locator('#payBody [data-pm="' + mode + '"]').click(); await pause(0.8);
      if (mode === 'cash') { await P(w).locator('#payBody .quick [data-qv]').first().click(); await pause(0.8); }  /* the "Exact" note */
      if (mode === 'split') {
        await keys(w, cashPart);                                                                                  /* Cash part on the keypad */
        await P(w).locator('#payBody [data-pf="sp2"]').click(); await pause(0.5);                                 /* Card takes the rest */
        await P(w).locator('#payBody [data-qrest]').click(); await pause(0.6);
      }
      await P(w).locator('#pGo').click();
      if (mode === 'upi') { await pause(); await P(w).locator('#pGo').click(); }                                  /* UPI asks twice: "has it arrived?" */
      await until(() => orderOf(b).paid === true, 'the payment to be saved');
      o = orderOf(b);
      report.steps.pay++;
      b.simTotal = o.paidAmt != null ? o.paidAmt : o.total;
      delete busy[b.tid]; b.done = true;
      await pause(1.5);
      await toFloor(w);
    }

    /* ---- the day ---- */
    await say('The day starts: ' + bills.length + ' dine-in bills of ' + DATE + ', first at ' + clock(EV[0].t) + '.', PAGES.map(p => p.name));
    await pause(3);
    for (const ev of EV) {
      const b = ev.b; if (b.failed) continue;
      const what = ev.k === 'kot' ? listItems(ev.items, 2) : ev.k === 'due' ? 'a bill to print' : 'a payment';
      await waitFor(ev.t, what);
      if (!b.started) { b.started = true; report.tried++; }
      try { if (ev.k === 'kot') await doKot(ev); else if (ev.k === 'due') await doDue(ev); else await doPay(ev); }
      catch (e) {
        failBill(b, ev.k === 'kot' ? 'KOT ' + ev.round : ev.k === 'due' ? 'Due bill' : 'Pay', e);
        if (DEBUG) await winFor(b).page.screenshot({ path: path.join(process.env.TEMP || '.', 'daysim-fail-' + b.no + '.png') }).catch(() => {});
        await toFloor(winFor(b)).catch(() => {});
      }
    }
    bills.forEach(b => {
      if (!b.started || b.failed) return;
      const o = orderOf(b);
      if (b.status === 'settled' ? b.done : !!o) { report.ok++; report.real += b.total || 0; report.sim += b.simTotal != null ? b.simTotal : (o ? o.total : 0); }
      else failBill(b, 'end of the day', 'the bill was not finished');
    });
    const openLeft = bills.filter(b => b.started && !b.failed && b.status !== 'settled').length;
    if (openLeft) report.notes.push(openLeft + ' bill(s) were still open in the real day log, so their tables stay open here too.');
  }

  /* =====================================================================================================
     COUNTER - the cashier, on the till
     ===================================================================================================== */
  async function counter() {
    /* the menu the website is serving today (read only). Without it the till shows the menu file in the repo. */
    const shop = { orders: {}, riders: {}, customers: {}, verify: {}, pings: {}, menus: {}, crowd: {}, settings: {}, prints: {}, pos: {}, seq: 100 };
    let menuNote = 'the menu file in the repo (menu-data.js)';
    if (MENU_SRC !== 'file') {
      try {
        const act = await readDoc('menus/active');
        if (act && act.id) { const m = await readDoc('menus/' + act.id), lay = await readDoc('menus/layout');
          if (m && m.json) { shop.menus.active = { id: act.id, at: act.at || 0 }; shop.menus[act.id] = { id: act.id, name: m.name || act.id, at: m.at || 0, json: m.json }; if (lay) shop.menus.layout = lay;
            menuNote = 'the menu the website serves today ("' + (m.name || act.id) + '", read once, not changed)'; } }
      } catch (e) { menuNote += ' (today\'s website menu could not be read: ' + String(e && e.message || e).slice(0, 80) + ')'; }
    }
    report.notes.push('The till showed ' + menuNote + '.');
    const till = await win('till', 'CASHIER · the counter', '#1d6f8f', { w: 1280, h: 860, admin: true, shop: JSON.stringify(shop) });
    const pg = till.page;
    await pg.goto(base + '/__sim/blank').catch(() => {});
    if (!HEADLESS) { try { scr = await pg.evaluate(() => ({ w: screen.availWidth, h: screen.availHeight })); } catch (e) {}
      till.w = Math.min(1280, scr.w - 16); till.h = Math.min(860, scr.h - 100); await pg.setViewportSize({ width: till.w, height: till.h }); await place(till, 0, 0); }
    await pg.goto(base + '/index.html#/admin/pos', { waitUntil: 'load' });
    await pg.locator('#posFind').waitFor({ timeout: 20000 });
    await sleep(800);
    await say('The counter is open. ' + bills.length + ' counter and delivery bills of ' + DATE + ', first at ' + clock(EV[0].t) + '. Nothing here touches the real shop.', 'till');
    await pause(3);

    const orders = () => pg.evaluate(() => window.SHOP.store.orders().map(o => ({ id: o.id, token: o.token, total: o.total, paid: !!o.paid, status: o.status, source: o.source, mode: o.mode, n: (o.lines || []).reduce((a, l) => a + l.q, 0) })));
    const cssq = s => String(s).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    const tiles = () => pg.evaluate(() => [].slice.call(document.querySelectorAll('#posGrid .postile[data-pos]')).map(b => { const p = b.dataset.pos.split('|'), card = b.closest('.posdish'), nm = card ? card.querySelector('.pdn b') : b.querySelector('b');
      return { pos: b.dataset.pos, name: nm ? nm.textContent.trim() : '', label: p.slice(1, -1).join('|'), price: +p[p.length - 1] }; }));
    const KNOWN = {};   /* day-log name -> { q: what to type, pos: the tile } or null */
    async function typeFind(text) { const f = pg.locator('#posFind'); await f.fill(''); if (KEYMS) await f.pressSequentially(text, { delay: KEYMS }); else await f.fill(text); await sleep(120); }
    async function findDish(vn) {
      if (vn in KNOWN) { if (KNOWN[vn]) await typeFind(KNOWN[vn].q); return KNOWN[vn]; }
      for (const q of searchWords(vn)) {
        await typeFind(q);
        const hit = (await tiles()).filter(t => sameDish(vn, t))[0];
        if (hit) return (KNOWN[vn] = { q, pos: hit.pos, name: hit.name, label: hit.label, price: hit.price });
      }
      return (KNOWN[vn] = null);
    }
    async function ring(ev) {
      const b = ev.b, mode = b.delivery ? 'delivery' : 'takeaway';
      await say('Cashier · ' + (b.delivery ? 'home delivery' : 'takeaway') + ' · ' + listItems(ev.items), 'till');
      const exit = pg.locator('#posExit'); if (await exit.isVisible().catch(() => false)) { await exit.click(); await sleep(150); }   /* a bill left on the till from before */
      await pg.locator('#posMode [data-mode="' + mode + '"]').click(); await pause();
      if (b.delivery) {   /* a delivery needs a number and an address: made-up ones, never the customer's own */
        await pg.locator('#poPhone').fill('9000000000'); await pause(0.4);
        await pg.locator('#poAddr').fill('Home delivery (simulation)'); await pause(0.4);
      }
      const missing = []; let lines = 0, want = 0;
      for (const it of ev.items) {
        const m = await findDish(it.n);
        if (!m) { missing.push(it.n); report.unmatched[it.n] = (report.unmatched[it.n] || 0) + it.q;
          await say('Cashier · "' + title(it.n) + '" is not on the website menu — left off this bill', 'till'); await pause(1.2); continue; }
        const tile = pg.locator('#posGrid .postile[data-pos="' + cssq(m.pos) + '"]');
        for (let n = 0; n < it.q; n++) { await tile.click(); await pause(it.q > 3 ? 0.35 : 0.7); }
        lines++; want += it.q; b.partTotal = (b.partTotal || 0) + it.q * it.p;
        await pause(0.4);
      }
      await pg.locator('#posFind').fill(''); await sleep(100);
      b.missing = missing;
      if (!lines) { b.skipped = true; report.skipped.push(b.label + ' — none of its dishes are on the website menu (' + missing.join(', ') + ')'); return; }
      const before = (await orders()).map(o => o.id);
      await pause();
      await pg.locator('#posGo').click();                                                                        /* Send KOT */
      const o = await until(async () => (await orders()).filter(x => before.indexOf(x.id) < 0 && x.source === 'counter')[0], 'the bill to be saved');
      if (o.n !== want) throw new Error('the till has ' + o.n + ' plates, the bill needs ' + want);
      b.oid = o.id; b.simToken = o.token; b.simTotal = o.total;
      report.steps.kot++;
      await say('Cashier · token ' + o.token + ' · ' + rs(o.total) + ' sent to the kitchen' + (missing.length ? ' (' + missing.length + ' dish' + (missing.length > 1 ? 'es' : '') + ' not on the menu)' : ''), 'till');
      await pause(1.5);
    }
    async function settle(ev) {
      const b = ev.b; if (!b.oid) return;
      let mode = b.payMode === 'multi' || b.payMode === 'split' ? 'split' : b.payMode === 'card' ? 'card' : b.payMode === 'upi' ? 'upi' : 'cash';
      const tot = b.simTotal, cashPart = Math.round(Math.min(b.cash, tot));
      if (mode === 'split' && !(cashPart > 0 && cashPart < tot)) mode = b.card >= b.cash ? 'card' : 'cash';
      await say('Cashier · token ' + b.simToken + ' comes to pay · ' + rs(tot) + ' · ' + { cash: 'cash', card: 'card', upi: 'UPI', split: 'cash ' + rs(cashPart) + ' + card' }[mode], 'till');
      await pg.locator('#posPay').click();                                                                       /* 💰 Pay a bill */
      await pg.locator('#ppyQ').waitFor(); await pause(0.6);
      await pg.locator('#ppyQ').fill(String(b.simToken)); await pause(0.8);
      await pg.locator('#posPaySheet [data-ppy="pay|' + cssq(b.oid) + '"]').click();                             /* Take ₹ */
      await pg.locator('#settleSheet').waitFor(); await pause(0.8);
      await pg.locator('#settleSheet [data-tmode="' + mode + '"]').click(); await pause(0.6);
      if (mode === 'cash') { await pg.locator('#settleSheet [data-tnote]').first().click(); await pause(0.6); }   /* the "Exact" note */
      if (mode === 'split') { await pg.locator('#tnA').fill(String(cashPart)); await pg.locator('#tnA').dispatchEvent('change'); await pause(0.4);
        await pg.locator('#tnBmode').selectOption('card'); await pause(0.6); }
      await pg.locator('#stGo').click();
      await until(async () => ((await orders()).filter(x => x.id === b.oid)[0] || {}).paid, 'the payment to be saved');
      report.steps.pay++; b.done = true;
      await pause(1.2);
      const x = pg.locator('#ppyX'); if (await x.isVisible().catch(() => false)) { await x.click(); await sleep(150); }
    }
    async function tidy() {   /* after a failed step: close whatever is open, clear the ticket */
      for (const sel of ['#stX', '#ppyX', '#pbClose']) { const x = pg.locator(sel); if (await x.isVisible().catch(() => false)) { await x.click().catch(() => {}); await sleep(120); } }
      await pg.locator('#posFind').fill('').catch(() => {});
      for (let i = 0; i < 40 && await pg.locator('#posTicket [data-less]').count(); i++) await pg.locator('#posTicket [data-less]').first().click().catch(() => {});
    }
    for (const ev of EV) {
      const b = ev.b; if (b.failed || b.skipped) continue;
      await waitFor(ev.t, ev.k === 'ring' ? listItems(ev.items, 2) : 'a payment');
      if (!b.started) { b.started = true; report.tried++; }
      try { if (ev.k === 'ring') await ring(ev); else await settle(ev); }
      catch (e) {
        failBill(b, ev.k === 'ring' ? 'ringing it up' : 'settling', e);
        if (DEBUG) await pg.screenshot({ path: path.join(process.env.TEMP || '.', 'daysim-fail-' + b.no + '.png') }).catch(() => {});
        await tidy().catch(() => {});
      }
    }
    bills.forEach(b => {
      if (!b.started || b.failed) return;
      if (b.skipped) { report.tried--; return; }   /* nothing on the menu to ring up: listed under "Left out" */
      if (b.status === 'settled' ? b.done : !!b.oid) { report.ok++; report.real += b.total || 0; report.sim += b.simTotal || 0; }
      else failBill(b, 'end of the day', 'the bill was not finished');
    });
    const short = bills.filter(b => b.oid && b.missing && b.missing.length).length;
    if (short) report.notes.push(short + ' bill(s) went through without one or more dishes that are not on the website menu, so the replayed money is lower for those.');
    report.notes.push('The till charges the website menu\'s prices and has no bill discount, so small differences from the real day are expected.');
  }
})().catch(e => { console.error('\nThe simulation could not start: ' + (e && e.stack || e)); process.exit(1); });
