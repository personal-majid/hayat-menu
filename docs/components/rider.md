# Rider app — component inventory

Files: `rider.html` (a thin page: shared CSS, `config.js`, `nav.js`, `assets/qr.js`, `call.js`, `shop.js`; sets
`window.HAYAT_RIDER_APP = true`), the rider parts of `shop.js` (shop.js:8520-9200 and the self-driving router at
shop.js:11334-11398), `call.js` (in-app voice calls), `rider.webmanifest` (scope `rider`), and the Android wrapper
`rider-app/` (WebView + `TrackService` foreground GPS, bridge `window.HayatTrack`) built by `.github/workflows/rider-apk.yml`.
There is no usage log: **Use: n.a. (no usage log)** throughout.

## Summary

**What it is for.** A delivery rider's phone: sign in once with phone + code from the office, see only your own jobs, take
them in trip order, navigate, call / WhatsApp / in-app call the customer, collect cash or UPI, slide to mark delivered, and
send your position so the office map and the customer's tracking page move.

**Five most important components**
1. Job page (`viewDrive`) — navigate, call, collect, slide to deliver.
2. Deliveries list (`viewDriveHome`) — today's jobs in stop order, availability switch.
3. New-job alert (`checkForWork` → `ring`, `nudge`, `showAlert`).
4. Position sending (`startPing` / `sendPing`, native `HayatTrack` when in the APK).
5. Rider sign-in (phone + 6-digit code, `STORE.claimRider`).

**Top problems**
1. Only in-app orders reach riders. Since the public cart sends orders on WhatsApp (v654), WhatsApp orders never get a rider
   job, tracking or autopilot unless the office re-types them on the board / phone-order till.
2. The rider page downloads the same whole collections as the public site (`orders`, `riders` with every rider's sign-in
   code, `verify`, `pings`, `menus`, `crowd`, `settings`) — see menu-site.md § A. A rider phone on mobile data pays for owner
   settings it never uses.
3. Position only flows while the screen is on in a browser; the native tracker exists only inside the APK, whose GitHub build
   still uses the `setup-android` step that CLAUDE.md (v427) says broke APK builds — the published rider APK may be stale.
   `rider-app/README.txt` still says the app cannot send position when locked, although `TrackService` now does.
4. "Collect ₹X" is printed even when the order is already paid (shop.js:8995); the pay block below says paid, but the big
   number says collect.
5. The slide-to-deliver guard is undercut by "or tap here to mark delivered" right under it (shop.js:9003).
6. `rider.html` never registers the service worker itself, so an installed rider app only works offline if the same browser
   opened the main site once.

| Component | Use | Decision |
|---|---|---|
| Rider shell / router (`riderApp()` block) | n.a. (no usage log) | keep |
| Rider sign-in | n.a. (no usage log) | keep |
| Deliveries list + today strip + availability | n.a. (no usage log) | keep |
| Trip bar + job cards | n.a. (no usage log) | keep |
| Job page (card, buttons, items, collect, status) | n.a. (no usage log) | keep; fix "Collect" when paid |
| Slide to mark delivered | n.a. (no usage log) | keep; drop the tap link or make it confirm |
| Pay block (cash / UPI QR) | n.a. (no usage log) | keep |
| Note thread on the job | n.a. (no usage log) | keep |
| GPS row + trouble strip | n.a. (no usage log) | keep |
| New-job alert (ring, notification, banner) | n.a. (no usage log) | keep |
| Heartbeat (`STORE.beat`) | n.a. (no usage log) | keep |
| Position sending (`startPing` / native bridge) | n.a. (no usage log) | keep; fix APK build |
| Install offer / APK card | n.a. (no usage log) | keep |
| In-app calls (`call.js`) | n.a. (no usage log) | keep |
| Office-side rider settings (`settings/rider`) | n.a. (no usage log) | keep |

---

## Screens

### Rider shell and router (shop.js:11334-11398, `riderApp()` 11334)
- **Where:** `rider.html` only. Two screens: `#/drive` (list) and `#/drive/<id>` (job). Any `data-go` pointing elsewhere is
  forced back to `#/drive`. Invite links arrive as `#join=<phone>` and prefill the sign-in.
- **Data:** sessionStorage `hayat_join`; bar "Hayat · deliveries" injected above each screen.
- **How:** `paint()` on hashchange / load; `STORE.onChange` repaints (coalesced 250 ms, `quietSig` ignores pure position pings).
- **Use:** n.a. (no usage log)
- **Problems:** `rider.html` has inline CSS with a leftover `.install` block comment; no `serviceWorker.register` (only
  `index.html`, `kitchen.html`, `captain.js` register `sw.js`).
- **Decision:** keep; register `sw.js` from `rider.html`.

