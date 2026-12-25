/* The shop's money for one day, shared by the cashier page (cash.html) and the simple owner app (today.html), so both always
   show the same figures. A page that loads this needs: spend-next.js before it, and its own render() and typing().
   Reads only; it never writes anything. Page state it fills: CB closes, IDX day index, EXP added spends, BY past spends, PAYS GPay out. */
let CTX=null, CB={}, IDX={}, CFG={card:'in'}, EXP={}, VENDORS={}, VDOC=null;
const DEMO=new URLSearchParams(location.search).has('demo');
const rs=n=>(n<0?'−':'')+'₹'+Math.abs(Math.round(+n||0)).toLocaleString('en-IN');
const num=v=>{ const x=parseFloat(String(v==null?'':v).replace(/[^0-9.\-]/g,'')); return isFinite(x)?x:null; };
const bizDay=(t=Date.now())=>{ const d=new Date(t-5*3600e3); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); };
const addD=(d,n)=>{ const x=new Date(d+'T12:00:00'); x.setDate(x.getDate()+n); return x.toISOString().slice(0,10); };
const nice=d=>new Date(d+'T12:00:00').toLocaleDateString('en-IN',{weekday:'short',day:'numeric',month:'short'});
const dshort=d=>new Date(d+'T12:00:00').toLocaleDateString('en-IN',{day:'numeric',month:'short'});
/* expense groups, same words as the owner page's spends finder */
const CATS=[['🐔','Chicken'],['🐟','Fish'],['🥛','Dairy'],['🥩','Meat'],['🥬','Vegetables'],['🍚','Rice & grocery'],['🍞','Bakery'],['🥤','Drinks'],['🔥','Gas & fuel'],['🧽','Cleaning & packing'],['👥','Salary & staff'],['🛵','Transport'],['🔧','Repairs'],['💡','Bills & rent'],['📦','Other']];

/* made-up past spends and GPay payments for ?demo */
function demoBY(){ const o={}; for(let i=1;i<=40;i++){ const d=addD(bizDay(),-i); o[d]=[['VEGETABLE',900+(i*37)%300],['PETROL',200],['KUBOOS',120+(i%4)*30],['BUILDING RENT',2500],['SALARY',8000+(i*131)%900],['K-P CHICKEN',1400+(i*53)%400]]; if(i%4) o[d].push(['GAS',5780]); if(i%2) o[d].push(['BEEF',4000]); } return o; }
function demoPays(){ const L=[], at=(d,h)=>Date.parse(d+'T'+h+':00+05:30'); Object.entries(demoBY()).forEach(([d,x])=>x.forEach(l=>{ if(l[0]==='GAS') L.push([at(d,'15:05'),l[1],'DEMO GAS']); if(l[0]==='K-P CHICKEN') L.push([at(d,'22:10'),l[1],'DEMO CHICKEN']); })); const t=bizDay(); L.push([at(t,'11:05'),5780,'DEMO GAS'],[at(t,'11:30'),1510,'DEMO CHICKEN'],[at(t,'12:10'),640,'SOMEONE NEW']);
  return L.map(([t,amt,to])=>({t,amt,to,day:istDay(t),id:Math.round(t/1000).toString(36)})); }

/* ---------- the day's money. v751 (Majid, 25 Dec: "everything shall be simple"; "are you sure it's updated"): one page.
   The count = VMENU's own till count of that night (vm_meta/days bal, typed by the cashier in VMENU), else a close saved on this page.
   Money now = last count + paid bills − spends, cash and GPay apart. Same sum as the owner page's balance sheet. ---------- */
function countOf(d){ const b=(IDX[d]||{}).bal; if(b&&b.counted!=null) return {d,cash:+b.cash||0,gpay:+b.card||0,src:'vm'};
  const c=CB[d]; return c&&c.cash!=null?{d,cash:+c.cash||0,gpay:+c.gpay||0,src:'page'}:null; }
