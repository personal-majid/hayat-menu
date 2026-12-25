/* Fingerprints: which version is this phone really running?
   26 Dec: a page that had updated itself still ran the old script for up to 10 minutes (GitHub lets a browser keep every file that long) and believed it
   was new. So every page now asks for its scripts and styles by their CONTENT (rider-till.js?v=1a2b3c4d): another content is another address, and a
   page can never run the script of another version.
     <meta name="hayat-v" content="fingerprint of this page" data-v="776">   data-v = the version in which this page last changed
     versions.json                                                           all pages with both: fresh.js on the phone compares
     sw.js                                                                   the number, the pages and the files kept for weak signal
   Written by tools/release.js. By hand: node tools/stamp.js <number> [folder]
   node tools/stamp.js --check = is every fingerprint right?      node tools/stamp.js --repair = put wrong ones right, under the next number (.github/workflows/fingerprints.yml) */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const h8 = b => crypto.createHash('sha256').update(b).digest('hex').slice(0, 8);
const NOT = /^(sw|firebase-messaging-sw)\.js$|^(collector|vendor)\//;                    // these are asked for by plain name on purpose
const META = /<meta name="hayat-v" content="([0-9a-f]{8})" data-v="(\d+)">/;
function stamp(ROOT, ver, live, dry) {   // live(file) = the text that is on the site now: a page that differs from it gets this number
  const at = f => path.join(ROOT, f), has = f => fs.existsSync(at(f)) && fs.statSync(at(f)).isFile(), rd = f => fs.readFileSync(at(f), 'utf8'), changed = [], wr = (f, t) => { if (!has(f) || rd(f) !== t) { if (!dry) fs.writeFileSync(at(f), t); changed.push(f); } };
  const top = fs.readdirSync(ROOT).filter(f => fs.statSync(at(f)).isFile()), H = {}, sum = f => H[f] || (H[f] = h8(fs.readFileSync(at(f))));
  /* 1. scripts that load another script of ours (planner.js -> planner3d.js -> planner-models.js): the innermost first */
  const IMP = /(\bimport\(|\bfrom )(['"])\.\/([\w-]+\.js)(?:\?v=[0-9a-f]{8})?\2/g, seen = {};
  const inner = f => { if (seen[f]) return; seen[f] = 1; const t = rd(f), n = t.replace(IMP, (m, a, q, x) => { if (x === f || !has(x) || NOT.test(x)) return m; inner(x); return a + q + './' + x + '?v=' + sum(x) + q; }); if (n !== t) { wr(f, n); delete H[f]; } };
  top.filter(f => /\.js$/.test(f) && !NOT.test(f)).forEach(inner);
  /* 2. pages: tags, and lists marked with a leading comment: [the word files between slashes and stars] ["a.js", "b.js"] */
  const one = (m, a, x, z) => { const f = x.replace(/^\.\//, ''); return NOT.test(f) || !has(f) ? m : a + x + '?v=' + sum(f) + z; }, pages = {}, uses = {};
  top.filter(f => /\.html$/.test(f) && /<head/i.test(rd(f))).forEach(f => {
    const was = META.exec(live ? live(f) || '' : rd(f)); let t = rd(f).replace(META, '');
    t = t.replace(/(<(?:script|link)\b[^>]*?\b(?:src|href)=")((?:\.\/)?(?:[\w-]+\/)*[\w.-]+\.(?:js|css))(?:\?v=[0-9a-f]{8})?(")/g, one)
      .replace(/\/\*files\*\/\s*\[[^\]]*\]/g, L => L.replace(/(")((?:[\w-]+\/)*[\w.-]+\.(?:js|css))(?:\?v=[0-9a-f]{8})?(")/g, one));
    const fp = h8(t), n = was && was[1] === fp ? +was[2] : ver, tag = `<meta name="hayat-v" content="${fp}" data-v="${n}">`;
    wr(f, /<meta charset=[^>]+>/i.test(t) ? t.replace(/<meta charset=[^>]+>/i, m => m + tag) : t.replace(/<head[^>]*>/i, m => m + tag));
    pages[f] = [fp, n]; uses[f] = [...new Set([...t.matchAll(/["']((?:\.\/)?(?:[\w-]+\/)*[\w.-]+\.(?:js|css)\?v=[0-9a-f]{8})["']/g)].map(m => './' + m[1].replace(/^\.\//, '')))]; });
  /* 3. sw.js: the number, and for every page it may keep: the fingerprint and exactly the scripts and styles that page asks for */
  const sw = rd('sw.js'), RE = /\/\*pages\*\/ const PAGES = (\{[^}]*\})/, P = {};
  const deep = (x, S) => { if (S.has(x)) return; S.add(x); if (/\.js\?/.test(x)) for (const m of rd(x.slice(2).split('?')[0]).matchAll(/(?:\bimport\(|\bfrom )['"](\.\/[\w-]+\.js\?v=[0-9a-f]{8})['"]/g)) deep(m[1], S); };
  Object.keys(JSON.parse((RE.exec(sw) || [])[1] || '{}')).forEach(u => { const f = u === './' ? 'index.html' : u.slice(2); if (!pages[f]) return; const S = new Set(); uses[f].forEach(x => deep(x, S)); P[u] = [pages[f][0], ...[...S].sort()]; });
  wr('sw.js', sw.replace(/const CACHE = "hayat-v\d+"/, `const CACHE = "hayat-v${ver}"`).replace(RE, '/*pages*/ const PAGES = ' + JSON.stringify(P)));
  const J = has('versions.json') ? JSON.parse(rd('versions.json')) : {}; if (J.v !== ver || JSON.stringify(J.p) !== JSON.stringify(pages)) wr('versions.json', JSON.stringify({ v: ver, t: Math.floor(Date.now() / 1000), p: pages }) + '\n');
  return { changed, pages };
}
const now = R => { const f = path.join(R, 'versions.json'); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')).v : 0; }, check = R => stamp(R, now(R), null, true).changed;
module.exports = { stamp, check, META, h8 };
if (require.main === module && /^--(check|repair)$/.test(process.argv[2])) { const R = path.join(__dirname, '..'), bad = check(R), c = +(/hayat-v(\d+)/.exec(fs.readFileSync(path.join(R, 'sw.js'), 'utf8')) || [])[1]; if (!bad.length) { console.log('every fingerprint is right (v' + now(R) + ')'); process.exit(0); } console.log('not right: ' + bad.join(', ')); if (process.argv[2] === '--check') process.exit(1); const v = Math.max(now(R), c) + 1; stamp(R, v); const left = check(R); console.log(left.length ? 'STILL NOT RIGHT: ' + left.join(', ') : 'repaired as v' + v); process.exit(left.length ? 1 : 0); }
else if (require.main === module) { const v = +process.argv[2]; if (!v) { console.error('node tools/stamp.js <number> [folder]'); process.exit(2); } const r = stamp(path.resolve(process.argv[3] || path.join(__dirname, '..')), v); console.log('v' + v + ': wrote ' + r.changed.length + ' files; pages changed in this version: ' + (Object.keys(r.pages).filter(p => r.pages[p][1] === v).join(', ') || 'none')); }
