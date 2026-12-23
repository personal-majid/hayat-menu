# Small pages and shared helpers — component inventory

Standalone pages served from the same site, plus the shared helpers every staff page loads. Pages documented elsewhere:
owner app (`owner.html`), captain app + `setup.html` (setup.html is `captain.js` with `window.HAYAT_SETUP`, so its Staff /
Tables / Menu / Settings / Trial / Usage tabs belong to the captain inventory), kitchen app (`kitchen.html`), cashier page
(`cash.html`), stock (`stock.html`), phones (`phones.html`), kitchen screen (`kds.html`).
There is no usage log for these pages. Link taps are counted for `go.html` and `links.html` only (described in each entry).

## Summary

**What these are for.** Navigation (Hub, Ctrl+K), guest-facing link pages (links, review, go, table notice), install page for
the shop-phone apps, staff tools that predate the newer apps (service sim, cleaning, waitlist, space planner, 3D site view,
print page, shop-PC deploy page), the staff sign-in form, the shared date bar, and the service worker.

**Five most important components**
1. `sw.js` — decides whether every page updates and opens offline.
2. `hayat-auth.js` — the sign-in form for every standalone staff page.
3. `links.html` + `links.json` — the WhatsApp Business / Instagram bio link page.
4. `review.html` + `go.html` — the policy-safe review path and counted share links.
5. `hub.html` + `nav.js` — the one list of every app (also feeds Ctrl+K).

**Top problems**
1. **`dbq.html` has no sign-in** yet writes `svc_cmd` documents that the shop PC executes (read-only SQL against the till
   database, plus restart / update / rollback / resync actions) and shows the PC's health. With the open Firestore rules anyone
   who finds the page can ask the shop PC for till data. Needs a staff gate, strict rules on `svc_cmd` / `svc_result`, and a
   `[remote] token` on the PC (dbq.html:152-186; daylog.py `run_commands`).
2. **`waitlist.html` "Tables free now · from VMENU"** reads `vm_open`, `vm_bills`, `vm_meta/sync`, written by the older
   `vmenu_sync.py` — not by the day log the rest of the system now uses (waitlist.html:139-141). If that task is quiet the
   free-table count and table-time quote are wrong.
