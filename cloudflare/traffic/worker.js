/* Hayat road-traffic collector — a Cloudflare Worker on the FREE plan, run by a cron every 15 minutes,
   whether or not anyone has the owner app open.

   Each run (≈ 3 TomTom requests, ≈ 288 a day, well inside TomTom's free 2,500 a day):
   1. Route times (TomTom Routing, the same request the owner app makes): drive time now vs with no traffic,
      for the routes in settings/traffic.routes (default Perinthalmanna ↔ Malappuram).
      → settings/trf_YYYY-MM  {d:{day:{"HH:MM":{at, src:'cron', r:[{n,now,free,delay}]}}}}  — the SAME place and shape the
        app's own readings use, so Traffic history, "usual for this hour" and the forecast hint fill in on their own.
   2. Road speed (TomTom Flow Segment Data) at points on the highway: current speed, free-flow speed, travel times,
      confidence, closure. → traffic_flow/{day} {s:{"HH:MM":{pointId:{sp,ff,tt,ftt,cf,cl}}}, pts:{pointId:name}, at}
      NOTE: this is SPEED / CONGESTION, not the number of vehicles. A free licensed vehicle-count feed for this road
      was not found; fast traffic can still be heavy, slow traffic is not more customers.
   3. Health → settings/trf_health {at, ok, routes, points, err}.
   4. v387, once a day from 10:00: TomTom's times for the coming hours (traffic_fc/{day}), Gulf exchange rates (settings/fx)
      and Brent crude (settings/brent); see outlook() below. Health → settings/outlook_health.

   Day = business day (05:00 cut, India time); slot = the 15-minute slot it ran in. Writing the same slot twice just
   overwrites it (safe to retry). Nothing is ever deleted.

   Keys — nothing has to be typed in: both are read from the site's public config.js (SITE_CONFIG, default
   https://personal-majid.github.io/hayat-menu/config.js) when not set on the worker:
     FIREBASE_API_KEY  the web API key (config.js firebase.apiKey)
     TOMTOM_KEY        secret if set; else the key saved in the owner app (settings/traffic.key); else config.js traffic.tomtomKey
     FIREBASE_PROJECT  h-menu (optional)
   Writes go through the Firestore REST API with the web key, which works because the live rules are open
   (Majid's choice). If the rules are ever made strict, this worker needs a service-account token instead. */
import { tg, tgSend, tgPhoto, TG_KINDS0, rs } from './telegram.js';
const TT = 'https://api.tomtom.com';
const DEF_ROUTES = [{ n: 'Perinthalmanna → Malappuram', a: [10.9764, 76.2269], b: [11.0509, 76.0711] }, { n: 'Malappuram → Perinthalmanna', a: [11.0509, 76.0711], b: [10.9764, 76.2269] }];
const DEF_POINTS = [{ id: 'shop', n: 'NH 966 at Hayat', p: [11.0065785, 76.1270507] }];

export default {
  /* two crons: every 15 minutes = traffic / news / outlook (run); TG_CRON (minutes 2, 17, 32, 47) = Telegram (tgRun): missed shop-phone
     calls every run, bills / add-ons / voids / online orders only on the run at minute 2 (once an hour, Majid 15 Dec), or at once when
     the owner app asks (POST /tg). Each cron is its own invocation with its own free-plan budget (10 ms CPU, 50 outside requests). */
  async scheduled(ev, env, ctx){ const tgc = ev && ev.cron === TG_CRON; ctx.waitUntil(tgc ? tgRun(env, null, { bills: new Date(ev.scheduledTime || Date.now()).getUTCMinutes() === 2 }) : run(env)); },
  /* GET / = the last run's result; it runs now only when the last run is over 10 minutes old (the URL is public, so
     opening it repeatedly never spends extra TomTom calls) */
  async fetch(req, env){ const J = o => new Response(JSON.stringify(o, null, 1), { headers: { 'content-type': 'application/json' } });
    if(new URL(req.url).pathname === '/ai') return ai(req, env);   /* v323: Ask Gemini from the owner app */
    if(new URL(req.url).pathname === '/tg') return tgPull(req, env);   /* v429: "Check now" from the owner app */
    if(new URL(req.url).pathname === '/kphoto') return kPhoto(req, env);   /* v625: kitchen wastage photos -> Telegram, never stored */
    if(new URL(req.url).pathname === '/mentions') return mentionsPull(req, env);   /* v518: articles that name Hayat */
    try{ const site = await siteKeys(env), h = await firestore(Object.assign({}, env, { FIREBASE_API_KEY: env.FIREBASE_API_KEY || site.fb })).get('settings/trf_health');
      if(h && h.at && Date.now() - new Date(h.at).getTime() < 10 * 60000) return J(Object.assign({ note: 'last run (runs by itself every 15 minutes)' }, h)); }catch(e){}
    return J(await run(env)); }
};

export async function run(env, now){
  now = now || new Date();
  const site = await siteKeys(env), fs = firestore(Object.assign({}, env, { FIREBASE_API_KEY: env.FIREBASE_API_KEY || site.fb })), { day, slot } = slotOf(now), at = now.toISOString();
  const res = { at, day, slot, routes: 0, points: 0, err: [] };
  let cfg = {}; try{ cfg = (await fs.get('settings/traffic')) || {}; }catch(e){ res.err.push('read settings: ' + e.message); }
  const key = env.TOMTOM_KEY || cfg.key || site.tt; if(!key){ res.err.push('no TomTom key (TOMTOM_KEY secret or the key saved in the owner app)'); await health(fs, res); return res; }
  /* 1. route times */
  const routes = Array.isArray(cfg.routes) && cfg.routes.length ? cfg.routes : DEF_ROUTES, R = [];
  for(const r of routes){ try{
      const j = await getJson(`${TT}/routing/1/calculateRoute/${r.a.join(',')}:${r.b.join(',')}/json?traffic=true&travelMode=car&computeTravelTimeFor=all&key=${encodeURIComponent(key)}`);
      const x = j && j.routes && j.routes[0] && j.routes[0].summary; if(!x) throw new Error('no route');
      const now_ = Math.round(x.travelTimeInSeconds / 60), free = Math.round((x.noTrafficTravelTimeInSeconds || x.travelTimeInSeconds) / 60);
      const row = { n: r.n, now: now_, free, delay: Math.max(Math.round((x.trafficDelayInSeconds || 0) / 60), now_ - free) };
      if(x.historicTrafficTravelTimeInSeconds) row.hist = Math.round(x.historicTrafficTravelTimeInSeconds / 60);   /* v387: TomTom's own typical time for this weekday and hour */
      R.push(row);
    }catch(e){ res.err.push(r.n + ': ' + e.message); } }
  if(R.length){ try{ await fs.patch(`settings/trf_${day.slice(0, 7)}`, { d: { [day]: { [slot]: { at, src: 'cron', r: R } } } }, [`d.\`${day}\`.\`${slot}\``]); res.routes = R.length; }catch(e){ res.err.push('write routes: ' + e.message); } }
  /* 2. road speed at points */
  const pts = Array.isArray(cfg.flow) && cfg.flow.length ? cfg.flow : DEF_POINTS, S = {}, names = {};
  for(const p of pts){ try{
      const j = await getJson(`${TT}/traffic/services/4/flowSegmentData/absolute/10/json?point=${p.p.join(',')}&unit=KMPH&key=${encodeURIComponent(key)}`);
      const f = j && j.flowSegmentData; if(!f) throw new Error('no flow data');
      S[p.id] = { sp: f.currentSpeed, ff: f.freeFlowSpeed, tt: f.currentTravelTime, ftt: f.freeFlowTravelTime, cf: f.confidence, cl: !!f.roadClosure }; names[p.id] = p.n;
    }catch(e){ res.err.push((p.n || p.id) + ': ' + e.message); } }
  if(Object.keys(S).length){ try{ await fs.patch(`traffic_flow/${day}`, { s: { [slot]: S }, pts: names, at }, [`s.\`${slot}\``, ...Object.keys(names).map(k => `pts.\`${k}\``), 'at']); res.points = Object.keys(S).length; }catch(e){ res.err.push('write flow: ' + e.message); } }
  /* 3. v350: news & events, at most once an hour */
  try{ const nh = await fs.get('settings/news_health'); if(!nh || !nh.at || now.getTime() - new Date(nh.at).getTime() > 55 * 60000) res.news = await news(fs, now); }catch(e){ res.err.push('news: ' + e.message); }
  /* 4. v387: the daily outlook pulls (future-departure times, Gulf exchange rates, Brent). ONE part per run and never in a
     run that fetched news: a free Worker may make 50 outside requests per run. From 10:00 India time, up to 6 tries a day.
     Its errors go to settings/outlook_health, never to the traffic health line. */
  if(!res.news && slot >= '10:00'){ try{ const oh = (await fs.get('settings/outlook_health')) || {}, same = oh.day === day;
      if(!same || ((!oh.fc || !oh.fx || !oh.br) && (oh.tries || 0) < 6)) res.outlook = await outlook(fs, key, routes, day, now, same ? oh : null); }catch(e){ res.outlookErr = e.message; } }
  /* 5. v400: where Hayat stands on Google, once a day (only with the PLACES_KEY secret) */
  if(env.PLACES_KEY && !res.news && !res.outlook && slot >= '11:00'){ try{ const gh = (await fs.get('settings/gbiz_health')) || {}, same = gh.day === day;
      if(!same || (!gh.ok && (gh.tries || 0) < 3)) res.rank = await rank(fs, env.PLACES_KEY, day, now, same ? gh : null); }catch(e){ res.rankErr = e.message; } }
  await health(fs, res); return res;
}
/* v410: Telegram alerts (telegram.js). Does nothing until the TG_TOKEN secret is set. */
export const TG_CRON = '* * * * *';   /* v497: every minute, so cashier spends + payments alert instantly; bills stay hourly (minute 2) */
/* v429: the owner app's "Check now". Public URL, so at most one run every 20 s per Worker copy; a run only ever sends what really changed. */
let TG_LAST = 0;
/* v625 (Majid, 20 Dec: wastage "options to add images per day and send that to telegram, not to save on db"): the kitchen page
   POSTs one shrunk JPEG (≤ 2 MB) + a caption; it goes straight to the Telegram chat with sendPhoto and is not kept anywhere.
   Only from the site's own pages; at most 40 photos per 10 minutes per worker copy. */
