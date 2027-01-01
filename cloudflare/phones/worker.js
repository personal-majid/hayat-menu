import { matchCalls } from './match.js';
import * as NM from './names.js';
import { pushHost, vapid, sendPush, tick, kitchen } from './push.js';
import KO from '../../kitchen-orders.js';
import PM from '../../pay-match.js';
import { autoPaid } from './paid.js';
// hayat-phones — private store for the shop phones (calls, SMS, notifications,
// table-side talk). Nothing here is readable without a token:
//   owner token  -> made once by "Make this browser the owner" (only while no owner exists),
//                   more owners by an invite code from an existing owner
//   device token -> each phone pairs with a 6-digit code made in the owner app
// Free plan: D1 (DB), KV (AUD, audio clips with a 7-day expiry), Workers AI (AI, Whisper).

import { WorkerEntrypoint } from 'cloudflare:workers';

const ORIGINS = ['https://personal-majid.github.io', 'http://localhost:8125', 'http://localhost:8791', 'http://127.0.0.1:8791'];
const WHISPER = '@cf/openai/whisper-large-v3-turbo', M2M = '@cf/meta/m2m100-1.2b';
const PROMPT = 'Hayat Fish and Mandi restaurant, Kerala. Waiter and customer talk in Malayalam, English, Hindi or Manipuri. Mandi, alfaham, broast, porotta, kuzhimandi, king fish, juice, lime, bill, parcel.';
const DAY_MIN = 240;            // most minutes of talk turned to text a day (Workers AI free limit)
const AUDIO_TTL = 7 * 86400;
const PHOTO_TTL = 30 * 86400;   // v455: bill photos from the cashier phone, seconds
const AUD_DAY = 600;               // v442: most audio clips saved a day (all phones together; the free plan allows 1,000 KV writes a day)
function inWinAt(win, at) {        // "12:30-14:30,19:30-21:30" in India time
  const d = new Date(at + 5.5 * 3600e3), m = d.getUTCHours() * 60 + d.getUTCMinutes();
  return String(win).split(',').some(w => { const [a, b] = w.split('-').map(t => { const [h, mi] = t.split(':').map(Number); return h * 60 + mi; }); return a <= b ? m >= a && m < b : m >= a || m < b; });
}    // a kept clip disappears after 7 days

/* v444: is live listening on for a phone right now? 'off' = never; 'rush' = inside cfg.lwin every day;
   plus a one-off span the owner starts (now for N min, or from–to) kept in kv live:<id> {a, b}. Returns the end time or 0. */
