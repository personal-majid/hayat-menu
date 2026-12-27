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
  /* the kitchens = the masters of the Kitchen app; min = minutes a plate usually takes there (late = twice that, or 20 min).
     Majid, 26 Dec: "Meals is prepared 1 time, tea waiters prepare, alfaham and gravies are prepared live": meals, biriyani and tea are no kitchen
     tickets; live = cooked to order, so it has a Preparing step; the others are only put on the plate, one tap: Ready. */
  var KIT = {
    grill:    { n: "Alfaham & shawaya",  min: 10, live: 1 },
    gravy:    { n: "Chinese & gravy",    min: 15, live: 1 },
    fish:     { n: "Fish",               min: 12, live: 1 },
    fry:      { n: "Broast & fried",     min: 10, live: 1 },
    mandi:    { n: "Mandi",              min: 4 },
    bread:    { n: "Porotta & chapati",  min: 6 },
    juice:    { n: "Juice",              min: 5 },
    shawarma: { n: "Shawarma",           min: 6 }
  };
  var ALL = Object.keys(KIT);
  /* what one phone or tablet shows; anyone can pick other kitchens on his own screen */
  var SCREENS = {
    grill:    { n: "Alfaham & shawaya", st: ["grill"] },
    gravy:    { n: "Chinese & gravy",   st: ["gravy"] },
    fish:     { n: "Fish",              st: ["fish"] },
    fry:      { n: "Broast & juice",    st: ["fry", "juice"] },
    mandi:    { n: "Mandi",             st: ["mandi"] },
    shawarma: { n: "Shawarma",          st: ["shawarma"] },
    bread:    { n: "Porotta & chapati", st: ["bread"] },
    all:      { n: "All kitchens",      st: ALL }
  };
  /* the masters of kitchen.html -> their screen here */
  var MASTER = { chinese: "gravy", alfaham: "grill", fish: "fish", fried: "fry", mandi: "mandi", shawarma: "shawarma", porotta: "bread" };

  var BOTTLED = /7 ?UP|SPRITE|PEPSI|COCA|COCO ?COLA|COKE|\bSLICE\b|MIRINDA|FANTA|THUMB?S ?UP|LIMCA|MAAZA|FROOTI|\bDEW\b|RED ?BULL|\bSTING\b|BISLERI|KINLEY|AQUAFINA|MINERAL|MENIRAL|WATER BOTTLE|BOTTLE WATER|APPY|\bFIZZ\b|LITCHI|\bTILO\b|KOPCO|SMOODH|POOMIN|DAILEE|\bCAN\b|\bPET\b|\d+ ?ML\b|\d ?LTR\b/i;
  var NOTFOOD = /^PARCEL( CHARGE)?S?$|PAPER PLATE|PAPER GLASS|BILL ZERO|CONTAINER|DELIVERY CHARGE|PARTY HALL|SNACKS|BURFI|PEANUT|FRUIT UP|\bCAKE\b|CHOCOLATE$|CREAM BELL|CAVINS|\bBUN\b|GULAB|BADAM|BISCUIT|KHALASI|BARBICAN|NIMBOOZ|ENERGY|CANDY|PAYASAM/i;   /* bought ready-made, taken from the counter */

  /* the kitchens one dish needs. [] = no kitchen (bottles, plates); null = no rule knows it */
  function station(name){
    var u = String(name || "").toUpperCase().replace(/^TAKEAWAY:/, "").replace(/\s+/g, " ").trim(), R = function(x){ return x.test(u); };
    if(!u || R(NOTFOOD) || R(BOTTLED)) return [];
    if(R(/MAYONNAISE/)) return ["mandi"];
    if(R(/SHAWARMA|(RUMALI|POROTTA|SAMOONI|BURGER) (ROLL|PLATE|FULL ME[AE]T)/)) return ["shawarma"];
    var mandi = R(/MANDH?I/), fish = R(/FISH|AILA|AYALA|POMFRET|AVOLI|PRAWN|CHEMMEEN|MANDAL|CHEMBALLY|VATTA|SQUID|KO?U?O?NTHAL|NEYMEEN|MATHI|SEER/);
    var alf = !fish && (R(/ALFAHAM|ALFHAM|ALFAM|MASALAFAHAM|SHAWAYA/) || (R(/PERI ?PERI|HONEY|KANTHARI|AFGHANI|DYNAMIC|CREAMY/) && R(/MANDH?I|ONLY/)));
    if(alf) return mandi ? ["grill", "mandi"] : ["grill"];
    if(mandi) return fish ? ["fish", "mandi"] : ["mandi"];
    if(fish) return ["fish"];
    if(R(/BROAST|FRIES|WINGS|NUGGET|STRIPS|POPCORN|\bPOPS\b|FRIED CHICKEN|LOLLIPOP/)) return ["fry"];
    if(R(/POROTTA|PAROTTA|CHAPATI|CHAPATHI|RUMALI|ROTT?I\b|KUBOOS|PATHARI|PATHIRI|APPAM/)) return ["bread"];
    if(R(/MEALS|BIRIYANI|BIRYANI/)) return [];   /* made once, served from the pot */
    if(R(/THOSAI|DOSA|OMELETTE|OMLETTE|^EGG$/)) return ["bread"];   /* from the porotta plate */
    if(R(/\bTEA\b|COFFE|HORLICKS|BOOST|^(HOT )?MILK/)) return [];   /* the waiters make it */
    if(R(/SALAD WITH|JUICE|MOJITO|\bLIME\b|AVIL|SHAKE|SCOOP|SCOTCH|FALOODA|ICE ?CREAM|TENDER|CHICCKU|CHIKKU|LAGOON|PINEAPPLE|WATER ?MELON|\bMINT\b|LASSI|SMOOTHIE|SARBATH/) && !R(/SAUCE/)) return ["juice"];
    if(R(/RICE|NOODLE|NOODEL|CHILLI|MANCHURIAN|CHICKEN|\b65\b|GARLIC|DRAGON|KONDATTAM|BEEF|MUTTON|SOUP|GHEE|SALAD|KADAI|PANEER|KORMA|PEPPER|MASALA|CURRY|ROAST|GOBI|MUSHROOM|GRAVY|\bVEG\b|\bDAL\b|EGG/)) return ["gravy"];
    return null;
  }
  /* the same, never dropping a dish: an unknown name goes to the kitchen the waiter's app gave it, else to Chinese & gravy */
  function stationsOf(name, given, kit){
    if(kit === "NO KOT") return [];
    var s = station(name); if(s) return s;
    given = String(given || "").toLowerCase(); if(given === "none") return []; if(given === "shawaya") return ["grill"]; if(given === "tea" || given === "meals") return [];
    if(KIT[given]) return [given]; if(SCREENS[given]) return [SCREENS[given].st[0]]; return ["gravy"];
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

  var clean = function(n){ return String(n == null ? "" : n).replace(/\s+/g, " ").trim(); };   /* the day log keeps a space at the end of some names, the open list does not: one dish was shown as two */
  /* A parcel's lines carry no time of their own in VMENU. `mem` remembers when this screen first saw each plate, so a dish added later stays its own
     ticket instead of sliding into the first one, which may be ready already. */
  function remember(mem, all, base, last, now){
    var had = !!mem._, neu = last > (mem._ || 0) ? last : now; Object.keys(mem).forEach(function(n){ if(n !== "_" && !all[n]) delete mem[n]; });
    Object.keys(all).forEach(function(n){ var L = mem[n] = mem[n] || [], q = L.reduce(function(a, x){ return a + x.q; }, 0), d = all[n] - q; if(d > 0) L.push({ q: d, t: had ? neu : base }); while(d < 0 && L.length){ var x = L[L.length - 1], c = Math.min(x.q, -d); x.q -= c; d += c; if(!x.q) L.pop(); } });
    mem._ = Math.max(mem._ || 0, last || base); }
  /* one order of VMENU, both reads joined. rec = day log record (or null), open = open-orders entry (or null, its table is VMENU's own number:
     x.names = { number: "S 1" } from vm_meta/floor). x.mem: see above; x.table: the last table seen (VMENU drops it when the bill is paid) */
  function order(kot, rec, open, day, x){
    x = x || {}; var base = tms(rec && rec.createdAt) || tms(open && open.orderAt), have = {}, now = {}, kit = {}, L = [], r = rec || open || {}, sec = r.section || "", note = clean(r.remarks); if(note === "null") note = "";
    var kots = ((rec && rec.kots) || []).concat((open && open.kots) || []).map(tms).filter(Boolean).sort(function(a, b){ return a - b; }), last = kots[kots.length - 1] || base, dine = rec && rec.kind ? rec.kind === "dine" : !/PARCEL/i.test(sec);
    ((rec && rec.items) || []).forEach(function(i){ var n = clean(i && i.n); if(!n) return; var q = +i.q || 1; have[n] = (have[n] || 0) + q; kit[n] = i.kit; if(dine) L.push({ n: n, q: q, t: tms(i.kotAt) || base, kit: i.kit }); });
    ((open && open.items) || []).forEach(function(i){ var n = clean(i && i.n); if(n) now[n] = (now[n] || 0) + (+i.q || 1); });
    var all = {}, mem = x.mem || {}; Object.keys(have).concat(Object.keys(now)).forEach(function(n){ all[n] = Math.max(have[n] || 0, now[n] || 0); }); remember(mem, all, base, last, x.now || Date.now());
    /* A table's plates that the day log has not seen yet keep the time this screen first saw them (without a memory: the newest KOT). They all took the time of the
       newest KOT before: with two KOTs in a minute a card already tapped got another number and came back as a new order (order 71 of 20 Dec). */
    if(dine) Object.keys(all).forEach(function(n){ var more = all[n] - (have[n] || 0); if(x.mem) (mem[n] || []).slice().reverse().forEach(function(p){ var q = Math.min(more, p.q); if(q > 0){ more -= q; L.push({ n: n, q: q, t: p.t, kit: kit[n] }); } }); if(more > 0) L.push({ n: n, q: more, t: last, kit: kit[n] }); });
    else { Object.keys(all).forEach(function(n){ (mem[n] || []).forEach(function(p){ L.push({ n: n, q: p.q, t: p.t, kit: kit[n] }); }); }); }
    var kind = (rec && rec.kind) || (dine ? "dine" : "counter"); if(!dine && DELIV.test(note)) kind = "delivery";
    return { kot: +kot, inv: invOf(day, kot), day: day, kind: kind, base: base, last: last, lines: L, status: (rec && rec.status) || (open && open.status) || "open", due: tms(r.dueAt), paid: tms(rec && rec.settledAt), gone: !!(rec && rec.status === "gone"), goneAt: rec && rec.status === "gone" ? tms(rec.updated) : 0,
      also: ((rec && rec.joins) || []).map(function(j){ return j && j.fromKot != null ? invOf(day, j.fromKot) : ""; }).filter(Boolean),   /* tables put together: the marks of the other order still count */
      table: rec && rec.table != null ? String(rec.table) : open && open.table != null ? String((x.names || {})[open.table] || open.table) : x.table || "", sec: sec, token: (rec && rec.token) || "", waiter: (rec && rec.waiter) || "", note: note, want: dine ? 0 : noteTime(note, base),
      cuts: ((rec && rec.edits) || []).map(function(e){ return { n: clean(e.item), q: +e.to || 1, t: tms(e.at), why: e.reason || "" }; }).filter(function(e){ return e.n && e.t; }) };   /* VMENU: "to" = how many were taken off */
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

  /* every ticket of the given kitchens. marks: { id: { p: cooking since, r: ready at, u: newest KOT time the cook saw when he tapped } }.
     A ticket leaves by itself, so a screen nobody taps never fills up: a table's when its bill is printed after that KOT (the food is eaten), a parcel's
     or an old one after `keep` minutes. */
  var KEEP = { dine: 75, counter: 45, delivery: 60, web: 90 }, SAME = 180e3;
  /* the marks of one order in one kitchen: [{k, at, m}] (k = the minute the ticket began) */
  function marksFor(marks){ var by = {}; Object.keys(marks).forEach(function(id){ var i = id.lastIndexOf("_"), k = id.slice(i + 1); if(!/^\d+b*$/.test(k)) return; var a = id.slice(0, i); (by[a] = by[a] || []).push({ k: k, at: parseInt(k, 10) * 60e3, m: marks[id] }); }); return by; }
  /* One order for ONE kitchen, cut into tickets. A waiter often sends one table's order as three or four KOTs in a row: KOTs within 3 minutes are one ticket, but only until the cook taps Start or Ready on it. What comes later is a new ticket and rings.
     Only this kitchen's own marks count: Ready of one kitchen must not take a dish away from another. Our own apps keep one card per KOT (rk). */
  function split(o, s, marks, by){
    var G = [], cur = null, has = {}, mine = [o.inv].concat(o.also || []).reduce(function(a, i){ return a.concat((by || {})[s + "_" + i] || []); }, []), min = function(t){ return String(Math.round(t / 60e3)); }, mk = function(k){ var m = marks[s + "_" + o.inv + "_" + k]; for(var i = 0; !m && i < (o.also || []).length; i++) m = marks[s + "_" + o.also[i] + "_" + k]; return m; };
    o.lines.filter(function(l){ return stationsOf(l.n, l.st, l.kit).indexOf(s) >= 0; }).sort(function(a, b){ return a.t - b.t; }).forEach(function(l){
      if(l.rk){ var g = has[l.rk]; if(!g) G.push(g = has[l.rk] = { k: l.rk, t: l.t, last: l.t, L: [] }); g.L.push(l); g.last = Math.max(g.last, l.t); return; }
      var m = cur && mk(cur.k), seen = m && (m.p || m.r) ? m.u || Math.max(m.p || 0, m.r || 0) : 0;
      if(!cur || l.t - cur.t > SAME || (seen && l.t > seen) || (min(l.t) !== cur.k && mk(min(l.t)))){ var k = min(l.t);
        /* no tap under this minute, but a tap on a card that began up to 3 minutes before and already showed this dish (u = the newest KOT he saw): it is that card.
           Its first dish was taken off, or its time came a little later from the day log; it must not come back as a new order */
        if(!mk(k)) mine.forEach(function(x){ if(!has[x.k] && x.m.u && x.m.u >= l.t && l.t - x.at <= SAME + 60e3 && x.at - l.t <= 60e3) k = x.k; }); while(has[k]) k += "b"; cur = has[k] = { k: k, t: l.t, last: l.t, L: [] }; G.push(cur); }
      cur.L.push(l); cur.last = l.t; });
    G.forEach(function(g){ g.m = mk(g.k) || {}; }); return G; }
  function tickets(orders, st, marks, now){
    var out = []; st = st || ALL; marks = marks || {}; var idx = marksFor(marks);
    orders.forEach(function(o){ if(o.gone) return; var by = {}, order1 = Infinity; o.lines.forEach(function(l){ if(l.t < order1) order1 = l.t; });
      st.forEach(function(s){ split(o, s, marks, idx).forEach(function(g){ var f = g.L[0], c = by[g.k] = by[g.k] || { t: g.t, last: g.last, st: [], M: [], L: [], items: [], hold: !!f.hold, fire: f.fire || 0, pri: f.pri || "", kn: f.kn || "", no: f.no }; c.t = Math.min(c.t, g.t); c.last = Math.max(c.last, g.last); c.st.push(s); c.M.push(g.m);
        g.L.forEach(function(l){ if(c.L.indexOf(l) >= 0) return; c.L.push(l); var same = c.items.filter(function(i){ return i.raw === l.n && i.nt === (l.nt || ""); })[0]; if(same) same.q += l.q; else c.items.push(Object.assign({ raw: l.n, q: l.q, nt: l.nt || "", st: stationsOf(l.n, l.st, l.kit).filter(function(x){ return st.indexOf(x) >= 0; }) }, dish(l.n))); }); }); });
      Object.keys(by).forEach(function(k){ var g = by[k], S = g.st, M = g.M, ids = S.map(function(s){ return s + "_" + o.inv + "_" + k; });
        var ready = M.every(function(m){ return m.r; }), prep = M.some(function(m){ return m.p || m.r; }), from = o.want && o.want - g.t > 25 * 60e3 ? o.want - 25 * 60e3 : g.t, min = Math.max.apply(null, S.map(function(s){ return KIT[s].min; }));
        var P = M.map(function(m){ return m.p || 0; }).filter(Boolean), Z = M.map(function(m){ return m.r || 0; });
        if(!ready){ if(now - Math.max(from, o.kind === "dine" ? g.last : o.last || g.last) > KEEP[o.web ? "web" : o.kind] * 60e3) return; if(o.kind === "dine" && !o.web && now - g.last > Math.max(15, min * 1.5) * 60e3 && ((o.due && o.due >= g.last) || (o.paid && o.paid >= g.last))) return; }   /* a bill printed early does not hide food that is still cooking */
        var age = Math.max(0, (now - from) / 60e3);
        out.push({ id: ids[0], ids: ids, st: S, k: "k" + o.kot, inv: o.inv, round: k, t: g.t, last: g.last, from: from, items: g.items, o: o, add: g.t - order1 > SAME, want: o.want && o.want > now ? o.want : 0, later: !!(o.want && now < from && !prep), hold: g.hold, fire: g.fire, pri: g.pri, kn: g.kn, no: g.no, min: min, live: S.some(function(s){ return KIT[s].live; }),
          state: ready ? "ready" : prep ? "prep" : "new", done: S.filter(function(s, i){ return M[i].r; }), p: P.length ? Math.min.apply(null, P) : 0, r: ready ? Math.max.apply(null, Z) : 0, age: age, lvl: age >= Math.max(20, min * 2) ? "red" : age >= Math.max(12, min * 1.4) ? "amb" : "ok" }); });
    });
    /* urgent first, then oldest first; an order for a later time takes its place when its time comes */
    return out.sort(function(a, b){ return (b.pri === "urgent") - (a.pri === "urgent") || a.from - b.from || (+a.o.kot || 0) - (+b.o.kot || 0); });
  }
  /* dishes taken off after the KOT went to the kitchen, for 20 minutes or until somebody says "seen". A whole order dropped in VMENU has no line for it:
     then all its dishes count, unless its table was only joined to another one (o.joined) */
  function cancels(orders, st, marks, now){
    var out = []; st = st || ALL; marks = marks || {};
    orders.forEach(function(o){ var C = (o.cuts || []).map(function(e){ return Object.assign({ id: Math.round(e.t / 1000) }, e); }); if(o.gone && !o.joined && o.goneAt && now - o.base < 100 * 60e3) o.lines.forEach(function(l, i){ C.push({ n: l.n, kit: l.kit, q: l.q, t: o.goneAt, why: "whole order", id: "g" + i }); });
      C.forEach(function(e){ var s = stationsOf(e.n, "", e.kit).filter(function(x){ return st.indexOf(x) >= 0; }); if(!s.length || now - e.t > 20 * 60e3 || e.t > now + 60e3) return;
        var id = "x" + s[0] + "_" + o.inv + "_" + e.id; if((marks[id] || {}).r) return; out.push(Object.assign({ id: id, st: s, inv: o.inv, o: o, q: e.q, t: e.t, why: e.why }, dish(e.n))); }); });
    return out.sort(function(a, b){ return b.t - a.t; });
  }
  /* the kitchens' marks from their two lists: kds_state (Start) and kds (Ready) */
  function marksOf(K, D){ var m = {}; Object.keys(K || {}).forEach(function(i){ var x = K[i]; if(x.prepAt) m[i] = { p: +x.prepAt, u: +x.u || 0 }; }); Object.keys(D || {}).forEach(function(i){ var x = D[i], o = m[i] = m[i] || {}; o.r = +x.r || tms(x.doneAt) || Date.now(); o.u = Math.max(o.u || 0, +x.u || 0); }); return m; }
  /* which tickets are new since the last look (they ring). seen = { ids } of the caller; what was there at the first look, and what is older than 6 minutes (it came in with a late list), does not ring */
  function fresh(T, seen, now){ var L = T.filter(function(t){ return t.state === "new" && !t.later; }), first = !seen.ids, out = []; seen.ids = seen.ids || {}; L.forEach(function(t){ var known = t.ids.some(function(i){ return seen.ids[i]; }); t.ids.forEach(function(i){ seen.ids[i] = 1; }); if(!first && !known && now - Math.max(t.last, t.from) < 6 * 60e3) out.push(t); }); return out; }
  /* the kitchen of the person signed in to the Kitchen app on this phone: "" = nobody, or not a master */
  function kitchenOf(who){ return who && MASTER[who.id] || ""; }
  function line(t){ return t.items.slice(0, 4).map(function(i){ return i.q + " \u00d7 " + i.n + (i.z ? " " + i.z : ""); }).join(", ") + (t.items.length > 4 ? " +" + (t.items.length - 4) : ""); }
  /* "to make now": the same dish over all open tickets */
  function sums(T){ var m = {}; T.forEach(function(t){ if(t.state === "ready" || t.later || t.hold) return; t.items.forEach(function(i){ var k = i.n, x = m[k] = m[k] || { n: k, q: 0, z: {} }; x.q += i.q; x.z[i.z || ""] = (x.z[i.z || ""] || 0) + i.q; }); }); return Object.keys(m).map(function(k){ return m[k]; }).sort(function(a, b){ return b.q - a.q; }); }

  /* ---------- the reader: VMENU's orders of today, live. on(orders, info) is called at every change. o = { fs, db, cfg: firebase config, on } */
  function fv(v){ if(!v) return null; if("stringValue" in v) return v.stringValue; if("integerValue" in v) return +v.integerValue; if("doubleValue" in v) return v.doubleValue; if("booleanValue" in v) return v.booleanValue; if("timestampValue" in v) return v.timestampValue;
    if("mapValue" in v){ var o = {}, f = v.mapValue.fields || {}; for(var k in f) o[k] = fv(f[k]); return o; } if("arrayValue" in v) return (v.arrayValue.values || []).map(fv); return null; }
  function watch(o){
    var S = { day: bizDay(), open: {}, left: {}, recs: {}, ver: {}, got: {}, mem: {}, tb: {}, names: {}, sig: "", n: 0, y: null, at: 0, err: "", dirty: true }, off = null, busy = false, stop = false, DOC = "projects/" + o.cfg.projectId + "/databases/(default)/documents", KEY = "kds-mem";
    var F = ["kind", "status", "createdAt", "dueAt", "settledAt", "updated", "token", "table", "section", "remarks", "waiter", "items", "edits", "kots", "joins"];
    try{ var m = JSON.parse(localStorage.getItem(KEY) || "null"); if(m && m.day === S.day){ S.mem = m.mem || {}; S.tb = m.tb || {}; } }catch(e){}
    function keep(){ try{ localStorage.setItem(KEY, JSON.stringify({ day: S.day, mem: S.mem, tb: S.tb })); }catch(e){} }
    function read(paths, day){ return fetch((o.base || "https://firestore.googleapis.com/v1") + "/" + DOC + ":batchGet?key=" + encodeURIComponent(o.cfg.apiKey || ""), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ documents: [DOC + "/vm_daylog/" + (day || S.day)], mask: { fieldPaths: paths } }) })
      .then(function(r){ if(!r.ok) throw new Error("day log " + r.status); return r.json(); }).then(function(a){ var d = (a || []).filter(function(x){ return x.found; })[0]; return d ? fv({ mapValue: d.found }) : {}; }); }
    /* what the open list said last still counts for 2 1/2 minutes after an order has left it (paid), until the day log has caught up */
    function openOf(k){ var l = S.left[k]; return S.open[k] || (l && Date.now() - l.at < 150e3 && !(S.got[k] > l.at) ? l.d : null); }
    function list(){ var ks = {}, out = [], join = {}, t0 = JSON.stringify(S.tb).length; [S.open, S.recs, S.left].forEach(function(M){ Object.keys(M).forEach(function(k){ ks[k] = 1; }); });
      Object.keys(ks).forEach(function(k){ var op = openOf(k), rc = S.recs[k]; if(!op && !rc) return; var x = order(k, rc, op, S.day, { names: S.names, mem: S.mem[k] = S.mem[k] || {}, table: S.tb[k] || "" }); if(x.kind === "dine" && x.table) S.tb[k] = x.table; if(x.base && x.lines.length + x.cuts.length){ x.also.forEach(function(i){ join[i] = 1; }); out.push(x); } });
      out.forEach(function(x){ x.joined = !!join[x.inv]; }); keep(); return out; }
    function emit(){ if(!stop) o.on(list(), S); }
    /* small reads, few of them (free allowance of the database): the head of the day log once a minute, sooner while something the open list showed is
       not in it yet; the orders themselves only when the head or the open list has changed */
    async function poll(){ if(busy || stop || !o.cfg.projectId || (typeof document !== "undefined" && document.hidden)) return; busy = true;
      try{ var d = bizDay(); if(d !== S.day){ S.day = d; S.recs = {}; S.ver = {}; S.got = {}; S.left = {}; S.mem = {}; S.tb = {}; S.sig = ""; S.n = 0; S.y = null; S.dirty = true; }
        if(S.y == null){ var y = await read(["count"], bizDay(Date.now() - 864e5)); S.y = +y.count || 0; }   /* when a parcel stayed unpaid last night, VMENU goes on counting from there */
        var h = await read(["updatedAt", "count", "settled", "open", "revenue"]), sig = [h.count, h.settled, h.open, h.revenue].join("/"); S.err = ""; S.upd = h.updatedAt || S.upd;
        if(h.updatedAt && (sig !== S.sig || (S.dirty && tms(h.updatedAt) > S.dirtyAt) || Date.now() - (S.full || 0) > 6 * 60e3)){ var top = Math.max(+h.count || 0, S.n), i, P = {}; Object.keys(S.open).forEach(function(k){ P[k] = 1; if(+k > top) top = +k; }); for(i = Math.max(1, top - 40); i <= top + 6; i++) P[i] = 1; if(top < S.y) for(i = Math.max(1, S.y - 2); i <= S.y + (+h.count || 0) + 6; i++) P[i] = 1; Object.keys(S.left).forEach(function(k){ P[k] = 1; });
          var a = (await read([].concat.apply([], Object.keys(P).map(function(k){ return ["records.k" + k + ".ver", "records.k" + k + ".createdAt", "records.k" + k + ".status"]; })))).records || {}, need = Object.keys(a).filter(function(k){ var x = a[k], n = k.slice(1); if(+n > S.n) S.n = +n; return x && x.createdAt && (x.ver !== S.ver[n] || (x.status === "gone" && S.recs[n] && S.recs[n].status !== "gone")) /* a dropped order keeps its old stamp */ && (S.open[n] || S.recs[n] || S.left[n] || Date.now() - tms(x.createdAt) < 110 * 60e3); });
          if(need.length){ var b = (await read([].concat.apply([], need.map(function(k){ return F.map(function(f){ return "records." + k + "." + f; }); })))).records || {}; need.forEach(function(k){ var n = k.slice(1); if(b[k]){ S.recs[n] = b[k]; S.ver[n] = a[k].ver; S.got[n] = Date.now(); } }); }
          Object.keys(S.recs).forEach(function(k){ if(!S.open[k] && Date.now() - tms(S.recs[k].createdAt) > 5 * 3600e3){ delete S.recs[k]; delete S.ver[k]; delete S.mem[k]; } }); Object.keys(S.left).forEach(function(k){ if(Date.now() - S.left[k].at > 200e3) delete S.left[k]; });
          S.sig = sig; S.full = Date.now(); if(tms(h.updatedAt) > (S.dirtyAt || 0)) S.dirty = false; }
        S.at = Date.now(); }catch(e){ S.err = String(e && e.message || e); } busy = false; emit(); }
    if(o.fs.getDoc) o.fs.getDoc(o.fs.doc(o.db, "vm_meta", "floor")).then(function(d){ var x = d && d.exists && d.exists() ? d.data() : {}; (x.tables || []).forEach(function(t){ if(t && t.id != null && t.name) S.names[t.id] = t.name; }); emit(); }, function(){});
    off = o.fs.onSnapshot(o.fs.collection(o.db, "vm_open"), function(snap){ var was = S.open; S.open = {}; (snap.docs || []).forEach(function(d){ var x = d.data(), t = tms(x.orderAt); if(t && bizDay(t) === S.day) S.open[d.id] = x; }); Object.keys(was).forEach(function(k){ if(!S.open[k]) S.left[k] = { d: was[k], at: Date.now() }; }); S.openAt = Date.now(); S.dirty = true; S.dirtyAt = Date.now(); emit(); }, function(e){ S.err = String(e && (e.code || e.message) || e); emit(); });
    var tick = 0, iv = setInterval(function(){ tick++; if(S.dirty || tick % 3 === 0 || !S.at) poll(); }, 20e3); poll(); if(typeof document !== "undefined") document.addEventListener("visibilitychange", function(){ if(!document.hidden) poll(); });
    return { stop: function(){ stop = true; clearInterval(iv); if(off) off(); }, poll: poll, S: S };
  }

  root.KitchenOrders = { watch: watch, marksOf: marksOf, webOrder: webOrder, KIT: KIT, ALL: ALL, SCREENS: SCREENS, MASTER: MASTER, KEEP: KEEP, station: station, stationsOf: stationsOf, tms: tms, bizDay: bizDay, invOf: invOf, dish: dish, noteTime: noteTime, order: order, place: place, split: split, tickets: tickets, cancels: cancels, sums: sums, fresh: fresh, kitchenOf: kitchenOf, line: line };
  if(typeof module !== "undefined" && module.exports) module.exports = root.KitchenOrders;
})(typeof window !== "undefined" ? window : globalThis);
