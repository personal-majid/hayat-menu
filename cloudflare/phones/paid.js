/* v888 PAID STRAIGHT TO THE SHOP (Majid, 1 Jan: "I want the code to handle"): every minute, what the BharatPe app on the cashier phone has received is matched with the QR codes the riders have shown, and amount and time are
   written on the order (cash_exp/{day}.door). The rider page, the cashier page and the owner app read it from there. No name is written. The rule (which money belongs to which QR) is the one in pay-match.js.
   Firestore is read only while money of the last two hours has no order yet: at once, then every five minutes. */
const H = 36e5, val = v => v == null ? null : 'mapValue' in v ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, val(x)])) : 'integerValue' in v ? +v.integerValue : 'doubleValue' in v ? v.doubleValue : 'stringValue' in v ? v.stringValue : null, I = n => ({ integerValue: String(Math.round(+n || 0)) });
export const bizDay = t => new Date(t + 5.5 * H - 5 * H).toISOString().slice(0, 10);
export async function autoPaid({ notes, kv, base, key, PM, now = Date.now(), f = fetch }) {
  const day = bizDay(now), t0 = Date.parse(day + 'T05:00:00+05:30'), N = (await notes(Math.max(t0, now - 2.2 * H))).filter(PM.bpNote); if (!N.length) return 0;
  const id = n => n.at + '|' + n.text.length, was = await kv.get('bpaid') || {}, S = was.day === day ? was : { day, ok: {}, try: 0, n: 0 }, left = N.filter(n => !S.ok[id(n)]); if (!left.length || (left.length === S.n && now - S.try < 5 * 6e4 - 5e3)) return 0;
  const k0 = encodeURIComponent(await key()), r = await f(base + 'cash_exp/' + day + '?mask.fieldPaths=qr&mask.fieldPaths=door&key=' + k0); S.try = now; S.n = left.length; if (!r.ok && r.status !== 404) return 0;
  const F = r.ok ? (await r.json()).fields || {} : {}, Q = val(F.qr) || {}, D = val(F.door) || {}, G = PM.got({ ...Q, ...D }, N); let c = 0;
  for (const k of Object.keys(G)) { const e = D[k] || {}, n = N.find(x => x.at === G[k].t); if (!/^k\d{1,6}$/.test(k)) continue;
    if (!e.got && !e.no) { const x = { ...Q[k], ...e }, w = await f(base + 'cash_exp/' + day + '?updateMask.fieldPaths=day&updateMask.fieldPaths=door.' + k + '&key=' + k0, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ fields: { day: { stringValue: day }, door: { mapValue: { fields: { [k]: { mapValue: { fields: { a: I(x.a), bill: I(x.bill || x.a), tok: I(x.tok), at: I(x.at), got: I(G[k].t), by: { stringValue: String(x.by || '').slice(0, 30) } } } } } } } } }) }); if (!w.ok) continue; c++; }
    S.ok[id(n)] = 1; }
  N.forEach(n => { if (Object.values(D).some(e => e && e.got === n.at)) S.ok[id(n)] = 1; }); S.n = N.filter(n => !S.ok[id(n)]).length; await kv.set('bpaid', S); return c; }
