/* The tests always run on the clock of the last finished evening, 8 to 9 PM (India): this program, the pages, the test site and the phones server.
   Before, they used the real clock after 8 PM and met a day that was still being typed in: a made-up payment matched a real spend, and ten minutes old bills were
   rightly not called "now" (26 Dec, two releases stopped for nothing). E2E_SHIFT (ms) is handed to the programs started from here; E2E_SHIFT=0 keeps the real clock. */
const ist = new Date(Date.now() + 5.5 * 36e5).getUTCHours(), H = 36e5;
if (process.env.E2E_SHIFT == null) process.env.E2E_SHIFT = String(-(ist + 4) * H);
const ms = +process.env.E2E_SHIFT || 0;
/* plain text, so it can also be put in front of a page or a worker. A test may still set Date.now itself. */
const code = `(()=>{const s=${ms},R=globalThis.Date;if(!s||R.__s)return;let now=()=>R.now()+s;globalThis.Date=new Proxy(R,{construct:(t,a)=>a.length?new R(...a):new R(globalThis.Date.now()),apply:()=>new R(globalThis.Date.now()).toString(),get:(t,k)=>k==='now'?now:k==='__s'?1:t[k],set:(t,k,v)=>{if(k==='now')now=v;else t[k]=v;return true}})})();`;
(0, eval)(code);
module.exports = { ms, code };
