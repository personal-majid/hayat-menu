/* THE ONE COUNTER of what our apps ask the database (Majid, 26 Dec 2026: "we should keep track of it by using a centralised db querying code").
   Google's free plan gives 50,000 document reads a day, for all apps together; the day changes at midnight in California (1:30 PM here, 12:30 PM in summer).
   On 26 Dec it was used up and every app stood still. This file sits between an app and the database and counts:
     wrap(fs)   the Firestore library: getDoc 1, getDocs its documents (at least 1), a listener every document that arrives or changes. From the phone's own copy: 0.
     fetch      the small direct reads (rider, kitchen): one per document asked for.
   Kept on the phone and added up in db_use/{day}: one small write per app every 15 minutes and when the app goes away. Nothing about customers, only numbers.
   What it cannot see: the shop PC's programs and our servers (FIXED below, worked out from their code) and old pages that are still open. */
(function(w){
  "use strict";
  if(w.DBCount) return;
  var LIMIT = 50000, KEY = "hayat-dbuse", LS; try{ LS = w.localStorage; LS.getItem(KEY); }catch(e){ var m0 = {}; LS = { getItem: function(k){ return m0[k] || null; }, setItem: function(k, v){ m0[k] = v; } }; }
  /* reads a day by programs that never open a page: the alert program asks 8 things each minute, the shop PC about 2,000: once a minute for questions from the owner, once an hour the last 14 days */
  var FIXED = [["alerts", 1000, "Alert program", 10080], ["pc", 2100, "Shop PC and traffic program"]];   /* key, reads a day, name, what it was until it is replaced (it reports its own number once it is) */
  var app = String((w.location && w.location.pathname) || "").split("/").pop().replace(/\.html$/, "") || "website"; if(app === "index") app = /^#\/admin/.test((w.location && w.location.hash) || "") ? "counter" : "website";
  /* Google's day: the date in California */
  function day(t){ try{ return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(t || Date.now())); }catch(e){ return new Date((t || Date.now()) - 8 * 36e5).toISOString().slice(0, 10); } }
  function resetAt(t){ t = t || Date.now(); var d = day(t), a = t, b = t + 26 * 36e5; while(b - a > 1000){ var m = (a + b) / 2; if(day(m) === d) a = m; else b = m; } return Math.round(b / 6e4) * 6e4; }
  var S = { day: day(), n: 0, by: {}, sent: 0, sentBy: {}, stop: 0 }, f0 = w.fetch && w.fetch.bind(w), FS = "https://firestore.googleapis.com/v1";
  try{ var o = JSON.parse(LS.getItem(KEY + ":" + app) || "null"); if(o && o.day === S.day){ S.n = o.n || 0; S.by = o.by || {}; S.sent = o.sent || 0; S.sentBy = o.sentBy || {}; S.stop = o.stop || 0; } }catch(e){}
  var kt = 0; function keep(){ if(kt) return; kt = setTimeout(function(){ kt = 0; save(); }, 1500); } function save(){ try{ LS.setItem(KEY + ":" + app, JSON.stringify({ day: S.day, n: S.n, by: S.by, sent: S.sent, sentBy: S.sentBy, stop: S.stop })); }catch(e){} }
  function add(n, what){ var d = day(); if(d !== S.day){ S.day = d; S.n = S.sent = S.stop = 0; S.by = {}; S.sentBy = {}; } n = Math.max(0, Math.round(n)) || 0; if(!n) return; what = String(what || "other").split("/")[0].replace(/[^\w-]/g, "").slice(0, 30) || "other"; S.n += n; S.by[what] = (S.by[what] || 0) + n; keep(); }
  function blocked(e){ if(/resource-exhausted|RESOURCE_EXHAUSTED|Quota exceeded/i.test(String(e && (e.code || "") + " " + (e.message || e)))){ if(!S.stop){ S.stop = Date.now(); keep(); } } }
  function where(r){ try{ if(!r) return "other"; if(typeof r.path === "string") return r.path; var q = r._query || r.query || r; var p = q && q.path; if(p && p.segments) return p.segments[p.offset || 0] || p.segments[0]; if(p && p.canonicalString) return p.canonicalString(); }catch(e){} return "other"; }
  function cached(s){ return !!(s && s.metadata && s.metadata.fromCache); }
  function wrap(fs){ if(!fs || fs.__counted) return fs; var o = {}; for(var k in fs) o[k] = fs[k]; o.__counted = 1;
    var one = function(name){ if(!fs[name]) return; o[name] = function(r){ return fs[name].apply(fs, arguments).then(function(d){ if(!cached(d)) add(1, where(r)); return d; }, function(e){ blocked(e); throw e; }); }; };
    var many = function(name){ if(!fs[name]) return; o[name] = function(r){ return fs[name].apply(fs, arguments).then(function(d){ if(!cached(d)) add(Math.max(1, (d && (d.size != null ? d.size : (d.docs || []).length)) || 0), where(r)); return d; }, function(e){ blocked(e); throw e; }); }; };
    one("getDoc"); one("getDocFromServer"); many("getDocs"); many("getDocsFromServer"); one("getCountFromServer");
    if(fs.onSnapshot) o.onSnapshot = function(r){ var a = [].slice.call(arguments), p = where(r), first = true, i = 1, count = function(s){ try{ if(cached(s) || (s && s.metadata && s.metadata.hasPendingWrites)) return; if(s && (s.docs || s.docChanges)){ var n = s.docChanges ? s.docChanges().filter(function(c){ return c.type !== "removed"; }).length : first ? s.docs.length : 1; add(first ? Math.max(1, n) : n, p); } else add(1, p); first = false; }catch(e){} };
      if(a[i] && typeof a[i] === "object" && typeof a[i].next !== "function") i++;
      if(typeof a[i] === "function"){ var f = a[i], er = a[i + 1]; a[i] = function(s){ count(s); return f.apply(this, arguments); }; a[i + 1] = function(e){ blocked(e); if(er) return er.apply(this, arguments); }; }
      else if(a[i] && typeof a[i].next === "function"){ var ob = a[i]; a[i] = { next: function(s){ count(s); ob.next(s); }, error: function(e){ blocked(e); if(ob.error) ob.error(e); }, complete: ob.complete }; }
      return fs.onSnapshot.apply(fs, a); };
    if(fs.runTransaction) o.runTransaction = function(db, fn, opt){ return fs.runTransaction(db, function(t){ var g = t.get; try{ t.get = function(r){ add(1, where(r)); return g.apply(t, arguments); }; }catch(e){} return fn(t); }, opt); };
    return o; }
  /* one small write with the difference since the last one: a plain web call, so it also goes out while the page is closing, and apps without the library can send too */
  function send(){ var C = w.CONFIG && w.CONFIG.firebase; if(!C || !C.projectId || !w.fetch || S.n - S.sent < 5 || S.busy || w.__noDbUse) return Promise.resolve(false); S.busy = 1;
    var tr = [], inc = function(f, n){ tr.push({ fieldPath: f, increment: { integerValue: String(n) } }); }, now = {}, was = S.day, sum = S.n, doc = "projects/" + C.projectId + "/databases/(default)/documents/db_use/" + S.day;
    inc("n", sum - S.sent); inc("app.`" + app + "`", sum - S.sent); Object.keys(S.by).forEach(function(k){ now[k] = S.by[k]; var x = S.by[k] - (S.sentBy[k] || 0); if(x > 0) inc("by.`" + k + "`", x); });
    var F = { at: { integerValue: String(Date.now()) } }; if(S.stop) F.stop = { integerValue: String(S.stop) };
    return f0(FS + "/projects/" + C.projectId + "/databases/(default)/documents:commit?key=" + encodeURIComponent(C.apiKey || ""), { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ writes: [{ update: { name: doc, fields: F }, updateMask: { fieldPaths: Object.keys(F) }, updateTransforms: tr }] }) })
      .then(function(r){ S.busy = 0; if(!r.ok) return false; if(S.day === was){ S.sent = sum; S.sentBy = now; save(); } return true; }, function(){ S.busy = 0; return false; }); }
  setTimeout(send, 90e3); setInterval(send, 15 * 60e3);
  if(w.addEventListener){ w.addEventListener("pagehide", function(){ save(); }); if(w.document) w.document.addEventListener("visibilitychange", function(){ if(w.document.hidden){ save(); send(); } }); }
  /* the direct reads */
  if(f0){ w.fetch = function(u, q){ var url = String((u && u.url) || u || ""), p = f0.apply(w, arguments); if(url.indexOf("firestore.googleapis.com") < 0 || !/\/documents[:/]/.test(url) || /\/(Listen|Write)\//.test(url)) return p;
      try{ var m = String((q && q.method) || "GET").toUpperCase(), n = 0, what = "other"; if(/:batchGet/.test(url)){ var L = JSON.parse(q.body).documents || []; n = L.length; what = String(L[0] || "").split("/documents/")[1]; } else if(m === "GET"){ n = 1; what = url.split("/documents/")[1]; }
        else if(/:runQuery/.test(url)){ p.then(function(r){ return r.clone().json(); }).then(function(a){ var c = (a || []).filter(function(x){ return x.document; }); add(Math.max(1, c.length), c[0] && c[0].document.name.split("/documents/")[1]); }).catch(function(){}); }
        if(n) p.then(function(r){ if(r.ok || r.status === 404) add(n, what); else if(r.status === 429) blocked("Quota exceeded"); }, function(){}); }catch(e){}
      return p; }; }
  w.DBCount = { wrap: wrap, add: add, send: send, day: day, resetAt: resetAt, LIMIT: LIMIT, FIXED: FIXED, S: S, app: app };
})(typeof window !== "undefined" ? window : globalThis);
if(typeof module !== "undefined" && module.exports) module.exports = globalThis.DBCount;