let KP = { t: 0, n: 0 };
async function kPhoto(req, env){
  const origin = req.headers.get('origin') || '', ok = AI_ORIGINS.includes(origin) || /^http:\/\/localhost:\d+$/.test(origin);
  const H = { 'content-type': 'application/json', 'access-control-allow-origin': ok ? origin : AI_ORIGINS[0], 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'vary': 'origin' };
  const J = (o, st) => new Response(JSON.stringify(o), { status: st || 200, headers: H });
  if(req.method === 'OPTIONS') return new Response(null, { headers: H });
  if(req.method !== 'POST' || !ok) return J({ error: 'not allowed' }, 403);
  if(!env.TG_TOKEN) return J({ error: 'no TG_TOKEN secret' }, 503);
  if(Date.now() - KP.t > 600000) KP = { t: Date.now(), n: 0 }; if(++KP.n > 40) return J({ error: 'too many photos, try in a few minutes' }, 429);
  let fd; try{ fd = await req.formData(); }catch(e){ return J({ error: 'bad form' }, 400); }
  const f = fd.get('photo'); if(!f || typeof f === 'string' || !f.size || f.size > 2e6 || !/^image\//.test(f.type || 'image/jpeg')) return J({ error: 'one photo up to 2 MB' }, 400);
  const cap = String(fd.get('caption') || '').replace(/[<>]/g, '').slice(0, 900);
  try{ const site = await siteKeys(Object.assign({ TOMTOM_KEY: 'x' }, env)), fs = firestore(Object.assign({}, env, { FIREBASE_API_KEY: env.FIREBASE_API_KEY || site.fb }));
    const cfg = (await fs.get('settings/telegram')) || {}; if(!cfg.chat) return J({ error: 'Telegram chat not connected' }, 503);
    const r = await tgPhoto(env.TG_TOKEN, cfg.chat, await f.arrayBuffer(), cap); return J({ r }, r === 'ok' ? 200 : 502); }
  catch(e){ return J({ error: String(e.message || e).slice(0, 120) }, 500); } }
async function tgPull(req, env){
  const origin = req.headers.get('origin') || '', ok = AI_ORIGINS.includes(origin) || /^http:\/\/localhost:\d+$/.test(origin);
  const H = { 'content-type': 'application/json', 'access-control-allow-origin': ok ? origin : AI_ORIGINS[0], 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'vary': 'origin' };
  if(req.method === 'OPTIONS') return new Response(null, { headers: H });
  if(req.method !== 'POST') return new Response(JSON.stringify({ error: 'POST only' }), { status: 405, headers: H });
  if(Date.now() - TG_LAST < 20000) return new Response(JSON.stringify({ busy: 'checked a moment ago' }), { headers: H });
  TG_LAST = Date.now();
  return new Response(JSON.stringify(await tgRun(env, null, { bills: true, force: true })), { headers: H }); }
/* 26 Dec 2026: this ran every minute and asked the shop's database 7 things each time, 10,000 reads a day of the 50,000 that are free, and the shop's own apps
   stood still. Now: what it remembers and its settings live on our own server (D1, table kv). Payments, bill photos and missed calls come from the phones server
   and stay instant. The four things only Firestore knows (cashier spends, kitchen requests, day close, shop PC) are asked every 5 minutes while the shop is open
   (10 AM - 2 AM) and every 30 minutes at night: about 1,000 a day. */
export const slowDue = now => { const i = new Date(now.getTime() + 5.5 * 3600e3), h = i.getUTCHours(), m = i.getUTCMinutes(); return h >= 10 || h < 2 ? m % 5 === 0 : m % 30 === 0; };
const kvIn = async (env, k) => { if(!env.DB) return null; const r = await env.DB.prepare('SELECT v FROM kv WHERE k=?').bind(k).first(); return r ? JSON.parse(r.v) : null; };
const kvOut = async (env, k, v) => { if(env.DB) await env.DB.prepare('INSERT OR REPLACE INTO kv(k,v) VALUES(?,?)').bind(k, JSON.stringify(v)).run(); };
/* the settings, at most 10 minutes old; the owner's "Check now" reads them fresh. If Firestore does not answer, the last ones count. */
async function tgCfg(env, fs, now, force){ const o = await kvIn(env, 'tgcfg'); if(o && !force && now.getTime() - o.at < 10 * 60e3) return o.c;
  try{ const c = (await fs.get('settings/telegram')) || {}; await kvOut(env, 'tgcfg', { at: now.getTime(), c }); return c; }catch(e){ if(o) return o.c; throw e; } }
export async function tgRun(env, now, o){ now = now || new Date(); o = o || { bills: true }; if(!env.TG_TOKEN) return { off: 'no TG_TOKEN secret' };
  try{ const site = await siteKeys(Object.assign({ TOMTOM_KEY: 'x' }, env)), fs = firestore(Object.assign({}, env, { FIREBASE_API_KEY: env.FIREBASE_API_KEY || site.fb }));
    const r = o.bills ? await tg(env, fs, slotOf(now).day, now) : { bills: 'next hourly run' };
    const cfg = await tgCfg(env, fs, now, !!o.force), slow = !!o.force || !env.DB || slowDue(now);
    try{ r.calls = await tgCalls(env, fs, cfg); }catch(e){ r.calls = { err: String(e.message || e).slice(0, 120) }; }
    try{ r.feed = await tgFeed(env, fs, now, cfg, slow); }catch(e){ r.feed = { err: String(e.message || e).slice(0, 120) }; }
    if(fs.reads) try{ await fs.used('alerts', fs.reads()); }catch(e){}
    return r; }catch(e){ return { err: String(e.message || e) }; } }
/* v428: missed shop-phone calls nobody returned (10-60 min old, once per number a day) come from the hayat-phones Worker over
   the PHONES service binding (its named entrypoint "Calls" is not reachable from the internet) and go to the same chat. */
export async function tgCalls(env, fs, cfg){
  if(!env.PHONES) return { off: 'no PHONES binding' };
  cfg = cfg || (await fs.get('settings/telegram')) || {}; const kinds = Object.assign({}, TG_KINDS0, cfg.kinds || {});
  if(!cfg.chat || cfg.on === false || !kinds.calls) return { off: 'chat not connected or calls off' };
  const p = await env.PHONES.pending(); if(!p.items.length) return { n: 0 };
  const done = [];
  for(const it of p.items){ const r = await tgSend(env.TG_TOKEN, cfg.chat, it.text); if(r === 'retry') break; done.push(it.key); }
  if(done.length) await env.PHONES.done(p.day, done);
  return { n: done.length }; }
/* v497 — INSTANT alerts (every minute): a cashier spend entered in the owner app (cash_exp), and each payment IN/OUT read from
   bank SMS + GPay/PhonePe/Paytm notifications on the shop phones. Payments are deduped (a bank SMS and the app notification for the
   same amount within 3 min are ONE) in the phones Worker (Pays entrypoint) AND again here by key, so nothing is sent twice.
   First run of a day / first ever = a silent baseline (no flood of what is already there). State in settings/tg_feed. */
function spendTxt(L){ const tender = L.mode === 'split' ? `cash ${rs(L.cash || 0)} + GPay ${rs(L.gpay || 0)}` : (L.mode === 'gpay' ? 'GPay' : 'cash');
  const item = [L.q ? `${L.q}${L.unit ? ' ' + L.unit : ''}` : '', L.cat].filter(Boolean).join(' \u00b7 ');
  return `\u{1F4B8} Spend \u00b7 ${rs(L.amt)} \u00b7 ${L.vendor || '\u2014'}${item ? '\n' + item : ''}\n${tender}${L.by ? ' \u00b7 by ' + L.by : ''}`; }
function payTxt(p){ const party = p.party || p.from || p.to || p.vpa || '';   // who: payee for money out, sender for money in (bank credits carry none)
  const via = p.via ? ' \u00b7 ' + p.via : '';
  const bal = p.bal != null ? ' \u00b7 bal ' + rs(p.bal) : '';   // running bank balance from the SMS (the one extra thing a credit carries)
  const how = p.src === 'both' ? '' : (p.src === 'sms' ? ' \u00b7 bank SMS' : p.app ? ' \u00b7 ' + String(p.app).split('.').pop() : '');
  return p.dir === 'in' ? `\u{1F4B0} Received ${rs(p.amt)}${party ? ' \u00b7 from ' + party : ''}${via}${bal}${how}` : `\u{1F4E4} Paid ${rs(p.amt)}${party ? ' \u00b7 to ' + party : ''}${via}${bal}${how}`; }
const kitQ = (q, u) => { q = +q || 0; if(u === 'kg' && q > 0 && q < 1) return Math.round(q * 1000) + ' g'; const n = Math.round(q * 100) / 100; return n + ' ' + (u === 'pcs' && n === 1 ? 'pc' : (u || '')); };
export function cashTxt(x){ const r = v => v == null ? '\u2014' : rs(v), have = (+x.cash || 0) + (+x.gpay || 0), d = x.diff;
  return `\u{1F4B5} Day close \u00b7 ${x.day || ''}${x.by ? ' \u00b7 ' + x.by : ''}\nCash ${r(x.cash)} \u00b7 GPay ${r(x.gpay)}${+x.card ? ' \u00b7 Card ' + r(x.card) : ''}${+x.banked ? ' \u00b7 Banked ' + r(x.banked) : ''}\nSales ${r(x.sales)} \u00b7 Paid out ${r(x.spend)} \u00b7 Have ${r(have)}${d == null ? '' : Math.abs(d) <= 100 ? '\n\u2705 Matches' : '\n' + (d < 0 ? 'Short ' : 'Extra ') + r(Math.abs(d))}`; }
export function kitTxt(x){ const d = String(x.day || ''); let when = '';
  if(/^\d{8}$/.test(d)){ const t = new Date(Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8) + 1)); when = ' \u00b7 for ' + t.toUTCString().slice(0, 11); }
  const L = (x.lines || []).map(l => '\u2022 ' + (l.n || l.k) + ' \u2014 ' + kitQ(l.q, l.u)).join('\n');
  return `\u{1F6D2} Kitchen request${x.edited ? ' (updated)' : ''} \u00b7 ${x.mn || x.m}${x.mr ? ' (' + x.mr + ')' : ''}${when}\n${L}${x.text ? '\n\u{1F4DD} ' + x.text : ''}`; }