function prevClose(d){ for(let k=1;k<=60;k++){ const c=countOf(addD(d,-k)); if(c) return c; } return null; }
/* a missing day figure has a best guess (v589): VMENU bills of that day, else the usual for that weekday. Guesses show ≈ */
let DLE={}, BY={}, PAYS=null, PMAP={}, GSH={}, BANKBAL=null, PWAIT=false;
/* the spend lines of one VMENU day document: saved purchases, other payments out, and lines typed but not saved yet */
function itemsOf(doc){ const out=[], P=Object.values((doc&&doc.purchases)||{}).filter(p=>p&&!p.deleted), val=i=>+i.total||((+i.q||0)*(+i.cost||0));
  P.forEach(p=>(p.items||[]).forEach(i=>{ const v=Math.round(val(i)); if(v>0) out.push([String(i.n||'').trim(),v]); }));
  Object.values((doc&&doc.payments)||{}).forEach(x=>{ if(!x||x.deleted||x.flow==='in'||x.kind==='receipt'||(x.kind==='purchase'&&P.length)) return; const v=Math.round(+x.amount||0); if(v>0) out.push([String(x.remarks||x.party||x.kind||'Other').trim(),v]); });
  Object.values((doc&&doc.drafts)||{}).forEach(p=>(p.items||[]).forEach(i=>{ const v=Math.round(val(i)); if(v>0) out.push([String(i.n||'').trim(),v,1]); }));
  return out; }
function dlCalc(doc){ let rev=0,inC=0,inG=0,out=0;
  Object.values((doc&&doc.records)||{}).forEach(r=>{ if(r.status!=='settled') return; const v=r.total!=null?+r.total||0:(r.items||[]).reduce((n,i)=>n+(+i.a||0),0);
    let c=+r.cash||0,k=+r.card||0,cr=+r.credit||0; if(!c&&!k&&!cr){ if(r.payMode==='card') k=v; else if(r.payMode==='credit') cr=v; else c=v; } rev+=v; inC+=c; inG+=k; });
  Object.values((doc&&doc.payments)||{}).forEach(p=>{ if(p&&!p.deleted&&p.flow!=='in') out+=+p.amount||0; });
  return {rev,inCash:inC,inCard:inG,paidOut:out,items:itemsOf(doc)}; }
function loadDL(days){ const need=days.filter(d=>DLE[d]===undefined).slice(0,12); if(!need.length||!CTX) return; need.forEach(d=>DLE[d]=null);
  Promise.all(need.map(d=>CTX.fs.getDoc(CTX.fs.doc(CTX.db,'vm_daylog',d)).then(x=>{ DLE[d]=x.exists()?dlCalc(x.data()):0; },()=>{ DLE[d]=0; }))).then(()=>{ if(!typing()) render(); }); }
function usualOf(d,k){ const L=[]; for(let w=1;w<=8&&L.length<4;w++){ const v=(IDX[addD(d,-7*w)]||{})[k]; if(v!=null) L.push(+v||0); }
  if(!L.length) for(let i=1;i<=14;i++){ const v=(IDX[addD(d,-i)]||{})[k]; if(v!=null) L.push(+v||0); }
  return L.length?SpendNext.med(L):0; }
let VLD=null;
function dayVal(d,k){ const v=(IDX[d]||{})[k]; if(v!=null) return {v:+v||0};
  const b=DLE[d]; if(b) return {v:+b[k]||0}; if(d>=bizDay()) return {v:0};
  if(k==='inCash'||k==='inCard'){ const r=(IDX[d]||{}).rev!=null?+IDX[d].rev:usualOf(d,'rev'), c=usualOf(d,'inCash'), g=usualOf(d,'inCard'), sh=c+g>0?(k==='inCash'?c:g)/(c+g):.5; return {v:Math.round(r*sh),est:1}; }
  return {v:Math.round(usualOf(d,k)),est:1}; }
function gapDays(from,to){ const L=[]; if(!from) return L; for(let x=addD(from,1);x<to;x=addD(x,1)){ L.push(x); if(L.length>60) break; } return L; }
const NK=n=>SpendNext.key(n);
/* the day's spends in ONE list: VMENU's lines + lines added here + GPay payments seen by the bank, each payment once.
   gpay payment = a bank message of the same rupees. pend = paid by GPay, written nowhere yet. */
