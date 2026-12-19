# Hayat menu — working rules for this repo

## Pushing
Majid has authorised automatic pushing **for this repository only**.
When a change passes its tests, commit and push it, then say what went
out. Do not wait to be asked. His general "ask before pushing" rule
still applies to every other project.

If the push is refused with *"not in this session's authorized
repository set"*, the repo has not been attached as a source for that
session. Say so plainly and hand over SHIP.bat rather than pretending
the change is live. A Cowork session with no `device_bash` tool cannot
run git at all — say that plainly too.

## Cloud sessions (Claude Code on the web, environment "Hayat menu cloud master")
Set-up for Majid: tools/CLOUD.txt (environment, allowed domains, variables). Setup script: tools/cloud-setup.sh
(playwright-core in /opt/hayat-tools, wrangler + firebase-tools global; NOTHING installed inside the repo -
the repo folder is the public website).
- Test the owner app: `node tools/harness/smoke.js --wide` (add `--cards` to list cards, `--day=YYYY-MM-DD`).
  It starts tools/harness/server.js (repo served, hayat-auth.js swapped for stub-auth.js = office role, reads
  from the real Firestore h-menu, writes dropped, no service worker) and drives $CHROME_PATH. Exit 0 = green.
  Same harness on the PC (.claude/launch.json "owner-test" points at tools/harness/server.js).
  For a one-off look: `node tools/harness/server.js . 8791 &` then Playwright against localhost:8791/owner.html.
- Push straight to main as on the PC (same auto-push rule), then curl sw.js / grep the deployed file.
- Workers: `cd cloudflare/traffic && wrangler deploy` (needs CLOUDFLARE_API_TOKEN + CLOUDFLARE_ACCOUNT_ID;
  never `wrangler secret put` a value yourself - Majid types it).
- Rules: only if FIREBASE_SERVICE_ACCOUNT is set: write it to a file outside the repo, export
  GOOGLE_APPLICATION_CREDENTIALS to it, `firebase deploy --only firestore:rules --project h-menu`, delete the file.
- Not reachable from the cloud: the shop PC (VMENU, Day Log, print agent), .bat files, the session scratchpad
  data of PC threads (realdb*.json). The harness cache ($HARNESS_CACHE or <tmp>/hayat-harness-cache) holds
  business data - never commit it.

## Before saying anything is live
Check the deployed file, not the local one. Several times this project
has had a version number bumped while the code behind it was stale:

    curl .../sw.js         -> the cache version
    curl .../shop.js       -> grep for the feature you just added

A version number is not evidence. The code is.

## Syncing to Majid's machine
`device_commit_files` has been seen to write a **stale copy** when the
same staged path is reused. Always stage under a fresh directory
(`/mnt/user-data/outputs/v<NN>/`) and read the file back with
`device_stage_files` to compare the byte count before telling him to
commit.

## The site
- One page, hash routed. `index.html` holds the app and inlines the
  data files; run `python3 build.py` after editing config/menu/lang.
- Bump `const CACHE` in `sw.js` every release or nothing updates.
- `shop.js` holds cart, orders, riders, and the consoles. It is one
  big IIFE; the only globals are `window.SHOP` (store, route, and a
  few test hooks) and `window.MENU`.
- Firebase project is **h-menu**. `firebase.json` + `.firebaserc` are
  set up, so `npx firebase deploy --only firestore:rules` works.

## The counter — #/admin/pos
A till for staff, added Oct 2026. Four research findings decide its
shape; they are written out at the top of the POS section in
`shop.js` and should not be undone casually:

- **The usual grid is frozen.** Computed once per page load from past
  sales (`posFavourites`) and never re-ranked while somebody is using
  it. CommandMaps (Scarr & Cockburn, CHI'11): a spatially stable flat
  layout was 34% faster than menus, errors 0.6% vs 9%. Live
  re-sorting destroys exactly that.
- **Never more than two taps.** Zaphiris depth-vs-breadth: 8x2 took
  20.3s, 2x6 took 36s. Picking a category SHORTLISTS the grid in
  place — it does not navigate and does not move the scroll.
- **Search beats the category.** Typing searches the WHOLE menu; the
  open category steps aside visibly, with a one-tap chip to narrow it
  back. A search that silently only looked inside the open category is
  the classic failed search.
- **Tiles are at least 1cm square** (96px). Parhi/Karlson/Bederson.

Other counter facts:
- Three modes: takeaway / dine-in / delivery. Dine-in needs a table,
  delivery needs phone + address, takeaway needs nothing.
- **Tokens are generated, not typed**: `posNextToken()` reads the
  highest `token` on today's orders and adds one.
- "Who it is for" is folded shut; the token leads the panel. Majid
  asked explicitly that a name field not sit at the top.
- **Open bills** strip at the top of the panel lists every live order
  (any source, not delivered or cancelled). Edit resumes it onto the
  till; Place becomes Update bill.
- Updating an open bill sends the kitchen **only the delta**
  (`posDelta`), not the whole meal again.
- **Workflow (v205).** Send KOT is guarded: it says why it is off
  ("No changes", "Pick a table"). Every line keeps `at`/`by`/`rounds`;
  every KOT goes in `o.kots` (kind kot|cancel) and every edit in
  `o.edits`. Removing a sent item needs a reason and prints a CANCEL
  ticket. Bill = preview then Print bill (`dueAt`, `dueCount`), then
  Settle. F2 / "Open bills" = full-screen board (`posBoard`).
- **Kitchens** live in `settings/print.kitchens` (name, printer IP,
  copies, cancel tickets on/off, categories, items, default). Printers
  are mirrored to the old main/front keys for older print agents.
  The KDS maps dishes by name separately. `tests/pos-flow.test.js`
  is the end-to-end simulation (40 checks).
- **KOT chips**, one per kitchen the items reach, from the existing
  `kotStation()` main/front split. Preselected from `autoKot()`.
  Nothing prints that is not lit. `printJob(o, kind, auto, only)`
  takes the station list.
- All of it writes to the same `orders` collection the website uses,
  marked `source:"counter"` with `mode` and `token`. There is no
  second database: the KDS, the print agent, the riders and the day
  ledger all read `orders`.

## Owner forecast - tuned Oct 2026 (v208)
Tuned by replaying every hour of 1 Sep - 9 Oct with the app's own code
(sandbox: /home/claude/fsim, model.py mirrors fcModel0/fcLive to within Rs 0.50).
Day-total miss 12.1% -> 8.8% on 25 Sep-9 Oct, 9.9% -> 7.4% on unseen days.
- Base: same weekday, last 6 weeks, weighted x0.7 per week back, trimmed.
- Spike guard (fcHours): a past hour over 2x its weekday-hour median is cut to 2x.
- Growth: last 28 days vs the 28 before, full weight, capped +-15%.
- Salary days 1st-4th: lift learned from past months. A holiday and a salary
  day do not stack (the bigger counts) - 2 Oct 2026 overshot by 23% when stacked.
- Live: rest of the day moves by a QUARTER of today's pace (share*0.25).
  Full pace overshot badly (8 Oct: app said Rs 1.10L at 16:51, day ended 81K).
- Week-of-month, busy/slump hours, last-3-hours pace, Prophet: tested, no gain.
- PRE-BOOKINGS: any bill over Rs 4,000 counts as a pre-booking (isLarge, PRE)
  unless LARGE says large:false ("Not a pre-booking"). Past days are scanned
  once by preScan() into settings/large_orders (s = days checked). Expected
  pre-bookings: vm_prebook/{day}.e; the forecast adds max(entered, billed).
- v209: Tomorrow tile (tmCard, fcModel of the next day + its pre-bookings,
  +-25% range). fcModel0 only learns from FINISHED days (d<bizToday).
  Replay screen shows "Forecast made at hh:mm" (fcAt): next hour, next 2 hours,
  day close, each against what really happened. 5-method replay (A old, B v208,
  C clean history, D similar days, E mix): B/C/D/E all ~9%, none clearly better,
  so B stays. Patterns page rewritten in plain words; its own ptForecast card is
  gone - "Next 7 days" uses fcModel, so there is one forecast in the app.
- v210: month TURN (29th-4th) replaces salary 1st-4th (+14%/+17% vs a normal
  same weekday, Jul-Oct); mid-month (8th-21st) dip learned and counted at half;
  a dip multiplies with a holiday, only boosts use max(). Hour shape smoothed
  0.1 to each neighbour. Replay: day 8.8->8.0%, unseen 7.4->5.8%, 2-4pm at 2pm
  25->22.5%. Hour-by-hour method switching (B/C/D) won on tuning days only and
  lost on unseen days - not used. Floor: even knowing the day total exactly,
  the next-2-hours miss is ~25% (bills land when paid).

## Money tab - expenses (v211)
`expDaily(pay,P)`: money paid OUT day by day for the chosen period, split goods
(paid to suppliers) / salary / other, one stacked bar per day, a day list with
every entry. Majid: supplier bills duplicate the item-wise purchases, so the old
"supplier bills vs paid out" chart (spDaily) is no longer shown. payKind also reads
the remarks for salary/wages. Days with a possible duplicate entry carry "2x".

## Cash tab (v212)
Built on the existing chain (vm_cash/{day}_{open|close}, cashChain). The TOTAL
(cash + bank) is what is judged - customers pay cash for someone's GPay and back,
so a cash/bank split difference is not a loss. "Money with us" card: total now,
corrections (every actual entered, with short/over), Set opening balance (any
date, start of day) and Enter actual. Day table: opening, + cash, + card/UPI,
- paid out, = should be, actual, difference (short red / over green / within
Rs 100 = matches). Split bills use the record's cash/card/credit fields.

## Replay - Floor view (v213)
Isometric canvas (isoPlan/isoPeople/isoDraw, RP.view 'iso'). People come from the
bills only: a dine group walks in at createdAt, sits at a table of its section
(bills often have table=null, so a free table of that section is assigned), a
waiter walks over at every KOT and at dueAt, the group leaves at settledAt.
Counter customers queue at the counter, riders pick up at dispatchAt/dueAt.
pax is never entered: group = bill / Rs 350 (1-6). rpTick does NOT rebuild the
canvas each tick (no flicker); requestAnimationFrame interpolates the clock.
Phones: canvas is >= 760px wide inside a sideways scroller. CCTV: declined for now.

## Service sim (sim.html) - data source (v214)
The old "Hayat VMENU Sync" task (vmenu_sync.py -> vm_bills / vm_days / vm_open)
stopped, so the sim showed only today with 0 bills. The sim now reads what the
"Hayat Day Log" task writes: vm_meta/days (every day, newest first, up to 120)
and vm_daylog/{day}. Only dine-in bills (kind 'dine'); staff food, counter and
delivery are left out (Majid). dl2bill() maps a day record to the old bill shape;
past days are cached in IndexedDB under 'dl:'+day (old empty vm_bills copies
are ignored). Live tab: today's vm_daylog doc gives settled bills, open tables
and "last synced" (doc.updatedAt).

## Owner Today tiles + outlook + running total (v215)
- KPI order: Sales today, Unrealized (2nd, Majid), then Forecast + Tomorrow.
- Forecast/Tomorrow tiles are optional: "◔ Show" tile / "Hide forecast"
  (localStorage 'hayat-fc'). Hiding only hides the boxes; charts (Sales by
  hour overlay, Running total) always keep the forecast. fcToday() is no
  longer gated by FC.
- Outlook bar under the tiles (only when shown): Pessimistic / Neutral /
  Optimistic (FC_SCN, 'hayat-fc-scn'). fcAdj() moves the rest of the day so
  the total = total x (1 -/+ FC_BAND[hour]) and never below what is sold.
  Tomorrow uses +/-25%. The saved forecast log (fcRecord) is always neutral.
- runLine(): Sales tab "Running total", a step per settled bill, dashed
  forecast to day end (starts with open bills + pre-bookings so it ends at
  the tile's number), shaded likely range, yesterday + usual-weekday lines.
- rs() prints negatives as "−₹12,951". Cash tile: "Cash paid out"; expected
  in drawer shows "—" until an opening balance is set on the Cash tab.

## Service sim video for WhatsApp (v216)
WhatsApp needs H.264 MP4 with the index (moov) at the front. Chrome's
MediaRecorder gave WebM / VP9 / fragmented MP4 at 1080p 8 Mbps, so it failed.
recStart() now builds 1280x720 20 fps ~1.2 Mbps frame by frame with WebCodecs
VideoEncoder (avc1.42001f / 4d401f / 640028) + assets/mp4-muxer.esm.js
(fastStart in-memory), same as the owner replay. Then "↗ Share to WhatsApp"
(navigator.share files) + Download. Old browsers fall back to real-time
MediaRecorder and say when the file is not H.264. Playwright's Chromium has no
H.264 encoder: t-simrec.mjs with VP9=1 swaps RV.mux='vp9' to test the path.

## Owner menu, rain, Sales time slider, top items (v217)
- Menu: the day pill (‹ date ›) is in the top bar; the bottom is one row of
  tabs Today · Sales · Money · Insights · More that slides away while
  scrolling down (#dock.hid) and comes back on scroll up / near the top.
  Money = Cash & bank | Spends, Insights = Patterns | Similar days | Forecast
  lab | Compare (TSUB chip row, .subnav; TLAST remembers the last page).
  More = Replay, Bills, Items + the period chips. Fold button removed.
- Rain: Open-Meteo forecast API (free tier = non-commercial, CC-BY 4.0;
  Majid chose "free for now" 10 Oct 2026 - switch to the paid API Standard
  plan before relying on it). Owner app pulls on open and when the last
  pull is over 6 h old (checked every 30 min): first pull 92 past days, then
  7. Stored in settings/weather {at,src,lat,lng,days:{date:{r:[24 x0.1mm],
  p:[24 %]}}} by clock hour IST, max 400 days. Shown under Sales by hour
  (wxNote) and on the Tomorrow tile. Not used by the forecast yet - the
  rain-vs-sales check comes first.
- Sales time slider: "⏱ Time slider" chip on the Sales tab, hidden until
  tapped. The row lives in the dock (#dockTime) so dragging survives redraws;
  it sets TCUT, so the whole page shows the day as of that minute. Steps
  5 / 10 min or Smooth (1 min every 60 ms on Play). Closes when leaving Sales.
- Top items (Items + Sales tabs): share strip Top 5 · Next N · Others and
  ranked bars Top 10/15 + Others ('hayat-topn'). Colours = dataviz reference
  slots 1-3, validated light and dark. No pie: 16 slices can't be read.

## Sales vs spend (v218)
Period view: "Sales vs spend" opens Overview and Money (ssCard): totals Sales /
Spend / Net / days spend > sales, a bar pair per day (tap = open the day) and
running totals as two lines. Overview also has "month by month" (ssMonths, last
6 months, with a Month/Sales/Spend/Net table). All from the day index
(INDEX[d].rev, INDEX[d].paidOut = money paid out) - no day docs loaded. Today
uses the live DOC. Colours = dataviz slots 1-2, validated light + dark.

## Spends easier to reach (v219)
Period bottom tab "Money" is now called "Spends". Tapping a day on Sales vs
spend opens that day's spends sheet (spDaySheet: sales of the day, paid out,
supplier bills, every entry, Remove for duplicates, "open the whole day").
The Overview card links "all spends ->".

## Spends by item line, compare days, items pie (v220)
- The cashier now enters each day's spends as ONE purchase bill (supplier
  BARATH TRADERS / CASH) with lines VEGETABLE, K-P CHICKEN, BUILDING RENT,
  PETROL, SALARY... spGrp(name) groups each line: SP_SAL -> Salary, SP_RUN
  (rent, gas, diesel, petrol, auto, waste fee, cleaning, charity...) -> Running
  costs, else Goods. Checked on Oct 2026: 2,55,849 / 57,100 / 1,50,920 =
  4,63,869 total. buildMonth tags lines (SNAP_V 4); a bill whose lines do not
  add up gets a "(not itemised)" line for the gap.
- expDaily(pay,P,sp): a day with bill lines is split by its lines and its
  supplier payments are skipped (same money); a day without lines uses the
  payments (purchase payments sorted by their note).
- Spends page = Expenses day by day (each day opens to its lines), Possible
  duplicates, Spend (opens item by item), Salary, Compare two days (spCompare,
  SPC). Sales vs spend only on Overview; discounts moved to People;
  "by who was paid" only when more than one party.
- Top items: pie (donut) of the top 5 + Others, then ranked bars.
- Oct 2026 duplicate: BARATH TRADERS 32,780 on 3 Oct (purchase 67, 1 line,
  payment 57481) is a broken first save of 2 Oct (purchase 68, 11 lines).

## One menu + spends day by day (v221)
- Bottom menu is the same for a day and for a span: Live · Sales · Spends ·
  Items · More. Day: floor / sales / buy (+ Cash & bank chip) / items; More =
  Replay, Insights (Patterns, Similar, Forecast lab, Compare), Bills. Span:
  Live jumps to today (data-golive), Sales = overview, Spends = money (+ Cash
  & bank chip), Items; More = People, Voids.
- Spends · day by day (expDaily) is the first card on Spends: every date,
  newest first, opens to its lines in spTable (Item · Qty · Unit · Rate ·
  Total · Group · bill/paid to); "open all". Day view Spends starts with
  daySpendCard(DOC) built by spRows(doc) (bill lines + gap + payments no bill
  covers). "Spend · whole period" = the item list for the span.

## Service worker: a page that fails to load shows itself, not the menu (v222)
sw.js used to answer EVERY failed page load (weak signal, GitHub Pages mid-deploy)
with ./index.html, so owner.html "redirected" to the menu. Now each page that
loads is cached and a failed load shows the cached copy of that same page;
index.html only when nothing is cached. Owner URL:
https://personal-majid.github.io/hayat-menu/owner.html

## Sales by hour = ORDER time (v224)
Late-closed deliveries/counter bills (paid 1-6 h after the order, ~Rs 6,355/day,
Rs 2,828 of it in the 00:00 hour - Sep 2026) sat in the last hours by pay time,
and the live forecast ALSO added today's open bills: closing counted twice.
- hbucket() buckets by createdAt (hbucketPaid() keeps pay time). Today's forecast
  hours = paid + open (non-staff) bills in their ORDER hour; fcLive open = 0. fcAt
  the same at minute v. Sales by hour shows open bills hatched in their order hour.
- Past days: ohScan() rebuilds each day by order time from its day log once and
  stores settings/ohours {v:1, d:{day:{h:[24], lg:{billKey:[hour,amt]}}}}; applyLarge
  uses OHS[d].h instead of the shop PC's pay-time hours (x.byOrder) and takes
  large orders out at their order hour.
- Replay, 15 Sep days, same 4-week history: day-close error at 21:00 23% -> 9%,
  at 23:00 14% -> 5% (bias +12% -> 0). fsim/ordertime.py.
- Running total stays at pay time (when money arrives). Later: daylog.py on the
  shop PC could write order-time hours itself.

## Food cost (v225)
Items (day and span): fcostCard - raw material used (chicken kg, rice kg, oil L,
fish kg, beef kg) = dishes sold x amount per plate (recGuess from the dish name:
Full mandi ~ 1 bird + 0.6 kg rice + 0.04 L oil, Half 1/2, Qtr 1/4, fish/beef mandi
1 kg per full, meals 0.25 kg rice...) x price; food cost %, margin, per-dish cost
per plate. "set prices & dish costs" (fcoSheet) -> settings/costing {price, fixed:
{DISH: Rs per plate}, rec:{DISH:{...}}}; a fixed cost per plate wins over the
recipe. Default prices are rough guesses (chicken 220/kg, rice 120, oil 170/L,
fish 650, beef 400) and are labelled "(guess)". Span view also shows goods
actually bought / sales as the reality check (Oct 2026: 34%).

## Closing time + one-hand date (v226)
- settings/shophours {close:'00:30', dow:{'0'..'6':'HH:MM'}}; closeMin(day) = minutes
  after 05:00. fcLive: nothing forecast after closing; the hour we are in only for its
  minutes before closing; "next hour" 0 after closing. "closes 00:30 · change" in the
  outlook bar opens hoursSheet (per weekday, with "last order usually" from cached logs).
- Date: tap the date = calendar straight away (calPop) with Today / This week / This
  month / Last month / Range chips. "›" hidden on today. Phones (<=640px): placeDay()
  moves .tday into #dock above the tabs (thumb reach, hides with the tabs); desktop:
  top bar.

## Outlook spread only on what is left (v227)
fcAdj used to set total = day total x (1 +/- band) and stretch the remainder to get
there - at 1:14 am a few hundred rupees of "rest" became +9% of the day. scnMult(F):
spread = band x total but at most the remainder itself (rest x0..x2). After closing
the three outlooks equal what was sold. runLine's likely range uses the same rule.

## Road traffic on Live (v228)
trafficCard(): TomTom Routing (free tier 20K requests/month, no card) for
settings/traffic {key, routes:[{n,a:[lat,lng],b:[lat,lng]}]} (default
Perinthalmanna <-> Malappuram). Read on open and every 10 min at most (cached in
localStorage 'hayat-trf'); now vs no-traffic minutes, delay, busy / some / clear.
Majid pastes his own key in "routes & key". Live crowd (Google popular times)
cannot run inside a web page (cross-origin + Maps blocks iframes) - stays in the
busy-board extension / Android collector.

## TomTom key fallback (v229)
trfKey(): settings/traffic.key (pasted in the app) first, else config.js
CONFIG.traffic.tomtomKey (already there - the menu map uses it), else CONFIG.tomtomKey.
Never write keys for Majid. Readings are cached per device only (localStorage).

## Staff login — roles, not just "office"
`crew/_list` gives names and roles; `crew/<id>` holds the code, which
the browser never sees. Signing in writes `staff/<uid>` and the rules
check the code and role against the crew record.

- `gateRoles(main, ["office","captain","waiter"], then)` is the door.
  `gate(main, then)` is the office-only shorthand.
- `STORE.signInCrew(who, code, roles, name)` tries each role the door
  accepts and keeps the first the rules allow. `STORE.signOutCrew()`
  drops the identity (a new anonymous uid).
- **Crew sign-in survives a reload** because boot reads `staff/<uid>`
  for anonymous users too. It did not before; only the office did,
  via sessionStorage.
- `isCrewRole()` / `myVoice()`: a waiter is crew, not a customer.
  Before this, counter sales were filed under the waiter's own orders
  and offered them the customer's cancel button.
- `dockAllows()` hides what a role may not open.
- Staff & codes lives in the Cleaning page (clean.html), office only.
  It already issues captain and waiter roles.

## Tests — tests/
    TEST.bat          all three suites
    RULES-TEST.bat    the rules only
    RULES-SHIP.bat    test, then publish to h-menu
    RULES-PUBLISH.bat publish without testing (no Java on the PC)

`counter.test.js` and `login.test.js` are Playwright; they serve the
repo folder itself on a spare port and swap the store for a stub, so
they never touch Firebase. Green = exit 0, so they drop into CI.

`rules.test.js` needs the Firestore emulator, which is a **Java**
program. Windows usually has no Java — that is why RULES-SHIP once
looked broken. It has never been run; treat the strict rules as
unverified.

## Traps that have already cost time
- **More than one Claude thread works on this folder.** On 7 Oct a
  thread wrote its own `shop.js` + `firestore.rules` over Majid's
  folder and silently erased another thread's counter (#/admin/pos)
  and staff-login work; it was restored by a 3-way merge on 8 Oct.
  Before writing ANY file to the PC: stage the PC copy first, and if
  it differs from the version you started from, merge — never
  overwrite. `git fetch` the SHIP snapshots too: they show what the
  other threads shipped.
- `index.html` declares `let L` for the language code. That shadows
  `window.L` for every later script, so Leaflet must be reached as
  `window.L`. A bare `L.map` is a string.
- The cart button is `display:flex`, so `[hidden]` does nothing to it
  without an explicit `#cartfab[hidden]{display:none}`.
- Python heredocs: a literal `·` in shop.js will not match `·`
  written in the patch. Match the real character, or edit by line.
  This has now bitten twice — once on `·`, once on `…` and `★`.
- **Reserved data- attributes.** `index.html` has a document-level
  click handler claiming `data-tab`, `data-go`, `data-var`,
  `data-star`, `data-start`. A counter tab named `data-tab` was
  swallowed by the gallery and navigated away mid-order. The counter
  uses `data-poscat` for this reason.
- `isTyping()` guards REPAINT so a cloud update cannot yank a
  half-typed field away. It must not guard the FIRST paint of a page:
  arriving with focus in a box elsewhere left the counter unpainted.
- A slow `STORE.crew()` read used to paint the sign-in box over
  whatever page you had navigated to. `gateRoles` now abandons a
  stale fetch by comparing `location.hash`.
- The counter styles come from the app.css palette vars
  (`--card`, `--line`, `--accentwash`, the `--t-*` scale). The first
  cut guessed a dark palette and looked wrong on the paper skin the
  restaurant actually runs.

## Rules — deliberately open
Majid has decided to **leave the live Firestore rules open**
(`allow read, write: if true`) because this is a hobby project. That
is his call and it is not a bug to fix unasked.

What that means, and what to say if it comes up:
- Everything works. No deploy is needed for any feature.
- Staff codes are **not** checked — the check lives in the rules. Any
  name plus any digits signs in, including as office.
- `customers` (names, phones, home addresses) is world-readable, and
  the project id is in `config.js` on the public site.
- `firestore.rules` in this folder is the full strict version and is
  NOT what is live. A lite middle version was offered: open
  everything except `crew`, `staff` and `customers`.

## Still open
- The office passcode is `1234`, in plain JavaScript (offline path
  only, but change it).
- `crowd/{place}` accepts any write carrying the literal word
  `ROBOT_WORD` — change it in the rules and the crowd robot together.
- `config.js` instagram handle is still the placeholder.
- The counter's "usual" grid falls back to menu order until counter
  sales exist, so it shows every size of the same dish at first. It
  self-corrects after about a day of use.
- 12 menu categories; research says 9 or fewer. Sides / Juices /
  Desserts are the obvious merge.

## v231 — 4-week weekday level · hourly traffic log
- fcModel0: day LEVEL = last 4 same weekdays (FC_VARIANTS on same.slice(-4)); HOUR PATTERN = last 6 (trimmed mean when ≥5), scaled to the level. Sunday 11 Oct ≈ ₹85K (old ≈ ₹77K). 51-day bias −10.8% → −4.9%.
- trfLog(out): after each successful TomTom read, saves once per clock hour to settings/trf_YYYY-MM → {d:{YYYY-MM-DD:{HH:{at, r:[{n,now,free,delay}]}}}} (merge). Missed hours are fine. In-memory TRF_LOGGED guards repeats; failures retry next read.
- Future: join trf_* with order-time hours (settings/ohours) to test traffic delay as a forecast signal once a few weeks exist.

## v232 — Full-only dish costs · monthly fixed costs · profit
- sizeOf(name): "X FULL/HALF/QTR" → family X, size 1/½/¼. settings/costing.full[family] = Full cost; Half = ½, Qtr = ¼ (fixed, Majid's choice). Old per-size `fixed` entries move into `full` on next save.
- fcoSheet: one row per dish family, every dish sold in the view (no top-30 cap), search box, live Half/Qtr preview. Per-dish raw-material inputs removed (old `rec` still honoured).
- settings/costing.oh = monthly {salary, rent, power, gas, other}; ohSheet. fixOf(k) (not ohOf — that's order-hours).
- profitBlock in the Food cost card: Sales − goods bought (period spends; day view = food-cost estimate) − salary (monthly × days/30; blank = spends paid) − running costs (spends) − rent/power/gas/other × days/30 = net; break-even sales/day = fixed per day ÷ (1 − goods%).

## v233 — fixed costs shared across dishes
- fxMonth(m): month of the viewed day/period, via monthDoc (cached 30 min; cleared when settings/costing changes). Fixed so far = salary (spends paid this month, or monthly × days gone/days in month if entered) + running (spends) + rent/power/gas/other × days gone/days in month. pct = fixed ÷ month sales so far.
- Food cost card: "Fixed costs share" tile; per dish: Food / plate, Fixed share (= price × pct, i.e. by sales value — Majid's choice), Profit / plate.
- Day-view profit block: salary/running fall back to month-so-far ÷ days gone.
- Early in the month the % runs high when salary is paid upfront; it settles as sales build.

## v234 — gas from spends
- SP_GAS (/\bgas\b|lpg|cylinder/i): spendSplit puts these lines in their own `gas` bucket (out of running / goods). Manual Gas box removed from monthly costs (FCO.oh.gas ignored). Gas counts in the fixed-cost share and shows as "− Gas (LPG) · from spends" in the profit block.

## v235 — monthly costs list · bulk ₹/day · weights
- Salary is AUTOMATIC from spends (FCO.oh.salary override dropped). FCO.ohl=[{n,v}] = lines paid outside the app (extra salaries, outside rent, power…) ₹/month → × days/30 in profit, × days gone/days in month in the fixed share. Old FCO.oh rent/power/other read as lines until first save.
- FCO.bulk = rice/oil/masala ₹/day. When set, SP_BULK purchase lines go to a `bulk` bucket and are left out of goods; profit adds bulk × days; day view uses the food estimate without rice & oil.
- Weights: FCO.wt {birdKg, rice, oil, fish, beef} per Full mandi (WT()); FCO.recF[family] = a dish's own kg per Full (⚖ in the dish sheet), Half/Qtr scale ½/¼. recOf: rec[exact] → recF[family] → recGuess.

## v236 — Tomorrow lab (Live tab)
- tmCardBig(): Tomorrow · <day>. Methods: A) days like today (tmMatch: half money so far, half running total, on fcHours) → their NEXT day's nrev; B) last 4 / 8 days on tomorrow's weekday; C) fcModel(t).plan. Filters (TMR.f): same weekday / any day / same situation (dayTags SK flags), top 5/10/15; saved in localStorage 'hayat-tmr'.
- dstats(): n, median, mean, SD (+CV), P25–P75, min–max. NOTE: `stats()` is the app's day-stats function — do not reuse the name.
- tmBacktest(): last 30 finished days, each method using only data before that day (A uses the full previous day). Off by = mean abs % error (+bias); Inside range = share of actual within P25–P75 (C uses ±25%). Best guess = lowest error with ≥8 replayed days.
- Hour band: P25/median/P75 of fcHours over the last 8 same weekdays (SVG).
- Viewing a past day: Tomorrow = the next day; only data before the viewed day is used, and the actual is shown.

## v237 — Juice counter (Items, day + period)
- juiceCard(itemMap, byDay): bills have no drink category, so names decide. DR_SOFT (brands/bottles) wins over DR_JUICE (juice/lime/mojito/shake…). Cost lines: DR_JCOST (fruit, lemon, mint, ice, sugar…) → juice; DR_SOFT → bottled. Milk left out (also tea/kitchen).
- Bottled drinks are bought one month and sold the next → their cost % is over the last 3 months: drink3m() sums month snapshots (monthDoc, cached 30 min). Day view spend lines via dayLines(DOC) (spRows).
- "What was matched" lists every name used, so wrong matches are visible.

## v238 — tab carry-over · DM notes are deliveries
- tabCarry() (start of render): switching day ↔ period keeps the same kind of tab (sales↔overview, buy↔money, cash↔cash, items↔items; Live → Sales). Only when the caller did not set TAB/PTAB itself.
- DELIV_WORDS (/^(d\.?m+\w*|hd|h\.d|deliver…|zomato|swiggy)/): counter bills with such a note are kind 'delivery' (r.viaNote), never staff. Before, "DMM"/"dmmm" ≤ ₹300 fell into staff food (ORDER_WORDS only had dm\b). No "not dispatched" alert for viaNote bills.
- SNAP_V 5: month snapshots rebuild so sales include those bills.

## v239 — bills list: Where
- secOf(r) in the bills list (wide table "Where" column + phone card): Delivery / Counter / the section in title case (Ac, Non Ac, Hut, Juicy Hut, Parcel; FLOOR table section if the record has none); dine bills with a section but no table get "· no table" (waiters skipping the table number, mostly Non AC).

## v240 — traffic history
- trfHist(): "history" link on the Road traffic card. Reads settings/trf_YYYY-MM for this + 2 previous months; grid = days (newest first) × clock hours in business order (from BH0), cell = extra minutes (delay, or now−free) for the chosen route; "Usual" row = average per hour; day sales (nrev) beside each day; tap a day to open it. Green <4, amber 4–9, red ≥10.
- Readings exist only for hours when the app was open (trfLog). Hourly-always needs a Cloudflare Worker cron (offered, not built).

## v241 — traffic hint on the forecast (numbers unchanged)
- trfUsual(): loads settings/trf_* (3 months, cached 1 h), usual extra minutes per clock hour (avg of both routes, today excluded). trfHint() in scnBar: latest reading (≤45 min old) vs usual at that hour → "roads busier / quieter than usual / as usual for HH:00" (busier: ≥3 min and ≥1.4× usual; quieter: ≤−3 min and ≤0.6×); "learning (n/3)" until 3 past readings exist at that hour.
- Deliberately NOT in the forecast math yet (Majid's choice). After 2–3 weeks: measure traffic deviation vs sales-vs-forecast per hour, then add a capped nudge only if it helps.

## v242 — everything by ORDER time, unpaid included
- soldRecs(R,day): settled + open/due (not staff), large orders out. Used by pace (today), running total (steps at createdAt; key shows "incl. ₹X not paid yet"), similar days (simBase). Forecast (fcToday) and hourly bars already did this; history hours (INDEX.hours ← OHS) are order time with large orders removed.
- Sales KPI stays = paid; Unrealized = the unpaid part. Pace today = Sales + Unrealized (test t-pace).

## v243 — "count unpaid bills" tick
- FC_UNP (localStorage 'hayat-fcunp', default on) in the forecast bar (scnBar). soldRecs() honours it, so the forecast (fcToday now uses soldRecs), pace, running total and similar days switch together. Off: paid bills only; Pace title says "paid only".

## v244 — last paid-time spots moved to order time
- fcAt realWin (replay "real next 60/120 min"), large-order hour (lgSet, auto-large), large-order list per hour (LGREV) now use createdAt (settledAt only as fallback). Rule: every hourly stat is by when the bill was MADE.

## v245 — Week on week (Month → Sales)
- weeksData(16): Mon–Sun weeks from INDEX (nrev = large orders out, finished days only); avg a day, % vs the week before, 4-week moving average. Only the current week is "still running" (light bar); older weeks with <4 days of data are dropped.
- weekCard() sits after "Sales by day" in period overview. Forecast details (fcSheet) growth row links to it (#fcWeeks → this month, Sales).

## v246 — new bill + void alerts (in the app)
- alCheck(DOC) on every live vm_daylog snapshot (today only). First snapshot = baseline. New record key → green banner "🧾 New bill · KOT · where · waiter · ₹ · items"; more r.edits than before → red banner "✂ Void · KOT · item from→to (reason) · by". Tap a banner = open the bill (drill). Max 4 banners, bill 15 s / void 30 s.
- Sound: WebAudio two-tone (void lower), unlocked on first tap (phones block sound before a tap); vibrate on Android; tab title flashes.
- 🔔 / 🔕 in the top bar (localStorage 'hayat-alerts'). Only while the app is open; alerts arrive as fast as the shop PC syncs (~1 min).

## v247 — Live tab order · New orders · Days like today
- Live order: New orders → Unrealized (open orders) → Tables → Road traffic → Days like today → Needs attention → Tomorrow → Kitchens.
- newOrders(): bills made in the last 60 min, newest first (5 on phone, 8 on PC): time, minutes ago, where, KOT, waiter, remark, items, ₹, paid / open / bill printed; tap = open the bill.
- likeToday(): compact Similar days for today (simDays rows, current SIM filter): "days like this finished at" range + middle, top 3 matches; tap = Similar days page.

## v248 — new top boxes (release 2 of 4)
- kpis(): .kpis.top4 (2×2 on phone): Sales today paid+unpaid (paid / unpaid + split) · Forecast today (still to come, bills ~N, avg, next hour, ⚙) · Bills paid+unpaid N / ~forecast, avg now vs forecast avg · Next 10 minutes ₹ + bills · Tomorrow. Seats / table time / cash-card / paid out in a second row.
- abRef(day, todayAvg, n): avg bill to expect = blend of today's avg (weight n/(n+25)) and last 4 same weekdays (nrev/bills). Forecast bills = bills now + still-to-come ₹ / abRef. fcNextMin(F,mins): forecast rate for the minutes left in this hour, spilling into the next.
- Unpaid always counted (FC_UNP const true, tick removed). Outlook / closing time / pre-booking / hide moved behind ⚙ on the forecast box (FCSET.open → .fcset with scnBar). Traffic hint on its own line under the boxes. Time slider moved below the hourly chart + running total.

## v249 — quick fixes (release 1 of 4)
- Traffic extra minutes = max(TomTom trafficDelay, travel − no-traffic travel): TomTom's delay only counts reported jams, so history was all 0. History/usual/hint recompute from saved now/free.
- Traffic read every 15 min while open (and at once on open if the last reading is older); trfLog key = 15-min slot "HH:MM" (old "HH" keys still read); history and usual group slots by hour (average).
- trfNote() under the hourly chart (next to rain): roads heavy / medium / light, +min vs normal.
- swipeTab(): swiping the page = next / previous bottom-bar tab (day: Live·Sales·Spends·Items; period: Sales·Spends·Items, swipe right from Sales = Live). Date only via ‹ › / calendar.
- Grids: dotted minor line halfway between labelled lines (yscale bars; runLine + weekCard SVG).
- catCard(): Items by category (name rules CATS; drinks via drKind), <details> per group, open state kept (CATOPEN). In Items tab and Sales tab after Top items. DR_SOFT also matches DEW, COCO COLA, MENIRAL, "ml"/"ltr" sizes.

## v250 — charts (release 3 of 4)
- billsCard() (Sales, after running total): Bills / Guests (footfall) / Avg bill per hour, order time, every non-staff bill paid + unpaid. Today solid with dots; forecast dotted = F.rest ÷ abRef (guests × today's guests-per-bill); usual weekday thin (last 4 same weekdays from OHS b/p/h). guestsOf(r): dine pax when entered, else 1.
- ohOf now also stores b (bills) and p (guests) per hour; ohScan rescans days missing b (office role, once).
- Top boxes and bills chart count the same thing: non-staff bills, paid + unpaid (large orders included).
- itemsOf() includes open/due non-staff bills (top items, categories, food cost, juice counter see unpaid too).
- Compare tab "Last 7 days": today's bar stacks paid + unpaid (hatched) + forecast still to come (dashed).

## v251 — similar days by ₹ / bills / avg bill · replay to closing (release 4, part 1)
- SIM.metric (localStorage 'hayat-simm'): 'amt' | 'bills' | 'avg'. simMetricToday() / simMetricDay() (other days from OHS b/h). Matching (md, cells, running total) uses the metric; "how it ended" (sofar, rest, end) stays in ₹. Days without OHS.b are skipped; a note says how many days are ready.
- rpCurve(): bills at ORDER time incl. unpaid; for today, after now the forecast (F.rest) is added as quarter-hour points (flag p[2]=1, c.fcFrom). Cached 5 s for today. rpEnd() today = closing on the forecast, so Simulate / Replay play and slide to the end of the day; today's line is dashed (.fcl) after now.
- Still to do (part 2): blended forecaster (weekday level, similar-days, trend) weighted by 30-day backtest scores; bills forecast from OHS b once enough days have it.

## v274 — owner: a useful screen before the day's first bill
- render(): no day log for TODAY -> dayStart() instead of the empty "No day log" note (past days keep the note). Cards: ☀️ Today's outlook (fcModel(DAY).plan + preFor pre-bookings, busiest lunch/dinner hour, rain), 🌙 Yesterday / Last open day (lastOpen(): newest INDEX day with sales; nrev, bills, avg, ▲/▼ vs last 4 same weekdays) with Whole day / Items / Spends / Cash, 📅 So far (this week / this month from INDEX, "starts today" when empty) with This week / This month / Last 30 days / Last month (loadPeriod), 🔎 Analysis (Days like…, Replay…, Pick any day). "First bill usually around HH:00" from OHS of the last 4 same weekdays; amber warning when it is past that +1 h and nothing arrived (shop PC / Hayat Day Log). wireDayStart(). Test t-daystart (6).

## v278 — Space planner (planner.html + planner.js + planner3d.js) · first part of the hotel app
- Office drawer "📐 Space planner" (shop.js officeDock key planner; captain/waiter/kitchen/cleaner don't see it). Phone-first, works offline.
- Plan = {v,id:'demo',name,grid:.1,floors:[{id,name,items:[]}],at}. Items in METRES: space {type (STYPES: room, suite, bath, wash, corridor, lobby, reception, restaurant, kitchen, store, clean, laundry, banquet, office, staff, stairs, garden, parking, other), shape rect|circle|tri|poly (pts 0..1 of the box), x,y,w,h,r°, guest rooms: no, cat, beds, guests, rate}; obj {t (LIB/OBJ: bedroom, bathroom, restaurant, kitchen, store, cleaning, lobby — real sizes, height, lift), x,y,w,h,r}; door/window {sp (space id), e (edge), t (0..1), w, side, flip} — openings ride on a space's wall, so they move with it.
- 2D (SVG in screen px): draw Space (type → shape → drag; any shape = tap corners), Door/Window = tap a wall, Objects go into the selected space. Select: drag (10 cm snap + magnets to straight walls), corners resize, ⟳ turn (15°, Shift free), R / Ctrl+D / Delete / arrows / Ctrl+Z,Y. Moving or copying a room carries what is inside (+ its doors); removing a room removes its doors. Floors: add empty / copy (room nos +100) / rename / remove (second tap). Pinch + wheel zoom, ⤢ fit.
- Checks (⚠ n to check, tap = jump): outside every space, through a wall, sitting on another object, no door, guest room without number / duplicate number / <9 m² / no bed / no bathroom / no window, bath without toilet, kitchen without range / sink / fridge / hood, range not under the hood, door blocked (60 cm), guest rooms overlapping.
- 3D: three.js r160 bundled in assets/three (OrbitControls import rewritten to the local file), loaded only on 3D. Floors coloured by type, walls per edge with door gaps + lintel and window sill/lintel + glass, simple objects (beds with pillows, chairs, tables, WC, shower, stairs, hood, burners). Low walls / All floors (stacked) / Top view.
- Saved: localStorage hayat-plan-v1 at once; cloud plans/{id} {name, at, by, json (string — Firestore refuses nested arrays)} when signed in as office/cashier; newer cloud copy loads unless this device has unsaved edits. Menu: Summary (rooms, guests, seats, full-night ₹, area by space), Rooms for booking (the list the booking module will use), demo hotel / blank, rename, PNG, plan file save/open (bad files refused).
- Demo hotel: Ground (lobby + reception, 48-seat restaurant, kitchen with ranges / tandoor / mandi oven under hoods, store, housekeeping, washrooms, stairs + lift, service corridor) + First / Second (10 rooms each 101–110 / 201–210, Standard twin ₹2,400 / Deluxe king ₹3,200, attached bath by the corridor). Every floor passes the checks.
- Tests /home/claude/t-plan.mjs (demo + 3D render), t-plan2.mjs (30: draw, door/window, object, move/resize/rotate, undo/redo, poly/circle/triangle, copy/delete, floors, rooms list, warnings, reload, plan file, PNG, demo all good) at 390 and 1300 px.
- Next: room booking (calendar on these rooms), housekeeping status per room, restaurant tables → captain floor, kitchen planner rules (work triangle, clearances).

## v277 — captain: notes you can't miss · colour · payments v2 (part, credit book, ref, undo, refund)
- Item notes are their OWN field (`lines[].note`), never inside the size label → never on the customer's bill. Kitchen copies (kots[].lines + print jobs) carry `label` = size + "NOTE: …" (old print agents / KDS still show it) + `base` (size) + `note`. Helpers lab0 / kLab / kLine / noteChip.
- 2+ of the same dish: note "Just 1 / n−1 / All" (splits the draft line). Sent dish tap → lineSheet: change note (KDS updates live, printed ticket does not — toast says so; logged in edits kind:'note') or remove.
- Table note `o.note` (📌): ⋯ → Note for this table, or tap the banner; before the first KOT it waits in the draft (onote) and joins the order; on every kitchen ticket note box (tkNote) + KDS (blue 📌 box) + floor tile pin. FIRE keeps the notes.
- KDS: item note = bold amber chip under the dish, lines with different notes never merge.
- print_agent.py draw_kot: prints base + "NOTE: …" bold when present (needs the shop PC agent updated; old agent still prints the label). print.html: customer bill never prints l.note.
- Colour: K-round colours r1–r6 (chip, line edge, qty, kitchen list), tinted Bill / Items / Last KOT boxes.
- Payments v2: modes Cash · UPI · Card · Credit · Split. o.pays on an OPEN bill = part payments (each {mode,amt,at,by,crew,ref?}); bill closes when they reach the total. Cash short → "Take ₹x now · rest stays". UPI/Card: amount pill (part) + optional Ref/UTR. Credit: name (required) + phone (optional, 10 digits 6–9, +91 ok) → `credit{party,phone,amt,at,by,recv[]}` + `creditOpen:true` (queried any day) → Bills → 📒 Credit book (grouped by person, Receive part/full with mode + ref). Undo payment: 10 min for anyone, office/cashier any time; refused if credit money came in, a refund exists, or the table has a new bill; logged in `undone[]`. Refund: office/cashier, ≤ money paid, logged in `refunds[]`. Paid today = money in today (part pays + credit received − refunds; credit given shown apart).
- Tests: capt/t-capt7 (22 notes), capt/t-capt8 (28 payments); t-capt updated (tap dish → Remove).
- Owner simplified: top boxes = 4 (next 10 min inside Forecast; Tomorrow lives in Live → Outlook); "More numbers ▾" folds seats/table time/cash-card/paid out; Live = new orders, alerts, unpaid, tables, ONE Outlook card (☀️ Today | 🌙 Tomorrow tabs, outlook/outWire, remembered), kitchens, More (traffic); Sales = by hour, running total, bills per hour, top items + "More on this day ▾" (breakdown, pace, bill times, waiters, upsell, tables, voids, discounts); Month/range = averages, 3 boxes + More numbers, core cards + "More analysis ▾". moreG(key,title,what,html) + moreWire (state in localStorage hayat-more); Find opens closed More. Plain words: Ordered · not paid yet, Weekly rhythm, Signals (weather, salary days…), Middle day / Swing / Usual range.
- Replay fixes: today's forecast in rpCurve is always made at the REAL now (TCUT/NOW reset around fcToday) and starts after the last real bill; all points sorted → no stray flat line / backwards path when the replay was played from earlier in the day. After now the strip says "Forecast made now (hh:mm) · from <clock>" using the live curve. Open bills at a minute count sum(r) (was ₹0). Test /home/claude/t-v277rp.mjs (5), owner t-v277.mjs (9).

## v276 — owner: averages up front + 🔍 Find from the menu
- Live + Sales: "📊 Average a day" strip right under the top boxes — this week / this month / last 30 days / last 4 same weekdays (full days BEFORE the shown day, from INDEX); ▲▼ % = today's forecast (live, forecast on) or the shown day's sales against each; tap opens that span (avgStrip / avgWin / avgWire).
- Week / month / range: "📊 Averages" band FIRST (perAvg): avg/day vs previous, avg bill + bills/day, Mon–Fri vs Sat–Sun, best + slowest day (tap opens the day); today left out until it closes. The old Avg/day + Avg bill boxes removed from the row below (no duplicate numbers).
- Find: magnifier icon in the menu ("Go to" sheet) only. Bar under the top bar: every match on the page marked, n / N, ↑ ↓ / Enter / Shift+Enter walk them (scrolls to centre, opens closed <details>, pulses the row/card), Esc / ✕ closes and removes marks. Survives live re-draws (fAfter in render). "On other pages" = page names + headings learned as pages are seen (localStorage hayat-find) → tap opens that page at the match.
- Test: /home/claude/t-v276.mjs (19).

## v275 — Stock bill reader never invents lines
- stock-read.js: packet text (MRP / best before / net wt / mfg / batch / www) skipped (RX_JUNK); names must be real words (wordy); amount must be unit-less 1–300000; per-word OCR confidence (ocrLines) — faint item lines dropped (<55) or flagged (<75); photo upscaled + contrast-stretched (prep) before OCR; unknown names kept as written below 0.78 match (no forced dictionary guess); sure() penalises faint / dropped lines and missing total.
- stock.html: every read line has a tick box; doubtful lines (faint, qty×rate≠amount, weak name) start UNTICKED with a reason; amber warning when lines ≠ bill total; "Add n ticked lines" adds only ticked.
- Tests: scratchpad/ocr/parse-test.js (40), capt/t-stock (18), capt/t-stock2 (18, incl. real1.jpg phone photo: 7 true lines, total 4569 ✓).

## v273 — captain: Back is one step · unsent card · bill progress · history · tray while typing · Comfort report · traffic trip time
- omode() honours an explicit mode even with unsent items. backToBill(t): ‹ (data-a="oback") and phone Back go menu -> BILL first when the table has a bill or unsent items, then tables. Bill mode also for a new table with only unsent items (newCard + "nothing sent yet"); dock shows Send KOT there.
- newCard(): amber "🆕 Not sent yet · n" with − / ＋ / note on top of the bill. progHtml(o): Seated → KOT n → 🍳 Cooking → ✅ Ready → 🧾 Bill → 💰 Paid (times; dashed "no screen" when the kitchen screen gives no states; current step pulses). histEvents/histSheet: "🕘 Everything on this bill" - seated, KOTs with items/notes/hold, fire, voids (edits), cancels, moves, bill printed, paid, with time + who.
- tray2(): while typing, a slim "🆕 3 · Porotta ×2, Tea · ₹60 ▴" line above the keyboard (opens the bill sheet); refreshed by orderRefresh.
- Setup → Usage: comfortHtml() "🩺 Comfort report" ranks problems (errors ×5, rage taps ×4, failed searches ×3, undo ×2, dead taps / gave-up searches / slow KOT >90 s ×1.5) with what to try. window.CAPTAIN_COMFORT for tests.
- Owner Traffic history: Extra min / Trip time switch (TRH.show); trip time keeps the extra-minutes colours; "empty road ≈ N min".
- Tests: capt/t-capt6 (9) new; old suites use toFloor() (Back until the tables) and '.ordbar [data-a="billsheet"]' (tray2 shares the action). t-capt 39, t-capt2 37, t-capt4 18, t-capt5 11, t-kds 15, t-setup 16; owner t-trf3 3.

## v272 — bill photo -> item lines (free on-phone reader, AI only as fallback)
- stock-read.js (window.StockRead; also module.exports for node tests): ocr() = Tesseract.js 5.1.1 BUNDLED in assets/ocr/ (tesseract.min.js, worker.min.js, tesseract-core-simd-lstm.wasm.js + tesseract-core-lstm.wasm.js, eng.traineddata.gz; ~11 MB, loaded only when a photo is read, nothing leaves the phone). parse(text) -> {isBill, why, supplier, date, billNo, lines[{raw,q,u,r,a,ok}], total, totalOk (0.5%)}: header lines (date/time/bill no) are never items; qty x rate = amount searched among the numbers; O->0 / l->1 inside numbers; no regex lookbehind (old iPhones). sure() decides the fallback (<0.7).
- match(raw,{items,alias}) -> {n,c,score,via}: learned alias (settings/stock_items.alias, key = norm(raw) with _) -> our saved items -> DICT (~200 items, 14 categories, Malayalam/Manglish names: thakkali, savala, inji, kozhi, mathi, malli podi...) with spelling-tolerant scoring (Damerau-Levenshtein + OCR look-alike folding + prefix / abbreviation). >=0.82 auto, 0.62-0.82 "check" (amber line), below = NEW item (cleaned raw name, guessCat) - never forced.
- ai(): ONLY when unsure AND settings/stock_ai.url is set: POST {image, items, suppliers, cats} to Majid's Cloudflare Worker (cloudflare/bill-reader/worker.js + README.txt). FREE ONLY (Majid, 13 Oct): Workers Free plan + Workers AI binding "AI", model @cf/meta/llama-3.2-11b-vision-instruct (10,000 free neurons/day ~ 200 bills; free plan never bills, past the limit it answers 429 "try again tomorrow"). No API key. Meta licence accepted automatically ("agree" on the first call). ALLOW_ORIGIN check. Never suggest the paid Claude API or Workers Paid. Worker tested with a mocked env.AI (7 checks). Clear printed bills never reach it.
- stock.html: picking a photo reads it at once (progress bar); review card: "✓ Bill read · n lines · read on this phone / by AI", supplier (matched to known suppliers), date, no., total ✓/mismatch, each line clean name + confidence chip + category + "read “…”"; "✓ Use these n lines" fills the form (amber = check); "🤔 does not look like a bill" for selfies/blur. Save learns every changed spelling as an alias and stores item categories. Items tab: category picker per item, AI reader URL box (office), learned-spellings count.
- Tests: node parse-test (37: 3 OCR'd bills incl. misspelt veg bill + thermal receipt + selfie, 22 Malayalam/short-name cases); capt/t-stock2.mjs (15: real bundled OCR in Chromium, learn-then-100%, not-a-bill, AI fallback via a faked worker, printed bill never calls AI); t-stock 18.

## v271 — Live: time since the last NEW customer and the last bill paid
- lastGap() at the top of New orders (Live): "🚶 Last new customer · n min ago · hh:mm · where · ₹" (latest createdAt of a non-staff bill - add-ons never count) and "🧾 Last bill paid" (latest settledAt). Ticks every 20 s ([data-since]). "usually one every ~N min now" = 60 / average bills in this clock hour on the last 4 same weekdays (OHS b); amber when the gap is >2x usual (and >=6 min), red >3x (and >=10 min). Test t-live (8).

## v270 — Stock buys page (stock.html): bill photo -> stock purchase, apart from VMENU
- stock.html, own page (office / cashier / kitchen; HayatAuth form). Tabs ＋ New bill · Bills · Items. Linked from the admin drawer (shop.js officeDock "📦 Stock buys"; dockAllows lets kitchen open it). In sw CORE.
- New bill: 📷 Camera (input capture=environment) or 🖼 Upload -> shrink() to <=1400px JPEG (~150-700 KB); supplier chips (recent first) or type; date (business day, 05:00 cut); lines Item / Qty / Unit / Rate / Amount (amount auto = qty x rate; typing an amount back-fills the rate); "↺ Their usual items" / tapping a supplier chip pre-fills that supplier's items with last rates; per-line tip: last rate + supplier, "▲ 10% vs last time"; Items add up vs Total on the bill (✓ matches / ₹X less - an item missing?). Draft kept in localStorage (hayat-stock-draft, 12 h) - refresh-safe. Lines update IN PLACE while typing (a full redraw stole the next box's focus and lost the qty).
- Writes ONLY: stock_buys/{yyyymmdd-id} {v,day,at,by{id,name},supplier,billNo,lines[{n,q,u,r,a}],total,billTotal,note,photo,src:'stock'}, stock_photos/{id} {d:dataURL,at,buy}, settings/stock_items {items:{slug:{n,u,r,s,at,big}}, sup:{slug:{n,items:[slug],at}}} (merge). NEVER vm_* or orders (test checks every write path).
- Big 6 seeded (chicken (whole), rice, oil, fish, beef, gas cylinder) as big:true; Items tab toggles ★ Big 6.
- Bills tab: last 45 days by day with day totals, 📷 / "no photo" / "bill says ₹X" flags, tap = lines + See photo (full screen) + Delete (office, second tap confirms - no dialogs).
- Next: Big-6 closing count + AvT on the owner page; compare stock_buys vs VMENU purchases (matched / not in VMENU / no photo / ₹ differs); AI bill reading via a Cloudflare Worker (key never in the app).
- kds.html: kds_state snapshot tolerates a missing docs array (the pos-flow test fake returned a doc shape and the screen crashed - real bug since v264).
- Tests: capt/t-stock.mjs (18); repo tests login / counter / pos-flow ALL GREEN (run with a shim that sets executablePath); t-kds 15.

## v269 — captain search: always visible, always escapable
- Bill view dock: a real search bar (.sfake "🔍 Search to add dishes", tap = focus #q) + "＋ Menu" instead of a tiny 🔍 icon (Majid could not find search).
- While typing: "Done" (.qdone) replaces ‹ (which used to leave the table mid-search). srchDone(): clears, drops the keyboard, back to the bill when nothing waits to be sent, else stays on the menu. Esc = Done. Focus pushes a 'search' history step (HIST.srch) so phone Back closes the search first; blur with an empty box removes the step (no dead Back); ‹ leaving the table pops search + order together (history.go(-n)).
- ux event search_done {back}. Test capt/t-capt5.mjs (10); t-capt 39, t-capt2 37, t-capt3 3, t-capt4 18, t-setup 16, t-kds 15 green.

## v268 — captain and rider apps no longer share a scope
- captain.webmanifest scope "captain", rider.webmanifest scope "rider" (both were "./", the whole site, same as the menu). On a phone with Hayat Rider installed, Chrome treated captain.html as part of the Rider app ("Open in Hayat Rider" / installed into it). Scopes are URL-prefix matches, so "captain" covers captain.html only, "rider" covers rider.html only. ids unchanged (hayat-captain, hayat-rider). Checked with CDP Page.getAppManifest: no errors.
- Phones that already have the wrong install: uninstall Hayat Rider (and any wrong Captain icon), open captain.html in Chrome -> Install app; rider.html -> Install app.
- The menu manifest stays scope "./" (customers' installs untouched).

## v267 — Today lab · proof lines · top boxes only on Live/Sales · page titles
- todayLab() (Live, today only; replaces likeToday there): "Today · how it will end". Ways: F app forecast (fcToday neutral; past days fcLive on fcHours masked to minute v), S days like today so far (tmMatch on hours < now, tmKeep filter, top TMR.n) -> so far + their nrev after v, R last 4 same weekdays + today (so far + their rest), B last 4 same weekdays totals. tdBacktest(v): each way replayed at the SAME clock time on the last 30 finished days (cache per 15-min slot + filter + INDEX size). Best = lowest miss with n>=8, ★ row; proof box (.tmproof, amber .rough + "use as a guide" when miss >15%).
- Real-data check (index to 9 Oct, pay-time hours): no single way wins all day - 13:00 weekday rest best (~18%), 16-19:00 similar any-day (~12%), 21:00 similar same-weekday (~9%). Growth-adjusting similar days fixed the bias but not the miss - NOT added.
- Tomorrow card: Live only (removed from Sales), same proof box + ★; tmFilt() shared chips + a line saying what the filter means (TM_FN). TMR.topen = Today full analysis.
- Top boxes (kpis) only on Live (floor) and Sales. pgHead(): every day page starts with its name + date + what it shows (PG_N); Live/Sales carry "🔍 Similar days".
- Tests t-v267 (16); t-v255 / t-tmr updated for the new layout.

## v266 — live hours by KOT time · alert popups swipe / clear all
- rparts(r,v): a bill split by WHEN each part was ordered (items[].kotAt), scaled to the bill's money (paid total or running sum). hbucket, Sales-by-hour unpaid stack, hourCompare, running total (runLine + AFT) and the replay curve (rpCurve) use it, so an ADD-ON counts in the hour it was ordered (before, the whole bill sat in the hour the table opened, so the current hour did not move). Bill COUNTS stay at createdAt. History hours (ohOf / settings/ohours) are unchanged (whole bill at createdAt).
- bh(ts): no time -> -1 (a bill without createdAt used to land in 00:00).
- Current hour bar: "now ₹X" label (b.unl.curl) above the forecast box = paid + unpaid so far, so a new bill visibly moves it.
- Alert popups (alToast): tap = open bill, ✕ (32px) or swipe sideways = dismiss (8px slop, >30% width or quick flick; short drag snaps back and does not count as a tap), "✕ Clear all (n)" pill when 2+, timer pauses while touched/hovered, max 3 on phone / 4 on PC (oldest slides away), reduced-motion respected. Tests t-live (6), t-alswipe (9).

## v265 — replay video runs to closing · NOW marker · dotted forecast
- recDraw (GIF + WhatsApp MP4): today no longer stops at the current time — it plays on the forecast to closing like ▶ Play. Fixed "NOW hh:mm" pill + dashed amber line at c.fcFrom, shaded forecast zone, line dotted after now, clock amber with a FORECAST pill, row "n bills + forecast", footer "dotted = forecast".
- Replay screen: race chart gets the same fixed now line (line.nowfix, text.nowt, rect.fczone); clock "· forecast"; card "~₹" + "forecast after hh:mm"; By hour: forecast part of today's bar dashed/hatched (.fcbar), table "~₹"; Bills feed skips forecast steps (p[2]) with a note.
- rpBillsAt counts real bills only (forecast quarter-hour steps were counted as bills). rpHours(c,v,fo) fo = forecast only. Test /home/claude/t-v265.mjs (10).

## v263-v264 — table cards, guests, KOT notes, kitchens, hold & fire, out of stock, kitchen-screen states
- Table cards: seat diagram (seatSvg: one dot per chair, filled per guest) instead of the shape outline; busy tables show "👥 4/6 · Rafeek" (shortName ≤7 chars). Opening a free table asks "how many guests?" (guestSheet, 1-12 / Skip). Replay sets guests from the bill (₹350 each) when VMENU has none.
- KOT options (✎ next to Send KOT, kopt kept in the draft): flags Urgent / No rush / Serve hot / Starters first / Serve together / Parcel / Hold + typed note → kot.note, kot.flags, kot.pri, kot.hold, kot.skip (kitchens switched off). Kitchens auto from station(); NO KOT dishes listed as "🥤 You bring" (also a toast after sending). Item-note chips: less spicy/salt/sugar, no sugar/ice/onion/garlic, well done, kids portion, allergy, parcel, serve first/later/hot.
- Hold & fire: a held KOT does not print; bill view "🔥 Fire" sets kot.fireAt and prints with note FIRE NOW.
- 🚫 Out of stock today: hold a dish → captain/office/cashier toggle settings/stock {day, off:{id}}; every phone greys it out (tap = toast), resets next business day.
- Kitchen screen (kds.html): reads trial_orders when settings/captain.kdsTrial; one card per KOT round for web/captain orders (key minute+"r"+round - two rounds in one minute used to merge); big table no. + section, 👤 waiter · 👥 guests, TRIAL / ⚡ URGENT / 🐢 no rush / ⏸ HOLD / 🔥 FIRE NOW tags, 📝 note box; bottled NO KOT lines skipped; urgent first, held last. States in kds_state/{ticket id} {screen, inv, round, at, acceptAt, prepAt}: 👍 Accept (queue timer) → 🔥 Start (cooking timer vs target) → ✓ Ready (kds/{id} doneAt as before).
- Captain watches kds (doneAt) + kds_state: bill view "Kitchen" list per KOT (👀 saw it / 🍳 cooking n / ✅ ready / 🥤 you bring / 🔥 Fire), table tag ✅ Ready / 🍳 Cooking / ⏸ Hold, and the table's waiter (or office/runner) gets "🍽️ A4 · ready to serve" with beep + vibrate.
- Sheets that change while open (KOT options, cleaner) update in place - no re-animation.
- Tests: t-kds 15 (waiter phone + kitchen screen on one store), all captain suites green (128 checks).

## v261-v262 — captain app: search at the thumb, bill-first, refresh-safe, halls, categories, trial tables, setup page, usage capture
- Search results render INSIDE the dock right above the box (#sres, flex column-reverse: best match nearest the input, max 8). Typing (focus on #q → body.typing) hides suggestions / categories / tray. pointerdown on #sres/#snack is preventDefault-ed so tapping results keeps the keyboard. orderRefresh() redraws main + dock parts but never the input (snapshots while typing use it too).
- Phone order screen has two modes (omode): a table with a bill opens on the BILL (.bview: total, items per KOT with times, dessert nudge; dock = ＋ Add items / 🔍 / Due bill or Pay); a new table opens on Quick pick. After Send KOT → bill. Wide screens keep menu + bill column.
- Refresh-safe: hayat-cap-ui (view, table, search, category, modes; 45 min) restored on boot; drafts were already saved; hayat-cap-pay keeps what was typed in the pay sheet (15 min) and reopens it after a refresh; Firestore persistentLocalCache via HayatAuth.start({cache:true}). Idempotent KOT: each draft gets a sid saved before sending; the transaction skips if the bill already has a kot with that sid ("Already sent").
- Halls: after sign-in a waiter picks the hall(s) they work (hayat-cap-space per person per day); floor chips My halls / All / each hall / ✎ Halls. Office skips the step.
- Categories: no sliding strip. ‹ 🍗 Mandi · 2/12 › (stepCat) + swipe the dish list left/right; tap the name → every category as tiles (catGrid).
- TRIAL TABLES: while Trial is on, bills / cleaning / table locks use trial_orders, trial_cleanreq, trial_tablelock (C_()). Toggling Trial re-subscribes. The website's orders and VMENU's vm_* are never written by the captain app in trial.
- setup.html = captain.js with window.HAYAT_SETUP: office only, tabs Staff · Tables · Menu · Settings · Trial · Usage. Linked from the admin app drawer (shop.js officeDock: "Staff & tables", plus "Captain app" for captain/waiter). The captain app has no Admin any more; the owner page has no Staff page (owner = sales analysis).
- Trial → replay a real VMENU day (vm_daylog, dine bills from an hour, N bills, speed 1/5/20/120×) live into trial_orders (source:"sim"): seat → KOT → add-on → due → paid, VMENU names/prices kept. Clear trial data deletes trial bills/locks/cleaning.
- Usage capture (captain app, cfg uxLog default on): every tap (what/where), dead taps, rage taps, searches (q, results, best), adds by route (search / quick:cat / suggest / hold / enter / repeat), undo, void, due, pay (mode, ms), KOT (ms from first add), errors, views. ux_sessions/{sid} + ux_events/{sid}_{nnnn} chunks every 15 s / on hide. Setup → Usage: medians, dead/rage/undo rates, adds by route, no-result searches, errors, each session step by step, JSON download.
- Tests: t-capt 39, t-capt2 37, t-capt3 3, t-capt4 15 (geometry, keyboard focus, refresh, bill-first, dup KOT, pay restore), t-setup 16; repo tests login / counter / pos-flow all green.

## v260 — Staff page in the owner app
- Captain app resumes a person only if they signed in IN the captain app on this phone (localStorage hayat-cap-me = staff crew). An office sign-in from the website no longer opens it as Majid; everyone else sees the name picker. Test t-capt3.
- More → 👥 Staff (day and period): add person (name, role, phone, code 4-6 digits, prefilled random), per person: role, phone, New code (prompt), Show code (works while rules are open), Switch off/on, Remove. Writes crew/{id} {name, role, code, phone, off} + crew/_list {people:[{id,name,role,phone,off}]} (same records as captain app / KDS / cleaning page). Renders without a day log.
- Roles: captain, waiter, runner (new), cashier, cleaner, kitchen ("Cook / kitchen" - KDS), office. Captain app APP_ROLES adds runner. "Who opens what" card + captain app QR (assets/qr.js now loaded in owner.html) + copy link. Test t-staffpg.

## v259 — updates show at once
- GitHub Pages sends Cache-Control max-age=600, so the service worker's plain fetch() got the browser's 10-minute copy and a shipped version "did not install". sw.js: pages fetched with cache:"no-cache" (revalidate, 304 is cheap; a redirected navigation falls back to fetch(e.request)); JS/CSS/manifest no-cache; install uses new Request(u,{cache:"reload"}). captain.js registers with updateViaCache:'none' (index.html already did).

## v258 — counter notes decide staff food
- isStaff: a COUNTER bill whose note is not an order word (CO / c/o / counter / cnt / parcel / take away / DM… / delivery / zomato / swiggy / online) is staff food - "viv a", "SOHAIL ALF", "tan" (Majid, 12 Oct: KOT 105 "viv a" ₹180). Not when the note has a phone number (≥6 digits) or the bill is over STAFF_MAX_CO ₹600. No note = customer. Dine bills keep the old rule (one word ≤ ₹300, a known staff name, or "staff").
- SNAP_V 6 so month snapshots rebuild with the new split. nz(): VMENU writes the word "null" for customer name/phone - hidden in the bill sheet. Test t-staff (12 note cases).

## v257 — captain app: one-handed, real VMENU menu, keypad pay, smart suggestions
- Menu = learned from VMENU bills (buildPosMenu): vm_months (2 months, every item) + last 7 vm_daylog (latest price p, kitchen kit, hour, pairs). parseName groups sizes (Qtr/Half/Full, (8PCS), 750ML/1 LTR, CAN, "7UP 20" = Small - the 2-digit rule only for drinks; "CHICKEN 65" stays a dish). settings/pos_menu {fams:[{id v-slug, name, cat (CATS regex), kit, q, h[24], ch:[{label, price, vn (VMENU name), q, kit}]}], pairs:{id:{id2:n}} (maps - Firestore refuses nested arrays), famBills, bills}. Rebuilt when >20 h old by the first phone (lease settings/pos_menu_lease, 10 min) + every 3 h; live onSnapshot. Office edits in settings/pos_edits {price:{"id|label":n}, hide:{id:1}, add:[...]} saved by a transaction that applies only this phone's diff. Admin → Menu: VMENU list / website menu, learn again, prices, hide, add dish. Lines keep vn + kit; kit "NO KOT" → no kitchen ticket.
- Order screen: bottom dock (suggestions, categories, ‹ back + search, bill tray + Send KOT); nav hidden; --dockh via ResizeObserver, --kb from visualViewport (dock rides above the keyboard). Search: word prefixes, initials (cmf, kfm q), size token (q/h/f), 1-letter typos (lev1 ±1 prefix); Enter adds the best hit. Remote updates while typing refresh only the bill (softRender).
- Suggestions: empty table → full mandi for 👥≥3 + selling now (hour); no drinks → made drink × guests ("one each") + a second; "goes with · n%" from pairs; ↻ Repeat KOT n (prices from o.lines incl. voided, skip unpriced); "something sweet?" in the bill before Due bill.
- Every add → snackbar UNDO; hold a size (430 ms) → qty sheet; a capture click guard swallows the lift-off tap (LP.until). Hold a table → quick actions (not for cleaners). Swipe a sheet down to close; right edge → open bills drawer; left edge / phone Back → tables (history states for order + sheets).
- Pay: own keypad (no phone keyboard). Fields: Cash received (default), Discount (₹/% with 5-20% + round off; switching to % clears >100), Tip (round up), Split parts (Rest). Notes: exact, next 50/100/500, 500/1000/2000. "Give back ₹X" big. Sticky "✓ Money received"; UPI second tap; ₹0 total blocked.
- Floor: attention strip (unsent items >4 min, bill unpaid >10 min, no KOT >35 min, cleaning >6 min).
- Tests: t-capt.mjs 41 (phone + tablet), t-capt2.mjs 35 on the real Sep-26 day log; fakefs now refuses nested arrays and docs >1 MB like Firestore.

## v256 — Captain app (captain.html + captain.js, installable PWA)
- Who: captain / waiter / cashier / cleaner / office. Login = name tiles + keypad code; verified against crew/{id}.code (readable while the rules are open), then staff/{uid} is written (rules-compatible). Switch user = sign out (new anonymous uid) + reload. Switched-off people (crew/_list off:true) are hidden here and in HayatAuth.form.
- Writes the SAME orders the counter writes (source:"captain", mode:"dinein", kind:"dine", table, tableId, space, section, pax, lines[k,id,name,label,price,q,at,by,rounds], kots[], edits[], kotN, dueAt, dueCount, paid…, tip, trial:true, noKds). KDS skips noKds; print agent prints kind kot/bill from print_jobs (no popup) and now shows TABLE/guests for captain + counter dine bills.
- Every write to a running bill is a transaction (txOrder) that refuses a bill already paid/cancelled on another phone. First KOT + add-ons go through tablelock/{tableId} {oid} so two phones on one table make ONE bill (test: second phone becomes KOT 2). SENDING[tid] stops double taps; only the sent qty leaves the draft.
- Drafts (not sent) live per phone (localStorage hayat-cap-draft). Popular = frozen per page load (localStorage hayat-cap-pop + today's lines).
- Pay sheet: discount ₹/% + tip change the UPI QR at once (upi://pay … am=); split → QR asks only the UPI part. "✓ Money received" only — UPI needs a second tap "₹X arrived?", reset if the amount changes. markPaid refuses if the bill total moved since it was shown. total = bill excl. tip; tip separate; paidAmt = total+tip.
- Cleaning: cleanreq/{id} {table, tableId, kind clean|deep|plates|spill|water|other, urgency normal|urgent, note, status open|taken|done|cancelled}. Cleaner phone beeps + vibrates; urgent first. Paying a dine bill calls the cleaner (setting cleanAfter).
- Admin (office): Staff & codes (crew/{id} name, role, phone, code, off + crew/_list), Spaces & tables (settings/floor {spaces:[{id,name,tables:[{id,name,seats 2-12,shape square|round|rect,rot}]}]}, seeded from the 25 sim tables A1-10, N1-7, H1-2, J1-6), Settings (settings/captain: upi, upiName, trial, printKot (off in trial), kdsTrial, printBill, cleanAfter).
- Trial: owner app still counts VMENU only (it reads vm_daylog); captain bills never reach it yet. Next: owner counts captain bills after the switch-over day; counter redesign; floor drag-designer.
- Tests (sandbox /home/claude/capt): fakefs.js = one shared store in the test runner with version-checked transactions; t-capt.mjs 39 checks, W=390 phone and W=1100 tablet.

## v255 — slider-true running line · real forecast bars · tomorrow on Sales
- runLine: "now" = NOW (slider), not Date.now(). While scrubbing, bills after the slider are drawn as a faint dotted line (.rlact) + key "what really came after".
- hourly(): the axis includes the forecast still to come (no more capped ▲ boxes).
- tmCard no longer needs FC; tmCardBig also on Sales (today) and its hour band shows without "full analysis". Test t-v255.

## v254 — add-on alerts + add-ons in Live
- alCheck snapshot per bill = {e:edits, k:kots, s:sum, q:item qty map}. Add-on = more KOTs or an item qty up, AND total up (voids never count). Toast "＋₹X ＋ add-on · table" (blue, class addon) with the items added.
- AO log {billKey:[{at,d,items,n}]} kept in localStorage 'hayat-ao' for today only (per phone) — ₹ delta / items are known only for add-ons seen while the app was open.
- New orders (Live) merges new bills + add-ons (AO log, else r.kots[1..] in the last 60 min → "items added", amount "—"). Header: "N new · ＋M add-ons ₹X · last hour". Test t-ao.

## v253 — current hour tappable + unpaid vs yesterday
- Sales by hour: forecast/current-hour bars carry data-h → tap opens hourCompare with a **Forecast** row (dashed amber) vs Today so far / Yesterday / last same weekday / avg. Works even when forecast tiles are hidden (Fh no longer needs FC).
- Unpaid box: yUn = yesterday's non-staff bills ordered by this minute and still unpaid then → "▲/▼ ₹X vs yesterday this time".

## v252 — unpaid first · cleaner top boxes · soft curves · amount-first alerts · slider tucked away
- Top boxes (.kpi.tb): Today so far (paid + unpaid, ▲/▼ vs yesterday at the same minute by ORDER time, paid · unpaid small) · Unpaid now (Dine / CO / Delivery / Staff, ₹ + count) · Forecast (still to come, next hour, ⚙) · Bills (now → ~forecast, avg → ~) · Next 10 min · Tomorrow.
- hourCompare: today = paid + unpaid of that hour (split bar, unpaid hatched amber), "till HH" cumulative too; the unpaid part of a bar is tappable (data-h).
- billsCard lines are Catmull-Rom curves (soft), clamped to the baseline.
- New-bill banner leads with the amount (big ₹ · where); a KOT opened at ₹0 alerts once it gets an amount (AL_WAIT).
- Time slider: no row on the page. ⏱ button in the Sales-by-hour header opens the dock slider; a one-line "showing the day as of … · back to now" only while scrubbing.

## GOAL (Majid) — next-customer prediction · work on TUESDAY 13 Oct 2026
- Say, live: "in the next ~3 min a DELIVERY / COUNTER / DINE order will come, about ₹700 (e.g. alfaham + juice)".
- Target accuracy: time within 2–5 min (early or late), amount within 10–15%, type right.
- Approach to try: per-type arrival rates by minute-of-day × weekday × trend (Poisson / hazard), basket model per hour × type (item mix, avg value), conditioned on the last orders; run many backtest loops / simulations on all history (minute-level from day logs) and tune until the hit rate is as high as possible; show the measured hit rate in the app.
- Honest limit: exact minute of ONE order is random; ±2–5 min is reachable in busy hours, not slow ones. Score before claiming.

## v279 — Planner Pro (laptop CAD layout · realistic 3D · edit in 3D · walk-through)
- Files: planner.html, planner.js (2D + panels), planner3d.js (scene, cutaway, edit, walk, thumbnails), planner-models.js (NEW: canvas textures, materials, ~70 furniture builders), assets/three: TransformControls.js, RoundedBoxGeometry.js, RoomEnvironment.js, BufferGeometryUtils.js (NEW, three r160 MIT, import rewritten to ./three.module.min.js). sw CORE adds planner-models.js.
- PRO layout when the window is >= 900 px (body.pro): tool rail (V select, H pan, S space, D door, W window, M measure, O objects, checks), object library panel (search + categories, cards = real 3D renders made once by V3.thumbs, cached in localStorage hayat-plan-thumbs-v1; docked >= 1240 px, floating below), right panel Properties | Layers, status bar (tool tip, cursor x/y m, zoom, Grid/Magnets/Rulers toggles, save state), rulers on the plan. Phone (< 900) keeps the v278 dock + sheets (+ Measure tool).
- Selection: SELS (set) + SEL (the one shown). Shift/Ctrl-click toggles; mouse drag on empty paper = box select (left->right fully inside, right->left touching; a ROOM only when fully inside); mouse drag that starts on an UNSELECTED room = box select inside it (click selects the room, drag a selected room moves it). Group move, align L/C/R/T/M/B, spread across/down, same width/depth, turn 90, copy, lock, hide, delete. Ctrl+A/C/V/D, right-click menu (copy, turn, lock, hide, "Select every <name>", remove; empty: paste here, select all, fit, measure). Space+drag / right-drag / H = pan.
- New plan data (all optional): obj c (colour), fin (finish oak|walnut|white|black|steel|fabric), ht (height); space fl (floor finish, FLOORS keys), wc (wall colour), wh (wall height); door dh; any item lock / hid; measure items {kind:'dim', a:[x,y], b:[x,y]} (Measure tool, snaps to corners, Shift = straight). Layers (view prefs, localStorage hayat-plan-ui): spaces / furn / open / dims / labels / grid, each [visible, locked]; a locked layer can't be picked. Hidden space hides what is inside it.
- Live dimension lines: a selected object shows distances to the walls of its room (orange), a selected space its width/depth; "Room sizes" toggle.
- Library: tap = into the selected room (or the room of the selected thing, or screen middle); DRAG a card onto the plan (ghost footprint) or into the 3D view (V3.pickFloor) = drop there.
- Modes: 2D | 3D | Split (laptop: plan left, live 3D right, selection synced both ways) | 🚶 Walk.
- 3D look: ACES tone mapping, RoomEnvironment reflections, sun from the time slider (6:00-23:00, soft PCF shadows, HQ toggle), sky gradient + fog, night = warm point lights in the biggest spaces (12 laptop / 6 phone) + lamps + glowing windows. Floors = ExtrudeGeometry slabs with textured finish (auto by type: room oak, bath 30 cm tile, lobby marble, kitchen grey tile, banquet red carpet...; "Colours" = tinted by type). Walls are set INSIDE their space (shared walls never overlap), cut at every door/window on that line (any space), one box per piece with a vertex-coloured dark cap (1 draw call), merged skirting. Doors: frame + leaf open 70° on its hinge/swing side (double leaf >= 1.4 m); windows: frame, glass, marble sill, curtains in rooms. Cutaway: walls facing the camera on the near half drop to 34 cm (animated); Full; Low (1.1 m).
- Objects: planner-models build() merges each object's parts per material and caches by type+size+colour+finish (48 chairs share one copy). Demo ground floor 1770 -> 520 draw calls, rooms floor 2235 -> 812.
- Edit in 3D: click an object -> blue box + TransformControls (Move world XZ / Turn Y / Size XZ, 10 cm + 15° snaps), written back via H.onEdit (+ magnets), undo works. Click a floor = select the space; double-click = fly to it.
- Walk: eye 1.6 m, W A S D / arrows (Q E or ←→ turn), Shift run, drag to look, joystick on touch, collisions with walls (full + sill pieces) and furniture (height > 0.3 m, not lifted), ceilings + down-lights while walking, mini map (tap = jump), starts just inside the door of the selected / lobby space with clear room ahead. Esc leaves.
- Test hooks: PLANNER.SELS/MODE/PRO/PREF/THUMBS/V3/alignSel/dup/copySel/paste; V3.state/screenOf/editBy/setTime/walkKey/walkTo/focus/dbg.
- Tests: /home/claude/t-plan2.mjs (30) at W=390 and W=1300 (pro-aware), t-plan4.mjs (39: layout, 3D thumbnails, library drag, box/crossing select, Shift add, group move, align, spread, copy/paste/dup, right-click select-same, delete, lock, room pend, measure + corner snap, layers hide/lock, outline, finish/height/colour, floor/wall look, X moves contents, split, 2D->3D gizmo, 3D click select, edit in 3D + undo, night lights, walk + collision + Esc).

## v280 — Hub (every page in one place) · plan from a paper sketch
- nav.js = THE map of the site: window.HAYAT_APPS {apps:[{key,group,ic,name,what,url,roles}], groups, recent, remember, here, allowed}. Add a new page there and it shows in the Hub and in Ctrl+K. Loaded by every staff page (owner, clean, sim, waitlist, stock, setup, captain, kds, rider, planner, hub, index.html). Records recently opened apps (localStorage hayat-recent). Reads/writes no Firebase.
- Ctrl+K / ⌘K on any STAFF page (index.html only under #/admin, never the customer site) = "Jump to…" palette: search, ↑↓, Enter, recent first, ⌂ All apps.
- hub.html (⌂ All apps): tiles by group (Selling · Kitchen & floor · Money & numbers · Menu & customers · Hotel · Setup) with what it does, its link (/owner.html, /#/admin/pos…), who uses it, copy link + QR for a phone; "Site map" table (full URLs); search ("/" focuses, Enter opens); "Recently opened". Signed-in role via HayatAuth: non-office roles see only their apps (toggle to show all). Room booking tile = "coming next".
- Back links now go to the Hub: owner "⌂ Apps", clean, sim, waitlist, planner ⌂, stock ⌂, setup ⌂ (captain app shows ⌂ only for office/cashier). Office drawer (shop.js officeDock) first item "⌂ All apps". owner-1.html / fakemaps.html are NOT linked (old copies; delete when Majid OKs).
- Menus: unchanged by request (CSV import → each its own menu, e.g. AC / Non AC; admin activates one for online ordering).
- planner-sketch.js (loaded on demand; menu "📷 Plan from a sketch photo", Space sheet, floor panel): 1 Photo (camera / upload / ✏️ example sketch) → 2 Straighten (paper corners found by an Otsu split table vs paper; drag 4 corners; homography warp ≤1600 px; Skip) → 3 Rooms (grid ~360 cells, min-filter + adaptive threshold; ink blobs: the biggest connected network or any line longer than 22% = WALLS, everything else = writing / small drawings; door gaps closed by dilation (Closer look / Normal / Wider gaps); outside = flood fill from the border; every other closed area ≥0.25% = a room; fill < 0.82 → traced outline, simplified (RDP), squared and pushed out to the wall centre; tap a room to leave it out) → writing read LINE BY LINE with the bundled Tesseract (assets/ocr, PSM 7, Otsu black/white, enlarged) → names (NAMES regex: kitchen, bath/toilet/wc, store, dining/hall, lobby, room/bedroom, suite, office, stairs, laundry…), room numbers (3 digits), sizes "4x5", "12'x10'" → 4 Size (scale from sizes written in rooms (median), or type the whole width (orange dashed line), or tap two points + length; m / ft) → 5 Finish ("what's missing" checklist, type per room (guess by size: narrow+long = corridor, ≤6.5 m² = bath, else room), name / room no., width × depth, add doors (one per room, on the wall shared with the biggest / corridor-like neighbour), windows on outside walls, first guest room no., this floor / new floor / replace, keep the photo) → spaces (walls within ~0.25 m snapped onto one line), doors, windows; written room numbers kept first; then the checks sheet opens (no bed, no bathroom…).
- floor.under = {src (JPEG data URL ≤1100 px q.6), x,y,w,h (m), op}: drawn faded under the plan (spaces 55% see-through while shown); Layers "Sketch photo"; floor panel: opacity slider, hide, remove (undo-able). 3D ignores it.
- Tests: /home/claude/t-hub.mjs (16), t-sketch.mjs (12, W=1440 and W=390: demo sketch → 7 rooms, all names read, 18 × 12 m, shared walls, doors 7, windows 5, undo), t-plan2 (30 ×2), t-plan4 (39), capt/t-setup 16. Pre-existing (same on the v279 files): capt/t-kds 2 out-of-stock checks fail, capt/t-capt stops at pickHalls on the tablet pass.


## v281 — office map: riders + traffic out of the way
- Majid: the office map is a laptop/desktop screen; the rider cards and the NH966 route strip covered it. Now one row under the tabs (mapTop(box) → .maptop) with two small pills: "🏍 2 riders · 1 not opened ▾" (riderStrip; summary = n not sharing / n not opened / n quiet / all moving, red/amber/green) and "🚦 NH966 all clear ▾" (trafficStrip; "no data" grey). Click opens a short drop-down (riders: one line each — dot, name, riderShort(): moving / seen hh:mm / not sharing / not opened yet, jobs count; tap = fly to the rider or open the job · traffic: one row per point with km/h). Only one list open at a time; state remembered per device (localStorage hayat_ridopen, hayat_trafopen2 — new key so everyone starts closed).
- Only one ⌂ on the office map (the Leaflet one under + / −; tameMap's own .maphome hidden in #admap).
- Phone: filter chips stay on one scrolling row; the "Connecting…" line sits under the top bar and the pills move down to make room.
- Test /home/claude/t-map.mjs (10 at W=1440 and W=390, offline store + local Leaflet + fake tiles). Repo tests counter 56 / pos-flow 39 / login 25 all pass.

## v282 — customer onboarding · delivery time · map pin · rider app ivory · avg bill per hour
- Majid tests ordering → delivery on 15 Oct. Walkthrough (sandbox, offline store): customer menu → Choose → Add → cart → 3 steps → placed; office Accept → Assign (assignSheet, data-asg); rider app sign-in (phone + 6-digit code) → job → On the way → Cash, exact → Mark delivered; customer sees every step + the rider on the order-page map. Tests /home/claude/t-deliv.mjs, t-cust2.mjs (13).
- welcomeCard(mine): first visit only (no orders, localStorage hayat_welcome): 3 steps (Choose → Add; number + map pin; we cook, a rider brings it, follow live), facts (etaRange min, cash/UPI on delivery, ~homeRadiusKm km), "Show me the menu" opens the first category.
- etaRange(lat,lng) = shop.prepMin (default 25) + 3 min/km, rounded to 5, +10 → "Usually 35–45 min" on the Send step (+ "cash or UPI to the rider") and on the order page "Expected around hh:mm" (o.at + upper bound) until delivered (not for scheduled orders).
- Address step: "📍 Use where I am now" (askGps → PIN). Send step without a pin: red "No map pin yet · the rider will have to call you" + "📍 Add where I am now".
- A capture click listener scrolls the page when "View cart" (#cartfab) would cover the size row you just added to.
- Delivered: "Enjoy! How was it? ★" moved right under the steps (was at the bottom). Install offer (installSheet) already existed.
- Rider app (rider.html) uses the same ivory "paper" theme as the customer app (was green "garden"); manifest colours #F5F0E4; its toast is the app's #toast pill (was unstyled "Marked paid." text).
- Owner avg bill per hour (billsCard, Avg bill): today = customer bills by ORDER time, pre-bookings (isLarge) out; usual = new OHS fields v (value) / vb (count) with the same rule — the old usual line divided ALL money (incl. staff food eaten at closing + pre-bookings) by customer bills only, so late hours looked too high. ohOf adds v/vb; ohScan re-reads days missing vb once (office); until then no usual line in Avg view. window.__OWN={ohOf,bh} test hook. Test /home/claude/t-avgh.mjs (5).

## v283 — owner app: simple view for partners · one top box with every type
- Majid: "the owner app UI is so poor and no one likes it". Users = partners / family. Default is now the SIMPLE view (localStorage hayat-view = simple|full, per device): bottom bar Today · Days · Money · Dishes · Analysis. Analysis = the old full app (Live · Sales · Spends · Items · More); More → "◧ Simple view" goes back. Phone Today 4.6 → 1.9 screens.
- todayBox() replaces the old 4 top boxes (both views, Live + Sales): Total so far (paid + unpaid) · ▲/▼ vs usual same weekday by now (usualByNow from OHS h, pre-bookings out; else yesterday by now) · paid / unpaid · colour bar · table Type / So far / Unpaid (₹ · n) / Bills / Avg for Dine, CO, Delivery + grey Staff row + Total · forecast row (dashed = forecast): By closing (tap = fcSheet), Bills, Avg bill, Next hour.
- STAFF FOOD IS NOT SALES (Majid, 14 Oct): its ingredients are already in purchases. Total / bills / avg in the box = Dine + CO + Delivery only. KNOWN GAP: hourly bars, running total, forecast history (OHS h) still count PAID staff food (~₹500/day) — move them next.
- Forecast always on: FC = true (the "◔ Show" tile is gone).
- Colour code (CSS vars --k-*): Dine teal · CO purple · Delivery coral · Staff grey · unpaid amber · forecast dashed outline · up green / down red; light + dark.
- Simple pages: Today = box + Needs you (alertList, max 4) + Sales by hour + Top 5 dishes; Days = last 14 days bars (tap = that day) + This week / This month / Last month (open the period); Money = Spends today | Cash & bank, one card + "Every entry and bill →"; Dishes = top 15 + Others.
- Tests: /home/claude/t-v283.mjs (22 × phone + laptop). The owner test stub (t-owner.mjs) sets hayat-view=full unless a test sets it, so old suites run the full view. t-pace was already broken since v277 (Pace card folded).

## v284 — ONE RULE: a sale = a customer bill MADE, at the time it was made
- Majid, 15 Oct: "every graph and every forecast or anything is on bills made not bills paid"; staff food is never a sale (its ingredients are in purchases).
- isSale(r) = kind≠staff and status settled/open/due; saleV(r) = paid total, else running sum. Used by soldRecs (forecast, pace, running total, similar days), hourly (paid part + unpaid stack, staff out), yesterday lines, breakdown ("not paid yet" in By payment), itemsOf (dishes: staff food out), rpCurve (replay), fcAt replay, waiters, discounts, stats(doc) (rev = bills made; cash/card stay paid money; new .paid), range(), syncIndexToday (today's index = the box), buildMonth (SNAP_V 7 rebuilds month snapshots).
- History: ohOf counts customer bills only, at createdAt (first KOT, else pay time only when nothing else), and stores c (customer total), cb (bills), ns:1. ohScan rescans every day without ns (up to 400). applyLarge then sets INDEX[d].rev/bills from OHS (revPC / billsPC keep the shop PC's numbers, which include staff food). Until a day is rescanned it still uses the shop PC numbers.
- Paid-time on purpose (money really moving): Cash & bank tab, "Last bill paid", cash/card in More numbers, bill times (how long to pay).
- Compare "Last 7 days" today bar: paid part = stats.paid (was double counting unpaid once rev became bills made).
- Test /home/claude/t-rule.mjs (10): box = hourly sum = index = running total; dishes without staff food; history by the hour made; past day uses the customer total.

## v285 — stock bill reader: handwritten bills
- Majid: "the bill import features is soo buggy". Test set: 7 handwritten bills × (flat scan, phone photo on the counter) = 14 photos, 86 lines (sandbox scratchpad/hw: gen.html draws bill books + chits in 8 handwriting fonts, tilt/shadow/blur/JPEG; bills.json = truth; capt/t-hw.mjs scores every line through stock.html with the bundled reader). Before: 27% lines ready, 2 WRONG lines ticked. After: 36% ready, 0 wrong ticked; clear handwriting (veg, fish) 85–100%; messy fonts still need the free AI reader or typing.
- parseLine: a number written with a unit (10 kg, 2 L, 5 pkt) IS the qty; how = '3' (qty, rate, amount read and agree) · '2' (rate worked out from the amount — NOT proof) · 'mm' (qty×rate ≠ amount; alt = qty×rate) · '1' (amount only) · 'self' (one handwriting slip in the rate/qty makes the three agree: 238→28) · 'fix'/'fixr' (fixed by the bill total). The old code called a worked-out rate "ok".
- fixLook(): digits with look-alike letters become numbers ("2s6"→256, "Y4o"→440; never "3g"/"10l"/words); "S kg"→5 kg; units kq/lit/kettu…; "/-" endings; leading "(" in names.
- edits(n) = numbers one slip away (look-alike digit 1↔7, 3↔8, 2↔7/8, 4↔9… or one stray digit). sugA = qty×rate when the amount is one slip from it ("probably ₹180 (3 × ₹60)") + a "Use ₹180" button.
- repair(out): the bill TOTAL is the referee. Doubtful lines may take qty×rate (or keep the amount with rate = amount/qty when that rate is whole/half/quarter); the total itself may have one slip (8105 read 810) only when every line change is a one-slip suggestion; at most one weaker guess; ties = no change. A wrong "fix" seen in testing (total 2050 → 2030) is why these limits exist.
- Totals must match EXACTLY (≤ ₹1; was 0.5% — a ₹230 misread passed as ✓); "rounded off?" when ≤ ₹10. Fuzzy total word (otal, tota, t0tal); a trailing number-only line equal to the lines = the total. "Hayat", "M/s", "Signature" and a d/m date before the items are never item lines; d/m dates get this year.
- ocrLines keeps faint unit words and digits (≥25%) on number lines (handwriting).
- stock.html: goodLine() ticks a line only when its numbers prove themselves ('3'/'self'/'fix'/'fixr', known name ≥78%) or a clear read ('2' at ≥75%); new names only on a clear '3'. whyLine() says why each doubtful line needs a look (also in the form as "⚠ …"). Clear also clears the read card. Using the same read twice no longer doubles the lines. window.__RD test hook.
- Tests: capt/t-hwflow.mjs (14: handwritten photo → Use suggestions → add → type the one bad line → total matches → save 7 lines ₹2,050 → spellings learned; scrawl honest; Clear), capt/t-hw.mjs (scores), t-stock 18, t-stock2 18 (real1 photo now all 7 ticked — they prove themselves), parse-test 40.

## v286 — doctor-style bills: speak · type fast · pinned photo · safer AI
- Majid: "most shopkeepers give bills in messed up handwriting just like doctors notes". Test set scratchpad/hw/bills-messy.json (cursive, slanted, cramped, carbon smudge; gen.html messy()): the free on-phone reader got 0/14 lines and said "not a bill" — nothing invented. No free on-phone reader can read that. Majid chose: Cloudflare AI only (no Gemini) + speak the bill + faster typing.
- AI safety: AI lines now pass the SAME proof rules (stock-read ai(): rate_written → how 3/2/mm, sugA, repair() with the total; exact totals). Before, every AI line was ok:true and ticked. AI '2' lines (no written rate) are ticked only when the whole bill adds up.
- Worker: Llama 4 Scout first (photo inside the message as image_url), falls back to Llama 3.2 11B Vision (image param) if Scout errors; licence "agree"; free-limit 429 never falls back (no extra spending); object answers passed through; env.MODEL override. Prompt: rate_written only if written, unsure flag, "doctor's note" handwriting, never invent. README updated (paste the new worker.js). Mock test scratchpad/wt.mjs (7). Real Cloudflare not testable from the sandbox.
- 🎤 Speak the bill (stock.html quickTools/voStart): Chrome SpeechRecognition, continuous, ml-IN default (localStorage hayat-stock-lang) or en-IN; one spoken item = one line, live "what it hears", ✓/? per phrase. stock-read parseSpoken/spokenToText: number words in English, Manglish (pathu, irupathiyanchu, munnootti irupathu, aayirathi naanootti nalpathu, onnara) and Malayalam script with joining forms (മുന്നൂറ്റി ഇരുപത്, ഇരുപത്തിയഞ്ച്), Malayalam item names → English (ML_NAMES), units (കിലോ, ലിറ്റർ, പാക്കറ്റ്…); then parseLine. 15 sample phrases right.
- Type it like you say it: #qline ("thakkali 10 kg 32 320" + Enter) uses the same parser — also works with the keyboard's own mic. Chips = this supplier's items + recent (tap → line with last rate, cursor in qty). Enter jumps to the next box; Enter in the last box adds a line. 📌 Pin the photo: fixed top panel (36vh), scroll to move, tap = 220% zoom; unpinned on save/Clear.
- "Not a bill" card now offers 🎤 Speak the bill / 📌 Pin photo & type (and the AI reader hint for office).
- Tests: capt/t-voice.mjs (17, fake SpeechRecognition), t-hwflow 14, t-stock 18, t-stock2 18, parse-test 40, wt 7.

## v287 — similar days fixed · why this close · modifiers · traffic ahead · does avg bill matter
- Similar days (Majid's screenshot: on "Avg bill" a day that sold 51% less was "close"): simDays now always gates on MONEY so far (|md| ≤ max(2×tol, 15%) or the day is not listed); bills / avg bill only refine (match = 0.4 money + 0.3 metric so far + 0.3 shape). Avg bill is compared as a real average (₹ so far ÷ bills so far from OHS b) — before, hourly averages were SUMMED. close = money AND metric within ±tol AND shape ≥ 0.75 AND not special. Special = hol / eve / after flag differs from today → −15 match, "special day — left out of the range", never in "Days like this finished at".
- Why sheet (tap "By closing · why?" on the top box; replaces the old forecast sheet's top): so far + still to come = by closing; still-to-come hour bars; what made the rest (usual weekday, growth, part of month, holiday, today's pace at a quarter, nudge, outlook); Adjust; days that REALLY ended within 5% of the forecast with how they stood at this minute (nearEnds; tap = open that day); roads next 3 hours; "Does avg bill matter?"; "Did past nudges help?"; then the old chain table + backtest.
- Modifiers (MODS: 🌧 Rain −10, 🎉 Function nearby +10, 🏏 Match on TV −8, ✊ Strike/hartal −40, 🎊 Festival +15, own nudge −30..+30 slider): settings/fc_mods {d:{day:{m:{key:true},pct,at,by,base,sofar,nowH}}} (merge; onSnapshot so every phone sees it). modMult(day) multiplies ONLY the rest of the day inside fcAdj (fcToday(true) stays the app's own; fcRecord logs neutral). base = app's own total when set → modHistory compares app vs nudged vs real.
- Traffic ahead: trfUsual now also keeps per-weekday (TRU.uw) and per-day (TRU.days) hourly extra minutes. trfAhead(): next 3 clock hours = usual for that weekday-hour (≥3 readings, else all days) + today's current deviation × 0.6 / 0.35 / 0.2 → heavy (≥10) / medium (≥4) / light. trfEffect(): roads vs usual against that hour's sales vs normalHour → link r; traffic stays OUT of the forecast until n ≥ 40 hours and |r| ≥ 0.3.
- abReview() "Does avg bill matter?": at 2 pm / 5 pm / 7 pm on every past day (OHS h + b, each vs its last 4 same weekdays) — link of money so far, bills so far, avg bill so far with how the REST of the day went, and avg bill beyond money (on what money leaves unexplained). The forecast ₹ does not use avg bill; it only turns ₹ into a bills count (abRef).
- Sandbox reset on 15 Oct wiped /home/claude: new owner test harness /home/claude/oh (gen.mjs = 71 days of generated bills + traffic, stub.js fake HayatAuth/Firestore, lib.mjs openOwner/checker). Tests: oh/t-v287.mjs (15 × phone + laptop), oh/t-regress.mjs (11 × 2: simple view, box, one rule, every page, month, no errors).

## v288 — the forecast lab's winner runs the live forecast · Why we grew
- Majid: forecast is within 10–15%, make it better; replay from the beginning as if the future is unknown; why did we grow (fish? reels? boards?).
- Lab (labRun): replays EVERY day that has 35 days behind it (was the last 90), each forecast only from the days before it. LAB_CUTS adds 9 pm (c21). The app's REAL live forecast (fcLive at each cut) is scored too (LAB.applive.cut / cut28); every method gets cut28 (last 28 days). Leaderboard cut views show "The app's own live forecast" row and "Live forecast now uses: …".
- fcPick(): at the hour we are in (largest cut ≤ now; before noon = day-total scores) the method with the lowest last-28-day miss is used ONLY if it beats the app's own by ≥1 point over the last 28 days AND is no worse over all replayed days. applyPick() (inside fcToday, so neutral + logged forecasts use it too) scales the rest of today to pickTotal(): the method's day total for today (blend = the 3 best, 1/error weights from LAB.err) + the lab's own live correction (labLive) + today's hours. F.pick / F.appTotal say what happened; why sheet shows "Method: … (the app's own said ₹X)" + a switch. settings/fc_pick {auto:false} = always the app's own. labRun runs in the background 5 s after open, then every 15 min.
- Why we grew (Insights → Why we grew; simple Days page link): weekly avg a day (weeksData, full weeks, pre-bookings out) SVG line + 4-week average; changePts(): binary segmentation, a step kept only when |difference| ≥ 3 × the week-to-week noise (diff SD/√2), max 3, min 2 weeks a side. What grew: the 4 weeks before vs after the chosen step (else last 4 vs 4 before), day docs loaded (loadDay, IDB cache): avg a day / bills a day / avg bill, "more customers" (Δbills × old avg) vs "bigger bills" (new bills × Δavg), by channel, time of day (createdAt clock: lunch 11–4, evening 4–close), weekday (own %), dish group (catOf), dish. What we did: events (LAB_KINDS now has New dish, Instagram reel/post, Outdoor board, Offer — not one-off) → evEffect(): 14 days after vs 14 before, same weekdays averaged; noise = RMS of the same number at every date >21 days away; |z| ≥ 2 clear change, ≥1 maybe, else within normal swings; another event within 7 days = can't separate.
- Test data (oh/gen.mjs) plants +12% and more king fish from 14 Sep + a launch event: the page finds the step (+₹11K/day), fish leads the dish growth, the launch reads "clear change". oh/t-v288.mjs (11 × 2).

## v289 — Instagram (free Worker)
- cloudflare/insta/worker.js + README.txt: Instagram API with Instagram Login (Business/Creator account, no Facebook Page), Meta app "Hayat Insights", token as Worker secret IG_TOKEN, refreshed weekly into KV (IGKV) + free cron 0 3 * * 1; GET ?days=N → {account:{username,followers}, daily:[{d,reach,follower_count}], posts:[{id,ts,type,caption,url,views,reach,likes,comments,saved,shares}]}, cached 1 h in KV; origin check; clear errors for a missing / expired token. Mock test scratchpad/igt.mjs (5). Real Instagram not testable from the sandbox.
- Owner: settings/insta_cfg.url (office pastes it on Why we grew); instaPull() at most every 6 h (office) → settings/insta (every phone reads it). Instagram card: followers, weekly reach bars with that week's sales a day, link weekly reach ↔ sales same week and the week after (corr), posts with ≥ 2× the median views listed with evEffect + verdict, and shown as 📱 on the weekly chart. oh/t-v289.mjs (7).

## v290 — Instagram → sales, like a forecaster · new and returning customers
- Majid: numbers on views vs sales; new customers via Instagram may become permanent; "we need a solid forecaster".
- igViews(): views by day = each post's views spread over 4 days (60/25/10/5%). igAdstock(λ): A(d) = views(d) + λ·A(d−1).
- igStudy(): SHORT term = log(sales / last 4 same weekdays) vs log(1 + yesterday's A/1000) for λ in 0/.3/.5/.7/.85 (best link; half-life = ln .5 / ln λ; "doubling views ≈ +x%" from the slope). LONG term = weekly avg a day vs weekly carry-over views, λ 0/.5/.8/.95 — a link only at high λ = the lift STAYS (habit).
- Forecast: LAB_FEATS gets 'ig' (continuous) = log(1 + carry-over views up to YESTERDAY / 1000), λ FIXED at 0.5 and a fixed scale — both choices made from all history would let the replay peek at future posts (test checks a post on day d leaves day d's signal unchanged). LAB_GROUPS 'ig' → the lab's "which signals help" shows Instagram on vs off; the ridge method (and so the blend / pick) uses it only through the lab's own scoring. Lab cache key includes INSTA.at.
- custStudy(): phones on bills (r.customer.phone, VMENU "null" ignored, last 10 digits), last 120 days of day docs: per FULL week customers, new (first time ever seen), came back within 30 days; weekly reach vs new customers link. Coverage shown (% of bills with a phone — mostly delivery / counter; dine bills rarely have one).
- Why we grew → Instagram card: "Do views move sales? your numbers" (next days · weeks · forecast signal) + big posts; new card "New and returning customers".
- Tests: oh/t-v290.mjs (9: no peeking, short / long links, lab signal, table, phones counted, more new customers after the planted reel, retention). All owner suites: t-regress 22, t-v287 30, t-v288 22, t-v289 7.

## v291 — Stock: kitchen release + closing count (step 1 of 4 of the inventory plan)
- Majid, 15 Oct: inventory, purchases and kitchen releases are "the toughest part". Plan: 1 Release + Count · 2 used vs should-have-used (Big 6 gap) · 3 buy list per supplier + WhatsApp + rate-jump alert · 4 WhatsApp share → Stock app + VMENU purchase match. Flow is MIXED: chicken, fish, veg go straight to the kitchen when bought; rice, oil, masala, gas sit in the STORE and are released.
- stock.html tabs: ＋ Bill · Release · Count · Bills · Items. New collection stock_moves/{id} {v:1, kind:'release'|'count', place:'kitchen'|'store', day (business day), at, by{id,name}, lines[{k (item slug), n, q, u}], sug (release only: what was suggested, for scoring later)}. Release id yyyymmdd-rel-<ts> (several a day). Count id yyyymmdd-count-<place> (one per place per day; saving again overwrites). Never touches vm_*, orders or stock_buys.
- Item kept where: settings/stock_items.items[k].w = 's' store | 'k' kitchen; default by category (whereOf: Grocery, Rice & flour, Oil & ghee, Spices, Drinks, Packing, Cleaning, Gas & fuel, gas/cylinder → store). Items tab: 🏬 Store / 🍳 Kitchen toggle.
- Suggested release (sugRelease): mean of what went out on the last 4 same weekdays (fewer than 2 → last 7 release days) × sales factor (avg sales of the 7 open days before today ÷ the same before each of those days, vm_meta/days rev; capped 0.8–1.25), rounded to 0.5 kg/L or 1. Minus what went out today; an item offered in an earlier release today (sent, changed or ✕ skipped) is not suggested again. First time (no history): every store item with an empty box. Button shows ≈ ₹ worth (qty × last rate). Undo = second tap (office any time, others 10 min, own release). Drafts in localStorage hayat-stock-rel / hayat-stock-cnt (today only).
- Count: Kitchen = Big 6 + anything counted there before; Store = store items that are Big 6 or counted before. Each row shows "last N kg · day"; "0" button = none left; empty boxes show "—" (not counted).
- Voice / typed line for both (StockRead.parseQtys): "kozhi pathu kilo, ari irupathiyanchu kilo", "12 kilo chicken", "mathi illa" (illa / theernnu / kaali / nothing = 0), several items per breath, Malayalam script too; g→kg, ml→L for kg/L items. Fillers ignored (baaki, left, kodukku…).
- Near names (Majid's ask): match() now returns alts (next 3 names ≥0.45). Chips "or did you mean …" only for close calls: new item, score <0.9, an alt within 0.15, a dictionary nickname that is a whole word of another of our items ("masala" → Garam / Mandi), or OUR items of the same kind when the match is a dictionary name we don't keep ("mathi" = Sardine → Fish first). Tap = the qty moves to that item; the spelling is learned (alias) on save. Bill reading itself unchanged (t-readdiff: 67 cases same as v286).
- VO.target 'bill' | 'rel' | 'cnt' routes speech; switching tabs stops the mic. typing() guards every snapshot re-render (a cloud update never steals a half-typed qty).
- Tests: /home/claude/oh/t-mv.mjs (39 × phone 390 + laptop 1100 = 78), stub-stock.js (query snapshots), t-readdiff.mjs. Old capt/t-stock*, t-voice, t-hwflow were lost in the 15 Oct sandbox reset.

## v292 — supplier bills removed from Spends (for good)
- Majid, 15 Oct (screenshot): "Supplier bills" + "Item-wise purchases" cards on the day Spends tab = waste of space; the same money is already in the day's spend lines (daySpendCard / spRows, v220). v220 had removed only the chart (spDaily); purchases() kept rendering both cards on the full view Spends tab and in the range cards. purchases() is now DELETED (both callers). Do not bring back a supplier-bill or item-wise purchase list on Spends.
- Day spends sheet (spDaySheet): the "Supplier bills" KPI is gone; a supplier bill is listed only when it is a possible duplicate ("Possible duplicate supplier bills" + Remove).
- Test /home/claude/oh/t-v292.mjs (12: full + simple, phone + laptop).

## v293 — no forecast boxes on Live
- Majid, 15 Oct: take the 4 small forecast boxes (By closing · Bills · Avg bill · Next hour + ⚙ forecast settings) off the full view's Live tab ONLY. Sales tab unchanged; simple view Today keeps them; Average a day, the Today/Tomorrow outlook and More numbers stay on Live.
- todayBox(): no forecast row when VIEW==='full' && TAB==='floor'; .tbox.nofc = one column on laptops. Test oh/t-v293.mjs (18); t-v287 now opens the why sheet from Sales.

## v294 — full code review (4 passes) · green theme gone for good
- Majid, 15 Oct: "pista colours coming back" — the green "garden" theme is DELETED (app.css block + index.html fallback). Default/fallback theme is paper; a device that remembered garden gets paper; the theme button toggles night ↔ paper. (The live config already said paper; only a missing config.theme fell back to green.)
- Pass 1 (dead code): parser-based scan (tools: dead2.mjs = unreferenced functions across all files; csspr.py = removes only selectors naming a class used nowhere, cssver.py proves no live rule was lost). Removed ~20 dead functions (owner, shop, index, captain, clean, sim), ~180 dead CSS rules (app.css, owner, captain, setup, sim), owner's hidden legacy top controls (Day/Period seg, old ‹ select › ▦), forecast Show/Hide leftovers (FC is const true), FC_UNP, the old 4 top boxes still computed (and a wasted fcToday) inside kpis().
- Bugs found by a lint pass (no-undef): shop.js GATE_WAITED never declared ("use strict" → staff gate threw on a slow connection); sim.html PB undefined (day picker never worked); app.css orphan half-rule at the "find" block swallowed `html.deskboard{overflow:hidden}` (office board scroll lock on older iPads).
- Pass 2 (review by area, each fix verified):
  - owner: "Why we grew" endless render loop when a day has no log (CACHE null re-fetched) · Forecast lab never cached (LAB.key) · 05:00 rollover follows the new business day (setDay + prebook listeners) · Cash & bank today refreshes on snapshots (cashLive) · hourly unpaid stack on any day · usualByNow uses INDEX hours (pre-bookings out) · running-total forecast × modMult · why-sheet headline incl. pre-bookings · discounts/waiters follow v284 (staff out, bills made; SNAP_V 8) · esc() on item names, rider, invoiceId · per-render fcToday memo (FC_MEMO) · outlook builds only the visible tab · obsolete month()/range()/PT_ACC/tmTile/labgo removed.
  - shop.js/index: drawer (pos_days) never saves before it has loaded + merge writes · settling only marks till bills delivered (website deliveries stay open) · status only moves forward (double Accept = one KOT; rider re-assign allowed) · wide-screen menu reads the live menu (SHOP.liveMenu) · search cache reset on menu change · counter bills get type counter/delivery · business day 05:00 everywhere (shiftStart gone), dates from local time · usual grid freezes after the first server snapshot · rider job page checks the rider · gate timer abandons when the page changed · old Leaflet maps removed, listeners once · repeat orders re-priced from today's menu · "hide today" stores the day · install prompt cleared after use · obsolete sign-in paths removed. NOT changed (ask Majid): customers can still cancel an accepted order.
  - captain/kds/print: removing a dish / cancelling refused below money already taken; "↩ Undo the last part payment" (10-min rule) · credit receipts/refunds write moneyDay so Paid today keeps them · KDS cleaning log re-subscribes at 05:00 · "n of m ready" per expected kitchen screen (station map copied from kds.html — keep identical) · paid bills keep uncooked tickets on the KDS · unknown dishes fall back to the line's station / Main kitchen (bottled drinks still skip) · duplicate send removes only that KOT's lines and prints if missed · quick-cash on the balance · drafts stamped {person, day, trial} · pay-sheet restore per person · kot.skip honoured on KDS + Fire · Clear trial data reads trial_* directly · print.html: real pay modes, TO PAY = balance, rider line only for delivery · Pay button / table card use the balance.
  - misc: sw CORE adds owner, kds, clean, waitlist, sim, hayat-clean.js · clean/waitlist re-subscribe at 05:00 · voice recognizer restart guard · cleaning photo / waitlist party escaped · bill dates must be a real date within 60 days · no-voice hint shows · messaging SW focus/openWindow · planner pending cloud save · rider.html orphan CSS removed.
- Pass 3 (speed, owner redraw): Live 27 → 16 ms, Sales 24 → 19 ms, Forecast lab 129 → 10 ms; endless loop gone.
- Pass 4: repo tests counter 56 / login 25 / pos-flow 39; owner suites t-regress 22, t-v287 30, t-v288 22, t-v289 7, t-v290 9, t-v292 12, t-v293 18; stock t-mv 78, t-readdiff 67 same; smoke in the fake-Firebase demo world (customer order → office accept/assign → rider; captain sign-in → KOT → KDS ready → part pay → void refused). Review copy + git history: /home/claude/review/work.
- Obsolete files still in the repo (Majid to OK removal): owner-1.html, fakemaps.html, apply_dock_patch.py, WHY-INDEX-IS-BIG.txt (public dev notes).

## v295 — 📞 in-app calls, rider ↔ customer (free WebRTC)
- Majid, 15 Oct: proxy calling; for now names + phone numbers stay visible (hide later), add in-app calling as an extra. "Absolutely free."
- call.js (window.HayatCall, loaded before shop.js in index.html + rider.html, in sw CORE): WebRTC audio straight phone to phone. Signalling = Firestore calls/{orderId} {cid, from, to, fromName, state ringing|answered|declined|missed|ended, offer, answer, at, answeredAt, endedAt, endBy, why, log:[{cid,from,state,sec,at}] (last 20)}. No trickle ICE: each side waits for its candidates (≤3 s) and sends one description. Answer / every end goes through a transaction that only touches the doc while it still belongs to that call (cid). Ring 45 s → missed ("try a phone call"); failed/lost → toast. Ring tone = WebAudio + vibrate; Notification when the tab is hidden and permission exists. Panel #hcBox (Answer/Decline · Mute/End · timer), paper/night via app.css vars.
- ICE: public STUN (stun.cloudflare.com, Google) always; TURN only when settings/captain.callRelay is set → POST to the free Worker cloudflare/turn (worker.js + README.txt): Cloudflare Realtime TURN `rtc.live.cloudflare.com/v1/turn/keys/{TURN_KEY_ID}/credentials/generate-ice-servers` (Bearer TURN_KEY_API_TOKEN, ttl 12 h), drops :53 URLs, ALLOW_ORIGIN check. Cloudflare TURN = 1,000 GB/month free (a voice minute ≈ 0.75 MB). Field: setup.html → Settings → 📞 In-app calls.
- shop.js: HayatCall.attach(FB) in connectFirebase; appCallBtn() "📞 In app" next to Call on the customer's rider card (viewOrder) and the rider job page (viewDrive); callSync() on STORE.onChange + hashchange — the PAGE decides the role (rider app / #/drive = rider: own assigned/on_way jobs; menu order pages = customer: own orders with a rider). Rings only while the other side has the site open.
- Test /home/claude/demo/t-call.mjs (14, two pages, fake mic, fake Firebase): buttons, both listening, rider calls → customer rings with name → answer → both live → audio track → mute → hang up both sides → log "talked 7 s"; customer calls → rider rings → decline; caller hangs up while ringing → ring stops. Worker mock (relay addresses, :53 dropped, foreign origin 403, GET 405). Repo tests 56/25/39.

## v296 — premium ivory: customer menu, cart, tracking, rider app
- Majid, 15 Oct: "make the customer and rider app look very professional, and insanely awesome" → Premium ivory; scope menu + cart, order tracking, rider app; rider extras must be switchable from the office (a pooled rider service for several restaurants may come later).
- premium.css (new, after app.css in index.html + rider.html, in sw CORE): every rule is `html[data-theme] …` so it beats the paper print-menu rules; built on theme vars (--cream = readable text in both themes, --pv-dark/--pv-on for dark buttons, --pv-ok green). Night works too.
- Landing: photo hero .phero (C().heroImg, else the first section photo) with mark, language pill, Hayat, open state, ETA, Cash or UPI · round section chips .pcats (open + scroll to the section) · section covers .mcover · bigger dish photos, pill buttons. Deliberately NOT <header>/<nav> elements (global app.css styles those).
- Cart bar #cartfab: count · total · "pay on delivery" · View cart (keeps [hidden]). Cart: photo lines, .billcard (items, delivery ETA, to pay), sticky checkout.
- Tracking: orderHero() card (icon, status, "Arriving in ~N min" counting down every 30 s via .oeta[data-eta], 5-segment bar) · rider card with initial avatar.
- Rider app: hello row + today strip (to go · done today since 05:00 · cash with you · earned today) · job cards "Open ›" · job details in .dvcard, Navigate full width · slide to mark delivered (drag past 85 %, Enter/→ on keyboard; the "or tap here" link keeps id dvGo).
- Office → Riders → "Rider app" card: settings/rider {today, slide, earn} (STORE.riderSettings / saveRiderSettings). earn 0 = hidden.
- app.css: dead .mtop/.mbrand/.mtopr rules removed (old landing header).
- Tests: /home/claude/demo/tour.mjs + tour2.mjs (switches; slider half drag = nothing, full drag = delivered; night), t-call 14, smoke1/2, repo 3 suites green (run with -r /home/claude/tools/pwfix.js for the Chromium path).

## v297 — counter looks like the captain app · no keyboard on taps · iPhone voice
- Majid, 16 Oct: "the counter app is so much unlike a Captain app it looks horrible and on clicks of items keyboard opens"; iPhone voice "pops up and immediately closes and says allow microphone".
- Counter (#/admin/pos): posCardsHtml() = one card per dish (.posdish, name + variant like "Without mandi") with its sizes as buttons (Qtr/Half/Full + price). Each size button is still a .postile with data-pos, so the frozen usual order, ↑↓ / Enter and every test hold. Count badge (data-n) on sizes already on the ticket.
- Keyboard: search is focused on open / after a tap / after a category ONLY with a real keyboard (posKbd = hover:hover + pointer:fine) or while a search is being typed. Phones keep the keyboard down until search is tapped.
- Phone (≤720 px): bottom bar #posDock (₹ total + "n items · bill ▴" + Send KOT, the reason above it when Send is off). The ticket panel (.posright, same elements and guards) is a bottom sheet (body.posbill, scrim closes it); Send from the bar clicks #posGo, or opens the sheet when it is off. syncDock() via a MutationObserver on the panel.
- Stock 🎤 on iPhone (stock.html): Safari hears one phrase per tap and refuses a restart that does not come from a tap — the old continuous auto-restart flashed the mic popup then "Allow the microphone". IOS → continuous off, no restart, "one item per tap" hint; voWhy() gives the real fix and keeps it on screen (VO.err): mic blocked → Safari aA → Website Settings → Microphone; service-not-allowed → Settings → General → Keyboard → Enable Dictation; home-screen app → open in Safari / keyboard 🎤. Chrome/Android unchanged (continuous + restart).
- Tests: /home/claude/demo/t-v297-pos.mjs (15, phone + laptop), /home/claude/oh/t-v297-voice.mjs (23, fake speech, iPhone + Android + home-screen), repo counter / login / pos-flow green, t-mv 78, t-readdiff 67.

## v298 — owner graphs back · what the owner watches · Arrange · counter tables, Pay a bill, onboarding
- Majid, 16 Oct night: "my owner app is fully screwed, I don't see any of the widgets and graphs… bring it back… I love clear screen but still need graphs" · "add analytics, see which things I watch most… after 2-3 days" · counter: "most is takeaway or delivery; dine-in shall show tables" · "a list of due bills so the cashier can quickly check which table the person came to pay" · "easy onboarding of new and old cashiers".
- Audit (oh/audit.mjs, cards + svg per page, v289 vs v293 vs v297, phone + laptop): NOTHING had been deleted except the supplier-bill cards he asked to remove (v292). What hid the graphs: the SIMPLE view became the default (v283) and many cards sat folded under "More" (v277). Real-data errors could not be checked from the sandbox (Firestore not reachable).
- Owner: VIEW default 'full'; a one-time switch (localStorage hayat-view-v298) moves devices that were defaulted to Simple back to the full board; choosing Simple again (More → Simple view) sticks. moreG folds are OPEN unless the person folded them (MOREG[key] !== false; kpi2 too).
- SAFE(fn,name): ~40 card functions are wrapped; a card that throws shows "⚠ This card could not draw" + the message in its place, the rest of the page draws (before, one throw blanked the page). Each card's first element gets data-ck="<function>". window.__OWNUX = {page, view, render, errors, who, fs, day}.
- owner-ux.js (new, sw CORE): usage = seconds per page and per card while ≥50 % on screen, page in front and someone touched/scrolled in the last 3 min; taps per card; folds opened (tap on the summary). localStorage hayat-ux + Firestore owner_ux/{day}_{device} {day, dev, who, wide, pages:{page:{n,s}}, cards:{page|card:{s,t,n}}, opens}, every 60 s + on hide. More → "📊 What I look at" (last 7 days, all devices: pages, cards most watched, folds opened; says "give it 2–3 days"). More → "✎ Arrange this page": ▲ ▼ move a card within its grid (CSS order), 👁 hide (offered back at the bottom), Reset; per device (localStorage hayat-layout {page:{order,hide}}). Nothing is deleted. Next: after 2–3 days read owner_ux with Majid and rearrange one page at a time.
- Counter dine-in: Dine-in shows the floor plan (settings/floor, else the captain app's default A1-10 / N1-7 / H1-2 / J1-6) with hall chips (hayat-pos-space); a busy table shows its unpaid ₹ and minutes; tap a free table = pick it (the #poTable box stays for typing); tap a busy table = resume that bill (add items). Refreshes with cloud updates (not while typing).
- 💰 Pay a bill (next to search, count badge): "Who is paying?" sheet over every unpaid open bill (any source: captain tables, counter tokens, website/phone): exact table/token first, then bill printed, then oldest; chips of busy tables; a short number (≤3 digits) means a token or table, never part of a phone; rows show where, waiter, minutes, items, balance (pays already taken subtracted), "bill printed hh:mm"; Take ₹ → settleSheet; Bill → posBillSheet; Add items → resume. Enter = take the top bill.
- Onboarding (research: recognition over recall, Hick-Hyman ordering, contextual help over manuals NN/g, Fitts at the thumb): 4-step spotlight tour on first open per person per device (hayat-pos-tour1|name; never blocks taps, a tap elsewhere ends it; window.__posNoTour skips it in tests), "?" help sheet with "Show me again", one tip a day for this device type (hayat-pos-tips, "Got it" hides it for the day). posWhereFrom: captain bills say "Table".
- Tests: oh/t-v298.mjs (25 × phone + laptop = 50), demo/t-v298-pos.mjs (31), demo/t-v297-pos 15, repo counter/login/pos-flow green (tests set window.__posNoTour), all owner suites, stock suites.

## v299 — Live order
- Majid, 16 Oct: on Live, "orders not paid" and "needs attention" go below the tables; no "Average a day" on Live (it is on Sales). Live = New orders → Tables → Needs attention → Ordered · not paid yet → Outlook → Kitchens (+ More on Live). avgStrip only off Live (Sales keeps it).

## v300 — Sales by hour readable · owner sign-in remembered
- Majid, 17 Oct (screenshot): the current hour had no "now ₹X" when sales were above the forecast, its "+₹6.9K" sat on top of a stuck dark pop-up. hbars: the current hour (F.nowH) ALWAYS gets one label "now ₹X" (paid + unpaid) with "₹Y unpaid" on a second line, above the taller of forecast / sales; its own +unpaid label is dropped, and on phones (<640 px) the neighbours' +unpaid labels too. @media (hover:none) hides the .bar/.d hover pop-ups (a tap made them stick on phones; tap still opens the hour). Laptop pop-ups draw above labels and the first/last 3 bars anchor inside the card.
- Sign-in: all apps on one browser share ONE Firebase anonymous sign-in, so the captain app (Switch user), counter gate, rider sign-in/out and website sign-out replace it; a weak signal (staff read failed) also asked again. owner.html saves {crew, name, code} in localStorage hayat-owner-me after a good office sign-in (Majid OK'd keeping the code on that browser); on open, if the role is not office, ownResign() quietly rewrites staff/{uid} (6 s; no answer = trust this browser; refused = the code changed → form with the name preselected). More → "⎋ Sign out here" (second tap) forgets it.
- Test /home/claude/oh/t-v300.mjs (22); all owner suites green.

## v301 — Price simulator (Insights → Price simulator)
- pricePage() / psBase() / psRun() / psPaint() / psWire(); state PS (localStorage 'hayat-psim' {p:{dish:price}, sens}).
- Base = last 21 finished days (customer bills; staff food and pre-bookings out): plates a day, revenue a day, p0 = the price most bills carried in the last 7 days.
- Plates at a new price = q × (p/p0)^(e × sens). e per kind of dish (psEl): Full mandi −1.3, Half/Qtr/meals/broast/biriyani −0.4, king fish mandi −1.8, fish/prawn fry −1.5, bottled drinks −0.3, juices/tea −0.6, breads −0.2, else −0.8, measured on the 25 Oct 2026 price change hall by hall, net of the change in customers. A Full that saves less vs two Halves loses extra plates × e^(2·Δsaving); half of each lost Full comes back as a Half. sens 0.6 / 1 / 1.5 ("how price-aware"); the month tile shows the 0.6×–1.5× range.
- Food cost per plate = plateCost() (dish costs / recipes in settings/costing), bottled drinks 78% of price, no recipe 35%. Fixed a day = fxMonth (this month, or last month when <10 days in) ÷ days + bulk ₹/day. A dish whose cost is ≥95% of its price, or a Half costing >1.5× half a Full, shows "⚠ its food cost looks wrong" (settings/costing.rec had ALFAHAM MANDI HALF typed with Full amounts).
- Sliders repaint numbers in place; render() is held while a slider is pressed (PS.drag → PS.pend) so a live snapshot cannot pull it away. "Try the review's prices" = PS_SUG.
- Tested in a local stub (day logs as JSON, writes kept in memory): rows, slider, suggest, reset, sensitivity, drag guard, more dishes, 375 px no overflow.

## v302 — Price & trend (the v301 page grows a trend, a "what changed" and plan projections)
- Tab renamed "Price & trend" (TSUB patterns 'price'). Page = psTrendCard + psDiagCard + the simulator card.
- psTrendCard(S0,SP,SU,fx): last 14 full Sun–Sat weeks from INDEX (rev = customer bills + pre-bookings, bills a day under each week), EVENTS markers, then the next 6 weeks projected (psProject: weekday level of the last 21 finished days with the 29th–4th left out, ×1.10 on the 29th–4th, + average pre-bookings) for Keep today's prices / Fix a few items (PS_SUG) / Your slider prices (only when sliders differ). Break-even line = fixed a day ÷ (1 − food share of today's prices). Table: sales a day, profit a day, profit a month for each plan.
- psDiagCard(): "What changed" = a normal 4 weeks (date input #psRef, PS.ref in localStorage hayat-psref, default 2026-08-30; falls back to 8 weeks before the last 21 days) against the last 21 days, per day: bills, sales, avg bill; Where (dine / walk-in counter / delivery); When ordered (11–13 … 22–close); Bill size; Mon–Thu / Friday / Sat–Sun; dishes selling fewer / more plates (≥1.5 a day, ±20%). Rows down ≥15% and ≥2 a day are shaded and named in "Fell most". Ref days load with the base days (psBase need list).
- Releasing a slider (change) redraws once so the trend picks up the slider prices; dragging still repaints in place.
- Profit here uses the app's monthly costs (settings/costing ohl/oh) — keep "set monthly costs" complete or profit reads high.
- settings/costing.ohl (20 Nov, Majid): ONE line "Costs paid outside the app (not in spends)" ₹2,50,000/month. Rent, power and salary are already spend lines (BUILDING RENT, ELECTRICITY BILL / KSEB BILLS, SALARY) — never add them as ohl lines too (double count). The old oh {rent 75000, power 60000, other 5000} was removed.

## v303 — Entry offers card (Price & trend)
- psHookCard(B,S0) between "What changed" and the simulator: two small cheap plates meant to bring in new tables — PS_HF.pr "Prawns · small frozen plate" and PS_HF.kf "King fish mandi · small portion". Inputs per offer (PS.h, saved in hayat-psim with p/sens; defaults PS_H0 pr {p 199, g 150, kg 400, x 20, t 2, s 60}, kf {p 479, g 150, kg 940, x 35, t 2, s 40}): price slider, new tables a day slider, switch % slider, grams / cost ₹ a kg / other cost number boxes.
- psHook(): plate cost = g/1000×kg + x; keep = p − cost. Switching plates = s% × today's plates of the dish it replaces (sw regex: any PRAWN item / KING FISH MANDI QTR), each losing (their keep − mini keep). A new table keeps the mini's margin + what such tables usually also buy (psBase fam: avg bill of tables with that dish − the dish's amount, over the last 21 days) × keep share (1 − food share at today's prices). Pays-for-itself = switching cost ÷ gain per new table. Total of both offers a day and a month.
- Inputs repaint in place (psHookPaint), sliders use the same PS.drag hold as the simulator.

## v304 — lunch vs evening on Price & trend · same days of the month
- Lunch = bills made 05:00–15:59, evening = 16:00 to closing. psSes(d) splits INDEX[d].hours — NOTE hours[i] is a BUSINESS hour (clock = (i+BH0)%24, BH0=5), so lunch = i < 16−BH0. When the day's large-order list has taken nothing out (INDEX[d].big not > 0) and hours are by order time (x.byOrder), OHS[d].lg bills over PRE (₹4,000) are subtracted from their session.
- psWeeks also returns l / e (lunch / evening a day); psTrendCard draws them as two lines (pslL / pslE) over the weekly bars, and the note gives last 4 weeks vs the 4 before for all / lunch / evening.
- psWomCard() "Same days of the month": this month + the two before, blocks 1–7 / 8–14 / 15–21 / 22–28 / 29–31, lunch and evening sales a day (finished days), the current block marked "now", % vs last month and vs two months ago.
- "What changed" gets a "Lunch and evening" group: lunch / evening sales a day and bills a day (psSeg ses).
- v305: "What changed" adds a "Channel, lunch and evening" group — Dine-in / CO / Delivery × lunch / evening, sales a day and bills a day (psSeg o.cs keyed by r.kind after prep(), so counter bills noted dm…/hd/zomato count as Delivery, as everywhere in the app). The Where row is now called "CO · walk-in counter".
- Raw VMENU kinds differ from the app's: in Oct 2026 about 8–9 deliveries a day were typed as counter bills with a "dm" note (Nov: 0–2). Any analysis on raw kinds overstates CO and understates Delivery for October.
- KNOWN GAP (found 21 Nov): settings/large_orders.b is EMPTY in production (s = days scanned is filled), so applyLarge subtracts nothing — INDEX[d].big = 0 and every history chart / forecast built on INDEX hours or nrev still includes pre-bookings (e.g. ₹18,500 + ₹13,500 on 19 Sep). Only psSes works around it. Fix preScan / applyLarge separately.

## v306 — Dish groups day by day · price changes found in the bills · EXPORT-DATA.bat
- Insights → Dish groups (TAB 'dgrp', dgPage/dgDay/dgChanges/dgEff/dgChangeCard/dgWire; state DG in localStorage hayat-dg). Grid = every finished day (14/28/56) × dish group (dgFam: Alfaham Mandi, Chicken Mandi, Mandi rice, Peri Peri/Honey, King fish, Broast, Meals, Biriyani, Payasam…), ₹ or plates, All/Lunch(<16:00)/Evening, All/Dine/CO/Delivery; each box coloured vs the same group on the last 4 same weekdays (±10 / ±25%); "now" column = today so far (DOC, never coloured). Customer bills only, pre-bookings out (isSale, isLarge). ⬇ CSV of the grid.
- Price changes: per item+hall, the price most plates were billed at moved, was steady on the 2 sold days before and held the next sold day (or is the last day); dish must sell ≥1 plate a day and the hall must sell it on ≥ half the days (else noise). Today is never used to find a change (shows the morning after). Effect = after (max 14 days) vs the same weekdays 1–4 weeks before: plates a day, plates per 100 customer bills (the fair test), ₹ a day; whole shop and whole group lines; "early read" under 7 days.
- EXPORT-DATA.bat → tools/export_data.py (stdlib only): vm_daylog for the last 180 days (arg = days), cached in Documents\Hayat-data\cache (last 2 days re-fetched), writes daily_groups.csv, daily.csv, price_changes.csv, items.csv, bills.csv + README (questions) and a zip in Documents\Hayat-data. Same rules as the app (channel incl. dm notes, staff out, ordered time, pre-bookings flagged). No names / phones / notes.

## v307 — Trends (Insights → Trends)
- trPage = trSmart + trChart + trSugg (TAB 'trend'; state TR in localStorage hayat-tr). Uses dgDay, which now also keeps ic (item × session/channel key), dc (discounts) and bs (one row per bill: [kind, L|E, value, discount, business minute, {family:[₹,qty]}]).
- OFFERS ARE BILL DISCOUNTS: VMENU's `discount` field stays 0; a discount shows as total < sum of items (settled bills). dc / "Discounts" line / trSugg offer note use that gap. 21–24 Nov: offer bills mostly PARCEL (CO / dm).
- trSmart "What is different": last finished day vs its last 4 same weekdays (flag |Δ| ≥ ₹700 and ≥ max(20%, 1.5 SD of the last 8 same weekdays); rare |z|≥2, unusual ≥1.5) over channel × lunch/evening, dish groups (not Other), top 30 dishes, discounts; today so far vs the same business minute on the last 4 same weekdays; this week so far vs the same days of the 4 weeks before; "moving steadily" = 3 full Mon–Sun weeks in a row up/down and ≥12%.
- trChart: Day (thin daily + bold 7-day average) / Week (Mon–Sun avg a day), 4/8/12 weeks or From–to, ₹ / bills-plates / average, all day / lunch / evening; up to 8 lines (channels, Discounts, dish groups, any dish via the search box); settings/events shown as markers and added from the card (same store as the Forecast lab).
- trSugg: combos = main + side bought together (≥10 bills, lift ≥1.15) with a price at −7% ending in 9; mandi tables with no drink; dessert share; lunch single plates <₹350; Full vs two Halves / Half vs two Quarters (top 5 families, 7-day billed price); dishes chosen less per 100 bills (2 weeks vs the 2 before); offers given in the last 7 days.
- v308: Trends chart adds Month (avg a day per calendar month) and a 6-month range; dish-group / dish / Discounts lines carry their own channel ("Dish lines sold through" chips → id 'g:Name@dine'), so the same dish can be compared Dine vs CO vs Delivery. Suggestions header links to the price simulator (data-tab price).

## v309 — period analysis · Top items dropdown
- Period view (week / month / range) Overview: "Sales by day" is now pdCard(from,to) (state PD, localStorage hayat-pd): bars stacked Dine-in / CO / Delivery (channel colours) or Total, or lines; Day / Week / Month (avg a day, or avg a week ×7); ₹ / bills (plates when a dish is chosen) / average; all day / lunch / evening; filter = one dish group (select) or one dish (type); events as markers; tap a day bar = open the day. Summary table per channel vs the previous period of the same length (prevPeriod) + share. Finished days only (today left out), day docs via dgLoad/dgDay.
- pdTable: dish groups or dishes (inside the chosen group), Top 10–30, ₹ a day by Dine-in / CO / Delivery + stacked bar, total, share, plates a day, vs the previous period; tap a row = chart it.
- Top items card: select Top 10/15/20/25/30 (data-topsel, one delegated change listener) instead of the 10/15 buttons.

## v310 — handoff phase 1 (ChatGPT review, 25 Nov)
- Live order: lastGap ("Last order received" — not "customer", bills carry no customer id) in its own card first, then Tables (floor), then New orders, then the rest.
- Bills per hour: "Guests" only appears when some dine bill has covers (pax>0); the title says how many of n dine bills carry covers; with none, a note says people cannot be counted (VMENU guests are blank on every bill — the old chart was bills × 1, never footfall).
- Past day top box compares with the usual same weekday (last 4, pre-bookings out), never yesterday (from the earlier ChatGPT patch). Its CSS polish block (owner-ui-polish-2026-11) adopted; its "folds closed by default" REJECTED (Majid asked for graphs open, v298).
- hourDetail(i) under the tapped hour (hourCompare): bills MADE in that hour — sales, bills, avg bill, discounts (total < items), channel split bar + rows, top 6 dishes.
- pmCard (period overview, after pdCard): Lunch / Evening / All day × Dine / CO / Delivery / All — ₹ a day / ₹ a week / bills a day / avg bill / discounts a day, vs the previous same-length period; open days only; part-week noted.
- tmDishes (Live, today only): tomorrow's plates per dish from the last 6 same weekdays (median, P25–P75, lunch share) scaled by fcModel(tomorrow).plan ÷ their average (capped 0.8–1.2); mandi / alfaham families in Full-equivalents (rice out); pre-bookings named separately; no kg (recipes / stock / waste not recorded).
- Verified: FC_MODE='day' is forced on purpose (Majid + Oct replay); v288 fcPick already swaps in a lab method only when it wins out of sample.

## v311 — traffic collector (server side) · road speed · calendar
- cloudflare/traffic/worker.js + README.txt: free Worker, cron */15. Routes (TomTom Routing, same request as trfRead) → settings/trf_YYYY-MM d.`day`.`HH:MM` {at, src:'cron', r} (same shape as trfLog, so history / usual / hint fill in); road speed (TomTom Flow Segment Data at settings/traffic.flow points, default the shop on NH 966) → traffic_flow/{day} {s:{slot:{pid:{sp,ff,tt,ftt,cf,cl}}}, pts, at}; settings/trf_health {at, ok, routes, points, err}. Business day 05:00 IST; slot = 15 min; Firestore REST PATCH with updateMask (merge, idempotent) + the web API key — works only while the rules are open. Keys: env TOMTOM_KEY secret, else settings/traffic.key (empty in prod — the app uses config.js traffic.tomtomKey). Tested: 15 mock checks (scratchpad/trf/t-worker.mjs) + one real run on 25 Nov 22:28 (2 routes + 1 point written next to the app's own slots).
- App: trfHealthLine() under Road traffic (ok / stale >45 min / error; "not set up" when no health doc); flowSheet() "road speed history": weekday × hour speed as % of free-flow (28 days of traffic_flow), link of speed deviation vs sales vs usual same weekday hour (OHS h), lunch / evening, judged only at n ≥ 40 hours and |r| ≥ 0.3. Speed is congestion, never called vehicle volume. Kept out of the forecast.
- Calendar (Insights → Calendar, TAB 'cal'): settings/calendar {e:{id:{d0,d1,kind (public|festival|school|exams|ramadan|gulf|local),name,area,src,at,off}}}; 'app:hol:<date>' / 'app:<span>:<start>' ids with off:true turn a built-in off. calApply() rebuilds HOLI and LAB_SPANS from the built-ins (copied lazily: HOLI0 / SPANS0) + entries, then clears FC_MC / FC_HC / FC_BT / LAB.res, so the forecast, dayTags and the lab use them. calEffects(): each past day vs the last 4 same weekdays without a holiday / eve / after (and, for a break, outside that break); whole day + lunch / evening (psSes); strong = n≥3, one direction, ≥10%. Coming up (60 days) shows each date's own past effect, else "any holiday" labelled as such. Tomorrow's dishes header names tomorrow's calendar flags.
- v311b: hayat-traffic DEPLOYED with wrangler from cloudflare/traffic (wrangler.jsonc, cron */15) on Majid's Cloudflare account (the only other worker there is BoardReady's board-ready — not touched). No secrets set: the worker reads firebase.apiKey and traffic.tomtomKey from the public site config.js (siteKeys); env FIREBASE_API_KEY / TOMTOM_KEY still win if ever set. GET https://hayat-traffic.majidkhn.workers.dev shows settings/trf_health and only runs when the last run is >10 min old.

## v312 — type rows open filtered bills · period chart lines with Total, compare, auto events
- todayBox rows carry data-bfk (dine / counter / delivery / staff; Total = ''); a capture-phase click listener sets BF.kind before the row's data-tab opens Bills, so tapping CO shows counter bills only.
- pdCard: Lines + "Dine · CO · Delivery" also draws a bold Total line; "Compare with: nothing / previous period / same days last month" (PD.cmp) draws the same lines dashed from that period, matched by position (bars: the total only). pdEvents(from,to,days): office events + price changes from dgChanges (only the chosen dish / group when filtered) + offer runs = 2+ days in a row with 3+ discounted CO or Delivery bills and ≥ ₹300 off in the run (round-offs ignored); markers on the chart + a list under it.

## v313 — Today lab includes pre-bookings
- Majid, 25 Nov 22:57: box said ₹59.5K so far, "Today · how it ends" said ₹52K (likely 50.5–58.4K). The lab's ways work on walk-in sales (soldRecs: large orders out, like history), so a ₹9K pre-booking vanished. todayLab now adds PB = preFor(DAY).add to so far, every way's close and range, with "incl. ₹X pre-booked". The top box's "vs usual by now" says "pre-booking ₹X left out of this" when one exists.

## v314 — large orders review (period view)
- lgReview(from,to) after pmCard in the period Overview: straight from the day docs (isSale && isLarge — works although settings/large_orders is empty): orders, ₹, share of all sales, average, discounts, vs the previous period; by week / month (follows PD.u); by channel, hall, lunch / evening, weekday; top 10 dishes; every order (day link, time, where, ₹, main dishes, paid / open). Finished days only (today joins tomorrow morning). The old lgCard (marked list + unusual hours) stays in More analysis.

## v315 — Competitors (Google busyness) + phone collector
- collector/ (served from the site): the busy-board Android collector (Termux + Chromium + playwright-core) adapted to write straight to Firestore with the public web key: crowd/{placeId} latest {name,area,kind,now,usual,at,week,src}, crowd_hist/{business day} p.{placeId}.{HH} = {now,usual,at} (live readings only) + n.{placeId} names, settings/crowd_health {at,src,places,live,signedOut}. Places = settings/competitors.list (owner app) else places.mjs (63 from the extension). Cron 7 past each hour 11–23 + 0. install.sh = one-line install. The Chrome extension (~/code/busy-board, not in git; backup busy-board-backup-20261125) got the same cloud write (pushCloud, manifest v3.1 + firestore host).
- Tested 25 Nov: signed-out phone-sized Maps shows NO busy bars (so an own APK / iPhone app with a built-in browser cannot read them — Google blocks sign-in there; not to be worked around). iPhone = viewing only.
- Owner Insights → Competitors (compPage): collector health; Right now (latest hour today, by area, now vs usual, Hayat highlighted); Busiest places last 7 days with "≈ ₹ a day if they were Hayat's size" = Hayat's median (nrev ÷ its avg busyness) × their avg busyness, with Hayat's own miss shown; us vs them day by day (Hayat + up to 4); crowd signals (shops / bus stands); places on/off + add by place id → settings/competitors {list}.

## v316 — next hour after closing · dine first order vs add-ons · competitors read on demand
- Forecast box "Next hour": when the next clock hour is after closing (shophours: Mon–Fri 00:00, Sat/Sun 00:30) it says "shop closes HH:MM · the last ~₹X comes before that" instead of "~0 bills".
- todayBox: under Dine, "first orders ₹X · add-ons ₹Y (z%) · n of m tables ordered more" — add-on = items whose kotAt is >3 min after the bill's first KOT, scaled to the bill's money; tap = dine bills.
- Competitors ON DEMAND (Majid: look up when I open the page, not in the background): compPage writes settings/crowd_req {at,by} when the last read is >50 min old (at most every 10 min); the collector cron is now */2 11–23,0 running `bb-run --if-asked` (scrape.mjs exits unless crowd_req is <15 min old, newer than the last read, and the last read is >50 min old). The page shows "⏳ asked the phone…" and reloads its data when settings/crowd_health changes.

## v317 — competitor reader setup guide in the app
- compGuide(H,hasData) at the top of Insights → Competitors until the phone gives live readings: 5 steps (F-Droid apps with links · paste the install line with a Copy button · sign in via Termux:X11 + bb-login · test with bb-run · battery Unrestricted). Steps tick from settings/crowd_health (phone seen, not signed out, live > 0); the guide disappears once live data exists.

## v318 — today's bills load first · rest of today by channel · rain in the lab
- Boot: watchDay() (today's vm_daylog listener) starts right after sign-in, BEFORE days() and the settings listeners; until the first snapshot (DOCWAIT) the page says "Loading today's sales…" instead of drawing dayStart() (that screen showed outlook / yesterday / week numbers as if no bill existed). After days() rebuilds INDEX: syncIndexToday() + render().
- chFc() on Live (today): the forecast's rest (F.rest by business hour) split per hour by the last 4 same weekdays' Dine / CO / Delivery mix (chMix from dgDay bs; hour < ₹1,500 → session mix), lunch < 16:00. Next 60 min by channel, bills = ₹ ÷ channel avg bill in the session. chBack(): last 28 finished days, fcModel(d).plan × prior-4-weekday shares vs dgDay b — first run 25 Nov: day ±21%, split alone lunch Dine ±19% / CO ±52% / Delivery ±76%, evening Dine ±19% / CO ±38% / Delivery ±37%.
- Lab signal 'wx' = log(1 + rain mm 11:00–00:00) via wxFeat (past days = what fell, so a best case). LAB_GROUPS 'wx'; cache key has WX.at; kept out of the per-day effect list. First result: no clear effect (86 days) — so the forecast does not use it.

## v319 — pre-bookings out of history for real · tappable weekday lines · Traffic page · Dish analysis · Sabarimala season
- applyLarge(): settings/large_orders.b is empty in production, so history kept every pre-booking (7 Oct Wednesday ₹1.2L = ₹58K pre-booking at 23:00). Now every OHS[d].lg bill over PRE (₹4,000) is cut from its order hour and counted in x.big, unless the office marked that bill either way (LARGE entry for day|billKey). Changes nrev / hours / forecast history everywhere (intended rule since v208).
- ptLines (Patterns, "Every <weekday>, hour by hour"): invisible wide hit-paths (.pthit data-pth) on every line, <title> on hover; the picked line gets a dot + "7 Oct · ₹10.6K at 19" at its busiest hour and a note with "open that day →".
- Insights → Traffic (TAB 'traffic', trfPage): health line, route-delay vs sales link (trfEffect), and the two history views drawn IN the page — trfHist(host) / flowSheet(host) now draw into a host element when given one (pop-up otherwise); trfHist caches the 3 months for 10 min (TRH.D).
- Insights → Dish analysis (TAB 'dish', dishPage/daDetail/daWire; DA in localStorage hayat-da): every dish over 7/14/28/56 finished days vs the same number before; All day/Lunch/Evening × All/Dine/CO/Delivery; sort ₹/plates/rising/falling/A–Z; group select; search filters rows in place. Columns: plates a day (vs before), ₹ a day (share), ₹ per plate + price billed (mode last 3 days, ₹A→₹B when it moved), per 100 bills (same session+channel), lunch share, channel mix bar. Tap = day-by-day stacked plates by channel + ₹-per-plate line, lunch/evening × channel table, price changes (dgChanges, .hall).
- LAB_SPANS.vrat Sabarimala season (approx. 17 Nov – 14 Jan, 2025-26 and 2026-27): dayTags flag + label, LAB_FEATS/LAB_GROUPS/LAB_FN, CAL_KINDS 'vrat'. Only one season in history so far — the lab can judge it next year.
- Weekend check (OHS, pre-bookings out): Sat+Sun ran 1.14–1.57× Mon–Thu from late Aug to mid Nov; 21–22 Nov fell to 0.89× (weekday ₹58.5K, weekend ₹52.4K) — AC hall tables lunch 14–18 vs 22–34 and evening 16–17 vs 20–41, parcel evening ₹5–11K vs ₹15–22K. Weekdays steady. Timing matches the start of the Sabarimala season.

## v320 — today first for real · version shown · pre-bookings = bulk over ₹5K · next customer · coming up · hero
- Load order: go() runs watchDay() and AWAITS WD_FIRST (today's first snapshot, max 6 s) before every other listener and days(); yesterday's doc (~1 MB) also waits. Sizes that used to compete on a phone: ohours ~1.8 MB, weather 0.7 MB, vm_meta/days 0.5 MB, trf month 0.5 MB, yesterday 0.9 MB (REST JSON) vs today ~10 KB at noon. After 10 s still waiting → DOCSLOW note + "↻ Try again". Version: "app vNNN" on the loading card and "App vNNN" in More (BOARD).
- Pre-bookings: PRE = 5000 and isLarge = office decision (LARGE) → LG_SEED (18 historical bulk bills 13 Jul–25 Nov found from the day logs) → else over ₹5,000 AND bulkLike (a main dish ×8+; LG_NOTMAIN excludes breads, rice, drinks, tea…). Data (136 days): 50 bills > ₹4K = 25 bulk parcel/catering (e.g. a repeat 12× Alfaham Mandi Full + 3× rice ₹9,100 at ~12:30) + big family tables (customers). ohOf lg now [hour, amt, bulk]; applyLarge auto-cut needs LG_SEED or g[2]===1; psSes same. Period Overview (lgPeriod — renamed: v314's lgReview had silently replaced the old per-hour lgReview(d,h)) lists every bill > ₹5,000 with the app's call and Customer / Pre-booking buttons (lgSetId → settings/large_orders.b, clears dgDay cache + lab).
- nextCust() on Live (after the last-order card): per-minute arrival rate by channel from the last 6 same weekdays (dgDay bs, ±10 min smoothing) × today's pace at half weight; Poisson → likely wait (median), P within 5/10/15 min, most likely channel, usual amount range + dishes (±45 min). ncBack(): replay every 10 min on the last 14 finished days. First run (stub, 952 checks): wait within ±5 min 63%, "within 10 min" said 71% / happened 68%, channel right 57%, amount scored as inside P25–P75.
- comingUp() on Live: next 14 days from calList (holidays, festivals, school / exam / Gulf breaks, Sabarimala, Ramadan) + office events + month turn, each with its measured past effect (calEffects). Calendar adds New Year's Eve / New Year, Kerala Christmas exams 8–18 Dec, school break from 19 Dec.
- Hero (todayBox): "Customer sales today · <date> · updated hh:mm", big number, verdict pill under it. Labels: Items → Dishes (tabs), Top items → Top dishes, By category → Dishes by group, What is different → What changed, More on this day → More breakdowns.
- Deleted (Majid OK): owner-1.html, fakemaps.html, apply_dock_patch.py, WHY-INDEX-IS-BIG.txt.
- Cause analysis 26 Nov (day logs, pre-bookings out, each day vs its last 4 same weekdays): Onam week +43% (big family tables +106%); 2 weeks after the Gulf/Onam break +16% (lunch +44%); price change week 1 −12% (evening −18%, big tables −32%), weeks 2–3 −5% (CO −28%); 17–25 Nov (Sabarimala from 17 Nov + parcel offers from ~20 Nov) −17% (CO −39%, evening −22%, lunch −14%; big family tables +24%). Bills a day 125–139 (Sep–mid Oct) → 102 (week of 16 Nov) → 94; avg bill ₹486 → ₹570–606 after the price change → ₹538–548.

## v321 — What moved sales (Insights, first item) · analysis pages work before the first bill
- mvPage (TAB 'drivers', MV in localStorage hayat-mv {w weeks 12/16/20, m 'v'|'n', off:{id}}; Gulf break off by default — it overlaps the lower early months). Lines: 7-day averages per channel (dgDay b keys Ldine/Edine/Lcounter/Ecounter/Ldelivery/Edelivery), lunch solid / evening dashed, + "Bills with a discount" (dc.Tall), numbered dated markers (mvkey). Story table: normal days only (no 29th–4th, festival, HOLI), weekday-scaled (median per weekday ÷ mean of medians), periods cut at 23 Sep (Houthi attacks on Saudi start), 11 Oct (Navaratri), 22 Oct (after festival, old prices), 25 Oct (new prices), 12 Nov (war escalates), 17 Nov (Sabarimala + offers). Effects table: OLS per cell (mvOls, Gauss-Jordan, ±1.96 se, bold = clear) of ₹ or bills a day on weekday dummies + events (festival windows, fish menu + boards step 20 Aug, salary days, rain per 10 mm via wxAt, price step 25 Oct, war step 12 Nov, Sabarimala+offers step 17 Nov, office EVENTS: launch/board/reel/offer = steps, others = one day). ₹ big, % of the average day + range small.
- render0: NODOC_OK (patterns, drivers, dish, traffic, trend, cal, comp, price, growth, dgrp) render even when today has no day log yet (morning); footer no longer reads DOC.updatedAt when DOC is null (it threw and froze the page).
- Analysis 26 Nov for Majid / owner (day logs, pre-bookings out, normal days, weekday-scaled): bills a day 117 (23 Sep–10 Oct, war already on) → 109 after the festival at OLD prices (−7%, only 3 days) → 106 new prices (−2%) → 109 war escalation (+3%) → 98 Sabarimala + offers (−10%). CO evening bills 27 → 29 → 20 at new prices (−29%), CO lunch 13 → 9 → 8; dine bills flat. Repriced dishes per 100 bills +1% vs unchanged −4% (people who came still chose them); the loss is fewer walk-in parcel customers. ₹ a day flat (₹64.3K → ₹64.1K): +~12% price × −~10% bills. After-8 PM share 38–50% (Jul–Aug) → 33–38% (Sep–Oct) → 29% (week of 16 Nov). Weekend premium dips only in 3 weeks (31 Aug, 19 Oct, 16 Nov), otherwise 1.2–1.5×. Discounted bills a day 6.5 (Sep) → 10 (Oct–Nov) → 14.6 (17–25 Nov).
- Menu since 25 Oct: Alfaham Mandi Qtr 205 / Half 390 / Full 780 (Full = exactly 2 Halves, no reason to size up); Chicken 190/370/700; King fish mandi 800/1600/3200 (linear). 36% of main-dish bills have any drink; top drink is ₹20 water; fresh lime ₹35.

## v322 — top cards first · next customer detail · competitors read on the phone (userscript)
- Boot in 3 stages: (1) today's vm_daylog (WD_FIRST); (2) what the top cards need — vm_meta/floor, health, fc_pick, fc_mods, shophours, large_orders, ohours (OHFIRST, max 8 s), vm_prebook today/tomorrow, days() — then ESS=true; (3) everything else (kitchen, recipes, traffic, Instagram, labBg, costing, crowd/competitors, calendar, events, weather). dgLoad() waits for ESS, so past-day loads (next customer, channel forecast, dishes…) never compete with the top cards.
- nextCust: "▾ Next 3 customers · next 5 / 10 / 15 min" (NC_OPEN, localStorage hayat-ncopen). ncAt returns seq (k-th arrival ≈ when expected arrivals reach k − 1/3: time, most likely channel + its share at that minute, top dish family and median ₹ of that channel ±45 min) and win {5,10,15: n, per-channel n, ₹}.
- Competitors on the phone: collector/hayat-busy.user.js (userscript: iPhone Safari + free "Userscripts" app; Android Firefox + Tampermonkey; laptop Tampermonkey). On the owner page it marks documentElement.dataset.hayatBusy and stores the tapped place (data-busy-pid/name/area) via GM.setValue; on www.google.com/maps or /search it reads aria-labels "Currently N% busy, usually M% busy" (+ "N% busy at H pm" bars, + a "Live … usually" text fallback) for up to 30 s and PATCHes crowd/{pid} (src 'phone-js') and crowd_hist/{biz day} p.`pid`.`HH` (same shape as the Android collector); green/amber box on the Google page. compPhone() card at the top of Insights → Competitors: Hayat + up to 9 chosen places (hayat-cmp10), links = official Maps URL (search/?api=1&query=…&query_place_id=…; the old ?q=place_id: form showed "No results" on phones), setup steps until installed. Place list: settings/competitors.list, else collector/places.mjs read as text (no module import). Hayat's place id ChIJ6e-dHwDLpzsRJqS5O3bgSV8 is in Makkaraparamba.
- Saudi–Calicut flights: 22 Calicut–Gulf flights cancelled 16 Oct, Air India Saudi suspension to 14 Nov, IndiGo to 21/30 Nov, flynas partly resumed. Bills: late-night (22:00+) ₹8.5K a day before → ₹8.0K 16–21 Oct (flights cut) → ₹7.3K 22 Oct–14 Nov → ₹4.7K 15–25 Nov (flights back, Sabarimala). No step at the flight dates.

## v323 — heat map with recent vs usual · Ask Gemini · story notes in the app · competitors via Google Search
- Patterns "Busiest hours of the week": header says what a cell is (₹ thousands sold in that hour, bills made, pre-bookings out). Each cell: big = average of the last 2 same weekdays (ptDays is NEWEST FIRST → slice(0,2)), small = usual (chosen weeks), ▲▼ when 15%+ apart. PT.hm 'fc' = this week: days gone = actual INDEX hours, today and later = fcModel(d).prof × f (dotted).
- Ask Gemini (Insights, TAB 'ai', aiPage / aiData / aiAsk / aiWire): data pack (~9 KB, no names/phones) = last 56 finished days (sales, bills, avg bill, dine/CO/delivery × lunch/evening ₹/bills, discounted bills, rain mm, day tags), events (mvEvents), coming 3 weeks (calList), top 40 dishes (28 vs 28 days, price billed), today + next 7 forecast. Default prompt AI_PROMPT0, editable + "Save for everyone" → settings/gemini {prompt}; answers kept per device (hayat-ai, last 5); half-typed text kept across live redraws (AIQ.q / AIQ.p).
- Worker cloudflare/traffic (hayat-traffic, deployed 26 Nov): POST /ai {prompt, data} → Gemini (env.GEMINI_KEY secret; GEMINI_MODEL default gemini-flash-latest, fallback gemini-flash-lite-latest; 503/429 retry; origins personal-majid.github.io + localhost:8125). Until Majid runs `npx wrangler secret put GEMINI_KEY` in cloudflare/traffic it answers 503 "not set up". His scheduler project already uses a Gemini key from aistudio.google.com/apikey (same pattern) — never write the key for him.
- What moved sales page ends with storyNotes(): the 26 Nov write-up (idea tests, smaller shifts, menu proposal) as dated static notes.
- Competitors: the Termux/Android guide (compGuide) is no longer shown (Majid prefers the Safari userscript). Phone links = Google SEARCH for "name area Malappuram" (phones show Popular times + Live in Search's business panel). Userscript 1.1 refuses to save when the page text does not contain the place's first long word.

## v324 — Top dishes: plates, ₹ each, channel split
- itemsOf() now keeps ch {dine|counter|delivery: [plates, ₹]} per dish (r.kind after prep; anything not dine/delivery = counter). topItems: legend shows plates; each row = name + "Dine n · CO n · Deliv n" (channel colours --k-dine/--k-counter/--k-delivery), plates + ₹ each (money ÷ plates, before bill discounts), bar stacked by channel money (.tpst); rows without ch (e.g. Others) keep the plain bar. Phones (≤640px): the bar gets its own full-width line under the dish (grid areas), names wrap.
- Gemini: hayat-traffic has NO secrets; Majid's GEMINI_KEY lives on the scheduler's "maps-link" worker on ANOTHER Cloudflare account (wrangler here cannot see it). Secrets cannot be read back, so he must run `npx wrangler secret put GEMINI_KEY` in cloudflare/traffic once.
- Version shown: More menu "App vNNN", every page footer "board vNNN", the loading card.

## v325 — by-now chips · heat map averages · next-customer live score · spends check · version in the top bar
- todayBox (live): under the verdict pill, chips "by now" = last same weekday, avg of last 4 same weekdays (usualByNow), yesterday — byNowDay(d) sums INDEX hours (OHS h fallback) to this minute, pre-bookings out. 26 Nov 13:50 check: ₹17.9K / 27 bills vs last Thu ₹12.5K, 4-Thu avg ₹11.7K, yesterday ₹10.2K — more bills + delivery ₹2.6K, no big bill.
- Patterns heat map: header + hour rows + Day row get an "Avg" column (mean over the 7 weekdays of big / small); the Day row shows big (last 2 same weekdays' day totals, or this week actual/expected) and small (usual).
- ncTrack(): a next-customer guess is kept every 5 min (localStorage hayat-nclog, today only, max 150) and scored when the next new bill is made (wait within ±5 min, channel, amount in range); shown on the card ("Today, live: …").
- spMissData/spMissCard: from INDEX (rev, paidOut) — days with sales and ₹0 spends, very low (<30% of the median spend day), "looks like 2 days" (after a zero day, >1.6× median), no sales; message for the cashier (Copy / wa.me with text only). On day Spends (month of the viewed day), period Spends, and as a "Needs attention" line on Live (+ alertList). Nov 2026: 15, 16, 18, 20, 22 had ₹0 spends.
- Version: small pill #verTag next to "⌂ Apps" (BOARD), as well as More and page footers.
- Hour chart: on hover-capable screens the "now ₹X / unpaid" labels fade while a bar is hovered (the hover pop-up sat under them).

## v326 — Why higher / lower · live forecast reacts more to today
- Top box verdict is a button ("Why? ›") → whySheet(): the shown day by this minute (live) or whole day vs the last 4 same weekdays at the same point (dgDay bs, customer bills, pre-bookings out): channel ₹/bills, more customers vs bigger bills (bills × usual avg + bills × Δavg = the total change), big bills (₹2,000+), discounted bills, lunch/evening; context: dayTags, rain mm/chance (wxAt), last 7 vs 7 before, "only lunch is in" before 11:00 business minute 660. Loads missing day docs once (dgLoad).
- fcLive pace weight: C = 1 + (r − 1) × min(1, FC_PACE0 + share × FC_PACE), was 0 + share × 0.25. Replay (window.__FC hook, 50 finished days 7 Oct – 25 Nov, each day's own fcModel, cuts 1/3/5/7/9 pm, frac 0): day-close miss 15.3/13.6/11.9/10.8/7.0% → 12.9/12.8/11.0/10.6/6.4% with FC_PACE 0.5, FC_PACE0 0.2 (plateau 0.5–0.75 / 0.15–0.2; caps 0.6–1.6 unchanged; wider caps no gain). Bias still +5–7% high (recent weeks below the 4-week level).
- Next-customer model NOT re-tuned yet (live scoring from v325 collects today's evidence first).

## v327 — traffic pages load under live redraws · chart takeaways · Days like today · Next 60 min
- trfHist/flowSheet (host mode): ONE shared download (TRH.p / FLW.p, parallel getDocs) and the draw goes into the page's CURRENT card (document.getElementById(host.id)) — before, every live redraw (snapshots, ~1/min) replaced the card and restarted a 3 × 0.5 MB download, so on a phone the Traffic page could stay "Loading…" forever; flowSheet also showed "no readings" while a load was busy.
- takeHour()/takeRun() (takeData: dgDay bs by order hour vs INDEX hours of tmDow(DAY,4)): one line on Sales by hour ("Last hour (1 pm) ₹10.1K vs usual ₹9.4K (+7%) · best hour so far … · rest of this + next hour ~₹X"; past day: best hour, quietest 2 hours, lunch vs evening) and Running total ("₹17.9K by now vs usual ₹12.8K (+40%) · heading to ~₹63K vs a usual Thu ₹59K"; past day: close vs usual + the hour with the biggest gap/gain). First 15 min of an hour = the last full hour.
- likeCard(): compact Days like today (simDays, specials out, top 3 + close days' finishing range) on Sales after the running total and on Live after Next customer; "all similar days ›" opens Insights → Similar days.
- Top box forecast "Next 60 min · h:mm–h:mm" = F.rest[nowH] + F.rest[nowH+1] × frac (same hours the chart draws). It was F.next = the NEXT CLOCK HOUR, which jumped at every hour change (26 Nov: ~₹11K for 2 pm at 1:5x → ~₹5K for 3 pm after 2:00).

## v328 — Bills table without inner scrollbars
- bills(): .billscroll (max-height none — the page scrolls, no box-in-box vertical scroll) + .billtbl (width 100%, 13px, nowrap cells except Items .its (200–340px, wraps), KOTs .kts and Edits .eds (wrap, 150px)); under 1500px the Edits column is hidden (open the bill for edits). At 1440px the table fits (was 1886px in a 1361px box with a 415px-tall inner scroll).

## v329 — traffic 12 pm–11 pm · steadier live pace · Gemini key name
- Traffic history (trfHist): TRH.span 'noon' (default, clock hours 12–23, Majid: "12 to 11 pm") | 'all'. Coverage: 10 Oct – 24 Nov only while the app was open (1–8 readings per day 12–23, some days none); every 15 min from the hayat-traffic cron since the night of 25 Nov. Data lives in Hayat's Firestore (settings/trf_YYYY-MM, traffic_flow/{day}), written by the hayat-traffic Worker — NOT BoardReady (it only shares the Cloudflare account).
- fcLive: today's pace (rDay) from COMPLETE hours only, plus the current hour once it is half gone (expC/actC) — the replay was tuned on whole hours; the hour in progress swung the forecast with every table. Total still includes the partial hour.
- Pull-forward check (Majid: "2–3 pm moved to 1–2 pm"): history 110+ days, adjacent hours' deviations vs the last 4 same weekdays — mostly POSITIVE links (an extra ₹1,000 at 1 pm comes with +₹87 at 2 pm; 12→1 pm +₹212, 9→10 pm +₹254), only 5→6 pm negative (−₹238). No general "busy hour steals the next" effect, so it is not built into the forecast; the complete-hours pace keeps a one-hour burst from swinging it.
- Next-customer "Next 3 customers" toggle = full-width rounded button (.nctog).
- Gemini: BoardReady's worker holds GEMINI_API_KEY (secret names: GEMINI_API_KEY, YT_KEY); hayat-traffic has no secrets. The worker now reads env.GEMINI_KEY || env.GEMINI_API_KEY; Majid must add the key to hayat-traffic once (secrets cannot be copied between workers).

## v330 — bill sheet: did we see this customer coming?
- ncCheck(r) in drill(): for a customer bill of the shown day (not large, not the day's first), ncAt(DAY, previous new bill's business minute, bills so far, closeMin) = the model exactly as the live card had it when the previous customer arrived; table Model said / Really / ✓✗ for wait (±5 min), channel (+ the share the model gave the real one), amount (inside P25–P75), dish (top families near that minute vs the bill's families via sizeOf). Needs the 6 past same weekdays loaded (Live does that); otherwise a note says so. Not shown for period/range bill sheets.

## v331 — redesign, phase 1 (approved mock): Today/Live and Sales order + new cards
- Live: top box (forecast row back on Live — the approved mock has "Tonight"; v293's removal undone) → Needs you (alerts(), renamed; feedRows(): NO FEED when FLOOR is missing — "not 0 tables busy"; STALE when the day log is >10 min old during open hours) → New orders → Next customer → Coming up → Tables → Last order → moreG('live','More live details', …) holding Unpaid, Outlook (today/tomorrow), Days like today, Rest of today by channel, Tomorrow's dishes, Kitchens, Road traffic. moreG folds stay open unless folded (v298), so nothing is hidden by default.
- Sales: noticeCard() "What to notice" (lunch / evening vs usual — live: by this minute, current hour scaled by the minutes gone; busiest hour; weakest / strongest finished hour vs usual) → Sales by hour → Running total → Days like today → dayMatrix() "Lunch and evening" (dgDay b: Dine / CO / Delivery × lunch / evening ₹ + bills, one-line takeaway) → Bills per hour → Top dishes → More breakdowns.
- Next phases: Spends, Dishes, Insights hub and the period views in the same style.

## v332 — spends missing in VMENU, added from a photo
- Spends check (spMissCard) rows with no spends get "＋ from photo" → stock.html?day=YYYY-MM-DD&vm=1. stock.html reads it once (then cleans the URL): a fresh draft for that day, supplier "Daily spends", DRAFT.vm=true, amber banner ("This is a normal bill" turns it off); save() writes stock_buys {…, vmMissing:true}. Draft is saved at once.
- Owner: spxLoad(from,to) reads stock_buys for the checked days (getDocs where day between, cached 2 min) → SPX.by[day] {vm (vmMissing total), all, lines}. Row kinds: inapp = VMENU ₹0 but a photo bill exists ("In the app, not in VMENU", items listed), none = nothing anywhere, nowvm = VMENU now has the day and a photo existed (green). "Not in VMENU" count includes inapp; the cashier message lists each photo day's items with ₹.
- Never touches vm_* (VMENU stays the shop PC's); the app only shows what to enter.
- Stub test (scratchpad stub-auth getDocs → /__stub/coll__stock_buys.json) passes for the owner side; stock.html could not be run in the local stub (its live listeners need the real store) — checked by syntax only.

## v333 — "compare with" switch · tap Bills / Avg bill / Next 60 min
- weekdayAvg(day) now follows CMPSEL (localStorage hayat-cmpsel, default 'wd4'): wd4 last 4 same weekdays · w2 last 14 finished days · lastwd last same weekday · wom same weekday in the same week of month (PT_WK, last 3) · sim2 top 2 similar days (simDays, specials out) · wd every same weekday (old behaviour, weekdayAvg0). Returns {H, n, label, days}. Used by Sales by hour (the "avg" line; its checkbox label = the choice), Running total (usual line + key "… by now") and the hour sheet. Select "compare with" sits in the Sales-by-hour checkbox row.
- fcxSheet(kind) from the top box forecast row (buttons .fcx data-fcx bills|avg|next): today by this minute vs avg of the last 4 same weekdays, last same weekday, yesterday (dgDay bs between minutes) — bills by channel (+ expected bills by close vs a usual day), avg bill by channel (+ last 7 days), next 60 min forecast vs what really came in the same 60 minutes on those days (+ next customer guess). Uses whyData().

## v334 — last order / last bill paid open the bill · bill above, prediction below
- Live lastGap(): "🚶 Last order received" and "🧾 Last bill paid" carry data-drill → drill(key).
- drill(): order is header → bill timeline (KOTs, edits, bill printed, paid) → ncCheck (next-customer prediction) → large-order switch. Keep the bill above any prediction.
- ncCheck: when the 6 past same weekdays are not loaded it loads them (dgLoad) and reopens the same bill, instead of asking to visit Live.

## v335 — handoff gaps: demand ahead · running total by channel · measured closing range · forecast track record · dish pace · data tags
- dq(k): small tag measured / forecast / estimate / not recorded (top box, new cards, Rest of today by channel, Tomorrow's dishes, Guests note).
- chRestH(F): F.rest per hour split Dine / CO / Delivery by chMix(last 4 same weekdays); chClose(F) = per-channel close.
- demandAhead() (Live, after New orders): last 60 min measured vs next 30 / 60 / 120 min forecast by channel (₹ + bills via the session's channel avg bill) + pre-bookings timed in the next 2 hours.
- chRun() (Sales, after Running total): cumulative per channel, solid real / dashed forecast / dotted usual (last 4 same weekdays), 10-min steps; table so far / usual by now / by closing / usual day; Lunch and Evening close vs usual.
- vm_forecast (what the app said every hour on the office login since 8 Oct; fcRecord now also saves act and ch = channel closes) → FCREC / fcRecLoad (getDocs, 30 min) → fcAcc(). fcRange(F): likely close = act + rest × 10th/90th percentile of (real rest ÷ said rest) on past days at this business hour (±1 h when <10), ≥8 records; coverage checked leave-one-out. Shown under By closing on the top box and as "How sure is this?" + "Forecast track record" in the forecast sheet; fcAccCard on top of Insights → Forecast lab. Next hour scored as ₹ off ÷ ₹ sold (mean of % blew up on quiet hours). Rows after midnight hidden.
- First real read (26 Nov, 48 days): morning plan ±18% and 13% too high; from 11:00 on ±7–17%, even; real close inside the range 69–78% (aim 80%).
- dishPace() (Live): top 10 food families (drinks out), plates today by now vs usual by now and "heading to" = today + usual after now × (forecast rest ÷ usual rest, 0.6–1.6).
- Data in the DB (26 Nov): route trip times 10 Oct – 24 Nov only while the app was open (5–27 readings a day), every 15 min from the night of 25 Nov (hayat-traffic cron); road speed traffic_flow from 25 Nov. Busyness crowd_hist / crowd: EMPTY — the phone userscript has not saved a reading yet.

## v336 — forecast re-tuned: self-correction from its own last 10 days
- Track record (v335) showed the morning plan 13% too high over 48 real days. Replay with the current code (each day only from days before it, 27 Sep – 25 Nov): plan ±18.0%, +10.9% high. Cause: Oct growth counted twice (4-weekday level already had it, growth factor at its +15% cap); Nov the level lagged the decline (+11%).
- fcModel = fcModelC(raw): plan × k, k = median of nrev ÷ RAW plan over the last 10 finished days (holiday days out, capped 0.8–1.25, needs 6). Raw plans cached in FC_RC (cleared with FC_MC), so no recursion. FC_SELF {n:10,lo:.8,hi:1.25}; M.self / M.selfN / M.raw; shown in the forecast sheet as "own misses, last n days ±x%".
- Tested 7/10/14/21/28 days × median/mean/geo × weight .75/1 × holidays in/out, picked on 27 Sep – 26 Oct: unseen 27 Oct – 25 Nov ±19.6% → ±12.6%, bias +15.5% → +0.2%; 14/21 days close behind.
- Live pace re-checked on the new plan: FC_PACE 0.35, FC_PACE0 0.1 (0.25 same). 50 days, 1/3/5/7/9 pm: old 12.9/12.8/11.0/10.6/6.4% (bias +5–6%) → 11.8/10.6/10.0/9.7/6.1% (bias −1.5…+2%). Morning plan 18.8% → 13.9%.
- window.__FC.self({lo,hi}) switches the correction for replays (lo=hi=1 = off).

## v337 — locked morning and 5 PM forecasts (Forecast check strip)
- Majid: the forecast moves with sales; the morning forecast and the 5 PM forecast must be protected so he can see what was said, the revised one and where the day ended.
- vm_forecast/{day}.m0 {t, h[24] business hours, ts, v} and .p17 {t, so, ts, src live|rebuilt, v}: written by fcLock() only when the field is missing (getDoc first, FCL state). m0 = fcModel(day) (only finished days, same at any hour). p17 = fcAt(day, 5 PM) (bills made before 5 PM only), so a phone opened later still writes the 5 PM view (src rebuilt). Any role writes (rules open).
- fcCheck() under the top box on Live and Sales: 🔒 Morning said · 🔒 At 5 PM said · Now says (fcToday neutral, moves) / Really ended (nrev) with % vs now / real. Walk-in money, pre-bookings out. Old days fall back to plan / at[12].
- Forecast track record "Last 10 days" adds Morning 🔒 and At 5 pm 🔒 columns.
- Full replay (every day in the DB, 121 of 135 replayable from 28 Jul): v336 still better at every cut — plan 18.3 → 17.0%, 1/3/5/7/9 pm 14.7/13.8/12.5/10.8/6.7 → 14.3/13.0/12.2/10.6/6.6%. Replay on ALL days from now on (Majid).

## v338 — Forecast diary · hourly saves from any phone with reasons · evening-before lock · "came early" tested and rejected
- fcRecord: any signed-in phone (was office only); the first save of an hour is kept (checks FCL.doc.at[h]). Each at[h] now has why {base, trend, self, selfN, pay, cal, hol, pace (rDay), share, cnt (how much pace counts), pick, mods, modl, pb, rest[24], v}.
- p17 also keeps h (rest by hour at 5 PM). fcLockTomorrow(): after 5 PM writes vm_forecast/{tomorrow}.e0 (the forecast the evening before, without today) once.
- fcDiary(day) (📒 Forecast diary on the Forecast check strip and in the forecast sheet; ‹ day before / next day ›): Evening before / Morning / 5 PM 🔒 vs now or real; "Morning → now" explanation (expected vs came in by now, how much pace counts, self-correction); every saved hour with Δ and fcWhyText (₹ came in since the last entry vs what it expected for those hours, pace, self-correction, nudges, pre-bookings, method); tap = that entry's rest by hour vs real; Hour by hour table (evening before / morning / 5 PM / real). Old entries (before v338) show "came in since" from INDEX hours. Entries after closing hidden.
- FC_SHIFT (early / late day: shift the usual hour shape −60..+60 min to match today's complete hours) TESTED on all 135 days, cuts 12–21 h: worse at almost every hour (2 pm 13.3% → 17.5%; 2-hours-ahead worse too). A strong early hour means more customers, not the same customers early (same as the 26 Nov adjacent-hours check). Kept OFF (FC_SHIFT=0); window.__FC.shift(on,steps,penalty) to re-test.

## v339 — bill check never blank · Bills box by channel · delivery rider plan · pattern study
- ncCheck always says something: staff / cancelled / pre-booking / no order time / still loading / fewer than 3 past weekdays / error text (was '' — Majid's KOT 62 sheet showed nothing; his phone was also still on a pre-v334 copy). ncRate caches only when every past day it used is loaded (a half-empty model stuck for the session).
- Top box Bills: Dine / CO / Del now → ~by closing (now + chRestH rest ÷ the channel's avg bill in that session).
- riderCard() (Live, after Demand ahead): delivery orders per 30-min slot to closing from ncRate (last 6 same weekdays) × today's delivery pace (half weight, 0.5–1.6); "riders to keep free" = 80% Poisson quantile of riders out at once (orders per minute × trip minutes, TRIP 20/30/45/60, localStorage hayat-trip); tomorrow folded below. Replay 14 days: ±0.8 orders an hour vs 0.9 average — weak; it shows the busy slots, not exact counts.
- Pattern study on all 135 days (each day vs the same weekday 1–3 weeks around it): 1st–4th +15.5% (strong; evening +13%, CO +27%), 22nd–28th −10.5% (strong, weekdays −9%, weekends −14%) — the 4th same weekday of the month is the weakest; holidays +15% (weak, n 8), Onam school break +21% (evening +25%); rain: no effect even 15+ mm (n 9); streak link +0.21 (a good day follows a good day a little); Friday lunch −3% (none). Weekend premium dips in Chingam (1.14) and Thulam (1.13) vs Karkidakam / Kanni (1.34); Sunday lunch ÷ weekday lunch 1.74 in Karkidakam vs 1.22–1.27 after — fits weddings taking Sunday lunches from Chingam on (few weeks: weak). The engine's month turn uses 29th–4th and a mid-month 8–21 dip; the data says the dip is 22nd–28th, not mid-month.

## v340 — month dip moved to the 22nd–28th
- FC_MONTH {t0:29,t1:4,d0:22,d1:28,dw:0.5} (was dip 8th–21st). window.__FC.month(o) to re-test.
- Replay on all 121 days: morning 16.99 → 16.62% (unseen Oct–Nov 14.03 → 13.54%), 1 pm 14.33 → 14.22%; 3–9 pm +0.1–0.15 pt (noise). Overshoot on 22nd–28th days 6.7% → 3.7%, salary days 1st–4th +0.2% → −0.5%. Full weight, 21st–28th, turn = 1st–4th only, no dip: all worse or equal. Self-correction 7 / 14 days with the new dip: worse (10 kept). Small gain because the 10-day self-correction already absorbs most of the month swing.

## v341 — what is in today's forecast · Coming up 4 weeks · wedding / football nudges
- fcApplies(day,F): chips on the Forecast check strip (today) and in the forecast sheet ("What made the rest of the day"): usual weekday level, growth, own misses (self-correction), salary days / 4th week (≈0 shown as "in own misses"), holiday, eve of a holiday (not used — eves swing −23…+48%), Sabarimala / school break / Gulf / Ramadan spans ("in own misses": not separate factors), Sunday wedding note, nudges, pre-bookings, today's pace and how much it counts.
- comingUp(): 4 weeks (was 14 days) + Salary days (29th–4th, usually +15%) and 4th week (22nd–28th, usually −10%) windows.
- MODS += 💍 Wedding Sunday −10, ⚽ Big football match −8 (fc_mods; the nudge history learns their real size).
- Tested and rejected (all 121 days): picking the best live method per hour from the previous 28 days, inverse-error blend of the top 3, and the average of 8 methods (day pace 0.15/0.35/0.6/1.0, plan only, recent, block, mix) — all within ±0.3 pt of the current method at 1/3/5/7/9 pm. The methods share one history, so they miss together; the rest of the error is the day itself (weddings, matches, events) → outside signals (ChatGPT part 05).
- Sunday lunch ÷ Mon–Thu lunch: ~1.0× or below on 6, 13, 20 Sep, 4 Oct, 15 and 22 Nov (1.2–1.56× otherwise). Fits wedding Sundays (cooks); not proven.
- WhatsApp trends image: Claude outputs/hayat-trends-26nov.jpg (main checkout, git-ignored).

## v342 — update bar · "Was this hour forecast?" on bills · next customer as a range, next 3 in rush hour
- verCheck(): every 5 min + on coming back, fetch sw.js (no-store), read hayat-vNNN; newer than BOARD → #verBar "🔄 New version vNNN ready · tap to update" (verReload: SW update + reload); back after 10+ min away with a newer version → reloads by itself (not while typing). Reason: Majid's installed phone app stayed open for days on a pre-v334 copy, so the bill check never appeared.
- billHourFc(r) under ncCheck in drill(): the forecast for the hour the bill was made (locked morning m0.h when saved, else fcModel prof×f), whole shop + this bill's channel (chMix share) vs bills made in that hour, share %, and the bill's share of the hour.
- nextCust: headline "Next customer expected in a–b min" (25th–75th percentile of the wait, ncAt q25/q75); 5/10/15-min bars and "next 5 min" removed; "Next 30 min: ~N"; rush = ≥2.5 expected in 30 min → Next 3 customers shown open with a Get ready line (🍽/🛍/🛵 counts, "keep a rider free" when a delivery is in it, cook: main dishes). NC_SIDE: breads, drinks, extras left out of dish guesses.

## v343 — Alfaham chicken prep (Live)
- Majid: the kitchen half-cooks alfaham chicken and puts it back in the freezer at night — control it with the forecast.
- birdsOf(d) from dgDay ic: Full 1 / Half ½ / Qtr ¼ bird; PREP_ALF (alfaham, alfham, peri peri, honey, dynamic, afghani, kanthari, pepper; PREP_NOT beef/fish/mutton/prawn), Chicken mandi (steamed, PREP_CM) apart; lunch / evening from dgDay L/E (16:00).
- prepFor(day,q): percentile q of the last 6 same weekdays × (fcModel plan ÷ their average sales, 0.8–1.25). Card: Morning batch (lunch), Afternoon batch (evening × today's lunch pace half weight − morning batch left, once recorded), likely left at closing, tomorrow morning (take out tonight), chicken mandi line. PREPQ 0.5 / 0.7 / 0.9 (localStorage hayat-prepq).
- Kitchen record prep/{day} {am, pm, back, by, at}: cooked vs sold (bills) → should be left vs recorded back (gap > 1 bird in red).
- prepBack(q) last 28 days: test data (14 days) Lean 71% enough / 2.1 left / 1.0 short; Normal 79% / 2.8 / 0.7; Safe 86% / 4.4 / 0.3 birds a day at lunch.

## v344 — chicken prep on the kitchen screen
- owner.html prepCard → prepPublish(): prep/{day}.plan {am, pm, night, lunchDone, soldL, soldE, uL, uE, cm{L,E}, q, tmr{day,am,pm}, at, v} — only when a number changes, at most every 10 min (30 min refresh). The plan updates only while some owner app is open (no server job).
- kds.html: #pbar under the header (like the late-cleaning bar): Morning / Afternoon birds (+ "done n" when recorded), take out tonight for tomorrow, likely left; "plan is n h old" after 3 h. Tap → #pdlg: plan details + Morning half-cooked / Afternoon half-cooked / Back to the freezer tonight → setDoc prep/{bizDate} merge {am, pm, back, at, by (signed-in name)}. onSnapshot prep/{bizDate}, re-subscribes after 05:00 (subPrep every 60 s).
- Hour-by-hour method switching: tested twice — Oct 2026 (won on tuning days, lost on unseen days) and 26 Nov on all days (best-per-hour pick / top-3 blend / average of 8 methods all within ±0.3 pt). Not used; the Forecast Lab's fcPick switches only when a method beats the app's own by ≥1 pt.

## v345 — replay deep-dive: self-correction skips special days, growth at a quarter
- Replay of every day (121 of 135, 28 Jul – 25 Nov), v335 forecast vs now. Found: (1) the v336 self-correction copied Onam (+40–70%) into early September (self at the 1.25 ceiling, 1–4 Sep ~30% too high; September ±16.7 → ±19.6%); (2) growth sat at its +15% cap for 58 days (those days leaned +4.5%); (3) Saturdays worst (±22%, +9% high).
- FC_SELF.skip=1: fcSpecial(d) = holidays ±1 day, school / Ramadan breaks (−1 … +3 days) left out of the self-correction sample. FC_TREND {w:0.25, cap:0.15}: growth at a quarter (0 and 0.5 tied; self-correction now carries level changes). window.__FC.trend(o).
- All days, old (v335) → new (v345): morning ±18.3% (lean +4.8) → ±15.9% (−0.6), within 10%: 35% → 39% of days; 1 pm 14.7 → 13.8; 5 pm 12.5 → 11.5 (within 10%: 47 → 50%); 7 pm 10.8 → 10.0. October ±20.9 → ±12.8% (within 10%: 19 → 52% of days), November ±15.7 → ±12.6%. 55 days better, 54 worse, 12 same (by >1 pt) — the gains are big on the bad days (29 Oct: 34 pts).
- Still open: salary days 1st–4th lean −10% (the 4th-week lows feed the correction), Saturdays ±20.8% (+4.8%), August ±20.8% (Onam and the first weeks of data). Tested and rejected: correction from mid-month days only (FC_SELF.mid, worse: morning 17.0%, 1st–4th ±17.5%); 14/21-day windows; full-weight dip.
- Biggest misses left: 5 Sep Sat (real ₹42.4K, said ₹64.2K), 21 Nov Sat (₹47.2K vs ₹71.4K), 24 Aug Mon (₹66.5K vs ₹38.9K, Onam eve), 27–28 Aug Onam (−38%).

## v346 — part-of-month correction · tomorrow / week-ahead accuracy
- fcModel → fcModelS(fcModelC(raw)): FC_SEG {wd:0, mp:0.5, n:6}: plan × (1 + (k−1)×0.5), k = median(real ÷ self-corrected forecast) on the last 6 non-special days in the same part of the month (salary 29th–4th / 4th week 22nd–28th; mid-month untouched), total 0.85–1.2; FC_SC cache; window.__FC.seg(o). Shown in fcApplies.
- Replay all days: morning 15.93 → 15.49% (lean −0.6 → 0.0); salary days ±15.9% lean −7.2 → ±14.7% / −2.5; 4th week ±16.9 → ±16.1%; 1 pm 13.8 → 13.4, 3–5 pm +0.2 pt. Weekday correction REJECTED (wd 0.5: morning 16.8%, Saturdays 22.0%) — Saturdays have no steady bias.
- Horizon replay (hide the days not yet finished; 107 days from 11 Aug): morning of the day ±15.4% (lean 0.0, within 10% on 42% of days); evening before ±15.6%; 3 days ahead ±15.8%; 7 days ahead ±17.7% (36%). Week totals made Sunday evening: ±6.9% over 14 weeks (lean −2.6%), worst Onam week −23%.
- Holidays, evening before: Independence Day +43%, Milad-un-Nabi +36%, Onam 3rd −38% (default holiday sizes, one year of data); Gandhi Jayanti / Vijayadashami / Kerala Piravi / Deepavali within ±8%. Not in the morning number: Sabarimala, school breaks, office events (only via self-correction or manual nudges).

## v347 — ChatGPT review r1 checked · verified code fixes
- ChatGPT review hayat-review-r1 (Claude outputs/CHATGPT, git-ignored): 225 rows, check.py PASS on all 6 parts. Forecast verdict matches ours (no method blend beats the current model at every hour; keep self-correction; ranges ~79% coverage). Its baseline was v338 (it did not see v340–v346).
- Verified and fixed: fcOnce(day,fn) = runTransaction that only ADDS missing fields — m0 / p17 locks, tomorrow e0 and hourly at[h] (first phone wins; local state updated only after success; hourly retried after 2 min on failure) [P06-003..007, 019]. owner-ux.js today()/d0 used toISOString (UTC: the day flipped at 10:30 IST) → local date ymdL [P06-001]. dgLoad loads 4 days at a time (was one by one) [P06-012]. sw.js install adds files one by one (allSettled) so one missing file cannot block an update [P06-017]. Bills search caches one lowercase text per bill (WeakMap BILLTXT) [P06-010].
- Not done yet (from the review, verified as reasonable): replay work off the main thread (P06-008/009/023), IndexedDB day cache never re-checked against later VMENU corrections (P06-024), dgDay cache invalidation (P06-022).

## v348 — holidays by shape · miss attribution
- Miss attribution (all 121 replay days, morning): Onam school break ±24.7% (15% low), eve of a holiday ±21.7%, weekday holiday ±21.5% (9% low), day after ±18.8% (12% low), holiday on a weekend ±18.2% (7.5% HIGH — Independence Day on a Saturday +39%), plain days ±14.1%. 38 of 121 days missed by ≥20%; 10 of them plain days (no known cause).
- Calendar: + Mahanavami 2026-10-19 (Dasara long weekend Sat–Tue; 19 Oct was −25%), + Sree Narayana Guru Jayanti 2026-08-28.
- fcHolKind(day) / FC_HOL {on:1, wSingle:.3, wBridge:.6, wSeason:.9, wkend:1, school:.2, after:.15, eve:0, clean:0}: block = consecutive days that are a holiday, Sat/Sun or school break and contain a holiday/break. Weekday holiday → level AND hour shape mixed with the last Sundays (non-special) at w: alone mid-week .3, touching a weekend .6, holiday season (block ≥4 days or school break) .9. Holiday on a weekend → no extra. School-break weekdays: ×1.2 and w .45. Day after a 3+ day block ×1.15. Only when the holiday has no past of its own (ownPast → its measured size, as before). M.hol shown in fcApplies ("counted n% like a Sunday"). window.__FC.hol(o).
- Replay: days near holidays/breaks (24) ±19.3 → ±16.5%; plain days ±14.5 → ±14.7%; all days morning ±15.5 → ±15.1%; 1/3/5/7 pm 13.4/12.3/11.7/10.1 → 12.9/11.9/11.4/9.9%. Rejected: eve lift (+0.1 worse), holidays taken out of the weekday level (clean: all 16.6%), higher / lower Sunday weights (similar, kept the middle).
- Same idea as Prophet's holiday windows (lower/upper window), plus weekend-touch and Sunday-likeness. One year of data: every weight is a judgement checked on ~24 holiday-ish days, so re-check after Christmas / New Year.

## v349 — UI fixes from the ChatGPT review (P01)
- Top box: "FORECAST · not sales yet" label over the forecast row; forecast boxes transparent with a blue dashed border and blue numbers (--fcink / --fcline, dark-mode values for data-theme dark / prefers dark) so real sales and forecast never look alike [P01-001].
- Cash & bank: tiles in a 2-column grid (.kpis.cashk, no sideways scroll; were cut off at 390 px), title on its own line, the anchor note under it, full-width "🧮 Count the drawer and bank now" / "✎ Edit the count" button (.cashbtn) [P01-004, P01-025].
- Spends check: "To do · n days" table first (no spends / very low / 2 days in one / in the app not in VMENU), the rest ("now in VMENU", "no sales") folded under "Other days to know about" [P01-003].
- staleBar(): orange bar above the top box (Live, Sales, simple Today) when today's day log is 15+ min old during open hours (after 11:00 business time, before closing) [P01-066].
- .chip / .tab min-height 36 px [P01-065].

## v350 — News & alerts (worker + Live card) · bill sheet opens at once
- cloudflare/traffic/worker.js (hayat-traffic, deployed 26 Nov with wrangler, same */15 cron): news(fs, now) at most once an hour (settings/news_health.at > 55 min). NEWS_Q = 13 free Google News RSS searches (en-IN + 2 Malayalam: Malappuram, Perinthalmanna/Makkaraparamba/Mankada/Kottakkal, hartal/bandh, collector school holiday, rain alert, NH 966 road, Kerala Blasters, sevens football, India cricket, Gulf jobs, Kerala chicken price, ഹർത്താൽ, മലപ്പുറം അവധി), "when:2d", 12 items each, last 72 h. CAT_RULES: a headline must name what matters for its kind or it is DROPPED (first dry run put "Eagle Thane Strikers" under hartal and car ads under local). news/{business day} {items:{id (FNV hash of the title):{t,l,s,p,c,q,seen}}, day} — only new ids written (1 read + 1 write). Dry run 26 Nov: 20 kept (rain alerts, Kerala Blasters vs FC Goa 29 Nov, chicken price +₹40–50/kg, school-holiday question, local).
- owner newsCard() (Live, after Coming up): news/{today, yesterday} (getDoc, 10 min), sorted 📌-first then by kind (hartal, school, rain, roads, football, cricket, Gulf, prices, local), 8 shown + "All n"; 📌 = items.id.ok (owner confirms it touches Hayat, for measuring later). Never changes the forecast by itself (ChatGPT P05 plan).
- drill(): the bill opens at once (3 ms) with "⏳ Checking the forecast…"; ncCheck + billHourFc fill in 30 ms later (they may need the replay / past days — Majid: "it did open but was very slow").

## v351 — hour shape · tables & counter view
- FC_SHP {n:6, mix:0.6, k:0.1}: hour shape = 40% last 6 same weekdays + 60% last 14 non-special days. Replay all days: hourly WAPE of the morning forecast ±40.4 → ±38.9%, next 2 h at 1/3/5/7 pm ±28.3 → ±26.5%, live 1/3/5/7 pm 12.9/11.9/11.4/9.9 → 12.8/11.4/10.8/9.4%; day total unchanged. More weeks (8/10) or more smoothing (k .2/.3) worse.
- FC_MOM (last 1–3 days' real ÷ forecast) TESTED: normal days ±14.75 → ±15.2–16.9% (worse), week totals ±6.0 → ±4.9–5.2% (better) → off for days; candidate for a week view only. window.__FC.mom / .shp.
- 🍽 in the top bar (#tblBtn) → tblView(): full-screen live tables (every hall) + counter & delivery tokens = floor(), refreshed after every render while open; tap = bill / table sheet; ✕ or Esc closes. Live order: Needs you → Tables → New orders → …

## ChatGPT research round 2 (26 Nov) — hayat-research-r2.zip
- Claude outputs/CHATGPT/1-UPLOAD/hayat-research-r2.zip (r1 moved to CHATGPT/done). Parts: 01 forecast deep-dive (normal days first, lunch vs evening, runs / holiday series, hourly + weekly closeness, situation-weights table, 27 Nov – 6 Dec lunch/evening forecast), 02 economy & behaviour (Gulf, inflation, trading down, weddings, Sabarimala, Ramadan, evening flattening), 03 every dated event 27 Nov – 31 Jan with sources + better news queries, 04 GitHub / literature algorithms + one architecture, 05 simpler menu from owner_ux usage (55 docs), 06 review of v347–v351. Inputs: context/FORECAST-v351.md, data/replay_v351.csv (every day, every layer), the export CSVs, news sample, src.
- Lunch vs evening (daily.csv, per day): lunch ₹27–32K every week; evening ₹46.9K (week of 28 Sep) → ₹40.2K (12 Oct) → ₹34.5K (26 Oct) → ₹26.8K (16 Nov): evening dine 30.3K → 16.4K, evening CO 11.3K → 4.9K. Causes overlap (price rise 25 Oct, Sabarimala 17 Nov, offers ~20 Nov, Gulf families leaving after Sep, wedding Sundays) — not separated yet (r2 part 01-B / 02-E).
- On "check": run check.py per part, verify numbers by re-running the replay with window.__FC, check every library / link, then build only what beats the current engine on all days.

## v352 — ⭐ Matters for Hayat · more district news · factors image
- Worker NEWS_Q + 9 queries: Manjeri / Tirur / Nilambur / Ponnani / Kondotty / Valanchery / Areekode, local festivals (nercha, uroos, pooram), Malappuram / Perinthalmanna traffic, LPG, fish, vegetables, rice, മലപ്പുറം, കോഴി വില. why(c,t) adds imp + a one-line why ("Chicken is our biggest cost…", hartal, school holiday, heavy-rain alert in our districts, Kerala Blasters MATCH, road trouble on our route, local event); price rows must name a real ingredient AND Kerala / India and not other cities (first run tagged "TVS bike price" as rice — \brice\b now). Deployed 26 Nov. owner newsWhy() = same rules for items saved before v352.
- newsTop() on Live right after Needs you: up to 4 important items, hartal → prices → school → road → rain → football first, each with its why; news card marks ⭐ and shows the why line.
- Factors image (no forecast): Claude outputs/hayat-factors-26nov.jpg — weekday (Sun +16, Sat +10, Thu 0, Fri −4 (lunch +6, evening −10), Tue −5, Wed −8, Mon −16; vs the week's average, holidays out), month part, holidays by shape, seasons / changes, lunch vs evening, no-effect list, not-measured list.

## v353 — school exams in the forecast · calendar dates · More numbers
- Onam term exams 13–20 Aug 2026 (SSLC 13–20, Plus One/Two 14–20; Careers360) measured on daily.csv vs the same weekdays 1–3 weeks around (break days out): −14.1% (lunch −5%, evening −15%), n 8 — explains 13 Aug (−32%) and 19 Aug (−29%) "plain-day" misses.
- LAB_SPANS.exams += 2026-08-13..20; Christmas exams 2026-12-08..17 (was ..18); school (Christmas) break 2026-12-18..27, reopen 28 Dec (Xylem; was 19 Dec – 3 Jan). FC_HOL.exam −0.1 (one season, shrunk from −14%) in fcHolKind ("School exams"); exam days are fcSpecial (out of the self-correction); fcApplies chip "School exam days −10%".
- BUG FIXED in fcModel0: f = trend × pos × (pay ≥ 1 ? max(cal, pay) : cal × pay) threw away any holiday-side DIP when pay ≥ 1 → now dips multiply (cal < 1 or pay < 1 → cal × pay), only two boosts take the bigger. Replay all days: ±15.10 → ±14.88%, exam week ±21.3 → ±18.1% (in-sample), 1–9 pm same or better.
- More numbers: Seats showed 0% because the shop PC floor plan has no chair counts → "Tables busy n%" + "chair counts not set" (seats when chairs exist); Paid out ₹0 during the day → "—, nothing entered yet today (spends usually go in at night) · yesterday ₹X".

## v354 — ChatGPT r2 checked · news collector repaired · dated fixtures
- r2 (hayat-research-ALL-RESULTS): check.py PASS on all 6 parts. Forecast verdict: keep the v351 day engine (no lunch/evening split, no method blend); keep holiday priors. Verified code findings fixed below; events re-checked on the official pages before adding.
- BUG: 10 backspace bytes (\x08) sat where `\b` was meant in cloudflare/traffic/worker.js (road / price / football rules) and 8 in owner.html (NC_SIDE \bTEA\b \bML\b, newsWhy \brice\b \bvs\b) — written through a Python heredoc. Fixed. NEVER write `\b` through a bash heredoc into Python; use a script file and chr(92)+'b'.
- News collector: Google News answers HTTP 503 to Cloudflare's servers (22 of 22 at 15:45 on 26 Nov; 13 at 14:45). After two Google refusals in a run, each search goes to Bing News RSS (bing.com/news/search?format=rss; links unwrapped from apiclick, source from News:Source). news_health now has bing (searches answered by Bing) and why (first 3 errors). Bing's RSS terms = personal, non-commercial use in an aggregator — fine for the owner's own app; do not republish.
- FIXTURES (owner.html, Coming up only, NOT in the forecast): Kerala Blasters 29 Nov – 16 Jan (keralablastersfc.in), India v Sri Lanka ODIs/T20s 13–27 Dec and v Zimbabwe 3–9 Jan (bcci.tv; 1st ODI venue may have moved to Visakhapatnam), UAE Eid Al Etihad 2–4 Dec (fahr.gov.ae), Mandala Pooja 27 Dec, Makaravilakku 14 Jan. HOLI + Mannam Jayanti 2027-01-02.
- prepPublish remembers a publish only after it saved; prepLoad retries a failed read after 2 min; kds prep dialog escapes the name; KDS undo puts the ticket back if the delete fails; verCheck never self-reloads while a dialog / sheet is open.
- tools/export_data.py: prebooking column = the app's rule (over ₹5,000 AND a main dish ×8+, or an LG_SEED bill); column renamed prebooking (was prebooking_over_4000).

## v355 — Live: last delivery · last counter
- lastGap(): after "Last order received" two more tiles — 🛵 Last delivery (kind delivery) and 🎟 Last counter (CO) (any non-dine, non-delivery customer bill), by createdAt, minutes ago ticking, time · where · ₹, tap = the bill; "—, no … order yet today" when none. Left border in the channel colour (.chd / .chc). Grid 2 × 2.

## v356 — top bar slides away on scroll
- Majid: "the top header is not fully collapsing on scroll down, I need a bigger viewport". The window scroll handler (next to #dock.hid) sets body.tophid on scroll down past 80 px, removes it on scroll up / near the top / while Find or the calendar is open. body.tophid: .top translateY(-105%), the main tab row stops being sticky (scrolls away), #fbar top 0. Bottom dock already hid. Phone 375 px: nothing fixed on screen while reading.

## v357 — wedding Sundays tested · evening drop vs price change
- FC_WED {on:0, w, mode shift|flat, seasons} + inWed(d) (Malabar wedding season 17 Aug – 8 Feb, 12 Mar – 16 Jul; off = Karkidakam + Ramadan); window.__FC.wed(o). Replay (17 Sundays Aug–Nov): off 13.8% (lean −1.2%); flat −4/−6/−10% 13.8/14.0/14.6% (lean −4/−6/−9%); shift −6% 14.5%. The 4-Sunday level already holds wedding Sundays → a weight double-counts, so OFF. Re-test at the next season start (17 Aug 2027: shift mode is made for the edge). Coming up shows "💍 Wedding season Sundays".
- Evening vs price change (daily.csv, per day, 11–24 Oct vs 25 Oct – 14 Nov): dine evening bills 35.2 → 29.3 (−17%), dine lunch 33.9 → 34.0 (0%), CO evening 26.4 → 23.2, evening avg bill ₹566 → ₹561 despite ~12% higher prices (people buy less). Supports Majid's view that the price rise hit evenings. Late Sep – mid Oct evening (₹42–47K a week) was a peak above Jul–Sep normal (₹29–34K); 15–25 Nov fell further (Sabarimala + offers).
- Cloudflare: hayat-traffic lives on the same Cloudflare account as BoardReady's board-ready (majidkhn.workers.dev) — the Google login Cloudflare marks "Last used". PowerShell blocks npx.ps1 → use cmd or `npx.cmd`.

## v358 — table card shows when the bill was printed
- floor(): a 'due' table card says "Bill printed hh:mm · n m waiting to pay" (r.dueAt) instead of a bare BILL PRINTED. VMENU's record has billPrinted / dueCount / dueAt; status 'due' = printed. Checked 26 Nov 21:53: S 3 / S 4 were open with billPrinted false in VMENU, so the card was right not to call them printed.

## v359 — Offer check (Dish analysis): pick dishes, mark offer dates, see the lines
- Majid, 26 Nov: "line diagram… give offer on chicken mandi and alfaham mandi then select a dish or dish category and see how it went through different days".
- ofCard() at the top of Insights → Dish analysis (state OF in localStorage hayat-of): up to 6 lines — dish groups (g:Name), dishes (d:NAME, search box with every dish sold), Customer bills (x:bills), Discounts given ₹ (x:disc, bill total < item sum). Plates / ₹ / Per 100 bills; All day / Lunch / Evening; All / Dine / CO / Delivery; 1 / 2 / 4 weeks around the offer; 7-day average. Offer from–to (to empty = still running), saved Offer events (settings/events kind offer) as one-tap chips. Offer days shaded, every event marked. ₹ lines get their own right scale (dashed) when mixed with plates. Tap / hover a day = its numbers + "open the day".
- Before / During / After table: Before = for each offer day the same weekday 1 and 2 weeks earlier (not inside the offer), After = up to 14 finished days after; whole-shop bills row for scale. Dish detail row has "📈 Follow this dish over dates" (ofTrack). Customer bills only, pre-bookings out (dgDay).
- Test hook window.__OWN.tab(t) / .of(). Test: scratchpad oh/t-of.mjs (17 × laptop + phone) with a fake Firebase (oh/fake.mjs: 60 generated days, planted mandi offer +80%).

## v360 — Sales trend card (Sales tab + period Overview): one series, day by day, month projected
- Majid, 27 Nov: the hand-made charts (day by day, smooth trend, weekends, large orders) should be in the app, with a choice of counter / delivery / dine / dine lunch / dine dinner / all, month view by default, and the whole month projected on the Sales view.
- stCard() / stWire() / stRange() / stShare() / stLarge(); state ST in localStorage hayat-st {s, r, from, to}. Series ST_S: all (Tall), dine (Tdine), dineL (Ldine), dineE (Edine), counter (Tcounter), delivery (Tdelivery), L (Lall), E (Eall) — dgDay b keys, customer bills, pre-bookings out. Range: this month (default; the viewed day's month, or the period's end month) / last month / 3 months / since the start / this period (period view only) / from–to.
- Drawing: a light bar per day (tap = open that day, data-day), smooth trend (Gaussian, 3 days) over finished days, Sat + Sun shaded, large orders (isLarge, same series) as dots on the trend coloured by size (₹5–8K / 8–15K / 15–30K / 30K+), HOLI holidays 🎉 and office EVENTS (icon by kind) marked, each month's average as a dashed line when more than one month shows, "today" line. Font sizes fixed (.stsvg .gt) so laptop text does not scale up.
- Projection: days from today to the range end = fcModel(d).plan × the series' share of all sales on the same weekday over the last 6 weeks (stShare); today = max(so far, that). Dashed green bars; box per month: so far, ₹ a day, "→ month ₹X (forecast)"; vs last whole month.
- Placement: first card on the day Sales tab; first card on period Overview. The old pdCard "Sales by day" moved into the period "More analysis" fold (not deleted).
- Test: scratchpad oh/t-st.mjs (19 × laptop + phone = 38; fake data now has today's log + INDEX hours so fcModel works); oh/t-of.mjs 34 still green.

## v411 — Yesterday and So far during open hours
- Majid, 5 Dec: the morning screen's Yesterday / So far cards were only seen before the first bill. v412: kept SMALL on purpose (Majid: not prominent) - dsOpen() = one slim line strip (.dsopen: yesterday ₹ · bills · ▲▼, week, month; each ₹ is a link), was one wide card on Live (both layouts, after the outlook / Coming up): yesterday (or last open day) ₹, bills, avg, ▲▼ vs the last 4 same weekdays; this week and this month before today; buttons Whole day / Items / Spends / This week / This month / Last 30 days. wireDayStart() is now ONE delegated document click listener for every [data-ds] (morning screen + Live card).
- Google Cloud for the Places key: zamanyemenmandhi@gmail.com is blocked from Cloud until 2-step verification is on; hayatfishandmandi@gmail.com opens Cloud but has never accepted the Cloud terms and has no billing account. Both steps are Majid's. 5 Dec: Cloud terms accepted on hayatfishandmandi, project "My First Project" (alpine-freedom-516802-b7), Places API (New) enabled, key "Hayat rank check (Places only)" created and restricted to Places API (New). STILL TO DO: Majid links billing (phone + card) -> then set the Places daily quota to 100, put the key in the worker (wrangler secret put PLACES_KEY) and deploy.

## v413 — where Hayat ranks, checked from the phone (free, no Places key)
- Majid, 5 Dec: only free; Places needs a card. rkCard() on Insights → Google & Insta (before the Places card, which now shows only once worker data exists): "▶ Check all 10" opens ONE Google tab (search?udm=local); the userscript collector/hayat-busy.user.js 1.2 (rankRun in GM storage, set by a capture click on [data-rank-run]) reads the place names ([role=heading][aria-level=3], fallback .dbg0pd), Hayat's place, saves rank_phone/{YYYY-MM} d.{day}.{search-key} {q,r (0 not shown, -1 unreadable),n,top[8],at} via Firestore REST, then replaces q in the same URL for the next search; last one closes the tab. Table: search · Hayat #n of N · ▲▼ vs the previous checked day · top 3; owner reloads rank_phone when the tab becomes visible again. Single row link = check just that search.
- 📍 "As if at the shop" (default on, localStorage hayat-rkpin): adds Google's unofficial uule location parameter (text-proto base64 of the shop's lat/lng, radius 3 km). NOT verified that Google honours it.
- Stops on Google's robot check (/sorry page or "unusual traffic"), never tries to get past it. My test browser hit that page on 5 Dec after a few quick searches, so the robot was NOT run end to end; a background fetch of the results page returns no names (Google draws them with its scripts), hence the visible tab chain.
- RK_Q: mandi / kuzhimandi Perinthalmanna + Malappuram, broast, alfaham mandi, fish fry Perinthalmanna, restaurant Makkaraparamba / Perinthalmanna, mandi near me.

## v414 — card / sheet pictures never cut through a component
- Majid, 5 Dec: "the image is breaking irrespective of the graph… nothing should cut in between the components even if it's long".
- Two bugs in v402: (1) cut points were measured on the live page while the picture leaves out chips / buttons / selects (picKeep), so every cut landed ~130 px off — through charts; (2) with no gap in reach it cut at a fixed height.
- cardPic0 now hides the left-out pieces while measuring (and uses that height for sheets). picBlocks(): a COMPONENT is kept whole = anything drawn as a box (background, border, background image), svg / canvas / img / table / list / details / button, a flex row; only a plain wrapper is opened to find gaps. A short heading line sticks to what follows it.
- picSplit: splits only when the picture is taller than 2.2 × its width (about a phone screen); pages aim for 2 × width, a page with no gap in reach GROWS to the next gap (a long component makes a long page, never a cut); a short tail stays on the last page. "2 / 3 · continues" sits in its own strip under the page, not on the content.
- Checked on the harness: Why sheet 3 pages, both step charts and every box whole; dish sheet one picture. Not checked on a real phone / WhatsApp.

## WISHLIST (Majid, 27 Nov) — parked; when he asks, remind him in short words
- WhatsApp (iPhone only — WhatsApp Web is NOT possible on his phone): "Send to Hayat" iOS Shortcut in the share sheet → app Inbox; nightly Shortcut uploads the accounts group's photos (Save to Photos: Always for that group only) → read spends / sales / cash amounts, compare with VMENU + cash tab; kitchen group = "Export chat without media" → Send to Hayat → list unanswered updates; app → WhatsApp fast send (card image + text, wa.me for people, share sheet for groups, contacts stored in the app). Staff statuses cannot be read on iPhone.
- "What to notice" as the brain: situation → what is happening → what to do → did it help (track record per action). Customer-flow alert (no new table for N min vs usual), roads busier / quieter than usual alert (traffic IS saved: route trip times every 15 min since 25 Nov, road speed since 25 Nov).
- Pushes log: ＋ Add a push (WhatsApp status / Insta reel / flex-board / offer / influencer / other) · dish or group · channel · from–to; offers: suggest exact dishes + ₹ off from the bills' discounts; push results (dish 3 days after).
- Sales trend card: prominent; average line continues over forecast days; month end → show an extra week with a "month closes" marker; month start → at least 15 days before.
- Share / save any card as an image (long-press or a small ⤴ in the card corner, no floating icon) + whole-screen share.
- Sales by hour: thin cut line between bills inside each bar (must not clash with yesterday / 4-weekday / forecast lines); open hours only; channel colours; compare chips.
- Running total: All / Dine / Counter / Delivery switch; 🔥 markers on hours a dish pushed (tap = its bills).
- Bills per hour: compare chips (yesterday, last same weekday, 4 same weekdays, similar days) + channel switch.
- Trending: vs usual AND the last 30 min; low-volume dishes trending today included (tap = what is happening); dishes that trend on a weekday / time get a highlight.
- Spends: "15 Nov missing, probably entered on 16 Nov" pairing; same amount twice on one day.
- End-of-day summary card to share; alert when a channel slows for an hour.
- Pop-ups: big ✕ that stays on screen, double-tap closes, phone Back closes the pop-up (not the page).

## v361 — Today box step 1: open vs late payments · speeding up / slowing · bills done/open · 🧾 new orders · table times · top bar
- Majid, 27 Nov feedback (conservative: change in place, remove only what he called redundant).
- todayBox: the three "by now" boxes (last same weekday / avg of last 4 / yesterday) are gone — Why covers them; the ▼% · Why › pill stays.
- Late payments: counter / delivery bills open more than LATE = 20 min (staff food, late delivery cash) are not "open now": row Unpaid shows only recent ones; Total row "+ late ₹X · n"; hero "paid ₹… · open ₹… · late payments ₹… · n" (paid = total − open − late).
- tbMomentum(R): per channel, last 60 min and today by now vs the same business minutes on the last 4 same weekdays (tmDow + dgDay bs, bills made, pre-bookings out). Row under each channel: "last 60 min ₹X vs usual ₹Y" + ▲ speeding up (≥1.25×) / ▼ slowing (≤0.75×) / ● steady / ● quiet hour (usual < ₹300) + "±n% vs usual by now". Loads past days once (dgLoad).
- Bills forecast box: "Dine 19 (2 open) → ~30".
- Top bar: 🧾 #ordBtn (badge = customer bills made in the last 15 min, ordBadge() after each render) opens newOrders() full screen (TBLV='ord'); 🍽 tables view gets "⏱ Table time ~n min · counter ~n min" (median order→paid of today's paid bills; counter under ₹100 left out = staff). Phone top bar: every button 36 px high, centred.
- Tests: oh/t-st 38, oh/t-of 34 green; oh/top.mjs screenshots phone / laptop.
- NEXT (step 1 rest): Trending card (vs usual + last 30 min, low-volume dishes, tap = detail), large bill notices up top. Then busyness collector (crowd_hist still empty).

## v362 — Live no longer creeps down (Firefox / Safari)
- Majid, 27 Nov (Firefox, laptop): "when I go to Live the app is scrolling down down down". Cause: every render rebuilt the Live grid with "Last order" (lgcard) at the end, then OwnerUX.after() moved it to the top (CSS order) — ~400 px shift per redraw, ~48 redraws while today's data loads. Chrome's scroll anchoring hid it; Firefox gives up anchoring after ~10 adjustments in a row, Safari has none.
- Fix: browser anchoring off (html,body{overflow-anchor:none}) and the app keeps the reader's place itself: anchorGet() = the first card (data-ck) whose top is inside the window, else the card partly visible at the top; render() restores it AFTER OwnerUX.after(); a ResizeObserver on #main re-pins it when a card fills in later (async loads); the scroll listener retakes the place when the reader scrolls (ignored while the app itself scrolls, ANC_SET). At the top (<40 px) nothing is pinned.
- Test scratchpad oh/t-anchor.mjs (14: block above appears / disappears, card fills in after the redraw, 5 redraws no drift, reader scrolls then redraw, top stays top; laptop + phone, real day logs).

## v363 — owner app fast again: grouped redraws, forecast kept until history changes
- Measured on real day logs (scratchpad oh/t-perf.mjs, window.__PERF = {n, ms, list, c:{card:[count, ms]}, bt}): opening Live = 197 redraws, 18 s drawing, the forecast backtest run 8 times (0.9–2.3 s spikes); settled ~85 ms a redraw. Now: 7 redraws, ~1.4 s, 1 backtest; settled 50–80 ms (Live and Sales).
- render() groups non-user calls (snapshots, loads): drawn at most every 0.4 s (1.2 s until ESS and 15 s after open). A trusted click / input / key / popstate redraws at once (window.event). renderNow() = draw now (used by __OWNUX.render and the trailing timer). Code that reads the DOM right after render() must be inside a user handler or call renderNow().
- fcSig() = fingerprint of what the forecast learns from (finished days' hours / rev / big, shop hours, holidays, spans, bizToday). fcBacktest() keeps FC_KEEP and every saved plan (FC_MC, FC_RC, FC_HC, FC_SC) while the fingerprint is the same; FC_BT=null now only asks "check again" (applyLarge, ohours, large_orders, calendar, shop hours). FC_GEN counts real rebuilds. fcModel caches EVERY day (a plan uses finished days only — checked: no DOC / live reads in fcModel0/C/S, fcHolKind).
- Chicken prep: birdsOf (finished days, WeakMap on the dgDay object), prepFor / prepBack memo by FC_GEN + days (PREPM). Next customer: ncBack (14-day replay, ~2 s) runs once in idle time after the page draws (ncBackLater), the card shows without "How right is this?" until then.
- ckHold(): a card whose text says Loading / ⏳ / Checking keeps the height it had last time on that page (localStorage hayat-ckh, per page × phone/laptop), so cards filling in do not push the page.

## v364 — Trending · big bills · pop-ups · Sales trend ahead · bill cuts in Sales by hour
- Majid, 27 Nov: "I asked you so many things, why didn't you implement any of those?" — first batch of the 27 Nov feedback.
- trendNow() (Live, after New orders) / trendData(): plates per dish family (sizeOf fam, every size = 1) by ORDER minute, customer bills, pre-bookings out (dgDay bs) vs the last 4 same weekdays at the same business minute, and the last 30 min vs the same 30 min. 🔥 hot = last 30 min ≥ 2× usual (z ≥ 1); ▲ today = ≥ 1.4× usual by now (z ≥ 1.2, ≥ 3 plates); 🆕 rare = ≥ 2 plates when usual < 0.75; ▼ slow = usual ≥ 4 and today ≤ 0.6×. Only dishes on ≥ 2 bills (one table of 8 teas is not a trend). 5 + 3 on phones / 8 + 4 on laptops, "Show all" (TRN.all). Tap = trendSheet(fam): today vs usual by hour + today's bills with it (tap = the bill). TR_SKIP packaging. billWhere(r) = section · T<table> / Counter / Delivery (secOf lives inside bills()).
- bigBills() under the top box (Live, Sales, simple Today): today's customer bills ≥ BIGB ₹2,000, newest first, ₹ · time · minutes ago · where · open · top items; pre-bookings (isLarge) marked; total and share of sales. Tap = bill.
- Pop-ups (one module for every body>.sheetwrap and #tblv): history.pushState per open pop-up, so phone / browser Back closes the top pop-up and not the page; closing with ✕ / backdrop goes back the extra step (ignore flag). Double tap (touch, 320 ms, 30 px, not on buttons / links / inputs / charts / data-* targets) closes; mouse double-click on the title or backdrop closes. .sheet>h2 is sticky with a 44×40 ✕.
- Sales trend (stCard / stRange): "This month" = from min(1st, today − 15 days); in the last 7 days of the month the range runs 7 days into the next month; a dashed "Nov closes · ~₹6.7L" line at each month boundary; the Gaussian trend continues DASHED over the forecast days (real + forecast smoothed together); partial months in the boxes say "last n days" / "first n days" and "→ these days ₹X".
- Sales by hour: HCUT (set by hourly() right before hbars, consumed once) = each hour's paid bills [₹, channel] from rparts (add-ons in the hour they were ordered); hbars draws them as .bseg segments inside the paid bar (thin white cut line between bills; hidden when < 3 px a bill). "🎨 by channel" (OV.ch, hayat-ov) colours each segment Dine / CO / Delivery. Compare chips (data-cmpchip: 4 same days · last same day · last 2 weeks · same week of month · 2 similar days) replace the select; tapping the lit chip hides the usual line (OV.avg).
- Tests (scratchpad oh/, real day logs realdb.json): t-v364 (26: trending, sheet, Back / double tap / ✕, tables view Back, big bills), t-v364b (20: segments add up to each bar, channel colours, chips), t-anchor 14, t-st 38, t-of 34.
- Still to do from 27 Nov: Running total channel switch + 🔥 push markers (chRun already splits by channel), Bills per hour chips + channel, card image share (addShare 📤 exists — check what it shares), What to notice → actions + flow / roads alerts, Spends missing-vs-next-day pairing + same amount twice, pushes log, end-of-day card.

## v365 — cards you use most move up (once a day) · clean-up ideas
- Majid, 27 Nov: "add stats on which items I look at often… or automatic, the items I often visit should move to the top".
- owner-ux.js AUTO (localStorage hayat-autoord {on}, default on) + AGG (hayat-uxagg {day, sc:{page|card:score}, n, wide}): aggLoad() reads owner_ux of the last 14 days once a business day (re-sort: force); score = Σ (seconds on screen + 20 × taps) × 0.8^days ago; records from the same kind of screen (laptop wide / phone) when ≥ 3 days exist, else all. autoOrder(): inside each .grid only cards with score ≥ THR 120 swap places among themselves (most used first); unmeasured / new cards keep their slots; PIN (alerts, needsYou, staleBar, todayBox) never move; a page with a hand order (LAY[page].order) keeps it. Frozen for the day (a layout that moves while you read loses your place — same reason the counter grid is frozen). .uxmoved = moved by use (gold ring in Arrange). Arrange top bar: "⇅ Auto order: on/off".
- "📊 What I look at" now starts with Auto order (on/off, Re-sort now, "most used first" on the current page) and Clean-up ideas: OVERLAP pairs checked against the code (Trending ↔ Dishes so far vs usual, Demand ahead ↔ Rest of today by channel, Forecast check ↔ Outlook, Unpaid now ↔ Tables, Days like today ↔ Outlook, Running total ↔ by channel, More numbers ↔ top box, Average a day ↔ Sales trend, Pace ↔ Running total, By section ↔ Lunch and evening) with each one's use and "Hide <the less used>" (per device, LAY hide, comes back from "Hidden here"); a pair is skipped while either card has no use yet (new). "Not looked at in 14 days" for the current page. NAMES / PAGES cover the newer cards and Insights pages.
- Real use (owner_ux, 16 Oct – 27 Nov, 42 days, 11 devices, all Admin): Sales 7.7 h, Live 5.1 h, Dish groups 2.0 h, Period Sales 57 min, Dishes 55 min, Bills 31 min; most tapped: Sales by hour 533, Dishes by group 330, Tables 123, top box 122; seen but hardly tapped: Average a day (190 min, 1 tap in the last 4 days), More numbers (112 min, 8 taps), Unpaid now (23 min, 2 taps). Seconds favour cards near the top, so taps count 20×.
- Test scratchpad oh/t-v365.mjs (16: the real owner_ux records shifted to today — loads 14 days, Sales by hour first, cards moved, frozen on redraw, report shows auto order + clean-up, Hide works, off = app order).

## v366 — Dish groups shortcut on Sales
- dgMini() "🍽 Dish groups today" on Sales after Running total (auto order moves it by use): each dish group (dgFam of the bs family) so far vs the last 4 same weekdays by the same business minute (past day: whole day), bar = today, dashed line = usual, ₹ + plates, ±% (shown when usual ≥ ₹200, coloured at ±15%); 6 rows on phone / 9 on laptop, "Other" left out. Any row or "all dish groups ›" (data-dgopen) opens Insights → Dish groups at the top. Reason: Majid spent ~2 h on that page (owner_ux), deep in Insights.
- Test scratchpad oh/t-v366.mjs (12).

## v367 — Live and Sales shorter: each number once (Majid OK'd the plan, 28 Nov)
- Plan page (before / after map): https://claude.ai/artifact/6FKUs6UEhJhHNMwV7u68oj. Phone height with every fold open: Live 12,000 → 8,000 px (above "More live details" 5,600), Sales 11,800 → 10,300 px (above "More breakdowns" 6,300).
- Top box: the per-channel "speeding up / slowing" rows fold shut (TBMO, localStorage hayat-tbmo; "▾ speeding up or slowing? (last 60 min)" row in the table, capture click handler).
- kpis(part): top = staleBar + todayBox + (Live) Needs you (alerts) + bigBills + forecast settings line; kpis('more') = Average a day + More numbers, now only inside Sales → More breakdowns. Live has no More numbers / Average a day.
- Live: Needs you → Big bills → Tables → New orders (lastGap tiles inside it, .lgin) → Trending → Next customer → Demand ahead → Chicken prep → Riders → Coming up → News; More live details = Forecast check + Outlook (today / tomorrow, how it will end) + Tomorrow's dishes + Kitchens + Road traffic. Off Live (shown elsewhere): Ordered · not paid yet (top box + Tables + 🍽), Days like today (Sales), Rest of today by channel (Demand ahead), Dishes so far vs usual (Trending).
- Sales: Sales by hour → Sales trend → Running total (rtSwitch: chips All / Dine · CO · Delivery — the second shows chRun in the same slot; RTV, hayat-rtv) → Dish groups today → What to notice → Lunch and evening → Bills per hour → Top dishes (TOPN default 10) → Forecast check → Days like today; More breakdowns = Average a day, More numbers, By section, By payment, By waiter, bill times, waiters, upselling, tables, voids, discounts. Removed: Pace (= running total in words), By type (= top box rows). pace() still exists, unused.
- owner-ux OVERLAP now only fcCheck ↔ outlook and breakdown ↔ dayMatrix (the rest were merged here). Auto order (v365) still re-ranks used cards inside each grid once a day.
- Pop-ups: double tap window 320 → 450 ms (a relaxed double tap was missed; test saw 417 ms between taps).
- Tests scratchpad oh/: t-v367 (50: Live / Sales order, gone cards, folds, speed rows toggle, running-total switch), t-v366 12, t-v365 16, t-v364 26, t-v364b 20, t-anchor 14, t-st 38, t-of 34.

## v368 — lighter Sales-by-hour in channel tints · trending by hour · card pictures · classic layout · safer swipes
- Majid, 28 Nov: "sales hours lighter so the markers are visible", "slightly different colours for dine, delivery and co", horizontal scrollers turned the page when swiped, "many things I am missing — give a link to the classic screen", trending showed only the last hour, "no share / copy / save image of graphs".
- Sales by hour: today's paid bars = --s1 mixed 42% with the card colour (current hour 62%); channel tints ON by default (OV.ch default true; .bseg opacity .42); "usual" marker 2.5px dashed ink, yesterday marker darker, both z-index 4 above the bars. takeHour drops the empty "()" when the % is unknown.
- swipeTab: a swipe never turns the page when it starts inside anything that scrolls sideways (hscroll walk) or chip rows / big bills / trending / dish groups / tables / charts / inputs; it must be ≥ 120 px, < 600 ms, sideways ≥ 2.5 × up/down.
- CLASSIC (localStorage hayat-classic): the pre-v367 Live / Sales layout, every card where it was (fcCheck + Average a day + More numbers in the top part, Unpaid / Days like today / Rest by channel / Dishes vs usual on Live, Pace + By type + by-channel chart on Sales). Switch: More → "◧ Classic layout" / "✦ New layout" and layoutFoot() at the bottom of Live and Sales (data-classic).
- Trending: TRN.sel 'now' (today: so far + last 30 min) / 'day' (today so far, or the whole day on a past day) / business hour number → that hour vs the same hour on the last 4 same weekdays; chip row .trsel (Now · Today so far · each hour with bills); 🔥 only in 'now'. Works on past days too (default 'day').
- Card pictures: 🖼 (.cardpic, inside every card's h2 before 📤) → assets/html-to-image.js (html-to-image 1.11.11, MIT, bundled, in sw CORE, loaded on first use) toBlob at 2× with the page background, skipFonts, buttons left out → phones (hover:none + canShare files): the share sheet (WhatsApp, Photos); else a preview (.picwrap) with ⬇ Save picture (download), 📋 Copy (ClipboardItem), ↗ Share, ✕.
- Pop-ups: a dblclick within 1.5 s of a touch also closes (the phone's own double-tap), not only the 450 ms touch timer.
- Tests scratchpad oh/: t-v368 (34: lighter bars, picture made + preview, trending chips by hour, swipes on chip rows / big bills / short swipes ignored and a long plain swipe still works, classic switch both ways), t-v364b now expects channel tints by default (22), t-v367 50, t-v366 12, t-v365 16, t-v364 26, t-anchor 14, t-st 38, t-of 34.

## v369 — card pictures: chart and numbers only
- Majid, 28 Nov: "the image shared is also showing filters, I need graph and text of projection numbers with graphs".
- cardPic: htmlToImage filter picKeep leaves out PIC_OUT (chip rows .chips/.cmpchips/.trsel/.rtsw, the .ovs tick row, .chip/.tab, select, input, textarea, label, buttons and links in the h2, .tbmot/.nctog/.trall, 🖼/📤) but keeps PIC_KEEP data rows (.bigbi, .trrow, .dgmr, [data-drill], [data-day], [data-bfk]). Numbers, projection boxes (.stbox "→ month ₹X (forecast)") and legends stay.
- picCaption(): a temporary .picstamp line under the title, "Hayat · <day> · <time if today> · <chips on, ticked boxes, selected options, dates>", removed after the picture.
- Test data: realdb.json ends 27 Nov; tests now use realdb28.json (27 Nov copied to 28 Nov, timestamps +1 day). scratchpad oh/t-v369 (38).

## v370 — Sales by hour key · bill opens on top of 🧾 / 🍽 · New orders moved to 🧾
- hkey under Sales by hour (kept in card pictures): Dine / CO / Delivery tints (or "sold"), white line = between two bills, ordered not paid (₹), forecast (still to come), the usual line by its compare name (dark dashes), yesterday (grey cap). The tick row (.ovs) keeps only the switches.
- body:has(#tblv) .sheetwrap{z-index:115}: a bill opened from the full-screen 🧾 / 🍽 list came up UNDER it (sheets 50, list 110). Back closes the bill and the list stays.
- 🧾 (ordView) = the "last order" boxes (lastGap) on top, then newOrders(). Live keeps only the boxes + "🧾 New orders, last hour ›" (data-ordopen); the New orders list is off Live (classic layout unchanged). Boxes 2 × 2 on phones.
- Test scratchpad oh/t-v370 (24).

## v371 — one dish sheet for every dish
- Majid, 28 Nov: the Trending dish screen "was awesome… we need it for all dish items"; closing a bill opened from it went back to the main page.
- dishSheet(f) (#dishs, DS.span 'day' | 14 | 28): Today/That day = so far vs usual by now (last 4 same weekdays, loads them via dgLoad and redraws), Dine/CO/Delivery plates, by hour (labelled Today / Usual columns, black tick = usual), every bill with the dish (tap = bill ON TOP; Back returns to the sheet — the sheet is no longer removed). 14 / 28 days = plates a day vs the days before, lunch/evening share, channel share, day by day (weekends shaded, tick = average, tap = open that day; "—" = no day log).
- Opened from Trending ([data-trend], trendSheet = alias) and every Top dishes row (.tpr data-trend = family via sizeOf). The old .trhr rows are gone (their .trh class also styled the traffic history table green).
- Test scratchpad oh/t-v371 (22).

## v372 — salary days and holidays shape the hours and channels, not only the total
- Majid, 28 Nov: "when the salary affects only dining more than lunch do you consider those factors?" — before this, salary days / 4th week / holidays changed only the day TOTAL; the hours and the Dine/CO/Delivery split stayed a normal weekday's.
- fcKindShape(day,days) inside fcModel0 (FC_KSH {on:1, w:.5, min:3, blocks:3, kinds:'pay,hol'}): fcKind(d) = 'hol' (HOLI) / 'pay' (29th–4th) / 'dip' (22nd–28th) / ''. For past days of the same kind (only days before the day): share of lunch (05–16) / 4–7 pm / night vs the same share on their last 4 plain same weekdays; median ratio at half weight (0.6–1.6) moves the hour shape, renormalised so the total is unchanged. M.kshp {K,n,r,m}.
- chKind(day) + chAdj(sh,ss,kc) (FC_KCH {on:1, w:.5, min:3, kinds:'pay'}): channel share of lunch / evening on past salary days vs their last 4 plain same weekdays (dgDay b), median at half weight; used in chRestH (Demand ahead, channel closes, riders) and chFc (Rest of today by channel).
- fcApplies chips: "Salary day hour shape · lunch −x% · 4–7 pm · night", "Holiday hour shape", "Salary day channel split · evening CO / delivery / dine".
- Back-run of ALL data (147 day logs + ohours downloaded via the REST API into scratchpad/all/realall.json; scored 102 days 18 Aug – 27 Nov, each from the days before it; scratchpad/all/replay.mjs + chreplay.mjs, window.__FC.ksh / kch / kind / dg / dgl / chKind / chMix / tmDow / chf hooks): salary days lunch-share miss 6.8 → 6.3 pts, close at 3 pm 8.3 → 7.5%, next 2 h at 5 pm 46.6 → 42.9%; holidays next 2 h at 5 pm 36.7 → 34.3%, lunch share 4.9 → 4.5; plain days unchanged; all days next 2 h at 5 pm 42.3 → 41.4%. Channel split miss on salary days 21.9 → 21.0% (holidays: no gain → left out). 4th week: lunch share got worse (6.6 → 6.9) → left out. Full weight (w 1) and 2 blocks: no better.
- Day totals unchanged by design (morning ±14.8% over the 102 days).

## v373 — Live / Sales / Insights reordered by real use (owner_ux, last 14 days)
- Majid, 28 Nov: "do a thorough analysis on UI I never use and UI I see most, and let's replan and order those accordingly" → he OK'd the proposed order.
- Usage (owner_ux 16 Oct – 28 Nov, 59 records, 11 devices; last 14 days): taps — Sales by hour 252, top box 154, Dishes by group 93, Tables 68, Top dishes 68, Patterns heat map 60, Needs you 34, Sales trend 31 (2 days), Running total 30, Bills per hour 27, Discounts 24, New orders 23, Next customer 21; Dish groups page 2 h. Seen but ~never tapped: What to notice, Lunch and evening, Voids, Road traffic, Kitchens, Demand ahead, Rest by channel, Tomorrow's dishes, Dish pace, Chicken prep, Riders, News, Waiters, By payment. Analysis script scratchpad/uxan.py (+ ux2.json download).
- Live: top box → Needs you → (⭐ news) → Tables → last order boxes (+ 🧾 link) → Next customer → Trending → Big bills (moved down, Live only; Sales keeps it under the top box) → Coming up → Outlook. More live details = Demand ahead, Chicken prep (the KDS shows it too), Riders, News, Kitchens, Road traffic, Forecast check, Tomorrow's dishes.
- Sales: top box → Big bills → Sales by hour → Sales trend → Running total → Top dishes → Bills per hour → Dish groups today → Discounts (moved up out of More breakdowns) → Days like today. More breakdowns = What to notice, Lunch and evening, Forecast check, Average a day, More numbers, By section, Payment, Bill times, Waiters, Upselling, Tables, Voids.
- Insights chips: Dish groups, Patterns, Similar days, Trends, Forecast lab, Price & trend, Dish analysis, What moved sales, Ask Gemini, Why we grew, Competitors, Compare, Calendar, Traffic; TLAST {patterns:'dgrp'} so Insights opens on Dish groups; the #dockMore button now honours TLAST too (it used to always open Patterns).
- Big bills on Live sits in the grid inside a .wide wrapper that carries data-ck (OwnerUX orders only data-ck children; an unnamed wrapper floated to the top). .grid>.wide{min-width:0}: the sideways bill strip had stretched the phone grid to 739 px.
- Nothing deleted; classic layout unchanged. On phones the new order already equals the usage order (auto order moves nothing); laptops still get auto-order swaps.
- Tests scratchpad oh/: t-v373 (24 new: order on phone + laptop, More folds, Insights opens on Dish groups), t-v364 updated for the v371 dish sheet (#dishs), t-v365 accepts "phone order already follows use"; t-v367 50, t-v370 24, t-v368 34, t-v366 12, t-v371 22, t-anchor 14, t-of 34 green.

## v374 — dish & group sheets with running total, next hour, why · avg bill history · compact forecast · channel colours
- Majid, 28 Nov night (screenshots): forecast boxes waste space after closing; tapping a dish should give graphs, this hour, next hour; running total on top; avg bill needs its history line; share the dish sheet as a picture; say WHY a dish is down/up; Dine / CO / Delivery colours must be distinct; tapping a dish group on Sales jumped to the messy Dish groups page — wanted the same comparison as a dish (its dishes, stats, expected).
- todayBox forecast: once rest < ₹300 and the next 60 min is ₹0 → ONE line .fcmini (#fcTile): "🏁 Day closing · ₹X · 🔒 morning said ₹Y · ±%" (m0 from FCL.doc, else fcModel plan) + why ›. During the day the 4 boxes are tighter (padding, 18 px numbers, channel split on one line).
- abHist(today) at the top of the Avg bill sheet (fcxSheet 'avg'): last 56 finished days nrev ÷ bills, thin daily line, bold 7-day average, same-weekday dots, today's dot; note with 28-day / 7-day / today.
- dishSheet(key) rewritten: key = dish family or 'g:<group>' (dsIn → matches families via dgFam). #dishs for a dish, #grps for a group (a dish opened from a group stacks on top; Back returns). Today view: so far / usual by now / ±%; forecast tiles (dashed): this hour vs usual by now, next hour (usual next hour × pace kk = 1+(today/usual by now −1)×0.5, 0.6–1.6), expected by closing (today + usual rest × kk), ₹ a plate vs usual; channel split today / usual by now; Running total SVG (today solid, usual dotted, expected dashed, now line); "Why up/down · mostly …" = whole shop bills by now vs usual, chosen per 100 bills vs usual (the bigger of the two names the cause), biggest channel change, lunch / evening, price billed per plate (±5%), same-group dish that rose while this fell (or fell while this rose), discounted bills; group: its dishes table (today, usual by now, ±, expected, ₹; tap = dish sheet); by hour bars stacked Dine / CO / Delivery + dashed expected for later hours; every bill. 14 / 28 days view: stacked by channel.
- 🖼 in the sheet title (data-dspic) → cardPic(sheet): full height (html-to-image height = scrollHeight, style maxHeight none) — before, sheet pictures were cut at one screen. .picwrap z-index 140.
- Sales → Dish groups today rows: data-dggrp → group sheet; "all dish groups ›" (data-dgopen) still opens the page.
- --k-delivery light #d97a14 (orange) / dark #f0a040 (was rust #c4532a, read like the down-red next to CO purple).
- Tests scratchpad oh/: t-v374 (26 new), t-v366 now uses the "all dish groups" link; t-v373 24, t-v371 22, t-v370 24, t-v368 34, t-v367 50, t-v365 16, t-v364 26, t-v364b 22, t-st 38, t-anchor 14 green.
- Usage stats live in Firestore owner_ux/{day}_{device} (seconds + taps per page and card, every 60 s); More → "📊 What I look at" shows them; scratchpad/uxan.py reads them via REST.

## v375 — dish money after the bill discount
- Majid, 29 Nov (screenshot of Top dishes): "Alfaham Mandi Full ₹780 each — counter and delivery people would have claimed the discount". Checked 28 Nov: all 7 CO / delivery Alfaham Mandi Full plates had ₹60 off (₹780 → ₹720), the 3 dine plates paid ₹780. The parcel offer is a cut on the BILL total (VMENU line amounts stay at list price), so every dish total added list prices: Top dishes said ₹7.8K / ₹780 each, the money was ₹7.37K / ₹737. Shop totals (saleV = bill total) were always right.
- itemsOf(): for a settled bill whose lines add up to more than its total, each line's ₹ is scaled by total ÷ lines (v = money taken, lv = list, off = discount, offq = plates that had one); channel ₹ the same. Top dishes shows "₹737 each" + red "list ₹780 · −₹432" (only when the discount ≥ max(₹20, 2%), so round-offs stay hidden).
- dgDay(): the same share (df) for bs family ₹, groups, items, item × session/channel — so the dish / group sheets, Dish groups, Dish analysis, Trends, Sales trend dish lines, food cost and juice counter use money taken. Price billed per hall (o.pr, price-change finder) stays the LIST price.
- Tests: t-v374 26, t-v373 24, t-v371 22, t-v367 50, t-v364 26, t-st 38, t-of 34 green; real 28 Nov check scratchpad/all/top.mjs.

## v376 — Live without what Sales already shows · running total above Sales trend
- Majid, 29 Nov: "remove redundant items from Live which are there on the Sales tab" + "bring the running total above the sales trend".
- Live: the full top box (todayBox) is replaced by liveStrip() — ONE line (button, data-ck liveStrip, data-tab sales): today so far (Dine + CO + Delivery, paid + unpaid, same as the box), bills · open, ±% vs usual by now (usualByNow), ~by closing (fcToday + pre-bookings, when ≥ ₹300 is still to come); tap = Sales with the full box. Big bills and Forecast check are no longer on Live (both stay on Sales). Classic layout unchanged.
- Sales: Sales by hour → Running total (rtSwitch) → Sales trend → Top dishes → …
- owner-ux.js PIN += liveStrip, hourly, runLine, chRun, stCard (auto order never moves them — Majid's hand order).
- ckTag only tags div/details/section — a card that is a <button> needs data-ck written in its own markup.
- Test data: today moved to 29 Nov → scratchpad oh/realdb29.json (28 Nov copied +1 day); all oh/t-*.mjs point at it. t-v373 28 (updated for v376), t-v367 46, t-v364 26 (Live has .lvstrip, not .tbox), t-v374 26, t-v371 22, t-v370 24, t-v368 34, t-v365 16, t-st 38, t-anchor 14 green.

## v377 — Sales order locked: Sales by hour → Running total → Sales trend
- Majid, 29 Nov (urgent): Sales trend must sit BELOW Sales by hour and Running total. v376 set that order, but a saved "Arrange" order (hayat-layout) and the classic layout still put Sales trend first. owner-ux.js apply(): on the Sales page hourly / runLine / chRun / stCard always get fixed CSS order −30 / −20 / −20 / −10, whatever the hand or auto order says. Classic Sales layout now starts hourly → runLine → stCard too. Period Overview (no hourly chart there) unchanged. Test scratchpad oh/t-v377o.mjs.

## v378 — one "usual" everywhere · fixed hours · step line and ± row · gap on Running total
- Majid, 1 Dec (screenshots): "when I click on a different button I am unable to see the difference", "keep from 12 pm to 12 am only", Running total needs the same buttons, Trending must say how "usual" is calculated (yesterday, daily average, weekday / weekend, similar days). Keep the bill breaks.
- CMPSEL now drives FOUR things: Sales by hour, Running total, the takeaway lines (takeData used a fixed last-4-weekdays before, so the sentences never changed) and Trending (trendData: days = weekdayAvg(DAY).days; fewer than 3 days allowed when a choice is made). New choices in weekdayAvg: y1 previous open day, d7 last 7 days, wkd last 10 weekdays (Mon-Fri) or last 8 weekend days by the shown day. cmpChips() = the chip row ("Usual =") + .cmpdays line naming the exact days; shown on top of Sales by hour and Running total (CMP_CH).
- Sales by hour: hfix() = 12 pm to 12 am (index 7..19) always; wider only when TODAY has a bill outside. The compared day is a solid dark step line (.avgm + .avgv connectors in hbars) and sets the scale together with today. cmpLine(H,U,wa): "Against <label>: today X vs Y by now · ±Z · lost most at … · won back at …" (longest run of hours below / above, |gap| >= ₹500) and the ± row under the hour labels (.hdiff, ₹K per hour). Bill cuts and channel tints unchanged.
- Running total: starts 12 pm, ends 1 am unless a bill falls outside; .rlgap = shaded gap between today and the usual line (red behind / green ahead at now); live takeaway adds "widest gap −₹X at h".
- Test: local harness in the session scratchpad (harness/server.js + stub-auth.js: serves the repo, hayat-auth.js swapped for a read-only stub, reads proxied from Firestore REST, writes dropped; .claude/launch.json "owner-test"). Checked on the real 1 Dec log, phone width: 8 chips each change the days line, both sentences and both charts; 13 hour columns on every chip; past day; Live Trending label; no card errors. Repo Playwright suites NOT run (no playwright on this PC).
- Agreed with Majid, still to build: roads strip under Sales by hour (today vs usual, same hour columns) · Trending moved up on Sales with a "usually great, quiet today" list · Why sheet in parts (pulled down / went well / where to act / dishes) · Bills per hour as a switch on Sales by hour · remove Average a day, fold the never-tapped cards (usage table 18 Nov - 1 Dec). The top box (todayBox) stays with EVERY field - he said so explicitly.

## v379 — roads strip under Sales by hour · Trending leads Sales · "usually great, quiet today"
- Majid, 1 Dec: "I am most interested in historical traffic… how the traffic graph is today"; he approved Trending moved up on Sales and the quiet-today list.
- roadStrip(lo,hi) inside the Sales by hour card (after the ± row, same hour columns): extra minutes on the road per hour for the shown day (both routes averaged; green <4, amber 4–9, red ≥10; red ring when ≥3 min and ≥1.4× above usual), small row = usual for that weekday-hour (≥3 readings, else all days). Tap = Insights → Traffic. Past days use TRU.days[day]; today uses TRT (trfUsual now keeps today's readings instead of dropping them; trfToday() re-reads this month's settings/trf_YYYY-MM at most every 30 min) and the live reading for the hour we are in. trfNote (the one-line "Roads light") stays.
- trendData: LS = last business minute each dish sold; TOPU = the 12 usual top sellers of that weekday (by the compared days' whole-day plates); down = the old rule OR (a top seller with usual ≥ 2.5 by now and today ≤ 0.6×). Falling list sorted top sellers first; rows say "last sold h:mm" / "none today" and "a usual top seller"; heading "▼ Usually great · quiet today".
- trendNow(compact): Sales shows it FIRST in the grid (3 rising + 3 quiet, note hidden, "Show all"); Live keeps the full card. owner-ux.js FIX on Sales: trendNow −40, hourly −30, runLine / chRun −20, stCard −10. Classic layout unchanged.
- Test: session harness on the real 1 Dec log (phone): order trendNow → hourly → runLine → stCard; roads row 13 cells + usual row; quiet list shows Porotta 26 vs 87 "last sold 11:30 pm · a usual top seller"; no card errors. Repo Playwright suites not run (no playwright on this PC).
- Still to build (agreed): Why sheet in parts · Bills per hour as a switch on Sales by hour · remove Average a day and fold the never-tapped cards · top box extras (Dine lunch / dinner lines, pill follows "Usual =").

## v380 — Why sheet in parts
- Majid, 1 Dec: "I like the why button… biggest reason first… why exactly sales are down or we are doing good, positives, focus areas where I can offer something, can this screen also give me what's trending".
- whyData(cmp): with cmp=true the compared days = weekdayAvg(DAY).days (the "Usual =" choice, CMPSEL); fcxSheet still calls whyData() = last 4 same weekdays. S() adds time blocks b1 (before 3 pm, business minute < 600) / b2 (3–7 pm, < 840) / b3 (7 pm on) and cb[channel+block]; returns U0 (each compared day) and lab.
- whySheet(): 1 headline ("₹5.7K below last 4 Tue by now. Lunch lost it, dinner won some back.") · 2 What pulled it down · 3 What went well — one row per cut (3 time blocks with "mostly <channel>", 3 channels, customers = Δbills × usual avg, bill size = bills × Δavg), sorted by ₹, bars from the centre, rows under max(₹400, 1.5%) left out; a note says the cuts are not added together · 4 Where you could act: the top 3 weak blocks / channels, each with how many of the compared days today is below and their range ("below every one of the 4 — unusual, worth a look" is highlighted; "inside the normal swing" otherwise); the app never names an offer · 5 Dishes: trendData (4 ahead, 4 "usually great, quiet"; tap = dish sheet; link to Dish analysis → Offer check) · 6 Around the shop: day tags, rain, roads (the hour most above usual from TRT / TRU), last 7 days vs the 7 before, the top ⭐ news item, "only lunch is in".
- Real 1 Dec check (harness, phone): 8 rows, 3 act cards, 6 dishes; Dine-in ₹35.6K was below all 4 Tuesdays (₹38.0K–₹48.9K); roads heavier at 6 pm (+7 vs +3). Past day and no card errors checked. Repo Playwright suites not run (no playwright on this PC).
- Still to build (agreed): Bills per hour as a switch on Sales by hour · remove Average a day and fold the never-tapped cards · top box extras (Dine lunch / dinner lines, pill follows "Usual =").

## v381 — clean-up: Bills per hour is a switch · one "how will today end" card · never-tapped cards fold shut
- Majid, 1 Dec: agreed to the move / remove / merge / fold list from the usage table (owner_ux 18 Nov – 1 Dec). New layout only; CLASSIC is unchanged.
- Sales by hour: chips "₹ per hour | Bills · Avg bill" (HV, localStorage hayat-hv; delegated [data-hv] click → renderNow). hourly is wrapped once (hourly0): in 'bills' the card body is billsCard() with its own wrapper and h2 stripped (its Bills / Avg chips keep working); in '₹' the chips are added under the h2. Day view only, not the simple view, not a span. The separate Bills per hour card is off the Sales grid.
- outlook(): four tabs — ☀️ Today · how it ends | 🌙 Tomorrow | 🔒 Forecast check (fcCheck) | 🔍 Days like today (likeCard); OUTT 'today'|'tom'|'fc'|'like'. On Sales it replaces the separate Days like today card (`outlook()||likeCard()`, so a past day still gets Days like today); Forecast check left the fold. Live keeps the same card.
- Average a day (avgStrip) is no longer shown in the new layout (Sales trend covers it; 1 tap in 95 min on screen).
- moreG(key,title,what,html,shut): shut=1 folds start CLOSED (open only when MOREG[key]===true). New keys so old open/shut memories do not apply: 'sales2' (What to notice, Lunch and evening, More numbers, By section / payment / waiter, bill times, waiters, upselling, tables, voids) and 'live2' (Demand ahead, Chicken prep, Riders, Kitchens, Road traffic, Tomorrow's dishes). News & alerts moved OUT of the Live fold (Majid: the location news on Live is great).
- Sales order now: top box → Big bills → Trending → Sales by hour → Running total → Sales trend → Top dishes → Dish groups today → Discounts → how-today-ends card → More breakdowns (shut). Phone height 10,300 → 7,100 px.
- Test: session harness on the real 1 Dec log (phone): order as above, no avgStrip, no .bcard, switch to Bills and Avg and back (132 bill segments + roads strip return), 4 outlook tabs each draw their card, Live fold shut with its 6 cards, no card errors. Repo Playwright suites not run (no playwright on this PC).
- Still to build (agreed): top box extras (Dine lunch / dinner lines, pill follows "Usual ="). Note: v298 had Majid ask for folds OPEN; these two are shut because he agreed to it on 1 Dec for cards he never taps — do not shut other folds without asking.

## v382 — top box: Dine lunch / dinner · the pill and speed rows follow "Usual ="
- Majid, 1 Dec: keep EVERY field of the top box; he OK'd two additions.
- todayBox: a sub-row under Dine (.tbses, tap = dine bills): "Lunch ₹X · n bills ±% · Dinner ₹Y · n bills ±% vs <usual> by now". Lunch = dine-in bills made before 4 pm, dinner = from 4 pm (business minute 660, the app's L / E line). ± only when the usual is ≥ ₹500. Shown on past days too (whole day).
- usualByNow(): the days are the "Usual =" choice (weekdayAvg(DAY) hours, summed to this minute); it returns lab, and the pill reads "▼ 10% vs last 4 Tue by now (₹57.7K)". Past-day pill uses the same days (nrev average). Falls back to the last 4 same weekdays when the choice gives no days.
- tbMomentum(R): compared days = the same choice (WD), runs for past days too (m = 1440), returns ses {L,E:{t,n,u}} and lab. The speed rows ("last 60 min … ● quiet hour −15% vs last 4 Tue by now") and their toggle stay live-only.
- NOT built: tapping a channel's coloured dot to filter the charts below (offered, not asked for).
- Test: session harness on the real 1 Dec log (phone): pill / lunch-dinner / speed rows change for 4 same days → last 7 days → previous day (−10% / −15% / −22%); past day 30 Nov "▲ 22% vs last 4 Mon", lunch +18%, dinner +33%; no card errors. Repo Playwright suites not run (no playwright on this PC).

## v383 — seafood priced by the piece is one dish · groups by dish type, ingredient as a second view
- Majid, 2 Dec: "king fish 450, 550, 300 are all same… same with prawn… king fish mandi shall come under mandi, however it is also seafood".
- dishName(n) in prep(): a seafood name (SEA_RE) ending in a 3-4 digit number loses the number, for the whole app (i.n0 keeps VMENU's name). Checked on the bills: the number is the PRICE of that piece (KING FISH 300…700, KING FISH MEALS 350…600, WHITE POMFRET 300 / 500); it was 18+ separate dishes. VARP = dishes priced by the piece: left out of the price-change finder (dgChanges). Top dishes shows "₹300–700 by size" when a day has more than one price. SNAP_V 9 (month snapshots rebuild). Prawn dishes carry no price in the name and stay separate preparations.
- dgFam(n,v): v / DGV (localStorage hayat-dgv) 'type' | 'ing'. dgType = ONE home group by what was ordered: King fish mandi (own mandi line), fish meals → Meals, fish biriyani → Biriyani, the rest → Fish & seafood (the old "King fish" and "Other fish & prawns" groups are gone). dgIng = main ingredient: King fish (mandi + meals + pieces) · Prawns · Other fish · Chicken · Beef & mutton · Drinks · Rice, breads & other (by name; plain Meals and Biriyani without a meat named are guesses). Never both views in one list.
- dgDay keeps gt and gi; o.g is a getter that follows DGV, so every group reader (Dish groups page, Sales card, group sheet, Trends, period chart, Offer check) follows the one switch. dgvSw() chips on the Sales "Dish groups today" card and the Dish groups page. Saved lines named 'g:King fish' / 'g:Other fish & prawns' draw empty in dish-type view.
- Not changed: Beef & mutton stays one group (beef mandi is not moved under mandi); the price simulator and food cost still read the merged dish at its most-billed price.
- Test: session harness, real bills, phone: KING FISH one row in Top dishes; Sales card and Dish groups page in both views; no King fish piece in Price changes; no card errors. The "by size" range line was not seen on screen (the test day had one price). Repo Playwright suites not run (no playwright on this PC).

## v384 — "Usual =" starts on the morning forecast
- Majid, 2 Dec: Sales was comparing against "2 similar days" (a choice left saved on his phone); the yardstick should be the day's forecast or the last same weekday, with options; similar days matter for guessing how the day ends.
- CMPSEL default 'fc' and a one-time reset to it on every device (localStorage hayat-cmpsel-v384). New first chip "forecast": weekdayAvg returns {H = the locked morning forecast hours (FCL.doc.m0.h, today) or fcModel(day).prof × f, label 'the morning forecast', days = last 4 same weekdays, dlab, fc:true}. Sales by hour step line and ± row, Running total, both takeaway lines and the top-box pill ("▼ 15% vs the morning forecast (₹60.9K)") follow it. Dishes and channels have no forecast, so Trending, the lunch / dinner line, speed rows and the Why sheet use W.days and say W.dlab ("last 4 Tue"); the days line under the chips says so.
- "2 similar days" stays a chip (last). How the day will end from similar days = the "🔍 Days like today" tab of the how-today-ends card on Sales.
- Test: session harness, real 1 Dec log as a past day, phone: reset from sim2 to forecast; forecast → last same day → forecast changes pill, days line, sentences, step line; no card errors. NOT tested on a live day (the test copy had no bills for today), so the locked-forecast path for today is unverified. Repo Playwright suites not run (no playwright on this PC).

## v385 — Running total: Total | Breakup | Both
- Majid, 2 Dec: "option to switch between total and breakup or both". rtSwitch(): RTV.v 'all' (Total, runLine) | 'ch' (Breakup · Dine · CO · Delivery, chRun in the same slot) | 'both' (runLine with the chips, then chRun right under it; both carry fixed order −20 on Sales so they stay together). Saved per device (hayat-rtv).
- Test: session harness, real 1 Dec log as a past day, phone: each choice shows the right card(s), one chip row, no card errors. Not tested on a live day. Repo Playwright suites not run (no playwright on this PC).

## v386 — no rain = no line
- Majid, 2 Dec: "don't show anything when no rain is expected". wxNote() (under Sales by hour) returns nothing without a rain span; the day-start outlook card and the Why sheet's "Around the shop" no longer print a no-rain line. Rain lines are unchanged.
- Test: session harness, phone: day-start screen and Sales (1 Dec) carry no "no rain" text, no card errors. A rainy day was not re-checked. Repo Playwright suites not run (no playwright on this PC).

## v387 — Spends: item breakups on the day page · Bought vs used
- Majid, 2 Dec: on Spends he saw the missing-dates check but "not the previous breakups and analysis on spend items"; and "the spent items we should assume the quantity purchased and dispensed on sales".
- Cause: the item analysis (spendExplorer etc.) only drew in the PERIOD view; the day view had the Spends check + that day's lines. Day Spends now adds spMonthCards(day): the month of the shown day via monthDoc (mspGet, cached 30 min) → buyUse + spendExplorer ("Spends · <Month> so far, item by item"). When that month has under 3 days of spends it shows the previous month and says so.
- buyUse(S,from,to) "Bought vs used" (also on period Spends after expDaily): VMENU spend lines have NO quantity (every line is q 1, unit BAG, amount in cost), so bought quantity = ₹ ÷ matPrice (settings/costing price, "(guess)" when not set) and used = dishes sold × plateCost(n).r (recipes). BU = chicken / fish & prawns / beef & mutton / rice / oil by line-name rules. Gap in ₹ and %; rice and oil have no spend line of their own (store bills) and say so; warns when open days have no spends. Estimates only.
- First real read, November: chicken ₹3.42L ≈ 1,554 kg at ₹220 vs 1,910 kg the recipes say (−19%); fish ₹1.12L ≈ 132 kg at ₹850 vs 168 kg (−21%); beef +10%; 6 of 30 open days had no spends. Recipes are mostly the app's guesses, so the gap is not yet evidence of anything.
- Test: session harness, real data, phone, 1 Dec as the shown day: both cards draw, no card errors. Period Spends placement not opened. Repo Playwright suites not run (no playwright on this PC).
- The traffic forecast + Gulf rates / oil build was handed to its own session (it uses v388); cloudflare/traffic/* edits in the folder are that session's.

## v388 — road-traffic forecast · Gulf money and oil (context) · calendar kind "pension / salary released"
- Majid, 2 Dec: "we need to predict traffic too… predict with Kerala and India's economic conditions and any publicly available api/data" → research first (2 Dec), then he approved the traffic forecast and the Gulf exchange-rate + oil feed. Research verdict kept: Google Routes is ruled out (its terms forbid storing results); monthly series (consumer confidence, CPI, GST, UPI, airport traffic) are context at most and must not enter a 150-day model; HERE limits, the MoSPI API, the Rubber Board page and Kerala rows in data.gov.in mandi prices were NOT verified.
- Worker cloudflare/traffic (hayat-traffic, deployed 2 Dec with `npx.cmd wrangler deploy`): route rows also keep hist = TomTom's typical minutes for this weekday-hour. outlook(): from 10:00 India time, ONE part per run and never in a run that fetched news (a free Worker gets 50 outside requests per run), up to 6 tries a day, state in settings/outlook_health {day, at, tries, fc, fx, br, err} (its errors never touch settings/trf_health): fc = TomTom calculateRoute with departAt for each clock hour 12:00–23:00 today, both routes → traffic_fc/{day} {at, day, r:{"0":{n, h:{"12":{t, free, hist}}}}} (~24 requests a day of 20,000 a month); fx = api.frankfurter.dev/v2/rates (no key) → settings/fx {at, d:{date:{AED,SAR,QAR,KWD,OMR,USD}}} in RUPEES PER UNIT, first run backfills from 1 Jul 2026, 400 dates kept; br = datahub.io/core/oil-prices brent-daily.csv (EIA figures, about a week behind) → settings/brent {at, d:{date:$}}. EIA's own file is a binary .xls and its API needs a key: not used.
- First fill was run once from the PC with the worker's own code (2 Dec 07:54: 24 future hours, 154 rate days, 259 Brent days), then outlook_health.day was cleared so the deployed worker repeats it at 10:00 by itself.
- App, roads strip under Sales by hour (roadStrip): today's hours still to come show dashed "~N" forecast cells. trfUs(w,k,before) = MEDIAN extra minutes for that weekday and clock hour over past days (HOLI days out; that weekday when it has 3+ days, else every day); forecast k hours ahead = usual + (now − usual now) × TRF_W [0.6, 0.35, 0.2], then the plain usual. trfBack() replays that on every past day (each from the days before it) → header "usually within ±N min", or "still learning (n of 14 days of readings · so far ±N)" until 14 days carry a reading every hour (the 15-minute collector started 25 Nov). First read: ±1.3 min over 354 hour-pairs, the plain usual alone ±1.2 — the fading "today differs" part does not help yet; the weights are still guesses.
- Insights → Traffic: trfNextCard() "Roads · the next hours": App forecast | TomTom said this morning | Usual, per hour to 11 pm, with both scores. TomTom's saved prediction is scored against the log from the day after (tfcLoad reads traffic_fc). First look, 2 Dec: TomTom's future-departure times run +7 to +14 min over no-traffic at 12–8 pm while the log's usual is +2 to +4, so expect it to score badly; it is shown with its score, not trusted. Traffic stays OUT of the sales forecast.
- Insights → What moved sales: fxCard() "💱 Gulf money and oil" (before the story notes): rupees per dirham and riyal, Brent, each with 30 / 90-day change, two small lines, the other four currencies, and fxLink() = weekly dirham rate vs (week's sales ÷ week's morning forecasts − 1) over full Mon–Sun weeks; says "no clear link" unless 12+ weeks and |r| ≥ 0.4 (first read: 17 weeks, 0.09). Why sheet → Around the shop gets one line (fxLine; rates preloaded once the top cards are in). Context only, never in the forecast.
- Calendar: CAL_KINDS + 'pay' "Pension / salary released (Kerala)", entered by hand. calApply ignores it (not HOLI, not a LAB_SPAN → not in the forecast); calEffects measures each entered day like any event.
- Tests: worker mock (session scratchpad t-worker.mjs, 16 checks: one part per run, backfill then daily, soft failure kept apart from traffic health, retry, no outlook in a news run). App on the session harness, real data, phone width: roads strip forecast cells on a test copy of today (yesterday's bills planted as today in the local cache only), Traffic page card, Gulf card (2 lines), calendar option, Why-sheet line on a past day; no card errors. NOT tested: a real live service day, the TomTom score table (needs a second day of traffic_fc), a 'pay' calendar entry's measured effect (none entered), screenshots (the preview pane would not capture). Repo Playwright suites not run (no playwright on this PC).

## v389 — classic layout: Live gets the short strip too
- Majid, 3 Dec: his iPhone (Safari) showed the full Sales top box on Live while Firefox on the laptop showed the one-line strip — the layout choice (hayat-classic) is per device. kpis(): in CLASSIC the Live tab now draws liveStrip() instead of todayBox() (Sales keeps the full box; the rest of classic Live is unchanged: big bills, forecast check, Average a day, More numbers).

## v390 — classic Live without Sales repeats · busy tables on the 🍽 icon
- Majid, 3 Dec: "large bills are still repeating on live" (his phone is on the classic layout). kpis(): CLASSIC + Live returns only staleBar + liveStrip + forecast settings / traffic hint — Big bills, Forecast check and More numbers stay on Sales. Classic "More live details" no longer has Days like today (Sales has it). Classic Sales unchanged.
- tblBadge() (called from ordBadge): #tblN on the 🍽 button = distinct dine tables with an open / due bill today (a bill without a table number counts as one); title "n of m tables busy". Dine colour (--k-dine), so it does not read like the red new-orders count.
- TRAP hit while building: `if(a) if(b) return x; return y+kpis('more')` made kpis('more') call itself forever (stack overflow in every card after it). Keep the part!=='more' guard on BOTH returns.
- Test: session harness, classic layout, 2 Dec as the shown day, laptop width: Live cards = strip, needs you, news, tables, new orders … (no bigBills / fcCheck / likeCard / More numbers), Sales still has them, no card errors. The badge number was only checked for size and place (the page script is not reachable from the test pane and the harness has no live day) — its count is unverified on a live day. Phone width not re-tested (the pane's size switch hung). Repo Playwright suites not run.

## v391 — redundancy clean-up, groups A and B (Majid OK'd the list, 3 Dec)
- Group A (same thing twice). Live, both layouts: Trending is on Sales only; ONE news card (newsImp(): the News & alerts card sits at the top of Live when an item matters for Hayat or is pinned, lower down otherwise; newsTop() is no longer drawn); Road traffic card moved to Insights → Traffic (trfPage draws trafficCard under the health card; roads strip under Sales by hour stays). Classic Live: New orders list (🧾 has it; the last-order boxes + "🧾 New orders, last hour ›" stay), Ordered · not paid yet, Dishes so far vs usual, Rest of today by channel are gone. Classic Sales: Trending first, Running total = the Total / Breakup / Both switch (no separate by-channel card).
- Group B (pages answering one question). Insights chips now: Dish groups · Patterns · Forecast lab · Price & trend · Dishes & trends · What moved sales · Ask Gemini · Competitors · Compare · Calendar · Traffic. Trends is the second half of Dishes & trends (trPage under the dish table; trWire runs on TAB dish); Why we grew is the second half of What moved sales (growthPage + Instagram + customers under mvPage). TABFWD {trend:'dish', growth:'drivers'} forwards old links. Similar days has no chip (TGRP.similar keeps the Insights sub-menu on it); it opens from "Days like today" / "how it will end". subNav only remembers a page that has a chip.
- NOT merged: Compare (its "last 7 days / two days" page is different content from the period chart's "compare with"). Group C (never-tapped cards) untouched. Nothing was deleted from the code: newOrders, unrealized, dishPace, chFc, newsTop still exist.
- TRAP: a bash heredoc into Python halves backslashes even with a quoted 'EOF' on this PC (Git Bash) - write chr(92) or keep backslashes out of patch scripts.
- Test: session harness, laptop width (the pane's phone switch hangs), both layouts: Live and Sales card lists as above, every merged page and each old link (trend, growth, similar, traffic) draws, no card errors. Phone width and a live service day not tested. Repo Playwright suites not run.

## v392 — Trending "Today so far" fixed · 5 biggest bills · Sales: by hour, running total, then Trending
- Majid, 3 Dec. Trending (trendData): on a live day the "Today so far" chip compared today up to now with the usual WHOLE day (v = 1440), so almost nothing could rise. Now v = now for 'day' too: every dish sold today so far vs the usual by the same time; rows show bills and "last sold" instead of the last-30-min column (that column stays on "Now"). Past days unchanged (whole day).
- bigBills(): the 5 biggest customer bills of the shown day, biggest first, "5 biggest bills · ₹X (n% of sales)" — was every bill of ₹2,000+ (BIGB), newest first, 6 shown. BIGB is still used by the Why sheet.
- Sales order (both layouts): top box → 5 biggest bills → Sales by hour → Running total → Trending → Sales trend → Top dishes … owner-ux.js FIX: hourly −30, runLine / chRun −20, trendNow −15, stCard −10.
- Asked, not built: whether Sales trend belongs on Dishes (no - it is money per day, not dishes) and whether Top dishes on Sales repeats the Dishes tab (yes).
- Test: session harness, 2 Dec as the shown day, laptop width: order as above, 5 bills ₹4,700 … ₹1,620, Trending whole day rows with bills / last sold, no card errors. The live-day "Today so far" path was NOT run (the harness has no live day). Phone width not tested. Repo Playwright suites not run.

## v393 — Top dishes off Sales · Trending by window, channel, month and all time
- Majid, 3 Dec: "Yes, remove it" — Top dishes (topItems) is no longer on Sales in either layout; the Dishes tab has it (items()). Sales trend stays on Sales.
- Majid, 3 Dec: "trending this hour, last 2 hrs, trending in dining, in lunch, CO and delivery, today, all time, months - everything should be an option".
- TRN.sel: now · h1 (this clock hour) · h2 (last 2 hours) · lunch (before 4 pm, business minute < 660) · dinner (from 4 pm; chip shown after 4 pm or on a past day) · day · month · all · <hour>. now / h1 / h2 are live only. TRN.ch: all · dine · counter (anything not dine / delivery) · delivery — a second chip row (.trch, data-trch); trChOk(k,c) filters the dgDay bs rows, so the window and the channel combine.
- trendLong(sel,ch) for month / all: month snapshots via mspGet (S.items carries q and ch per dish, S.days = open days) — plates A DAY this month vs last month (month) or vs every month before (all). up = 6+ plates, 1.25x and z >= 1.5; new = 5+ plates and under 0.1 a day before; down = 1+ a day before and <= 0.7x. Rows say "x a day vs y a day · n plates this month". No lunch / dinner split there (snapshots have none).
- First open of All time builds every month that has no fresh snapshot from its day logs: about 90 s on the test harness. Later opens are instant (30 min cache; saved snapshots).
- Test: session harness, 2 Dec as the shown day, laptop width: Sales cards todayBox, bigBills, hourly, runLine, chRun, trendNow, stCard, dgMini, discounts (no topItems); Lunch, Dinner, Dine-in, Delivery, This month, All time each change the title and rows; no card errors. Not run: a live day (Now / This hour / Last 2 hours), phone width, the repo Playwright suites.

## v394 — bottom bar: Insights in, Spends inside More · cards colour-coded by kind
- Majid, 3 Dec: "spend can sit inside more, we can bring insights on the bottom bar" and "smartly colour code items… I could spot from colours".
- dock(): full view, day = Live · Sales · Dishes · Insights · More (More: Replay, 💸 Spends, Bills …); period = Live · Sales · Dishes · More (💸 Spends, People, Voids). The More button shows "Spends" while on Spends / Cash & bank. Simple view unchanged. swipeTab: day floor / sales / items / patterns; period overview / items.
- Colour by KIND of card (CSS on data-ck, vars --c-*, light + dark): sales money teal (hourly, runLine, chRun, stCard, bigBills, discounts …), dishes orange (trendNow, dgMini, topItems, dishPage, ofCard, prepCard …), what is coming blue (outlook, fcCheck, likeCard, nextCust, demandAhead, comingUp, riderCard), the floor now purple (floor, newOrders, kitchens, the last-order card), outside the shop green-grey (newsCard, traffic, fxCard, competitors, calendar), needs you red (alerts, spMissCard, voids), spends brown (daySpendCard, buyUse, payments, cashCard). Shown as a 3 px left edge + tinted title; .ckey legend at the foot of Live and Sales (layoutFoot). Channel colours (Dine / CO / Delivery) are unchanged. A NEW card needs its name added to the KIND list in the CSS or it stays grey.
- Test: session harness, 2 Dec as the shown day, laptop width: bar reads Live / Sales / Dishes / Insights / More, Insights opens Dish groups, Spends opens from More and the More button reads Spends, card edges teal / orange as listed, legend shows, no card errors. Not run: phone width, dark theme by eye, period view, the repo Playwright suites.

## v395 — coloured numbers · still expected today · Sales by hour day by day · every fish in one group · tighter phone spacing
- Majid, 3 Dec. Coloured numbers: pctPaint() (called from ordBadge after every draw) wraps each +n% / −n% inside .take, .trrow, .tbses, .lvstrip, .dgmr, .stbox, .hpend, .cmpdays, .bigbh in span.pc — up green (>= +5), dn red (<= −5), fl grey. Spend cards are left alone on purpose (a higher spend is not "good").
- hPend() under the takeaway line in Sales by hour (live day only): "⏳ Still expected today ~₹X · ~₹a in this hour · ~₹b after · by closing ~₹T" from fcToday().rest; "🏁 Nothing more expected" once under ₹300 is left.
- 📅 next to ⏱ in the Sales by hour title (data-hweek) → hweekSheet(): one small hour chart per day, newest first, 12 pm–12 am, ONE scale for all days (tallest bar named), dark bar = the day's best hour, day total and % against the list's average, weekends shaded, tap a day = open it. Chips 1 week / 2 weeks / Month (HW.n, localStorage hayat-hw). Hours from INDEX[d].hours (order time, pre-bookings out).
- Fish: dgType puts EVERY seafood dish in 'Fish & seafood' (King fish mandi, fish meals and fish biriyani no longer sit under mandi / Meals / Biriyani — this undoes that part of v383; 'By ingredient' still splits King fish / Prawns / Other fish). SEA_RE knows more fish names (avoli, choora, tuna, natholi, chemmeen, konju, njandu, kanava, seer, snapper, sravu, mussel …) so a new fish on the menu lands there; names it does not know still fall into Other.
- Phone (<= 640 px): page side padding 11 → 8, card padding 13 → 11 / 10, top box 13 / 12 → 11 / 10, grid gap 10 → 8 (the v394 colour edge had taken 2 px).
- Test: session harness inside a 375 px frame (the pane's own phone switch hangs), LIVE 3 Dec data: Sales draws with no sideways overflow, the still-expected line reads ₹35.3K, the week sheet shows 7 / 14 / 30 rows of 13 bars inside 360 px, % colours on the top box and dish groups, Fish & seafood is one group, no card errors. Not run: dark theme by eye, the repo Playwright suites.
- TIP: to test at phone width when resize_window hangs, add an iframe of 375 px to the test tab and read its contentDocument.

## v396 — now label above the hour chart + now line · yesterday pink · Next customer leads Live · stronger card colours
- Majid, 3 Dec. Sales by hour (hbars): the "now ₹X · ₹Y unpaid" label (.curl) sits ABOVE the plot (bottom:100%, .bars:has(.curl) gets 32 px top margin; .cll / .clr align it at the chart edges) so it never covers bars; a red dashed vertical line (.nowl, isNow/nl in mk) marks the minute we are in inside the current hour column, also when that hour has no sale yet. Yesterday's marker and its key use --ycol (pink #b0238f, dark #f08bd0) - it was near-black like the usual line.
- Live (new and classic): Next customer is the FIRST card of the grid (after the strip and Needs you); Demand ahead is out of "More live details", right after the last-order boxes. owner-ux.js FIXL on the floor page: alerts −50, nextCust −40 (no arrangement / auto order moves them).
- Card colours (v394) were too faint to notice: left edge 5 px, title in the full kind colour, a soft tint of the colour fading down the top 64 px of each card (inside @supports color-mix). The outlook card is NOT coloured (its data-ck sits on the tab strip, not the card).
- Test: session harness, 375 px iframe, live 3 Dec: Live order strip, alerts, nextCust, floor, last order, news, demandAhead, outlook, comingUp; now line shows; no sideways overflow; no card errors. The now LABEL was checked by planting one in the page (the current hour had no sale). Dark theme and the repo Playwright suites not run.

## v397 — quiet shop is not a fault: the stale warning listens to the shop PC's pulse
- Majid, 3 Dec: "no new bill from the shop PC for 1 hr might be because of no customer… don't we have a pulse?" The day log (vm_daylog) is written only when a bill CHANGES (Day Log runs every minute, "0 changed"), so DOC.updatedAt is the last bill change, not a heartbeat. The heartbeat is vm_meta/health (watchdog.py, every 5 min: at, ok, tasks['Hayat Day Log'] {ok, logAge}).
- pcPulse() = {at, age, dl, ok}: ok = checked in within 12 min AND the Day Log task is ok (logAge ≤ 10). staleBar(): pulse ok → nothing under 30 min, then a calm green line (.stalebar.calm) "Shop PC is working (checked in hh:mm). No new bill or change for X — a quiet spell, not a fault"; PC silent > 12 min → red warning with the last check-in; PC on but Day Log not sending → red warning; no health doc → "may be a quiet spell or the shop PC". Open hours only, as before.
- Needs you STALE row is skipped when the pulse is ok; top-bar pill says "live · quiet N min" (not red "stale"). The health snapshot now redraws the page.
- Test: session harness, phone-width frame, live 3 Dec: with a 2-hour-old cached health doc → the silent warning; with fresh data (bill change 3:46 pm, check-in 5:00 pm) → the calm line, pill "live · quiet 76 min", no card errors. The "Day Log not sending" branch was not seen live. Repo Playwright suites not run.

## v398 — day-by-day sheet: stats, running total, now line, hour lines, forecast, more day lists
- Majid, 3 Dec: the 📅 sheet "is good, however I need current time, some stats, the same view for running total, a current-time vertical line, similar days, last 8 same weekdays, today's forecast and expected closure, very light vertical lines dividing each hour".
- hweekSheet(): HW {n: 7|14|30|'wd8'|'sim', v:'h'|'run'} (localStorage hayat-hw now JSON {n}; the old plain number still reads). Chips Per hour | Running total; 1 week · 2 weeks · Month · Last 8 <weekday> (tmDow(end,8)) · Days like today (simDays rows, specials out, best 8 by match, "n% alike"). The shown day is always the first row; the list = the days BEFORE it.
- Stat boxes (.hwst): Now (time) · Today so far ±% vs these days by now · Expected close (fcToday().total, still to come, ±% vs their close) · These n days average close · Best · weakest. Each past row says "by now ₹X" (INDEX hours up to this minute).
- Today's row: forecast per hour (F.rest) as dashed blue bars on top of the real ones, "→ ~₹X" expected close. Running total = cumulative from opening (bars), forecast stacked on top.
- .hwg = light hour lines down every row; .hwnow = red dashed now line down the whole list with "now h:mm" above the axis (only when the shown day is today). One scale for all rows.
- 📅 also on the Running total card title (data-hweek="run"); the one on Sales by hour opens Per hour.
- Test: session harness, 375 px frame, live 3 Dec 7 pm: all five lists and both views draw, 13 hour lines, now line, forecast bars on today, stats change per list, no card errors. Not run: a past day as the shown day, laptop width, dark theme, repo Playwright suites.

## v399 — Why sheet: its own "Compare with" · step charts · school and holidays first · picture
- Majid, 4 Dec: Why compared only with one standard set; wanted last same weekday, several same weekdays, similar days; picture export like the other cards; "make the analysis interesting to see"; "Sabarimala you mention is overrated, school exams and holidays play a major role to me".
- WHYC (localStorage hayat-whyc): '' same as charts (CMPSEL) · lastwd · wd2 · wd4 · wd8 · sim (best 4 of simDays, specials out) · y1 · d7. whyDays(k) → {D, lab}; whyData(true | key). Chips (.whych, data-whyc) at the top of the sheet redraw it. Missing past days load and the sheet redraws by itself (whySheet(1), at most 10 tries) instead of "open this again".
- wyFall(U,T,steps): step chart from usual to today, once by time of day (lunch / 3–7 pm / dinner) and once by channel; bars start above zero (says from where) so small steps show. "Today against each compared day": one bar per compared day by this time, today highlighted, rank, 📚 / 🏖 / 🎉 on exam, school-holiday and public-holiday days.
- whySchool(D) box right under the headline: exam days / school holidays / holiday, eve, day after — on the day, or starting within 10 days — each with its measured past effect from calEffects(); and whether the compared days include such days ("usual is tilted").
- Sabarimala season is no longer named in the Why sheet's "Around the shop" (dayTags still has it; the forecast never used it as a factor). Do not present it as a cause.
- 🖼 in the sheet title (data-whypic) → cardPic(sheet), full height.
- Test: session harness, phone-width frame, live 4 Dec: all 8 choices change headline, days and bars; picture made (720 px wide); no sideways overflow; no card errors. Not run: a past day as the shown day, a day inside exams or a holiday, laptop width, dark theme, repo Playwright suites.

## v400 — Google & Instagram page (Insights) · daily Google rank tracker in the worker
- Majid, 5 Dec: wants Hayat to rank for "mandi / mandhi / restaurant / best restaurant" and to manage Google Business and Instagram from the app. Also told us: ~80% of visitors are Muslim; lunch dine is 50-60% travellers, evening 10-20%, CO and delivery mostly locals (his estimates, not measured); every Muslim festival matters.
- Insights chip "Google & Insta" (TAB 'gbiz', gbPage / gbWire, state GBZ, in NODOC_OK): gbRankCard (where Hayat stands per search word x 3 spots, change vs 7 days before, top 5 for the tapped cell; setup steps until data exists), gbRevCard (review QR + link `search.google.com/local/writereview?placeid=HAYAT_PID`; review count + rating typed by hand weekly -> settings/gbiz_log {w:{day:{n,r,at}}}), gbTodoCard(1) weekly jobs (settings/gbiz_todo.wk.{monday}.{id}, reset each Monday) and gbTodoCard(0) set-up-once jobs (settings/gbiz_todo.done.{id}), Instagram line linking to What moved sales.
- Worker cloudflare/traffic: rank(fs, PLACES_KEY, day, now, prev), step 5 of run(): once a day from 11:00, only when the PLACES_KEY secret is set and the run fetched no news / outlook; up to 3 tries. Google Places Text Search (New), field mask places.id ONLY (IDs may be stored; names / ratings may not), 6 words x 3 points = 18 requests a day -> gbiz_rank/{YYYY-MM} {d:{day:{"mandi@shop":{r (0 = not in first 20), n, top:[5 ids]}}}}, settings/gbiz_health {day, at, ok, n, tries, err}. Words / points / place id can be overridden in settings/gbiz {q, pts, pid}. Names of other places come from the app's own competitor list.
- NOT verified: a real Google call (no key - Majid must make it; never write keys for him), the Places price / free limit, the rank table with real data. Tested: worker mock (18 calls, rank found, 403 kept in health), page on the harness at phone width (5 cards, QR, tick, no overflow, no card errors).
- Asked the same day, planned not built: the app changing the Google profile and auto-posting (needs Google Business Profile API access, approved by Google per account), auto-saving callers as phone contacts, WhatsApp offers to customers and reading the restaurant WhatsApp from the app.

## v401 — Google & Insta page: post drafts · customer numbers to a contacts file
- gbPostCard / gbPosts: 2-3 ready Google posts (favourite main dish of the shown day from itemsOf, next festival within 10 days from calList, an evergreen travellers / family one); editable (GBZ.px keeps edits across redraws), Copy, link to business.google.com, "Posted this week" ticks the weekly job. Posting is BY HAND: a program may post only after Google approves Business Profile API access for the account (steps folded under the card). Not applied for yet.
- gbContCard / gbcData / gbcVcf / gbcSave: mobile numbers (10 digits, 6-9 first) from customer bills of the last 120 finished days + today + the website `customers` collection -> a .vcf made on the device ("Hayat <Name|Cust> <last 4>"), share sheet on phones, download elsewhere. settings/gbiz_contacts {upto, n, at} = last day already added (second tap confirms); later files hold only newer numbers.
- FOUND 5 Dec: VMENU bills carry NO customer phone (customer.phone is "" or null on every bill checked: 4 Dec, 3 Dec, 28 Nov, 10 Oct, 12 Sep) and `customers` has 6 website records. So the card is nearly empty until the cashier types numbers into VMENU's customer phone box or an Android call-log helper exists. v290's custStudy "phones on bills" therefore also has almost nothing to count.
- TRAP hit in v400: `git add -A` in this shared folder committed another session's half-done shop.js / app.css / kds.html and pushed them live for a few minutes (taken out by the next commit). ALWAYS `git add` named files only.
- Worker deploy (`npx.cmd wrangler deploy`) was refused by the session's safety check on 5 Dec: the v400 rank code is in the repo but NOT deployed; Majid must run it.
- Tested on the harness at phone width: drafts show, an edit survives a redraw, the numbers card reads 120 days and offers the file, no overflow, no card errors. Not tested: the file opening on a real phone, a festival draft (none within 10 days).

## v402 — sheet pictures cut into pages (sharp on WhatsApp)
- Majid, 5 Dec: "the why export image is not clear when shared on WhatsApp". Cause: cardPic made ONE picture of the whole sheet (720 x ~5,000+ px); WhatsApp shrinks the long side to about 1,600 px, so the words blurred.
- cardPic0: pixelRatio 3 when the canvas stays under ~14M px (else 2); when the card is taller than 1.9 x its width, picSplit(blob, marks, pr, bg) cuts it into pages <= 1.6 x width at the nearest gap between sections (marks = tops of the first three levels of children), each page stamped "2 / 5". Phones share all pages in one share sheet (navigator.share files[]); elsewhere the preview shows every page with "Save all n". Ordinary cards are one picture as before, now 3x.
- Tested on the harness (desktop pane, 375 px frame): Why sheet -> 5 pages of 1080 x 1185-1725, no card errors. NOT tested: the share sheet on a real phone, how WhatsApp shows them.

## v403 — captain app: a dish that is not on the menu can be added from the search
- Majid, 5 Dec: "if the dish is unavailable we shall allow them to create a new dish, assign category etc from the same view".
- Empty search in the captain app (sresHtml) now shows "＋ Add “<typed>” as a new dish" (data-a newdish) → newDishSheet: name (prefilled, title case, size word stripped), category (CATS + menu categories, guessed by catName), goes to Main kitchen / Juice counter / No ticket (VMENU kit names MAIN KITCHEN / JUICE KITCHEN / NO KOT, guessed by DR_SOFT / DR_JUICE), One price or Qtr · Half · Full. newDishSave: refuses no name, no price, a price over ₹20,000, or a name already on the menu; runTransaction appends {id m-<slug>-<4>, name, cat, kit, ch, new:true, by, at} to settings/pos_edits.add (same list as Admin → Menu "add dish", so a rebuild never drops it and every phone gets it via the existing onSnapshot), then the first size goes on the open table's order and ux 'newdish' is logged. Admin → Menu shows "🆕 added by <name> · <date>" so the office can check prices.
- Any signed-in role can add (waiter, captain, cashier, office) - Majid asked for staff to be able to. Hide it in Admin → Menu if a dish was wrong.
- Not done: the COUNTER (#/admin/pos in shop.js) - another session was editing shop.js at the time.
- Test: scratchpad t-newdish.js (9 checks, pretend store tests/day-sim-store-stub.js, phone 390 px): offer shown, prefilled, no-price warning, saved with category / sizes / new / by, on the order, found by search afterwards, no offer for an existing dish, no page errors.

## v404 — delivery autopilot (kitchen by itself, ready from the kitchen screen, grouped rider trips) · DELIVERY-SIM.bat
- Majid, 5 Dec: "simulate the delivery app… customer orders online, we accept, auto assign to kitchen, when kitchen done assign to delivery guy… fake gps… rush hour, multiple orders in the same locality so we group them… headful, 10x".
- NEW APP BEHAVIOUR (shop.js, kds.html, app.css). Office → Riders → "Delivery autopilot" card (dispatchCard, settings/dispatch via STORE.dispatchSettings / saveDispatchSettings): kitchen ON by default, assign OFF by default, group ON, km 1.5, wait 4 min, max 3 drops.
  - Kitchen by itself: Accept on a website order (not counter / captain, no kots yet) adds kotN 1, kitchenAt and one kots entry (by "online", lines with station = kotStation), so the KDS shows it with a "🌐 Online · 🛵 delivery · name" tag and the order id as its token. The print agent is NOT sent a job for it (screen only).
  - Ready: kds.html webReady() writes orders/{id}.readyAt when every station the order needs has a done ticket (webAllDone); Undo clears it while the order is still accepted and has no rider. Board card chip (kitchenChip): "In the kitchen" / "Ready".
  - Auto-assign (dispatchTick, office browser only, on store changes + every 5 s — it runs ONLY while an office board is open somewhere): ready orders within km of each other make one trip (max drops); a ready order waits up to `wait` min when a neighbour is still cooking ("Ready · waiting up to n min for X's order nearby"); a neighbour that turns ready while the rider is still loading (assigned, not on the way) joins that trip; else the next free rider (fewest deliveries today). Sets autoAt.
  - Trips: tripResequence(riderId) tags trip, tripSeq, tripN; drop order = least riding from the shop (bestDropOrder, every order tried, ≤ 6). Straight-line distance, not roads. Manual assigns (sheet, map popup) are re-sequenced too. Rider app: jobs sorted by stop, "Stop n of m", "On the way" moves the whole trip, "Next stop" button after a drop; STORE.ping copies the rider's position to his other on_way orders so every customer on the trip sees him. Customer page: "Packed and ready", "n drops before yours".
  - Fix found on the way: office / order map threw `_leaflet_pos` when rebuilt mid-zoom (AMAP / TMAP._animatingZoom=false before remove).
- TEST SCAFFOLDING (never runs in the app): tests/DELIVERY-SIM.bat → tests/delivery-sim.js + tests/delivery-sim-kitchen-stub.js. Six visible windows (customer phone, office board, office map, kitchen screen, two rider phones), each its own browser profile, joined to ONE pretend store held by the test (localStorage diffs → node → other windows; the kitchen gets a pretend Firestore). The server blanks projectId "h-menu" in index.html / config.js (stops if it cannot) and every Google / Firebase / WhatsApp request is refused and counted — the run checks the count of reached requests is 0. Clock 10× (SPEED), fake GPS along OpenStreetMap roads (router.project-osrm.org; two straight streets if it does not answer). Part 1 = one order through the real checkout; Part 2 = six orders (3 + 2 neighbours + 1 far). About 28 checks, exit 0 = green. Env SPEED, KEEP, HEADLESS=1, DEBUG=1.
- This PC: Playwright's own Chromium will not open a window (Windows "side-by-side configuration is incorrect"); the headless one works. The sim falls back to the installed Chrome, then Edge, with an empty profile.
- WARNING, not fixed: TEST.bat's counter / login / pos-flow suites do NOT blank the Firebase config; with internet on, their pages can connect to the live h-menu project. Run them with a preload that blocks googleapis / gstatic (see the session notes) or offline until they are fixed.
- Not tested: the real Firestore path (two real devices, real rules), real phones and real GPS, several kitchen tablets on different screens, an order edited after Accept, auto-assign with no office board open (it does nothing then), more than 2 riders, pickup orders through the autopilot, the print agent.

## v405 — maps no longer reset · delivery test bed in ONE window
- Majid, 5 Dec: "the map is resetting every second" (office map and customer tracking map) and the v404 sim's six windows froze his PC.
- Cause: every repaint rebuilt the map. drawAdminMap removed AMAP and built a new one on each office repaint (new order, status change, autopilot write, and the autopilot's 5-second "waiting n min" countdown repaint — 0.5 s in the sim); drawTrackMap rebuilt TMAP and called fitBounds on every order-page repaint. A zoom / drag in progress snapped back, tiles flashed, an open pin closed.
- Fix (shop.js): both maps are built ONCE and kept. A repaint draws an empty #admap / #trackmap; the live map's container (AMAP_BOX / TMAP_BOX) is put in its place (replaceChild) and invalidateSize'd. Office pins live in a layerGroup (ALAYER), keyed by id (OMARKS orders, RMARKS riders) and moved / re-iconed / popup-updated in place (amapPin; only when the html changed, so an open popup stays); heat clusters in ACLUS, rebuilt. The view is set only when the map is first built (saved AVIEW, else frameMap) or by ⌂ (frames AMAP_PTS). Customer map: rebuilt only for a different order (TMAP_ID); pins move in place (TDEST, TDOTS); it re-frames by itself (trackFollow: only when a pin leaves the view) until the person touches it (pointerdown / touch / wheel → TMAP_HAND), then never; new ⤢ button = show both again and follow. The 5-second countdown repaint is skipped on the map view (ADVIEW map).
- Test hooks: SHOP.mapView('admin'|'track') {lat,lng,z,id (_leaflet_id),on}; SHOP.mapZoom(which, dz) = a person's zoom.
- owner.html BOARD v403 → v405: v404 bumped sw.js but not BOARD, so the owner app kept showing "New version ready" (and could reload itself after coming back). Keep BOARD = the sw version every release.
- tests/delivery-sim.js now opens ONE browser window: the test bed page /__sim/bed (served by the sim) with six tiles (iframes). Each screen is served from its OWN port on 127.0.0.1, so each has its own localStorage / sessionStorage / sign-in; the bridge (exposeBinding __simPush with the source frame, broadcast to the other frames) still syncs the pretend store. Fake GPS = a navigator.geolocation stub per tile (window.__simGeo(lat,lng), driven by the test) — Playwright's setGeolocation is per context. Bed: Full screen (F), whole-bed − / + / Fit (0), Grid / Focus (one tile big, the rest in a column; Esc back), "Follow the story" (focus jumps to the tile being watched), per tile − / + / fit / ⤢, orange outline on the watched tile(s), yellow caption bar with the restaurant clock. Real mouse drags (rider slide) are turned into bed points (__bedPoint). Same fallbacks: Playwright Chromium → channel chrome → msedge; headful starts maximized; HEADLESS=1 uses a 1680×1000 viewport. SHOT=file.png saves pictures of the bed.
- New checks: one window / six ports, own storage per screen, bed zoom / fit / focus / grid, the customer's map keeps her zoom across order repaints, the office map keeps its zoom and is not rebuilt (same _leaflet_id) during the rush. 33 checks, ALL GREEN headless (twice), 0 requests to Google / Firebase.
- Repo suites, run with node_modules/offline-preload.js (git-ignored; adds --host-resolver-rules mapping *.googleapis.com, *.gstatic.com, *.firebaseio.com, *.firebaseapp.com, *.google.com to 127.0.0.1:9): `NODE_PATH=... node -r ./node_modules/offline-preload.js tests/counter.test.js`. counter (3 FAIL: order count / KOT delta / printed kitchen) and pos-flow (stops at a CANCEL ticket / Print bill / kitchens card, then times out on poscat from-the-sea) fail the SAME way on the v404 code without this change; login is flaky (one sign-in form check, a different one each run). Not fixed here — they need their own look.
- Not tested: the visible window on Majid's PC (the cloud cannot show a window), real phones touching the kept maps, a map left open for hours.

## v406 — WhatsApp / Call / Directions on the menu · new prices on the website · Google profile tidied
- Majid, 5 Dec: "people should be able to reach us on WhatsApp when they click on it", website number 82967 86116, hours 11:30 am – 12:30 am, website prices = the new menu design.
- viewLanding (shop.js): .pcontact strip right under the photo hero: WhatsApp (wa.me/918296786116, C().whatsappText) · Call (tel: on phones, shows the number elsewhere via .shownum) · Directions (Google Maps search with query_place_id ChIJ6e-dHwDLpzsRJqS5O3bgSV8). Styles in premium.css (3 columns, fits 375 px with the full number). Shown only when config.whatsapp is set.
- config.js: whatsapp 918296786116 (was 919844326842; celebrate.number and the delivery line unchanged), hours 11:30–00:30. index.html rebuilt (build.py).
- Firestore menus/non-ac-vse5 (the active website menu): 28 prices set from the new non-AC price list (Alfaham Mandi 195/390/780, Chicken Mandi 180/360/700, Mandi Rice 110/220/440, Meals 120, Broast 4/8 pcs 175/350 …). Old copy kept as menus/non-ac-old-5dec. NOTE: the till (VMENU) still bills Alfaham Mandi Qtr ₹205 and Chicken Mandi 190/370 — the printed menu and the till disagree.
- Google Business Profile (manual, in the browser): primary category Arab restaurant (Google has no "Mandi restaurant") + Restaurant + Seafood restaurant; Chinese restaurant pending; opens 11:30 daily; website = the menu site (a wa.me link is refused as a website); drive-through off, reservations not required. Wrong Irumbuzhi profile "Hayat Fish & mandi" marked permanently closed (pending at Google). Posting is turned off by Google (no email says why); support case 5-3829000041199 is the thread to reply on if something is refused. Review reply drafts: Claude outputs/google-review-replies-5dec.md (nothing posted).

## v407 — Instagram line on the menu's landing page
- viewLanding: .pcig under the WhatsApp / Call / Directions strip, "Follow us on Instagram @hayat_fish_n_mandi" (C().instagram, already set in config.js - the "placeholder" note under Still open is out of date). Reason: Google says the profile is "not eligible" for social links; the site linking to the account helps Google match them. Styles in premium.css. owner.html BOARD caught up to v407 (was v405).

## v408 — menu site found on Google search
- index.html head: title "Hayat Fish and Mandi — Mandi, Broast & Mangalapuram Fish Fry | Makkaraparamba, Perinthalmanna, Malappuram", meta description + og with the words people type (Google suggestions 5 Dec: "perinthalmanna mandi shop", "mandhi spot", "kuzhimandi", "alfaham mandi", "broasted chicken", "restaurants open now"), and a schema.org Restaurant JSON-LD block (same name / address / phone / hours as the Google profile, geo, areaServed, sameAs Instagram, keywords). NO prices and NO offers anywhere public (tourists pay list price; discounts are for locals only). Never "family restaurant"; the fish fry is the "Mangalapuram fish fry".

## v409 — What people search near us (Google & Insta page)
- sgCard() first on Insights → Google & Insta: Google search suggestions (suggestqueries.google.com, client=chrome, JSONP, no key) for SG_SEEDS (mandi / mandhi / kuzhimandi / broast / alfaham / fish fry / shawarma / restaurant × Perinthalmanna / Malappuram / Makkaraparamba, + near me / open now), read FROM THE PHONE (Google answers by where the phone is). Saved once a business day in search_sug/{day} {at, q:{seed:[up to 20]}}; "↻ Ask Google again now" overwrites today. Red = other mandi places (SG_RIV nahdi / midway / majlis / soofi / albaik / zaatar), green = Hayat, 🆕 = not seen in the last 14 saved days, "Words people add" = words in 2+ suggestions. Google Trends blocks programs: link only.
- First read 5 Dec: Hayat in no suggestion; Nahdi / Midway / Majlis / Soofi mandi Perinthalmanna are; people add shop, kuzhimanthi, contact number, menu, crispy, price.
- Google & Insta advice text cleaned to Majid's rules: no "family restaurant", no prices / discounts on Google, Mangalapuram fish fry, Broast, kuzhimandi.

## v410 — Telegram alerts: new bills, add-ons, voids, online orders (app closed)
- Majid, 5 Dec: the in-app banners (v246 / v254) only work while the owner app is open; he wants them on Telegram.
- cloudflare/traffic/telegram.js tg() + worker.js tgRun(): a SECOND cron on hayat-traffic ("* * * * *", wrangler.jsonc; scheduled() routes by ev.cron, so each cron is its own invocation with its own free-plan budget: 10 ms CPU, 50 requests). Nothing runs until the Worker secret TG_TOKEN exists (Majid sets it: `npx.cmd wrangler secret put TG_TOKEN`; never write it for him).
- Chat: with no settings/telegram.chat the Worker calls getUpdates, takes the last PRIVATE chat that wrote to the bot, saves settings/telegram {chat, chatName, on:true, kinds} and replies "✅ Hayat alerts connected". Whoever messages the bot first is connected — Majid should do it right after making the bot.
- Each minute: one batchGet (settings/telegram + settings/tg_state), one batchGet of vm_daylog/{business day} with a FIELD MASK records.k1..k(M+20).ver / .updated (keys are "k"+KOT number; checked on 4 Dec: all 109). Whole day ≈ 14 KB instead of ~840 KB pretty-printed (a full parse took 6–13 ms on the PC = over the 10 ms free CPU). When count > keys found, one more scan up to M+300. Bills whose ver changed are read in full (mask records.kN). Then runQuery orders where at > webAt (select a few fields; source counter / captain / sim / pos left out; "ticket" = 📞 call-me request).
- Rules = owner alCheck: new key with ₹ > 0 (₹0 KOT waits, `w`); edits[] longer = ✂ void; kots up or a dish qty up AND total up = ➕ add-on; status void/cancelled never add-on. kindOf() = owner prep + isStaff WITHOUT the floor plan's staff names (dm/hd note = delivery). Staff food off by default (kinds.staff).
- ≤ 5 events = one message each ("🧾 New · Table A4 · Ac · ₹780 / Alfaham Mandi Full ×1 / KOT 3 · Viva"); more = ONE "📋 n updates" list. Telegram 429 / 5xx with nothing sent → state not saved, the next minute retries. First run of a business day (or first ever) = silent baseline; on:false still moves the state (no flood when turned back on).
- settings/tg_state {day, M, r:{kN:{v,e,k,s,q,w}}, webAt, hAt} (~15 KB at 220 bills); settings/tg_health {at, ok, sent, ev, err, day, chatName} when something was sent / failed, else every 30 min.
- Owner app: More → "📨 Telegram alerts" (tgSheet, page-wide click listener because the morning screen does not run the wiring): connected name, last check + error, Send alerts on/off, kinds, 🔔 Send a test (settings/telegram.test → the Worker sends and clears it), set-up steps.
- Delay: shop PC sync (~1 min) + cron (≤1 min).
- Tests: session scratchpad t-tg.mjs (29: no token = no requests, connect via getUpdates, baseline, quiet minute 4 requests, new bill, ₹0 KOT waits, add-on, void, staff off/on, delivery by note, 7 at once = one list, 429 retried once, website order + counter order skipped, off/on no flood, test button, bill beyond the scan window, new day baseline, 220 bills = 8 requests, cron routing). Real Firestore probe (read-only, 4 Dec): masked scan 13.5 KB, two bills 3.9 KB, orders runQuery OK. NOT tested: a real bot / token, a real deploy (cron count on the free account: limit 5 per account — BoardReady's worker may use some).

## v415 — next customer re-tuned on every day
- Replay of every day 14 Jul – 4 Dec from the export (bills.csv: customer bills, pre-bookings out, ordered minute), every 10 min, each day only from days before it; tuned on 62 days, checked on 61 unseen days (scratchpad nc/nc.py, grid.py, amt.py, agg.py).
- ncRate (NC_P): 8 same weekdays (was 6), each bill spread ±45 min (was ±10), half-mixed with the last 14 open days (ncDays) scaled to the weekday's level; channel read over the next 60 min (was 15). Unseen days: wait within ±5 min 65.1 → 66.5%, ±3 min 50.7 → 52.6%, channel 57.3 → 59.2%.
- Limits measured: a model that KNEW the day's real arrival rate (cheating) reaches only 68.5% within ±5 min and 67% channel — the rest is chance. Always guessing dine-in = 56.7%. By how busy: said "≤4 min" → 85% within ±5 min, "5–10 min" 63%, "over 10 min" 28%.
- Amount: one bill within ±15% of any guess ~12–14% (even knowing the true channel 19%); next 30 / 60 min ₹ within 15% only 16 / 21%. Majid's 10–15% amount target is not reachable per bill or per hour; the card says so.
- Tested and rejected (no gain on unseen days): heavier / lighter pace weight, last 30–90 min pace, self-exciting bump after an arrival, today's own channel mix, "last channel repeats".
- ncBack also reports busy / quiet hit rates; the card prints them.

## v416 — 📣 Pushes log (Sales + Dishes & trends)
- Majid's 27 Nov wishlist: log every WhatsApp status / Insta reel / outdoor board / offer / influencer / other push for ONE dish or dish group, a channel and dates; the app shows whether that dish moved.
- Stored as office events in settings/events (same store as the Forecast lab / Offer check) with extra fields push:1, tg ('g:Group' | 'd:DISH'), ch (all | dine | counter | delivery), d1 (end; empty = still running). New LAB_KINDS / EV_IC: status 💬 WhatsApp status, influencer 🤳.
- pushRes(e): push days = finished open days d..min(d1, yesterday); Before = for each push day the same weekday −7 / −14 (outside the push); plates a day, plates per 100 bills of that channel, ₹ a day, whole-shop bills a day; first 3 days shown apart (vs the same Before). Verdict: per 100 AND plates ≥ +15% = ▲ worked; plates ≥ +15% but per 100 not = whole shop was busier; per 100 ≤ −10% = ▼ dropped; < 3 days = early read; both sides < 2 plates a day = too few to tell. A push starting today counts from tomorrow morning.
- pushCard(): "＋ Add a push" fold (kind, dish group select or dish from the last 7 days, channel chips, from / to, note), last 90 days newest first, "📈 Open in Offer check" (sets OF.a/b, OF.s=[tg,'x:bills'], OF.ch), remove = second tap. One set of delegated document listeners (data-pu / data-puf); form text kept in PU across live redraws. Placed after Dish groups today on Sales (both layouts) and first on Dishes & trends.
- Test (session harness, real data): Broast offer 28 Nov – 2 Dec → plates 6.2 → 8 a day (+29%), per 100 bills +19%, shop bills +8% → ▲ worked; Offer check shows the same 6.2 → 8. Phone 375 px fits. Writes are dropped on the harness, so a real save to settings/events was not tested.

## v417 — UI audit step 1: quick fixes
- UI audit (6 Dec, owner_ux 22 Nov – 5 Dec + screenshots at 390 / 1440 px): plan = 1 quick fixes · 2 laptop grid layout · 3 card redesign (number → verdict → chart → ⓘ, one "Compare with", ⋯ menu, colour only for channel + good/bad) · 4 daily brief · 5 staff apps with real sign-in. This release is step 1.
- Kitchen screen (kds.html webOpen): an order whose newest KOT is over 12 h old is skipped. The orders / trial_orders listeners fix their 12 h cutoff when they start, so a screen left open for days showed 54-day-old trial tickets (live settings/captain had trial + kdsTrial ON on 6 Dec). Feed pill: between 00:45 and 10:30 IST an idle shop PC shows "● closed · opens 11:30", not the red warning.
- Closed mode (owner.html): afterClose() = today, 15 min past closeMin; shopShut() = that or before business minute 330 (10:30). Top-bar pills say "closed · last change hh:mm" / "shop PC off · closed" (not red). Next customer, Demand ahead and the "Nothing more expected" line are hidden after closing; the outlook card opens on Tomorrow after closing unless a tab was picked this visit (OUTPICK).
- News card: headlines of the same kind sharing 3+ real words (or half their words, ≥2) are ONE story; the best-ranked report leads with "n more reports on this"; 3 stories shown, "All n stories" for the rest (5 Dec: 138 items → 63 stories, 7 of the first 8 rows were one Kerala Blasters match).
- "Usual =" chip row (8 chips, ran off the phone) → one "Compare with" dropdown (select[data-cmpsel]) with "nothing (hide the usual line)" = OV.avg false.
- Item-wise table: class itw nostack (fitTables skips nostack); on phones # / Category / Bills hidden, one compact row per dish (was a stacked label/value block, ~150 px a dish). Needs `.card .scroll table.itw` to beat `.card .scroll table{min-width:max-content}`.
- Footer: "shop PC sends changes every minute · app vNNN" (was "board").
- Tested on the session harness (real 5 Dec data, after closing): phone + laptop, Live / Sales / Dishes / Insights, 0 card errors, 0 page errors; dropdown both ways + off; item table 352 px in a 352 px card; kitchen screen 0 stale tickets. Repo Playwright suites not run (shop.js unchanged). Not seen during open hours yet.

## v418 — laptop layout: Live and Sales in two columns (UI audit step 2)
- From 1100 px wide, body.pgday (day view, full layout, Live or Sales) makes every #main .grid two columns with grid-auto-flow dense and align-items start; .wide cards drop to one column, so cards pair up: Sales by hour | Running total, Trending | Dish groups today, Pushes | Discounts; Live: News | last-order boxes, prep | riders… Full row kept only for nested grids / folds (.grid, .moreg), Sales trend (stCard), Tables (floor), the outlook strip + its card (.tmr), dsOpen, bills. New global rule .grid>.grid{grid-column:1/-1} (a fold's inner grid used to sit in one 454 px column on laptops).
- Sales at 1440 px: 5,944 → 4,607 px tall. Phone (< 1100) unchanged; Dishes / Insights / period views unchanged. A new card on Live or Sales is half width on laptops unless added to the full-row list in the v418 CSS block.

## v419 — phone card frame (UI audit step 3, part 1; Majid: "most important to me is mobile view")
- cardFrame() (run from ordBadge after every draw, phones ≤ 640 px only): each #main .card>h2 keeps its title on one line; its icons (.cardpic 🖼, .sh 📤, .slbtn ⏱ / 📅) MOVE into a ⋯ menu (.ckmore button + .ckm list with labels: Picture · save or copy, Share on WhatsApp, Time slider, Sales by hour day by day) — the same nodes, so their click handlers still work. The h2 hint (.n) sits on its own small line under the title. One capture click listener opens / closes the menu (a tap anywhere closes it).
- CF_OPT folds the controls of the chart cards into one line, details.copt "⚙ Compare with <choice>" (hourly: .cmpchips .cmpdays .ovs; runLine / chRun: .cmpchips .cmpdays) and "⚙ Showing All · This month · change" (stCard: .trchips). Open state per card in CFO (kept across redraws until reload). The ₹ | Bills switch, the Total | Breakup | Both switch and the Trending chips stay visible.
- Phone styles: takeaway lines (.card .take) are plain lines with a thin left rule (were grey boxes); Sales trend boxes 3 across, smaller; chart legends (.ptkey) wrap (also on laptops — the Sales trend legend broke into narrow columns).
- PIC_OUT leaves .ckmore / .ckm / .copt>summary out of card pictures.
- Laptop unchanged (no ⋯, no folds).

## v420 — no more page drift while reading · Sales trend series back on phones
- Majid, 9 Dec: "the page auto scrolls… I am over sales trend and it pushes the scroll down, many locations"; Sales trend on the phone showed no All / Dine / CO / Delivery / Dine lunch / Dine dinner choice.
- Cause 1: v419's cardFrame() ran from ordBadge (setTimeout) AFTER render had restored the reading place, so folding the controls shrank cards above and the page jumped. Now cardFrame() runs inside renderNow before OwnerUX.after / anchorSet.
- Cause 2: anchorGet() pinned the first card whose TOP was on screen - while reading a tall chart (top above the screen) it pinned the card BELOW it, so every redraw pushed the page down. Now it pins the card under the reading line (a third down the screen), keeping its offset; fallback = first card with its top on screen.
- Sales trend: series and range rows always visible (stCard left CF_OPT); on phones they are single sideways-scrolling chip rows (.trchips.strow); labels "All sales" / "CO"; title says the series ("📈 Sales trend · Dine dinner"). Phone month boxes 3 across (.card .stbox).
- Tests (scratchpad audit): jump2 (svg top steady over 5 redraws, was drifting −600 px), jump3 (card under the reading line steady at many scroll positions, Sales + Live, 390 and 1440 px), st420 (each series chip changes title + boxes, no overflow at 390 px).

## v421 — Dishes page on phones (UI audit step 3, part 2)
- Top dishes legend: the phone rule `.topit .tpq{grid-area:q}` (meant for the ranked rows) also hit the legend's plate count and pushed it onto its own line, and names were cut ("KING FISH MA…"). Now `.topit .tpr .tpq` only; on phones legend names wrap, one row per dish.
- Dishes by group (catCard): the bars never had a colour anywhere (--tp1… was defined only on .topit) → the palette now covers .catc too. Phones: name + ₹ + "% · sold" on one line, bar full width under it.
- Food cost per dish (table.fcd nostack): one compact row per dish on phones (Price and Fixed share hidden, .m); was a stacked label/value block per dish. Profit after fixed costs (table.prf nostack, display:table forced): two columns, the source ("this month so far ÷ 9 days") as a small line under the label (laptop too).
- Page title "Dishes" (was "Items"); "Dish by dish" card (was "Item-wise"), search "Search dish or group…".
- Coming up: on the same day, school exams / holidays come before the Sabarimala season (Majid: school matters more).
- Tests (scratchpad audit): s421 (Live / Sales / Dishes at 390 and 1440, no overflow, 0 card / page errors; Dishes 5,162 → 4,800 px), jump3 bad 0 at 390 + 1440, st420 green. Live cards during service (Tables, Next customer, last order) NOT re-checked: the harness had no open day.

## v422 — Live on phones during service · betting pages out of the news
- Checked Live as a real evening: test copy of 8 Dec with Playwright's clock at 20:05 and every bill made after 20:05 cut from the day log (settled after 20:05 → open again) - scratchpad audit/live421.js. Without the cut, bills "from the future" made the app think the shop had closed and hid Next customer / Demand ahead.
- Live strip (phones): one row - ₹ left, bills / ±% / by closing in the middle, a › on the right (was a second line just for "Sales ›"); 91 → 61 px.
- Next customer (phones): the wait gets its own row with "most likely around" beside it, Most likely + About side by side; "rush hour" stays small and orange (it was a 22 px block line).
- News: NEWS_BET drops betting / odds / fantasy pages ("Handicap & Odds Prediction", "Correct Score & Betting Tips", Dream11) when the news loads - they showed as Kerala Blasters match news.
- Tests: live421 at 390 + 1440 (no overflow, 0 card / page errors), jump3 bad 0.

## v423 — Around us on the bottom bar (competitors, Google, Insta up front)
- Majid, 12 Dec: "Competitor page is hidden too down insight and even the Google trend and Insta" - wants the remote traffic view built around them. He picked a bottom bar tab.
- dock(): full day view = Live · Around · Sales · Dishes · Insights · More (6). #dockTabs is now grid-auto-flow:column (any count) instead of repeat(5). swipeTab day list has 'around' after 'floor'. Period and simple views unchanged.
- aroundPage() (TAB 'around', in NODOC_OK, PG_N): Competitors Right now + Busiest 7 days → Google (sgCard, rkCard, gbRankCard) → Instagram (instaCard with weeksData(60)) → Us vs them + crowd signals → "Read places · setup" fold. compPage(true) returns its parts {now,est,cmp,sg,setup}; the loading / no-readings states still come back as a string.
- compPage (Insights → Competitors) also leads with the readings now; compPhone (tap-to-read list + one-time setup) and Places read sit in moreG('cmpSetup', shut by default).
- Every TAB==='comp' / 'gbiz' render trigger and compWire / gbWire also accept 'around'. No new Firestore reads: same loaders, same documents.
- Test: jsdom on a served test copy with a hook into the page IIFE (scratch, not in the repo), sample crowd data for 3 days, FB=null, fetch stubbed, at 390 and 1440 width: card order as above, Hayat row highlighted, setup fold shut and holding the reader list, bar shows 6 tabs with Around on, swipe Live → Around, 0 card errors, 0 page errors, no card overflow. Not run: a real browser (no Chromium here), dark theme, the repo Playwright suites, live Firebase data.

## v424 — "Places read": the add form no longer looks like a required step
- Majid, 12 Dec: "That ui is asking google place id ... add yourself". Every place in collector/places.mjs (Hayat, Dosa Land, Miya Miya, HAJISFOODPARK, Heaven Dine and the rest) already carries its place id; the Name / Area / place id form is only for adding a NEW place. It now sits in a shut "＋ Add a new place" fold, and the note says no typing is needed. Miya Miya's id points at a Chattipparamb / Mundiyanthara listing - may be a different branch; unconfirmed.
- Test: same jsdom harness at 390 + 1440: form inside a shut fold, 0 card / page errors, no overflow.

## v425 — Past busyness on Around (old Busy Board history)
- Majid (12 Dec): "we had some historical data, why can't we check them on the UI". The old collector (repo personal-majid/scrap_any, worker "busyboard" on the majid-develop-fast Cloudflare account, D1 db busyboard) saved hourly Google busyness per place. Its GET /api/hist?kind=b&months=12 is public (CORS *, no key; rows t,p,a,k,n,u,l, t = IST 'YYYY-MM-DD HH:MM:SS').
- bbhLoad(force) fetches it at most every 6 h; bbhSum() keeps only a summary {first,last,n,live,P:{name:{a,k,c:{'dow_hour':[sum,count]}}}} in localStorage 'hayat-bbh' (~6 KB for 40 days x 4 places). On error it keeps showing the last copy on the phone.
- bbhCard() on Around, right after Right now / Busiest 7 days: weekday chips (All days, Sun..Sat), table place x hour (avg busy, light orange tint), Hayat first (name matches /hayat/i), food places only (kind spot/shop = crowd signals, left out), Hayat's busiest hour, day and rank, "No new readings since …" when the last reading is over 3 days old. Chips wired in gbWire.
- Tested with jsdom on sample rows only (390 and 1440 width, 0 card errors, 0 overflow, 500 answer handled). The real D1 rows were NOT read: how far back they go shows in the card once live.

## v426 — Owner pro: Sales yardstick, big-bill lab, dish analysis, merges and costs
- Majid, 15 Dec: full owner-page review; pick the Sales comparison himself; big bills over days / dishes / patterns with ideas to turn normal bills into big ones; Sales by hour + running total higher up; Top dishes pie badly drawn; merge dish sizes / prices (King fish 350/450/500/550, Alfaham, Mandi quarter/half/full); dish lookup and analysis over a day, range or till date; channels (dine lunch, dine dinner, counter, delivery); profitable but slow dishes; set material cost.
- Sales top card: cmpStrip() under the big number shows every yardstick by now (last 4 / 8 same weekdays, similar days, last 28 days, estimate...) as chips; a tap sets CMPSEL (localStorage hayat-cmpsel) and the pill follows; the strip lists which days went in. New keys wd8 and d28 in weekdayAvgK(). Similar days never pick the day itself any more (it showed ▲ 0%).
- Sales order (owner-ux FIX): Sales by hour → running total → Big bills → trend now → Sales trend. Big bills left the Live/Sales KPI strip; bigBillsCard() has a link into the lab.
- Dishes page = itemsPage(): sticky sub-tabs (ITAB, hayat-itab) Day · Analyse · By channel · Menu profit · Big bills · Merge & costs, one shared range row (RG, hayat-rg: this day, 7, 14, 28, 56, 90 days, month to date, till date, custom from–to). Range days load with dgLoad (concurrency 4).
  - Analyse (labPage): compare up to 6 dishes at level dish (sizes merged) / each size / dish type / ingredient, ₹ or plates, lookup box, sortable table with trend %, line chart per day, size mix.
  - By channel (chPage): DL dine lunch (<16:00), DD dine dinner, CO counter, DE delivery; channel index = dish share in channel ÷ shop share; best / worst per channel with action lines.
  - Menu profit (profitPage): Kasavana-Smith menu engineering (Stars, Plowhorses, Puzzles, Dogs) on cost from settings/costing; "profitable but slow" list; scatter chart.
  - Big bills (bbPage, BB hayat-bb: ₹1,500 / 2,000 / 3,000 / top 10%): per day chart, where and when, dishes with lift in big bills, near-big bills, half→full size-up, companion gaps → top ₹ ideas (drinks never anchors).
  - Merge & costs (mergePage): merge groups saved to settings/dish_merge {g:{Group:[BASE names]},at,by} (whole doc), suggested groups (dmBase strips sizes, trailing prices, spelling), per-dish full-plate cost saved to settings/costing.full (merge:true; empty = deleteField).
- dishName keeps the trimmed name (KING FISH 450 rows were split). Top dishes: pie replaced by a Pareto share strip + "N dishes make 80%"; chips Sizes merged / Each size (hayat-tpm); phone rows on a 3-line grid. Dishes by group uses dgFam (same groups as Insights).
- Tests (harness outside the repo, live Firestore reads, writes dropped): t-pro (every Dishes sub-page, 390 + 1440, 28 days and till date / 156 days, no overflow), t-flow (19 taps incl. merge + cost writes only to settings/dish_merge and settings/costing), t-survey (all tabs 390 + 1440), t-past (past day, dark theme, simple view). 0 page / card errors. See HANDOVER-hayat-menu-cloud-master.md.

## v427 — Hayat Phones: shop-phone log (calls, missed calls, call-backs, SMS, WhatsApp, table talk)
- Majid, 15 Dec: he is not always at the hotel; customers say nobody picks the phone. Phones: 1 cashier, 2 delivery-order, 3 dining area. Dining phones: record table talk while VMENU is open, turn it into text, check pitch / upselling / language (customers Malayali, waiters from Manipur). Trial: keep some audio, then text only.
- PRIVATE store, NOT Firestore (rules are open): Worker hayat-phones (cloudflare/phones, deployed 15 Dec) with D1 "hayat-phones" (calls, sms, notes, talk, devices, owners, pair) + KV "hayat-phones-audio" (clips, 7-day expiry) + Workers AI Whisper large-v3-turbo (initial prompt lists our dish words; vad_filter). Cap 240 min of talk a day (free AI limit). Tokens: owner = "Make this browser the owner" (works only while no owner exists; I did NOT claim it) or an owner invite code; phone = 6-digit pair code from phones.html (15 min, one use). No secrets to set.
- phones-app/ (Java, minSdk 26, no libraries) built by .github/workflows/phones-apk.yml (no setup-android step — that is what broke rider-apk) and published to release phones-latest: https://github.com/personal-majid/hayat-menu/releases/download/phones-latest/hayat-phones.apk. Sideloaded: Android 13+ needs App info → ⋮ → Allow restricted settings for call log / SMS / notification access.
  - PhoneService (foreground, specialUse|microphone, visible notification): call log + SMS by _id (first run 3 days back), contact name via PhoneLookup (Google contacts sync there), sends within seconds (ContentObservers) and every 2 min; heartbeat hb (permissions, battery, waiting, errors, launcher app list every 6 h).
  - NoteListener: every notification (WhatsApp / WA Business messages and missed WA calls) → app, title, text. Group summaries and ongoing ones skipped.
  - Dining: UsageStats foreground app every 3 s; rec 'app' records while cfg.app is on screen (+30 s), 'on' always; AudioRecord 16 kHz mono, 30-s pieces, kept only with ≥4 s of voice (RMS > 500), WAV → /talk. Android only gives the mic after the app was on screen (after a reboot: open it once; the notification says so).
- phones.html (own page, linked from owner More "📞 Phones" and the Hub): Today (came in / answered / not picked % / NEVER called back = no later connected call with the same last-10 digits on ANY shop phone / called back late > 15 min / by hour / by phone), Calls (+ number history), WhatsApp & alerts (grouped by chat), SMS, Table talk (language share, text, ▶ kept audio, minutes used), Phones & setup (pair codes, health ticks, recording mode + app, keep audio 7 days, rename, remove, owner invite, consent note). `?api=` override only on localhost.
- Tests: scratchpad t-phones.mjs (20, local wrangler dev: claim once, wrong tokens refused, pair once, upload, duplicates, app list kept, number history, recording setting reaches the phone, owner invite, removed phone refused); real Whisper via local dev on a TTS WAV ("alfaham mundi" — Malayalam dish words are misspelt); page at 375 px. NOT tested: the APK on a real phone (built on GitHub only), WhatsApp on a real phone, Malayalam / Manipuri speech, battery life, Samsung/Xiaomi killing the service.

## v428 — Phones: missed-call Telegram alert · remote ping & file pull · harder to remove
- Majid, 15 Dec: track calls when he is away; add a dashboard; owner should ping / fetch files from a phone; a background process that survives restart and cannot be uninstalled.
- MISSED-CALL ALERT: hayat-phones exports a named entrypoint `Calls` (missedPending / missedDone): a missed/cut call 10–60 min old with no later connected call (out, or in with talk time) to the same last-10 digits on ANY shop phone, once per number a business day (KV tga:{day}). hayat-traffic's 1-minute Telegram cron (tgCalls) reads it over a service binding (PHONES) and sends to the same chat as bills/voids; kind 'calls' (owner More → Telegram alerts, default on). Needs the existing TG_TOKEN. Service binding added to cloudflare/traffic/wrangler.jsonc.
- REMOTE CONTROL: cmds table + /owner/cmd (queue) + /owner/cmds (list) + /file (phone uploads a fetched file to KV 'file/<cid>', 7-day expiry) + /owner/file (owner downloads). /up hands the phone its queued commands and takes text results back. Commands: ping, info, redump (re-send last 3 days), files (list a folder), get (pull a file ≤24 MB). phones.html "Remote" tab: pick a phone, buttons, a file browser (tap folder → list, Pull → download with the owner token via fetch+objectURL), recent commands with answers. Delivered on the phone's next check-in (~1–2 min).
- Android (phones-app): Cmd.java runs commands; file list/fetch needs MANAGE_EXTERNAL_STORAGE ("All files access", opened from setup) — reaches shared storage incl. WhatsApp media, NOT other apps' private folders or system files without root. Admin.java = DeviceAdminReceiver (res/xml/admin.xml, watch-login only) so Android blocks uninstall and blocks turning admin off without the screen lock ("Block uninstall" / "Allow uninstall again" on setup). PhoneService: onDestroy + onTaskRemoved schedule an AlarmManager restart (8 s / 3 s); BootReceiver already restarts after reboot. HONEST LIMIT (told Majid): truly un-uninstallable needs Device Owner (adb + factory reset); device admin is the strongest without wiping, and a user with the screen lock can still remove it.
- Tests (scratchpad, local wrangler dev + Node sqlite): t-missed.mjs (3: unreturned numbers only, merges phones + rings, not repeated once sent), t-cmd.mjs (9: queue → deliver → answer → file upload → owner download exact bytes → 404 → token needed); Remote tab driven in the browser (ping shows "waiting", folder nav queues, no JS errors). Dashboard = the existing phones.html Today/Calls/WhatsApp/SMS. NOT tested: APK on a real phone, device-admin block, All-files access, real WhatsApp, Samsung/Xiaomi killing the service.

## v429 — Telegram alerts once an hour · "Check now"
- Majid, 15 Dec: not every minute — once an hour, or when he pulls from the app. hayat-traffic crons are now "*/15 * * * *" (traffic) and TG_CRON "2,17,32,47 * * * *": every run sends missed shop-phone calls (tgCalls, window 10–60 min, so it needs a run at least every 15 min), only the run at minute 2 UTC (= :32 IST) checks bills / add-ons / voids / online orders. More than 5 in that hour = one "📋 n updates since the last check" list.
- POST https://hayat-traffic.majidkhn.workers.dev/tg (tgPull; CORS = AI_ORIGINS + any localhost port; at most one run per 20 s per Worker copy) = check now. Owner More → 📨 Telegram alerts: "🔄 Check now" (also connects the bot the first time), "🔔 Send a test" saves test:true then checks at once.
- Deployed 15 Dec (version eb3044c9). TG_TOKEN still not set — Majid runs `npx.cmd wrangler secret put TG_TOKEN` himself.

## v430 — 📞 Shop phones on Live
- Majid, 15 Dec: "each shop phone listed on the owner app". shpCard() on Live (both layouts, after Tables): reads hayat-phones /owner/devices + /owner/data for the shown business day with the owner token phones.html keeps in this browser (localStorage hayat-phones-own, same site). Per phone: green on / red quiet (no check-in for 15 min), last seen, battery, settings off (calls, sms, contacts, notes, files, admin; dining + mic, usage), calls in / answered / not picked, 🔴 never called back (no later connected call to that number on ANY phone; one per number). Totals line; rows open phones.html. No token on this browser = one line "open 📞 Phones once and sign in". Refreshed at most every 2 min (SHP). Colour kind = floor.
- Tested on the harness with a stubbed phones API (3 phones, 6 calls): numbers right, 375 px no overflow, 0 card errors. Not tested with the real Worker / a real owner token.

## v431 — phone app: download from the owner app · in-app keep-alive guide · update check · fixed signing (when the secret exists)
- Majid, 15 Dec: download the APK from the owner app; clear steps ON the phone for battery and how the service runs; updates on the phones. He also said "2 APKs, cashier and order-taking" — there is ONE Hayat Phones APK; the pairing code's role decides (cashier / delivery = order-taking / dining). The other APK in the repo is the rider app.
- Owner Live → 📞 Shop phones: "⬇ Get the phone app" fold (shpGet): Download APK, ▦ QR to scan with the shop phone (assets/qr.js), Copy link, install + pairing + battery + update steps. Per phone row: app version (hb.vn), "⬆ update waiting" (hb.upd > hb.ver), "battery not unrestricted" (hb.bopt false).
- phones-app: Upd.java reads releases/download/phones-latest/phones-version.json {code, name, at, notes} at most every 6 h (from sync) or on "Check for an update"; notification adds "⬆ update ready: open the app"; screen shows the version, a green update box with Download (opens the APK URL in the browser) and 3 steps. hb now sends ver (versionCode), vn, upd, bopt. "📖 How this app runs · keep it alive" guide: how the service runs (grey notification = running, sends within seconds + every 2 min, restarts after reboot / swipe), battery row, brand steps for Samsung, Xiaomi/Redmi/POCO (Autostart screen), Vivo/iQOO, OPPO/Realme/OnePlus, Motorola/Google/Nokia, others; data saver, no Force stop.
- Build: versionCode = run number + 100 (APP_CODE), versionName 1.<code>; workflow writes phones-version.json next to the APK. Signing: GitHub secrets PHONES_KS (base64 PKCS12, alias hayat) + PHONES_KS_PASS → every build signed with ONE key so updates install over the old app. Without the secrets each build gets GitHub's throw-away debug key and Android refuses the update ("App not installed") — the old app must be removed first (and device admin turned off in the app before that).
- Not tested: the Java build compiles only on GitHub (no Java on the PC); the guide on real Samsung / Xiaomi / Vivo phones; the brand Autostart screens (names change between versions; falls back to App info).

## v432 — phones: owner pushes app updates · 🤖 robot (see the screen, tap, swipe, type)
- Majid, 15 Dec: push updates from here, run as a service, "access to the phone like a robot at times". Signing key made 15 Dec: GitHub secrets PHONES_KS + PHONES_KS_PASS (PKCS12, alias hayat); backup copy + password in C:\Users\user\Documents\Hayat-keys (outside the repo, never commit). Every build since 1.105 is signed with it; phones with an older APK must remove it once (turn off "Block uninstall" in the app first).
- Update: 📞 Phones → Remote → "⬆ Update the app" queues cmd update → Upd.install(): downloads the release APK, PackageInstaller session (Android 12+: USER_ACTION_NOT_REQUIRED — silent once the app installed itself one time; before that Android shows its Update screen, which the robot can tap). Needs "Install unknown apps" for Hayat Phones (setup row "Install its own updates"). InstallReceiver opens Android's confirm screen; result in hb.updMsg. MY_PACKAGE_REPLACED restarts the service.
- Robot = Robot.java AccessibilityService (res/xml/robot.xml: gestures, window content, screenshots; turned on by hand in Accessibility, restricted-settings step on sideloaded Android 13+). Commands shot / tap x,y / hold x,y / swipe x1,y1,x2,y2,ms / key wake|back|home|recents|notifications|lock / type text / open package: each does the action, waits ~1 s, takes a screenshot (Android 11+, 540 px JPEG) and uploads it via /file with meta {fn screen.jpg, w, h (real px), did}. Cannot pass a PIN / pattern lock.
- Speed: hayat-phones /owner/cmd sets kv fast:<dev> = now + 5 min; /up answers fast:true → the phone checks in every 6 s (PhoneService.fastFor) instead of every 2 min. So the FIRST command waits up to 2 min, then ~6 s each.
- phones.html Remote: robotCard (status, 📸 Show the screen, key buttons, type box, live picture: tap = tap, drag = swipe, hold 0.8 s = long press; coordinates from getBoundingClientRect at pointerdown × real width), shotLoad (latest screen.jpg blob via /owner/file), 3-s polling for 5 min after an action; Update button with current version and last result.
- Tested: local wrangler dev + the harness page (fast flag after a command, screenshot shown, tap at 50%/25% → 540,598 on a 1080×2400 screen, swipe 80%→20% → 1913→478). NOT tested on a real phone: accessibility gestures, screenshots, self-update, the brand guide. Deployed hayat-phones 15 Dec (3f3c531c).

## v433 — install link in More · phone app set-up wizard
- Owner More → "📲 Install phone app" = the release APK link (SHP_APK), next to 📞 Phones.
- Hayat Phones: right after pairing (and from "▶ Set up everything, step by step" while anything is missing) the app opens each thing Android must allow, one after another, with a toast saying what to tap: runtime permissions in one go (call log, SMS, contacts, notifications, mic on dining) → notification access → battery (ignore optimisations) → install unknown apps (for pushed updates) → accessibility (robot) → all files → usage access (dining) → device admin. Coming back to the app (onResume) moves to the next. Each step is tried at most twice; on Android 13+ the second try of notification access / accessibility opens App info for ⋮ → Allow restricted settings. Ends with "✅ All set" or "tap the lines still not ticked". Not tested on a real phone.

## v434 — the phone app is on the Hayat site itself (apk.html, no sign-in)
- Majid, 15 Dec: GitHub links are hard from a phone that is not signed in; "download apk in codebase and allow to install". The APK now lives in the repo: apk/hayat-phones.apk + apk/phones-version.json, served by GitHub Pages (https://personal-majid.github.io/hayat-menu/apk/hayat-phones.apk). The phones-apk workflow still publishes to the phones-latest release AND commits both files into apk/ on main (step "Copy into the website", up to 3 tries with fetch + reset; commit "apk: Hayat Phones 1.N"). Upd.BASE = the site's apk/ (1.107 and older still read the release, which is kept up to date).
- apk.html (public, noindex): big Download button (download attribute), version from apk/phones-version.json, install + set-up steps, QR of the page for a computer. Linked from: the shared staff sign-in form (hayat-auth.js, under the note), nav.js / Hub ("📲 Install phone app", group Setup, roles *), phones.html's owner sign-in screen, owner More → 📲 Install phone app and the Shop phones card (site URL).

## v436 — phone logs: sign in with the owner app's name + code (any browser)
- Majid, 15 Dec: "make the logic easier, I might use multiple browsers". hayat-phones: GET /owner/people = office names from crew/_list (role office or blank, not off; never codes); POST /owner/login {crew, code} reads crew/{id} from Firestore h-menu over REST (web key from the site's config.js) and gives an owner token when role = office, not off, code matches; 8 wrong codes per name per hour = locked for the hour (kv lf:). Each sign-in adds an owners row "<name> (sign-in)".
- phones.html: "Sign in" (name list + code) first; a browser where the owner app is signed in (localStorage hayat-owner-me) signs in by itself (autoLogin). Owner claim / invite code moved under "Other ways in". Owner app Shop phones card does the same (shpAuto), so the card fills in without visiting 📞 Phones.
- Same strength as the owner app's office code (staff codes are readable while the Firestore rules are open). Tested: local wrangler dev — people list (Admin), wrong code, captain refused, bad id, missing code; page form + wrong-code message. The right-code path was not run (the real code was not used). Deployed hayat-phones 15 Dec.
- v436b: Hayat Phones starts the step-by-step set-up by itself the first time it is opened (Store wiz0), before pairing too; the pairing screen has "▶ Allow everything, step by step". Android never asks for permissions at install time. Majid, 15 Dec: keep it simple, security later, once end to end works.
- v437b (Hayat Phones 1.111): Majid: "need clearer and persistent info". The app shows a yellow "👉 Next: …" box on the main screen (before and after pairing) with the full steps for the first thing still missing (SMS / call log → notification access → robot → battery → updates), an "A. Unlock first (App info → ⋮ → Allow restricted settings)" button and a "B. Open …" button; it stays until that line is ticked. The wizard and the row buttons ("How") open the same steps in a dialog that stays until a button is tapped (toasts vanished after 3 s). Accessibility path named per brand (Samsung Installed apps, Xiaomi Downloaded apps, Vivo Downloaded services, OPPO/Realme/OnePlus Downloaded apps). SMS: first tap asks, later taps open the SMS steps.

## v438 — shop phones join with NO code
- Majid, 15 Dec: "we shall never ask for code, owner app shall be able to pick this immediately". Pair codes (15 min, one use) kept failing. hayat-phones POST /join {model} creates the device at once (role 'other', name = phone model) and returns its token — no code, no check (Majid: security later, once end to end works). /owner/set takes role (cashier / delivery / dining / other; dining adds app/keep to cfg); /up now returns role + name so the phone learns its job.
- Hayat Phones (1.112): first open = "Connecting…" → /join by itself, then the set-up wizard; no code box. A 401 (removed on the Phones page) clears the token so the app joins again when opened. "Connect again as a new phone (hold)" replaces Unpair.
- phones.html Phones & setup: each phone has "This phone is for: Cashier · Delivery orders · Dining area · Other" (a phone still named after its model gets "<job> · <model>"); the code card and "Another owner" are gone (owners sign in with name + office code, v436). /pair and /owner/pair still exist for old apps. apk.html + owner shpGet steps updated.

## v439 — Phones page: phone picker, Stop remote, loading spinners, table-talk checklist
- Remote tab: "Which phone?" = one big tile per phone (dot on/quiet, job, 🤖 when the robot is on); the chosen one drives everything below. "● Remote is on … ■ Stop remote" (POST /owner/stop: fast:<dev>=0 so the phone goes back to 2-min check-ins, queued commands marked "stopped by the owner"); remote also stops by itself after 5 min. "⏻ Turn the robot off on this phone" = cmd robotoff → AccessibilityService.disableSelf() (turning it back on is by hand on the phone).
- Loading: every owner API call shows a thin bar at the top (#lbar, INFL counter in api()); a button whose action takes >120 ms gets a spinner (.ld) until it finishes; toast() for short confirmations.
- Table talk: talkWhy() lists, per Dining-area phone, what is missing (recording off / mic / usage access / phone quiet / audio not kept); with no Dining-area phone it says how to set one. Recording only happens on phones set as Dining area with Table talk on.

## v440 — check-in frequency, Go live, recording hours (lunch / dinner rush)
- Phones & setup per phone: "Check-in every 1 / 2 / 5 / 15 / 30 min" (cfg.hb, default 2; phone tick = hb×20 × 3 s) with the estimate "all phones ≈ N check-ins a day of 100,000 free" (Workers free = 100k requests/day). Calls / SMS / notifications still send within seconds (content observers); the heartbeat is the floor.
- "🔴 Go live (5 min)": POST /owner/live sets fast:<dev> (phone checks in every ~6 s for 5 min); the page shows a green "● Live … last check-in … min left" bar and reloads every 10 s; stops by itself.
- Dining phones: "When to record: Any time | Only lunch & dinner rush" with Lunch / Dinner from–to (cfg.win "12:30-14:30,19:30-21:30", India time, up to 4 spans; default when picked 12:30–14:30 and 19:30–21:30). PhoneService.inWin() stops recording outside the hours whatever the mode. Needs Hayat Phones 1.114+.
- v440b (Hayat Phones): watchdog — BootReceiver.watch() sets a setAndAllowWhileIdle alarm every ~15 min (re-armed at every service start and every wake-up); if PhoneService.me is null it starts the service again. Boot also listens to QUICKBOOT_POWERON (Xiaomi / HTC fast boot). Battery "unrestricted" (ignore optimisations) is still the key step: it is also what lets Android 12+ start the service from the background.
- v441: robot screen pictures (meta screen.jpg) are kept in KV 10 min only (expirationTtl 600), not 7 days; pulled files stay 7 days. Majid: rarely wants to see the screen, nothing must stay. Nothing streams: one picture per 📸 or per action sent. Never on GitHub (memory no-phone-data-on-github).
- v442 (Majid: "Keep audio, rush hours only"): talk() saves audio only when keep is on AND the clip's time is inside cfg.win (default 12:30-14:30,19:30-21:30 IST, inWinAt) AND fewer than AUD_DAY = 600 clips were saved that day (kv aud:<day>, all phones). KV free = 1,000 writes/day shared with pulled files and screen pictures. Text is always kept.

## v443 — Phones page: simple menu · full-screen phone view · wake & unlock · table card
- Majid, 16 Dec: "the menu everything is quite confusing, make it simple and elegant"; see the phone full screen; how to unlock after 🔒; a poster for the tables.
- phones.html menu: 6 items with icons — Today · Calls · Messages (WhatsApp & alerts | SMS switch, ST.msg) · Table talk · See phone · Phones. Bottom bar on phones (<=700 px), top on laptops. Date / phone filter row only on Today, Calls, Messages, Table talk (DAYTABS).
- See phone: ⛶ Full screen (#rfs overlay, ST.rfull; tap / drag / hold on the picture as before, class .rshot) with a bar ◁ ○ ▢ 📸 🔓 🔒 ✕ (Esc closes). 🔓 Wake & unlock = key wake + swipe up the middle (85% → 30% of the real height) — only works without a PIN / pattern. Wake button folded into it; Lock renamed "Lock screen".
- table-notice.html: A6 print card, English + Malayalam ("conversations at this table may be recorded to help us train our staff"), linked from Table talk. noindex, no private data.
- Not built: live listening (streaming the mic) and the phone camera — table talk records 30-s pieces and sends text; Android only lets a background app use the camera with the app on screen.

## v444 — live transcripts with timestamps (Phones → Table talk → 🔴 Listen live)
- Majid, 16 Dec: live transcribe and send text, with timestamps; per phone: Off / when I start it / rush hours daily (own times), start now for 10 / 20 / 30 min / 1 h, or today from–to. Languages: Manipuri, Malayalam, English, Hindi.
- hayat-phones: liveEnd(db,id,cfg,now) = 0 when cfg.lv 'off'; one-off span kv live:<id> {a,b}; cfg.lv 'rush' inside cfg.lwin (default 12:30-14:30,19:30-21:30) = live until the next check-in. /up returns live (end ms). POST /owner/listen {id,min} (0 = stop, max 180) or {id,from,to} (≤12 h). /owner/set lv, lwin. GET /owner/talk?dev&since → rows with segs + en, live, plan, minutes used. talk() stores segs = [[second, text]] from Whisper segments and en = m2m100-1.2b English for ml/hi/bn/… (talk table columns added by ALTER on first run).
- Hayat Phones: while live, ANY phone records (not only Dining area), any hour, 8-s pieces kept from ~1 s of voice, sent at once. Mic is now asked on every phone; Android only starts the mic after the app was on screen since the last restart.
- Page: phone tiles, mode switch, rush times, start buttons, from–to, transcript newest first with h:mm:ss (piece start + Whisper second), language tag and EN line; polls every 4 s while live.
- Limits: Whisper does not know Manipuri (Meitei) — it comes out as Bengali / Hindi letters, the EN line is rough. Free speech cap 240 min a day across all phones (DAY_MIN) — rush hours on several phones can reach it; past it, text stops until the next day.

## v445 — keep audio = a tick box (every recorded piece), text only when unticked
- Majid, 16 Dec: recording starts by itself in the rush hours he sets; audio optional — a tick box per phone "Keep audio files" (to check quality while setting up), later text only. talk(): keep = cfg.keep (far-future when ticked, 0 when not) and under AUD_DAY 600 a day — the rush-hour-only audio rule (v442) is gone. Box on the Listen live card and in Phones; live lines get ▶ Play.
- Audio lives in Cloudflare KV namespace hayat-phones-audio (Majid's account), key <dev>/<piece id>, deleted by itself after 7 days; never on GitHub.

## v446 — phone control simple · hear it live · one place to listen
- Majid, 16 Dec: scrolling the page swiped the phone (and tapped its keyboard: "mg mo" got typed); unlock unreliable; wants app buttons (WhatsApp, VMENU…), a floating Type box, live sound, and one clear place to start / stop.
- Phones page tabs: Today · Calls · Messages · Listen · Control · Phones. Control: phone tiles → "📱 Control this phone" (Open the phone screen = shot + full screen, 🔓 Unlock, app buttons from hb.apps with favourites (FAV regex) + 📞 Phone (open|dial), ⌨ Type text sheet with Send, 🎙 Listen to this phone) → 🛠 Phone tools fold (ping, info, files, redump, update). The picture on the page is a look only (.rthumb, tap = full screen); only the full-screen picture (.rshot) sends taps / swipes; page scroll is locked while it is open.
- Hayat Phones 1.117: cmd unlock = wake, swipe 93%→22% up to twice, says when a PIN / pattern blocks it (KeyguardManager); open|dial = dialer; app list sent from every phone (system apps too, 120 max).
- Listen card: Start now 10/20/30/60 min or from–to, ■ Stop, ☐ Start by itself every day in the rush hours (+ times), ☐ Keep audio files, 🔊 Hear it live (POST /owner/hear → kv hear:<id> 1 h; pieces kept 10 min in KV when Keep audio is off, page plays each new piece in order, ~15–20 s behind).
- Owner app Shop phones card: each phone has 🎙 Listen / 📱 Control links (phones.html?tab=…&dev=…).
- Not possible: hearing / recording phone CALLS — Android blocks call audio for apps since Android 10.

## v448 — live listening keeps your speech (mic fix)
- Majid, 16 Dec: "i don't think anything is working properly". Server check: calls, notifications, check-ins and the robot all work; live listening kept only 1 piece in 12 min of talking. The vivo's VOICE_RECOGNITION mic gave a raw, very quiet signal (talk read 18-115), under the fixed 180 / 500 bars, so speech was thrown away as silence.
- Hayat Phones: AudioSource.MIC + AutomaticGainControl when available; voiced = louder than 3x the room's learnt hum (floor), min 40 live / 120 otherwise; live sends every 8-s piece with 2+ voiced frames, rush recording keeps 30-s pieces with ~2 s of speech; boost() raises each piece to ~70% full scale (max x12) before sending.
- Worker talk(): a piece with no words or only Whisper's silence guesses (Thank you / Thanks for watching / you / bye / ...) is not stored (minutes still counted). Phones page "very quiet" hint now under 40.
- v449 (worker only): Whisper result in any language other than en/ml/hi/bn/ur is read again with language 'ml' (Malayalam came back as Korean "Ariyo, Ariyo"). Real vivo test 16 Dec 4:01-4:02 am after the v448 mic fix: 4 lines in 40 s of talk, loudness ~200 (was 18-115). Live starts at the phone's NEXT check-in (up to ~2 min after Start).

## v453 — All main raw materials, market prices, Majid's weight answers (16 Dec)
- His answers: king fish 4 pcs per Full mandi, 1 per plate, 1 per meals; beef 350 g per Full beef fry/roast/curry; Half/Qtr = ½/¼; 650/900 g = rice. Marked ✓ in the ✎ sheet (`CSL` third field = 1).
- `csUse` now covers chicken, rice (mandi his; biriyani 0.18, meals 0.2, fried rice 0.15 my estimates), beef, king fish pcs, other fish & prawns, maida/atta, oil, eggs, paneer. Daily consumption list with ₹ a day and % of sales; used vs bought in ₹ (chicken, beef, fish).
- Prices `CSP` (market defaults, editable in ✎, saved as `settings/consume.price`): chicken ₹240 (todaypricerates Kerala meat list, 14 Dec 2026), beef ₹300 (Kerala Kaumudi 3 Dec 2026 ₹290; Onmanorama 12 Dec 2026 Malabar ₹300), king fish ₹800 (Kerala Kaumudi Jul 2026 ₹750–800), other fish ₹600 (pomfret ₹690, aila ₹360), prawns ₹400, rice ₹130, egg ₹8 (Kerala Kaumudi 15 Nov 2026); maida ₹45, oil ₹170/L, paneer ₹400 are estimates with no source. Menu profit keeps its own `settings/costing.price` (his: beef ₹440, chicken ₹220, fish ₹850); the price table shows both.

## v452 — Raw material used per day, salaries, fixed vs variable cost curve; grouping answers (16 Dec)
Block `/* ===== v452 R3b` before `let unsub=null;`; CSS `/* ===== v452 R3b ===== */`.
- Majid's grouping answers: Mandi rule now before Fish (King fish mandi → Mandi; plain King fish stays Fish); Beef alfaham mandi in Mandi; POROTTA, WHEAT POROTTA, CHAPATI → one group "POROTTA & CHAPATI" (in `dbBase`). Alfaham rule also catches any ALFAHAM/SHAWAYA dish without rice.
- `consumeCard` (Dishes → Day and Money → Spends): per day chicken kg, mandi rice kg, beef kg, king fish pieces = dishes sold × weights (`csUse`). His weights: Full mandi rice 0.65 kg dining / 0.9 kg delivery+counter, chicken 1.1 kg per Full (chickenOf birds × birdKg), beef 0.3 kg per Full beef mandi. Guesses until he sets them: beef 0.5 kg per Full other beef plate, king fish 4 pcs per Full mandi, 1 per King fish plate / meals. Half = ½, Qtr = ¼. Stored in `settings/consume` (✎ sheet). Used vs bought from spends categories at `matPrice`.
- `fvCard` (Money → Spends): salaries a month / week (spend category "Salary & staff"), fixed = Salary & staff + Rent & bills + `costing.ohl` monthly outside costs; variable = the rest; cost curve with break-even sales a day, weekly dots, month table (sales, salary, fixed, variable, left).
- WT_DEF defaults aligned to his figures (rice 0.65, beef 0.3).

## v451 — Owner round 3: dish groups vs categories, prep guide, projections, picture share, cancellations, cashier quantity (16 Dec)
Majid's round 3. Blocks `/* ===== v451` before `let unsub=null;` in owner.html (R3a charts, dish book, cancellations); CSS before `/* ===== v450 OWNER R2 ===== */`.
- **Dish group vs category** (his definitions): dish group = same dish at different sizes/prices (Broast 4/8/12 pcs, Alfaham Mandi qtr/half/full); category = family (Fried chicken, Mandi, Fish & seafood). Each item is in exactly ONE group, so no double counting. `dbBase` strips sizes/pcs/PARCEL/KG; `DBCATS` rules give the category; stored overrides in `settings/dish_book` {map:item→group, cat:group→category, ok:[items]}. New VMENU items auto-join a group; ones first seen in 14 days show under "New, check". Dishes → Groups & costs: move an item, rename/recategorise a group, untick to remove, search to add. Old merge page: `window.__oldMerge=1`. Labels "Dish groups" renamed "Categories" where they meant categories.
- **prepCard** "Steady or unpredictable" (Dishes → Day): 56 days, plates/day, swing (CV), zero days, prep = P70 of last 8 same weekdays; verdict steady/care/order/drop.
- **Sales**: comparison band is a one-line `<details>` accordion (pin inside it); WhatsApp moved to bottom `sumCard` "Today in one picture" (graphical, share picture or text). `trendCard`: range 28/84/182/365, average 7/14/28 (hayat-trd), 14-day projection = avg of last 8 same weekdays × recent pace (clamped 0.8–1.2), band P20–P80; explains itself. `hourMap` look-back 4/8/12/26 weeks + average-day bar chart. `cxCard` cancellations: vanished bills (gone, not joined, no re-bill twin within 45 min), re-billed, joined, by person/reason/dish/hour, "worth a look" flags. Every new card has 🖼 Share picture (`data-picgo` → cardPic0).
- **cash.html**: expense item picked from VMENU's own list (last 21 vm_daylog purchases, `hayat-vbook`), quantity + unit + ₹/unit vs last price, vendor; saves vm/vmId/q/unit. History rewritten "Is the money all there?" with the chain per day and a note when the page's own difference disagrees.
- Finding: VMENU purchases are all under one supplier "BARATH TRADERS", items are expense heads/vendors, qty always 1. So VMENU has no real vendor or quantity; our cashier page now captures both. VMENU writes still wait for Majid's yes.

## v450 — Owner round 2: dish finder, cash book, Day close page, fraud checks, WhatsApp summary (16 Dec)
Majid's round 2 (thread "Owner page e2e review and rebuild"). Block `/* ===== v450 OWNER R2` before `let unsub=null;` in owner.html; CSS `/* ===== v450 OWNER R2 ===== */`.
- **Dishes → Day**: dish finder bar (`#dfq`) with forgiving search (`termRe`/`nrmQ`: biryani = BIRIYANI, parota = POROTTA, alfaham = ALFHAM; spaces, doubled letters, H ignored); ☆ Track a dish or a whole word (`~biryani` = every dish with it). `watchCard` tracked dishes vs a yardstick (hayat-wly: wd4/wd8/d7/d28), saved in `settings/dish_watch` + hayat-wl. `varCard` unusual dishes vs last 6 same weekdays (z ≥ 1.8 and ≥ 3 plates, or half the usual or less) + unsteady dishes over 28 days (₹250+/day, ranked by swing × value). `periodTop` this/last week and month with rank moves.
- **Sales**: What to notice moved out of "More breakdowns" to under the running total; FIX order in owner-ux.js puts graphs first, number tables after. `hourMap` weekday × hour heat (56 days, hot/weak), daily line + 7-day average, weekday bars. `svsCard` sales vs spends vs materials. `riskCard` cancellations & unusual activity (by person, after-print removals, discounts via `discOf`, cancelled bills, cash share, staff food, missing bill numbers judged across days together, big events, cash book short days). Yardstick pick persists (localStorage) and 📌 saves it for every phone (`settings/owner_prefs.cmp`). 📤 WhatsApp summary (`daySummary`, navigator.share or wa.me).
- **Money**: `cbCard` cash book (cash + GPay judged together; should be = opening + VMENU revenue − paid out [− card if `settings/cashbook.card`='out']; uses `revPC`/DOC.revenue, VMENU's own figure, not customer-only rev). `spFinder` spends by group / item / vendor with range chips + search; ✨ Ask Gemini posts to the existing worker /ai (GEMINI_KEY secret), falls back to copy + open Gemini.
- **Insights → Dish groups**: `dgHeat` group × day heat vs the group's own average.
- **More**: classic switch relabelled "Current card order" / "Old card order (before 30 Nov)".
- **cash.html (new, nav 'dayclose', roles office/cashier)**: cashier closes the day: cash, GPay, card swipes, photo (cashbook_img/{day}), instant check vs VMENU + yesterday's closing, expenses by group/vendor/cash-GPay (cash_exp/{day}.lines), history with 7-day / month / since-start difference, WhatsApp share with the photo. Writes only cashbook, cashbook_img, cash_exp. Rules added to firestore.rules (deploy separately).
- Data: cashbook/2026-12-10..15 seeded from the cashier's 6 photos (src 'photo'). 15 Dec short ₹46,615 (page wrote 5,381 for the change; real is 53,811).
- VMENU is NOT written. Writing expenses/vendors/items into VMENU is a plan waiting for Majid's yes (see HANDOVER).
## v454 — no SMS in Hayat Phones (Google Pay)
- Majid, 16 Dec: Google Pay was blocked on the vivo (YONO still worked); the cashier needs GPay; he suspects SMS and asked to keep notifications and drop SMS, pushed without a reinstall.
- Hayat Phones: READ_SMS removed from the manifest (an update that drops a permission takes it away on the phone), no SMS row / wizard step / content observer; Collect.sms() returns 0 without the permission; notification text "Logging calls and notifications". Pushed as an app update (cmd update), not a reinstall.
- phones.html health ticks and owner Shop phones card no longer list SMS as missing. Old SMS rows stay on the server (Messages → SMS).
- Other things GPay may object to, not changed: remote control (Accessibility), Play Protect off, device admin, developer options. Never hide them from GPay.
- v454 also: owner can remove the app remotely. Phones → Control → 🛠 Phone tools → 🗑 Remove the app from this phone (second tap within 8 s confirms) → cmd uninstall: Cmd.uninstall() drops its own device admin (removeActiveAdmin, allowed for the admin app itself), opens Android's uninstall question (ACTION_DELETE, manifest REQUEST_DELETE_PACKAGES) and, when the robot is on, Robot.clickText("OK","Uninstall"...) taps it; without the robot someone at the phone taps OK. 16 Dec phones: vivo V2321 (d476a32e7, robot on), Samsung SM-A075F dining (d486c2caf, robot off), Samsung SM-A075F (d365b1f00, robot on), Samsung SM-A066B (d55a264ae, robot off) - all 1.119.

## v455 — Hayat Cashier: a second app for the cashier phone (SMS, notifications, calls, contacts, bill photos)
- Majid, 16 Dec: Google Pay blocked payments ("turn off accessibility for unverified apps") on the vivo and the cashier phone. Cause confirmed: Hayat Phones' remote control (Accessibility service) was ON. SpendRadar reads SMS and has no accessibility, and GPay never minds it. Both phones' Hayat Phones were uninstalled; GPay works again. A pushed update that was mid-download put Hayat Phones back on the vivo once - never queue an update to a phone being cleaned up.
- phones-app now builds two flavors (productFlavors full / cashier, BuildConfig.FLAVOR, App.CASH / App.NAME / App.APK / App.VER): full = Hayat Phones (co.hayat.phones), cashier = Hayat Cashier (co.hayat.cashier, its own app beside it). src/cashier/AndroidManifest.xml REMOVES the Robot accessibility service, the Admin receiver, RECORD_AUDIO / FOREGROUND_SERVICE_MICROPHONE, MANAGE_EXTERNAL_STORAGE, PACKAGE_USAGE_STATS, REQUEST_DELETE_PACKAGES and ADDS READ_SMS + READ_MEDIA_IMAGES; PhoneService type specialUse|dataSync. The cashier app cannot turn on remote control, mic or Block uninstall at all.
- Cashier: SMS + MediaStore content observers; Photos.send(): every NEW photo in a camera bucket (bucket name contains "camera"; WhatsApp / screenshots / downloads skipped), first run = last 2 days, ≤20 a sync, shrunk to ≤1600 px JPEG q72 → POST /photo?id=p<mediaId>&at&name. /join sends kind:'cashier' → role cashier. hb.cash, hb.photos.
- hayat-phones worker: table photos(dev,id,at,name,sz,got); /photo (device token) stores KV ph/<dev>/<id> for PHOTO_TTL 30 days (skips duplicates); /owner/photos?from&to (list), /owner/photo?dev&id (jpeg). phones.html tab 📷 Photos (day bar, grid, tap = full screen, ⬇ Save).
- Build: assembleFullDebug + assembleCashierDebug; apk/hayat-cashier.apk + apk/cashier-version.json next to hayat-phones.apk (same version code); release phones-latest carries both. apk.html: gold "Hayat Cashier" download card with the GPay warning.
- Not built yet: turning a bill photo into a spend (stock.html import) - next step once photos arrive.

## v456 — dining phones: friendly screen, quiet notification, no update prompts
- Majid, 16 Dec: dining area shows "Welcome to Hayat Restaurant" + menu + coming soon (not the technical log UI); no status-bar icon / badge; few updates.
- PhoneService: dining() uses a lowest-priority notification channel (IMPORTANCE_MIN, setShowBadge(false), PRIORITY_MIN) so the ongoing foreground notice stays off the status bar and the app icon carries no badge (Android still requires one foreground-service notification). No "update ready" line on dining phones.
- MainActivity.drawWelcome(): a paired dining phone shows "Welcome to Hayat Restaurant · Fish & Mandi", "🍽 View our menu" (opens the menu site), "More coming soon". Opening the app still turns the mic on (onResume → PhoneService.start). The owner reaches the technical setup by tapping the title 5 times (diningAdmin).
- Remote "Open the phone screen" needs the robot (accessibility); dining and cashier phones do not have it, so use 🎙 Listen (audio + text) on them, not screen view.

## v457 — service: read-only remote DB query + daily/closing balances (deploy via dbq.html)
- Majid, 16 Dec: from the owner page, deploy service changes and "ping the service from anywhere to run a DB query / fetch schema / limits". The existing local-service had NO remote query (only a local `discover` + LAN page) and the login is strictly read-only.
- local-service/vmenu_sync.py: `Source.query_readonly(sql, cap, timeout_s)` — allows only SELECT/SHOW/DESCRIBE/EXPLAIN (regex allow + deny list), one statement, caps rows (≤5000) and sets `max_statement_time`; login already read-only + `SET SESSION TRANSACTION READ ONLY`. Guard unit-tested (writes blocked, reads pass).
- local-service/daylog.py: `run_commands(cfg, src, db)` runs every tick — reads Firestore `svc_cmd/{id}` {sql, token, limit, status:'new'}, runs read-only, writes `svc_result/{id}` {ok, cols, rows, note}; marks the cmd done. Guarded by a shared token in config.ini `[remote] token=` (blank = off). Never writes to VMENU.
- Balances (Part 1, read-only): `read_balances()` reads `svr_counterstatusparent` (opening/closing/expected=closingbalance/counted=enteredamount/cash/card/credit/short) and `svr_daystatus` (day open/close) for the business day; attaches `doc["balances"]` and a `bal` summary into vm_meta/days index. Short/over maths unit-tested against the real probe sample (counted−expected). Owner Cash-tab UI not wired yet (data must flow first).
- dbq.html (NEW, linked from owner More → "🛠 Service & DB"; in sw CORE): ① set a tool password (token, localStorage hayat-dbq-token), ② deploy steps for the shop PC (run PULL.bat → paste `[remote] token=` into config.ini → daylog-now.bat → daylog-status.bat; fallback raw-file downloads of daylog.py/vmenu_sync.py), ③ a query box + quick buttons (tables, biggest tables, DB size, purchase cols, last counter closes, suppliers) that writes svc_cmd and shows svc_result as a table. Firestore modular SDK, web key from config.js.
- NOT yet verifiable end-to-end: the live DB is only on the shop PC; the query tool and balances light up once PULL.bat + config token + the 1-min task run there. All new code is read-only — safe to deploy alongside existing services.
- TWO phone APKs exist since v455 (apk.html): top "Download the app" = Hayat Phones (full: mic+remote control, for dining/order phones); gold "Download Hayat Cashier" = SMS/notifications/calls/contacts/photos, NO mic/remote — for the cashier/payment phone (GPay-safe). No separate dining APK (dining = Hayat Phones, role set in owner Phones page).

## v458-v459 — install page is a chooser · deploy via downloadable zip (not the DB tool)
- v458: apk.html rewritten as a clear two-app chooser — 💰 Cashier/payment phone → Hayat Cashier (first, gold), 🍽 Dining/order phone → Hayat Phones. Both APKs stay; the old single confusing button is gone. phones.html quiet-phone note is app-agnostic ("Open the Hayat app on it … set battery Unrestricted").
- v459: Majid wants to download the APKs and the service files FROM THE OWNER APP, and deploy service changes by replacing files (he will NOT use the live DB query tool). Owner More menu now has: "📲 Phone apps ⬇" (→ apk.html), "⬇ Service files (zip)" (→ apk/hayat-service-update.zip, direct download), "🛠 Deploy steps" (→ dbq.html).
- dbq.html rebuilt as a DEPLOY page: ① one-click "Download service files (zip)" (built client-side from the live raw files, always current: daylog.py, vmenu_sync.py, config.example.ini, READ-ME-UPDATE.txt), ② where to replace them on the shop PC (…\local-service\, overwrite; never touch config.ini), ③ daylog-now.bat + daylog-status.bat. The read-only query tool is now a collapsed "Advanced" <details> (he can ignore it).
- apk/hayat-service-update.zip is a STATIC prebuilt zip committed for the direct owner-app link. REBUILD IT whenever local-service/daylog.py or vmenu_sync.py change: `python -c "import zipfile; z=zipfile.ZipFile('apk/hayat-service-update.zip','w',zipfile.ZIP_DEFLATED); [z.write('local-service/'+f,f) for f in ['daylog.py','vmenu_sync.py','config.example.ini']]; z.close()"` (plus the READ-ME-UPDATE.txt). The dbq.html download is always fresh; only the static zip can go stale.

## v461 — FIX: query tool ran rarely + token forced (Majid, 17 Dec)
- BUG 1: run_commands was wired INSIDE the spend-refresh `if` in daylog tick, so it only ran when spends changed (~every 5 min, and only then) — "SHOW TABLES" usually never got picked up. Moved to run EVERY tick, right after the main run_day.
- BUG 2 (UX): the token was forced in the UI and mistaken for the DB root password. It is NOT — the read-only DB login is read from config.ini automatically. Token is now OPTIONAL: run_commands checks it only if config.ini [remote] token is set; blank = no password. dbq.html step ③ reframed as optional, query box needs no password.
- Only daylog.py changed (+ dbq.html + the static zip rebuilt). To apply: replace daylog.py in local-service and run daylog-now.bat. No config.ini change needed.

## v462 — Till & cash position on Spends (opening/closing vs sales & expenses) · balances every tick
- Majid, 17 Dec: wants opening/closing balance on the Spends side, reconciled with sales vs expenses, refreshed every minute.
- daylog.py: read_balances now runs EVERY tick (was gated to the 5-min spend refresh) - cheap (2 small queries), keeps the till live. Replace daylog.py on the shop PC (zip rebuilt).
- owner.html tillCard(doc): top of Money -> Spends (simple + full). From doc.balances (VMENU svr_counterstatusparent/svr_daystatus). Closed day: Opening float, + Sales collected (cash/card), - Paid out, VMENU expected in drawer, Cashier counted, big Short/Over (counted vs expected). Open day: opening float + "till is open since hh:mm" + sales/paid-out so far. Context line: day's sales, paid out, till movement. Verified in the owner-test harness against live Firebase (open-day render).
- REALITY FOUND (live data): the counter balance is a LARGE running cash balance NOT banked daily (15 Dec opening ₹11.3L, counted ₹10.7L) while that day's sales were only ₹53,598 and paid-out ₹60,794. So a naive "opening + sales - expenses = closing" does NOT hold (cash accumulates / card not in drawer). The card therefore shows VMENU's OWN short/over (counted vs its expected) as the authoritative figure, with sales/expenses as context only - no invented equation. The −₹71,636 "short" on 15 Dec is counted vs VMENU expected, usually cash banked.
- Also seen: the owner app already has "❌ Cancellations & removals" and "🛡 Cancellations & unusual activity" cards on Sales → More (so whole-bill cancels are partly surfaced already; revisit with the query tool later).

## v463 — Balance sheet (cashier paper book) + paper-vs-app spends reconciliation
- Majid, 17 Dec: sent 45 cashier day-close photos (31 Oct–16 Dec 2026, i.e. business days 30 Oct–15 Dec). Transcribed by 3 subagents, chain-validated (each sheet's "today" cash/gpay/total = next sheet's "yesterday"; boundaries 15→16 Nov and 30 Nov→1 Dec tie out). 2 missing sheets (31 Oct, 10 Nov), 2 handwriting slips (17 Nov internal ±500, 4 Dec total ±20, both carried forward). Stored one doc per day in Firestore **cashbook_hist/{day}** {day,cash,gpay,total,sales,expenses,discrepancy,card,src:'book',note?} via REST (web key, rules open). merged.json + batch{A,B,C}.json in scratchpad/.
- **balSheet(from,to)** (owner.html): loadCashHist() caches cashbook_hist; balDay(d) = book first, else VMENU till (INDEX[d].bal / DOC.balances: cash=bal.cash, gpay=bal.card, total=bal.counted; open day = bal.opening). Card: Balance now (cash+gpay split), Change this range, Sales, Paid out; total-balance SVG line (cash dashed); day table Date|Sales|Spent|Cash|GPay|Balance|Change|Off; today's expected close = opening+sales−paidOut; Checks line sums book daily discrepancy (~₹716/day) and flags handwriting slips. Wired into day Cash tab (full line 7524 + simpleMain 1100) and period Cash tab (6377). data-ck balSheet, --c-spend colour. Helpers monthStart/dmy/closeDelta added.
- **spReco()** (owner.html): paper (cashbook_hist.expenses) vs app (INDEX[d].paidOut / DOC.paidOut) per day. Found **6 days never entered in VMENU** (15/16/18/20/22 Nov, 1 Dec = ₹3,26,960) and **1 carried-over** (27 Nov's ₹59,781 keyed on 28 Nov → 28 Nov app ₹1,02,974 = own ₹43,193 + 27 Nov). Lists missing days with paper amount + the carry; matches a carried day's excess to the prior missing day. Wired into day Spends (7507) + period Spends (after spMissCard, 6355). data-ck spReco.
- Paper and app AGREE exactly on days both exist (gaps ₹0, a few ±₹250–500). So VMENU paidOut UNDER-counts spend by ~₹327K over the period and mis-dates 27 Nov. Charts/profit using paidOut are wrong on those days until keyed in; balSheet uses the book figure.
- Verified in the owner-test harness (reads real Firebase): balSheet Dec 1 spent ₹20,992 (book, not the app's ₹0), balances chain, slip flagged; spReco lists all 6 + the 28 Nov carry. Harness getCol gave a transient 500 on first read of the new collection, fine after. NOT yet: period-view balSheet opened by eye, a real forward prediction (only today's expected close is shown, total not split cash/gpay).

## v464 — Balance forecast (balFwd)
- Majid, 17 Dec: predict the balance going forward (cash & GPay) from sales and expenses. balFwd() on the Cash & bank tab (after balSheet, all 3 paths): from the latest closed total, projects 14 days = fcModel(d).plan + preFor(d).add (sales) − trimmed-mean of last 21 days' spent (usual expense). Tiles: In 7 days / In 14 days (±band = sd of daily net × √days), Piling up ₹/day, Usual spend/day. Chart: last 10 known solid + 14 forecast dashed with band. Table: per day sales/spend/net/balance/cash. GPay held ≈ median of last 14 (it's swept to bank, stays in a band); cash absorbs the growth = total − gpayLvl. Caveat: assumes no banking. Verified in harness: +₹5,466/day pile-up, spend ₹56,761/day, 14-day ≈ ₹12.3L, no card errors.

## v465 — Cash book reconciliation fed by the paper book; spend tender finding
- Majid, 17 Dec: proper daily reconciliation (yesterday balance → predict today → vs actual → excess/short), by tender.
- FINDING (real data, vm_daylog payments): VMENU records the whole day's spend as ONE 'cash' payout to a party literally named "CASH" (e.g. 15 Dec = one ₹60,794 line). So VMENU spend tender is useless (all cash). SALES tender IS reliable (bills carry cash/card/credit; tenderOf splits them; act_paymentorrecipt CASHIN/BANKIN). act_paymentorrecipt schema DOES have acttype CASHOUT/BANKOUT + party (creditaccountid) + remarks, and a part-cash/part-gpay payout = two rows — but the cashier never sets it, so it's all CASHOUT to CASH.
- The existing cbCard/cbRow already reconciles open + VMENU sales − VMENU spends = should-be vs counted (cash+gpay) = short/over (cash & gpay judged together, Majid's v212 choice). cashChain even computes cash/bank separately (expCash/expBank, diffCash/diffBank from tenderOf + counts). Now cbGet(d)/cbSorted read CBK (cashbook, from cash.html) FALLING BACK to CASHHIST (the 45 paper days); cbRow uses the paper spend (E.cexp) when VMENU paidOut is 0/missing; cbCard triggers loadCashHist. So the Cash book shows all 45 days of short/over, matching the cashier's own small discrepancy (14 Dec −1,617, 13 Dec +1,200, 12 Dec −385, 11 Dec +203 — exact).
- VMENU closing balances only cover 13 closed days (3–15 Dec, with cash/card split); the paper book extends it to 45 days (30 Oct–15 Dec).
- LIMIT: on days cash is BANKED (deposited), the app over-reports "short" = deposit + real discrepancy (15 Dec: app −46,615, cashier's own −1,815, ≈₹44.8K banked). cbRow flags it ("page balance change X, real Y"). The cashier UI (next) must capture spend tender (cash/gpay/split + party) AND money banked, to make the per-tender reconciliation exact. cash.html already has an expense cash/gpay toggle (cash_exp.lines[].mode) + vendors, underused.

## v466 — cash.html redesigned as the cashier's spend + balance tool
- Majid, 17 Dec: unhappy with patching; wants the cashier to SEE his balance sheet + weekly/monthly spends, a clean vendor dropdown with easy add (like VMENU but simpler, remembering tender), items in kg/nos, rate↔total both ways, historical lookup, free edit for today but show consequences on past days.
- Tabs renamed Close · Spends · Balance.
- SPENDS tab (spendsTab): vendor PICKER button → bottom sheet (search, tap to pick, "＋ Add vendor" → settings/cash_vendors {v:{slug:{name,mode,cat,at,by}}}); picking a vendor applies its usual category + tender. Qty + unit chips (kg/L/nos/bag/box/can/tray). Rate ₹/unit AND Total paid ₹ are two-way (type either, the other fills from qty; EF.last tracks which). Tender Cash/GPay/Split (parts). Each line has ✎ edit + ✕ remove. Line list shows vendor, qty·rate/unit, tender. VMENU compare kept.
- BALANCE tab (balanceTab): "Money with us now" (latest cash/gpay/total), "Spends" (this week/month/last month + by group), "Balance sheet · day by day" (cash/gpay/total/change/off, tap a day to open+edit). spendOf(d) uses cash_exp lines if entered else VMENU paidOut.
- Past-day editing: a .warn banner ("You are on <date>, not today … re-checks that day's balance") + "jump back" to today; editing is allowed, consequences shown.
- vendorList() merges settings/cash_vendors + lines' vendors + VMENU supplier-like names; vendorMode/vendorInfo. addVendor on first use. New vendor auto-saved on Add.
- Close tab (v465): added "🏦 Cash moved to bank today (deposit)" (banked) → audit subtracts it so deposit days reconcile exactly; save() persists banked.
- Tested in the owner-test harness (added HayatAuth.esc to tools/harness/stub-auth.js so cash.html renders there): tabs, rate↔total (10×32→320, 500÷10→50), vendor sheet with real VMENU vendors + pick applies category, Balance tab (Money now ₹10,78,060, weekly/monthly, day-by-day), past-day warning. No runtime errors after the stub fix. NOT tested: real sign-in/writes on a phone, split save, edit-save round trip on real Firestore.

## v467 — cash.html desktop layout
- Majid, 17 Dec: optimize the cashier UI for large screens, still fine on phone. @media(min-width:900px): .wrap becomes 2 columns (max 1060/1160px), nav + warn + the day-by-day balance table span both; the save bar goes inline. Spends tab = entry form left, today's list right; Balance = cards 2-up. Verified in the harness at 1200px (2×560 cols). Phone unchanged.
- NEXT (Majid asked): write the cashier's spend into VMENU with its tender (cash/bank/mixed), synced immediately or on the service's next pulse if VMENU is offline. BLOCKED on reading VMENU's ledger (act_ledger_parent CASH/BANK account ids + a real CASHOUT/BANKOUT example) from the shop PC via the read-only query tool — the probe only sampled a few ledger rows. Live writes must be built + tested on a DB copy on the shop PC first (CLAUDE.md guardrail).

## v468 — analysis of how VMENU stores spends · vendor picker seeded from real heads
- Majid, 17 Dec: analyse all the spend data we have. Pulled 40 days (7 Nov–16 Dec) of vm_daylog purchases + payments.
- FINDING — every day's spend in VMENU = ONE purchase bill + ONE payment:
  - Purchase bill (svr_inv_purchase_item_parent/details): supplier = **BARATH TRADERS** (34/34 days, one umbrella supplier), billNo 0. Lines = expense heads, each name + qty 1 + unit BAG + cost (no real qty/rate). 60 distinct heads: SALARY ₹548K, FROZEN CHICKEN ₹328K, FISH ₹152K, GAS ₹130K, BSR TRADERS ₹99K, BUILDING RENT ₹87.5K, K-P CHICKEN ₹79K, WAKKALA STORE ₹64K, SOFTDRINKS ₹58K, BEEF ₹41K, VEGETABLE ₹39K, PETROL, CHARITY, EGG SUPPLIER, ELECTRICITY BILL, AUTO CHARGE… (mix of suppliers + heads).
  - Payment (act_paymentorrecipt): ONE entry, acttype **CASHOUT**, type **PURCHASE-CASHOUT**, credit **CASH**, debit **KITCHEN INVENTORY**, amount = bill total, invoiceId → the bill. 34/34 all CASH/CASHOUT. So everything collapses to one cash purchase/day; no tender split, no per-vendor accounting.
- IMPLICATION for the write-back: mirror this exactly — a purchase bill (BARATH TRADERS, our lines as name+cost) + the payment SPLIT by tender: cash lines → CASHOUT credit CASH, gpay lines → BANKOUT credit the bank/GPay account (sales use it as BANKIN, acct ~58), debit KITCHEN INVENTORY, invoiceId links. Mixed = two payments. In VMENU the line name = the vendor/item (no separate item), qty/rate is our own enrichment.
- STILL NEED from the live ledger (queued svc_cmd, runs next pulse): account ids for CASH / bank(GPay) / KITCHEN INVENTORY, BARATH TRADERS supplier id, exact bank-purchase acttype string, and next transaction/invoice/purchase id generation; whether an insert moves the counter drawer (the lump already does).
- cash.html vendorList() now seeds the picker from EVERY VMENU spend head (vbList, 60 names) with a guessed group, not just a regex subset — so the cashier picks the real heads.

## v469 — simplification pass 1: cancellations consolidated · Insights tabs trimmed
- Majid, 17 Dec: cancellations are confusing (scattered), review the owner UI, redundancy check, fewer menu tabs. Grounded in owner_ux (14 days): Sales 284 min dominates; Insights sub-pages barely used (Patterns 0, Calendar 0, Traffic ~0, Compare 0, Ask Gemini 0, Google&Insta 2, Competitors 6, Dish groups 4, Forecast lab 4, Price 3).
- CANCELLATIONS were in 4 places: Live void alerts (alCheck); Sales showed BOTH cxCard "❌ Cancellations & removals" AND riskCard "🛡 Cancellations & unusual activity" inline (duplicate); People "Voids · by person". Fix: Sales now shows ONE card — cxCard (the cancellations view: today + history, by waiter/cashier, before/after via flags, reason/dish/hour). riskCard moved into Sales → More breakdowns and renamed "🛡 Fraud & unusual watch" so it's not confused with cancellations.
- INSIGHTS chips 12 → 10: removed Competitors + Google & Insta (both already live on the Around bottom tab — verified aroundPage renders busyness, Google search, rank, Instagram); reordered used-first (Categories, Dishes & trends, Forecast lab, Price & trend, What moved sales, Patterns, Compare, Calendar, Traffic, Ask Gemini). comp/gbiz pages still render (reached from Around).
- Verified in harness: Sales no card errors (cxCard needs ≥3 loaded days so it's blank in the stub), Insights shows 10 chips, Around intact. Pass 1 — more simplification possible (fold the zero-use analytics, bottom-menu review).

## v470 — simplification pass 2: Insights chip overflow
- Majid, 17 Dec: keep simplifying the menu tabs. The Insights chip row (10 tabs) now shows the 5 used-most as chips (Categories, Dishes & trends, Forecast lab, Price & trend, What moved sales) and folds the 5 rarely-used (Patterns, Compare, Calendar, Traffic, Ask Gemini) behind a "⋯ more" toggle. subNav(): SUBPRIM={patterns:5}, INSMORE state (localStorage hayat-insmore); the current tab auto-expands if it is in the folded set, so a direct link still shows its chip. data-insmore handler re-renders. No pages removed — all still reachable.

## v471 — cancellations: per-waiter drill tree + "Voids" renamed "Cancellations"
- Majid, 17 Dec: wants cancellations by day and by waiter/cashier, a tree per person to expand and see each one, before/after bill printed, and shareable as an image.
- cxData(): each person's record now keeps `lines[]` — every individual removal {d, nm, q, v, key, at, table, printed, afterPrint, afterPaid, reason}. afterPrint = removal time after r.dueAt (bill printed) / billPrinted; afterPaid = after r.settledAt.
- cxCard(): the flat "By person" bar block is replaced by an expandable tree (.cxtree): one <details> per waiter/cashier (name · ₹ · n removals · n days · % of team; red when flagged), expanding to a table of every removal — When · table, Dish (+ reason), a before/after-bill tag (grey "before bill" / red "after bill printed" / red "after paid"), ₹; each row is data-drill (opens the bill via the line-7604 handler). By reason / most-removed dishes / by hour kept below. Whole card shareable via the existing 🖼 (R3PIC 'cancellations'). The 7/28/56-day chips cover "by days".
- Terminology: user-facing "Voids" renamed "Cancellations" across the period bottom-menu entry, the page-name map (FPN), the period Sales-summary tile, voids() headings ("Cancellations · by person", "Cancellations & edits"), the period "Cancellations · every one" card, and the period people mini. Code keys (TAB/PTAB 'voids') unchanged. riskCard's internal "Voids" metric left as-is (it's the Fraud & unusual watch card).
- Verified in harness: parse OK, tree template renders (node test: 2 waiters, data-drill rows, before/after tags), Sales no card errors. cxCard still needs ≥3 days of real cancellation data to populate (blank in the stub).

## v472 — period Cancellations uses the same rich card
- Majid, 17 Dec: make the period "Cancellations" menu match the day Sales view. cxCard(RNG) now takes an optional {from,to,label}: in period mode L = okDays within [from,to], the 7/28/56 look-back chips and the "today vs usual" tile are hidden, and the heading shows the period label. Param renamed RNG (not P — clashes with the internal persons list P). The period PTAB 'voids' body now renders SAFE(cxCard)({from:PER.from,to:PER.to,label:PER.label}) instead of the old mini + flat voidCard — so day and period show the identical per-waiter tree, before/after-bill tags, drill-to-bill and 🖼 share. Verified: parse OK, day-view Sales no card errors; period populates from real data (blank in stub), SAFE() contains any issue.

## v473-v474 — data-trust pass 1: honest profit (spend gap filled from book/photos)
- Critical review (17 Dec): verified in code that staff food IS excluded from hourly/sales (v284 holds) and forecast IS visually distinct (v349) — those are fine. The real issue is data-trust, worst of which: profitBlock/svsCard read INDEX[d].paidOut (VMENU spend), which is ₹0 on the 6 days spend was never entered (15/16/18/20/22 Nov, 1 Dec = ₹3.27L) + 27 Nov keyed on 28 Nov — so profit/net was shown TOO HIGH exactly where a stakeholder looks. Balance sheet was fixed (paper) but profit cards were not.
- v473: spGap/spGapNote (reuse spMissData) — red "⚠ profit shown too high" warning on profitBlock + svsCard.
- v474: profit now CORRECTED, not just warned. spGap triggers loadCashHist + spxLoad, and for each flagged day computes the fillable miss = max(0, max(stock_buys total, cashbook_hist paper expenses) − VMENU paidOut). profitBlock subtracts that `gap` from net and adds a cost line "− Spend on paper, not yet in VMENU · N days · cashier book / photos". spGapNote now: green "✓ ₹X of spend from the book/photos is counted below" + red only for days with NO record anywhere (still too high) / possible double-entries. Parse OK; Sales + Dishes no card errors (note hidden in the stub — needs real INDEX + CASHHIST/SPX). The source fix stays the VMENU write-back (parked, needs PC).
- Review tiers still open: Tier1 — pre-bookings only partly removed from history (applyLarge needs OHS bulk flag/LG_SEED), cash headline should lead with total+banked not "short", Oct channel mix skewed (dm notes). Tier2 — too many forecast surfaces, no "what counts" definition on headline numbers, Sales still ~12 cards. Tier3 — no stakeholder one-screen executive summary.

## v475 — data-trust: pre-bookings verifiable on the Sales trend
- The trend already EXCLUDES pre-bookings from the line (bars use nrev/dgDay, both "pre-bookings out" via isLarge auto-detection: ₹5k+ AND a main dish ×8, or LG_SEED, or office-marked) and drew large orders as dots — so a ₹18k catering order never inflates the line. What was missing: the dots weren't verifiable. Now stLarge returns {v,kind,key}; each dot carries data-day + class stdot (tap → opens that day's Sales, where lgStrip/lgButton lets the office confirm Customer vs Pre-booking), a richer tooltip ("<date> · <kind> ₹X · tap to check"), and the trend legend gains "● big orders (pre-bookings) taken out — tap a dot to check". Verified: parse OK, dot logic node-tested (tappable, kind in title), no card errors (stCard not on screen in the stub because the harness has no live today DOC → dayStart screen).
- NOTE (still open, separate from the trend): INDEX[d].big (used by the forecast baseline / weeksData / nrev) is only set when applyLarge finds the bill via OHS bulk-flag or LG_SEED, so a brand-new unflagged pre-booking can still sit in the forecast baseline until it's marked. The trend uses isLarge (auto) so it's cleaner than the forecast baseline. Reconciling the two is a later data-trust item.

## v476 — catering policy change (Majid, 17 Dec): "catering in all records, partial for forecast only"
- Majid reversed the pre-booking approach: catering/pre-booking orders should appear IN all records (not excluded), and ONLY the forecast should weight them partially — and the forecast weight should scale with order SIZE (big order → ~quarter, medium → ~half). He OK'd replay-validating the forecast weight.
- Technical map: records use nrev = rev − big (catering OUT, 120 sites) and live uses soldRecs (catering OUT); the forecast is cleanly abstracted via fcRev/fcHours (from catering-cut x.hours) BUT also uses nrev in ~10 forecast-internal/accuracy spots. So flipping nrev globally would touch the heavily replay-tuned forecast — must be staged + validated.
- v476 = Part A, FIRST surface (the Sales trend, where Majid was looking): stCard bars now INCLUDE catering — each bar is base sales + a lighter "catering band" on top (class stcat, tappable → opens the day to confirm Customer vs Pre-booking), tooltip splits base + catering. The v475 separate dots are removed. Header "catering included (top band)"; legend updated. Forecast is UNTOUCHED (stCard-local change; projection bars still use fcModel). catOf(d)=Σ stLarge(d,series).v. Verified: parse OK, Sales/Items no card/console errors (trend not visible in the stub — no live today DOC).
- STILL TO DO (staged, careful): (A) extend "catering included" to the other record surfaces — top box / today total (soldRecs), week-on-week (weeksData), similar days, period totals, dish counts; the clean way is cnrev (=old catering-out) kept for the forecast + forecast-accuracy displays, nrev→full for records. (B) forecast "partially considers" catering with a SIZE-weighted factor catW(amt): medium ~0.5, big ~0.25 (interpolate), applied via fcHours/the pre-booking add — then REPLAY-VALIDATE before trusting (forecast was tuned on catering-out).

## v477 — catering in records (stage 2): nrev split, main sales records include catering
- Safe foundation: mechanically renamed the measure `nrev` → `cnrev` (179 tokens, zero behaviour change — forecast + every display identical), then added a NEW `nrev(d)=rev` (full, catering IN). cnrev = rev−big (catering OUT) and is what the ENTIRE forecast + its accuracy checks keep using, so nothing tuned moved. The 'big' per-day comes from applyLarge (OHS bulk flag / LG_SEED / office-marked).
- Switched the ₹-sales RECORD surfaces from cnrev → nrev (catering now included): weeksData (week-on-week), psWeeks (Price & trend weeks), svsCard (Sales vs spends), simDays 'rest' (similar-days, whose 'end' already used full rev). stCard (Sales trend) already includes catering via the band (v476). Verified: parse OK; floor/sales/items/patterns/drivers all 0 card errors, 0 console errors.
- STILL TO DO: (a) today's top box / running total / pace use soldRecs (catering OUT) — today's catering should show in "Sales today" while the forecast PACE stays catering-out (entangled, do carefully); (b) dish/channel records use dgDay which drops catering via isLarge — decide if dish counts should include catering dishes (likely yes per "all records"); (c) the FORECAST size-weight catW(amt) (big→0.25, medium→0.5) via fcHours/pre-booking add, then REPLAY-VALIDATE. Forecast remains fully on cnrev until (c).

## v478 — 3D site view + frontage poster designs
- Majid, 17 Dec: stitch the frontage photos, design wall posters on the real walls, a chef whose outstretched arm is a long platter pointing to the entrance, and host the 3D scan on the owner page. He says the shelf-arm chef mural concept is his own earlier design; rebranded for Hayat (fresh chef drawing, Hayat dishes, green/terracotta, logo), nothing of the old brand.
- site3d.html (no sign-in, noindex): Spark 2.4.0 Gaussian-splat viewer (vendor/spark/spark.module.min.js, MIT) + three r182 (vendor/three: module, core, OrbitControls, Pass — Spark imports Pass.js) via importmap, all vendored (no CDN). Loads site3d/perinthalmanna.spz (12.6 MB, SPZ v3, 511k splats, SH3). One-handed: 1 finger turn, 2 fingers zoom/pan; right-side thumb buttons Reset / Spin / Flip (flip saved in localStorage site3d-flip); bottom poster gallery strip (collapsible) + full-screen lightbox with swipe.
- site3d/: p1–p7 composites + panoramas, f1–f3 flat print files (+ t- thumbnails). Sources (SVG, full-size PNG, scripts) are in the project folder hayat-design-poster/, not in the repo.
- Entry points: owner More → "🧊 3D site view"; nav.js app 'site3d' (group hotel, office). sw.js CORE adds site3d.html only — the .spz and images are NOT precached (too big).
- Phone numbers / hours on the posters: left off — the mockup text was unreadable, nothing invented.

## v479 — kiosk wall artwork mock-ups in 3D site view gallery
- Majid's own 5 artworks composited on 3 kiosk walls (IMG_5188/5189/5190): crew line drawing as cream line art on the black wall by the juice counter + framed pouring-hands; chai pourer framed on the Juicy Hut black panel; saree tea + chai-stall framed either side of the no-smoking notice on the corner kiosk. Windows, glass, signs, counter kept clear; light Hayat palette tint, small Hayat logo badge.
- Gallery entries k0–k3 at top of POSTERS in site3d.html (images in site3d/). Source script: /mnt/project-files/hayat-design-poster/scripts/kiosk.py.

## v480
- Kiosk before/after images stacked (before on top) so they read on a phone; files renamed k1/k2/k3-*-v.jpg.

## v481
- 'Come sing at Hayat' standing open-mic invite (Malayalam + English, no date/time, Malappuram/Perinthalmanna voice), shown as an easel at the entrance. Gallery s1–s3 in site3d.html. Source: /mnt/project-files/hayat-design-poster/scripts/sing.py, singcomp.py.

## v482
- site3d.html gallery: round-2 frontage mockups added at the top (12 images in site3d/r*.jpg + t-r*.jpg thumbs).
  - Front walls: framed flex (dark aluminium frame) pillar to pillar, 2 options (boat + way-in, or chef pointing to the entrance).
  - Road wall: framed flex, chef or boat, brand at the near end.
  - Kiosks: crisp end-to-end vinyl on the black boards; no-smoking notice and plants kept.
  - Chef redrawn: toque band covers the forehead, natural pointing hand.
- Source SVG print files (1 unit = 1 mm at 1 m wall height, 5 cm bleed) live outside the repo in the project files folder hayat-design-poster/round2/.

## v483
- site3d.html: round 3 wall designs (22 before/after images, newest first) and a 45-second walkthrough video (site3d/hayat-walkthrough.mp4, 720p) linked above the strip.
  - Front wall: one chef flex end to end, 5 styles (classic, moustache, orange, brown, split), cap fully on, hand aligned.
  - Road wall: boat, 4 versions from line strokes to rich colour.
  - Juice counter: 4 end-to-end sticker sets + chai on the red planter. Corner kiosk: 4 relaxed sets, no-smoking notice removed.
  - Long road wall: kids food characters (2 styles). Short compound wall: Choorum Meenum. Red pillar: chai art piece floor to roof. Black board: King Fish Mandi.
  - Brand rule: green Pacifico "Hayat" and the cleaned round logo everywhere; logo only where there is room.
- Print files (5 cm bleed) live outside the repo in the project files folder hayat-design-poster/round3/.

## v484
- site3d: Mandi wall gets a minimal gold camel, date palm, crescent and lantern; walkthrough video re-rendered.

## v485
- site3d: cheerful cartoon Yemeni nomad riding the camel on the Mandi wall; video re-rendered.

## v486
- site3d gallery: round 4. Red pillar redone in 3 white cartoon options (full height, eye-level panel, chai-master art); white cartoon second options for Choorum Meenum and Mandi; video pillar shot updated.

## v487 — forecast counts catering partially, by size (was v478 locally; renumbered after a concurrent 3D-site push) (Majid's rule)
- catW(amt): FC_CAT={med:15000,big:30000,wMed:0.5,wBig:0.25}. amt≤₹15k → 0.5 (medium counts ~half), ≥₹30k → 0.25 (big counts ~quarter), linear between (e.g. ₹18k → 0.45). Tunable constant.
- preFor(day) now returns the forecast add WEIGHTED by catW per booking: inn/billed/add = Σ amt×catW(amt); plus raw innRaw/billedRaw/addRaw for display. Every forecast use of preFor().add (~12 sites: fcToday, tomorrow, chFc, tmCard, etc.) now counts catering partially. The pre-booking sheet shows the REAL ₹ (Entered/billed = raw) and "forecast counts ₹Y (big orders count less)".
- DELIBERATELY LOW RISK: only the discretionary known-pre-booking ADD is scaled; the tuned catering-out baseline (cnrev/fcHours/self-correction) is UNTOUCHED, so no forecast re-tuning / no regression on normal days. By design the forecast now sits below the actual on big-booking days (the full actual is the record, v477). If Majid wants known bookings counted more fully, raise FC_CAT weights. A fuller version (size-weighted PAST catering back into the baseline) would need replay-validation and is not done.
- Verified: parse OK, Live/Sales 0 card + 0 console errors. catW math checked (₹10k→.5, ₹18k→.45, ₹35k→.25).

## v488 — phones: reinstall no longer duplicates, endless call/SMS feeds, payment SMS → bill match, unsaved customers
Majid, 17 Dec: retrieving phone data is painful (pick a date, click refresh, change phone); same-name phones confuse; reinstall makes a duplicate; a phone deleted by mistake is lost; wants a live GPay/bank payment-SMS feed matched to bill payments on Live; and the biggest problem — the cashier never saves customers, so WhatsApp-status offers never reach them.
- **Reinstall dedup (cloudflare/phones/worker.js + phones-app).** `/join` now takes `fp` = ANDROID_ID (same across a reinstall of an app signed with our key). A phone with a known `fp` reconnects to its OLD record (same id + token), and a soft-deleted one is un-deleted — no duplicate, no lost history. New columns `devices.fp`, `devices.del` (ALTER in ready()). `up()` backfills `fp` from the heartbeat so an app that UPDATES (not reinstalls) also dedups next time. Auto-name tags same-model phones apart ("Samsung SM-A075F #3f2a"). Collect.androidId()/phoneNumber() (number is best-effort, only if a phone permission already exists — none added, GPay-safe); sent on /join and in hb (`fp`, `num`).
- **Soft delete + recovery.** `/owner/remove` now sets `del=1` (was a hard DELETE). New `/owner/removed`, `/owner/restore`, `/owner/wipe` (wipe only a removed one). `/owner/devices` filters `COALESCE(del,0)=0`. phones.html Phones tab: "🗑 Removed phones" card with Bring back / Forget; every phone row shows a `#id` tag, model, Android, phone number, battery, last seen.
- **Endless Calls + SMS feeds (Phase 2).** New `/owner/feed?kind=calls|sms&dev=&before=&limit=` (cursor = oldest row's `at`). phones.html Calls tab and Messages→SMS are now one newest-first list with a sticky date marker per day, an IntersectionObserver that loads older rows at the bottom ("Show older" fallback), and new rows prepended at the top while near the top — no date-pick, no refresh. WhatsApp (notes) stays day-based. The date bar is hidden on feed tabs (only the phone filter shows).
- **Payment SMS → bill match (Phase 3, owner.html Live).** New `/owner/pay?from&to` runs payInfo() over the SMS table (Indian GPay/PhonePe/Paytm/bank wording) and returns money-IN texts {amt, dir, upi, vpa, from}. owner Live `payCard()` (data-ck payCard, floor colour): each payment lined up with a settled bill by amount (±₹1) + time (≤9 min), "✓ bill #token" or "⚠ no bill of ₹X near this" (cash kept / wrong entry); summary total + N matched. shpLoad also fetches /owner/pay. Only shows when a cashier phone is capturing bank SMS. LIMIT (told Majid): call→order mapping to VMENU orders is impossible — VMENU stores NO customer phone (v401/v481); only online `orders` have one, which owner.html doesn't load. Not built; payment matching is the achievable "smart" link.
- **Unsaved customers (Phase 4).** New `/owner/unsaved?days=` — distinct mobiles (`^[6-9]\d{9}$` after last-10-digits, so bank/OTP senders drop out) seen in incoming calls/SMS with saved=0, merged across number formats, with call/miss/SMS counts + last seen. phones.html Today tab card "📇 Customers not in contacts": tel + WhatsApp links and "⬇ Save all as contacts (.vcf)" (client-side vCard, "Hayat customer <last4>") so Majid imports them to Google Contacts and status offers reach them.
- Tests: scratchpad/t-phones457.mjs (30 checks over an in-memory SQLite D1 shim: reinstall dedup, soft-delete/restore/wipe, feed pagination + filter, payInfo amounts/UPI/VPA, unsaved mobile rules). worker + both pages parse clean; phones.html sign-in shell renders with 0 console errors in the browser pane against the live worker. Deployed hayat-phones (schema ALTER ran on first request). NOT tested on a real phone: the Android fp/number send, dedup end-to-end, and the live owner-token paths (no office code on this machine — Majid signs in to verify).

## v489 — repeat-caller flag (knowing who's calling, from the call history)
Majid, 17 Dec: after I found that call→order matching is impossible (VMENU bills carry no phone; the online `orders` collection is 44 mostly-test records with 0 delivery and the `customers` book is 6 test rows — both unused), he chose the repeat-caller flag instead: surface "this number is a regular" from the phone call history alone.
- Worker `/owner/callers?days=14` → `{callers:{<n10>:{c,miss,first,last,saved}}}` counting incoming calls (in/missed/rejected/elsewhere) per last-10-digits across ALL phones, kept only for numbers with c≥2.
- phones.html: `repeatTag(num)` chip on every call row (Calls feed, Today, never-called-back, history) — "🔁 4× / 14d · 2 missed" (red when ≥2 missed). Loaded once on sign-in, refreshed every 5 min.
- owner.html Live shpCard: a "🔁 N regulars called today" block under the summary listing up to 4 repeat numbers that rang today with ✓ answered / ✗ not picked, each a tel: link.
- Why not call→order: the data to match against does not exist (see above). The real fix for genuine call-to-order linking is to capture the phone at the counter so orders gain a number — offered to Majid, not built.
- Tests: scratchpad/t-phones457.mjs now 33 checks (repeat counted, single call not a repeat, saved repeat flagged). Both pages parse clean; worker deployed.

## v490 — one place for cancellations (owner app)
Majid, 17 Dec: "many sections redundant on cancellation; we need a comprehensive single place, probably a separate menu item" + "a clear, nicer, consistent view, proper analysis and good dig-down."
- New bottom-menu item **❌ Cancellations** (TAB/PTAB 'voids') for BOTH day and period, holding the full cxCard (v451/v471): look-back chips (7/28/56 days or the period), KPI tiles (today vs usual, % of sales, bills that vanished, gone-then-re-billed, joined), ₹-removed-per-day chart, 🚩 vanished bills, 👤 per-waiter/cashier drill tree (tap a name → every removal with before/after-bill tag, each a drill-to-bill), 📝 by reason, 🍽 most-removed dishes, 🕒 by hour, 🔎 "worth a look" auditor flags (💳 after paid, ⏱ made-then-removed, ❓ vague reason, over-removers), picture export. Day view also appends riskCard ("🛡 Fraud & unusual watch") below it; period keeps cxCard(RNG) alone (it already carries the flags). PG_N.voids header added.
- Removed the duplicates: cxCard off the Sales day grid; voids() + riskCard() out of the Sales "More breakdowns" fold (both layouts); voids() label dropped from the fold descriptions; "Cancellations · by person" mini off the period People tab. Period Cancellations was already cxCard(RNG) (the `else` PTAB branch) — unchanged. The old voids()/voidCard/voidBy remain defined but unused (harmless).
- Verified in the owner-test harness (real Firestore, office stub): day More → ❌ Cancellations renders cxCard (6 waiter trees, 262 drill-to-bill links) + riskCard, 0 card-draw errors; Sales shows no cxCard/riskCard/old-voids anywhere; owner.html parses clean. No worker/APK change.

## v491 — phones: payments merged (SMS + GPay notifications) · fleet health · 1-click update
Majid, 17 Dec (first batch of six; the no-APK three).
- **Payments received** (owner Live payCard): /owner/pay now reads BOTH bank SMS and GPay/PhonePe/Paytm notifications (notes table, gated by PAY_APP = payment-app package/title), runs payInfo over each, and DEDUPES — a bank SMS and the app's notification for the same ₹ within 3 min become one payment (src 'both', keeps the UPI ref). Each row shows ✉ SMS / 📱 app / ✉+📱. Still matched to a settled bill by amount ±₹1 + time ≤9 min. Card retitled "Payments received".
- **Fleet health** (phones.html Phones tab): new 📱 Your phones card — "N connected · M active now · K quiet", reinstall-keeps-same-phone note. Rows sorted active-first; each shows the app (Hayat Phones/Cashier) + version + "up to date / ⬆ update waiting · Update now"; a quiet phone whose model matches an active one is faded with "looks like an old copy — remove it". "Remove N quiet (>2 days)" bulk tidy (soft, recoverable from Removed phones).
- **1-click update**: /owner/updateall queues the `update` command to every non-deleted phone that is behind (hb.upd>hb.ver) and bumps its fast flag. "⬆ Update all (N)" button on the fleet card; per-phone "Update now"; owner shpCard shows "⬆ N phones on an old version · update with one tap ›" linking to phones.html?tab=phones.
- Worker tests scratchpad/t-phones457.mjs now 40 (payment SMS+notif merge/dedupe, WhatsApp chat excluded, standalone GPay notif, update-all queues only the behind phone). phones.html + owner.html parse clean; worker deployed (264f24b8). No APK change.
- STILL TO DO (the APK three, next): cashier WhatsApp vendor-bill images → browse/identify-new → sync to spends (stock.html OCR); dining-phone usage tracking (which apps, VMENU open-time during service).

## v492 — phones: vendor WhatsApp bills → spends · dining-phone usage tracking
Majid, 17 Dec (the APK three of the six).
- **Vendor bills from WhatsApp → spends.** Cashier app (Photos.java): when the owner turns on "Read vendor bills from WhatsApp" (cfg.wabills) the phone also sends images from WhatsApp buckets (src=wa, forward-only from when switched on; camera stays src=cam), capped 20/sync — GPay-safe, still only READ_MEDIA_IMAGES, no new permission. Worker: photos table + src/bucket columns (ALTER in ready); /photo stores them; /owner/photos returns them. phones.html Photos tab: filter All / 📷 Camera / 📱 WhatsApp, a green NEW badge on images arrived since the last visit (localStorage hayat-ph-seen, fixed per visit in phLoad), and in the big view "📥 Sync to spends" → stock.html?phimg=<dev>|<id>&day=. stock.html loadPhImg(): pulls the image from /owner/photo with the phones owner token (same-site localStorage hayat-phones-own), runs the existing StockRead OCR, files the bill to its day. Toggle on the cashier phone card.
- **Dining usage.** Hayat Phones (dining role) sends, at most every 15 min, today's per-app foreground time (UsageStatsManager.queryUsageStats, needs usage access it already asks for): hb.use = [{p,n,ms}] top 10, own package excluded. phones.html Phones tab usageHtml(b,c): "📊 Used today" with the work app (cfg.app, the order-taking app) first as ✓ name · time · % of screen time, then the rest — so Majid sees if the phone is on VMENU or on WhatsApp/YouTube during service. owner shpCard dining rows show a one-line "📊 <top app> N%".
- Worker tests scratchpad/t-phones457.mjs now 42 (WhatsApp bill photo stored with src=wa + bucket; everything from v491). worker + 3 pages parse clean; worker deployed (a0d0d21b). APK (Photos.java + PhoneService.java) builds on push via phones-apk.yml.
- NOT verifiable here (needs a real phone): the WhatsApp image send, the usage query, and the owner-signed-in Photos/fleet screens. Limits told to Majid: WhatsApp images are forward-only from enabling (not old days); turning it on uploads ALL new WhatsApp images (memes included) for Majid to pick the bills from — capped, and he can turn it off.
- This completes the six 17-Dec asks (v491 did payments-merge, fleet health, 1-click update).

## v493 — owner app reads the cashier's spends (cash.html)
- Majid, 17 Dec: spends typed on the Day close page (cash.html → Spends, Firestore cash_exp/{day}.lines {vendor, cat, q, unit, amt, mode cash|gpay|split, cash, gpay, n, by, at}) were never read by the owner app. Now: spxLoad also reads cash_exp for the range (o.cx = cashier total, its lines join o.lines, o.vm = max(photo-missing, cx)) so the Spends check marks such days "In the app, not in VMENU" with the items, and spGap / profit use max(photos, paper book, cashier page) − VMENU. daySpendCard adds cxBlock(d): "📝 Entered by the cashier" table (paid to, group, qty, cash / GPay / split) + "VMENU is missing ₹X" / "✓ Same as VMENU" (cxLoad getDoc, 60 s cache).
- Tested in the harness with a test cash_exp doc on 15 Nov (2 lines ₹2,000, one split) → shown with cash ₹1,500 / GPay ₹500 and the gap; test doc deleted. cash.html lists only the last 70 days.
- Service: daylog.py refresh_balances re-reads the till close of the last 2 days while still open (16 Dec close was missed); zip rebuilt (commit abc924c). PC sync ownership moved here from the Telegram thread (memory vmenu-spend-writeback).

## v494 — probe_spend: watch one VMENU spend before any write-back
- Majid, 17 Dec: write-back must copy exactly how VMENU stores a spend; ONE database login only (the config.ini one, never a new user or credential).
- local-service/probe_spend.py + probe-spend.bat (read-only, in the service zip + dbq.html download): picture of every table (COUNT, MAX of the int primary key, MAX of every timestamp/datetime column) → the cashier saves one spend in VMENU → fresh connection, compare → every NEW / CHANGED / GONE row of every touched table → probe_spend.txt + Firestore svc_result/probe-spend-<time> {kind:'probe-spend', text}. `probe-spend.bat after` compares with the saved picture. Offline test with a fake database passes.
- Known from the Sep probe_report (schema only): svr_inv_purchase_item_parent (id, supacid, donetime, bill_no, Bill_total, counterid, sync…), svr_inv_purchase_item_details (purid, itemid, unitcoast, quantity, ptotal, qty_lft…), act_paymentorrecipt (transactionid, invoiceid, creditaccountid, dabitaccountid, amount, acttype, transaction_type, counterid, sync…), act_ledger_parent, svr_supplerparent (acid → ledger). Unknown until the probe runs: stock-flow / outstanding / log tables VMENU also touches, how ids are made, the sync flags.

## v495 — Spends · day by day · one service-files menu, no password
- Majid, 17 Dec: "useless thing… no date, nothing… no day wise breakup of spends anywhere". sddCard(DAY) is the FIRST card on day Money → Spends (simple + full): one row per date (7 / 14 / 31 / 62 days, SDD.n), spent = max(VMENU paidOut, cashier page cash_exp, paper cashbook_hist) + sales, two bars (spent / sales), weekend shaded, plain status (✓ in VMENU · same as paper / ⚠ only on paper / ⚠ only on the cashier page / entered in VMENU on the next day instead / VMENU holds another day too / nothing entered anywhere / today: entered at night). Tap a date = VMENU bill lines (spRows → spTable, loadDay on open) + paper figure + cxBlock + "open this whole day". Head: spent, a day, % of sales, days not in VMENU.
- Paper-vs-app card (spReco): the dates were hidden on phones (class itw hides the first column) → class sprec, full dates, plain title "Days the paper book has spends but VMENU does not".
- Owner More menu: ONE item "⬇ Shop PC service files" → dbq.html (was a direct zip link + "Service setup + DB query"). dbq.html: password step removed (query tool needs none), the query tool folded under "Advanced (not needed)", copy step names all four files.
- Spend / payment Telegram alerts handed to the Telegram thread (local_3532c0fa…), which owns telegram.js and the phones payment merge.

## v496 — owner pop-ups for spends and payments (instant)
- Majid, 17 Dec: in-app pop-ups too, instant. Same alToast / 🔔 switch as bills; first look of the day = baseline (no flood).
- 💸 cashier spend: alSpendWatch() onSnapshot cash_exp/{bizToday()} (re-subscribes when the day turns, every 60 s check); new line id or a changed amt → "₹X 💸 spend · vendor", group · qty · cash/GPay/split · by, "not in VMENU until entered there".
- 💸 VMENU spend: alVmSpend(DOC) on every live day-log snapshot; a new / changed purchase bill → "spend entered in VMENU" with the supplier and first 4 lines; a payout without a bill → "paid out in VMENU".
- 💰 / 📤 payments: alPayPoll() every 60 s (page visible, phones owner token hayat-phones-own) → hayat-phones /owner/pay (already merges a bank SMS and the app notification of the same ₹ within 3 min); id = dir|amount|minute so a payment pops once; dir 'out' → "📤 paid" (red). /owner/pay returns money-IN only today — the Telegram thread is adding OUT in cloudflare/phones/worker.js.
- Test hooks window.__OWN.alVm / alPay / alm. Harness: VMENU spend pop-up and payment pop-ups (in + out, no repeat on the next poll) checked; the cashier-page pop-up was not seen live (the harness reads a document once).

## v497 — Telegram: INSTANT alerts for cashier spends and payments (in + out), deduped
- Majid, 17 Dec: "when a new spend is entered by cashier we shall get notification like we got on new bill. also notification for any new paid or received payment sms or notification read, first consolidate don't send duplicate notification." He chose **Instant** (bills stay hourly).
- Telegram worker cron TG_CRON '2,17,32,47' → **'* * * * *'** (every minute). Bills still once an hour (minute===2 UTC = :32 IST); the new feed runs every minute. hayat-traffic now has 2 crons: '*/15' (traffic/news/outlook) + '* * * * *' (Telegram).
- **tgFeed(env, fs, now)** in cloudflare/traffic/worker.js, called from tgRun after tgCalls. Two parts, state in settings/tg_feed, first run of a day / first ever = a SILENT baseline (no flood):
  - **💸 Cashier spends** — reads cash_exp/{business day}.lines (written by cash.html), alerts each NEW line id (key = at|amt|vendor): "💸 Spend · ₹1,200 · K-P CHICKEN · 5 kg · Chicken · cash · by <name>". Tender cash / GPay / split (cash ₹x + GPay ₹y). Needs kinds.spend.
  - **💰 Received / 📤 Paid** — payments IN and OUT, pulled from the phones Worker over a 2nd service binding **PHONESPAY → hayat-phones#Pays**. Dedup is DOUBLE: the phones Pays entrypoint (payFeed) merges a bank SMS and the app notification for the same amount within 3 min into ONE (src 'both'), and tgFeed de-dups again by key (dir|round(amt)|round(at/180000)) across its per-minute runs (st.paySent, pruned > 30 min). Needs kinds.payin / payout.
- cloudflare/phones/worker.js: **payFeed(db, from, to)** (IN+OUT, deduped, each payment gets a key) + **export class Pays extends WorkerEntrypoint { recent() }** = payFeed over the last 12 min. payInfo already detected dir in/out; /owner/pay stays IN-only (v491) and is unchanged.
- TG_KINDS0 (telegram.js) + owner tgSheet TG_KINDS/TG_DEF: + spend, payin, payout (all default ON; toggles in owner More → 📨 Telegram alerts). wrangler.jsonc: + PHONESPAY binding.
- STILL GATED on Majid: TG_TOKEN secret is not set, so tgRun returns {off:'no TG_TOKEN secret'} and nothing sends yet. Once he runs `npx.cmd wrangler secret put TG_TOKEN` in cloudflare/traffic and messages the bot, bills (hourly) + spends/payments (instant) all flow.
- Tested: scratchpad tgtest.mjs (18 checks, real functions extracted from source: payInfo in/out, payFeed SMS+notif dedup to one / in+out separate, tgFeed silent baseline, new spend + payment OUT alert, old line not re-sent, no re-send when nothing new, payout-off = only IN, not-connected = off). node --check on both workers; deployed hayat-phones (Pays) then hayat-traffic (PHONESPAY resolved, crons */15 + every-minute). NOT tested live (no token).
- v497b: /owner/pay gains ?dir=all (adds money OUT for the owner-app pop-ups alPayPoll); default stays IN-only so payCard's bill-matching is unchanged. Dedup is now per-direction (IN ₹500 and OUT ₹500 within 3 min stay separate). src values are 'sms' | 'app' | 'both' (not 'notif'); each pay keeps dir/amt/at/src/from/vpa/upi. alPayPoll must call /owner/pay?...&dir=all to receive OUT.

## v498 — the shop PC looks after itself for weeks (self-update, repair from anywhere)
- Majid, 17 Dec: he leaves town for a few weeks with no access to the shop PC. Bootstrap ONCE by hand (copy the zip incl. watchdog.py); after that it updates itself.
- watchdog.py (every 5 min, SYSTEM): auto_update() once an hour reads local-service/update.json from the site (Pages, fallback raw.githubusercontent) {v, files:{name: sha256}} for daylog.py, vmenu_sync.py, watchdog.py, probe_spend.py, probe-spend.bat, publish.py, probe_today.py; each changed file must match its sha256 (half-published site refused) and compile; old copies → backup/<time>/ (last 6 kept); os.replace; a fresh python must `import daylog, vmenu_sync` or the backup goes back and the version is marked bad. trial_check(): after 8 min a quiet Day Log (log age > 6 min or a Traceback) = old files back + version bad; 20 healthy min = kept. keep_awake(): powercfg standby/hibernate-timeout-ac 0 once a day. State logs/update.json; health gets svc {v, at, trial, err, checked, bad}. Off: config.ini [update] auto = no. config.ini / firebase-key.json / .venv never touched.
- daylog.py: watch_the_watchdog() each tick (watchdog log quiet 20 min → schtasks /Run, re-create the task if gone; 15-min throttle). svc_cmd {op} = care action run in its own detached process (`daylog.py op <id>`, the tick dies at 55 s): status, logs (daylog|sync|watchdog|publish, n), restart, update, rollback, resync (days ≤ 60). No shell, fixed list.
- dbq.html (owner More → Shop PC service): 🩺 health & repair card (live vm_meta/health: ok / silent N min, service version, task problems, last round) + buttons Restart / Update now / Show the Day Log / Full check / Resend last 14 days / Undo the last update.
- RELEASE RULE for service files: `git add local-service/<files>` then `python tools/make_update_manifest.py <v>` then `git add local-service/update.json` (the manifest hashes the STAGED git copy = what Pages serves; CRLF working copies would not match). Rebuild apk/hayat-service-update.zip too.
- Offline test (fake site): applies a change, backs up, hourly throttle, keeps after 20 healthy min, refuses a mismatched or broken file, rolls back an import failure and never retries that version, rolls back when the Day Log goes quiet, auto=no respected — 12/12.

## v500 — Telegram: shop-PC watchdog (Majid away)
- Majid leaves town for weeks; the shop PC must be watched remotely. New "pc" Telegram kind (default ON, instant) in tgFeed, reads vm_meta/health {at:'YYYY-MM-DD HH:MM:SS' IST, ok, tasks:{name:{ok,note,logAge}}, svc?:{v,err}}. State in settings/tg_feed. One alert per incident:
  (1) health.at older than 20 min → "🖥 Shop PC silent N min (power / internet / PC off?)", then "✅ Shop PC back" when fresh. SUPPRESSED during the shut hours 01:00–10:30 IST (PC may be off on purpose) so Majid isn't woken nightly.
  (2) ok=false on 2 health updates in a row (counted by distinct health.at, not per-minute cron run) → "⚠ Shop PC: <failing task: note>". Once per incident.
  (3) svc.v changes → "🔄 Shop PC service updated to vN"; svc.err matches /rolled back|put back/ → "↩ Shop PC update rolled back: <err>". (svc is written by the PC's v498 service; absent today, guarded.)
- First health update seen = silent baseline for ok/svc (no alert on a pre-existing state); silence is NOT baselined (a PC already down when watching starts is worth knowing).
- TG_KINDS0 + owner tgSheet: + pc (default ON). The early-return guard now includes pc. Tested: scratchpad pctest.mjs (12 checks: baseline, silent open/closed/back, ok-false 2-in-a-row + not-1st + not-repeated, svc update + rollback, pc off). Deployed hayat-traffic. Still gated on Majid's TG_TOKEN.
## v501 — live service view tested on an open day · three small fixes
- Tested 17 Dec on the real live day (23:04, shop open), on the same log cut back to 20:05 (bills made later removed, bills paid later reopened; clock set to 20:05) and just after closing (00:20): Live + Sales at 390 and 1440 px, no card errors, no page errors, no sideways scroll. Next customer, Demand ahead, still-expected line, now line, tables, last-order boxes all show during service and Next customer / Demand ahead / still-expected hide after closing.
- liveStrip said "+n% vs usual Thu by now" while the number follows the "Compare with" choice (default the morning forecast) - now uses usualByNow().lab ("vs the morning forecast by now").
- News: a hartal named in another state or country is not "⭐ matters for Hayat" (NEWS_AWAY in owner.html, AWAY in cloudflare/traffic/worker.js why(); 17 Dec: a Kharar, Punjab Congress hartal was starred). The app overrides the stored imp for such items.
- Top-bar pills: the shophours snapshot now redraws healthPill + stamp. When the PC health record landed first, the pill used the 00:30 default close and said "shop PC silent 80 min" at 00:20 on a 00:00-close day until the 60 s refresh.
- Test harness: browsers now run in Asia/Kolkata (timezoneId). In UTC the app showed IST data with UTC clocks (news "Read 5:00 pm", roads "for 17:00", by-now sums 30 min off) - test artefacts, not app bugs; real phones are on IST.
- Harness server re-reads vm_meta/health every 2 min (was 6 h: a cached check-in made a false 'shop PC silent' bar in tests).

## v502 — Cash book falls back to the VMENU till close · Balance sheet readable on phones
- Majid, 18 Dec 1:28 am: "why are the 2 cash entries missing, aren't we still pulling the day close numbers?" The Cash book (cbCard) read only the cashier page (cashbook, last entry 15 Dec) and the paper-book photos (cashbook_hist, to 15 Dec), so 16 and 17 Dec were missing. The shop PC DOES send VMENU's till close every minute (vm_daylog.balances / vm_meta/days bal): 16 Dec counted ₹11,19,020 (cash ₹10,72,570 + card ₹46,450, closed 01:17); 17 Dec till still open at 01:28. On 13–15 Dec the till close cash / card equal the cashier's paper cash / GPay to the rupee.
- cbTill(d): VMENU till close as {cash: bal.cash, gpay: bal.card, src:'till'} when the day is closed (counted set); DOC only for the SHOWN day (DOC is DAY's log, never another day's - a first cut showed a fake 17 Dec row while viewing 16 Dec). cbGet falls back to it; cbSorted adds every INDEX day with a till close. Rows from the till carry a small "till" tag; an open till shows "till not closed yet · opened with ₹X". The cashier page / paper still win when present.
- Balance sheet (balSheet) on phones: its table used class itw, whose v417 phone rule hides the first column = the DATE; the KPI boxes had no layout (text ran together, Paid out cut off). Now table.balt: phones show Date · Sales · Spent · Balance with "cash · GPay", "± vs the day before" and "from the till close" under the balance; Cash / GPay / Change / Off columns on laptops. .kpis.balk = 4 boxes on laptops, 2 × 2 on phones.
- Reading for Majid: 15 Dec short ₹46,615 and 16 Dec over ₹49,399 roughly cancel (net +₹2,784) - money left the drawer on 15 Dec and came back on 16 Dec, or the 15 Dec count was off.
- Tested on the harness (real data, IST): Cash tab today (open till) and 16 Dec at 390 + 1440 px, 0 card / page errors, no sideways scroll.

## v503 — every till close in Firebase · balance sheet fixed · cashier page in the menu
- Majid, 18 Dec: day-close values the cashier types into VMENU must reach Firebase, ALL history too; the Cash page had no dates (scrolled off) and 16–17 Dec were blank.
- daylog.py till_history(): every svr_counterstatusparent row (read-only, one query) grouped by business day (opentime − 05:00) → vm_meta/tillhist {at, n, first, last, d:{day:{opening, expected, counted, cash, card, credit, diff, close, by, reason, counters, open}}}; every 6 h from the tick, op 'tillhist' forces it. Reaches the shop PC by self-update (update.json v503).
- owner balDay(): paper book → day index bal / live DOC → TILLHIST. Short / over column = VMENU's own counted − expected on till days (was blank), paper discrepancy on book days. Change only when the day before is known (first row showed +₹8.7L). Full sticky date column ("Wed, 16 Dec"), open day says "till open · started with ₹X". Range chips This month / Last 30 days / 3 months / Everything (BALR; Everything starts at TILLHIST.first).
- BUG FIXED (days()): a cached index entry was replaced only when updatedAt was newer, but refresh_balances merges only bal → a late till close never showed. Now bal differences are merged too.
- More menu: "💵 Cashier page (spends & day close)" → cash.html.

## v504 — phones: full call + SMS history (not just 3 days)
- Majid, 18 Dec: a freshly installed phone (his vivo) "fetches only call records, not all, and not contacts". Cause: Collect.calls()/sms() backfilled only the last **3 days** on first run; there was no path to older rows. Now first run (lastCall/lastSms < 0) reads the **whole** call log / message store, ASC, capped at BACKFILL=400 rows per check-in (advances the cursor each run), so the full history fills in over a few check-ins without one giant POST. Worker dedups by PRIMARY KEY(dev,cid), so a reinstall re-sending old rows is harmless. Existing phones (last ≥ 0) are unaffected — they stay on the forward `_ID > last` path.
- Contacts are unchanged and already work: who() looks up each number via PhoneLookup (READ_CONTACTS). A blank name = the number is **not saved** on that phone (the real gap — the cashier rarely saves customers). Fix stays: Today tab → "Customers not in contacts" → save-as-vCard (v488), and check the phone granted the Contacts permission (the Phones tab shows ✓/✗ contacts per phone).
- APK only (Collect.java). The live Calls/SMS pages are already endless-scroll feeds with no date-pick (v457); phones.html is served fresh (not in SW CORE), so no stale-cache issue.

## v505 — WhatsApp Status maker (owner app)
- Majid, 18 Dec: manage WhatsApp Business from the owner app — Status, catalog, profile, broadcasts. HARD LIMIT confirmed (Meta docs): WhatsApp **Status cannot be posted by any API** (only paid ads-in-Status via the Marketing API); unofficial libraries get business numbers banned. Catalog / profile / broadcasts need Majid's Meta Business setup + a System User token (gated on him; broadcasts also move a number onto the Cloud API, losing the WA Business app on it). See memory [[whatsapp-business-plan]]. So the first, zero-setup piece is a Status **helper** (image maker; posting stays a one-tap manual step).
- stStatusCard() (first on Insights → Google & Insta, and a "Promote" section at the top of the Around bottom-tab): pick a dish (today's top dishes from itemsOf + evergreen, or Custom), price (blank = none), headline, caption, and a style (Green / Cream / Night) → a live 300×534 portrait poster (#waPoster, inline-styled, brand colours: deep green / gold #EFCE86 / cream, "HAYAT · FISH & MANDI", dish, ₹price, caption, footer Order · 8296 786 116 · @hayat_fish_n_mandi · NH 966). State WST (localStorage hayat-wast). wstPaint() updates the poster in place on input (keeps focus); select/style changes full-render.
- "📲 Share to WhatsApp Status" (wstShare): html-to-image toBlob at pixelRatio 3.6 (≈1080×1920) → phones (hover:none + canShare files) navigator.share({files,text}) with the caption ALSO copied to clipboard (so he pastes it on the Status), then he picks WhatsApp → My Status; laptop downloads hayat-status.png + copies the caption. Reuses h2iLoad() / the app's html-to-image.
- NAME CLASH fixed: my wiring fn was named stWire, colliding with the existing Sales-trend stWire (line ~7051, last declaration wins) → renamed to **wstWire()**; added `wstWire()` to the render wiring list after gbWire().
- Tested on the harness (laptop): card on Around + gbiz, 0 card errors; dish select = today's top dishes; price/caption/style live-update the poster; Share → 919 KB PNG downloaded + caption copied; toPng dataURL 1080×1920. NOT tested: a real iPhone share sheet → WhatsApp → My Status (the one manual step), phone-width by eye (responsive CSS: poster 300px, @media 640px stacks).

## v506 — Balance sheet rebuilt as a day-by-day ledger
- Majid, 18 Dec: "so confusing when we don't have a sale number, spend number and yesterday's balance". balChain(from,to): every day = yesterday's counted balance + sales (VMENU's day sales: revPC / DOC.revenue / paper book) − spent (paper book, else VMENU paidOut) = should have; counted at closing (cash · GPay); short / over = counted − should have. This is exactly the cashier's paper-book rule (checked 3–14 Dec: matches the book's own difference to the rupee; the book writes it WITHOUT a sign).
- balSheet = one receipt card per day (newest first, .bday grid), open day "should have now · till not closed yet", red "big gap — bank?" at ≥ ₹20K, "spends missing" when spent is 0, "the cashier's own book wrote only ₹X" when the book differs (15 Dec: −₹46,615 vs book ₹1,815 → money banked). KPIs: Balance now, Sales − spent, Short / over total, Balance moved.
- VMENU's own expected / diff is NOT used: it is ₹12K–₹70K "short" every day and never matches the book.

## phones v506 (18 Dec) — save customers onto the phone · call-back time
- Majid: no one saves customer contacts at the shop; after 2–3 days unsaved, we save them; notify on a missed call not returned; keep missed-call tracking; how long to call back matters.
- **Save onto the phone** (new, GPay-safe — WRITE_CONTACTS is not accessibility): phones.html "Customers not in contacts" → "📲 Save N onto <phone>'s contacts" (N = mobiles seen 2+ days ago, still saved on no phone) + a phone picker (defaults to a cashier, else non-dining). → `/owner/savecontacts {id,people}` stores KV `savelist:<id>` (merged, deduped) + queues cmd `savecontacts` + fast flag. The phone's Cmd.saveContacts() GETs `/pull` (device token, returns+clears the list), writes each via ContactsContract raw-contact insert into the default account, skips numbers already in contacts (PhoneLookup), returns "saved N · M already there". Needs WRITE_CONTACTS (added to main manifest → both flavors; requested in the setup wizard's perms step). Default name "Hayat customer <last4>" unless a saved name is known. The old .vcf download stays as "⬇ Or download .vcf".
- **Call-back time**: Today tab call card already had never-called-back + called-back-late (callbacks()); added a "typical call-back time" KPI = median gap of returned missed calls (+ "N slow" >15 min). New worker `/owner/callback?days=` aggregates episodes across days (episodes/returned/notBack/medianMs/slow + list) for later use — missed/rejected opens an episode, the next out-call or answered-in closes it with the gap; still-open = not returned. Logic tested (scratchpad t-cb.mjs, 5 checks).
- **Missed-call-not-returned alert** already exists (v488 missedPending + hayat-traffic `tgCalls` Telegram cron, gated on TG_TOKEN which Majid has not set). **Missed-call tracking**: the calls table keeps every missed/rejected (type column). Nothing new needed there.
- Worker deployed (16e4adb5). APK builds on push (phones-apk.yml). Phones must UPDATE to get WRITE_CONTACTS + the savecontacts handler; then the contact in the setup wizard asks Contacts (read+write) together. NOT tested on a real phone: the ContactsContract write, the account it lands in, the live save round-trip.
- Shared-folder note: owner.html + sw.js were another session's uncommitted v506 (WhatsApp Status/owner) — left untouched; committed only worker.js, phones-app/*, phones.html.
- v507: laptops / big screens (>= 900 px) show the same ledger as ONE table (.btab, table.balt2: Date · Yesterday's balance · + Sales · − Spent · = Should have · Counted at closing (cash · GPay) · Short / over · Note); phones keep the day cards (.bgrid). Majid, 18 Dec.
- v508: KPI 'Balance moved' renamed 'Money in hand grew' (first count -> last count, both dates shown). Sales − spent now counts CLOSED days only, so the boxes add up; a line under them says it: 'Sales − spent +₹50,866 + over ₹2,331 = money in hand +₹53,197 · closed days 01/12 – 16/12'. (Before, today's open day was in Sales − spent but not in the balance, so they didn't match.)

## v509 — Google profile links (Around + Insights → Google & Insta)
- gbLinksCard(): Reply to reviews, Performance this month, Edit profile (google.com/search …#mpd=~<loc>/editprofile/info), Business Profile Manager, Hayat on Maps, review link for customers, Google support emails (Gmail search). GB_LOC 8011079074330531994 / GB_FID 6866265905315816486. The profile is owned by Zaman's Google account (not hayatfishandmandi).
- Checked 18 Dec: posting works again (Google replied 7 Dec), Irumbuzhi profile permanently closed, Chinese restaurant category live, Google had rewritten the WhatsApp chat link to http:// — https saved, pending review.

## phones v509 (18 Dec) — missed-call analysis (date range, all phones) · contacts from every phone · phone info · wake limit
- Majid, 18 Dec, while updating/pinging phones: more phone info (two "samsung SM-A075F" confuse him); missed-call analysis last 2 weeks or from–to across all phones; pull every call history (already done, v504); contacts from all phones; "can the owner app wake the phones?"
- **WAKE (honest answer, told Majid)**: NO, not reliably. Android blocks server-initiated wake without a push channel (FCM), which is not set up. Phones poll every 2 min; Doze / Samsung battery manager kills the service; the watchdog alarm (v440b) restarts it ~every 15 min but Doze can defer it. His 4 phones last checked in 14–100 min ago despite battery-unrestricted. The real fix = add FCM push (APK + worker + a Firebase app/server key) — flagged as the next build, NOT done.
- **Missed-call analysis** (phones.html new "📵 Missed" tab, pgMissed/mcLoad): worker `/owner/callback` now takes `?from=&to=` (ms) as well as `?days=`; returns episodes/returned/notBack/medianMs/slow/savedShare + `perPhone` breakdown + list (not-called-back first). Chips Last 2 weeks / Last 30 days / This month / Pick dates (date inputs). KPIs + By phone + 🔴 Never called back (tel + WhatsApp links, repeatTag) + ✓ Called back with the gap. Removed/replaced phones still show their call history under their raw id.
- **Contacts from every phone** (new "📇 Contacts" tab, pgContacts/ctLoad): worker `/owner/contacts` merges all phones' address books by number (name + which phones hold it) + `perPhone` counts; `/owner/pullcontacts` queues a `contacts` command to every phone. Device `/contacts` upload endpoint (first=true clears that phone's set, 500/batch, ≤4000). New `contacts` table. APK Cmd.pullContacts() reads ContactsContract.Phone (DISPLAY_NAME+NUMBER), uploads in 500s — needs READ_CONTACTS (already granted, both flavors, GPay-safe). Contacts show 0 until phones update + check in.
- **Phone info**: pulled richer per-phone detail live (shortId #id, app Phones/Cashier, role, Android, battery, battery-unrestricted, fp, last seen). Phone NUMBER is "(not available)" — the app only reads num if a phone-state permission already exists (none granted). The two SM-A075F: #486c2caf = Hayat **Phones** app (role cashier, Android 16, 14% batt); #7df807d7 = Hayat **Cashier** app. A fuller phone-info UI / number capture (READ_PHONE_NUMBERS) is a later polish.
- Worker deployed (a7f3be5c); `/owner/callback?from&to` + `/owner/contacts` verified live (29 episodes/14 days, 7 not called back). APK builds on push. Committed worker.js, phones.html, phones-app/Cmd.java only (owner.html/sw.js are another session's).
- This turn also: updated all 4 phones (queued `update` + updateall) and pinged all 4 — all 4 pings/updates sat "queued" (phones asleep, see WAKE above); they apply when each wakes.

## v510 — top 10 fixes from the UI audit (in today's layout, no redesign)
- Majid, 18 Dec: "lets not redesign everything, just need to see whats missing" → audit page https://claude.ai/artifact/BdqR9Bt7a1kgNsSYn9QQWi (private), then "ok go ahead" on its top 10.
- Top box: under the heading .tbdef "Dine + CO + Delivery bills made, paid and unpaid · staff food out · VMENU's own day total ₹X counts paid bills incl. staff food". Day closing line says "vs the morning forecast". Till card says "VMENU's day total (paid bills, incl. staff food)".
- One month projection: moProj(mo) = finished days nrev (catering in) + today max(so far, fcModel plan) + fcModel plan for the rest. Every day · trend's month tile and Sales trend's month box (All sales, current month) both use it ("same as Sales trend"); Every day's last-month comparison is nrev too.
- todayLab after closing (afterClose) = "Today · how it ended", the final number, no range.
- Steady or unpredictable: "sold on N of 28 days" (was "0 sold on <days with none>").
- Food cost tile "Food cost · estimate", "≈" and "only N% of sales from your own dish costs" when under 80%.
- Lunch labels: What to notice "Lunch / Evening, all channels"; Today in one picture "Dine lunch / Dine dinner".
- Bills list: "N bills listed · ₹X (incl. n staff food / cancelled) · customer sales ₹Y in M bills (as in the top box)".
- Missing spend days: spMissData marks a day VMENU holds on the next day as kind 'late' (sddRow rule), not missing; the day Spends page no longer shows spReco (its paper-only days are rows of Spends · day by day); "Days not in VMENU" lists every date.
- dsKey(k) = dish key → dish-sheet family; Unusual dishes (.vrow), Unsteady rows and Top dishes this week rows carry data-trend (tap = dish sheet).
- Tested on the harness (real data, after closing): Live / Sales / Dishes / Spends / Bills at 390 + 1440, 0 card / page errors, no overflow; month ₹19.8L on both cards, how it ended ₹60,749 = top box, dish row opens King Fish sheet. Not seen during open hours.

## v511 — 🏦 Bank (GPay) card from the bank's own SMS
- Majid, 18 Dec: "does the sms have bank balance to check google pay for spends and bills paid with gpay" → yes, build it.
- hayat-phones: bankInfo(body) = {acct last 4, bt (bank's own IST time from "on 18DEC2026 00:35:42" / "17Dec26 23:25"), amt, dir, bal (balance after; "Avg Bal" notices ignored), to (UPI payee), from (NEFT sender), via UPI/NEFT/IMPS/charge, ref}. bankChain(rows): texts arrive out of order and debits carry only the minute → greedy reorder (window 8, ≤30 min) so each balance = previous ± amount; a row that still does not follow gets gap = money in a text never received; after = running balance. GET /owner/bank?from&to&acct (owner token; default BANK_ACCT '4160' = Federal Bank shop account; the same SMS under several reinstalled phone ids = one row). Real data 13–18 Dec: 266 texts, 264 with a balance, 1 gap (₹590 credit, 18 Dec 00:11).
- owner bankCard() on Money → Cash & bank (simple + full, after the balance sheet): balance now, money in / out 7 days, one row per business day (opening, + in · n, − out · n, closing, ✓ adds up / ⚠ ₹X in a text not received, and "✓ = cashier's GPay count" vs balDay(d).gpay). Tap a day (BNK.open, delegated [data-bkday]) = every movement with balance; credits matched to settled bills with a card/GPay part (amount ±₹1, ≤15 min; loads the day doc), debits matched to the cashier's GPay spends (cash_exp gpay / split.gpay, ±₹1). NEFT / named senders = bank transfer, Bharat Pe = card/QR settlement, minimum-balance fee = bank charge.
- FINDING: VMENU's "GPay" counted at close IS the bank balance — 13/14/16 Dec equal to the rupee, 15 Dec ₹1 off. 16 Dec: 41 of 46 credits match a bill (VMENU card/GPay bills ₹30,976 vs bank in ₹31,139); 0 of 6 debits are in the cashier's spends (cashier page had no GPay lines).
- Tested on the harness with the real SMS (fetch stubbed to a chained copy, deleted after): phone + laptop, 0 card errors. Not tested with a real owner token on a phone.

## v512 — FCM push: wake a sleeping phone instantly (silent, data-only)
- Majid, 18 Dec: "shocked phones not responding… we should ping anytime and make it awake" + "shouldn't notify anyone or disturb anyone using the phone" + show which phone runs which version. Cause: phones only poll every 2 min; Samsung/Doze kills the foreground service, so queued pings wait 15 min+ (the watchdog alarm is itself deferred in Doze). FCM high-priority is the ONE channel Android delivers through Doze.
- **Worker (DONE, deployed hayat-phones fc6c1ebf).** FCM HTTP v1 push: fcmAccessToken() signs a RS256 JWT (WebCrypto importKey pkcs8 + RSASSA-PKCS1-v1_5) → OAuth token (cached in kv 'fcmtok' ~55 min) → fcmSend() POSTs to fcm.googleapis.com/v1/projects/<proj>/messages:send with `{message:{token, android:{priority:'HIGH',ttl:'120s'}, data:{cmd:'wake'}}}` — DATA-ONLY, no `notification` block, so nothing shows on the phone. wake(env,db,id) reads the device's hb.fcm. Wired into /owner/cmd (returns {cid,woke}), /owner/live, /owner/updateall, and a new **/owner/wake {id}|{all:true}** → {woke,of,push}. up() preserves hb.fcm like hb.apps. Needs secret **FCM_SA** = the h-menu service-account JSON (`npx.cmd wrangler secret put FCM_SA` in cloudflare/phones); without it wake() is a harmless no-op (push:false) and phones still get commands on their next poll. No schema change — the token rides in hb.fcm. Signer unit-tested (scratchpad t-fcm.mjs: JWT 3 parts, scope, signature verifies). Verified live: /owner/wake {all:true} → {"woke":0,"of":4,"push":false} (no SA, no tokens yet).
- **phones.html (DONE).** Control tab: "⚡ Wake this phone" button + per-phone "instant wake ready / not set up yet" (from hb.fcm); quiet-phone line offers Wake. Fleet card: "Latest app version: 1.N · who's behind", "⚡ Instant wake: ready on n of m phones", "⚡ Wake all". Handlers data-wake/data-wakeall → /owner/wake.
- **APK (NOT done — blocked on google-services.json from Majid's Firebase console).** Apply in ONE commit when the json lands (committing before it would break the build — missing google_app_id):
  1. Majid: Firebase console → project **h-menu** → Project settings → Add app → Android, package `co.hayat.phones`; Add app again, package `co.hayat.cashier`; download the single **google-services.json** (it lists both clients) → `phones-app/app/google-services.json`.
  2. root `phones-app/build.gradle`: add `id "com.google.gms.google-services" version "4.4.2" apply false`.
  3. `phones-app/app/build.gradle`: `plugins { id "com.android.application"; id "com.google.gms.google-services" }`; `dependencies { implementation platform("com.google.firebase:firebase-bom:33.5.1"); implementation "com.google.firebase:firebase-messaging" }`.
  4. New `Wake.java` (both flavors, in main): `extends FirebaseMessagingService`; `onMessageReceived` → `PhoneService.start(this)` (triggers a check-in — data-only, shows nothing); `onNewToken(t)` → save to prefs. Manifest: `<service android:name=".Wake" android:exported="false"><intent-filter><action android:name="com.google.firebase.MESSAGING_EVENT"/></intent-filter></service>`.
  5. PhoneService/Collect: `hb.fcm = FirebaseMessaging.getInstance().getToken()` (cached from onNewToken / getToken() on start) in every heartbeat AND on /join. High-priority FCM grants the temporary allowlist to start the FGS from onMessageReceived (Android 12+).
  6. Secret: `FCM_SA` = reuse the existing h-menu service-account JSON (the shop PC's firebase-key.json). Never write it for him.
- Committed worker.js + phones.html only (owner.html/sw.js are another session's). GPay-safe (standard Google messaging, no accessibility).

## v513 — counted share links (go.html) · Google links fixed
- Majid, 18 Dec: Maps and review links in the owner app were wrong ("reviews open my own personal review edit"); wants share links for Instagram / Facebook that lead to Google Maps, counted.
- gbLinksCard: owner links now use the Search panel deep links `google.com/search?q=Hayat+Fish+and+Mandi#mpd=~<GB_LOC>/customers/reviews | /promote/performance | /promote/posts | /editprofile/info` (work on phone browsers; business.google.com/reviews did not). Maps = `maps/search/?api=1&query=…&query_place_id=` (the ?q=place_id: form showed "No results" on phones). The customer review link (writereview) is no longer a tappable link — it opens the OWNER'S own review; it is a "Copy review link" button.
- go.html (public, noindex): `go.html?to=maps|wa|menu|review&from=insta|fb|wa|qr|…` counts one tap in Firestore golinks/{YYYY-MM} d.`day`.`from_to` (REST commit increment with the web key, business day 05:00 IST, once per browser session per link, no personal data) then location.replace to the target (≤0.7 s).
- goCard "📣 Share links · counted" on Around (after the Google links) and Insights → Google & Insta: Copy buttons per platform × destination, taps per day bars (7/14/30) and per link totals.

## v515 — rank words · Busy Board checks ranks by itself · extension download
- Majid, 18 Dec: people search "mandi" AND "mandhi"; also optimise for fish and Choorum Meenum; make the rank check automatic. RK_Q (owner.html) = 17 searches: mandi / mandhi / kuzhimandi / kuzhimanthi Perinthalmanna, mandi / mandhi / kuzhimandi Malappuram, alfaham mandi, broast, fish, fish fry, king fish, choorum meenum, meals (Perinthalmanna), restaurant Makkaraparamba / Perinthalmanna, mandi near me. Same list in collector/rank-words.json (the extension reads it - keep both in step).
- First rank read 18 Dec (Google Maps, map on the shop, by hand in the browser pane): #1 restaurant Makkaraparamba, #1 mandi restaurant near the shop, #7 kuzhimandi Malappuram, #10 mandi Perinthalmanna / Malappuram, #11 alfaham mandi; NOT shown for kuzhimandi / broast / fish fry / restaurant Perinthalmanna. Saved in rank_phone/2026-12 (src maps-manual).
- Busy Board extension (source ~/code/busy-board on Majid's laptop, NOT in git; backup busy-board-backup-20261218): core.js pushRank(q, names, src) → rank_phone/{YYYY-MM} d.{day}.{key} {q, r (0 not shown, -1 unreadable), n, top[8], at, src 'pc-ext'}; bg.js rank job: alarm 'hayat-rank' every 30 min → rankDue() runs once a day after 11:00 (cfg.rankEvery days, default 1), runRanks() fetches rank-words.json, rankStep() reads Google Maps searches in background tabs (map at the shop 13z, scroll the list 5 times, names from [role=feed] a[aria-label]) in ≤110 s steps (Chrome's 5-min cap; next step via alarm 'hayat-rank-step'), stops on Google's robot page. Message {cmd:'rank'} runs it now. Busy times (hourly rush, Popular times) = the extension's existing hourly run → crowd / crowd_hist; needs Chrome signed in to Google.
- apk/busy-board.zip = the extension (BusyBoard/ folder) for installing on the shop PC (Load unpacked).
- PLAN for the shop PC (not built yet): all Hayat tasks run as SYSTEM, so Chrome started by them is invisible and cannot sign in. Approach: a separate Chrome profile (--user-data-dir) with Busy Board loaded by hand once and signed in to hayatfishandmandi@gmail.com; a scheduled task as the logged-in Windows user (/IT) starts that Chrome minimized once a day (~15:00) and closes it after ~30 min. Chrome 137+ ignores --load-extension, so the one-time Load unpacked is manual.

## v516 — busyness: everything saved, analysed (Around)
- Majid, 18 Dec: "are any data from busy board ever saved to db… why don't we show analysis". Firestore crowd / crowd_hist were EMPTY: the laptop's Busy Board kept writing only its CSVs (Downloads\BusyBoard\busyness-YYYY-MM.csv, 8,010 rows, 23 days 30 Sep – 16 Dec, 54 places) — its cloud write (pushCloud, v3.1) never reached Firestore, most likely because the running extension was never reloaded after v3.1 added the firestore host permission.
- Backfill (scratchpad bf.py): every live reading → crowd_hist/{business day = timestamp − 5 h} p.{placeId}.{clock HH} = {now, usual, at, src:'csv'}, n.{placeId} = {name, area, kind}; names matched to collector/places.mjs (all 54 matched). 24 day docs written whole.
- crowdAll() card on Around (before Past busyness): reads ALL crowd_hist (getDocs, 30 min cache; CHA). Food places ranked by average live % at 7–10 pm (≥8 readings) with "vs its usual" (live − Google's usual), Hayat highlighted; Hayat hour by hour (live, Google's usual, other places' average); check vs our bills = corr(Hayat live %, INDEX[d].hours[(h−BH0+24)%24]).
- First read: Hayat #20 of 33 food places in the evening, below Google's usual at 7–10 pm; link with our real hourly sales 0.09 over 87 hours = Google's % hardly follows our sales (readings are sparse, mostly 7–9 pm, only on days the laptop's Chrome was open).

## v517–v518 — fast links · where Hayat is mentioned
- v517 gbLinksCard (Around → Google): + Google menu (dish names, names only), Restaurant Guru our page / edit (restaurant id 122331436, login hayatfishandmandi@gmail.com) / offers, Instagram, our menu site.
- v518 mentionsCard (Around → Google, after the links): "🔎 Look for new mentions" → POST hayat-traffic /mentions (worker mentions(): Google News + Bing News RSS for MENTION_Q, kept only when the text says hayat AND mandi/mandhi/fish/Makkaraparamba/Perinthalmanna/Malappuram, our own pages skipped; Google News refused once → Bing only). Saved in settings/mentions {items:{id:{t,l,s,p,d,first,q|by}}, at, n}; NEW = first after this device last looked (localStorage hayat-mnseen). ↗ buttons open Google / Google past week / Instagram tag + tagged / Reddit / Facebook / YouTube searches; "Paste a link" saves anything found by hand (by:'hand').
- Not automatic: Reddit (403 to servers, browser fetch fails), Instagram/Facebook (no public search; Instagram tags need the Graph API token, not set up), Bing web-search RSS (returned unrelated/adult pages). 18 Dec: no news articles name Hayat yet.

## WhatsApp bot — cloudflare/whatsapp (Worker hayat-whatsapp, 18 Dec)
- Majid, 18 Dec: "whatsapp business bot", Meta Cloud API, hybrid (buttons + AI), merged into this repo. Live: https://hayat-whatsapp.majidkhn.workers.dev (GET shows ready / ai / kv). Setup steps + limits: cloudflare/whatsapp/README.txt. NOT live for customers until Majid makes the Meta app and types the 3 secrets (WA_TOKEN, WA_APP_SECRET, WA_VERIFY_TOKEN) — never set them for him.
- Menu = the website's live menu (Firestore menus/active → menus/{id}.json + menus/layout hide/off-today, 10-min cache), shop facts from the public config.js (hours 11:30–00:30, address, pin, whatsapp). Buttons: Menu (sections 9/page → dishes → dish card with every size), Order (cta_url to the site — the bot never takes orders), Location & time. Typed dish names (norm(): mandhi/kuzhimandi/alfham/brost spellings) → dish card without AI; isQuestion() → Workers AI (llama-3.3-70b fp8-fast, free) with the full menu + "never invent"; "[STAFF]" in its answer = hand-off.
- Hand-off: bot on another number → "Chat with staff" wa.me/918296786116; bot on the shop number (coexistence) → quiet 2 h for that customer, smb_message_echoes (staff reply from the app) also quiets it, "menu"/"hi" wakes it. Telegram alert when TG_TOKEN is set (settings/telegram.chat).
- Shop number warning: 8296 786 116 lives in the WhatsApp Business app; Cloud API registration normally removes it from the app. Coexistence goes through Meta Embedded Signup (not checked). Start on Meta's free test number.
- Workers AI free 10K neurons/day is SHARED across the account — on 18 Dec it was already used up when tested (error 4006), so real AI answers were NOT seen. Over the limit the bot replies with buttons. Free only, never Workers Paid.
- Privacy: chat state in KV hayat-wa-chats (3-day TTL); Firestore only settings/wa_health counts; settings/wa_bot {on,note}. Signature (X-Hub-Signature-256) checked on every POST; duplicate deliveries answered once.
- Test: node cloudflare/whatsapp/test.mjs (34, offline fakes, reads the live menu).

## v519 — phones: which phone saw each number · save onto all phones · sync address books · Calls by number
- Majid, 18 Dec: the "not in contacts" list did not say which phone a number came from or if it was on both; wants calls consolidated and contacts saved / synced on both phones.
- hayat-phones /owner/unsaved: every number now carries on[] = {id, phone, c calls, m missed, s SMS, last} per phone and savedOn[] (calls/SMS saved=1 on that phone OR in that phone's uploaded address book, contacts table). Default = saved on no phone (as before); ?all=1 = every number (Calls → By number). /owner/syncplan = per phone the contacts other phones have and it lacks (mobiles only, phones that never uploaded their book are marked uploaded:false). /owner/savecontacts now also queues a `contacts` upload right after and wakes the phone, so "saved on" catches up by itself.
- phones.html: coloured phone chips (phChip/phCol) on every call, SMS and unsaved row; Today "not in contacts" filter chips All / each phone / On 2+ phones; save picker has "All N phones" (saveOnto loops, 500 per call; each phone skips numbers it already has); Calls tab "Every call | By number · all phones" (pgByNumber: per number which phones it called, saved where, "missing on", 💾 saves on the phones that lack it); Contacts tab "🔄 Same contacts on every phone" (syncCard: Save N onto it / Sync all phones). Dining phones are never save targets.
- Server deploy: DEPLOY-PHONES.bat (git pull + npx wrangler deploy in cloudflare/phones) — the cloud session has no Cloudflare token. Until deployed, the page says the By-number and Sync views need the server update; the rest works as before.
- Tests: scratchpad t.mjs (8, node:sqlite as D1) + p.mjs (page at 390 and 1300 px against that server: chips, filter, save to all → both phones queued, by number, sync, no errors, no sideways scroll).

## phones fix (18 Dec) — contacts upload and "save onto phone" were 404
- hayat-phones: the device-route gate only allowed /up /talk /cfg /file /photo, so /contacts (v509) and /pull (v506 save-contacts) always answered 404 — contacts table stayed empty and "Save N onto phone" never delivered its list. Both added. /contacts also used an undefined `b` (body never read) → now reads req.json(). Inserts are 25 rows a statement in one db.batch (D1: 100 bound values a query; free plan 50 queries a request). Tested with wrangler dev --local (500 + 1, replace on first). Deployed 22e7bb1b; live pull 18 Dec: SM-E045F 1,246 numbers (1,121 after last-10-digit dedupe), Cashier 150 (101), Dining SM-A075F 6.
- Same day: saving contacts onto a phone is now visible. Phone (Cmd.saveContacts): result lists every saved "name · number" and a notification "📇 Saved N new contacts on this phone" (channel hayat-saved, no sound, tap = Contacts app). Contacts are stored in the phone's LOCAL storage (account null — not the Google account, despite the old comment), named "Hayat customer <last 4>" unless a name was sent. Worker GET /owner/saves = last 40 savecontacts runs. phones.html Contacts tab: "📲 Saved onto phones" card; after Save the page polls (svWatch, 2 min) and toasts "✓ Saved N contacts".

## v524 — Busy Board places chosen in the owner app (extension 3.4)
- Majid, 18 Dec: 63 places is too many; choose them from the owner app. Extension 3.4 (apk/busy-board.zip; source of truth is now this zip, the laptop copy is older): core.js cloudPlaces() reads settings/competitors.list at every run start, reads only entries without off:true (area/kind filled from the built-in PLACES by placeId; new place ids work too), sorted nearest area first. Empty/missing list → seeds it with the built-in 63 (all on). Firestore unreachable → built-in list. busyboard_health.list {n, of, from}.
- Owner app: placesCard() (Around → "Places Busy Board reads", folded under the Busy Board card; and Competitors → Read places · setup) groups by area nearest first, "n of m" per area + all on / all off (never switches Hayat off), 🛒 shops / 🚏 bus stands marked. Before the extension seeds, the list falls back to collector/places.mjs (same 63). The phone collector reads the same list.
- Area "demand" on Busy Board's own screen = plain average of the places read in that area, each as % of ITS OWN busiest hour (Google Popular times) — an index of how busy the tracked places are, not people or orders; one place per area (e.g. Makkaraparamba 18 Dec = Nahl only) = that one place.
- Shop PC must get 3.4 by hand: download the zip from the Busy Board card, unzip over C:\BusyBoard, ↻ in chrome://extensions.

## v525 — Busy Board updates itself (extension 3.5 + service 507)
- Majid, 18 Dec: "can't the PC busy board auto update". Chrome won't auto-update an off-store extension on an unmanaged PC, so: chrome_busy.py bb_update() (every hourly run, as the signed-in user, before the Chrome check) reads apk/busy-board.json {v, sha256}; newer than the folder's manifest (config.ini [busy] folder, else C:\BusyBoard\BusyBoard, else a Busy Board manifest under C:\BusyBoard) → downloads apk/busy-board.zip, checks sha256 + the zip's manifest version, copies files over the folder, manifest.json LAST. [busy] update = no turns it off. `chrome_busy.py update` runs it by hand. Offline test 6 cases (update, up to date, bad checksum, wrong version, no internet, no folder).
- Extension 3.5 selfUpdate() (RANK alarm every 30 min + 90 s after Chrome starts): manifest.json on disk newer than the running version and no read/rank run in progress → busyboard_health {why:'updating a -> b'} then chrome.runtime.reload() (an unpacked extension re-reads its files). Verified in Chromium: 3.5 → 3.6 ENABLED with Developer mode ON; with Developer mode OFF Chrome disables it on reload (unsupportedDeveloperExtension) — the card tells Majid to keep it on.
- RELEASING a new extension version: edit the files, bump manifest version, rebuild apk/busy-board.zip (BusyBoard/ folder) AND apk/busy-board.json {v, sha256 of the zip}. Owner Busy Board card: bbVerLine() shows running vs newest (apk/busy-board.json); below 3.5 = "one last manual update".

## v526 — Busy Board reads at most 15–20 places (Busy Board 3.6)
- Majid, 19 Dec: "ensure we are not measuring more than 15 to 20 and configure to do the same". settings/competitors.max (15 | 20, default 20). Owner placesCard: "n on · max m", 15/20 chips (lowering keeps Hayat + the first on in list order), tapping an off place at the cap is refused with a toast, area "all on" fills only free slots. compSave now merges and writes max.
- Busy Board 3.6 cloudPlaces(): never more than max (Hayat first, then list order); a fresh seed turns on only the first 20; offline fallback = first 20 built-in. Reaches the shop PC by itself (service 507 copies it in, 3.5 reloads).
- Set 19 Dec (Majid chose "mandi rivals + nearby", then bus stands + nearby supermarkets, then cap 20) — 20 on: Hayat, Nahl Kuzhimandhi, Miya Miya, HAJISFOODPARK, Heaven Dine · Nahdi Kuzhimandhi, Midway Kuzhimandhi, Arabian Mathbak, Nahas Mandi, Sultan Mandi, Muzwalla, Kausar Mandi, Midway Mandhi Manjeri · KSRTC PMNA, Perinthalmanna Bus Stop (NH), KSRTC Bus Terminal MLP · Nesto PMNA, Budget MLP, JamJoom MLP, VL Supermarket Chattiparamba.

## v529 — "New version" bar looped (blocker)
- v528 bumped sw.js CACHE to hayat-v528 but left owner.html BOARD at v527, so verCheck() saw a newer version forever: the bar came back after every reload and the 10-min-away auto-reload looped. BOARD and CACHE are now both v529. RULE: every release bumps BOTH `const CACHE` in sw.js AND `const BOARD` in owner.html to the same number.
- Guard: verReload() remembers the version it reloaded for (sessionStorage hayat-vertried); if the page is still behind after that, no bar and no auto-reload for that version. The bar has a ✕ (Not now, same rule).

## v530 — Around page rebuilt: map, areas, Hayat vs others, town demand, roads, what moves our sales (Busy Board 3.7)
- Majid, 19 Dec: Busy Board's own screen consolidates by area, the owner app did not; wants traffic + area maps, Hayat vs other hotels, bus stops and supermarkets, and an analysis of traffic vs sales and our busyness vs sales.
- Code: the "v530 AROUND PAGE" block at the END of owner.html's main script (inside the IIFE, so it sees DAY/TAB/CHA/OHS/TRU…; a separate around.js could not — the main script is one IIFE, nothing is global). window.AR = {page, wire, h, kind, map…}; aroundPage() puts AR.page() first; render's wiring list calls AR.wire().
- Data: CHA.d (every crowd_hist doc, chaLoad) + a live onSnapshot of today's crowd_hist doc while Around is open; places = crowd_hist n.{pid} merged with settings/competitors.list; kind food / bus (spot named bus|ksrtc|stand|terminal|stop) / shop / spot. Sales per clock hour = OHS[d].h (else INDEX hours), usual = normalHour(d,i). Roads = TRU.days / TRT (today) vs TRU.uw weekday usual.
- Cards: hour chips (hours with readings; default = latest today / busiest past hour) + kind filter · Leaflet map (CDN, same as the site) with OSM tiles, TomTom live flow tiles today only (trfKey), circle per place coloured by now − usual (±8), sized by now, Hayat ★ and Nahl permanent tooltips, area labels with the area mean; the map element is kept across renders (AR.mapEl) · Areas table (restaurants / bus stands / supermarkets: now / usual / Δ, All areas) · Hayat vs other restaurants (Hayat, Nahl, others' average + dashed usuals, our sales bars, rank at the hour) · Town demand · Roads (11am–12am, this day vs weekday usual) · What moves our sales: per finished hour, our sales vs usual against Hayat's own Google Δ, Nahl Δ, rivals near us (Makkaraparamba + Padaparamba), town (bus + shops), road delay Δ; corr(); verdict: <30 hours collecting, |r|<.15 no link, <.3 weak, else clear, with % per 10 points / 5 min.
- First results 19 Dec (harness, real data): Hayat's Google busyness vs our sales r 0.02 (87 h) = no link; rivals near us r 0.09 (89 h); road delay r 0.06 (464 h); town r −0.15 (90 h, weak). Busy Board setup + places fold into "Busy Board · status & places" once working; Past busyness folded. Competitors over time stays on Insights → Competitors.
- Busy Board 3.7: readPlace returns pos from the Maps URL (!3d<lat>!4d<lng> / @lat,lng); pushCloud writes lat/lng on crowd/{pid} and crowd_hist n.{pid}. Until a place has a pin the map puts it near its area centre (AREA_C) and says so.

## v531 — King Fish Mandi is its own dish group
- Majid, 19 Dec: "king fish mandi shall be a separate section, shouldn't be rolled up to Mandi". DBCATS (Dishes by group, Dish groups, dish book rules) and CATS (catOf) now have 'King Fish Mandi' (KING FISH + MANDI/MANDHI) BEFORE 'Mandi'. Till names: KING FISH MANDI FULL / HALF / QTR. A Dish book override (settings/dish_book.cat) still wins if someone sets one. 18 Dec: King Fish Mandi ₹9,700 (15.9%), Mandi ₹32,773.

## v532 — Who Google shows · real top searches tracked
- Majid, 19 Dec (Google Performance screenshots: top searches "restaurants" 4,923, "mandhi shop near me" 1,311, "mandi shop near me" 1,049, "restaurants near me" 411, "yemen mandi" 194): RK_Q + collector/rank-words.json gain restaurants, restaurants near me, mandhi shop near me, mandi shop near me, yemen mandi, fish restaurant near me, seafood restaurant (24 words; Busy Board reads the json every day).
- rkShareCard() under the rank table (Around → Google): from rank_phone (last 14 days, top 8 names per search, searched from the shop), per place: share of result lists where it is top 3 / top 8, best position; chips Restaurant / Mandi / Fish / Everything (RK_GRP, RKS). Google never gives other businesses' impressions — this is share of the page, said on the card.
- 18 Dec read: Hayat #1 for mandi/mandhi/kuzhimandi/alfaham mandi/mandi near me/fish fry/king fish/restaurant makkaraparamba, #2 fish Perinthalmanna and mandi Malappuram; NOT shown for restaurant Perinthalmanna, meals, broast, choorum meenum. Main category "Arab restaurant" was set on 5 Dec in a Claude session in Majid's browser (v406) because Google has no "Mandi restaurant" category; recommended to Majid: main category Restaurant, keep Arab + Seafood as extra.

## v533 — "What moves our sales" in plain words
- Majid (screenshot of the scatter cards): "I don't even understand or know how to interpret this". Each factor now leads with two bars: our sales vs our normal (MEDIAN of the hours) in hours when it was busier than usual (Δ ≥ 3 points / roads ≥ 1 min slower) vs quieter (≤ −3 / ≤ −1), and one sentence; badge from the same comparison (diff < 5 points no real difference, < 12 weak colour, else We sell more / less); needs ≥ 30 hours and ≥ 8 in each group. Scatter + r folded under "show the dots".
- Means were wrong here: a few freak hours (3x normal) made the averages say +34% vs +12% while r ≈ 0. Medians: Hayat's own Google busyness busier +13% vs quieter −8% (24 / 61 h) = it DOES track our sales on typical hours; rivals near us +1% vs −6%; roads −9% vs −5% = no real difference; town: only 4 busier-than-usual hours yet.

## v534 — party / catering / seafood searches tracked · search research 19 Dec
- Google autocomplete (suggestqueries, gl=in, hl=en/ml; 174 seeds × Makkaraparamba / Perinthalmanna / Malappuram / Kottakkal / Manjeri / near me, plus Malayalam): parties are searched as "party hall <town>", "small party hall perinthalmanna", "banquet hall <town>", "birthday party hall kottakkal/manjeri", "party hall for 30 members near me", "birthday party restaurant near me with price"; rivals own "sign party hall kottakkal", "farsa party hall manjeri", "nahdi mandi party hall", "afsal catering and banquet hall manjeri". Catering: "catering near me for small party / 30 / 50 people", "mandi catering near me", "mandi bulk order", "mandi party order". Mandi: "perinthalmanna mandhi spot", "kuzhimandi near me open now / home delivery", "mandi near me with price / unlimited rice", "makkaraparamba mandi contact number". Malayalam buying searches: "കുഴിമന്തി near me", "കുഴിമന്തി വില", "മന്തി rate", photos (most Malayalam searches are recipes). Fish: "seafood restaurant perinthalmanna" has no named restaurant (Malappuram Haseeb, Kottakkal Samak, Manjeri Kadal). RK_Q + rank-words.json gain party hall perinthalmanna, birthday party restaurant near me, mandi catering near me, seafood restaurant perinthalmanna, kuzhimandi near me (29 words); rkShareCard chip "Party & catering".
- Google profile checklist page for Majid: https://claude.ai/artifact/1MBuqyD98yruxDLVMXQX6T (private; categories, description, party hall / birthday / large orders / office / reunion products, attributes, photos, 7 posts incl. one Malayalam, review messages, before/after numbers).
- Chicken Lollipop (Qtr ₹200/210, Half ₹390/400): 24 Oct–18 Dec = 23 plates, ~1 every 2–3 days, no price change and no discounted lollipop bill — no offer visible in the till (asked Majid when/what the offer was).

## v535 — "mandhi spot" + nearby area names (website meta, Google checklist)
- Majid, 19 Dec: bring in "mandi spot" and nearby area names ("people of those areas love our mandhi"). index.html: <title> "Mandhi Spot, Kuzhimandi & Fish Fry", meta description "The mandhi spot on NH 966, Makkaraparamba, loved from Koottilangadi and Kadungooth to Perinthalmanna and Malappuram…", JSON-LD areaServed 12 places (Makkaraparamba, Koottilangadi, Kadungooth, Chattiparamba, Padaparamba, Tirurkad, Angadippuram, Perinthalmanna, Malappuram, Mankada, Kottakkal, Manjeri), keywords + mandhi spot / mandhi shop / seafood restaurant Perinthalmanna / party hall / mandi catering.
- Google checklist artifact: description now "the mandhi shop and mandhi spot … loved from Koottilangadi and Kadungooth to Perinthalmanna and Malappuram" (710 letters); new step "Service areas" (the proper place for area names, up to 20, only where we deliver); 3 area posts. Rule told to Majid: area names never in the business name, no extra listings per area.
- Area list is a first guess from places near the shop in our own data — Majid to confirm where deliveries really go.

## v536 — Kitchen chat (kitchen.html): WhatsApp-look app for the kitchen masters (PROTOTYPE, no PIN)
- Majid, 19 Dec (channel "hayat-purchase-usage-and-wastage"): masters (Chinese/gravy, alfaham/shawaya, fish, fried chicken/juice, Mandi, shawarma) send need-for-tomorrow, closing stock, received (weight + photo) and wastage in ONE WhatsApp group; build it "like WhatsApp or the team won't adopt"; prototype now, no PIN/security, ease of use first; vendor list editable by the supervisor, items addable by the team, auto suggestion + auto stock prediction.
- kitchen.html (+ kitchen-seed.js, in sw CORE; nav.js 'kchat'). Hash routes: #/ chat list · #/c/<master> · #/g group feed · #/s supervisor. ?demo = local-only store (localStorage hk-demo, photos in memory) - use it for tests and showing people.
- Writes ONLY: kchat_msgs/{day-master-kind-id} {v,day (business day, 05:00 cut),at,m,kind need|close|recv|waste|text,lines[{k,n,q,u,w?}],text,photos[ids],by,dev,src:'app'} · kchat_photos/{id} {d dataURL ≤1100px,at,msg} · kchat_cfg/main {masters{id:{n,role,emo,col,ord,off}},items{k:{n,u,c,v vendor,by,at,off}},lists{master:{need,close,recv,waste:[keys]}},vendors{id:{n,ph,cats,items,off,src}}} (merge; defaults live in the page: MASTER0, ITEM0, LIST0, VEND0) · kchat_orders/{day} {done{'vendor|item':bool}}. READS settings/stock_items (Stock app) for rate + last supplier (stockLink) and its suppliers list (Vendors tab import). Never touches vm_*, orders, stock_*.
- kitchen-seed.js = the WhatsApp export 17 Nov-19 Dec parsed (185 msgs, rough) - used in the browser only (menu toggle "Use WhatsApp history"), never written to Firebase. Parser lives outside the repo.
- Sheet: usual() = last 30 days per master+kind, pre-tick share ≥45% or ≥⅔ on the same weekday, qty = most common. Closing stock: expect() = last close + came (logged Received, else what that master asked the night before, birds ×1.1 kg → Chicken) − median daily use (last 10 day pairs); no supply data → median closing of last 7 nights. isBad: ≥5 days history and off by >35% (min 1.5 kg / 3 pcs; wider when assumed or level-based). Flags show in the bubble, the shared text and Supervisor → Stock.
- Send = navigator.share (files + text; text also copied because WhatsApp drops captions with files on iOS) → falls back to wa.me/?text. Share runs BEFORE the Firestore write so the tap still counts as a user gesture.
- Supervisor tabs: List (need lists of business day D = for D+1, summed per vendor, ₹ from Stock app rates, tick = ordered, "came" tag from next day's Received, WhatsApp vendor if phone set) · Stock (last night / came / used / left / expected) · Vendors (edit, phone, categories, import Stock app suppliers) · Items (vendor per item) · Team (rename masters - names are guesses).
- Test: /home/claude/ktest/run.js (node vm + DOM shim: renders every route/tab/sheet, no undefined/NaN, send → consolidated). No Chromium in the cloud box; visual check via the remote browser on the live page with ?demo.
- Not done: push notifications to supervisor/owners (alerts go by WhatsApp share); expected use from SALES (settings/consume × dishes sold) not wired in yet.
- v537-v539 (same day): qty chips only on the row you tap (SH.open), closing stock walks to the next row after a chip; first open marks everything read (no 99+); supervisor day chips newest first ("Tonight · for <day>"); vendor 'kitchen' = "Made in our kitchen (not bought)" for masala/roast/cooked rice/fish pieces/portions; stockLink = exact or base-name slug only, rate shown/used only when the Stock app unit equals ours (Stock app has chicken ₹3874/nos, milk ₹9/nos - bill lines in 'nos'). Checked live in a 500px browser: demo send → wa.me share text with ⚠ flag, supervisor list/stock/vendors; real mode reads Firebase + one cfg write (lemon vendor, set back).
- v540 — Kitchen app simplified (Majid 19 Dec: "saving to db, don't make it complex, no personal chat"): chat screens replaced by Who-are-you home → master home with 4 big boxes (Request / Closing stock / Received / Wastage) + recent entries; Save writes to Firestore first, then a "Saved" sheet offers an optional WhatsApp post. History screen (#/h) shows app entries + the old WhatsApp group to everyone, filter by kind/master. Supervisor tabs: Order · Verify (asked last night vs received today, tick ✓ → kchat_orders/{day}.ver) · Stock (meters: left vs predicted) · Setup (vendors/items/team). Owner (#/o): rings, stock alerts, short deliveries, predicted vs requested, 7-day wastage (₹ from Stock-app rates when units match). Reminders: due banners, daily .ics phone reminder (10:30, 21:30), supervisor "Remind" share text. Routes: #/ #/m/<id> #/s #/o #/h (old #/c/<id> redirects). Last role is reopened on launch. New modern CSS (glass headers, rings, bottom sheets, stepper pills, dark mode). Test: /home/claude/ktest/run.js (outside repo).
- v543 — Kitchen: closing stock is pre-filled (auto) from the prediction (last close + came − median use − wastage, now subtracting logged wastage); lines saved unchanged carry `auto:true`, show an "auto" tag and are never flagged (only counted lines are compared). Supervisor Stock shows an "App estimate" card for masters who haven't sent. Telegram: "Post in the Telegram channel" on the Saved sheet for requests and "Post whole list to the Telegram channel" in Order (t.me/share link; user picks the channel — no bot token). Menu toggle `hk-tg`.
- v544 — Kitchen: per-person language (English / हिंदी / മലയാളം) via chips on the master and store screens, saved as `hk-lang-<id>` (office screens use `hk-lang-office`, default English). TX dict + t(key) for master/store strings; ITR has Hindi/Malayalam names for every seed item (iname(k)); saved data stays English. "Closing stock" box renamed "Stock update" (can be sent any time; the latest of the day counts). Store room (#/st, m:'store'): Came from vendor (recv, pre-ticked with last night's requests), Release to kitchen (kind 'issue', x.to = master, pre-ticked with that master's request), Store stock count (kind 'scount', auto-filled from balance). storeBal() = last count + store recv − releases. A release counts as "came" for that master in expect() (recvOn0/hasFeed).

## v546 kitchen -> Telegram (backend)
- tgFeed (cloudflare/traffic/worker.js) posts every new kitchen.html Request (kchat_msgs kind need) to the Telegram chat. Cursor settings/tg_feed.kitAt, silent baseline on first run. Off: settings/telegram.kinds.kitchen=false.
- In-app Telegram buttons removed (backend posts). Deploy: DEPLOY-TELEGRAM.bat.
- v547: Switch person clears hk-role/hk-me and always redraws home; back arrow returns to the saved person; no Owner row, no other-apps link; masters/store menu = language, switch, history only. Owner opens #/o from his own link.
- v548: full item list per station (LIST0) ordered most used / most sold first; sheet sorts ticked, then usual share, then that order. New items: sauces, spices, oil, cheese, egg, fruit, charcoal, foil etc. with Hindi/Malayalam names.
- v549 sales: reads vm_daylog (read-only, last 14 days + today; past days cached hk-sales-YYYYMMDD) -> dishUse(name) portion guesses -> saleUse(m,k,day). expect0 uses sold-by-bills instead of median use when every day since the last count has bills (e.sale, tol x1.3). Request sheet: saleSug = forecast (half same weekday, half last 7 days) - left tonight (only a count from the last 2 nights). Owner: "Sales vs stock count" card. Demo uses a made-up bill day (demoDay).
- v551: Request and Stock update = one entry per master per day; opening again edits it (same doc id, edited:true, firstAt kept, old photos kept). Entry menu has Edit (today, own entries). Entries now carry mn/mr (name, role). Phone/browser back closes an open sheet/menu (history.pushState {ov:1}) and keeps the draft; it never leaves the screen with a sheet open.