export async function tgFeed(env, fs, now, cfg, slow){ if(slow === undefined) slow = true;
  if(!env.TG_TOKEN) return { off: 'no token' };
  cfg = cfg || (await fs.get('settings/telegram')) || {}; if(!cfg.chat || cfg.on === false) return { off: 'not connected' };
  const kinds = Object.assign({}, TG_KINDS0, cfg.kinds || {});
  const kitOn = kinds.kitchen !== false, cashOn = kinds.cashclose !== false;   /* v558 cashier day close: default ON, off with kinds.cashclose = false */   // v546 kitchen app requests: default ON, off with settings/telegram.kinds.kitchen = false
  if(!kinds.spend && !kinds.payin && !kinds.payout && !kinds.pc && !kinds.billpic && !kinds.missnow && !kitOn && !cashOn) return { off: 'all off' };
  const day = slotOf(now).day, nowMs = now.getTime();
  let st = await kvIn(env, 'tgfeed'); if(!st) try{ st = (await fs.get('settings/tg_feed')) || {}; }catch(e){ if(!env.DB) throw e; st = {}; }   /* nothing known and no answer: start silently from now, never a flood */
  const ev = []; const pics = []; let dirty = false;
  /* cashier spends (cash_exp/{business day}.lines) */
  if(slow && kinds.spend){ try{
    const doc = (await fs.get('cash_exp/' + day)) || {}, lines = (Array.isArray(doc.lines) ? doc.lines : Object.values(doc.lines || {})).filter(L => L && L.amt).sort((a, b) => (+a.at || 0) - (+b.at || 0));   /* the cashier app saves them by id, not as a list */
    const sameDay = st.spDay === day, seen = sameDay ? (st.spSeen || {}) : {}, first = !st.spInit || !st.spMap;   /* silent only the very first time */
    for(const L of lines){ const id = String(L.at || '') + '|' + Math.round(+L.amt || 0) + '|' + (L.vendor || ''); if(seen[id]) continue; seen[id] = 1; dirty = true; if(!first) ev.push(spendTxt(L)); }
    if(st.spErr || !st.spMap || !sameDay){ delete st.spErr; dirty = true; } st.spDay = day; st.spSeen = seen; st.spInit = 1; st.spMap = 1;
  }catch(e){ st.spErr = String(e.message || e).slice(0, 80); } }
  /* payments IN / OUT from the phones (Pays binding), deduped again by key here */
  if((kinds.payin || kinds.payout) && env.PHONESPAY){ try{
    const res = await env.PHONESPAY.recent(), pays = res.pays || [], sent = st.paySent || {}, first = !st.payInit;
    for(const pp of pays){ if(sent[pp.key]) continue; sent[pp.key] = nowMs; dirty = true; if(!first && (pp.dir === 'in' ? kinds.payin : kinds.payout)) ev.push(payTxt(pp)); }
    for(const k in sent) if(nowMs - sent[k] > 30 * 60e3){ delete sent[k]; dirty = true; }
    st.paySent = sent; st.payInit = 1;
  }catch(e){ st.payErr = String(e.message || e).slice(0, 80); dirty = true; } }
  /* v520: bill photos from the cashier phone (camera + WhatsApp vendor bills), posted with the phone they came from.
     First run = a silent baseline (set the cursor, send nothing) so old bills do not flood. picsSince only returns
     photos captured in the last ~36 h, so a big backfill of months-old bills never pings Telegram. */
  if(kinds.billpic && env.PHONESPAY){ try{
    const first = !st.picInit;
    if(first){ st.picSince = nowMs; st.picInit = 1; dirty = true; }   // baseline: only bills that arrive from now on
    else { const res = await env.PHONESPAY.picsSince(st.picSince || nowMs); for(const pic of (res.pics || [])){ pics.push(pic); } if(res.maxGot && res.maxGot > (st.picSince || 0)){ st.picSince = res.maxGot; dirty = true; } }
  }catch(e){ st.picErr = String(e.message || e).slice(0, 80); dirty = true; } }
  /* v527: immediate missed-call heads-up — every new missed/rejected call the moment the phones sync it (the "calls" kind
     is the 10-min "nobody returned" escalation; this is the instant ping). First run baselines so history never floods. */
  if(kinds.missnow && env.PHONES){ try{
    if(!st.missInit){ st.missSince = nowMs; st.missInit = 1; dirty = true; }
    else { const res = await env.PHONES.since(st.missSince || nowMs); for(const it of (res.items || [])){ ev.push(it.text); } if(res.maxAt && res.maxAt > (st.missSince || 0)){ st.missSince = res.maxAt; dirty = true; } }
  }catch(e){ st.missErr = String(e.message || e).slice(0, 80); dirty = true; } }
  /* v546: KITCHEN APP REQUESTS (kitchen.html). Every new "Request" (kchat_msgs kind 'need') a master saves goes to the chat,
     one message each. One small query a minute (at > cursor, max 20). First run = a silent baseline at "now". */
  if(slow && kitOn){ try{
    if(!st.kitInit){ st.kitAt = nowMs; st.kitInit = 1; dirty = true; }
    else { const L = await fs.query('kchat_msgs', 'at', st.kitAt || nowMs, ['at', 'kind', 'm', 'mn', 'mr', 'lines', 'text', 'day', 'edited']);
      for(const x of L){ if(+x.at > (st.kitAt || 0)){ st.kitAt = +x.at; dirty = true; } if(x.kind === 'need' && (x.lines || []).length) ev.push(kitTxt(x)); } }
  }catch(e){ st.kitErr = String(e.message || e).slice(0, 80); dirty = true; } }
  /* v558: CASHIER DAY CLOSE (cash.html -> cashbook/{day}). Each save of the day close goes to the chat. Silent baseline. */
  if(slow && cashOn){ try{
    if(!st.cashInit){ st.cashAt = nowMs; st.cashInit = 1; dirty = true; }
    else { const L = await fs.query('cashbook', 'at', st.cashAt || nowMs, ['at', 'day', 'cash', 'gpay', 'card', 'banked', 'sales', 'spend', 'diff', 'by']);
      for(const x of L){ if(+x.at > (st.cashAt || 0)){ st.cashAt = +x.at; dirty = true; } if(x.cash != null) ev.push(cashTxt(x)); } }
  }catch(e){ st.cashErr = String(e.message || e).slice(0, 80); dirty = true; } }
  /* v644 (Majid, 22 Dec: the feed is his alone): NIGHTLY "WHO SENT WHAT" from the kitchen app, once a night at about 1:30 AM IST
     for the working day just closed (kitchen days start 5 AM). App entries only; "–" = not in the app (they may have used WhatsApp). */
  if(kinds.kitday !== false){ try{
    const ist = new Date(nowMs + 5.5 * 3600e3), istH = ist.getUTCHours(), istM = ist.getUTCMinutes();
    if(istH === 1 && istM >= 30 && istM < 45){
      const b = new Date(nowMs + 0.5 * 3600e3), d = b.toISOString().slice(0, 10).replace(/-/g, '');   /* IST - 5 h = the kitchen day */
      if(st.kdDay !== d){ const start = Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8), 5) - 5.5 * 3600e3; let since = start, L = [];
        for(let i = 0; i < 6; i++){ const P = await fs.query('kchat_msgs', 'at', since, ['at', 'kind', 'm', 'mn', 'day', 'lines', 'to', 'src']); L = L.concat(P); if(P.length < 20) break; since = +P[P.length - 1].at; }
        ev.push(kitDayTxt(L.filter(x => x.day === d && x.src !== 'wa'), d)); st.kdDay = d; dirty = true; } }
  }catch(e){ st.kdErr = String(e.message || e).slice(0, 80); dirty = true; } }
  /* v498: shop PC watchdog (vm_meta/health) — one alert per incident so Majid can watch the shop PC from away.
     Silence is held back during the shut hours (01:00-10:30 IST), when the PC may be off on purpose. */
  if(slow && kinds.pc){ try{
    const h = (await fs.get('vm_meta/health')) || {}, atStr = h.at;
    const ist = new Date(nowMs + 5.5 * 3600e3), istH = ist.getUTCHours(), istM = ist.getUTCMinutes();
    const closed = istH >= 1 && (istH < 10 || (istH === 10 && istM < 30));
    if(atStr){
      const atMs = new Date(String(atStr).replace(' ', 'T') + '+05:30').getTime(), age = nowMs - atMs;
      if(age > 20 * 60e3){ if(!st.pcSilent && !closed){ ev.push(`\u{1F5A5} Shop PC silent ${Math.round(age / 60e3)} min (power / internet / PC off?)`); st.pcSilent = 1; dirty = true; } }
      else if(st.pcSilent){ ev.push('\u2705 Shop PC back'); st.pcSilent = 0; dirty = true; }
      if(age <= 20 * 60e3 && atStr !== st.pcAt){
        const first = !st.pcInit;
        if(h.ok === false){ st.pcBadN = (st.pcBadN || 0) + 1; if(!first && st.pcBadN >= 2 && !st.pcBadAlerted){ const bad = Object.entries(h.tasks || {}).filter(([, t]) => t && t.ok === false).map(([k, t]) => k + (t && t.note ? ': ' + t.note : '')).join('; ') || 'a task is failing'; ev.push('\u26A0 Shop PC: ' + bad); st.pcBadAlerted = 1; } }
        else { st.pcBadN = 0; st.pcBadAlerted = 0; }
        const svc = h.svc || {};
        if(svc.err && /rolled back|put back/i.test(svc.err)){ if(!first && st.pcSvcErr !== svc.err) ev.push('\u21A9 Shop PC update rolled back: ' + String(svc.err).slice(0, 120)); st.pcSvcErr = svc.err; }
        else st.pcSvcErr = '';
        if(!first && st.pcSvcV != null && svc.v != null && svc.v !== st.pcSvcV) ev.push('\u{1F504} Shop PC service updated to v' + svc.v);
        if(svc.v != null) st.pcSvcV = svc.v;
        st.pcAt = atStr; st.pcInit = 1; dirty = true;
      }
    }
  }catch(e){ st.pcErr = String(e.message || e).slice(0, 80); } }
  let sent = 0;
  for(const m of ev){ const r = await tgSend(env.TG_TOKEN, cfg.chat, m); if(r === 'ok') sent++; else if(r === 'retry') break; }
  /* bill photos: fetch each image from the phones Worker and post it with a caption naming the phone.
     cfg.billpicSrc (set in the owner app): 'both' (default) | 'cam' (counter camera bills) | 'wa' (WhatsApp vendor bills). */
  const picSrc = cfg.billpicSrc || 'both';
  let picsSent = 0;
  for(const pic of pics){ try{
    if(picSrc === 'cam' && pic.src === 'wa') continue;
    if(picSrc === 'wa' && pic.src !== 'wa') continue;
    const buf = await env.PHONESPAY.picBytes(pic.dev, pic.id); if(!buf) continue;
    const t = new Date(pic.at + 5.5 * 3600e3), hh = t.getUTCHours(), mm = String(t.getUTCMinutes()).padStart(2, '0'), ap = hh >= 12 ? 'pm' : 'am', h12 = hh % 12 || 12;
    const cap = `\u{1F9FE} Bill \u00b7 ${pic.phone || 'phone'}${pic.src === 'wa' ? ' \u00b7 WhatsApp' : ''} \u00b7 ${h12}:${mm} ${ap}`;
    const r = await tgPhoto(env.TG_TOKEN, cfg.chat, buf, cap); if(r === 'ok') picsSent++; else if(r === 'retry') break;
  }catch(e){ st.picErr = String(e.message || e).slice(0, 80); dirty = true; } }
  if(dirty || slow && env.DB && !st.moved){ if(env.DB){ st.moved = 1; await kvOut(env, 'tgfeed', st); } else await fs.patch('settings/tg_feed', st, null); }
  return { sent, ev: ev.length, pics: picsSent }; }
