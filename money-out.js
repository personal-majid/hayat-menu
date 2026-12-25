/* v773 MONEY OUT: every payment that leaves the bank gets a name at once, before the cashier writes it in VMENU at night.
   Majid, 25 Dec 2026: "I am also interested in outgoing payments and trying to map or assume where the payment went to which vendor till the
   cashier updates the vmenu at the night, so we know everything working perfectly".
   ONE list for the owner app (Spends) and Hayat Today, in place of three cards that showed the same lines three ways.

   How a payment gets its name, first rule that fits:
     told    the owner said who this payee is (settings/vendor_alias, the same list as the vendor ledger)
     past    what the same payee was written as in VMENU before (same rupees, same day or a day beside it); newer and similar amounts count more
     name    a word of the payee's name is in the name of something we buy (HIRA EGG CEN -> Egg supplier)
     amount  exactly this amount was paid before for one thing only (5,780 = gas)
   else it stays "not known yet" and asks. At night VMENU's own line takes over; what never gets one is shown as such.
   Tested on 227 real payments of 24 Nov - 25 Dec, each guessed only from the days before it: see tools/e2e (Money out).
   Pure functions first, then one small view. Sends nothing; bank rows come from the caller. */
(function(root){
  "use strict";
  var add = function(d, n){ var x = new Date(d + "T12:00:00Z"); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  var key = function(n){ return String(n == null ? "" : n).toUpperCase().replace(/[^A-Z0-9 ]/g, " ").replace(/\s+/g, " ").trim(); };
  /* the vendor key used in settings/vendor_alias and the vendor ledger (was vnKey in owner.html): "K-P CHICKEN" -> KP CHICKEN */
  function vkey(s){ var W = String(s || "").toUpperCase().replace(/&/g, " & ").replace(/[^A-Z0-9&@]+/g, " ").trim().split(/\s+/).filter(Boolean), o = [], run = false; W.forEach(function(w){ var one = w.length === 1 && /[A-Z]/.test(w); if(one && run) o[o.length - 1] += w; else o.push(w); run = one; }); if(o.length > 1 && o[o.length - 1].length === 1) o.pop(); return o.join(" ") || "\u2014"; }
  var gap = function(a, b){ return Math.round((Date.parse(b + "T12:00:00Z") - Date.parse(a + "T12:00:00Z")) / 864e5); };
  var WEAK = /^(STORE|STORES|TRADERS?|TRADER|TRADING|ITEMS?|AND|THE|SUPPLIER|SUPPLIERS|SHOP|AGENC\w*|AGEN|ENTER\w*|ENTE|EN|COMPANY|CO|PVT|LTD|BILL|WATER|NEW|MOHAMMED|MUHAMMED|ABDUL|KUMAR|OF|FOR|FROM|CENT\w*|CEN|KITCHEN|COOKING|SMALL|BIG|FRESH|FROZEN|POWDER|MARKETI?\w*)$/;
  var words = function(n){ return key(n).split(" ").filter(function(w){ return w.length >= 3 && !WEAK.test(w); }); };
  /* general words a bank name may carry, for a payee nobody has seen */
  var KNOWN = [[/PETROL|FUEL|\bHPCL\b|\bBPCL\b|INDIAN ?OIL|\bIOC\b/, "PETROL"], [/KSEB|ELECTRIC/, "ELECTRICITY BILL"], [/AIRTEL|BSNL|\bJIO\b|VODAFONE|RECHARGE/, "MOBILE RECHARGE"], [/EKART|FLIPKART|AMAZON|MEESHO/, "Online order"], [/\bGOVT\b|GOVERNMENT|DIRECTOR OF|TREASURY|PANCHAYAT/, "Government fee"], [/FISHER|SEA ?FOOD/, "FISH"], [/\bGAS\b|INDANE|BHARATGAS/, "GAS"], [/FRUIT/, "FRUITS"], [/VEGETABLE/, "VEGETABLE"], [/BAKER/, "BAKE PACK"], [/DAIRY|MILMA/, "MILK"], [/HOSPITAL|CLINIC|PHARMA|MEDICAL/, "Medical"]];

  /* which VMENU line each payment turned out to be: same rupees, one line for one payment, that day first, then a day beside it */
  function settle(pays, by){
    var used = {}, out = {}, pass = function(offs, tol){ pays.forEach(function(p){ if(out[p.id]) return; for(var i = 0; i < offs.length; i++){ var d = add(p.day, offs[i]), L = by[d] || [], c = []; L.forEach(function(l, j){ if(!used[d + "|" + j] && Math.abs((+l[1] || 0) - p.amt) <= tol) c.push(j); }); if(!c.length) continue;
      var h = out["~" + key(p.to)], j = c[0]; if(h) c.forEach(function(x){ if(key(L[x][0]) === h) j = x; }); used[d + "|" + j] = 1; out[p.id] = { n: String(L[j][0]).trim(), k: key(L[j][0]), d: d, a: +L[j][1], one: c.length === 1, off: offs[i] }; if(c.length === 1 && !out["~" + key(p.to)]) out["~" + key(p.to)] = key(L[j][0]); break; } }); };
    pass([0], 1); pass([1, -1], 1); return out;
  }
  /* what the past teaches, from payments before `day` only */
  function learn(pays, by, day){
    var before = pays.filter(function(p){ return p.day < day; }), S = settle(before, by), P = {}, A = {}, I = {};
    before.forEach(function(p){ var m = S[p.id], k = key(p.to); if(!m || !k) return; (P[k] = P[k] || []).push({ n: m.n, k: m.k, a: p.amt, d: p.day, w: m.one ? 1 : .5 }); });
    Object.keys(by).forEach(function(d){ if(d >= day || d < add(day, -120)) return; (by[d] || []).forEach(function(l){ var k = key(l[0]), a = Math.round(+l[1] || 0); if(!k || a <= 0) return; var o = I[k] = I[k] || { n: String(l[0]).trim(), k: k, c: 0, last: d }; o.c++; if(d > o.last) o.last = d; if(a >= 100){ var x = A[a] = A[a] || {}; x[k] = (x[k] || 0) + 1; } }); });
    return { P: P, A: A, I: I };
  }
  /* the name of one payment. sure: 3 = sure, 2 = likely, 1 = maybe, 0 = not known */
  function name(p, L, alias){
    var k = key(p.to), t = alias && alias[String(p.to || "").trim().toUpperCase()];
    if(t === "__staff") return { n: "Staff", sure: 3, how: "told" }; if(t === "__other") return { n: "Not a shop spend", sure: 3, how: "told", own: true };
    if(t){ var same = Object.keys(L.I).filter(function(i){ return vkey(L.I[i].n) === t; }).sort(function(a, b){ return L.I[b].c - L.I[a].c; })[0]; return { n: same ? L.I[same].n : String(t), sure: 3, how: "told" }; }
    var H = L.P[k] || [], s = {}, tot = 0, big = {}; H.forEach(function(h){ var w = h.w * Math.pow(.97, Math.max(0, gap(h.d, p.day))) * (Math.abs(h.a - p.amt) <= Math.max(20, .1 * p.amt) ? 1.8 : 1); s[h.k] = (s[h.k] || 0) + w; tot += w; big[h.k] = h.n; });
    var o = Object.keys(s).sort(function(a, b){ return s[b] - s[a]; });
    if(o.length){ var sh = s[o[0]] / tot, n = H.filter(function(h){ return h.k === o[0]; }).length; /* 25 Dec test: seen twice or more = 96 of 96 right; once with about the same amount = 4 of 4; once with another amount = 9 of 14 */
      var near = H.some(function(h){ return h.k === o[0] && Math.abs(h.a - p.amt) <= Math.max(20, .1 * p.amt); }); return { n: big[o[0]], sure: n >= 2 && sh >= .6 ? 3 : n >= 2 || (near && o.length === 1) ? 2 : 1, how: "past", times: n, or: o.slice(1, 3).map(function(x){ return big[x]; }) }; }
    /* a word they share: a rare word counts, a word that is in many things we buy does not */
    var W = words(p.to), best = null; if(W.length) Object.keys(L.I).forEach(function(i){ var x = words(L.I[i].n), sc = 0; x.forEach(function(a){ W.forEach(function(b){ var m = Math.min(a.length, b.length); if(a === b || (m >= 3 && a.slice(0, m) === b.slice(0, m) && m >= 4) || (m === 3 && Math.max(a.length, b.length) === 4 && a.slice(0, 3) === b.slice(0, 3) && b.length === 3)) sc += m; }); });
      if(sc && (!best || sc > best.sc || (sc === best.sc && L.I[i].c > best.c))) best = { n: L.I[i].n, sc: sc, c: L.I[i].c }; });
    var joined = k.replace(/ /g, ""); if(!best && joined.length >= 6) Object.keys(L.I).forEach(function(i){ var j = i.replace(/ /g, ""), m = Math.min(j.length, joined.length); if(m >= 6 && j.slice(0, m) === joined.slice(0, m) && (!best || L.I[i].c > best.c)) best = { n: L.I[i].n, sc: m, c: L.I[i].c }; });
    if(best) return { n: best.n, sure: 1, how: "name" };
    for(var g = 0; g < KNOWN.length; g++) if(KNOWN[g][0].test(k)) return { n: (L.I[KNOWN[g][1]] || {}).n || KNOWN[g][1], sure: 1, how: "word" };
    var am = L.A[Math.round(p.amt)], q = am ? Object.keys(am) : []; if(q.length === 1 && am[q[0]] >= 2) return { n: L.I[q[0]].n, sure: am[q[0]] >= 4 ? 2 : 1, how: "amount", times: am[q[0]] };
    return { n: "", sure: 0, how: "" };
  }

  /* the whole day: bank payments with names and VMENU's lines, each rupee once.
     pays: all known payments out [{id,t,amt,to,day}], by: past VMENU lines {day: [[name, amount], ...]}, vm: today's lines [{n,a,typed}],
     page: lines of the cashier page [{n,a,mode}], usual: [{n,v,p}] what such a day usually brings */
  function day(o){
    var d = o.day, by = Object.assign({}, o.by), vm = (o.vm || []).map(function(l, i){ return { n: String(l.n || "").trim() || "Spend", a: Math.round(+l.a || 0), typed: !!l.typed, i: i }; }).filter(function(l){ return l.a > 0; });
    var mine = (o.pays || []).filter(function(p){ return p.day === d; }).sort(function(a, b){ return b.t - a.t; }), L = learn(o.pays || [], by, d), names = {}; mine.forEach(function(p){ names[p.id] = name(p, L, o.alias); });
    /* VMENU line for each payment: the same rupees, and the guessed name first when two lines cost the same; then up to 10 rupees apart with the same name */
    var used = {}, get = function(tol, same){ mine.forEach(function(p){ if(p.vm) return; var c = vm.filter(function(l){ return !used[l.i] && Math.abs(l.a - p.amt) <= tol && (!same || key(l.n) === key(names[p.id].n)); }); if(!c.length) return; var g = key(names[p.id].n), l = c.filter(function(x){ return key(x.n) === g; })[0] || c[0]; used[l.i] = 1; p.vm = l; }); };
    mine = mine.map(function(p){ return Object.assign({}, p, { vm: null }); }); get(1, true); get(1, false); get(10, true);
    /* one payment for two or three lines of the same evening */
    mine.forEach(function(p){ if(p.vm || p.amt < 500) return; var F = vm.filter(function(l){ return !used[l.i]; }).slice(0, 24); for(var i = 0; i < F.length && !p.vm; i++) for(var j = i + 1; j < F.length && !p.vm; j++){ var s = F[i].a + F[j].a; if(Math.abs(s - p.amt) <= 1){ used[F[i].i] = used[F[j].i] = 1; p.vm = { n: F[i].n + " + " + F[j].n, a: s, typed: F[i].typed || F[j].typed }; } } });
    /* written a day beside it (a payment of late night is often in the next day's list) */
    var side = settle((o.pays || []).filter(function(p){ return p.day >= add(d, -2) && p.day <= add(d, 1); }), Object.assign({}, by, (function(){ var x = {}; x[d] = vm.map(function(l){ return [l.n, l.a]; }); return x; })())); mine.forEach(function(p){ var m = side[p.id]; if(!p.vm && m && m.d !== d) p.vm = { n: m.n, a: m.a, day: m.d }; });
    var rows = mine.map(function(p){ var g = names[p.id]; return { id: p.id, t: p.t, a: Math.round(p.amt), to: p.to || p.via || "", n: p.vm ? p.vm.n : g.n, g: g, sure: p.vm ? 4 : g.sure, vm: p.vm, st: p.vm ? (p.vm.typed ? "typed" : "vm") : g.own ? "own" : "bank" }; }), own = rows.filter(function(r){ return r.st === "own"; }); rows = rows.filter(function(r){ return r.st !== "own"; });
    var cash = vm.filter(function(l){ return !used[l.i]; }).map(function(l){ return { id: "v" + l.i, a: l.a, n: l.n, sure: 4, st: l.typed ? "typed" : "vm", cash: true }; });
    var seen = {}; rows.concat(cash).forEach(function(r){ r.n.split(" + ").forEach(function(x){ seen[key(x)] = 1; }); });
    var wait = (o.usual || []).filter(function(u){ return u.p >= .5 && !seen[key(u.n)]; }).slice(0, 6), sum = function(L){ return L.reduce(function(n, r){ return n + r.a; }, 0); };
    var bank = rows.filter(function(r){ return r.st === "bank"; });
    return { day: d, rows: rows, cash: cash, own: own, wait: wait, out: sum(rows), vmT: vm.reduce(function(n, l){ return n + l.a; }, 0), notYet: bank, notYetT: sum(bank), unknown: bank.filter(function(r){ return !r.sure; }), total: sum(rows) + sum(cash), names: L.I };
  }
  /* payments of past days that never got a line in VMENU */
  function never(pays, by, from, to){ var S = settle(pays, by), L = {}; return pays.filter(function(p){ return p.day >= from && p.day <= to && !S[p.id] && (by[p.day] || []).length; }).sort(function(a, b){ return b.t - a.t; }).map(function(p){ var l = L[p.day] = L[p.day] || learn(pays, by, p.day); return Object.assign({ g: name(p, l) }, p); }); }

  var api = { vkey: vkey, settle: settle, learn: learn, name: name, day: day, never: never, key: key, add: add };
  if(typeof module !== "undefined" && module.exports){ module.exports = api; return; }

  /* ---------- the view (needs look.css for the icons; colours follow the page) ---------- */
  var esc = function(x){ return String(x == null ? "" : x).replace(/[&<>"']/g, function(c){ return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }, rs = function(n){ return "\u20b9" + Math.round(n).toLocaleString("en-IN"); };
  var nice = function(n){ var s = String(n || "").trim(); return s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s\-(&+])([a-z])/g, function(m, a, b){ return a + b.toUpperCase(); }).replace(/\bBsr\b/, "BSR").replace(/\bKp\b/, "KP") : s; };
  var hm = function(t){ var d = new Date(t + 5.5 * 3600e3), h = d.getUTCHours(); return (h % 12 || 12) + ":" + String(d.getUTCMinutes()).padStart(2, "0") + (h < 12 ? " am" : " pm"); };
  var ICON = [[/CHICKEN|EGG/, "\ud83d\udc14"], [/FISH|PRAWN|SEA|ABAD/, "\ud83d\udc1f"], [/BEEF|MUTTON|MEAT/, "\ud83e\udd69"], [/GAS|PETROL|DIESEL|CHARCO|WOOD/, "\ud83d\udd25"], [/VEGETABLE|ONION|TOMATO|GARLIC|FRUIT|COCONUT|LEMON|POTATO/, "\ud83e\udd6c"], [/SOFT|DRINK|WATER CAN|JUICE|ICE/, "\ud83e\udd64"], [/MILK|BUTTER|CREAM|CURD|CHEESE|PANEER/, "\ud83e\udd5b"], [/SALARY|STAFF|ADVANCE/, "\ud83d\udc65"], [/RENT|ELECTRIC|RECHARGE|BILL|FEE/, "\ud83d\udca1"], [/BAKE|KUBOOS|BREAD/, "\ud83c\udf5e"], [/CLEAN|WASH|PACK/, "\ud83e\uddfd"]];
  var icon = function(n){ var k = key(n); for(var i = 0; i < ICON.length; i++) if(ICON[i][0].test(k)) return ICON[i][1]; return n ? "\ud83d\udce6" : "\u2754"; };
  function row(r, can, nofeed){
    var why = r.st === "bank" ? (r.sure === 3 ? (r.g.how === "told" ? "you told us" : "always this") : r.sure === 2 ? "most likely" : r.sure === 1 ? "maybe" : "") : "", nm = r.n ? nice(r.n) : "Who is this?";
    return '<li class="mo-r' + (r.st === "bank" && !r.sure ? " q" : "") + '"' + (can && r.st === "bank" ? ' data-mo="' + esc(r.id) + '" role="button" tabindex="0"' : "") + '><span class="mo-i">' + icon(r.n) + '</span><span class="mo-n"><b>' + esc(nm) + (why ? ' <em class="s' + r.sure + '">' + why + '</em>' : "") + '</b><small>' + (r.t ? hm(r.t) + (r.to ? " \u00b7 to " + esc(r.to) : "") : nofeed ? "" : "cash") + '</small></span><span class="mo-a"><b>' + rs(r.a) + '</b><small class="' + (r.st === "bank" ? "mo-no" : "mo-yes") + '">' + (r.st === "bank" ? "not written yet" : r.st === "typed" ? "being written" : r.vm && r.vm.day ? "in VMENU, day beside" : "in VMENU \u2713") + '</small></span></li>'; }
  function html(x, o){ o = o || {}; var n = x.rows.length, w = x.notYet.length;
    return '<div class="mo"><div class="mo-top"><div><small>Money out ' + (o.when || "today") + '</small><b>' + rs(x.total) + '</b></div><div class="mo-s">' + (o.nofeed ? "" : '<span>' + rs(x.out) + ' by GPay</span><span>' + rs(x.total - x.out) + ' cash</span>') + '</div></div>' +
      (o.nofeed ? '<p class="mo-p">' + (o.nofeed === 2 ? "Reading the bank messages\u2026" : 'GPay payments show here after you sign in to <a href="phones.html">Phones</a> once on this phone.') + '</p>' : w ? '<p class="mo-p">' + (x.unknown.length ? '<b>' + x.unknown.length + " to name.</b> Tap it and choose. " : "") + rs(x.notYetT) + ' in ' + w + (w > 1 ? " payments is" : " payment is") + ' not written in VMENU yet. The names are our best guess until then.</p>' : n ? '<p class="mo-p">Every GPay payment is written in VMENU \u2713</p>' : "") +
      (n || x.cash.length ? '<ul>' + x.rows.map(function(r){ return row(r, o.pick); }).join("") + x.cash.map(function(r){ return row(r, false, o.nofeed); }).join("") + '</ul>' + (x.own.length ? '<p class="mo-p">' + rs(x.own.reduce(function(n, r){ return n + r.a; }, 0)) + ' more went out that is not a shop spend.</p>' : "") : '<p class="mo-p">Nothing has gone out yet.</p>') +
      (x.wait.length ? '<p class="mo-w"><b>Usual on such a day, not seen yet:</b> ' + x.wait.map(function(u){ return esc(nice(u.n)) + " \u2248" + rs(u.v); }).join(" \u00b7 ") + '</p>' : "") + '</div>'; }
  /* choose who a payee is: the things we buy most, a search, staff, or not a shop spend. on(payee, choice) saves it */
  function pick(r, x, on){ var L = Object.keys(x.names).map(function(k){ return x.names[k]; }).sort(function(a, b){ return b.c - a.c; }), el = document.createElement("div"); el.className = "mo-sw"; var g = r.g || {}, first = [g.n].concat(g.or || []).filter(Boolean);
    var draw = function(q){ var A = first.map(function(n){ return { n: n }; }).concat(L).filter(function(o, i, z){ return z.findIndex(function(y){ return key(y.n) === key(o.n); }) === i && (!q || key(o.n).indexOf(key(q)) >= 0); }).slice(0, q ? 30 : 14); return A.map(function(o){ return '<button type="button" data-n="' + esc(key(o.n)) + '">' + icon(o.n) + " " + esc(nice(o.n)) + '</button>'; }).join("") + (q && !A.length ? '<button type="button" data-n="' + esc(key(q)) + '">Save as \u201c' + esc(q) + '\u201d</button>' : ""); };
    el.innerHTML = '<div class="mo-sh"><b>' + rs(r.a) + ' to ' + esc(r.to || "this payee") + '</b><p>What was it for? We remember it for next time.</p><input placeholder="Search, or type a new name" autocomplete="off"><div class="mo-c">' + draw("") + '</div><div class="mo-f"><button type="button" data-n="__staff">\ud83d\udc65 Staff payment</button><button type="button" data-n="__other">Not a shop spend</button><button type="button" data-x>Close</button></div></div>';
    document.body.appendChild(el); el.querySelector("input").oninput = function(e){ el.querySelector(".mo-c").innerHTML = draw(e.target.value.trim()); }; el.onclick = function(e){ var b = e.target.closest("button"); if(e.target === el || (b && b.hasAttribute("data-x"))){ el.remove(); return; } if(b && b.dataset.n){ el.remove(); on(String(r.to).trim().toUpperCase(), /^__/.test(b.dataset.n) ? b.dataset.n : vkey(b.dataset.n)); } }; }
  var CSS = '.mo{display:block}.mo small{font-size:14px}.mo-top{display:flex;align-items:flex-end;justify-content:space-between;gap:12px}.mo-top>div>small{display:block;color:var(--muted);font-weight:700;font-size:15px}.mo-top b{font-size:34px;line-height:1.1;letter-spacing:-.03em;font-weight:800}.mo-s{display:flex;flex-direction:column;align-items:flex-end;gap:2px;font-size:15px;font-weight:700;color:var(--muted)}.mo-p{font-size:15px;line-height:1.45;color:var(--muted);margin:10px 0 0}.mo-p b{color:var(--mo-ambt,#7F4300)}.mo ul{list-style:none;margin:10px 0 0;padding:0}.mo-r{display:flex;align-items:center;gap:12px;padding:12px 0;border-top:1px solid var(--line)}.mo-r[data-mo]{cursor:pointer}.mo-i{width:42px;height:42px;border-radius:13px;background:var(--mo-soft,rgba(120,130,150,.13));display:flex;align-items:center;justify-content:center;font-size:20px;flex:0 0 auto}.mo-n{flex:1;min-width:0}.mo-n b{display:block;font-size:17px;line-height:1.3;font-weight:800;overflow-wrap:anywhere}.mo-n em{font-style:normal;font-size:13px;font-weight:700;border-radius:99px;padding:3px 9px;margin-left:4px;white-space:nowrap;background:var(--mo-soft,rgba(120,130,150,.13));color:var(--muted)}.mo-n em.s3{background:var(--mo-g2,#E2F4ED);color:var(--mo-gt,#075E47)}.mo-n em.s1{background:var(--mo-a2,#FFF2DD);color:var(--mo-ambt,#7F4300)}.mo-n small{display:block;color:var(--muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.mo-a{text-align:right;flex:0 0 auto}.mo-a b{display:block;font-size:17px;font-weight:800;white-space:nowrap}.mo-a small{color:var(--muted)}.mo-a small.mo-yes{color:var(--mo-gt,#075E47)}.mo-a small.mo-no{color:var(--mo-ambt,#7F4300)}@media (max-width:420px){.mo-n em{display:table;margin:3px 0 0}}.mo-r.q .mo-n b{color:var(--mo-ambt,#7F4300)}.mo-r.q .mo-i{background:var(--mo-a2,#FFF2DD)}.mo-w{font-size:15px;line-height:1.5;color:var(--muted);margin:12px 0 0;border-top:1px solid var(--line);padding-top:12px}.mo-w b{color:inherit}' +
    '.mo-sw{position:fixed;inset:0;z-index:9999;background:rgba(14,20,32,.5);display:flex;align-items:flex-end;justify-content:center}.mo-sh{background:var(--card,#fff);color:inherit;width:100%;max-width:560px;border-radius:26px 26px 0 0;padding:22px 18px calc(18px + env(safe-area-inset-bottom));max-height:84vh;overflow:auto}.mo-sh>b{font-size:21px;letter-spacing:-.02em}.mo-sh p{margin:4px 0 14px;color:var(--muted);font-size:16px}.mo-sh input{width:100%;box-sizing:border-box;min-height:50px;border:1.5px solid var(--line);border-radius:14px;padding:0 14px;font:inherit;font-size:17px;background:transparent;color:inherit;margin:0 0 12px}.mo-c,.mo-f{display:flex;flex-wrap:wrap;gap:8px}.mo-f{margin-top:14px;border-top:1px solid var(--line);padding-top:14px}.mo-sh button{min-height:46px;border:1px solid var(--line);border-radius:14px;background:transparent;color:inherit;font:inherit;font-size:16px;font-weight:700;padding:0 14px;cursor:pointer}';
  root.MoneyOut = Object.assign(api, { html: html, pick: pick, CSS: CSS, nice: nice, style: function(){ if(document.getElementById("moCss")) return; var s = document.createElement("style"); s.id = "moCss"; s.textContent = CSS; document.head.appendChild(s); } });
})(typeof window !== "undefined" ? window : globalThis);
