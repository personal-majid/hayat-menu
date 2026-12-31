/* The shop's money for one day, shared by the cashier page (cash.html) and the simple owner app (today.html), so both always
   show the same figures. A page that loads this needs: spend-next.js before it, and its own render() and typing().
   Reads only, with one exception (autoMark): a GPay payment to a payee the shop has paid before is written down as a spend. Page state it fills: CB closes, IDX day index, EXP added spends, BY past spends, PAYS GPay out. */
let CTX=null, CB={}, IDX={}, CFG={card:'in'}, EXP={}, VENDORS={}, VDOC=null;
const DEMO=new URLSearchParams(location.search).has('demo');
const rs=n=>(n<0?'−':'')+'₹'+Math.abs(Math.round(+n||0)).toLocaleString('en-IN');
const num=v=>{ const x=parseFloat(String(v==null?'':v).replace(/[^0-9.\-]/g,'')); return isFinite(x)?x:null; };
const bizDay=(t=Date.now())=>{ const d=new Date(t-5*3600e3); return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); };
const addD=(d,n)=>{ const x=new Date(d+'T12:00:00'); x.setDate(x.getDate()+n); return x.toISOString().slice(0,10); };
const nice=d=>new Date(d+'T12:00:00').toLocaleDateString('en-IN',{weekday:'short',day:'numeric',month:'short'});
const dshort=d=>new Date(d+'T12:00:00').toLocaleDateString('en-IN',{weekday:'short',day:'numeric',month:'short'}).replace(',','');
/* expense groups, same words as the owner page's spends finder */
const CATS=[['🐔','Chicken'],['🐟','Fish'],['🥛','Dairy'],['🥩','Meat'],['🥬','Vegetables'],['🍚','Rice & grocery'],['🍞','Bakery'],['🥤','Drinks'],['🔥','Gas & fuel'],['🧽','Cleaning & packing'],['👥','Salary & staff'],['🛵','Transport'],['🔧','Repairs'],['💡','Bills & rent'],['📦','Other']];

/* made-up past spends and GPay payments for ?demo */
function demoBY(){ const o={}; for(let i=1;i<=40;i++){ const d=addD(bizDay(),-i); o[d]=[['VEGETABLE',900+(i*37)%300],['PETROL',200],['KUBOOS',120+(i%4)*30],['BUILDING RENT',2500],['SALARY',8000+(i*131)%900],['K-P CHICKEN',1400+(i*53)%400]]; if(i%4) o[d].push(['GAS',5780]); if(i%2) o[d].push(['BEEF',4000]); } return o; }
function demoIns(){ const L=[], t=bizDay(), y=addD(t,-1), at=(d,h)=>Date.parse(d+'T'+h+':00+05:30'); for(let i=0;i<20;i++) L.push({t:at(addD(t,-i-1),'13:00'),amt:300,st:0,day:addD(t,-i-1)}); L.push({t:at(t,'04:10'),amt:987,st:1,day:y}); return L.sort((a,b)=>a.t-b.t); }
function demoPays(){ const L=[], at=(d,h)=>Date.parse(d+'T'+h+':00+05:30'); Object.entries(demoBY()).forEach(([d,x])=>x.forEach(l=>{ if(l[0]==='GAS') L.push([at(d,'15:05'),l[1],'DEMO GAS']); if(l[0]==='K-P CHICKEN') L.push([at(d,'22:10'),l[1],'DEMO CHICKEN']); })); const t=bizDay(); L.push([at(t,'11:05'),5780,'DEMO GAS'],[at(t,'11:30'),1510,'DEMO CHICKEN'],[at(t,'12:10'),640,'SOMEONE NEW']);
  return L.map(([t,amt,to])=>({t,amt,to,day:istDay(t),id:Math.round(t/1000).toString(36)})); }

/* ---------- the day's money. v751 (Majid, 25 Dec: "everything shall be simple"; "are you sure it's updated"): one page.
   The count = VMENU's own till count of that night (vm_meta/days bal, typed by the cashier in VMENU), else a close saved on this page.
   Money now = last count + paid bills − spends, cash and GPay apart. Same sum as the owner page's balance sheet. ---------- */
function countOf(d){ const b=(IDX[d]||{}).bal; if(b&&b.counted!=null) return {d,cash:+b.cash||0,gpay:+b.card||0,src:'vm'};
  const h=(TILLH||{})[d]; if(h&&h.close&&!h.open&&+h.counted>0) return {d,cash:+h.cash||0,gpay:+h.card||0,src:'vm'};
  const c=CB[d]; return c&&c.cash!=null?{d,cash:+c.cash||0,gpay:+c.gpay||0,src:'page',at:+c.at||0}:null; }
/* v847 (Majid, 29 Dec: "I saved cash in hand and bank but it doesn't reflect here"): a count saved on the cashier page closes the running day too, until VMENU has one. While the boxes are being changed the day is open again */
function isDone(c,d){ return !!c&&(d!==bizDay()||c.src==='vm'||!(typeof DRAFT!=='undefined'&&DRAFT[d])); }
/* bills closed after that count: they are in the sales and not in the count */
function laterOf(c,d){ const V=d===bizDay()&&VDOC&&VDOC.day===d?VDOC:null; if(!c||c.src!=='page'||!c.at||!V) return null; const L=Object.values(V.records||{}).filter(r=>r.status==='settled'&&tIST(r.settledAt)>c.at+6e4); return L.length?{n:L.length,a:Math.round(L.reduce((n,r)=>n+(+r.total||0),0))}:null; }
/* VMENU's record of every till close. The short day index has no count for some days in November; this has them all. One read, only when past days are looked at. */
var TILLH=null, TILLT=0;
async function loadTill(){ if(TILLH||Date.now()-TILLT<6e4||DEMO||!CTX||!CTX.fs) return; TILLT=Date.now(); try{ const x=await CTX.fs.getDoc(CTX.fs.doc(CTX.db,'vm_meta','tillhist')); if(x.exists()) TILLH=x.data().d||{}; }catch(e){} if(TILLH&&!typing()) render(); }
function prevClose(d){ for(let k=1;k<=60;k++){ const c=countOf(addD(d,-k)); if(c) return c; } return null; }
/* a missing day figure has a best guess (v589): VMENU bills of that day, else the usual for that weekday. Guesses show ≈ */
let DLE={}, BY={}, PAYS=null, GSH={}, BANKBAL=null, PWAIT=false, INS=null, EXPOK=false, DAYOK=false;
/* the spend lines of one VMENU day document: saved purchases, other payments out, and lines typed but not saved yet */
function itemsOf(doc){ const out=[], P=Object.values((doc&&doc.purchases)||{}).filter(p=>p&&!p.deleted), val=i=>+i.total||((+i.q||0)*(+i.cost||0));
  P.forEach(p=>(p.items||[]).forEach(i=>{ const v=Math.round(val(i)); if(v>0) out.push([String(i.n||'').trim(),v]); }));
  Object.values((doc&&doc.payments)||{}).forEach(x=>{ if(!x||x.deleted||x.flow==='in'||x.kind==='receipt'||(x.kind==='purchase'&&P.length)) return; const v=Math.round(+x.amount||0); if(v>0) out.push([String(x.remarks||x.party||x.kind||'Other').trim(),v]); });
  Object.values((doc&&doc.drafts)||{}).forEach(p=>(p.items||[]).forEach(i=>{ const v=Math.round(val(i)); if(v>0) out.push([String(i.n||'').trim(),v,1]); }));
  return out; }
