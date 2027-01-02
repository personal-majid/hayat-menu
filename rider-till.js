/* ============================================================
   HAYAT RIDER · TILL DELIVERIES  (v708)

   The rider's main screen. Delivery orders are typed into the till
   (VMENU) on the shop PC, which sends them to the day log every
   minute. The till keeps no customer number and no rider, so:

     1. the rider sees every delivery bill of today,
     2. types the customer's number on it,
     3. taps Delivered at the door - the phone's location is saved.

   Those spots make the owner app's "Where we deliver" map.

   Reads: the day log (vm_daylog/<business day>) through the
   Firestore REST API with a field mask, so a phone downloads only
   the delivery bills, not the whole day (~200 KB a change).
   Writes: the private phones server (hayat-phones), never the open
   database - customer numbers and home spots stay private.
   ============================================================ */
(function(){
  "use strict";
  var CFG = window.CONFIG || {}, FB = CFG.firebase || {};
  var LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  var Q = new URLSearchParams(location.search);
  var API = (LOCAL && Q.get("api")) || "https://hayat-phones.majidkhn.workers.dev";
  var FSB = (LOCAL && Q.get("fs")) || "https://firestore.googleapis.com/v1";
  var DOCROOT = "projects/" + (FB.projectId || "h-menu") + "/databases/(default)/documents";
  var SHOP = (CFG.shop && CFG.shop.lat) ? { lat: +CFG.shop.lat, lng: +CFG.shop.lng } : { lat: 11.0065785, lng: 76.1270507 };
  var ROUGH = 300;   /* metres: beyond this a spot cannot name a customer's place (iPhone with Precise Location off gives km) */
  /* v721 (Majid, 24 Dec: "keep it open now, name it Raheem as user directly"): no login. A new phone starts as this rider; another rider
     gets rider.html?name=Salim, or taps the name at the top. */
  var RIDER = "Raheem", WANT = (Q.get("name") || "").replace(/[<>]/g, "").trim().slice(0, 30);
  var POLL = 30000, PREP = 15 * 60e3;
  var root = document.getElementById("till");
  var LS = window.localStorage;

  var S = { park: {}, more: {}, why: {},
    tok: LS.getItem("hayat-rider-tok") || "",
    name: LS.getItem("hayat-rider-name") || "",
    me: LS.getItem("hayat-rider-id") || "",
    day: "", upd: "", count: 0, scan: 220,
    kinds: {},      /* k -> {kind, remarks, status, ver} */
    bills: {},      /* k -> full bill (delivery ones) */
    mine: {},       /* k -> server row (number, st, spot) */
    look: {},       /* number -> {n, loc} */
    edit: {},       /* k -> number being typed */
    open: {},       /* k -> card expanded for number */
    ghost: {}, view: "", past: {}, extra: {}, showOld: false, err: "", busy: {}, at: 0, first: true, seen: null, fixing: {}
  };

  /* ---------- small helpers ---------- */
  function esc(s){ return String(s == null ? "" : s).replace(/[&<>"']/g, function(c){ return { "&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;" }[c]; }); }
  function istDay(ms){ return new Date(ms + 5.5 * 3600e3).toISOString().slice(0, 10); }
  function bizDay(){ return istDay(Date.now() - 5 * 3600e3); }
  function tms(s){ if(!s) return 0; var m = String(s).match(/^(\d{4})-(\d\d)-(\d\d)[ T](\d\d):(\d\d)(?::(\d\d))?/); if(!m) return 0;
    return Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] || 0)) - 5.5 * 3600e3; }   /* the till writes India time */
  function hm(ms){ if(!ms) return ""; var d = new Date(ms + 5.5 * 3600e3), h = d.getUTCHours(), m = d.getUTCMinutes();
    return ((h % 12) || 12) + ":" + String(m).padStart(2, "0") + (h < 12 ? " am" : " pm"); }
  function ago(ms){ var m = Math.round((Date.now() - ms) / 60e3); return m < 1 ? "just now" : m < 60 ? m + " min ago" : Math.floor(m / 60) + " h " + (m % 60) + " min ago"; }
  function rs(n){ return "\u20b9" + Math.round(+n || 0).toLocaleString("en-IN"); }
  function n10(x){ return String(x || "").replace(/\D/g, "").slice(-10); }
  function title(s){ return String(s || "").toLowerCase().replace(/\b[a-z]/g, function(c){ return c.toUpperCase(); }).replace(/\bQtr\b/, "Qtr"); }
  function km(a, b){ var R = 6371, dLa = (b.lat - a.lat) * Math.PI / 180, dLo = (b.lng - a.lng) * Math.PI / 180;
    var x = Math.sin(dLa / 2) * Math.sin(dLa / 2) + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLo / 2) * Math.sin(dLo / 2);
    return 2 * R * Math.asin(Math.sqrt(x)); }
  function ic(n){ return '<i class="ic ic-' + n + '" aria-hidden="true"></i>'; }   /* line icons from look.css */
  function toast(m){ if(window.toast) window.toast(m); }
  function save(k, v){ try{ if(v) LS.setItem(k, v); else LS.removeItem(k); }catch(e){} }

  /* ---------- the phones server ---------- */
  function api(path, body){
    return fetch(API + path, { method: body ? "POST" : "GET",
      headers: Object.assign({ "content-type": "application/json" }, S.tok ? { authorization: "Bearer " + S.tok } : {}),
      body: body ? JSON.stringify(body) : undefined })
    .then(function(r){ return r.json().catch(function(){ return {}; }).then(function(j){ j._s = r.status; return j; }); });
  }

  /* ---------- the day log, through a field mask ---------- */
  function fv(v){
    if(!v) return null;
    if("stringValue" in v) return v.stringValue;
    if("integerValue" in v) return +v.integerValue;
    if("doubleValue" in v) return v.doubleValue;
    if("booleanValue" in v) return v.booleanValue;
    if("nullValue" in v) return null;
    if("timestampValue" in v) return v.timestampValue;
    if("mapValue" in v){ var o = {}, f = v.mapValue.fields || {}; for(var k in f) o[k] = fv(f[k]); return o; }
    if("arrayValue" in v) return (v.arrayValue.values || []).map(fv);
    return null;
  }
  function getMasked(day, paths){
    return fetch(FSB + "/" + DOCROOT + ":batchGet?key=" + encodeURIComponent(FB.apiKey || ""), {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ documents: [DOCROOT + "/vm_daylog/" + day], mask: { fieldPaths: paths } })
    }).then(function(r){ if(!r.ok) throw new Error("day log " + r.status); return r.json(); })
    .then(function(a){ var d = (a || []).filter(function(x){ return x.found; })[0]; return d ? fv({ mapValue: d.found }) : null; });
  }
  function isDelivery(x){ return OrderKind.is(x); }   /* order-kind.js: one rule for every page */
  /* an unpaid bill has no total in the day log yet: add up its lines (the owner app does the same) - it used to say "Collect \u20b90" */
  function amount(b){ if(b && b.total != null) return +b.total || 0; return ((b && b.items) || []).reduce(function(n, i){ return n + (i && +i.a || 0); }, 0); }
  /* a paid order stays on the list for an hour after it was made: prepaid ones are often entered in VMENU only 15-60 min later, before the rider has left */
  function finished(b){ return String(b && b.status || "") === "settled" && Date.now() - Math.max(tms(b.createdAt), wantAt(b)) > 60 * 60e3; }
  /* how a bill was paid: cash / GPay-card / credit rupees (a split bill has both) */
  /* THE CUSTOMER PAYS THE SHOP (Majid, 26 Dec: "the customer has to directly pay to restaurant"). A QR with the amount and the token. The money goes straight to
     the shop's account; the bank's message then carries the customer's name, not the rider's. gp = orders he marked as paid this way, kept on this phone. */
  /* The shop's UPI id stands HERE and not in the database, because the database can be written by anyone who finds it, and a changed id would send customers'
     money to a stranger. Empty = no QR button. name = what the customer's phone shows as the receiver. */
  var UPI = window.RIDER_UPI || { id: "BHARATPE2R0U0F8I1G18975@unitype", name: "HAYAT FISH MANDI" };
  function gpMine(){ var g = {}; try{ g = JSON.parse(LS.getItem("hayat-rider-gpay") || "{}"); }catch(e){} return g.day === S.day ? g.k || {} : {}; }
  /* v887 (Majid, 1 Jan: "we should mark it paid directly to gpay with some information and time"): what is known as paid in cash_exp/{day}.door counts here too, so money that came straight to the shop needs no tap. What this phone has not sent yet stands */
  function gpDoor(k){ var D = S.door && S.door.day === S.day ? S.door.k : {}; return D[k]; }
  function gpAll(){ var o = Object.assign({}, gpMine()), D = S.door && S.door.day === S.day ? S.door.k : {}, q = doorQ(); Object.keys(D).forEach(function(k){ if((S.day + "|" + k) in q) return; if(D[k] && D[k].no) delete o[k]; else if(D[k] && +D[k].a > 0) o[k] = +D[k].a; }); return o; }
  async function doorLoad(){ var day = S.day; if(Date.now() - (S.doorAt || 0) < 25000 || !Object.keys(S.bills).some(function(k){ return money(S.bills[k]).due > 0; })) return; S.doorAt = Date.now();
    var d = await doorGet(day); if(d && day === S.day) S.door = { day: day, k: d }; }
  async function doorGet(day){ try{ var r = await fetch(FSB + "/" + DOCROOT + "/cash_exp/" + day + "?mask.fieldPaths=door&key=" + encodeURIComponent(FB.apiKey || "")); if(!r.ok) return null; return fv({ mapValue: { fields: (await r.json()).fields || {} } }).door || {}; }catch(e){ return null; } }
  /* paid by GPay though VMENU still has the bill open: {a amount, got time}, on today's list and on an earlier day's; null = not known */
  function gpOf(b){ var k = b.key || ("k" + b.kot), P = S.view && S.past[S.view], d = P ? (P.door || {})[k] : gpDoor(k), a = P ? (d && !d.no ? +d.a : 0) : gpAll()[k]; return a > 0 && money(b).due ? { a: a, got: +(d && d.got) || 0 } : null; }
  function gpSet(k, amt, bill){ var g = gpMine(); if(S.door && S.door.k) delete S.door.k[k]; if(amt) g[k] = amt; else delete g[k]; try{ LS.setItem("hayat-rider-gpay", JSON.stringify({ day: S.day, k: g })); }catch(e){} doorPut(k, amt, bill); }
  /* v871 (Majid, 31 Dec: "standard bill amount; if they need a discount the rider can instantly edit the payment and a new scan would come; so we know the payment against the order"): what the customer
     paid at the door goes to cash_exp/{day}.door {bill key: {a, bill, tok, at, by}}, which the cashier page and the owner app have open. VMENU is not written. Kept on this phone until it is sent. */
  function doorQ(q){ try{ if(q){ if(Object.keys(q).length) LS.setItem("hayat-rider-door", JSON.stringify(q)); else LS.removeItem("hayat-rider-door"); return q; } return JSON.parse(LS.getItem("hayat-rider-door") || "{}") || {}; }catch(e){ return q || {}; } }
  function doorPut(k, amt, bill){ var q = doorQ(), b = S.bills[k] || {}; q[S.day + "|" + k] = amt ? { a: amt, bill: bill || amt, tok: +b.token || 0, at: Date.now(), by: S.name || "" } : 0; doorQ(q); doorSend(); }
  /* v885 (Majid, 1 Jan: "do we record if the payment code was generated"): the QR itself is written down the moment it is on the screen, with the bill and the amount, in cash_exp/{day}.qr; the last amount shown stands. Nothing for the rider to tap */
  function qrNote(k, amt, bill){ if(!(amt > 0 && amt <= 1e5)) return; var q = doorQ(), b = S.bills[k] || {}; q[S.day + "|" + k + "|qr"] = { a: amt, bill: bill || amt, tok: +b.token || 0, at: Date.now(), by: S.name || "" }; doorQ(q); doorSend(); }
  var doorT = 0, doorBusy = 0;
  function doorSend(){ var q = doorQ(), id = Object.keys(q)[0]; clearTimeout(doorT); if(!id || doorBusy) return; var day = id.split("|")[0], k = id.split("|")[1], fd = id.split("|")[2] === "qr" ? "qr" : "door", e = q[id], was = JSON.stringify(e), f = { day: { stringValue: day } };
    if(!/^\d{4}-\d\d-\d\d$/.test(day) || !/^k\d+$/.test(k)){ delete q[id]; doorQ(q); return doorSend(); }
    if(e){ var o = {}; o[k] = { mapValue: { fields: { a: { integerValue: String(e.a) }, bill: { integerValue: String(e.bill) }, tok: { integerValue: String(e.tok) }, at: { integerValue: String(e.at) }, by: { stringValue: e.by } } } }; f[fd] = { mapValue: { fields: o } }; }
    doorBusy = 1; fetch(FSB + "/" + DOCROOT + "/cash_exp/" + day + "?updateMask.fieldPaths=day&updateMask.fieldPaths=" + fd + "." + k + "&key=" + encodeURIComponent(FB.apiKey || ""), { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fields: f }) })
    .then(function(r){ return r.ok; }, function(){ return false; }).then(function(ok){ doorBusy = 0; if(ok){ var n = doorQ(); if(JSON.stringify(n[id]) === was) delete n[id]; doorQ(n); } if(Object.keys(doorQ()).length) doorT = setTimeout(doorSend, ok ? 50 : 15000); }); }
  function upiUrl(k, amt){ var b = S.bills[k] || {}; return "upi://pay?pa=" + encodeURIComponent(UPI.id).replace("%40", "@") + "&pn=" + encodeURIComponent(UPI.name || "Hayat") + "&am=" + (+amt).toFixed(2) + "&cu=INR&tn=" + encodeURIComponent(b.token ? "T" + b.token : "K" + (b.kot || k.slice(1))); }   /* the note first: the bank statement keeps only its first letters */
  /* the bill stands on top, the amount under it can be changed, and every change draws a new QR at once */
  function qrOpen(k){ var b = S.bills[k] || {}, due = Math.round(money(b).due), was = gpAll()[k], w = document.createElement("div"), num = function(){ return Math.round(+String(inp.value).replace(/\D/g, "")); }; qrShut(); w.id = "rtqr"; w.className = "rtqf"; w.dataset.k = k;
    /* v877 (Majid, 31 Dec: "make this full screen, it might reveal other customers' info"): this screen is held out to the customer. Nothing of the list behind it shows, and it speaks to him: what he pays, to whom. Changing the amount is a small link for the rider */
    w.innerHTML = '<div class="rtqs"><div class="rtqh"><img src="assets/icon-192.png" alt=""><div><b>Hayat Fish and Mandi</b><small>' + (b.token ? "Token " + esc(b.token) : "KOT " + esc(b.kot || k.slice(1))) + '</small></div></div><div class="rtqm"><p class="rtqt"><small>Please pay</small><b id="rtqv"></b><span id="rtqd"></span></p><div class="rtqe" hidden><label>Amount to pay<input id="rtqa" inputmode="numeric" pattern="[0-9]*" autocomplete="off" value="' + (was || due || "") + '"></label><button class="rtbtn" data-rt="qrset">OK</button></div><img id="rtqi" alt="Payment QR"><p id="rtqn"></p></div><div class="rtqx"><button class="rtlink" data-rt="qrno">Back</button>' + (was ? '<button class="rtlink" data-rt="qrun">Not paid</button>' : '<button class="rtlink" data-rt="qredit">Change amount</button>') + '<button class="rtdone" data-rt="qrok">' + ic("check") + 'Customer paid</button></div></div>';
    document.body.appendChild(w); document.documentElement.classList.add("rtqon"); try{ history.pushState({ rtsheet: 1 }, ""); }catch(e){}
    var inp = w.querySelector("#rtqa"), edit = function(on){ w.classList.toggle("ed", on); w.querySelector(".rtqe").hidden = !on; if(on){ inp.focus(); inp.select(); } else inp.blur(); }, draw = function(){ var v = num(), ok = v > 0 && v <= 1e5, x = due - v; w.querySelector("#rtqi").src = ok ? window.qrSvg(upiUrl(k, v), 560) : ""; w.querySelector("#rtqi").hidden = !ok; w.querySelector("[data-rt=qrok]").disabled = !ok;
      w.querySelector("#rtqv").textContent = ok ? rs(v) : ""; w.querySelector("#rtqd").innerHTML = !ok || !due || !x ? "" : x > 0 ? "Bill " + rs(due) + ", discount <b>" + rs(x) + "</b>" : '<i class="rtqr1"><b>' + rs(-x) + "</b> more than the bill</i>";   /* "more" only while the rider types */
      w.querySelector("#rtqn").innerHTML = ok ? 'Your phone will show <b>' + esc(UPI.name || "Hayat") + '</b>. After paying, please show it to the rider.' : "Type the amount."; };
    inp.addEventListener("input", draw); inp.addEventListener("keydown", function(e){ if(e.key === "Enter"){ edit(false); qrNote(k, num(), due); } }); draw(); if(!due && !was) edit(true); else if(!was) qrNote(k, num(), due);
    w.addEventListener("click", function(e){ var t = e.target.closest("[data-rt]"), v = num(); if(!t) return; if(t.dataset.rt === "qredit"){ edit(true); return; } if(t.dataset.rt === "qrset"){ if(v > 0 && v <= 1e5){ edit(false); qrNote(k, v, due); } return; } if(t.dataset.rt === "qrok"){ if(!(v > 0 && v <= 1e5)) return; gpSet(k, v, due); toast((S.mine[k] || {}).st === "done" ? "Paid to the shop" : "Paid to the shop. Now tap Delivered"); } if(t.dataset.rt === "qrun"){ gpSet(k, 0); toast("Put back: not paid"); } qrShut(1); paint(); }); }
  function qrShut(back){ var w = document.getElementById("rtqr"); if(!w) return; w.remove(); document.documentElement.classList.remove("rtqon"); if(back){ try{ if(history.state && history.state.rtsheet) history.back(); }catch(e){} } }
  function money(b){ var o = { cash: 0, card: 0, credit: 0, due: 0 }; if(String(b && b.status || "") !== "settled"){ o.due = amount(b); return o; }
    o.cash = +b.cash || 0; o.card = +b.card || 0; o.credit = +b.credit || 0;
    if(!o.cash && !o.card && !o.credit){ if(/card|upi|gpay|online/i.test(b.payMode || "")) o.card = amount(b); else o.cash = amount(b); } return o; }
  function gone(x){ return /void|cancel|gone|removed/i.test(String(x && x.status || "")); }

  var DETAIL = ["kot", "token", "total", "status", "createdAt", "dueAt", "settledAt", "items", "foodReady", "payMode", "cash", "card", "credit", "remarks", "kind", "section", "ver"];
  function scanPaths(upTo){
    var p = ["updatedAt", "count"];
    for(var n = 1; n <= upTo; n++) p.push("records.k" + n + ".kind", "records.k" + n + ".remarks", "records.k" + n + ".status", "records.k" + n + ".ver", "records.k" + n + ".createdAt", "records.k" + n + ".token");
    return p;
  }

  async function loadDay(){
    var day = bizDay();
    if(day !== S.day){ S.day = day; S.upd = ""; S.kinds = {}; S.bills = {}; S.mine = {}; S.scan = 220; S.first = true; S.extra = {}; S.sug = {}; S.sugAt = {}; S.find = {}; try{ var ex = JSON.parse(LS.getItem("hayat-rider-extra") || "{}"); if(ex.day === day) S.extra = ex.k || {}; }catch(e){} }
    var d = await getMasked(day, scanPaths(S.scan));
    if(!d){ S.count = 0; S.upd = ""; S.kinds = {}; S.bills = {}; return; }
    var rec = d.records || {}, maxK = 0, found = 0;
    S.count = +d.count || 0; S.upd = d.updatedAt || ""; pcCheck().then(function(){ if(S.pc) softPaint(); });
    var kinds = {};
    Object.keys(rec).forEach(function(k){ var n = +k.slice(1); if(n > maxK) maxK = n; found++; kinds[k] = rec[k]; });
    /* bills past the scan window: look further once */
    if(found < S.count && maxK >= S.scan - 40){
      S.scan = Math.max(S.count, maxK) + 300;
      d = await getMasked(day, scanPaths(S.scan)); rec = (d && d.records) || {};
      kinds = {}; maxK = 0; Object.keys(rec).forEach(function(k){ var n = +k.slice(1); if(n > maxK) maxK = n; kinds[k] = rec[k]; });
    }
    S.scan = Math.max(220, Math.max(maxK, S.count) + 40);
    var want = Object.keys(kinds).filter(function(k){
      var x = kinds[k]; if(gone(x)) return false;
      if(isDelivery(x)) return true;
      return !!S.extra[k] || slowPay(x);   /* a bill the rider asked for by its KOT number (the cashier forgot "dm") */
    });
    var need = want.filter(function(k){ var b = S.bills[k]; return !b || b.ver !== kinds[k].ver; });
    if(need.length){
      var paths = []; need.forEach(function(k){ DETAIL.forEach(function(f){ paths.push("records." + k + "." + f); }); });
      var dd = await getMasked(day, paths), r2 = (dd && dd.records) || {};
      need.forEach(function(k){ if(r2[k]) S.bills[k] = r2[k]; });
    }
    Object.keys(S.bills).forEach(function(k){ if(want.indexOf(k) < 0 && !S.mine[k]) delete S.bills[k]; });
    /* a new delivery while the screen is open: a short beep */
    var dl = want.filter(function(k){ return isDelivery(kinds[k]); });
    if(S.seen && dl.some(function(k){ return !S.seen[k]; })) ding();
    S.seen = {}; dl.forEach(function(k){ S.seen[k] = 1; });
    S.kinds = kinds; if(S.ask) loadParcels();
  }

  /* an earlier day, only to look at: its delivery bills and how they were paid */
  async function loadPast(day){
    if(S.past[day] && !S.past[day].err) return;
    S.past[day] = { wait: 1 };
    try{
      var c = await getMasked(day, ["count", "updatedAt"]), bills = {}, n = Math.max(120, (c && +c.count || 0) + 60);
      if(c){
        var d = await getMasked(day, scanPaths(n)), rec = (d && d.records) || {}, ks = Object.keys(rec).filter(function(k){ return !gone(rec[k]) && isDelivery(rec[k]); });
        if(ks.length){ var paths = []; ks.forEach(function(k){ DETAIL.forEach(function(f){ paths.push("records." + k + "." + f); }); }); var dd = await getMasked(day, paths), all = (dd && dd.records) || {}; ks.forEach(function(k){ if(all[k]) bills[k] = all[k]; }); }
      }
      var j = await api("/rider/today?day=" + day).catch(function(){ return {}; }), m = {}; (j.rows || []).forEach(function(r){ m[r.k] = r; });
      S.past[day] = { bills: bills, mine: m, door: Object.keys(bills).some(function(k){ return money(bills[k]).due > 0; }) ? await doorGet(day) || {} : {}, sug: {}, pl: j.pl ? 1 : 0, can: day >= addDay(bizDay(), -(+j.nd || 7)) };   /* an older server takes numbers up to 7 days back */
      overlay(); pastSug(day);
    }catch(e){ S.past[day] = { err: 1 }; }
    if(S.view === day) paint();
  }
  function pastSug(day){
    var P = S.past[day]; if(!P || !P.bills || S.noSug > Date.now()) return;
    var pk = Object.keys(P.bills).filter(function(k){ return !(P.mine[k] && P.mine[k].num) && tms(P.bills[k].createdAt); }).slice(0, 40); if(!pk.length) return;
    api("/rider/suggest?m=" + pk.map(function(k){ return k + ":" + tms(P.bills[k].createdAt); }).join(",")).then(function(q){ if(q.sug){ P.sug = q.sug; if(S.view === day){ hints(); softPaint(); } } }).catch(function(){});
  }
  function addDay(d, n){ return new Date(Date.parse(d + "T12:00:00Z") + n * 864e5).toISOString().slice(0, 10); }
  function dayName(d){ var t = bizDay(), x = new Date(d + "T12:00:00Z"), s = x.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }); return d === t ? "Today" : d === addDay(t, -1) ? "Yesterday" : s; }
  function goDay(n){
    var t = bizDay(), d = addDay(S.view || t, n); if(d > t || d < addDay(t, -60)) return;
    S.edit = {}; S.open = {}; S.more = {}; S.flt = ""; S.view = d === t ? "" : d; if(S.view) loadPast(d); paint(); window.scrollTo(0, 0);
  }
  /* v757 (25 Dec, a rider was out with an order that was not on his list): the cashier had billed it as a plain parcel, without "dm".
     The recent parcels are listed here to tap; no pop-up question (a phone can block those) and no need to know the number. */
  var ORDERW = /^(co|c\/o|c\.o|cnt|cntr|counter|parcel|take ?away|ta|pack\w*|online)\b/i;
  /* a note like "7.30" = wanted at that time: a parcel ordered early in the day (KOT 8, 25 Dec: billed 12:54 pm for 7:30 pm, the rider could not find it) */
  function wantAt(x){ var n = String((x && x.remarks) || ""), m = /(?:^|[^\d])(\d{1,2})(?:\s*[.:;]\s*(\d{2})(?!\d))?\s*\.?\s*(am|pm)?(?![\d\w])/i.exec(n); if(!m || (!m[2] && !m[3]) || !+m[1] || +m[1] > 12 || +(m[2] || 0) > 59) return 0;
    var h = +m[1] % 12 + (/am/i.test(m[3] || "") ? 0 : 12), day = bizDay(tms(x.createdAt) || Date.now()); return tms(day + " " + ("0" + h).slice(-2) + ":" + (m[2] || "00") + ":00"); }
  /* v763 (Majid, 25 Dec: "counter payment closes faster than delivery"). 9 weeks of bills: counter paid after 6 min (middle), delivery 45; with nothing
     typed 93 % within 2 min. So nothing typed, 200 rupees or more and still unpaid after 20 min = ask (about once a week). */
  function slowPay(x){ var n = String((x && x.remarks) || "").trim(), t = tms(x && x.createdAt), a = Date.now() - t; return !!x && x.kind !== "dine" && x.kind !== "delivery" && !gone(x) && unpaid(x) && (!n || n === "null") && !!t && a > 20 * 60e3 && a < 3 * 3600e3; }
  /* marked delivery by the cashier, but paid within 15 min and no rider has it (Majid, 26 Dec: "check properly if it is a counter order"). 820 deliveries: 10 % are paid that fast,
     counter orders 87 %. So the customer has probably taken it: ask, never hide it by itself. His answer stays on this phone for the day. */
  function quickPaid(k){ var b = S.bills[k], r = S.mine[k], a = b && tms(b.createdAt), z = b && tms(b.settledAt); return !!b && !unpaid(b) && !!a && !!z && z - a >= 0 && z - a < 15 * 60e3 && !(r && r.st) && isDelivery(S.kinds[k] || b) && !wantAt(b); }
  function skipped(k){ var x = S.skip; if(!x || x.day !== S.day){ try{ x = JSON.parse(LS.getItem("hayat-rider-skip") || "{}"); }catch(e){ x = {}; } if(x.day !== S.day) x = { day: S.day, k: {} }; S.skip = x; } return !!x.k[k]; }
  function askDl(k){ var x = S.kinds[k], b = S.bills[k]; return !!b && slowPay(x || b) && amount(b) >= 200; }
  /* an order that was asked about ("Delivery?") and then paid at the counter does not just vanish: one line says what happened, for 15 minutes (Majid, 26 Dec) */
  function askEnd(){ var A = S.asked || {}, now = Date.now(); return Object.keys(A).filter(function(k){ var x = S.kinds[k], a = A[k]; if(!x || isDelivery(x) || S.extra[k] || (S.mine[k] && S.mine[k].st)) return false; if(!a.end && (gone(x) || !unpaid(x))) a.end = now; return a.end && now - a.end < 15 * 60e3; }).map(function(k){ return '<div class="rtnote">' + esc(A[k].nm) + (gone(S.kinds[k]) ? " was cancelled." : " was paid at the counter. Not a delivery.") + '</div>'; }).join(""); }
  /* the customer's number, when the cashier typed it in the note */
  /* how an order is named: the token, printed big on the paper bill; the KOT only when there is no token */
  function oname(b, k){ return b && b.token ? "Token " + b.token : "KOT " + ((b && b.kot) || String(k).slice(1)); }
  function notePhone(x){ var m = /(?:^|\D)([6-9]\d{9})(?!\d)/.exec(String((x && x.remarks) || "").replace(/[\s-](?=\d)/g, "")); return m ? m[1] : ""; }
  function unpaid(x){ return String(x && x.status || "") !== "settled"; }
  function parcels(){ return Object.keys(S.kinds).filter(function(k){ var x = S.kinds[k], n = String(x.remarks || "").trim(), t = tms(x.createdAt);
      return x.kind !== "dine" && x.kind !== "staff" && !gone(x) && !isDelivery(x) && !S.extra[k] && !(S.mine[k] && S.mine[k].st) && t && (Date.now() - t < 3 * 3600e3 || (unpaid(x) && !/^[a-z]{2,14}$/i.test(n)) || Math.abs(Date.now() - (wantAt(x) || 0)) < 3 * 3600e3) && (!n || n === "null" || ORDERW.test(n) || /\d/.test(n)); })
    .sort(function(a, b){ var A = S.kinds[a], B = S.kinds[b]; return Math.max(tms(B.createdAt), tms((S.park[b] || {}).dueAt) || 0) - Math.max(tms(A.createdAt), tms((S.park[a] || {}).dueAt) || 0); }).slice(0, 10); }
  function loadParcels(){ var need = parcels().filter(function(k){ return !(S.park[k] && S.park[k].ver === S.kinds[k].ver); }); if(!need.length || !S.day) return;
    var paths = []; need.forEach(function(k){ DETAIL.forEach(function(f){ paths.push("records." + k + "." + f); }); });
    getMasked(S.day, paths).then(function(d){ var r = (d && d.records) || {}; need.forEach(function(k){ if(r[k]) S.park[k] = r[k]; }); softPaint(); }).catch(function(){}); }
  function parcelBox(){
    if(!S.ask) return "";   /* the button stands at the top right (Majid, 27 Dec: "find order shall be on top right") */
    var L = parcels();
    return '<div class="rtask"><b>Which order do you have?</b>' + (L.length ? L.map(function(k){ var b = S.park[k] || {}, x = S.kinds[k];
      return '<div class="rtdrow"><div class="rtdl"><b>' + (x.token ? 'Token ' + esc(x.token) : 'KOT ' + k.slice(1)) + '</b>' + (x.token ? ' <small style="display:inline">KOT ' + k.slice(1) + '</small>' : "") + ' \u00b7 ' + hm(tms(x.createdAt)) + (wantAt(x) ? ' \u00b7 <b>for ' + hm(wantAt(x)) + '</b>' : "") + '<br><small>' + (b.items ? esc(billItems(b)) + ' \u00b7 ' + rs(amount(b)) + (unpaid(x) ? ' \u00b7 <b>\u23f3 not paid, collect</b>' : ' \u00b7 paid') : "Loading\u2026") + '</small></div><div class="rtdb"><button class="rtbtn pri" data-rt="mine" data-k="' + k + '">This one</button></div></div>'; }).join("") : '<small>No other parcel now.</small>') +
      '<div class="rtnum in"><input class="rtin" id="rtKot" inputmode="numeric" autocomplete="off" maxlength="5" placeholder="or type the token number" value="' + esc(S.kotv || "") + '"><button class="rtbtn" data-rt="kotgo">Add</button></div><button class="rtlink" data-rt="kot">close</button></div>';
  }
  function addKot(v){
    var n = +String(v || "").replace(/\D/g, ""), k = "k" + n, x = S.kinds[k];   /* the paper shows the token big and the KOT small: either one works */
    if(!x || n > 999){ var tk = Object.keys(S.kinds).filter(function(z){ return +S.kinds[z].token === n; })[0]; if(tk){ k = tk; x = S.kinds[k]; } }
    if(!n){ toast("Type the token number or KOT number"); return; }
    if(!x || gone(x)){ toast("Number " + n + " is not found today. Wait one minute and try again."); return; }
    if(x.kind === "dine"){ toast(oname(x, k) + " is a table order"); return; }
    if(isDelivery(x)){ S.ask = 0; paint(); toast(oname(x, k) + " is already on your list"); return; }
    S.extra[k] = 1; save("hayat-rider-extra", JSON.stringify({ day: S.day, k: S.extra })); S.ask = 0; S.kotv = ""; if(S.park[k]) S.bills[k] = S.park[k]; toast(oname(x, k) + " added"); paint(); refresh();
  }

  async function loadMine(){
    if(!S.tok) return;
    var j = await api("/rider/today?day=" + S.day);
    if(j._s === 401){ S.tok = ""; save("hayat-rider-tok", ""); setTimeout(autoStart, 0); return; }
    if(j._s === 403){ S.err = j.why || "This phone was switched off by the office."; return; }
    if(!S.pushTry){ S.pushTry = 1; setTimeout(pushLoad, 800); }
    S.canOut = !!j.out;   /* an older server has no "out" state: then every order keeps the Delivered button, as before */
    if(j.me){ S.me = j.me.id; S.name = j.me.name; save("hayat-rider-name", S.name); save("hayat-rider-id", S.me); }
    var m = {}; (j.rows || []).forEach(function(r){ m[r.k] = r; }); S.mine = m; overlay();
    /* bills the rider touched but which fell out of the list (yesterday's are not loaded) */
    var miss = Object.keys(m).filter(function(k){ return !S.bills[k]; });
    if(miss.length && S.upd){
      var paths = []; miss.forEach(function(k){ DETAIL.forEach(function(f){ paths.push("records." + k + "." + f); }); });
      try{ var dd = await getMasked(S.day, paths), r2 = (dd && dd.records) || {}; miss.forEach(function(k){ if(r2[k]) S.bills[k] = r2[k]; }); }catch(e){}
    }
  }

  /* today's list stays on this phone: opened again at a door without signal it shows his orders, not "No delivery now" */
  function keepDay(){ try{ LS.setItem("hayat-rider-day", JSON.stringify({ day: S.day, upd: S.upd, count: S.count, kinds: S.kinds, bills: S.bills, mine: S.mine, at: S.at, door: S.door })); }catch(e){ try{ LS.removeItem("hayat-rider-day"); }catch(x){} } }
  function lastDay(){ try{ var x = JSON.parse(LS.getItem("hayat-rider-day") || "null"); if(!x) return; if(x.day !== bizDay()){ LS.removeItem("hayat-rider-day"); return; } S.day = x.day; S.kinds = x.kinds || {}; S.bills = x.bills || {}; S.mine = x.mine || {}; S.door = x.door || null; S.at = x.at || 0; S.first = false; var ex = JSON.parse(LS.getItem("hayat-rider-extra") || "{}"); if(ex.day === S.day) S.extra = ex.k || {};   /* orders he added himself stay his */ overlay(); }catch(e){} }
  var timer = 0, running = false;
  async function refresh(force){
    if(running) return; running = true;
    try{
      await loadDay(); S.err = S.err === "net" ? "" : S.err;
      await loadMine(); await doorLoad();
      S.at = Date.now(); keepDay();
    }catch(e){ S.err = "net"; }
    running = false; S.first = false;
    softPaint(); suggest();
    clearTimeout(timer);
    if(document.visibilityState === "visible") timer = setTimeout(refresh, POLL);
  }
  S.openAt = Date.now(); setTimeout(function(){ if(S.tok) loadPast(dayBack(1)).then(softPaint); }, 3000);
  document.addEventListener("visibilitychange", function(){ var v = document.visibilityState === "visible"; if(!v) S.hidAt = Date.now(); else if(Date.now() - (S.hidAt || 0) > 10 * 60e3) S.openAt = Date.now(); if(v && S.tok){ flush(); refresh(); } else clearTimeout(timer); });

  /* ---------- a beep for a new order (only after the first tap: phones block sound before) ---------- */
  var AC = null;
  document.addEventListener("pointerdown", function(){ try{ if(!AC) AC = new (window.AudioContext || window.webkitAudioContext)(); if(AC.state === "suspended") AC.resume(); }catch(e){} }, { passive: true });
  function ding(){
    try{ if(navigator.vibrate) navigator.vibrate([120, 80, 120]); }catch(e){}
    try{ if(!AC) return; [880, 1175].forEach(function(f, n){ var o = AC.createOscillator(), g = AC.createGain(); o.frequency.value = f; o.connect(g); g.connect(AC.destination);
      var t = AC.currentTime + n * 0.18; g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.25, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16); o.start(t); o.stop(t + 0.17); }); }catch(e){}
    toast("New delivery order");
  }

  /* ---------- location: only at Delivered (v771) ----------
     Majid, 25 Dec: "location will be captured only when he clicks delivered, not otherwise, can we prove him that" and "that popup shall come only
     when he marks delivered". So the GPS is off at every other moment (the phone's own location sign shows it), nothing asks when the page opens,
     and "Today on the map" shows him every place that was saved. Before (v720) the GPS ran all the time an order was waiting. */
  function fix(maxMs, good){
    return new Promise(function(done){
      if(!navigator.geolocation) return done({ err: "none" });
      var best = null, id = null, err = "", t = setTimeout(end, maxMs), over = 0;
      function end(){ if(over) return; over = 1; try{ if(id != null) navigator.geolocation.clearWatch(id); }catch(e){} clearTimeout(t); done(best || { err: err || "slow" }); }
      try{
        id = navigator.geolocation.watchPosition(function(p){
          var c = p.coords; if(!best || c.accuracy < best.acc) best = { lat: c.latitude, lng: c.longitude, acc: Math.round(c.accuracy) };
          if(c.accuracy <= good) end();
        }, function(e){ err = e && e.code === 1 ? "blocked" : e && e.code === 2 ? "off" : "slow"; if(err === "blocked") end(); else if(err === "off") setTimeout(end, 2500); },   /* location is off in the phone: do not leave him waiting */
        { enableHighAccuracy: true, maximumAge: 0, timeout: maxMs });
      }catch(e){ done({ err: "none" }); }
    });
  }
  /* the phone's standing answer; reading it asks nothing and starts no GPS */
  function geoPerm(){ try{ return navigator.permissions.query({ name: "geolocation" }).then(function(p){ if(!S.permOn){ S.permOn = 1; p.onchange = function(){ S.perm = p.state; if(p.state === "granted" && S.sheet) askLoc(); else { geoTell(); softPaint(); } }; } return S.perm = p.state; }, function(){ return ""; }); }catch(e){ return Promise.resolve(""); } }
  /* where he stands now: one good reading in up to 15 s, a rougher one in 25 s more */
  async function spot(){
    var t0 = Date.now(), f = await fix(15000, 30), fast = Date.now() - t0 < 600, p = await geoPerm();   /* a "no" faster than a finger = the phone itself refuses, nobody was asked */
    if(f.err === "slow") f = await fix(25000, 80);
    S.geo = f.lat != null ? (f.acc > ROUGH ? "rough" : "ok") : f.err === "blocked" ? (p === "prompt" && !fast ? "closed" : "blocked") : f.err;
    geoTell(); return f;
  }
  /* what this phone answered, without any name or place, so it can be seen from far when spots are missing */
  function geoTell(){ var g = S.geo || S.perm || "?"; if(!S.me || g === S.geoSaid) return; S.geoSaid = g; var u = navigator.userAgent, f = { at: { integerValue: String(Date.now()) }, geo: { stringValue: g }, perm: { stringValue: S.perm || "" }, app: { booleanValue: inApp() }, page: { stringValue: document.lastModified }, phone: { stringValue: ((/Android [\d.]+|OS \d+/.exec(u) || [""])[0] + " " + (/(SamsungBrowser|OPR|EdgA|CriOS|Chrome|Version)\/\d+/.exec(u) || [""])[0] + (/; wv\)|FBAN|WhatsApp/.test(u) ? " inside another app" : "")).trim() } };
    try{ fetch(FSB + "/" + DOCROOT + "/rider_phone/" + S.me + "?key=" + (FB.apiKey || ""), { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fields: f }) }).catch(function(){}); }catch(e){} }
  function inApp(){ try{ return !!(navigator.standalone || matchMedia("(display-mode: standalone)").matches); }catch(e){ return false; } }
  /* the place could not be saved: one sheet after Delivered with the way to turn it on. "Not now" keeps it away for 20 minutes. */
  /* Majid, 26 Dec: "we need places to identify where our customers are coming from". No spot from the phone: he taps the name of the place. The three he uses
     most come first, then the nearest. The place question comes after every such delivery; the steps to turn Location on stay away for 20 min after "Not now". */
  var PL = window.HAYAT_PLACES || { L: [], AREA: 3000, PICK: 151, SURE: 152, NEAR: .4, doubt: function(){ return false; } };
  function plUse(){ try{ return JSON.parse(LS.getItem("hayat-rider-places") || "{}"); }catch(e){ return {}; } }
  function plList(){ var U = plUse(), H = PL.L[0], top = PL.L.filter(function(p){ return p !== H && U[p[0]]; }).sort(function(a, b){ return U[b[0]] - U[a[0]]; }).slice(0, 3), rest = PL.L.filter(function(p){ return p !== H && top.indexOf(p) < 0; }).sort(function(a, b){ return km(SHOP, { lat: a[1], lng: a[2] }) - km(SHOP, { lat: b[1], lng: b[2] }); }); var L = top.concat(rest); if(H) L.splice(10, 0, H); return L; }
  /* v877 (Majid, 31 Dec: "if the rider updates from within the Hayat premises give options, areas or select on map"): with Location blocked the phone cannot tell that he stands in the shop, and the shop's own
     village was the first and easiest tap. It is no longer first, and it asks once more: the map, the places next to it, or "only that much is known" */
  function isHome(r, k){ if(!r || !r.loc || !PL.L.length) return false; if(r.v) return r.v === PL.L[0][0]; var o = r.lat != null ? r : spots().filter(function(x){ return x.k === k; })[0]; return !!o && (+r.acc === PL.AREA || !!o.a) && km(SHOP, { lat: +o.lat, lng: +o.lng }) < .3; }   /* the server may give the place only to the phone that saved it */
  function homeSheet(){ var n = PL.L[0][0], b = (S.sheet.day === S.day ? S.bills : (S.past[S.sheet.day] || {}).bills || {})[S.sheet.k] || {}; return '<div class="rtsw"><div class="rtsh"><b>Where in ' + esc(n) + '?</b><p>' + (b.token ? "Token " + esc(b.token) + ". " : "") + 'The shop is in ' + esc(n) + ' too. Show the customer\u2019s house.</p><button class="rtdone" data-rt="mappick">' + ic("pin") + 'Show the house on the map</button><b class="rtor">Or is it one of these, close by?</b><div class="rtpls">' + PL.L.slice(1).sort(function(a, b){ return a[3] - b[3]; }).slice(0, 6).map(function(p){ return '<button class="rtbtn" data-rt="plc" data-n="' + esc(p[0]) + '">' + esc(p[0]) + '</button>'; }).join("") + '</div><div class="rtshf"><button class="rtlink" data-rt="plhome">Only ' + esc(n) + ' is known</button><button class="rtlink" style="white-space:nowrap" data-rt="geono">Not now</button></div></div></div>'; }
  /* v828 (Majid, 27 Dec: "can we on app request to unblock when he taps the location, also give him options on map where he actually delivered if he prefers to keep it blocked").
     1 Chrome's own location button (<geolocation>, Chrome 144 and newer): a page may not ask again after a "Block", this button may: one tap, then Allow. Only while the phone says blocked.
     2 He shows the house on a map: the pin stands still, he moves the map under it. Works with Location off. Saved with the accuracy PL.PICK, so it is known as shown by hand. */
  var GEOBTN = typeof window.HTMLGeolocationElement === "function";
  function geoBtn(){ return GEOBTN && !S.geoHelp && S.geo === "blocked" && Date.now() > (S.noGeo || 0) ? '<div class="rtgeo"><geolocation accuracymode="precise" data-rtgeo></geolocation><small>Tap it, then <b>Allow</b>. The place is saved by itself after that. <button class="rtlink" data-rt="geohelp">Nothing happens?</button></small></div>' : ""; }
  document.addEventListener("location", function(e){ var g = e.target; if(!g || !g.matches || !g.matches("[data-rtgeo]") || g.used || !g.position) return; g.used = 1; S.geo = "ok"; S.perm = "granted"; askLoc(); }, true);
  document.addEventListener("promptdismiss", function(e){ if(e.target && e.target.matches && e.target.matches("[data-rtgeo]")) geoTell(); }, true);
  var PM1 = null;
  function mapPick(day, k){ if(PM1) return; var r = (day === S.day ? S.mine : (S.past[day] || {}).mine || {})[k] || {}, own = spots().filter(function(x){ return x.k === k; })[0], at = own || (r.lat != null ? r : null), b = S.bills[k] || {}, el = document.createElement("div"); el.className = "rtmap rtpick"; el.id = "rtpick";
    el.innerHTML = '<div class="rtmh"><b>Where was it?</b><span>' + esc(oname(b, k)) + '</span><button class="rtbtn" type="button" data-pk="x" aria-label="Close the map">' + ic("x") + '</button></div><div class="rtpkv">' + plList().map(function(p){ return '<button type="button" data-pk="v" data-n="' + esc(p[0]) + '">' + esc(p[0]) + '</button>'; }).join("") + '</div><div class="rtpkm"><div class="rtmm"><p class="rtempty">Opening the map\u2026</p></div><i class="rtpkp">' + ic("pin") + '</i></div><div class="rtpkf"><small data-pkd>Move the map until the pin is on the house.</small><button type="button" class="rtdone" data-pk="ok" disabled>' + ic("check") + 'Save this place</button><button type="button" class="rtbtn" data-pk="yes" hidden>Yes, the house is here</button></div>';
    document.body.appendChild(el); document.body.style.overflow = "hidden"; PM1 = { el: el, day: day, k: k, moved: 0 }; try{ history.pushState({ rtpick: 1 }, ""); }catch(e){}
    el.onclick = function(e){ var t = e.target.closest("[data-pk]"), a = t && t.dataset.pk, m = PM1 && PM1.m; if(!a) return; if(a === "x"){ pickBack(); return; } if(a === "v"){ var p = PL.L.filter(function(x){ return x[0] === t.dataset.n; })[0]; el.querySelectorAll("[data-pk=v]").forEach(function(z){ z.classList.toggle("on", z === t); }); if(m && p) m.setView([p[1], p[2]], 16, { animate: false }); if(PM1){ PM1.v = p === PL.L[0] ? null : p; pickSay(); } return; }
      /* v861 (Majid, 29 Dec: "too close, 200 or 400 m from the shop: inform the rider to be accurate, avoid giving a wrong location"): 7 of the first 16 places shown by hand lay within 400 m of the shop, the pin had hardly been moved.
         A pin that still stands on a village he tapped is saved as the village. One close to the shop is asked about once and saved only after "yes" */
      if((a === "ok" || a === "yes") && m){ var c = m.getCenter(), z = PM1, d = km(SHOP, c); if(((z.day === S.day && untapped(z.k)) || noTap(z.day, z.k)) && !(d < PL.NEAR && a === "ok" && !z.v)) push(doneLate(z.day, z.k)); if(z.v){ z.v = PL.L.filter(function(x){ return x[0] === z.v[0]; })[0]; push({ day: z.day, k: z.k, act: "loc", lat: z.v[1], lng: z.v[2], acc: PL.AREA }); keepSpot(z.k, z.day, { lat: z.v[1], lng: z.v[2], a: 1 }); toast("Saved: " + z.v[0]); }
        else if(d < PL.NEAR && a === "ok"){ z.ask = 1; pickSay(); return; }
        else { push({ day: z.day, k: z.k, act: "loc", lat: +c.lat.toFixed(6), lng: +c.lng.toFixed(6), acc: d < PL.NEAR ? PL.SURE : PL.PICK }); keepSpot(z.k, z.day, { lat: c.lat, lng: c.lng }); toast("Place saved"); }
        pickBack(); shutSheet(); if(S.last) mark(S.last.ks); paint(); } };
    loadLF().then(function(LF){ if(!PM1) return; var box = el.querySelector(".rtmm"); box.innerHTML = ""; var m = PM1.m = LF.map(box, { zoomControl: true, attributionControl: true, minZoom: 11 }).setView(at ? [+at.lat, +at.lng] : [SHOP.lat, SHOP.lng], at ? 16 : 15); m.attributionControl.setPrefix(""); LF.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 19, attribution: "\u00a9 OpenStreetMap" }).addTo(m);
      LF.marker([SHOP.lat, SHOP.lng], { icon: LF.divIcon({ className: "rtpin shop", html: '<img src="assets/icon-192.png" alt="Hayat">', iconSize: [34, 34] }), interactive: false }).addTo(m); PL.names && PL.names(LF, m, {}, {}, []);
      m.on("movestart", function(){ el.classList.add("mv"); }); m.on("moveend", function(){ el.classList.remove("mv"); if(PM1){ PM1.moved = 1; PM1.ask = 0; pickSay(); } el.querySelector("[data-pk=ok]").disabled = false; }); m.on("dragstart", function(){ if(PM1) PM1.v = null; }); }, function(){ if(PM1) el.querySelector(".rtmm").innerHTML = '<p class="rtempty">The map needs internet. Tap the name of the place instead.</p>'; }); }
  function mOf(d){ return d < 1 ? Math.max(10, Math.round(d * 100) * 10) + " m" : d.toFixed(1) + " km"; }
  function pickSay(){ if(!PM1 || !PM1.m) return; var d = km(SHOP, PM1.m.getCenter()), q = PM1.ask, e = PM1.el, near = d < PL.NEAR && !PM1.v; e.querySelector(".rtpkf").classList.toggle("ask", !!near); e.querySelector("[data-pkd]").innerHTML = near ? "<b>Only " + mOf(d) + " from the shop.</b> " + (q ? "Is the customer\u2019s house really here?" : "Move the map to the customer\u2019s house.") : PM1.v ? "Saves the village only. Move the map to the house if you can." : mOf(d) + " from the shop"; e.querySelector("[data-pk=yes]").hidden = !q; e.querySelector("[data-pk=ok]").hidden = !!q; }
  function pickShut(){ if(!PM1) return; try{ if(PM1.m) PM1.m.remove(); }catch(e){} PM1.el.remove(); PM1 = null; if(!MAP) document.body.style.overflow = ""; }
  function pickBack(){ var h = history.state && history.state.rtpick; pickShut(); if(h) try{ S.pkBack = 1; history.back(); }catch(e){} }
  function plHtml(){ var L = plList(); if(!L.length) return ""; var all = S.sheet && S.sheet.all; return geoBtn() + '<button class="rtbtn rtpkb" data-rt="mappick">' + ic("pin") + 'Show the house on the map</button><b>Or tap the village</b><div class="rtpls">' + (all ? L : L.slice(0, 11)).map(function(p){ return '<button class="rtbtn" data-rt="plc" data-n="' + esc(p[0]) + '">' + esc(p[0]).replace(/^(\w{6,8})(param|kang|kulam)/, "$1&shy;$2") + '</button>'; }).join("") + (all ? "" : '<button class="rtbtn" data-rt="plall">More\u2026</button>') + '</div>'; }
  function plPick(n, sure){ var q = S.sheet, p = PL.L.filter(function(x){ return x[0] === n; })[0]; if(!q || !p) return; if(p === PL.L[0] && !sure){ q.home = 1; paint(); return; } if(q.day !== S.day || q.area || noTap(q.day, q.k)){ shutSheet(); areaSet(q.day, q.k, n, 1); return; } if((S.mine[q.k] || {}).st === "done"){ push({ day: q.day, k: q.k, act: "loc", lat: p[1], lng: p[2], acc: PL.AREA }); keepSpot(q.k, q.day, { lat: p[1], lng: p[2], a: 1 }); var U = plUse(); U[n] = (U[n] || 0) + 1; try{ LS.setItem("hayat-rider-places", JSON.stringify(U)); }catch(e){} toast("Saved: " + n); } shutSheet(); if(S.last) mark(S.last.ks); paint(); }
  function askSheet(day, k, at){ if(!S.sheet && (PL.L.length || (Date.now() > (S.noGeo || 0) && navigator.geolocation && S.geo !== "slow"))){ S.sheet = { day: day, k: k, at: at }; try{ history.pushState({ rtsheet: 1 }, ""); }catch(e){} } }
  function shutSheet(){ S.close = null; if(!S.sheet) return; S.sheet = null; try{ if(history.state && history.state.rtsheet) history.back(); }catch(e){} }
  function geoSheet(){
    if(!S.sheet) return ""; if(S.sheet.home) return homeSheet();
    var ios = /iphone|ipad|ipod/i.test(navigator.userAgent), g = S.geo, L = g === "blocked" ? (ios ? ["Open iPhone <b>Settings</b>", "<b>Privacy &amp; Security</b> \u203a <b>Location Services</b> \u203a <b>Safari Websites</b>", "Tap <b>While Using the App</b>"]
      : inApp() ? ["Hold your finger on the <b>app icon</b>, tap <b>App info</b> \u24d8", "Tap <b>Permissions</b> \u203a <b>Location</b>", "Tap <b>Allow only while using the app</b>"]
      : ["Tap the small sign <b>before the web address</b>, at the top", "Tap <b>Permissions</b> \u203a <b>Location</b>", "Tap <b>Allow</b>"])
      : g === "off" ? (ios ? ["Open iPhone <b>Settings</b> \u203a <b>Privacy &amp; Security</b>", "Turn on <b>Location Services</b>"] : ["Pull down from the top of the screen", "Tap <b>Location</b>"])
      : g === "rough" ? (ios ? ["Open iPhone <b>Settings</b> \u203a <b>Privacy &amp; Security</b> \u203a <b>Location Services</b> \u203a <b>Safari Websites</b>", "Turn on <b>Precise Location</b>"] : ["When the phone asks, choose <b>Precise</b>", "Tap <b>While using the app</b>"]) : null;
    var N = S.close && S.close.k === S.sheet.k && S.close.day === S.sheet.day ? S.close : null;
    if(N) return '<div class="rtsw"><div class="rtsh"><div class="rtshd odd"><span>' + ic("warn") + ' <b>You were ' + mOf(N.d) + ' from the shop</b> when you tapped Delivered. Where is the customer\u2019s house?</span></div>' + plHtml() + (N.d >= .06 ? '<button class="rtbtn rtpkb" data-rt="closeok">Yes, the house is ' + mOf(N.d) + ' from the shop</button>' : "") + '<div class="rtshf"><small>Next time tap Delivered at the customer\u2019s door.</small><button class="rtlink" data-rt="geono">Not now</button></div></div></div>';
    var l = S.last, od = l && oddTap(l);   /* the way back from a wrong tap stays in sight above the question */
    return '<div class="rtsw"><div class="rtsh">' + (l ? '<div class="rtshd' + (od ? " odd" : "") + '"><span>' + lastText(l) + '</span><button class="rtbtn" data-rt="undolast">Undo</button></div>' : "") + plHtml() + (geoBtn() || Date.now() <= (S.noGeo || 0) || !navigator.geolocation || g === "slow" ? '<div class="rtshf"><small>So we know where our customers live.</small><button class="rtlink" data-rt="geono">Not now</button></div></div></div>' : '<b>' + (g === "off" ? "Turn on Location to save this place" : "Save this place for next time?") + '</b>' + (L ? "<ol>" + L.map(function(x){ return "<li>" + x + "</li>"; }).join("") + "</ol>" : "<p>When the phone asks, tap <b>Allow</b>.</p>") +
      '<button class="rtdone" data-rt="geo"' + (S.geoBusy ? " disabled" : "") + '>' + (S.geoBusy ? "One moment\u2026" : L ? "I did it" : ic("pin") + "Save this place") + '</button><div class="rtshf"><small>Used only when you tap Delivered.</small><button class="rtlink" data-rt="geono">Not now</button></div></div></div>');
  }
  async function askLoc(){
    var q = S.sheet; if(S.geoBusy || !q) return; S.geoBusy = 1; paint(); var f = await spot(); S.geoBusy = 0;
    if(f.lat != null && S.geo === "ok"){ var late = Date.now() - q.at, did = late < 5 * 60e3 && (S.mine[q.k] || {}).st === "done"; if(did) saved(q.day, q.k, f, late > 60e3);   /* allowed minutes later: he may be at the next door */
      if(did && S.close){ paint(); return; }
      shutSheet(); toast(did && late <= 60e3 ? "Place saved" : "Location is on for the next delivery"); if(S.last) mark(S.last.ks); }
    paint();
  }
  /* today's places for the map: kept on this phone, and what the server gives: the village a rider tapped (any rider phone), an exact spot only to the
     phone that saved it or one the owner approved */
  function spots(){ var x = null; try{ x = JSON.parse(LS.getItem("hayat-rider-spots") || "null"); }catch(e){} return x && x.day === bizDay() ? x.L.filter(function(z){ return (S.mine[z.k] || {}).st === "done" && km(SHOP, z) < 60; }) : []; }
  /* v872: a phone this far from the shop is not at a customer's door. No place is saved, and the tap itself is asked about */
  var FAR = 60;
  function farAsk(k, d){ var b = S.bills[k] || {}, w = document.getElementById("rtfar"); if(w) w.remove(); w = document.createElement("div"); w.id = "rtfar"; w.className = "rtsw"; w.innerHTML = '<div class="rtsh"><b>Was ' + esc(oname(b, k)) + ' delivered?</b><p>This phone is ' + Math.round(d).toLocaleString("en-IN") + ' km from the shop, so no place is saved.</p><button class="rtdone" data-far="no">No, put it back</button><div class="rtshf"><button class="rtlink" data-far="yes">Yes, it was delivered</button></div></div>'; document.body.appendChild(w);
    w.addEventListener("click", function(e){ var t = e.target.closest("[data-far]"); if(!t) return; w.remove(); if(t.dataset.far === "no" && (S.mine[k] || {}).st === "done"){ S.last = null; undo(k, !!(S.wasOut && S.wasOut[k])); } paint(); }); }
  function saved(day, k, f, late){ if(km(SHOP, f) > FAR) return; var s = spotOf(f, late), d = km(SHOP, f); S.close = d < PL.NEAR ? { day: day, k: k, d: d, f: { lat: f.lat, lng: f.lng, acc: Math.round(f.acc) } } : null; push(Object.assign({ day: day, k: k, act: "loc" }, s)); if(s.acc < ROUGH && day === bizDay()){ keepSpot(k, day, { lat: f.lat, lng: f.lng }); } }
  function keepSpot(k, day, o){ if(day !== bizDay()) return; var L = spots().filter(function(x){ return x.k !== k; }); L.push(Object.assign({ k: k, t: Date.now() }, o)); save("hayat-rider-spots", JSON.stringify({ day: day, L: L })); }
  /* C = the day on the screen (cx). On an earlier day the server gives only the village of a spot (v), so the pin stands in the middle of it */
  function stops(C){ C = C || { day: S.day, bills: S.bills, mine: S.mine }; var own = {}, P = [], N = []; if(C.day === S.day) spots().forEach(function(x){ own[x.k] = x; }); Object.keys(C.mine).forEach(function(k){ var r = C.mine[k]; if(!r || r.st !== "done") return; var b = C.bills[k] || {}, vp = r.v ? PL.L.filter(function(p){ return p[0] === r.v; })[0] : null, x = own[k] || (vp ? { lat: vp[1], lng: vp[2], a: true } : null) || (r.lat != null ? { lat: +r.lat, lng: +r.lng, a: +r.acc === PL.AREA } : null), w = !!x && !x.a && PL.doubt(r), o = { k: k, t: r.dat || 0, nm: b.token ? "#" + b.token : "KOT " + (r.kot || k.slice(1)) }; if(x) P.push(Object.assign(o, { lat: x.lat, lng: x.lng, a: x.a, w: w, t: o.t || x.t })); else N.push(o); });
    /* v872 ("on map shows just 2"): what is still to deliver stands on it too, where this customer lived last time; the rest is named under the map with the reason */
    var O = [], W = []; if(C.day === S.day) Object.keys(C.bills).forEach(function(k){ var b = C.bills[k], r = C.mine[k] || {}; if(!b || gone(b) || r.st === "done" || skipped(k) || finished(b) || !(isDelivery(S.kinds[k] || b) || r.st || S.extra[k])) return; var l = r.num && S.look[r.num], vp = l && !l.loc && l.area ? PL.L.filter(function(p){ return p[0] === l.area; })[0] : null, x = l && l.loc ? { lat: +l.loc.lat, lng: +l.loc.lng } : vp ? { lat: vp[1], lng: vp[2], a: true } : null, o = { k: k, t: 0, o: 1, nm: b.token ? "#" + b.token : "KOT " + (b.kot || k.slice(1)) }; if(x) O.push(Object.assign(o, x)); else W.push(o); });
    var U = Object.keys(C.bills).filter(function(k){ return noTap(C.day, k) || (C.day === S.day && untapped(k)); }).map(function(k){ var b = C.bills[k]; return { k: k, nm: b.token ? "#" + b.token : "KOT " + (b.kot || k.slice(1)) }; });
    return { P: P.sort(function(a, b){ return a.t - b.t; }), N: N, O: O, W: W, U: U }; }
  /* the ride: from the shop by road and back again (places.js road) */
  function ride(x){ return PL.road ? 2 * PL.road(x.lat, x.lng) : 0; }
  /* v845 (Majid, 28 Dec: "distance is not shown for few, why??"): a place where only the village is known has its distance too, and so has a group (its average, as he asked an hour later) */
  function kmOf(L){ if(L.every(function(x){ return x.a && ride(x) < 1; })) return "house not known"; var D = L.map(ride), s = D.reduce(function(n, d){ return n + d; }, 0) / D.length; return s < 1 ? "avg under 1 km" : "avg " + s.toFixed(1).replace(/\.0$/, "") + " km"; }   /* a group: the average of its places */
  function kmTo(x){ var d = ride(x); return d < 1 ? (x.a ? "house not known" : "close by") : (x.a ? "~" : "") + d.toFixed(1) + " km"; }
  function rode(C){ return Math.round(stops(C).P.reduce(function(n, x){ return n + ride(x); }, 0)); }

  /* ---------- today on the map: his stops, and himself as a blue dot that is neither sent nor kept ---------- */
  var MAP = null;
  var LFX = null;   /* this page keeps its language code in window.L, the same name the map library takes: give it back */
  function loadLF(){ return LFX ? Promise.resolve(LFX) : new Promise(function(ok, no){ var B = ["https://unpkg.com/leaflet@1.9.4/dist/", "https://cdn.jsdelivr.net/npm/leaflet@1.9.4/dist/"], i = 0, was = window.L, css = document.createElement("link"); css.rel = "stylesheet"; css.href = B[0] + "leaflet.css"; document.head.appendChild(css);
    (function go(){ if(i >= B.length) return no(); var x = document.createElement("script"); x.src = B[i] + "leaflet.js"; x.onload = function(){ LFX = window.L; window.L = was; ok(LFX); }; x.onerror = function(){ i++; if(B[i]) css.href = B[i] + "leaflet.css"; go(); }; document.head.appendChild(x); })(); }); }
  function openMap(){
    if(MAP) return; var C = cx(), Z = stops(C), P0 = Z.P, L0 = P0.concat(Z.O), n = L0.length, miss = Z.N.length, tot = n + miss + Z.W.length + Z.U.length, far = Z.N.filter(function(x){ return (C.mine[x.k] || {}).loc; }), none = Z.N.filter(function(x){ return far.indexOf(x) < 0; }), nms = function(L){ return esc(L.slice(0, 6).map(function(x){ return x.nm; }).join(", ")) + (L.length > 6 ? " \u2026" : ""); }, el = document.createElement("div"); el.className = "rtmap"; el.id = "rtmap";
    el.innerHTML = '<div class="rtmh"><b>' + dayName(C.day) + '</b><span>' + (n ? n + (tot > n ? " of " + tot : "") + (tot > 1 ? " places" : " place") : "No place saved yet") + (rode(C) ? " \u00b7 about " + rode(C) + " km" : "") + '</span>' + (P0.length && window.Film ? '<button class="rtbtn" type="button" data-film aria-label="Send the map as a video">' + Film.ICON + '</button>' : "") + '<button class="rtbtn" type="button" data-shut aria-label="Close the map">' + ic("x") + '</button></div><div class="rtmm"><p class="rtempty">Opening the map\u2026</p></div><div class="rtmf">' + (P0.some(function(x){ return !x.a && !x.w; }) ? '<span><i class="p"></i>the house</span>' : "") + (n ? '<span>km = by road, there and back</span>' : "") + (L0.some(function(x){ return x.a; }) ? '<span><i class="v"></i>only the village is known, not the house</span>' : "") + (L0.some(function(x){ return x.w; }) ? '<span><i class="w"></i>very close to the shop, please check</span>' : "") + (Z.O.length ? '<span><i class="o"></i>to deliver, place of last time</span>' : "") + (Z.W.length ? '<span>To deliver, place not known: ' + nms(Z.W) + '</span>' : "") + (far.length ? '<span>Place saved, seen only on the rider\u2019s own phone: ' + nms(far) + '</span>' : "") + (none.length ? '<span>Delivered, no place saved: ' + nms(none) + '</span>' : "") + (Z.U.length ? '<span class="no">' + Z.U.length + (Z.U.length > 1 ? " have" : " has") + ' no place, Delivered was not tapped: ' + esc(Z.U.map(function(x){ return x.nm; }).join(", ")) + '</span>' : "") + '<span class="me" hidden><i class="u"></i>you, only on this phone</span></div>';
    document.body.appendChild(el); document.body.style.overflow = "hidden"; MAP = { el: el, id: null }; try{ history.pushState({ rtmap: 1 }, ""); }catch(e){}
    /* v846 (Majid, 28 Dec): the same map as a small film for WhatsApp. No names, no numbers, no order tokens in it */
    var fb = el.querySelector("[data-film]"); if(fb) fb.onclick = function(){ var nearV = function(x){ var b = "", d = 3; PL.L.forEach(function(p){ var k = km({ lat: p[1], lng: p[2] }, x); if(k < d){ d = k; b = p[0]; } }); return b; }; Film.prep().then(function(){ Film.open({ title: "Deliveries", day: dayName(C.day), name: "hayat-deliveries-" + C.day, scenes: [Object.assign({ id: "map" }, Film.map({ shop: SHOP, none: miss + Z.U.length, title: "Where we delivered", sub: dayName(C.day), stops: P0.map(function(x){ return { lat: x.lat, lng: x.lng, area: !!x.a, amt: amount(C.bills[x.k] || {}) || 0, v: nearV(x), km: ride(x) / 2 }; }) }))] }); }); };
    el.querySelector("[data-shut]").onclick = function(){ if(history.state && history.state.rtmap) history.back(); else closeMap(); };
    loadLF().then(function(LF){ if(!MAP) return; var box = el.querySelector(".rtmm"); box.innerHTML = ""; var m = MAP.m = LF.map(box, { zoomControl: false, attributionControl: true, zoomSnap: .5, minZoom: 9 }).setView([SHOP.lat, SHOP.lng], 14); m.attributionControl.setPrefix("");
      LF.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", { maxZoom: 18, attribution: "\u00a9 OpenStreetMap" }).addTo(m);
      LF.marker([SHOP.lat, SHOP.lng], { icon: LF.divIcon({ className: "rtpin shop", html: '<img src="assets/icon-192.png" alt="Hayat">', iconSize: [42, 42] }), zIndexOffset: 500 }).addTo(m);
      var on = {}; L0.forEach(function(x){ if(x.a){ PL.L.forEach(function(p){ if(p[1] === x.lat && p[2] === x.lng) on[p[0]] = 1; }); } });
      if(n) m.fitBounds(L0.map(function(x){ return [x.lat, x.lng]; }).concat([[SHOP.lat, SHOP.lng]]), { padding: [36, 60], maxZoom: 15, animate: false });
      var small = n > 12;
      var LIST = L0.map(function(x){ var b = C.bills[x.k] || {}, r = C.mine[x.k] || {}, vn = x.a ? (PL.L.filter(function(p){ return p[1] === x.lat && p[2] === x.lng; })[0] || ["Village"])[0] : "", t0 = tms(b.createdAt), v = amount(b) ? rs(amount(b)) : "";
        return { ll: [x.lat, x.lng], n: 34, cls: "rtpin" + (x.o ? " o" : x.a ? " v" : x.w ? " w" : ""), w: small && x.a ? 150 : 112, h: small ? 40 : 56, title: x.nm, amt: amount(b), pl: vn || "", va: !!x.a, at: x, line: "<span><b>" + esc((v ? v + " \u00b7 " : "") + (x.o ? "to deliver" : noTime(b, { dat: x.t }) ? "delivered" : hm(x.t))) + "</b> \u00b7 " + esc(x.nm) + " \u00b7 " + kmTo(x) + "</span>", icon: (x.o ? "\u2022" : x.w ? "?" : "\u2713") + "<em><b>" + esc((v ? v + " \u00b7 " : "") + (x.o ? "to deliver" : noTime(b, { dat: x.t }) ? "delivered" : hm(x.t))) + "</b><br>" + esc(vn ? vn + (small ? " \u00b7 " + kmTo(x) : "") : kmTo(x)) + (small ? "" : "<br>" + esc(x.nm + (vn ? " \u00b7 " + kmTo(x) : ""))) + "</em>",
          pop: PL.bill({ head: oname(b, x.k) + (b.token ? " \u00b7 KOT " + (b.kot || x.k.slice(1)) : ""), items: (b.items || []).map(function(i){ return { n: title(i.n || ""), q: i.q, a: i.a }; }), total: amount(b), pay: how(b).replace(/<[^>]+>/g, ""), made: t0 ? hm(t0) : "", done: x.o || noTime(b, { dat: x.t }) ? "" : hm(x.t), min: t0 && !x.o && !noTime(b, { dat: x.t }) ? (x.t - t0) / 60e3 : 0, place: vn || (x.w ? "Very close to the shop. Is it right?" : "The house"), km: kmTo(x) + (ride(x) >= 1 ? " there and back" : ""), num: r.num }) }; }); PL.pins(LF, m, m, LIST, { shop: [SHOP.lat, SHOP.lng], strong: on, group: function(I){ var X = I.map(function(i){ return LIST[i]; }), t = X.reduce(function(n, x){ return n + (+x.amt || 0); }, 0), vs = {}; X.forEach(function(x){ if(x.pl) vs[x.pl] = 1; }); var V = Object.keys(vs), nm = V.length === 1 && X.every(function(x){ return x.pl; }) ? V[0] : I.length + " orders"; return { cls: "rtpin" + (X.every(function(x){ return x.va; }) ? " v" : ""), icon: I.length + "<em>" + (t ? "<b>" + esc(rs(t)) + "</b><br>" : "") + esc(nm) + "<br>" + kmOf(X.map(function(x){ return x.at; })) + "</em>", w: 112, h: 56, head: esc(nm + (nm === I.length + " orders" ? "" : " \u00b7 " + I.length + " orders")) }; }, popup: { autoPanPadding: [14, 14] } });
      if(S.perm === "granted" && navigator.geolocation){ var dot = null; MAP.id = navigator.geolocation.watchPosition(function(p){ if(!MAP) return; var at = [p.coords.latitude, p.coords.longitude]; if(dot) dot.setLatLng(at); else { dot = LF.circleMarker(at, { radius: 8, color: "#fff", weight: 3, fillColor: "#1a73e8", fillOpacity: 1 }).addTo(m); el.querySelector(".me").hidden = false; if(!n) m.setView(at, 15); } }, function(){}, { enableHighAccuracy: true, maximumAge: 10000, timeout: 30000 }); }
    }, function(){ if(MAP) el.querySelector(".rtmm").innerHTML = '<p class="rtempty">The map needs internet.</p>'; });
  }
  function closeMap(){ if(!MAP) return; if(MAP.id != null) navigator.geolocation.clearWatch(MAP.id); try{ if(MAP.m) MAP.m.remove(); }catch(e){} MAP.el.remove(); document.body.style.overflow = ""; MAP = null; }
  window.addEventListener("popstate", function(){ if(S.pkBack){ S.pkBack = 0; return; } if(PM1){ pickShut(); return; } closeMap(); qrShut(); if(S.sheet){ S.sheet = S.close = null; S.noGeo = Date.now() + 20 * 60e3; paint(); } });
  document.addEventListener("visibilitychange", function(){ if(document.hidden && MAP && MAP.id != null){ navigator.geolocation.clearWatch(MAP.id); MAP.id = null; } });
  window.__hayatBusy = function(){ return !!(S.sheet || PM1 || S.geoBusy || document.getElementById("rtqr") || document.getElementById("rtfar") || MAP || Object.keys(S.fixing).length); };   /* fresh.js waits with a new version */

  /* ---------- actions ---------- */
  /* v740: the same number box works on an earlier day; cx() = the day on the screen */
  function cx(){ var P = S.view && S.past[S.view]; return P && P.bills ? { day: S.view, bills: P.bills, mine: P.mine, sug: P.sug || {} } : { day: S.day, bills: S.bills, mine: S.mine, sug: S.sug }; }
  function billInfo(k){
    var b = cx().bills[k] || {}, it = (b.items || []).filter(function(i){ return i && i.n; });
    return { kot: b.kot || +k.slice(1), tok: b.token || 0, amt: Math.round(amount(b)), made: tms(b.createdAt),
      items: it.map(function(i){ return title(i.n) + (i.q > 1 ? " \u00d7" + i.q : ""); }).join(", ").slice(0, 280),
      kind: isDelivery(S.kinds[k] || b) ? "delivery" : (b.kind || "counter") };
  }
  /* ---------- the outbox (v720: "ensure everything is saved when marked delivered") ----------
     Every number, Delivered and spot is written on this phone FIRST (localStorage hayat-rider-q), then sent in order and removed
     only when the server says it has it. No signal at a door, a closed app or a dead battery loses nothing: it goes out on the next open. */
  function qGet(){ try{ return JSON.parse(LS.getItem("hayat-rider-q") || "[]") || []; }catch(e){ return []; } }
  function qSet(a){ try{ if(a.length) LS.setItem("hayat-rider-q", JSON.stringify(a)); else LS.removeItem("hayat-rider-q"); return true; }catch(e){ return false; } }
  function push(body){ var a = qGet(); body.q = Date.now().toString(36) + Math.random().toString(36).slice(2, 6); if(!body.t) body.t = Date.now(); a.push(body); var ok = qSet(a); if(!ok || !qGet().some(function(x){ return x.q === body.q; })){ api("/rider/save", body).then(function(j){ if(j.ok && j.row && body.day === S.day) S.mine[body.k] = j.row; else if(!j.ok) toast(j.error || "Not saved. Try again."); paint(); }, function(){ toast("No internet. Try again."); }); return ok; }   /* v759: the phone could not keep it, so it goes straight to the server */
    overlay(); flush(); return ok; }
  function overlay(){   /* what is still waiting on this phone counts as done on this phone */
    qGet().forEach(function(e){ var M = e.day === S.day ? S.mine : (S.past[e.day] || {}).mine; if(!M) return;
      var r = M[e.k] = Object.assign({ k: e.k, kot: e.kot, num: "", st: "" }, M[e.k]); r.q = 1;
      if(e.num != null) r.num = e.num;
      if(e.act === "done" || e.act === "out"){ r.st = e.act; r.dat = e.t; r.rider = S.name; r.rid = S.me; }
      if(e.act === "undo"){ r.st = ""; r.loc = 0; r.dat = null; }
      if(e.lat != null){ r.loc = 1; r.acc = e.acc; } });
  }
  var flushing = null, qTimer = 0;
  function flush(){ if(!flushing) flushing = flush0().catch(function(){}).then(function(){ flushing = null; clearTimeout(qTimer); if(qGet().length && S.tok) qTimer = setTimeout(flush, 15000); softPaint(); }); return flushing; }
  async function flush0(){
    var a; while((a = qGet()).length && S.tok){
      var e = a[0], j = await api("/rider/save", e).catch(function(){ return { _s: 0 }; });
      if(!j.ok && (!j._s || j._s >= 500 || j._s === 401 || (j._s === 403 && e.act !== "undo") || j._s === 429)) return;   /* no net / server busy / signed out: keep it */
      if(!j.ok){ try{ var bad = JSON.parse(LS.getItem("hayat-rider-bad") || "[]"); bad.push(Object.assign({ why: j.error || "" }, e)); LS.setItem("hayat-rider-bad", JSON.stringify(bad.slice(-50))); }catch(x){} }   /* refused, but never thrown away */
      if(!j.ok && e.day !== S.day && S.past[e.day]){ delete S.past[e.day]; if(S.view === e.day) setTimeout(function(){ loadPast(e.day); }, 0); }   /* show what is really stored */
      if(!j.ok) toast("KOT " + (e.kot || e.k.slice(1)) + ": " + (j.error || "not saved"));
      qSet(qGet().filter(function(x){ return x.q !== e.q; }));
      if(j.ok && e.day === S.day && j.row){ S.mine[e.k] = j.row; overlay(); keepDay(); }
      else if(j.ok && j.row && S.past[e.day] && S.past[e.day].mine){ j.row.v = +j.row.acc === PL.AREA ? (S.past[e.day].mine[e.k] || {}).v || "" : ""; S.past[e.day].mine[e.k] = j.row; overlay(); if(e.act === "phone") pastSug(e.day); }
      if(j.ok && e.act === "phone" && e.day === S.day) S.sugAt = {};   /* one number less to guess from: ask again for the others */
    }
  }
  window.addEventListener("online", function(){ flush(); doorSend(); }); setTimeout(doorSend, 4000);

  function savePhone(k, how){
    var n = n10(S.edit[k] || "");
    if(n.length !== 10){ toast("Type the 10-digit number"); return; }
    delete S.edit[k]; delete S.open[k];
    push(Object.assign({ day: cx().day, k: k, act: "phone", num: n, how: how || "typed" }, billInfo(k)));   /* tap = he chose one of our guesses: the owner's "guess right" tells the two apart */
    lookup(n); toast("Number saved"); paint();
  }
  /* v756: no "are you sure" pop-up: a phone that blocks pop-ups made the button do nothing. It goes at once, and Put back undoes it. */
  var UNDO = {};
  function undoLink(k){ var u = UNDO[k]; return u && Date.now() - u.at < 15 * 60e3 ? '<button class="rtlink" data-rt="back" data-k="' + k + '">\u21a9 Put back ' + u.n.slice(0, 5) + " " + u.n.slice(5) + '</button>' : ""; }
  function clearPhone(k){ var had = n10(((cx().mine || {})[k] || {}).num || ""); if(had.length === 10) UNDO[k] = { n: had, at: Date.now() }; delete S.edit[k]; delete S.open[k]; push(Object.assign({ day: cx().day, k: k, act: "phone", num: "" }, billInfo(k))); toast("Number removed"); paint(); }
  function plName(a){ var x = PL.L.filter(function(p){ return Math.abs(p[1] - a.lat) < 1e-4 && Math.abs(p[2] - a.lng) < 1e-4; })[0]; return x ? x[0] : ""; }
  async function lookup(n){
    if(!n || S.look[n]) return;
    S.look[n] = { n: 0, loc: null, wait: 1 };
    var j = await api("/rider/lookup?num=" + n).catch(function(){ return { _s: 0 }; });
    if(j._s !== 200){ delete S.look[n]; S.lookAt = Date.now(); return; }   /* no signal: ask again later, do not remember "never" */
    S.look[n] = { n: j.n || 0, loc: j.loc && (+j.loc.acc || 0) <= ROUGH && !PL.doubt(j.loc) ? j.loc : null, area: j.area ? plName(j.area) : "" }; hints(); softPaint();
  }
  /* v722 (Majid: "if it's a repeat customer we should show the rider the location"): the place we delivered to last time, as one big button */
  function prevBlock(n, row){
    var lk = n && S.look[n]; if(!lk || lk.wait || !(lk.n > 0) || (row && row.st === "done")) return "";
    var times = lk.n + (lk.n === 1 ? " time" : " times") + " before";
    if(!lk.loc && lk.area) return '<div class="rtnote"><b>Last time: ' + esc(lk.area) + '</b> \u00b7 delivered ' + times + '</div>';
    if(!lk.loc) return '<div class="rtnote">Repeat customer \u00b7 delivered ' + times + ', but no good place was saved</div>';
    var d = km(SHOP, lk.loc);
    return '<a class="rtnav big" target="_blank" rel="noopener" href="https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + lk.loc.lat + "," + lk.loc.lng + '"><b>' + ic("go") + ' Go to this customer\u2019s place</b><small>Repeat customer \u00b7 delivered ' + times + ' \u00b7 ' + (d < 1 ? Math.round(d * 1000) + " m" : d.toFixed(1) + " km") + ' from the shop' + (lk.loc.acc ? " \u00b7 spot \u00b1" + Math.round(lk.loc.acc) + " m" : "") + '</small></a>';
  }
  /* v725 (Majid: "suggest him from the numbers who had called; some order by WhatsApp"): the callers just before each order, and a search
     while he types. The server answers only a phone the owner approved ({ask:1} otherwise: then nothing is shown). One tap saves the number. */
  S.sug = {}; S.find = {}; S.sugAt = {};
  async function suggest(){
    if(!S.tok || S.noSug > Date.now()) return;
    var ks = Object.keys(S.bills).filter(function(k){ var b = S.bills[k], r = S.mine[k], t = tms(b.createdAt); return t && Date.now() - t < 20 * 3600e3 && !(r && r.num) && (isDelivery(S.kinds[k] || b) || S.extra[k]) && (!S.sugAt[k] || (Date.now() - t < 10 * 60e3 && Date.now() - S.sugAt[k] > 50e3)); }).slice(-30);
    if(!ks.length) return;
    ks = Object.keys(S.bills).filter(function(k){ var b = S.bills[k], r = S.mine[k]; return tms(b.createdAt) && !gone(b) && !(r && r.num) && (isDelivery(S.kinds[k] || b) || S.extra[k]); }).sort(function(a, b){ return tms(S.bills[b].createdAt) - tms(S.bills[a].createdAt); }).slice(0, 40);   /* v740: together, so one call is offered first for one order only */
    var j = await api("/rider/suggest?m=" + ks.map(function(k){ return k + ":" + tms(S.bills[k].createdAt); }).join(",")).catch(function(){ return { _s: 0 }; });
    if(j._s === 404 || j.ask){ S.noSug = Date.now() + 5 * 60e3; return; }   /* older server, or not approved yet */
    if(!j.sug) return;
    ks.forEach(function(k){ S.sugAt[k] = Date.now(); S.sug[k] = j.sug[k] || []; }); hints(); softPaint();
  }
  var findT = 0;
  function find(q){
    if(q.length < 4 || S.find[q] || S.noSug > Date.now()) return; clearTimeout(findT);
    findT = setTimeout(async function(){ var j = await api("/rider/suggest?q=" + q).catch(function(){ return {}; }); if(j.list){ S.find[q] = j.list; hints(); } }, 250);
  }
  function sugRow(k, x, why){ return '<button class="rtsug' + (x.p === "hi" ? " hi" : "") + '" data-rt="pick" data-k="' + k + '" data-n="' + x.n + '">' + (x.p === "hi" ? '<em>Most likely</em>' : "") + '<b>' + x.n.slice(0, 5) + " " + x.n.slice(5) + '</b><small>' + (x.name ? esc(x.name) + " \u00b7 " : "") + why + (x.del ? " \u00b7 delivered before" : "") + '</small></button>'; }
  function sugBlock(k, row){
    var C = cx(), q = String(S.edit[k] || "").replace(/\D/g, ""), t = tms((C.bills[k] || {}).createdAt); if(q.length > 10) q = q.slice(-10);
    if((row && row.num && !q) || q.length === 10) return "";
    if(row && row.num && q === row.num.slice(0, q.length)) q = "";
    var near = (C.sug[k] || []).filter(function(x){ return !q || x.n.indexOf(q) >= 0; }), seen = {}, h = "";
    near.forEach(function(x){ seen[x.n] = 1; var m = Math.round((t - x.at) / 60e3), when = m > 0 ? m + " min before this order" : "with this order";
      h += sugRow(k, x, (x.src === "call" ? "called " : x.src === "missed" ? "missed call " : x.src === "wacall" ? "WhatsApp call " : "WhatsApp message ") + when); });
    if(q.length >= 4) (S.find[q] || []).filter(function(x){ return !seen[x.n]; }).slice(0, 4).forEach(function(x){ h += sugRow(k, x, x.calls ? "called " + (x.calls > 1 ? x.calls + " times" : "once") : "delivered before"); });
    return h ? '<div class="rtsugs"><div class="rtsugh">' + (q ? "Is it one of these?" : near[0] && near[0].p === "lo" ? "Not sure who ordered. Only tap a number you know is right" : "Who ordered? Tap the number") + '</div>' + h + '</div>' : "";
  }
  /* while a number is being typed only the hint under the box changes, so the keyboard stays */
  /* v749 (Majid, 25 Dec: "once the phone number is keyed in he should be able to click to call or WhatsApp the customer"): the same two
     buttons wherever a number shows. ed = still being typed: pressing one also saves the number, so he cannot forget Save. */
  function reach(n, k, ed){
    var at = ed ? ' data-keep="' + k + '"' : "";
    return '<div class="rtreach"><a class="rtcall" href="tel:+91' + n + '"' + at + '>' + ic("phone") + 'Call</a><a class="rtwa" href="https://wa.me/91' + n + '" target="_blank" rel="noopener"' + at + '>' + ic("chat") + 'WhatsApp</a></div>'; }
  /* the same number on two orders of a day is usually a slip (27 Dec: Token 4543 got the number of 4546): said once, he decides */
  function twice(k, n){ var C = cx(), o = Object.keys(C.mine).filter(function(z){ return z !== k && (C.mine[z] || {}).num === n; })[0]; return o ? '<div class="rtdup">' + ic("warn") + '<span>This number is already on <b>' + esc(oname(C.bills[o], o)) + '</b>. Save it here only if it is the same customer.</span></div>' : ""; }
  function typed(k, row){ var n = n10(S.edit[k] || ""), len = String(S.edit[k] || "").replace(/\D/g, "").length; return len >= 10 && /^[6-9]\d{9}$/.test(n) ? (row && row.num === n ? "" : twice(k, n)) + reach(n, k, !(row && row.num === n)) : ""; }
  function hints(){ root.querySelectorAll("[data-rthint]").forEach(function(e){ var k = e.dataset.rthint; var R = cx().mine[k]; e.innerHTML = typed(k, R) + prevBlock(n10(S.edit[k] || ""), R) + sugBlock(k, R); }); }
  /* v768 test (Majid, 25 Dec: "we get locations even not at door for now to test"): the spot is saved wherever he taps. One taken at the shop or for
     "were these delivered?" gets AWAY added to its accuracy: the map and "been here before" only use 300 m or better, so it is never taken for a
     customer's house. No spot = the reason goes to the server's log instead (accuracy -1 blocked, -2 not found in time, -3 phone has none). */
  var AWAY = 10000;
  function spotOf(f, away){ return { lat: f.lat, lng: f.lng, acc: Math.round(f.acc) + (away || km(SHOP, f) < PL.NEAR ? AWAY : 0) }; }
  function why(ks, day, f){ var c = f && f.err === "blocked" || S.geo === "blocked" ? -1 : navigator.geolocation ? -2 : -3; ks.forEach(function(k){ S.why[k] = c; push({ day: day, k: k, act: "phone", acc: c }); }); return c; }
  /* one tap, one order: after an accepted tap these buttons rest for 1.5 s, and the delivered card stays where it is for a moment. Before, the next
     order slid under the finger with the same green button, and a second tap marked that one too (found 26 Dec). */
  var REST = 0;
  function rest(){ return Date.now() < REST; }
  function hold(ms){ REST = Date.now() + (ms || 1500); setTimeout(softPaint, (ms || 1500) + 30); }
  function ghost(k){ var g = S.ghost[k]; return g && g.till > Date.now() ? g : null; }
  /* true = really kept (on this phone at least); only then the bar says "delivered" */
  function delivered(k){
    if((S.mine[k] || {}).st === "done") return false;
    var typed = n10(S.edit[k] || "");
    if(typed && typed.length !== 10){ S.open[k] = 1; paint(); var i = root.querySelector('[data-rtin="' + k + '"]'); if(i) i.focus(); toast("Not saved yet: the number needs 10 digits"); return false; }
    var day = S.day, t0 = Date.now(), body = Object.assign({ day: day, k: k, act: "done" }, billInfo(k));
    if(typed) body.num = typed;
    delete S.look[typed || (S.mine[k] || {}).num];   /* this order becomes his latest spot: ask afresh next time */
    delete S.edit[k]; delete S.open[k];
    if(!push(body)) toast("This phone is out of space - keep the app open until it says sent");   /* saved now; the place only follows */
    var c = root.querySelector('.rto[data-key="' + k + '"]'); S.ghost[k] = { till: t0 + 2600, out: !!(S.wasOut && S.wasOut[k]), h: c ? c.offsetHeight : 0 }; setTimeout(function(){ hold(600); softPaint(); }, 2650);   /* same height, so nothing moves; when the card goes the list moves up once and the buttons rest again */ S.fixing[k] = t0; place(day, k, t0); return true;
  }
  async function place(day, k, t0){
    var f = await spot(); if(S.fixing[k] !== t0) return;   /* taken back, or marked again: this answer belongs to the older tap */
    delete S.fixing[k]; if((S.mine[k] || {}).st !== "done"){ paint(); return; }
    if(f.lat != null && km(SHOP, f) > FAR){ farAsk(k, km(SHOP, f)); paint(); return; }
    if(f.lat != null) saved(day, k, f, Date.now() - t0 > 20e3);   /* a good reading comes within 15 s; later he may be streets away */
    else why([k], day, f);
    if(S.geo !== "ok" || (S.close && S.close.k === k && S.close.day === day)) askSheet(day, k, t0);   /* so close to the shop it is hardly the door: asked once, until then it does not count as the customer's place */
    paint();
  }
  async function take(k){   /* the parcel is with this rider: it moves to "Out for delivery" on every rider phone */
    if(S.busy[k]) return;
    var typed = n10(S.edit[k] || "");
    if(typed && typed.length !== 10){ toast("The number needs 10 digits"); return; }
    S.busy[k] = "take"; paint();
    var body = Object.assign({ day: S.day, k: k, act: "out" }, billInfo(k)); if(typed) body.num = typed;
    var j = await api("/rider/save", body).catch(function(){ return { _s: 0 }; });
    delete S.busy[k];
    if(j.ok){ S.mine[k] = j.row; keepDay(); delete S.edit[k]; delete S.open[k]; hold(); toast("Out for delivery \u00b7 tap Delivered at the door"); }
    else { toast(j.error || "Not saved - check the internet and tap again"); if(j._s === 409) refresh(); }
    paint();
  }
  /* everything waiting goes with him in one tap; what he leaves behind is put back from its "more" */
  async function takeAll(){ if(S.takingAll) return; S.takingAll = 1; var ks = [].map.call(root.querySelectorAll(".rto:not(.out)"), function(e){ return e.dataset.key; }); for(var i = 0; i < ks.length; i++) await take(ks[i]); S.takingAll = 0; var n = ks.filter(function(k){ return (S.mine[k] || {}).st === "out"; }).length; toast(n === ks.length ? n + (n > 1 ? " orders are" : " order is") + " with you" : n + " of " + ks.length + " saved. Check the internet and tap again"); paint(); }
  /* taken back on this phone at once; the server hears it in the right order, also when a "delivered" is on its way or there is no signal */
  function undo(k, wasOut){
    var day = S.day, a = qGet(), d = a.filter(function(e){ return e.k === k && e.day === day && e.act === "done"; })[0]; delete S.fixing[k]; delete S.ghost[k];
    qSet(a.filter(function(e){ return !(e.k === k && e.day === day && (e.act === "done" || e.act === "loc" || (e.act === "phone" && e.acc != null))); }));
    if(S.mine[k]) S.mine[k] = Object.assign({}, S.mine[k], { st: "", loc: 0, dat: null });
    if(d && d.num && !a.some(function(e){ return e.k === k && e.day === day && e.act === "phone" && e.num != null && e.t >= d.t; })) push(Object.assign({ day: day, k: k, act: "phone", num: d.num }, billInfo(k)));   /* the number he typed is not lost, and one he corrected afterwards stays */
    push({ day: day, k: k, act: "undo" }); if(wasOut) push(Object.assign({ day: day, k: k, act: "out" }, billInfo(k)));
    toast("Back in the list"); paint();
  }
  async function autoStart(){
    if(S.tok){
      if((WANT.length > 1 && WANT !== S.name) || /^\d+$/.test(S.name)){   /* a ?name= link, or a test name of digits only */
        var want = WANT.length > 1 ? WANT : RIDER, r = await api("/rider/name", { name: want }).catch(function(){ return {}; });
        if(r.ok){ S.name = want; save("hayat-rider-name", want); softPaint(); } }
      return;
    }
    if(S.auto || navigator.webdriver && !LOCAL || /bot|crawl|spider|preview/i.test(navigator.userAgent)) return;   /* a search robot must not become a rider */
    S.auto = 1; paint(); await join(WANT.length > 1 ? WANT : S.name && !/^\d+$/.test(S.name) ? S.name : RIDER); S.auto = 0; if(!S.tok) paint();
  }
  async function join(auto){
    var nm = typeof auto === "string" ? auto : (document.getElementById("rtName") || {}).value || "";
    nm = nm.trim(); if(nm.length < 2){ toast("Type your name"); return; }
    var b = document.getElementById("rtGo"); if(b){ b.disabled = true; b.textContent = "Starting\u2026"; }
    var j = await api("/rider/join", { name: nm }).catch(function(){ return {}; });
    if(!j.tok){ toast(j.error || "No internet - try again"); if(b){ b.disabled = false; b.textContent = "Start"; } return; }
    S.tok = j.tok; S.me = j.id; S.name = j.name;
    save("hayat-rider-tok", S.tok); save("hayat-rider-id", S.me); save("hayat-rider-name", S.name);
    paint(); refresh();
  }
  async function rename(){
    var nm = await Ask.text("Your name", { value: S.name || "", pick: 1, max: 30, yes: "Save" }); if(nm == null) return; nm = nm.trim(); if(nm.length < 2) return;
    var j = await api("/rider/name", { name: nm }).catch(function(){ return {}; });
    if(j.ok){ S.name = nm; save("hayat-rider-name", nm); paint(); }
  }

  /* a live refresh never redraws under a finger that is typing a number (the keyboard would jump) */
  function typing(){ var a = document.activeElement; return !!(a && root && root.contains(a) && (a.tagName === "INPUT" || a.tagName === "SELECT")); }
  function softPaint(){ if(typing()) S.pend = 1; else paint(); }
  root && root.addEventListener("focusout", function(){ if(S.pend) setTimeout(function(){ if(!typing() && S.pend){ S.pend = 0; paint(); } }, 400); });

  /* ---------- drawing ---------- */
  function reviewLink(n){
    var link = location.href.split("#")[0].split("?")[0].replace(/[^\/]*$/, "") + "go.html?to=review&from=rider";
    var txt = "🙏 ഹയാത്ത് ഫിഷ് & മന്തിയിൽ നിന്ന് ഓർഡർ ചെയ്തതിന് നന്ദി! ഭക്ഷണം ഇഷ്ടമായെങ്കിൽ ഒരു മിനിറ്റിൽ Google-ൽ ഒരു റിവ്യൂ തരാമോ? വലിയ ഉപകാരമാകും " + link + " — Thank you for ordering from Hayat Fish and Mandi! A quick Google review means a lot.";
    return "https://wa.me/91" + n + "?text=" + encodeURIComponent(txt);
  }
  /* v723 (Majid: "avoid confusing the rider, he is naive"): two plain states. An unpaid bill has only menu prices in the day log and the
     till's final bill is often lower (24 Dec: KOT 38 1,560 -> 1,500), so the rider is told to take what the paper bill says. */
  function payLine(b){
    var m = money(b), g = gpOf(b); if(g) return '<div class="rtpay ok"><b>Paid by GPay \u00b7 ' + rs(g.a) + '</b>' + (g.got ? '<small>The shop received it at ' + hm(g.got) + '</small>' : "") + '</div>';
    if(m.due || String(b.status || "") !== "settled") return '<div class="rtpay due"><b>Payment pending</b><small>About ' + rs(m.due) + ' \u00b7 the exact amount is on the paper bill</small></div>';
    return '<div class="rtpay ok"><b>Paid \u00b7 ' + rs(amount(b)) + '</b></div>';
  }
  function how(b){ var m = money(b), a = [], g = gpOf(b); if(g) return '<span class="rtgpok">paid by GPay' + (g.got ? " " + hm(g.got) : "") + '</span>'; if(m.due) return '<span class="rtpend">payment pending</span>'; if(m.cash) a.push("cash" + (m.card || m.credit ? " " + rs(m.cash) : "")); if(m.card) a.push("GPay / card" + (m.cash || m.credit ? " " + rs(m.card) : "")); if(m.credit) a.push("credit " + rs(m.credit)); return a.length < 2 ? a.join("") : a.map(function(x, i){ return '<i class="rtnw">' + x + (i < a.length - 1 ? " +" : "") + '</i>'; }).join(" "); }   /* paid two ways: one under the other, never past the edge of the card */
  /* the same number as the owner app: every delivery of today, in one line (Majid, 26 Dec: "owner app shows 9, rider app shows just few") */
  /* v872 (Majid, 31 Dec: "why so many sections in rider app"): two lists. To deliver, and Delivered. This is the heading of the second one */
  /* v889 (Majid, 1 Jan: "how do I know how much he delivered, how many pending payments, places, phone numbers; click and a short list", "don't clutter the screen"): small labels in the Delivered card, only for what is missing.
     A tap leaves only that short list under it, each order in one row with the one thing to do; the same tap, or Show all, brings the page back */
  function nick(n){ return String(n || "").split(/[_\d]/)[0].trim() || String(n || ""); }
  /* v891 (Majid, 2 Jan: "the stats is down below instead of on top"): four counts under the title, always in the same four places and the same height, so nothing below moves when one changes */
  function chips(L){ var w = { go: ["bike", "to deliver"], pay: ["", "to collect"], loc: ["pin", "no place"], num: ["phone", "no number"] }; return '<div class="rtchips">' + Object.keys(w).map(function(x){ var n = (L[x] || []).length; return '<button class="rtchip' + (S.flt === x ? " on" : n ? "" : " nil") + '" data-rt="flt" data-n="' + x + '"' + (n ? "" : " disabled") + ' aria-pressed="' + (S.flt === x) + '"><span>' + (w[x][0] ? ic(w[x][0]) : "\u20b9") + '<b>' + n + '</b></span>' + w[x][1] + '</button>'; }).join("") + '</div>'; }
  function same(r){ var c = function(n){ return String(n || "").split("_")[0].trim().toLowerCase(); }; return !!r && (r.rid === S.me || (!!c(S.name) && c(r.rider) === c(S.name))); }   /* the same name on two phones is one rider */
  /* what an order still needs, as buttons: marked delivered, a number, a place. The same on every order that is not finished */
  function needs(k){ var r = S.mine[k] || {}, x = lacks(k), box = areaBox(S.day, k, r); return S.open[k] ? numBlock(k, r) : '<div class="rtfb">' + (r.st !== "done" ? '<button class="rtbtn rtfind" data-rt="fin" data-k="' + k + '">' + ic("check") + 'Delivered</button>' : "") + (x.num ? '<button class="rtbtn rtmiss" data-rt="tnum" data-k="' + k + '">' + ic("phone") + 'Add number</button>' : "") + (x.loc && !box ? '<button class="rtbtn rtmiss" data-rt="plask" data-k="' + k + '">' + ic("pin") + 'Add place</button>' : !x.loc && isHome(r, k) && r.rid === S.me && r.st === "done" ? '<button class="rtbtn rtmiss" data-rt="homeask" data-k="' + k + '">' + ic("pin") + 'Where was it?</button>' : "") + undoLink(k) + '</div>' + box; }
  function shortRow(k){ var b = S.bills[k] || {}, r = S.mine[k] || {}, x = S.flt, it = (b.items || []).filter(function(i){ return i && i.n; }), btn = x === "num" ? (S.open[k] ? "" : '<button class="rtbtn" data-rt="tnum" data-k="' + k + '">' + ic("phone") + 'Add</button>') : x === "loc" ? '<button class="rtbtn" data-rt="' + (r.loc ? "homeask" : "plask") + '" data-k="' + k + '">' + ic("pin") + 'Add</button>' : UPI.id && window.qrSvg ? '<button class="rtbtn" data-rt="qr" data-k="' + k + '">Show QR</button>' : "";
    return '<div class="rtsrow"><div class="rtdrow"><div class="rtdl"><b>' + esc(oname(b, k)) + '</b><small>' + (it.length ? esc(title(it[0].n)) + (it.length > 1 ? " +" + (it.length - 1) : "") + " \u00b7 " : "") + hm(r.dat && !noTime(b, r) ? r.dat : tms(b.createdAt)) + " \u00b7 " + rs(amount(b)) + '</small></div>' + btn + '</div>' + (x === "num" && S.open[k] ? numBlock(k, r) : "") + '</div>'; }
  function shortList(L){ return '<div class="rtdone0 rtshort">' + L.map(shortRow).join("") + '</div><button class="rtbtn rtback" data-rt="flt" data-n="">Show all</button>'; }
  function dayCount(all, done, old, L){ var n = all.length, d = done.length + old.length; if(!n) return ""; var v = done.concat(old).reduce(function(t, k){ return t + amount(S.bills[k] || {}); }, 0);
    return '<section class="rtday1"><div class="rtd1"><p class="rtcnt"><b>Delivered ' + d + ' of ' + n + '</b>' + [d ? rs(v) : "", rode() ? 'about ' + rode() + ' km' : ""].filter(Boolean).join(" \u00b7 ") + '</p>' + '<button class="rtmapb" data-rt="map">' + ic("map") + 'Map</button></div>' + chips(L) + '</section>'; }   /* always there (Majid, 27 Dec: "can't locate map view") */
  function moneyBox(L){
    var t = { cash: 0, card: 0, credit: 0, due: 0 }, n = { cash: 0, card: 0, credit: 0, due: 0 }; L.forEach(function(b){ var m = money(b), g = gpOf(b); if(g) m = { card: g.a }; for(var x in m) if(m[x]){ t[x] += m[x]; n[x]++; } });
    var tile = function(x, l, c){ return '<div' + (c ? ' class="' + c + '"' : "") + '><b>' + rs(t[x]) + '</b><small>' + l + '</small></div>'; };
    return '<div class="rtsum">' + tile("cash", "Cash") + tile("card", "GPay / card") + tile("due", "Pending" + (n.due ? " (" + n.due + ")" : ""), t.due ? "pend" : "") + '</div>' + (t.credit ? '<div class="rtupd">Credit (pay later): ' + rs(t.credit) + '</div>' : "");
  }
  function dayBar(){
    var t = bizDay(), d = S.view || t;
    return '<div class="rtday"><button data-rt="prev" aria-label="day before">' + ic("left") + '</button><b>' + dayName(d) + '</b><button data-rt="next" aria-label="next day"' + (d === t ? " disabled" : "") + '>' + ic("right") + '</button></div>';
  }
  /* v888 (Majid, 1 Jan: "when he opens it, remind to update location if he didn't update delivered"): on opening, the orders of today and yesterday that were paid at the shop without his tap on Delivered, so no place is known.
     One at a time, the newest first; It stands on top, or below the orders while a new one waits. "Not now" puts it away until the app is opened again. Orders another rider carried are not asked from this one */
  function remList(){ var L = [], add = function(day, B, M){ Object.keys(B || {}).forEach(function(k){ var r = (M || {})[k] || {}; if((noTap(day, k) || (day === S.day && untapped(k) && r.rid === S.me)) && !r.loc && !S.fixing[k]) L.push([day, k, B[k]]); }); }, P = S.past[dayBack(1)];
    add(S.day, S.bills, S.mine); if(P && P.bills) add(dayBack(1), P.bills, P.mine); return L.sort(function(a, b){ return tms(b[2].createdAt) - tms(a[2].createdAt); }); }
  function remind(){ if(!PL.L.length || S.view || S.sheet || (S.remOff || 0) > S.openAt) return ""; var L = remList(); if(!L.length) return ""; var x = L[0], b = x[2], it = (b.items || []).filter(function(i){ return i && i.n; });
    return '<div class="rtnote rtrem"><b>' + ic("pin") + ' Where did you deliver this?</b><span>' + esc(oname(b, x[1])) + (it.length ? ' \u00b7 ' + esc(title(it[0].n)) : "") + ' \u00b7 ' + (x[0] === S.day ? "" : "yesterday ") + hm(tms(b.createdAt)) + (amount(b) ? ' \u00b7 ' + rs(amount(b)) : "") + '</span><div><button class="rtbtn rtmiss" data-rt="plask" data-day="' + x[0] + '" data-k="' + x[1] + '">' + ic("pin") + 'Add place</button><button class="rtbtn" data-rt="remoff">Not now</button></div>' + '</div>'; }
  function addPlace(day, k){ return PL.L.length && noTap(day, k) && (day === S.day || day === dayBack(1)) ? '<button class="rtbtn rtmiss" style="flex:none;white-space:nowrap;padding:0 16px" data-rt="plask" data-k="' + k + '">' + ic("pin") + 'Add place</button>' : ""; }
  function pastPage(){
    var P = S.past[S.view]; if(!P || P.wait) return '<p class="rtempty">Loading\u2026</p>'; if(P.err) return '<p class="rtempty">No internet. Go to another day and come back to try again.</p>';
    var ks = Object.keys(P.bills).sort(function(a, b){ return tms(P.bills[b].createdAt) - tms(P.bills[a].createdAt); }), L = ks.map(function(k){ return P.bills[k]; });
    if(!ks.length) return '<p class="rtempty">No deliveries on this day.</p>';
    var q = S.fnd ? String(S.fq || "").toLowerCase().replace(/\s+/g, "") : "", all = ks; if(q) ks = ks.filter(function(k){ var b = P.bills[k], r = P.mine[k] || {}; return (String(b.token || "") + "|" + (b.kot || k.slice(1)) + "|" + (r.num || "") + "|" + (r.v || "") + "|" + billItems(b)).toLowerCase().replace(/\s+/g, "").indexOf(q) >= 0; });
    var find = S.fnd ? '<div class="rtask"><div class="rtnum in"><input class="rtin" id="rtFq" autocomplete="off" placeholder="Token, phone, place or dish" value="' + esc(S.fq || "") + '"><button class="rtbtn" data-rt="fnd">Close</button></div>' + (q ? '<small>' + ks.length + ' of ' + all.length + ' orders</small>' : "") + '</div>' : "";
    var C = { day: S.view, bills: P.bills, mine: P.mine }, np = stops(C).P.length, km = rode(C);
    /* v819 (Majid, 27 Dec: "can't understand which orders are where, no proper row break"): one card for one order, always in the same order: dishes, where and when, customer */
    return find + (q ? "" : '<section class="rtday1"><div class="rtd1"><p class="rtcnt"><b>' + ks.length + (ks.length > 1 ? " deliveries" : " delivery") + '</b>' + (np ? np + (np > 1 ? ' places known' : ' place known') + (km ? ' \u00b7 about ' + km + ' km' : "") : "") + '</p>' + '<button class="rtmapb" data-rt="map">' + ic("map") + 'Map</button></div></section>' + moneyBox(L)) + (q && !ks.length ? '<p class="rtempty">No order like that on this day.</p>' : "") +
      ks.map(function(k){ var b = P.bills[k], r = P.mine[k] || {}, d = r.st === "done";
        return '<article class="rtpc"><div class="rtph"><b>' + esc(oname(b, k)) + '</b><span>' + (b.token ? "KOT " + esc(b.kot || k.slice(1)) + " \u00b7 " : "") + hm(tms(b.createdAt)) + '</span><em>' + rs(amount(b)) + '<small>' + how(b) + '</small></em></div>' + dishLines(b) +
          '<p class="rtpw' + (r.v || r.loc ? "" : " no") + '">' + ic("pin") + '<span><b>' + (r.v ? esc(r.v) : r.loc ? "Place saved" : "Place not saved") + '</b>' + (d ? " \u00b7 delivered" + (noTime(b, r) ? "" : " " + hm(r.dat)) + (r.rider ? " by " + esc(nick(r.rider)) : "") : "") + '</span></p>' + addPlace(S.view, k) + pastNum(k, b, P.mine[k], P) + (S.open[k] ? numBlock(k, P.mine[k]) : areaBox(S.view, k, P.mine[k])) + '</article>'; }).join("");
  }
  function mini(n){ return '<a class="rtcall" href="tel:+91' + n + '" aria-label="Call">' + ic("phone") + '</a><a class="rtwa" href="https://wa.me/91' + n + '" target="_blank" rel="noopener" aria-label="WhatsApp">' + ic("chat") + '</a>'; }
  function noRow(n){ return '<b class="rtno">' + n.slice(0, 5) + " " + n.slice(5) + '</b>'; }
  /* v726 (Majid: "show the suspected customer number even in historical orders"): the saved number, else who called or wrote just before */
  function pastNum(k, b, r, P){
    if(S.open[k]) return "";   /* the number box is open under the row */
    if(!P.can) return r && r.num ? '<div class="rtpn1">' + noRow(r.num) + mini(r.num) + '</div>' : "";
    var add = '<button class="rtlink" data-rt="edit" data-k="' + k + '">';
    if(r && r.num) return '<div class="rtpn1">' + noRow(r.num) + mini(r.num) + '<button data-rt="edit" data-k="' + k + '" aria-label="Change the number">' + ic("pen") + '</button></div>' + (r.q ? '<small>sending when the internet is back</small>' : "");
    var x = ((P.sug && P.sug[k]) || [])[0]; if(!x || x.p === "lo") return '<div class="rtpa">' + add + '\uff0b add customer\u2019s number</button>' + undoLink(k) + '</div>';
    var m = Math.round((tms(b.createdAt) - x.at) / 60e3);
    return '<div class="rtpl">' + (x.p === "hi" ? "Most likely" : "Maybe") + '</div><b class="rtpg">' + x.n.slice(0, 5) + " " + x.n.slice(5) + '</b> <small>' + (x.name ? esc(x.name) + " \u00b7 " : "") + (x.src === "call" || x.src === "missed" ? "called " : "WhatsApp ") + (m > 0 ? m + " min before" : "with the order") + (x.del ? " \u00b7 ordered before" : "") + '</small>' +
      '<div class="rtpa"><button class="rtbtn" data-rt="pick" data-k="' + k + '" data-n="' + x.n + '">' + ic("check") + 'Save this number</button>' + add + 'another number</button>' + undoLink(k) + '</div>';
  }
  function billItems(b){ return (b.items || []).filter(function(i){ return i && i.n; }).map(function(i){ return title(i.n) + (i.q > 1 ? " \u00d7" + i.q : ""); }).join(", ").slice(0, 160); }
  function numBlock(k, row){
    var n = row && row.num, busy = S.busy[k];
    if(n && !S.open[k]){
      if(!S.look[n] && Date.now() - (S.lookAt || 0) > 10000) setTimeout(function(){ lookup(n); }, 0);
      return '<div class="rtnum"><b class="rtno">' + n.slice(0, 5) + " " + n.slice(5) + '</b><button class="rtlink" data-rt="edit" data-k="' + k + '">Change</button>' + '<button class="rtlink rtrm" data-rt="clr" data-k="' + k + '">Remove</button>' + reach(n, k) + '</div>' +   /* v755: Remove was hidden behind "change" and nobody found it */
        prevBlock(n, row);
    }
    return '<div class="rtnum in"><input class="rtin" inputmode="tel" autocomplete="off" maxlength="16" placeholder="Customer\u2019s number" data-rtin="' + k + '" value="' + esc(S.edit[k] != null ? S.edit[k] : (n || "")) + '">' +
      '<button class="rtbtn pri" data-rt="num" data-k="' + k + '"' + (busy ? " disabled" : "") + '>' + (busy === "num" ? "Saving\u2026" : "Save") + '</button></div><div data-rthint="' + k + '">' + typed(k, row) + prevBlock(n10(S.edit[k] || ""), row) + sugBlock(k, row) + '</div>' + (n ? "" : undoLink(k)) + (n ? '<button class="rtlink" data-rt="clr" data-k="' + k + '">remove this number</button>' : "") + (S.view || n || S.open[k] ? '<button class="rtlink" data-rt="shut" data-k="' + k + '">close</button>' : "");
  }
  /* Majid, 24 Dec: preparation takes at most 15 min, anything over is late. Counted from the order; the till does not say when food is ready. */
  function prepChip(made){
    var left = PREP - (Date.now() - made), m = Math.max(1, Math.floor(-left / 60e3));
    if(left > 0) return '<span class="rtst">Getting ready \u00b7 by ' + hm(made + PREP) + '</span>';
    return '<span class="rtst late">Late' + (m < 120 ? " by " + m + " min" : "") + '</span>';
  }
  function card(k){
    var b = S.bills[k] || {}, row = S.mine[k], made = tms(b.createdAt), busy = S.busy[k];
    var it = (b.items || []).filter(function(i){ return i && i.n; });
    var items = it.slice(0, 6).map(function(i){ return esc(title(i.n)) + (i.q > 1 ? " <b>\u00d7" + i.q + "</b>" : ""); }).join(" \u00b7 ") + (it.length > 6 ? " \u00b7 +" + (it.length - 6) + " more" : "");
    var dl = isDelivery(S.kinds[k] || b), out = !!(row && row.st === "out"), me = out && row.rid === S.me, isPaid = finished(b);
    var dis = busy ? " disabled" : "", at = ' data-k="' + k + '"' + dis + '>';
    var doneTxt = ic("check") + "Delivered";
    var chip = out ? '<span class="rtst out">' + (me ? "With you" : "With " + esc(row.rider || "another rider")) + (row.dat ? " \u00b7 since " + hm(row.dat) : "") + '</span>'
      : +b.foodReady ? '<span class="rtst ready">Food ready</span>' : !isPaid && made ? (wantAt(b) > made + 45 * 60e3 ? '<span class="rtst">Wanted at ' + hm(wantAt(b)) + '</span>' : prepChip(made)) : "";
    if(!out && !dl && !S.extra[k] && askDl(k)) chip = '<div class="rtmay">Delivery? Not paid for ' + Math.round((Date.now() - made) / 60e3) + ' min. Ask the cashier</div>';
    var btns = me || (!out && (isPaid || !S.canOut)) ? '<button class="rtdone" data-rt="done"' + at + doneTxt + '</button>' +
          (me ? '<button class="rtlink rtalt" data-rt="undo"' + at + 'not with me, put it back</button>' : "")
      : out ? '<button class="rtlink rtalt" data-rt="take"' + at + (busy === "take" ? "Saving\u2026" : "I have this one now") + '</button>'
      : '<button class="rttake" data-rt="take"' + at + (busy === "take" ? "Saving\u2026" : ic("bike") + "I\u2019m taking it") + '</button>' +
          '<button class="rtlink rtalt" data-rt="done"' + at + 'already delivered</button>';
    return '<div class="rtcard' + (out ? " out" : isPaid ? "" : " wait") + '" data-key="' + k + '">' +
      '<div class="rthead"><b class="rtkot">' + (b.token ? 'Token ' + esc(b.token) : 'KOT ' + esc(b.kot || k.slice(1))) + '</b>' + (b.token ? '<span class="rttok">KOT ' + esc(b.kot || k.slice(1)) + '</span>' : "") +
        
        '<span class="rttime">' + hm(made) + ' \u00b7 ' + ago(made) + '</span></div>' +
      '<div class="rtitems">' + (items || "\u2014") + '</div>' +
      chip + payLine(b) +
      (notePhone(b) && !(row && row.num) && !S.open[k] ? '<div class="rtmay" style="background:none;border:1px solid var(--line)">On the bill: <b>' + notePhone(b).slice(0, 5) + ' ' + notePhone(b).slice(5) + '</b> <button class="rtbtn pri" data-rt="pick" data-k="' + k + '" data-n="' + notePhone(b) + '">Save</button></div>' : "") +
      numBlock(k, row) + btns +
    '</div>';
  }
  /* v765 (Majid, 25 Dec: "ensure the UI is good enough so he picks the right order"): Raheem goes by the dish and its size, so that is the big
     line; one button. Everything else (number, map, put back) is behind "more". */
  function dishLines(b){ var it = (b.items || []).filter(function(i){ return i && i.n; });
    return it.slice(0, 5).map(function(i){ var t = title(i.n), m = /\b(Full|Half|Qtr|Quarter)\b/.exec(t), z = m ? m[1] : ""; if(z === "Quarter") z = "Qtr";
      return '<div class="rtodish">' + esc(t.replace(/\b(Full|Half|Qtr|Quarter)\b/, "").replace(/\s+/g, " ").trim()) + (z ? ' <i class="rtsz ' + z.toLowerCase() + '">' + z.toUpperCase() + '</i>' : "") + (i.q > 1 ? ' <b class="rtoq">\u00d7' + i.q + '</b>' : "") + '</div>'; }).join("") + (it.length > 5 ? '<div class="rtosm">+' + (it.length - 5) + ' more</div>' : ""); }
  function payTag(b){ var m = money(b), g = gpAll()[b.key || ("k" + b.kot)], bar = function(c, i, t, v, n){ return '<div class="rtotag ' + c + '">' + (i ? ic(i) : "") + '<span>' + t + (n ? '<small class="rtobl">' + n + '</small>' : "") + '</span>' + (v ? '<b>' + v + '</b>' : "") + '</div>'; };
    var dg = gpDoor(b.key || ("k" + b.kot)); if(m.due && g && dg && +dg.got) return bar("ok", "check", "Paid by GPay " + rs(g), "", "The shop received it at " + hm(+dg.got) + ". No cash to take or give" + (g < Math.round(m.due) ? ", " + rs(Math.round(m.due) - g) + " discount" : ""));
    if(m.due && g) return bar("ok", "check", "Paid by GPay " + rs(g), "", "No cash to give. The cashier sees it" + (g < Math.round(m.due) ? ", with " + rs(Math.round(m.due) - g) + " discount" : "")) + (UPI.id && window.qrSvg ? '<button class="rtlink rtqc" data-rt="qr" data-k="' + (b.key || ("k" + b.kot)) + '">Change</button>' : ""); return m.due ? bar("due", "", "Collect about", rs(m.due), "The paper bill is right") : bar("ok", "check", "Paid, nothing to collect", "", amount(b) ? "The bill was " + rs(amount(b)) : ""); }
  /* v867 (Majid, 30 Dec: "why location info and amounts not shown"): the place on an order another rider carries. A place is saved with the tap on Delivered, so before that only the customer's last one is known */
  function placeLine(k, row){ var n = row && row.num, lk = n && S.look[n]; if(n && !lk && Date.now() - (S.lookAt || 0) > 10000) setTimeout(function(){ lookup(n); }, 0);
    return prevBlock(n, row) || '<div class="rtnote">' + ic("pin") + ' No place yet. It is saved when the rider taps Delivered</div>'; }
  /* taken, paid at the shop over an hour ago, Delivered never tapped: it counts as delivered (Majid, 27 Dec), and only its place is asked for */
  /* v878 (Majid, 31 Dec: "22 deliveries, but very few on the map"): an order that is paid in VMENU counts as delivered, but without the tap on Delivered it has no place. The map names these, and the rider
     may still give the place, today and the day after. Nobody knows when it was at the door, so the time of the order is kept and no time is shown (noTime) */
  function noTap(day, k){ if(day === S.day){ var b = S.bills[k], r = S.mine[k] || {}; return !!b && !gone(b) && !skipped(k) && !r.st && finished(b) && isDelivery(S.kinds[k] || b); } var P = S.past[day], c = P && P.bills && P.bills[k]; return !!c && !gone(c) && !((P.mine || {})[k] || {}).st; }
  function noTime(b, r){ var t = tms(b && b.createdAt); return !!t && !!r && Math.abs((r.dat || 0) - t) < 2000; }
  function doneLate(day, k){ var b = day === S.day ? S.bills[k] : S.past[day].bills[k]; return Object.assign({ day: day, k: k, act: "done", t: untapped(k) && day === S.day ? tms(b.settledAt) || Date.now() : tms(b.createdAt) || Date.now() }, { kot: b.kot || +k.slice(1), tok: b.token || 0, amt: Math.round(amount(b)), made: tms(b.createdAt), items: billItems(b), kind: "delivery" }); }
  function untapped(k){ var r = S.mine[k]; return !!(r && r.st === "out" && finished(S.bills[k])); }
  /* colour by age (Majid, 25 Dec): green new (15 min), plain, amber from 40 min, red from 60. From the bill, or from the wanted time for an order placed ahead */
  function age(b){ var w = wantAt(b), t0 = tms(b.dueAt) || tms(b.createdAt), m = Math.round((Date.now() - (w && w > t0 ? w : t0)) / 60e3), first = Math.round((Date.now() - t0) / 60e3);
    if(w && m < 0) return { c: first < 15 ? "new" : "ok", t: "for " + hm(w) }; return m < 15 ? { c: "new", t: "New \u00b7 " + Math.max(m, 0) + " min" } : { c: m >= 60 ? "red" : m >= 40 ? "amb" : "ok", t: (m < 60 ? m + " min" : Math.floor(m / 60) + " h " + (m % 60 ? m % 60 + " min" : "")) }; }
  function orderRow(k, i, n){
    var b = S.bills[k] || {}, row = S.mine[k], out = !!(row && row.st === "out"), me = out && same(row), busy = S.busy[k], has = row && row.num, open = S.open[k] || S.edit[k] != null || S.more[k], at = tms(b.dueAt) || tms(b.createdAt), dl = isDelivery(S.kinds[k] || b), g = age(b);
    if(ghost(k)) return '<div class="rtcard rto gone" style="min-height:' + ghost(k).h + 'px" data-key="' + k + '"><div class="rtoage"><span>Token ' + esc(b.token || "\u2014") + '</span></div><div class="rtotop"><div class="rtodl">' + dishLines(b) + '</div></div><div class="rtdone off">Marked delivered</div></div>';
    if(rest()) busy = busy || 1;
    return '<div class="rtcard rto a-' + g.c + (out ? " out" : "") + '" data-key="' + k + '"><div class="rtoage"><span>' + g.t + '</span>' + (out ? '<span class="me">' + ic("bike") + ' ' + (me ? "with you" : "with " + esc(row.rider || "a rider")) + '</span>' : "") + '<b class="rttk">' + (b.token ? "Token " + esc(b.token) : "KOT " + esc(b.kot || k.slice(1))) + '</b></div><div class="rtodl">' + (dishLines(b) || "\u2014") + '</div>' +
      '<div class="rtosm">KOT ' + esc(b.kot || k.slice(1)) + ' \u00b7 bill ' + hm(at) + (wantAt(b) ? ' \u00b7 <b>for ' + hm(wantAt(b)) + '</b>' : "") + '</div>' + (out && !me ? "" : whoOpen(k)) + payTag(b) +
      (!out && quickPaid(k) ? '<div class="rtmay">Paid ' + Math.max(1, Math.round((tms(b.settledAt) - tms(b.createdAt)) / 60e3)) + ' min after the bill. Maybe the customer took it at the counter. Ask the cashier.<button class="rtbtn" data-rt="skip" data-k="' + k + '">Taken at the counter</button></div>' : "") +
      (!out && !dl && !S.extra[k] && askDl(k) ? '<div class="rtmay">Delivery? Not paid for ' + Math.round((Date.now() - tms(b.createdAt)) / 60e3) + ' min. Ask the cashier</div>' : "") +
      (UPI.id && window.qrSvg && money(b).due && !(out && !me) && !gpAll()[k] ? '<button class="rtbtn rtqb" data-rt="qr" data-k="' + k + '">Show GPay QR</button>' : "") +
      (out && !me ? placeLine(k, row) + '<button class="rtbtn rtall2" data-rt="take" data-k="' + k + '"' + (busy ? " disabled" : "") + '>I have this one now</button><button class="rtbtn rtall2 rtoth" data-rt="done" data-k="' + k + '"' + (busy ? " disabled" : "") + '>I delivered it</button></div>' :   /* it is with another rider: no green button to hit by mistake */
      '<div class="rtobtn">' + (!out && S.canOut && !(S.late && S.late[k]) ? '<button class="rttake" data-rt="take" data-k="' + k + '"' + (busy ? " disabled" : "") + '>' + ic("bike") + 'Take</button>' : "") + '<button class="rtdone" data-rt="' + (S.late && S.late[k] ? "late" : "done") + '" data-k="' + k + '"' + (busy ? " disabled" : "") + '>Delivered</button></div>' +
      /* v767 (Majid: "what is this more / less button, no value"): nothing hidden. A saved number shows its Call and WhatsApp; none = one small link */
      (has || open ? '<div class="rtomo">' + numBlock(k, row) + '</div>' : notePhone(b) ? '<div class="rtmay" style="background:none;border:1px solid var(--line);margin-top:12px">On the bill: <b>' + notePhone(b).slice(0, 5) + ' ' + notePhone(b).slice(5) + '</b> <button class="rtbtn pri" data-rt="pick" data-k="' + k + '" data-n="' + notePhone(b) + '">Save</button></div>'
        : "") +
      (me && row.rid === S.me ? '<div class="rtofoot"><button class="rtlink" data-rt="undo" data-k="' + k + '">not with me</button></div>' : "") + '</div>');
  }
  /* older than 90 min and still open: most likely delivered and not tapped. One question for the lot, no location saved (he is not at the door) */
  /* v804 TO FINISH (Majid, 26 Dec: "missing phone is very serious and missing delivered is bad so need to be seen, quite confusing now"). One red list instead of small chips, a
     question card and a closed fold: every order stands here once, with what is missing as its button, and leaves the list when it is complete. */
  function lacks(k){ var m = S.mine[k] || {}; return { num: !m.num, loc: (!m.loc || PL.doubt(m)) && !S.fixing[k] && PL.L.length > 0 }; }
  /* v861 (Majid, 29 Dec: "already delivered and he updates the number: let him give the area from a drop-down, not the current location"): he is somewhere else by then, so the phone's position is never used here */
  function areaBox(day, k, r){ if(!r || (r.st !== "done" && !(day === S.day && untapped(k))) || !r.num || (r.rid && r.rid !== S.me) || S.fixing[k] || !PL.L.length || r.v || (r.loc && !PL.doubt(r)) || day < dayBack(6)) return "";
    return '<label class="rtarea"><span>Which area is this customer in?</span><select data-rtarea="' + k + '" data-day="' + day + '"><option value="">Choose the area</option>' + plList().map(function(p){ return '<option>' + esc(p[0]) + '</option>'; }).join("") + '</select></label>'; }
  function dayBack(n){ return new Date(Date.parse(bizDay() + "T12:00:00Z") - n * 864e5).toISOString().slice(0, 10); }
  function areaSet(day, k, n, sure){ var p = PL.L.filter(function(x){ return x[0] === n; })[0]; if(!p) return; if(p === PL.L[0] && !sure){ if(!S.sheet){ S.sheet = { day: day, k: k, at: Date.now(), home: 1, area: 1 }; try{ history.pushState({ rtsheet: 1 }, ""); }catch(e){} } paint(); return; } var P = S.past[day], r = P && P.mine && P.mine[k], at = { lat: p[1], lng: p[2], acc: PL.AREA };
    push((day === S.day && untapped(k)) || noTap(day, k) ? Object.assign(doneLate(day, k), at) : Object.assign({ day: day, k: k, act: "loc" }, at)); keepSpot(k, day, { lat: p[1], lng: p[2], a: 1 }); if(P && P.mine && (r = P.mine[k])) r.v = n; var U = plUse(); U[n] = (U[n] || 0) + 1; try{ LS.setItem("hayat-rider-places", JSON.stringify(U)); }catch(e){} toast("Saved: " + n); paint(); }
  /* v804 RING (Majid, 26 Dec: "when the new order arrives does the rider get a loud notification"): with the page open a new order rings like a phone for 15 seconds, or until he
     touches the screen. A browser allows sound only after the first touch of the day; the notification (bellCard) is for when the page is closed. */
  var AC = null, RING = null, KNOWN = null;
  function wake(){ try{ AC = AC || new (window.AudioContext || window.webkitAudioContext)(); if(AC.state === "suspended") AC.resume(); }catch(e){} hush(); }
  function hush(){ if(!RING) return; var r = RING; RING = null; try{ r.o.stop(); }catch(e){} try{ navigator.vibrate && navigator.vibrate(0); }catch(e){} }
  function ringNow(){ hush(); try{ navigator.vibrate && navigator.vibrate([600, 250, 600, 250, 600, 900, 600, 250, 600, 250, 600]); }catch(e){} if(!AC || AC.state !== "running") return false;
    var o = AC.createOscillator(), g = AC.createGain(), t = AC.currentTime; o.type = "square"; g.gain.value = 0; for(var i = 0; i < 60; i++){ o.frequency.setValueAtTime(i % 2 ? 1175 : 932, t + i * .125); } for(var j = 0; j < 8; j++){ g.gain.setValueAtTime(.55, t + j * 1.9); g.gain.setValueAtTime(0, t + j * 1.9 + 1); for(var q = 0; q < 8; q++) o.frequency.setValueAtTime(q % 2 ? 1175 : 932, t + j * 1.9 + q * .125); }
    o.connect(g); g.connect(AC.destination); o.start(); o.stop(t + 15.2); RING = { o: o }; o.onended = function(){ if(RING && RING.o === o) RING = null; }; return true; }
  function newOnes(L){ var day = S.day; if(S.first || !day) return; if(!KNOWN || KNOWN.day !== day){ KNOWN = { day: day, k: {} }; L.forEach(function(k){ KNOWN.k[k] = 1; }); return; } var N = L.filter(function(k){ return !KNOWN.k[k]; }); N.forEach(function(k){ KNOWN.k[k] = 1; });
    if(N.some(function(k){ return Date.now() - (tms((S.bills[k] || {}).createdAt) || 0) < 20 * 60e3; })){ S.rang = (S.rang || 0) + 1; ringNow(); } }
  document.addEventListener("pointerdown", wake, true);
  /* v872 (Majid, 31 Dec: "don't know what and to whom; it doesn't even show if number and location exists"): the same line on every order: the number and the place, or that they are missing */
  function villOf(x){ var b = "", d = 3; if(x && x.lat != null) PL.L.forEach(function(p){ var q = km({ lat: p[1], lng: p[2] }, { lat: +x.lat, lng: +x.lng }); if(q < d){ d = q; b = p[0]; } }); return b; }
  function placeOf(k){ var r = S.mine[k] || {}, own = spots().filter(function(x){ return x.k === k; })[0], v = r.v || villOf(r.lat != null ? r : own), pre = v ? '<b>' + esc(v) + '</b>. ' : "";
    return S.fixing[k] ? "saving this place\u2026" : r.loc ? (PL.doubt(r) ? '<span class="rtno1">Only ' + mOf(km(SHOP, { lat: +r.lat, lng: +r.lng })) + ' from the shop. Is it right?</span>' : pre + (r.acc >= AWAY ? "Place saved, not at the door" : +r.acc === PL.AREA ? "Only the village is saved" : +r.acc === PL.PICK || +r.acc === PL.SURE ? "Place shown on the map" : "Exact place saved")) : '<span class="rtno1">No place saved</span>'; }
  function numOf(n){ return n ? '<b>' + n.slice(0, 5) + " " + n.slice(5) + '</b>' : '<span class="rtno1">No number</span>'; }
  function who(k){ return '<div class="rtwho"><span>' + ic("phone") + numOf((S.mine[k] || {}).num) + '</span><span>' + ic("pin") + '<span>' + placeOf(k) + '</span></span></div>'; }
  function whoOpen(k){ var r = S.mine[k] || {}, l = r.num && S.look[r.num], b = S.bills[k] || {}; if(S.open[k] || (r.num && (!l || l.wait || l.n > 0))) return "";   /* a known number and the place of last time have their own block below */
    return '<div class="rtwho">' + '<span>' + ic("pin") + '<span>' + (r.num ? "New customer. " : "") + 'Place not known yet</span></span></div>' + (r.num || notePhone(b) ? "" : '<button class="rtbtn rtmiss rtnumb" data-rt="edit" data-k="' + k + '">' + ic("phone") + 'Add number</button>'); }
  /* v872 (Majid, 31 Dec: "I mistakenly clicked delivered and it created no option"): on every order this phone marked, for as long as the server takes it back (an hour). Two taps, so it is not hit by mistake */
  function backBtn(k){ var r = S.mine[k] || {}; return r.st === "done" && r.rid === S.me && Date.now() - (r.dat || 0) < 55 * 60e3 ? (S.unask === k ? '<button class="rtbtn rtunq" data-rt="undo" data-k="' + k + '">Yes, put it back in To deliver</button>' : '<button class="rtlink rtund" data-rt="unask" data-k="' + k + '">Not delivered?</button>') : ""; }
  /* v888 (Majid, 1 Jan: "when the rider first clicks delivered but payment pending then we still show QR code"): a delivered order that is not paid keeps the QR; what he marked himself can be changed */
  function qrDone(k){ var b = S.bills[k] || {}, r = S.mine[k] || {}, g = gpAll()[k]; if(!UPI.id || !window.qrSvg || r.rid !== S.me || !money(b).due || (g && (gpDoor(k) || {}).got)) return ""; return g ? '<button class="rtlink" data-rt="qr" data-k="' + k + '">Paid by GPay ' + rs(g) + '. Change</button>' : '<button class="rtbtn rtqb rtqd" data-rt="qr" data-k="' + k + '">Not paid yet? Show GPay QR</button>'; }
  function finRow(k){ var b = S.bills[k] || {}, r = S.mine[k] || {}, x = lacks(k), it = (b.items || []).filter(function(i){ return i && i.n; });
    return '<div class="rtfrow" data-fin="' + k + '"><div class="rtfh"><b>' + esc(oname(b, k)) + '</b><span>' + (it.length ? esc(title(it[0].n)) + (it.length > 1 ? " +" + (it.length - 1) : "") + ' \u00b7 ' : "") + hm(r.dat) + (amount(b) ? ' \u00b7 ' + rs(amount(b)) : "") + '</span></div>' + (r.num || r.loc || S.fixing[k] || S.open[k] ? who(k) : "") +
      needs(k) + qrDone(k) + backBtn(k) + '</div>'; }
  async function lateDone(ks){ S.wasOut = {}; var day = S.day; ks.forEach(function(k){ push(Object.assign({ day: day, k: k, act: "done" }, billInfo(k))); }); mark(ks); paint();
  }
  /* the Undo bar: a wrong tap is taken back in one tap for 30 s */
  var lastT = 0;
  function lastEnd(){ if(S.sheet){ lastT = setTimeout(lastEnd, 5000); return; } S.last = null; softPaint(); }   /* its 30 s do not run while the place question is open */
  function mark(ks){ var b = S.bills[ks[0]] || {}, it = (b.items || [])[0]; S.last = { ks: ks, out: ks.filter(function(k){ return S.wasOut && S.wasOut[k]; }), at: Date.now(), t: ks.length > 1 ? ks.length + " orders" : (it ? title(it.n) : oname(b, ks[0])) }; clearTimeout(lastT); lastT = setTimeout(lastEnd, 30000); }
  function oddTap(L){ var b = L.ks.length === 1 && S.bills[L.ks[0]], m = b ? Math.round((L.at - (tms(b.dueAt) || tms(b.createdAt))) / 60e3) : 99; return m < 10 && !L.out.length ? Math.max(m, 0) + 1 : 0; }   /* 25 Dec: a Half billed 2 min before was tapped instead of the one he carried */
  function lastText(L){ var o = oddTap(L); return o ? ic("warn") + " <b>" + esc(L.t) + '</b> was billed only ' + (o - 1) + ' min ago. Right order?' : '<b>' + esc(L.t) + '</b> delivered' + (L.ks.length > 1 ? "" : S.fixing[L.ks[0]] ? "<small>saving this place, keep the phone open</small>" : (S.mine[L.ks[0]] || {}).loc ? "<small>" + ic("pin") + " place saved</small>" : "<small>no place saved</small>"); }
  function lastBar(){ var L = S.last; return L ? '<div class="rtlast' + (oddTap(L) ? " odd" : "") + '"><span>' + lastText(L) + '</span><button class="rtbtn" data-rt="undolast">Undo</button></div>' : ""; }
  function doneRow(k){
    var b = S.bills[k] || {}, r = S.mine[k] || {}, mine = r.rid === S.me;
    var num = '<button class="rtlink" data-rt="edit" data-k="' + k + '">' + (r.num ? "Change" : "\uff0b add number") + '</button>' + (r.num ? '<button class="rtlink rtrm" data-rt="clr" data-k="' + k + '">Remove</button>' : undoLink(k));
    var it = (b.items || []).filter(function(x){ return x && x.n; }), dish = it.length ? title(it[0].n) + (it[0].q > 1 ? " \u00d7" + it[0].q : "") + (it.length > 1 ? " +" + (it.length - 1) : "") : "";
    return '<div class="rtdwrap"><div class="rtdrow"><span class="rtdok ' + (S.fixing[k] ? "v" : !r.loc ? "n" : +r.acc === PL.AREA || r.acc >= AWAY ? "v" : "") + '">' + ic("pin") + '</span><div class="rtdl"><b>' + esc(oname(b, k)) + '</b> <small style="display:inline">' + hm(r.dat) + (b.token ? ' \u00b7 KOT ' + esc(b.kot || k.slice(1)) : "") + (mine ? "" : ' \u00b7 ' + esc(nick(r.rider))) + '</small>' + (dish ? '<div class="rtdd">' + esc(dish) + '</div>' : "") +
        who(k) + '<small>' +
        (r.q ? "<br>kept on this phone, sending when the internet is back" : "") + '</small></div>' +
      (amount(b) ? '<div class="rtda"><b>' + rs(amount(b)) + '</b><small>' + how(b) + '</small></div>' : "") + '</div>' +
      (S.open[k] ? "" : '<div class="rtdf">' + (!r.loc && !r.num && !S.fixing[k] && PL.L.length ? '<button class="rtlink rtadd" data-rt="plask" data-k="' + k + '">\uff0b add place</button>' : "") + (r.loc && mine && (+r.acc === PL.AREA || r.acc >= AWAY || PL.doubt(r)) && !S.fixing[k] ? '<button class="rtlink rtadd" data-rt="' + (isHome(r, k) ? "homeask" : "mappick") + '" data-k="' + k + '">' + (isHome(r, k) ? "where in " + esc(PL.L[0][0]) + "?" : "show the house") + '</button>' : "") + num + '</div>' + (mine ? areaBox(S.day, k, r) : "")) +
      (r.num && !S.open[k] ? '<div class="rtdact"><a class="rtcall" href="tel:+91' + r.num + '" aria-label="Call">' + ic("phone") + 'Call</a><a class="rtwa" href="https://wa.me/91' + r.num + '" target="_blank" rel="noopener" aria-label="WhatsApp">' + ic("chat") + 'WhatsApp</a><a class="rtrev" target="_blank" rel="noopener" href="' + esc(reviewLink(r.num)) + '">' + ic("star") + 'Review</a></div>' : "") + (S.open[k] ? numBlock(k, r) : "") + qrDone(k) + backBtn(k) + '</div>';   /* v770: a small "undo" right under the number buttons was hit by mistake (25 Dec, 10:21 PM) */
  }
  /* v764: new orders as phone notifications, also with the app closed. Shown only when the server can send them. On an iPhone it works only
     from the home-screen app (Apple's rule), so there the install card comes first. */
  var PUSHOK = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
  function keyBytes(k){ return Uint8Array.from(atob(k.replace(/-/g, "+").replace(/_/g, "/")), function(c){ return c.charCodeAt(0); }); }
  async function pushSub(ask){ if(ask && await Notification.requestPermission() !== "granted") return null; var reg = await navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }); await navigator.serviceWorker.ready;
    var cur = await reg.pushManager.getSubscription(); if(cur && LS.getItem("hayat-rider-pk") !== S.push.key){ await cur.unsubscribe(); cur = null; }
    if(!cur) cur = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(S.push.key) }); save("hayat-rider-pk", S.push.key); return cur; }
  async function pushLoad(){ if(!S.tok || S.push || !PUSHOK) return; try{ var j = await api("/rider/push"); if(!j.key) return; S.push = { key: j.key, on: j.on && Notification.permission === "granted" };
      if(Notification.permission === "granted" && LS.getItem("hayat-rider-bell") === "1"){ var u = await pushSub(false); if(u){ await api("/rider/push", { sub: u.toJSON(), quiet: 1 }); S.push.on = true; } } softPaint(); }catch(e){} }
  async function bell(on){ if(!S.push || S.bellBusy) return; S.bellBusy = 1; try{
      if(!on){ save("hayat-rider-bell", ""); await api("/rider/push", { off: 1 }); S.push.on = false; toast("Notifications are off"); }
      else { var u = await pushSub(true); if(!u) toast("Notifications are blocked. Allow them for this app in the phone\u2019s settings."); else { var j = await api("/rider/push", { sub: u.toJSON() }); if(j.ok){ save("hayat-rider-bell", "1"); S.push.on = true; toast("🔔 On. A test message is coming"); } else toast(j.error || "Could not turn it on. Try again."); } }
    }catch(e){ toast("This phone could not turn it on. Try again."); } S.bellBusy = 0; paint(); }
  function bellCard(){ if(!S.push) return ""; return S.push.on ? '<div class="rtupd">' + ic("bell") + ' New orders ring on this phone <button class="rtlink" data-rt="belloff">turn off</button></div>'
    : '<button class="rtbtn pri rtall2" data-rt="bellon">' + ic("bell") + 'Ring this phone for new orders</button>'; }
  function installCard(){
    var inst = window.matchMedia && window.matchMedia("(display-mode: standalone)").matches || navigator.standalone;
    var hid = +(LS.getItem("hayat-rider-inst") || 0) > Date.now();
    if(inst || hid) return "";
    var ios = /iphone|ipad|ipod/i.test(navigator.userAgent);
    if(window.__hayatOffer) return '<div class="rtinst"><b>Put Hayat Rider on your home screen</b><button class="rtbtn pri" data-rt="install">Install</button><button class="rtlink" data-rt="noinst">not now</button></div>';
    if(ios) return '<div class="rtinst"><b>Put Hayat Rider on your home screen</b><small>Tap Share <span aria-hidden="true">⬆</span> below, then <b>Add to Home Screen</b>.</small><button class="rtlink" data-rt="noinst">not now</button></div>';
    return "";
  }
  /* Is the shop PC sending? Its own check-in (vm_meta/health, every few minutes), not the last bill: on a quiet morning there is no new bill and nothing is wrong
     (Majid, 27 Dec: one order at 11:14, warning at 11:37, the PC was fine). Read only when no bill changed for 15 min, at most every 4 min. */
  async function pcCheck(){ var u = tms(S.upd); if(!u || Date.now() - u < 15 * 60e3){ S.pc = null; return; } if(S.pc && Date.now() - S.pc.t < 4 * 60e3) return;
    try{ var r = await fetch(FSB + "/" + DOCROOT + ":batchGet?key=" + encodeURIComponent(FB.apiKey || ""), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ documents: [DOCROOT + "/vm_meta/health"] }) }); if(!r.ok) return;
      var d = (await r.json() || []).filter(function(x){ return x.found; })[0], h = d ? fv({ mapValue: d.found }) : null; if(!h || !h.at) return; var k = (h.tasks || {})["Hayat Day Log"]; S.pc = { t: Date.now(), at: tms(h.at), bad: !!(k && (k.ok === false || k.logAge > 15)) }; }catch(e){} }
  function stale(){
    var p = S.pc; if(!p || !tms(S.upd)) return ""; var h = new Date(Date.now() + 5.5 * 3600e3).getUTCHours(), open = h >= 11 || h < 1, off = Date.now() - p.at > 15 * 60e3;
    return open && (off || p.bad) ? '<div class="rtwarn">The shop PC is not sending bills since ' + hm(off ? p.at : tms(S.upd)) + '. A new order may not show yet.</div>' : "";
  }

  function paint(){
    if(!root) return;
    if(S.err && S.err !== "net" && !S.tok){ S.err = ""; }
    if(!S.tok && S.auto){ root.innerHTML = '<div class="rtbar"><h1>Deliveries</h1></div><p class="rtempty">Opening today\u2019s deliveries\u2026</p>'; return; }
    if(!S.tok){
      root.innerHTML = '<div class="rtbar"><h1>Deliveries</h1></div>' +
        '<div class="rtjoin"><h1>Rider</h1><p>Type your name once. After that this phone shows every delivery order from the till.</p>' +
        '<input class="rtin big" id="rtName" autocomplete="name" placeholder="Your name" value="' + esc(S.name || WANT || RIDER) + '">' +
        '<button class="rtdone" id="rtGo" data-rt="join">Start</button>' +
        '<p class="rtsmall">The app will ask for your location. Allow it: the spot is saved when you tap Delivered at the customer\u2019s door.</p></div>' +
        '<a class="rtweb" href="rider.html?web=1#/drive">Website orders \u203a</a>';
      return;
    }
    var keep = document.activeElement && document.activeElement.dataset && document.activeElement.dataset.rtin;
    var caret = keep ? document.activeElement.selectionStart : 0;
    var keys = Object.keys(S.bills).filter(function(k){ return S.bills[k] && !gone(S.bills[k]) && !gone(S.kinds[k]); });   /* dropped in VMENU: also when he had already touched it */
    keys.sort(function(a, b){ return tms(S.bills[b].createdAt) - tms(S.bills[a].createdAt); });   /* newest order on top (Majid, 24 Dec) */
    var todo = [], old = [], done = [], out = [], skip = [];
    keys.forEach(function(k){
      var r = S.mine[k];
      if(ghost(k)) return (ghost(k).out ? out : todo).push(k);   /* just delivered: the card stays in its place for a moment */
      if(r && r.st === "done") return done.push(k);
      if(r && r.st === "out") return out.push(k);
      var b = S.bills[k]; if(skipped(k)) return skip.push(k);
      if(!isDelivery(S.kinds[k] || b) && !(r && (r.num || r.st))){ if(!S.extra[k] && askDl(k)) (S.asked = S.asked || {})[k] = { nm: oname(b, k) + ((b.items || [])[0] ? " (" + title(b.items[0].n) + ")" : "") }; if(S.extra[k] || askDl(k)) todo.push(k); return; }
      if(finished(b) && !S.extra[k]) old.push(k); else todo.push(k);
    });
    /* two lists the rider acts on: out = he tapped "I'm taking it"; to deliver = everything not finished (unpaid, or paid and under an hour old).
       Paid in VMENU and over an hour old = delivered (Majid, 27 Dec: "why do we need to confirm when all were updated in VMENU"). It is never asked again:
       only a bill the cashier has not entered as paid is asked about. */
    var mineK = function(k){ return S.mine[k].rid === S.me ? 0 : 1; };
    /* v764 (Majid, 25 Dec: "make newer come first"): newest on top in every list, and the list with the newest thing comes first.
       New = when the bill was made, or printed for an order placed ahead, or when he took it */
    var newAt = function(k){ var b = S.bills[k] || {}, m = S.mine[k]; return Math.max(tms(b.createdAt) || 0, tms(b.dueAt) || 0, m && m.st === "out" ? m.dat || 0 : 0); }, newer = function(a, b){ return newAt(b) - newAt(a); };
    out.sort(function(a, b){ return mineK(a) - mineK(b) || newer(a, b); }); todo.sort(newer); old.sort(newer);
    /* Now = under 90 min. Earlier = the rest, asked about once. */
    var my = function(k){ return same(S.mine[k]); }, isOut = function(k){ return (S.mine[k] && S.mine[k].st === "out") || !!(ghost(k) && ghost(k).out); }, open = out.concat(todo), fresh = open.filter(function(k){ return Date.now() - newAt(k) < 90 * 60e3 || (wantAt(S.bills[k]) && wantAt(S.bills[k]) > Date.now() - 60 * 60e3); }), late = open.filter(function(k){ return fresh.indexOf(k) < 0; }).sort(newer), away = late.filter(function(k){ return isOut(k) && !my(k) && !finished(S.bills[k]); }); late = late.filter(function(k){ return away.indexOf(k) < 0; });   /* what another rider carries is never asked from this one */
    fresh.sort(newer);   /* v801 (Majid, 26 Dec: "the latest orders are going down"): newest on top, always */
    done.sort(function(a, b){ return (S.mine[b].dat || 0) - (S.mine[a].dat || 0); });
    var GP = gpAll(), isDue = function(k){ return money(S.bills[k]).due > 0 && !GP[k]; }, pend = done.filter(function(k){ return isDue(k) && my(k); }), gpd = done.filter(function(k){ return my(k) && GP[k] && money(S.bills[k]).due > 0; });
    var all = keys.filter(function(k){ return !skipped(k) && (isDelivery(S.kinds[k] || S.bills[k]) || (S.mine[k] && S.mine[k].st) || S.extra[k]); }).map(function(k){ return S.bills[k]; });
    var html = '<div class="rtbar"><h1>Deliveries</h1><button class="rtname rtfindb' + ((S.view ? S.fnd : S.ask) ? ' on' : '') + '" data-rt="' + (S.view ? 'fnd' : 'kot') + '">' + ic("find") + 'Find</button><button class="rtname" data-rt="rename">' + esc(nick(S.name) || "me") + ic("pen") + '</button></div>' +
      (S.err && S.err !== "net" ? '<div class="rtwarn">' + esc(S.err) + '</div>' : "");
    var foot = installCard() + (S.push && S.push.on ? bellCard() : "");
    if(S.view){ root.innerHTML = html + dayBar() + pastPage() + '<button class="rtbtn rtback" data-rt="today">Back to today</button>' + (S.sheet ? geoSheet() : ""); return; }
    /* v766 (Majid: "when he picks up, upcoming orders are important too"): with him · waiting at the shop, all taken in one tap · wanted later */
    var mine = fresh.filter(function(k){ return isOut(k) && my(k); }), oth = fresh.concat(away).filter(function(k){ return isOut(k) && !my(k); }), later = fresh.filter(function(k){ return !isOut(k) && wantAt(S.bills[k]) - Date.now() > 45 * 60e3; }).sort(function(a, b){ return wantAt(S.bills[a]) - wantAt(S.bills[b]); }), wait = fresh.filter(function(k){ return !isOut(k) && later.indexOf(k) < 0; });
    if(!S.view) newOnes(wait.concat(later));
    var untap = late.filter(function(k){ return untapped(k) && my(k) && (lacks(k).num || lacks(k).loc); }), paidK = old.concat(late.filter(function(k){ return finished(S.bills[k]) && untap.indexOf(k) < 0; })).sort(newer), ask = late.filter(function(k){ return !finished(S.bills[k]); }), inc = untap.concat(done.filter(function(k){ return my(k) && (lacks(k).num || lacks(k).loc); })), full = done.filter(function(k){ return inc.indexOf(k) < 0; });
    /* To deliver: the newest on top; then what is wanted later, what is older than 90 min (its Delivered saves no place: he is not at that door now), and what another rider carries. The card itself says which */
    S.late = {}; ask.forEach(function(k){ S.late[k] = 1; }); var go = mine.concat(wait).sort(newer).concat(later, ask, oth), nGo = go.length - oth.length;
    var rem = remind();   /* while a new order waits it stands below the orders, so nothing moves under his finger */
    var own = go.slice(0, nGo).filter(function(k){ return !ghost(k); }), dl = done.concat(paidK, untap).filter(function(k){ return !ghost(k); }).sort(newer), W = { go: go.filter(function(k){ return !ghost(k); }), pay: own.concat(dl).filter(isDue), loc: dl.filter(function(k){ return lacks(k).loc; }), num: own.concat(dl).filter(function(k){ return lacks(k).num && !(S.mine[k] || {}).num; }) };
    if(S.flt && (S.flt === "go" || !(W[S.flt] || []).length)) S.flt = ""; if(S.flt) rem = "";
    html += dayCount(all, done, paidK.concat(untap), W) + (S.flt ? shortList(W[S.flt]) : "") + parcelBox() + stale() + (fresh.length ? "" : rem) + (S.push && !S.push.on ? '<div class="rtbell">' + bellCard() + '</div>' : "") +
      (go.length && !S.flt ? '<h2 class="rth3 rtnow">To deliver <span>' + nGo + '</span></h2>' + (S.canOut && wait.length > 1 ? '<button class="rttake rttakeall" data-rt="takeall">' + ic("bike") + 'I\u2019m taking all ' + wait.length + '</button>' : "") + go.map(function(k, i){ return orderRow(k, i, go.length); }).join("") : "") + (fresh.length ? rem : "") +
      (nGo || S.flt ? "" : S.err === "net" ? '<p class="rtempty">No internet. Your orders show here when it is back.</p>' : S.first ? '<p class="rtempty">Loading today\u2019s orders\u2026</p>' : '<p class="rtempty">' + ic("bike") + '<b>No delivery now</b>A new order shows here one minute after the bill is made.</p>') +
      skip.map(function(k){ return '<div class="rtnote">' + esc(oname(S.bills[k], k)) + ' was taken at the counter. <button class="rtlink" data-rt="unskip" data-k="' + k + '">Put it back</button></div>'; }).join("") + askEnd() +
      (S.flt ? "" : (pend.length ? '<p class="rtgive">To give the cashier, about <b>' + rs(pend.reduce(function(n, k){ return n + money(S.bills[k]).due; }, 0)) + '</b></p>' : "") +
      (gpd.length ? '<p class="rtgive rtgpd">Paid to the shop by GPay, not in your cash: <b>' + rs(gpd.reduce(function(n, k){ return n + GP[k]; }, 0)) + '</b><small>' + gpd.map(function(k){ var d = gpDoor(k) || {}; return esc(oname(S.bills[k], k)) + (+d.got ? ", " + hm(+d.got) : ""); }).join(" \u00b7 ") + '</small></p>' : "") +
      (inc.length ? '<h2 class="rth3">To finish <span>' + inc.length + '</span></h2><div class="rtinc">' + inc.map(finRow).join("") + '</div>' : "") + (full.length ? '<div class="rtdone0">' + full.map(doneRow).join("") + '</div>' : "") +
      (paidK.length ? '<details class="rtold rtpaidv"' + (S.pv || paidK.some(function(k){ return S.open[k]; }) ? " open" : "") + '><summary>' + paidK.length + (done.length + untap.length ? " more" : "") + ' paid at the shop, so delivered</summary>' + paidK.map(function(k){ var b = S.bills[k] || {}; return '<div class="rtdrow"><div class="rtdl">' + dishLines(b) + '<small>Token ' + esc(b.token || "\u2014") + ' \u00b7 ' + hm(tms(b.dueAt) || tms(b.createdAt)) + ' \u00b7 ' + rs(amount(b)) + '</small></div></div><div class="rtpneed">' + needs(k) + '</div>'; }).join("") + '</details>' : "")) +
      dayBar() + '<div class="rtupd">' + (S.err === "net" ? "No internet \u00b7 " : "") + (S.at ? "Updated " + hm(S.at) : "") + ' <button class="rtlink" data-rt="refresh">' + ic("again") + 'refresh</button></div>' + foot +
      '<a class="rtweb" href="rider.html?web=1#/drive">Website orders \u203a</a>' + (S.sheet ? geoSheet() : lastBar());
    root.innerHTML = html;
    if(keep){ var e = root.querySelector('[data-rtin="' + keep + '"]'); if(e){ e.focus(); try{ e.setSelectionRange(caret, caret); }catch(x){} } }
  }

  root && root.addEventListener("toggle", function(e){ if(e.target.classList && e.target.classList.contains("rtpaidv") && e.target.isConnected) S.pv = e.target.open ? 1 : 0; }, true);
  root && root.addEventListener("click", function(e){
    var t = e.target.closest("[data-rt]"); if(!t) return;
    var a = t.dataset.rt, k = t.dataset.k;
    e.preventDefault(); if(/^(done|take|takeall|late)$/.test(a) && rest()) return;
    if(a === "join") join();
    else if(a === "num") savePhone(k);
    else if(a === "clr") clearPhone(k);
    else if(a === "back"){ var u = UNDO[k]; if(u){ delete UNDO[k]; S.edit[k] = u.n; savePhone(k); } }
    else if(a === "shut"){ delete S.open[k]; delete S.edit[k]; paint(); }
    else if(a === "skip" || a === "unskip"){ skipped(k); if(a === "skip") S.skip.k[k] = 1; else delete S.skip.k[k]; save("hayat-rider-skip", JSON.stringify(S.skip)); hold(); paint(); }
    else if(a === "flt"){ var fn = t.dataset.n; S.open = {}; if(fn === "go"){ S.flt = ""; paint(); var g0 = root.querySelector(".rtnow"); if(g0) g0.scrollIntoView({ behavior: "smooth" }); } else { S.flt = S.flt === fn ? "" : fn; paint(); var d0 = root.querySelector(".rtday1"); if(d0) d0.scrollIntoView({ block: "nearest" }); } }
    else if(a === "tnum"){ S.open[k] = 1; S.edit[k] = ""; paint(); var t1 = root.querySelector('[data-rtin="' + k + '"]'); if(t1){ t1.scrollIntoView({ block: "center" }); t1.focus(); } }
    else if(a === "remoff"){ S.remOff = Date.now(); paint(); }
    else if(a === "plask"){ var pd = t.dataset.day || cx().day; S.noGeo = Date.now() + 20 * 60e3; if(noTap(pd, k)) S.last = null; askSheet(pd, k, Date.now()); paint(); }   /* later than the delivery: the village, never the spot where he stands now */
    else if(a === "edit"){ var R0 = cx().mine[k]; S.open[k] = 1; S.edit[k] = (R0 && R0.num) || ""; paint(); var i = root.querySelector('[data-rtin="' + k + '"]'); if(i) i.focus(); }
    else if(a === "done"){ S.wasOut = {}; S.wasOut[k] = !!(S.mine[k] && S.mine[k].st === "out"); if(delivered(k)){ hold(); mark([k]); } paint(); }
    else if(a === "fin"){ hold(); push(doneLate(S.day, k)); toast("Marked delivered"); paint(); }
    else if(a === "late"){ hold(); lateDone([k]); }
    else if(a === "takeall") takeAll();
    else if(a === "undolast"){ var U = S.last; S.last = null; shutSheet(); if(U) U.ks.forEach(function(x){ undo(x, U.out.indexOf(x) >= 0); }); paint(); }
    else if(a === "pick"){ S.edit[k] = t.dataset.n; if(document.activeElement) document.activeElement.blur(); savePhone(k, "tap"); }
    else if(a === "geo") askLoc();
    else if(a === "qr") qrOpen(k);
    else if(a === "plc") plPick(t.dataset.n);
    else if(a === "closeok"){ var cl = S.close; if(cl){ push({ day: cl.day, k: cl.k, act: "loc", lat: cl.f.lat, lng: cl.f.lng, acc: cl.f.acc }); keepSpot(cl.k, cl.day, { lat: cl.f.lat, lng: cl.f.lng }); toast("Place saved"); } shutSheet(); if(S.last) mark(S.last.ks); paint(); }
    else if(a === "geohelp"){ S.geoHelp = 1; paint(); }
    else if(a === "mappick"){ if(S.sheet) mapPick(S.sheet.day, S.sheet.k); else if(k) mapPick(cx().day, k); }
    else if(a === "plhome") plPick(PL.L[0][0], 1);
    else if(a === "homeask"){ S.sheet = null; askSheet(cx().day, k, Date.now()); if(S.sheet) S.sheet.home = 1; paint(); }
    else if(a === "plall"){ if(S.sheet) S.sheet.all = 1; paint(); }
    else if(a === "geono"){ S.noGeo = Date.now() + 20 * 60e3; shutSheet(); if(S.last) mark(S.last.ks); paint(); }
    else if(a === "map") openMap();
    else if(a === "take") take(k);
    else if(a === "undo"){ S.unask = ""; undo(k); }
    else if(a === "unask"){ S.unask = k; paint(); }
    else if(a === "refresh"){ S.at = 0; paint(); refresh(); }
    else if(a === "fnd"){ S.fnd = !S.fnd; S.fq = ""; paint(); var fi = document.getElementById("rtFq"); if(fi) fi.focus(); }
    else if(a === "kot"){ S.ask = !S.ask; paint(); if(S.ask) loadParcels(); }
    else if(a === "mine") addKot(k.slice(1));
    else if(a === "kotgo") addKot(S.kotv);
    else if(a === "prev") goDay(-1);
    else if(a === "next") goDay(1);
    else if(a === "today"){ S.edit = {}; S.open = {}; S.view = ""; paint(); window.scrollTo(0, 0); }
    else if(a === "bellon") bell(true);
    else if(a === "belloff") bell(false);
    else if(a === "rename") rename();
    else if(a === "install"){ var o = window.__hayatOffer; if(o){ o.prompt(); window.__hayatOffer = null; paint(); } }
    else if(a === "noinst"){ save("hayat-rider-inst", String(Date.now() + 7 * 864e5)); paint(); }
  });
  /* Call / WhatsApp on a number not saved yet: let the phone open first, then save it */
  root && root.addEventListener("click", function(e){ var t = e.target.closest("[data-keep]"); if(t){ var k = t.dataset.keep; setTimeout(function(){ if(n10(S.edit[k] || "").length === 10) savePhone(k); }, 400); } });
  root && root.addEventListener("change", function(e){ var a = e.target; if(a.dataset && a.dataset.rtarea && a.value){ var n = a.value; a.blur(); areaSet(a.dataset.day, a.dataset.rtarea, n); } });
  root && root.addEventListener("input", function(e){ if(e.target.id === "rtFq"){ S.fq = e.target.value; var c = e.target.selectionStart; paint(); var f = document.getElementById("rtFq"); if(f){ f.focus(); try{ f.setSelectionRange(c, c); }catch(x){} } return; } if(e.target.id === "rtKot"){ S.kotv = e.target.value; return; } var k = e.target.dataset && e.target.dataset.rtin; if(!k) return; S.edit[k] = e.target.value; var n = n10(S.edit[k]); if(/^[6-9]\d{9}$/.test(n) && !S.look[n]) lookup(n); find(String(S.edit[k]).replace(/\D/g, "").slice(0, 10)); hints(); });
  root && root.addEventListener("keydown", function(e){
    if(e.key !== "Enter") return;
    if(e.target.id === "rtName") join();
    else if(e.target.id === "rtKot") addKot(S.kotv);
    else if(e.target.dataset && e.target.dataset.rtin) savePhone(e.target.dataset.rtin);
  });
  window.addEventListener("hayat-offer", paint);

  window.RIDER_TILL = { S: S, flush: flush, qGet: qGet, refresh: refresh, paint: paint, isDelivery: isDelivery, tms: tms };
  if(S.tok) lastDay();
  paint(); if(!LOCAL && "serviceWorker" in navigator) navigator.serviceWorker.register("sw.js", { updateViaCache: "none" }).catch(function(){});   /* the page itself opens without signal */
  geoPerm().then(function(p){ if(p) geoTell(); });
  if(S.tok){ flush(); refresh(); }
  autoStart();
  window.addEventListener("online", function(){ if(!S.tok) autoStart(); });
})();
