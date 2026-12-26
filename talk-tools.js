/* v743 (Majid, 25 Dec: "I need export of that chat plus download of audio and search button in phone ui"). Used by phones.html:
   🔍 search over everything the shop phones sent (table talk, SMS, WhatsApp and alerts, calls), export of the table talk as text or Excel,
   and the kept sound: one piece, or a whole hour joined into one file. Everything is made on this phone; nothing is sent anywhere. */
window.TALK_INIT = function(X){
  var ST = X.ST, api = X.api, draw = X.draw, esc = X.esc, n10 = X.n10, biz = X.biz, devName = X.devName, LANG = X.LANG, toast = X.toast, DAY = 864e5;
  var DD = {}, F = { q: "", kind: "all", span: 7, html: "", busy: "" }, E = { span: 0, ready: null, busy: "" };
  var clock = function(ms, s){ return new Date(ms).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", second: s ? "2-digit" : undefined, timeZone: "Asia/Kolkata" }); };
  var dname = function(d){ return new Date(d + "T12:00:00Z").toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }); };
  var back = function(d, n){ return new Date(Date.parse(d + "T12:00:00Z") - n * DAY).toISOString().slice(0, 10); };
  var start = function(d){ return Date.parse(d + "T05:00:00+05:30"); };

  /* one business day from the server; finished days are read once */
  async function day(d){ var c = DD[d]; if(c && (d < biz(Date.now()) || Date.now() - c.at < 60e3)) return c;
    var x = await api("/owner/data?from=" + start(d) + "&to=" + (start(d) + DAY)); return DD[d] = { at: Date.now(), talk: x.talk || [], sms: x.sms || [], notes: x.notes || [], calls: x.calls || [] }; }
  async function days(from, n, tell){ var L = [], out = [], k = 0; for(var i = 0; i < n; i++) L.push(back(from, i));
    await Promise.all([0, 1, 2, 3].map(async function(){ while(k < L.length){ var i = k++; out[i] = [L[i], await day(L[i])]; if(tell) tell(out.filter(Boolean).length, L.length); } })); return out; }

  /* ---------- search ---------- */
  function hit(t, W){ var l = String(t || "").toLowerCase(); return W.every(function(w){ return l.indexOf(w) >= 0; }); }
  function mark(t, W){ var h = esc(t); W.slice().sort(function(a, b){ return b.length - a.length; }).forEach(function(w){ h = h.replace(new RegExp("(" + esc(w).replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + ")(?![^<]*>)(?![^&;]{0,6};)", "gi"), "<mark>$1</mark>"); }); return h; }
  function find(R, q, kind){ var W = q.toLowerCase().split(/\s+/).filter(Boolean), dg = q.replace(/\D/g, ""), num = dg.length >= 4 && !/[a-z\u0D00-\u0D7F]/i.test(q), out = [];
    var on = function(n){ return num && String(n || "").replace(/\D/g, "").indexOf(dg) >= 0; };
    R.forEach(function(r){ var d = r[0], x = r[1];
      if(kind === "all" || kind === "talk") x.talk.forEach(function(t){ if(hit((t.text || "") + " " + (t.en || ""), W)) out.push({ k: "talk", d: d, at: t.at, t: t }); });
      if(kind === "all" || kind === "sms") x.sms.forEach(function(m){ if(on(m.num) || hit((m.name || "") + " " + (m.num || "") + " " + (m.body || ""), W)) out.push({ k: "sms", d: d, at: m.at, t: m }); });
      if(kind === "all" || kind === "notes") x.notes.forEach(function(n){ if(hit((n.title || "") + " " + (n.text || ""), W)) out.push({ k: "notes", d: d, at: n.at, t: n }); });
      if(kind === "all" || kind === "calls") x.calls.forEach(function(c){ if(on(c.num) || hit((c.name || "") + " " + (c.num || ""), W)) out.push({ k: "calls", d: d, at: c.at, t: c }); }); });
    return { W: num ? [q.trim()] : W, L: out.sort(function(a, b){ return b.at - a.at; }) }; }
  var KN = { talk: "🎙 Table talk", sms: "✉ SMS", notes: "💬 WhatsApp & alerts", calls: "✆ Calls" };
  function row(r, W){ var t = r.t, b = "";
    if(r.k === "talk") b = '<div class="txt">' + mark(t.text, W) + "</div>" + (t.en ? '<div class="sub">EN: ' + mark(t.en, W) + "</div>" : "") + sound(t);
    else if(r.k === "sms") b = "<b>" + mark(t.name || t.num || "", W) + '</b><div class="txt">' + mark(t.body, W) + "</div>";
    else if(r.k === "notes") b = "<b>" + mark(t.title, W) + '</b><div class="txt">' + mark(t.text, W) + "</div>";
    else b = "<b>" + mark(t.name || t.num, W) + "</b> " + (t.name ? '<span class="sub">' + mark(t.num, W) + "</span> " : "") + '<span class="tag">' + esc({ in: "answered", out: "called out", missed: "missed", rejected: "cut" }[t.type] || t.type) + '</span> <button data-num="' + esc(t.num) + '">🕘 All calls</button>';
    return '<div class="row"><div class="t">' + clock(r.at) + '</div><div class="m"><span class="tag">' + KN[r.k] + '</span> <span class="sub">' + esc(devName(t.dev)) + "</span><div>" + b + "</div></div></div>"; }
  F.go = async function(){ var i = document.getElementById("fdq"); if(i){ F.q = i.value; i.blur(); } ST.typing = false; var q = F.q.trim();
    if(q.length < 2){ F.html = '<div class="card"><div class="empty">Type at least 2 letters.</div></div>'; draw(); return; }
    var my = F.run = (F.run || 0) + 1; F.html = '<div class="card"><div class="empty">Searching\u2026</div></div>'; draw();
    try{ var R = await days(biz(Date.now()), F.span, function(a, n){ var e = document.getElementById("fdp"); if(e) e.textContent = "Reading day " + a + " of " + n; }); if(my !== F.run) return;
      var A = find(R, q, F.kind), L = A.L, n = {}, last = "", h = ""; L.forEach(function(r){ n[r.k] = (n[r.k] || 0) + 1; }); F.found = L;
      L.slice(0, 300).forEach(function(r){ if(r.d !== last){ last = r.d; h += '<h3 class="fdd">' + dname(r.d) + "</h3>"; } h += row(r, A.W); });
      F.html = '<div class="card"><h2>' + L.length + (L.length === 1 ? " result" : " results") + '</h2><p class="sub">' + (Object.keys(n).map(function(k){ return KN[k] + " " + n[k]; }).join(" \u00b7 ") || "Nothing in the last " + F.span + " day" + (F.span > 1 ? "s" : "") + ". The speech reader often spells words its own way: try a shorter part of the word, or English instead of Malayalam.") + "</p>" + (L.length ? '<div class="whg"><button data-tx="found">⬇ Export these results</button></div>' : "") + h + (L.length > 300 ? '<div class="empty">Showing the newest 300. The export has all ' + L.length + ".</div>" : "") + "</div>";
    }catch(e){ F.html = '<div class="card"><div class="err">' + esc(e.message) + "</div></div>"; } draw(); };
  F.page = function(){ var c = function(k, v, l){ return '<button data-tf="' + k + ":" + v + '" class="' + (String(F[k]) === String(v) ? "on" : "") + '">' + l + "</button>"; };
    return '<div class="card"><h2>🔍 Search the shop phones</h2><div class="fdb"><input id="fdq" type="search" enterkeyhint="search" autocomplete="off" placeholder="A word, a name or a number" value="' + esc(F.q) + '"><button class="pri" id="fdgo">Search</button></div>' +
      '<div class="whg">' + c("kind", "all", "Everything") + c("kind", "talk", "🎙 Table talk") + c("kind", "sms", "✉ SMS") + c("kind", "notes", "💬 WhatsApp") + c("kind", "calls", "✆ Calls") + '</div><div class="whg">' + c("span", 1, "Today") + c("span", 7, "7 days") + c("span", 30, "30 days") + '</div><p class="sub" id="fdp"></p></div>' + saveBar() + F.html; };

  /* ---------- files ---------- */
  function ready(blob, name){ E.ready = { blob: blob, name: name, kb: Math.round(blob.size / 1024) }; E.busy = ""; draw(); toast("Ready: tap Save file"); }
  function saveBar(){ var r = E.ready; return E.busy ? '<div class="card tkr" id="tkbusy">⏳ ' + esc(E.busy) + ' <button data-tx="stop">Stop</button></div>' : r ? '<div class="card tkr"><b>✅ ' + esc(r.name) + '</b> <span class="sub">' + (r.kb > 1024 ? (r.kb / 1024).toFixed(1) + " MB" : r.kb + " KB") + '</span><div class="whg"><button class="pri" data-tx="save">Save file</button><button data-tx="drop">✕</button></div></div>' : ""; }
  /* made first, saved on a second tap: an iPhone opens its Share / Save to Files sheet only straight after a tap */
  async function save(){ var r = E.ready; if(!r) return; var f = new File([r.blob], r.name, { type: r.blob.type }), touch = matchMedia("(pointer:coarse)").matches;
    if(touch && navigator.canShare && navigator.canShare({ files: [f] })){ try{ await navigator.share({ files: [f] }); return; }catch(e){ if(e.name === "AbortError") return; } }
    var a = document.createElement("a"); a.href = URL.createObjectURL(r.blob); a.download = r.name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function(){ URL.revokeObjectURL(a.href); }, 60e3); }
  var cell = function(v){ v = String(v == null ? "" : v); if(/^[=+\-@\t]/.test(v)) v = "'" + v; return '"' + v.replace(/"/g, '""') + '"'; };   /* a leading = or + would run as a formula in Excel */
  var csv = function(H, R){ return new Blob(["\ufeff" + [H].concat(R).map(function(r){ return r.map(cell).join(","); }).join("\r\n")], { type: "text/csv;charset=utf-8" }); };
  var ddmm = function(ms){ return new Date(ms + 5.5 * 3600e3).toISOString().slice(0, 10); };
  async function talkRows(){ var R = E.span ? await days(ST.day, E.span, function(a, n){ busy("Reading day " + a + " of " + n); }) : [[ST.day, await day(ST.day)]], L = [];
    R.forEach(function(r){ r[1].talk.forEach(function(t){ if(!ST.dev || t.dev === ST.dev) L.push(t); }); }); return L.sort(function(a, b){ return a.at - b.at; }); }
  function busy(t){ E.busy = t; var e = document.getElementById("tkbusy"); if(e) e.firstChild.nodeValue = "⏳ " + t + " "; else draw(); }
  async function text(kind){ E.ready = null; busy("Reading the text\u2026"); var L = await talkRows(); if(!L.length){ E.busy = ""; draw(); toast("No table talk on these days"); return; }
    var nm = "table-talk-" + (E.span ? back(ST.day, E.span - 1) + "-to-" : "") + ST.day;
    if(kind === "csv") return ready(csv(["Date", "Time", "Phone", "Language", "Seconds", "Said", "English", "Sound kept"], L.map(function(t){ return [ddmm(t.at), clock(t.at, 1), devName(t.dev), LANG[t.lang] || t.lang || "", Math.round(t.sec), t.text, t.en, t.audio ? "yes" : "no"]; })), nm + ".csv");
    var o = "Hayat Fish and Mandi \u00b7 table talk\r\nTurned into text by a computer: words can be wrong.\r\n", d = "", ph = "";
    L.forEach(function(t){ var x = biz(t.at); if(x !== d){ d = x; ph = ""; o += "\r\n===== " + dname(x) + " =====\r\n"; } if(t.dev !== ph){ ph = t.dev; o += "\r\n[" + devName(t.dev) + "]\r\n"; } o += clock(t.at, 1) + "  " + (t.text || "") + (t.en ? "\r\n             (English: " + t.en + ")" : "") + "\r\n"; });
    ready(new Blob(["\ufeff" + o], { type: "text/plain;charset=utf-8" }), nm + ".txt"); }
  function found(){ var L = (F.found || []).slice().reverse(); ready(csv(["Date", "Time", "Where", "Phone", "Name or number", "Text", "English"], L.map(function(r){ var t = r.t; return [ddmm(r.at), clock(r.at, 1), KN[r.k].replace(/^\S+ /, ""), devName(t.dev), r.k === "talk" ? "" : r.k === "notes" ? t.title : [t.name, t.num].filter(Boolean).join(" "), r.k === "talk" ? t.text : r.k === "sms" ? t.body : r.k === "notes" ? t.text : t.type + (t.dur ? " " + t.dur + " s" : ""), t.en || ""]; })), "search-" + F.q.trim().replace(/[^\w\u0D00-\u0D7F]+/g, "-").slice(0, 30) + ".csv"); }

  /* ---------- sound ---------- */
  function sound(t){ return t.audio ? '<div class="whg"><button data-aud="' + t.dev + "|" + t.id + '">▶ Play</button><button data-tw="' + t.dev + "|" + t.id + "|" + t.at + '">⬇ Sound</button></div>' : ""; }
  async function wav(dev, id){ var r = await fetch(X.API + "/owner/audio?dev=" + encodeURIComponent(dev) + "&id=" + encodeURIComponent(id), { headers: { authorization: "Bearer " + X.tok() } }); if(r.status === 404) return null; if(!r.ok) throw new Error("The server did not answer. Try again."); return r.arrayBuffer(); }
  /* the samples inside one WAV + its format */
  function pcm(b){ var v = new DataView(b), p = 12, f = null; while(p + 8 <= b.byteLength){ var id = v.getUint32(p), n = v.getUint32(p + 4, true); if(id === 0x666d7420) f = { ch: v.getUint16(p + 10, true), rate: v.getUint32(p + 12, true), bits: v.getUint16(p + 22, true) }; else if(id === 0x64617461) return f ? { f: f, d: b.slice(p + 8, Math.min(b.byteLength, p + 8 + n)) } : null; p += 8 + n + (n & 1); } return null; }
  function join(P){ var f = P[0].f, gap = new ArrayBuffer(Math.round(f.rate * .3) * f.ch * f.bits / 8), body = [], n = 0; P.forEach(function(x){ if(x.f.rate !== f.rate || x.f.ch !== f.ch || x.f.bits !== f.bits) return; body.push(x.d, gap); n += x.d.byteLength + gap.byteLength; });
    var h = new DataView(new ArrayBuffer(44)), w = function(o, s){ for(var i = 0; i < 4; i++) h.setUint8(o + i, s.charCodeAt(i)); }, al = f.ch * f.bits / 8; w(0, "RIFF"); h.setUint32(4, 36 + n, true); w(8, "WAVE"); w(12, "fmt "); h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, f.ch, true); h.setUint32(24, f.rate, true); h.setUint32(28, f.rate * al, true); h.setUint16(32, al, true); h.setUint16(34, f.bits, true); w(36, "data"); h.setUint32(40, n, true);
    return new Blob([h.buffer].concat(body), { type: "audio/wav" }); }
  async function hour(dev, hr){ var L = ST.data.talk.filter(function(t){ return t.audio && t.dev === dev && hourOf(t.at) === hr; }).sort(function(a, b){ return a.at - b.at; }), P = [], k = 0, ok = 0, my = E.run = (E.run || 0) + 1; E.ready = null; busy("Getting the sound: 0 of " + L.length);
    await Promise.all([0, 1, 2, 3, 4, 5].map(async function(){ while(k < L.length && my === E.run){ var i = k++, b = await wav(L[i].dev, L[i].id); P[i] = b ? pcm(b) : null; ok++; if(my === E.run) busy("Getting the sound: " + ok + " of " + L.length); } }));
    if(my !== E.run) return; P = P.filter(Boolean); if(!P.length){ E.busy = ""; draw(); toast("The sound is gone (it is kept 7 days)"); return; } ready(join(P), "table-talk-" + ST.day + "-" + devName(dev).split(" \u00b7 ")[0].replace(/\W+/g, "") + "-" + hr12(hr).replace(" ", "") + ".wav"); }
  var hourOf = function(ms){ return new Date(ms + 5.5 * 3600e3).getUTCHours(); }, hr12 = function(h){ return (h % 12 || 12) + (h < 12 ? " am" : " pm"); };
  /* the tool strip on the Listen page. T = the pieces on the screen */
  var mb = function(sec){ var m = sec * 32000 / 1e6; return m < 10 ? Math.max(.1, Math.round(m * 10) / 10) + " MB" : Math.round(m) + " MB"; };   /* WAV, 16 kHz, one channel: 32,000 bytes a second */
  E.bar = function(T){ var H = {}, HS = {}, au = T.filter(function(t){ return t.audio; }); au.forEach(function(t){ var k = t.dev + "|" + hourOf(t.at); H[k] = (H[k] || 0) + 1; HS[k] = (HS[k] || 0) + (+t.sec || 8); });
    var all = Object.keys(HS).reduce(function(n, k){ return n + HS[k]; }, 0), s = function(v, l){ return '<button data-te="' + v + '" class="' + (E.span === v ? "on" : "") + '">' + l + "</button>"; };
    return '<div class="tkb"><div class="whg"><button data-tx="find">🔍 Search the talk</button></div><h3>⬇ Export the text</h3><div class="whg">' + s(0, "This day") + s(7, "7 days up to it") + s(30, "30 days") + '</div><div class="whg"><button class="pri" data-tx="txt">To read (.txt)</button><button class="pri" data-tx="csv">For Excel (.csv)</button></div>' +
      '<h3>⬇ Download the sound</h3>' + (au.length ? '<p class="sub">One file for each hour, pieces joined in order. This day: ' + au.length + ' pieces, ' + Math.round(all / 60) + ' minutes, about ' + mb(all) + '.</p><div class="whg">' + Object.keys(H).sort(function(a, b){ return +a.split("|")[1] - +b.split("|")[1]; }).map(function(k){ var p = k.split("|"); return '<button data-th="' + esc(k) + '">' + hr12(+p[1]) + " \u00b7 " + esc(devName(p[0]).split(" \u00b7 ")[0]) + " <small>" + H[k] + " pieces \u00b7 " + mb(HS[k]) + "</small></button>"; }).join("") + "</div>" : '<p class="sub">No sound was kept on this day, only text.</p>') + "</div>" + saveBar(); };
  E.sound = sound; F.pcm = pcm; F.join = join; F.find = find;

  var fail = function(e){ E.busy = ""; draw(); toast(e.message || "Something went wrong"); };
  document.addEventListener("keydown", function(e){ if(e.target.id === "fdq" && e.key === "Enter"){ e.preventDefault(); F.go(); } });
  document.addEventListener("input", function(e){ if(e.target.id === "fdq") F.q = e.target.value; });
  document.addEventListener("click", function(e){ var b = e.target.closest && e.target.closest("#fdgo,#hfind,[data-tf],[data-te],[data-tx],[data-th],[data-tw]"); if(!b) return; var D = b.dataset;
    if(b.id === "fdgo") F.go();
    else if(b.id === "hfind" || D.tx === "find"){ if(D.tx) F.kind = "talk"; ST.tab = "find"; draw(); window.scrollTo(0, 0); var i = document.getElementById("fdq"); if(i) i.focus(); }
    else if(D.tf){ var p = D.tf.split(":"); F[p[0]] = p[0] === "span" ? +p[1] : p[1]; if(F.q.trim().length >= 2) F.go(); else draw(); }
    else if(D.te != null){ E.span = +D.te; draw(); }
    else if(D.th){ var h = D.th.split("|"); hour(h[0], +h[1]).catch(fail); }
    else if(D.tw){ var w = D.tw.split("|"); wav(w[0], w[1]).then(function(x){ if(!x) return toast("The sound is gone (it is kept 7 days)"); ready(new Blob([x], { type: "audio/wav" }), "table-talk-" + ddmm(+w[2]) + "-" + clock(+w[2], 1).replace(/\W+/g, "-") + ".wav"); window.scrollTo(0, document.querySelector(".tkr") ? document.querySelector(".tkr").getBoundingClientRect().top + scrollY - 140 : 0); }).catch(fail); }
    else if(D.tx === "txt" || D.tx === "csv") text(D.tx).catch(fail); else if(D.tx === "found") found(); else if(D.tx === "save") save(); else if(D.tx === "drop"){ E.ready = null; draw(); } else if(D.tx === "stop"){ E.run = (E.run || 0) + 1; E.busy = ""; draw(); } });
  window.FIND = F; window.TALKX = E;
};
