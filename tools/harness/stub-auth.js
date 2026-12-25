/* Test stub for hayat-auth.js (tools/harness): office role, every read answered by server.js from the real
   Firestore (read only), every write dropped. Never loaded by the real site - only server.js serves it. */
(function(){
  const snapDoc=(id,o)=>({id,exists:()=>!!(o&&o.exists),data:()=>o&&o.exists?o.data:undefined,get:k=>o&&o.exists?o.data[k]:undefined});
  const snapCol=L=>{ const docs=L.map(d=>({id:d.id,exists:()=>true,data:()=>d.data})); return {docs,size:docs.length,empty:!docs.length,forEach:f=>docs.forEach(f)}; };
  const j=u=>fetch(u).then(r=>{ if(!r.ok) throw Object.assign(new Error('read failed'),{code:'unavailable'}); return r.json(); });
  const fs={
    doc:(db,...a)=>{ const p=a.join('/'); return {path:p,id:p.split('/').pop()}; },
    collection:(db,...a)=>({col:a.join('/')}), query:(c,...q)=>({col:c.col,w:(c.w||[]).concat(q.filter(x=>x&&x.f))}), where:(f,op,v)=>({f:typeof f==='string'?f:'__name__',op,v}), orderBy:()=>null, limit:()=>null, documentId:()=>'__name__', deleteField:()=>null,
    getDoc:r=>j('/__fs/doc?p='+encodeURIComponent(r.path)).then(o=>snapDoc(r.id,o)),
    getDocs:c=>j('/__fs/col?p='+encodeURIComponent(c.col)+(c.w&&c.w.length?'&w='+encodeURIComponent(JSON.stringify(c.w)):'')).then(snapCol),   /* simple where() filters are applied by server.js, so a query costs what it would in Firestore */
    onSnapshot:(r,cb,err)=>{ let dead=false; (r.col?fs.getDocs(r):fs.getDoc(r)).then(s=>{ if(!dead) cb(s); },e=>{ if(err&&!dead) err(e); }); return ()=>{ dead=true; }; },
    setDoc:()=>{ (window.__WRITES=window.__WRITES||[]).push('set'); return Promise.resolve(); }, updateDoc:()=>Promise.resolve(), deleteDoc:()=>Promise.resolve(), addDoc:()=>Promise.resolve({id:'x'}),
    runTransaction:(db,f)=>Promise.resolve(f({get:r=>fs.getDoc(r),set:()=>{},update:()=>{},delete:()=>{}})).catch(()=>null),
    writeBatch:()=>({set(){},update(){},delete(){},commit:()=>Promise.resolve()}),
    serverTimestamp:()=>new Date().toISOString(), arrayUnion:(...v)=>v, arrayRemove:(...v)=>v, increment:n=>n
  };
  const ctx={fs,db:{},user:{uid:'test'},role:'office',crewId:'test',name:'Test'};
  const esc=s=>String(s==null?'':s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  window.HayatAuth={people:()=>Promise.resolve([{id:'test',name:'Test',role:'office'}]),start:()=>Promise.resolve(ctx),form:()=>Promise.resolve(),signOut:()=>Promise.resolve(),esc,ctx};
})();
