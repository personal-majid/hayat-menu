/* THE DELIVERY SIMULATION - a test you can WATCH.

   Six real browser windows, side by side:
     customer's phone · office board · office map · kitchen screen · rider 1 · rider 2
   One story, at 10x speed:
     1. one order: customer orders -> office accepts -> kitchen screen (by itself) -> kitchen taps Ready
        -> a rider is picked (by itself) -> fake GPS rides the road -> delivered, cash taken
     2. rush hour: six orders close together, three in one locality, two in another, one far away
        -> the app groups them into trips, nearest drop first
   Exit 0 = ALL GREEN.

   NOTHING here touches Firebase. The server below hands the pages a config with no Firebase in it,
   so shop.js runs on its browser-only store; every window is its own "phone" (own storage), and this
   file plays the cloud: each write a page makes is passed to the other pages, field by field.
   Requests to Google / Firebase hosts are refused as well, in case a page ever asks.

   Run:  node tests/delivery-sim.js        (or double-click tests\DELIVERY-SIM.bat)
   Env:  SPEED=10 (how many times faster than life) · KEEP=20 (seconds the windows stay open at the end)
         HEADLESS=1 (no windows, for a quick check) · PW_CHROMIUM=path to a chromium if needed */
const { chromium } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SPEED = Math.max(1, +process.env.SPEED || 10);
const KEEP = process.env.KEEP != null ? +process.env.KEEP : 20;
const HEADLESS = !!process.env.HEADLESS;
const KEY = 'hayat_shop_v1';
const T0 = Date.now();
const BASE = (() => { const d = new Date(); d.setHours(19, 30, 0, 0); return d.getTime(); })();   // the story starts at 7:30 pm
const simNow = () => BASE + (Date.now() - T0) * SPEED;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const simMin = m => sleep(m * 60000 / SPEED);          // wait m minutes of restaurant time
const beat = (s = 2.5) => sleep(s * 1000);             // a pause for the person watching (real seconds)

const fail = [], notes = [];
process.on('unhandledRejection', e => { console.log('  (a step failed in the background: ' + String(e && e.message || e).split(String.fromCharCode(10))[0] + ')'); });
function check(name, cond, extra) {
  console.log((cond ? '  PASS  ' : '  FAIL  ') + name + (cond ? '' : '   <- ' + (extra == null ? '' : extra)));
  if (!cond) fail.push(name);
}
const log = t => console.log('\n' + new Date(simNow()).toTimeString().slice(0, 5) + '  ' + t);

/* ---------------- the cloud: one store, every window ---------------- */
const MASTER = { seq: 100 };
function applyOps(state, ops) {
  for (const o of ops) {
    if (o.c === 'seq') { state.seq = o.v; continue; }
    const col = state[o.c] = state[o.c] || {};
    if (o.f === '-') delete col[o.id];
    else if (o.f === '*') col[o.id] = o.v;
    else { const d = col[o.id] = col[o.id] || { id: o.id }; if (o.del) delete d[o.f]; else d[o.f] = o.v; }
  }
}
const PAGES = [];   // {name, page}
function broadcast(ops, from) {
  const json = JSON.stringify(ops);
  for (const p of PAGES) if (p.page !== from && !p.page.isClosed())
    p.page.evaluate(j => { if (window.__simApply) window.__simApply(j); }, json).catch(() => {});
}
function push(ops, from) { applyOps(MASTER, ops); broadcast(ops, from); }
const order = id => (MASTER.orders || {})[id];
const orders = () => Object.values(MASTER.orders || {});
async function until(fn, what, ms = 120000) {
  const t = Date.now();
  while (Date.now() - t < ms) { let v; try { v = await fn(); } catch (e) {} if (v) return v; await sleep(150); }
  throw new Error('waited too long for: ' + what);
}

/* ---------------- the server: the repo as it sits on disk ---------------- */
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.webmanifest': 'application/manifest+json', '.mp4': 'video/mp4', '.ico': 'image/x-icon' };
const KDS_STUB = fs.readFileSync(path.join(__dirname, 'delivery-sim-kitchen-stub.js'), 'utf8');
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  if (p === '/__sim/blank') { res.writeHead(200, { 'Content-Type': 'text/html' }); res.end('<!doctype html><title>Hayat simulation</title>'); return; }
  if (p === '/__sim/state') { res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(MASTER)); return; }
  if (p === '/hayat-auth.js') { res.writeHead(200, { 'Content-Type': 'application/javascript' }); res.end(KDS_STUB); return; }   // the kitchen screen's door to Firestore -> the fake store
  const f = path.join(ROOT, p);
  if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); res.end('nope'); return; }
  let body = fs.readFileSync(f);
  if (p === '/index.html' || p === '/config.js') {   // no Firebase project = shop.js stays on its browser-only store
    const txt = body.toString('utf8'), cut = txt.replace(/projectId:\s*"h-menu"/g, 'projectId: ""');
    if (cut === txt) { console.error('Could not take the Firebase project out of ' + p + ' - stopping so nothing reaches the live shop.'); process.exit(2); }
    body = Buffer.from(cut, 'utf8');
  }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); res.end(body);
});

