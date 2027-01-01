/* Hayat menu — offline cache. CACHE and the content of PAGES are written by tools/release.js: never by hand. */
const CACHE = "hayat-v888";
/*pages*/ const PAGES = {"./":["9443060f","./app.css?v=02c453b1","./assets/icons.js?v=c758470c","./assets/qr.js?v=73c64f6d","./call.js?v=ea8c3539","./config.js?v=49eaca31","./db-count.js?v=fb8ca4bd","./fresh.js?v=62fb91a6","./lang.js?v=0701ead8","./menu-data.js?v=4ad26cf5","./nav.js?v=cce8fddd","./premium.css?v=59009725","./shop.js?v=3c126bf0"],"./index.html":["9443060f","./app.css?v=02c453b1","./assets/icons.js?v=c758470c","./assets/qr.js?v=73c64f6d","./call.js?v=ea8c3539","./config.js?v=49eaca31","./db-count.js?v=fb8ca4bd","./fresh.js?v=62fb91a6","./lang.js?v=0701ead8","./menu-data.js?v=4ad26cf5","./nav.js?v=cce8fddd","./premium.css?v=59009725","./shop.js?v=3c126bf0"],"./rider.html":["cc387d2c","./app.css?v=02c453b1","./ask.js?v=94fcb5fc","./assets/qr.js?v=73c64f6d","./call.js?v=ea8c3539","./config.js?v=49eaca31","./day-video.js?v=d7fd0491","./db-count.js?v=fb8ca4bd","./fresh.js?v=62fb91a6","./look.css?v=18459a7d","./nav.js?v=cce8fddd","./order-kind.js?v=0ef21b69","./places.js?v=f7aa3c58","./premium.css?v=59009725","./rider-till.js?v=c1fb1516","./shop.js?v=3c126bf0"],"./captain.html":["611e3f06","./ask.js?v=94fcb5fc","./assets/qr.js?v=73c64f6d","./captain.js?v=46d1c8cc","./config.js?v=49eaca31","./db-count.js?v=fb8ca4bd","./fresh.js?v=62fb91a6","./hayat-auth.js?v=3f4fcacb","./kitchen-orders.js?v=fe43d976","./menu-data.js?v=4ad26cf5","./nav.js?v=cce8fddd"],"./setup.html":["d055bd03","./ask.js?v=94fcb5fc","./assets/qr.js?v=73c64f6d","./captain.js?v=46d1c8cc","./config.js?v=49eaca31","./db-count.js?v=fb8ca4bd","./fresh.js?v=62fb91a6","./hayat-auth.js?v=3f4fcacb","./kitchen-orders.js?v=fe43d976","./menu-data.js?v=4ad26cf5","./nav.js?v=cce8fddd"],"./stock.html":["68bea450","./config.js?v=49eaca31","./db-count.js?v=fb8ca4bd","./fresh.js?v=62fb91a6","./hayat-auth.js?v=3f4fcacb","./nav.js?v=cce8fddd","./stock-read.js?v=54232fb4"],"./kitchen.html":["721ce13e","./ask.js?v=94fcb5fc","./bars.js?v=1a8115d3","./config.js?v=49eaca31","./db-count.js?v=fb8ca4bd","./fresh.js?v=62fb91a6","./hayat-auth.js?v=3f4fcacb","./hayat-ui.js?v=0a5b58f4","./kitchen-orders.js?v=fe43d976","./kitchen-seed.js?v=639822ce","./nav.js?v=cce8fddd","./stock-read.js?v=54232fb4"],"./cash.html":["66e46ddf","./bill-audit.js?v=5ffda99f","./config.js?v=49eaca31","./day-close.js?v=c9b67868","./day-money.js?v=f8fb45f7","./db-count.js?v=fb8ca4bd","./fresh.js?v=62fb91a6","./hayat-auth.js?v=3f4fcacb","./hayat-ui.js?v=0a5b58f4","./money-out.js?v=06aa48c9","./money-pots.js?v=5485a036","./nav.js?v=cce8fddd","./night-check.js?v=a5b49b75","./order-kind.js?v=0ef21b69","./pay-match.js?v=35e8f553","./share-pic.js?v=60581bbc","./spend-next.js?v=a76a93b7"],"./today.html":["71e799d4","./config.js?v=49eaca31","./day-money.js?v=f8fb45f7","./db-count.js?v=fb8ca4bd","./fresh.js?v=62fb91a6","./hayat-auth.js?v=3f4fcacb","./money-out.js?v=06aa48c9","./nav.js?v=cce8fddd","./order-kind.js?v=0ef21b69","./pay-match.js?v=35e8f553","./spend-next.js?v=a76a93b7","./watch-now.js?v=e6096abc"],"./planner.html":["8265f9cc","./config.js?v=49eaca31","./db-count.js?v=fb8ca4bd","./hayat-auth.js?v=3f4fcacb","./nav.js?v=cce8fddd","./planner-models.js?v=e9937229","./planner-sketch.js?v=711022bc","./planner.js?v=0a8176ec","./planner3d.js?v=0b6b00a5"],"./site3d.html":["225bdbfc"],"./hub.html":["0bfc6e80","./assets/qr.js?v=73c64f6d","./config.js?v=49eaca31","./db-count.js?v=fb8ca4bd","./fresh.js?v=62fb91a6","./hayat-auth.js?v=3f4fcacb","./nav.js?v=cce8fddd"],"./print.html":["eb73b00d","./config.js?v=49eaca31"],"./owner.html":["75ec9071","./ask.js?v=94fcb5fc","./assets/qr.js?v=73c64f6d","./bill-audit.js?v=5ffda99f","./business.js?v=f67c9cf9","./call-history.js?v=e3942950","./call-orders.js?v=ad421c3c","./chicken-plan.js?v=3697a0b5","./config.js?v=49eaca31","./crm.js?v=71cc9c13","./cust-cards.js?v=14a37ff8","./cust-info.js?v=fe415b37","./day-close.js?v=c9b67868","./day-video.js?v=d7fd0491","./db-count.js?v=fb8ca4bd","./flow-card.js?v=9566ea26","./fresh.js?v=62fb91a6","./gender-mix.js?v=deaa59a4","./hayat-auth.js?v=3f4fcacb","./hayat-ui.js?v=0a5b58f4","./kitchen-use.js?v=3bca00fc","./money-out.js?v=06aa48c9","./money-pots.js?v=5485a036","./nav.js?v=cce8fddd","./night-check.js?v=a5b49b75","./no-bill.js?v=426a71a0","./order-kind.js?v=0ef21b69","./owner-sample.js?v=2787d11c","./owner-ux.js?v=c8cf54fe","./pay-match.js?v=35e8f553","./places.js?v=f7aa3c58","./share-pic.js?v=60581bbc","./spend-next.js?v=a76a93b7","./used-bought.js?v=35c7aaa9","./watch-now.js?v=e6096abc","./why-day.js?v=b70f68ee"],"./dbq.html":["e5b7f97f"],"./kds.html":["a632dffd","./ask.js?v=94fcb5fc","./config.js?v=49eaca31","./db-count.js?v=fb8ca4bd","./fresh.js?v=62fb91a6","./hayat-auth.js?v=3f4fcacb","./hayat-clean.js?v=47873f28","./kitchen-orders.js?v=fe43d976","./look.css?v=18459a7d","./nav.js?v=cce8fddd"],"./clean.html":["3139da2c","./ask.js?v=94fcb5fc","./assets/qr.js?v=73c64f6d","./config.js?v=49eaca31","./db-count.js?v=fb8ca4bd","./fresh.js?v=62fb91a6","./hayat-auth.js?v=3f4fcacb","./hayat-clean.js?v=47873f28","./nav.js?v=cce8fddd"],"./waitlist.html":["36bbc3df","./ask.js?v=94fcb5fc","./config.js?v=49eaca31","./db-count.js?v=fb8ca4bd","./fresh.js?v=62fb91a6","./hayat-auth.js?v=3f4fcacb","./nav.js?v=cce8fddd"],"./sim.html":["95a57fa2","./config.js?v=49eaca31","./nav.js?v=cce8fddd"],"./phones.html":["33ad0b52","./ask.js?v=94fcb5fc","./bars.js?v=1a8115d3","./fresh.js?v=62fb91a6","./missed.js?v=0c9d006e","./msg-filter.js?v=1811cc21","./nav.js?v=cce8fddd","./talk-tools.js?v=5c45dde0","./who.js?v=588b91c0"]};   // page -> its fingerprint, then every script and style it asks for. A new page that must open without signal: add its name here
const OTHER = ["./rider.webmanifest", "./kitchen.webmanifest", "./today.webmanifest", "./captain.webmanifest", "./assets/logo.png", "./assets/mark.png", "./assets/icon-192.png", "./assets/icon-512.png", "./manifest.webmanifest", "./fonts/cormorant-600.woff2", "./fonts/cormorant-700.woff2", "./fonts/cormorant-500i.woff2", "./fonts/manrope-400.woff2", "./fonts/manrope-600.woff2", "./fonts/manrope-800.woff2", "./fonts/noto-malayalam-400.woff2"];   // pictures, fonts, app names
const USED = "hayat-used";