/* v387 OUTLOOK. fc: TomTom's travel time for a FUTURE departure (departAt) at each clock hour 12:00-23:00 India time today,
   per route -> traffic_fc/{day} {at, day, r:{"0":{n, h:{"12":{t, free, hist}}}}} (about 24 requests a day). It is LOGGED so the
   owner app can score it against what the 15-minute log later recorded; it is shown only with that score.
   fx: rupees per AED / SAR / QAR / KWD / OMR / USD from api.frankfurter.dev v2 (central-bank reference rates, no key) ->
   settings/fx {at, d:{date:{AED:..}}}; the first run fills from 1 Jul 2026. br: Brent crude, dollars a barrel, from
   datahub.io's daily file (itself from the US EIA, about a week behind) -> settings/brent {at, d:{date:price}}.
   Context for the owner; none of it enters the sales forecast. */
const FX_CUR = ['AED', 'SAR', 'QAR', 'KWD', 'OMR', 'USD'], FX_URL = 'https://api.frankfurter.dev/v2/rates', BRENT_URL = 'https://datahub.io/core/oil-prices/r/brent-daily.csv';
export async function outlook(fs, key, routes, day, now, prev){
  const p2 = n => String(n).padStart(2, '0'), at = now.toISOString(), o = { day, at, tries: ((prev && prev.tries) || 0) + 1, fc: (prev && prev.fc) || 0, fx: (prev && prev.fx) || 0, br: (prev && prev.br) || 0, err: '' };
  const keep = (d, n) => { const k = Object.keys(d).sort().slice(-n), x = {}; k.forEach(i => x[i] = d[i]); return x; };
  try{
    if(!o.fc){ const r = {}; let n = 0;
      for(let i = 0; i < routes.length; i++){ const h = {};
        for(let hh = 12; hh <= 23; hh++){ const dep = `${day}T${p2(hh)}:00:00+05:30`; if(new Date(dep).getTime() <= now.getTime() + 5 * 60000) continue;
          const j = await getJson(`${TT}/routing/1/calculateRoute/${routes[i].a.join(',')}:${routes[i].b.join(',')}/json?traffic=true&travelMode=car&computeTravelTimeFor=all&departAt=${encodeURIComponent(dep)}&key=${encodeURIComponent(key)}`);
          const x = j && j.routes && j.routes[0] && j.routes[0].summary; if(!x) continue;
          const e = { t: Math.round(x.travelTimeInSeconds / 60), free: Math.round((x.noTrafficTravelTimeInSeconds || x.travelTimeInSeconds) / 60) };
          if(x.historicTrafficTravelTimeInSeconds) e.hist = Math.round(x.historicTrafficTravelTimeInSeconds / 60); h[String(hh)] = e; n++; }
        r[String(i)] = { n: routes[i].n, h }; }
      if(n) await fs.patch('traffic_fc/' + day, { at, day, r }, ['at', 'day', 'r']); o.fc = n || -1;   /* -1 = asked, nothing left to ask (run after 23:00) */ }
    else if(!o.fx){ const cur = (await fs.get('settings/fx')) || {}, d = cur.d || {}, put = (dt, q, v) => { if(!(v > 0) || !/^\d{4}-\d\d-\d\d$/.test(dt)) return; (d[dt] = d[dt] || {})[q] = Math.round(v * 10000) / 10000; }; let n = 0;
      if(Object.keys(d).length < 30){ for(const c of FX_CUR){ const L = await getJson(`${FX_URL}?base=${c}&quotes=INR&from=2026-07-01`); (Array.isArray(L) ? L : []).forEach(x => { put(x.date, c, +x.rate); n++; }); } }
      else { const L = await getJson(`${FX_URL}?base=INR&quotes=${FX_CUR.join(',')}`); (Array.isArray(L) ? L : []).forEach(x => { if(+x.rate > 0){ put(x.date, x.quote, 1 / +x.rate); n++; } }); }
      if(!n) throw new Error('no exchange rates came back'); await fs.patch('settings/fx', { at, d: keep(d, 400) }, ['at', 'd']); o.fx = n; }
    else if(!o.br){ const r = await fetch(BRENT_URL); if(!r.ok) throw new Error('Brent file HTTP ' + r.status); const d = {};
      (await r.text()).split(/\r?\n/).slice(-260).forEach(l => { const m = l.match(/^(\d{4}-\d\d-\d\d),([\d.]+)/); if(m && +m[2] > 0) d[m[1]] = +m[2]; });
      const n = Object.keys(d).length; if(!n) throw new Error('Brent file had no rows'); await fs.patch('settings/brent', { at, d }, ['at', 'd']); o.br = n; }
  }catch(e){ o.err = String(e.message || e).slice(0, 300); }
  try{ await fs.patch('settings/outlook_health', o, null); }catch(e){}
  return o;
}
/* v400 GOOGLE RANK. Once a day from 11:00 India time, only when the PLACES_KEY secret is set: Google Places Text Search (New)
   for each search word at each point -> where Hayat stands in the first 20. Only place IDs are asked for (field mask places.id)
   and only IDs are stored (Google lets place IDs be kept; names and ratings may not be). gbiz_rank/{YYYY-MM}
   {d:{day:{"mandi@shop":{r (0 = not in the first 20), n, top:[5 ids]}}}}; settings/gbiz_health {day, at, ok, n, tries, err}.
   Words and points: settings/gbiz {q:[..], pts:[{id,n,p:[lat,lng]}], pid}. Never in a run that fetched news or the outlook. */
