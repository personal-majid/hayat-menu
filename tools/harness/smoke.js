/* Owner-app smoke test - works on the Windows PC and in a Claude Code cloud session.
   node tools/harness/smoke.js [--wide] [--day=YYYY-MM-DD] [--out=folder]
   Starts server.js on a spare port, opens owner.html (real data, read only, writes dropped),
   visits Live, Sales, Dishes, Insights at phone width (390) and, with --wide, at laptop width (1440).
   Fails (exit 1) on a page error, a card that could not draw (.ckerr) or sideways overflow.
   If today has no bills yet it steps back one day (‹) so the cards have something to show.
   Browser: $CHROME_PATH (set in cloud sessions) or Playwright's own Chromium.
   Free plan: run with HARNESS_OFFLINE=1 and HARNESS_CACHE=<local copy> so only today's day log is read from Firestore.
   Playwright: the repo's node_modules on the PC, /opt/hayat-tools in the cloud (tools/cloud-setup.sh). */
const path=require('path'), fs=require('fs'), os=require('os'), { spawn }=require('child_process');
const ROOT=path.resolve(__dirname,'..','..');
function load(){ for(const m of ['playwright','playwright-core']) for(const base of [ROOT,'/opt/hayat-tools',process.env.HAYAT_TOOLS||'']) {
  if(!base) continue; try{ return require(require.resolve(m,{paths:[base]})); }catch(e){} }
  try{ return require('playwright-core'); }catch(e){} throw new Error('Playwright not found - run tools/cloud-setup.sh (cloud) or npm i playwright (PC)'); }
const arg=k=>{ const a=process.argv.find(x=>x.startsWith('--'+k)); return a?(a.split('=')[1]??true):null; };
const OUT=path.resolve(arg('out')||path.join(os.tmpdir(),'hayat-smoke')); fs.mkdirSync(OUT,{recursive:true});
const PORT=8800+Math.floor(Math.random()*150), URL0=`http://localhost:${PORT}/owner.html`;
(async()=>{
  const { chromium }=load();
  const srv=spawn(process.execPath,[path.join(__dirname,'server.js'),ROOT,String(PORT)],{stdio:['ignore','pipe','inherit']});
  await new Promise((ok,no)=>{ srv.stdout.on('data',d=>/test server/.test(d)&&ok()); setTimeout(()=>no(new Error('server did not start')),8000); });
  const exe=process.env.CHROME_PATH&&fs.existsSync(process.env.CHROME_PATH)?process.env.CHROME_PATH:undefined;
  const b=await chromium.launch({executablePath:exe,args:['--no-sandbox']});
  let bad=0; const widths=arg('wide')?[390,1440]:[390];
  for(const W of widths){
    const p=await (await b.newContext({timezoneId:'Asia/Kolkata',viewport:{width:W,height:860},hasTouch:W<700})).newPage(); const er=[];
    p.on('pageerror',e=>er.push(e.message));
    await p.goto(URL0); await p.waitForTimeout(14000);
    const day=arg('day');
    if(day) await p.evaluate(d=>{ try{ setDay(d); }catch(e){} },day);
    else if(await p.evaluate(()=>!document.querySelector('[data-ck=liveStrip],[data-ck=todayBox]'))){ await p.evaluate(()=>document.getElementById('dPrev')?.click()); await p.waitForTimeout(8000); }
    for(const tab of ['Live','Sales','Dishes','Insights']){
      const ok=await p.evaluate(t=>{ const x=[...document.querySelectorAll('#dock button')].find(e=>e.textContent.trim()===t); if(x) x.click(); return !!x; },tab);
      if(!ok){ console.log(`  ${W}px ${tab}: no tab button`); continue; }
      await p.waitForTimeout(5000);
      const r=await p.evaluate(()=>({ ver:(document.getElementById('verTag')||{}).textContent||'',
        day:(document.querySelector('.tday')||{}).innerText?.replace(/\s+/g,' ')||'',
        cards:[...document.querySelectorAll('#main [data-ck]')].filter(e=>e.getBoundingClientRect().height).map(e=>e.dataset.ck),
        err:[...document.querySelectorAll('.ckerr')].map(e=>e.innerText.slice(0,160)),
        sw:document.documentElement.scrollWidth, vw:innerWidth }));
      const over=r.sw>r.vw+1, fail=r.err.length||over;
      if(fail) bad++;
      console.log(`${fail?'FAIL':'ok  '} ${W}px ${tab} · ${r.day} · ${r.cards.length} cards${over?` · overflow ${r.sw}>${r.vw}`:''}${r.err.length?'\n      card errors: '+r.err.join(' | '):''}`);
      if(arg('cards')) console.log('      '+r.cards.join(' '));
      await p.screenshot({path:path.join(OUT,`${W}-${tab}.png`),fullPage:true});
    }
    if(er.length){ bad++; console.log(`FAIL ${W}px page errors:\n  `+er.join('\n  ')); }
    await p.close();
  }
  await b.close();
  try{ const st=await (await fetch(`http://localhost:${PORT}/__fs/stats`)).json(); console.log(`Firestore reads this run: ${st.netReads}${st.offline?' (local copy, HARNESS_OFFLINE=1)':''}`); }catch(e){}
  srv.kill();
  console.log(bad?`\n${bad} problem(s). Screenshots: ${OUT}`:`\nALL GREEN. Screenshots: ${OUT}`);
  process.exit(bad?1:0);
})().catch(e=>{ console.error(e); process.exit(1); });
