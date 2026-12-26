/* v801 MISSED CALLS AND NEW NUMBERS (Majid, 26 Dec: "lookup the names, highlight missed calls which are responded very late, calls from not saved numbers,
   did we save them recently, and save them from the owner app"). The Missed tab of the Phones page: one row per number over every shop phone.
     never  = nobody has spoken to that number since            late = called back, but after more than 15 minutes
     again  = the customer had to ring again to be answered     quick = called back within 15 minutes
   "Saved after …" = that same phone still showed the bare number on that day and has it in its contacts now.
   Reads what the server already gives (calls, address books); saving goes through the shop phone itself (its own contacts, so WhatsApp knows the name too).
   No name service is asked by itself: GPay and Truecaller open in the user's own login, one number at a time. */
(function(root){
  "use strict";
  var LATE = 15 * 60e3, n10 = function(x){ return String(x || "").replace(/\D/g, "").slice(-10); };
  /* pure: calls [{num,name,saved,type,at,dur,dev}], book [{num,name,savedOn:[{id}]}] -> rows and totals */
  function work(calls, book, from){
    var seen = {}, by = {}, B = {}, rows = [], T = { ep: 0, never: 0, late: 0, again: 0, quick: 0, gaps: [] };
    (book || []).forEach(function(u){ B[n10(u.num)] = u; });
    calls.slice().sort(function(a, b){ return a.at - b.at; }).forEach(function(c){ var n = n10(c.num); if(n.length < 8) return; var k = n + "|" + c.type + "|" + Math.round(c.at / 2000); if(seen[k]) return; seen[k] = 1; (by[n] = by[n] || []).push(c); });
    Object.keys(by).forEach(function(n){ var L = by[n], open = null, E = [], u = B[n] || {}, on = (u.savedOn || []).map(function(x){ return x.id; }), saved = on.length > 0, bare = 0, net = "", last = L[L.length - 1];
      L.forEach(function(c){ var talked = c.type === "out" || ((c.type === "in" || c.type === "elsewhere") && c.dur > 0);
        if(!c.saved){ if(c.name && /[A-Za-z\u0D00-\u0D7F]{2}/.test(c.name) && !/suspected spam/i.test(c.name)) net = c.name; if(on.indexOf(c.dev) >= 0) bare = Math.max(bare, c.at); }
        if(c.saved && !saved){ saved = true; if(!u.name) u = { name: c.name }; }
        if(c.type === "missed" || c.type === "rejected"){ if(!open) open = { at: c.at, rings: 0, dev: c.dev }; open.rings++; open.last = c.at; }
        else if(talked && open){ open.gap = c.at - open.at; open.how = c.type === "out" ? (open.gap > LATE ? "late" : "quick") : "again"; E.push(open); open = null; } });
      if(open){ open.how = "never"; E.push(open); }
      E = E.filter(function(e){ return e.at >= from; }); E.forEach(function(e){ T.ep++; T[e.how]++; if(e.how === "late" || e.how === "quick") T.gaps.push(e.gap); });
      if(last.at < from) return; var e = E[E.length - 1] || null;
      rows.push({ n: n, name: saved ? (u.name || "") : "", net: net, saved: saved, after: saved && bare ? bare : 0, e: e, ep: E.length, calls: L.filter(function(c){ return c.at >= from; }).length, last: last.at, first: L[0].at, dev: (e || last).dev, mob: /^[6-9]\d{9}$/.test(n) }); });
    T.gaps.sort(function(a, b){ return a - b; }); T.med = T.gaps.length ? T.gaps[Math.floor((T.gaps.length - 1) / 2)] : null;
    return { rows: rows, T: T }; }
  var LISTS = { never: function(r){ return r.e && r.e.how === "never" && !r.done; }, slow: function(r){ return r.e && (r.e.how === "late" || r.e.how === "again"); }, uns: function(r){ return !r.saved && r.mob; }, rec: function(r){ return r.after > 0; }, all: function(r){ return !!r.e; } };
  var api = { work: work, LISTS: LISTS, LATE: LATE }; if(typeof module !== "undefined" && module.exports){ module.exports = api; return; } root.Missed = api;

  root.MISS_INIT = function(X){
    var ST = X.ST, get = X.api, draw = X.draw, esc = X.esc, tm = X.tm, toast = X.toast, devName = X.devName, saveOnto = X.saveOnto, savePhones = X.savePhones, M = { days: 14, f: "never", d: null, at: 0, busy: false, err: "", open: "", keep: {}, sent: {}, n: 40 };
    var DONE = {}; try{ DONE = JSON.parse(localStorage.getItem("hayat-missdone") || "{}"); }catch(e){}
    var gap = function(ms){ var m = Math.round(ms / 6e4); return m < 1 ? "under a minute" : m < 60 ? m + " min" : m < 48 * 60 ? Math.floor(m / 60) + " h" + (m % 60 && m < 600 ? " " + (m % 60) + " min" : "") : Math.round(m / 1440) + " days"; };
    var day = function(ms){ return new Date(ms + 5.5 * 36e5).toISOString().slice(0, 10); }, when = function(ms){ var a = day(ms), t = day(Date.now()), y = day(Date.now() - 864e5); return (a === t ? "today" : a === y ? "yesterday" : new Date(ms).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" })) + " " + tm(ms); }, short = function(ms){ return new Date(ms).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" }); };
    async function load(){ if(M.busy) return; M.busy = true; M.err = ""; get("/owner/autosave", {}).then(function(x){ if(x && x.list){ M.auto = x; if(ST.tab === "missed" && !ST.typing) draw(); } }).catch(function(){}); var from = Date.now() - M.days * 864e5, C = [], before = 0;
      try{ var P = [get("/owner/unsaved?all=1&days=90")]; for(var i = 0; i < 20; i++){ var r = await get("/owner/feed?kind=calls&limit=200" + (before ? "&before=" + before : "")); C = C.concat(r.rows || []); if(!r.next || r.next < from - 2 * 864e5) break; before = r.next; }
        var U = await P[0]; M.d = work(C, U.people || [], from); M.at = Date.now(); }catch(e){ M.err = e.message || "no answer"; }
      M.busy = false; if(ST.tab === "missed") draw(); }
    function mark(r){ r.done = !!(r.e && DONE[r.n] >= r.e.last); return r; }
    function line(r){ var e = r.e; if(!e) return '<div class="ml q">Answered \u00b7 last call ' + when(r.last) + '</div>'; var t = e.how === "never" ? (r.done ? "You marked it done" : "Never called back") : e.how === "late" ? "Called back only after " + gap(e.gap) : e.how === "again" ? "They had to ring again, answered " + (e.gap < 6e4 ? "within a minute" : "after " + gap(e.gap)) : "Called back " + (e.gap < 6e4 ? "within a minute" : "in " + gap(e.gap));
      return '<div class="ml ' + (r.done ? "q" : e.how) + '">' + t + '</div><div class="sub">Missed ' + when(e.at) + (e.rings > 1 ? " \u00b7 rang " + e.rings + " times" : "") + " \u00b7 " + esc(String(devName(e.dev)).split(" \u00b7 ")[0]) + (r.ep > 1 ? " \u00b7 " + r.ep + " times missed in " + M.days + " days" : "") + '</div>'; }
    function row(r){ var num = r.mob ? r.n.slice(0, 5) + " " + r.n.slice(5) : r.n, e = r.e || {}, sent = M.sent[r.n], open = M.open === r.n;
      return '<div class="mr ' + (r.done ? "q" : e.how || "q") + '"><div class="mh"><b>' + esc(r.name || num) + '</b>' + (sent ? '<span class="tag warn">saving \u201c' + esc(sent) + '\u201d\u2026</span>' : r.saved ? (r.after ? '<span class="tag ok">saved after ' + short(r.after) + '</span>' : '<span class="tag ok">saved</span>') : '<span class="tag bad">not saved</span>') + '</div>' + (r.name ? '<div class="sub">' + esc(num) + '</div>' : r.net ? '<div class="sub">The network says: <b>' + esc(r.net) + '</b></div>' : "") + line(r) + (!r.saved ? '<div class="sub">' + r.calls + " call" + (r.calls > 1 ? "s" : "") + " in " + M.days + " days" + (r.calls > 1 ? ", worth saving" : "") + '</div>' : "") +
        '<div class="mb"><a class="pri" href="tel:' + (r.mob ? "+91" : "") + esc(r.n) + '">Call</a>' + (r.mob ? '<a href="https://wa.me/91' + r.n + '" target="_blank" rel="noopener">WhatsApp</a>' : "") + (!r.saved && r.mob ? '<button data-mopen="' + r.n + '">' + (open ? "Close" : "Name & save") + '</button>' : "") + (e.how === "never" ? '<button data-mdone="' + r.n + '">' + (r.done ? "Not done" : "Done") + '</button>' : "") + '</div>' +
        (open ? '<div class="mf"><b>1. Find the name</b><div class="mb"><button data-whgp="' + r.n + '">GPay</button><a target="_blank" rel="noopener" href="https://www.truecaller.com/search/in/' + r.n + '">Truecaller</a></div><p class="sub">GPay: the number is copied. Pay anyone \u203a paste. It shows the bank name. Look and go back, do not pay.</p><b>2. Save it on the shop phones</b><input data-mname="' + r.n + '" placeholder="Name" value="' + esc(M.keep[r.n] != null ? M.keep[r.n] : r.net) + '"><button class="pri" data-msave="' + r.n + '">Save on ' + (savePhones().map(function(d){ return esc(String(d.name).split(" \u00b7 ")[0]); }).join(", ") || "\u2026") + '</button></div>' : "") + '</div>'; }
    /* v804: names that came with the call and saved themselves */
    function autoCard(){ var A = M.auto; if(!A) return ""; var L = A.list || [], wk = L.filter(function(x){ return Date.now() - x.at < 7 * 864e5; }).length;
      return '<div class="card"><h2>Names save themselves <span class="tag ' + (A.on ? "ok" : "warn") + '">' + (A.on ? "on" : "off") + '</span></h2><p class="sub">' + (A.on ? "When the network sends a caller\u2019s name, it is saved on the cashier phones by itself. " + (L.length ? wk + " in the last 7 days." : "None yet.") : "Names are shown, not saved.") + '</p>' +
        (L.length ? '<details><summary>Saved by itself: ' + L.length + '</summary>' + L.slice(0, 60).map(function(x){ return '<div class="sub"><b>' + esc(x.name) + '</b> \u00b7 ' + esc(x.num.slice(0, 5) + " " + x.num.slice(5)) + ' \u00b7 ' + short(x.at) + '</div>'; }).join("") + '</details>' : "") + '<div class="mb"><button data-mauto="' + (A.on ? 0 : 1) + '">Turn ' + (A.on ? "off" : "on") + '</button></div></div>'; }
    M.page = function(){ if((!M.d || Date.now() - M.at > 3 * 60e3) && !M.busy && !M.err) setTimeout(load, 0);
      var h = '<div class="card"><h2>Missed calls and new numbers</h2><div class="seg">' + [[7, "7 days"], [14, "14 days"], [30, "30 days"]].map(function(x){ return '<button data-mdays="' + x[0] + '" class="' + (M.days === x[0] ? "on" : "") + '">' + x[1] + '</button>'; }).join("") + '</div>';
      if(M.err) return h + '<div class="empty">The phones server did not answer (' + esc(M.err) + '). <button data-mtry="1">Try again</button></div></div>'; if(!M.d) return h + '<div class="empty">Reading every shop phone\u2026</div></div>';
      var T = M.d.T, R = M.d.rows.map(mark), N = function(f){ return R.filter(LISTS[f]).length; }, k = function(v, t, c){ return '<div class="k ' + (c || "") + '"><b>' + v + '</b><span>' + t + '</span></div>'; };
      h += '<div class="kp mk">' + k(T.ep, "missed calls from " + N("all") + " people") + k(T.never, "never called back", T.never ? "bad" : "ok") + k(T.again, "had to ring again", T.again ? "bad" : "") + k(T.late, "called back after 15 min", T.late ? "bad" : "") + k(T.quick, "called back in time", "ok") + k(T.med == null ? "\u2014" : gap(T.med), "usual call-back time") + '</div></div>';
      h += autoCard();
      var F = [["never", "Call back now"], ["slow", "Late or rang again"], ["uns", "Not saved"], ["rec", "Saved lately"], ["all", "All missed"]];
      h += '<div class="mfs">' + F.map(function(x){ return '<button data-mf="' + x[0] + '" class="' + (M.f === x[0] ? "on" : "") + '">' + x[1] + ' <i>' + N(x[0]) + '</i></button>'; }).join("") + '</div>';
      var L = R.filter(LISTS[M.f]).sort(function(a, b){ return M.f === "uns" ? b.calls - a.calls || b.last - a.last : M.f === "rec" ? b.after - a.after : M.f === "slow" ? b.e.gap - a.e.gap : (b.e ? b.e.at : 0) - (a.e ? a.e.at : 0); }), empty = { never: "Everyone was called back. Well done.", slow: "Nobody had to wait.", uns: "Every caller is saved.", rec: "No number was saved lately.", all: "No missed calls." }[M.f];
      return h + (L.length ? L.slice(0, M.n).map(row).join("") + (L.length > M.n ? '<div class="feedend"><button data-mmore="1">Show more (' + (L.length - M.n) + ')</button></div>' : "") : '<div class="card"><div class="empty">' + empty + '</div></div>'); };
    document.addEventListener("input", function(e){ if(e.target.dataset && e.target.dataset.mname) M.keep[e.target.dataset.mname] = e.target.value; });
    document.addEventListener("click", async function(e){ var b = e.target.closest && e.target.closest("[data-mdays],[data-mf],[data-mopen],[data-mdone],[data-msave],[data-mmore],[data-mtry],[data-mauto]"); if(!b) return; var D = b.dataset; ST.typing = false;
      if(D.mdays){ M.days = +D.mdays; M.d = null; } else if(D.mf){ M.f = D.mf; M.n = 40; M.open = ""; } else if(D.mopen) M.open = M.open === D.mopen ? "" : D.mopen; else if(D.mmore) M.n += 60; else if(D.mtry){ M.err = ""; }
      else if(D.mdone){ if(DONE[D.mdone]) delete DONE[D.mdone]; else DONE[D.mdone] = Date.now(); try{ localStorage.setItem("hayat-missdone", JSON.stringify(DONE)); }catch(x){} }
      else if(D.mauto != null){ try{ M.auto = await get("/owner/autosave", { on: +D.mauto }); toast(+D.mauto ? "Names save themselves" : "Turned off"); draw(); }catch(x){ toast(x.message); } }
      else if(D.msave){ var nm = (M.keep[D.msave] != null ? M.keep[D.msave] : (document.querySelector('[data-mname="' + D.msave + '"]') || {}).value || "").trim(); if(nm.length < 2){ toast("Type the name first"); return; } if(!savePhones().length){ toast("No shop phone is connected"); return; }
        try{ await saveOnto("*", [{ num: D.msave, name: nm }]); M.sent[D.msave] = nm; M.open = ""; toast(nm + " is being saved on the shop phones, about a minute"); setTimeout(function(){ M.sent = {}; M.d = null; if(ST.tab === "missed") draw(); }, 100e3); }catch(x){ toast(x.message); } }
      draw(); });
    M.reset = function(){ M.d = null; }; root.MISS = M; };
})(typeof window !== "undefined" ? window : globalThis);