const GB_Q = ['mandi', 'mandhi', 'restaurant', 'best restaurant', 'alfaham', 'family restaurant'];
const GB_PTS = [{ id: 'shop', n: 'At the shop', p: [11.0065785, 76.1270507] }, { id: 'pmna', n: 'Perinthalmanna', p: [10.9764, 76.2269] }, { id: 'mlp', n: 'Malappuram', p: [11.0509, 76.0711] }];
const GB_PID = 'ChIJ6e-dHwDLpzsRJqS5O3bgSV8';
export const gbKey = (q, id) => String(q).trim().toLowerCase().replace(/[^a-z0-9]+/g, '-') + '@' + id;
export async function rank(fs, pkey, day, now, prev){
  const o = { day, at: now.toISOString(), ok: false, n: 0, tries: ((prev && prev.tries) || 0) + 1, err: '' }, D = {};
  try{ const cfg = (await fs.get('settings/gbiz')) || {}, Q = (Array.isArray(cfg.q) && cfg.q.length ? cfg.q : GB_Q).slice(0, 8), P = (Array.isArray(cfg.pts) && cfg.pts.length ? cfg.pts : GB_PTS).slice(0, 4), pid = cfg.pid || GB_PID;
    for(const q of Q) for(const p of P){
      const r = await fetch('https://places.googleapis.com/v1/places:searchText', { method: 'POST', headers: { 'content-type': 'application/json', 'X-Goog-Api-Key': pkey, 'X-Goog-FieldMask': 'places.id' },
        body: JSON.stringify({ textQuery: q, pageSize: 20, locationBias: { circle: { center: { latitude: p.p[0], longitude: p.p[1] }, radius: 5000 } } }) });
      if(!r.ok) throw new Error('Google HTTP ' + r.status + ' ' + (await r.text()).replace(/\s+/g, ' ').slice(0, 160));
      const ids = (((await r.json()) || {}).places || []).map(x => x.id); D[gbKey(q, p.id)] = { r: ids.indexOf(pid) + 1, n: ids.length, top: ids.slice(0, 5) }; o.n++; }
    await fs.patch('gbiz_rank/' + day.slice(0, 7), { d: { [day]: D } }, ['d.`' + day + '`']); o.ok = true;
  }catch(e){ o.err = String(e.message || e).slice(0, 300); }
  try{ await fs.patch('settings/gbiz_health', o, null); }catch(e){}
  return o;
}
/* v350 NEWS & EVENTS (ChatGPT review P05-001/005/007/010/020/023): free Google News RSS searches for what can move a day at
   Hayat - hartal / bandh, district school holidays, rain alerts, NH 966 road trouble, football / cricket, Gulf jobs, food prices,
   local news. One doc per business day news/{day} {items:{id:{t,l,s,p,c,q,seen}}}; only NEW items are written (1 read + 1 write).
   Headlines are shown in the app for the owner to confirm; they never change the forecast by themselves. */
export const NEWS_Q = [
  ['local', 'Malappuram'], ['local', 'Perinthalmanna OR Makkaraparamba OR Mankada OR Kottakkal'],
  ['shutdown', 'hartal Kerala OR bandh Kerala OR harthal Malappuram'], ['school', 'Malappuram collector holiday schools'],
  ['weather', 'Malappuram rain alert'], ['road', 'NH 966 OR "Kozhikode Palakkad highway" accident OR block'],
  ['football', 'Kerala Blasters match'], ['football', 'sevens football Malappuram'], ['cricket', 'India cricket match today'],
  ['gulf', 'Gulf Malayali jobs OR Saudi expatriates Kerala'], ['price', 'Kerala chicken price'],
  ['shutdown', 'ഹർത്താൽ'], ['school', 'മലപ്പുറം അവധി'],
  /* v352: more of the district + every cost line a mandi kitchen buys */
  ['local', 'Manjeri OR Tirur OR Nilambur OR Ponnani OR Kondotty OR Valanchery OR Areekode'], ['local', 'Malappuram festival OR nercha OR uroos OR pooram'],
  ['road', 'Malappuram traffic OR Perinthalmanna traffic OR Angadippuram OR Pandikkad road'], ['price', 'Kerala LPG price OR commercial cylinder price'],
  ['price', 'Kerala fish price OR mathi price OR seer fish'], ['price', 'Kerala vegetable price OR onion price OR tomato price'], ['price', 'Kerala rice price OR basmati price'],
  ['local', 'മലപ്പുറം'], ['price', 'കോഴി വില']
];
/* a headline must name what matters for its kind, else it is dropped (first dry run 26 Nov: "Eagle Thane Strikers" under
   hartal, car-sale ads under local, cricket team pages under cricket) */
