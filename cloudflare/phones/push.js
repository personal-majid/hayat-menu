/* v764 rider notifications (Majid, 25 Dec: "can this delivery app saved get notifications when a new bill for delivery is printed").
   Plain Web Push (works for a page saved on the home screen, iPhone and Android), no outside service and no key to type: this server makes its
   own key pair once and keeps it in its private table. Every minute (cron) it reads the day log and tells the rider phones about
     1 a new delivery order,  2 a delivery ordered ahead whose bill has just been printed (it is going out now),
   and at 4 PM and 10:45 PM what he still has to finish: orders not marked delivered, delivered ones without a number or a place.
   Each order is told once per event. A phone that says "gone" is forgotten. */
const enc = new TextEncoder();
const b64 = u => { let s = ''; u = new Uint8Array(u); for (const x of u) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); };
const un64 = s => Uint8Array.from(atob(String(s).replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const cat = (...a) => { const n = a.reduce((x, y) => x + y.length, 0), o = new Uint8Array(n); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
const P256 = { name: 'ECDH', namedCurve: 'P-256' }, ES = { name: 'ECDSA', namedCurve: 'P-256' };
/* the address must be one of the browsers' own push services: this server never calls any other address a phone sends */
export const pushHost = u => { try { const x = new URL(u); return x.protocol === 'https:' && !x.port && /^(fcm\.googleapis\.com|([a-z0-9-]+\.)?push\.apple\.com|updates\.push\.services\.mozilla\.com|[a-z0-9-]+\.notify\.windows\.com)$/.test(x.hostname); } catch (e) { return false; } };
export async function vapid(kv) { let v = await kv.get('vapid'); if (v && v.pub) return v; const k = await crypto.subtle.generateKey(ES, true, ['sign', 'verify']);
  v = { pub: b64(await crypto.subtle.exportKey('raw', k.publicKey)), jwk: await crypto.subtle.exportKey('jwk', k.privateKey) }; await kv.set('vapid', v); return v; }
async function hkdf(salt, ikm, info, len) { const k = await crypto.subtle.importKey('raw', ikm, 'HKDF', false, ['deriveBits']); return new Uint8Array(await crypto.subtle.deriveBits({ name: 'HKDF', hash: 'SHA-256', salt, info }, k, len * 8)); }
/* RFC 8291 / 8188: one record, aes128gcm */
export async function seal(sub, text) { const ua = un64(sub.keys.p256dh), auth = un64(sub.keys.auth), me = await crypto.subtle.generateKey(P256, true, ['deriveBits']), pub = new Uint8Array(await crypto.subtle.exportKey('raw', me.publicKey));
  const uaKey = await crypto.subtle.importKey('raw', ua, P256, false, []), sh = new Uint8Array(await crypto.subtle.deriveBits({ name: 'ECDH', public: uaKey }, me.privateKey, 256)), salt = crypto.getRandomValues(new Uint8Array(16));
  const ikm = await hkdf(auth, sh, cat(enc.encode('WebPush: info\0'), ua, pub), 32), cek = await hkdf(salt, ikm, enc.encode('Content-Encoding: aes128gcm\0'), 16), nonce = await hkdf(salt, ikm, enc.encode('Content-Encoding: nonce\0'), 12);
  const key = await crypto.subtle.importKey('raw', cek, 'AES-GCM', false, ['encrypt']), ct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: nonce }, key, cat(enc.encode(text), new Uint8Array([2]))));
  return cat(salt, new Uint8Array([0, 0, 16, 0, pub.length]), pub, ct); }
