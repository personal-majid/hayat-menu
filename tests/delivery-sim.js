/* THE DELIVERY SIMULATION - a test you can WATCH.

   ONE browser window, the "test bed": six screens laid out as tiles, side by side
     customer's phone · office board · office map · kitchen screen · rider 1 · rider 2
   Full screen button, zoom per tile (- / + / fit), zoom for the whole bed, and Focus (one tile big).
   The tile the story is watching is outlined in orange; the yellow bar at the bottom says what is happening.
   (v404 opened six separate windows; on Majid's PC that froze the computer. v405: one window.)

   One story, at 10x speed:
     1. one order: customer orders -> office accepts -> kitchen screen (by itself) -> kitchen taps Ready
        -> a rider is picked (by itself) -> fake GPS rides the road -> delivered, cash taken
     2. rush hour: six orders close together, three in one locality, two in another, one far away
        -> the app groups them into trips, nearest drop first
   Exit 0 = ALL GREEN.

   NOTHING here touches Firebase. The server below hands the pages a config with no Firebase in it,
   so shop.js runs on its browser-only store. Each tile is its own "phone": it is served from its OWN
   port (127.0.0.1:<port>), so its storage and sign-in are its own. This file plays the cloud: each write
   a tile makes is passed to the other tiles, field by field.
   Requests to Google / Firebase / WhatsApp hosts are refused as well, in case a page ever asks.
   Fake GPS: each tile's navigator.geolocation is a stub the test moves (riders, customer pin).

   Run:  node tests/delivery-sim.js        (or double-click tests\DELIVERY-SIM.bat)
   Env:  SPEED=10 (how many times faster than life) · KEEP=20 (seconds the window stays open at the end)
         HEADLESS=1 (no window, for a quick check / CI) · SHOT=bed.png (a picture of the bed) · PW_CHROMIUM=path to a chromium if needed */
require('../tools/harness/offline-preload.cjs');   /* 26 Dec: without this the suite wrote made-up orders into the shop's real list */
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

/* ---------------- the cloud: one store, every tile ---------------- */
const MASTER = { seq: 100 };
let PUSHES = 0, REAL = 0;   // every update, and updates that are more than a rider's position
function applyOps(state, ops) {
  for (const o of ops) {
    if (o.c === 'seq') { state.seq = o.v; continue; }
    const col = state[o.c] = state[o.c] || {};
    if (o.f === '-') delete col[o.id];
    else if (o.f === '*') col[o.id] = o.v;
    else { const d = col[o.id] = col[o.id] || { id: o.id }; if (o.del) delete d[o.f]; else d[o.f] = o.v; }
  }
}
const PAGES = [];   // {name, page (a Frame), ...}
function broadcast(ops, from) {
  const json = JSON.stringify(ops);
  for (const p of PAGES) if (p.page !== from && !p.page.isDetached())
    p.page.evaluate(j => { if (window.__simApply) window.__simApply(j); }, json).catch(() => {});
}
function push(ops, from) {
  applyOps(MASTER, ops); PUSHES++;
  if (ops.some(o => o.c === 'orders' && !/^(rLat|rLng|rAt)$/.test(o.f || ''))) REAL++;
  broadcast(ops, from);
}
const order = id => (MASTER.orders || {})[id];
const orders = () => Object.values(MASTER.orders || {});
async function until(fn, what, ms = 120000) {
  const t = Date.now();
  while (Date.now() - t < ms) { let v; try { v = await fn(); } catch (e) {} if (v) return v; await sleep(150); }
  throw new Error('waited too long for: ' + what);
}

/* ---------------- the cast of screens ---------------- */
const ROLES = [
  { name: 'customer', who: "CUSTOMER'S PHONE · Aysha", colour: '#b0308f', w: 390, h: 800, url: '/index.html#/', area: 'c' },
  { name: 'board', who: 'OFFICE · orders board', colour: '#1d6f8f', w: 1100, h: 760, url: '/index.html#/admin', area: 'b' },
  { name: 'map', who: 'OFFICE · live map', colour: '#1d6f8f', w: 1000, h: 760, url: '/index.html#/admin', area: 'm' },
  { name: 'kitchen', who: 'KITCHEN SCREEN', colour: '#a8580c', w: 1150, h: 700, url: '/kds.html', area: 'k', kitchen: true },
  { name: 'rider1', who: 'RIDER 1 · Rafi', colour: '#2d7a3e', w: 390, h: 800, url: '/rider.html?web=1#/drive', area: 'r' },
  { name: 'rider2', who: 'RIDER 2 · Shameer', colour: '#2d7a3e', w: 390, h: 800, url: '/rider.html?web=1#/drive', area: 's' }
];