const PLACE = /Malappuram|Perinthalmanna|Makkaraparamba|Mankada|Kottakkal|Manjeri|Valanchery|Kerala|Keralam|മലപ്പുറം|കേരള/i;
export const CAT_RULES = [
  ['shutdown', t => /hartal|harthal|bandh|ഹർത്താൽ/i.test(t) && !/cricket|T20|strikers/i.test(t)],
  ['school', t => /holiday|അവധി/i.test(t) && /school|college|collector|educational|വിദ്യാലയ/i.test(t)],
  ['weather', t => /alert|heavy rain|downpour|flood|cyclone|മഴ/i.test(t) && PLACE.test(t)],
  ['road', t => /\baccidents?\b|road block|blocked|diversion|traffic jam|landslide|അപകടം|ഗതാഗത/i.test(t) && !/firing|shooting/i.test(t) && /NH ?966|highway|Malappuram|Perinthalmanna|Mankada|Kottakkal|Palakkad|Kozhikode/i.test(t) && !/Ras Al|UAE|Saudi|Dubai/i.test(t)],
  ['football', t => /Kerala Blasters|sevens|Malappuram FC|Santosh Trophy|Super League Kerala|ഫുട്ബോൾ/i.test(t)],
  ['cricket', t => /\bIndia\b|\bIND\b|IPL|Kerala Cricket League|Sanju/i.test(t) && /vs|match|final|series|World Cup/i.test(t) && !/scorecards|statistics|squads/i.test(t)],
  ['gulf', t => /Gulf|Saudi|UAE|Qatar|Oman|Kuwait|Bahrain|expat|pravasi|NRK|പ്രവാസി/i.test(t) && /Kerala|Keralam|Malayali|Indian|India|മലയാളി/i.test(t)],
  ['price', t => /price|rate|cost|inflation|വില/i.test(t) && /chicken|broiler|poultry|biryani|sadya|catering|LPG|cylinder|vegetable|onion|tomato|\brice\b|basmati|\begg|fish|mathi|seer|കോഴി/i.test(t) && /Kerala|Keralam|Malappuram|Kozhikode|India|poultry body|കേരള/i.test(t) && !/Mumbai|Bengal|Nellore|Delhi|Bengaluru|Chennai|Hyderabad|Pune|TVS|bike|car\b/i.test(t)],
  ['local', t => /Malappuram|Perinthalmanna|Makkaraparamba|Mankada|Kottakkal|Manjeri|Tirur|Nilambur|Ponnani|Kondotty|Valanchery|Areekode|Angadippuram|Pandikkad|മലപ്പുറം|പെരിന്തൽമണ്ണ|മഞ്ചേരി/i.test(t) && !/for sale|second hand|gold rate|cartrade|prediction & tips/i.test(t)]];
const ent = t => String(t || '').replace(/<!\[CDATA\[|\]\]>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/<[^>]+>/g, '').trim();
export function parseRss(xml){ const out = []; const re = /<item>([\s\S]*?)<\/item>/g; let m; while((m = re.exec(xml))){ const g = tag => { const x = new RegExp('<' + tag + '[^>]*>([\\s\\S]*?)</' + tag + '>').exec(m[1]); return x ? ent(x[1]) : ''; };
    let l = g('link'); const bu = /[?&]url=([^&]+)/.exec(l); if(/bing\.com\/news\/apiclick/.test(l) && bu){ try{ l = decodeURIComponent(bu[1]); }catch(e){} }
    out.push({ t: g('title'), l, p: g('pubDate'), s: g('source') || g('News:Source') }); } return out; }
const hid = s => { let h = 2166136261; for(let i = 0; i < s.length; i++){ h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0).toString(36); };
/* v352: does it matter for Hayat, and why (shown on the app's "⭐ Matters for Hayat") */
export function why(c, t){ const T = t.toLowerCase();
  if(c === 'price'){ if(/chicken|broiler|poultry|കോഴി/.test(T)) return 'Chicken is our biggest cost — a rise hits every mandi and alfaham plate'; if(/lpg|cylinder|gas/.test(T)) return 'Gas cost for the kitchen'; if(/fish|mathi|seer|ayala/.test(T)) return 'Fish dishes cost (king fish, fry)'; if(/\brice\b|basmati/.test(T)) return 'Mandi rice cost'; if(/onion|tomato|vegetable/.test(T)) return 'Vegetable cost'; if(/biryani|sadya|catering|food/.test(T)) return 'Food prices around us — customers compare'; if(/petrol|diesel|fuel/.test(T)) return 'Delivery and transport cost'; return ''; }
  if(c === 'shutdown') return AWAY.test(t) ? '' : 'A hartal / bandh can close the highway and empty the restaurant';
  if(c === 'school') return 'School holidays bring families out (Onam break ran +21%)';
  if(c === 'weather') return /red|orange|heavy/.test(T) && /malappuram|districts|kerala/.test(T) && !/thiruvananthapuram|kochi|ernakulam/.test(T) ? 'Heavy-rain alert — fewer travellers on the road, more parcels' : '';
  if(c === 'road') return 'Road trouble on our route — fewer stops, late deliveries';
  if(c === 'football') return /blasters/.test(T) && /\bvs\b|match|preview|prediction|fixture|kick-?off|clash/.test(T) ? 'Kerala Blasters match — evening crowd can shift' : /sevens/.test(T) ? 'Local sevens football crowd nearby' : '';
  if(c === 'gulf') return 'Gulf news moves Malappuram family spending';
  if(c === 'local') return /festival|nercha|uroos|pooram|fest\b|expo|exhibition|wedding|marriage/.test(T) ? 'Local event — crowds nearby' : /accident|road|traffic|closed|block/.test(T) ? 'Local road trouble' : '';
  return ''; }
/* v427: a hartal named in another state or country is not Hayat's (17 Dec: a Kharar, Punjab hartal was starred) - same list as owner.html NEWS_AWAY */
const AWAY = /punjab|mohali|kharar|chandigarh|haryana|delhi|mumbai|maharashtra|karnataka|bengaluru|bangalore|mangaluru|mangalore|tamil ?nadu|chennai|coimbatore|telangana|hyderabad|andhra|bengal|kolkata|bihar|odisha|assam|manipur|gujarat|rajasthan|uttar pradesh|jharkhand|bangladesh|nepal|pakistan|sri lanka|മൊഹാലി|ഖരാർ|പഞ്ചാബ്|ഡൽഹി|മുംബൈ|കർണാടക|ബംഗളൂരു|തമിഴ്|ചെന്നൈ|ബംഗാൾ|ബിഹാർ|ബംഗ്ലാദേശ്|ഹൈദരാബാദ്|മംഗളൂരു/i;
export async function news(fs, now){ const { day } = slotOf(now), have = ((await fs.get('news/' + day)) || {}).items || {}, add = {}, seen = now.toISOString(); let n = 0, err = 0, gNo = 0, bing = 0; const why0 = [];
  for(const [q0, q] of NEWS_Q){ const ml = /[\u0D00-\u0D7F]/.test(q), u = 'https://news.google.com/rss/search?q=' + encodeURIComponent(q + ' when:2d') + (ml ? '&hl=ml&gl=IN&ceid=IN:ml' : '&hl=en-IN&gl=IN&ceid=IN:en');
    const ub = 'https://www.bing.com/news/search?format=rss&q=' + encodeURIComponent(q) + (ml ? '&setlang=ml&cc=IN' : '&setlang=en-IN&cc=IN');
    try{ let r = gNo < 2 ? await fetch(u, { headers: { 'user-agent': 'Mozilla/5.0 (hayat-news)' } }) : null;
      if(!r || !r.ok){ if(r) gNo++; r = await fetch(ub, { headers: { 'user-agent': 'Mozilla/5.0 (hayat-news)' } }); if(r.ok) bing++; }
      if(!r.ok){ err++; if(why0.length < 3) why0.push(q0 + ' HTTP ' + r.status); continue; } const L = parseRss(await r.text()).slice(0, 12);
      for(const it of L){ if(!it.t) continue; const pt = new Date(it.p).getTime(); if(pt && now.getTime() - pt > 72 * 3600e3) continue; const id = hid(it.t.toLowerCase().replace(/\s+-\s+[^-]+$/, ''));
        if(have[id] || add[id]) continue; const cr = CAT_RULES.find(([k, f]) => f(it.t)); if(!cr) continue; const c = cr[0]; const w = why(c, it.t); add[id] = { t: it.t.slice(0, 220), l: it.l, s: it.s.slice(0, 60), p: pt ? new Date(pt).toISOString() : '', c, q: q0, seen, imp: w ? 1 : 0, why: w }; n++; } }catch(e){ err++; if(why0.length < 3) why0.push(q0 + ' ' + String(e.message || e).slice(0, 80)); } }
  const ids = Object.keys(add); if(ids.length) await fs.patch('news/' + day, { items: add, day }, ids.map(k => 'items.`' + k + '`').concat(['day']));
  await fs.patch('settings/news_health', { at: seen, n: Object.keys(have).length + ids.length, new: ids.length, err, bing, why: why0.join(' · ') }); return { new: ids.length, err }; }
