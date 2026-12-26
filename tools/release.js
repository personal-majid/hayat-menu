/* ONE command for a release.
     node tools/release.js "what changed, in plain words"        (or -F message.txt)
   1. takes a clean copy of this folder on top of what is live (edits not saved yet are saved first), so what is tested is exactly what goes out
   2. writes the number and the fingerprints (tools/stamp.js)
   3. runs every check on that copy; one red check = nothing is sent
   4. sends it, waits until the site has it, compares every changed file, and opens every page of the live site (looking only)
     --dry             steps 1 to 3
     --back[=773]      puts the release before the newest one back (or that one), under a new number
     --look            only looks at the live site
     --problems        what the pages reported from the phones in the last 7 days (fresh.js)
     --urgent="why"    staff pages while the shop is busy (12-3 PM and 6:30-11 PM in India); without it they wait
   Needs Playwright (NODE_PATH=$(npm root -g)). One release at a time: a lock file in the temp folder. */
const fs = require('fs'), os = require('os'), path = require('path'), crypto = require('crypto'), { spawn, execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..'), PLAY = /^http:\/\/127\.0\.0\.1:/.test(process.env.HAYAT_SITE || ''), SITE = PLAY ? process.env.HAYAT_SITE : 'https://personal-majid.github.io/hayat-menu/', TMP = path.join(os.tmpdir(), PLAY ? 'hayat-release-play' : 'hayat-release'), LOCK = TMP + '.lock';   // PLAY: tests/release.test.js, a pretend site on this computer
const arg = k => { const a = process.argv.find(x => x === '--' + k || x.startsWith('--' + k + '=')); return a ? (a.split('=').slice(1).join('=') || true) : null; }, T0 = Date.now(), sec = () => Math.round((Date.now() - T0) / 1000) + ' s', say = m => console.log('[' + String(sec()).padStart(5) + '] ' + m), wait = ms => new Promise(r => setTimeout(r, ms));
const git = (dir, ...a) => execFileSync('git', a, { cwd: dir, encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] }).trim(), ME = ['-c', 'user.name=Claude', '-c', 'user.email=noreply@anthropic.com'];
const STAFF = ['rider.html', 'kitchen.html', 'kds.html', 'cash.html', 'captain.html', 'clean.html', 'stock.html', 'waitlist.html'], CODE = ['tools', 'tests', 'cloudflare', 'local-service'];
const num = t => +((/const CACHE = "hayat-v(\d+)"/.exec(t) || [])[1] || 0), rd = (d, f) => fs.readFileSync(path.join(d, f), 'utf8');
let copy = null; class Stop extends Error {}

function lock() { try { const p = +fs.readFileSync(LOCK, 'utf8'); if (p && p !== process.pid) { let alive = true; try { process.kill(p, 0); } catch (e) { alive = e.code === 'EPERM'; } if (alive) throw new Stop('Another release is running (process ' + p + '). Wait for it.'); } } catch (e) { if (e instanceof Stop) throw e; } fs.writeFileSync(LOCK, String(process.pid)); }
function done(code) { try { if (copy) git(ROOT, 'worktree', 'remove', '--force', copy); } catch (e) {} try { if (+fs.readFileSync(LOCK, 'utf8') === process.pid) fs.unlinkSync(LOCK); } catch (e) {} process.exit(code); }

/* a program with its own log; answers {ok, ms, tail} */
function job(name, dir, args, ms, env) { return new Promise(go => { const t = Date.now(), log = path.join(TMP + '-logs', name.replace(/\W+/g, '_') + '.log'), o = fs.openSync(log, 'w'), c = spawn(process.execPath, args, { cwd: dir, stdio: ['ignore', o, o], detached: true, env: { ...process.env, HAYAT_RELEASE: '1', ...env } }), stop = setTimeout(() => { try { process.kill(-c.pid, 'SIGKILL'); } catch (e) {} }, ms);
  c.on('exit', (code, sig) => { clearTimeout(stop); const L = fs.readFileSync(log, 'utf8').split('\n').filter(x => x.trim()); go({ name, ok: code === 0, ms: Date.now() - t, why: sig ? 'took longer than ' + ms / 1000 + ' s' : L.filter(x => /✗|FAIL|Error|RED|BROKEN [1-9]/.test(x)).slice(0, 6).map(x => x.slice(0, 260)).join('\n      ') || L.slice(-3).join('\n      ').slice(0, 500), log }); }); }); }
