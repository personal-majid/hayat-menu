/* TEST ONLY. Served in place of hayat-auth.js by tests/delivery-sim.js.

   The kitchen screen (kds.html) talks to Firestore through whatever HayatAuth.start() hands it.
   Here that is a small pretend Firestore held in memory and joined to the simulation's one store:
   the same orders the customer, office and rider windows see. Nothing is sent anywhere. */
(function () {
  var S = {}, subs = [];
  var num = function (v) { return v instanceof Date ? v.getTime() : v; };
  var clone = function (x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); };
  function apply(ops) {
    var touched = {};
    ops.forEach(function (o) {
      if (o.c === 'seq') return;
      var col = S[o.c] = S[o.c] || {}; touched[o.c] = 1;
      if (o.f === '-') delete col[o.id];
      else if (o.f === '*') col[o.id] = o.v;
      else { var d = col[o.id] = col[o.id] || { id: o.id }; if (o.del) delete d[o.f]; else d[o.f] = o.v; }
    });
    subs.slice().forEach(function (s) { if (touched[s.q.c]) { try { s.cb(run(s.q)); } catch (e) { console.warn(e); } } });
  }
  function snap(c, id) { var d = (S[c] || {})[id]; return { id: id, exists: function () { return !!d; }, data: function () { return clone(d); } }; }
  function run(q) {
    if (q.t === 'doc') return snap(q.c, q.id);
    var ids = Object.keys(S[q.c] || {}).filter(function (id) {
      return q.w.every(function (w) { var x = num(S[q.c][id][w[0]]), v = num(w[2]);
        return w[1] === '>=' ? x >= v : w[1] === '<=' ? x <= v : w[1] === '>' ? x > v : w[1] === '<' ? x < v : w[1] === '==' ? x === v : true; });
    });
    var docs = ids.map(function (id) { return snap(q.c, id); });
    return { docs: docs, size: docs.length, empty: !docs.length, forEach: function (f) { docs.forEach(f); }, metadata: { fromCache: false } };
  }
  function write(q, data, merge) {
    var ops = [], d = clone(data) || {};
    if (!merge || !(S[q.c] || {})[q.id]) ops.push({ c: q.c, id: q.id, f: '*', v: Object.assign({ id: q.id }, d) });
    else Object.keys(d).forEach(function (f) { ops.push({ c: q.c, id: q.id, f: f, v: d[f] }); });
    apply(ops); window.__simPush(JSON.stringify(ops));
    return Promise.resolve();
  }
  var fs = {
    doc: function (db, c, id) { return { t: 'doc', c: c, id: String(id) }; },
    collection: function (db, c) { return { t: 'col', c: c, w: [] }; },
    where: function (f, op, v) { return [f, op, v]; },
    query: function (col) { return { t: 'col', c: col.c, w: col.w.concat([].slice.call(arguments, 1)) }; },
    onSnapshot: function (q, cb) { var s = { q: q, cb: cb }; subs.push(s); setTimeout(function () { try { cb(run(q)); } catch (e) { console.warn(e); } }, 0);
      return function () { var i = subs.indexOf(s); if (i >= 0) subs.splice(i, 1); }; },
    getDoc: function (q) { return Promise.resolve(run(q)); },
    getDocs: function (q) { return Promise.resolve(run(q)); },
    setDoc: function (q, data, opt) { return write(q, data, !!(opt && opt.merge)); },
    updateDoc: function (q, patch) { return write(q, patch, true); },
    deleteDoc: function (q) { var ops = [{ c: q.c, id: q.id, f: '-' }]; apply(ops); window.__simPush(JSON.stringify(ops)); return Promise.resolve(); },
    serverTimestamp: function () { return Date.now(); }
  };
  window.__simApply = function (json) { apply(JSON.parse(json)); };
  window.HayatAuth = {
    start: function () {
      return fetch('/__sim/state', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (m) {
        Object.keys(m).forEach(function (c) { if (c !== 'seq') S[c] = m[c]; });
        return { fs: fs, db: {}, user: { uid: 'sim-kitchen' }, role: 'kitchen', name: 'Kitchen', crewId: 'sim-kitchen' };
      });
    },
    form: function () {}, signOut: function () {}, people: function () { return Promise.resolve([]); },
    esc: function (x) { return String(x == null ? '' : x).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); }
  };
})();
