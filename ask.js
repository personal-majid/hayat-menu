/* Questions inside the page, in place of the browser's own pop-ups (confirm, prompt, alert). A phone can block those: then the button does nothing and
   says nothing (25 Dec, "Remove" on the rider page; 20 more buttons did the same).
     Ask.yes("Remove this task?", {yes:"Remove", bad:1}).then(function(ok){ … })
     Ask.text("Why the delay?", {chips:["Comes tomorrow", …]}).then(function(t){ if(t === null) return; … })      a tap on a ready answer is enough
     Ask.say("Could not save. …")
   One question at a time. Back, Esc and a tap beside it mean no; a second tap of the same finger is not taken for an answer. */
(function(){
  var cur = null, skip = 0, CSS = '.askw{position:fixed;inset:0;z-index:99999;background:rgba(10,14,20,.5);display:flex;align-items:flex-end;justify-content:center;animation:askf .16s;font-family:inherit}' +
    '.askb{width:100%;max-width:560px;box-sizing:border-box;background:var(--surf,var(--card,#fff));color:var(--ink,var(--text,#14181F));border-radius:26px 26px 0 0;padding:22px 18px calc(18px + env(safe-area-inset-bottom));box-shadow:0 -12px 40px rgba(0,0,0,.25);animation:asku .24s cubic-bezier(.2,.8,.2,1)}' +
    '@media (min-width:700px){.askw{align-items:center}.askb{border-radius:26px;max-width:440px}} @keyframes askf{from{opacity:0}} @keyframes asku{from{transform:translateY(60px);opacity:0}} @media (prefers-reduced-motion:reduce){.askw,.askb{animation:none}}' +
    '.askb:focus{outline:0} .askb p{margin:0 0 18px;font-size:var(--f19,19px);line-height:1.35;font-weight:700;letter-spacing:-.01em;overflow-wrap:anywhere;max-height:50vh;overflow:auto} .askc{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 14px} .askb button{font:inherit;font-weight:700;border:0;cursor:pointer;color:inherit;-webkit-tap-highlight-color:transparent}' +
    '.askc button{min-height:48px;padding:0 16px;border-radius:16px;font-size:var(--f16,16px);background:rgba(127,135,150,.16)} .askb textarea{width:100%;box-sizing:border-box;min-height:52px;border:1.5px solid rgba(127,135,150,.4);border-radius:16px;background:transparent;color:inherit;font:inherit;font-size:var(--f17,17px);padding:13px 14px;margin:0 0 14px;resize:none}' +
    '.askr{display:flex;gap:10px} .askr button{flex:1;min-height:56px;border-radius:18px;font-size:var(--f17_5,17.5px)} .askb .askn{background:rgba(127,135,150,.16)} .askb .asky{background:#0A7A5C;color:#fff} .askb .asky.bad{background:#C4311F} .askb button:focus-visible{outline:3px solid #0A7A5C;outline-offset:2px}';
  function esc(s){ return String(s == null ? '' : s).replace(/[&<>"]/g, function(c){ return { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }[c]; }); }
  function show(kind, text, o){ o = o || {}; return new Promise(function(done){
    var took = !!cur; if(cur) cur(null, true);   /* a question in place of another takes over its step in the history */
    if(!document.getElementById('askcss')){ var st = document.createElement('style'); st.id = 'askcss'; st.textContent = CSS; document.head.appendChild(st); }
    var was = document.activeElement, t0 = Date.now(), w = document.createElement('div'), pushed = false, over = false; w.className = 'askw';
    w.innerHTML = '<div class="askb" role="dialog" aria-modal="true" tabindex="-1"><p>' + esc(text).replace(/\n/g, '<br>') + '</p>' + (kind === 'text' ? (o.chips ? '<div class="askc">' + o.chips.map(function(c){ return '<button type="button" data-c="' + esc(c) + '">' + esc(c) + '</button>'; }).join('') + '</div>' : '') + '<textarea rows="1" maxlength="' + (o.max || 200) + '" placeholder="' + esc(o.hint || (o.chips ? 'or write it' : '')) + '">' + esc(o.value) + '</textarea>' : '') +
      '<div class="askr">' + (kind === 'say' ? '' : '<button type="button" class="askn">' + esc(o.no || (kind === 'text' ? 'Cancel' : 'No')) + '</button>') + '<button type="button" class="asky' + (o.bad ? ' bad' : '') + '">' + esc(o.yes || (kind === 'yes' ? 'Yes' : 'OK')) + '</button></div></div>';
    document.body.appendChild(w); if(took) pushed = true; else try{ history.pushState(Object.assign({}, history.state, { ask: 1 }), ''); pushed = true; }catch(e){}
    var box = w.querySelector('textarea'), no = kind === 'yes' ? false : null;
    function end(v, back){ if(over) return; over = true; cur = null; w.remove(); document.removeEventListener('keydown', key, true); try{ if(was && was.focus && was !== document.body && kind !== 'yes') was.focus({ preventScroll: true }); }catch(e){}
      if(v === undefined || v === null) v = no; if(!pushed || back) return done(v); skip = Date.now(); var once = false, go = function(){ if(once) return; once = true; done(v); }; window.__askGone = go; history.back(); setTimeout(go, 400); }   /* the page gets its answer after our own step in the history is gone */
    function key(e){ if(e.key === 'Escape'){ e.preventDefault(); e.stopPropagation(); end(null); } else if(e.key === 'Enter' && !e.shiftKey && !(e.target.tagName === 'BUTTON')){ e.preventDefault(); e.stopPropagation(); yes(); } }
    function yes(){ if(kind !== 'text') return end(true); var v = box.value.trim(); if(!v && o.need){ box.focus(); return; } end(v); }
    w.addEventListener('click', function(e){ if(Date.now() - t0 < 280) return; var b = e.target.closest('button'); if(b && b.dataset.c != null) return end(b.dataset.c); if(b && b.classList.contains('askn')) return end(null); if(b) return yes(); if(e.target === w) end(kind === 'say' ? true : null); });
    document.addEventListener('keydown', key, true); cur = end; if(box && !o.chips) box.focus(); else w.firstChild.focus({ preventScroll: true }); if(box && o.pick) box.select();
  }); }
  /* first in line for the Back button: it closes the question and nothing behind it hears of it */
  window.addEventListener('popstate', function(e){ if(cur){ e.stopImmediatePropagation(); cur(null, true); } else if(skip && Date.now() - skip < 1500){ skip = 0; e.stopImmediatePropagation(); if(window.__askGone) window.__askGone(); } }, true);
  window.Ask = { yes: function(t, o){ return show('yes', t, o); }, text: function(t, o){ return show('text', t, o); }, say: function(t, o){ return show('say', t, o); }, open: function(){ return !!cur; } };
})();