async function liveEnd(db, id, cfg, now) {
  if (cfg.lv === 'off') return 0;
  const o = await kvGet(db, 'live:' + id, 0), a = typeof o === 'object' && o ? o.a : 0, b = typeof o === 'object' && o ? o.b : Number(o) || 0;
  if (b > now && a <= now) return b;
  if (cfg.lv === 'rush' && inWinAt(cfg.lwin || '12:30-14:30,19:30-21:30', now)) return now + Math.min(10, (cfg.hb || 2) + 1) * 60e3;   // good until the next check-in
  return 0;
}
const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS owners(tok TEXT PRIMARY KEY, name TEXT, at INTEGER)`,
  `CREATE TABLE IF NOT EXISTS devices(id TEXT PRIMARY KEY, tok TEXT UNIQUE, name TEXT, role TEXT, at INTEGER, seen INTEGER, hb TEXT, cfg TEXT)`,
  `CREATE TABLE IF NOT EXISTS pair(code TEXT PRIMARY KEY, until INTEGER, kind TEXT, role TEXT, name TEXT)`,
  `CREATE TABLE IF NOT EXISTS calls(dev TEXT, cid TEXT, num TEXT, name TEXT, saved INTEGER, type TEXT, at INTEGER, dur INTEGER, sim TEXT, PRIMARY KEY(dev,cid))`,
  `CREATE INDEX IF NOT EXISTS calls_at ON calls(at)`,
  `CREATE TABLE IF NOT EXISTS sms(dev TEXT, sid TEXT, num TEXT, name TEXT, saved INTEGER, box TEXT, at INTEGER, body TEXT, PRIMARY KEY(dev,sid))`,
  `CREATE INDEX IF NOT EXISTS sms_at ON sms(at)`,
  `CREATE TABLE IF NOT EXISTS notes(dev TEXT, nid TEXT, app TEXT, title TEXT, text TEXT, at INTEGER, PRIMARY KEY(dev,nid))`,
  `CREATE INDEX IF NOT EXISTS notes_at ON notes(at)`,
  `CREATE TABLE IF NOT EXISTS photos(dev TEXT, id TEXT, at INTEGER, name TEXT, sz INTEGER, got INTEGER, PRIMARY KEY(dev,id))`,
  `CREATE TABLE IF NOT EXISTS talk(dev TEXT, id TEXT, at INTEGER, sec REAL, lang TEXT, text TEXT, audio INTEGER, app TEXT, PRIMARY KEY(dev,id))`,
  `CREATE INDEX IF NOT EXISTS talk_at ON talk(at)`,
  `CREATE TABLE IF NOT EXISTS contacts(dev TEXT, num TEXT, name TEXT, at INTEGER, PRIMARY KEY(dev,num))`,
  `CREATE INDEX IF NOT EXISTS contacts_dev ON contacts(dev)`,
  `CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT)`,
  `CREATE TABLE IF NOT EXISTS cmds(cid TEXT PRIMARY KEY, dev TEXT, cmd TEXT, arg TEXT, at INTEGER, state TEXT, result TEXT, blob INTEGER, done INTEGER)`,
  `CREATE INDEX IF NOT EXISTS cmds_dev ON cmds(dev,at)`,
  // v708: delivery riders. One row per till delivery bill (day = business day, k = the day log's record key "k<KOT>"):
  // the customer's number the rider typed, and where the rider stood when he tapped Delivered. Private: never in the open Firestore.
  `CREATE TABLE IF NOT EXISTS deliv(day TEXT, k TEXT, kot INTEGER, tok INTEGER, amt INTEGER, items TEXT, made INTEGER, kind TEXT, num TEXT, cname TEXT, rider TEXT, rid TEXT, st TEXT, lat REAL, lng REAL, acc INTEGER, dat INTEGER, upd INTEGER, PRIMARY KEY(day,k))`,
  `CREATE INDEX IF NOT EXISTS deliv_num ON deliv(num)`,
  // v720: every rider tap, never overwritten (deliv keeps only the latest state): taken, delivered, spot, number, undo
  `CREATE TABLE IF NOT EXISTS deliv_log(at INTEGER, day TEXT, k TEXT, act TEXT, rid TEXT, rider TEXT, num TEXT, lat REAL, lng REAL, acc INTEGER, t INTEGER)`,
  `CREATE INDEX IF NOT EXISTS deliv_log_day ON deliv_log(day,k)`,
  `CREATE TABLE IF NOT EXISTS riders(tok TEXT PRIMARY KEY, id TEXT, name TEXT, at INTEGER, seen INTEGER, off INTEGER DEFAULT 0, ua TEXT)`,
];
/* v524: chat (RCS) messages never reach the phone's SMS store, so no app can read them there - but the messaging
   app still shows a notification, which the phones already send. Those notifications join the SMS list as box 'chat'.
   A real SMS raises the same notification, so a note whose text matches an SMS of the same phone within 3 min is dropped. */
const CHAT_APP = /^(com\.google\.android\.apps\.messaging|com\.samsung\.android\.messaging|com\.android\.mms|com\.oneplus\.mms|com\.android\.messaging|com\.miui\.mms)$/;
const CHAT_JUNK = /^(\d+ new messages?|new messages?|messages|sending|sent|delivered|message not sent.*|\d+ unread.*)$/i;
const squash = t => String(t || '').toLowerCase().replace(/[^a-z0-9]/g, '');
async function withChats(db, rows, dev, before, limit) {
  const notes = (await db.prepare(`SELECT dev,nid,app,title,text,at FROM notes WHERE at<?${dev ? ' AND dev=?' : ''} AND app IN ('com.google.android.apps.messaging','com.samsung.android.messaging','com.android.mms','com.oneplus.mms','com.android.messaging','com.miui.mms') ORDER BY at DESC LIMIT ${limit}`).bind(...(dev ? [before, dev] : [before])).all()).results;
  if (!notes.length) return rows;
  const lo = Math.min(...notes.map(n => n.at)) - 3 * 60e3, hi = Math.max(...notes.map(n => n.at)) + 3 * 60e3;
  const near = (await db.prepare(`SELECT dev,at,body FROM sms WHERE at>=? AND at<=?${dev ? ' AND dev=?' : ''} LIMIT 2000`).bind(...(dev ? [lo, hi, dev] : [lo, hi])).all()).results;
  const chats = [];
  for (const n of notes) {
    if (!CHAT_APP.test(n.app || '') || !(n.text || '').trim() || CHAT_JUNK.test((n.text || '').trim())) continue;
    const q = squash(n.text).slice(0, 40);
    if (q && near.some(m => m.dev === n.dev && Math.abs(m.at - n.at) < 3 * 60e3 && squash(m.body).includes(q))) continue;   // the notification of a real SMS
    if (chats.some(c => c.dev === n.dev && c.body === n.text && Math.abs(c.at - n.at) < 60e3)) continue;   // same notification posted twice
    chats.push({ dev: n.dev, sid: 'n' + n.nid, num: '', name: n.title || '', saved: 0, box: 'chat', at: n.at, body: n.text, sim: '', app: n.app });
  }
  return rows.concat(chats).sort((a, b) => b.at - a.at).slice(0, limit);
}

let READY = false;
async function ready(db) { if (READY) return; await db.batch(SCHEMA.map(s => db.prepare(s)));
  for (const c of ['segs TEXT', 'en TEXT']) { try { await db.prepare('ALTER TABLE talk ADD COLUMN ' + c).run(); } catch (e) { } }   // v444: timestamps + English, added once
  // a phone's own stable id (ANDROID_ID — same across a reinstall with our signing key) so a reinstall reconnects
  // to the same record instead of making a duplicate; del = soft-deleted (restorable on the Phones page)
  for (const c of ['fp TEXT', 'del INTEGER DEFAULT 0']) { try { await db.prepare('ALTER TABLE devices ADD COLUMN ' + c).run(); } catch (e) { } }
  try { await db.prepare('ALTER TABLE sms ADD COLUMN sim TEXT').run(); } catch (e) { }   // v524: which SIM the SMS came to (sub_id)
  for (const c of ['src TEXT', 'bucket TEXT']) { try { await db.prepare('ALTER TABLE photos ADD COLUMN ' + c).run(); } catch (e) { } }   // v492: camera vs WhatsApp vendor-bill images
  try { await db.prepare('CREATE INDEX IF NOT EXISTS devices_fp ON devices(fp)').run(); } catch (e) { }
  READY = true; }

const rnd = n => { const a = new Uint8Array(n); crypto.getRandomValues(a); return [...a].map(b => b.toString(16).padStart(2, '0')).join(''); };
const code6 = () => { const a = new Uint32Array(1); crypto.getRandomValues(a); return String(a[0] % 1000000).padStart(6, '0'); };
const istDay = ms => new Date(ms + 5.5 * 3600e3).toISOString().slice(0, 10);
const s = (v, n) => v == null ? '' : String(v).slice(0, n);
const i = v => { const x = Number(v); return Number.isFinite(x) ? Math.round(x) : 0; };

function cors(req) {
  const o = req.headers.get('origin') || '';
  return { 'access-control-allow-origin': ORIGINS.includes(o) ? o : ORIGINS[0], 'access-control-allow-headers': 'authorization,content-type', 'access-control-allow-methods': 'GET,POST,OPTIONS', 'vary': 'origin' };
}
const json = (req, x, st = 200) => new Response(JSON.stringify(x), { status: st, headers: { 'content-type': 'application/json', ...cors(req) } });
const bearer = req => (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();

/* v436: read the staff records of the Hayat Firestore (rules are open; the web key is public in the site's config.js) */
let FBKEY = '';
async function fbKey() { if (FBKEY) return FBKEY; const t = await (await fetch('https://personal-majid.github.io/hayat-menu/config.js', { cf: { cacheTtl: 3600 } })).text(); const m = t.match(/apiKey\s*:\s*["']([^"']+)["']/); FBKEY = m ? m[1] : ''; return FBKEY; }
const FSD = 'https://firestore.googleapis.com/v1/projects/h-menu/databases/(default)/documents/';
const fv = v => v == null ? null : 'stringValue' in v ? v.stringValue : 'booleanValue' in v ? v.booleanValue : 'integerValue' in v ? String(v.integerValue) : null;
async function crewDoc(id) { if (!/^[\w-]{1,40}$/.test(id)) return null; const r = await fetch(FSD + 'crew/' + id + '?key=' + await fbKey()); if (!r.ok) return null; const f = (await r.json()).fields || {}; return { name: fv(f.name), role: fv(f.role), code: fv(f.code), off: fv(f.off) === true }; }
async function crewList() { const r = await fetch(FSD + 'crew/_list?key=' + await fbKey()); if (!r.ok) return []; const j = await r.json(), v = (((j.fields || {}).people || {}).arrayValue || {}).values || [];
  return v.map(x => x.mapValue.fields || {}).filter(f => (fv(f.role) === 'office' || !fv(f.role)) && fv(f.off) !== true)   /* the list may leave the role blank; /owner/login checks the real record */.map(f => ({ id: fv(f.id), name: fv(f.name) })); }
/* v815: is this browser signed in as office or cashier? Its sign-in record (staff/{uid}) must carry the code its crew record has today */
async function staffIs(uid, roles) { if (!/^[\w-]{10,60}$/.test(String(uid || ''))) return false; const r = await fetch(FSD + 'staff/' + uid + '?key=' + await fbKey()); if (!r.ok) return false; const f = (await r.json()).fields || {}, c = await crewDoc(String(fv(f.crew) || ''));
  return !!c && !c.off && !!c.code && String(c.code) === String(fv(f.code) || '') && roles.includes(c.role || fv(f.role)); }
const AREAS = [["Makkaraparamba", 11.0066, 76.1270], ["Vattaloor", 11.0082, 76.1125], ["Naranath", 10.9950, 76.1271], ["Kuruva", 11.0157, 76.1138], ["Karinchapadi", 10.9901, 76.1281], ["Ramapuram", 10.9979, 76.1431], ["Kachinikkad", 11.0268, 76.1319], ["Vadakkangara", 11.0180, 76.1440], ["Pathiramanna", 10.9878, 76.1484], ["Puzhakkattiri", 10.9866, 76.1470], ["Padapparamba", 10.9852, 76.1078], ["Cherukulamba", 10.9915, 76.1027], ["Panangangara", 10.9946, 76.1582], ["Koottilangadi", 11.0240, 76.0990], ["Kadungapuram", 10.9735, 76.1329], ["Chattiparamba", 11.0094, 76.0886], ["Kolaparamba", 11.0483, 76.1402], ["Elachola", 11.0167, 76.1690], ["Kadannamanna", 11.0330, 76.1656], ["Mankada", 11.0189, 76.1760], ["Tirurkad", 10.9882, 76.1864], ["Irumbuzhi", 11.0733, 76.1017], ["Malappuram", 11.0510, 76.0711], ["Angadipuram", 10.9830, 76.2010], ["Perinthalmanna", 10.9765, 76.2265]];   // the same villages as places.js; a test keeps the two alike
/* the village nearest to a saved spot, by name only: a past day in the rider app shows where an order went, never whose door */
function areaOf(lat, lng) { if (lat == null || lng == null) return ''; let b = '', bd = 9; for (const [n, a, o] of AREAS) { const d = Math.hypot((a - lat) * 111.2, (o - lng) * 109.2); if (d < bd) { bd = d; b = n; } } return b; }
async function kvGet(db, k, d) { const r = await db.prepare('SELECT v FROM kv WHERE k=?').bind(k).first(); return r ? JSON.parse(r.v) : d; }
async function kvSet(db, k, v) { await db.prepare('INSERT OR REPLACE INTO kv(k,v) VALUES(?,?)').bind(k, JSON.stringify(v)).run(); }

/* ---------- FCM push: wake a phone INSTANTLY, even from Doze / a killed service ----------
   The message is DATA-ONLY (no notification, no sound, no badge) — whoever is using the phone sees nothing;
   the app wakes in the background and checks in within seconds, picking up any queued command.
   Needs the worker secret FCM_SA = the h-menu service-account JSON. Without it wake() is a harmless no-op and
   phones still get commands on their next ordinary check-in (slower). GPay-safe (standard Google messaging). */
function b64urlEnc(buf) { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
function pemToDer(pem) { const b = String(pem).replace(/-----[^-]+-----/g, '').replace(/\s+/g, ''); const bin = atob(b); const u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; }
function fcmSA(env) { try { return typeof env.FCM_SA === 'string' ? JSON.parse(env.FCM_SA) : env.FCM_SA; } catch (e) { return null; } }
async function fcmAccessToken(env, db) {
  const sa = fcmSA(env); if (!sa || !sa.client_email || !sa.private_key) return null;
  const cached = await kvGet(db, 'fcmtok', null);
  if (cached && cached.exp > Date.now() + 60e3 && cached.email === sa.client_email) return cached.tok;
  const now = Math.floor(Date.now() / 1000), enc = new TextEncoder();
  const head = b64urlEnc(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })));
  const body = b64urlEnc(enc.encode(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 })));
  const input = head + '.' + body;
  let key; try { key = await crypto.subtle.importKey('pkcs8', pemToDer(sa.private_key), { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']); } catch (e) { return null; }
  const sig = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, enc.encode(input));
  const jwt = input + '.' + b64urlEnc(sig);
  const res = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: 'grant_type=urn%3Aietf%3Aparams%3Aoauth%3Agrant-type%3Ajwt-bearer&assertion=' + encodeURIComponent(jwt) });
  const j = await res.json().catch(() => ({}));
  if (!j.access_token) return null;
  await kvSet(db, 'fcmtok', { tok: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000, proj: sa.project_id, email: sa.client_email });
  return j.access_token;
}
async function fcmSend(env, db, token) {
  if (!token) return false;
  const at = await fcmAccessToken(env, db); if (!at) return false;
  const sa = fcmSA(env), proj = sa && sa.project_id; if (!proj) return false;
  try {
    const res = await fetch('https://fcm.googleapis.com/v1/projects/' + proj + '/messages:send', {
      method: 'POST', headers: { authorization: 'Bearer ' + at, 'content-type': 'application/json' },
      body: JSON.stringify({ message: { token, android: { priority: 'HIGH', ttl: '120s' }, data: { cmd: 'wake', at: String(Date.now()) } } })
    });
    return res.ok;   // a stale token answers 404/400; the phone still gets the command on its next poll
  } catch (e) { return false; }
}
async function wake(env, db, id) {   // wake one phone by its device id; returns true if a push went out
  try {
    const d = await db.prepare('SELECT hb FROM devices WHERE id=? AND COALESCE(del,0)=0').bind(id).first();
    if (!d) return false;
    return await fcmSend(env, db, (JSON.parse(d.hb || '{}')).fcm);
  } catch (e) { return false; }
}

export default {
  /* v764: every minute, new delivery orders -> rider phones that asked for it */
  async scheduled(ev, env, ctx) {
    const db = env.DB; await ready(db); const kv = { get: k => kvGet(db, k, null), set: (k, v) => kvSet(db, k, v) };
    const L = (await db.prepare("SELECT kv.k, kv.v FROM kv JOIN riders ON kv.k='rpush:'||riders.id WHERE COALESCE(riders.off,0)=0").all()).results, subs = [...new Map(L.map(x => { const v = JSON.parse(x.v); return [v.sub.endpoint, { id: x.k.slice(6), sub: v.sub }]; })).values()];
    try { const z = await tick(env.FSD || FSD, kv, subs, id => db.prepare('DELETE FROM kv WHERE k=?').bind('rpush:' + id).run(), Date.now(), undefined, async d => (await db.prepare('SELECT k,num,st,lat FROM deliv WHERE day=?').bind(d).all()).results); if (z.events && z.events.length) console.log('rider push', JSON.stringify(z)); } catch (e) { console.log('rider push failed', String(e.message || e)); }
    try { const c = await autoPaid({ kv, PM, base: env.FSD || FSD, key: fbKey, notes: async t => (await db.prepare("SELECT DISTINCT app,text,at FROM notes WHERE at>=? AND app LIKE '%bharatpe%' AND text LIKE 'Received%' ORDER BY at").bind(t).all()).results }); if (c) console.log('paid by QR', c); } catch (e) { console.log('paid by QR failed', String(e.message || e)); }
    try { const K = (await db.prepare("SELECT k, v FROM kv WHERE k LIKE 'kpush:%'").all()).results.map(x => { const v = JSON.parse(x.v); return { id: x.k, who: v.who, sub: v.sub }; }), z = await kitchen(env.FSD || FSD, kv, K, id => db.prepare('DELETE FROM kv WHERE k=?').bind(id).run(), KO); if (z.events) console.log('kitchen push', JSON.stringify(z)); } catch (e) { console.log('kitchen push failed', String(e.message || e)); }
  },
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors(req) });
    const url = new URL(req.url), p = url.pathname, db = env.DB;
    try {
      await ready(db);
      if (p === '/' ) return json(req, { ok: true, app: 'hayat-phones' });

      // ---------- v436: owner sign-in with the SAME office name + code as the owner app (crew/{id} in Firestore h-menu) ----------
      if (p === '/owner/people') {   // office names only (never codes), for the sign-in list
        const L = await crewList(); return json(req, { people: L });
      }
      if (p === '/owner/login' && req.method === 'POST') {
        // v699: a 4-digit PIN (Cloudflare secret PHONELOG_PIN) is required to open the phone logs / OTPs.
        // The office code is readable in the open database, so it is no longer enough on its own. A device that
        // already holds a token keeps it (it never comes through here). 10 wrong tries blocks that IP for an hour.
        const now = Date.now(), ip = req.headers.get('CF-Connecting-IP') || 'x', ik = 'pinip:' + ip;
        const ipr = await kvGet(db, ik, { n: 0, until: 0 });
        if (ipr.until > now) return json(req, { error: 'Too many wrong tries. This device is blocked for a while — try again later.' }, 429);
        const miss = async (msg, status) => { const n = (ipr.n || 0) + 1, until = n >= 10 ? now + 36e5 : 0; await kvSet(db, ik, { n, until }); return json(req, { error: until ? 'Too many wrong tries. Blocked for one hour.' : msg }, until ? 429 : status); };
        if (!env.PHONELOG_PIN) return json(req, { error: 'The phone-log PIN is not set up yet. Set it on Cloudflare first.' }, 503);
        if (!PIN_ONLY) {   // name + code + PIN, as it was live before v736
        const b = await req.json().catch(() => ({})), crew = s(b.crew, 40), code = s(b.code, 12), pin = s(b.pin, 8);
        if (!crew || !/^\d{3,8}$/.test(code)) return json(req, { error: 'Pick your name and type your code.' }, 400);
        if (!pin) return json(req, { error: 'Type the 4-digit PIN.' }, 400);   // v706: no PIN sent (old auto sign-in) is not a wrong try
        if (!/^\d{4}$/.test(pin) || pin !== String(env.PHONELOG_PIN)) return miss('Wrong PIN.', 403);
        const c = await crewDoc(crew);
        if (!c || c.off || c.role !== 'office' || String(c.code || '') !== code) return miss(c && c.role !== 'office' ? 'Only office staff can open the phone logs.' : 'Wrong name or code.', 403);
        await kvSet(db, ik, { n: 0, until: 0 });
        const tok = 'o_' + rnd(24);
        await db.prepare('INSERT INTO owners(tok,name,at) VALUES(?,?,?)').bind(tok, s(c.name || crew, 40) + ' (sign-in)', Date.now()).run();
        return json(req, { tok, name: c.name || crew });
        }
        /* v736 (Majid, 25 Dec: "just pin is enough right"): the PIN alone opens it. The office code added nothing: it is readable in the open
           database. In its place a day-wide guard: every try from anywhere is counted first (one atomic write, so parallel guesses
           count too); 40 wrong in a day stops new sign-ins until the next day. Signed-in browsers and one-time codes keep working. */
        const b = await req.json().catch(() => ({})), pin = s(b.pin, 8);
        if (!pin) return json(req, { error: 'Type the 4-digit PIN.' }, 400);   // v706: no PIN sent (old auto sign-in) is not a wrong try
        const dk = 'pinday:' + istDay(now), bump = d => db.prepare("INSERT INTO kv(k,v) VALUES(?,?) ON CONFLICT(k) DO UPDATE SET v=CAST(CAST(v AS INTEGER)+? AS TEXT) RETURNING v").bind(dk, String(Math.max(0, d)), d).first();
        if (Number((await bump(1) || {}).v) > 40) return json(req, { error: 'Too many wrong tries today. Use a one-time code from a browser where Phones is open, or try tomorrow.' }, 429);
        if (!/^\d{4}$/.test(pin) || pin !== String(env.PHONELOG_PIN)) return miss('Wrong PIN.', 403);
        await bump(-1); await kvSet(db, ik, { n: 0, until: 0 });
        const tok = 'o_' + rnd(24), who = s(b.name, 40) || 'Owner';
        await db.prepare('INSERT INTO owners(tok,name,at) VALUES(?,?,?)').bind(tok, who + ' (PIN)', now).run();
        return json(req, { tok, name: who });
      }

      // ---------- pairing (no token yet) ----------
      if (p === '/owner/claim' && req.method === 'POST') {
        const n = await db.prepare('SELECT COUNT(*) c FROM owners').first();
        if (n.c > 0) return json(req, { error: 'An owner already exists. Ask them for an invite code.' }, 403);
        const b = await req.json().catch(() => ({})); const tok = 'o_' + rnd(24);
        await db.prepare('INSERT INTO owners(tok,name,at) VALUES(?,?,?)').bind(tok, s(b.name, 40) || 'Owner', Date.now()).run();
        return json(req, { tok });
      }
      // v438: a phone joins by itself, no code (Majid, 15 Dec: "we shall never ask for code"; security later). The owner sets its job on the Phones page.
      if (p === '/join' && req.method === 'POST') {
        const b = await req.json().catch(() => ({}));
        const role = ['cashier', 'delivery', 'dining', 'other'].includes(b.role) ? b.role : (b.kind === 'cashier' ? 'cashier' : 'other');   // v455: Hayat Cashier joins as the cashier phone
        const model = s(b.model, 60), fp = s(b.fp, 64), num = s(b.num, 20);
        // reinstall: the same phone (same ANDROID_ID) reconnects to its old record — no duplicate, no lost history.
        // A soft-deleted record is brought back too (so a phone removed by mistake re-appears when the app opens).
        if (fp) {
          const ex = await db.prepare('SELECT * FROM devices WHERE fp=? ORDER BY COALESCE(del,0) ASC, seen DESC LIMIT 1').bind(fp).first();
          if (ex) {
            const hb = { ...JSON.parse(ex.hb || '{}'), model }; if (num) hb.num = num; if (b.fcm) hb.fcm = s(b.fcm, 300);
            await db.prepare('UPDATE devices SET del=0, seen=?, hb=? WHERE id=?').bind(Date.now(), JSON.stringify(hb), ex.id).run();
            return json(req, { tok: ex.tok, id: ex.id, name: ex.name, role: ex.role, cfg: JSON.parse(ex.cfg || '{}') });
          }
        }
        const id = 'd' + rnd(4), tok = 'p_' + rnd(24);
        const name = s(b.name, 40) || (model ? model + (fp ? ' #' + fp.slice(-4) : '') : 'New phone');   // tag same-model phones apart
        const cfg = role === 'dining' ? { rec: 'off', app: '', keep: 0 } : { rec: 'off' };
        const hb0 = { model }; if (num) hb0.num = num; if (b.fcm) hb0.fcm = s(b.fcm, 300);   // v512: store the push token at join
        await db.prepare('INSERT INTO devices(id,tok,name,role,at,seen,hb,cfg,fp,del) VALUES(?,?,?,?,?,?,?,?,?,0)').bind(id, tok, name, role, Date.now(), Date.now(), JSON.stringify(hb0), JSON.stringify(cfg), fp).run();
        return json(req, { tok, id, name, role, cfg });
      }
      if (p === '/pair' && req.method === 'POST') {
        const b = await req.json().catch(() => ({})); const c = s(b.code, 6);
        const r = await db.prepare('SELECT * FROM pair WHERE code=? AND until>?').bind(c, Date.now()).first();
        if (!r) return json(req, { error: 'Code not found or too old. Make a new one in the owner app.' }, 404);
        await db.prepare('DELETE FROM pair WHERE code=?').bind(c).run();
        if (r.kind === 'owner') { const tok = 'o_' + rnd(24); await db.prepare('INSERT INTO owners(tok,name,at) VALUES(?,?,?)').bind(tok, s(b.name, 40) || r.name || 'Owner', Date.now()).run(); return json(req, { tok, owner: true }); }
        const id = 'd' + rnd(4), tok = 'p_' + rnd(24);
        const cfg = r.role === 'dining' ? { rec: 'off', app: '', keep: 0 } : { rec: 'off' };
        await db.prepare('INSERT INTO devices(id,tok,name,role,at,seen,hb,cfg) VALUES(?,?,?,?,?,?,?,?)').bind(id, tok, r.name || r.role, r.role, Date.now(), Date.now(), JSON.stringify({ model: s(b.model, 60) }), JSON.stringify(cfg)).run();
        return json(req, { tok, id, name: r.name, role: r.role, cfg });
      }

      // ---------- a phone ----------
      if (p === '/up' || p === '/talk' || p === '/cfg' || p === '/file' || p === '/photo' || p === '/pull' || p === '/contacts') {   // /pull + /contacts were missing here (404 since v506/v509)
        const dev = await db.prepare('SELECT * FROM devices WHERE tok=?').bind(bearer(req)).first();
        if (!dev) return json(req, { error: 'This phone is not paired (or was removed). Pair it again.' }, 401);
        const cfg = JSON.parse(dev.cfg || '{}');
        if (p === '/cfg') return json(req, { cfg, name: dev.name, role: dev.role });
        if (p === '/up') return json(req, await up(env, db, dev, await req.json(), cfg));
        if (p === '/photo') {   // v455 Hayat Cashier: a new camera photo (a bill), shrunk on the phone; kept 30 days
          const id = s(url.searchParams.get('id'), 40), buf = await req.arrayBuffer();
          if (!id || buf.byteLength < 500 || buf.byteLength > 6e6) return json(req, { ok: false, skip: 'size' });
          const have = await db.prepare('SELECT id FROM photos WHERE dev=? AND id=?').bind(dev.id, id).first();
          if (have) return json(req, { ok: true, skip: 'have' });
          await env.AUD.put('ph/' + dev.id + '/' + id, buf, { expirationTtl: PHOTO_TTL });
          await db.prepare('INSERT OR REPLACE INTO photos(dev,id,at,name,sz,got,src,bucket) VALUES(?,?,?,?,?,?,?,?)').bind(dev.id, id, i(url.searchParams.get('at')) || Date.now(), s(url.searchParams.get('name'), 120), buf.byteLength, Date.now(), s(url.searchParams.get('src'), 8) || 'cam', s(url.searchParams.get('bucket'), 40)).run();
          return json(req, { ok: true });
        }
        if (p === '/file') {   // the phone uploads a fetched file for a command
          const cid = s(url.searchParams.get('cid'), 40), buf = await req.arrayBuffer();
          if (buf.byteLength > 24e6) return json(req, { error: 'too big (24 MB max)' }, 413);
          const shot = /screen\.jpg/.test(url.searchParams.get('meta') || '');
          await env.AUD.put('file/' + cid, buf, { expirationTtl: shot ? 600 : AUDIO_TTL });   // v441: a screen picture is only for looking at now: gone after 10 min (files you pull: 7 days)
          await db.prepare('UPDATE cmds SET state=?, blob=?, result=?, done=? WHERE cid=? AND dev=?').bind('done', 1, s(url.searchParams.get('meta'), 400), Date.now(), cid, dev.id).run();
          return json(req, { ok: true });
        }
        if (p === '/pull') {   // v506: the phone fetches the list of contacts the owner asked it to save, then clears it
          const list = await kvGet(db, 'savelist:' + dev.id, []);
          await kvSet(db, 'savelist:' + dev.id, []);
          return json(req, { people: list });
        }
        if (p === '/contacts') {   // v509: the phone uploads its address book (a 'contacts' command). Replaces this phone's set.
          const b = await req.json().catch(() => ({})), people = Array.isArray(b.people) ? b.people : [];
          if (b.first) await db.prepare('DELETE FROM contacts WHERE dev=?').bind(dev.id).run();
          const now = Date.now(), rows = [];
          for (const x of people.slice(0, 4000)) { const num = n10(x.num || x.n || ''); if (num.length >= 6) rows.push([dev.id, num, s(x.name || x.nm || '', 80), now]); }
          /* 25 rows a statement (D1: 100 bound values a query) and one batch, so a 500-number upload is ~20 queries, inside the free plan's 50 a request */
          const st = []; for (let k = 0; k < rows.length; k += 25) { const part = rows.slice(k, k + 25);
            st.push(db.prepare('INSERT OR REPLACE INTO contacts(dev,num,name,at) VALUES ' + part.map(() => '(?,?,?,?)').join(',')).bind(...part.flat())); }
          if (st.length) await db.batch(st);
          const n = rows.length;
          return json(req, { ok: true, saved: n });
        }
        return json(req, await talk(env, req, url, dev, cfg));
      }

      // ---------- v827: a master's phone wants the new orders of his kitchen as notifications (kitchen.html). GET = the public key; POST {who, sub} = on, {off, sub} = off ----------
      if (p === '/kitchen/push') { const kv = { get: k => kvGet(db, k, null), set: (k, v) => kvSet(db, k, v) }; if (req.method !== 'POST') return json(req, { key: (await vapid(kv)).pub });
        const b = await req.json().catch(() => ({})), u = b.sub || {}, k = u.keys || {}; if (!pushHost(u.endpoint) || String(u.endpoint).length > 1000 || !/^[\w-]{80,100}$/.test(k.p256dh || '') || !/^[\w-]{20,30}$/.test(k.auth || '')) return json(req, { error: 'This phone gave no notification address.' }, 400);
        const id = 'kpush:' + [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(u.endpoint)))].slice(0, 12).map(x => x.toString(16).padStart(2, '0')).join(''), had = await kvGet(db, id, null);
        if (b.off) { await db.prepare('DELETE FROM kv WHERE k=?').bind(id).run(); return json(req, { ok: true, on: false }); } const who = String(b.who || ''); if (!Object.prototype.hasOwnProperty.call(KO.MASTER, who)) return json(req, { error: 'Not a kitchen.' }, 400);
        if (!had && (await db.prepare("SELECT COUNT(*) n FROM kv WHERE k LIKE 'kpush:%'").first()).n >= 30) return json(req, { error: 'Too many phones.' }, 429);
        const sub = { endpoint: u.endpoint, keys: { p256dh: k.p256dh, auth: k.auth } }; if (!had || had.who !== who) await kvSet(db, id, { who, sub, at: Date.now() }); let c = 0; if (!b.quiet) try { c = await sendPush(kv, sub, { title: '\ud83d\udd14 ' + KO.SCREENS[KO.MASTER[who]].n, body: 'New orders of this kitchen will show like this.', tag: 'test', url: 'kds.html?k=' + KO.MASTER[who] }); } catch (e) {}
        return json(req, { ok: true, on: true, sent: c }); }

      // ---------- v708: delivery riders (rider.html) ----------
      // The till (VMENU) keeps no customer number and no rider. The rider types the customer's number on the order and taps
      // Delivered where he stands; that spot builds the owner's "Where we deliver" map. A rider phone joins with a name, no code
      // (Majid: easy first); the owner sees every rider phone and can switch one off. A rider reads only today's / yesterday's
      // orders and, for a number he already has, where it was delivered before (to find the house again).
      if (p.startsWith('/rider/')) {
        const b = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
        if (p === '/rider/join' && req.method === 'POST') {
          const name = s(b.name, 30).trim(); if (name.length < 2) return json(req, { error: 'Type your name.' }, 400);
          const tok = 'r_' + rnd(20), id = 'r' + rnd(3);
          await db.prepare('INSERT INTO riders(tok,id,name,at,seen,off,ua) VALUES(?,?,?,?,?,0,?)').bind(tok, id, name, Date.now(), Date.now(), s(req.headers.get('user-agent'), 140)).run();
          return json(req, { tok, id, name });
        }
        const rd = await db.prepare('SELECT * FROM riders WHERE tok=?').bind(bearer(req)).first();
        if (!rd) return json(req, { error: 'join', why: 'Type your name again to start.' }, 401);
        if (rd.off) return json(req, { error: 'off', why: 'The office switched this phone off. Ask the office.' }, 403);
        const now = Date.now(), today = istDay(now - 5 * 3600e3), yday = istDay(now - 29 * 3600e3);
        if (now - (rd.seen || 0) > 5 * 60e3) await db.prepare('UPDATE riders SET seen=? WHERE tok=?').bind(now, rd.tok).run();
        if (p === '/rider/name' && req.method === 'POST') {
          const name = s(b.name, 30).trim(); if (name.length < 2) return json(req, { error: 'Type your name.' }, 400);
          await db.prepare('UPDATE riders SET name=? WHERE tok=?').bind(name, rd.tok).run(); return json(req, { ok: true, name });
        }
        if (p === '/rider/push') {   // v764: this phone wants new orders as notifications. GET = the server's public key; POST {sub} = on, {off:1} = off
          const kv = { get: k => kvGet(db, k, null), set: (k, v) => kvSet(db, k, v) };
          if (req.method !== 'POST') return json(req, { key: (await vapid(kv)).pub, on: !!(await kvGet(db, 'rpush:' + rd.id, null)) });
          if (b.off) { await db.prepare('DELETE FROM kv WHERE k=?').bind('rpush:' + rd.id).run(); return json(req, { ok: true, on: false }); }
          const u = b.sub || {}, k = u.keys || {}; if (!pushHost(u.endpoint) || String(u.endpoint).length > 1000 || !/^[\w-]{80,100}$/.test(k.p256dh || '') || !/^[\w-]{20,30}$/.test(k.auth || '')) return json(req, { error: 'This phone gave no notification address.' }, 400);
          const sub = { endpoint: u.endpoint, keys: { p256dh: k.p256dh, auth: k.auth } }; await kvSet(db, 'rpush:' + rd.id, { sub, at: Date.now() });
          let c = 0; if (!b.quiet) try { c = await sendPush(kv, sub, { title: '🔔 Notifications are on', body: 'New delivery orders will show like this, even when the app is closed.', tag: 'test', url: 'rider.html' }); } catch (e) {}
          return json(req, { ok: true, on: true, sent: c });
        }
        if (p === '/rider/today') {
          const day = s(url.searchParams.get('day'), 10);
          if (day !== today && day !== yday) {   // v723: an earlier day in the rider app: who delivered what and when; customers' numbers only on a phone the owner approved, never spots
            const old = /^\d{4}-\d\d-\d\d$/.test(day) && day < today && day >= istDay(now - 61 * 864e5) ? (await db.prepare((await riderSees(db, rd.id)) ? "SELECT k,kot,num,rider,rid,st,dat,lat,lng FROM deliv WHERE day=?" : "SELECT k,kot,rider,rid,st,dat,lat,lng FROM deliv WHERE day=? AND st='done'").bind(day).all()).results : [];
            return json(req, { rows: old.map(({ lat, lng, ...r }) => ({ ...r, v: areaOf(lat, lng) })), me: { id: rd.id, name: rd.name }, out: 1, nd: 60, pl: 1 });   // v740: nd = a number can be saved on orders this many days back
          }
          /* v792: places for "Today on the map": the village a rider tapped (acc 3000, no customer's door) goes to every rider phone, an exact spot only to the phone that saved it or one the owner approved; only the same day */
          const sees = await riderSees(db, rd.id) ? 1 : 0, rows = (await db.prepare("SELECT k,kot,num,cname,rider,rid,st,(lat IS NOT NULL) loc,acc,dat,upd,CASE WHEN day=?2 AND (acc=3000 OR (acc<=300 AND (rid=?3 OR ?4=1))) THEN lat END lat,CASE WHEN day=?2 AND (acc=3000 OR (acc<=300 AND (rid=?3 OR ?4=1))) THEN lng END lng,CASE WHEN day<?2 THEN lat END ya,CASE WHEN day<?2 THEN lng END yo FROM deliv WHERE day=?1").bind(day, today, rd.id, sees).all()).results.map(({ ya, yo, ...r }) => day === yday ? { ...r, v: areaOf(ya, yo) } : r);   // v838 (28 Dec: "map view button not there"): yesterday gets the village names too, like every earlier day; still never a spot
          if (day === yday && !sees) rows.forEach(r => { if (r.rid !== rd.id) r.num = ''; });   // v726: yesterday's numbers only for an approved phone (or the rider who typed them)
          return json(req, { rows, me: { id: rd.id, name: rd.name }, out: 1, ...(day === yday ? { pl: 1 } : {}) });   // v719: out = this server knows act 'out'; the page shows "I'm taking it" only then
        }
        /* v725 (Majid: "suggest him from the previous numbers who had called, some order by WhatsApp call or message"): who called or wrote
           on WhatsApp in the 45 min before each order (17-24 Dec: 106 of 107 deliveries had at least one, mostly 1-3), and a search while
           he types. The rider page has no login, so numbers go ONLY to a rider phone the owner approved (kv rok:<id>, owner app). */
        if (p === '/rider/suggest') {
          if (!await riderSees(db, rd.id)) return json(req, { ask: 1 });
          const good = /^[6-9]\d{9}$/, own = await ownNums(db);
          const q = String(url.searchParams.get('q') || '').replace(/\D/g, '').slice(0, 10);
          if (q && q.length < 4) return json(req, { q, list: [] });   // 4+ digits: not a way to page through every caller
          if (q.length >= 4) {
            const C = (await db.prepare("SELECT num,MAX(name) name,MAX(saved) saved,COUNT(*) c,MAX(at) at FROM calls WHERE at>=? AND num LIKE ? AND type IN ('in','out','missed') GROUP BY num ORDER BY at DESC LIMIT 60").bind(now - 180 * 864e5, '%' + q + '%').all()).results;
            const D = (await db.prepare("SELECT num,COUNT(*) c,MAX(dat) at FROM deliv WHERE num LIKE ? AND st='done' GROUP BY num ORDER BY at DESC LIMIT 20").bind('%' + q + '%').all()).results, G = {};
            for (const c of C) { const n = n10(c.num); if (!good.test(n) || own.has(n) || !n.includes(q)) continue; const g = G[n] = G[n] || { n, calls: 0, at: 0, del: 0, name: '' }; g.calls += c.c; g.at = Math.max(g.at, c.at); if (c.saved && c.name) g.name = c.name; }
            for (const c of D) { if (!good.test(c.num)) continue; const g = G[c.num] = G[c.num] || { n: c.num, calls: 0, at: 0, del: 0, name: '' }; g.del = c.c; g.at = Math.max(g.at, c.at || 0); }
            return json(req, { q, list: Object.values(G).sort((a, b) => (b.n.startsWith(q) - a.n.startsWith(q)) || (b.del > 0) - (a.del > 0) || b.at - a.at).slice(0, 4) });
          }
          return json(req, { sug: await numSuggest(db, url.searchParams.get('m'), own, now - 61 * 864e5) });   // v726: earlier days too (Majid), same approved phones only
        }
        if (p === '/rider/lookup') {   // only for a number the rider already typed: how often we delivered there, and the last spot
          const num = n10(url.searchParams.get('num')); if (num.length !== 10) return json(req, { n: 0, loc: null });
          const c = await db.prepare("SELECT COUNT(*) n FROM deliv WHERE num=? AND (st='done' OR day<?)").bind(num, today).first();
          const loc = await db.prepare('SELECT lat,lng,acc,dat,cname FROM deliv WHERE num=? AND lat IS NOT NULL AND COALESCE(acc,0)<=300 ORDER BY dat DESC LIMIT 1').bind(num).first();
          const area = loc ? null : await db.prepare('SELECT lat,lng,dat FROM deliv WHERE num=? AND acc=3000 ORDER BY dat DESC LIMIT 1').bind(num).first();   // no exact spot yet: the village tapped last time
          return json(req, { n: c ? c.n : 0, loc: loc || null, area: area || null });
        }
        if (p === '/rider/save' && req.method === 'POST') {
          const day = s(b.day, 10), k = s(b.k, 8), act = s(b.act, 8);
          const late = !!b.q && /^\d{4}-\d\d-\d\d$/.test(day) && day < today && day >= istDay(now - 7 * 864e5);   // v720: a tap kept on a phone without signal may arrive days later
          /* v740 (Majid, 25 Dec: "allow the rider to assign the phone to customer even for historical orders") */
          const older = act === 'phone' && /^\d{4}-\d\d-\d\d$/.test(day) && day < today && day >= istDay(now - 61 * 864e5) && await riderSees(db, rd.id);
          if (day !== today && day !== yday && !late && !older) return json(req, { error: 'That day is closed now.' }, 400);
          if (!/^k\d{1,6}$/.test(k)) return json(req, { error: 'Unknown order.' }, 400);
          const ex = await db.prepare('SELECT * FROM deliv WHERE day=? AND k=?').bind(day, k).first() || {};
          const r = { kot: i(b.kot) || ex.kot || 0, tok: i(b.tok) || ex.tok || 0, amt: i(b.amt) || ex.amt || 0, items: s(b.items, 300) || ex.items || '', made: i(b.made) || ex.made || 0,
            kind: s(b.kind, 10) || ex.kind || 'delivery', num: ex.num || '', cname: ex.cname || '', rider: ex.rider || '', rid: ex.rid || '', st: ex.st || '',
            lat: ex.lat == null ? null : ex.lat, lng: ex.lng == null ? null : ex.lng, acc: ex.acc == null ? null : ex.acc, dat: ex.dat || null };
          const setNum = () => { if (b.num == null) return true; const n = n10(b.num); if (b.num !== '' && n.length !== 10) return false; r.num = n; if (b.cname != null) r.cname = s(b.cname, 40); return true; };
          if (act === 'phone') {
            if (!setNum()) return json(req, { error: 'Type the 10-digit number.' }, 400);
            if (!r.rid) { r.rider = rd.name; r.rid = rd.id; }
          } else if (act === 'out') {   // v719: the rider has the parcel and is on the way (st 'out', dat = when he took it); a second rider may take it over
            if (r.st === 'done') return json(req, { error: 'Already marked delivered' + (r.rider ? ' by ' + r.rider : '') + '.' }, 409);
            if (!setNum()) return json(req, { error: 'Type the 10-digit number.' }, 400);
            r.st = 'out'; r.dat = now; r.rider = rd.name; r.rid = rd.id;
          } else if (act === 'done') {
            if (!setNum()) return json(req, { error: 'Type the 10-digit number.' }, 400);
            // t = when the rider tapped: a phone without signal sends it later (v720 outbox)
            const tap = i(b.t); r.st = 'done'; r.dat = tap > now - 8 * 864e5 && tap <= now ? tap : now; r.rider = rd.name; r.rid = rd.id;
            const la = Number(b.lat), ln = Number(b.lng);
            if (Number.isFinite(la) && Number.isFinite(ln) && Math.abs(la) <= 90 && Math.abs(ln) <= 180 && (la || ln)) { r.lat = la; r.lng = ln; r.acc = i(b.acc); } else if (ex.st !== 'done') { r.lat = null; r.lng = null; r.acc = null; }   // sent twice: keep the spot already saved
          } else if (act === 'loc') {   // the spot came after the tap (GPS was slow)
            if (r.st !== 'done' || r.rid !== rd.id) return json(req, { error: 'Mark it delivered first.' }, 400);
            const la = Number(b.lat), ln = Number(b.lng);
            if (!(Number.isFinite(la) && Number.isFinite(ln) && Math.abs(la) <= 90 && Math.abs(ln) <= 180 && (la || ln))) return json(req, { error: 'No location.' }, 400);
            r.lat = la; r.lng = ln; r.acc = i(b.acc);
          } else if (act === 'undo') {
            if (r.st !== 'done' && r.st !== 'out') return json(req, { ok: true, row: r });
            if (r.rid !== rd.id || (r.st === 'done' && now - (r.dat || 0) > 60 * 60e3)) return json(req, { error: 'Only the rider who marked it can undo it, within an hour.' }, 403);
            r.st = ''; r.dat = null; r.lat = null; r.lng = null; r.acc = null;
          } else return json(req, { error: 'Unknown action.' }, 400);
          const fin = x => x != null && Number.isFinite(Number(x)) ? Number(x) : null;
          await db.batch([db.prepare('INSERT OR REPLACE INTO deliv(day,k,kot,tok,amt,items,made,kind,num,cname,rider,rid,st,lat,lng,acc,dat,upd) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
            .bind(day, k, r.kot, r.tok, r.amt, r.items, r.made, r.kind, r.num, r.cname, r.rider, r.rid, r.st, r.lat, r.lng, r.acc, r.dat, now),
            db.prepare('INSERT INTO deliv_log(at,day,k,act,rid,rider,num,lat,lng,acc,t) VALUES(?,?,?,?,?,?,?,?,?,?,?)').bind(now, day, k, act === 'phone' && b.num && b.how === 'tap' ? 'phone:tap' : act, rd.id, rd.name, r.num, fin(b.lat), fin(b.lng), fin(b.acc), fin(b.t))]);
          return json(req, { ok: true, row: { k, kot: r.kot, num: r.num, cname: r.cname, rider: r.rider, rid: r.rid, st: r.st, loc: r.lat != null ? 1 : 0, acc: r.acc, dat: r.dat, upd: now } });
        }
        return json(req, { error: 'not found' }, 404);
      }

      // ---------- v751: the cashier page (cash.html): GPay payments going out, so a spend is added with one tap ----------
      // The page makes its own key. v815 (Majid, 27 Dec: "we give free access to gpay for cashier page"): signed in as office or cashier = allowed by itself, checked again
      // twice a day, so a code that is switched off stops it. A page that is not signed in still waits for the owner's Allow.
      // It sees amount, time and payee of money OUT only, and amounts in without any name. Payees the owner tagged staff / family / owner are left out.
      if (p === '/cash/pays' && req.method === 'POST') {
        const tok = bearer(req); if (!/^c_[0-9a-f]{40}$/.test(tok)) return json(req, { error: 'key' }, 401);
        const id = [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(tok)))].map(x => x.toString(16).padStart(2, '0')).join('').slice(0, 24);
        const b = await req.json().catch(() => ({})), P = await kvGet(db, 'cashpg', {}), now = Date.now(); let me = P[id];
        if (!me || now - (me.seen || 0) > 10 * 60e3) {
          me = P[id] = { ok: (me && me.ok) || 0, au: (me && me.au) || 0, chk: (me && me.chk) || 0, at: (me && me.at) || now, name: s(b.name, 30), ua: s(req.headers.get('user-agent'), 140), seen: now };
          const wait = Object.keys(P).filter(k => !P[k].ok).sort((x, y) => P[y].seen - P[x].seen); wait.slice(12).forEach(k => { delete P[k]; });
          await kvSet(db, 'cashpg', P);
        }
        if ((!me.ok || me.au) && b.uid && now - (me.chk || 0) > (me.ok ? 12 * 36e5 : 60e3)) { const dk = 'cashchk:' + istDay(now), n = await kvGet(db, dk, 0); if (n < 500) { await kvSet(db, dk, n + 1); let is = null; try { is = await staffIs(b.uid, ['office', 'cashier']); } catch (e) {} if (is !== null) { me.ok = is ? 1 : 0; me.au = 1; me.chk = now; await kvSet(db, 'cashpg', P); } } }
        if (!me.ok) return json(req, { wait: 1 });
        const R = await bankRows(db, BANK_ACCT, now - 45 * 864e5, now + 864e5), T = await kvGet(db, 'paytags', {}), nk = x => String(x || '').toUpperCase().replace(/\s+/g, ' ').trim();
        /* payments to names on the owner's private list go out as amount and time only, without the name (h; s = may be inside the Salary line), so that both pages come to the same cash and bank (v827) */
        const hide = Object.keys(T).filter(k => ['staff', 'family', 'owner'].includes(T[k].rel)).map(k => [nk(k), T[k].rel]), hid = r => { const n = nk(r.to), z = n && hide.find(([k]) => n === k || (n.length >= 8 && k.startsWith(n)) || (k.length >= 8 && n.startsWith(k))); return z ? z[1] : ''; };
        const rows = R.filter(r => r.dir === 'out' && r.via !== 'charge').map(r => { const h = hid(r), o = { t: r.bt || r.at, amt: r.amt, to: h ? '' : r.to || '' }; if (h) { o.h = 1; if (h === 'staff') o.s = 1; } return o; });
        /* v845: in the order of the bank's own clock; money that only the balance shows so far (its SMS is late) goes with them, no: 1 */
        const F = PM.fill(R), z = F.slice(-1)[0];
        const ins = F.filter(r => r.dir === 'in').map(r => { const t = r.bt || r.at; return { ...(r.no ? { no: 1, lo: r.lo } : {}), t, amt: r.amt, st: r.via !== 'CDM' && (/bharat|resilient/i.test(r.from || '') || (Math.round(+r.amt * 100) % 100 !== 0 && +r.amt > 30)) ? 1 : 0, cdm: r.via === 'CDM' ? 1 : 0, who: r.payer || r.from || '', ph: r.payerPhone || '' }; });   // v753: amounts in, no names: to tell which bills were card swipes and when that money landed
        return json(req, { rows, ins, bal: z && z.after != null ? { v: z.after, t: z.bt || z.at } : null });
      }

      // ---------- the owner ----------
      if (p.startsWith('/owner/')) {
        const own = await db.prepare('SELECT * FROM owners WHERE tok=?').bind(bearer(req)).first();
        if (!own) return json(req, { error: 'not signed in as owner' }, 401);
        const b = req.method === 'POST' ? await req.json().catch(() => ({})) : {};
        if (p === '/owner/pair') {
          const c = code6(), kind = b.kind === 'owner' ? 'owner' : 'device';
          await db.prepare('DELETE FROM pair WHERE until<?').bind(Date.now()).run();
          await db.prepare('INSERT OR REPLACE INTO pair(code,until,kind,role,name) VALUES(?,?,?,?,?)').bind(c, Date.now() + 15 * 60e3, kind, s(b.role, 20) || 'other', s(b.name, 40)).run();
          return json(req, { code: c, until: Date.now() + 15 * 60e3 });
        }
        if (p === '/owner/devices') {
          const r = await db.prepare('SELECT id,name,role,at,seen,hb,cfg,fp FROM devices WHERE COALESCE(del,0)=0 ORDER BY role,name').all();
          return json(req, { devices: r.results.map(d => ({ ...d, hb: JSON.parse(d.hb || '{}'), cfg: JSON.parse(d.cfg || '{}') })), mins: await kvGet(db, 'min:' + istDay(Date.now()), 0), cap: DAY_MIN });
        }
        if (p === '/owner/flow') {   // v804: one day's deliveries from the call to the door, with the guess made again without the answer
          const day = s(url.searchParams.get('day'), 10), m = url.searchParams.get('m') || '', own = await ownNums(db), sug = await numSuggest(db, m, own, 0, day), T = {}; m.split(',').forEach(x => { const [k, t] = x.split(':'); if (+t) T[k] = +t; });
          const ts = Object.values(T); if (!ts.length) return json(req, { rows: {} }); const lo = Math.min(...ts) - 3 * 36e5, hi = Math.max(...ts) + 2 * 36e5, D = (await db.prepare('SELECT k,num,rider,st,dat FROM deliv WHERE day=?').bind(day).all()).results, LG = (await db.prepare('SELECT k,act,num,at,t FROM deliv_log WHERE day=? ORDER BY at').bind(day).all()).results, C = {}, out = {};
          for (const c of (await db.prepare("SELECT num,at,dur,type,dev FROM calls WHERE at>=? AND at<=? AND type IN ('in','out','missed','rejected') ORDER BY at").bind(lo, hi).all()).results) { const n = n10(c.num); (C[n] = C[n] || []).push({ at: c.at, dur: c.dur || 0, type: c.type === 'rejected' ? 'missed' : c.type, dev: c.dev }); }
          for (const k of Object.keys(T)) { const d = D.find(x => x.k === k) || {}, L = LG.filter(x => x.k === k), O = L.filter(x => x.act === 'out').pop(), W = L.filter(x => /^phone/.test(x.act) && x.num && x.num === d.num)[0], cs = (d.num && C[d.num]) || [], before = cs.filter(c => c.at <= T[k] + 3 * 6e4 && (c.type === 'missed' || c.dur >= 8)).pop();
            out[k] = { guess: (sug[k] || []).map(x => ({ n: x.n, p: x.p, at: x.at, src: x.src, dur: x.dur })), num: d.num || '', how: W ? (W.act === 'phone:tap' ? 'tap' : 'typed') : '', rider: d.rider || '', done: d.st === 'done' ? d.dat || 0 : 0, out: O ? O.t || O.at : 0, call: before || null, late: before ? null : cs.filter(c => c.at > T[k])[0] || null }; }
          return json(req, { rows: out });
        }
        if (p === '/owner/suggest') {   // v726: the likely customer of a bill of any day; num = the number a rider or cashier saved on it
          const day = s(url.searchParams.get('day'), 10), sug = await numSuggest(db, url.searchParams.get('m'), await ownNums(db), 0), saved = {};
          for (const r of (await db.prepare("SELECT k,num,rider FROM deliv WHERE day=? AND num<>''").bind(day).all()).results) saved[r.k] = { num: r.num, rider: r.rider };
          return json(req, { sug, saved, v: 2 });
        }
        if (p === '/owner/deliv') {   // v708: every till delivery a rider touched (number, spot), and the rider phones
          const from = s(url.searchParams.get('from'), 10) || '2000-01-01', to = s(url.searchParams.get('to'), 10) || '2999-12-31';
          const rows = (await db.prepare('SELECT * FROM deliv WHERE day>=? AND day<=? ORDER BY day,made LIMIT 20000').bind(from, to).all()).results;
          const riders = (await db.prepare('SELECT id,name,at,seen,off,ua FROM riders ORDER BY seen DESC LIMIT 200').all()).results;
          const okd = new Set((await db.prepare("SELECT k FROM kv WHERE k LIKE 'rok:%' AND v='1'").all()).results.map(x => x.k.slice(4)));   // v725: phones that may see callers' numbers
          for (const r of riders) { if (!RIDER_OPEN) r.ok = okd.has(r.id) ? 1 : 0; r.ua = /iphone|ipad/i.test(r.ua || '') ? 'iPhone' : /android/i.test(r.ua || '') ? 'Android' : 'computer'; }
          return json(req, { rows, riders });
        }
        if (p === '/owner/rider' && req.method === 'POST') {   // v708: switch a rider phone off / on
          if (b.nums != null) { await kvSet(db, 'rok:' + s(b.id, 20), b.nums ? 1 : 0); return json(req, { ok: true }); }   // v725: may this phone see callers' numbers
          await db.prepare('UPDATE riders SET off=? WHERE id=?').bind(b.off ? 1 : 0, s(b.id, 20)).run(); return json(req, { ok: true });
        }
        if (p === '/owner/removed') {   // phones removed from the list — can be brought back (fixes a delete by mistake)
          const r = await db.prepare('SELECT id,name,role,at,seen,hb,cfg,fp FROM devices WHERE del=1 ORDER BY seen DESC').all();
          return json(req, { devices: r.results.map(d => ({ ...d, hb: JSON.parse(d.hb || '{}'), cfg: JSON.parse(d.cfg || '{}') })) });
        }
        if (p === '/owner/restore') { await db.prepare('UPDATE devices SET del=0 WHERE id=?').bind(s(b.id, 20)).run(); return json(req, { ok: true }); }
        if (p === '/owner/wipe') { await db.prepare('DELETE FROM devices WHERE id=? AND del=1').bind(s(b.id, 20)).run(); return json(req, { ok: true }); }   // forget a removed phone for good
        if (p === '/owner/data') {
          const from = i(url.searchParams.get('from')), to = i(url.searchParams.get('to')) || Date.now() + 864e5;
          const q = t => db.prepare(`SELECT * FROM ${t} WHERE at>=? AND at<? ORDER BY at DESC LIMIT 3000`).bind(from, to).all();
          const [c, m, n, t] = await Promise.all([q('calls'), q('sms'), q('notes'), q('talk')]);
          return json(req, { calls: c.results, sms: m.results, notes: n.results, talk: t.results });
        }
        if (p === '/owner/number') {   // every call / SMS with one number, any day
          const num = s(url.searchParams.get('n'), 20);
          const [c, m] = await Promise.all([db.prepare('SELECT * FROM calls WHERE num=? ORDER BY at DESC LIMIT 200').bind(num).all(), db.prepare('SELECT * FROM sms WHERE num=? ORDER BY at DESC LIMIT 200').bind(num).all()]);
          return json(req, { calls: c.results, sms: m.results });
        }
        if (p === '/owner/set') {
          const d = await db.prepare('SELECT cfg FROM devices WHERE id=?').bind(s(b.id, 20)).first();
          if (!d) return json(req, { error: 'no such phone' }, 404);
          const cfg = { ...JSON.parse(d.cfg || '{}') };
          if (b.rec != null) cfg.rec = ['off', 'app', 'on'].includes(b.rec) ? b.rec : 'off';
          if (b.app != null) cfg.app = s(b.app, 120);
          if (b.keep != null) cfg.keep = i(b.keep);
          if (b.hb != null) cfg.hb = Math.max(1, Math.min(60, i(b.hb) || 2));   // v440: normal check-in every n minutes (owner picks; free tier)
          if (b.win != null) cfg.win = /^(\d{2}:\d{2}-\d{2}:\d{2})(,\d{2}:\d{2}-\d{2}:\d{2}){0,3}$/.test(String(b.win)) ? String(b.win) : '';   // recording hours (India time), '' = any time           // keep audio until this time (ms), 0 = text only
          if (b.lv != null) { cfg.lv = ['off', 'rush', 'manual'].includes(b.lv) ? b.lv : 'manual'; if (cfg.lv === 'off') await kvSet(db, 'live:' + s(b.id, 20), 0); }   // v444 live transcripts
          if (b.lwin != null && /^(\d{2}:\d{2}-\d{2}:\d{2})(,\d{2}:\d{2}-\d{2}:\d{2}){0,3}$/.test(String(b.lwin))) cfg.lwin = String(b.lwin);
          if (b.simnum != null && typeof b.simnum === 'object') {   // v524: owner types a SIM's number when the SIM does not report it; key = SIM sub id
            cfg.simnum = {}; for (const [k, v] of Object.entries(b.simnum).slice(0, 4)) { const n = String(v || '').replace(/\D/g, '').slice(-10); if (n) cfg.simnum[s(k, 12)] = n; }
          }
          if (b.wabills != null) cfg.wabills = b.wabills ? 1 : 0;   // v492: read vendor bill images from WhatsApp (cashier)
          if (b.name != null) await db.prepare('UPDATE devices SET name=? WHERE id=?').bind(s(b.name, 40), b.id).run();
          if (b.role != null && ['cashier', 'delivery', 'dining', 'other'].includes(b.role)) { await db.prepare('UPDATE devices SET role=? WHERE id=?').bind(b.role, b.id).run(); if (b.role === 'dining' && cfg.app == null) { cfg.app = ''; cfg.keep = 0; } }
          await db.prepare('UPDATE devices SET cfg=? WHERE id=?').bind(JSON.stringify(cfg), b.id).run();
          return json(req, { cfg });
        }
        if (p === '/owner/remove') { await db.prepare('UPDATE devices SET del=1 WHERE id=?').bind(s(b.id, 20)).run(); return json(req, { ok: true }); }   // soft: bring it back from "removed phones"
        if (p === '/owner/cmd') {   // queue a command for a phone: ping, files, get, redump, info, update, shot / tap / hold / swipe / key / type / open (robot)
          const cid = 'c' + rnd(6);
          await db.prepare('INSERT INTO cmds(cid,dev,cmd,arg,at,state) VALUES(?,?,?,?,?,?)').bind(cid, s(b.id, 20), s(b.cmd, 20), s(b.arg, 300), Date.now(), 'queued').run();
          await kvSet(db, 'fast:' + s(b.id, 20), Date.now() + 5 * 60e3);   // the owner is driving: that phone checks in every few seconds for 5 min
          const woke = await wake(env, db, s(b.id, 20));   // FCM push so the phone wakes NOW and runs the command in seconds, not on its next poll
          return json(req, { cid, woke });
        }
        if (p === '/owner/wake') {   // just wake a phone (or all) — no command — so a sleeping phone starts checking in now
          if (b.all) {
            const devs = (await db.prepare('SELECT id FROM devices WHERE COALESCE(del,0)=0').all()).results;
            let n = 0; for (const d of devs) { await kvSet(db, 'fast:' + d.id, Date.now() + 5 * 60e3); if (await wake(env, db, d.id)) n++; }
            return json(req, { woke: n, of: devs.length, push: !!fcmSA(env) });
          }
          const id = s(b.id, 20); await kvSet(db, 'fast:' + id, Date.now() + 5 * 60e3);
          return json(req, { woke: await wake(env, db, id), push: !!fcmSA(env) });
        }
        if (p === '/owner/listen') {   // v444: live listening — the phone records 8-s pieces any hour and sends them at once, text shows on the page
          const id = s(b.id, 20), now = Date.now();
          let a = now, z = 0;
          if (b.from && b.to) { a = i(b.from); z = i(b.to); if (z <= a || z < now || z - a > 12 * 3600e3) return json(req, { error: 'Pick a "to" time after "from" (at most 12 hours).' }, 400); }
          else { const min = Math.max(0, Math.min(180, Number(b.min) || 0)); z = min ? now + min * 60e3 : 0; }
          await kvSet(db, 'live:' + id, z ? { a, b: z } : 0); if (a <= now) await kvSet(db, 'fast:' + id, z);
          if (b.hear != null || !z) await kvSet(db, 'hear:' + id, z && b.hear ? z : 0);   // v446: owner wants to HEAR it: pieces kept 10 min so the page can play them
          if (z) { const d = await db.prepare('SELECT cfg FROM devices WHERE id=?').bind(id).first(); const c = JSON.parse((d && d.cfg) || '{}'); if (c.lv === 'off') { c.lv = 'manual'; await db.prepare('UPDATE devices SET cfg=? WHERE id=?').bind(JSON.stringify(c), id).run(); } }
          const woke = (z && a <= now) ? await wake(env, db, id) : false;   // live starts now -> FCM-wake the phone so it records at once, not on its next poll
          return json(req, { ok: true, from: a, until: z, woke, push: !!fcmSA(env) });
        }
        if (p === '/owner/hear') {   // v446: play the sound live: pieces kept 10 min while on (max 1 h)
          const id = s(b.id, 20), on = b.on == null ? true : !!b.on; await kvSet(db, 'hear:' + id, on ? Date.now() + 3600e3 : 0);
          if (on) { await kvSet(db, 'fast:' + id, Date.now() + 5 * 60e3); }   // check in fast so audio pieces arrive quickly
          const woke = on ? await wake(env, db, id) : false;   // FCM-wake so sound starts at once
          return json(req, { ok: true, woke, push: !!fcmSA(env) });
        }
        if (p === '/owner/talk') {   // v444: newest transcripts since a time (the live view polls this every few seconds)
          const since = i(url.searchParams.get('since')), dev = s(url.searchParams.get('dev'), 20);
          const r = await db.prepare(`SELECT dev,id,at,sec,lang,text,segs,en,audio FROM talk WHERE at>?${dev ? ' AND dev=?' : ''} ORDER BY at DESC LIMIT 200`).bind(...(dev ? [since, dev] : [since])).all();
          let live = 0, plan = 0;
          if (dev) { const d = await db.prepare('SELECT cfg FROM devices WHERE id=?').bind(dev).first(); const c = JSON.parse((d && d.cfg) || '{}'); live = await liveEnd(db, dev, c, Date.now()); plan = await kvGet(db, 'live:' + dev, 0); }
          const hear = dev ? (await kvGet(db, 'hear:' + dev, 0)) > Date.now() : false;
          return json(req, { talk: r.results, live, plan, hear, used: await kvGet(db, 'min:' + istDay(Date.now()), 0), cap: DAY_MIN });
        }
        if (p === '/owner/live') {   // v440: owner opened a phone live: it checks in every ~6 s for 5 min, no command needed
          await kvSet(db, 'fast:' + s(b.id, 20), Date.now() + 5 * 60e3);
          const woke = await wake(env, db, s(b.id, 20));   // wake it now so live starts at once
          return json(req, { ok: true, until: Date.now() + 5 * 60e3, woke });
        }
        if (p === '/owner/stop') {   // v439: owner stops driving: the phone goes back to its normal 2-minute check-in, queued commands are dropped
          const id = s(b.id, 20);
          await kvSet(db, 'fast:' + id, 0);
          await db.prepare(`UPDATE cmds SET state='done', result='stopped by the owner', done=? WHERE dev=? AND state='queued'`).bind(Date.now(), id).run();
          return json(req, { ok: true });
        }
        if (p === '/owner/saves') {   // every "save onto the phone" run: which phone, when, what it saved (names + numbers in result)
          const r = await db.prepare("SELECT c.cid,c.dev,d.name,c.at,c.state,c.result,c.done FROM cmds c LEFT JOIN devices d ON d.id=c.dev WHERE c.cmd='savecontacts' ORDER BY c.at DESC LIMIT 40").all();
          return json(req, { saves: r.results });
        }
        if (p === '/owner/cmds') {
          const dev = s(url.searchParams.get('id'), 20);
          const r = await db.prepare('SELECT cid,cmd,arg,at,state,result,blob,done FROM cmds WHERE dev=? ORDER BY at DESC LIMIT 60').bind(dev).all();
          return json(req, { cmds: r.results });
        }
        if (p === '/owner/photos') {   // v455: bill photos from the cashier phone
          const from = i(url.searchParams.get('from')) || Date.now() - 7 * 86400e3, to = i(url.searchParams.get('to')) || Date.now() + 86400e3;
          const r = await db.prepare('SELECT dev,id,at,name,sz,got,src,bucket FROM photos WHERE at>=? AND at<? AND got>? ORDER BY at DESC LIMIT 300').bind(from, to, Date.now() - PHOTO_TTL * 1000).all();
          return json(req, { photos: r.results, keep: PHOTO_TTL / 86400 });
        }
        if (p === '/owner/photo') {
          const a = await env.AUD.get('ph/' + s(url.searchParams.get('dev'), 20) + '/' + s(url.searchParams.get('id'), 40), 'arrayBuffer');
          if (!a) return json(req, { error: 'gone (photos are kept 30 days)' }, 404);
          return new Response(a, { headers: { 'content-type': 'image/jpeg', 'cache-control': 'private, max-age=86400', ...cors(req) } });
        }
        if (p === '/owner/file') {   // download a file a phone sent back for a command
          const a = await env.AUD.get('file/' + s(url.searchParams.get('cid'), 40), 'arrayBuffer');
          if (!a) return json(req, { error: 'gone (screen pictures last 10 min, files 7 days)' }, 404);
          return new Response(a, { headers: { 'content-type': s(url.searchParams.get('ct'), 80) || 'application/octet-stream', 'content-disposition': 'attachment; filename="' + s(url.searchParams.get('fn'), 80).replace(/[^\w.\- ]/g, '_') + '"', ...cors(req) } });
        }
        if (p === '/owner/deltalk') {   // delete transcripts (and their audio) before a time
          const before = i(b.before) || Date.now() + 1;
          const L = await db.prepare('SELECT dev,id FROM talk WHERE at<? AND audio=1').bind(before).all();
          for (const r of L.results) await env.AUD.delete(r.dev + '/' + r.id);
          const r = await db.prepare('DELETE FROM talk WHERE at<?').bind(before).run();
          return json(req, { deleted: r.meta.changes });
        }
        if (p === '/owner/audio') {
          const a = await env.AUD.get(s(url.searchParams.get('dev'), 20) + '/' + s(url.searchParams.get('id'), 40), 'arrayBuffer');
          if (!a) return json(req, { error: 'audio gone (kept 7 days)' }, 404);
          return new Response(a, { headers: { 'content-type': 'audio/wav', ...cors(req) } });
        }
        if (p === '/owner/feed') {   // v457: endless scroll — rows OLDER than ?before, newest first, no date-pick or refresh
          const kind = url.searchParams.get('kind') === 'sms' ? 'sms' : 'calls';
          const dev = s(url.searchParams.get('dev'), 20), before = i(url.searchParams.get('before')) || Date.now() + 864e5;
          const limit = Math.max(1, Math.min(200, i(url.searchParams.get('limit')) || 60));
          let rows = (await db.prepare(`SELECT * FROM ${kind} WHERE at<?${dev ? ' AND dev=?' : ''} ORDER BY at DESC LIMIT ${limit}`).bind(...(dev ? [before, dev] : [before])).all()).results;
          if (kind === 'sms' && url.searchParams.get('chat') !== '0') rows = await withChats(db, rows, dev, before, limit);
          if (kind === 'calls') { const D = ((await kvGet(db, 'nm:list', null)) || {}).done || {}; rows.forEach(c => { const x = !c.saved && D[n10(c.num)]; if (x) { c.name = x.n; c.own = 1; } }); }   // v804: our own name for a number nobody saved
          return json(req, { rows, kind, next: rows.length === limit ? rows[rows.length - 1].at : 0 });
        }
        if (p === '/owner/pay') {   // v491: "money received" from BOTH bank SMS and GPay/PhonePe/Paytm notifications, deduped
          const from = i(url.searchParams.get('from')), to = i(url.searchParams.get('to')) || Date.now() + 864e5;
          const all = url.searchParams.get('dir') === 'all';   // v497: ?dir=all also returns money OUT (for the owner-app pop-ups); default stays IN-only so payCard's bill-matching is unchanged
          const [sms, notes] = await Promise.all([
            db.prepare('SELECT dev,sid,num,name,at,body FROM sms WHERE at>=? AND at<? ORDER BY at DESC LIMIT 2000').bind(from, to).all(),
            db.prepare('SELECT dev,nid,app,title,text,at FROM notes WHERE at>=? AND at<? ORDER BY at DESC LIMIT 2000').bind(from, to).all(),
          ]);
          const raw = [];
          for (const m of sms.results) { const bi = bankInfo(m.body), pi = bi || payInfo(m.body); if (pi && (pi.dir === 'in' || (all && pi.dir === 'out'))) raw.push({ ...pi, to: (bi && bi.to) || '', via: (bi && bi.via) || '', at: m.at, dev: m.dev, num: m.num, name: m.name, body: m.body, src: 'sms' }); }
          const reN = repeatNote(notes.results);   // v598: GPay re-posts "X paid you ₹410" hours later: count it once
          for (const n of notes.results) { if (reN.has(n)) continue; if (!PAY_APP.test((n.app || '') + ' ' + (n.title || ''))) continue; const pi = payInfo((n.title || '') + ' · ' + (n.text || '')); if (pi && (pi.dir === 'in' || (all && pi.dir === 'out'))) raw.push({ ...pi, at: n.at, dev: n.dev, body: ((n.title || '') + ' · ' + (n.text || '')).slice(0, 300), src: 'app', app: n.app }); }
          raw.sort((a, b) => b.at - a.at);
          const pays = [];   // one payment per (amount, ~3 min): a bank SMS and the app's notification are the same money
          for (const r of raw) { const d = pays.find(p => p.dir === r.dir && Math.abs(p.amt - r.amt) < 0.5 && Math.abs(p.at - r.at) < 3 * 60e3); if (d) { if (!d.upi && r.upi) d.upi = r.upi; if (!d.vpa && r.vpa) d.vpa = r.vpa; if (!d.from && r.from) d.from = r.from; if (!d.to && r.to) d.to = r.to; if (!d.via && r.via) d.via = r.via; if (d.src !== r.src) d.src = 'both'; continue; } pays.push(r); }
          for (const p of pays) p.party = (p.dir === 'out' ? (p.to || p.vpa) : (p.from || p.vpa || (p.name && !/^\d+$/.test(p.name) ? p.name : ''))) || '';   // ready "who": payee out / sender in (incoming bank credits carry none)
          return json(req, { pays });
        }
        if (p === '/owner/bank') {   // v511: the shop's bank account from its own bank SMS: every credit / debit with the balance after it
          const acct = (url.searchParams.get('acct') || BANK_ACCT).replace(/\D/g, '').slice(-4) || BANK_ACCT;
          const from = i(url.searchParams.get('from')) || Date.now() - 31 * 864e5, to = i(url.searchParams.get('to')) || Date.now() + 864e5;
          /* v676: newest first, then turned round: with months of history in the table a long window must lose its OLDEST rows at the limit, never the newest */
          const rows = await bankRows(db, acct, from, to);
          /* v598: the bank SMS never names the payer. A payment app on a shop phone sometimes does ("HASEENA N paid you ₹410.00",
             "received ₹X from NAME"): put that name on the credit of the same amount within 3 minutes (each note used once). */
          try {
            const N = (await db.prepare("SELECT app,title,text,at FROM notes WHERE at>=? AND at<? AND (text LIKE '%₹%' OR title LIKE '%₹%' OR text LIKE '%Rs%' OR title LIKE '%Rs%' OR text LIKE '%INR%' OR title LIKE '%INR%') ORDER BY at DESC LIMIT 8000").bind(from - 6e5, to).all()).results.reverse(), used = new Set();   // v676: only notices that carry an amount, newest kept at the limit
            const P = []; for (const n of N) {
              /* v673: a WhatsApp payment ("NAME sent ₹70.00 to You") names the payer as the shop phone knows them:
                 the saved contact name, or the number itself when not saved. Only this exact wording is read from WhatsApp. */
              const wa = /whatsapp/i.test(n.app || '') ? /^(.{2,40}?) sent ₹\s?([\d,]+(?:\.\d{1,2})?) to You\s*$/.exec(String(n.text || '').trim()) : null;
              if (wa) { const amt = Number(wa[2].replace(/,/g, '')), who = wa[1].trim(), dg = who.replace(/\D/g, ''), isNum = dg.length >= 10 && dg.length >= who.replace(/[\s+()-]/g, '').length - 1;
                if (amt > 0) P.push({ amt, dir: 'in', from: isNum ? '' : who.replace(/^~\s*/, ''), vpa: '', at: n.at, app: n.app, wa: 1, phone: isNum ? dg.slice(-10) : '' }); continue; }
              if (!PAY_APP.test((n.app || '') + ' ' + (n.title || ''))) continue; const pi = payInfo((n.title || '') + ' \u00b7 ' + (n.text || '')); if (pi && pi.dir === 'in' && (pi.from || pi.vpa)) P.push({ ...pi, at: n.at, app: n.app }); }
            for (const r of rows) { if (r.dir !== 'in') continue; const t0 = r.bt || r.at; let bi = -1, bd = 3 * 60e3 + 1;
              P.forEach((x, j) => { if (used.has(j) || Math.abs(x.amt - r.amt) > 0.5) return; const d = Math.abs(x.at - t0); if (d < bd) { bd = d; bi = j; } });
              if (bi >= 0) { used.add(bi); const x = P[bi]; if (x.from || x.vpa) r.payer = x.from || x.vpa; if (x.phone) r.payerPhone = x.phone; r.payApp = x.wa ? 'WhatsApp' : /paisa|gpay/i.test(x.app) ? 'GPay' : /phonepe/i.test(x.app) ? 'PhonePe' : /paytm/i.test(x.app) ? 'Paytm' : /bharatpe/i.test(x.app) ? 'BharatPe' : String(x.app || '').split('.').pop(); } }
            /* v673: a WhatsApp payer who is a saved contact on a shop phone: give the number too (the owner app ties phone and payments to one person) */
            const W = [...new Set(rows.filter(r => r.payApp === 'WhatsApp' && r.payer && !r.payerPhone).map(r => r.payer))].slice(0, 40);
            for (const nm of W) { const c = await db.prepare('SELECT num FROM contacts WHERE name=? LIMIT 1').bind(nm).first(); const ph = c ? n10(c.num) : ''; if (/^[6-9]\d{9}$/.test(ph)) rows.forEach(r => { if (r.payApp === 'WhatsApp' && r.payer === nm) { r.payerPhone = ph; r.payerSaved = 1; } }); }
          } catch (e) {}
          return json(req, { acct, rows: bankChain(rows) });
        }
        if (p === '/owner/custstats') {   // v705: new / returning / unique customers by day, week and month - callers (incoming calls) and WhatsApp chats
          const days = Math.min(400, Math.max(7, i(url.searchParams.get('days')) || 90));
          const T = await kvGet(db, 'paytags', {}), skipNm = new Set(Object.entries(T).filter(([, v]) => v && v.rel && v.rel !== 'customer').map(([k]) => k.toUpperCase().replace(/\s+/g, ' ').trim()));
          const own = new Set((await db.prepare('SELECT hb FROM devices').all()).results.map(r => { try { return n10(JSON.parse(r.hb || '{}').num); } catch (e) { return ''; } }).filter(x => x.length === 10)); (await ownNums(db)).forEach(n => own.add(n));
          const bday = ms => new Date(ms + 0.5 * 3600e3).toISOString().slice(0, 10);   // IST minus the 05:00 cut = UTC + 0.5 h
          const C = (await db.prepare("SELECT num, name, at FROM calls WHERE type IN ('in','missed','rejected','elsewhere') ORDER BY at").all()).results;
          const W = (await db.prepare("SELECT title, at FROM notes WHERE app IN ('com.whatsapp','com.whatsapp.w4b') ORDER BY at").all()).results;
          const by = (rows, idOf) => { const first = {}, perDay = {}; for (const r of rows) { const id = idOf(r); if (!id) continue; const d = bday(r.at); if (!first[id]) first[id] = d; (perDay[d] = perDay[d] || new Set()).add(id); } return { first, perDay }; };
          const callId = r => { const n = n10(r.num); if (!/^[6-9]\d{9}$/.test(n) || own.has(n)) return ''; if (r.name && skipNm.has(String(r.name).toUpperCase().replace(/\s+/g, ' ').trim())) return ''; return n; };
          const waId = r => { const t = String(r.title || '').replace(/\s*\(\d+ messages?\)\s*$/i, '').trim(); if (!t || /^whatsapp( business)?$/i.test(t) || /messages? from \d+ chats|backup|checking for new messages|missed (voice|video) call|^you$/i.test(t) || /[:@]/.test(t)) return ''; return t.toLowerCase(); };
          const A = by(C, callId), B = by(W, waId), today = bday(Date.now());
          const mon = d => { const x = new Date(d + 'T12:00:00Z'); const k = (x.getUTCDay() + 6) % 7; x.setUTCDate(x.getUTCDate() - k); return x.toISOString().slice(0, 10); };
          const stats = (G, keyOf) => { const P = {}; for (const [d, set] of Object.entries(G.perDay)) { const k = keyOf(d), o = P[k] = P[k] || { k, ids: new Map() }; for (const id of set) o.ids.set(id, (o.ids.get(id) || 0) + 1); }
            return Object.values(P).sort((a, b) => b.k.localeCompare(a.k)).map(o => { let nw = 0, rp = 0, again = 0; const start = o.k; for (const [id, c] of o.ids) { const f = G.first[id]; if (keyOf(f) === o.k) nw++; else rp++; if (c >= 2) again++; } return { k: o.k, u: o.ids.size, nw, rp, again }; }); };
          const from = bday(Date.now() - days * 864e5), cut = L => L.filter(x => x.k >= from.slice(0, x.k.length) || x.k >= from);
          const out = g => ({ day: cut(stats(g, d => d)).slice(0, days), week: cut(stats(g, mon)).slice(0, 16), month: stats(g, d => d.slice(0, 7)).slice(0, 12), since: Object.keys(g.perDay).sort()[0] || null });
          return json(req, { today, calls: out(A), wa: out(B) });
        }
        // v706: account passwords behind the same 4-digit PIN as the phone logs (Majid 24 Dec: "master password is painful, use the same pin").
        // Kept here in private D1, never in the open Firestore. Every read or change needs the PIN; 10 wrong tries block that IP for an hour.
        if (p === '/owner/vaultids') { const V = await kvGet(db, 'vault', {}); return json(req, { ids: Object.keys(V) }); }
        if (p === '/owner/vault' && req.method === 'POST') {
          const now = Date.now(), ip = req.headers.get('CF-Connecting-IP') || 'x', ik = 'pinip:' + ip, ipr = await kvGet(db, ik, { n: 0, until: 0 });
          if (ipr.until > now) return json(req, { error: 'Too many wrong tries. Blocked for a while, try again later.' }, 429);
          if (!env.PHONELOG_PIN) return json(req, { error: 'The PIN is not set up on Cloudflare yet.' }, 503);
          const pin = s(b.pin, 8); if (!pin) return json(req, { error: 'Type the 4-digit PIN.' }, 400);
          if (!/^\d{4}$/.test(pin) || pin !== String(env.PHONELOG_PIN)) { const n = (ipr.n || 0) + 1, until = n >= 10 ? now + 36e5 : 0; await kvSet(db, ik, { n, until }); return json(req, { error: until ? 'Too many wrong tries. Blocked for one hour.' : 'Wrong PIN.' }, until ? 429 : 403); }
          if (ipr.n) await kvSet(db, ik, { n: 0, until: 0 });
          const V = await kvGet(db, 'vault', {}), id = s(b.id, 40).toLowerCase().replace(/[^a-z0-9-]/g, '');
          if (b.op === 'set') { if (!id) return json(req, { error: 'no account' }, 400); const pw = String(b.pw || '').slice(0, 200);
            if (pw) V[id] = { pw, at: now, by: s(own.name, 40) }; else delete V[id]; await kvSet(db, 'vault', V); }
          return json(req, { p: Object.fromEntries(Object.entries(V).map(([k, v]) => [k, v.pw])) });
        }
        if (p === '/owner/cashpages') {   // v751: which cashier pages may see GPay payments going out
          const P = await kvGet(db, 'cashpg', {}), id = s(b.id, 24);
          if (req.method === 'POST' && P[id]) { if (b.ok) { P[id].ok = 1; P[id].au = 0; } else delete P[id]; await kvSet(db, 'cashpg', P); }
          return json(req, { pages: Object.entries(P).map(([k, v]) => ({ id: k, name: v.name, ua: v.ua, at: v.at, seen: v.seen, ok: v.ok })) });
        }
        if (p === '/owner/tags') {   // v684: the owner's own list of payer / payee names - kept here, not in the open database
          const T = await kvGet(db, 'paytags', {});
          if (req.method === 'POST') { const nm = s(b.name, 40).toUpperCase().replace(/\s+/g, ' ').replace(/[.\s]+$/, '').trim(); if (!nm) return json(req, { error: 'name' }, 400);
            const rel = ['staff', 'family', 'vendor', 'customer', 'owner'].includes(b.rel) ? b.rel : '';
            if (!rel) delete T[nm]; else T[nm] = { rel, note: s(b.note, 80), by: s(own.name, 40), at: Date.now() };
            await kvSet(db, 'paytags', T); }
          return json(req, { tags: T });
        }
        if (p === '/owner/cards') {   // v854: the owner's own name, note and kind for a customer. {cards: {key: {name, note, type, phone, t, by, del}}}; the newer one wins, so two phones can write
          const C = await kvGet(db, 'custcards', {});
          if (req.method === 'POST') { let n = 0; for (const [k0, c] of Object.entries(b.cards || {})) { const k = s(k0, 60); if (!k || !c || typeof c !== 'object' || ++n > 500) continue; const t = Math.min(i(c.t), Date.now() + 6e4); if (!t || (C[k] && C[k].t >= t)) continue;
              C[k] = c.del ? { del: 1, t } : { name: s(c.name, 60), note: s(c.note, 400), type: NM.KINDS.includes(c.type) ? c.type : 'customer', phone: /^[6-9]\d{9}$/.test(String(c.phone || '')) ? String(c.phone) : '', party: c.party ? 1 : 0, t, by: c.by ? 1 : 0 }; }
            const K = Object.keys(C).filter(k => C[k].del).sort((a, z) => C[a].t - C[z].t); if (Object.keys(C).length > 3000) K.slice(0, 500).forEach(k => delete C[k]); await kvSet(db, 'custcards', C); }
          return json(req, { cards: C });
        }
        if (p === '/owner/unsaved') {   // v457 → v519: customer mobiles, with WHICH phone saw each one and which phones already have it saved
          const days = Math.max(1, Math.min(180, i(url.searchParams.get('days')) || 90)), from = Date.now() - days * 864e5, all = url.searchParams.get('all') === '1';
          const devs = {}; (await db.prepare('SELECT id,name,role FROM devices WHERE COALESCE(del,0)=0').all()).results.forEach(d => devs[d.id] = d);
          const calls = (await db.prepare("SELECT num,name,saved,at,type,dev FROM calls WHERE at>=? AND type IN ('in','out','missed','rejected','elsewhere')").bind(from).all()).results;   // v517: dialed (out) numbers are customers too
          const sms = (await db.prepare("SELECT num,name,saved,at,dev FROM sms WHERE at>=? AND box='in'").bind(from).all()).results;
          const book = (await db.prepare('SELECT dev,num,name FROM contacts').all()).results;   // address books uploaded by the phones (v509)
          const inBook = {}; for (const r of book) { const k = n10(r.num); if (k.length < 10) continue; (inBook[k] = inBook[k] || {})[r.dev] = r.name || '1'; }
          const map = {};
          const add = (r, src) => { const k = n10(r.num); if (!/^[6-9]\d{9}$/.test(k)) return;
            const e = map[k] || (map[k] = { num: k, name: '', calls: 0, sms: 0, miss: 0, last: 0, first: Infinity, on: {}, savedOn: {} });
            const o = e.on[r.dev] || (e.on[r.dev] = { c: 0, m: 0, s: 0, last: 0 });
            if (src === 'sms') { e.sms++; o.s++; } else { e.calls++; o.c++; if (r.type === 'missed' || r.type === 'rejected') { e.miss++; o.m++; } }
            o.last = Math.max(o.last, r.at); e.last = Math.max(e.last, r.at); e.first = Math.min(e.first, r.at);
            if (r.saved) { e.savedOn[r.dev] = 1; if (r.name && !e.name) e.name = r.name; } };
          calls.forEach(c => add(c, 'call')); sms.forEach(m => add(m, 'sms'));
          // v520: customers who PAID us, when the payment notification carries their number/UPI id (GPay/PhonePe "received from"). Bank SMS and BharatPe carry none, so this stays empty until the shop receives via GPay/PhonePe with notification access.
          const payNotes = (await db.prepare('SELECT dev,app,title,text,at FROM notes WHERE at>=?').bind(from).all()).results;
          for (const n of payNotes) { if (!PAY_APP.test((n.app || '') + ' ' + (n.title || ''))) continue; const pi = payInfo((n.title || '') + ' \u00b7 ' + (n.text || '')); if (!pi || pi.dir !== 'in') continue;
            const num = vpaMobile(pi.vpa, (n.title || '') + ' ' + (n.text || '')); if (!num) continue;
            const e = map[num] || (map[num] = { num, name: pi.from || '', calls: 0, sms: 0, miss: 0, gpay: 0, last: 0, first: Infinity, on: {}, savedOn: {} });
            e.gpay = (e.gpay || 0) + 1; if (pi.from && !e.name) e.name = pi.from; e.last = Math.max(e.last, n.at); e.first = Math.min(e.first, n.at); }
          const people = [];
          for (const e of Object.values(map)) {
            const b2 = inBook[e.num] || {}; for (const [d, nm] of Object.entries(b2)) { e.savedOn[d] = 1; if (!e.name && nm !== '1') e.name = nm; }
            const on = Object.entries(e.on).filter(([d]) => devs[d]).map(([d, o]) => ({ id: d, phone: devs[d].name, ...o })).sort((x, y) => y.last - x.last);
            const savedOn = Object.keys(e.savedOn).filter(d => devs[d]).map(d => ({ id: d, phone: devs[d].name }));
            const out = { num: e.num, name: e.name, calls: e.calls, sms: e.sms, miss: e.miss, gpay: e.gpay || 0, last: e.last, first: e.first, on, savedOn, dev: on[0] ? on[0].id : '' };
            if (all || !savedOn.length) people.push(out);
          }
          return json(req, { people: people.sort((a, b) => b.last - a.last), days, phones: Object.values(devs).map(d => ({ id: d.id, name: d.name, role: d.role })) });
        }
        if (p === '/owner/syncplan') {   // v519: contacts that one shop phone has and another lacks (from the uploaded address books)
          const only = (url.searchParams.get('ids') || '').split(',').map(x => s(x, 20)).filter(Boolean);
          const devs = (await db.prepare('SELECT id,name,role FROM devices WHERE COALESCE(del,0)=0').all()).results.filter(d => !only.length || only.includes(d.id));
          const book = (await db.prepare('SELECT dev,num,name FROM contacts').all()).results;
          const has = {}, names = {}, cnt = {};
          for (const r of book) { const k = n10(r.num); if (!/^[6-9]\d{9}$/.test(k)) continue; (has[r.dev] = has[r.dev] || new Set()).add(k); if (r.name && !names[k]) names[k] = r.name; }
          const up = devs.filter(d => has[d.id] && has[d.id].size);   // a phone that never uploaded its book cannot be compared
          const union = new Set(); up.forEach(d => has[d.id].forEach(k => union.add(k)));
          const phones = devs.map(d => { const H = has[d.id]; if (!H) return { id: d.id, name: d.name, role: d.role, n: 0, uploaded: false, missing: [] };
            const miss = []; union.forEach(k => { if (!H.has(k)) miss.push({ num: k, name: names[k] || '' }); });
            return { id: d.id, name: d.name, role: d.role, n: H.size, uploaded: true, missing: miss }; });
          return json(req, { phones, union: union.size });
        }
        if (p === '/owner/updateall') {   // v491: push the app update to every phone that is behind
          const devs = (await db.prepare('SELECT id,hb FROM devices WHERE COALESCE(del,0)=0').all()).results;
          let n = 0; const now = Date.now();
          for (const d of devs) { const hb = JSON.parse(d.hb || '{}'); if (hb.upd && hb.ver && hb.upd > hb.ver) {
            await db.prepare('INSERT INTO cmds(cid,dev,cmd,arg,at,state) VALUES(?,?,?,?,?,?)').bind('c' + rnd(6), d.id, 'update', '', now, 'queued').run();
            await kvSet(db, 'fast:' + d.id, now + 5 * 60e3); await wake(env, db, d.id); n++; } }
          return json(req, { queued: n });
        }
        if (p === '/owner/callers') {   // v489: how often each number called (any phone) — for a "repeat caller" flag
          const days = Math.max(1, Math.min(120, i(url.searchParams.get('days')) || 14)), from = Date.now() - days * 864e5;
          const C = (await db.prepare("SELECT num,saved,type,at FROM calls WHERE at>=? AND type IN ('in','out','missed','rejected','elsewhere')").bind(from).all()).results;   // v517: count dialed calls too
          const map = {};
          for (const c of C) { const k = n10(c.num); if (k.length < 6) continue; const e = map[k] || (map[k] = { c: 0, miss: 0, first: Infinity, last: 0, saved: 0 }); e.c++; if (c.type === 'missed' || c.type === 'rejected') e.miss++; e.first = Math.min(e.first, c.at); e.last = Math.max(e.last, c.at); if (c.saved) e.saved = 1; }
          const A0 = (await kvGet(db, 'nm:list', null)) || {}, D = A0.done || {}, out = {}; NM.notCust(A0).forEach(k => { delete map[k]; }); for (const [k, e] of Object.entries(map)) if (e.c >= 2) { out[k] = e; if (D[k]) e.nm = D[k].n; }   // only repeats; v804: with our own name
          return json(req, { callers: out, days });
        }
        if (p === '/owner/callback') {   // v506/v509: missed-call analysis across ALL phones — pass ?days= or ?from=&to= (ms)
          let from, to = Date.now();
          if (url.searchParams.get('from')) { from = i(url.searchParams.get('from')); if (url.searchParams.get('to')) to = i(url.searchParams.get('to')); }
          else { const days = Math.max(1, Math.min(120, i(url.searchParams.get('days')) || 14)); from = to - days * 864e5; }
          const C = (await db.prepare('SELECT num,name,saved,type,at,dur,dev FROM calls WHERE at>=? AND at<? ORDER BY at').bind(from, to + 864e5).all()).results;
          const devs = {}; (await db.prepare('SELECT id,name,role FROM devices WHERE COALESCE(del,0)=0').all()).results.forEach(d => devs[d.id] = d.name);
          const by = {};
          for (const c of C) { const k = n10(c.num); if (k.length < 6) continue; (by[k] = by[k] || []).push(c); }
          const eps = []; const perDev = {};
          for (const [k, L] of Object.entries(by)) {
            let open = null;
            for (const c of L) {
              const answered = c.type === 'out' || ((c.type === 'in' || c.type === 'elsewhere') && c.dur > 0);
              const miss = c.type === 'missed' || c.type === 'rejected';
              if (miss) { if (!open) open = { num: c.num, name: '', at: c.at, rings: 0, dev: c.dev }; open.rings++; if (c.saved && c.name && !open.name) open.name = c.name; if (c.saved) open.saved = 1; }
              else if (answered && open) { open.backAt = c.at; open.gap = c.at - open.at; open.by = c.type === 'out' ? 'called back' : 'they called again, answered'; eps.push(open); open = null; }
            }
            if (open) { open.gap = null; eps.push(open); }   // missed, never returned in the window
          }
          eps.forEach(e => { const n = devs[e.dev] || e.dev; (perDev[n] = perDev[n] || { phone: n, episodes: 0, notBack: 0 }); perDev[n].episodes++; if (e.gap == null) perDev[n].notBack++; });
          eps.sort((a, b) => (a.gap == null ? -1 : b.gap == null ? 1 : 0) || b.at - a.at);   // not-called-back first, then newest
          const back = eps.filter(e => e.gap != null), gaps = back.map(e => e.gap).sort((a, b) => a - b);
          const median = gaps.length ? gaps[Math.floor((gaps.length - 1) / 2)] : 0;
          const notBack = eps.filter(e => e.gap == null);
          return json(req, { from, to, episodes: eps.length, returned: back.length, notBack: notBack.length, savedShare: eps.length ? eps.filter(e => e.saved).length / eps.length : 0,
            medianMs: median, slow: back.filter(e => e.gap > 30 * 60e3).length, perPhone: Object.values(perDev).sort((a, b) => b.episodes - a.episodes),
            list: eps.slice(0, 400).map(e => ({ num: e.num, name: e.name || '', saved: e.saved ? 1 : 0, at: e.at, rings: e.rings, gap: e.gap, by: e.by || '', dev: devs[e.dev] || e.dev })) });
        }
        if (p === '/owner/savecontacts') {   // v506: owner asks a phone to save these numbers into its contacts (Google account) so WhatsApp-status offers reach them
          const id = s(b.id, 20), people = Array.isArray(b.people) ? b.people.slice(0, 500).map(x => ({ num: n10(x.num), name: s(x.name, 60) })).filter(x => /^[6-9]\d{9}$/.test(x.num)) : [];
          if (!id || !people.length) return json(req, { error: 'Pick a phone and at least one number.' }, 400);
          const have = await db.prepare('SELECT id FROM devices WHERE id=? AND COALESCE(del,0)=0').bind(id).first();
          if (!have) return json(req, { error: 'That phone is not connected.' }, 404);
          return json(req, { queued: people.length, total: await queueSave(env, db, id, people) });
        }
        if (p === '/owner/callnames') {   // v804: our own list of callers' names. {num, name} writes one ('' takes it away), {ph} = also save them on the cashier phones
          const kv = { get: k => kvGet(db, k, null), set: (k, v) => kvSet(db, k, v) }, A = await NM.list(kv), n = n10(b.num), nm = s(b.name, 60).trim(); let ch = 0;
          const phones = async L => { if (L.length) for (const d of (await db.prepare("SELECT id FROM devices WHERE COALESCE(del,0)=0 AND role='cashier'").all()).results) await queueSave(env, db, d.id, L); };
          if (b.num != null) { if (!/^[6-9]\d{9}$/.test(n)) return json(req, { error: 'That is not a mobile number.' }, 400); if (b.name != null) { if (nm) A.done[n] = { n: nm, t: Date.now(), by: 'you' }; else delete A.done[n]; ch = 1; } if (nm && A.ph) await phones([{ num: n, name: nm }]); }
          if (b.not != null && b.num != null) { if (NM.KINDS.includes(b.not)) A.not[n] = { r: b.not, t: Date.now() }; else delete A.not[n]; ch = 1; }
          if (b.ph != null) { const was = A.ph; A.ph = b.ph ? 1 : 0; ch = 1; if (A.ph && !was) await phones(Object.entries(A.done).map(([num, x]) => ({ num, name: x.n })).slice(0, 500)); }
          if (ch) await NM.keep(kv, A);
          const rid = (await db.prepare("SELECT substr(num,-10) num, MAX(cname) name FROM deliv WHERE num!='' AND cname!='' GROUP BY 1").all()).results;
          const ord = (await db.prepare("SELECT DISTINCT substr(num,-10) num FROM deliv WHERE num!=''").all()).results.map(x => n10(x.num));
          return json(req, { ph: A.ph, names: A.done, not: A.not, own: [...await ownNums(db)].filter(x => !A.not[x]), ord, rider: Object.fromEntries(rid.map(x => [n10(x.num), x.name])) });
        }
        if (p === '/owner/contacts') {   // v509: the address books of all phones, merged by number (which phones hold each)
          const dev = s(url.searchParams.get('dev'), 20);
          const rows = (await db.prepare('SELECT dev,num,name FROM contacts' + (dev ? ' WHERE dev=?' : '')).bind(...(dev ? [dev] : [])).all()).results;
          const devs = {}; (await db.prepare('SELECT id,name FROM devices WHERE COALESCE(del,0)=0').all()).results.forEach(d => devs[d.id] = d.name);
          const whenRows = (await db.prepare('SELECT dev,MAX(at) a,COUNT(*) n FROM contacts GROUP BY dev').all()).results;
          const per = whenRows.map(r => ({ dev: devs[r.dev] || r.dev, n: r.n, at: r.a })).sort((a, b) => b.n - a.n);
          const map = {};
          for (const r of rows) { const k = n10(r.num); if (k.length < 6) continue; const e = map[k] || (map[k] = { num: k, name: '', phones: [] }); if (r.name && !e.name) e.name = r.name; const nm = devs[r.dev] || r.dev; if (!e.phones.includes(nm)) e.phones.push(nm); }
          const people = Object.values(map).sort((a, b) => (a.name || '~').localeCompare(b.name || '~'));
          return json(req, { total: people.length, perPhone: per, people: people.slice(0, 5000) });
        }
        if (p === '/owner/pullcontacts') {   // v509: ask a phone (or all) to upload its address book
          const id = s(b.id, 20);
          const ids = id ? [id] : (await db.prepare('SELECT id FROM devices WHERE COALESCE(del,0)=0').all()).results.map(d => d.id);
          const now = Date.now(); let n = 0;
          for (const d of ids) { await db.prepare('INSERT INTO cmds(cid,dev,cmd,arg,at,state) VALUES(?,?,?,?,?,?)').bind('c' + rnd(6), d, 'contacts', '', now, 'queued').run(); await kvSet(db, 'fast:' + d, now + 5 * 60e3); n++; }
          return json(req, { queued: n });
        }
        if (p === '/owner/owners') { const r = await db.prepare('SELECT name,at FROM owners').all(); return json(req, { owners: r.results }); }
      }
      return json(req, { error: 'not found' }, 404);
    } catch (e) {
      return json(req, { error: String(e.message || e).slice(0, 300) }, 500);
    }
  },
};

/* put people on a phone's list and tell it to save them; the phone skips numbers it already has */
async function queueSave(env, db, id, people) {
  const prev = await kvGet(db, 'savelist:' + id, []), seen = new Set(prev.map(x => x.num));
  people.forEach(x => { if (!seen.has(x.num)) { prev.push(x); seen.add(x.num); } });
  await kvSet(db, 'savelist:' + id, prev);
  await db.prepare('INSERT INTO cmds(cid,dev,cmd,arg,at,state) VALUES(?,?,?,?,?,?)').bind('c' + rnd(6), id, 'savecontacts', '', Date.now(), 'queued').run();
  await db.prepare('INSERT INTO cmds(cid,dev,cmd,arg,at,state) VALUES(?,?,?,?,?,?)').bind('c' + rnd(6), id, 'contacts', '', Date.now() + 1, 'queued').run();   // v519: then re-upload the book so "saved on" shows the new ones
  await kvSet(db, 'fast:' + id, Date.now() + 5 * 60e3); await wake(env, db, id); return prev.length; }
async function names(env, db) { const kv = { get: k => kvGet(db, k, null), set: (k, v) => kvSet(db, k, v) };
  return NM.run(db, kv, async L => { for (const d of (await db.prepare("SELECT id FROM devices WHERE COALESCE(del,0)=0 AND role='cashier'").all()).results) await queueSave(env, db, d.id, L); }); }

async function up(env, db, dev, b, cfg) {
  const st = [];
  for (const c of (b.calls || []).slice(0, 500))
    st.push(db.prepare('INSERT OR REPLACE INTO calls(dev,cid,num,name,saved,type,at,dur,sim) VALUES(?,?,?,?,?,?,?,?,?)').bind(dev.id, s(c.id, 30), s(c.num, 20), s(c.name, 60), c.saved ? 1 : 0, s(c.type, 12), i(c.at), i(c.dur), s(c.sim, 30)));
  for (const m of (b.sms || []).slice(0, 500))
    st.push(db.prepare('INSERT OR REPLACE INTO sms(dev,sid,num,name,saved,box,at,body,sim) VALUES(?,?,?,?,?,?,?,?,?)').bind(dev.id, s(m.id, 30), s(m.num, 40), s(m.name, 60), m.saved ? 1 : 0, s(m.box, 6), i(m.at), s(m.body, 2000), s(m.sim, 30)));
  for (const n of (b.notes || []).slice(0, 500))
    st.push(db.prepare('INSERT OR IGNORE INTO notes(dev,nid,app,title,text,at) VALUES(?,?,?,?,?,?)').bind(dev.id, s(n.id, 40), s(n.app, 80), s(n.title, 120), s(n.text, 1500), i(n.at)));
  const prev = JSON.parse(dev.hb || '{}'), hb = { ...(b.hb || {}) };
  if (!hb.apps && prev.apps) hb.apps = prev.apps;        // the app list is sent every 6 h only
  if (!hb.fcm && prev.fcm) hb.fcm = prev.fcm;            // keep the FCM wake token even if a check-in leaves it out
  st.push(db.prepare('UPDATE devices SET seen=?, hb=? WHERE id=?').bind(Date.now(), JSON.stringify(hb).slice(0, 8000), dev.id));
  if (hb.fp && !dev.fp) st.push(db.prepare("UPDATE devices SET fp=? WHERE id=? AND (fp IS NULL OR fp='')").bind(s(hb.fp, 64), dev.id));   // backfill the fingerprint so an app that UPDATES (not reinstalls) also dedups next time
  // text results the phone sends back for commands (file results come in through /file)
  for (const r of (b.results || []).slice(0, 40))
    st.push(db.prepare('UPDATE cmds SET state=?, result=?, done=? WHERE cid=? AND dev=?').bind('done', s(r.result, 20000), Date.now(), s(r.cid, 40), dev.id));
  for (let k = 0; k < st.length; k += 90) await db.batch(st.slice(k, k + 90));
  if ((b.calls || []).length || (b.notes || []).some(n => /dialer|incallui|telecom|android\.phone/.test(n.app || ''))) try { await names(env, db); } catch (e) { console.log('names failed', String(e.message || e)); }
  // hand this phone its queued commands, and mark them sent
  const q = await db.prepare('SELECT cid,cmd,arg FROM cmds WHERE dev=? AND state=? ORDER BY at LIMIT 20').bind(dev.id, 'queued').all();
  if (q.results.length) await db.prepare(`UPDATE cmds SET state='sent' WHERE dev=? AND state='queued'`).bind(dev.id).run();
  const fast = (await kvGet(db, 'fast:' + dev.id, 0)) > Date.now();
  const live = await liveEnd(db, dev.id, cfg, Date.now());
  return { ok: true, n: st.length - 1, cfg, cmds: q.results, fast, role: dev.role, name: dev.name, live };
}

async function talk(env, req, url, dev, cfg) {
  const db = env.DB, day = istDay(Date.now());
  const used = await kvGet(db, 'min:' + day, 0);
  const sec = Math.max(1, Math.min(120, Number(url.searchParams.get('sec')) || 30));
  const id = s(url.searchParams.get('id'), 40) || rnd(6), at = i(url.searchParams.get('at')) || Date.now();
  if (used >= DAY_MIN) return { ok: false, skip: 'daily limit reached', cfg };
  const buf = await req.arrayBuffer();
  if (buf.byteLength < 2000 || buf.byteLength > 6e6) return { ok: false, skip: 'size', cfg };
  let b64 = ''; const u8 = new Uint8Array(buf);
  for (let k = 0; k < u8.length; k += 0x8000) b64 += String.fromCharCode.apply(null, u8.subarray(k, k + 0x8000));
  b64 = btoa(b64);
  let r;
  try { r = await env.AI.run(WHISPER, { audio: b64, task: 'transcribe', vad_filter: true, initial_prompt: PROMPT }); }
  catch (e) { return { ok: false, error: 'AI: ' + String(e.message || e).slice(0, 200), cfg }; }
  // v449: the shop speaks Malayalam, English, Hindi and Manipuri; Whisper sometimes guesses Korean / Japanese / Tamil for
  // Malayalam (16 Dec: "Ariyo, Ariyo" came back as ko). Any other language is read again as Malayalam.
  const l0 = r && r.transcription_info && r.transcription_info.language;
  if (r && r.text && l0 && !/^(en|ml|hi|bn|ur)$/.test(l0)) {
    try { const r2 = await env.AI.run(WHISPER, { audio: b64, task: 'transcribe', vad_filter: true, language: 'ml', initial_prompt: PROMPT }); if (r2 && r2.text) { r = r2; r.transcription_info = Object.assign({}, r2.transcription_info || {}, { language: 'ml' }); } } catch (e) { }
  }
  const text = s(r && r.text, 4000).trim(), lang = s(r && r.transcription_info && r.transcription_info.language, 8);
  // v444: each sentence with its second inside the piece, so the page can show the clock time it was said
  // v448: the phone now sends every live piece; one with no words (or only Whisper's usual silence guesses) is not stored
  if (!text || /^[\s.,!?…-]*$/.test(text) || /^(thank you\.?|thanks for watching!?|you|bye\.?|\.\.\.)$/i.test(text)) { await kvSet(db, 'min:' + day, Math.round((used + sec / 60) * 100) / 100); return { ok: true, chars: 0, empty: 1, cfg }; }
  const segs = JSON.stringify(((r && r.segments) || []).filter(x => x && String(x.text || '').trim()).slice(0, 80).map(x => [Math.round((x.start || 0) * 10) / 10, s(String(x.text).trim(), 400)]));
  // Malayalam / Hindi (and Manipuri, which Whisper does not know and writes as Bengali or Hindi letters) also get an English line
  let en = '';
  if (text && /^(ml|hi|bn|ta|te|kn|mr|ur|as|ne)$/.test(lang)) {
    try { const t = await env.AI.run(M2M, { text: text.slice(0, 1500), source_lang: lang, target_lang: 'en' }); en = s(t && t.translated_text, 2000).trim(); } catch (e) { }
  }
  // v442: audio is kept only inside the rush hours (cfg.win, default lunch + dinner) and at most AUD_DAY clips a day,
  // so the free KV limit (1,000 writes a day, shared with pulled files and screen pictures) is never reached. Text is always kept.
  const win = cfg.win || '12:30-14:30,19:30-21:30', aud = await kvGet(db, 'aud:' + day, 0);
  // v445: the owner's tick box decides — ticked = keep the sound of every piece recorded (rush hours or live), else text only
  const keep = cfg.keep && cfg.keep > Date.now() && aud < AUD_DAY ? 1 : 0; void win;
  const hear = !keep && aud < AUD_DAY && (await kvGet(db, 'hear:' + dev.id, 0)) > Date.now() ? 1 : 0;   // v446: live hearing — 10-minute copy
  if (hear) { await env.AUD.put(dev.id + '/' + id, buf, { expirationTtl: 600 }); await kvSet(db, 'aud:' + day, aud + 1); }
  if (keep) { await env.AUD.put(dev.id + '/' + id, buf, { expirationTtl: AUDIO_TTL }); await kvSet(db, 'aud:' + day, aud + 1); }
  await db.prepare('INSERT OR REPLACE INTO talk(dev,id,at,sec,lang,text,audio,app,segs,en) VALUES(?,?,?,?,?,?,?,?,?,?)').bind(dev.id, id, at, sec, lang, text, keep || hear, s(url.searchParams.get('app'), 80), segs, en).run();
  await kvSet(db, 'min:' + day, Math.round((used + sec / 60) * 100) / 100);
  return { ok: true, chars: text.length, lang, cfg };
}

/* ---------- missed calls nobody returned (read by hayat-traffic's 1-minute Telegram cron over a service binding;
   a named entrypoint cannot be reached from the internet) ----------
   A missed / cut call 10-60 min old, with no later connected call (out, or in with talk time) to the same last 10 digits
   on ANY shop phone, is reported once per number per business day. */
const n10 = x => String(x || '').replace(/\D/g, '').slice(-10);
/* Majid, 25 Dec: "Rider app is prototype, show it directly, we will deal with security later, we will introduce rider login later".
   true = every phone that opens the rider page sees the likely customers' numbers. Set to false when the rider login comes: then only
   phones the owner approved (kv rok:<id>, "Show callers' numbers" in the owner app) get them. */
const RIDER_OPEN = true;
/* v736: false = Phones opens with office name + code + PIN (Majid, 25 Dec: "let the code stay now"). true = the PIN alone. Ask Majid before changing it. */
const PIN_ONLY = false;
const riderSees = async (db, id) => RIDER_OPEN || !!(await kvGet(db, 'rok:' + id, 0));
/* the shop's own SIM numbers: never a customer */
async function ownNums(db) { const own = new Set(); for (const d of (await db.prepare('SELECT hb,cfg FROM devices').all()).results) { try { const h = JSON.parse(d.hb || '{}'), c = JSON.parse(d.cfg || '{}'); [h.num, ...Object.values(c.simnum || {})].forEach(x => { const n = n10(x); if (n.length === 10) own.add(n); }); } catch (e) {} } NM.notCust(await kvGet(db, 'nm:list', null)).forEach(n => own.add(n)); return own; }   // v804: and the numbers the owner marked: vendor, staff, family, other
/* v740: m = "k38:<order time ms>,…" (orders of one day) -> {k38:[{n, at, src call|missed|wacall|wa, dur, name, del, p hi|mid|lo}]}, the likely
   customer first (match.js). Send ALL of the day's orders without a number: they are matched together, one call per order. */
async function numSuggest(db, mm, own, since, blind) {   // blind = the day itself: the numbers saved on that day are not looked at, so the guess can be checked against them
  const good = /^[6-9]\d{9}$/, M = String(mm || '').split(',').slice(0, 40).map(x => x.split(':')).filter(x => /^k\d{1,6}$/.test(x[0]) && +x[1] > since && +x[1] <= Date.now() + 6e5).map(x => [x[0], +x[1]]);
  if (!M.length) return {};
  const t0 = Math.min(...M.map(x => x[1])), t1 = Math.max(...M.map(x => x[1])); if (t1 - t0 > 30 * 3600e3) return {};   // one business day at a time
  const lo = t0 - 60 * 6e4, hi = t1 + 4 * 6e4, E = [];
  for (const c of (await db.prepare("SELECT num,name,saved,at,dur,type FROM calls WHERE at>=? AND at<=? AND (type='missed' OR (type IN ('in','out') AND dur>=8))").bind(lo, hi).all()).results) { const n = n10(c.num); if (good.test(n)) E.push({ n, at: c.at, src: c.type === 'missed' ? 'missed' : 'call', dur: c.type === 'missed' ? 0 : c.dur, name: c.saved ? c.name || '' : '' }); }
  const wa = (await db.prepare("SELECT title,text,at FROM notes WHERE at>=? AND at<=? AND app LIKE 'com.whatsapp%'").bind(lo, hi).all()).results.filter(w => !/^Hello ,\s+BEWARE/i.test(w.text || ''));
  if (wa.length) {   // WhatsApp shows the number when it is not saved, else the saved name: the phones' contact lists give its number
    const tt = w => String(w.title || '').replace(/\s*\(\d+ messages?\)\s*$/i, '').trim(), names = [...new Set(wa.map(tt).filter(t => /[A-Za-z\u0D00-\u0D7F]/.test(t)))].slice(0, 60), by = {};
    if (names.length) for (const c of (await db.prepare(`SELECT name,MIN(num) num FROM contacts WHERE name IN (${names.map(() => '?').join(',')}) GROUP BY name HAVING COUNT(DISTINCT substr(num,-10))=1`).bind(...names).all()).results) by[c.name] = n10(c.num);   // a name two people share says nothing
    for (const w of wa) { const t = tt(w), n = by[t] || (/[A-Za-z\u0D00-\u0D7F]/.test(t) ? '' : n10(t)); if (good.test(n)) E.push({ n, at: w.at, src: /call/i.test(w.text || '') ? 'wacall' : 'wa', dur: 0, name: by[t] ? t : '' }); }
  }
  const used = {}; for (const r of (await db.prepare("SELECT k,num FROM deliv WHERE num<>'' AND made>=? AND made<=?").bind(t0 - 20 * 3600e3, t1 + 20 * 3600e3).all()).results) if (!blind) used[r.num] = r.k;
  const nums = [...new Set(E.map(e => e.n))], rep = {}, td = istDay(Date.now());   // a number saved on another day's order = a known customer
  for (let q = 0; q < nums.length; q += 80) { const P = nums.slice(q, q + 80); for (const r of (await db.prepare(`SELECT num,COUNT(*) c FROM deliv WHERE (${blind ? '' : "st='done' OR "}day<?) AND num IN (${P.map(() => '?').join(',')}) GROUP BY num`).bind(blind || td, ...P).all()).results) rep[r.num] = r.c; }
  return matchCalls(M, E, used, rep, own);
}
/* v457: read a payment / bank SMS. Returns the amount, whether money came IN or went OUT, the UPI reference,
   the payer's UPI id, and who it was from — so "money received" texts can be lined up with bill payments.
   Indian bank / GPay / PhonePe / Paytm wording; returns null for anything that is not clearly about money. */
// a notification from a payment app (so a casual chat that happens to mention money is left out)
const PAY_APP = /phonepe|paisa|wallet|gpay|google\s*pay|paytm|bhim|\bupi\b|\bbank\b|hdfc|sbi|icici|axis|kotak|yesbank|federal|canara|union\s*bank|\bcred\b|razorpay|bharatpe/i;
function payInfo(body) {
  const t = String(body || '');
  if (!/(credit|debit|received|payment|\bupi\b|a\/c|\bacct?\b|\bpaid\b|\btxn\b|transaction|\bimps\b|\bneft\b)/i.test(t)) return null;
  const am = t.match(/(?:rs\.?|inr|₹)\s?([\d,]+(?:\.\d{1,2})?)/i); if (!am) return null;
  const amt = Number(am[1].replace(/,/g, '')); if (!(amt > 0) || amt > 1e7) return null;
  const inWord = /(credited|received|\bcredit\b|deposited|has received|money received|paid you|sent you)/i.test(t);   // v598: GPay app "HASEENA N paid you ₹410.00"
  const outWord = /(debited|\bdebit\b|spent|withdrawn|sent to|paid to|purchase)/i.test(t);
  const dir = inWord && !/\bdebited\b/i.test(t) ? 'in' : outWord ? 'out' : inWord ? 'in' : '?';
  const upi = (t.match(/\bupi[\/:\s-]*(?:ref(?:\s*no)?[:.\s]*)?([0-9]{6,})/i) || t.match(/\bref(?:erence)?\s*(?:no|id)?[:.\s]*([a-z0-9]{6,})/i) || [])[1] || '';
  const vpa = (t.match(/([a-z0-9][a-z0-9.\-_]{1,}@[a-z]{2,})/i) || [])[1] || '';
  const fromNm = (t.match(/\bfrom\s+([A-Z][A-Za-z][A-Za-z .]{1,28})/) || t.match(/^\s*([A-Z][A-Za-z][A-Za-z .]{1,40}?)\s+(?:paid|sent)\s+you\b/) || [])[1] || '';
  return { amt, dir, upi, vpa, from: fromNm.trim() };
}
// v520: a customer's mobile from a GPay/UPI id or payment text. Many people keep their number AS the id (9847xxxxxx@ybl) — strip it; else ''.
function vpaMobile(vpa, text) {
  const v = String(vpa || ''), local = v.split('@')[0].replace(/\D/g, '');
  if (/^(?:91)?[6-9]\d{9}$/.test(local)) return local.slice(-10);
  const m = String(text || '').match(/(?:\+?91[\s-]?)?([6-9]\d{9})\b/); return m ? m[1] : '';
}
/* v511: one bank SMS -> {acct (last 4), amt, dir, bal (balance after, null when the text has none), to / from, via, ref}. Federal Bank wording:
   "Rs.194 credited to your A/c XX4160 on 18DEC2026 00:35:42. BAL-Rs.41866.33", "Debited Rs 1285.00 from a/c X4160 ... via UPI to KP CHICKEN S. Ref 6717....Bal Rs 35997.33",
   "Rs 1163.34 credited ... via NEFT from Bharat Pe ... Bal:Rs 54194.33". "Avg Bal Rs ..." (minimum-balance notices) is not the balance. */
const BANK_ACCT = '4160';   // Federal Bank, the shop account (Majid, 18 Dec)
function bankInfo(body) {
  const t = String(body || ''), pi = payInfo(t); if (!pi || pi.dir === '?') return null;
  const acct = (t.match(/a\/c\s*(?:no\.?\s*)?[x*]*(\d{4})\b/i) || [])[1] || ''; if (!acct) return null;
  const bm = t.match(/(?<!avg\s)\bbal(?:ance)?\s*[-:]?\s*(?:rs\.?|inr)\s*([\d,]+(?:\.\d{1,2})?)/i);
  const to = ((t.match(/\bto\s+(.+?)\.\s*ref/i) || [])[1] || '').trim(), from = ((t.match(/\bfrom\s+(?!your\b)(.+?)\s+on\s+\d/i) || [])[1] || '').trim();
  const via = /\bupi\b/i.test(t) ? 'UPI' : /\bneft\b/i.test(t) ? 'NEFT' : /\bimps\b/i.test(t) ? 'IMPS' : /\brtgs\b/i.test(t) ? 'RTGS' : /charge|maintenance/i.test(t) ? 'charge' : /cash deposit|\bcdm\b/i.test(t) ? 'CDM' : /\batm\b|withdraw/i.test(t) ? 'ATM' : '';
  const MO = { JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5, JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11 };
  const dm = t.match(/\bon\s+(\d{1,2})([A-Za-z]{3})(\d{2,4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);   // the bank's own time (IST) - SMS can arrive out of order
  let bt = 0; if (dm && MO[dm[2].toUpperCase()] != null && dm[4] != null) { const y = +dm[3] < 100 ? 2000 + +dm[3] : +dm[3]; bt = Date.UTC(y, MO[dm[2].toUpperCase()], +dm[1], +dm[4], +dm[5], +(dm[6] || 0)) - 5.5 * 3600e3; }
  return { acct, bt, amt: pi.amt, dir: pi.dir, bal: bm ? Number(bm[1].replace(/,/g, '')) : null, to: to.slice(0, 40), from: from.slice(0, 40), via, ref: pi.upi || '' };
}
/* every credit / debit text of the account, oldest first; the same SMS arrives under several phone ids after a reinstall: one row per text */
async function bankRows(db, acct, from, to) {
  const L = (await db.prepare('SELECT at,body FROM sms WHERE at>=? AND at<? AND body LIKE ? ORDER BY at DESC LIMIT 20000').bind(from, to, '%' + acct + '%').all()).results.reverse(), seen = new Set(), rows = [];
  for (const m of L) { const k = String(m.body || '').replace(/\s+/g, ' ').trim(); if (seen.has(k)) continue; seen.add(k); const b = bankInfo(k); if (b && b.bt > m.at + 2 * 864e5) b.bt = m.at - b.bt < -300 * 864e5 ? b.bt - 365 * 864e5 : 0; /* the bank writes next year's number in the last days of December ("27Dec27" on 27 Dec 2026) */ if (b && b.acct === acct) rows.push({ at: m.at, ...b }); }
  return rows;
}
/* v511: put bank messages in the order that makes the balances add up (texts arrive out of order, debits carry only the minute),
   then mark a row whose balance does not follow from the one before (gap = money in a message we never got). */
/* v598: the same payment notification posted again later (same app, title and text within 12 h) is one payment, not two */
function repeatNote(L) { const last = {}, rep = new Set(); [...L].sort((a, b) => a.at - b.at).forEach(n => { const k = (n.app || '') + '|' + (n.title || '') + '|' + (n.text || ''); if (last[k] != null && n.at - last[k] < 12 * 3600e3) rep.add(n); else last[k] = n.at; }); return rep; }
function bankChain(rows) {
  const L = rows.slice().sort((a, b) => a.at - b.at), out = []; let prev = null;
  const fits = r => prev == null || r.bal == null || Math.abs(prev + (r.dir === 'in' ? r.amt : -r.amt) - r.bal) <= 1;
  while (L.length) {
    let k = 0; for (let j = 0; j < Math.min(L.length, 8); j++) if (L[j].bal != null && fits(L[j]) && Math.abs(L[j].at - L[0].at) < 30 * 60e3) { k = j; break; }
    const r = L.splice(k, 1)[0], d = r.dir === 'in' ? r.amt : -r.amt;
    if (prev != null && r.bal != null && !fits(r)) r.gap = Math.round((r.bal - (prev + d)) * 100) / 100;
    prev = r.bal != null ? r.bal : prev != null ? prev + d : null; r.after = prev; out.push(r);
  }
  return out;
}
/* v497: deduped payments IN and OUT (bank SMS + GPay/PhonePe/Paytm notifications), for the instant Telegram alert feed.
   Same dedup as /owner/pay: a bank SMS and the app notification for the same amount within 3 min are ONE payment. */
export async function payFeed(db, from, to) {
  await ready(db);
  const [sms, notes] = await Promise.all([
    db.prepare('SELECT num,name,at,body FROM sms WHERE at>=? AND at<? ORDER BY at DESC LIMIT 1500').bind(from, to).all(),
    db.prepare('SELECT app,title,text,at FROM notes WHERE at>=? AND at<? ORDER BY at DESC LIMIT 1500').bind(from, to).all(),
  ]);
  const raw = [];
  for (const m of sms.results) { const bi = bankInfo(m.body), pi = bi || payInfo(m.body); if (pi && (pi.dir === 'in' || pi.dir === 'out')) raw.push({ ...pi, to: (bi && bi.to) || '', via: (bi && bi.via) || '', at: m.at, num: m.num, name: m.name, src: 'sms' }); }
  const reN = repeatNote(notes.results);
  for (const n of notes.results) { if (reN.has(n)) continue; if (!PAY_APP.test((n.app || '') + ' ' + (n.title || ''))) continue; const pi = payInfo((n.title || '') + ' \u00b7 ' + (n.text || '')); if (pi && (pi.dir === 'in' || pi.dir === 'out')) raw.push({ ...pi, at: n.at, src: 'app', app: n.app }); }
  raw.sort((a, b) => b.at - a.at);
  const pays = [];
  for (const r of raw) { const d = pays.find(p => p.dir === r.dir && Math.abs(p.amt - r.amt) < 0.5 && Math.abs(p.at - r.at) < 3 * 60e3); if (d) { if (!d.upi && r.upi) d.upi = r.upi; if (!d.vpa && r.vpa) d.vpa = r.vpa; if (!d.from && r.from) d.from = r.from; if (!d.to && r.to) d.to = r.to; if (!d.via && r.via) d.via = r.via; if (d.bal == null && r.bal != null) d.bal = r.bal; if (!d.acct && r.acct) d.acct = r.acct; if (d.src !== r.src) d.src = 'both'; } else pays.push({ amt: r.amt, dir: r.dir, at: r.at, from: r.from || '', to: r.to || '', via: r.via || '', vpa: r.vpa || '', upi: r.upi || '', bal: r.bal != null ? r.bal : null, acct: r.acct || '', src: r.src, app: r.app || '' }); }
  // party = a ready-to-show "who": payee for money out, sender for money in; UPI id when no name
  for (const p of pays) { p.party = (p.dir === 'out' ? (p.to || p.vpa) : (p.from || p.vpa || (p.name && !/^\d+$/.test(p.name) ? p.name : ''))) || ''; p.key = p.dir + '|' + Math.round(p.amt) + '|' + Math.round(p.at / 180000); }
  return { pays };
}
const tmIst = ms => { const d = new Date(ms + 5.5 * 3600e3); let h = d.getUTCHours(); const m = String(d.getUTCMinutes()).padStart(2, '0'); const ap = h >= 12 ? 'pm' : 'am'; h = h % 12 || 12; return h + ':' + m + ' ' + ap; };
export async function missedPending(db, now) {
  now = now || Date.now();
  await ready(db);
  const day = istDay(now - 5 * 3600e3);
  const C = (await db.prepare('SELECT * FROM calls WHERE at>=? ORDER BY at').bind(now - 3 * 3600e3).all()).results;
  const devs = {}; (await db.prepare('SELECT id,name FROM devices').all()).results.forEach(d => devs[d.id] = d.name);
  const sent = await kvGet(db, 'tga:' + day, {});
  const by = {};
  for (const c of C) { const k = n10(c.num); if (k.length < 6) continue; (by[k] = by[k] || []).push(c); }
  const out = [];
  for (const [k, L] of Object.entries(by)) {
    if (sent[k]) continue;
    let lastOk = 0; L.forEach(c => { if (c.type === 'out' || ((c.type === 'in' || c.type === 'elsewhere') && c.dur > 0)) lastOk = Math.max(lastOk, c.at); });
    const miss = L.filter(c => (c.type === 'missed' || c.type === 'rejected') && c.at > lastOk);
    if (!miss.length) continue;
    const first = miss[0], last = miss[miss.length - 1];
    if (now - first.at < 10 * 60e3 || now - first.at > 60 * 60e3) continue;
    const who = L.find(c => c.saved && c.name) || L.find(c => c.name);
    const phones = [...new Set(miss.map(c => devs[c.dev] || c.dev))].join(', ');
    out.push({ key: k, text: `\u{1F4DE} Missed call not returned \u00b7 ${Math.round((now - first.at) / 60e3)} min\n${last.num}${who ? ' \u00b7 ' + who.name : ' \u00b7 not saved'}\nrang ${miss.length}\u00d7 unanswered (first ${tmIst(first.at)}${miss.length > 1 ? ', last ' + tmIst(last.at) : ''}) on ${phones}\nCall them back: tel:${last.num.replace(/\s/g, '')}` });
  }
  return { day, items: out.slice(0, 8) };
}
export async function missedDone(db, day, keys) {
  const sent = await kvGet(db, 'tga:' + day, {});
  (keys || []).forEach(k => sent[k] = Date.now());
  await kvSet(db, 'tga:' + day, sent);
  return { ok: true };
}
// v527: immediate heads-up — every NEW missed/rejected call since the cursor (only the last 2 h, so a fresh install's
// history backfill never floods). Cursor by `at`; the Telegram worker baselines on its first run.
export async function missSince(db, cur) {
  await ready(db);
  const from = Number(cur) || 0, atMin = Date.now() - 2 * 3600e3;
  const devs = {}; (await db.prepare('SELECT id,name FROM devices WHERE COALESCE(del,0)=0').all()).results.forEach(d => devs[d.id] = d.name);
  const C = (await db.prepare("SELECT dev,cid,num,name,saved,type,at FROM calls WHERE at>? AND at>? AND (type='missed' OR type='rejected') ORDER BY at ASC LIMIT 25").bind(from, atMin).all()).results;
  let maxAt = from; const items = [];
  for (const c of C) {
    if (c.at > maxAt) maxAt = c.at;
    const num = String(c.num || '').trim(); if (n10(num).length < 6) continue;
    const who = c.name ? c.name : 'not saved';
    items.push({ at: c.at, text: `\u{1F4DE} Missed call \u00b7 ${tmIst(c.at)}\n${num} \u00b7 ${who}\non ${devs[c.dev] || c.dev}\nCall back: tel:${num.replace(/\s/g, '')}` });
  }
  return { items, maxAt };
}
export class Calls extends WorkerEntrypoint {
  async pending() { return missedPending(this.env.DB); }
  async done(day, keys) { return missedDone(this.env.DB, day, keys); }
  async since(cur) { return missSince(this.env.DB, cur); }
}
/* v497: the Telegram worker pulls new payments from here over a second service binding (entrypoint "Pays").
   v520: it also pulls new bill photos (picsSince / picBytes) to post them to Telegram, tagged with the phone. */
export class Pays extends WorkerEntrypoint {
  async recent() { const now = Date.now(); return payFeed(this.env.DB, now - 12 * 60e3, now + 2 * 60e3); }
  // bill photos uploaded since `since` (got-time), captured within ~36 h so an old backfill never floods Telegram; each tagged with its phone
  async picsSince(since) {
    const db = this.env.DB, atMin = Date.now() - 36 * 3600e3, from = Number(since) || 0;
    const devs = {}; for (const d of (await db.prepare('SELECT id,name,role FROM devices').all()).results) devs[d.id] = (d.name || d.id) + (d.role && d.role !== 'other' ? ' \u00b7 ' + d.role : '');
    let maxGot = from;
    const pics = (await db.prepare('SELECT dev,id,at,name,src,got FROM photos WHERE got>? AND at>? ORDER BY got ASC LIMIT 15').bind(from, atMin).all()).results
      .map(p => { if (p.got > maxGot) maxGot = p.got; return { dev: p.dev, id: p.id, at: p.at, name: p.name, src: p.src, phone: devs[p.dev] || p.dev }; });
    return { pics, maxGot };
  }
  async picBytes(dev, id) { return (await this.env.AUD.get('ph/' + dev + '/' + id, 'arrayBuffer')) || null; }
}
