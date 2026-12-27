/* WHICH GPAY PAID WHICH BILL (Majid, 27 Dec 2026: "15 mins both way? How is it even possible? Think properly").
   A customer orders, pays, and then the cashier closes the bill. So the money comes BETWEEN the order and the closing, never after it (2 minutes are allowed: two clocks).
   Measured on 5,781 GPay bills, Sep-Dec 2026: 81 % in the last minute before the closing, 98 % before it.
   Steps, surest first, every payment and every bill used once:
     one    the same rupees in the last minutes before the closing          bills  one GPay for 2 or 3 bills closed together
     gpays  2 to 4 GPays for one bill (friends sharing, part by part)       one    the same rupees any time since the order was made
     near   almost the same rupees just before the closing (tip, round-off) early  the same rupees earlier that day (paid ahead, or the bill was closed much later)
   credits [{t, a}], bills [{a, made, closed}] in ms and rupees -> [{k, c:[credit index], b:[bill index], min}] (min = minutes from the closing to the GPay, minus = before). */
(function (root) {
  const M = 6e4, AFTER = 2, eq = (x, y) => Math.abs(x - y) <= 1;
  function match(C, B, o) {
    o = o || {}; const uc = new Set(), ub = new Set(), out = [], order = B.map((b, j) => j).sort((x, y) => B[x].closed - B[y].closed), min = (i, j) => (C[i].t - B[j].closed) / M;
    const put = (k, c, b) => { c.forEach(i => uc.add(i)); b.forEach(j => ub.add(j)); out.push({ k, c, b, min: Math.round(min(c[c.length - 1], b[0]) * 10) / 10 }); };
    const T = C.map((c, i) => i).sort((x, y) => C[x].t - C[y].t), free = (from, to) => T.filter(i => !uc.has(i) && C[i].t >= from && C[i].t <= to), start = j => (B[j].made || B[j].closed) - 3 * M;
    const one = (lo, k) => { const P = []; order.forEach(j => { if (ub.has(j)) return; free(lo(j), B[j].closed + AFTER * M).forEach(i => { if (eq(C[i].a, B[j].a)) P.push([Math.abs(min(i, j)), i, j]); }); }); P.sort((x, y) => x[0] - y[0]).forEach(([, i, j]) => { if (!uc.has(i) && !ub.has(j)) put(k, [i], [j]); }); };
    one(j => B[j].closed - 3 * M, 'one');
    /* one GPay for 2 or 3 bills: they are closed within 3 minutes of each other, right after the money */
    T.forEach(i => { if (uc.has(i)) return; const L = order.filter(j => !ub.has(j) && min(i, j) >= -6 && min(i, j) <= AFTER && B[j].a < C[i].a - 1); let hit = null; const go = (s, pick, sum) => { if (hit) return; if (pick.length >= 2 && eq(sum, C[i].a)) { hit = pick.slice(); return; } if (pick.length >= 3 || sum > C[i].a + 1) return; for (let n = s; n < L.length && !hit; n++) if (!pick.length || Math.abs(B[L[n]].closed - B[pick[0]].closed) <= 3 * M) go(n + 1, pick.concat(L[n]), sum + B[L[n]].a); }; go(0, [], 0); if (hit) put('bills', [i], hit); });
    /* several GPays for one bill: all since the order, the last one near the closing */
    const parts = (lo, need) => order.forEach(j => { if (ub.has(j)) return; const L = free(lo(j), B[j].closed + AFTER * M).filter(i => C[i].a < B[j].a - 1 && C[i].a >= Math.min(20, B[j].a * .04)).slice(-14); let hit = null; const go = (s, pick, sum, n) => { if (hit) return; if (pick.length === n) { if (eq(sum, B[j].a) && need(pick, j)) hit = pick.slice(); return; } if (sum > B[j].a + 1) return; for (let x = s; x < L.length && !hit; x++) go(x + 1, pick.concat(L[x]), sum + C[L[x]].a, n); }; for (let n = 2; n <= 4 && !hit; n++) go(0, [], 0, n); if (hit) put('gpays', hit, [j]); });
    parts(j => Math.max(start(j), B[j].closed - 12 * M), p => p.every((i, x) => !x || C[i].t - C[p[0]].t <= 10 * M));
    one(start, 'one');
    const near = lim => order.forEach(j => { if (ub.has(j)) return; let b = null; free(B[j].closed - lim * M, B[j].closed + AFTER * M).forEach(i => { const d = Math.abs(C[i].a - B[j].a); if (d > 1 && d <= Math.max(50, B[j].a * .1) && (!b || d < b[0])) b = [d, i]; }); if (b) put('near', [b[1]], [j]); });
    near(3); near(15);
    one(j => B[j].closed - 12 * 60 * M, 'early');
    /* one GPay for 2 or 3 bills that were closed together but later (a family leaves, the cashier closes in a quiet moment): the money since the first of them was ordered, 500 rupees or more, to the rupee */
    T.forEach(i => { if (uc.has(i) || C[i].a < 500) return; const L = order.filter(j => !ub.has(j) && C[i].t >= start(j) && min(i, j) <= AFTER && min(i, j) >= -180 && B[j].a < C[i].a - 1); let hit = null; const go = (s, p, sum) => { if (hit) return; if (p.length >= 2 && eq(sum, C[i].a)) { hit = p.slice(); return; } if (p.length >= 3 || sum > C[i].a + 1) return; for (let n = s; n < L.length && !hit; n++) if (!p.length || Math.abs(B[L[n]].closed - B[p[0]].closed) <= 3 * M) go(n + 1, p.concat(L[n]), sum + B[L[n]].a); }; go(0, [], 0); if (hit) put('bills', [i], hit); });
    /* a bill of 1,000 or more rounded by up to 60 rupees or 2 %, paid any time since the order */
    order.forEach(j => { if (ub.has(j) || B[j].a < 1000) return; let b = null; free(start(j), B[j].closed + AFTER * M).forEach(i => { const d = Math.abs(C[i].a - B[j].a); if (d > 1 && d <= Math.min(60, Math.max(20, B[j].a * .04)) && (!b || d < b[0])) b = [d, i]; }); if (b) put('near', [b[1]], [j]); });
    /* a big bill: an advance earlier in the day and the rest, in two or three GPays */
    order.forEach(j => { if (ub.has(j) || B[j].a < 1000) return; const L = free(B[j].closed - 12 * 60 * M, B[j].closed + AFTER * M).filter(i => C[i].a >= 200 && C[i].a < B[j].a - 1); for (let x = 0; x < L.length; x++) for (let y = x + 1; y < L.length; y++) if (!ub.has(j) && eq(C[L[x]].a + C[L[y]].a, B[j].a)) put('gpays', [L[x], L[y]], [j]); const G = L.filter(i => !uc.has(i) && C[i].a >= 500); for (let x = 0; x < G.length; x++) for (let y = x + 1; y < G.length; y++) for (let z = y + 1; z < G.length; z++) if (!ub.has(j) && C[G[z]].t - C[G[x]].t <= 20 * M && eq(C[G[x]].a + C[G[y]].a + C[G[z]].a, B[j].a)) put('gpays', [G[x], G[y], G[z]], [j]); });
    return { pairs: out, c: C.map((c, i) => i).filter(i => !uc.has(i)), b: B.map((b, j) => j).filter(j => !ub.has(j)) }; }
  /* a bill saved as CASH with a GPay of the same rupees: only in the minute around the closing is that more than chance (5 times more; outside it none at all) */
  function cash(C, B, freeC) { const used = new Set(), out = []; freeC.forEach(i => { let b = null; B.forEach((x, j) => { const m = (C[i].t - x.closed) / M; if (!used.has(j) && eq(x.a, C[i].a) && m >= -2 && m <= 1 && (!b || Math.abs(m) < b[0])) b = [Math.abs(m), j]; }); if (b) { used.add(b[1]); out.push({ k: 'cash', c: [i], b: [b[1]], min: Math.round((C[i].t - B[b[1]].closed) / M * 10) / 10 }); } }); return out; }
  /* is this money BharatPe's? By the sender (Resilient = the company it pays from), or by its paise: a customer pays whole rupees */
  const card = (amt, from) => /bharat|resilient/i.test(from || '') || (Math.round(+amt * 100) % 100 !== 0 && +amt > 30);
  const api = { match, cash, card, AFTER }; if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.PayMatch = api;
})(typeof window !== 'undefined' ? window : this);
