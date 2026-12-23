# Phones — `phones.html` (+ the `hayat-phones` Worker, `cloudflare/phones/worker.js`; Android apps in `phones-app/`)

**What it is for.** The owner's view of the shop phones (cashier, delivery-order, dining) while away from the restaurant:
calls coming in, missed calls never called back and call-back time, WhatsApp / app notifications, SMS (cashier app),
bill photos from the cashier phone, contacts across phones, live listening / transcripts on dining phones, remote control
of a phone, and the fleet (versions, permissions, wake, update, remove). **Privacy-sensitive: this document describes
features only.** All data lives in a private store (Cloudflare D1 + KV behind the Worker, owner token required), **not**
in Firestore (the Firestore rules are open). Two Android apps: **Hayat Phones** (full: calls, notifications, contacts,
mic for table talk, remote control, files) and **Hayat Cashier** (calls, SMS, notifications, contacts, camera / WhatsApp
bill photos — no accessibility / mic / admin, so Google Pay keeps working).

Sign-in: the same name + office code as the owner app (`/owner/login`, checks `crew/{id}` in Firestore); a browser where
the owner app is signed in (`localStorage hayat-owner-me`) gets in by itself. Token in `localStorage hayat-phones-own`
(shared with the owner app's Shop phones card and `stock.html`). Tabs (bottom bar on phones ≤ 700 px, top on laptops):
**Today · Calls · Missed · Contacts · Messages · Listen · Photos · Control · Phones**.

## 5 most important components
1. **Today — calls coming in** (`pgToday`) with "🔴 Not picked and never called back".
2. **Missed** (`pgMissed`) — missed-call analysis over 2 weeks / 30 days / month / dates, by phone.
3. **Phones — fleet + per phone** (`fleetCard`, `pgPhones`) — is every phone alive, updated, allowed.
4. **Control** (`pgRemote`, `robotCard`) — wake, see / tap the screen, open apps, update, tools.
5. **Customers not in contacts** (`unsavedCard`) — save callers onto the phones (or a .vcf).

## Top problems
1. **9 tabs in one bottom bar at 375 px** (`phones.html:103`, CSS `:15–20`): each ~40 px wide with 11.5 px labels —
   "Contacts" / "Messages" are cut with an ellipsis; icons alone carry the meaning.
2. **Stale text** on Phones › dining phone: "Audio is saved only in the rush hours below" (`:781`) — since v445 the
   "Keep audio files" tick keeps every recorded piece (worker `talk()`), rush hours only decide auto-start.
3. Fallback errors on By number / Sync say "needs the phones server update (v519)" for any "not found" error (`:308`, `:327`)
   — misleading now the server has those routes.
4. "First owner ever" box is pre-filled with a person's name (`:242`) and the claim path is still offered under
   "Other ways in" — once an owner exists it can only fail.
5. Remote "🗑 Remove the app" says "remove Hayat Phones" even on a Hayat Cashier phone (`:624`).
6. Dead code: `pgSms` (`:524`) — the SMS tab is the endless feed (`pgFeed('sms')`); `ST.tab==='sms'` is redirected.
7. Quiet phones: no instant wake until the Android apps carry FCM (v512 worker ready; APK side pending) — commands wait
   for the phone's next check-in (minutes, longer in battery saver).

| Component | Use | Decision |
|---|---|---|
| Sign-in (name + code, auto) | n.a. (no usage log) | keep |
| Shell: tabs, day bar, phone filter, loading bar, live bar | n.a. (no usage log) | keep, regroup tabs |
| Today · calls coming in + by hour | n.a. (no usage log) | keep |
| Today · never called back / called back late | n.a. (no usage log) | keep |
| Today · by phone | n.a. (no usage log) | keep |
| Today · customers not in contacts | n.a. (no usage log) | keep |
| Calls · endless feed + repeat tags + number history | n.a. (no usage log) | keep |
| Calls · by number (all phones) | n.a. (no usage log) | keep |
| Missed · range analysis | n.a. (no usage log) | keep |
| Contacts · merged book, pull, saves, sync | n.a. (no usage log) | keep |
| Messages · WhatsApp & alerts | n.a. (no usage log) | keep |
| Messages · SMS feed + send SMS | n.a. (no usage log) | keep |
| Listen · live listen / hear / rush hours / keep audio | n.a. (no usage log) | keep |
| Listen · table talk list + table card | n.a. (no usage log) | keep |
| Photos · bill photos + sync to spends | n.a. (no usage log) | keep |
| Control · phone picker, remote on / stop, wake | n.a. (no usage log) | keep |
| Control · robot (screen, tap, swipe, type, apps, unlock) | n.a. (no usage log) | keep |
| Control · phone tools + file browser + recent commands | n.a. (no usage log) | keep |
| Phones · fleet card | n.a. (no usage log) | keep |
| Phones · per-phone card | n.a. (no usage log) | keep, fix stale text |
| Phones · removed phones | n.a. (no usage log) | keep |
| Worker `hayat-phones` | n.a. (no usage log) | keep |
| Android apps | n.a. (no usage log) | keep |

---

## Shell

### Sign-in (`setupOwner`, `autoLogin`, `peopleLoad`)
- **Where:** first screen without a token.
- **Answers:** "Let me in" — owner / office.
- **Data:** `GET /owner/people` (office names only, never codes), `POST /owner/login {crew, code}` (8 wrong codes per name per hour = locked for the hour); "Other ways in": owner invite code, first-owner claim (works once).
- **States:** auto sign-in from the owner app's saved sign-in; "Install the phone app" card links to `apk.html`.
- **Use:** n.a. (no usage log)
- **Problems:** first-owner name box pre-filled with a person's name (`:242`).
- **Decision:** keep; drop the claim path once an owner exists.

### Tabs, day bar, phone filter, loading bar, live bar (`draw`, `lbar`)
- **Where:** header: ‹ date › ↻ + "All phones / <phone>" on Today, Messages › WhatsApp, Listen, Photos; only the phone filter on the Calls / SMS feeds; thin top loading bar while any request runs; buttons that take > 120 ms show a spinner; green "● Live: <phone> checks in every ~6 s … min left" bar.
- **Data:** `localStorage hayat-phones-tab`; links from the owner app `?tab=&dev=`.
- **How:** no redraw while a finger is down or when nothing changed (taps used to be lost).
- **Use:** n.a. (no usage log)
- **Problems:** 9 tabs at 375 px (`:103`, `:15–20`).
- **Decision:** keep; regroup into 5 (Today · Calls & missed · Messages & photos · Listen · Phones & control).

---

## Today (`pgToday`)

### Calls coming in (KPIs + by hour)
- **Where:** Today, first card.
- **Answers:** "How many called, how many we answered, how many we missed, how fast we call back?" — owner.
- **Data:** `GET /owner/devices`, `GET /owner/data?from&to` (business day 05:00–05:00 IST).
- **How:** calls came in / answered / not picked (%, cut) / never called back / typical call-back time (median, "n slow" > 15 min) / WhatsApp alerts (+ missed WA calls); bars 11 am – 1 am, green answered, red not picked; today's hour marked "now", later hours faded.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### Not picked and never called back / Called back late (`callbacks`, `rowCall`)
- **Where:** Today, second / third card.
- **Answers:** "Whom should we call now?" — owner.
- **How:** a missed or cut call where no shop phone later spoke to that number (any phone counts); late = called back after 15 min, with which phone; rows with tel / WhatsApp links and 🕘 n× repeat tags (`repeatTag`, `/owner/callers?days=14`).
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### By phone
- **Where:** Today, per phone answered / not picked (dining phones only when they had calls).
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### Customers not in contacts (`unsavedCard`, `saveOnto`, `unsavedVcf`)
- **Where:** end of Today.
- **Answers:** "Which customers called or texted but are not saved on any phone?" — owner.
- **Data:** `GET /owner/unsaved` (mobiles only, merged across phones, which phone saw each, saved where); `POST /owner/savecontacts` (queues a save on the chosen phone(s) + a contacts re-upload + wake); .vcf download made in the browser.
- **How:** filter chips All / each phone / on 2+ phones; "📲 Save N onto <phone / All phones>" (numbers seen 2+ days ago); "⬇ Or download .vcf".
- **Use:** n.a. (no usage log)
- **Decision:** keep.

---

## Calls

### Every call — endless feed (`pgFeed('calls')`, `feedMore`, `feedRefresh`, `histCard`)
- **Where:** Calls tab, "Every call".
- **Data:** `GET /owner/feed?kind=calls&dev=&before=&limit=`.
- **How:** newest first with a sticky date marker per day; reaching the bottom loads older rows; new rows arrive on top while near the top; tap 🕘 = that number's full history (`/owner/number`).
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### By number · all phones (`pgByNumber`, `bnLoad`)
- **Where:** Calls tab, second switch.
- **Answers:** "For each number: which phones it called, saved where, missing where?" — owner.
- **Data:** `GET /owner/unsaved?all=1`.
- **How:** 💾 saves the number on the phones that lack it.
- **States:** error text claims a server update is needed for any "not found" error (`:308`).
- **Use:** n.a. (no usage log)
- **Decision:** keep.

## Missed (`pgMissed`, `mcLoad`, `mcRow`)
- **Where:** Missed tab.
- **Answers:** "Over a period, how many missed calls, how many returned, how fast, which phone misses most?" — owner.
- **Data:** `GET /owner/callback?from&to` (or `?days=`).
- **How:** chips Last 2 weeks / Last 30 days / This month / Pick dates; KPIs episodes / returned / not called back / median gap / slow; by phone; 🔴 never called back list (tel + WhatsApp links), ✓ called back with the gap. Removed phones still count under their old id.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

## Contacts (`pgContacts`, `ctLoad`, `savesCard`, `syncCard`)
- **Where:** Contacts tab.
- **Answers:** "Who is in the phones' address books, which phone has whom, did the saves land?" — owner.
- **Data:** `GET /owner/contacts` (merged by number), `POST /owner/pullcontacts` (asks every phone to upload its book), `GET /owner/saves` (last save runs), `GET /owner/syncplan` (what each phone lacks).
- **How:** search; "📲 Saved onto phones" history (polls 2 min after a save, toast "✓ Saved N contacts"); "🔄 Same contacts on every phone" — Save N onto it / Sync all phones (dining phones never targets).
- **States:** "No contacts uploaded yet. Tap Pull…"; error text for old servers (`:327`).
- **Use:** n.a. (no usage log)
- **Decision:** keep.

## Messages (`pgMsg`)

### WhatsApp & alerts (`pgWa`)
- **Where:** Messages › WhatsApp & alerts (day + phone filter).
- **Answers:** "What did WhatsApp / payment apps / other apps show on the shop phones?" — owner.
- **Data:** notification rows from `/owner/data` (app, title, text, phone).
- **How:** chips WhatsApp (n) / All apps; grouped by chat (title), newest first, missed WA calls red, "📱 <phone>" tag when All phones; note explains why WhatsApp shows only some messages (chat open, muted, read on WhatsApp Web).
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### SMS — endless feed + send (`pgFeed('sms')`, `rowSms`, `smsCompose`)
- **Where:** Messages › SMS.
- **Data:** `GET /owner/feed?kind=sms`; sending = `POST /owner/cmd {cmd:'sendsms'}` + wake on the cashier phone.
- **How:** "✉ Send an SMS" card (from the first cashier phone; real carrier SMS, phone must be awake and on the latest app); rows with saved / not-saved name tag, ✉ reply, 💾 save.
- **States:** no cashier app → install hint. Hayat Phones (full) no longer reads SMS (v454); only Hayat Cashier does.
- **Use:** n.a. (no usage log)
- **Problems:** dead `pgSms` (`:524`).
- **Decision:** keep; delete `pgSms`.

## Listen (`pgTalk`, `lvCard`, `lvPlan`, `lvLoad`, `hearNext`)
- **Where:** Listen tab.
- **Answers:** "What is being said at the dining tables (as text), now or in the rush hours?" — owner.
- **Data:** `POST /owner/listen {id, min | from,to}` (live window), `/owner/set` (`lv` off / when I start / rush hours, `lwin`, `keep`), `POST /owner/hear` (hear it live: pieces kept 10 min), `GET /owner/talk?dev&since`, `/owner/audio`, `/owner/deltalk`.
- **How:** pick a phone → Start now 10 / 20 / 30 / 60 min or from–to, ■ Stop; ☐ start by itself in the rush hours (times); ☐ Keep audio files; 🔊 Hear it live (plays pieces in order, ~15–20 s behind); transcript newest first with time, language tag and an English line; free speech minutes used / cap; "why not recording" checklist per dining phone (`talkWhy`); 🖨 table card to print (`table-notice.html`); delete old text.
- **States:** "⏳ waiting for the phone to check in (up to 2 min the first time)", loudness hint when very quiet.
- **Cost:** Workers AI speech minutes (daily free cap shared by all phones).
- **Use:** n.a. (no usage log)
- **Decision:** keep.

## Photos (`pgPhotos`, `phLoad`)
- **Where:** Photos tab (day + phone filter).
- **Answers:** "Which bill photos did the cashier phone take or receive on WhatsApp, and which are new?" — owner / office.
- **Data:** `GET /owner/photos?from&to`, `GET /owner/photo?dev&id` (kept 30 days); `localStorage` seen marker.
- **How:** chips All / 📷 Camera / 📱 WhatsApp; green NEW badge for photos since the last visit; "📷 Pull bill photos now"; tap = full screen with ⬇ Save and "📥 Sync to spends" → `stock.html?phimg=dev|id&day=`.
- **States:** no cashier app / no WhatsApp photos hints; "No photos this day… use ‹ › to look back".
- **Use:** n.a. (no usage log)
- **Decision:** keep.

## Control (`pgRemote`)

### Phone picker, remote on / stop, wake
- **Where:** Control tab, "Which phone?" tiles (dot on / quiet, job, 🤖 when the robot is on).
- **Data:** `POST /owner/stop`, `POST /owner/wake {id}` (FCM data-only push when set up), `GET /owner/cmds`.
- **How:** "● Remote is on … ■ Stop remote" (the phone checks in every ~6 s for 5 min after a command); "⚡ Wake this phone" + "instant wake ready / not set up yet".
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### Robot — see and drive the screen (`robotCard`, `rFull`, `tSheet`, `robotDo`, `appBtns`)
- **Where:** "📱 Control this phone" card; full-screen view.
- **Data:** `POST /owner/cmd` with `shot`, `tap`, `hold`, `swipe`, `key`, `type`, `open`, `unlock`; latest screen picture via `/owner/file` (kept 10 min).
- **How:** the picture on the page is a look only; in full screen tap = tap, drag = swipe, hold = long press; bar ◁ ○ ▢ 📸 🔓 🔒 ✕; app buttons (favourites first + 📞 Phone, "All apps"); ⌨ Type text sheet; 🔓 Unlock (only without a PIN / pattern).
- **States:** needs the Hayat Phones accessibility service; cashier / dining phones without it → use Listen instead.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### Phone tools, file browser, recent commands
- **Where:** "🛠 Phone tools" fold: Ping now, Device info, Browse files, Send all call & SMS history again, ⬆ Update the app, 🗑 Remove the app (second tap); 📁 file browser (up, folders, ⬇ pull a file ≤ 24 MB); Recent commands with state and answers / downloads.
- **Data:** `/owner/cmd`, `/owner/cmds`, `/owner/file` (pulled files kept 7 days).
- **States:** update aborted → steps to install by hand; "all-files access off" warning.
- **Use:** n.a. (no usage log)
- **Problems:** remove wording names Hayat Phones on a Cashier phone (`:624`).
- **Decision:** keep.

## Phones (`pgPhones`)

### Fleet card (`fleetCard`)
- **Where:** top of Phones: "n connected · n active now · n quiet", latest app version + who is behind, ⚡ instant wake ready on n of m, "⬆ Update all (n)", "Remove n quiet (> 2 days)" (second tap, recoverable).
- **Data:** `POST /owner/updateall`, `/owner/remove`.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### Per-phone card (`hbHtml`, `simHtml`, `winHtml`, `usageHtml`)
- **Where:** one card per phone, active first.
- **Answers:** "Is this phone alive, allowed, up to date, and what is it for?" — owner.
- **Data:** device heartbeat `hb` (model, Android, battery, battery unrestricted, app + version, update waiting, permissions, SIMs, apps, usage), settings `cfg` via `/owner/set`.
- **How:** #id tag, last seen, ticks ✓ / ✗ calls · contacts · notifications (+ mic, app usage, mic working on dining); SIM numbers (typed if the SIM does not give it); old-copy warning when the same model is active elsewhere; dining: Table talk Off / While an app is open (pick the app) / Always, Keep audio files, recording hours, "📊 Used today" (work app first); cashier: "📱 Read vendor bills from WhatsApp"; check-in every 1 / 2 / 5 / 15 / 30 min + daily request estimate; 🔴 Go live (5 min); This phone is for: Cashier / Delivery orders / Dining area / Other; Rename; Remove (tap twice).
- **Use:** n.a. (no usage log)
- **Problems:** stale "Audio is saved only in the rush hours below" (`:781`).
- **Decision:** keep; fix the text.

### Removed phones (`removedCard`)
- **Where:** Phones, "🗑 Removed phones": Bring back / Forget.
- **Data:** `/owner/removed`, `/owner/restore`, `/owner/wipe`.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

---

## Worker `hayat-phones` (`cloudflare/phones/worker.js`)
- **Device routes:** `/join` (no code; reinstall keeps the same record by Android id), `/up` (heartbeat, calls, SMS, notifications; returns queued commands, role, live window), `/talk` (audio piece → Whisper text + English), `/cfg`, `/file`, `/photo`, `/contacts`, `/pull`, `/pair` (old apps).
- **Owner routes used by phones.html:** `/owner/people`, `/login`, `/claim`, `/devices`, `/data`, `/feed`, `/number`, `/callers`, `/callback`, `/unsaved`, `/savecontacts`, `/saves`, `/syncplan`, `/contacts`, `/pullcontacts`, `/talk`, `/audio`, `/deltalk`, `/listen`, `/hear`, `/live`, `/stop`, `/wake`, `/cmd`, `/cmds`, `/file`, `/photos`, `/photo`, `/set`, `/remove`, `/removed`, `/restore`, `/wipe`, `/updateall`, `/pair`.
- **Used by other apps:** `/owner/bank`, `/owner/pay` (owner app), `Calls` and `Pays` entrypoints (Telegram worker, missed-call and payment alerts).
- **Storage:** D1 (calls, sms, notes, talk, devices, owners, cmds, photos, contacts), KV (audio, files, screen pictures, flags).
- **Decision:** keep.

## Android apps (`phones-app/`, brief)
- Two flavors from one source: **full** (Hayat Phones) and **cashier** (Hayat Cashier; manifest removes accessibility, admin, mic, all-files, usage access; adds SMS + images).
- `PhoneService` (foreground service, check-ins, content observers), `Collect` (calls, SMS, contacts lookups), `NoteListener` (notifications), `Photos` (camera / WhatsApp bill images), `Cmd` (remote commands), `Robot` (accessibility: screen, gestures), `Admin` (device admin, block uninstall), `Upd` + `InstallReceiver` (self-update), `BootReceiver` (restart + watchdog alarm), `Wake` (FCM), `MainActivity` (set-up wizard, dining welcome screen), `Net`, `Store`, `App`.
- Built by `.github/workflows/phones-apk.yml`; APKs also served from the site (`apk/`, `apk.html`).
- **Decision:** keep.

---

## Clear UI problems worth fixing now (small, safe)
1. Fix the stale audio sentence: "Keep audio files ticked = every recorded piece keeps its sound; unticked = text only" — `phones.html:781`.
2. Error text on By number / Sync: show the real error instead of "needs the server update (v519)" — `phones.html:308`, `:327`.
3. Remove the pre-filled name in "First owner ever" and hide that box once an owner exists — `phones.html:242`.
4. "Remove the app" wording: use the phone's app name (Hayat Phones / Hayat Cashier) — `phones.html:624`.
5. Delete dead `pgSms` — `phones.html:524`.
6. Bottom bar: at ≤ 400 px show icons only with a long-press label, or regroup to ≤ 6 tabs — `phones.html:103`, `:15–20`.