3. **Outdated staff instructions** in `hayat-auth.js` (hayat-auth.js:50: "open the Cleaning page as office → Staff & codes",
   and the owner's first name at :50 and :56) — codes are issued in `setup.html`. `clean.html` still has its own Staff view
   that issues codes (clean.html:183) — two places to manage staff.
4. **`sw.js` image branch clones a response after it may already be used** (`res.clone()` inside a later `.then`, sw.js:77)
   → intermittent "body already used" errors and images not cached; `catch(() => hit)` with no cached copy resolves to
   `undefined`. CORE list misses `phones.html`, `apk.html`, `links.html`, `review.html`, `go.html`, `assets/art/*`.
5. **`nav.js` list is the source of truth but is out of date**: "Kitchen chat … → WhatsApp" (nav.js:18; it saves to the
   database since v540), "Install phone app · Hayat Phones" (nav.js:24; the page offers two apps, Hayat Cashier first), the
   retired Drawer (nav.js:21) beside Day close; no entries for links, review, table notice, print, shop-PC service page.
6. Firebase SDK versions differ: `dbq.html` loads 10.12.2, everything else 12.19.0 (a second download on that page).

| Component | Use | Decision |
|---|---|---|
| `hub.html` (All apps) | n.a. (no usage log) | keep |
| `nav.js` app list + Ctrl+K palette | n.a. (no usage log) | keep; update entries |
| `planner.html` + planner*.js (Space planner) | n.a. (no usage log) | keep (hotel plan); fold off staff menus |
| `sim.html` (Service sim) | n.a. (no usage log) | fold — owner app Replay covers the live view |
| `clean.html` (Cleaning) | n.a. (no usage log) | keep; drop its Staff tab |
| `waitlist.html` | n.a. (no usage log) | rebuild free-table source on `vm_daylog` |
| `apk.html` | n.a. (no usage log) | keep |
| `links.html` + `links.json` | counted: taps per link per day (`links_<id>`) | keep |
| `review.html` | n.a. (taps counted through `go.html`) | keep |
| `go.html` | counted: taps per source × target per day | keep |
| `table-notice.html` | n.a. (no usage log) | keep |
| `print.html` | n.a. (no usage log) | keep |
| `dbq.html` (Shop PC service) | n.a. (no usage log) | rebuild — add sign-in, lock the query tool |
| `site3d.html` | n.a. (no usage log) | keep |
| `hayat-auth.js` | n.a. (no usage log) | keep; fix wording |
| `hayat-ui.js` | n.a. (no usage log) | keep |
| `sw.js` | n.a. (no usage log) | keep; fix image branch + CORE |

---

## Navigation

### hub.html — All apps
- **Where:** `/hub.html`; "⌂ Apps" from the owner app, cleaning, sim, waitlist, planner, stock, setup; first item of the office
  drawer.
- **Answers:** "Which page does what, and what is its link?" — any staff member.
- **Data:** `HAYAT_APPS` from `nav.js`; `HayatAuth.start({cache:true})` to read the signed-in role (`staff/<uid>`);
  localStorage `hayat-recent`.
- **How:** tiles grouped Selling · Kitchen & floor · Money & numbers · Menu & customers · Hotel · Setup, each with what it does,
  its link, who uses it, copy link + QR; search ("/" focuses, Enter opens); "Recently opened"; "Site map" table; non-office roles
  see only their apps with a toggle to show all.
- **States:** not signed in → all apps.
- **Cost:** one anonymous sign-in + one `staff` read (with persistent cache).
- **Use:** n.a. (no usage log)
- **Problems:** inherits `nav.js` staleness (below). Room booking tile "coming next" has no link.
- **Decision:** keep.

### nav.js — app list and Ctrl+K ("Jump to…")
- **Where:** loaded by every staff page and `index.html` (palette only under `#/admin`, never the customer site).
- **Answers:** "Jump to any app" from the keyboard.
- **Data:** `window.HAYAT_APPS` {apps, groups, recent, remember, here, allowed, open, close}; localStorage `hayat-recent`.
  Reads / writes no Firebase.
- **How:** Ctrl+K / ⌘K opens a palette, ↑↓ / Enter / Esc, recent first, ⌂ All apps.
- **Use:** n.a. (no usage log)
- **Problems:** stale rows (nav.js:18 kchat "→ WhatsApp"; nav.js:21 Drawer; nav.js:24 apk names only Hayat Phones); missing
  `links.html`, `review.html`, `table-notice.html`, `print.html`, `dbq.html`. `allowed()` treats `cashier` like office.
- **Decision:** keep; update rows; make the office drawer read this list.

## Guest- and phone-facing pages

### apk.html — Install the shop-phone apps
- **Where:** `/apk.html` (no sign-in, noindex); linked from the sign-in form, Hub, owner More, phones page.
- **Answers:** which app for which phone: 💰 Hayat Cashier (SMS, bank / UPI notifications, calls, contacts, bill photos; no mic,
  no remote control so payment apps keep working) or 🍽 Hayat Phones (adds table-talk mic and remote screen help); install,
  Play Protect, restricted settings, battery Unrestricted.
- **Data:** `apk/hayat-cashier.apk`, `apk/hayat-phones.apk`, `apk/phones-version.json` (version line); QR of the page.
- **Use:** n.a. (no usage log)
- **Problems:** title "Hayat Phones · install" though Cashier is first; version line reads only the Phones version.
- **Decision:** keep.

### links.html + links.json — every public link on one page
- **Where:** `/links.html`; WhatsApp Business profile "website 2", Instagram bio, footer "🔗 Links" on the menu site.
- **Answers:** "Where can I find / review / follow Hayat?" — guests.
- **Data:** `links.json` (order = page order, empty url = hidden); built-in fallback list in the page; each tap writes
  `golinks/{YYYY-MM}` `d.<business day>.links_<id>` (+1, REST with the public web key).
- **How:** logo, hours, place photos, one button per link (first one green).
- **Use:** counted — taps per link per business day.
- **Problems:** counts every tap (no once-per-session guard like `go.html`); fallback list duplicates `links.json`; public
  text says "Kuzhimandhi" (spelling) and puts mandi first; fish named equally. OK on the "no prices / no family restaurant" rules.
- **Decision:** keep.

### review.html — "How was your meal?"
- **Where:** `/review.html`; menu landing "Ate with us? Write a review"; table card soft copy.
- **Answers:** two equal buttons — Google and Tripadvisor (through `go.html?from=web`), the printable table card (PNG / A4 PDF).
- **Data:** none directly (taps counted by `go.html`).
- **Use:** n.a. (taps counted through `go.html` as `web_review`, `web_ta`).
- **Problems:** none — this is the ungated, policy-safe review path. The menu site's `#/review` page is gated (see
  menu-site.md) and should point here.
