# Owner app overhaul — plan and progress (23–24 Dec 2026)

Owner of this work: the cloud session started 23 Dec 08:10 IST. Times are IST.
A scheduled check-in runs every 5 hours (first 11:16 IST) while Majid is away: it reads this file and the last push,
finishes any half-done batch, then continues. It is deleted as soon as Majid sends any message.

Rules for every batch: test at 390 px and 1440 px with the harness on the LOCAL COPY of the data
(`HARNESS_OFFLINE=1`, `HARNESS_CACHE=<scratchpad>/db`: only today's day log is re-read, so the Firestore free plan is safe),
0 card errors, 0 page errors, no sideways scroll; bump `sw.js` CACHE + `owner.html` BOARD; `## vNNN` note in CLAUDE.md;
`git add` named files only; push to main; curl the live file and grep the change.

## Batch plan

| # | When (IST, 23 Dec) | What | Status |
|---|---|---|---|
| B1 | 08:10–08:31 | Local copy of the database for tests and replays · find and restore the missing forecast · this plan | shipped v684 |
| B4 | 08:31–08:44 | "Needs you" — real-time problems up front + connection health (done early while helpers ran B2/B3) | shipped v685 |
| B2 | 08:35–08:54 | Component inventory: every app → `docs/components/` (6 helpers in parallel) | done (446 entries) |
| B3 | 08:35–08:54 | Market research, Kerala context, new avenues, ranked roadmap → `docs/research/` | done (4 files) |
| B5a | 08:44–08:53 | Fewer reads (day cache, forecast log, cash history), Money before the first bill, one Needs-you rule set | shipped v686 |
| B5b | 08:53–09:05 | Shut folds build nothing; forecast locks + kitchen prep plan saved off the page drawing; card order; wording | shipped v687 |
| B6 | 09:05–09:12 | Public menu site: guests read only what they need, honest review prompt, hours, 40 px buttons | shipped v688 |
| B7 | 09:12–09:17 | Staff apps: kitchen masters, dark-mode wastage, cashier reads less, captain logging, wording | shipped v689 |
| B8 | 09:17–09:29 | Card design pass: one green / one red, neutral boxes, dark-mode contrast, dock, one pre-booking question | shipped v690 |
| B9 | 09:30–10:05 | Roadmap #2 + #7: Ramadan 2027 and the season planner (calendar, forecast, Coming up) — replayed | shipped v691 |
| B10 | 09:40–10:10 | Roadmap #1: catering & party desk v1 (enquiries → quote → advance → kitchen sheet → won/lost) | shipped v692 |
| B11 | 09:50–10:15 | Roadmap #3 + #11: honest review loop + menu-site funnel counts | shipped v693 |
| B12 | 09:55–10:30 | Owner: keep listening to today while a past day is open, typing guard, Live trim by use, close-of-day brief | shipped v694 |
| B13 | 10:00–10:45 | Algorithms: replay everything touched on ALL days; open inventory findings (wrong numbers, unreachable cards) | shipped v695 |
| B14 | 10:10–10:40 | Config-driven notes for other restaurants, docs complete, Phones tab bar, counter chips, repo tests checked | shipped v696 |

Plan re-checks: 11:16, 16:16, 21:16, 02:16 IST (with the scheduled check-in).

## Log

### B1 — shipped v684 (23 Dec)
- **Local copy of the database** (Majid: "keep a local copy of db so you don't exhaust the free plan"): every collection the owner
  app and the analysis use was read ONCE (634 document reads) into the session scratchpad (never the repo). The test server got an
  offline mode (`HARNESS_OFFLINE=1`): cached documents never expire, only today's day log and the shop-PC health record are re-read,
  at most every 10 min, and each run prints how many Firestore reads it made.
- **The missing forecast.** Found with the usage records (`owner_ux`) and the git history:
  - No forecast card was deleted from the code. They were moved behind folds:
    - v584 (20 Dec) put the "how today ends / Tomorrow / Forecast check / Days like today" card 9th of 16 inside the shut
      "More sales cards" fold; the 🔒 Forecast check was only a hidden tab of it.
    - "Next 7 days" lived only on Insights › Patterns, behind "⋯ more" since v470 (17 Dec).
    - "Tomorrow's dishes" sat in the shut "More live details" fold.
  - Usage shows the effect: the outlook card had screen time every day until 17 Dec and none after.
  - Fix: one **🔮 Forecasts** fold on Live and Sales, in both card orders and on every day, shut by default (remembered).
    Its title carries the numbers ("today ~₹… · tomorrow ~₹…", on a past day "said … · real …"), so even shut it shows them.
    Inside: how today ends / Tomorrow / Days like today, the 🔒 locked morning + 5 PM forecast check, Next 7 days, Tomorrow's dishes.
  - Side fix: the outlook's tab buttons and their card are one block now (card ordering had pushed the tabs to the bottom).
  - Side fix: the locked morning / 5 PM forecasts and the hourly forecast log are now saved on every Live / Sales visit
    (they only saved when someone opened the 🔒 tab — the open TODO from v587).
- Tested: simulated live evening (22 Dec), past day, morning before the first bill; current and old card order; 390 + 1440 px;
  0 card errors, 0 page errors, no sideways scroll.

### B4 — shipped v685 (23 Dec, done early while the helpers write B2/B3)
- **Sales** now starts with one line: "⚠ n need you · first problem · 🔌 what is not connected" (or "✓ Nothing waiting · all connected"); tap = Live.
- **🔌 Connections** (top of Live's "Needs you", tap for the list): shop PC heartbeat, bills feed, shop phones, Telegram, road traffic, news, Busy Board — green / amber / red / grey.
- **Needs you** also shows: quiet shop phones, missed calls not called back, payment gaps to match (today + yesterday), and a slow spell.
- **Slow spell** was replayed on every past day before shipping. A "slow last hour" alert was noise (fired 3.5 times a day and predicted
  the next hour no better than chance), so it ships as "slow for 2 hours at half the usual", which does carry on into the next hour
  about half the time (vs about a third for any hour).
- Tested on a copy of an evening as it stood at 7:05 pm (later bills removed), current and old card order, 390 + 1440 px.

### B2 + B3 — done (23 Dec, helpers in parallel)
- `docs/components/`: 446 entries in 14 files + README index. Biggest findings: the public menu site subscribes every visitor to whole
  private collections; the owner app builds every card inside shut folds; "Needs you" only on Live (fixed v685); kitchen masters can
  reach the supervisor's mismatch marks; several pages read whole day logs for three numbers.
- `docs/research/`: competitors (Petpooja, Restroworks, Toast, Square, Lightspeed, 7shifts, MarketMan, R365, Tenzo, Nory, Zomato/Swiggy,
  Google Business Profile + India extras), Kerala context, new avenues, ranked roadmap (top: catering & party desk, Ramadan 2027 mode,
  honest review loop, regulars with consent, weekly food-cost check).

### B5a — shipped v686 (23 Dec)
- Repeat open of the owner app: ~200 → ~60 document reads (day logs were re-downloaded every open because of an index time stamp;
  forecast log and paper cash-book history now kept on the phone).
- Spends / Cash & bank open before the first bill; one Needs-you rule set; payment times in India time; Compare-two-days menus fixed.

### B5b — shipped v687 (23 Dec)
- Shut folds ("More sales cards", "🔮 Forecasts", "More live details", week/month "More period cards") now build nothing until tapped:
  a Sales redraw takes ~40 ms instead of ~97 ms, and no history downloads start for cards nobody opened.
- The 🔒 morning / 5 PM forecast locks, the hourly forecast log and the kitchen screen's chicken prep plan are saved every 5 minutes
  from whatever page is open (before: only when their card was on screen).
- Sales card order fixed for three cards that had dropped to the bottom; old wording about pre-bookings and the forecast corrected.

### B6 — shipped v688 (23 Dec)
- A customer's phone now reads only the menu and their own orders. Before, every visit to the menu site downloaded every order
  (other customers' names, phones, addresses), every rider record and ~40 settings documents. Office, counter and rider pages still
  read everything. Checked: the customer landing, a tracking link opened on a fresh phone, the cart's "Order on WhatsApp", and #/admin.
- "How was it? ★" now asks every guest the same way (it only sent 4–5 star guests to Google — against Google's rules and Hayat's own).
- Laptop home showed "[object Object]" for the hours; Malayalam hours said 12–11. Both now 11:30 am – 12:30 am.
- Cart and dish buttons are 40 px (were 30–32 px).

### B7 — shipped v689 (23 Dec)
- Kitchen app: a master's phone no longer lists Supervisor (where the estimate marks sit next to names); developer switches and
  "Prototype: no PIN" gone from staff screens; the wastage sheet is readable in dark mode; small buttons 40 px.
- Cashier page: reads the day index and today's bills every 2 minutes while on screen, instead of re-downloading both whole documents
  on every bill all evening. Header says "Day close"; buttons 40 px.
- Captain app: usage log written every 60 s (was 15 s) with an on/off switch in Setup; wording fixes.

### B8 — shipped v690 (23 Dec)
- Measured every card first: the frames were already one design (same background, border, corners, padding, title style). What was
  inconsistent was inside: five shades of red and three of green for "down / up", a yellow-tinted Biggest bills box, and dark-mode text
  that could not be read. Now one green and one red everywhere, neutral inner boxes; the chart palette and channel colours were already
  validated and stay.
- A contrast scan of every text in dark mode found two invisible items ("🖼 Share picture" buttons and the dish-forecast summary) — fixed.
- The same big bill was asked about twice under Sales by hour ("is it a pre-booking?") — now once.
- Bottom bar labels fit on a 375 px phone; week/month tabs in the same order as the day.
- Decided NOT to do: repainting the charts (palette validated in light and dark earlier) and removing the extra "Compare with"
  dropdowns on the charts (they all change the same one setting, and Sales by hour is the most-tapped card).

### B9 — shipped v691 (23 Dec)
- **The forecast now learns inside school breaks, exam weeks and Ramadan.** These days were left out of its self-correction, so inside
  one it could not learn from the days already gone. Replayed on all 127 replayable days (each forecast only from earlier days):
  average morning miss 15.2% → 14.8%; exam days 17.8% → 15.0%; school-break days 19.1% → 17.9%; ordinary days unchanged.
- The app has never seen a Ramadan (history starts July 2026). From the 4th Ramadan day it will learn from Ramadan itself; before that
  a 🌙 nudge is the owner's choice. A **Ramadan plan** sheet lists what to decide a few weeks before (hours, iftar packs, staff, stock, Eid).
- **Season planner** in Coming up: Ramadan, SSLC / Plus Two exams (1–30 Mar 2027), Eid, school vacation, Gulf holidays — up to
  ~3 months ahead, each with a staff / stock hint.
- 2027 Kerala holidays added from the state notification (cross-checked with PIB).

### B10 — shipped v692 (23 Dec)
- **🎉 Catering & party desk** at the top of More › Pre-orders & catering: every enquiry from the first call → quote → advance (with the
  UPI reference) → confirmed → done, or lost with the reason. Shows coming-up orders, enquiries waiting 2+ days, what was won this month,
  ₹ per guest, and how many enquiries are won (and why the rest are lost) once there is history.
- A confirmed order is added to that day's expected pre-bookings, so the forecast counts it without typing it twice.
- 🍳 Kitchen sheet per order: dishes × plates and the raw material they need (chicken, rice, oil…), shareable to WhatsApp.
- Coming up shows confirmed catering; Needs you flags an unanswered enquiry and a confirmed order tomorrow with no advance.
- No customer phone numbers are stored (the database is open); the contact stays in the WhatsApp chat.

### B11 — shipped v693 (23 Dec)
- **Reviews** card on Around › Google (it was stuck on a page with no button): review QR, the weekly count and rating, and how often the
  review links were opened (table card, menu site) — with the honest-ask rule written on it.
- **Menu site funnel**: counts (no personal data) of visits → section opened → dish added → cart opened → "Order on WhatsApp", once per
  visit. The card says where people stop and what that points to. Counting starts today.

### B12 — shipped v694 (23 Dec)
- New bills, add-ons and voids still pop up while you look at another day (tap = jump to today and open the bill).
- A live update no longer wipes a box you are typing in (it waits until you leave the box).
- Live: the two payment cards nobody opened are in one "💰 Payments today" fold.
- **🌙 Day closed** card after closing (Live and Sales): the day in eight lines — sales, bills, channels, walk-in vs the morning forecast
  and vs usual, best hour, top dishes, spends, till, missed calls, tomorrow — with Share / Copy for WhatsApp or Telegram.

### B13 — shipped v695 (23 Dec)
- **Replays on all days** of everything touched today:
  | Algorithm | Before → after |
  |---|---|
  | Morning forecast (127 days) | 15.21% → 14.79% average miss; exam days 17.8 → 15.0; school-break days 19.1 → 17.9; ordinary days unchanged |
  | Live forecast at 1 / 3 / 5 / 7 / 9 pm | 12.46 / 10.16 / 10.22 / 8.99 / 6.04% → 12.32 / 10.17 / 10.10 / 8.94 / 6.02% |
  | Slow-spell alert (3,001 checks) | 1-hour version = noise (next hour slow 41% vs 38% base); shipped 2-hour version: 53% vs 38% |
- Wrong numbers fixed: the balance forecast's headline used a different model from its own table; "What to notice" named the wrong
  comparison; the two "today's spends" cards could disagree on bank vs cash for the same spend (now one matcher).
- Google weekly jobs, the set-up checklist and the post drafts are back within reach (a fold on Around › Google).

### B14 — shipped v696 (23 Dec)
- `docs/research/commercial-grade.md`: what is Hayat-only today and the order to turn it into settings for another restaurant.
- `docs/components/README.md`: what was done about each inventory finding, and what was left on purpose (with the reason).
- Phones page: the 9 tabs fit a phone (the bar scrolls; labels no longer cut). Counter buttons 40 px.
- The repo's own test suites were run against the code from before today and after: same results (the counter and pos-flow
  failures are old ones, logged in CLAUDE.md v405); login passed.

## Done (23 Dec, 10:40 IST)

Everything in the brief is done:
- ✓ Component inventory of every app — [`docs/components/`](components/README.md) (446 entries, 14 files)
- ✓ The missing forecast restored — 🔮 Forecasts fold on Live and Sales (v684)
- ✓ Market research, Kerala context, new avenues, ranked roadmap, commercial-grade notes — [`docs/research/`](research/roadmap.md)
- ✓ Owner overhaul shipped in 13 tested releases (v684–v696): problems up front + connection health, ~70% fewer reads on a repeat
  open, lazy folds, calmer colours, dark-mode fixes, alerts on any day, typing never wiped, close-of-day brief, catering desk,
  season planner + Ramadan plan, reviews + menu funnel on Around
- ✓ Other apps: menu site (privacy + reads, honest review prompt, hours, buttons), kitchen, cashier, captain, phones, counter
- ✓ Every algorithm touched was replayed on all days before shipping (table under B13)

Left for the owner to decide (not changed): the open Firestore rules and the service page without a sign-in; whether customers may
cancel an accepted order; Ramadan opening hours and iftar packs (the plan sheet lists the decisions).
