/* Hayat menu — offline cache.
   Bump CACHE below whenever you upload changes, so tablets pick them up. */
const CACHE = "hayat-v780";
const CORE = [
  "./","./index.html","./app.css","./premium.css","./config.js","./menu-data.js","./lang.js",
  "./assets/icons.js","./assets/qr.js","./assets/html-to-image.js","./shop.js","./call.js",
  "./rider.webmanifest","./rider.html","./rider-till.js","./look.css","./kitchen-orders.js","./money-out.js","./business.js","./captain.html","./captain.js","./setup.html","./stock.html","./kitchen.html","./kitchen.webmanifest","./kitchen-seed.js","./cash.html","./spend-next.js","./day-money.js","./fresh.js","./watch-now.js","./today.html","./today.webmanifest","./hayat-ui.js","./stock-read.js","./planner.html","./site3d.html","./planner.js","./planner3d.js","./planner-models.js","./planner-sketch.js","./hub.html","./nav.js","./captain.webmanifest","./hayat-auth.js","./print.html",
  "./owner.html","./owner-ux.js","./dbq.html","./kds.html","./clean.html","./waitlist.html","./sim.html","./hayat-clean.js",   // pages + kds/clean helper, so they open offline after install
"./assets/logo.png","./assets/mark.png",
  "./assets/icon-192.png","./assets/icon-512.png","./manifest.webmanifest",
  "./fonts/cormorant-600.woff2","./fonts/cormorant-700.woff2","./fonts/cormorant-500i.woff2",
  "./fonts/manrope-400.woff2","./fonts/manrope-600.woff2","./fonts/manrope-800.woff2",
  "./fonts/noto-malayalam-400.woff2"
];

self.addEventListener("install", e => {
  e.waitUntil(caches.open(CACHE).then(c => Promise.allSettled(CORE.map(u => c.add(new Request(u, { cache: "reload" }))))).then(() => self.skipWaiting()));   // v347: one missing file no longer blocks the whole update   // "reload": never install from the browser's 10-minute HTTP cache
});

self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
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
        if (res && res.ok) { const c = res.clone(); caches.open(CACHE).then(k => k.put(e.request, c)); }
        return res;
      }).catch(() => caches.match(e.request, { ignoreSearch: true })
        .then(hit => hit || caches.match("./index.html")))
    );
    return;
  }
  // JS and CSS: network first, so an update always lands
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
  e.waitUntil(self.registration.showNotification(m.title || "🛵 Hayat: new delivery", { body: m.body || "Open the rider app", tag: m.tag || "order", renotify: true, icon: "assets/icon-192.png", badge: "assets/icon-192.png", vibrate: [200, 100, 200], data: { url: m.url || "rider.html" } })); });
self.addEventListener("notificationclick", e => { e.notification.close(); const u = new URL((e.notification.data && e.notification.data.url) || "rider.html", self.registration.scope).href;
  e.waitUntil(self.clients.matchAll({ type: "window", includeUncontrolled: true }).then(L => { const c = L.find(x => x.url.split(/[?#]/)[0] === u.split(/[?#]/)[0]); return c ? c.focus() : self.clients.openWindow(u); })); });
