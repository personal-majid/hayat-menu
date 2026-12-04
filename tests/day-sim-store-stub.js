/* TEST ONLY. Served in place of hayat-auth.js by tests/day-sim.js.

   The captain app (captain.html) talks to Firestore through whatever HayatAuth.start() hands it.
   Here that is a small pretend Firestore held in memory. Every window of the simulation holds a copy;
   tests/day-sim.js plays the cloud and passes each write on to the other windows.
   Nothing is sent anywhere - there is no Firebase in this file at all. */
(function () {
  var S = {}, subs = [];
  var num = function (v) { return v instanceof Date ? v.getTime() : v; };
  var clone = function (x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); };
  var rid = function () { return Math.random().toString(36).slice(2, 12) + Date.now().toString(36).slice(-4); };
  /* the two things the real Firestore refuses, so the app is held to the same rules here */
  function refuse(v, inArr) {
    if (v === undefined) throw new Error('Unsupported field value: undefined');
    if (Array.isArray(v)) { if (inArr) throw new Error('Nested arrays are not supported'); v.forEach(function (x) { refuse(x, true); }); }
    else if (v && typeof v === 'object' && !(v instanceof Date)) Object.keys(v).forEach(function (k) { refuse(v[k], false); });
  }
  function apply(ops) {
    var touched = {};
    ops.forEach(function (o) {
      var col = S[o.c] = S[o.c] || {}; (touched[o.c] = touched[o.c] || {})[o.id] = 1;
      if (o.f === '-') delete col[o.id];
      else if (o.f === '*') col[o.id] = o.v;
      else { var d = col[o.id] = col[o.id] || {}; if (o.del) delete d[o.f]; else d[o.f] = o.v; }
    });
    subs.slice().forEach(function (s) {
      var t = touched[s.q.c]; if (!t || (s.q.t === 'doc' && !t[s.q.id])) return;
      try { s.cb(run(s.q)); } catch (e) { console.warn('sim store listener', e); }
    });
  }
  function snap(c, id) { var d = (S[c] || {})[id]; return { id: id, ref: { t: 'doc', c: c, id: id }, exists: function () { return !!d; }, data: function () { return clone(d); } }; }
  function run(q) {
    if (q.t === 'doc') return snap(q.c, q.id);
    var ids = Object.keys(S[q.c] || {}).filter(function (id) {
      return q.w.every(function (w) { var x = num(S[q.c][id][w[0]]), v = num(w[2]);
        if (x === undefined || x === null) return false;
        return w[1] === '>=' ? x >= v : w[1] === '<=' ? x <= v : w[1] === '>' ? x > v : w[1] === '<' ? x < v : w[1] === '==' ? x === v : w[1] === '!=' ? x !== v : true; });
    });
    var docs = ids.map(function (id) { return snap(q.c, id); });
    return { docs: docs, size: docs.length, empty: !docs.length, forEach: function (f) { docs.forEach(f); }, metadata: { fromCache: false } };
  }
  /* one write, as field-by-field steps the other windows can replay */
  function steps(q, data, merge) {
    var d = clone(data) || {}; refuse(d, false);
    if (!merge || !(S[q.c] || {})[q.id]) return [{ c: q.c, id: q.id, f: '*', v: d }];
    return Object.keys(d).map(function (f) { return { c: q.c, id: q.id, f: f, v: d[f] }; });
  }
  function commit(ops) { if (!ops.length) return; apply(ops); try { window.__simPush(JSON.stringify(ops)); } catch (e) {} }
  var chain = Promise.resolve();   /* transactions run one at a time */
  var fs = {
    doc: function (db, c, id) { return { t: 'doc', c: c, id: String(id) }; },
    collection: function (db, c) { return { t: 'col', c: c, w: [] }; },
    where: function (f, op, v) { return [f, op, v]; },
    query: function (col) { return { t: 'col', c: col.c, w: col.w.concat([].slice.call(arguments, 1)) }; },
    onSnapshot: function (q, cb) { var s = { q: q, cb: cb }; subs.push(s); setTimeout(function () { if (subs.indexOf(s) < 0) return; try { cb(run(q)); } catch (e) { console.warn('sim store listener', e); } }, 0);
      return function () { var i = subs.indexOf(s); if (i >= 0) subs.splice(i, 1); }; },
    getDoc: function (q) { return Promise.resolve(run(q)); },
    getDocs: function (q) { return Promise.resolve(run(q)); },
    setDoc: function (q, data, opt) { try { commit(steps(q, data, !!(opt && opt.merge))); } catch (e) { return Promise.reject(e); } return Promise.resolve(); },
    updateDoc: function (q, patch) { if (!(S[q.c] || {})[q.id]) return Promise.reject(new Error('No document to update: ' + q.c + '/' + q.id));
      try { commit(steps(q, patch, true)); } catch (e) { return Promise.reject(e); } return Promise.resolve(); },
    addDoc: function (col, data) { var q = { t: 'doc', c: col.c, id: rid() }; try { commit(steps(q, data, false)); } catch (e) { return Promise.reject(e); } return Promise.resolve(q); },
    deleteDoc: function (q) { commit([{ c: q.c, id: q.id, f: '-' }]); return Promise.resolve(); },
    runTransaction: function (db, fn) {
      var job = chain.then(function () {
        var buf = [];
        var tx = {
          get: function (q) { return Promise.resolve(run(q)); },
          set: function (q, d, opt) { buf.push(['set', q, d, !!(opt && opt.merge)]); return tx; },
          update: function (q, d) { buf.push(['upd', q, d]); return tx; },
          delete: function (q) { buf.push(['del', q]); return tx; }
        };
        return Promise.resolve(fn(tx)).then(function (res) {
          var ops = [];
          buf.forEach(function (b) {
            if (b[0] === 'del') { ops.push({ c: b[1].c, id: b[1].id, f: '-' }); return; }
            if (b[0] === 'upd' && !(S[b[1].c] || {})[b[1].id] && !ops.some(function (o) { return o.c === b[1].c && o.id === b[1].id && o.f === '*'; })) throw new Error('No document to update: ' + b[1].c + '/' + b[1].id);
            /* a set followed by an update of the same new doc in one transaction: fold into the set */
            var first = ops.filter(function (o) { return o.c === b[1].c && o.id === b[1].id && o.f === '*'; })[0];
            if (first && (b[0] === 'upd' || b[3])) { var d = clone(b[2]) || {}; refuse(d, false); Object.keys(d).forEach(function (k) { first.v[k] = d[k]; }); return; }
            steps(b[1], b[2], b[0] === 'upd' || b[3]).forEach(function (o) { ops.push(o); });
          });
          commit(ops); return res;
        });
      });
      chain = job.then(function () {}, function () {});
      return job;
    },
    serverTimestamp: function () { return Date.now(); }
  };
  window.__simApply = function (json) { apply(JSON.parse(json)); };
  window.__simStore = function () { return S; };

  function uid() { var u = null; try { u = localStorage.getItem('daysim-uid'); } catch (e) {} if (!u) { u = 'sim-' + rid(); try { localStorage.setItem('daysim-uid', u); } catch (e) {} } return u; }
  var esc = function (x) { return String(x == null ? '' : x).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  window.HayatAuth = {
    start: function () {
      return fetch('/__sim/state', { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (m) {
        Object.keys(m).forEach(function (c) { S[c] = m[c]; });
        var u = uid(), st = (S.staff || {})[u] || null;
        var ctx = { fs: fs, db: {}, auth: {}, user: { uid: u }, role: st ? st.role || null : null, name: st ? st.name || st.crew || '' : '', crewId: st ? st.crew || '' : '', V: 'sim' };
        ctx.au = { signOut: function () { try { localStorage.removeItem('daysim-uid'); } catch (e) {} return Promise.resolve(); } };   /* a new pretend phone identity, as the real sign-out gives */
        return ctx;
      });
    },
    people: function () { return Promise.resolve((((S.crew || {})._list || {}).people) || []); },
    form: function (el) { el.innerHTML = '<div style="padding:24px;text-align:center">Simulation: sign-in is not needed here.</div>'; },
    signOut: function () { try { localStorage.removeItem('daysim-uid'); } catch (e) {} location.reload(); },
    esc: esc
  };
})();