/* who a bill is for, the same reading of VMENU's note as owner.html prep() / isStaff(): "dm" = delivery, a name = staff food.
   noteTime: a note like "7.30" = an order for that time (business-day minutes), so it is not unpaid before then */
const billSum=r=>(r.items||[]).reduce((n,i)=>n+(+i.a||0),0);
function kindOf(r){ const n=String(r.remarks||'').trim(), v=billSum(r); if(r.kind!=='delivery'&&r.kind!=='dine'&&OrderKind.says(n)) return 'delivery'; if(r.kind==='delivery'&&!n) return r.kind;
  if(window.WatchNow&&WatchNow.isCust(n)) return r.kind;
  return OrderKind.staff(n,r.kind,v)?'staff':r.kind; }
function noteTime(r){ const m=/^(\d{1,2})[.:](\d{2})\s*(am|pm)?$/i.exec(String(r.remarks||'').trim()); if(!m||+m[1]>12) return null; const h=+m[1]%12+(/am/i.test(m[3]||'')?0:12); return ((h-5+24)%24)*60+ +m[2]; }
/* bills paid by GPay or card: [{a rupees, c made, t paid}] */
const tIST=x=>x?Date.parse(String(x).replace(' ','T')+'+05:30'):0;
/* v835: how a bill was paid, corrected on this page or in the owner app (bill-audit.js paid) */
const paidOf=d=>(EXP[d]||{}).paid||null, paidSig=d=>{ const F=paidOf(d); return F?Object.keys(F).map(k=>k+F[k].m).join():''; }, PF=doc=>{ if(doc&&doc.records&&typeof BillAudit!=='undefined') BillAudit.paid(doc.records,paidOf(doc.day)); if(doc&&doc.records&&typeof OrderKind!=='undefined'&&OrderKind.fix) OrderKind.fix(doc.records,(EXP[doc.day]||{}).kinds); return doc; };
function paidAgain(){ LVD={}; Object.keys(DLE).forEach(d=>{ const q=DLE[d]; if(q&&q.doc&&(q.ps||'')!==paidSig(d)){ DLE[d]=dlCalc(q.doc); } }); }
async function setPaid(d,k,m){ const fs=CTX&&CTX.fs, e=EXP[d]=Object.assign({day:d},EXP[d]); e.paid=Object.assign({},e.paid); if(m) e.paid[k]={m,at:Date.now(),by:(CTX&&(CTX.name||CTX.role))||''}; else delete e.paid[k]; paidAgain(); render(); if(DEMO||!fs) return; try{ await fs.setDoc(fs.doc(CTX.db,'cash_exp',d),{day:d,paid:{[k]:m?e.paid[k]:fs.deleteField()}},{merge:true}); }catch(x){ if(typeof toast==='function') toast('Not saved: no signal? Try again.'); } }
async function setBack(t,a,on,app){ const k=MoneyOut.backKey(t,a), fs=CTX&&CTX.fs; PALIAS=Object.assign({},PALIAS); if(on) PALIAS[k]=typeof app==='string'?app:app?'__app':'__back'; else delete PALIAS[k]; GUESS={}; render(); if(DEMO||!fs) return; try{ await fs.setDoc(fs.doc(CTX.db,'settings','vendor_alias'),{[k]:on?PALIAS[k]:fs.deleteField()},{merge:true}); }catch(x){ if(typeof toast==='function') toast('Not saved: no signal? Try again.'); } }
function gBills(doc){ PF(doc); return Object.values((doc&&doc.records)||{}).filter(r=>r.status==='settled'&&r.settledAt).map(r=>({a:Math.round(+r.card||(r.payMode==='card'&&!(+r.cash>0)?+r.total||0:0)),c:tIST(r.createdAt),t:tIST(r.settledAt),n:OrderKind.name(r),k:r.key||'k'+r.kot,h:r.how||'',kind:r.kind,due:r.dueAt})).filter(b=>b.a>0); }
function dlCalc(doc){ PF(doc); let rev=0,inC=0,inG=0,out=0;
  Object.values((doc&&doc.records)||{}).forEach(r=>{ if(r.status!=='settled') return; const v=r.total!=null?+r.total||0:(r.items||[]).reduce((n,i)=>n+(+i.a||0),0);
    let c=+r.cash||0,k=+r.card||0,cr=+r.credit||0; if(!c&&!k&&!cr){ if(r.payMode==='card') k=v; else if(r.payMode==='credit') cr=v; else c=v; } rev+=v; inC+=c; inG+=k; });
  Object.values((doc&&doc.payments)||{}).forEach(p=>{ if(p&&!p.deleted&&p.flow!=='in') out+=+p.amount||0; });
  return {rev,inCash:inC,inCard:inG,paidOut:out,items:itemsOf(doc),bills:gBills(doc),recs:recsOf(doc),lists:listsOf(doc),doc,ps:doc?paidSig(doc.day):''}; }
/* the spends lists as they were saved: one entry per save */
function listsOf(doc){ return Object.values((doc&&doc.purchases)||{}).filter(p=>p&&!p.deleted&&+p.total>0).map(p=>({at:String(p.at||''),v:Math.round(+p.total),I:(p.items||[]).map(i=>({n:String(i.n||'').trim(),a:Math.round((+i.cost||0)*(+i.q||1))}))})); }
/* every paid bill, for the list behind a number: [{n, t, cash, card}] */
function recsOf(doc){ return Object.values((doc&&doc.records)||{}).filter(r=>r.status==='settled').map(r=>{ const v=r.total!=null?+r.total||0:billSum(r), h=r.how&&r.how1; /* the lists behind the sheet show VMENU's own way of paying */ let c=+(h?h[0]:r.cash)||0,k=+(h?h[1]:r.card)||0; const pm=h?h[2]:r.payMode; if(!c&&!k&&!(+r.credit||0)){ if(pm==='card') k=v; else if(pm!=='credit') c=v; } return {n:OrderKind.name(r),k:r.key||'k'+r.kot,t:tIST(r.settledAt||r.createdAt),cash:Math.round(c),card:Math.round(k)}; }); }
function loadDL(days){ const need=days.filter(d=>DLE[d]===undefined).slice(0,12); if(!need.length||!CTX) return; need.forEach(d=>DLE[d]=null);
  Promise.all(need.map(d=>CTX.fs.getDoc(CTX.fs.doc(CTX.db,'vm_daylog',d)).then(x=>{ DLE[d]=x.exists()?dlCalc(x.data()):0; },()=>{ DLE[d]=0; }))).then(()=>{ if(!typing()) render(); }); }