/* ---------------- what every window gets before its page runs ---------------- */
function initScript(a) {
  if (location.protocol !== 'http:') return;
  // the restaurant's clock, running fast
  const RD = Date, now = () => a.BASE + (RD.now() - a.T0) * a.SPEED;
  class SimDate extends RD { constructor(...x) { if (x.length) super(...x); else super(now()); } static now() { return now(); } }
  window.Date = SimDate;
  const si = window.setInterval;
  window.setInterval = (f, ms, ...x) => si(f, ms >= 1000 ? Math.max(250, ms / a.SPEED) : ms, ...x);   // "every 5 seconds" is restaurant time too
  window.open = () => null;                                   // WhatsApp links stay shut
  try { window.Notification = { permission: 'denied', requestPermission: () => Promise.resolve('denied') }; } catch (e) {}
  if (navigator.serviceWorker) navigator.serviceWorker.register = () => Promise.reject(new Error('off in the simulation'));
  window.__posNoTour = true;
  window.__simErrors = [];
  window.addEventListener('error', e => window.__simErrors.push(String(e.message)));

  // this window's name, and what is happening, along the bottom
  const bar = () => {
    let b = document.getElementById('simbar'); if (b) return b;
    b = document.createElement('div'); b.id = 'simbar';
    b.style.cssText = 'position:fixed;left:0;right:0;bottom:0;z-index:2147483647;pointer-events:none;display:flex;gap:10px;align-items:center;' +
      'padding:8px 12px;background:rgba(20,22,30,.93);color:#fff;font:600 14px/1.3 system-ui,Segoe UI,sans-serif;box-shadow:0 -4px 18px rgba(0,0,0,.35)';
    b.innerHTML = '<span id="simwho" style="flex:none;padding:3px 9px;border-radius:999px;background:' + a.colour + ';font-weight:800;font-size:12px;letter-spacing:.04em"></span>' +
      '<span id="simtxt" style="flex:1"></span><span id="simclk" style="flex:none;opacity:.75;font-variant-numeric:tabular-nums"></span>';
    document.documentElement.appendChild(b);
    b.querySelector('#simwho').textContent = a.who;
    si(() => { const c = document.getElementById('simclk'); if (c) c.textContent = new Date().toTimeString().slice(0, 5) + '  ·  ' + a.SPEED + '× speed'; }, 300);
    return b;
  };
  window.__cap = (t, here) => {
    const go = () => { const b = bar(); b.querySelector('#simtxt').textContent = t || ''; b.style.background = here ? 'rgba(176,60,20,.96)' : 'rgba(20,22,30,.93)';
      document.documentElement.style.outline = here ? '5px solid #ff7a1a' : ''; document.documentElement.style.outlineOffset = '-5px'; };
    if (document.documentElement) go(); else document.addEventListener('DOMContentLoaded', go);
  };
  document.addEventListener('DOMContentLoaded', () => { bar(); if (window.__capNow) window.__cap(window.__capNow[0], window.__capNow[1]); });

  if (a.kitchen) return;      // the kitchen screen talks through its own stub (hayat-auth.js)

  // ---- the browser-only store of shop.js, joined to the others ----
  const COLLS = ['orders', 'riders', 'settings', 'verify', 'pings', 'menus', 'crowd', 'prints', 'pos'];
  const rawSet = Storage.prototype.setItem, same = (x, y) => JSON.stringify(x) === JSON.stringify(y);
  const apply = (state, ops) => { for (const o of ops) {
    if (o.c === 'seq') { state.seq = o.v; continue; }
    const col = state[o.c] = state[o.c] || {};
    if (o.f === '-') delete col[o.id]; else if (o.f === '*') col[o.id] = o.v;
    else { const d = col[o.id] = col[o.id] || { id: o.id }; if (o.del) delete d[o.f]; else d[o.f] = o.v; } } };
  let base = {};
  try {   // start from what the cloud holds right now (a reload must not bring back an old copy)
    const x = new XMLHttpRequest(); x.open('GET', '/__sim/state', false); x.send();
    const m = JSON.parse(x.responseText); COLLS.forEach(c => { base[c] = m[c] || {}; }); base.seq = m.seq || 100;
    rawSet.call(localStorage, a.KEY, JSON.stringify(base));
  } catch (e) { base = {}; }
  Storage.prototype.setItem = function (k, v) {
    rawSet.call(this, k, v);
    if (k !== a.KEY || this !== localStorage) return;
    let nb; try { nb = JSON.parse(v); } catch (e) { return; }
    const ops = [];
    for (const c of COLLS) { const A = base[c] || {}, B = nb[c] || {};
      for (const id in B) { if (!A[id]) { ops.push({ c, id, f: '*', v: B[id] }); continue; }
        const keys = new Set(Object.keys(A[id]).concat(Object.keys(B[id])));
        keys.forEach(f => { if (!same(A[id][f], B[id][f])) ops.push(B[id][f] === undefined ? { c, id, f, del: 1 } : { c, id, f, v: B[id][f] }); }); }
      for (const id in A) if (!(id in B)) ops.push({ c, id, f: '-' }); }
    if ((base.seq || 0) !== (nb.seq || 0)) ops.push({ c: 'seq', v: nb.seq });
    base = nb;
    if (ops.length) window.__simPush(JSON.stringify(ops));
  };
  window.__simApply = json => {
    const ops = JSON.parse(json).filter(o => o.c === 'seq' || COLLS.indexOf(o.c) >= 0); if (!ops.length) return;
    let cur; try { cur = JSON.parse(localStorage.getItem(a.KEY)) || {}; } catch (e) { cur = {}; }
    apply(cur, ops); apply(base, JSON.parse(JSON.stringify(ops)));
    rawSet.call(localStorage, a.KEY, JSON.stringify(cur));
    window.dispatchEvent(new StorageEvent('storage', { key: a.KEY }));    // shop.js re-reads, exactly as it does for another tab
  };
}

/* ---------------- roads ---------------- */
const km = (a, b) => { const R = 6371, r = Math.PI / 180, dLa = (b.lat - a.lat) * r, dLn = (b.lng - a.lng) * r;
  const x = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLn / 2) ** 2; return R * 2 * Math.atan2(Math.sqrt(x), Math.sqrt(1 - x)); };
