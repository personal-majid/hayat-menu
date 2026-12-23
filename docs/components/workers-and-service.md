# Back end — Cloudflare Workers and the shop-PC service

Two halves:
- **Cloudflare Workers** (`cloudflare/*`, free plan): `hayat-traffic` (traffic, news, outlook, Google rank, mentions, Gemini,
  Telegram, kitchen photos), `hayat-phones` (private store for the shop phones), `hayat-whatsapp` (WhatsApp bot), and three
  small single-purpose Workers (`turn`, `bill-reader`, `insta`).
- **Shop-PC service** (`local-service/*`, Python, Windows Task Scheduler): reads the till database (VMENU, MySQL, read-only
  login) and publishes it to Firestore; prints tickets; looks after itself and updates itself from the website.

No secrets, account names or keys are written here; where a Worker needs one, the secret's NAME is given. There is no usage
log for the back end: **Use: n.a. (no usage log)** unless an entry says what it counts.

## Summary

**What it is for.** Everything the browser apps cannot do: run on a timer when nobody has an app open (traffic, news,
Telegram alerts, the till feed), keep private data out of the open Firestore (phones, WhatsApp chats), talk to services that
need a secret (Telegram, TomTom, Gemini, Meta, Instagram, Cloudflare TURN / AI), and bridge the shop PC's till to the cloud.

**Five most important components**
1. `daylog.py` tick (every minute) → `vm_daylog/{day}` + `vm_meta/days` — the source of every owner-app number.
2. `watchdog.py` (every 5 min) → `vm_meta/health`, task repair, hourly 14-day re-check, self-update.
3. `hayat-traffic` Telegram cron (every minute) — bill / void / add-on / spend / payment / shop-PC alerts.
4. `hayat-phones` — calls, SMS, notifications, table talk, bank SMS, remote control of the shop phones.
5. `print_agent.py` — KOT / bill printing from `print_jobs`.

**Top problems**
1. **The shop PC executes commands from an open Firestore collection.** `daylog.py run_commands` (daylog.py:1096) picks up
   `svc_cmd` docs every tick: read-only SQL (row cap, time limit) when no `[remote] token` is set, plus care actions (restart /
   update / rollback / resync, `run_op` daylog.py:1143). With open rules and `dbq.html` sending an empty token, anyone could read
   till data through it. Set the token, gate `dbq.html`, and lock `svc_cmd` / `svc_result` in the rules.
2. **Self-update trusts the public website.** `watchdog.py auto_update` (watchdog.py:190) installs any file listed in the site's
   `local-service/update.json` whose sha256 matches — the hash lives in the same public repo, so it proves the download is
   complete, not who wrote it. Anyone who can push to the repo can run code on the shop PC as SYSTEM.
3. **Two programs read the till every 1–2 minutes.** `daylog.py` (1 min, the current feed) and `vmenu_sync.py` (2 min, older
   `vm_bills` / `vm_open` / `vm_days` / `vm_staff` feed + cleaning push reminders + LAN page) both run; the watchdog re-creates
   both tasks (watchdog.py:36-41). Double load on the till PC and two Firestore write streams; the waitlist still depends on the
   old one.