function usualOf(d,k){ const L=[]; for(let w=1;w<=8&&L.length<4;w++){ const v=(IDX[addD(d,-7*w)]||{})[k]; if(v!=null) L.push(+v||0); }
  if(!L.length) for(let i=1;i<=14;i++){ const v=(IDX[addD(d,-i)]||{})[k]; if(v!=null) L.push(+v||0); }
  return L.length?SpendNext.med(L):0; }
let VLD=null;
/* today: VMENU's live day itself, not the short index, which is a little behind (the owner app does the same) */
let LVD={}; function dayVal(d,k){ if(d===bizDay()&&typeof VDOC!=='undefined'&&VDOC&&VDOC.day===d&&VDOC.records){ if(LVD.o!==VDOC||LVD.p!==paidSig(d)) LVD={o:VDOC,p:paidSig(d),v:dlCalc(VDOC)}; if(LVD.v[k]!=null&&k!=='paidOut') return {v:+LVD.v[k]||0}; } const v=(IDX[d]||{})[k]; if((k==='inCash'||k==='inCard')&&paidSig(d)){ if(DLE[d]) return {v:+DLE[d][k]||0}; if(DLE[d]===undefined) setTimeout(()=>loadDL([d]),0); } if(v!=null) return {v:+v||0};
  const b=DLE[d]; if(b) return {v:+b[k]||0}; if(d>=bizDay()) return {v:0};
  if(k==='inCash'||k==='inCard'){ const r=(IDX[d]||{}).rev!=null?+IDX[d].rev:usualOf(d,'rev'), c=usualOf(d,'inCash'), g=usualOf(d,'inCard'), sh=c+g>0?(k==='inCash'?c:g)/(c+g):.5; return {v:Math.round(r*sh),est:1}; }
  return {v:Math.round(usualOf(d,k)),est:1}; }
function gapDays(from,to){ const L=[]; if(!from) return L; for(let x=addD(from,1);x<to;x=addD(x,1)){ L.push(x); if(L.length>60) break; } return L; }
const NK=n=>SpendNext.key(n);
/* the day's spends in ONE list: VMENU's lines + lines added here + GPay payments seen by the bank, each payment once.
   gpay payment = a bank message of the same rupees. pend = paid by GPay, written nowhere yet. */
function vmLines(d){ if(d===bizDay()&&VLD&&VLD.day===d) return VLD.items||[]; return BY[d]||(DLE[d]&&DLE[d].items)||[]; }
function vmTotal(d){ if(d===bizDay()&&VLD&&VLD.day===d) return (+VLD.paidOut||0)+(+VLD.draftTotal||0); const v=(IDX[d]||{}).paidOut; return v==null?null:+v||0; }
/* v827 (Majid, 27 Dec: "ensure both cashier app and owner app has same code, function, algorithm"): which payment belongs to which spend is said by MoneyOut.day, the function behind the owner's Spends list.
   Here only its answer is put on the lines of this page. */
const BKC={}; function book(d){ const E=(EXP[d]||{}).lines||{}, vl=vmLines(d), vt=vmTotal(d), gone=(EXP[d]||{}).removed||{}, closed=(countOf(d)||{}).src==='vm', HP=HID.map(p=>({id:Math.round(p.t/1000).toString(36),t:p.t,amt:p.amt,to:p.s?'\u0001s':'\u0001h',via:'',day:istDay(p.t),hid:1})).filter(p=>p.day===d) /* payments without a name on this page count the same as in the owner app: one to staff is inside the salary line */, PD=(PAYS||[]).filter(p=>!(p.day===d&&gone['b'+p.id])).concat(HP);
  const key=JSON.stringify([vl,E,vt,Object.keys(gone),closed,PD.length,PD.length?PD[PD.length-1].id:'',Object.keys(BY).length,Object.keys(PALIAS||{}).length,Object.keys(PALIAS||{}).filter(k=>k[0]==='#').join()]); if(BKC[d]&&BKC[d].k===key) return BKC[d].r;
  const L=SpendNext.join(vl,Object.entries(E).map(([id,l])=>({id,l}))), s=vl.reduce((n,x)=>n+x[1],0); if(vt!=null&&vt-s>1) L.push({n:vl.length?'Other in VMENU':'Spends in VMENU',a:Math.round(vt-s),vm:1,mode:''});
  const X=MoneyOut.day({day:d,all:d<bizDay(),closed,pays:PD,by:BY,alias:PALIAS||{},usual:[],tag:to=>to==='\u0001s'?'staff':to==='\u0001h'?'family':'',vm:L.map(x=>({n:x.n,a:x.a,typed:x.typed,page:!x.vm,mode:x.mode,bk:x.l&&x.l.bk,gp:x.l&&x.l.mode==='split'?+x.l.gpay||0:null}))}), P=id=>PD.find(p=>p.id===id);
  L.forEach((y,i)=>{ if(closed&&!y.vm){ y.out=1; return; } const w=X.lines[i]; if(!w) return; y.bank=P(w.id); y.mode=y.mode==='split'?'split':'gpay'; if(y.mode!=='split'&&(w.parts>1||y.a-w.gp>1)){ y.gp=w.gp; y.parts=w.parts; } });
  [X.rows,X.own,X.back].forEach(Q=>(Q||[]).forEach(r=>{ if(/^\u0001/.test(r.to||'')){ r.hid=1; r.to=''; r.n=r.vm?'Salary':''; } })); const pend=X.rows.filter(r=>!r.hid&&(r.st==='bank'||r.st==='own')).map(r=>P(r.id)); X.rows.forEach(r=>{ if(r.vm&&r.vm.more>0&&!r.hid) pend.push(Object.assign({},P(r.id),{amt:Math.round(r.vm.more),part:r.vm.sp,line:r.vm.a})); });
  const cash=X.hand, gpay=X.vmT-X.hand, pt=Math.max(0,X.total-X.vmT)+X.own.reduce((n,q)=>n+q.a,0), r={L,pend,cash,gpay,pt,tot:cash+gpay,closed,X}; BKC[d]={k:key,r}; return r; }
/* card-machine money. A swipe gives no bank message; BharatPe pays the day's swipes in one lump next morning, less a small fee.
   comeOf(d) = money of day d still on its way at closing: what really landed next morning, else (not morning yet) the bills with no
   bank message. null = this phone has no bank messages. */
const CARDNET=1,   /* v833: card bills at face value, so the day is right to the rupee; BharatPe's fee shows the next morning */
   mornOf=d=>Date.parse(addD(d,1)+'T00:00:00+05:30');