export async function sendPush(kv, sub, msg, f) { const v = await vapid(kv), u = new URL(sub.endpoint), h = b64(enc.encode(JSON.stringify({ typ: 'JWT', alg: 'ES256' }))), c = b64(enc.encode(JSON.stringify({ aud: u.origin, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'https://personal-majid.github.io/hayat-menu/' })));
  const k = await crypto.subtle.importKey('jwk', v.jwk, ES, false, ['sign']), sg = b64(await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k, enc.encode(h + '.' + c)));
  const r = await (f || fetch)(sub.endpoint, { method: 'POST', headers: { authorization: `vapid t=${h}.${c}.${sg}, k=${v.pub}`, 'content-encoding': 'aes128gcm', 'content-type': 'application/octet-stream', ttl: '1800', urgency: 'high', topic: String(msg.tag || 'order').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32) }, body: await seal(sub, JSON.stringify(msg)) }); return r.status; }

/* which bill is a delivery: the same reading as watch-now.js / rider-till.js */
const DM = /^(d\.?m+\w*|hd|h\.d|deliv\w*|home ?del\w*|zomato|swiggy)\b/i, CO = /(^|[^a-z])(c|co+p*|cpo|c0|c\/o|c\.o|cnr?t\w*|counter|take ?away|parcel|pack\w*|online|tbl|table)(?![a-z])/i, TM = /(?:^|\D)(\d{1,2})(?:\s*[.:;]\s*(\d{2})(?!\d)|\s*\.?\s*(?:am|pm)\b)/i, PH = /(?:^|\D)[6-9]\d{9}(?!\d)/;
export const isDel = r => { const n = String(r.remarks || '').trim(); return r.kind === 'delivery' || (r.kind !== 'dine' && (DM.test(n) || (!!n && !CO.test(n) && (TM.test(n) || PH.test(n.replace(/[\s-](?=\d)/g, '')))))); };
const tms = s => s ? Date.parse(String(s).replace(' ', 'T') + '+05:30') : 0, hm = t => { const d = new Date(t + 5.5 * 36e5), h = d.getUTCHours(); return (h % 12 || 12) + ':' + String(d.getUTCMinutes()).padStart(2, '0') + (h < 12 ? ' am' : ' pm'); };
export function events(recs, told, now) { const out = []; for (const [k, r] of Object.entries(recs)) { if (!isDel(r) || /void|cancel|gone/i.test(r.status || '')) continue; const t = told[k] || 0, c = tms(r.createdAt), d = tms(r.dueAt), late = d && d - c > 20 * 6e4;
    if (late && d > now - 15 * 6e4 && t < 2) out.push({ k, e: 2 }); else if (!t && c > now - 15 * 6e4) out.push({ k, e: 1 }); } return out; }
export function words(r, e) { const tk = r.token ? 'Token ' + r.token : 'KOT ' + r.kot, it = (r.items || []).filter(i => i && i.n), v = r.total != null ? +r.total : it.reduce((n, i) => n + (+i.a || 0), 0), n = String(r.remarks || ''), w = TM.exec(n), ti = s => String(s).trim().toLowerCase().replace(/\b[a-z]/g, c => c.toUpperCase());
  return { title: (e === 2 ? '🛵 Ready to go · ' : '🛵 New delivery · ') + tk, body: it.slice(0, 4).map(i => ti(i.n) + (i.q > 1 ? ' ×' + i.q : '')).join(', ') + (it.length > 4 ? ' +' + (it.length - 4) + ' more' : '') + ' · ₹' + Math.round(v).toLocaleString('en-IN') + (r.status === 'settled' ? ' · paid' : ' · collect') + (e === 1 && w && !CO.test(n) ? ' · wanted ' + w[0].replace(/^\D+/, '').trim() : ''), tag: 'o' + (r.token || r.kot), url: 'rider.html' }; }

