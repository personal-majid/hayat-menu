/* v716: the plain pages (catering + areas) count like the menu site (shop.js funCount): one visit per browser tab with where it came from,
   and a tap on Call. WhatsApp and directions are counted by go.html. Counts only, no personal data: golinks/{YYYY-MM} d.{day}.fun_<step>. */
(function(){
  function send(step, keys){
    try{
      var k = "hayat_fun_" + step; if(sessionStorage.getItem(k)) return; sessionStorage.setItem(k, "1");
      var cf = (window.CONFIG || {}).firebase || {}; if(!cf.projectId || !cf.apiKey) return;
      var day = new Date(Date.now() + 0.5 * 3600e3).toISOString().slice(0, 10), P = "projects/" + cf.projectId + "/databases/(default)/documents";
      fetch("https://firestore.googleapis.com/v1/" + P + ":commit?key=" + cf.apiKey, { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ writes: [{ transform: { document: P + "/golinks/" + day.slice(0, 7),
          fieldTransforms: keys.map(function(x){ return { fieldPath: "d.`" + day + "`." + x, increment: { integerValue: "1" } }; }) } }] }) }).catch(function(){});
    }catch(e){}
  }
  function src(){
    try{
      var q = new URLSearchParams(location.search), f = String(q.get("from") || q.get("utm_source") || "").toLowerCase(), r = String(document.referrer || "").toLowerCase();
      if(/insta|^ig/.test(f) || /instagram\./.test(r)) return "insta";
      if(/^fb|facebook/.test(f) || /facebook\.|fb\.com|fb\.me/.test(r)) return "fb";
      if(/^wa|whatsapp/.test(f) || /whatsapp|wa\.me|l\.wl\.co/.test(r)) return "wa";
      if(/google/.test(f) || /google\./.test(r)) return "google";
      if(/bing\.|duckduckgo|yahoo/.test(r)) return "search";
      if(f) return "link";
      if(r && r.indexOf(location.host) < 0) return "other";
      return "direct";
    }catch(e){ return "direct"; }
  }
  var seen = false; try{ seen = !!localStorage.getItem("hayat_seen"); if(!seen) localStorage.setItem("hayat_seen", new Date().toISOString().slice(0, 10)); }catch(e){}
  send("visit", ["fun_visit", seen ? "fun_back" : "fun_new", "fun_src_" + src()]);
  document.addEventListener("click", function(e){ var a = e.target && e.target.closest && e.target.closest('a[href^="tel:"]'); if(a) send("tap_call", ["fun_tap_call"]); }, true);
})();