4. **`hayat-phones` lets any caller register a device** (`/join`, worker.js:185, no code — the owner's choice "security
   later"); the header comment (worker.js:1-5) still describes 6-digit pairing. Owner sign-in uses the office crew code, checked
   against `crew/<id>` (readable while rules are open).
5. **Comments disagree with the Telegram schedule**: `hayat-traffic` worker.js:33-35 says Telegram runs at minutes 2, 17, 32,
   47; `TG_CRON` is every minute (worker.js:87, v497). Bills still go once an hour (minute 2 UTC); spends / payments / PC
   alerts every minute.
6. Writes go through the Firestore REST API with the public web key (works only while rules are open, traffic worker.js:25-26);
   making the rules strict breaks traffic, news, Telegram state, rank and mentions writes at once unless they move to a service
   account.
7. `publish.py` (every 10 min when a token is set) pushes the full day logs to a separate GitHub repository its docstring calls
   public — every bill, waiter and table would be public. Confirm it is private or off.
8. The LAN "Hayat Live" page (`vmenu_sync.py serve`) listens on all interfaces, port 8765, with an empty PIN by default
   (vmenu_sync.py:72).

| Component | Use | Decision |
|---|---|---|
| hayat-traffic · 15-min cron (`run`) | n.a. (no usage log) | keep |
| hayat-traffic · Telegram cron (`tgRun`, `tgFeed`, `tgCalls`) | n.a. (no usage log) | keep; fix comments |
| hayat-traffic · HTTP `/ai`, `/tg`, `/kphoto`, `/mentions`, `/` | n.a. (no usage log) | keep |
| hayat-phones · device routes | n.a. (no usage log) | keep; add a join gate |
| hayat-phones · owner routes | n.a. (no usage log) | keep |
| hayat-phones · `Calls` / `Pays` entrypoints | n.a. (no usage log) | keep |
| hayat-whatsapp bot | n.a. (no usage log) | keep (not live until Meta secrets) |
| turn Worker | n.a. (no usage log) | keep |
| bill-reader Worker | n.a. (no usage log) | keep |
| insta Worker | n.a. (no usage log) | keep |
| `daylog.py` tick + commands | n.a. (no usage log) | keep; require token |
| `vmenu_sync.py` | n.a. (no usage log) | merge — move reminders + waitlist feed to daylog, retire |
| `watchdog.py` (+ auto-update, keep-awake) | n.a. (no usage log) | keep; sign updates |
| `publish.py` | n.a. (no usage log) | hide (off) unless the target repo is private |
| `print_agent.py` | n.a. (no usage log) | keep |
| `insights_job.py` | n.a. (no usage log) | keep |
| `chrome_busy.py` (+ Busy Board self-update) | n.a. (no usage log) | keep |
| Probe tools (`probe_spend`, `probe_today`, `vmenu_probe`) | n.a. (no usage log) | keep (manual) |
| LAN page `web/index.html` (`serve`) | n.a. (no usage log) | fold — set a PIN or turn off |
| `.bat` helpers | n.a. (no usage log) | keep |

---

## A. Cloudflare Workers

### hayat-traffic — 15-minute cron (`run`, cloudflare/traffic/worker.js:49)
- **Where:** cron `*/15 * * * *` (wrangler.jsonc); also `GET /` (runs only if the last run is > 10 min old).
- **Answers:** road delay and speed near the shop, news that matters, the day's traffic forecast, Gulf exchange rates, oil,
  Google rank — for the owner app (Around, Sales roads strip, Insights).
- **Data (writes):** `settings/trf_YYYY-MM` d.`day`.`HH:MM` {at, src:'cron', r:[{n, now, free, delay, hist}]};
  `traffic_flow/{day}` s.`slot`.{pid:{sp, ff, tt, ftt, cf, cl}}; `settings/trf_health`; once an hour `news/{day}` items +
  `settings/news_health`; from 10:00 one part per run `traffic_fc/{day}`, `settings/fx`, `settings/brent`,
  `settings/outlook_health`; from 11:00 with the `PLACES_KEY` secret `gbiz_rank/{YYYY-MM}` + `settings/gbiz_health`.
  **Reads:** `settings/traffic` (routes, flow points, key), `settings/gbiz`, the site's public `config.js` for the web key and
  TomTom key (`siteKeys`).
- **How:** TomTom Routing + Flow Segment Data; Google News RSS → Bing News RSS fallback after two refusals; `why()` keeps only
  headlines that name what matters (hartal, school holiday, rain alert in our districts, a real match, road trouble, ingredient
  prices); Frankfurter rates; datahub Brent CSV; Places Text Search (ids only). Business day = 05:00 IST; slot = 15 min.
- **States:** no TomTom key → health error only; news / outlook / rank never in the same run (50-request budget).
- **Cost:** ~3 TomTom calls a run (~288 a day), ≤ 22 news searches an hour, ~24 forecast calls a day, 18 Places calls a day.
- **Use:** n.a. (no usage log)
- **Problems:** REST writes with the public key (rules must stay open); default routes / points / news queries are Hayat's.
- **Decision:** keep.

### hayat-traffic — Telegram cron (`tgRun` worker.js:117, `tgFeed` 153, `tgCalls` 125, `telegram.js` `tg()`)
- **Where:** cron `* * * * *` (`TG_CRON`); `POST /tg` "Check now" from the owner app (≤ 1 run / 20 s per copy).
- **Answers:** "Tell me on Telegram when something happens, even when no app is open" — owner.
- **Data:** reads `settings/telegram` {chat, on, kinds, test}, `settings/tg_state`, `settings/tg_feed`, today's
  `vm_daylog/{day}` with a field mask (`ver` / `updated` per bill, then only changed bills in full), `orders` (new website
  orders), `cash_exp/{day}` (cashier spends), `cashbook` (day closes), `kchat_msgs` (kitchen requests; nightly who-sent summary),
  `vm_meta/health`; service bindings `PHONES` → `hayat-phones#Calls` (missed calls not returned), `PHONESPAY` →
  `hayat-phones#Pays` (payments in / out, SMS + app notification merged within 3 min). Writes `settings/tg_state`,
  `settings/tg_feed`, `settings/tg_health`, `settings/telegram` (first connect via `getUpdates`).
- **How:** kinds (`TG_KINDS0`): bill, addon, void, web, staff (off), missnow, calls, spend, payin, payout, pc, billpic (+ kitchen,
  kitday, cashclose in tgFeed). Bills / add-ons / voids / online orders once an hour (minute 2 UTC = :32 IST); everything else
  every minute; > 5 events = one list message; first run of a day = silent baseline; Telegram 429 / 5xx → not marked sent.
  Shop-PC alerts: silent > 20 min (not 01:00–10:30), `ok:false` twice in a row, service updated / rolled back.
- **States:** nothing runs until the `TG_TOKEN` secret exists.
- **Cost:** ~4 small Firestore requests a quiet minute; 10 ms CPU budget per run.
- **Use:** n.a. (no usage log)
- **Problems:** schedule comments contradict the code (worker.js:33-35 vs 87; telegram.js header says every minute for bills).
  Whoever messages the bot first is connected as the owner's chat.
- **Decision:** keep; fix comments; connect only a chat id typed in the owner app.

### hayat-traffic — HTTP routes (`fetch`, worker.js:39-47)
- `POST /ai` (`ai`, worker.js:444): owner app "Ask Gemini" → Gemini (`GEMINI_KEY` / `GEMINI_API_KEY` secret; flash model with
  fallback; 503 / 429 retry; site origins only).
- `POST /tg`: Telegram "Check now" (above).
- `POST /kphoto` (`kPhoto`, worker.js:94): one shrunk wastage photo + caption from `kitchen.html` → Telegram `sendPhoto`; never
  stored; ≤ 40 photos / 10 min per copy; Origin header check only.
- `POST /mentions` (`mentionsPull` 369, `mentions` 378): Google News + Bing News for pages naming Hayat → `settings/mentions`.
- `GET /`: last run result (runs only when stale).
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### hayat-phones (cloudflare/phones/worker.js) — private store for the shop phones
- **Where:** called by the Android apps (Hayat Phones / Hayat Cashier), `phones.html`, the owner app's Shop phones / bank /
  payment cards, and `hayat-traffic` (service bindings).
- **Answers:** calls, missed calls not returned, SMS, WhatsApp / bank / UPI notifications, table talk turned to text, bank SMS
  as a running balance, contacts, phone health, remote commands — owner.
- **Data:** D1 tables `owners`, `devices`, `pair`, `calls`, `sms`, `notes`, `talk`, `cmds`, `contacts`, `photos`, `kv`; KV
  `AUD` (audio clips 7 days, live pieces 10 min, pulled files 7 days, screen pictures 10 min, bill photos 30 days); Workers AI
  (Whisper large-v3-turbo with a dish-word prompt, m2m100 translation to English). Reads `crew/_list` + `crew/<id>` from
  Firestore for owner sign-in. Nothing in Firestore.
- **Routes — device token:** `/join` (no code, dedup by ANDROID_ID `fp`), `/pair` (old), `/up` (heartbeat + uploads + command
  hand-off + fast / live flags), `/talk` (audio → text; ≤ 240 min a day; audio kept only when ticked, ≤ 600 clips a day),
  `/cfg`, `/file`, `/photo`, `/contacts`, `/pull`.
- **Routes — owner token:** sign-in `/owner/login`, `/owner/people`, `/owner/claim`, `/owner/owners`, `/owner/pair`;
  phones `/owner/devices`, `/owner/set`, `/owner/remove`, `/owner/removed`, `/owner/restore`, `/owner/wipe`, `/owner/updateall`,
  `/owner/wake` (FCM data push when the `FCM_SA` secret is set), `/owner/number`; data `/owner/data`, `/owner/feed`,
  `/owner/callers`, `/owner/callback`, `/owner/unsaved`, `/owner/contacts`, `/owner/pullcontacts`, `/owner/savecontacts`,
  `/owner/saves`, `/owner/syncplan`, `/owner/tags`, `/owner/pay`, `/owner/bank`; remote `/owner/cmd`, `/owner/cmds`,
  `/owner/stop`, `/owner/live`, `/owner/file`, `/owner/photo`, `/owner/photos`; table talk `/owner/talk`, `/owner/listen`,
  `/owner/hear`, `/owner/audio`, `/owner/deltalk`.
- **Entrypoints:** `Calls` (worker.js:783: missed calls 10–60 min old with no later connected call to that number on any phone,
  once per number a day) and `Pays` (worker.js:790: payments of the last 12 min, deduped) for `hayat-traffic`.
- **Cost:** D1 + KV free tiers (1,000 KV writes a day shared by audio, files, screen pictures, photos); Workers AI free neurons
  shared with the bill reader and WhatsApp bot.
- **Use:** n.a. (no usage log)
- **Problems:** `/join` open to anyone (worker.js:185); header comment outdated (worker.js:1-5); allowed origins include
  localhost ports (worker.js:10); speech prompt is Hayat-specific (worker.js:12).
- **Decision:** keep; gate `/join` (e.g. an owner-approved pending state) once the fleet is set up.

### hayat-whatsapp (cloudflare/whatsapp/worker.js) — WhatsApp Business bot
- **Where:** Meta Cloud API webhook (`GET` verify, `POST` messages); `GET` status shows ready / ai / kv.
- **Answers:** a customer messaging the shop on WhatsApp gets Menu (sections → dishes → one dish with every size), Order (link to
  the website), Location & hours, Talk to staff; typed dish names answered from the live menu; other questions → Workers AI with
  the menu, hours and address; "[STAFF]" = hand-off.
- **Data:** live menu from Firestore `menus/active` → `menus/<id>` + `menus/layout` (10-min cache); shop facts from the public
  `config.js`; chat state in KV `KV` (3-day expiry); counts only in `settings/wa_health`; on/off + extra facts `settings/wa_bot`;
  Telegram alert on hand-off when `TG_TOKEN` is set.
- **How:** checks `X-Hub-Signature-256` with `WA_APP_SECRET`; duplicate deliveries answered once; bot on the shop's own number
  goes quiet for 2 h per customer when staff reply.
- **States:** not live until the owner sets `WA_TOKEN`, `WA_APP_SECRET`, `WA_VERIFY_TOKEN`; past the free AI limit it replies
  with buttons.
- **Use:** n.a. (no usage log)
- **Decision:** keep (ready, waiting for the Meta setup).

### turn (cloudflare/turn/worker.js)
- **Answers:** short-lived relay (TURN) credentials so rider ↔ customer in-app calls connect on strict networks.
- **Data:** POST only, from `ALLOW_ORIGIN`; secrets `TURN_KEY_ID`, `TURN_KEY_API_TOKEN`; drops port-53 URLs.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### bill-reader (cloudflare/bill-reader/worker.js)
- **Answers:** reads a supplier bill photo when the on-phone reader (`stock.html`) is unsure.
- **Data:** Workers AI (Llama 4 Scout, fallback Llama 3.2 11B Vision); `ALLOW_ORIGIN`; reply {is_bill, supplier, date, bill_no,
  total, lines[]}. Free allowance only (past it: "limit reached" until tomorrow).
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### insta (cloudflare/insta/worker.js)
- **Answers:** followers, daily reach and each post's views for the owner app (Why we grew / Instagram card).
- **Data:** secret `IG_TOKEN`, refreshed into KV `IGKV` (weekly cron), `GET /?days=N`, 1-hour cache; origin check.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

---

## B. Shop-PC service (local-service/)

Scheduled tasks kept alive by the watchdog (`TASKS`, watchdog.py:36-41):

| Task | Script | Runs | Writes to Firestore |
|---|---|---|---|
| Hayat Day Log | `daylog.py tick` | every 1 min (SYSTEM) | `vm_daylog/{day}` (merge), `vm_meta/days`, `vm_meta/floor`, `vm_meta/tillhist` (6 h), `svc_result/*` |
| Hayat VMENU Sync | `vmenu_sync.py tick` | every 2 min | `vm_bills/*`, `vm_open/*`, `vm_days/*`, `vm_staff/*`, `vm_meta/sync`; cleaning push via FCM |
| Hayat Publish | `publish.py` | every 10 min, only with a token | none (GitHub contents API) |
| Hayat Print Agent | `print_agent.py run` | at start, stays running | `print_jobs/*` status |
| Hayat Watchdog | `watchdog.py` | every 5 min | `vm_meta/health` |
| Hayat Busy Chrome | `chrome_busy.py run` | hourly, as the signed-in user | none (the Busy Board extension in Chrome writes `crowd`, `crowd_hist`, `rank_phone`, `busyboard_health`) |
| (daily) insights | `insights_job.py run` | once a business day after 11:00, started by the watchdog | `settings/dish_fc`, `settings/risk_daily` |

### daylog.py — the till feed (tick: daylog.py:1255-1290; `run_day` 806)
- **Answers:** every bill's whole life (KOTs with times, items with kitchen, edits / voids, table moves, due bill, settlement and
  tender), the day's purchases and payments out, spends being typed, till open / close balances — for the owner app, cashier
  page, Telegram, kitchen app.