const val = v => !v ? null : 'stringValue' in v ? v.stringValue : 'integerValue' in v ? +v.integerValue : 'doubleValue' in v ? v.doubleValue : 'booleanValue' in v ? v.booleanValue : 'arrayValue' in v ? (v.arrayValue.values || []).map(val) : 'mapValue' in v ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, val(x)])) : null;
async function read(base, day, paths) { const root = base.replace(/^https?:\/\/[^/]+\/v1\//, '').replace(/\/$/, ''), r = await fetch(base.replace(/\/$/, '') + ':batchGet', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ documents: [root + '/vm_daylog/' + day], mask: { fieldPaths: paths } }) }); if (!r.ok) throw new Error('day log ' + r.status); const x = (await r.json()).find(z => z.found); return x ? val({ mapValue: x.found }) : null; }
/* the minute job. kv {get,set}, subs [{id, sub}] */
/* what is still missing: recs = the day's bills, rows = what the riders marked [{k,num,st,lat}] */
export function missing(recs, rows, now) { const M = {}; rows.forEach(r => { M[r.k] = r; }); const D = rows.filter(r => r.st === 'done');
  const open = Object.entries(recs).filter(([k, r]) => isDel(r) && !/void|cancel|gone|settled/i.test(r.status || '') && !(M[k] && M[k].st === 'done') && Math.max(tms(r.createdAt), tms(r.dueAt)) < now - 45 * 6e4).length, num = D.filter(r => !r.num).length, place = D.filter(r => r.lat == null).length;
  const L = [open ? open + ' not marked delivered' : '', num ? num + ' without a number' : '', place ? place + ' without a place' : ''].filter(Boolean); return { open, num, place, msg: L.length ? { title: '📋 Please finish today\u2019s deliveries', body: L.join(' · '), tag: 'todo', url: 'rider.html' } : null }; }
const all = async (base, day, n) => { const P = []; for (let i = 1; i <= Math.max(120, (+n || 0) + 60); i++) for (const x of ['kind', 'remarks', 'status', 'createdAt', 'dueAt', 'token', 'kot']) P.push('records.k' + i + '.' + x); return ((await read(base, day, P)) || {}).records || {}; };
export async function tick(base, kv, subs, drop, now = Date.now(), f, rowsOf) { if (!subs.length) return { skip: 'no phones' }; const ist = new Date(now + 5.5 * 36e5), h = ist.getUTCHours(), mn = h * 60 + ist.getUTCMinutes(); if (h >= 3 && h < 10) return { skip: 'closed' };
  const at = mn >= 960 && mn < 975 ? 'a' : mn >= 1365 && mn < 1380 ? 'b' : ''; let rem = null;
  if (at && rowsOf) { const d0 = new Date(now + .5 * 36e5).toISOString().slice(0, 10), R0 = await kv.get('rtrem') || {}; if (R0.day !== d0 || !R0[at]) { await kv.set('rtrem', Object.assign(R0.day === d0 ? R0 : { day: d0 }, { [at]: 1 })); rem = missing(await all(base, d0, 0), await rowsOf(d0), now); if (rem.msg) for (const s of subs) { let c = 0; try { c = await sendPush(kv, s.sub, rem.msg, f); } catch (x) {} if (c === 404 || c === 410) await drop(s.id); } } }
  const day = new Date(now + .5 * 36e5).toISOString().slice(0, 10), a = await read(base, day, ['updatedAt', 'count']); if (!a) return { skip: 'no day', rem }; const st = await kv.get('rtold') || {}, T = st.day === day ? st : { day, k: {}, u: '' }; if (T.u === a.updatedAt) return { skip: 'same', rem };
  const R = await all(base, day, a.count), E = events(R, T.k, now); let sent = 0;
  if (E.length) { const D = (await read(base, day, E.flatMap(e => ['items', 'total', 'status', 'token', 'kot', 'remarks'].map(x => 'records.' + e.k + '.' + x)))).records;
    for (const e of E) { T.k[e.k] = e.e; const m = words(D[e.k] || R[e.k], e.e); for (const s of subs) { let c = 0; try { c = await sendPush(kv, s.sub, m, f); } catch (x) {} if (c === 404 || c === 410) await drop(s.id); else if (c >= 200 && c < 300) sent++; } } }
  T.u = a.updatedAt; await kv.set('rtold', T); return { events: E, sent, rem }; }
