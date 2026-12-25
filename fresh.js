/* One updater for every staff page (v776), and the page's own "something broke" note.
   A page left open all day keeps running the old version, so a fix that is live does not reach the person who needs it (25 Dec). This looks at
   versions.json when the page comes back on screen and every 4 minutes. The page knows its OWN fingerprint (<meta name="hayat-v">, written by
   tools/stamp.js): a new one for this very page = reload. A release that did not touch this page changes nothing here.
   Never while someone is typing, a form or sheet is open, or something still waits to be sent (window.__hayatBusy says so too). A page with its own
   way to tell (the owner app's bar) sets window.__hayatNew = function(reload){ ... }. */
(function(){
  var M=document.querySelector('meta[name="hayat-v"]'), me=M?M.content:'', num=M?+M.getAttribute('data-v'):0, page=location.pathname.split('/').pop()||'index.html';
  var want='', rel=0, last=0, at=0, away=0, back=Date.now(), going=false, told='';   /* back = when the page was opened or came back on screen */
  function ask(){ return fetch('versions.json?x='+Date.now(),{cache:'no-store'}).then(function(r){ return r.ok?r.json():null; }).then(function(j){ if(j&&j.t) rel=j.t*1000; return (j&&j.p&&j.p[page]&&j.p[page][0])||''; }).catch(function(){ return ''; }); }
  function shown(e){ var r=e.getBoundingClientRect(); return r.width>0&&r.height>0&&r.top<innerHeight-8&&r.bottom>8&&getComputedStyle(e).visibility!=='hidden'; }
  function some(sel,f){ return Array.prototype.some.call(document.querySelectorAll(sel),f); }
  function typed(e){ return shown(e)&&!/^(button|submit|checkbox|radio|range|hidden)$/.test(e.type||'')&&e.value!==e.defaultValue; }
  function busy(){ var a=document.activeElement; if(a&&/^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName)&&!/^(button|checkbox|radio|range)$/.test(a.type||'')) return true;
    if(some('dialog[open],.sheet,.sheetwrap,#wnSheet,.rtask,#hcBox,.askw',shown)||some('input,textarea',typed)||some('audio,video',function(m){ return !m.paused&&!m.ended&&!m.muted; })) return true;
    try{ var q=JSON.parse(localStorage.getItem('hayat-rider-q')||'[]')||[]; if(q.length&&Date.now()-(q[0].t||0)<10*60e3) return true; }catch(e){}   /* it stays on the phone over a reload; one that is stuck must not keep the repair away */
    return !!(window.__hayatBusy&&window.__hayatBusy()); }
  /* nobody is using it: untouched since it came on screen a moment ago, or for 45 s */
  function free(){ var t=Date.now(); return last>back?t-last>45e3:t-back<12e3||t-back>45e3; }
  /* the same version is tried twice at most: a page that cannot get it must not reload for ever */
  function tries(add){ var k='hayat-fresh', x={}; try{ x=JSON.parse(sessionStorage.getItem(k)||'{}'); if(x.w!==want) x={w:want,n:0}; if(add){ x.n++; sessionStorage.setItem(k,JSON.stringify(x)); } }catch(e){} return x.n||0; }
  /* only when the site answers with the new page: a reload without signal would end on the browser's error page. tap = he asked for it himself */
  function reload(tap){ if(going) return Promise.resolve(true); going=true;
    return fetch(location.pathname+'?fresh='+Date.now(),{cache:'no-store'}).then(function(r){ return r.ok?r.text():''; }).then(function(t){ going=false; if(t.indexOf('content="'+want+'"')<0||(!tap&&busy())) return false; tries(true); location.reload(); return true; },function(){ going=false; return false; }); }
  function go(){ if(!want||want===me||busy()||tries()>1||Math.abs(Date.now()-rel)<45e3) return;   /* the first seconds after a release the site can still hand out some old files */
    if(window.__hayatNew&&!(away>10*60e3&&free())){ if(told!==want){ told=want; window.__hayatNew(reload); } return; }
    if(free()) reload(); }
  function look(now){ if(document.hidden||!me) return; if(Date.now()-at<(now?15e3:200e3)){ go(); return; } at=Date.now(); ask().then(function(w){ if(w) want=w; go(); }); }
  ['pointerdown','keydown'].forEach(function(e){ document.addEventListener(e,function(){ last=Date.now(); },true); });
  var hid=0; document.addEventListener('visibilitychange',function(){ if(document.hidden){ hid=Date.now(); return; } back=Date.now(); away=hid?back-hid:0; look(true); });
  setInterval(function(){ look(false); },20e3); setTimeout(function(){ look(true); },1200);

  /* A page that breaks says so: which page and version, which line, which phone. Never what was typed and never a number: runs of 5 digits are blanked.
     Read with: node tools/release.js --problems */
  var n=0, KEY='hayat-oops';
  function oops(msg,where){ msg=String(msg||'').replace(/\d{5,}/g,'#').replace(/\s+/g,' ').slice(0,180);
    if(!msg||n>2||/^(localhost|127\.0\.0\.1)$/.test(location.hostname)||navigator.webdriver||/ResizeObserver|^Script error|Failed to fetch|NetworkError|Load failed|network|aborted|AbortError|timed? ?out|offline/i.test(msg)) return;
    var C=(window.CONFIG||{}).firebase||{}; if(!C.projectId) return;
    try{ var d=new Date().toISOString().slice(0,10), x=JSON.parse(localStorage.getItem(KEY)||'{}'); if(x.d!==d) x={d:d,k:[]}; if(x.k.indexOf(msg)>=0) return; x.k.push(msg); localStorage.setItem(KEY,JSON.stringify(x)); }catch(e){}
    n++; var u=navigator.userAgent, f={ page:page, v:num, msg:msg, where:String(where||'').slice(0,120), phone:((/Android [\d.]+|OS \d+[_\d]*|Windows NT [\d.]+/.exec(u)||[''])[0]+' '+(/(SamsungBrowser|OPR|EdgA?|CriOS|Chrome|Version)\/\d+/.exec(u)||[''])[0]).trim() }, F={ at:{ integerValue:String(Date.now()) } };
    for(var k in f) F[k]=typeof f[k]==='number'?{ integerValue:String(f[k]) }:{ stringValue:f[k] };
    try{ fetch('https://firestore.googleapis.com/v1/projects/'+C.projectId+'/databases/(default)/documents/page_problems?key='+encodeURIComponent(C.apiKey||''),{ method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ fields:F }) }).catch(function(){}); }catch(e){} }
  window.addEventListener('error',function(e){ if(e&&e.message) oops(e.message,(String(e.filename||'').split('/').pop().split('?')[0])+':'+(e.lineno||0)+':'+(e.colno||0)); });
  window.addEventListener('unhandledrejection',function(e){ var r=e&&e.reason; oops('promise: '+((r&&(r.message||r.code))||r),((r&&r.stack)||'').split('\n').slice(1,3).join(' ').replace(/https?:\/\/[^\s)]*\//g,'')); });

  window.HayatFresh={look:look,oops:oops,state:function(){ return {me:me,num:num,want:want,busy:busy(),free:free()}; },_t:function(ms){ at=0; back-=ms||0; if(last) last-=ms||0; }};
})();