/* ---------------- the servers: the repo as it sits on disk, one port per screen ---------------- */
const TYPES = { '.html': 'text/html', '.js': 'application/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png',
  '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.woff': 'font/woff',
  '.webmanifest': 'application/manifest+json', '.mp4': 'video/mp4', '.ico': 'image/x-icon' };
const KDS_STUB = fs.readFileSync(path.join(__dirname, 'delivery-sim-kitchen-stub.js'), 'utf8');
let BED_HTML = '';
function serve(req, res) {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  if (p === '/__sim/bed') { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(BED_HTML); return; }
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
}
const SERVERS = [];
async function listen() { const s = http.createServer(serve); await new Promise(r => s.listen(0, '127.0.0.1', r)); SERVERS.push(s); return s.address().port; }

/* ---------------- what every tile gets before its page runs ---------------- */
function initScript(a) {
  if (location.protocol !== 'http:') return;
  const me = a.roles[location.port];
  if (!me) return;                       // the test bed itself: nothing to fake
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

  // fake GPS: this tile's own position, moved by the test (window.__simGeo)
  let pos = { lat: a.home.lat, lng: a.home.lng }, wid = 0;
  const watchers = new Map();
  const fix = () => ({ coords: { latitude: pos.lat, longitude: pos.lng, accuracy: 8, altitude: null, altitudeAccuracy: null, heading: null, speed: null }, timestamp: Date.now() });
  const geo = {
    getCurrentPosition(ok) { setTimeout(() => { try { ok(fix()); } catch (e) {} }, 40); },
    watchPosition(ok) { const id = ++wid; watchers.set(id, ok); setTimeout(() => { if (watchers.has(id)) try { ok(fix()); } catch (e) {} }, 40); return id; },
    clearWatch(id) { watchers.delete(id); }
  };
  try { Object.defineProperty(navigator, 'geolocation', { get: () => geo, configurable: true }); } catch (e) {}
  window.__simGeo = (lat, lng) => { pos = { lat, lng }; watchers.forEach(f => { try { f(fix()); } catch (e) {} }); };

  // each screen's own start (who it is signed in as)
  try {
    if (me.name === 'board' || me.name === 'map') { sessionStorage.setItem('hayat_admin', '1'); if (!localStorage.getItem('hayat_adview_sim')) { localStorage.setItem('hayat_adview', me.name); localStorage.setItem('hayat_adview_sim', '1'); } }
    if (me.name === 'kitchen') localStorage.setItem('kds-cfg', JSON.stringify({ screen: 'mandi', sound: false, theme: 'light',
      custom: { mandi: ['mandi', 'grill', 'bread', 'meals', 'juice', 'tea', 'shawaya', 'fish', 'gravy'] } }));   // one tablet showing every station
  } catch (e) {}

  if (me.kitchen) return;      // the kitchen screen talks through its own stub (hayat-auth.js)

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

/* ---------------- the test bed page (one window, six tiles) ---------------- */
function bedHtml(tiles, clock) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Hayat · delivery test bed</title>
<style>
*{box-sizing:border-box}
html,body{margin:0;height:100%;background:#1b1d24;color:#eee;font:14px/1.3 system-ui,Segoe UI,sans-serif;overflow:hidden}
#app{display:flex;flex-direction:column;height:100%}
#top{flex:none;display:flex;gap:8px;align-items:center;padding:6px 10px;background:#111318;border-bottom:1px solid #333}
#top b{font-size:15px;margin-right:6px}
#top .sp{flex:1}
button{font:600 13px system-ui,Segoe UI,sans-serif;color:#eee;background:#2c303b;border:1px solid #474c5a;border-radius:7px;padding:4px 10px;cursor:pointer;min-width:30px}
button:hover{background:#3a3f4d}
button.on{background:#ff7a1a;border-color:#ff7a1a;color:#111}
#bed{flex:1;min-height:0;display:grid;gap:6px;padding:6px;
  grid-template-columns:repeat(12,1fr);grid-template-rows:56fr 44fr;
  grid-template-areas:"c c c b b b b b m m m m" "k k k k k k r r r s s s"}
.tile{position:relative;min-width:0;min-height:0;display:flex;flex-direction:column;background:#2a2d36;border-radius:8px;border:2px solid #3a3e4a;overflow:hidden}
.tile.here{border-color:#ff7a1a;box-shadow:0 0 0 3px rgba(255,122,26,.45)}
.th{flex:none;display:flex;gap:4px;align-items:center;padding:3px 5px;background:#22252d}
.th .lab{flex:1;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-weight:800;font-size:12px;letter-spacing:.03em}
.th .pill{display:inline-block;padding:2px 8px;border-radius:999px;color:#fff}
.th .zt{font-size:11px;opacity:.7;min-width:34px;text-align:right}
.th button{padding:1px 7px;font-size:12px}
.view{flex:1;min-height:0;overflow:auto;display:flex;background:#16181d}
.dev{flex:none;margin:auto;position:relative;overflow:hidden;background:#fff}
.dev iframe{position:absolute;left:0;top:0;border:0;transform-origin:0 0;background:#fff}
#bed.focus{grid-template-columns:1fr minmax(180px,20%);grid-template-rows:repeat(5,1fr);grid-template-areas:none}
#cap{flex:none;display:flex;gap:12px;align-items:center;padding:9px 14px;background:#ffd84a;color:#1b1b1b;font:700 16px/1.3 system-ui,Segoe UI,sans-serif;box-shadow:0 -4px 18px rgba(0,0,0,.35)}
#cap #ctx{flex:1}
#cap #clk{flex:none;opacity:.8;font-variant-numeric:tabular-nums;font-size:14px}
#cap.done{background:#7ee08f}
#cap.red{background:#ff8a7a}
</style></head><body><div id="app">
<div id="top"><b>Hayat · delivery test bed</b>
  <span>Whole bed:</span><button id="bzo" title="Smaller">−</button><button id="bzi" title="Bigger">+</button><button id="bfit" title="Fit every screen in its tile (0)">Fit</button>
  <button id="bgrid" class="on" title="All six the same">Grid</button><button id="bfoc" title="One screen big, the rest small (Esc = back)">Focus</button>
  <button id="bfol" class="on" title="In Focus, jump to the screen the story is watching">Follow the story</button>
  <span class="sp"></span><button id="bfs" title="Full screen (F)">⛶ Full screen</button></div>
<div id="bed"></div>
<div id="cap"><span id="ctx">Starting the test bed…</span><span id="clk"></span></div>
</div>
<script>
var T = ${JSON.stringify(tiles)}, CL = ${JSON.stringify(clock)};
var bed = document.getElementById('bed'), Z = {}, FOC = null, FOLLOW = true, HERE = [];
T.forEach(function(t){
  var d = document.createElement('div'); d.className = 'tile'; d.id = 'tile-' + t.name; d.style.gridArea = t.area;
  d.innerHTML = '<div class="th"><span class="lab"><span class="pill" style="background:' + t.colour + '">' + t.who + '</span></span>' +
    '<span class="zt"></span><button data-z="-" title="Smaller">−</button><button data-z="+" title="Bigger">+</button><button data-z="fit" title="Fit">fit</button><button data-z="foc" title="Make this one big">⤢</button></div>' +
    '<div class="view"><div class="dev"><iframe name="' + t.name + '" src="' + t.src + '" width="' + t.w + '" height="' + t.h + '" allow="fullscreen; geolocation; clipboard-write"></iframe></div></div>';
  bed.appendChild(d); Z[t.name] = 'fit';
  d.querySelector('.th').addEventListener('click', function(e){
    var b = e.target.closest('[data-z]'); if(!b) return; var k = b.getAttribute('data-z');
    if(k === 'foc'){ focus(FOC === t.name && bed.classList.contains('focus') ? null : t.name); return; }
    Z[t.name] = k === 'fit' ? 'fit' : Math.max(0.15, Math.min(3, scaleOf(t) * (k === '+' ? 1.2 : 1 / 1.2))); lay();
  });
});
function fitOf(t){ var v = document.querySelector('#tile-' + t.name + ' .view'); return Math.max(0.1, Math.min(v.clientWidth / t.w, v.clientHeight / t.h)); }
function scaleOf(t){ return Z[t.name] === 'fit' ? fitOf(t) : Z[t.name]; }
function lay(){
  T.forEach(function(t){
    var s = scaleOf(t), tile = document.getElementById('tile-' + t.name), dev = tile.querySelector('.dev'), f = dev.querySelector('iframe');
    dev.style.width = Math.round(t.w * s) + 'px'; dev.style.height = Math.round(t.h * s) + 'px';
    f.style.transform = 'scale(' + s + ')';
    tile.querySelector('.zt').textContent = Math.round(s * 100) + '%';
  });
}
function focus(name){
  FOC = name; bed.classList.toggle('focus', !!name);
  var i = 0;
  T.forEach(function(t){ var d = document.getElementById('tile-' + t.name), big = t.name === name; d.classList.toggle('big', big);
    d.style.gridArea = !name ? t.area : big ? '1 / 1 / 6 / 2' : (++i) + ' / 2 / ' + (i + 1) + ' / 3'; });
  document.getElementById('bgrid').classList.toggle('on', !name); document.getElementById('bfoc').classList.toggle('on', !!name);
  requestAnimationFrame(lay);
}
document.getElementById('bzi').onclick = function(){ T.forEach(function(t){ Z[t.name] = Math.min(3, scaleOf(t) * 1.15); }); lay(); };
document.getElementById('bzo').onclick = function(){ T.forEach(function(t){ Z[t.name] = Math.max(0.15, scaleOf(t) / 1.15); }); lay(); };
document.getElementById('bfit').onclick = function(){ T.forEach(function(t){ Z[t.name] = 'fit'; }); lay(); };
document.getElementById('bgrid').onclick = function(){ focus(null); };
document.getElementById('bfoc').onclick = function(){ focus(FOC || HERE[0] || 'board'); };
document.getElementById('bfol').onclick = function(){ FOLLOW = !FOLLOW; this.classList.toggle('on', FOLLOW); };
document.getElementById('bfs').onclick = function(){
  if(document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen().catch(function(){});
};
document.addEventListener('keydown', function(e){
  if(e.key === 'f' || e.key === 'F') document.getElementById('bfs').click();
  if(e.key === '0') document.getElementById('bfit').click();
  if(e.key === 'Escape' && FOC) focus(null);
});
new ResizeObserver(lay).observe(bed);
window.addEventListener('resize', lay);
lay();
/* what the story says, and which screens it is looking at */
window.__bedSay = function(text, here, kind){
  document.getElementById('ctx').textContent = text || '';
  var c = document.getElementById('cap'); c.className = kind || '';
  HERE = here || [];
  T.forEach(function(t){ document.getElementById('tile-' + t.name).classList.toggle('here', HERE.indexOf(t.name) >= 0); });
  if(FOLLOW && FOC && HERE.length && HERE.indexOf(FOC) < 0) focus(HERE[0]);
};
/* where a point inside a tile's page sits on the bed (for a real mouse drag) */
window.__bedPoint = function(name, x, y){
  var f = document.querySelector('iframe[name="' + name + '"]'), r = f.getBoundingClientRect(), s = r.width / f.offsetWidth;
  return { x: r.left + x * s, y: r.top + y * s };
};
setInterval(function(){
  var d = new Date(CL.BASE + (Date.now() - CL.T0) * CL.SPEED);
  document.getElementById('clk').textContent = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0') + '  ·  ' + CL.SPEED + '× speed';
}, 300);
</script></body></html>`;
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
  const SHOP = { lat: 11.0065785, lng: 76.1270507 };
  const bedPort = await listen();
  const roleByPort = {};
  for (const r of ROLES) { r.port = await listen(); r.base = 'http://127.0.0.1:' + r.port; r.src = r.base + r.url; roleByPort[r.port] = { name: r.name, kitchen: !!r.kitchen }; }
  BED_HTML = bedHtml(ROLES.map(r => ({ name: r.name, who: r.who, colour: r.colour, w: r.w, h: r.h, src: r.src, area: r.area })), { T0, BASE, SPEED });

  // the test browser first; if it will not start on this PC, the Chrome or Edge already installed (a clean empty profile, not your own)
  const args = ['--mute-audio', '--disable-infobars', '--start-maximized'];
  const ways = process.env.PW_CHROMIUM ? [{ executablePath: process.env.PW_CHROMIUM }] : [{}, { channel: 'chrome' }, { channel: 'msedge' }];
  let browser = null, why = null;
  for (const w of ways) { try { browser = await chromium.launch(Object.assign({ headless: HEADLESS, args }, w)); if (w.channel) console.log('(using the ' + (w.channel === 'chrome' ? 'Chrome' : 'Edge') + ' on this PC, with an empty profile)'); break; } catch (e) { why = why || e; } }
  if (!browser) throw why;
  const errors = [], blocked = [];

  // ONE window: one context, one page - the test bed
  const ctx = await browser.newContext({ viewport: HEADLESS ? { width: 1680, height: 1000 } : null, serviceWorkers: 'block', permissions: ['geolocation'] });
  await ctx.exposeBinding('__simPush', ({ frame }, json) => push(JSON.parse(json), frame));
  await ctx.addInitScript(initScript, { T0, BASE, SPEED, KEY, roles: roleByPort, home: SHOP });
  await ctx.route('**/*', route => {   // belt and braces: nothing may reach Google / Firebase / WhatsApp
    let h = ''; try { h = new URL(route.request().url()).hostname; } catch (e) {}
    if (/(^|\.)(googleapis\.com|gstatic\.com|firebaseio\.com|firebaseapp\.com|firebase\.google\.com|google\.com|wa\.me|whatsapp\.com)$/.test(h) && !/^fonts\./.test(h)) { blocked.push(h); return route.abort(); }
    return route.continue();
  });
  const bedPage = await ctx.newPage();
  bedPage.on('pageerror', e => errors.push('test bed: ' + String(e)));
  bedPage.on('dialog', d => { if (process.env.DEBUG) console.log('   [dialog] ' + d.message()); d.accept().catch(() => {}); });
  if (process.env.DEBUG) bedPage.on('console', m => { if (m.type() === 'warning' || m.type() === 'error') console.log('   [' + m.type() + '] ' + m.text().slice(0, 300)); });
  if (process.env.DEBUG) bedPage.on('pageerror', e => console.log('   [pageerror] ' + (e.stack || e).toString().slice(0, 900)));
  await bedPage.goto('http://127.0.0.1:' + bedPort + '/__sim/bed');
  for (const r of ROLES) {
    const frame = await until(() => bedPage.frame({ name: r.name }), 'the ' + r.name + ' tile', 20000);
    const w = { name: r.name, who: r.who, role: r, page: frame, base: r.base,
      geo: (lat, lng) => frame.evaluate(([a, b]) => window.__simGeo && window.__simGeo(a, b), [lat, lng]).catch(() => {}),
      nav: async (u) => { await frame.evaluate(x => { location.href = x; location.reload(); }, r.base + u).catch(() => {}); await sleep(400); await frame.waitForLoadState('load').catch(() => {}); } };
    PAGES.push(w);
  }
  const W = n => PAGES.find(p => p.name === n);
  const cust = W('customer'), board = W('board'), map = W('map'), kds = W('kitchen'), rid1 = W('rider1'), rid2 = W('rider2');
  await Promise.all(PAGES.map(p => p.page.waitForLoadState('load').catch(e => errors.push('opening ' + p.name + ': ' + e.message))));
  await sleep(2500);
  const say = async (text, here, kind) => {
    log(text);
    await bedPage.evaluate(([t, h, k]) => window.__bedSay && window.__bedSay(t, h, k), [text, here ? [].concat(here) : [], kind || '']).catch(() => {});
  };

  /* ---------------- the cast ---------------- */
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
  push([R1, R2].map(r => ({ c: 'riders', id: r.id, f: '*', v: Object.assign({ uid: null, claimedAt: simNow(), avail: true, seen: simNow(), lat: SHOP.lat, lng: SHOP.lng, at: simNow() }, r) })), null);
  push([{ c: 'settings', id: 'dispatch', f: '*', v: { id: 'dispatch', kitchen: true, assign: false, group: true, km: 0.8, wait: 4, max: 3 } }], null);

  /* does a map keep the view a person set? zoom it like a person, let the store change, look again */
  async function viewKept(w, which, what, minReal, poke) {
    const z0 = await w.page.evaluate(k => window.SHOP && window.SHOP.mapZoom(k, 1), which).catch(() => false);
    if (!z0) { check(what + ': the map was there to zoom', false, 'no ' + which + ' map'); return; }
    await sleep(900);
    const v1 = await w.page.evaluate(k => window.SHOP.mapView(k), which);
    const p0 = PUSHES, r0 = REAL;
    if (poke) await poke();
    await until(() => PUSHES - p0 >= 2 && REAL - r0 >= minReal, 'store updates while the map is zoomed', 60000).catch(() => {});
    await sleep(1200);   // every repaint those updates cause has run
    const v2 = await w.page.evaluate(k => window.SHOP.mapView(k), which);
    const same = v1 && v2 && v1.id === v2.id && v1.z === v2.z && Math.abs(v1.lat - v2.lat) < 1e-7 && Math.abs(v1.lng - v2.lng) < 1e-7 && v2.on;
    check(what + ' (' + (PUSHES - p0) + ' store updates, ' + (REAL - r0) + ' of them more than a position)', !!same, JSON.stringify([v1, v2]));
  }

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
      await w.geo(pos.lat, pos.lng);
      POS[riderId] = pos;
      if (++n % 3 === 0) await sample();
      await sleep(step * 1000);
    }
    await w.geo(to.lat, to.lng); POS[riderId] = to;
    await sleep(900); await sample();
    void label;
  }
  // the kitchen: Start (dishes cooked to order) -> (cooks) -> Ready, on the real kitchen screen
  const tk = id => kds.page.locator('.tk', { hasText: String(id) }).first();
  async function cook(id, minutes) {
    await until(() => tk(id).count(), 'the ticket for ' + id + ' on the kitchen screen');
    await simMin(0.6);
    await kds.page.evaluate(inv => { const b = [...document.querySelectorAll('button.done')].find(x => x.dataset.inv === inv), s = b && b.closest('.tk').querySelector('[data-go="prep"]'); if (s) s.click(); }, 'w' + id);   // Start: only on dishes cooked to order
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
      // a real mouse drag across the slider, on the test bed (the tile may be zoomed, so page points are turned into bed points)
      const b = await w.page.evaluate(() => { const e = document.querySelector('#dvSlide'); if (!e) return null; e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(); return { x: r.left, y: r.top, w: r.width, h: r.height }; }).catch(() => null);
      if (b && !HEADLESS) {
        const p1 = await bedPage.evaluate(([n, x, y]) => window.__bedPoint(n, x, y), [w.name, b.x + 24, b.y + b.h / 2]);
        const p2 = await bedPage.evaluate(([n, x, y]) => window.__bedPoint(n, x, y), [w.name, b.x + b.w - 6, b.y + b.h / 2]);
        await bedPage.mouse.move(p1.x, p1.y); await bedPage.mouse.down(); await bedPage.mouse.move(p2.x, p2.y, { steps: 12 }); await bedPage.mouse.up(); await sleep(500);
      }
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
    await say('Six screens in one window, one fake shop. Nothing here touches the real Hayat orders. Riders sign in on their phones…', ['rider1', 'rider2']);
    check('one window, six screens, each served from its own port', ctx.pages().length === 1 && PAGES.length === 6 && new Set(PAGES.map(p => p.base)).size === 6);
    const adm = await Promise.all([board, cust].map(w => w.page.evaluate(() => sessionStorage.getItem('hayat_admin')).catch(() => 'x')));
    check('each screen keeps its own storage (office signed in, customer not)', adm[0] === '1' && adm[1] === null, JSON.stringify(adm));
    {   // the bed's own buttons: tile zoom, fit, focus, back to the grid
      const zt = () => bedPage.locator('#tile-customer .zt').innerText();
      const z0 = parseInt(await zt()); await bedPage.click('#tile-customer [data-z="+"]'); const z1 = parseInt(await zt());
      await bedPage.click('#tile-customer [data-z="fit"]'); const z2 = parseInt(await zt());
      const k0 = parseInt(await bedPage.locator('#tile-kitchen .zt').innerText());
      await bedPage.click('#tile-kitchen [data-z="foc"]'); await sleep(300);
      const foc = await bedPage.evaluate(() => document.getElementById('bed').classList.contains('focus') && document.getElementById('tile-kitchen').classList.contains('big'));
      const kz = parseInt(await bedPage.locator('#tile-kitchen .zt').innerText());
      if (process.env.SHOT) await bedPage.screenshot({ path: process.env.SHOT.replace(/\.png$/, '') + '-focus.png' });
      await bedPage.click('#bgrid'); await sleep(300);
      const back = await bedPage.evaluate(() => !document.getElementById('bed').classList.contains('focus'));
      check('test bed: zoom a tile, fit it, focus one screen, back to the grid', z1 > z0 && z2 === z0 && foc && kz > k0 * 1.3 && back, JSON.stringify([z0, z1, z2, foc, k0, kz, back]));
      if (process.env.SHOT) await bedPage.screenshot({ path: process.env.SHOT });
    }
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
    await cust.nav('/index.html#/cart');
    await cust.page.waitForSelector('[data-go="#/checkout"]');
    await beat(2.5);
    await say('Aysha checks out: her number, her name, and the map pin from her phone\'s GPS.', 'customer');
    await cust.geo(HOMES.aysha.lat, HOMES.aysha.lng);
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
    check('NEW: the kitchen screen shows the online order', await tk(A).count() === 1 && /Website/.test(await tk(A).innerText()));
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
    await runTrip(rA, async () => {
      await cust.page.waitForSelector('#trackmap', { timeout: 20000 }).catch(() => {});
      await sleep(1500);
      // the customer zooms her map; the order changes twice (each change repaints her page): her zoom must stay
      await viewKept(cust, 'track', "FIX: the customer's map keeps her zoom while the order page repaints", 2, async () => {
        for (let i = 0; i < 2; i++) { push([{ c: 'orders', id: A, f: 'editedAt', v: simNow() }], null); await sleep(900); }
      });
    });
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
    await bedPage.evaluate(w => { const s = document.querySelector('#tile-customer .pill'); if (s) s.textContent = w; }, "CUSTOMER'S PHONE · Fathima");
    await beat(3);
    await say('Office accepts all six. Each goes straight to the kitchen screen.', ['board', 'kitchen']);
    for (const [name] of rush) { await board.page.click('[data-adv="' + ids[name] + '|accepted"]'); await sleep(700); }
    await until(() => rush.every(([n]) => order(ids[n]).kitchenAt), 'all six in the kitchen');
    check('rush: all six orders reached the kitchen screen', await until(async () => (await kds.page.locator('.tk').count()) >= 6, 'six tickets').then(() => true).catch(() => false));
    // the office zooms the live map while the rush changes every order: the zoom must stay, the map must not be rebuilt
    const mapKept = viewKept(map, 'admin', "FIX: the office map keeps its zoom while orders change (no rebuild)", 3);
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
    await mapKept;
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
  try { await say(green ? '✅ ALL GREEN — every order delivered, trips grouped as they should. This window closes in ' + KEEP + ' s.' : '❌ RED — ' + fail.length + ' check(s) failed. See the black window. Closing in ' + KEEP + ' s.', PAGES.map(p => p.name), green ? 'done' : 'red'); } catch (e) {}
  if (!HEADLESS) await sleep(KEEP * 1000);
  await browser.close().catch(() => {}); SERVERS.forEach(s => s.close());
  process.exit(green ? 0 : 1);
})().catch(e => { console.error('The simulation could not start:', e); process.exit(1); });
