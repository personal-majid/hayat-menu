/* v804 NAMES OF CALLERS BY THEMSELVES (Majid, 26 Dec: "all I need is to automatically save names against our incoming calls").
   India's networks send the registered name with a call (CNAP). A Samsung phone writes it in its missed-call notification, not in the call log. This file joins the two by phone and
   time and keeps the name in our own list (kv nm:list {ph, done:{num:{n,t,by}}}); every page of the owner shows it. by = net (came with the call) or you (typed or chosen by the owner).
   Nothing is asked from the staff and nothing changes on their phones, unless the owner turns ph on (Majid: "nothing on phone, those staff get upset"). No outside service is asked.
     pair()  pure: notifications + calls -> the calls that get a name. Two different callers in the same minute and a half = no name, never a guess.
     fresh() pure: which numbers may be saved: a mobile number nobody has in the contacts, one name only, not spam, not saved by itself before. */
const n10 = x => String(x || '').replace(/\D/g, '').slice(-10), DIAL = /dialer|incallui|telecom|^com\.android\.phone$/;
const NOT = /\b(call|calls|calling|dialing|dialling|ringing|connecting|hold|sim|jio|airtel|vodafone|bsnl|vi india|unknown|private|hidden|number|tap|answer|decline|reject|speaker|mute|voicemail|duration|recording|mobile|india|spam|scam|fraud)\b/i;
export function nameIn(t) { t = String(t || '').replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim(); if (t.length < 3 || t.length > 60 || NOT.test(t)) return ''; const L = (t.match(/\p{L}/gu) || []).length, D = (t.match(/\d/g) || []).length; return L >= 3 && D < 5 ? t : ''; }
/* TEST P K -> Test P K; a name already written in small letters stays as it is */
export function nice(t) { return /[a-z]/.test(t) || !/[A-Z]/.test(t) ? t : t.toLowerCase().replace(/(^|[\s.'-])(\p{L})/gu, (m, a, b) => a + b.toUpperCase()); }
export function pair(notes, calls) { const out = [];
  for (const n of notes) { if (!DIAL.test(n.app || '')) continue; const nm = nameIn(n.text) || nameIn(n.title); if (!nm) continue;
    const L = calls.filter(c => c.dev === n.dev && (c.type === 'missed' || c.type === 'rejected') && n.at - c.at >= -5e3 && n.at - c.at <= 9e4); if (!L.length || new Set(L.map(c => n10(c.num))).size > 1) continue;
    L.forEach(c => { if (!c.saved && !nameIn(c.name)) out.push({ dev: c.dev, cid: c.cid, num: n10(c.num), name: nm }); }); }
  return out; }
export function fresh(named, book, done) { const by = {}; for (const x of named) { const n = n10(x.num), t = nameIn(x.name); if (/^[6-9]\d{9}$/.test(n) && t) (by[n] = by[n] || new Set()).add(t.toLowerCase().replace(/\s+/g, ' ')), by[n].t = t; }
  return Object.keys(by).filter(n => by[n].size === 1 && !book.has(n) && !done[n]).map(n => ({ num: n, name: nice(by[n].t) })); }
/* not = numbers that are not customers (Majid, 26 Dec: "some are vendors or self calls or for other reasons, we should have provision to mark them"): {num: {r: vendor|staff|family|other|customer, t}}.
   customer = looked at and is one, so nobody asks again. Everything else is never offered as who ordered and never counted as a customer. */
export const KINDS = ['vendor', 'staff', 'family', 'other', 'customer'];
export async function list(kv) { const A = (await kv.get('nm:list')) || {}; return { ph: 0, done: {}, not: {}, ...A }; }
export function notCust(A) { return Object.keys((A && A.not) || {}).filter(n => A.not[n].r !== 'customer'); }
export async function keep(kv, A) { const K = Object.keys(A.done); if (K.length > 4000) K.sort((a, b) => A.done[a].t - A.done[b].t).slice(0, K.length - 4000).forEach(k => delete A.done[k]); await kv.set('nm:list', A); }
/* after a phone checked in with calls or call notifications: look at the last 40 minutes (the very first time: at 60 days) */
export async function run(db, kv, save, now = Date.now()) {
  const first = !(await kv.get('nm:back')), from = now - (first ? 60 * 864e5 : 40 * 6e4);
  const notes = (await db.prepare("SELECT dev,app,title,text,at FROM notes WHERE at>=? AND (app LIKE '%dialer%' OR app LIKE '%incallui%' OR app LIKE '%telecom%' OR app='com.android.phone')").bind(from).all()).results;
  const calls = (await db.prepare("SELECT dev,cid,num,name,saved,type,at FROM calls WHERE at>=? AND saved=0 AND type IN ('missed','rejected','in')").bind(from - 9e4).all()).results;
  const sv = notes.length ? (await db.prepare("SELECT dev,cid,num,name,saved,type,at FROM calls WHERE at>=? AND saved=1 AND type IN ('missed','rejected')").bind(from - 9e4).all()).results : [];
  const P = pair(notes, calls.concat(sv)); for (let k = 0; k < P.length; k += 80) await db.batch(P.slice(k, k + 80).map(x => db.prepare('UPDATE calls SET name=? WHERE dev=? AND cid=? AND saved=0').bind(x.name, x.dev, x.cid)));
  if (first) await kv.set('nm:back', now);
  const A = await list(kv), cand = calls.filter(c => nameIn(c.name)).concat(P); if (!cand.length) return { named: P.length, kept: 0 };
  const nums = [...new Set(cand.map(c => n10(c.num)))], book = new Set(); for (let k = 0; k < nums.length; k += 80) (await db.prepare(`SELECT num FROM contacts WHERE substr(num,-10) IN (${nums.slice(k, k + 80).map(() => '?').join(',')})`).bind(...nums.slice(k, k + 80)).all()).results.forEach(r => book.add(n10(r.num)));
  const F = fresh(cand, book, A.done).slice(0, 200); if (!F.length) return { named: P.length, kept: 0 };
  F.forEach(x => { A.done[x.num] = { n: x.name, t: now, by: 'net' }; }); await keep(kv, A); if (A.ph) await save(F);
  return { named: P.length, kept: F.length }; }
