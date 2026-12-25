/* Opens every screen of one page, looks at it (audit.js), presses every kind of button and says which do nothing or break something. */
const path = require('path'), AUD = path.join(__dirname, 'audit.js'), PG = require('./pages');
const S = ms => new Promise(r => setTimeout(r, ms));
async function open(browser, L, lab, o) {   // one fresh browser profile
  const ctx = await browser.newContext({ timezoneId: 'Asia/Kolkata', locale: 'en-IN', viewport: o.phone ? { width: 390, height: 844 } : { width: 1366, height: 860 }, isMobile: !!o.phone, hasTouch: !!o.phone, colorScheme: o.dark ? 'dark' : 'light', geolocation: { latitude: 11.02, longitude: 76.13, accuracy: 9 }, permissions: ['geolocation', 'clipboard-read', 'clipboard-write'], acceptDownloads: true, serviceWorkers: 'block' });
  const rec = { errs: [], bad: [], stopped: new Set(), dlg: 0, pop: 0, dl: 0, net: 0 };
  await L.firewall(ctx, lab, rec);
  await ctx.addInitScript({ content: require('./shift').code }); await hook(ctx); await ctx.addInitScript({ path: AUD }); await ctx.addInitScript(x => { try { for (const k in x) localStorage.setItem(k, x[k]), sessionStorage.setItem(k, x[k]); } catch (e) {} window.print = () => { window.__mut++; }; try { Object.defineProperty(navigator, 'share', { value: () => { window.__mut++; return Promise.resolve(); } }); } catch (e) {} }, { 'hayat-phones-own': 'o_e2e', ...(o.init || {}) });
  const p = await ctx.newPage(); p.setDefaultTimeout(8000);
  p.on('pageerror', e => rec.errs.push(String(e.message || e).slice(0, 220))); p.on('dialog', d => { rec.dlg++; d.dismiss().catch(() => {}); }); p.on('popup', x => { rec.pop++; x.close().catch(() => {}); }); p.on('download', () => rec.dl++); p.on('request', () => rec.net++);
  p.on('response', r => { const u = r.url(); if (r.status() >= 400 && /^http:\/\/localhost/.test(u) && !/\/sw\.js|favicon|__fs/.test(u)) rec.bad.push(r.status() + ' ' + new URL(u).pathname); });
  return { ctx, p, rec };
}
const bad = s => !/ResizeObserver|Script error|Failed to register a ServiceWorker|play\(\) (request|failed)/i.test(s);
async function crawl(browser, L, lab, job, out, o) {
  const { ctx, p, rec } = await open(browser, L, lab, { ...o, ...job }); const R = { page: job.name, size: o.phone ? 'phone' : 'laptop', dark: !!o.dark, screens: [], finds: [], pressed: 0, dead: 0, ms: Date.now() }, add = (scr, f, shot) => R.finds.push({ screen: scr, shot, ...f });
  let n = 0; const fid = (job.name + '-' + R.size + (o.dark ? '-dark' : '')).replace(/[^\w-]+/g, '_');
  const look = async (scr, pop) => { const f = `${fid}-${++n}.jpg`; await p.screenshot({ path: path.join(out, f), type: 'jpeg', quality: 55, fullPage: !pop, timeout: 15e3 }).catch(() => p.screenshot({ path: path.join(out, f), type: 'jpeg', quality: 55 }).catch(() => {})); const A = await p.evaluate(x => window.__audit ? window.__audit(x) : [], {}).catch(() => []); A.forEach(a => add(scr, a, f)); R.screens.push({ name: scr, shot: f, cards: await p.evaluate(() => [...document.querySelectorAll('[data-ck]')].map(e => e.dataset.ck)).catch(() => []) }); drain(scr, f); return f; };
  const drain = (scr, shot, btn) => { rec.errs.splice(0).filter(bad).forEach(e => add(scr, { sev: 'broken', rule: 'the page crashed', el: btn || '', at: '', msg: e }, shot)); rec.bad.splice(0).forEach(e => add(scr, { sev: 'broken', rule: 'file not found', el: btn || '', at: '', msg: e }, shot)); };
  const home = async () => { await p.goto(lab.site + job.url, { waitUntil: 'domcontentloaded', timeout: 30e3 }).catch(e => add('open', { sev: 'broken', rule: 'page did not open', el: '', at: '', msg: String(e).slice(0, 160) })); await S(job.boot || 1800); if (job.owner) await p.waitForFunction(() => window.__EV && window.__EV('!!DOC||!DOCWAIT'), null, { timeout: 25e3 }).catch(() => {}); };
  await home(); const links = new Set();
  for (const st of job.screens) {
    try { await st.go(p, { home, S, lab }); await S(st.wait || 500); } catch (e) { add(st.name, { sev: 'poor', rule: 'screen could not be opened', el: '', at: '', msg: String(e.message || e).slice(0, 160) }); continue; }
    await p.evaluate(() => window.__base()).catch(() => {}); const shot0 = await look(st.name); (await p.evaluate(() => window.__links ? window.__links() : []).catch(() => [])).forEach(h => links.add(h)); if (o.lookOnly || job.lookOnly) continue;
    let base = await p.evaluate(() => window.__print()).catch(() => ''); const C = await p.evaluate(k => window.__cands('', k), o.per || 1).catch(() => []), popSeen = {}; let k = 0;
    for (const c of C) { if (k >= (o.max || 60) || Date.now() - R.ms > (o.budget || 240e3)) { R.cut = (R.cut || 0) + C.length - k; break; } k++;
      if (/sign out|⎋|remove the app|full screen ↗/i.test(c.name)) continue;
      const press = async (root, c, scr) => { const ok = await p.evaluate(([r, s, i]) => window.__mark(r, s, i), [root, c.sig, c.i]).catch(() => false); if (!ok) return 'gone'; const h = p.locator('[data-e2e="1"]'), before = await p.evaluate(() => { window.__mut = 0; return [scrollY, location.href, document.activeElement && document.activeElement.tagName].join('|'); }).catch(() => ''), b = { ...rec, errs: 0 }; const isSel = c.sig.startsWith('SELECT');
        try { if (isSel) { const v = await h.evaluate(e => { const o = [...e.options].find(x => !x.selected && !x.disabled); return o ? o.value : null; }); if (v == null) return 'same'; await h.selectOption(v, { timeout: 2000 }); } else await h.click({ timeout: 2500 }); }
        catch (e) { const m = String(e.message || e); if (/intercepts pointer events/.test(m) && !(await p.evaluate(() => window.__pop()).catch(() => ''))) { const by = (m.match(/<([^>]{1,80})>[^\n]*intercepts/) || [])[1] || 'something'; add(scr, { sev: 'poor', rule: 'button is covered', el: c.name, at: c.at, msg: 'cannot be tapped, covered by ' + by }, shot0); } return 'fail'; }
        R.pressed++; let ch = false; for (let t = 0; t < 7 && !ch; t++) { await S(t < 2 ? 90 : 170); const a = await p.evaluate(() => [window.__mut, [scrollY, location.href, document.activeElement && document.activeElement.tagName].join('|')]).catch(() => [1, 'x']); ch = a[0] > 0 || a[1] !== before || rec.dlg > b.dlg || rec.pop > b.pop || rec.dl > b.dl || rec.net > b.net; } await S(120);
        const was = rec.errs.length || rec.bad.length; if (was) { const f = `${fid}-${++n}.jpg`; await p.screenshot({ path: path.join(out, f), type: 'jpeg', quality: 55 }).catch(() => {}); drain(scr, f, 'after pressing "' + c.name + '"'); }
        if (!ch && !c.on && !isSel) { R.dead++; add(scr, { sev: 'minor', rule: 'button does nothing', el: c.name, at: c.at, msg: 'pressed, and nothing on the screen changed' }, shot0); } return ch ? 'ok' : 'dead'; };
      const res = await press('', c, st.name); if (res === 'gone' || res === 'same' || res === 'dead' || res === 'fail') continue;
      const pop = await p.evaluate(() => window.__pop()).catch(() => ''); const now = await p.evaluate(() => window.__print()).catch(() => '');
      if (pop) { const key = pop + '|' + (now.split('§')[1] || '').slice(-60); if (!popSeen[key]) { popSeen[key] = 1; const nm = st.name + ' › ' + (c.name || pop).slice(0, 36); await look(nm, 1);
          const I = (await p.evaluate(r => window.__cands(r, 1), pop).catch(() => [])).slice(0, o.inner || 10); for (const x of I) { if (/close|✕|×|save|send|delete|remove/i.test(x.name)) continue; await press(pop, x, nm); if (!(await p.evaluate(() => window.__pop()).catch(() => ''))) break; } } }
      if (pop || now !== base) { await p.keyboard.press('Escape').catch(() => {}); for (let q = 0; q < 3 && (await p.evaluate(() => { const s = window.__pop(); if (!s) return ''; const e = document.querySelector(s); const x = e && (e.querySelector('.x,[data-close],[aria-label*=lose],.close,[data-x],[data-vcancel]') || [...e.querySelectorAll('button')].find(b => /^(✕|×|close|cancel|done|skip|got it|‹)/i.test(b.innerText.trim()))); if (x) x.click(); return s; }).catch(() => '')); q++) await S(150);
        if (await p.evaluate(() => window.__pop()).catch(() => '')) { await home(); await st.go(p, { home, S, lab }).catch(() => {}); await S(st.wait || 500); }   // it does not close by itself: start this screen again
        const after = await p.evaluate(() => window.__print()).catch(() => ''); if (after !== base) { try { await st.go(p, { home, S, lab, again: 1 }); await S(250); if (!st.fast) { const z = await p.evaluate(() => window.__print()).catch(() => ''); if (z !== base) { await home(); await st.go(p, { home, S, lab }); await S(st.wait || 500); } } } catch (e) { await home(); await st.go(p, { home, S, lab }).catch(() => {}); } base = await p.evaluate(() => window.__print()).catch(() => ''); } } }
  }
  R.links = [...links]; R.stopped = [...rec.stopped]; R.ms = Date.now() - R.ms; await ctx.close().catch(() => {}); return R;
}
/* ---------- which screens does each page have ---------- */
async function jobs(browser, L, lab, only) {
  const J = [], fs = require('fs'), files = fs.readdirSync(L.ROOT).filter(f => f.endsWith('.html')), missing = files.filter(f => !PG.skip[f] && !PG.pages.some(x => x.f === f));
  const rq = `?api=${encodeURIComponent(lab.api)}&fs=${encodeURIComponent(lab.fs)}`;
  for (const g of PG.pages) { if (!files.includes(g.f) || (only && !only.some(x => g.f.startsWith(x)))) continue; const url = '/' + g.f + (g.query || '') + (g.rider ? rq : g.phones ? `?api=${encodeURIComponent(lab.api)}` : ''), base = { name: g.n, url, init: g.init, lookOnly: g.leaves, boot: g.heavy ? 5000 : 1800 };
    if (g.owner) { J.push(...await owner(browser, L, lab, base)); continue; }
    let sc = [{ name: 'open', go: async (p, h) => { if (h.again) await h.home(); } }];
    if (g.hash) sc = g.hash.map(h => ({ name: h, fast: 0, wait: 900, go: async p => { await p.evaluate(x => { document.querySelectorAll('.sheetwrap').forEach(e => e.remove()); location.hash = x; }, h); } }));
    if (g.enter) sc = g.enter.map(([n, f]) => ({ name: n, wait: 1200, go: async (p, h) => { await h.home(); if (f) await f(p); } }));
    if (g.tabs) { const { ctx, p } = await open(browser, L, lab, { phone: 1, init: g.init }); await p.goto(lab.site + url).catch(() => {}); await S(2500); const T = await p.evaluate(s => [...document.querySelectorAll(s)].map(e => { const a = [...e.attributes].find(x => /^data-(tab|t)$/.test(x.name)); return [a.name, a.value, e.innerText.replace(/\s+/g, ' ').trim()]; }), g.tabs).catch(() => []); await ctx.close();
      if (T.length) sc = T.filter((t, i) => T.findIndex(x => x[1] === t[1]) === i).map(([a, v, n]) => ({ name: n || v, wait: 900, go: async (p, h) => { const V = p.locator(`[${a}="${v}"]:visible`); if (!(await V.count()) && !h.again) { await h.home(); } await V.first().click({ timeout: 4000 }); } })); }
    if (g.also) g.also.forEach(([n, f]) => sc.push({ name: n, wait: 700, go: f })); J.push({ ...base, screens: sc }); }
  return { J, missing };
}
/* the owner app says itself which pages it has (its own lists), so a new page is covered without editing this file */
async function owner(browser, L, lab, base) {
  const { ctx, p } = await open(browser, L, lab, { phone: 1 }); await p.goto(lab.site + '/owner.html'); await p.waitForFunction(() => window.__EV, null, { timeout: 20e3 }); await S(5000);
  const X = await p.evaluate(() => window.__EV('({t:[...new Set([].concat(["floor","sales","similar"],...Object.values(TSUB).map(L=>L.map(x=>x[0])),Object.keys(PG_N)))].filter(k=>!TABFWD[k]&&k!=="days"),n:Object.fromEntries(Object.keys(PG_N).map(k=>[k,(PG_N[k]||[])[0]]))})')); await ctx.close();
  const day = PG.day(1), src = require('fs').readFileSync(path.join(L.ROOT, 'owner.html'), 'utf8'), it = [...new Set([...src.matchAll(/ITAB==='([a-z]+)'/g)].map(m => m[1]))];
  const go = (code) => async p => { await p.evaluate(c => { document.querySelectorAll('body>.sheetwrap').forEach(e => e.remove()); window.__EV(c); window.scrollTo(0, 0); }, code); };
  const mk = (name, code, wait) => ({ name, fast: 1, wait: wait || 1800, go: go(code) }), set = x => `MODE='day';TPICK=true;${x};Q='';if(DAY!=='${day}')setDay('${day}');render()`;
  const scr = [mk('Morning (today, before bills)', `MODE='day';TPICK=true;TAB='sales';if(DAY!==bizToday())setDay(bizToday());render()`, 2500)].concat(X.t.map(k => mk((X.n[k] || k) + ' [' + k + ']', set(`TAB='${k}'`), 2200)), it.map(k => mk('Dishes › ' + k, set(`TAB='items';ITAB='${k}'`))));
  const per = [['This week', 0], ['This month', 2]].flatMap(([n, i]) => ['overview', 'items', 'money', 'cash', 'people', 'voids'].map(t => mk(n + ' › ' + t, `(()=>{const q=periodPresets()[${i}];MODE='period';PTAB='${t}';TPICK=true;loadPeriod(q[1],q[2],q[0]);render()})()`, 2600)));
  const simple = ['floor', 'days', 'buy', 'items'].map(t => mk('Simple view › ' + t, `VIEW='simple';MODE='day';TAB='${t}';if(DAY!=='${day}')setDay('${day}');render()`));
  const all = scr.concat(per), J = [], size = 5; for (let i = 0; i < all.length; i += size) J.push({ ...base, name: 'Owner app ' + (i / size + 1), owner: 1, boot: 2500, screens: all.slice(i, i + size) }); J.push({ ...base, name: 'Owner app simple', owner: 1, boot: 2500, screens: simple }); return J;
}
const hook = ctx => ctx.route('**/owner.html*', async r => { const q = await r.fetch(); r.fulfill({ response: q, body: (await q.text()).replace('window.__OWN={', 'window.__EV=x=>eval(x);window.__OWN={') }); });
module.exports = { crawl, jobs, open, hook, S };