function vmLines(d){ if(d===bizDay()&&VLD&&VLD.day===d) return VLD.items||[]; return BY[d]||(DLE[d]&&DLE[d].items)||[]; }
function vmTotal(d){ if(d===bizDay()&&VLD&&VLD.day===d) return (+VLD.paidOut||0)+(+VLD.draftTotal||0); const v=(IDX[d]||{}).paidOut; return v==null?null:+v||0; }
function book(d){ const L=[], page=Object.entries((EXP[d]||{}).lines||{}).map(([id,l])=>({id,l,a:Math.round(+l.amt||0),k:NK(l.vm||l.vendor||l.cat)})), used={};
  const vl=vmLines(d); vl.forEach(([n,a,typed])=>{ let i=page.findIndex((p,j)=>!used[j]&&Math.abs(p.a-a)<=1&&(p.k===NK(n)||a>=100)); const p=i>=0?page[i]:null; if(p) used[i]=1;
    L.push({n,a,vm:1,typed,id:p&&p.id,l:p&&p.l,mode:p?p.l.mode:'',at:p?p.l.at:0}); });
  const s=vl.reduce((n,x)=>n+x[1],0), vt=vmTotal(d); if(vt!=null&&vt-s>1) L.push({n:vl.length?'Other in VMENU':'Spends in VMENU',a:Math.round(vt-s),vm:1,mode:''});
  page.forEach((p,j)=>{ if(!used[j]) L.push({n:p.l.vm||p.l.vendor||p.l.cat||'Other',a:p.a,id:p.id,l:p.l,mode:p.l.mode,at:p.l.at}); });
  let pend=[]; (PAYS||[]).filter(p=>p.day===d).forEach(p=>{ const g=PMAP[NK(p.to)]; let x=L.find(y=>!y.bank&&y.l&&y.l.bk===p.id);
    if(!x) x=L.find(y=>!y.bank&&Math.abs(y.a-p.amt)<=1&&g&&NK(y.n)===g.n)||L.find(y=>!y.bank&&Math.abs(y.a-p.amt)<=1&&p.amt>=50&&y.mode!=='cash');
    if(x){ x.bank=p; x.mode=x.l&&x.l.mode==='split'?'split':'gpay'; } else pend.push(p); });
  /* one payment for two lines; or written in VMENU on the day before / after */
  pend=pend.filter(p=>{ const F=L.filter(y=>y.vm&&!y.bank&&y.mode!=='cash'); for(let i=0;i<F.length;i++) for(let j=i+1;j<F.length;j++) if(p.amt>=1000&&Math.abs(F[i].a+F[j].a-p.amt)<=1){ [F[i],F[j]].forEach(y=>{ y.bank=p; y.mode='gpay'; }); return false; }
    return ![-1,1].some(o=>{ const e=addD(d,o); return (BY[e]||[]).some(x=>Math.abs(x[1]-p.amt)<=1&&p.amt>=50)&&!(PAYS||[]).some(q=>q.day===e&&Math.abs(q.amt-p.amt)<=1); }); });
  const closed=!!((IDX[d]||{}).bal&&IDX[d].bal.counted!=null); let cash=0,gpay=0;
  L.forEach(x=>{ if(closed&&!x.vm){ x.out=1; return; } if(x.mode==='split'){ gpay+=+x.l.gpay||0; cash+=x.a-(+x.l.gpay||0); } else if(x.mode==='gpay'||x.mode==='card') gpay+=x.a; else cash+=x.a; });
  const pt=pend.reduce((n,p)=>n+p.amt,0); return {L,pend,cash,gpay,pt,tot:cash+gpay,closed}; }
