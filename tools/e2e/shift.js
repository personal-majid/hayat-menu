/* The shop's day changes at 5 AM, and until the evening today has few bills or none: the same tests were green at 4:58 and red at 5:05 (26 Dec).
   Between 5 AM and 8 PM (India) the whole test world therefore runs on the clock of last evening: this program, the pages, the test site and the
   phones server. E2E_SHIFT (ms) is handed to the programs started from here; E2E_SHIFT=0 keeps the real clock. */
const ist = new Date(Date.now() + 5.5 * 36e5).getUTCHours(), H = 36e5;
if (process.env.E2E_SHIFT == null) process.env.E2E_SHIFT = String(ist >= 5 && ist < 20 ? -(ist - 5 + 9) * H : 0);
const ms = +process.env.E2E_SHIFT || 0;
/* plain text, so it can also be put in front of a page or a worker. A test may still set Date.now itself. */
const code = `(()=>{const s=${ms},R=globalThis.Date;if(!s||R.__s)return;let now=()=>R.now()+s;globalThis.Date=new Proxy(R,{construct:(t,a)=>a.length?new R(...a):new R(globalThis.Date.now()),apply:()=>new R(globalThis.Date.now()).toString(),get:(t,k)=>k==='now'?now:k==='__s'?1:t[k],set:(t,k,v)=>{if(k==='now')now=v;else t[k]=v;return true}})})();`;
(0, eval)(code);
module.exports = { ms, code };
