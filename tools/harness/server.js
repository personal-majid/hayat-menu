/* Local / cloud test server for the owner app (and any staff page that uses hayat-auth.js).
   node tools/harness/server.js [repoRoot] [port]
   - serves the repo folder, swaps hayat-auth.js for stub-auth.js (office role, no sign-in)
   - answers the stub's reads from the REAL Firestore (project h-menu, REST, read only, public web key not needed
     while the rules are open) with a disk cache; every write is dropped, so nothing in the shop changes
   - sw.js is not served (no service worker in tests)
   Cache: $HARNESS_CACHE or <tmp>/hayat-harness-cache. Today's and yesterday's day logs and vm_meta/health are re-read after 2 min,
   everything else after 6 h. The cache holds business data: never commit it. */
const http=require('http'), fs=require('fs'), path=require('path'), os=require('os');
const ROOT=path.resolve(process.argv[2]||path.join(__dirname,'..','..')), PORT=+process.argv[3]||+process.env.PORT||8791;
const CACHE=process.env.HARNESS_CACHE||path.join(os.tmpdir(),'hayat-harness-cache'); fs.mkdirSync(CACHE,{recursive:true});
const BASE='https://firestore.googleapis.com/v1/projects/h-menu/databases/(default)/documents/';
const T={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.mjs':'application/javascript; charset=utf-8','.css':'text/css','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.svg':'image/svg+xml','.webmanifest':'application/json','.woff2':'font/woff2','.wasm':'application/wasm','.gz':'application/gzip'};
const un=v=>{ if(v==null) return null; if('nullValue' in v) return null; if('integerValue' in v) return +v.integerValue; if('doubleValue' in v) return v.doubleValue; if('stringValue' in v) return v.stringValue; if('booleanValue' in v) return v.booleanValue; if('timestampValue' in v) return v.timestampValue;
  if('mapValue' in v){ const o={}; for(const k in (v.mapValue.fields||{})) o[k]=un(v.mapValue.fields[k]); return o; } if('arrayValue' in v) return (v.arrayValue.values||[]).map(un); return null; };
const key=p=>p.replace(/[^\w.-]/g,'_');
/* business day = IST, rolls over at 05:00 */
const bizDay=(off=0)=>{ const d=new Date(Date.now()+5.5*3600e3-5*3600e3+off*864e5); return d.toISOString().slice(0,10); };
/* HARNESS_OFFLINE=1: a local copy of the database (Majid: do not use up the free plan). Cached files never expire;
   only today's day log and vm_meta/health are re-read, at most every 10 min. Network reads are counted (/__fs/stats). */
/* 26 Dec: a night of tests used up the free 50,000 reads of the day, and the shop's own apps share them. So the local copy is now the normal case
   (HARNESS_OFFLINE=0 asks for fresh data), and one test server may fetch at most 60 documents it has never seen; after that a missing one is "not there". */
const OFF=process.env.HARNESS_OFFLINE!=='0'; const MAXNET=+process.env.HARNESS_MAX||(OFF?60:3000); let NET=0; const HITS={};   /* /__fs/hits: what the page asked for (doc path or collection: documents returned) = what one open costs in Firestore reads */
const fresh=(f,ms)=>fs.existsSync(f)&&(OFF&&ms>=6*3600e3 || Date.now()-fs.statSync(f).mtimeMs<ms);
async function getDoc(p){ const f=path.join(CACHE,'d_'+key(p)+'.json'), live=p==='vm_meta/health'||(/^vm_daylog\//.test(p)&&(OFF?[bizDay(0)]:[bizDay(0),bizDay(-1)]).includes(p.split('/')[1]));
  if(fresh(f,live?(OFF?600e3:120e3):6*3600e3)) return JSON.parse(fs.readFileSync(f,'utf8'));
  if(NET>=MAXNET) return fs.existsSync(f)?JSON.parse(fs.readFileSync(f,'utf8')):{exists:false};
  const r=await fetch(BASE+p.split('/').map(encodeURIComponent).join('/')); NET++; let out; if(r.status===429) NET=MAXNET; if(r.status===429) return fs.existsSync(f)?JSON.parse(fs.readFileSync(f,'utf8')):{exists:false};
  if(r.status===404) out={exists:false}; else if(!r.ok) throw new Error('firestore '+r.status+' '+p); else { const j=await r.json(); out={exists:true,data:un({mapValue:{fields:j.fields||{}}})}; }
  fs.writeFileSync(f,JSON.stringify(out)); return out; }
async function getCol(p){ const f=path.join(CACHE,'c_'+key(p)+'.json'); if(fresh(f,6*3600e3)) return JSON.parse(fs.readFileSync(f,'utf8'));
  if(NET>=MAXNET) return fs.existsSync(f)?JSON.parse(fs.readFileSync(f,'utf8')):[];
  const out=[]; let tok='';   /* follow every page: one page of 60 cut vm_forecast at 7 Dec (looked like "forecasts stopped saving") */
  for(let i=0;i<50;i++){ const r=await fetch(BASE+p+'?pageSize=300'+(tok?'&pageToken='+encodeURIComponent(tok):'')); const j=r.ok?await r.json():{}; NET+=(j.documents||[]).length||1; (j.documents||[]).forEach(d=>out.push({id:d.name.split('/').pop(),data:un({mapValue:{fields:d.fields||{}}})})); tok=j.nextPageToken||''; if(!tok) break; }
  fs.writeFileSync(f,JSON.stringify(out)); return out; }
/* tools/e2e runs on last evening's clock (E2E_SHIFT): a bill that was made later does not exist yet, one paid later is still open */
const upToNow=(p,x)=>{ if(!+process.env.E2E_SHIFT||p!=='vm_daylog/'+bizDay(0)||!x.exists||!x.data.records) return x; const n=new Date(Date.now()+5.5*3600e3).toISOString().slice(0,19).replace('T',' '), R={};
  Object.entries(x.data.records).forEach(([k,r])=>{ if(String(r.createdAt||'')<=n) R[k]=String(r.settledAt||'')>n?Object.assign({},r,{status:'open',settledAt:null,total:null}):r; }); return {exists:true,data:Object.assign({},x.data,{records:R,updatedAt:String(x.data.updatedAt||'')>n?n:x.data.updatedAt})}; };
const send=(r,code,type,body)=>{ r.writeHead(code,{'Content-Type':type,'Cache-Control':'no-store'}); r.end(body); };
http.createServer(async (q,r)=>{ try{ const u=new URL(q.url,'http://x'); let p=decodeURIComponent(u.pathname);
  if(p==='/__fs/stats') return send(r,200,T['.json'],JSON.stringify({offline:OFF,netReads:NET}));
  if(p==='/__fs/hits'){ const o=Object.assign({},HITS); if(u.searchParams.get('reset')) for(const k in HITS) delete HITS[k]; return send(r,200,T['.json'],JSON.stringify(o)); }
  if(p==='/__fs/doc'){ const q=u.searchParams.get('p'); HITS[q]=(HITS[q]||0)+1; return send(r,200,T['.json'],JSON.stringify(upToNow(q,await getDoc(q)))); }
  if(p==='/__fs/col'){ const q=u.searchParams.get('p'); let L=await getCol(q); const W=JSON.parse(u.searchParams.get('w')||'[]');
    const ok=(x,{f,op,v})=>{ const a=f==='__name__'?x.id:(x.data||{})[f]; switch(op){ case '==':return a===v; case '!=':return a!==v; case '<':return a<v; case '<=':return a<=v; case '>':return a>v; case '>=':return a>=v; case 'in':return Array.isArray(v)&&v.includes(a); case 'array-contains':return Array.isArray(a)&&a.includes(v); default:return true; } };
    if(W.length) L=L.filter(x=>W.every(w=>ok(x,w))); HITS['col:'+q]=(HITS['col:'+q]||0)+L.length; return send(r,200,T['.json'],JSON.stringify(L)); }
  if(p==='/hayat-auth.js') return send(r,200,T['.js'],fs.readFileSync(path.join(__dirname,'stub-auth.js')));
  if(p==='/sw.js') return send(r,404,'text/plain','');
  if(p==='/') p='/owner.html'; const f=path.join(ROOT,p);
  if(!f.startsWith(ROOT)||!fs.existsSync(f)||fs.statSync(f).isDirectory()) return send(r,404,'text/plain','not found');
  send(r,200,T[path.extname(f)]||'application/octet-stream',fs.readFileSync(f)); }
  catch(e){ send(r,500,'text/plain',String(e)); } }).listen(PORT,()=>console.log('hayat test server on http://localhost:'+PORT+'  (repo '+ROOT+', cache '+CACHE+')'));
