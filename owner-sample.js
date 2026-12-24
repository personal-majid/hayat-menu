/* owner.html?sample — the owner board on made-up numbers (v626). Loaded only when the address has ?sample.
   Replaces HayatAuth with an in-memory stand-in: every read comes from the sample data below, every write stays in this tab.
   Nothing reaches the Hayat database and no real figure is shown. Used for screenshots and UI checks. */
(function(){
  if(!/[?&]sample\b/.test(location.search)) return;
  window.__SAMPLE=true;
  const pad=n=>String(n).padStart(2,'0');
  const biz=(off)=>{ const d=new Date(Date.now()+5.5*3600e3-5*3600e3+(off||0)*864e5); return d.toISOString().slice(0,10); };
  let seed=7; const rnd=()=>{ seed=(seed*16807)%2147483647; return seed/2147483647; };
  const DISH=[['CHICKEN MANDI FULL',820],['CHICKEN MANDI HALF',430],['ALFAHAM FULL',560],['ALFAHAM HALF',300],['BEEF MANDI FULL',900],['FISH MANDI',650],['SHAWARMA PLATE',160],['FRESH LIME',40],['CHICKEN 65',220],['MEALS',90]];
  const HEAD=['FROZEN CHICKEN','FISH','GAS','VEGETABLE','SOFTDRINKS','PETROL','SALARY','EGG SUPPLIER','BSR TRADERS','K-P CHICKEN'];
  function dayDoc(d,upTo){ const recs={}, pays={}, wd=new Date(d+'T12:00:00').getDay(), n=Math.round((wd===0||wd===6?130:95)*(0.85+rnd()*0.3));
    let rev=0,cash=0,card=0;
    for(let i=0;i<n;i++){ const h=11+Math.floor(rnd()*12), m=Math.floor(rnd()*60); if(upTo!=null&&h>upTo) continue;
      const items=[]; const k=1+Math.floor(rnd()*3); let tot=0; for(let j=0;j<k;j++){ const D=DISH[Math.floor(rnd()*DISH.length)], q=1+Math.floor(rnd()*2); items.push({n:D[0],q,a:D[1]*q}); tot+=D[1]*q; }
      const at=d+' '+pad(h%24)+':'+pad(m)+':00', pm=rnd()<0.55?'cash':'card'; if(pm==='cash') cash+=tot; else card+=tot; rev+=tot;
      recs['r'+i]={status:'settled',total:tot,items,createdAt:at,settledAt:at,kind:rnd()<0.7?'dine':rnd()<0.5?'delivery':'counter',payMode:pm,table:'T'+(1+Math.floor(rnd()*27)),waiter:['Anas','Rafi','Shibu','Navas'][Math.floor(rnd()*4)],kot:String(100+i)}; }
    let out=0; HEAD.forEach((hd,i)=>{ if(rnd()<0.6){ const a=Math.round((hd==='SALARY'?8000:hd==='FROZEN CHICKEN'?9000:1500)*(0.6+rnd()*0.8)/10)*10; out+=a; pays['p'+i]={flow:'out',amount:a,remarks:hd,mode:'cash',kind:'expense',party:hd}; } });
    return {doc:{day:d,records:recs,payments:pays,paidOut:out,updatedAt:new Date().toISOString(),draftTotal:0},rev,cash,card,out,n:Object.keys(recs).length}; }
  const S={}, idx={}, t=biz(0);
  for(let i=60;i>=1;i--){ const d=biz(-i), x=dayDoc(d); S['vm_daylog/'+d]=x.doc; idx[d]={rev:x.rev,bills:x.n,paidOut:x.out,inCash:x.cash,inCard:x.card,updatedAt:x.doc.updatedAt,bal:{counted:900000+i*1000,cash:850000,card:50000+i*1000}}; }
  const nowH=+new Date(Date.now()+5.5*3600e3).toISOString().slice(11,13), x=dayDoc(t,nowH<5?23:nowH); x.doc.draftTotal=2350; x.doc.drafts={d1:{key:'d1',at:t+' 19:05:00',supplier:'BARATH TRADERS',by:'Cashier',lines:2,total:2350,items:[{n:'SOFTDRINKS',q:1,total:2150},{n:'PETROL',q:1,total:200}]}};
  S['vm_daylog/'+t]=x.doc; idx[t]={rev:x.rev,bills:x.n,paidOut:x.out,inCash:x.cash,inCard:x.card,updatedAt:x.doc.updatedAt};
  S['vm_meta/days']={days:idx}; S['vm_meta/health']={at:new Date().toISOString(),ok:true};
  /* v716: Google numbers (typed) + menu site counts, so the graph has something to show */
  { const pad2=x=>pad(x), M={}, mo0=t.slice(0,7); for(let i=5;i>=0;i--){ const q=new Date(+mo0.slice(0,4),+mo0.slice(5)-1-i,15), mo=q.getFullYear()+'-'+pad2(q.getMonth()+1), end=new Date(q.getFullYear(),q.getMonth()+1,0).getDate(), k=1+(5-i)*0.07;
      const row=(f)=>({shown:Math.round(5200*k*f),calls:Math.round(140*k*f),wa:Math.round(38*k*f),dir:Math.round(410*k*f),web:Math.round(95*k*f)});
      if(i){ M[mo]={[mo+'-'+pad2(end)]:Object.assign(row(1),{srch:Math.round(2100*k)})}; } else { const y=+biz(-1).slice(8); if(biz(-1).slice(0,7)===mo){ M[mo]={}; for(let d=7;d<y;d+=7) M[mo][mo+'-'+pad2(d)]=row(d/end); M[mo][mo+'-'+pad2(y)]=row(y/end); } } }
    S['settings/gbiz_perf']={m:M}; for(let i=0;i<60;i++){ const d=biz(-i), p='golinks/'+d.slice(0,7); (S[p]=S[p]||{d:{}}).d[d]={fun_visit:30+(i*7)%19,fun_src_google:9+(i*5)%8,fun_tap_wa:3+i%4,fun_tap_call:2+i%3,fun_tap_map:1+i%2,catering_wa:i%2}; } }
  const clone=o=>o==null?o:JSON.parse(JSON.stringify(o));
  const deep=(a,b)=>{ for(const k in b){ if(b[k]&&typeof b[k]==='object'&&!Array.isArray(b[k])&&a[k]&&typeof a[k]==='object') deep(a[k],b[k]); else a[k]=b[k]; } return a; };   /* merge like Firestore: inside maps too */
  const snapDoc=(p)=>({id:p.split('/').pop(),exists:()=>S[p]!=null,data:()=>clone(S[p])||undefined,get:k=>S[p]?S[p][k]:undefined});
  const snapCol=c=>{ const docs=Object.keys(S).filter(k=>k.startsWith(c+'/')&&k.split('/').length===c.split('/').length+1).map(k=>({id:k.split('/').pop(),exists:()=>true,data:()=>clone(S[k])})); return {docs,size:docs.length,empty:!docs.length,forEach:f=>docs.forEach(f)}; };
  const L=[], fire=p=>L.forEach(f=>{ if(p&&f.p&&!(f.p===p||p.startsWith(f.p+'/'))) return; try{ f(); }catch(e){} });   /* only listeners of the written path */
  const fs={ doc:(db,...a)=>{ const p=a.join('/'); return {path:p,id:p.split('/').pop()}; }, collection:(db,...a)=>({col:a.join('/')}), query:c=>c, where:()=>null, orderBy:()=>null, limit:()=>null, documentId:()=>'__name__', deleteField:()=>({__del:1}),
    getDoc:r=>Promise.resolve(snapDoc(r.path)), getDocs:c=>Promise.resolve(snapCol(c.col)),
    onSnapshot:(r,cb)=>{ const run=()=>cb(r.col?snapCol(r.col):snapDoc(r.path)); run.p=r.col||r.path; L.push(run); setTimeout(run,30); return ()=>{}; },
    setDoc:(r,o,opt)=>{ const was=JSON.stringify(S[r.path]); S[r.path]=opt&&opt.merge?deep(S[r.path]||{},clone(o)):clone(o); if(JSON.stringify(S[r.path])!==was) setTimeout(()=>fire(r.path),10); return Promise.resolve(); },
    updateDoc:(r,o)=>{ const was=JSON.stringify(S[r.path]); S[r.path]=Object.assign(S[r.path]||{},clone(o)); if(JSON.stringify(S[r.path])!==was) setTimeout(()=>fire(r.path),10); return Promise.resolve(); }, deleteDoc:r=>{ delete S[r.path]; return Promise.resolve(); }, addDoc:()=>Promise.resolve({id:'x'+Date.now()}),
    runTransaction:(db,f)=>Promise.resolve(f({get:r=>fs.getDoc(r),set:()=>{},update:()=>{},delete:()=>{}})).catch(()=>null),
    writeBatch:()=>({set(){},update(){},delete(){},commit:()=>Promise.resolve()}), serverTimestamp:()=>new Date().toISOString(), arrayUnion:(...v)=>v, arrayRemove:(...v)=>v, increment:n=>n };
  const ctx={fs,db:{},user:{uid:'sample'},role:'office',crewId:'sample',name:'Sample'};
  const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  window.HayatAuth={start:()=>Promise.resolve(ctx),form:()=>Promise.resolve(),signOut:()=>{ location.href=location.pathname; return Promise.resolve(); },esc,ctx};
  /* the bank SMS / phones token of a real browser never loads here */
  try{ const g=Storage.prototype.getItem; Storage.prototype.getItem=function(k){ return k==='hayat-phones-own'?null:g.call(this,k); }; }catch(e){}
  document.addEventListener('DOMContentLoaded',()=>{ const b=document.createElement('div'); b.textContent='SAMPLE · made-up numbers, nothing is saved'; b.style.cssText='position:fixed;top:0;left:50%;transform:translateX(-50%);z-index:99999;background:#facc15;color:#111;font:700 11px system-ui;padding:2px 10px;border-radius:0 0 8px 8px;pointer-events:none'; document.body.appendChild(b); });
})();