function landedOf(d){ const m=mornOf(d), L=(INS||[]).filter(x=>x.st&&x.t>=m&&x.t<m+12*3600e3); return L.length?{v:L.reduce((n,x)=>n+x.amt,0),t:L[L.length-1].t}:null; }
/* v848: GPay that staff sent for cash out of the drawer; marked on the day close, kept with the payments put back in cash */
const isSwap=x=>typeof MoneyOut!=='undefined'&&MoneyOut.isBack(PALIAS,x.t,x.amt), isAppS=x=>typeof MoneyOut!=='undefined'&&MoneyOut.isApp(PALIAS,x.t,x.amt), swSig=()=>Object.keys(PALIAS||{}).filter(k=>k[0]==='#').map(k=>k+PALIAS[k]).join();
/* v849: what moved between the drawer and the bank on day d: GPay that came for cash, GPay of ours whose cash was put back, and what was typed */
function mvOf(d,X){ const M=Object.values((EXP[d]||{}).moves||{}).filter(Boolean), s=(L,f)=>L.reduce((n,x)=>n+f(x),0); const lk=MoneyOut.linkMv(PALIAS,d,paidOf(d)); return {old:lk.old,owe:lk.owe,app:s((INS||[]).filter(x=>!x.st&&!x.cdm&&x.day===d&&isAppS(x)),x=>x.amt), in:lk.in+s((INS||[]).filter(x=>!x.st&&!x.cdm&&x.day===d&&isSwap(x)),x=>x.amt)+s(M.filter(m=>m.dir==='in'),m=>+m.a||0), out:s((X&&X.back)||[],r=>r.a)+s(M.filter(m=>m.dir==='out'),m=>+m.a||0)}; }
async function setMove(d,id,m){ const fs=CTX&&CTX.fs, e=EXP[d]=Object.assign({day:d},EXP[d]); e.moves=Object.assign({},e.moves); if(m) e.moves[id]=Object.assign({at:Date.now(),by:(CTX&&(CTX.name||CTX.role))||''},m); else delete e.moves[id]; render(); if(DEMO||!fs) return; try{ await fs.setDoc(fs.doc(CTX.db,'cash_exp',d),{day:d,moves:{[id]:m?e.moves[id]:fs.deleteField()}},{merge:true}); }catch(x){ if(typeof toast==='function') toast('Not saved: no signal? Try again.'); } }
/* a payment for pay-match.js; one linked by hand to its bill (v880) goes nowhere else */
const crOf=d=>x=>Object.assign({t:x.t,a:x.amt,lo:x.lo},MoneyOut.linkCredit(PALIAS,x.t,x.amt,d));
function swipesOf(d){ const b=d===bizDay()?gBills(VDOC&&VDOC.day===d?VDOC:null):DLE[d]&&DLE[d].bills; if(!b) return []; const I=(INS||[]).filter(x=>!x.st&&!x.cdm&&x.day===d&&!isSwap(x)&&!isAppS(x)), sure=b.filter(x=>x.h==='card'), bb=b.filter(x=>x.h!=='card');   /* the one rule for "which GPay paid which bill": pay-match.js, the same as the owner app */
  return PayMatch.match(I.map(crOf(d)),bb.map(x=>({k:x.k,a:x.a,made:x.c,closed:x.t}))).b.map(i=>bb[i]).concat(sure).filter(x=>x.a>=100); }
/* GPay that came in with no bill yet */
function freeOf(d){ const b=d===bizDay()?gBills(VDOC&&VDOC.day===d?VDOC:null):DLE[d]&&DLE[d].bills; if(!b) return []; const I=(INS||[]).filter(x=>!x.st&&!x.cdm&&x.day===d&&!isSwap(x)&&!isAppS(x)); return PayMatch.match(I.map(crOf(d)),b.map(x=>({k:x.k,a:x.a,made:x.c,closed:x.t}))).c.map(i=>I[i]); }
function comeOf(d){ if(!INS||!INS.length||d<INS[0].day) return null; const L=landedOf(d); if(L) return {v:Math.round(L.v),t:L.t,ok:1,S:[]}; if(Date.now()>mornOf(d)+12*3600e3) return {v:0,late:1,S:swipesOf(d)}; const Z=swipesOf(d), sn=d===bizDay()&&typeof MoneyPots!=='undefined'?seenT():0, S=Z.filter(b=>!sn||!MoneyPots.isLate(b,sn)), lt=Z.reduce((n,x)=>n+x.a,0)-S.reduce((n,x)=>n+x.a,0); return {v:Math.round(S.reduce((n,x)=>n+x.a,0)*CARDNET),S,lt}; }
const depOf=d=>(INS||[]).filter(x=>x.cdm&&x.day===d).reduce((n,x)=>n+x.amt,0);
/* what should be with us at the end of day d (or right now) */
function money(d,f){ f=f||{}; const pc=prevClose(d); if(!pc) return null; const G=gapDays(pc.d,d), B=book(d); let est=0, c=pc.cash, g=pc.gpay, sales=0, out=0, sC=0, sG=0, oC=0, oG=0, oU=0;
  G.concat([d]).forEach(x=>{ const a=dayVal(x,'inCash'), b=dayVal(x,'inCard'), r=(IDX[x]||{}).rev; if(a.est||b.est||x!==d) est=1; let ci=a.v, gi=b.v; if(r!=null&&x!==bizDay()&&Math.abs(+r-ci-gi)>1&&a.est) gi=+r-ci; c+=ci; g+=gi; sales+=ci+gi; sC+=ci; sG+=gi;
    const S=x===d?B:book(x); c-=S.cash; g-=S.gpay; out+=S.tot; oC+=S.cash; oG+=S.gpay; oU+=S.pt; });
  const bk=Math.max(num(f.banked)||0,G.concat([d]).reduce((n,x)=>n+depOf(x),0)), cd=0; c-=bk; g+=bk; const mv={in:0,out:0,app:0,old:0,owe:0}; G.concat([d]).forEach(x=>{ const m=mvOf(x,(x===d?B:book(x)).X); mv.in+=m.in; mv.out+=m.out; mv.app+=m.app; mv.old+=m.old; mv.owe+=m.owe; }); c-=mv.in-mv.out+mv.owe; g+=mv.in-mv.out+mv.app+mv.old; const cA=comeOf(pc.d), cB=comeOf(d); g+=(cA?cA.v:0)-(cB?cB.v:0);
  return {mv,d,pc,cA,cB,gap:G,est,cash:Math.round(c),gpay:Math.round(g),sales:Math.round(sales),out:Math.round(out),B,bk,cd,sC,sG,oC,oG,oU}; }
