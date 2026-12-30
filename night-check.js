/* Every night's count against the night before + sales − spends, with the reasons that are not lost money taken out first.
   Pure sums, no reading and no writing, so the page and the tests use the same rules.
   (v870: sales here also holds what was sold through an external app, n.app; s0 = VMENU's own)
   nights: [{d, total, cash, bank, sales, lists:[{at, v}], open}] oldest first, one row per calendar day. lists = each spends list saved in VMENU that day.
   book = what the cashier's paper book has as spent that day (it wins over VMENU's lists).
   real(d) = the bank's own balance when the till was closed, from its SMS (null = not known). Answer: one row per night
   {d, off, raw, kind, from, to, v, est, bankOff}; off null = cannot be said.
     same   within ₹200                       moved  a spends list was saved under the next day, put back here
     twice  the same list is saved twice      nolist sales but no spends written (est = about how much is missing)
     back   off one night, back the next      left   what is still open                                                  */
(function (root) {
  const OK = 200, sum = L => L.reduce((n, x) => n + x.v, 0);
  function run(nights, real) {
    const N = nights.map(n => Object.assign({}, n, { L: (n.lists || []).filter(x => x.v > 0).map(x => Object.assign({}, x)) })), R = [];
    N.forEach((n, i) => { const p = N[i - 1]; n.base = p && !n.open && n.total != null && p.total != null && n.sales != null ? n.total - p.total - n.sales : null; n.raw = n.base == null ? null : Math.round(n.base + sum(n.L)); });
    /* a night without a list takes the one of the next day that closes it; a run of nights that are all one day late is walked through in order */
    N.forEach((n, i) => { const q = N[i + 1]; if (!q || n.base == null || n.L.length || !(n.sales > 0) || !q.L.length) return; const b = q.L.slice().sort((a, c) => Math.abs(n.base + a.v) - Math.abs(n.base + c.v))[0]; if (Math.abs(n.base + b.v) > Math.max(3000, b.v * .2)) return;
      q.L.splice(q.L.indexOf(b), 1); n.L.push(b); n.got = b.v; q.gave = b.v; });
    N.forEach((n, i) => { if (n.base == null) { R.push({ d: n.d, off: null, raw: null, kind: 'none', L: n.L }); return; }
      const r = { d: n.d, raw: n.raw, off: Math.round(n.base + (n.book != null ? n.book : sum(n.L))), kind: '', L: n.L }; if (n.book != null && Math.abs(n.book - sum(n.L)) > 1) r.bookAdj = Math.round(n.book - sum(n.L)); if (n.got) Object.assign(r, { from: N[i + 1].d, v: n.got }); if (n.gave) Object.assign(r, { to: N[i - 1].d, gave: n.gave });
      if (!n.L.length && n.sales > 0 && !(n.book > 0)) { r.kind = 'nolist'; r.est = Math.max(0, -r.off); r.off = null; }
      else { const near = [N[i - 1], n, N[i + 1]].filter(Boolean), dup = r.off > 1000 && n.L.find(x => Math.abs(r.off - x.v) <= 1000 && near.some(m => m.L.some(y => y !== x && Math.abs(y.v - x.v) <= 1))); if (dup) { r.kind = 'twice'; r.v = dup.v; r.off -= Math.round(dup.v); } }
      const b = real ? real(n.d) : null; if (b != null && n.bank != null && Math.abs(n.bank - b) > 50) r.bankOff = Math.round(n.bank - b);
      R.push(r); });
    R.forEach((r, i) => { const q = R[i + 1]; if (r.off == null || r.kind === 'back' || Math.abs(r.off) < 1000 || !q || q.off == null || q.off * r.off >= 0) return; if (Math.abs(r.off + q.off) <= Math.max(300, Math.abs(r.off) * .1)) { r.kind = q.kind = 'back'; r.pair = q.d; q.pair = r.d; } });
    R.forEach(r => { if (r.kind) return; r.kind = Math.abs(r.off) <= OK ? (r.v || r.gave ? 'moved' : 'same') : 'left'; });
    return R; }
  /* totals of the nights that can be said */
  function total(R) { const K = R.filter(r => r.off != null), s = f => K.filter(f).reduce((n, r) => n + r.off, 0); return { n: K.length, ok: K.filter(r => Math.abs(r.off) <= 1000).length, same: K.filter(r => Math.abs(r.off) <= OK).length, net: s(() => 1), short: s(r => r.kind !== 'back' && r.off < 0), over: s(r => r.kind !== 'back' && r.off > 0), nolist: R.filter(r => r.kind === 'nolist') }; }
  /* GPay payments out against the spends lines of that night: the same rupees; within ₹10; one payment for two lines; two payments to one payee for one line.
     outs [{amt, to}], lines [{n, a}]. Answer: Map(payment → {n, a, near?}); lines get .u when used */
  function pays(outs, lines) { const M = new Map(), free = () => lines.filter(l => !l.u && l.a > 0), left = () => outs.filter(o => !M.has(o)), use = (o, L, x) => { L.forEach(l => { l.u = 1; }); M.set(o, Object.assign({ n: L.map(l => l.n).join(' + '), a: L.reduce((n, l) => n + l.a, 0) }, x)); };
    [1, 10].forEach(tol => left().forEach(o => { const l = free().filter(l => Math.abs(l.a - o.amt) <= tol && (tol === 1 || o.amt >= 200)).sort((a, b) => Math.abs(a.a - o.amt) - Math.abs(b.a - o.amt))[0]; if (l) use(o, [l], tol > 1 ? { near: 1 } : {}); }));
    left().forEach(o => { if (o.amt < 500) return; const F = free(); for (let i = 0; i < F.length; i++) for (let j = i + 1; j < F.length; j++) if (Math.abs(F[i].a + F[j].a - o.amt) <= 1) { use(o, [F[i], F[j]]); return; } });
    const L = left(); for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) { if (M.has(L[i]) || M.has(L[j]) || !L[i].to || L[i].to !== L[j].to) continue; const l = free().find(l => Math.abs(l.a - L[i].amt - L[j].amt) <= 1); if (l) { use(L[i], [l], { part: 2 }); use(L[j], [l], { part: 2 }); } }
    return M; }
  /* VMENU spends against GPay, night by night. N [{d, L:[{n,a}], O:[{amt,to,t,rel}]}] oldest first. Every GPay payment gets one answer, best first:
       thru  the same rupees came INTO the bank in the 24 hours before: money passed through (in [{amt, at, via}]; exact, 5,000 or more)
       ok    the same rupees on the same night          late  the same rupees written on a night close by
       diff  a supplier we know, another amount written  sal   may be inside that night's Salary line   none  no spend written
     Which supplier a payee is, is learned from the payments that fit exactly (seen twice or more, and more often than any other name). */
  const nk = s => String(s || '').toUpperCase().replace(/\s+/g, ' ').trim();
  function audit(N, IN) { const big = (IN || []).filter(x => x.amt >= 5000).map(x => Object.assign({}, x)), came = (o, v) => { const m = big.find(x => !x.u && Math.abs(x.amt - v) <= 1 && o.at - x.at >= 0 && o.at - x.at <= 864e5); if (m) m.u = 1; return m; }; const D = N.map(n => ({ d: n.d, L: n.L.map(l => Object.assign({ d: n.d }, l)), O: n.O, R: [] })), at = {}, know = {}; D.forEach((x, i) => { at[x.d] = i; });
    D.forEach(x => { const M = pays(x.O, x.L); x.O.forEach(o => { const m = M.get(o); if (m) { x.R.push({ o, k: 'ok', n: m.n, a: m.part ? o.amt : m.a }); if (!m.part && !/ \+ /.test(m.n)) { const k = know[nk(o.to)] = know[nk(o.to)] || {}; k[m.n] = (k[m.n] || 0) + 1; } } }); x.left = x.O.filter(o => !M.has(o)); });
    const sup = {}; Object.entries(know).forEach(([p, K]) => { const L = Object.entries(K).sort((a, b) => b[1] - a[1]); if (p.length > 2 && L[0][1] >= 2 && (!L[1] || L[0][1] > L[1][1])) sup[p] = L[0][0]; });
    const near = (i, f) => { for (const j of [0, 1, -1, 2, -2, 3, -3, 4, 5]) { const y = D[i + j]; if (!y) continue; const l = y.L.find(l => !l.u && l.a > 0 && f(l, j)); if (l) return l; } return null; };
    D.forEach((x, i) => { x.left = x.left.filter(o => { if (o.amt < 100) return true; const s = sup[nk(o.to)], l = near(i, l => Math.abs(l.a - o.amt) <= 1 && (!s || l.n === s)); if (!l) return true; l.u = 1; x.R.push({ o, k: 'late', n: l.n, a: l.a, d: l.d }); return false; }); });
    /* one line paid to two people */
    D.forEach(x => { for (const l of x.L) { if (l.u || l.a < 500) continue; let f = null; for (let i = 0; i < x.left.length && !f; i++) for (let j = i + 1; j < x.left.length && !f; j++) if (Math.abs(x.left[i].amt + x.left[j].amt - l.a) <= 1 && (sup[nk(x.left[i].to)] === l.n || sup[nk(x.left[j].to)] === l.n)) f = [x.left[i], x.left[j]]; if (f) { l.u = 1; f.forEach(o => x.R.push({ o, k: 'ok', n: l.n, a: o.amt })); x.left = x.left.filter(o => !f.includes(o)); } } });
    /* one payment for tonight's line and one of the nights before */
    D.forEach((x, i) => { x.left = x.left.filter(o => { const s = sup[nk(o.to)]; if (!s || o.rel) return true; for (const l of x.L) { if (l.u || l.n !== s) continue; for (let j = 1; j <= 3; j++) { const m = D[i - j] && D[i - j].L.find(m => !m.u && m.n === s && Math.abs(m.a + l.a - o.amt) <= 1); if (m) { l.u = m.u = 1; x.R.push({ o, k: 'late', n: s, a: o.amt, d: m.d, both: 1 }); return false; } } } return true; }); });
    D.forEach((x, i) => { x.left = x.left.filter(o => { const s = sup[nk(o.to)]; if (!s || o.rel === 'family' || o.rel === 'staff') return true; const l = x.L.filter(l => !l.u && l.n === s).sort((a, b) => Math.abs(a.a - o.amt) - Math.abs(b.a - o.amt))[0]; if (!l) return true; l.u = 1; const m = o.amt > l.a && came(o, o.amt - l.a); x.R.push(m ? { o, k: 'thru', n: s, a: l.a, v: o.amt - l.a, m } : { o, k: 'diff', n: s, a: l.a }); return false; }); });
    D.forEach(x => { x.left = x.left.filter(o => { const m = came(o, o.amt); if (!m) return true; x.R.push({ o, k: 'thru', n: '', a: 0, v: o.amt, m }); return false; }); });
    D.forEach(x => { let room = x.L.filter(l => /SALARY|WAGE/i.test(l.n)).reduce((n, l) => n + l.a, 0); x.left.sort((a, b) => a.amt - b.amt).forEach(o => { const s = sup[nk(o.to)]; if (!s && !o.back /* put back in cash: in no spends, and not inside the salary */ && o.rel !== 'family' && o.amt >= 300 && o.amt <= 6000 && o.amt <= room) { room -= o.amt; x.R.push({ o, k: 'sal', n: 'Salary' }); } else x.R.push({ o, k: 'none', n: o.rel ? '' : s || '' }); }); delete x.left;
      const v = k => x.R.filter(r => r.k === k).reduce((n, r) => n + r.o.amt, 0); Object.assign(x, { spent: x.L.reduce((n, l) => n + l.a, 0), gp: x.O.reduce((n, o) => n + o.amt, 0), ok: v('ok') + v('late') + x.R.filter(r => r.k === 'thru').reduce((n, r) => n + r.a, 0), thru: x.R.filter(r => r.k === 'thru').reduce((n, r) => n + r.v, 0), diff: v('diff'), dv: x.R.filter(r => r.k === 'diff').reduce((n, r) => n + r.a - r.o.amt, 0), sal: v('sal'), none: v('none') }); });
    return { D, sup }; }
  /* THE CASH ON ITS OWN (Majid, 27 Dec: "gpay and cash balance consistency is very critical"). Between two closings: cash before + sales that did not reach the bank
     - spends not paid by GPay = cash there should be. A total can fit while this does not: then money that left the bank stands in the cash figure.
     n, p = the night and the one before {cash, bank, sales, spent, at}; W = bank rows between the two closings; A = audit answers (R) of the payments in W. */
  function cash(n, p, W, A) { const T = A.filter(r => r.k === 'thru'), tv = T.reduce((x, r) => x + r.v, 0), th = T.filter(r => W.some(w => w.at === r.m.at && w.amt === r.m.amt)).reduce((x, r) => x + (r.m.via === 'CDM' ? 0 : r.v), 0), td = T.filter(r => r.m.via === 'CDM').reduce((x, r) => x + r.v, 0), s = f => W.filter(f).reduce((x, r) => x + (+r.amt || 0), 0), dep = s(r => r.via === 'CDM'), inn = s(r => r.dir === 'in') - dep, out = s(r => r.dir === 'out'), un = A.reduce((x, r) => x + (r.k === 'none' ? r.o.amt : r.k === 'diff' ? Math.max(0, r.o.amt - r.a) : 0), 0);
    const bk = Math.round(n.bank - p.bank - inn - dep + out); if (W.some(r => r.gap)) return null; const should = Math.round(p.cash + n.sales - (inn - th) - (n.spent - (out - un - tv)) - (dep - td)); return { should, off: Math.round(n.cash - should), un: Math.round(un), thru: Math.round(tv), gin: inn - th, dep: dep - td, out: out - un - tv, bk: Math.abs(bk) > 200 ? bk : 0 }; }   /* bk: the bank figure typed is not the bank's own */
  /* THE NIGHTS IN TWO PLACES, cash and bank: ONE function for the owner app and the cashier page (Majid, 27 Dec: "ensure both have the same code, function, algorithm").
     R, by = run() and its nights {d: {n, p}}; rows = bank messages {dir, amt, at, bt, via, to, gap}; o.day(t) the business day, o.close(d) when the till was closed, o.rel(to) staff / family / owner,
     o.calc = MoneyPots.calc, o.part = payments to private names are not in rows (cashier page): what the bank lost beyond the known payments went to them. Answer: {A audit, C {d: cash() + pots}} */
  function book(R, by, rows, o) { const O = {}; rows.forEach(x => { if (x.dir !== 'out' || x.via === 'charge' || !(+x.amt > 0)) return; const t = x.bt || x.at, d = o.day(t); (O[d] = O[d] || []).push({ amt: +x.amt, to: x.to || '', t, at: x.at, ref: x.ref || '', rel: o.rel ? o.rel(x.to) : '', back: x.back ? 1 : 0, who: o.who ? o.who(x.to) : null }); });
    const A = audit(R.map(r => ({ d: r.d, L: (r.L || []).flatMap(q => q.I || []), O: O[r.d] || [] })), rows.filter(x => x.dir === 'in' && x.via !== 'NEFT').map(x => ({ amt: +x.amt, at: x.at, via: x.via, from: x.from || x.payer || '' }))), all = A.D.flatMap(x => x.R), C = {};
    R.forEach(r => { const q = by[r.d], a = q.p && o.close(q.p.d), b = o.close(r.d); if (r.off == null || !a || !b || q.n.cash == null || q.p.cash == null) return; const sp = (q.n.book != null ? q.n.book : (r.L || []).reduce((n, l) => n + l.v, 0) - (r.kind === 'twice' ? r.v : 0)), tt = x => x.bt && Math.abs(x.bt - x.at) < 2 * 864e5 ? x.bt : x.at, W = rows.filter(x => tt(x) > a && tt(x) <= b), /* by the bank's own time: a message can reach the phone minutes later */ bp = q.n.bp || { in: 0, out: 0 }, AA = all.filter(x => x.o.t > a && x.o.t <= b);
      let k = cash({ cash: q.n.cash, bank: q.n.bank, sales: q.n.sales, spent: sp }, q.p, W, AA); if (k && o.part && k.bk < 0) { k.out -= k.bk; k.should -= k.bk; k.off += k.bk; k.bk = 0; } C[r.d] = k; if (!k) return;
      AA.filter(x => x.k === 'sal').forEach(x => { const v = x.o.amt; if (k.off < -OK && Math.abs(k.off + v) <= OK) { k.off += v; k.should -= v; k.un += v; k.out -= v; } });   /* maybe inside Salary, but the night is short by just that: then it is not written */
      if (o.calc) k.pots = o.calc({ p: { cash: q.p.cash, bank: q.p.bank, card: bp.in }, c: { cash: q.n.cash, bank: q.n.bank, card: bp.out }, app: q.n.app || 0, sales: q.n.s0 != null ? q.n.s0 : q.n.sales - (q.n.app || 0), spent: sp, gin: k.gin - bp.in, dep: k.dep, un: k.un, out: k.out }); if (k.pots) { k.pots.spent = sp; k.pots.tw = r.kind === 'twice' ? r.v : 0; } });
    return { A, C }; }
  const api = { run, total, pays, audit, cash, book, OK }; if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.NightCheck = api;
})(typeof window !== 'undefined' ? window : this);
