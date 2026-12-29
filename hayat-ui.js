/* hayat-ui.js · v627 · the parts every Hayat page shares (Majid, 21 Dec: "one consistent date control near the bottom").
   One date bar: ‹  [ Sun 20 Dec ▾ ]  ›  [Today], fixed at the bottom (thumb reach), same look as the owner app's dock.
   Days with a problem can be marked (⚠ chips under the bar, one tap opens that day).
   One sub-tab row style (.hsub) and one card style (.hcard). No data, no storage: each page keeps its own day.
   Use:  HUI.day({day, max, min, marks:[{d,t}], note})  → draws/updates the bar;  HUI.onDay(fn) → fn(newDay) on any pick;
         HUI.hide();  HUI.tabs([[id,label],...], active, attr) → HTML;  HUI.lift(px) → raise the bar above another bottom bar. */
(function(){
  const css=`
#hday{position:fixed;left:0;right:0;bottom:0;z-index:30;background:var(--card,#fff);border-top:1px solid var(--line,#e3ded3);
  padding:6px 12px calc(6px + env(safe-area-inset-bottom));box-shadow:0 -2px 10px rgba(0,0,0,.06)}
#hday[hidden]{display:none}
#hday .hrow{display:flex;gap:6px;align-items:center;max-width:620px;margin:0 auto}
#hday .hn{width:42px;height:40px;border-radius:10px;border:1px solid var(--line2,#d6d0c4);background:var(--card,#fff);color:inherit;font-size:var(--f18,18px);line-height:1;cursor:pointer;flex:0 0 auto}
#hday .hn:disabled{opacity:.35}
#hday .hp{position:relative;flex:1;min-width:0;height:40px;border-radius:10px;border:1px solid var(--line2,#d6d0c4);background:var(--card,#fff);display:flex;align-items:center;justify-content:center;gap:6px;font:inherit;color:inherit}
#hday .hp b{font-size:var(--f15,15px);white-space:nowrap} #hday .hp small{color:var(--muted,#7a7466);font-size:var(--f12,12px);white-space:nowrap}
#hday .hp input{position:absolute;inset:0;opacity:0;width:100%;height:100%;border:0;cursor:pointer;font-size:var(--f16,16px)}
#hday .ht{height:40px;border-radius:10px;border:1px solid var(--line2,#d6d0c4);background:var(--card,#fff);color:inherit;font:inherit;font-weight:700;font-size:var(--f13_5,13.5px);padding:0 12px;cursor:pointer;flex:0 0 auto}
#hday .ht.on{background:var(--text,var(--ink,#1d1b17));color:var(--card,#fff);border-color:var(--text,var(--ink,#1d1b17))}
#hday .hm{display:flex;gap:6px;overflow-x:auto;max-width:620px;margin:6px auto 0;padding-bottom:2px}
#hday .hm:empty{display:none}
#hday .hm button{flex:0 0 auto;border-radius:999px;border:1px solid #e0b25c;background:#fff6e3;color:#7a4f0c;font:inherit;font-size:var(--f12_5,12.5px);font-weight:700;padding:5px 10px;cursor:pointer}
#hday .hm button.on{background:#7a4f0c;color:#fff;border-color:#7a4f0c}
#hday .hnote{max-width:620px;margin:4px auto 0;font-size:var(--f12,12px);color:var(--muted,#7a7466);text-align:center}
#hday .hnote:empty{display:none}
body.hday-on{padding-bottom:calc(var(--hday-h,64px) + 12px)}
.hsub{display:flex;gap:4px;padding:3px;border-radius:12px;background:var(--soft,#efeadf);margin:0 0 12px;overflow-x:auto}
.hsub button{flex:1 0 auto;border:0;background:transparent;color:inherit;font:inherit;font-size:var(--f14,14px);font-weight:700;padding:9px 12px;border-radius:9px;cursor:pointer;white-space:nowrap}
.hsub button.on{background:var(--card,#fff);box-shadow:0 1px 3px rgba(0,0,0,.12)}
.hcard{background:var(--card,#fff);border:1px solid var(--line,#e3ded3);border-radius:14px;padding:12px 14px;margin:0 0 12px}`;
  const st=document.createElement('style'); st.textContent=css; (document.head||document.documentElement).appendChild(st);
  const esc=s=>String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const add=(d,n)=>{ const x=new Date(d+'T12:00:00'); x.setDate(x.getDate()+n); return x.toISOString().slice(0,10); };
  const nice=d=>new Date(d+'T12:00:00').toLocaleDateString('en-IN',{weekday:'short',day:'numeric',month:'short'});
  let CB=null, S={}, lift=0;
  function el(){ let e=document.getElementById('hday'); if(e) return e; e=document.createElement('div'); e.id='hday'; e.hidden=true; document.body.appendChild(e);
    e.addEventListener('click',ev=>{ const b=ev.target.closest('button'); if(!b||b.disabled) return; const d=b.dataset.hgo; if(d&&CB) CB(d); });
    e.addEventListener('change',ev=>{ if(ev.target.matches('input[type=date]')&&ev.target.value&&CB) CB(ev.target.value); });
    return e; }
  function fit(){ const e=document.getElementById('hday'); if(!e||e.hidden) return; e.style.bottom=lift+'px'; document.body.style.setProperty('--hday-h',(e.offsetHeight+lift)+'px'); }
  window.HUI={
    add, nice,
    onDay(fn){ CB=fn; },
    day(o){ S=o||{}; if(!/^\d{4}-\d\d-\d\d$/.test(S.day||'')){ console.warn('HUI.day wants YYYY-MM-DD',S.day); return; } const e=el(), d=S.day, mx=S.max||'', mn=S.min||'', today=S.today||mx, lab=S.label||nice(d);
      const marks=(S.marks||[]).slice(0,14);
      e.innerHTML=`<div class="hrow"><button class="hn" data-hgo="${add(d,-1)}" aria-label="Day before"${mn&&d<=mn?' disabled':''}>‹</button>`+
        `<label class="hp"><b>${esc(lab)}</b><small>${d===today?'today':''} ▾</small><input type="date" value="${d}"${mx?` max="${mx}"`:''}${mn?` min="${mn}"`:''} aria-label="Pick a date"></label>`+
        `<button class="hn" data-hgo="${add(d,1)}" aria-label="Day after"${mx&&d>=mx?' disabled':''}>›</button>`+
        (today?`<button class="ht${d===today?' on':''}" data-hgo="${today}">${d===today?'Today ✓':'Today'}</button>`:'')+`</div>`+
        `<div class="hm">${marks.map(m=>`<button data-hgo="${m.d}" class="${m.d===d?'on':''}">⚠ ${esc(m.t||nice(m.d))}</button>`).join('')}</div>`+
        `<div class="hnote">${esc(S.note||'')}</div>`;
      e.hidden=false; document.body.classList.add('hday-on'); fit(); },
    hide(){ const e=document.getElementById('hday'); if(e) e.hidden=true; document.body.classList.remove('hday-on'); },
    lift(px){ lift=px||0; fit(); },
    tabs(list,on,attr){ return `<div class="hsub">${list.map(([k,l])=>`<button type="button" class="${k===on?'on':''}" ${attr}="${esc(k)}">${esc(l)}</button>`).join('')}</div>`; }
  };
  addEventListener('resize',fit);
})();
