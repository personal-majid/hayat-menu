// node svg.cjs in.svg out.png  -> transparent PNG of an SVG (fonts via @font-face data URLs inside the SVG)
const {chromium}=require('playwright'); const fs=require('fs');
(async()=>{const [,,i,o]=process.argv; const svg=fs.readFileSync(i,'utf8');
 const b=await chromium.launch(); const p=await b.newPage({viewport:{width:3000,height:3000}});
 await p.setContent(`<html><body style="margin:0;background:transparent">${svg}</body></html>`);
 await p.evaluate(()=>document.fonts.ready); await p.waitForTimeout(200);
 await p.locator('svg').screenshot({path:o,omitBackground:true}); await b.close();})();