/* v776: a phone keeps only the pages it uses. Before, every guest of the website downloaded the owner app, the kitchen and the planner in the background,
   and every release fetched all 61 files again on the staff's own data. Now a new version takes from the phone what has not changed. */
async function mine() {
  const root = self.registration.scope, on = new Set(), add = url => { const p = "./" + url.split(/[?#]/)[0].slice(root.length).replace("_used/", ""); if (PAGES[p]) on.add(p); };
  for (const r of await (await caches.open(USED)).keys()) add(r.url);
  for (const c of await self.clients.matchAll({ type: "window", includeUncontrolled: true })) add(c.url);
  const all = new Set(OTHER); on.forEach(p => { all.add(p); PAGES[p].slice(1).forEach(f => all.add(f)); }); return [...all];
}
function used(url) { const p = "./" + url.split(/[?#]/)[0].slice(self.registration.scope.length); if (PAGES[p]) caches.open(USED).then(async c => { const m = "./_used" + p.slice(1); if (!(await c.match(m))) await c.put(m, new Response("")); }).catch(() => {}); }   // under an address of its own: a search over all stores must never find this empty mark in place of the page
/* A script is kept only when its content is the one its address names: in the first seconds after a release the site can still hand out the old file. */
const named = u => (/[?&]v=([0-9a-f]{8})$/.exec(u) || [])[1];
async function right(res, v) { const h = new Uint8Array(await crypto.subtle.digest("SHA-256", await res.clone().arrayBuffer())); return Array.from(h.slice(0, 4), b => b.toString(16).padStart(2, "0")).join("") === v; }
async function keep(c, u) {
  const v = named(u), old = /\.webmanifest$/.test(u) ? null : await caches.match(u);
  if (old && (!PAGES[u] || (await old.clone().text()).includes('name="hayat-v" content="' + PAGES[u][0] + '"'))) return c.put(u, old);
  const res = await fetch(new Request(u, { cache: "reload" }));   // "reload": never from the browser's own 10-minute copy
  if (!res.ok || (v && !(await right(res, v)))) throw new Error("not kept: " + u);
  return c.put(u, res);
}

self.addEventListener("install", e => {
  e.waitUntil((async () => { const c = await caches.open(CACHE), L = await mine(); await Promise.allSettled(L.map(u => keep(c, u))); await self.skipWaiting(); })());   // v347: one missing file does not block the whole update
});

self.addEventListener("activate", e => {
  e.waitUntil((async () => {
    const c = await caches.open(CACHE), had = (await caches.keys()).filter(k => k !== CACHE && k !== USED); let miss = false;
    for (const u of await mine()) if (!(await c.match(u))) { miss = true; break; }
    /* the update arrived only half (weak signal): the older pages with their own scripts stay next to it until a version arrives whole */
    if (miss) for (const k of had) { const o = await caches.open(k); for (const r of await o.keys()) if (!(await c.match(r))) await c.put(r, await o.match(r)); }
    for (const k of had) await caches.delete(k);
    await self.clients.claim();
  })());
});

/* v662: a request that hangs (weak signal, an update still downloading) must not block the page for ever. After `ms` the saved
   copy is shown if there is one, while the network keeps going and refreshes the saved copy when it does arrive. No saved copy =
   keep waiting for the network exactly as before. */
function netOrSaved(req, opts, ms, key) {
  return new Promise((resolve, reject) => {
    let done = false;
    const timer = setTimeout(() => { caches.match(key, { ignoreSearch: true }).then(hit => { if (hit && !done) { done = true; resolve(hit); } }).catch(() => {}); }, ms);
    fetch(req, opts).then(res => {
      clearTimeout(timer);
      if (!done) { done = true; resolve(res); }
      else if (res && res.ok && !res.redirected) caches.open(CACHE).then(c => c.put(key, res)).catch(() => {});   // arrived late: keep it for next time
    }, err => { clearTimeout(timer); if (!done) { done = true; reject(err); } });
  });
}

self.addEventListener("fetch", e => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET") return;
  if (url.origin !== location.origin) return;      // never touch Instagram etc.
  if (e.request.cache === "no-store") return;      // a version check wants the real thing: every check used to leave one more copy in the phone's store
  // video: let the browser handle it. Range requests (206) must not go
  // through the cache or seeking breaks on Safari and older Chrome.
  if (/\.(mp4|mov|webm|m4v)$/i.test(url.pathname)) return;
  if (e.request.headers.get("range")) return;

  // network first for the page itself, so edits show up straight away
  if (e.request.mode === "navigate") {
    // keep a copy of each page that loads, and when the network fails show THAT page
    // (owner.html, kds.html...) - not the menu. The menu is only the last resort.
    e.respondWith(
      netOrSaved(e.request.url, { cache: "no-cache", credentials: "same-origin" }, 7000, e.request).then(res => {   // no-cache = ask GitHub every time (a 304 is tiny); max-age=600 kept old pages for 10 min
        if (res && res.redirected) return fetch(e.request);   // ".../hayat-menu" -> "/": a navigation must not get a followed redirect
        if (res && res.ok) { const c = res.clone(); caches.open(CACHE).then(k => k.put(e.request, c)); used(e.request.url); }
        return res;
      }).catch(() => caches.match(e.request, { ignoreSearch: true })
        .then(hit => hit || caches.match("./index.html")))
    );
    return;
  }
  // a script or style asked for by its content: the copy on this phone is the right one by definition, no question to the network
  if (named(url.href) && /\.(js|css)$/.test(url.pathname)) {
    e.respondWith((async () => {
      const hit = await caches.match(e.request); if (hit) return hit;
      const any = () => caches.match(e.request, { ignoreSearch: true });   // the last resort when there is no signal at all
      const get = (async () => { let res; for (let i = 0; i < 3; i++) { res = await fetch(e.request, { cache: i ? "reload" : "no-cache" }); if (!res.ok) return res;
          if (await right(res, named(url.href))) { const c = res.clone(); caches.open(CACHE).then(k => k.put(e.request, c)).catch(() => {}); return res; } await new Promise(r => setTimeout(r, 1200)); } return res; })();
      get.catch(() => {});
      const slow = new Promise(r => setTimeout(r, 10000)).then(any).then(x => x || get);
      return Promise.race([get.catch(async x => { const a = await any(); if (a) return a; throw x; }), slow]);
    })());
    return;
  }
  // other JS and CSS: network first, so an update always lands
  if (/\.(js|css|webmanifest)$/.test(url.pathname)) {
    e.respondWith(
      netOrSaved(e.request, { cache: "no-cache" }, 6000, e.request).then(res => {
        if (res && res.status === 200) { const cp = res.clone(); caches.open(CACHE).then(c => c.put(e.request, cp)).catch(() => {}); }
        return res;
      }).catch(() => caches.match(e.request))
    );
    return;
  }
  // images, video, fonts: cache first, refresh quietly
  e.respondWith(caches.match(e.request).then(hit => {
    const live = fetch(e.request).then(res => {
      if (res && res.status === 200) caches.open(CACHE).then(c => c.put(e.request, res.clone()));
      return res;
    }).catch(() => hit);
    return hit || live;
  }));
});

/* v764: rider phones: a new delivery order as a notification, also when the page is closed (cloudflare/phones/push.js sends it) */
self.addEventListener("push", e => { let m = {}; try { m = e.data ? e.data.json() : {}; } catch (x) {}
  e.waitUntil(self.registration.showNotification(m.title || "🛵 Hayat: new delivery", { body: m.body || "Open the rider app", tag: m.tag || "order", renotify: true, icon: "assets/icon-192.png", badge: "assets/icon-192.png", vibrate: [600, 250, 600, 250, 600, 900, 600, 250, 600, 250, 600], requireInteraction: true, silent: false, data: { url: m.url || "rider.html" } })); });
self.addEventListener("notificationclick", e => { e.notification.close(); const u = new URL((e.notification.data && e.notification.data.url) || "rider.html", self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(L => { const c = L.find(x => x.url.split(/[?#]/)[0] === u.split(/[?#]/)[0]); return c ? c.focus() : self.clients.openWindow(u); })); });