/* v518: ARTICLES THAT NAME HAYAT - the owner taps "Look for new articles": Google News + Bing News (RSS; Bing's web search RSS returned unrelated / adult pages, so it is not used) for
   Hayat's name; a result counts only when it says Hayat AND mandi / mandhi / fish / Makkaraparamba / Perinthalmanna. Kept in
   settings/mentions {items:{id:{t,l,s,p,d,first}}, at, n}; the reply lists the ids that are new this time. */
const MENTION_Q = ['"Hayat Fish and Mandi"', 'Hayat mandi Makkaraparamba', 'Hayat mandhi Perinthalmanna', 'Hayat restaurant Makkaraparamba', 'hayat_fish_n_mandi', 'ഹയാത്ത് മന്തി'];
let MN_LAST = 0;
export function mentionOk(t){ const T = String(t || '').toLowerCase(); return /hayat|ഹയാത്ത്/.test(T) && /mandi|mandhi|manthi|fish|makkaraparamba|perinthalmanna|malappuram|മന്തി|മക്കരപ്പറമ്പ/.test(T); }
async function mentionsPull(req, env){
  const origin = req.headers.get('origin') || '', ok = AI_ORIGINS.includes(origin) || /^http:\/\/localhost:\d+$/.test(origin);
  const H = { 'content-type': 'application/json', 'access-control-allow-origin': ok ? origin : AI_ORIGINS[0], 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'vary': 'origin' };
  if(req.method === 'OPTIONS') return new Response(null, { headers: H });
  if(req.method !== 'POST') return new Response(JSON.stringify({ error: 'POST only' }), { status: 405, headers: H });
  if(Date.now() - MN_LAST < 30000) return new Response(JSON.stringify({ busy: 'looked a moment ago' }), { headers: H });
  MN_LAST = Date.now();
  const site = await siteKeys(env), fs = firestore(Object.assign({}, env, { FIREBASE_API_KEY: env.FIREBASE_API_KEY || site.fb }));
  return new Response(JSON.stringify(await mentions(fs, new Date())), { headers: H }); }
export async function mentions(fs, now){ const cur = (await fs.get('settings/mentions')) || {}, have = cur.items || {}, add = {}, at = now.toISOString(); let err = 0, got = 0;
  const UA = { headers: { 'user-agent': 'Mozilla/5.0 (hayat-mentions)' } }; let gNo = 0;   /* Google News often answers 503 to Cloudflare: after one refusal, Bing only */
  for(const q of MENTION_Q){ const ml = /[\u0D00-\u0D7F]/.test(q), urls = [
      'https://news.google.com/rss/search?q=' + encodeURIComponent(q) + (ml ? '&hl=ml&gl=IN&ceid=IN:ml' : '&hl=en-IN&gl=IN&ceid=IN:en'),
      'https://www.bing.com/news/search?format=rss&q=' + encodeURIComponent(q) ];
    for(const u of urls){ if(gNo && /news\.google/.test(u)) continue; try{ const r = await fetch(u, UA); if(!r.ok){ err++; if(/news\.google/.test(u)) gNo++; continue; } const xml = await r.text(); const L = parseRss(xml);
        const D = []; const re = /<item>([\s\S]*?)<\/item>/g; let m; while((m = re.exec(xml))){ const x = /<description[^>]*>([\s\S]*?)<\/description>/.exec(m[1]); D.push(x ? ent(x[1]) : ''); }
        L.forEach((it, i) => { got++; const d = (D[i] || '').slice(0, 300); if(!it.l || !mentionOk(it.t + ' ' + d)) return;
          let host = ''; try{ host = new URL(it.l).hostname.replace(/^www\./, ''); }catch(e){}
          if(/restaurant-guru|google\.|instagram\.com\/hayat_fish_n_mandi|personal-majid\.github\.io/.test(it.l)) return;   /* our own pages */
          const id = hid(it.l.replace(/[?#].*$/, '').toLowerCase()); if(have[id] || add[id]) return;
          const pt = new Date(it.p).getTime(); add[id] = { t: it.t.slice(0, 220), l: it.l, s: (it.s || host).slice(0, 60), p: pt ? new Date(pt).toISOString() : '', d, first: at, q }; });
      }catch(e){ err++; } } }
  const ids = Object.keys(add);
  await fs.patch('settings/mentions', { items: add, at, n: Object.keys(have).length + ids.length, err }, ids.map(k => 'items.`' + k + '`').concat(['at', 'n', 'err']));
  return { new: ids, n: Object.keys(have).length + ids.length, seen: got, err }; }
/* the public site config: firebase apiKey and traffic.tomtomKey (both already visible to anyone who opens the site) */
async function siteKeys(env){ if(env.FIREBASE_API_KEY && env.TOMTOM_KEY) return {}; try{
    const t = await (await fetch(env.SITE_CONFIG || 'https://personal-majid.github.io/hayat-menu/config.js', { cf: { cacheTtl: 3600 } })).text();
    const m = (re) => { const x = t.match(re); return x ? x[1] : ''; };
    return { fb: m(/apiKey\s*:\s*["']([^"']+)["']/), tt: m(/tomtomKey\s*:\s*["']([^"']+)["']/) }; }catch(e){ return {}; } }
async function health(fs, res){ try{ await fs.patch('settings/trf_health', { at: res.at, ok: !res.err.length, routes: res.routes, points: res.points, err: res.err.join(' · ').slice(0, 500), day: res.day, slot: res.slot }, null); }catch(e){} }

/* business day (05:00 cut) and 15-minute slot, India time (UTC+5:30, no DST) */
export function slotOf(d){ const ist = new Date(d.getTime() + 330 * 60000), h = ist.getUTCHours(), m = ist.getUTCMinutes();
  const bd = new Date(ist.getTime() - (h < 5 ? 86400000 : 0)), day = bd.toISOString().slice(0, 10);
  return { day, slot: String(h).padStart(2, '0') + ':' + String(Math.floor(m / 15) * 15).padStart(2, '0') }; }

async function getJson(u, tries = 2){ let last; for(let i = 0; i < tries; i++){ try{ const r = await fetch(u); if(r.status === 429 || r.status >= 500){ last = new Error('HTTP ' + r.status); await new Promise(s => setTimeout(s, 1500)); continue; }
      const j = await r.json(); if(!r.ok) throw new Error((j && (j.detailedError && j.detailedError.message || j.error)) || 'HTTP ' + r.status); return j; }catch(e){ last = e; } } throw last; }

/* the smallest Firestore REST client: read a doc as plain JSON, merge fields into a doc (updateMask) */
function firestore(env){ const P = env.FIREBASE_PROJECT || 'h-menu', K = env.FIREBASE_API_KEY, base = `https://firestore.googleapis.com/v1/projects/${P}/databases/(default)/documents/`;
  if(!K) throw new Error('FIREBASE_API_KEY is missing');
  let N = 0; const cnt = n => { N += Math.max(1, n || 0); };
  return { reads: () => N,
    /* the same count the apps keep (db-count.js): db_use/{Google's day, midnight in California} */
    async used(app, n){ if(!n) return; const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()), inc = f => ({ fieldPath: f, increment: { integerValue: String(n) } });
      await fetch(base.replace(/documents\/$/, 'documents:commit') + '?key=' + K, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ writes: [{ update: { name: `projects/${P}/databases/(default)/documents/db_use/${day}`, fields: { at: { integerValue: String(Date.now()) } } }, updateMask: { fieldPaths: ['at'] }, updateTransforms: [inc('n'), inc('app.`' + app + '`')] }] }) }); },
    async get(path){ cnt(1); const r = await fetch(base + path + '?key=' + K); if(r.status === 404) return null; const j = await r.json(); if(!r.ok) throw new Error((j.error && j.error.message) || 'HTTP ' + r.status); return dec({ mapValue: { fields: j.fields || {} } }); },
    async patch(path, obj, mask){ const fields = enc(obj).mapValue.fields, q = (mask || Object.keys(obj)).map(f => 'updateMask.fieldPaths=' + encodeURIComponent(f)).join('&');
      const r = await fetch(base + path + '?' + q + '&key=' + K, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fields }) });
      if(!r.ok){ const j = await r.json().catch(() => ({})); throw new Error((j.error && j.error.message) || 'HTTP ' + r.status); } },
    /* v410: several docs in one request, optional field mask (e.g. records.k12.ver); returns plain objects (null = missing) in the order asked */
    async batch(paths, mask){ const name = p => `projects/${P}/databases/(default)/documents/${p}`, body = { documents: paths.map(name) }; cnt(paths.length); if(mask) body.mask = { fieldPaths: mask };
      const r = await fetch(base.replace(/documents\/$/, 'documents:batchGet') + '?prettyPrint=false&key=' + K, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      const j = await r.json(); if(!r.ok) throw new Error((j.error && j.error.message) || (j[0] && j[0].error && j[0].error.message) || 'HTTP ' + r.status);
      const by = {}; (Array.isArray(j) ? j : []).forEach(x => { if(x.found) by[x.found.name] = dec({ mapValue: { fields: x.found.fields || {} } }); });
      return paths.map(p => by[name(p)] || null); },
    /* v410: docs of a collection with field > since, oldest first (max 20), only the selected fields */
    async query(coll, field, since, select){ const q = { from: [{ collectionId: coll }], where: { fieldFilter: { field: { fieldPath: field }, op: 'GREATER_THAN', value: enc(since) } }, orderBy: [{ field: { fieldPath: field }, direction: 'ASCENDING' }], limit: 20 };
      if(select) q.select = { fields: select.map(f => ({ fieldPath: f })) };
      const r = await fetch(base.replace(/documents\/$/, 'documents:runQuery') + '?prettyPrint=false&key=' + K, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ structuredQuery: q }) });
      const j = await r.json(); if(!r.ok) throw new Error((j.error && j.error.message) || (j[0] && j[0].error && j[0].error.message) || 'HTTP ' + r.status);
      cnt((Array.isArray(j) ? j : []).filter(x => x.document).length); return (Array.isArray(j) ? j : []).filter(x => x.document).map(x => dec({ mapValue: { fields: x.document.fields || {} } })); } };
}
export function enc(v){ if(v === null || v === undefined) return { nullValue: null }; if(typeof v === 'boolean') return { booleanValue: v };
  if(typeof v === 'number') return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v }; if(typeof v === 'string') return { stringValue: v };
  if(Array.isArray(v)) return { arrayValue: { values: v.map(enc) } }; const f = {}; Object.keys(v).forEach(k => f[k] = enc(v[k])); return { mapValue: { fields: f } }; }