/* every counted night of the last weeks in cash and bank: NightCheck.book, the function behind the owner app's balance sheet. The bank messages and closing times come in the same shape. */
let HID=[]; /* payments to names on the owner's private list: amount and time only, no name */
let NB={k:'',r:{}}; const LISTS={}; function keepLists(){ try{ const c=JSON.parse(localStorage.getItem('hayat-spby')||'null'); if(c){ c.ls=LISTS; localStorage.setItem('hayat-spby',JSON.stringify(c)); } }catch(e){} }
function nightBook(){ if(typeof NightCheck==='undefined'||!INS||!INS.length||!PAYS||!TILLH) return {}; const key=[INS.length,INS[INS.length-1].t,PAYS.length,Object.keys(BY).length,Object.values(LISTS).reduce((n,L)=>n+L.reduce((m,l)=>m+l.v,1),0),Object.keys(TILLH).length,Object.values(DLE).filter(Boolean).length,HID.length,swSig(),JSON.stringify(IDX[addD(bizDay(),-1)]||0).length].join(); if(NB.k===key) return NB.r;
  const y=addD(bizDay(),-1), N=[], need=[], half=new Set(); for(let d=addD(INS[0].day,1);d<=y;d=addD(d,1)){ const c=countOf(d), i=IDX[d]||{}, a=comeIn(d), b=comeIn(addD(d,1)), s=i.rev!=null?+i.rev:null, ap=MoneyOut.appSales(PALIAS,d).a, po=Math.round(+i.paidOut||0); let L=(LISTS[d]||[]).map(x=>({at:x.at,v:x.v,I:x.I})); const have=L.reduce((n,x)=>n+x.v,0);
      if(Math.abs(have-po)>1){ const q=DLE[d]; if(q&&q.lists){ LISTS[d]=L=q.lists; half.add('keep'); } else { if(q===undefined) need.push(d); half.add(d); L=po>0?[{at:'',v:po,I:[]}]:[]; } }
      N.push({d,total:c?c.cash+c.gpay:null,bank:c?c.gpay:null,cash:c?c.cash:null,sales:s==null?null:s+a-b+ap,s0:s,app:ap,bp:{in:a,out:b},open:!c,lists:L,book:null}); }
  if(half.delete('keep')) keepLists(); if(need.length) setTimeout(()=>loadDL(need),0);   /* the month's summary has no lines for a few days: that day itself is read once and kept on this phone */
  const R=NightCheck.run(N,null), by={}; N.forEach((n,i)=>{ by[n.d]={n,p:N[i-1],r:R[i]}; }); const rows=INS.map(x=>({dir:'in',amt:x.amt,at:x.t,bt:x.t,via:x.cdm?'CDM':x.st?'NEFT':'UPI',to:''})).concat(PAYS.map(p=>({dir:'out',amt:p.amt,at:p.t,bt:p.t,via:'UPI',to:p.to,back:MoneyOut.isBack(PALIAS,p.t,p.amt)?1:0})),HID.map(p=>({dir:'out',amt:p.amt,at:p.t,bt:p.t,via:'UPI',to:p.s?'\u0001s':'\u0001h'}))).sort((a,b)=>a.at-b.at);
  const Z=NightCheck.book(R.slice(1),by,rows,{day:istDay,close:d=>tIST(((TILLH||{})[d]||{}).close),rel:to=>to==='\u0001s'?'staff':to==='\u0001h'?'family':'',calc:MoneyPots.calc,part:HID.length?0:1}); NB={k:key,r:{}}; Object.entries(Z.C).forEach(([d,k])=>{ if(k&&k.pots&&!half.has(d)) NB.r[d]=k.pots; }); return NB.r; }
/* what BharatPe paid on calendar day x */
const istCal=t=>new Date(t+5.5*36e5).toISOString().slice(0,10), comeIn=x=>Math.round((INS||[]).filter(r=>r.st&&istCal(r.t)===x).reduce((n,r)=>n+r.amt,0));
/* a counted night; null = a bank message, the closing time or the spends list is not here */
/* a counted day: VMENU's figures with the count against them, on every day the same sheet (v836: after BharatPe's morning the page went over to the night book, which had no answer yet, and an old table came back) */
/* money that moved between the closing of the till and 5 in the morning: it is in no count of that night */
function afterOf(d){ if(!TILLH) setTimeout(loadTill,0); const z=(TILLH||{})[d], c=z&&z.close?tIST(z.close):(CB[d]&&CB[d].src==='cashier'&&(countOf(d)||{}).src==='page'?+CB[d].at||0:0), e=Date.parse(addD(d,1)+'T05:00:00+05:30'); if(!c||c>e) return []; return (INS||[]).filter(x=>!x.st&&x.t>c+3e4&&x.t<e).map(x=>({t:x.t,a:x.amt,who:x.who})).concat((PAYS||[]).filter(p=>p.t>c+3e4&&p.t<e).map(p=>({t:p.t,a:-p.amt,who:p.to}))); }
function countedOf(M,c,d){ const C=M.cB, k=MoneyPots.closed(liveOf(M,c.gpay),c,C&&(C.ok||C.late)); return k&&c.src==='page'?Object.assign(k,{page:c.at||1,later:laterOf(c,d)}):k; }
/* what was saved as card on the days L and did not come the next morning */
function cardDays(L){ return L.map(d=>{ const C=comeOf(d), b=d===bizDay()?VDOC&&VDOC.day===d:DLE[d]; if(!b){ if(d!==bizDay()&&DLE[d]===undefined) loadDL([d]); return null; } if(!C) return null; return {d,no:(A=>A?Math.round(A.rows.filter(b=>b.st==='none'&&b.gp>=100).reduce((n,b)=>n+b.gp,0)):0)(C.ok||C.late?audOf(d):null)}; }); }
function potsOf(M,c){ if(!TILLH) setTimeout(loadTill,0); return nightBook()[c.d]||null; }
/* the running day in the same two places: the same function the owner app calls */
function seenT(){ return Math.max(0,...(INS||[]).slice(-30).map(x=>x.t),...(PAYS||[]).slice(-30).map(x=>x.t),BANKBAL?+BANKBAL.t||0:0); }
function liveOf(M,bank){ if(typeof MoneyPots==='undefined') return null; const o=M.d===bizDay()?VDOC&&VDOC.day===M.d?VDOC:null:DLE[M.d]&&DLE[M.d].doc; return Object.assign(MoneyPots.live({seen:seenT(),late:M.cB&&M.cB.lt||0,mv:M.mv,p:{cash:M.pc.cash,bank:M.pc.gpay,card:M.cA?M.cA.v:0},inCash:M.sC,inCard:M.sG,card:M.cB?M.cB.v:0,spCash:M.oC,spBank:M.oG,un:M.oU,dep:M.bk,bank}),{fx:MoneyPots.fixes(o&&o.records)}); }
/* bills of day d saved as GPay or card whose money never came: no GPay, and BharatPe paid nothing the next morning */
function missOf(d){ if(!TILLH) setTimeout(loadTill,0); if(Date.now()<mornOf(d)+12*36e5||!INS||!INS.length||d<INS[0].day||comeIn(addD(d,1))) return null; if(!DLE[d]){ loadDL([d]); return null; } const L=swipesOf(d); return L.length?{d,L,n:L.length,a:L.reduce((n,b)=>n+b.a,0),off:(nightBook()[d]||{off:{cash:null}}).off.cash}:null; }
/* a tap on a number of the table: what is behind it */
function potOpen(key,d){ const td=bizDay(), y=addD(d,-1); if(d!==td&&!DLE[d]||!DLE[y]){ const need=[d,y].filter(x=>x!==td&&!DLE[x]); need.forEach(x=>{ if(DLE[x]===0) delete DLE[x]; }); loadDL(need); if(d!==td&&!DLE[d]){ let n=0; const w=setInterval(()=>{ if(DLE[d]||++n>40){ clearInterval(w); if(DLE[d]) potOpen(key,d); } },150); return; } }
  const M=money(d,{}), c=countOf(d), done=isDone(c,d), k=M&&(done?countedOf(M,c,d):liveOf(M,d===td&&BANKBAL?Math.round(BANKBAL.v):null)); if(!k) return; const st=x=>(INS||[]).filter(r=>r.st&&istCal(r.t)===x).map(r=>({a:r.amt,t:r.t}));
  MoneyPots.open(key,{k,d,today:td,recs:d===td?recsOf(VDOC):(DLE[d]||{}).recs,swipes:swipesOf(d),before:swipesOf(y),got:st(d),paid:st(addD(d,1)),free:freeOf(d).map(x=>({a:x.amt,t:x.t})),miss:missOf(d),X:M.B.X,pay:r=>MoneyOut.detail(r,M.B.X,{}),bill:k=>{ audOf(d); BillAudit.bill(d,k); },gpay:g=>{ const A=audOf(d), i=A?A.ins.findIndex(z=>z.t===g.t&&z.a===g.a):-1; if(i>=0) BillAudit.pay(d,i); }}); }