- **Data:** reads VMENU with the read-only `[vmenu]` login in `config.ini`; local `daylog/<day>.json`; writes as in the table.
  `read_drafts` (529) + `watch_entries` (483) catch spends being typed; `read_balances` (420) every tick; `refresh_balances` for
  the 2 previous days; `till_history` (1049) every 6 h; `drift` rebuilds days whose spends moved.
- **How:** reads the day again each minute and merges only what changed (nothing rewritten wholesale, nothing deleted);
  business day from `start_hour` (05:00). Commands: `tick`, `day`, `sync` (missing / different days), `backfill`, `check`, `wipe`,
  `op <id>`.
- **States:** VMENU or internet down → the watchdog notices the stale log.
- **Cost:** one till read + a few Firestore merges per minute.
- **Use:** n.a. (no usage log)
- **Problems:** `run_commands` (1096) accepts `svc_cmd` SQL without a token when `[remote] token` is blank; `run_op` care
  actions have no token check at all.
- **Decision:** keep; require the token for every command.

### vmenu_sync.py — the older feed + cleaning reminders + LAN page
- **Answers:** settled bills one document each (`vm_bills`), open orders (`vm_open`), day summaries, VMENU staff; push reminders
  for cleaning tasks (watches `cleanplan/main`, `cleanlog`, `pushtok`; sends FCM web push, deletes dead tokens,
  vmenu_sync.py:754-867); `serve` = "Hayat Live" page on port 8765 (`web/index.html`).
