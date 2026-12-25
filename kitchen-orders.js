/* v772 KITCHEN ORDERS: which dish belongs to which kitchen, and the tickets a kitchen sees. ONE file for the kitchen screen (kds.html), the
   waiter app (captain.js), the masters' page (kitchen.html) and the tests - before, the dish list was copied in two of them and had drifted.
   Majid, 25 Dec 2026: "we will start showing them the order and allow them to mark preparing or queue". Pure functions, no page code.

   Where an order comes from: VMENU, through two reads that carry the same KOT number:
     vm_open/{kot}              only orders not paid yet, 3-13 s after the KOT; its lines have no time of their own
     vm_daylog/{day}.records.kN every order with each line's own KOT time, up to 60 s later; a parcel paid at the counter is only here
   The kitchens' marks: kds_state/{id} (prepAt = cooking) and kds/{id} (doneAt = ready); id = kitchen _ order _ KOT minute. */
(function(root){
  "use strict";
  var IST = 5.5 * 3600e3;
  /* the kitchens = the masters of the Kitchen app; min = minutes a plate usually takes there (late = twice that, or 20 min) */
  var KIT = {
    grill:    { n: "Alfaham & shawaya",  min: 10 },
    mandi:    { n: "Mandi",              min: 4 },
    fish:     { n: "Fish",               min: 12 },
    gravy:    { n: "Chinese & gravy",    min: 15 },
    fry:      { n: "Broast & fried",     min: 10 },
    juice:    { n: "Juice",              min: 5 },
    shawarma: { n: "Shawarma",           min: 6 },
    bread:    { n: "Porotta & chapati",  min: 6 },
    meals:    { n: "Meals & biriyani",   min: 4 },
    tea:      { n: "Tea & coffee",       min: 3 }
  };
  var ALL = Object.keys(KIT);
  /* what one phone or tablet shows; anyone can pick other kitchens on his own screen */
  var SCREENS = {
    grill:    { n: "Alfaham & shawaya", st: ["grill"] },
    mandi:    { n: "Mandi",             st: ["mandi"] },
    gravy:    { n: "Chinese & gravy",   st: ["gravy"] },
    fish:     { n: "Fish",              st: ["fish"] },
    fry:      { n: "Broast & juice",    st: ["fry", "juice"] },
    shawarma: { n: "Shawarma",          st: ["shawarma"] },
    meals:    { n: "Meals, porotta, tea", st: ["meals", "bread", "tea"] },
    all:      { n: "All kitchens",      st: ALL }
  };
  /* the masters of kitchen.html -> their screen here */
  var MASTER = { chinese: "gravy", alfaham: "grill", fish: "fish", fried: "fry", mandi: "mandi", shawarma: "shawarma" };

  var BOTTLED = /7 ?UP|SPRITE|PEPSI|COCA|COCO ?COLA|COKE|\bSLICE\b|MIRINDA|FANTA|THUMB?S ?UP|LIMCA|MAAZA|FROOTI|\bDEW\b|RED ?BULL|\bSTING\b|BISLERI|KINLEY|AQUAFINA|MINERAL|MENIRAL|WATER BOTTLE|BOTTLE WATER|APPY|\bFIZZ\b|LITCHI|\bTILO\b|KOPCO|SMOODH|POOMIN|DAILEE|\bCAN\b|\bPET\b|\d+ ?ML\b|\d ?LTR\b/i;
  var NOTFOOD = /^PARCEL( CHARGE)?S?$|PAPER PLATE|PAPER GLASS|BILL ZERO|CONTAINER|DELIVERY CHARGE|PARTY HALL|SNACKS|BURFI|PEANUT|FRUIT UP|\bCAKE\b|CHOCOLATE$|CREAM BELL|CAVINS|\bBUN\b|GULAB|BADAM|BISCUIT|KHALASI|BARBICAN|NIMBOOZ|ENERGY|CANDY|PAYASAM/i;   /* bought ready-made, taken from the counter */

  /* the kitchens one dish needs. [] = no kitchen (bottles, plates); null = no rule knows it */
  function station(name){
    var u = String(name || "").toUpperCase().replace(/^TAKEAWAY:/, "").replace(/\s+/g, " ").trim(), R = function(x){ return x.test(u); };
    if(!u || R(NOTFOOD) || R(BOTTLED)) return [];
    if(R(/MAYONNAISE/)) return ["mandi"];
    if(R(/SHAWARMA|(RUMALI|POROTTA|SAMOONI|BURGER) (ROLL|PLATE|FULL ME[AE]T)/)) return ["shawarma"];
    var mandi = R(/MANDH?I/), fish = R(/FISH|AILA|AYALA|POMFRET|AVOLI|PRAWN|CHEMMEEN|MANDAL|CHEMBALLY|VATTA|SQUID|KOONTHAL|NEYMEEN|MATHI|SEER/);
    var alf = !fish && (R(/ALFAHAM|ALFHAM|ALFAM|MASALAFAHAM|SHAWAYA/) || (R(/PERI ?PERI|HONEY|KANTHARI|AFGHANI|DYNAMIC|CREAMY/) && R(/MANDH?I|ONLY/)));
    if(alf) return mandi ? ["grill", "mandi"] : ["grill"];
    if(mandi) return fish ? ["fish", "mandi"] : ["mandi"];
    if(fish) return R(/MEALS/) ? ["fish", "meals"] : ["fish"];
    if(R(/BROAST|FRIES|WINGS|NUGGET|STRIPS|POPCORN|FRIED CHICKEN|LOLLIPOP/)) return ["fry"];
    if(R(/POROTTA|PAROTTA|CHAPATI|CHAPATHI|RUMALI|ROTT?I\b|KUBOOS|PATHARI|PATHIRI|APPAM/)) return ["bread"];
    if(R(/MEALS|BIRIYANI|BIRYANI|THOSAI|DOSA|OMELETTE|OMLETTE|^EGG$/)) return ["meals"];
    if(R(/\bTEA\b|COFFE|HORLICKS|BOOST|^(HOT )?MILK/)) return ["tea"];
    if(R(/SALAD WITH|JUICE|MOJITO|\bLIME\b|AVIL|SHAKE|SCOOP|SCOTCH|FALOODA|ICE ?CREAM|TENDER|CHICCKU|CHIKKU|LAGOON|PINEAPPLE|WATER ?MELON|\bMINT\b|LASSI|SMOOTHIE|SARBATH/) && !R(/SAUCE/)) return ["juice"];
    if(R(/RICE|NOODLE|NOODEL|CHILLI|MANCHURIAN|CHICKEN|\b65\b|GARLIC|DRAGON|KONDATTAM|BEEF|MUTTON|SOUP|GHEE|SALAD|KADAI|PANEER|KORMA|PEPPER|MASALA|CURRY|ROAST|GOBI|MUSHROOM|GRAVY|\bVEG\b|\bDAL\b|EGG/)) return ["gravy"];
    return null;
  }
  /* the same, never dropping a dish: an unknown name goes to the kitchen the waiter's app gave it, else to Meals (the main kitchen) */
  function stationsOf(name, given, kit){
    if(kit === "NO KOT") return [];
    var s = station(name); if(s) return s;
    given = String(given || "").toLowerCase(); if(given === "none") return []; if(given === "shawaya") return ["grill"];
    if(KIT[given]) return [given]; if(SCREENS[given]) return [SCREENS[given].st[0]]; return ["meals"];
  }

  /* VMENU writes India time without a zone; the open-orders list writes it with Z */
  function tms(v){ if(!v) return 0; if(typeof v === "number") return v; if(typeof v === "object"){ if(v.toMillis) return v.toMillis(); if(v.seconds != null) return v.seconds * 1000; return 0; }
    var s = String(v).replace(" ", "T"); if(!/[zZ]$|[+-]\d\d:?\d\d$/.test(s)) s += "+05:30"; var t = Date.parse(s); return isNaN(t) ? 0 : t; }
  function bizDay(now){ return new Date((now || Date.now()) + IST - 5 * 3600e3).toISOString().slice(0, 10); }
  function invOf(day, kot){ return day.slice(2).replace(/-/g, "") + "k" + kot; }   /* 261225k55: a KOT number starts again every day */

  /* "Alfaham Mandi Half" -> name + size, so the size can stand out */
  function dish(n){ var t = String(n || "").toLowerCase().replace(/\s+/g, " ").trim().replace(/(^|[\s(\-])([a-z])/g, function(m, a, b){ return a + b.toUpperCase(); }), m = /\b(Full|Half|Qtr|Quarter)\b/.exec(t);
    return { n: t.replace(/\b(Full|Half|Qtr|Quarter)\b/, "").replace(/\(\s*\)/, "").replace(/\s+/g, " ").trim() || t, z: m ? (m[1] === "Quarter" ? "Qtr" : m[1]) : "" }; }

  /* what the cashier's comment says about this order: for a later time, a delivery, or nothing worth showing */
  var DELIV = /^(d\.?m+\w*|hd|h\.d|deliv\w*|home ?del\w*|zomato|swiggy)\b/i;
  function noteTime(n, base){ var m = /(?:^|\D)(\d{1,2})\s*[.:]\s*(\d{2})(?!\d)\s*(am|pm)?/i.exec(String(n || "")); if(!m || +m[1] > 12 || +m[2] > 59 || !base) return 0;
    var d = new Date(base + IST), day0 = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) - IST, h = +m[1] % 12, L = m[3] ? [h + (/pm/i.test(m[3]) ? 12 : 0)] : [h, h + 12, h + 24];
    for(var i = 0; i < L.length; i++){ var t = day0 + (L[i] * 60 + +m[2]) * 60e3; if(t > base + 5 * 60e3) return t - base < 13 * 3600e3 ? t : 0; } return 0; }

  /* one order of VMENU, both reads joined. rec = day log record (or null), open = open-orders entry (or null, its table is VMENU's own number:
     names = { number: "S 1" } from vm_meta/floor) */
  function order(kot, rec, open, day, names){
    var base = tms(rec && rec.createdAt) || tms(open && open.orderAt), have = {}, L = [], kots, last;
    ((rec && rec.items) || []).forEach(function(i){ if(!i || !i.n) return; var q = +i.q || 1; have[i.n] = (have[i.n] || 0) + q; L.push({ n: i.n, q: q, t: tms(i.kotAt) || base, kit: i.kit }); });
    if(open){ kots = (open.kots || []).map(tms).sort(); last = kots[kots.length - 1] || base; var now = {};
      (open.items || []).forEach(function(i){ if(i && i.n) now[i.n] = (now[i.n] || 0) + (+i.q || 1); });
      Object.keys(now).forEach(function(n){ var more = now[n] - (have[n] || 0); if(more > 0) L.push({ n: n, q: more, t: rec ? last : (kots && kots.length > 1 ? last : base) || last }); }); }   /* a line the day log has not seen yet is from the newest KOT */
    var r = rec || open || {}, sec = r.section || "", note = String(r.remarks || "").trim(); if(note === "null") note = "";
    var kind = (rec && rec.kind) || (/PARCEL/i.test(sec) ? "counter" : "dine"); if(kind !== "dine" && DELIV.test(note)) kind = "delivery";
    return { kot: +kot, inv: invOf(day, kot), day: day, kind: kind, base: base, lines: L, status: (rec && rec.status) || (open && open.status) || "open", due: tms(r.dueAt), paid: tms(rec && rec.settledAt), gone: rec && rec.status === "gone",
      table: rec && rec.table != null ? String(rec.table) : open && open.table != null ? String((names || {})[open.table] || open.table) : "", sec: sec, token: (rec && rec.token) || "", waiter: (rec && rec.waiter) || "", note: note, want: kind === "dine" ? 0 : noteTime(note, base),
      cuts: ((rec && rec.edits) || []).map(function(e){ return { n: e.item, q: +e.to || 1, t: tms(e.at), why: e.reason || "" }; }).filter(function(e){ return e.n && e.t; }) };   /* VMENU: "to" = how many were taken off */
  }
  /* an order of our own apps (orders / trial_orders): waiter app, counter, website. Each KOT keeps its own card; a removed dish is a cancel. */
  function webOrder(o, now){
    if(!o || !(o.kots || []).length || (o.noKds && !o.trial)) return null;
    var last = Math.max.apply(null, [+o.at || 0].concat(o.kots.map(function(k){ return +k.at || 0; }))); if(now - last > 12 * 3600e3) return null;   /* a tablet left on for days must not keep old tickets */
    var gone = o.status === "cancelled" || (o.status === "delivered" && (o.mode === "delivery" || o.type === "delivery" || o.type === "pickup")), dine = o.mode === "dinein", L = [], cuts = [];   /* a PAID counter bill keeps its uncooked tickets */
    o.kots.forEach(function(k){ (k.lines || []).forEach(function(l){ if(l.station === "none" || (k.skip && k.skip.indexOf(l.station) >= 0)) return; var lb = l.note && l.base != null ? l.base : l.label, n = l.name + (lb ? " (" + lb + ")" : "");
      if(k.kind === "cancel"){ cuts.push({ n: n, q: +l.q || 1, t: +k.at || 0, why: k.reason || "" }); return; }
      var hold = !!(k.hold && !k.fireAt), t = +(k.fireAt || k.at) || last; L.push({ n: n, q: +l.q || 1, t: t, st: l.station || "", nt: l.note || "", rk: Math.round((+k.at || t) / 60e3) + "r" + k.n, hold: hold, fire: +k.fireAt || 0, pri: k.pri || "", kn: k.note || "", no: k.n }); }); });
    return { kot: o.token || String(o.id).slice(-4), inv: "w" + o.id, web: true, id: o.id, kind: dine ? "dine" : (o.mode === "delivery" || (o.kitchenAt && o.type !== "pickup")) ? "delivery" : "counter", base: +o.at || last, lines: L, cuts: cuts, status: o.status || "", due: 0, paid: 0, gone: gone, table: o.table || "", sec: dine ? o.section || "" : "", token: o.token || (o.kitchenAt ? o.id : ""),
      waiter: String(o.by || "").replace(/^SIM \u00b7 /, ""), note: o.note || "", want: 0, trial: !!o.trial, online: !!o.kitchenAt, cust: o.kitchenAt ? o.name || "" : "", pax: +o.pax || 0 };
  }
  var SEC = { "AC": "AC", "NON AC": "Non AC", "HUT": "Hut", "JUICY HUT": "Juice hut" };
  function place(o){ var sec = SEC[o.sec] || o.sec || ""; return o.kind === "dine" ? { a: "Table " + (o.table || "?"), b: String(o.table || "").toUpperCase().indexOf(String(o.sec || "-").toUpperCase()) === 0 ? "" : sec } : { a: (o.kind === "delivery" ? "Delivery" : "Parcel") + (o.token ? " " + o.token : ""), b: o.token ? "" : "KOT " + o.kot }; }

  /* every ticket of the given kitchens, one per KOT round. marks: { id: { p: cooking since, r: ready at } }.
     A ticket leaves by itself, so a screen nobody taps never fills up: a table's when its bill is printed after that KOT (the food is eaten), a parcel's
     or an old one after `keep` minutes. */
  var KEEP = { dine: 75, counter: 45, delivery: 60 }, SAME = 180e3;
  /* v774: a waiter often sends one table's order as three or four KOTs in a row (25 Dec, 11 PM: four cards for one table). KOTs of one order within
     3 minutes are one ticket; what comes after somebody said Ready is a new one. Our own apps keep one card per KOT (rk). */
  function rounds(o, marks){ var cur = null, min = function(t){ return String(Math.round(t / 60e3)); };
    o.lines.slice().sort(function(a, b){ return a.t - b.t; }).forEach(function(l){ if(l.rk){ l.g = l.rk; return; } if(!cur || l.t - cur.t > SAME) cur = { t: l.t, k: min(l.t) };
      var r = 0; stationsOf(l.n, l.st, l.kit).forEach(function(s){ var m = marks[s + "_" + o.inv + "_" + cur.k]; if(m && m.r > r) r = m.r; }); if(r && l.t > r) cur = { t: l.t, k: min(l.t) === cur.k ? cur.k + "b" : min(l.t) }; l.g = cur.k; }); }
  function tickets(orders, st, marks, now){
    var out = [], mine = {}; (st || ALL).forEach(function(s){ mine[s] = 1; }); marks = marks || {};
    orders.forEach(function(o){
      var by = {}, first = Infinity; rounds(o, marks);
      o.lines.forEach(function(l){ if(l.t < first) first = l.t; var s = stationsOf(l.n, l.st, l.kit).filter(function(x){ return mine[x]; }); if(!s.length) return;
        var k = l.g, g = by[k] = by[k] || { t: l.t, st: {}, items: [], hold: !!l.hold, fire: l.fire || 0, pri: l.pri || "", kn: l.kn || "", no: l.no }; if(l.t < g.t) g.t = l.t; s.forEach(function(x){ g.st[x] = 1; });
        var same = g.items.filter(function(i){ return i.raw === l.n && (i.nt || "") === (l.nt || ""); })[0]; if(same) same.q += l.q; else g.items.push(Object.assign({ raw: l.n, q: l.q, nt: l.nt || "", st: s }, dish(l.n))); });
      Object.keys(by).forEach(function(k){ var g = by[k], S = Object.keys(g.st), ids = S.map(function(s){ return s + "_" + o.inv + "_" + k; }), M = ids.map(function(i){ return marks[i] || {}; });
        var ready = M.every(function(m){ return m.r; }), prep = M.some(function(m){ return m.p || m.r; }), from = o.want && o.want - g.t > 25 * 60e3 ? o.want - 25 * 60e3 : g.t, min = Math.max.apply(null, S.map(function(s){ return KIT[s].min; }));
        var P = M.map(function(m){ return m.p || 0; }).filter(Boolean), Z = M.map(function(m){ return m.r || 0; });
        if(o.gone) return; if(!ready){ if(now - from > (o.web ? 720 : KEEP[o.kind] || 60) * 60e3) return; if(o.kind === "dine" && !o.web && now - g.t > Math.max(15, min * 1.5) * 60e3 && ((o.due && o.due >= g.t) || (o.paid && o.paid >= g.t))) return; }   /* a bill printed early does not hide food that is still cooking */
        var age = Math.max(0, (now - from) / 60e3);
        out.push({ id: ids[0], ids: ids, st: S, k: "k" + o.kot, inv: o.inv, round: k, t: g.t, from: from, items: g.items, o: o, add: g.t - first > SAME, want: o.want && o.want > now ? o.want : 0, later: !!(o.want && now < from && !prep), hold: g.hold, fire: g.fire, pri: g.pri, kn: g.kn, no: g.no, min: min,
          state: ready ? "ready" : prep ? "prep" : "new", done: S.filter(function(s, i){ return M[i].r; }), p: P.length ? Math.min.apply(null, P) : 0, r: ready ? Math.max.apply(null, Z) : 0, age: age, lvl: age >= Math.max(20, min * 2) ? "red" : age >= Math.max(12, min * 1.4) ? "amb" : "ok" }); });
    });
    /* urgent first, then oldest first; an order for a later time takes its place when its time comes */
    return out.sort(function(a, b){ return (b.pri === "urgent") - (a.pri === "urgent") || a.from - b.from || (+a.o.kot || 0) - (+b.o.kot || 0); });
  }
  /* dishes taken off after the KOT went to the kitchen, for 20 minutes or until somebody says "seen" */
  function cancels(orders, st, marks, now){
    var out = [], mine = {}; (st || ALL).forEach(function(s){ mine[s] = 1; });
    orders.forEach(function(o){ (o.cuts || []).forEach(function(e){ var s = stationsOf(e.n).filter(function(x){ return mine[x]; }); if(!s.length || now - e.t > 20 * 60e3 || e.t > now + 60e3) return;
      var id = "x" + s[0] + "_" + o.inv + "_" + Math.round(e.t / 1000); if((marks[id] || {}).r) return; out.push(Object.assign({ id: id, st: s, inv: o.inv, o: o, q: e.q, t: e.t, why: e.why }, dish(e.n))); }); });
    return out.sort(function(a, b){ return b.t - a.t; });
  }
  /* "to make now": the same dish over all open tickets */
  function sums(T){ var m = {}; T.forEach(function(t){ if(t.state === "ready" || t.later || t.hold) return; t.items.forEach(function(i){ var k = i.n, x = m[k] = m[k] || { n: k, q: 0, z: {} }; x.q += i.q; x.z[i.z || ""] = (x.z[i.z || ""] || 0) + i.q; }); }); return Object.keys(m).map(function(k){ return m[k]; }).sort(function(a, b){ return b.q - a.q; }); }

  /* ---------- the reader: VMENU's orders of today, live. on(orders, info) is called at every change. o = { fs, db, cfg: firebase config, on } */
  function fv(v){ if(!v) return null; if("stringValue" in v) return v.stringValue; if("integerValue" in v) return +v.integerValue; if("doubleValue" in v) return v.doubleValue; if("booleanValue" in v) return v.booleanValue; if("timestampValue" in v) return v.timestampValue;
    if("mapValue" in v){ var o = {}, f = v.mapValue.fields || {}; for(var k in f) o[k] = fv(f[k]); return o; } if("arrayValue" in v) return (v.arrayValue.values || []).map(fv); return null; }
  function watch(o){
    var S = { day: bizDay(), open: {}, recs: {}, ver: {}, upd: "", n: 0, at: 0, err: "" }, off = null, busy = false, stop = false, DOC = "projects/" + o.cfg.projectId + "/databases/(default)/documents";
    var F = ["kind", "status", "createdAt", "dueAt", "settledAt", "token", "table", "section", "remarks", "waiter", "items", "edits"];
    function read(paths){ return fetch((o.base || "https://firestore.googleapis.com/v1") + "/" + DOC + ":batchGet?key=" + encodeURIComponent(o.cfg.apiKey || ""), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ documents: [DOC + "/vm_daylog/" + S.day], mask: { fieldPaths: paths } }) })
      .then(function(r){ if(!r.ok) throw new Error("day log " + r.status); return r.json(); }).then(function(a){ var d = (a || []).filter(function(x){ return x.found; })[0]; return d ? fv({ mapValue: d.found }) : {}; }); }
    function list(){ var ks = {}, out = []; Object.keys(S.open).forEach(function(k){ ks[k] = 1; }); Object.keys(S.recs).forEach(function(k){ ks[k] = 1; }); Object.keys(ks).forEach(function(k){ var x = order(k, S.recs[k], S.open[k], S.day, S.names); if(x.base && x.lines.length + x.cuts.length) out.push(x); }); return out; }
    function emit(){ if(!stop) o.on(list(), S); }
    /* small reads: the stamp first; when it moved, the version of the last 50 orders; then only the orders that changed */
    async function poll(){ if(busy || stop || (typeof document !== "undefined" && document.hidden)) return; busy = true;
      try{ var d = bizDay(); if(d !== S.day){ S.day = d; S.recs = {}; S.ver = {}; S.upd = ""; S.n = 0; }
        var h = await read(["updatedAt", "count"]); S.err = "";
        if(h.updatedAt && h.updatedAt !== S.upd){ var top = Math.max(+h.count || 0, S.n, 0), i, P = []; Object.keys(S.open).forEach(function(k){ if(+k > top) top = +k; }); for(i = Math.max(1, top - 45); i <= top + 6; i++) P.push(i); Object.keys(S.open).forEach(function(k){ if(P.indexOf(+k) < 0) P.push(+k); });
          var a = (await read([].concat.apply([], P.map(function(k){ return ["records.k" + k + ".ver", "records.k" + k + ".createdAt"]; })))).records || {}, need = Object.keys(a).filter(function(k){ var x = a[k], n = k.slice(1); if(+n > S.n) S.n = +n; return x && x.createdAt && x.ver !== S.ver[n] && (S.open[n] || Date.now() - tms(x.createdAt) < 110 * 60e3); });
          if(need.length){ var b = (await read([].concat.apply([], need.map(function(k){ return F.map(function(f){ return "records." + k + "." + f; }); })))).records || {}; need.forEach(function(k){ if(b[k]){ S.recs[k.slice(1)] = b[k]; S.ver[k.slice(1)] = a[k].ver; } }); }
          Object.keys(S.recs).forEach(function(k){ if(!S.open[k] && Date.now() - tms(S.recs[k].createdAt) > 5 * 3600e3){ delete S.recs[k]; delete S.ver[k]; } }); S.upd = h.updatedAt; }
        S.at = Date.now(); }catch(e){ S.err = String(e && e.message || e); } busy = false; emit(); }
    S.names = {}; if(o.fs.getDoc) o.fs.getDoc(o.fs.doc(o.db, "vm_meta", "floor")).then(function(d){ var x = d && d.exists && d.exists() ? d.data() : {}; (x.tables || []).forEach(function(t){ if(t && t.id != null && t.name) S.names[t.id] = t.name; }); emit(); }, function(){});
    off = o.fs.onSnapshot(o.fs.collection(o.db, "vm_open"), function(snap){ S.open = {}; (snap.docs || []).forEach(function(d){ var x = d.data(), t = tms(x.orderAt); if(t && bizDay(t) === S.day) S.open[d.id] = x; }); S.openAt = Date.now(); emit(); }, function(e){ S.err = String(e && (e.code || e.message) || e); emit(); });
    var iv = setInterval(poll, 25e3); poll(); if(typeof document !== "undefined") document.addEventListener("visibilitychange", function(){ if(!document.hidden) poll(); });
    return { stop: function(){ stop = true; clearInterval(iv); if(off) off(); }, poll: poll, S: S };
  }

  root.KitchenOrders = { watch: watch, webOrder: webOrder, KIT: KIT, ALL: ALL, SCREENS: SCREENS, MASTER: MASTER, KEEP: KEEP, station: station, stationsOf: stationsOf, tms: tms, bizDay: bizDay, invOf: invOf, dish: dish, noteTime: noteTime, order: order, place: place, tickets: tickets, cancels: cancels, sums: sums };
  if(typeof module !== "undefined" && module.exports) module.exports = root.KitchenOrders;
})(typeof window !== "undefined" ? window : globalThis);