/* every bill of day d and its money (bill-audit.js, the same list as in the owner app) */
const AUDC={}; function audOf(d){ const td=bizDay(), doc=d===td?(VDOC&&VDOC.day===d?VDOC:null):DLE[d]&&DLE[d].doc; if(!doc){ if(d!==td&&DLE[d]===undefined) loadDL([d]); return null; } PF(doc); const key=[doc.updatedAt,swSig(),paidSig(d),(INS||[]).length,INS&&INS.length?INS[INS.length-1].t:0].join(); if(AUDC[d]&&AUDC[d].k===key){ BillAudit.V.cur[d]=AUDC[d].A; return AUDC[d].A; }
  const nx=addD(d,1), N=(INS||[]).filter(r=>r.st&&istCal(r.t)===nx).map(r=>({t:r.t,a:r.amt})), A=BillAudit.day({d,today:td,late:MoneyOut.linkLate(PALIAS,d),recs:Object.values(doc.records||{}),ins:(INS||[]).filter(x=>!x.st&&!x.cdm&&x.day===d).map(x=>({t:x.t,a:x.amt,who:x.who,ph:x.ph,lo:x.lo,sw:isSwap(x)?1:0,app:isAppS(x)?1:0,lk:MoneyOut.linkOf(PALIAS,x.t,x.amt)})),next:N.length?N:Date.now()<mornOf(d)+12*36e5?null:[]}); AUDC[d]={k:key,A}; BillAudit.V.cur[d]=A; return A; }
document.addEventListener('click',e=>{ const b=e.target.closest&&e.target.closest('[data-mp]'); if(!b||typeof potOpen!=='function') return; const [k,d]=b.dataset.mp.split('|'); potOpen(k,d); });
/* VMENU's cash / card split starts 20 Dec: read the day itself where the index has none */
function needDays(d){ const pc=prevClose(d), N=(pc?gapDays(pc.d,d):[]).concat([d]).filter(x=>x<bizDay()&&(IDX[x]||{}).inCash==null); if(d===bizDay()&&INS&&!landedOf(addD(d,-1))) N.push(addD(d,-1)); if(d<bizDay()&&INS&&!landedOf(d)) N.push(d); if(N.length) loadDL([...new Set(N)]); }
function audit(d,f){ const M=money(d,f), cash=num((f||{}).cash), gpay=num((f||{}).gpay), real=cash!=null&&gpay!=null?cash+gpay:null, exp=M?M.cash+M.gpay:null;
  return {M,sales:M?M.sales:null,spend:M?M.out:null,exp,real,diff:exp!=null&&real!=null?real-exp:null,dc:M&&cash!=null?cash-M.cash:null,dg:M&&gpay!=null?gpay-M.gpay:null}; }
/* the balance list needs totals only: counted total against the count before + sales − spends */
/* a day with sales and no spends written: its spends were entered on another day, so it is counted together with the next day */
const noSp=d=>+(IDX[d]||{}).rev>0&&!(+(IDX[d]||{}).paidOut>0);
function offFrom(d){ let pc=prevClose(d), n=0; while(pc&&noSp(pc.d)&&n++<7) pc=prevClose(pc.d); return pc; }
function offOf(d){ const k=nightBook()[d]; if(k) return k.off.cash+k.off.bank; const c=countOf(d), pc=offFrom(d); if(!c||!pc) return null; let s=0; for(const x of gapDays(pc.d,d).concat([d])){ const i=IDX[x]||{}; if(i.rev==null) return null; s+=(+i.rev||0)-(+i.paidOut||0)+MoneyOut.appSales(PALIAS,x).a; } const a=comeOf(pc.d), b=comeOf(d);
  return Math.round(c.cash+c.gpay+(b?b.v:0)-(pc.cash+pc.gpay+(a?a.v:0)+s)); }
const offTxt=v=>v==null?'':Math.abs(v)<=100?'<span class="up">✓ matches</span>':`<span class="${v<0?'dn':'up'}">${v<0?'short':'extra'} ${rs(Math.abs(v))}</span>`;