- **Use:** n.a. (no usage log)
- **Problems:** duplicates the day-log read; waitlist still depends on it; LAN page with an empty PIN by default
  (vmenu_sync.py:72); CLAUDE.md v214 says it had stopped while the watchdog now keeps re-creating it.
- **Decision:** merge — move cleaning reminders and an "open tables" view into daylog / the day log, then retire.

### watchdog.py — the PC looks after itself (`round_once` watchdog.py:336)
- **Answers:** "Is the shop PC fine?" — for the owner app, `dbq.html` and Telegram.
- **How:** every 5 min: every task must exist (re-created) and be alive (stale log → restart); once an hour re-check the last
  14 days against Firestore and rebuild differing days (`daylog.py sync`); health note `vm_meta/health` {at, ok, tasks{…,
  logAge}, svc{v, at, trial, err}, disk, actions}; `auto_update` (190) hourly from the site's `local-service/update.json`
  (sha256 per file, compile + import test, backup of the old files, keep last 6, trial 8 / 20 min with rollback
  `trial_check` 267); `keep_awake` (293) sets no sleep / hibernate on mains daily; installs the Busy Chrome task for the signed-in
  user; starts `insights_job.py` once a business day. `daylog.py watch_the_watchdog` (1191) restarts the watchdog if its log goes
  quiet.
