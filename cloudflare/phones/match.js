/* WHO ORDERED? Matches the calls and WhatsApp messages of a day to its delivery orders. One rule for the rider page and the owner app.
   Measured on 1,461 deliveries (Sep-Dec 2026) against the same clock times on other days:
   · the order is typed when the call ENDS: a call that ended 0-1 min before is 6 times more common than by chance, 2-4 min twice, 10+ min barely
   · a call under 30 s is rarely an order; a missed call 1-6 min before counts a little (the shop rang back from another phone)
   · one call belongs to ONE order: all orders of the day are matched together (cheapest total), so a number is not offered first twice
   · a number saved on an earlier delivery is a customer for sure and gets a push
   orders [[key, time ms], …] · events [{n, at, src call|missed|wacall|wa, dur s, name}] · used {num: key it is already saved on} · rep {num: earlier deliveries}
   -> {key: [{…event, p hi|mid|lo, del}]}, best first. */
export function matchCalls(orders, events, used = {}, rep = {}, own = new Set()) {
  const CUT = 16, cost = (t, e) => {
    if (e.at > t + 2e4) return null;   // an order is never from a call that began after its bill (Majid, 27 Dec: a 1:00 call was put on a 12:54 bill; it belonged to the 1:03 bill). 20 s = two clocks
    const end = e.at + (e.dur || 0) * 1000, g = t <= end ? 0 : (t - end) / 6e4;   // still talking while it was typed = 0
    if (g > 45) return null;
    return 8 * Math.pow(g / 8, .6) + (e.src === 'missed' ? 7 : e.src === 'wa' ? 2 : e.src === 'call' && e.dur < 30 ? 4 : 0) + (e.name ? 3 : 0) - (rep[e.n] ? 5 : 0);
  };
  const L = orders.map(([k, t]) => { const G = {};
    for (const e of events) { if (own.has(e.n)) continue; let c = cost(t, e); if (c == null) continue; if (used[e.n] && used[e.n] !== k) c += 25; if (!G[e.n] || c < G[e.n].c) G[e.n] = { ...e, c }; }
    return { k, t, G }; });
  // cheapest total matching (Hungarian); "nobody" costs CUT
  const nums = [...new Set(L.flatMap(o => Object.values(o.G).filter(e => e.c < CUT).map(e => e.n)))], n = L.length, m = nums.length + n, A = (i, j) => j < nums.length ? (L[i].G[nums[j]] ? L[i].G[nums[j]].c : 1e4) : CUT;
  const u = new Float64Array(n + 1), v = new Float64Array(m + 1), P = new Int32Array(m + 1), W = new Int32Array(m + 1);
  for (let i = 1; i <= n; i++) { P[0] = i; let j0 = 0; const mv = new Float64Array(m + 1).fill(1e9), done = new Uint8Array(m + 1);
    do { done[j0] = 1; const i0 = P[j0]; let d = 1e9, j1 = 0;
      for (let j = 1; j <= m; j++) if (!done[j]) { const c = A(i0 - 1, j - 1) - u[i0] - v[j]; if (c < mv[j]) { mv[j] = c; W[j] = j0; } if (mv[j] < d) { d = mv[j]; j1 = j; } }
      for (let j = 0; j <= m; j++) if (done[j]) { u[P[j]] += d; v[j] -= d; } else mv[j] -= d;
      j0 = j1; } while (P[j0]);
    do { const j1 = W[j0]; P[j0] = P[j1]; j0 = j1; } while (j0); }
  const mine = {}, taken = {}; for (let j = 1; j <= nums.length; j++) if (P[j]) { const k = L[P[j] - 1].k; mine[k] = nums[j - 1]; taken[nums[j - 1]] = k; }
  const out = {};
  for (const { k, G } of L) {
    const R = Object.values(G).map(e => ({ ...e, s: mine[k] === e.n ? -99 : e.c + (taken[e.n] ? 8 : 0) })).sort((a, b) => a.s - b.s).slice(0, 3);
    const second = R[1] ? (taken[R[1].n] ? R[1].c + 8 : R[1].c) : 99;
    out[k] = R.map((e, i) => ({ n: e.n, at: e.at, src: e.src, dur: e.dur || 0, name: e.name || '', del: rep[e.n] || 0,
      p: i === 0 && mine[k] === e.n && (rep[e.n] ? e.c <= 6 : e.c <= 5) && second - e.c >= 2 ? 'hi' : i === 0 && mine[k] === e.n && e.c <= 10 ? 'mid' : 'lo' }));
  }
  return out;
}