- **Decision:** keep.

### go.html — counted share links
- **Where:** `go.html?to=maps|wa|menu|review|ta&from=<source>` in Instagram / Facebook / QR / table cards.
- **Answers:** where guests come from.
- **Data:** writes `golinks/{YYYY-MM}` `d.<business day>.<from>_<to>` (+1), once per browser session per link
  (sessionStorage `go-<from><to>`); then `location.replace` (≤ 0.7 s).
- **Use:** counted — taps per source × target per business day.
- **Problems:** place id, Tripadvisor URL, WhatsApp number, Firebase key and project hard-coded in the page.
- **Decision:** keep; read targets from `links.json`.

### table-notice.html — recording notice card
- **Where:** `/table-notice.html` (noindex); linked from Phones › Table talk.
- **Answers:** an A6 print card, English + Malayalam: conversations at this table may be recorded to train staff.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

## Staff tools

### Space planner (planner.html, planner.js, planner3d.js, planner-models.js, planner-sketch.js)
- **Where:** `/planner.html`; office drawer "📐 Space planner", Hub (Hotel group).
- **Answers:** draw rooms, restaurant and kitchen in 2D, see / walk them in 3D, list guest rooms for a future booking module.
- **Data:** localStorage `hayat-plan-v1`, `hayat-plan-ui`, `hayat-plan-thumbs-v1`; cloud `plans/<id>` {name, at, by, json} when
  signed in as office / cashier; three.js bundled in `assets/three`; Tesseract for "Plan from a sketch photo" (`assets/ocr`).
- **How:** phone dock + sheets below 900 px; laptop "pro" layout (tool rail, library, properties / layers, split 2D|3D, walk
  mode); checks (rooms without door / window / bath, kitchen without hood…).
- **Cost:** three.js and the model library load only on 3D; OCR only on the sketch tool (~11 MB).
- **Use:** n.a. (no usage log)
- **Decision:** keep (hotel project); not a daily restaurant tool — keep out of the office dock's first row.

### sim.html — Service sim
- **Where:** `/sim.html`; office drawer "⏱ Service sim".
- **Answers:** live tables + open orders; replay a past day's dine-in bills on the floor plan; one-order walk; day report; ideas
  (what-if plans); reports (ticket times, parcels); team plan; service playbook; settings.
- **Data:** `vm_meta/days` (getDoc), `vm_daylog/<day>` (onSnapshot today, getDoc past), IndexedDB `hayat-vm` keys `dl:<day>`;
  own staff sign-in (`staff/<uid>`).
- **How:** 9 tabs (Live now, Replay, One order, Day report, Ideas, Reports, Team plan, Playbook, Settings); the Ideas page runs
  ~30 plans × 23 days of simulation in slices; WhatsApp-ready H.264 video export (WebCodecs + `assets/mp4-muxer.esm.js`).