let ROADS = 'real roads (OpenStreetMap routing)';
async function road(from, to) {
  try {   // a real road, from the same free routing service the app itself uses
    const u = 'https://router.project-osrm.org/route/v1/driving/' + from.lng + ',' + from.lat + ';' + to.lng + ',' + to.lat + '?overview=full&geometries=geojson';
    const r = await fetch(u, { signal: AbortSignal.timeout(7000) }); const j = await r.json();
    const pts = j.routes[0].geometry.coordinates.map(c => ({ lat: c[1], lng: c[0] }));
    if (pts.length > 1) return [from].concat(pts, [to]);
  } catch (e) {}
  ROADS = 'made-up streets (the routing service did not answer)';
  const mid = { lat: from.lat, lng: to.lng }, out = [from];       // no answer: two straight streets and a corner
  for (let i = 1; i <= 8; i++) out.push({ lat: from.lat + (mid.lat - from.lat) * i / 8, lng: from.lng + (mid.lng - from.lng) * i / 8 });
  for (let i = 1; i <= 8; i++) out.push({ lat: mid.lat + (to.lat - mid.lat) * i / 8, lng: mid.lng + (to.lng - mid.lng) * i / 8 });
  return out;
}

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = 'http://127.0.0.1:' + server.address().port;
  // the test browser first; if it will not start on this PC, the Chrome or Edge already installed (a clean empty profile, not your own)
  const args = ['--mute-audio', '--window-position=0,0', '--disable-infobars'];
  const ways = process.env.PW_CHROMIUM ? [{ executablePath: process.env.PW_CHROMIUM }] : [{}, { channel: 'chrome' }, { channel: 'msedge' }];
  let browser = null, why = null;
  for (const w of ways) { try { browser = await chromium.launch(Object.assign({ headless: HEADLESS, args }, w)); if (w.channel) console.log('(using the ' + (w.channel === 'chrome' ? 'Chrome' : 'Edge') + ' on this PC, with an empty profile)'); break; } catch (e) { why = why || e; } }
  if (!browser) throw why;
  const errors = [], blocked = [];

  async function win(name, who, colour, opts = {}) {
    const ctx = await browser.newContext({ viewport: HEADLESS ? { width: opts.w || 420, height: opts.h || 760 } : null, serviceWorkers: 'block',
      permissions: ['geolocation'], geolocation: { latitude: 11.0065785, longitude: 76.1270507, accuracy: 8 } });
    await ctx.exposeBinding('__simPush', ({ page }, json) => push(JSON.parse(json), page));
    await ctx.addInitScript(initScript, { T0, BASE, SPEED, KEY, who, colour, kitchen: !!opts.kitchen });
    if (opts.init) await ctx.addInitScript(opts.init);
    await ctx.route('**/*', route => {   // belt and braces: nothing may reach Google / Firebase / WhatsApp
      let h = ''; try { h = new URL(route.request().url()).hostname; } catch (e) {}
      if (/(^|\.)(googleapis\.com|gstatic\.com|firebaseio\.com|firebaseapp\.com|firebase\.google\.com|google\.com|wa\.me|whatsapp\.com)$/.test(h) && !/^fonts\./.test(h)) { blocked.push(h); return route.abort(); }
      return route.continue();
    });
    const page = await ctx.newPage();
    page.on('pageerror', e => errors.push(name + ': ' + String(e)));
    page.on('dialog', d => { if (process.env.DEBUG) console.log('   [' + name + ' dialog] ' + d.message()); d.accept().catch(() => {}); });
    if (process.env.DEBUG) page.on('console', m => { if (m.type() === 'warning' || m.type() === 'error') console.log('   [' + name + ' ' + m.type() + '] ' + m.text().slice(0, 300)); });
    if (process.env.DEBUG) page.on('pageerror', e => console.log('   [' + name + ' pageerror] ' + (e.stack || e).toString().slice(0, 900)));
    const w = { name, who, ctx, page };
    PAGES.push(w);
    return w;
  }
  async function place(w, box) {
    if (HEADLESS) return;
    try { const s = await w.ctx.newCDPSession(w.page); const { windowId } = await s.send('Browser.getWindowForTarget');
      await s.send('Browser.setWindowBounds', { windowId, bounds: { windowState: 'normal' } });
      await s.send('Browser.setWindowBounds', { windowId, bounds: { left: box.x, top: box.y, width: box.w, height: box.h } }); } catch (e) {}
  }
  const say = async (text, here) => {
    log(text);
    await Promise.all(PAGES.map(p => p.page.evaluate(([t, h]) => { window.__capNow = [t, h]; if (window.__cap) window.__cap(t, h); },
      [text, !!here && [].concat(here).indexOf(p.name) >= 0]).catch(() => {})));
  };

  /* ---------------- the cast ---------------- */
  const SHOP = { lat: 11.0065785, lng: 76.1270507 };
  const at = (north, east) => ({ lat: +(SHOP.lat + north / 111.2).toFixed(6), lng: +(SHOP.lng + east / (111.2 * Math.cos(SHOP.lat * Math.PI / 180))).toFixed(6) });   // km north / east of the shop
  const HOMES = {
    aysha:   at(0.95, 0.70),                                   // the customer we watch
    // locality A - north-east, three houses a few hundred metres apart
    anas:    at(1.45, 1.20), fathima: at(1.62, 1.38), nihal: at(1.30, 1.42),
    // locality B - south-west, two houses
    jaseel:  at(-1.20, -1.05), sana: at(-1.38, -0.86),
    // on its own, to the east
    rahim:   at(-0.15, 2.30)
  };
  const R1 = { id: '9000000001', name: 'Rafi', phone: '9000000001', code: '111111' };
  const R2 = { id: '9000000002', name: 'Shameer', phone: '9000000002', code: '222222' };
  applyOps(MASTER, [R1, R2].map(r => ({ c: 'riders', id: r.id, f: '*', v: Object.assign({ uid: null, claimedAt: simNow(), avail: true, seen: simNow(), lat: SHOP.lat, lng: SHOP.lng, at: simNow() }, r) })));
  applyOps(MASTER, [{ c: 'settings', id: 'dispatch', f: '*', v: { id: 'dispatch', kitchen: true, assign: false, group: true, km: 0.8, wait: 4, max: 3 } }]);

  /* ---------------- the windows ---------------- */
  const admin = () => { try { sessionStorage.setItem('hayat_admin', '1'); } catch (e) {} };
  const cust = await win('customer', "CUSTOMER'S PHONE · Aysha", '#b0308f', { w: 430, h: 800 });
  const board = await win('board', 'OFFICE · orders board', '#1d6f8f', { w: 900, h: 700, init: () => { try { sessionStorage.setItem('hayat_admin', '1'); localStorage.setItem('hayat_adview', 'board'); } catch (e) {} } });
  const map = await win('map', 'OFFICE · live map', '#1d6f8f', { w: 900, h: 700, init: () => { try { sessionStorage.setItem('hayat_admin', '1'); localStorage.setItem('hayat_adview', 'map'); } catch (e) {} } });
  const kds = await win('kitchen', 'KITCHEN SCREEN', '#a8580c', { w: 900, h: 600, kitchen: true,
    init: () => { try { localStorage.setItem('kds-cfg', JSON.stringify({ screen: 'mandi', sound: false, theme: 'light',
      custom: { mandi: ['mandi', 'grill', 'bread', 'meals', 'juice', 'tea', 'shawaya', 'fish', 'gravy'] } })); } catch (e) {} } });   // one tablet showing every station
  const rid1 = await win('rider1', 'RIDER 1 · Rafi', '#2d7a3e', { w: 420, h: 700 });
  const rid2 = await win('rider2', 'RIDER 2 · Shameer', '#2d7a3e', { w: 420, h: 700 });
  void admin;

  let scr = { w: 1920, h: 1040 };
  await cust.page.goto(base + '/__sim/blank').catch(() => {});
  try { scr = await cust.page.evaluate(() => ({ w: screen.availWidth, h: screen.availHeight })); } catch (e) {}
  const W = scr.w, H = scr.h, h1 = Math.round(H * 0.56), h2 = H - h1, pw = Math.max(360, Math.min(440, Math.round(W * 0.23)));
  await place(cust, { x: 0, y: 0, w: pw, h: h1 });
  await place(board, { x: pw, y: 0, w: Math.round((W - pw) * 0.48), h: h1 });
  await place(map, { x: pw + Math.round((W - pw) * 0.48), y: 0, w: W - pw - Math.round((W - pw) * 0.48), h: h1 });
  await place(kds, { x: 0, y: h1, w: W - 2 * pw, h: h2 });
  await place(rid1, { x: W - 2 * pw, y: h1, w: pw, h: h2 });
  await place(rid2, { x: W - pw, y: h1, w: pw, h: h2 });

  await Promise.all([
    cust.page.goto(base + '/index.html#/'), board.page.goto(base + '/index.html#/admin'), map.page.goto(base + '/index.html#/admin'),
    kds.page.goto(base + '/kds.html'), rid1.page.goto(base + '/rider.html'), rid2.page.goto(base + '/rider.html')
  ].map(p => p.catch(e => errors.push('opening a window: ' + e.message))));
  await sleep(2500);

  /* ---------------- helpers that press the real buttons ---------------- */
  const S = (w, fn, arg) => w.page.evaluate(fn, arg);
  const riderWin = id => id === R1.id ? rid1 : rid2;
  const riderName = id => id === R1.id ? 'Rafi' : 'Shameer';
  const POS = {};   // where each rider's phone is
  POS[R1.id] = SHOP; POS[R2.id] = SHOP;
  const moved = { customer: new Set(), map: new Set(), custStore: new Set() };
  let watchId = null;   // the order the customer window is following
  async function sample() {
    try { const t = await cust.page.evaluate(() => { const m = document.querySelector('#trackmap .omark.bike'); return m ? m.style.transform || (m.parentElement && m.parentElement.style.transform) || '' : ''; }); if (t) moved.customer.add(t); } catch (e) {}
    try { const t = await map.page.evaluate(() => [].slice.call(document.querySelectorAll('#admap .leaflet-marker-icon')).filter(m => /Rafi|Shameer/.test(m.textContent)).map(m => m.textContent.trim().slice(0, 12) + m.style.transform).join('|')); if (t) moved.map.add(t); } catch (e) {}
    const o = watchId && order(watchId); if (o && o.rLat) moved.custStore.add(o.rLat + ',' + o.rLng);
  }
  async function ride(riderId, to, label) {
    const w = riderWin(riderId), from = POS[riderId];
    if (km(from, to) < 0.03) return;
    const pts = await road(from, to), step = 0.25, mps = 30 / 3.6 * SPEED;    // a bike at 30 km/h, times SPEED
    let i = 0, pos = pts[0], n = 0;
    while (i < pts.length - 1) {
      let left = mps * step / 1000;                                           // km to cover in this step
      while (i < pts.length - 1 && left > 0) { const d = km(pos, pts[i + 1]);
        if (d <= left) { left -= d; pos = pts[++i]; } else { const f = left / d; pos = { lat: pos.lat + (pts[i + 1].lat - pos.lat) * f, lng: pos.lng + (pts[i + 1].lng - pos.lng) * f }; left = 0; } }
      await w.ctx.setGeolocation({ latitude: pos.lat, longitude: pos.lng, accuracy: 8 });
      POS[riderId] = pos;
      if (++n % 3 === 0) await sample();
      await sleep(step * 1000);
    }
    await w.ctx.setGeolocation({ latitude: to.lat, longitude: to.lng, accuracy: 8 }); POS[riderId] = to;
    await sleep(900); await sample();
    void label;
  }
  // the kitchen: Accept -> Start -> (cooks) -> Ready, on the real kitchen screen
  const tk = id => kds.page.locator('.tk', { hasText: '#' + id }).first();
  async function cook(id, minutes) {
    await until(() => tk(id).count(), 'the ticket for ' + id + ' on the kitchen screen');
    await tk(id).locator('[data-st="acc"]').click().catch(() => {});
    await simMin(0.6);
    await tk(id).locator('[data-st="prep"]').click().catch(() => {});
    await simMin(minutes - 0.6);
    // the kitchen screen redraws on every change in a rush, so tap Ready inside the page and retry until it took
    for (let i = 0; i < 40 && !(order(id) || {}).readyAt; i++) {
      await kds.page.evaluate(inv => { const b = [...document.querySelectorAll('button.done')].find(x => x.dataset.inv === inv); if (b) b.click(); }, 'w' + id);
      await sleep(400);
    }
    await until(() => order(id) && order(id).readyAt, 'order ' + id + ' marked ready');
  }
  // a rider's phone: open the job, pick up (the whole trip), ride, hand over, take cash
  const hush = async w => { const al = w.page.locator('#jaLater'); if (await al.isVisible().catch(() => false)) { await sleep(HEADLESS ? 0 : 900); await al.click({ timeout: 1500 }).catch(() => {}); } };   // the New delivery banner: Later (Open it would jump to another job mid-tap)
  async function tap(w, sel, took) {   // a rider's tap. The banner may drop in and the page may redraw, so: tap, look whether it took, only then try again
    const here = await w.page.evaluate(() => location.hash);
    for (let i = 0; i < 30; i++) {
      if (took()) return;
      await hush(w);
      if (await w.page.evaluate(() => location.hash) !== here) { await w.page.evaluate(h => { location.hash = h; }, here); await sleep(500); }
      if (took()) return;
      await w.page.evaluate(q => { const b = document.querySelector(q); if (b) b.click(); }, sel);
      for (let k = 0; k < 8 && !took(); k++) await sleep(250);
    }
    if (!took()) throw new Error('the tap on ' + sel + ' did nothing');
  }
  async function openJob(w, id) {
    await hush(w);
    await w.page.evaluate(i => { location.hash = '#/drive/' + i; }, id);
    await w.page.waitForSelector('.dvcard', { timeout: 15000 });
  }
  const dbg = (...a) => { if (process.env.DEBUG) console.log('   [' + new Date(simNow()).toTimeString().slice(0, 8) + ']', ...a); };
  async function handOver(w, id) {
    dbg('handOver', id, (order(id) || {}).status);
    await openJob(w, id);
    const sl = w.page.locator('#dvSlide');
    if (await sl.count()) {   // slide to mark delivered, as a thumb would
      const b = await sl.boundingBox();
      if (b && !HEADLESS) { await w.page.mouse.move(b.x + 24, b.y + b.height / 2); await w.page.mouse.down(); await w.page.mouse.move(b.x + b.width - 6, b.y + b.height / 2, { steps: 12 }); await w.page.mouse.up(); await sleep(500); }
    }
    if ((order(id) || {}).status !== 'delivered') { await openJob(w, id); await tap(w, '#dvGo', () => order(id).status === 'delivered'); }
    if ((order(id) || {}).status !== 'delivered') dbg('not delivered yet', id, await w.page.evaluate(() => location.hash + ' | ' + ((document.querySelector('#dvGo') || {}).textContent || 'NO dvGo') + ' | alert:' + !!(document.querySelector('#jobalert') || {}).offsetParent + ' | ' + (document.querySelector('.dvcard') || document.body).innerText.slice(0, 300).replace(/s+/g, ' ')));
    await until(() => order(id).status === 'delivered', id + ' marked delivered');
    dbg('delivered', id);
    await beat(1.2);
    await openJob(w, id); await tap(w, '[data-paid="' + id + '|1|cash"]', () => !!order(id).paid);
    await until(() => order(id).paid, id + ' paid');
  }
  async function runTrip(riderId, say1) {
    const w = riderWin(riderId), nm = riderName(riderId);
    const jobs = () => orders().filter(o => o.riderId === riderId && (o.status === 'assigned' || o.status === 'on_way')).sort((a, b) => (a.tripSeq || 99) - (b.tripSeq || 99));
    let list = jobs(); if (!list.length) return [];
    dbg('trip start', nm, list.map(o => o.name + ':' + o.status + ':' + o.tripSeq).join(' '));
    const done = [];
    if (km(POS[riderId], SHOP) > 0.05) {   // still out from the last trip: come back for the parcels
      await openJob(w, list[0].id);
      await ride(riderId, SHOP, 'back to the shop');
    }
    await openJob(w, list[0].id);
    await beat(1.5);
    const lead = list[0].id;
    await tap(w, '#dvGo', () => order(lead).status !== 'assigned');
    await sleep(700);
    const mine = jobs().filter(o => o.status === 'on_way').map(o => o.id);    // this trip, as it left (a neighbour may have joined while loading); an order given later is the next trip                                                    // "On the way" - the whole trip leaves together
    await until(() => mine.every(i => order(i).status === 'on_way'), nm + "'s trip on the way");
    dbg('on the way', nm, jobs().map(o => o.name).join(' '));
    if (say1) await say1(list);
    while ((list = jobs().filter(o => mine.includes(o.id))).length) {
      const o = list[0];
      await openJob(w, o.id);
      await ride(riderId, { lat: o.lat, lng: o.lng }, 'to ' + o.name);
      await handOver(w, o.id);
      done.push(o.id);
      await beat(1);
    }
    await w.page.evaluate(() => { location.hash = '#/drive'; });
    return done;
  }
  const signIn = async (w, r) => {
    await w.page.waitForSelector('#rvPhone', { timeout: 15000 });
    await w.page.fill('#rvPhone', r.phone); await w.page.fill('#rvCode', r.code); await w.page.click('#rvGo');
    await w.page.waitForSelector('#rvAvail', { timeout: 15000 });
  };
  const heart = setInterval(() => {   // riders' phones saying "still here" (their once-a-minute beat, kept up at this speed)
    [[rid1, R1], [rid2, R2]].forEach(([w, r]) => w.page.evaluate(id => { try { window.SHOP.store.beat(id); } catch (e) {} }, r.id).catch(() => {}));
  }, 4000);

  try {
    /* =============== 0. setting up =============== */
    await say('Six screens, one fake shop. Nothing here touches the real Hayat orders. Riders sign in on their phones…', ['rider1', 'rider2']);
    await signIn(rid1, R1); await signIn(rid2, R2);
    check('kitchen screen is open and signed in (fake kitchen login)', await kds.page.locator('#stTabs button').count() > 0);
    check('office board and office map are open', await board.page.locator('.console').count() === 1 && await map.page.locator('#admap').count() === 1);
    await beat(3);

    await say('OFFICE switches on the new autopilot: Riders → Delivery autopilot → "Give ready orders to a free rider".', 'board');
    await board.page.evaluate(() => { location.hash = '#/admin/riders'; });
    await board.page.waitForSelector('#dispatchCard');
    await board.page.locator('#dispatchCard').scrollIntoViewIfNeeded();
    await beat(2.5);
    check('autopilot card: kitchen screen ON, auto-assign OFF until switched on', await board.page.locator('[data-dset="kitchen"].on').count() === 1 && await board.page.locator('[data-dset="assign"].on').count() === 0);
    await board.page.click('[data-dset="assign"]');
    await until(() => MASTER.settings.dispatch.assign === true, 'the auto-assign switch');
    await beat(3);
    await board.page.evaluate(() => { location.hash = '#/admin'; });
    await board.page.waitForSelector('.console');

    /* =============== 1. ONE ORDER, START TO FINISH =============== */
    await say('PART 1 — one order. Aysha opens the menu on her phone and fills her cart.', 'customer');
    await beat(3);
    const cart = await S(cust, () => {
      const pick = [], menu = window.SHOP.liveMenu();
      const want = [/alfaham mandi|chicken mandi|mandi/i, /lime|juice|mojito/i];
      want.forEach(rx => { for (const c of menu) for (const it of c.items) { if (pick.length && pick.some(p => p.id === it.id)) continue;
        if (rx.test(it.name)) { const ch = (it.sizes || it.prices || null); pick.push({ id: it.id, name: it.name }); return; } } });
      return pick;
    });
    // the cart, filled the way the Add buttons fill it (same lines, today's prices)
    const lines = await S(cust, picks => {
      const out = []; const menu = window.SHOP.liveMenu();
      picks.forEach(p => { for (const c of menu) for (const it of c.items) if (it.id === p.id) {
        const d = document.createElement('div'); d.innerHTML = window.SHOP.dishButtons ? window.SHOP.dishButtons(it) : '';
        const b = d.querySelector('[data-add]'); if (b) { const q = b.dataset.add.split('|'); out.push({ k: q[0] + '|' + q[1], id: q[0], name: it.name, label: q[1], price: Number(q[2]), q: 1 }); } } });
      localStorage.setItem('hayat_cart', JSON.stringify(out)); return out;
    }, cart);
    check('cart filled from today\'s menu (' + lines.map(l => l.name).join(' + ') + ')', lines.length >= 1, JSON.stringify(cart));
    await cust.page.goto(base + '/index.html#/cart'); await cust.page.reload();
    await cust.page.waitForSelector('[data-go="#/checkout"]');
    await beat(2.5);
    await say('Aysha checks out: her number, her name, and the map pin from her phone\'s GPS.', 'customer');
    await cust.ctx.setGeolocation({ latitude: HOMES.aysha.lat, longitude: HOMES.aysha.lng, accuracy: 10 });
    await cust.page.click('[data-go="#/checkout"]');
    await cust.page.waitForSelector('#coPhone');
    await cust.page.fill('#coPhone', '9000000100'); await cust.page.fill('#coName', 'Aysha'); await beat(1.2);
    await cust.page.click('#coNext');
    await cust.page.waitForSelector('#coAddr');
    await cust.page.fill('#coAddr', 'Green villa, near the mosque, Makkaraparamba'); await beat(1);
    await cust.page.click('#coGps');
    await cust.page.waitForSelector('#coSpot.set', { timeout: 15000 }).catch(() => {});
    await beat(1.5);
    await cust.page.click('#coNext');
    await cust.page.waitForSelector('#coGo');
    await beat(2);
    await cust.page.click('#coGo');
    const first = await until(() => orders().find(o => o.name === 'Aysha'), "Aysha's order reaching the shop");
    const A = first.id; watchId = A;
    check('order placed from the customer phone and seen by the office (' + A + ')', first.status === 'placed' && !!first.lat);
    await say('Order ' + A + ' is in. The OFFICE board shows it as new. Office presses Accept.', 'board');
    await board.page.waitForSelector('[data-adv="' + A + '|accepted"]', { timeout: 20000 });
    await beat(3);
    await board.page.click('[data-adv="' + A + '|accepted"]');
    await until(() => order(A).status === 'accepted', 'accept');
    check('NEW: accepting sent it to the kitchen by itself (no extra tap)', !!order(A).kitchenAt && (order(A).kots || []).length === 1);
    await until(() => tk(A).count(), 'the ticket on the kitchen screen');
    check('NEW: the kitchen screen shows the online order', await tk(A).count() === 1 && /Online/.test(await tk(A).innerText()));
    check('office card says "In the kitchen"', await until(() => board.page.locator('.kchip.cooking').count(), 'the kitchen line on the office card', 8000).then(() => true).catch(() => false));
    await say('NEW: it is on the KITCHEN screen by itself. The kitchen accepts, cooks (10× fast) and will tap Ready.', 'kitchen');
    await cook(A, 7);
    check('NEW: kitchen Ready marked the order ready', !!order(A).readyAt);
    await say('NEW: Ready → the app picks a free rider by itself. The rider\'s phone rings with the job.', ['board', 'rider1', 'rider2']);
    await until(() => order(A).riderId, 'a rider for ' + A);
    const rA = order(A).riderId;
    check('NEW: a free rider was assigned by the app (' + riderName(rA) + ')', order(A).status === 'assigned' && !!order(A).autoAt);
    await beat(3);
    await say(riderName(rA) + ' picks up and rides. Fake GPS follows the road. Watch the CUSTOMER phone and the OFFICE map.', ['customer', 'map', rA === R1.id ? 'rider1' : 'rider2']);
    await runTrip(rA, async () => { await cust.page.waitForSelector('#trackmap', { timeout: 20000 }).catch(() => {}); });
    check('order delivered and cash taken', order(A).status === 'delivered' && order(A).paid === true && order(A).payMode === 'cash', JSON.stringify([order(A).status, order(A).paid, order(A).payMode]));
    check('the customer phone saw the rider move on its map (' + moved.customer.size + ' positions)', moved.customer.size >= 3, 'positions seen: ' + moved.customer.size);
    check('the office map saw the rider move (' + moved.map.size + ' positions)', moved.map.size >= 3, 'positions seen: ' + moved.map.size);
    check('customer page says Delivered', /Delivered/i.test(await cust.page.locator('.ohero').innerText().catch(() => '')));
    const single = { c: moved.customer.size, m: moved.map.size };
    await say('Delivered. Cash collected. Part 1 done — ' + riderName(rA) + ' rides back to the shop.', ['customer', 'board']);
    await beat(4);

    /* =============== 2. RUSH HOUR =============== */
    await say('PART 2 — RUSH HOUR. Six orders in a few minutes: 3 from one locality, 2 from another, 1 far away.', 'board');
    await ride(rA, SHOP, 'home');
    const menuLines = lines;
    const rush = [   // who, cooking minutes
      ['Anas', HOMES.anas, 'A', 6], ['Fathima', HOMES.fathima, 'A', 7.2], ['Jaseel', HOMES.jaseel, 'B', 6.6],
      ['Nihal', HOMES.nihal, 'A', 9], ['Sana', HOMES.sana, 'B', 8.4], ['Rahim', HOMES.rahim, 'C', 9.6]
    ];
    const ids = {};
    for (const [name, home, loc] of rush) {   // other customers' phones: their orders arrive in the cloud like any other
      const id = 'H' + String(new Date(simNow()).getDate()).padStart(2, '0') + name.slice(0, 3).toUpperCase();
      const t = simNow();
      push([{ c: 'orders', id, f: '*', v: { id, name, phone: '90000002' + String(10 + Object.keys(ids).length), addr: 'Locality ' + loc + ' · ' + name + "'s house", note: '',
        lines: menuLines.map(l => Object.assign({}, l)), total: menuLines.reduce((n, l) => n + l.price * l.q, 0), lat: home.lat, lng: home.lng, custUid: 'sim-' + name, at: t, status: 'placed', log: [{ s: 'placed', at: t }] } }], null);
      ids[name] = id;
      await sleep(900);
    }
    // the phone we watch belongs to Fathima's house now, so her order is "hers"
    await S(cust, id => { localStorage.setItem('hayat_mine', JSON.stringify([id])); location.hash = '#/o/' + id; }, ids.Fathima);
    watchId = ids.Fathima; moved.customer.clear(); moved.custStore.clear(); moved.map.clear();
    await cust.page.evaluate(w => { const s = document.getElementById('simwho'); if (s) s.textContent = w; }, "CUSTOMER'S PHONE · Fathima");
    await beat(3);
    await say('Office accepts all six. Each goes straight to the kitchen screen.', ['board', 'kitchen']);
    for (const [name] of rush) { await board.page.click('[data-adv="' + ids[name] + '|accepted"]'); await sleep(700); }
    await until(() => rush.every(([n]) => order(ids[n]).kitchenAt), 'all six in the kitchen');
    check('rush: all six orders reached the kitchen screen', await until(async () => (await kds.page.locator('.tk').count()) >= 6, 'six tickets').then(() => true).catch(() => false));
    await say('Kitchen cooks. Orders finish at different times. A ready order WAITS a few minutes if a neighbour is still cooking.', ['kitchen', 'board']);
    const cooks = rush.map(([name, , , mins]) => cook(ids[name], mins));
    // while they cook, watch for the "waiting for a neighbour" line and catch each trip as it is made
    let sawHold = false, tripErr = null; const tripsRun = []; const started = {};
    const watcher = (async () => {
      for (;;) {
        if (!sawHold && await board.page.locator('.kchip.ready', { hasText: 'waiting up to' }).count().catch(() => 0)) { sawHold = true;
          await say('See the OFFICE card: "Ready · waiting up to n min for …\'s order nearby". The app is holding it to make one trip.', 'board'); }
        for (const r of [R1, R2]) {
          const live = orders().filter(o => o.riderId === r.id && (o.status === 'assigned' || o.status === 'on_way'));
          if (live.length && !started[r.id]) { started[r.id] = true;
            await sleep(1500);   // the app tags a trip order by order; let it finish before reading it out
            const live2 = orders().filter(o => o.riderId === r.id && (o.status === 'assigned' || o.status === 'on_way')); live.length = 0; live2.forEach(o => live.push(o));
            const names = live.slice().sort((a, b) => (a.tripSeq || 0) - (b.tripSeq || 0)).map(o => o.name);
            await say('TRIP: ' + r.name + ' takes ' + (live.length > 1 ? live.length + ' drops in one trip — ' + names.join(' → ') : names[0]) + '.', ['board', 'map', r.id === R1.id ? 'rider1' : 'rider2']);
            tripsRun.push(runTrip(r.id).then(done => { started[r.id] = false; return { rider: r.id, done }; }, e => { started[r.id] = false; tripErr = tripErr || e; return { rider: r.id, done: [] }; }));
          }
        }
        if (tripErr) throw tripErr;
        if (rush.every(([n]) => order(ids[n]).status === 'delivered' && order(ids[n]).paid)) return;
        await sleep(400);
      }
    })();
    await Promise.all(cooks);
    await say('All food is ready. Riders are out. The far order (Rahim) waits for the first rider to come back.', ['board', 'map', 'customer']);
    await Promise.race([watcher, sleep(15 * 60000 * 10 / SPEED).then(() => { throw new Error('rush hour did not finish in time'); })]);
    const trips = await Promise.all(tripsRun);

    /* ---- did it group the way it should? ---- */
    const O = n => order(ids[n]);
    const tripOf = n => O(n).trip || ('solo-' + O(n).id);
    const set = names => names.map(n => O(n).name).sort().join('+');
    const groupA = ['Anas', 'Fathima', 'Nihal'], groupB = ['Jaseel', 'Sana'];
    check('rush: every order delivered and paid', rush.every(([n]) => O(n).status === 'delivered' && O(n).paid), rush.map(([n]) => n + ':' + O(n).status).join(' '));
    check('rush: locality A (Anas + Fathima + Nihal) rode as ONE trip of 3', new Set(groupA.map(tripOf)).size === 1 && groupA.every(n => O(n).tripN === 3 && O(n).riderId === O('Anas').riderId), groupA.map(n => n + ':' + tripOf(n) + '/' + O(n).tripN).join(' '));
    check('rush: locality B (Jaseel + Sana) rode as ONE trip of 2', new Set(groupB.map(tripOf)).size === 1 && groupB.every(n => O(n).tripN === 2 && O(n).riderId === O('Jaseel').riderId), groupB.map(n => n + ':' + tripOf(n) + '/' + O(n).tripN).join(' '));
    check('rush: the two localities went with two different riders', O('Anas').riderId !== O('Jaseel').riderId);
    check('rush: the far order (Rahim) went alone, after a rider was free again', !groupA.concat(groupB).some(n => tripOf(n) === tripOf('Rahim')) && O('Rahim').autoAt > Math.min(O('Anas').autoAt, O('Jaseel').autoAt));
    const shortest = names => {   // the drop order with the least riding, tried every way
      const pts = names.map(n => O(n)); let best = null, bd = Infinity;
      const walk = (done, left) => { if (!left.length) { let d = 0, p = SHOP; done.forEach(o => { d += km(p, o); p = o; }); if (d < bd - 1e-9) { bd = d; best = done; } return; }
        left.forEach((o, i) => walk(done.concat([o]), left.slice(0, i).concat(left.slice(i + 1)))); };
      walk([], pts); return best.map(o => o.name).join(' → ');
    };
    const bySeq = names => names.slice().sort((a, b) => O(a).tripSeq - O(b).tripSeq).map(n => O(n).name).join(' → ');
    const byDone = names => names.slice().sort((a, b) => O(a).log.find(l => l.s === 'delivered').at - O(b).log.find(l => l.s === 'delivered').at).map(n => O(n).name).join(' → ');
    check('rush: trip A drop order is the shortest way round (' + bySeq(groupA) + ')', bySeq(groupA) === shortest(groupA), 'shortest: ' + shortest(groupA));
    check('rush: trip B drop order is the shortest way round (' + bySeq(groupB) + ')', bySeq(groupB) === shortest(groupB), 'shortest: ' + shortest(groupB));
    check('rush: riders delivered in the order the app gave', byDone(groupA) === bySeq(groupA) && byDone(groupB) === bySeq(groupB), byDone(groupA) + ' | ' + byDone(groupB));
    check('rush: a ready order was held for a neighbour still cooking (seen on the office card)', sawHold);
    check('rush: Fathima\'s phone saw the shared rider move (' + moved.customer.size + ' on the map, ' + moved.custStore.size + ' positions)', moved.customer.size >= 3 && moved.custStore.size >= 3, moved.customer.size + ' / ' + moved.custStore.size);
    check('rush: the office map saw riders move (' + moved.map.size + ' positions)', moved.map.size >= 5, String(moved.map.size));
    void set; void trips; void single;
    notes.push('Trip A: ' + bySeq(groupA) + ' (' + riderName(O('Anas').riderId) + ')');
    notes.push('Trip B: ' + bySeq(groupB) + ' (' + riderName(O('Jaseel').riderId) + ')');
    notes.push('Alone:  Rahim (' + riderName(O('Rahim').riderId) + ')');
  } catch (e) {
    check('the story ran to the end', false, e && e.message);
  }
  clearInterval(heart);

  /* ---------------- the end ---------------- */
  for (const p of PAGES) { try { const pe = await p.page.evaluate(() => window.__simErrors || []); pe.forEach(m => { if (!/ResizeObserver/.test(m)) errors.push(p.name + ': ' + m); }); } catch (e) {} }
  const uniq = [...new Set(errors)];
  check('no page errors in any window', uniq.length === 0, uniq.slice(0, 4).join(' | '));
  check('nothing reached Firebase or Google (' + blocked.length + ' requests refused)', blocked.every(h => !/firestore|identitytoolkit|firebase/.test(h)) , [...new Set(blocked)].join(','));

  console.log('\n' + notes.join('\n'));
  console.log('Rider paths: ' + ROADS + '.');
  const green = fail.length === 0;
  console.log('\n===============================================');
  console.log(green ? '  ALL GREEN - the delivery simulation passed.' : '  RED - ' + fail.length + ' check(s) failed:\n   - ' + fail.join('\n   - '));
  console.log('===============================================');
  try { await say(green ? '✅ ALL GREEN — every order delivered, trips grouped as they should. Windows close in ' + KEEP + ' s.' : '❌ RED — ' + fail.length + ' check(s) failed. See the black window. Closing in ' + KEEP + ' s.', PAGES.map(p => p.name)); } catch (e) {}
  if (!HEADLESS) await sleep(KEEP * 1000);
  await browser.close().catch(() => {}); server.close();
  process.exit(green ? 0 : 1);
})().catch(e => { console.error('The simulation could not start:', e); process.exit(1); });