async function pool(L, n) { const out = []; let i = 0; await Promise.all(Array.from({ length: n }, async () => { while (i < L.length) { const r = await L[i++](); out.push(r); say((r.ok ? '  ok   ' : '  RED  ') + r.name + '  ' + Math.round(r.ms / 1000) + ' s' + (r.ok ? '' : '\n      ' + r.why + '\n      log: ' + r.log)); } })); return out; }

/* every page opens, draws something and does not crash. live = the real site, looking only */
async function pages(base, list, live) {
  const { chromium } = require('playwright'), b = await chromium.launch(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}), bad = [], t = Date.now(); let i = 0;
  await Promise.all(Array.from({ length: 4 }, async () => { while (i < list.length) { const f = list[i++], c = await b.newContext({ viewport: { width: 390, height: 844 }, timezoneId: 'Asia/Kolkata', serviceWorkers: 'block' }), p = await c.newPage(), er = [];
    p.on('pageerror', e => { const m = String(e.message || e).split('\n')[0]; if (!/Failed to fetch|NetworkError|network-request-failed|offline|unavailable|ResizeObserver|Load failed|aborted/i.test(m)) er.push(m.slice(0, 180)); });
    await c.route('**/*', r => { const q = r.request(), h = new URL(q.url()).hostname, own = /^(localhost|127\.0\.0\.1)$/.test(h) || h === new URL(SITE).hostname; if (h === 'firestore.googleapis.com' || (q.method() !== 'GET' && !(own && !live))) return r.abort();   /* the free reads of the day belong to the shop */ return r.continue(); });
    try { const s = await p.goto(base + f, { timeout: 30e3, waitUntil: 'load' }); if (!s || !s.ok()) er.push('answer ' + (s && s.status())); await p.waitForTimeout(live ? 3500 : 3000); const n = await p.evaluate(() => (document.body ? document.body.innerText.trim().length : 0) + document.querySelectorAll('canvas,svg,img,iframe,input,video').length * 20).catch(() => 1); if (n < 20) er.push('the page is empty'); } catch (e) { if (!/ERR_ABORTED/.test(String(e.message))) er.push(String(e.message).split('\n')[0].slice(0, 160)); }
    if (er.length) bad.push(f + ': ' + [...new Set(er)].join(' | ')); await c.close(); } }));
  await b.close(); return { name: live ? 'live site: every page opens' : 'every page opens', ok: !bad.length, ms: Date.now() - t, why: bad.join('\n      '), log: '-', n: list.length };
}
const htmls = d => fs.readdirSync(d).filter(f => /\.html$/.test(f) && !/^google/.test(f)), addr = f => f === 'kds.html' ? 'kds.html?k=grill&demo' : f === 'kitchen.html' ? 'kitchen.html?demo' : f === 'go.html' ? 'go.html?look' : f;

