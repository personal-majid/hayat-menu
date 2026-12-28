/* Spend helper for the cashier page, Hayat Today and the owner app: what is usually paid on a day, what each GPay payee is for, and ONE list of a day's
   spends from the places they are typed (join, account).
   Pure functions on past VMENU spend lines ({day:[[item,amount],...]}); reads and sends nothing itself. */
(function(root){
  const add=(d,n)=>{ const x=new Date(d+'T12:00:00Z'); x.setUTCDate(x.getUTCDate()+n); return x.toISOString().slice(0,10); };
  const wd=d=>new Date(d+'T12:00:00Z').getUTCDay(), key=n=>String(n||'').trim().toUpperCase().replace(/\s+/g,' ');
  const med=a=>{ if(!a.length) return 0; const b=a.slice().sort((x,y)=>x-y), m=b.length>>1; return b.length%2?b[m]:(b[m-1]+b[m])/2; };
  /* one amount per item per day, newest day last */
  function series(by,day){ const ds=Object.keys(by).filter(d=>d<day&&d>=add(day,-70)&&(by[d]||[]).length).sort(), it={};
    ds.forEach((d,i)=>by[d].forEach(l=>{ const k=key(l[0]), v=+l[1]||0; if(!k||!(v>0)) return; const o=it[k]=it[k]||{n:k,at:{},i:[]}; if(!o.at[d]){ o.at[d]=0; o.i.push(i); } o.at[d]+=v; })); return {ds,it}; }
  /* chance that an item is paid on `day`: how often lately, how often on this weekday, and how often after a gap this long */
  function likely(by,day){ const {ds,it}=series(by,day), N=ds.length, out=[]; if(N<10) return out; const W=wd(day);
    Object.values(it).forEach(o=>{ const has=new Set(o.i), n=o.i.length; if(n<3) return;
      let a=0,b=0,c=0,e=0; ds.forEach((d,i)=>{ const w=Math.pow(.5,(N-1-i)/12); a+=w; if(has.has(i)) b+=w; if(wd(d)===W){ const u=Math.pow(.5,(N-1-i)/28); c+=u; if(has.has(i)) e+=u; } });
      const p1=b/a, p2=(e+p1)/(c+1), gap=N-o.i[n-1];
      let r=0,h=0; for(let j=0;j<n;j++){ const nx=j+1<n?o.i[j+1]:N, g=nx-o.i[j]; if(j+1<n?g>=gap:false){ r++; if(g===gap) h++; } } const p3=(h+p1*2)/(r+2);
      const p=.4*p1+.3*p2+.3*p3, days=Object.keys(o.at).sort(), last=days.slice(-6).map(d=>o.at[d]), sw=days.filter(d=>wd(d)===W).slice(-4).map(d=>o.at[d]);
      const all=med(days.slice(-10).map(d=>o.at[d])), v=sw.length>=3&&(med(sw)>all*1.8||med(sw)<all*.5)?med(sw):med(last);
      const same=last.filter(x=>Math.abs(x-v)<=1).length, L=days[days.length-1];
      out.push({n:o.n,p,v:Math.round(v),fixed:last.length>=4&&same/last.length>=.6,last:Math.round(o.at[L]),lastDay:L,cnt:n}); });
    return out.sort((x,y)=>y.p*y.v-x.p*x.v||y.p-x.p); }
  /* v845 is the list of this day written (Majid, 28 Dec, 11:30 pm: "likely by GPay later: it's confusing, did the cashier already pay?")? n lines are there, most of what a usual day has: then nothing more is guessed for it */
  function written(by,day,n){ const c=Object.keys(by||{}).filter(d=>d<day&&d>=add(day,-21)).map(d=>(by[d]||[]).length).filter(x=>x>2); return n>=4&&c.length>=5&&n>=.65*med(c); }
  /* payee on the bank message -> the item it is written as in VMENU: same rupees on the same day (or the day before / after) */
  function learn(pays,by){ const V={}, used={};
    pays.forEach(p=>{ for(const d of [p.day,add(p.day,1),add(p.day,-1)]){ const L=by[d]||[]; const i=L.findIndex((l,j)=>Math.abs((+l[1]||0)-p.amt)<=1&&!used[d+j]); if(i<0) continue; const c=L.filter(l=>Math.abs((+l[1]||0)-p.amt)<=1).length;
        used[d+i]=1; const k=key(p.to), o=V[k]=V[k]||{}; o[key(L[i][0])]=(o[key(L[i][0])]||0)+(c>1?.5:1)*(d===p.day?1:.6); break; } });
    const M={}; Object.entries(V).forEach(([k,o])=>{ const s=Object.entries(o).sort((a,b)=>b[1]-a[1]), t=s.reduce((n,x)=>n+x[1],0); M[k]={n:s[0][0],sure:s[0][1]>=1&&s[0][1]/t>=.6,w:s[0][1]}; }); return M; }
  const GROUPS=[['Chicken',/CHICKEN/],['Fish',/FISH|PRAWN|SEA/],['Meat',/BEEF|MUTTON/],['Dairy',/MILK|BUTTER|CREAM|CURD|GHEE|PANEER|CHEESE|EGG/],['Vegetables',/VEGETABLE|ONION|TOMATO|GARLIC|GINGER|FRUIT|COCONUT\b|CHILLY|LEMON|POTATO/],
    ['Bakery',/KUBOOS|BAKE|BREAD|BUN/],['Drinks',/SOFTDRINK|WATER CAN|ICE CUBE|JUICE|PULP/],['Gas & fuel',/GAS\b|PETROL|DIESEL|CHARCOL|CHARCOAL|WOOD/],['Cleaning & packing',/CLEAN|DISH WASH|SPRAY|ROLL|PACK|CROCKER/],
    ['Salary & staff',/SALARY|ADVANCE|STAFF/],['Transport',/AUTO|BIKE/],['Repairs',/REPAIR|ELECTRICIAN|PLUMBER/],['Bills & rent',/RENT|ELECTRICITY|LIGHT|RECHARGE|WATER TEST|REGISTRATION|WASTE|SWIPE/],['Rice & grocery',/RICE|OIL|MASALA|POWDER|SAUCE|STORE|TRADERS|GROCERY|SUGAR|TEA PACK|KITCHEN/]];
  const cat=n=>{ for(const [c,r] of GROUPS) if(r.test(n)) return c; return 'Other'; };
  /* v776: a day's spends are typed in two places, VMENU and the cashier page. ONE list of both, used by every page, each spend once:
       1. the same rupees = one spend
       2. the same name with another amount = one spend too (25 Dec: Salary typed at 6:15 PM on the cashier page, another sum in VMENU after midnight: both
          were taken off the cash, and a right count read "extra"). A saved VMENU line is right; while VMENU's is only typed, the larger one counts.
     vm [[name, amount, typed?], ...]   page [{id, l}] (l = a line of cash_exp) */
  const total=(L,k)=>L.reduce((n,x)=>n+(+x[k]||0),0);
  function join(vm,page){ const P=(page||[]).map(p=>({id:p.id,l:p.l,a:Math.round(+p.l.amt||0),k:key(p.l.vm||p.l.vendor||''),c:p.l.cat||''})).filter(p=>p.a>0), L=(vm||[]).map(([n,a,typed])=>({n,a,vm:1,typed,mode:'',at:0}));
    const same=(x,p)=>p.k?key(x.n)===p.k:!!p.c&&cat(key(x.n))===p.c, tie=(x,p)=>{ if(!p) return; p.u=1; Object.assign(x,{id:p.id,l:p.l,mode:p.l.mode,at:p.l.at}); };
    L.forEach(x=>tie(x,P.find(p=>!p.u&&Math.abs(p.a-x.a)<=1&&same(x,p)))); L.forEach(x=>{ if(!x.l&&x.a>=100) tie(x,P.find(p=>!p.u&&Math.abs(p.a-x.a)<=1)); });
    const G={}; P.forEach(p=>{ if(!p.u) (G[p.k||'~'+p.c]=G[p.k||'~'+p.c]||[]).push(p); });
    Object.values(G).forEach(ps=>{ const V=L.filter(x=>!x.l&&!x.off&&same(x,ps[0])); if(!V.length||(!ps[0].k&&new Set(V.map(x=>key(x.n))).size>1)) return; const sp=total(ps,'a');
      if(V.some(x=>!x.typed)||total(V,'a')>=sp){ const m=[...new Set(ps.map(p=>p.l.mode))]; ps.forEach(p=>{ p.u=1; }); V[0].was=sp; if(m.length===1&&m[0]!=='split') V.forEach(x=>{ x.mode=m[0]; }); } else V.forEach(x=>{ x.off=1; }); });
    return L.filter(x=>!x.off).concat(P.filter(p=>!p.u).map(p=>({n:p.l.vm||p.l.vendor||p.l.cat||'Other',a:p.a,id:p.id,l:p.l,mode:p.l.mode,at:p.l.at}))); }
  /* one supplier, one day, one account: two payments for one line, a line a little off, or a part paid in cash (10 Dec: a supplier's money counted twice).
     lines [{n,a}] and pays [{amt}] that found no partner; name(p) = the item name we are sure of, "__staff" = inside the salary line. The larger sum counts. */
  const STAFF=/SALARY|ADVANCE|STAFF|WAGE|BONUS/;
  function account(lines,pays,name){ const G={}; pays.forEach(p=>{ const k=name(p); if(k) (G[k]=G[k]||[]).push(p); });
    return Object.entries(G).map(([k,P])=>{ const V=lines.filter(x=>k==='__staff'?STAFF.test(key(x.n)):key(x.n)===k); if(!V.length) return null; const sp=total(P,'amt'), sv=total(V,'a'), more=sp-sv; return {k,P,V,sp,sv,rest:Math.max(0,-more),more:more>Math.max(20,.02*sv)?more:0,odd:Math.max(0,more)}; }).filter(Boolean); }
  /* several payments to one payee that add up to one line exactly are that line, whatever we thought of the name (9 Dec) */
  function sums(lines,pays){ const G={}, used=new Set(); pays.forEach(p=>{ const k=key(p.to); if(k) (G[k]=G[k]||[]).push(p); });
    return Object.values(G).filter(P=>P.length>1).map(P=>{ const s=total(P,'amt'), x=lines.find(l=>!used.has(l)&&Math.abs(l.a-s)<=1); if(x) used.add(x); return x&&{k:key(x.n),P,V:[x],sp:s,sv:x.a,rest:0,more:0,odd:0}; }).filter(Boolean); }
  const api={likely,written,learn,key,add,med,cat,join,account,sums,STAFF}; if(typeof module!=='undefined'&&module.exports) module.exports=api; else root.SpendNext=api;
})(typeof window!=='undefined'?window:this);
/* Card swipes: a bill saved as GPay / card with no bank message of its money is a card-machine swipe; BharatPe pays it next morning
   in one lump, less 1-3 %. bills [{a,c,t}] (amount, made, paid), ins [{t,amt}] UPI credits of the day. Order: same rupees; one bill
   paid in 2-3 parts; two bills paid together; a slightly different amount at the same minute (rounding, tip). What is left = swiped. */