### Rider sign-in (in `viewDriveHome`, shop.js:8816; `STORE.claimRider` 492; `setRiderPhone` 8649; `whoAmI` 8656)
- **Where:** `#/drive` when the phone has no rider identity.
- **Answers:** "Which rider am I?"
- **Data:** writes `riders/<phone>` {codeTry, uid, claimedAt}; localStorage `hayat_rider`; the office's invite WhatsApp carries
  the link and the code (`riderInvite`, shop.js:204).
- **How:** phone + 6-digit code → the strict rules compare `codeTry` with `code`; with the live open rules any code passes.
  "Not <name>?" signs out (`STORE.signOutRider`).
- **States:** offline → refused; no anonymous identity yet → refused.
- **Use:** n.a. (no usage log)
- **Problems:** the rider's `code` sits in the `riders` document that every site visitor downloads.
- **Decision:** keep; move codes server-side when rules are strict.

### Deliveries list (`viewDriveHome`, shop.js:8816)
- **Where:** `#/drive` after sign-in.
- **Answers:** "What do I have to deliver, in what order, and how is my day?" — rider.
- **Data:** `orders` (this rider's assigned / on the way), `settings/rider` {today, slide, earn}; `pouchOf(rider)` = cash with
  you.
- **How:** hello row (initial, name, date, "Not <name>?"); today strip (to go · done today since 05:00 · cash with you · earned
  today when `earn` > 0) or plain pills when `today` is off; Available / Off duty switch (`STORE.setAvailable`); trip bar "One trip
  · n drops — take all the parcels together"; job cards with "Stop n of m", status, time, name, address, distance from the shop,
  total, paid ✓ / collect on delivery, "Open ›"; APK card on Android; install offer.
- **States:** nothing assigned → "Nothing assigned to you right now."
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### Job page (`viewDrive`, shop.js:8952)
- **Where:** `#/drive/<id>`.
- **Answers:** "Where am I going, what do I hand over, what do I collect?"
- **Data:** `orders/<id>`; status writes `STORE.setStatus` (and "On the way" moves every assigned order of the same trip);
  `calls/<orderId>` for the in-app call button.
- **How:** card (customer name big, address + distance, rider note), Navigate (Google Maps pin, `mapsPin`), WhatsApp
  (`msgRiderHere` "I am at your door" text), Call, 📞 In app; items; "Collect ₹"; big status; trip line ("Stop n of m · k drops
  before this one"); pay block; slide or one button for the next step (`doWord`: On the way / Mark delivered); after delivery
  "Next stop: <name> ›"; GPS row; trouble strip; note thread; "Your other deliveries".
- **States:** not found; loading; moved to another rider ("This delivery was moved…", ping stops); delivered ("Done. Thank you.").
- **Cost:** starts position sending while assigned / on the way.
- **Use:** n.a. (no usage log)
- **Problems:** "Collect ₹X" shown when already paid (shop.js:8995); "Delivered. Now mark how it was paid." toast relies on the
  rider scrolling to the pay block.
- **Decision:** keep; show "Paid ✓" instead of Collect when `o.paid`.

#### Slide to mark delivered (`#dvSlide`, `wireSlide` shop.js:9057)
- **How:** drag past 85 % (or Enter / → on a keyboard) clicks `#dvGo`; half a drag does nothing. Switchable from the office
  (`settings/rider.slide`).
- **Problems:** the alternative "or tap here to mark delivered" link (shop.js:9003) is a one-tap path with no confirm, which
  defeats the slide's purpose.
- **Decision:** keep; make the link ask "Delivered to <name>?".

#### Pay block (`payBlock`, shop.js:1521; `wirePaid` 1565; `upiLink` 1509)
- **How:** cash / UPI; UPI QR from `config.upi.id` (empty today → cash only). Marking paid is by hand ("UPI cannot tell this
  website that money arrived").
- **Decision:** keep.

#### Note thread (`noteThread`, shop.js:3868)
- **How:** "Held up? Cannot find the door? Say so here…" — messages on the order, seen by the office and the customer page.
- **Decision:** keep.

#### GPS row and trouble strip (`gpsLine` 9068, `troubleStrip` 8772, `paintTrouble` 8782, `gpsState` 8687, `askGps` 8701)
- **How:** green dot when the order carries a recent rider position; the strip shows only when something is wrong ("Location is
  off" + a button), nothing when all is fine.
- **Decision:** keep.

## Background work

### New-job alert (`checkForWork` 8601, `ring` 8542, `beep` 8529, `nudge` 8568, `showAlert` 8620, `hush` 8561)
- **Where:** any rider screen, on every store change (only in the rider app and only when this phone is a signed-in rider —
  `riderApp() && riderPhone()`, shop.js:11291).
- **Answers:** "You have a new delivery."
- **Data:** localStorage `hayat_seen` (job ids already rung for, last 60).
- **How:** WebAudio ring (unlocked by `armSound` on first tap), vibrate, a system Notification with `requireInteraction` when
  permission exists, and an in-page banner; tapping opens the job.
- **States:** browsers block sound until the first tap; notifications need permission; a locked phone in a browser gets
  nothing (the APK keeps running).
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### Heartbeat (`STORE.beat`, shop.js:1095; timer shop.js:11380-11387)
- **How:** once a minute while the app is visible, `riders/<id>.seen` = now (skipped if written in the last 55 s); a rider that
  had gone auto-off comes back available.
- **Cost:** one write a minute per open rider app.
- **Decision:** keep.

### Position sending (`startPing` 9150, `sendPing` 9099, `worthWriting` 9085, `holdScreen` 9113, `stopPing` 9127, `native` 9143)
- **Where:** job page while the order is assigned / on the way.
- **Answers:** where the rider is, for the office map and the customer's tracking map.
- **Data:** `STORE.ping` (shop.js:646) writes `rLat/rLng/rAt` on the order and every other on-the-way order of the same rider
  (one bike, several parcels), and `lat/lng/at/seen` on `riders/<id>`.
- **How:** in a browser: `navigator.geolocation.watchPosition` + screen wake lock; writes only when moved enough
  (`worthWriting`). In the APK: `window.HayatTrack.start(id)` runs `TrackService` (foreground GPS) and the page polls `fix()`.
  Stops when the job moves to another rider or the page changes.
- **Cost:** one order write per meaningful move.
- **Use:** n.a. (no usage log)
- **Problems:** browser tracking stops when the screen sleeps (by design of browsers); APK build workflow
  (`.github/workflows/rider-apk.yml`) still has `android-actions/setup-android`, which broke the phones APK build — check the
  rider release is current.
- **Decision:** keep; fix the APK build.

## Calls, install and settings

### Install offer and APK card (`installSheet` 9466, `installBar` 9523, `riderApkCard` 9514)
- **How:** Chrome one-tap install / iPhone two steps for the web app (manifest scope `rider` so it never installs as the menu);
  Android users get "Get the Hayat Rider app" pointing at `config.riderApp.apk` (GitHub release).
- **Data:** localStorage `hayat_noinstall` (7-day snooze).
- **Decision:** keep.

### In-app calls (`call.js`, `window.HayatCall`; `appCallBtn` shop.js:9263; `callSync` 9269)
- **Where:** "📞 In app" on the rider job page and on the customer's tracking page (rider card).
- **Answers:** call without showing / using phone numbers; free.
- **Data:** `calls/<orderId>` {cid, from, to, fromName, state ringing|answered|declined|missed|ended, offer, answer, at,
  answeredAt, endedAt, endBy, why, log[≤20]}; `settings/captain.callRelay` → POST to the TURN Worker (`cloudflare/turn`) for
  relay servers; public STUN otherwise.
- **How:** WebRTC audio, no trickle ICE (each side waits ≤ 3 s for candidates); answer / end in transactions keyed by `cid`;
  ring 45 s then "missed"; ring tone + vibrate; Notification when the tab is hidden. `callSync` decides the role by page (rider
  app = rider jobs; menu order page = customer orders with a rider).
- **States:** rings only while the other side has the page open.
- **Use:** n.a. (no usage log)
- **Problems:** the relay setting lives under `settings/captain` (named after another app); every call reads it.
- **Decision:** keep.

### Office-side rider settings (`riderAppCard`, shop.js:8358; `STORE.riderSettings` 1227)
- **Where:** office › Riders › "Rider app" card.
- **Answers:** show the today strip, require the slide, earning per delivery (0 = hidden).
- **Data:** `settings/rider` {today, slide, earn}.
- **Decision:** keep (documented here and in counter-and-office.md).

## Clear UI problems worth fixing now
1. shop.js:8995 — "Collect ₹X" → "Paid ✓" when `o.paid`.
2. shop.js:9003 — "or tap here to mark delivered" → confirm sheet.
3. `rider.html` — register `sw.js` (`{updateViaCache:'none'}`) like `kitchen.html`.
4. `rider-app/README.txt` — update: the app now sends position with the screen off (`TrackService`).

## Hard-coded to Hayat (would need to become settings)
- `rider.html` title "Hayat Rider", bar "Hayat · deliveries" (shop.js:11349), invite text "*Hayat Fish and Mandi*"
  (shop.js:206), `msgRiderHere` text, business day 05:00 for "done today", APK URL (`config.riderApp.apk`), Android package
  `co.hayat.rider` and its start URL (`rider-app/app/src/main/res` string `start_url`).