async function checks(dir, quick) {
  if (PLAY) { const ok = !fs.existsSync(path.join(dir, 'RED')); if (process.env.HAYAT_MEANWHILE) { require('child_process').execSync(process.env.HAYAT_MEANWHILE); delete process.env.HAYAT_MEANWHILE; } return [{ name: 'pretend check', ok }]; }
  fs.rmSync(TMP + '-logs', { recursive: true, force: true }); fs.mkdirSync(TMP + '-logs', { recursive: true }); const P = 9300 + Math.floor(Math.random() * 60) * 10, off = ['-r', './tools/harness/offline-preload.cjs'];
  const srv = spawn(process.execPath, ['tools/harness/server.js', dir, String(P + 5)], { cwd: dir, stdio: 'ignore', env: { ...process.env, HARNESS_CACHE: path.join(os.tmpdir(), 'hayat-release-cache') } }); await wait(900);
  const L = [() => pages('http://localhost:' + (P + 5) + '/', htmls(dir).filter(f => f !== 'go.html').map(addr)), () => job('owner app', dir, ['tools/harness/smoke.js', '--out=' + TMP + '-logs/smoke'], 110e3, { HARNESS_CACHE: path.join(os.tmpdir(), 'hayat-release-cache2') })];
  if (!quick) L.unshift(() => job('what people do, start to end', dir, ['tools/e2e/run.js', '--flows', '--only=none', '--quick', '--workers=3', '--port=' + P, '--out=' + TMP + '-logs/flows'], 280e3)); else L.unshift(() => job('files and rules', dir, ['tools/e2e/run.js', '--rules', '--out=' + TMP + '-logs/flows'], 60e3));
  L.push(() => job('updates and weak signal', dir, ['tests/offline.test.js'], 90e3)); if (!quick) L.push(...[['counter', 'counter'], ['staff sign-in', 'login'], ['counter to kitchen', 'pos-flow']].map(([n, f]) => () => job(n, dir, [...off, 'tests/' + f + '.test.js'], 110e3)));
  const R = await pool(L, quick ? 3 : 2); srv.kill(); return R;
}

/* the clean copy: one commit on top of what is live */
function prepare(msg) {
  git(ROOT, 'fetch', '-q', 'origin', 'main'); const live = git(ROOT, 'rev-parse', 'origin/main');
  if (git(ROOT, 'status', '--porcelain')) { if (!msg) throw new Stop('Say what changed: node tools/release.js "…"'); git(ROOT, 'add', '-A'); execFileSync('git', [...ME, 'commit', '-q', '-F', '-'], { cwd: ROOT, input: msg }); }
  const head = git(ROOT, 'rev-parse', 'HEAD'); if (head === live) throw new Stop('Nothing new here: the site already has this.'); if (!msg) msg = git(ROOT, 'log', '-1', '--format=%B').replace(/^v\d+ /, '');
  fresh(head); if (git(copy, 'merge-base', head, live) !== live) try { execFileSync('git', [...ME, 'rebase', '-q', 'origin/main'], { cwd: copy, stdio: 'pipe' }); } catch (e) { try { git(copy, 'rebase', '--abort'); } catch (x) {} throw new Stop('Somebody else changed the same lines meanwhile. Join them first (git pull --rebase), then run this again.\n' + String(e.stderr || '').slice(0, 400)); }
  git(copy, 'reset', '-q', '--soft', live); return { live, msg };
}
function fresh(at) { copy = TMP + '-' + process.pid; try { git(ROOT, 'worktree', 'remove', '--force', copy); } catch (e) {} git(ROOT, 'worktree', 'add', '-q', '--detach', copy, at); }
function number(msg) { const on = f => { try { return git(copy, 'show', 'origin/main:' + f); } catch (e) { return ''; } }, v0 = num(on('sw.js')), v = v0 + 1, r = require(path.join(copy, 'tools/stamp.js')).stamp(copy, v, on); git(copy, 'add', '-A'); execFileSync('git', [...ME, 'commit', '-q', '-F', '-'], { cwd: copy, input: 'v' + v + ' ' + msg.replace(/^v\d+ /, '') }); return { v, pages: Object.keys(r.pages).filter(p => r.pages[p][1] === v) }; }