/* what should be with us at the end of day d (or right now) */
function money(d,f){ f=f||{}; const pc=prevClose(d); if(!pc) return null; const G=gapDays(pc.d,d), B=book(d); let est=0, c=pc.cash, g=pc.gpay, sales=0, out=0;
  G.concat([d]).forEach(x=>{ const a=dayVal(x,'inCash'), b=dayVal(x,'inCard'), r=(IDX[x]||{}).rev; if(a.est||b.est||x!==d) est=1; let ci=a.v, gi=b.v; if(r!=null&&Math.abs(+r-ci-gi)>1&&a.est) gi=+r-ci; c+=ci; g+=gi; sales+=ci+gi;
    const S=x===d?B:book(x); c-=S.cash; g-=S.gpay+S.pt; out+=S.tot+S.pt; });
  const bk=num(f.banked)||0, cd=CFG.card==='out'?num(f.card)||0:0; c-=bk; g-=cd; return {pc,gap:G,est,cash:Math.round(c),gpay:Math.round(g),sales:Math.round(sales),out:Math.round(out),B,bk,cd}; }
/* VMENU's cash / card split starts 20 Dec: read the day itself where the index has none */
function needDays(d){ const pc=prevClose(d), N=(pc?gapDays(pc.d,d):[]).concat([d]).filter(x=>x<bizDay()&&(IDX[x]||{}).inCash==null); if(N.length) loadDL(N); }
function audit(d,f){ const M=money(d,f), cash=num((f||{}).cash), gpay=num((f||{}).gpay), real=cash!=null&&gpay!=null?cash+gpay:null, exp=M?M.cash+M.gpay:null;
  return {M,sales:M?M.sales:null,spend:M?M.out:null,exp,real,diff:exp!=null&&real!=null?real-exp:null,dc:M&&cash!=null?cash-M.cash:null,dg:M&&gpay!=null?gpay-M.gpay:null}; }
/* the balance list needs totals only: counted total against the count before + sales − spends */
function offOf(d){ const c=countOf(d), pc=prevClose(d); if(!c||!pc) return null; let s=0; for(const x of gapDays(pc.d,d).concat([d])){ const i=IDX[x]||{}; if(i.rev==null) return null; s+=(+i.rev||0)-(+i.paidOut||0); } const f=CB[d]||{};
  return c.cash+c.gpay-(pc.cash+pc.gpay+s-(num(f.banked)||0)); }
const offTxt=v=>v==null?'':Math.abs(v)<=100?'<span class="up">✓ matches</span>':`<span class="${v<0?'dn':'up'}">${v<0?'short':'extra'} ${rs(Math.abs(v))}</span>`;

/* ---------- past spends (what is usual) and GPay payments ---------- */
const UNITS=['kg','L','nos','bag','box','can','tray'];
const VCAT=[['Chicken',/CHICKEN/],['Fish',/FISH|PRAWN|SEA/],['Meat',/BEEF|MUTTON/],['Dairy',/MILK|BUTTER|CREAM|CURD|GHEE|PANEER|CHEESE|EGG/],['Vegetables',/VEGETABLE|ONION|TOMATO|GARLIC|GINGER|FRUIT|COCONUT\b|CHILLY|LEMON|POTATO/],
  ['Bakery',/KUBOOS|BAKE|BREAD|BUN/],['Drinks',/SOFTDRINK|WATER CAN|ICE CUBE|JUICE|PULP/],['Gas & fuel',/GAS\b|PETROL|DIESEL|CHARCOL|CHARCOAL|WOOD/],['Cleaning & packing',/CLEAN|DISH WASH|SPRAY|ROLL|PACK|CROCKER/],
  ['Salary & staff',/SALARY|ADVANCE|STAFF/],['Transport',/AUTO|BIKE/],['Repairs',/REPAIR|ELECTRICIAN|PLUMBER/],['Bills & rent',/RENT|ELECTRICITY|LIGHT|RECHARGE|WATER TEST|REGISTRATION|WASTE|SWIPE/],['Rice & grocery',/RICE|OIL|MASALA|POWDER|SAUCE|STORE|TRADERS|GROCERY|SUGAR|TEA PACK|KITCHEN/]];
