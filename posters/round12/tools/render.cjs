// Renders text pieces to transparent PNGs with real web fonts (correct Malayalam shaping).
// usage: node render.cjs jobs.json   jobs = [{out, text, family, weight, style, size, color, ls}]
const {chromium}=require('playwright'); const fs=require('fs'); const path=require('path');
const F='/tmp/claude-0/-home-user-hayat-menu/263a5c2a-bdd3-5dc0-9a3b-34ae2d691800/scratchpad/fonts/';
const faces={
 Montserrat:w=>`fontsource-montserrat-6.0.2/package/files/montserrat-latin-${w}-normal.woff2`,
 Kalam:w=>`fontsource-kalam-6.0.0/package/files/kalam-latin-${w}-normal.woff2`,
 Poppins:w=>`fontsource-poppins-6.0.0/package/files/poppins-latin-${w}-normal.woff2`,
 Baloo:w=>`fontsource-baloo-chettan-2-6.0.2/package/files/baloo-chettan-2-malayalam-${w}-normal.woff2`,
 BalooL:w=>`fontsource-baloo-chettan-2-6.0.2/package/files/baloo-chettan-2-latin-${w}-normal.woff2`,
 Noto:w=>`fontsource-noto-sans-malayalam-6.0.1/package/files/noto-sans-malayalam-malayalam-${w}-normal.woff2`,
};
(async()=>{
 const jobs=JSON.parse(fs.readFileSync(process.argv[2]));
 const b=await chromium.launch(); const p=await b.newPage({viewport:{width:8000,height:2000}});
 for(const j of jobs){
  const fams=(j.family||'Montserrat').split(',');
  const css=fams.map((f,i)=>{const file=F+faces[f](j.weight||700);return `@font-face{font-family:F${i};src:url(data:font/woff2;base64,${fs.readFileSync(file).toString('base64')}) format('woff2');font-weight:${j.weight||700}}`}).join('');
  const fam=fams.map((f,i)=>'F'+i).join(',');
  await p.setContent(`<html><head><style>${css} html,body{margin:0;background:transparent} span{display:inline-block;padding:${Math.round(j.size*0.4)}px;white-space:nowrap;font-family:${fam};font-weight:${j.weight||700};font-size:${j.size}px;color:${j.color};letter-spacing:${j.ls||0}px;line-height:1.4}</style></head><body><span id=t></span></body></html>`);
  await p.evaluate(t=>{document.getElementById('t').textContent=t},j.text);
  await p.evaluate(()=>document.fonts.ready);
  await p.locator('#t').screenshot({path:j.out,omitBackground:true});
 }
 await b.close();
})();