- **Use:** n.a. (no usage log)
- **Problems:** updates authenticated only by a hash in the same public repo; `config.ini [update] auto = no` turns it off.
- **Decision:** keep; sign `update.json` with a key held off GitHub, or pin the repo.

### publish.py — day logs as static files
- **Answers:** history for the owner app from a static place (Firebase stays the live feed).
- **Data:** GitHub contents API to a repository named in `config.ini [publish]` (token in config.ini); `publish_state.json`.
- **Use:** n.a. (no usage log)
- **Problems:** the docstring calls the target repository public; day logs contain every bill, table, waiter and note.
- **Decision:** hide (keep off) unless the target is private.

### print_agent.py — tickets and bills on LAN / USB printers
- **Answers:** prints KOTs per kitchen and customer bills for website, counter and captain orders.
- **Data:** `print_jobs/<id>` (status updates), `settings/print` (kitchens, printers, copies, cancel tickets); config only needs
  the `[firebase]` section.
- **How:** draws each ticket as an image (Pillow), so Malayalam prints; ESC/POS on port 9100 or a Windows printer
  (`win:<name>`); prints item notes in bold ("NOTE: …"). Commands `check`, `test`, `run`.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### insights_job.py — daily dish forecast and unusual-activity score
- **Answers:** plates per dish for the next 7 days (`settings/dish_fc`, statsforecast models or a built-in fallback) and an
  unusual-activity score per waiter / cashier per day (`settings/risk_daily`, PyOD ECOD or robust z-scores; "look at it",
  never "fraud").