const vcat=n=>{ for(const [c,r] of VCAT) if(r.test(n)) return c; return 'Other'; };
const icon=n=>{ const c=vcat(NK(n)), x=CATS.find(y=>y[1]===c); return x?x[0]:'📦'; };
const nm=n=>{ const s=String(n||'').trim(); return s===s.toUpperCase()?s.toLowerCase().replace(/(^|[\s\-(&])([a-z])/g,(m,a,b)=>a+b.toUpperCase()).replace(/\bBsr\b/,'BSR'):s; };
const unitFor=n=>{ const k=NK(n), c=vcat(k); return /MILK|OIL|PETROL|DIESEL/.test(k)?'L':/KUBOOS|GAS\b|WATER CAN|SOFTDRINK/.test(k)?'nos':/EGG/.test(k)?'tray':/CHARCO|RICE|PACK|SAUCE/.test(k)?'bag':/Chicken|Fish|Meat|Vegetables/.test(c)?'kg':'nos'; };
/* 70 days of [item, amount] kept on this phone: month summaries once, then one new day a day */
async function loadBY(){ let c=null; try{ c=JSON.parse(localStorage.getItem('hayat-spby')||'null'); }catch(e){} BY=(c&&c.by)||{}; const t=bizDay(), y=addD(t,-1), lo=addD(t,-70); relearn();
  if(c&&c.day===t&&(BY[y]||[]).length) return; const fs=CTX.fs; if(DEMO){ BY=demoBY(); relearn(); render(); return; }
  if(Object.keys(BY).filter(d=>d>=lo).length<25){ for(const m of [...new Set([lo,addD(lo,30),t].map(d=>d.slice(0,7)))]) try{ const x=await fs.getDoc(fs.doc(CTX.db,'vm_months',m)), D=(x.exists()&&x.data().spend&&x.data().spend.byDay)||{}; Object.entries(D).forEach(([d,L])=>{ if(d>=lo&&d<t) BY[d]=(L||[]).map(l=>[String(l.n||'').trim(),Math.round(+l.v||0)]).filter(l=>l[1]>0); }); }catch(e){} }
  for(let k=1;k<=6;k++){ const d=addD(t,-k); if((BY[d]||[]).length&&k>1) continue; try{ const x=await fs.getDoc(fs.doc(CTX.db,'vm_daylog',d)); if(x.exists()){ const L=itemsOf(x.data()).filter(i=>!i[2]); if(L.length) BY[d]=L; } }catch(e){} }
  Object.keys(BY).forEach(d=>{ if(d<lo) delete BY[d]; }); try{ ['hayat-vbook','hayat-vbook2'].forEach(k=>localStorage.removeItem(k)); localStorage.setItem('hayat-spby',JSON.stringify({day:t,by:BY})); }catch(e){} relearn(); if(!typing()) render(); }
/* GPay payments going out, from the shop bank's own messages. They are NOT in the open database: they come from the private
   server, only to the owner's browser or to a cashier page the owner allowed. Family / staff payees are left out here. */
const PAPI='https://hayat-phones.majidkhn.workers.dev', istDay=ms=>new Date(ms+.5*3600e3).toISOString().slice(0,10);
async function loadPays(){ if(DEMO){ PAYS=demoPays(); relearn(); return; } let R=null, bal=null; const own=localStorage.getItem('hayat-phones-own');
  try{ if(own){ const h={headers:{authorization:'Bearer '+own}}, [a,b]=await Promise.all([fetch(PAPI+'/owner/bank?from='+(Date.now()-45*864e5),h).then(r=>r.json()),fetch(PAPI+'/owner/tags',h).then(r=>r.json())]);
      if(a&&a.rows&&b&&b.tags){ const T=Object.keys(b.tags).filter(k=>/staff|family|owner/.test(b.tags[k].rel)); R=a.rows.filter(r=>r.dir==='out').map(r=>({t:r.bt||r.at,amt:+r.amt,to:r.to||''})).filter(r=>!T.some(k=>{ const p=NK(r.to); return p&&(p===NK(k)||(p.length>=8&&NK(k).startsWith(p))||(k.length>=8&&p.startsWith(NK(k)))); })); const z=a.rows[a.rows.length-1]; if(z&&z.after!=null) bal={v:+z.after,t:z.bt||z.at}; } }
    if(!R&&CTX&&CTX.role){ let k=localStorage.getItem('hayat-cash-key'); if(!k){ k='c_'+[...crypto.getRandomValues(new Uint8Array(20))].map(x=>x.toString(16).padStart(2,'0')).join(''); localStorage.setItem('hayat-cash-key',k); }
      const j=await fetch(PAPI+'/cash/pays',{method:'POST',headers:{authorization:'Bearer '+k,'content-type':'application/json'},body:JSON.stringify({name:CTX.name||CTX.role})}).then(r=>r.json()); PWAIT=!!j.wait; if(j.rows){ R=j.rows; bal=j.bal||null; } } }catch(e){}
  if(R){ PAYS=R.map(r=>({t:r.t,amt:Math.round(r.amt),to:r.to,day:istDay(r.t),id:Math.round(r.t/1000).toString(36)})); BANKBAL=bal; relearn(); if(!typing()) render(); } }
/* who each payee is (same rupees, same day, in VMENU before) and which items go by GPay */
function relearn(){ if(!PAYS) return; PMAP=SpendNext.learn(PAYS,BY); const n={}, g={}, first=PAYS.length?PAYS.reduce((a,p)=>p.day<a?p.day:a,'9'):'9';
  Object.keys(BY).filter(d=>d>=first&&d>=addD(bizDay(),-30)).forEach(d=>BY[d].forEach(l=>{ const k=NK(l[0]); n[k]=(n[k]||0)+1; if(PAYS.some(p=>p.day===d&&Math.abs(p.amt-l[1])<=1)) g[k]=(g[k]||0)+1; })); GSH={}; Object.keys(n).forEach(k=>GSH[k]=(g[k]||0)/n[k]); }
const modeOf=n=>{ const k=NK(n); return GSH[k]!=null?(GSH[k]>=.5?'gpay':'cash'):/Chicken|Fish|Meat|Dairy|Drinks|packing/.test(vcat(k))||/GAS\b|CHARCO|OIL|TRADERS|STORE/.test(k)?'gpay':'cash'; };

/* start reading: call once after sign-in */
function startMoney(){ const fs=CTX.fs, db=CTX.db, since=addD(bizDay(),-120);
    fs.onSnapshot(fs.query(fs.collection(db,'cashbook'),fs.where('day','>=',since)),q=>{ const n={}; q.docs.forEach(d=>{ n[d.id]=Object.assign({},d.data(),{__img:(CB[d.id]||{}).__img}); }); CB=n; if(!typing()) render(); },()=>{});
    fs.onSnapshot(fs.query(fs.collection(db,'cash_exp'),fs.where('day','>=',addD(bizDay(),-70))),q=>{ EXP={}; q.docs.forEach(d=>{ EXP[d.id]=d.data(); }); if(!typing()) render(); },()=>{});
    /* v689: read every 2 min while the page is on screen (not live listeners: both documents change with every bill), and at once when it comes back. */
    { let busy=false, last=0; const poll=async(force)=>{ if(busy||(document.hidden&&!force)) return; if(!force&&Date.now()-last<110e3) return; busy=true; const t=bizDay();
        try{ const [a,b]=await Promise.all([fs.getDoc(fs.doc(db,'vm_meta','days')),fs.getDoc(fs.doc(db,'vm_daylog',t))]); IDX=(a.exists()&&a.data().days)||{};
          const x=b.exists()?b.data():null; VDOC=x; VLD=x?{day:x.day||t,paidOut:x.paidOut,draftTotal:x.draftTotal||0,items:itemsOf(x)}:null; last=Date.now(); if(!typing()) render(); }catch(e){}
        busy=false; loadPays(); };
      poll(true); setInterval(()=>poll(false),30e3); document.addEventListener('visibilitychange',()=>{ if(!document.hidden) poll(true); }); }
    fs.onSnapshot(fs.doc(db,'settings','cashbook'),d=>{ CFG=Object.assign({card:'in'},d.exists()?d.data():{}); if(!typing()) render(); },()=>{});
    fs.onSnapshot(fs.doc(db,'settings','cash_vendors'),d=>{ VENDORS=(d.exists()&&d.data().v)||{}; if(!typing()) render(); },()=>{});
    loadBY(); }
