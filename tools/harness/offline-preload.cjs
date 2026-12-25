// The test suites in tests/ open the real pages, and the real pages know the real database. This file makes sure they can never reach it:
// every page of every browser they start has all Google / Firebase addresses blocked. The suites load it themselves on their first lines.
// 26 Dec: the old way (sending those names to a dead port) does nothing where the browser goes through a proxy; a suite wrote made-up
// orders into the shop's list, and they stood on the kitchen screen.
const pw = require('playwright'); const BAD = /^(https?|wss?):\/\/([a-z0-9-]+\.)*(googleapis\.com|gstatic\.com|firebaseio\.com|firebaseapp\.com|google\.com|workers\.dev)(:\d+)?\//i;
if (!pw.__offline) { pw.__offline = true; const launch = pw.chromium.launch.bind(pw.chromium);
  const shut = async c => { await c.route(u => BAD.test(u.href), r => r.abort()); if (c.routeWebSocket) await c.routeWebSocket(u => BAD.test(u.href), ws => ws.close()); return c; };
  pw.chromium.launch = async (o = {}) => { const b = await launch(Object.assign({}, o, { executablePath: o.executablePath || process.env.CHROME_PATH, args: [...(o.args || []), '--no-sandbox', '--host-resolver-rules=MAP *.googleapis.com 127.0.0.1:9, MAP *.gstatic.com 127.0.0.1:9, MAP *.firebaseio.com 127.0.0.1:9, MAP *.firebaseapp.com 127.0.0.1:9'] }));
    const ctx = b.newContext.bind(b); b.newContext = async a => shut(await ctx(Object.assign({}, a, { serviceWorkers: 'block' }))); b.newPage = async a => { const c = await b.newContext(a), p = await c.newPage(); p.once('close', () => c.close().catch(() => {})); return p; }; return b; }; }