async function send(v, live) {
  try { execFileSync('git', ['push', '-q', 'origin', 'HEAD:main'], { cwd: copy, stdio: 'pipe' }); } catch (e) { if (/rejected|fetch first|non-fast-forward/.test(String(e.stderr))) return false; throw new Stop('The site did not take it: ' + String(e.stderr).slice(0, 300)); }
  say('sent. Waiting for the site…'); const get = async f => { const r = await fetch(SITE + f + '?x=' + Date.now() + Math.random(), { cache: 'no-store' }); return r.ok ? Buffer.from(await r.arrayBuffer()) : Buffer.alloc(0); }; let on = 0; for (let i = 0; i < 90 && on < v; i++) { await wait(PLAY ? 200 : 4000); on = await get('versions.json').then(b => JSON.parse(b).v || 0).catch(() => 0) /* no answer yet, or half of one: wait on */; } if (on < v) throw new Stop('The site still shows v' + on + ' after 6 minutes. Look at the Pages build on GitHub.');
  const F = git(copy, 'diff', '--name-only', live, 'HEAD').split('\n').filter(f => f && !CODE.includes(f.split('/')[0]) && !/^\./.test(f) && fs.existsSync(path.join(copy, f))); let left = F; for (let n = 0; n < 8 && left.length; n++) { if (n) await wait(4000); const bad = []; for (let i = 0; i < left.length; i += 8) await Promise.all(left.slice(i, i + 8).map(async f => { const b = await get(f).catch(() => Buffer.alloc(0)); if (!b.equals(fs.readFileSync(path.join(copy, f)))) bad.push(f); })); left = bad; }
  if (left.length) throw new Stop('v' + v + ' is on the site, but these files are not the tested ones: ' + left.join(', ')); say('live: v' + v + ', ' + F.length + ' changed files on the site are exactly the tested ones'); return true;
}
/* this folder follows to the commit that went out; edits made meanwhile are never touched */
function follow() { const p = git(copy, 'rev-parse', 'HEAD'); git(ROOT, 'fetch', '-q', 'origin', 'main'); try { git(ROOT, 'reset', '-q', '--keep', p); } catch (e) { say('This folder has newer edits, so it stays as it is. When ready: git stash; git reset --keep origin/main; git stash pop'); } }
async function look() { const r = await pages(SITE, htmls(copy || ROOT).filter(f => f !== 'go.html').map(addr), true); say((r.ok ? 'live site: all ' + r.n + ' pages open' : 'LIVE SITE HAS A PROBLEM:\n      ' + r.why)); return r.ok; }
const clock = () => { if (PLAY) return +process.env.HAYAT_HOUR || 4; const d = new Date(Date.now() + 5.5 * 3600e3); return d.getUTCHours() + d.getUTCMinutes() / 60; }, rush = () => { const h = clock(); return h >= 12 && h < 15 || h >= 18.5 && h < 23; };

