/* Updates and weak signal, with a real service worker (sw.js + fresh.js of this folder, on a tiny copy of the rider page).
     node tests/offline.test.js          Exit 0 = ALL GREEN
   1. looking for a new version leaves no copies in the phone's store   2. a page left open picks up a new version by itself
   3. a page opened without signal shows the saved page                 4. without signal it never reloads into the browser's error page */
const http = require('http'), fs = require('fs'), os = require('os'), path = require('path'), { chromium } = require('playwright');
const ROOT = path.join(__dirname, '..'), D = fs.mkdtempSync(path.join(os.tmpdir(), 'hayat-offline-')), wait = ms => new Promise(r => setTimeout(r, ms)), F = f => path.join(D, f), rd = f => fs.readFileSync(F(f), 'utf8');
for (const f of ['sw.js', 'fresh.js']) fs.copyFileSync(path.join(ROOT, f), F(f));
fs.writeFileSync(F('rider.html'), '<!DOCTYPE html><meta charset="utf-8"><title>t</title><p id="v">one</p><script src="fresh.js"></script><script>navigator.serviceWorker.register("sw.js",{updateViaCache:"none"});</script>');
let down = false, bad = 0; const ok = (x, m, d) => { if (!x) bad++; console.log((x ? '  PASS  ' : '  FAIL  ') + m + (x || d === undefined ? '' : '   <- ' + JSON.stringify(d).slice(0, 200))); };
const srv = http.createServer((q, r) => { if (down) return q.socket.destroy(); const f = F(decodeURIComponent(q.url.split('?')[0]).replace(/^\//, '')); if (!fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': /\.js$/.test(f) ? 'application/javascript' : 'text/html', 'cache-control': 'max-age=600' }); r.end(fs.readFileSync(f)); });
srv.listen(0, '127.0.0.1', async () => {
  const U = 'http://127.0.0.1:' + srv.address().port, b = await chromium.launch(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : {}), p = await (await b.newContext()).newPage(), txt = () => p.innerText('#v').catch(() => ''), look = () => p.evaluate(() => { window.HayatFresh && HayatFresh.look(true); }).catch(() => {});
  try {
    await p.goto(U + '/rider.html'); await p.waitForFunction(() => navigator.serviceWorker.controller, null, { timeout: 15e3 }); await p.reload(); await wait(2200);
    for (let i = 0; i < 3; i++) { await p.evaluate(() => fetch('sw.js?v=' + Date.now(), { cache: 'no-store' }).then(r => r.text())); await wait(100); }
    const keys = await p.evaluate(async () => { const o = []; for (const n of await caches.keys()) for (const r of await (await caches.open(n)).keys()) o.push(new URL(r.url).pathname + new URL(r.url).search); return o; });
    ok(keys.includes('/fresh.js') && !keys.some(x => /\?v=/.test(x)), 'looking for a new version leaves no copies in the store', keys.filter(x => /\?/.test(x)));
    const v = +/hayat-v(\d+)/.exec(rd('sw.js'))[1], base = await p.evaluate(() => HayatFresh.state().base); fs.writeFileSync(F('sw.js'), rd('sw.js').replace('hayat-v' + v, 'hayat-v' + (v + 1))); fs.writeFileSync(F('rider.html'), rd('rider.html').replace('>one<', '>two<'));
    await p.evaluate(x => HayatFresh._set(x), base); await look(); await wait(500); await look(); await wait(3000); ok(await txt() === 'two', 'a page left open picks up a new version by itself', [base, v]);
    await wait(1500); down = true; await p.goto(U + '/rider.html').catch(() => {}); await wait(400); ok(await txt() === 'two', 'opened without signal: the saved page shows');
    await p.evaluate(() => HayatFresh._set('1')).catch(() => {}); await look(); await wait(1200); ok(await txt() === 'two', 'without signal it never reloads into an error page');
  } catch (e) { ok(false, 'the test ran to the end', String(e.message || e).split('\n')[0]); }
  await b.close(); srv.close(); console.log(bad ? '\nRED - ' + bad + ' failed' : '\nALL GREEN'); process.exit(bad ? 1 : 0);
});
