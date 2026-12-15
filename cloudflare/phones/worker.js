// hayat-phones — private store for the shop phones (calls, SMS, notifications,
// table-side talk). Nothing here is readable without a token:
//   owner token  -> made once by "Make this browser the owner" (only while no owner exists),
//                   more owners by an invite code from an existing owner
//   device token -> each phone pairs with a 6-digit code made in the owner app
// Free plan: D1 (DB), KV (AUD, audio clips with a 7-day expiry), Workers AI (AI, Whisper).

const ORIGINS = ['https://personal-majid.github.io', 'http://localhost:8125', 'http://localhost:8791', 'http://127.0.0.1:8791'];
const WHISPER = '@cf/openai/whisper-large-v3-turbo';
const PROMPT = 'Hayat Fish and Mandi restaurant, Kerala. Waiter and customer talk in Malayalam, English, Hindi or Manipuri. Mandi, alfaham, broast, porotta, kuzhimandi, king fish, juice, lime, bill, parcel.';
const DAY_MIN = 240;            // most minutes of talk turned to text a day (Workers AI free limit)
const AUDIO_TTL = 7 * 86400;    // a kept clip disappears after 7 days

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
  `CREATE TABLE IF NOT EXISTS talk(dev TEXT, id TEXT, at INTEGER, sec REAL, lang TEXT, text TEXT, audio INTEGER, app TEXT, PRIMARY KEY(dev,id))`,
  `CREATE INDEX IF NOT EXISTS talk_at ON talk(at)`,
  `CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY, v TEXT)`,
];
let READY = false;
async function ready(db) { if (READY) return; await db.batch(SCHEMA.map(s => db.prepare(s))); READY = true; }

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

async function kvGet(db, k, d) { const r = await db.prepare('SELECT v FROM kv WHERE k=?').bind(k).first(); return r ? JSON.parse(r.v) : d; }
async function kvSet(db, k, v) { await db.prepare('INSERT OR REPLACE INTO kv(k,v) VALUES(?,?)').bind(k, JSON.stringify(v)).run(); }

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors(req) });
    const url = new URL(req.url), p = url.pathname, db = env.DB;
    try {
      await ready(db);
      if (p === '/' ) return json(req, { ok: true, app: 'hayat-phones' });

      // ---------- pairing (no token yet) ----------
      if (p === '/owner/claim' && req.method === 'POST') {
        const n = await db.prepare('SELECT COUNT(*) c FROM owners').first();
        if (n.c > 0) return json(req, { error: 'An owner already exists. Ask them for an invite code.' }, 403);
        const b = await req.json().catch(() => ({})); const tok = 'o_' + rnd(24);
        await db.prepare('INSERT INTO owners(tok,name,at) VALUES(?,?,?)').bind(tok, s(b.name, 40) || 'Owner', Date.now()).run();
        return json(req, { tok });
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
      if (p === '/up' || p === '/talk' || p === '/cfg') {
        const dev = await db.prepare('SELECT * FROM devices WHERE tok=?').bind(bearer(req)).first();
        if (!dev) return json(req, { error: 'This phone is not paired (or was removed). Pair it again.' }, 401);
        const cfg = JSON.parse(dev.cfg || '{}');
        if (p === '/cfg') return json(req, { cfg, name: dev.name, role: dev.role });
        if (p === '/up') return json(req, await up(db, dev, await req.json(), cfg));
        return json(req, await talk(env, req, url, dev, cfg));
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
          const r = await db.prepare('SELECT id,name,role,at,seen,hb,cfg FROM devices ORDER BY role,name').all();
          return json(req, { devices: r.results.map(d => ({ ...d, hb: JSON.parse(d.hb || '{}'), cfg: JSON.parse(d.cfg || '{}') })), mins: await kvGet(db, 'min:' + istDay(Date.now()), 0), cap: DAY_MIN });
        }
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
          if (b.keep != null) cfg.keep = i(b.keep);           // keep audio until this time (ms), 0 = text only
          if (b.name != null) await db.prepare('UPDATE devices SET name=? WHERE id=?').bind(s(b.name, 40), b.id).run();
          await db.prepare('UPDATE devices SET cfg=? WHERE id=?').bind(JSON.stringify(cfg), b.id).run();
          return json(req, { cfg });
        }
        if (p === '/owner/remove') { await db.prepare('DELETE FROM devices WHERE id=?').bind(s(b.id, 20)).run(); return json(req, { ok: true }); }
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
        if (p === '/owner/owners') { const r = await db.prepare('SELECT name,at FROM owners').all(); return json(req, { owners: r.results }); }
      }
      return json(req, { error: 'not found' }, 404);
    } catch (e) {
      return json(req, { error: String(e.message || e).slice(0, 300) }, 500);
    }
  },
};

async function up(db, dev, b, cfg) {
  const st = [];
  for (const c of (b.calls || []).slice(0, 500))
    st.push(db.prepare('INSERT OR REPLACE INTO calls(dev,cid,num,name,saved,type,at,dur,sim) VALUES(?,?,?,?,?,?,?,?,?)').bind(dev.id, s(c.id, 30), s(c.num, 20), s(c.name, 60), c.saved ? 1 : 0, s(c.type, 12), i(c.at), i(c.dur), s(c.sim, 30)));
  for (const m of (b.sms || []).slice(0, 500))
    st.push(db.prepare('INSERT OR REPLACE INTO sms(dev,sid,num,name,saved,box,at,body) VALUES(?,?,?,?,?,?,?,?)').bind(dev.id, s(m.id, 30), s(m.num, 40), s(m.name, 60), m.saved ? 1 : 0, s(m.box, 6), i(m.at), s(m.body, 2000)));
  for (const n of (b.notes || []).slice(0, 500))
    st.push(db.prepare('INSERT OR IGNORE INTO notes(dev,nid,app,title,text,at) VALUES(?,?,?,?,?,?)').bind(dev.id, s(n.id, 40), s(n.app, 80), s(n.title, 120), s(n.text, 1500), i(n.at)));
  const prev = JSON.parse(dev.hb || '{}'), hb = { ...(b.hb || {}) };
  if (!hb.apps && prev.apps) hb.apps = prev.apps;        // the app list is sent every 6 h only
  st.push(db.prepare('UPDATE devices SET seen=?, hb=? WHERE id=?').bind(Date.now(), JSON.stringify(hb).slice(0, 8000), dev.id));
  for (let k = 0; k < st.length; k += 90) await db.batch(st.slice(k, k + 90));
  return { ok: true, n: st.length - 1, cfg };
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
  const text = s(r && r.text, 4000).trim(), lang = s(r && r.transcription_info && r.transcription_info.language, 8);
  const keep = cfg.keep && cfg.keep > Date.now() ? 1 : 0;
  if (keep) await env.AUD.put(dev.id + '/' + id, buf, { expirationTtl: AUDIO_TTL });
  await db.prepare('INSERT OR REPLACE INTO talk(dev,id,at,sec,lang,text,audio,app) VALUES(?,?,?,?,?,?,?,?)').bind(dev.id, id, at, sec, lang, text, keep, s(url.searchParams.get('app'), 80)).run();
  await kvSet(db, 'min:' + day, Math.round((used + sec / 60) * 100) / 100);
  return { ok: true, chars: text.length, lang, cfg };
}