async function main() {
  const F = process.argv.indexOf('-F'), msg = F > 0 ? fs.readFileSync(process.argv[F + 1], 'utf8').trim() : process.argv.slice(2).filter(a => !a.startsWith('--')).join(' ').trim();
  if (arg('problems')) return problems(); if (arg('look')) return done(await look() ? 0 : 1);
  lock(); const back = arg('back');
  for (let go = 0; go < 3; go++) {
    let live, m, quick = false;
    if (back) { git(ROOT, 'fetch', '-q', 'origin', 'main'); live = git(ROOT, 'rev-parse', 'origin/main'); const R = git(ROOT, 'log', 'origin/main', '-300', '--format=%H %s').split('\n').map(l => /^(\w+) v(\d+) (.*)$/.exec(l)).filter(Boolean).map(x => ({ c: x[1], v: +x[2], s: x[3] })), to = back === true ? R.find(x => x.v < R[0].v) : R.find(x => x.v === +back); if (!to) throw new Stop('That version is not in the history of this copy.');
      say('going back to v' + to.v + ': ' + to.s.slice(0, 90)); fresh('origin/main'); const D = git(copy, 'diff', '--name-status', '--no-renames', to.c, 'HEAD', '--', '.', ...CODE.map(x => ':!' + x)).split('\n').filter(Boolean).map(l => l.split('\t')); D.forEach(([k, f]) => k === 'A' ? git(copy, 'rm', '-q', '-f', f) : git(copy, 'checkout', to.c, '--', f)); m = 'back to v' + to.v + (msg ? ': ' + msg : ''); quick = true;
      if (!/\/\*pages\*\//.test(rd(copy, 'sw.js'))) for (const f of ['sw.js', 'fresh.js']) git(copy, 'checkout', 'origin/main', '--', f); }   // older than the fingerprints: the updater of today stays, or phones could not follow
    else ({ live, msg: m } = prepare(msg));
    if (git(copy, 'diff', '--name-only', live).split('\n').filter(Boolean).every(f => CODE.includes(f.split('/')[0]) || f[0] === '.')) {   // only tools and tests: nothing changes on any phone, so no new number
      git(copy, 'add', '-A'); execFileSync('git', [...ME, 'commit', '-q', '-F', '-'], { cwd: copy, input: m }); const R = await checks(copy, true), red = R.filter(r => !r.ok); if (red.length) throw new Stop('Nothing was sent. Red: ' + red.map(r => r.name).join(', ')); if (arg('dry')) { say('dry run: nothing was sent'); return done(0); }
      try { git(copy, 'push', '-q', 'origin', 'HEAD:main'); } catch (e) { if (/rejected|fetch first|non-fast-forward/.test(String(e.stderr)) && !/workflow/.test(String(e.stderr))) continue; throw new Stop('GitHub did not take it: ' + String(e.stderr).slice(0, 400)); } follow(); say('DONE. Only tools changed: no new version for the phones'); return done(0); }
    const { v, pages: P } = number(m), staff = P.filter(p => STAFF.includes(p)); say('v' + v + ' · pages that change: ' + (P.join(', ') || 'none'));
    if (staff.length && rush() && !arg('urgent') && !back && !arg('dry')) throw new Stop('The shop is busy now and this changes ' + staff.join(', ') + '. Send it after 3 PM or 11 PM (India), or say why it cannot wait: --urgent="…"');
    const R = await checks(copy, quick), red = R.filter(r => !r.ok); if (red.length) throw new Stop('Nothing was sent. Red: ' + red.map(r => r.name).join(', ')); say('all ' + R.length + ' checks are green'); if (arg('dry')) { say('dry run: nothing was sent'); return done(0); }
    if (await send(v, live)) { follow(); const ok = await look(); say(ok ? 'DONE. v' + v + ' is live and every page opens. To take it back: node tools/release.js --back' : 'v' + v + ' is live but a page has a problem. To take it back: node tools/release.js --back'); return done(ok ? 0 : 1); }
    say('somebody else released meanwhile: starting again on top of it');
  }
  throw new Stop('Three times somebody else was faster. Try again in a few minutes.');
}
async function problems() {
  const C = rd(ROOT, 'config.js'), P = /projectId["']?\s*:\s*["']([^"']+)/.exec(C)[1], K = /apiKey["']?\s*:\s*["']([^"']+)/.exec(C)[1], r = await fetch(`https://firestore.googleapis.com/v1/projects/${P}/databases/(default)/documents:runQuery?key=${K}`, { method: 'POST', body: JSON.stringify({ structuredQuery: { from: [{ collectionId: 'page_problems' }], where: { fieldFilter: { field: { fieldPath: 'at' }, op: 'GREATER_THAN', value: { integerValue: String(Date.now() - 7 * 864e5) } } }, orderBy: [{ field: { fieldPath: 'at' }, direction: 'DESCENDING' }], limit: 300 } }) }), j = await r.json(), G = {};
  (Array.isArray(j) ? j : []).filter(x => x.document).forEach(x => { const f = x.document.fields, s = k => f[k] ? f[k].stringValue || f[k].integerValue || '' : '', k = s('page') + ' v' + s('v') + ' | ' + s('msg') + ' | ' + s('where'); (G[k] = G[k] || { n: 0, at: +s('at'), ph: new Set() }).n++; G[k].ph.add(s('phone')); });
  const L = Object.entries(G); console.log(L.length ? L.map(([k, g]) => g.n + ' x  ' + new Date(g.at + 5.5 * 3600e3).toISOString().slice(5, 16).replace('T', ' ') + '  ' + k + '  [' + [...g.ph].join('; ') + ']').join('\n') : 'No page reported a problem in the last 7 days.');
}
main().catch(e => { console.log(e instanceof Stop ? '\nSTOPPED. ' + e.message : e); done(1); });
process.on('SIGINT', () => done(130)); process.on('SIGTERM', () => done(143));