/* ---------- past spends (what is usual) and GPay payments ---------- */
const UNITS=['kg','L','nos','bag','box','can','tray'];
const vcat=SpendNext.cat;   /* the same groups on every page */
const icon=n=>{ const c=vcat(NK(n)), x=CATS.find(y=>y[1]===c); return x?x[0]:'📦'; };
const nm=n=>{ const s=String(n||'').trim(); return s===s.toUpperCase()?s.toLowerCase().replace(/(^|[\s\-(&])([a-z])/g,(m,a,b)=>a+b.toUpperCase()).replace(/\bBsr\b/,'BSR'):s; };
const unitFor=n=>{ const k=NK(n), c=vcat(k); return /MILK|OIL|PETROL|DIESEL/.test(k)?'L':/KUBOOS|GAS\b|WATER CAN|SOFTDRINK/.test(k)?'nos':/EGG/.test(k)?'tray':/CHARCO|RICE|PACK|SAUCE/.test(k)?'bag':/Chicken|Fish|Meat|Vegetables/.test(c)?'kg':'nos'; };
/* 70 days of [item, amount] kept on this phone: month summaries once, then one new day a day */
/* which lines were saved together: a list saved twice, or under the next day, is put right by night-check.js */
function listsIn(d,L){ const g={}; L.filter(l=>l.a>0).forEach(l=>{ const k=l.at; (g[k]=g[k]||{at:k,v:0,I:[]}).v+=l.a; g[k].I.push({n:l.n||'spend',a:l.a}); }); if(Object.keys(g).length) LISTS[d]=Object.values(g); }
async function loadBY(){ let c=null; try{ c=JSON.parse(localStorage.getItem('hayat-spby')||'null'); }catch(e){} BY=(c&&c.by)||{}; if(c&&!c.ls) c=null; Object.assign(LISTS,(c&&c.ls)||{}); const t=bizDay(), y=addD(t,-1), lo=addD(t,-70); relearn();
  if(c&&c.day===t&&(BY[y]||[]).length) return; const fs=CTX.fs; if(DEMO){ BY=demoBY(); relearn(); render(); autoMark(); return; }
  if(Object.keys(BY).filter(d=>d>=lo).length<25||Object.keys(LISTS).length<20){ for(const m of [...new Set([lo,addD(lo,30),t].map(d=>d.slice(0,7)))]) try{ const x=await fs.getDoc(fs.doc(CTX.db,'vm_months',m)), D=(x.exists()&&x.data().spend&&x.data().spend.byDay)||{}; Object.entries(D).forEach(([d,L])=>{ if(d>=lo&&d<t) BY[d]=(L||[]).map(l=>[String(l.n||'').trim(),Math.round(+l.v||0)]).filter(l=>l[1]>0); listsIn(d,(L||[]).map(l=>({n:String(l.n||'').trim(),a:Math.round(+l.v||0),at:String(l.at||'')}))); }); }catch(e){} }
  for(let k=1;k<=6;k++){ const d=addD(t,-k); if((BY[d]||[]).length&&k>1) continue; try{ const x=await fs.getDoc(fs.doc(CTX.db,'vm_daylog',d)); if(x.exists()){ const L=itemsOf(x.data()).filter(i=>!i[2]); if(L.length) BY[d]=L; LISTS[d]=listsOf(x.data()); } }catch(e){} }
  Object.keys(BY).forEach(d=>{ if(d<lo) delete BY[d]; }); try{ ['hayat-vbook','hayat-vbook2'].forEach(k=>localStorage.removeItem(k)); Object.keys(LISTS).forEach(d=>{ if(d<lo) delete LISTS[d]; }); localStorage.setItem('hayat-spby',JSON.stringify({day:t,by:BY,ls:LISTS})); }catch(e){} relearn(); if(!typing()) render(); autoMark(); }
/* GPay payments going out, from the shop bank's own messages. They are NOT in the open database: they come from the private
   server, only to the owner's browser or to a cashier page the owner allowed. Family / staff payees are left out here. */
let TAGGED=[];   /* payments to the names on the owner's list: Hayat Today shows them to the owner; the cashier page never does */
const PAPI='https://hayat-phones.majidkhn.workers.dev', istDay=ms=>new Date(ms+.5*3600e3).toISOString().slice(0,10);
const isSettle=r=>{ const h=new Date((r.bt||r.at)+5.5*3600e3).getUTCHours(); return h<12&&(r.via==='NEFT'||/bharat ?pe|resilient/i.test(r.from||'')); };
async function loadPays(){ if(DEMO){ PAYS=demoPays(); INS=demoIns(); BANKBAL=null; relearn(); autoMark(); return; } let R=null, bal=null, I=null; const own=localStorage.getItem('hayat-phones-own');
  try{ if(own){ const h={headers:{authorization:'Bearer '+own}}, [a,b]=await Promise.all([fetch(PAPI+'/owner/bank?from='+(Date.now()-45*864e5),h).then(r=>r.json()),fetch(PAPI+'/owner/tags',h).then(r=>r.json())]);
      if(a&&a.rows){ SpendNext.bankYear(a.rows); a.rows=PayMatch.fill(a.rows); } if(a&&a.rows&&b&&b.tags){ const T=Object.keys(b.tags).filter(k=>/staff|family|owner/.test(b.tags[k].rel)); const tagOf=to=>T.find(k=>{ const p=NK(to); return p&&(p===NK(k)||(p.length>=8&&NK(k).startsWith(p))||(k.length>=8&&p.startsWith(NK(k)))); }), all=a.rows.filter(r=>r.dir==='out').map(r=>({t:r.bt||r.at,amt:+r.amt,to:r.to||'',via:r.via||''})); R=all.filter(r=>!tagOf(r.to)); TAGGED=all.filter(r=>tagOf(r.to)).map(r=>({t:r.t,amt:Math.round(r.amt),to:r.to,day:istDay(r.t),rel:b.tags[tagOf(r.to)].rel})); /* v847: they count here exactly as on a page without the owner's sign-in, amount and time only (h, s = inside the Salary line). They were left out, and cash and bank stood 1,000 apart from the owner app */ R=R.concat(TAGGED.map(p=>({t:p.t,amt:p.amt,to:'',h:1,s:p.rel==='staff'?1:0}))); const z=a.rows[a.rows.length-1]; if(z&&z.after!=null) bal={v:+z.after,t:z.bt||z.at}; I=a.rows.filter(r=>r.dir==='in').map(r=>({t:r.bt||r.at,amt:+r.amt,st:!r.no&&isSettle(r)?1:0,cdm:r.via==='CDM'?1:0,no:r.no,lo:r.lo})); } }
    if(!R&&CTX&&CTX.role){ let k=localStorage.getItem('hayat-cash-key'); if(!k){ k='c_'+[...crypto.getRandomValues(new Uint8Array(20))].map(x=>x.toString(16).padStart(2,'0')).join(''); localStorage.setItem('hayat-cash-key',k); }
      const j=await fetch(PAPI+'/cash/pays',{method:'POST',headers:{authorization:'Bearer '+k,'content-type':'application/json'},body:JSON.stringify({name:CTX.name||CTX.role,uid:(CTX.user||{}).uid||''})}).then(r=>r.json()); PWAIT=!!j.wait; if(j.rows){ R=SpendNext.bankYear(j.rows); bal=j.bal?SpendNext.bankYear([j.bal])[0]:null; I=j.ins?SpendNext.bankYear(j.ins):null; } } }catch(e){}
  if(R){ HID=R.filter(r=>r.h).map(r=>({t:r.t,amt:Math.round(r.amt),s:r.s?1:0})); R=R.filter(r=>!r.h); PAYS=R.map(r=>({t:r.t,amt:Math.round(r.amt),to:r.to,via:r.via||'',day:istDay(r.t),id:Math.round(r.t/1000).toString(36)})); BANKBAL=bal; if(I) INS=I.map(x=>({t:x.t,who:x.no?PayMatch.NOSMS:x.who||'',ph:x.ph||'',amt:x.amt,no:x.no,lo:x.lo,st:x.st||(!x.cdm&&!x.no&&PayMatch.card(x.amt)?1:0),cdm:x.cdm,day:istDay(x.t)})).sort((a,b)=>a.t-b.t); relearn(); if(!typing()) render(); autoMark(); } }
/* v753 (Majid, 25 Dec: "when we detect the GPay payment we should mark it down too"): a payment to a payee matched with VMENU spends at least
   twice is written as a spend by itself. Same id on every phone, read again just before writing, never twice, never after someone removed it. */
let AUTOB=false;
async function autoMark(){ if(AUTOB||!PAYS||!EXPOK||Object.keys(BY).length<10||!Object.keys(IDX).length||!DAYOK) return; AUTOB=true; const fs=CTX.fs;
  try{ for(const d of [bizDay(),addD(bizDay(),-1)]){ if(countOf(d)&&countOf(d).src==='vm') continue; const K=book(d).pend.filter(p=>{ const g=guess(p); return !p.part&&!g.own&&g.lv===3; }); if(!K.length) continue;
      const x=await fs.getDoc(fs.doc(CTX.db,'cash_exp',d)), cur=x.exists()?x.data():{}, add={}; K.forEach(p=>{ const id='b'+p.id, n=guess(p).n; if((cur.lines||{})[id]||(cur.removed||{})[id]||Object.values(cur.lines||{}).some(l=>l.bk===p.id)) return; add[id]={cat:vcat(n),vendor:n,vm:n,vmId:null,n:'',amt:p.amt,mode:'gpay',cash:null,gpay:null,q:null,unit:null,by:'bank message',at:p.t,bk:p.id,auto:1}; });
      if(cur.lines||cur.removed) EXP[d]=Object.assign({},EXP[d],cur); if(!Object.keys(add).length) continue; await Promise.race([fs.setDoc(fs.doc(CTX.db,'cash_exp',d),{day:d,lines:add},{merge:true}),new Promise(z=>setTimeout(z,6000))]);
      EXP[d]=Object.assign({day:d},EXP[d],{lines:Object.assign({},(EXP[d]||{}).lines,add)}); if(!typing()) render(); } }catch(e){} AUTOB=false; }
/* ONE engine for the name of a payment (Majid, 26 Dec: "ensure there is single engine for all those apps"): MoneyOut, the one of the owner app's Spends and of
   Hayat Today, with what the owner said about a payee (settings/vendor_alias). lv 3 = always this, 2 = most likely, 1 = maybe, 0 = not known.
   sure = one tap adds it; own = not a shop spend or a staff payment: counted as money out, never asked about here. */
let LRN={}, GUESS={}, PALIAS={};
function guess(p){ if(GUESS[p.id]) return GUESS[p.id]; const L=LRN[p.day]=LRN[p.day]||MoneyOut.learn(PAYS||[],BY,p.day), x=MoneyOut.name(p,L,PALIAS); return GUESS[p.id]={n:NK(x.n),lv:x.sure,sure:x.sure>=2,w:x.sure===3?2:1,own:!!x.own||(x.how==='told'&&x.n==='Staff')}; }
/* who each payee is and which items go by GPay */
function relearn(){ if(!PAYS) return; LRN={}; GUESS={}; const n={}, g={}, first=PAYS.length?PAYS.reduce((a,p)=>p.day<a?p.day:a,'9'):'9';
  Object.keys(BY).filter(d=>d>=first&&d>=addD(bizDay(),-30)).forEach(d=>BY[d].forEach(l=>{ const k=NK(l[0]); n[k]=(n[k]||0)+1; if(PAYS.some(p=>p.day===d&&Math.abs(p.amt-l[1])<=1)) g[k]=(g[k]||0)+1; })); GSH={}; Object.keys(n).forEach(k=>GSH[k]=(g[k]||0)/n[k]); }
const modeOf=n=>{ const k=NK(n); return GSH[k]!=null?(GSH[k]>=.5?'gpay':'cash'):/Chicken|Fish|Meat|Dairy|Drinks|packing/.test(vcat(k))||/GAS\b|CHARCO|OIL|TRADERS|STORE/.test(k)?'gpay':'cash'; };

/* start reading: call once after sign-in */
function startMoney(){ const fs=CTX.fs, db=CTX.db, since=addD(bizDay(),-120);
    fs.onSnapshot(fs.query(fs.collection(db,'cashbook'),fs.where('day','>=',since)),q=>{ const n={}; q.docs.forEach(d=>{ n[d.id]=Object.assign({},d.data(),{__img:(CB[d.id]||{}).__img}); }); CB=n; if(!typing()) render(); },()=>{});
    fs.onSnapshot(fs.query(fs.collection(db,'cash_exp'),fs.where('day','>=',addD(bizDay(),-70))),q=>{ EXP={}; q.docs.forEach(d=>{ EXP[d.id]=d.data(); }); paidAgain(); EXPOK=true; autoMark(); if(!typing()) render(); },()=>{});
    /* v689: read every 2 min while the page is on screen (not live listeners: both documents change with every bill), and at once when it comes back. */
    { let busy=false, last=0; const poll=async(force)=>{ if(busy||(document.hidden&&!force)) return; if(!force&&Date.now()-last<110e3) return; busy=true; const t=bizDay();
        try{ const [a,b]=await Promise.all([fs.getDoc(fs.doc(db,'vm_meta','days')),fs.getDoc(fs.doc(db,'vm_daylog',t))]); IDX=(a.exists()&&a.data().days)||{};
          const x=b.exists()?b.data():null; VDOC=x; VLD=x?{day:x.day||t,paidOut:x.paidOut,draftTotal:x.draftTotal||0,items:itemsOf(x)}:null; last=Date.now(); DAYOK=true; if(!typing()) render(); }catch(e){}
        busy=false; loadPays(); };
      poll(true); setInterval(()=>poll(false),30e3); setInterval(()=>{ if(PWAIT&&!PAYS&&!document.hidden) loadPays(); },20e3);   /* waiting to be allowed: look again soon, so the page changes by itself */ document.addEventListener('visibilitychange',()=>{ if(!document.hidden) poll(true); }); }
    fs.onSnapshot(fs.doc(db,'settings','cashbook'),d=>{ CFG=Object.assign({card:'in'},d.exists()?d.data():{}); if(!typing()) render(); },()=>{});
    fs.onSnapshot(fs.doc(db,'settings','cash_vendors'),d=>{ VENDORS=(d.exists()&&d.data().v)||{}; if(!typing()) render(); },()=>{});
    fs.onSnapshot(fs.doc(db,'settings','vendor_alias'),d=>{ PALIAS=(d.exists()&&d.data())||{}; GUESS={}; if(!typing()) render(); },()=>{});
    loadBY(); }