- **Cost:** heavy simulation work in the browser on the Ideas tab; day docs cached in IndexedDB.
- **Use:** n.a. (no usage log)
- **Problems:** overlaps the owner app's Replay / Floor view and Live tables; uses a `data-tab` attribute name the menu site
  reserves (harmless here, it is a separate page).
- **Decision:** fold — keep the page, remove it from daily menus; the owner Replay is the maintained view.

### clean.html — Cleaning (+ hayat-clean.js, firebase-messaging-sw.js)
- **Where:** `/clean.html` (area QR stickers open an area directly); office drawer, Hub.
- **Answers:** what is due now / today per person and area; ✓ with photo for washrooms and kitchens; office board, photo
  checks, send each person their list on WhatsApp, master schedule, QR stickers, staff, records (kept a year).
- **Data:** `cleanplan/main`, `cleanlog` (query by day), `crew/_list`, `crew/<id>`, `pushtok/<uid>` (reminders); service worker
  `firebase-messaging-sw.js` scoped `./fcm/`; English / Malayalam.
- **How:** `HayatClean.state(plan, day, logs, now)` decides overdue / due / soon / later; reminders sent by the shop PC
  (`vmenu_sync.py` watches `pushtok`).
- **States:** reminders say "not switched on yet" until a Web Push key is in `config.js` (none today, clean.html:226).
- **Use:** n.a. (no usage log)
- **Problems:** its Staff view (clean.html:183) issues codes — a second staff manager next to `setup.html`; the reminder message
  names the owner (clean.html:226); re-subscribes at 05:00.
- **Decision:** keep; remove the Staff view (link to setup.html).

### waitlist.html — Waitlist
- **Where:** `/waitlist.html`; office drawer, Hub (office, captain).
- **Answers:** guests waiting, quoted wait per area, WhatsApp "your table is ready" — captain / office.
- **Data:** `waitlist` (query `addedAt` ≥ today; older than 7 days deleted 100 at a time), `vm_open`, `vm_meta/sync`,
  `vm_bills` (office only, today); writes `waitlist` docs.
- **How:** free tables = floor-plan capacity minus open bills per area; quote = median table time (order → settle, 10+ bills, else
  32 min); position in queue per area; WhatsApp text via wa.me.
