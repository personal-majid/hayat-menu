/* v804 FROM CALL TO DOOR (Majid, 26 Dec: "can we map the order flow from call till delivered, are we able to map all deliveries to calls or missed some, and we try to predict, so
   that predictions were right or wrong"). One line per delivery: the call, the bill, taken, at the door, paid. The number the rider saved is the truth; the guess is made again
   without looking at it (server: /owner/flow, blind), then marked. work() is pure and tested. */
(function(root){
  "use strict";
  var MIN = 6e4, med = function(L){ if(!L.length) return null; var a = L.slice().sort(function(x, y){ return x - y; }); return a[Math.floor((a.length - 1) / 2)]; };
  /* bills [{k, tok, kot, what, amt, made, paid}] + answer {k: {num, how, guess:[{n,p,at,src,dur}], call:{at,dur,type,dev}|null, late:{at,type}|null, out, done, rider}} -> rows, totals */
  function work(bills, ans){
    var R = bills.map(function(b){ var a = ans[b.k] || {}, g = (a.guess || []).filter(function(x){ return !x.at || x.at <= b.made + 2e4; }), i = -1; if(a.num) g.forEach(function(x, j){ if(x.n === a.num && i < 0) i = j; });
      var v = !a.num ? "open" : i === 0 ? "right" : i > 0 ? "near" : !a.call ? "nocall" : "wrong", c = a.num ? a.call : g[0] && g[0].p !== "lo" ? { at: g[0].at, dur: g[0].dur, type: g[0].src, likely: 1 } : null;
      return { k: b.k, tok: b.tok, kot: b.kot, what: b.what, amt: b.amt, made: b.made, paid: b.paid || 0, num: a.num || "", how: a.how || "", v: v, call: c, late: a.num && !a.call ? a.late || null : null, out: a.out || 0, done: a.done || 0, rider: a.rider || "", first: g[0] || null, g: g }; });
    /* a number whose only call came AFTER this bill did not order this (27 Dec: a 1:00 pm call on a 12:54 bill; it was the 1:03 pm bill's). Say which bill it fits, and who else called before this one. */
    var usedBy = {}; R.forEach(function(r){ if(r.num) (usedBy[r.num] = usedBy[r.num] || []).push(r); });
    R.forEach(function(r){ if(r.v !== "nocall" || !r.late || r.late.at <= r.made) return; r.v = "after"; r.fits = usedBy[r.num].filter(function(x){ return x !== r && x.call && Math.abs(x.call.at - r.late.at) < MIN; })[0] || null; r.maybe = r.g.filter(function(x){ return x.n !== r.num && !usedBy[x.n] && x.at <= r.made; })[0] || null; });
    var T = { n: R.length, num: 0, right: 0, near: 0, wrong: 0, nocall: 0, after: 0, called: 0, likely: 0, none: 0 }, cb = [], bd = [];
    R.forEach(function(r){ if(r.num){ T.num++; T[r.v]++; if(r.call) T.called++; } else if(r.call) T.likely++; else T.none++;
      if(r.num && r.call && r.made >= r.call.at && r.made - r.call.at < 45 * MIN) cb.push(r.made - r.call.at); if(r.done && r.done > r.made && r.done - r.made < 180 * MIN) bd.push(r.done - r.made); });
    T.callBill = med(cb); T.billDoor = med(bd); return { rows: R, T: T }; }
  /* the steps of one order in the order they happened, with the minutes between them as the clock shows them, and the one long wait (27 Dec: 63 of 67 minutes were waiting for the rider, and every gap
     looked the same). Each: {k, t, gap: minutes since the step before, slow: why it is long or ""}; all = {min, say: what the total measures} */
  function steps(r){ var fl = function(t){ return Math.floor(t / MIN); }, L = []; if(r.call && r.call.at) L.push({ k: "call", t: r.call.at }); L.push({ k: "bill", t: r.made }); if(r.out) L.push({ k: "out", t: r.out }); if(r.done) L.push({ k: "door", t: r.done }); if(r.paid) L.push({ k: "paid", t: r.paid });
    L.sort(function(a, b){ return a.t - b.t; }); var top = null; L.forEach(function(s, i){ s.gap = i ? fl(s.t) - fl(L[i - 1].t) : 0; s.slow = ""; if(i && s.k !== "paid" && s.gap >= 20 && (!top || s.gap > top.gap)) top = s; });
    if(top) top.slow = top.k === "out" ? "waiting for the rider" : top.k === "door" ? (L.some(function(s){ return s.k === "out"; }) ? "on the way" : "until the door") : top.k === "bill" ? "until the bill" : "waiting";
    var d = r.done ? fl(r.done) - fl(r.made) : 0; return { L: L, all: r.done && d >= 0 ? { min: d, say: d + " min, bill to door" } : null }; }
  var api = { work: work, steps: steps }; if(typeof module !== "undefined" && module.exports){ module.exports = api; return; } root.FlowCard = api;

  var X = null, F = { day: "", at: 0, busy: false, d: null, err: "", f: "all" };
  api.init = function(o){ X = o; };
  function load(day, bills){ if(F.busy) return; F.busy = true; var m = bills.map(function(b){ return b.k + ":" + b.made; }).join(",");
    X.get("/owner/flow?day=" + day + "&m=" + encodeURIComponent(m)).then(function(j){ F.d = j.rows || {}; F.err = ""; }).catch(function(e){ F.err = e.message || "x"; }).then(function(){ F.day = day; F.at = Date.now(); F.busy = false; X.draw(); }); }
  api.card = function(day, bills){ var esc = X.esc, tm = X.tm, rs = X.rs, wrap = function(h){ return '<div class="card wide" data-ck="flowCard"><h2>From call to door <span class="n">' + esc(X.dayName(day)) + '</span></h2>' + h + '</div>'; };
    if(!X.signed()) return ""; if(!bills.length) return wrap('<p class="note">No deliveries on this day.</p>');
    if((F.day !== day || Date.now() - F.at > 3 * MIN) && !F.busy) setTimeout(function(){ load(day, bills); }, 0);
    if(F.day !== day || !F.d) return wrap('<p class="note">' + (F.err && F.day === day ? 'The phones server does not have this yet.' : 'Matching calls and orders\u2026') + '</p>');
    var W = work(bills, F.d), T = W.T, mm = function(v){ return v == null ? "\u2014" : Math.round(v / MIN) + " min"; }, box = function(b, t, c){ return '<div class="k"><b' + (c ? ' class="' + c + '"' : "") + '>' + b + '</b><small>' + t + '</small></div>'; },
      V = { right: ["up", "\u2713 guess right"], near: ["fl2", "was our 2nd or 3rd guess"], wrong: ["dn", "\u2717 guess wrong"], nocall: ["dn", "no call from this number"], after: ["dn", "number does not fit"], open: ["n", ""] },
      FL = { all: function(){ return true; }, bad: function(r){ return r.v === "wrong" || r.v === "near"; }, nocall: function(r){ return r.v === "nocall" || r.v === "after" || (!r.num && !r.call); }, nonum: function(r){ return !r.num; } }, L = W.rows.filter(FL[F.f]).sort(function(a, b){ return b.made - a.made; });
    return wrap('<div class="kpis balk">' + box(T.called + T.likely + " of " + T.n, "have a call") + box(T.num ? T.right + " of " + T.num : "\u2014", "guess right" + (T.near ? ", " + T.near + " more in the top 3" : "")) + box(mm(T.callBill), "call to bill") + box(mm(T.billDoor), "bill to door") + '</div>' +
      '<div class="chips">' + [["all", "All " + T.n], ["bad", "Guess wrong " + (T.wrong + T.near)], ["nocall", "No call " + (T.nocall + T.after + T.none)], ["nonum", "No number " + (T.n - T.num)]].map(function(x){ return '<button type="button" class="chip' + (F.f === x[0] ? " on" : "") + '" data-ofl="' + x[0] + '">' + x[1] + '</button>'; }).join("") + '</div>' +
      (L.length ? L.map(function(r){ var st = [], c = r.call, P = steps(r), nx = function(ic, t, l, q, s){ if(s && s.gap) st.push('<em class="' + (s.slow ? "slow" : "") + '">' + s.gap + ' min</em>'); st.push('<span class="' + (q ? "q" : "") + '"><i>' + ic + '</i><b>' + (s && s.gap ? tm(t).replace(/\s*[ap]m$/i, "") : tm(t)) + '</b><small>' + l + '</small></span>'); };
        if((!c || !c.at) && r.v !== "after" && r.v !== "nocall") st.push('<span class="q"><i>\ud83d\udcde</i><b>\u2014</b><small>' + "no call before the bill" + '</small></span>');
        P.L.forEach(function(s){ if(s.k === "call") nx(c.type === "missed" ? "\ud83d\udcf5" : c.type === "wa" ? "\ud83d\udcac" : "\ud83d\udcde", c.at, c.likely ? "likely call" : c.type === "missed" ? "missed call" : c.type === "out" ? "we called" : "called", c.likely, s); else nx({ bill: "\ud83e\uddfe", out: "\ud83d\udef5", door: "\ud83c\udfe0", paid: "\ud83d\udcb0" }[s.k], s.t, { bill: "bill", out: "taken", door: "at the door", paid: "paid" }[s.k], 0, s); });
        if(!r.done) st.push('<span class="q"><i>\ud83c\udfe0</i><b>\u2014</b><small>not marked</small></span>');
        return '<div class="ofr"><div class="ofh"><b>' + (r.tok ? "Token " + esc(r.tok) : "KOT " + esc(r.kot)) + '</b> <span>' + esc(r.what) + ' \u00b7 ' + rs(r.amt) + (P.all ? ' \u00b7 ' + P.all.say : "") + '</span>' + (V[r.v][1] ? '<em class="' + V[r.v][0] + '">' + V[r.v][1] + '</em>' : "") + '</div><div class="ofs">' + st.join("") + '</div>' + P.L.filter(function(s){ return s.slow; }).map(function(s){ return '<p class="ofslow">' + s.gap + ' min ' + s.slow + '</p>'; }).join("") +
          (r.v === "after" ? '<p class="note ofw">\u2026' + esc(r.num.slice(-4)) + ' called at ' + tm(r.late.at) + ', after this bill' + (r.fits ? '. That call fits <b>' + (r.fits.tok ? "Token " + esc(r.fits.tok) : "KOT " + esc(r.fits.kot)) + '</b> (bill ' + tm(r.fits.made) + ')' : "") + '.' + (r.maybe ? ' Before this bill, <b>\u2026' + esc(r.maybe.n.slice(-4)) + '</b> called at ' + tm(r.maybe.at) + '.' : "") + '</p>' : "") +
          (r.v === "wrong" || r.v === "near" ? '<small class="n">Rider: \u2026' + esc(r.num.slice(-4)) + ' \u00b7 our first guess: \u2026' + esc(r.first ? r.first.n.slice(-4) : "") + '</small>' : "") + '</div>'; }).join("") : '<p class="note">None.</p>') +
      '<p class="note">The guess is made without looking at the number the rider saved. ' + (T.num < 30 ? "With fewer than 30 saved numbers the share can still jump a lot. " : "") + 'A number can have no call when somebody else at home ordered, or the order came by WhatsApp or at the counter.</p>'); };
  document.addEventListener("click", function(e){ var b = e.target.closest && e.target.closest("[data-ofl]"); if(!b) return; e.preventDefault(); F.f = b.dataset.ofl; X.draw(); });
})(typeof window !== "undefined" ? window : globalThis);