- **Data:** reads `vm_daylog` (cached on the PC); never touches VMENU.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### chrome_busy.py — keeps the Busy Board extension running
- **Answers:** opens Chrome (minimised) during shop hours so the Busy Board extension reads Google busyness and ranks; updates
  the extension from `apk/busy-board.json` + `apk/busy-board.zip` (sha256 + version check, manifest copied last).
- **Data:** no Firebase itself; `config.ini [busy]` (chrome, folder, update).
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### Probe tools (`probe_spend.py`, `probe_today.py`, `vmenu_probe.py`, `discover`)
- **Answers:** read-only maps of the till database (every table, new / changed rows when a spend is saved, where today's entries
  went) — groundwork for any future write-back to VMENU. `probe_spend` also writes `svc_result/probe-spend-<time>`.
- **Use:** n.a. (no usage log)
- **Decision:** keep (manual).

### .bat helpers
- `install.bat`, `daylog-install.bat`, `watchdog-install.bat`, `print-install.bat` / `print-uninstall.bat`, `daylog-now.bat`,
  `daylog-status.bat`, `daylog-sync.bat`, `daylog-backfill*.bat`, `daylog-reset-all.bat`, `backfill.bat`, `check.bat`,
  `status.bat`, `run_now.bat`, `publish-now.bat`, `probe*.bat`, `discover.bat`, `open_page.bat`, `uninstall.bat`.
- **Decision:** keep; `daylog-reset-all.bat` (wipes `vm_daylog` + index) deserves a typed confirmation.

## Hard-coded to Hayat (would need to become settings)
- Workers: allowed origins (the site's GitHub Pages address), default routes / flow point / shop coordinates (traffic
  worker.js:29-30), news queries and the `why()` rules (Malappuram districts, Kerala Blasters, chicken price…), speech prompt
  (phones worker.js:12), bot facts fallback coordinates (whatsapp worker.js:157), Telegram message texts, business day 05:00 IST
  everywhere, Firestore project name default.
- Shop PC: VMENU schema (`svr_*`, `act_*` tables), staff-food rules in `daylog.py` (`is_staff`, note words), start hour, `TASKS`
  names, update URL, Chrome / extension folder defaults.