- **Use:** n.a. (no usage log)
- **Problems:** depends on `vm_open` / `vm_bills` from `vmenu_sync.py` (waitlist.html:139-141), not `vm_daylog` (open tables
  are already in today's day log); area capacities are Hayat's floor.
- **Decision:** rebuild the free-table source on `vm_daylog`; keep the page.

### print.html — ticket / bill print page
- **Where:** opened by the office / counter when printing without the shop-PC print agent.
- **Answers:** KOT tickets (per kitchen, cancel tickets struck through) and the customer bill on an 80 mm (or `?w=58`) roll.
- **Data:** localStorage `hayat_print` (job written by `printJob` in shop.js), `config.js`.
- **How:** "Print" button → `window.print()`; never prints line notes on the customer bill.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### dbq.html — Shop PC service (deploy steps, health, care actions, query tool)
- **Where:** `/dbq.html`; owner More "⬇ Shop PC service files".
- **Answers:** download the service files zip (built in the browser from the live repo files), where to copy them, health of the
  shop PC, one-tap care actions, and an "Advanced" read-only query tool.
- **Data:** `vm_meta/health` (onSnapshot); writes `svc_cmd/<id>` {sql, token:'', limit, status:'new'} or {op: status | logs |
  restart | update | rollback | resync}, waits on `svc_result/<id>` (4–6 min timeout).
- **How:** the shop PC's Day Log tick runs commands every minute (read-only SQL; care actions in a detached process).
- **Use:** n.a. (no usage log)
- **Problems:** no sign-in at all; the query tool sends an empty token (dbq.html:159); with open rules any visitor can write
  `svc_cmd`. Firebase 10.12.2 here vs 12.19.0 elsewhere.
- **Decision:** rebuild — staff gate (office only), strict rules for `svc_cmd` / `svc_result`, a required token on the PC.

### site3d.html — 3D site view and wall designs
- **Where:** `/site3d.html` (noindex); owner More "🧊 3D site view", Hub (Hotel group).
- **Answers:** a 3D scan of the frontage (Gaussian splat `site3d/*.spz`, Spark + three.js vendored), poster / wall design gallery
  with before / after images and a walkthrough video.
- **Data:** static files only; localStorage `site3d-flip`.
- **Cost:** a ~13 MB scan; not precached.
- **Use:** n.a. (no usage log)
- **Decision:** keep (design review tool).

## Shared helpers

### hayat-auth.js — staff sign-in for standalone pages
- **Where:** clean, kds, waitlist, stock, hub, captain, setup, planner, owner (start only), kitchen.
- **Answers:** "Who are you?" — pick your name, type your code, once per phone.
- **Data:** Firebase 12.19.0 modules from gstatic; anonymous sign-in; `staff/<uid>` read on start (10 s timeout); `crew/_list`
  for names (switched-off people hidden); writes `staff/<uid>` {crew, code, role, name, at}, trying each allowed role.
- **How:** `start(opts)` (persistent cache when asked; v663: if Safari's storage hangs for 8 s, a second in-memory app instance
  is used), `form(el, ctx, roles, done, note)`, `signOut`, `people`, `esc`.
- **States:** no config → error; no crew → "No staff codes yet"; wrong code → "That code did not work".
- **Use:** n.a. (no usage log)
- **Problems:** hayat-auth.js:50 points to the Cleaning page for codes (now setup.html) and names the owner; :56 "Ask <owner
  name>". Code checking depends on strict rules that are not live.
- **Decision:** keep; fix the two strings.

### hayat-ui.js — shared date bar and styles
- **Where:** `cash.html`, `kitchen.html` (and any page that adopts it).
- **Answers:** one bottom date bar ‹ [date ▾] › [Today] with ⚠ chips for problem days; `.hsub` sub-tabs; `.hcard` cards.
- **Data:** none.
- **Use:** n.a. (no usage log)
- **Decision:** keep; the owner app uses its own dock date pill (same look).

### sw.js — offline cache and updates
- **Where:** registered by `index.html`, `kitchen.html`, `captain.js` (scope `./`, so it also serves rider, owner, kds, etc. once
  any of them registered it).
- **Answers:** pages open offline; updates show without a 10-minute delay.
- **How:** `CACHE = "hayat-v<NNN>"` (bump every release); install adds CORE one by one (`allSettled`, `cache:"reload"`);
  activate deletes old caches; navigations network-first with `no-cache`, a saved copy of THAT page after 7 s, `index.html`
  only as a last resort; JS / CSS / manifest network-first (6 s); images / fonts cache-first with quiet refresh; videos and
  range requests bypass; other origins untouched.
- **Use:** n.a. (no usage log)
- **Problems:** sw.js:77 clones `res` after it was returned to the page (should clone before); missing-from-cache image offline
  → `undefined` response; CORE lacks `phones.html`, `apk.html`, `links.html`, `review.html`, `go.html`, `assets/art/*.webp`;
  CORE includes `kitchen-seed.js` (WhatsApp history) for every device.
- **Decision:** keep; fix the clone and the list.

## Hard-coded to Hayat (would need to become settings)
- `go.html` / `links.html` / `dbq.html`: Firebase key + project, place id, Tripadvisor URL, WhatsApp number (in page code).
- `nav.js` app list (Hayat pages and roles), `hub.html` title.
- `table-notice.html` text, `review.html` copy and card images, `links.html` photos and footer.
- `waitlist.html` area capacities / floor; `clean.html` areas and rules (in `cleanplan/main`, defaults in `hayat-clean.js`).
- `hayat-auth.js` owner name in help text; `sw.js` cache name `hayat-v…`.
