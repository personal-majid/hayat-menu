/* v762: a page left open all day keeps running the old version (25 Dec: the rider page still showed yesterday's buttons, so a fix that was
   live did not reach the person who needed it). Looks at the site's version number when the page comes back on screen and every 4 min; a new
   one = reload, but never while someone is typing, a form or sheet is open, or something is still waiting to be sent. Reads only sw.js. */
(function(){ var base='', want='', last=Date.now(), at=0, fetching=false;
  function ver(){ return fetch('sw.js?v='+Date.now(),{cache:'no-store'}).then(function(r){ return r.ok?r.text():''; }).then(function(t){ var m=/hayat-v(\d+)/.exec(t); return m?m[1]:''; }).catch(function(){ return ''; }); }
  function busy(){ var a=document.activeElement; if(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)) return true; if(document.querySelector('.fm,.sheetwrap,.sheet,#wnSheet,.rtask,.rtnum.in input:not([value=""])')) return true;
    try{ if((JSON.parse(localStorage.getItem('hayat-rider-q')||'[]')||[]).length) return true; }catch(e){} return !!(window.__hayatBusy&&window.__hayatBusy()); }
  function go(back){ if(!(want&&want!==base&&!busy()&&(back||Date.now()-last>45e3))||fetching) return; fetching=true;   /* only when the page itself answers: a reload without signal would end on the browser's error page */
    fetch(location.pathname+'?v='+Date.now(),{cache:'no-store'}).then(function(r){ fetching=false; if(r.ok&&!busy()) location.reload(); },function(){ fetching=false; }); }
  function look(back){ if(document.hidden) return; if(want&&want!==base){ go(back); return; } if(Date.now()-at<(back?20e3:200e3)) return; at=Date.now(); ver().then(function(v){ if(!v) return; if(!base){ base=v; return; } if(+v>+base){ want=v; go(back); } }); }
  ['pointerdown','keydown'].forEach(function(e){ document.addEventListener(e,function(){ last=Date.now(); },true); });
  document.addEventListener('visibilitychange',function(){ if(!document.hidden) look(true); }); setInterval(function(){ look(false); },60e3); setTimeout(function(){ look(false); },1500);
  window.HayatFresh={look:look,state:function(){ return {base:base,want:want}; },_set:function(b){ base=b; at=0; }}; })();