(function(root){
  function swipes(bills,ins){ const C=ins.map(x=>({t:x.t,a:x.amt})).sort((a,b)=>a.t-b.t), B=bills.filter(b=>b.a>0&&b.t).map(b=>Object.assign({},b)).sort((a,b)=>a.t-b.t);
    const near=(b,c,after)=>c.t>=Math.min(b.c||b.t,b.t)-10*6e4&&c.t<=b.t+(after||90)*6e4;
    B.forEach(b=>{ let k=null; C.forEach(c=>{ if(!c.u&&Math.abs(c.a-b.a)<=1&&near(b,c)&&(!k||Math.abs(c.t-b.t)<Math.abs(k.t-b.t))) k=c; }); if(k){ k.u=1; b.u=1; } });
    B.filter(b=>!b.u).forEach(b=>{ const F=C.filter(c=>!c.u&&c.a<b.a&&(near(b,c,30)||b.a>=5000)).slice(-14); for(let i=0;i<F.length&&!b.u;i++) for(let j=i+1;j<F.length&&!b.u;j++){ const s=F[i].a+F[j].a; if(Math.abs(s-b.a)<=1){ F[i].u=F[j].u=b.u=1; break; } for(let k=j+1;k<F.length;k++) if(Math.abs(s+F[k].a-b.a)<=1){ F[i].u=F[j].u=F[k].u=b.u=1; break; } } });
    const L=B.filter(b=>!b.u); for(let i=0;i<L.length;i++) for(let j=i+1;j<L.length;j++){ if(L[i].u||L[j].u) continue; const c=C.find(c=>!c.u&&Math.abs(c.a-L[i].a-L[j].a)<=1&&(near(L[i],c)||near(L[j],c))); if(c) c.u=L[i].u=L[j].u=1; }
    B.filter(b=>!b.u).forEach(b=>{ let k=null; C.forEach(c=>{ const d=Math.abs(c.a-b.a); if(!c.u&&Math.abs(c.t-b.t)<=20*6e4&&d<=Math.max(20,b.a*.08)&&(!k||d<Math.abs(k.a-b.a))) k=c; }); if(k){ k.u=1; b.u=1; } });
    return B.filter(b=>!b.u); }
  /* The bank writes the wrong year in the last days of December ("27Dec27" in an SMS that came on 27 Dec 2026). The day and the clock are right, so the
     year is taken from when the message came. rows [{at?,bt?} or {t}], changed in place; no time of arrival = nothing can be from the future. */
  function bankYear(rows,now){ const Y=365*864e5, lim=(now||Date.now())+2*864e5, fix=(t,at)=>{ const top=at?at+2*864e5:lim; let n=0; while(t>top&&n++<3) t-=Y; return t; };
    (rows||[]).forEach(r=>{ if(r.bt) r.bt=fix(r.bt,r.at); if(r.t) r.t=fix(r.t,0); }); return rows; }
  const api={swipes,bankYear}; if(typeof module!=='undefined'&&module.exports) Object.assign(module.exports,api); else Object.assign(root.SpendNext,api);
})(typeof window!=='undefined'?window:this);