export function dec(v){ if('mapValue' in v){ const o = {}; Object.entries(v.mapValue.fields || {}).forEach(([k, x]) => o[k] = dec(x)); return o; }
  if('arrayValue' in v) return (v.arrayValue.values || []).map(dec); if('integerValue' in v) return +v.integerValue; if('doubleValue' in v) return v.doubleValue;
  if('stringValue' in v) return v.stringValue; if('booleanValue' in v) return v.booleanValue; return null; }

/* ---------------- v323: ASK GEMINI ----------------
   POST /ai {prompt, data} from the owner app (https://personal-majid.github.io only) -> Gemini -> {text, model}.
   The key is the Worker secret GEMINI_KEY (from https://aistudio.google.com/apikey), set once with
     npx wrangler secret put GEMINI_KEY        (in cloudflare/traffic)
   It never reaches the browser. Model: env.GEMINI_MODEL or gemini-flash-latest; busy (503) / rate-limited (429)
   -> one retry, then env.GEMINI_FALLBACK or gemini-flash-lite-latest (same pattern as the scheduler project). */
const AI_ORIGINS = ['https://personal-majid.github.io', 'http://localhost:8125'];
async function ai(req, env){
  const origin = req.headers.get('origin') || '', ok = AI_ORIGINS.includes(origin);
  const H = { 'content-type': 'application/json', 'access-control-allow-origin': ok ? origin : AI_ORIGINS[0], 'access-control-allow-methods': 'POST, OPTIONS', 'access-control-allow-headers': 'content-type', 'vary': 'origin' };
  const out = (o, st) => new Response(JSON.stringify(o), { status: st || 200, headers: H });
  if(req.method === 'OPTIONS') return new Response(null, { status: 204, headers: H });
  if(req.method !== 'POST') return out({ error: 'POST only' }, 405);
  if(!ok) return out({ error: 'not allowed from this site' }, 403);
  const KEY = env.GEMINI_KEY || env.GEMINI_API_KEY;   /* either name (BoardReady uses GEMINI_API_KEY) */
  if(!KEY) return out({ error: 'Gemini is not set up yet: run "npx wrangler secret put GEMINI_KEY" in cloudflare/traffic and paste the key from aistudio.google.com/apikey' }, 503);
  let b; try{ b = await req.json(); }catch(e){ return out({ error: 'bad request' }, 400); }
  const prompt = String(b.prompt || '').slice(0, 8000), data = String(b.data || '').slice(0, 200000);
  if(!prompt) return out({ error: 'empty prompt' }, 400);
  const body = { contents: [{ role: 'user', parts: [{ text: prompt + '\n\n=== DATA (from the Hayat owner app) ===\n' + data }] }], generationConfig: { temperature: 0.4, maxOutputTokens: 4096 } };
  const models = [env.GEMINI_MODEL || 'gemini-flash-latest', env.GEMINI_FALLBACK || 'gemini-flash-lite-latest'];
  let last = '';
  for(const m of models){ for(let i = 0; i < 2; i++){
    const r = await fetch('https://generativelanguage.googleapis.com/v1beta/models/' + m + ':generateContent', { method: 'POST', headers: { 'content-type': 'application/json', 'x-goog-api-key': KEY }, body: JSON.stringify(body) });
    if(r.ok){ const j = await r.json(); const text = (((j.candidates || [])[0] || {}).content || {}).parts ? j.candidates[0].content.parts.map(x => x.text || '').join('') : ''; return out({ text: text || '(empty answer)', model: m }); }
    last = r.status + ' ' + (await r.text()).slice(0, 200);
    if(r.status !== 503 && r.status !== 429) return out({ error: 'Gemini: ' + last }, 502);
    await new Promise(z => setTimeout(z, 1500)); } }
  return out({ error: 'Gemini is busy right now, try again in a minute (' + last + ')' }, 503); }

/* v644: one plain line per master: Request · Stock · Received · Wastage with the time sent in the app, or – */
export const KIT_MASTERS = [['chinese', 'Nijamuddin', '\u{1F961}'], ['alfaham', 'Pathan Soyel', '\u{1F357}'], ['fish', 'John Zaman', '\u{1F41F}'], ['fried', 'Obito Benjamin', '\u{1F379}'], ['mandi', 'Mandi master', '\u{1F35A}'], ['shawarma', 'Shawarma master', '\u{1F32F}'], ['porotta', 'Porotta master', '\u{1FAD3}']];
export function kitDayTxt(L, d){ const hm = at => { const t = new Date(+at + 5.5 * 3600e3); let h = t.getUTCHours(); const m = t.getUTCMinutes(), ap = h >= 12 ? 'PM' : 'AM'; h = h % 12 || 12; return h + ':' + String(m).padStart(2, '0') + ' ' + ap; };
  const st = (x, l) => l.st || ((x.m === 'waster' || x.m === 'store') ? (x.to || '') : x.m);
  const last = A => A.length ? '\u2713 ' + hm(Math.max(...A.map(x => +x.at))) : '\u2013';
  const day = new Date(Date.UTC(+d.slice(0, 4), +d.slice(4, 6) - 1, +d.slice(6, 8))).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  let n = 0; const rows = KIT_MASTERS.map(([id, nm, emo]) => { const of = k => L.filter(x => x.m === id && x.kind === k), w = L.filter(x => x.kind === 'waste' && (x.m === id || (x.lines || []).some(l => st(x, l) === id)));
    const nm2 = (L.find(x => x.m === id && x.mn) || {}).mn || nm; if(of('need').length || of('close').length) n++;
    return `${emo} ${nm2.split(' ')[0]}: Request ${last(of('need'))} \u00B7 Stock ${last(of('close'))} \u00B7 Received ${last(of('recv'))} \u00B7 Wastage ${last(w)}`; });
  return `\u{1F9FE} Kitchen app \u00B7 ${day}\n${rows.join('\n')}\n${n} of ${KIT_MASTERS.length} sent a request or stock in the app. \u2013 = not in the app.`; }
