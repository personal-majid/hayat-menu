/* Is business going up, down or steady? One word, one rule, the same in the owner app and Hayat Today (Majid, 25 Dec 2026: "most importantly is it's how
   business fairing now, trending or not, like upcoming trends").
   The rule was chosen and tested on 17 weeks of real bills (right 13 times; each miss lasted one week, at a turn):
     every Monday, from finished days only, then fixed for the week: average of the last 14 days against the 28 days before them (whole weeks, so weekdays
     balance out). 9 % or more = GOING UP / GOING DOWN; it stays until the change is under 5 %. By itself this figure moves 4 to 5 %.
   The forecast is a plain one: weekday share x recent level x a small lift on salary days and holidays. No trend line: on past weeks it only made it worse.
   Days: [{d:"2026-12-24", s: customer sales without staff food and without pre-booked bulk orders}], finished days in order. Pure functions; reads nothing. */
(function(root){
  "use strict";
  var add = function(d, n){ var x = new Date(d + "T00:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  var wd = function(d){ return (new Date(d + "T00:00:00Z").getUTCDay() + 6) % 7; }, sum = function(L){ return L.reduce(function(a, b){ return a + b; }, 0); }, avg = function(L){ return L.length ? sum(L) / L.length : 0; }, S = function(x){ return x.s; };
  var UP = .09, KEEP = .05;
  /* finished days without a gap; a day the shop was shut (no sales) keeps its place with the average of the same weekday, so a holiday is not read as a fall */
  function series(rows){ var by = {}, L = (rows || []).filter(function(x){ return x && x.d; }).sort(function(a, b){ return a.d < b.d ? -1 : 1; }); if(!L.length) return []; L.forEach(function(x){ by[x.d] = +x.s || 0; }); var out = [];
    for(var d = L[0].d; d <= L[L.length - 1].d; d = add(d, 1)){ var v = by[d]; if(!(v > 0)){ var P = out.filter(function(x){ return wd(x.d) === wd(d); }).slice(-4).map(S); v = avg(P); if(!v) continue; out.push({ d: d, s: v, shut: true }); } else out.push({ d: d, s: v }); } return out; }
  /* the word at the close of every Sunday so far: [{d, w: "up" | "down" | "flat", c: change}] */
  function words(D){ var w = "flat", out = []; for(var i = 41; i < D.length; i++){ if(wd(D[i].d) !== 6) continue; var c = avg(D.slice(i - 13, i + 1).map(S)) / avg(D.slice(i - 41, i - 13).map(S)) - 1;
      w = c <= -UP ? "down" : c >= UP ? "up" : (w === "down" && c <= -KEEP) || (w === "up" && c >= KEEP) ? w : "flat"; out.push({ d: D[i].d, w: w, c: c, now: avg(D.slice(i - 13, i + 1).map(S)), was: avg(D.slice(i - 41, i - 13).map(S)) }); } return out; }
  var lift = function(d, hol){ var n = +d.slice(8); return n >= 29 || n <= 4 || (hol && hol[d]) ? 1.08 : 1; };
  function model(D, hol){ var g = [0, 1, 2, 3, 4, 5, 6].map(function(){ return [4, 4]; }), i, k; for(i = 3; i < D.length - 3; i++){ k = wd(D[i].d); g[k][0] += D[i].s / avg(D.slice(i - 3, i + 4).map(S)); g[k][1]++; }
    var f = g.map(function(x){ return x[0] / x[1]; }), m = avg(f), a = 0, b = 0, n = D.length; f = f.map(function(x){ return x / m; }); D.forEach(function(x, j){ var w = Math.pow(.5, (n - 1 - j) / 5); a += w * x.s / f[wd(x.d)] / lift(x.d, hol); b += w; }); return { level: a / b, share: f }; }
  function forecast(D, from, days, hol, M){ M = M || model(D, hol); var by = []; for(var i = 0; i < days; i++){ var d = add(from, i); by.push({ d: d, v: M.level * M.share[wd(d)] * lift(d, hol) }); } var t = sum(by.map(function(x){ return x.v; })), r = band(D, days, hol); return { total: t, lo: t * r[0], hi: t * r[1], by: by, tested: r[2] }; }
  /* the honest range: what really came, divided by what this same method would have said, over the past weeks (the middle 8 of 10 cases) */
  function band(D, days, hol){ var R = []; for(var i = 70; i + days <= D.length; i += 3){ var P = D.slice(0, i), t = sum(forecast0(P, days, hol)); if(t > 0) R.push(sum(D.slice(i, i + days).map(S)) / t); } if(R.length < 12) return days > 10 ? [.875, 1.17, R.length] : [.88, 1.11, R.length]; R.sort(function(a, b){ return a - b; }); var q = function(p){ return R[Math.min(R.length - 1, Math.max(0, Math.round(p * (R.length - 1))))]; }; return [Math.min(.97, q(.1)), Math.max(1.03, q(.9)), R.length]; }
  function forecast0(D, days, hol){ var M = model(D, hol), last = D[D.length - 1].d, out = []; for(var i = 1; i <= days; i++){ var d = add(last, i); out.push(M.level * M.share[wd(d)] * lift(d, hol)); } return out; }
  /* everything one card needs. rows: the days (today and unfinished days must not be in it); o.base = [from, to]: the weeks we compare with */
  function look(rows, o){ o = o || {}; var D = series(rows); if(D.length < 49) return { ok: false, days: D.length, need: 49 }; var W = words(D), w = W[W.length - 1], last = D[D.length - 1].d, hol = o.hol || {}, inB = o.base ? D.filter(function(x){ return x.d >= o.base[0] && x.d <= o.base[1]; }) : [];
    var weeks = []; for(var i = D.length - 1; i >= 0; i--) if(wd(D[i].d) === 6 && i >= 6) weeks.unshift({ d: D[i].d, v: avg(D.slice(i - 6, i + 1).map(S)) }); var from = add(last, 1);
    return { ok: true, word: w.w, change: w.c, on: w.d, next: add(w.d, 8), now: avg(D.slice(-28).map(S)), base: inB.length >= 21 ? avg(inB.map(S)) : 0, words: W, weeks: weeks, week: forecast(D, from, 7, hol), month: forecast(D, from, 28, hol), last: last, days: D.length }; }
  /* the weakest part: parts = [{d, lt:[rupees, bills], et:[…], pc:[…]}] lunch tables, evening tables, parcels. Hidden when nothing is 15 % below */
  var PART = { lt: "lunch tables", et: "evening tables", pc: "parcels" };
  function weak(parts, base){ var P = (parts || []).filter(function(x){ return x && x.lt; }).sort(function(a, b){ return a.d < b.d ? -1 : 1; }), A = P.slice(-28), B = P.filter(function(x){ return base && x.d >= base[0] && x.d <= base[1]; }); if(A.length < 21 || B.length < 21) return null;
    var L = Object.keys(PART).map(function(k){ var f = function(Q, i){ return avg(Q.map(function(x){ return x[k][i]; })); }, a = f(A, 0), b = f(B, 0); return { k: k, n: PART[k], now: a, was: b, down: b > 0 ? 1 - a / b : 0, bills: f(A, 1), billsWas: f(B, 1) }; }).filter(function(x){ return x.down >= .15; }).sort(function(a, b){ return (b.was - b.now) - (a.was - a.now); }); return L[0] || null; }
  var api = { series: series, words: words, model: model, forecast: forecast, band: band, look: look, weak: weak, add: add };
  if(typeof module !== "undefined" && module.exports) module.exports = api; else root.Business = api;
})(typeof window !== "undefined" ? window : globalThis);
