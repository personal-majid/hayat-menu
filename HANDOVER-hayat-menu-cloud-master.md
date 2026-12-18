# Handover: Hayat menu cloud master

Start here if you are the session that now owns the owner app (owner.html). Read CLAUDE.md too (collections, conventions, every release since v1).

## Working rules (from Majid)
- Hobby repo: commit straight to `main`, no PR. Bump `CACHE` in `sw.js` and `BOARD` in owner.html, add a `## vNNN` entry at the end of CLAUDE.md for every release.
- Check the deployed file, not just the version: after a push, confirm the Pages build (`gh api repos/personal-majid/hayat-menu/pages/builds/latest`) and that the new code is in the served owner.html.
- Live Firestore (project `h-menu`) may be read freely. Never change or delete order / sales data (`orders`, `vm_daylog`, `vm_meta`). New writes only for config docs a feature needs.
- Replies to Majid: short, tables and bullets, ✓ / ✗.

## What v426 changed (15 Dec 2026)
| Area | What |
|---|---|
| Sales top card | `cmpStrip()` chips: last 4 / 8 same weekdays, similar days, last 28 days, estimate... by now. Choice in localStorage `hayat-cmpsel` (CMPSEL). Days used are listed. |
| Sales order | Sales by hour → running total → Big bills → trend now → Sales trend (`owner-ux.js` FIX map). |
| Dishes page | `itemsPage()`: sub-tabs Day · Analyse · By channel · Menu profit · Big bills · Merge & costs, one shared range row. |
| Top dishes | Pareto strip instead of the pie; sizes merged / each size chips. |
| Dish names | `dishName()` keeps the trimmed raw name, so "KING FISH 450" rows no longer split. |

## Data model added
| Where | Shape | Written by |
|---|---|---|
| `settings/dish_merge` | `{g:{"Group name":["BASE NAME",...]}, at, by}` (whole doc set each save) | Merge & costs → merge sheet |
| `settings/costing.full` | `{ "DISH FAMILY": cost per full plate ₹ }` (setDoc merge; empty → deleteField) | Merge & costs → cost table |

Base names come from `dmBase(n)`: strips size words (quarter / half / full / glued MASALAHALF), a trailing 3-4 digit price (KING FISH 450), a 2-digit price on drinks (PEPSI 20), and fixes spellings (ALFHAM → ALFAHAM).

localStorage keys: `hayat-itab` (sub-tab), `hayat-rg` (range + from/to), `hayat-dl` (Analyse: level, picks, ₹/plates, sort), `hayat-bb` (big-bill threshold), `hayat-tpm` (Top dishes merged), `hayat-cmpsel`.

## Algorithms (all in the v426 block before `let unsub=null;` in owner.html)
- Channels: DL dine before 16:00, DD dine after, CO counter, DE delivery. Channel index = dish share in that channel ÷ shop share. Best / worst lists with action lines.
- Menu profit: Kasavana-Smith menu engineering. Popular if plates ≥ 0.7 ÷ N of all plates; profitable if margin ≥ weighted average margin. Stars / Plowhorses / Puzzles / Dogs, plus "profitable but slow".
- Big bills: threshold ₹1,500 / 2,000 / 3,000 / top 10%. Dish lift (share in big ÷ share in all), near-big bills, half→full size-up, companion gaps (what big tables add that others skip). Drinks never act as anchors; tips need ≥ 0.5 missed bills a day.

## Live data facts (28 days to 15 Dec)
- 2,956 bills, median ₹424, top 10% ≥ ₹1,195, ₹2,000+ about 3 a day.
- 302 raw dish names before merging.
- 156 days in `vm_meta/days` (13 Jul to 15 Dec 2026).

## What v450 changed (16 Dec 2026, round 2)
Full notes in CLAUDE.md `## v450`. In short: dish finder + tracking + unusual dishes, hour heat map, sales vs spends vs materials, cash book, spends finder, cancellations & unusual activity, WhatsApp summary, dish-group heat, new cashier page `cash.html`.

New docs/collections: `settings/dish_watch`, `settings/owner_prefs` (cmp), `settings/cashbook` (card in/out), `cashbook/{day}`, `cashbook_img/{day}`, `cash_exp/{day}`. Rules for the last three are in firestore.rules but not deployed by this session.

### Ledger check (cashier photos 10 to 15 Dec)
- Every page adds up, expense columns match their totals, and yesterday's figures carry forward correctly.
- Page sales and expenses equal VMENU revenue and paid-out exactly on all 6 days.
- 15 Dec: page says change −5,381 and difference 1,815; real change is −53,811, so the day is short ₹46,615. Cash fell ₹44,440 more than expected. Needs an answer from the cashier (bank deposit? owner withdrawal?).
- Other days within ±₹1,617.

### Security note
Unauthenticated REST writes to Firestore succeeded (the 6 cashbook docs were written without sign-in). The deployed rules look open, unlike firestore.rules in the repo. Deploying the repo rules would close it, but check every page still works first.

### Plan: writing expenses / vendors / items into VMENU (NOT done, waits for Majid's yes)
1. Find the tables: run `probe.bat` (vmenu_probe.py, SHOW TABLES + columns) on the shop PC; also look for a day open/close or shift-close table (none is synced today).
2. Tables touched: `svr_inv_purchase_item_parent` (head: date, supplier, total, by) and `svr_inv_purchase_item_details` (lines, `purid` → head id); `act_paymentorrecipt` (the paid-out voucher: date, ledger/account, amount, mode); new vendor → `svr_supplerparent` (+ its `acid` ledger in `act_ledger_parent`); new item → `svr_inv_store_items_child`.
3. IDs: never compute ids in the app. The shop-PC service inserts one batch in a transaction and lets MySQL allocate (AUTO_INCREMENT), or uses MAX(id)+1 under `SELECT … FOR UPDATE` only if a column has no auto-increment. Store the ids it created next to the app record.
4. Queue: the cashier's entries stay in `cash_exp`; the owner taps Approve; approved lines go to a `vm_outbox/{id}` doc (status queued → written / failed, with the VMENU ids). Idempotency key = app line id, so a retry never doubles.
5. Write user: a separate MySQL user with INSERT on those tables only (the sync user stays SELECT-only, see setup_readonly_user.sql).
6. Backup + rollback: `mysqldump` of the touched tables before each batch; rollback deletes exactly the stored ids (details first, then head).
7. Dry run: restore last night's dump into a copy database, point the writer at it, write a week of test lines, open VMENU on the copy and check reports and the day close look normal. Only then switch to the live database.
8. Majid's steps: yes to the plan, run the probe on the shop PC, and create the write user.

### Other answers for Majid
- Day close amount: VMENU's day open/close balance is not synced today; the probe in step 1 will show if VMENU keeps one. Meanwhile the cashier enters it on cash.html.
- Reading WhatsApp photos automatically needs the WhatsApp Business API (a Meta business account, his step). cash.html does it the other way round: the cashier enters figures and photo, sees short/extra, then shares to WhatsApp.
- Gemini: the worker already has a /ai route; Majid sets `GEMINI_KEY` (free key from aistudio.google.com) with `npx wrangler secret put GEMINI_KEY` in cloudflare/traffic.
- Google / Instagram trends: no free API for local Instagram trends; Around and Google & Instagram pages already exist. Options: Google Trends via the worker (unofficial), Instagram Graph API with his business account.

## What v451 changed (16 Dec 2026, round 3)
- Dish book: `settings/dish_book` (map item→group, cat group→category, ok list). One group per item; auto-assign via `dbGroup`/`dbCat`; edit in Dishes → Groups & costs. 388 items → 240 groups over 90 days. Open questions to Majid: King fish mandi in Fish (current) or Mandi; Beef alfaham mandi in Mandi; Porotta and Chapati separate groups in Breads.
- prepCard (steady vs unpredictable dishes + prep guide), trendCard projections, hourMap look-back, sumCard graphical WhatsApp picture, cxCard cancellations (28 days to 16 Dec: 36 bills ₹27.6K vanished, 15 of them printed; 26 re-billed).
- cash.html: VMENU item list, quantity/unit/₹ per unit, vendor; history explains the chain (15 Dec page says ₹1,815 diff, chain says ₹46,615 short; ask the cashier).
- VMENU purchase pattern: one dummy supplier, heads as items, qty 1. Proposal: sync publishes VMENU item/supplier masters to a `vm_master` doc (needs shop PC deploy), then the cashier page offers the exact list.
- Tests: t-r3.mjs (dish book, prep), t-pic.mjs (picture share), t-flow updated for the accordion.

## What v452 changed (16 Dec 2026)
- Grouping per Majid: King fish mandi → Mandi, Porotta + Chapati one group. Raw material used per day (`consumeCard`, `settings/consume`), salaries + fixed vs variable cost curve (`fvCard`). Weights still guessed: beef in non-mandi plates, king fish pieces per plate, Half/Qtr as ½/¼.

## What v453 changed (16 Dec 2026)
- Weights for all main materials (his ✓ vs my estimates), market prices with sources (CLAUDE.md v453), daily consumption list with ₹ and % of sales. Finding: chicken bought ₹2.5L vs ₹3.7L used at ₹240/kg in 28 days, i.e. he pays about ₹165/kg or weights are high.

## Open items
1. Material costs: most are still recipe estimates. Majid can type real costs in Dishes → Merge & costs; Menu profit gets better as he does.
2. No merge groups saved yet. Suggested groups show on the Merge page; one tap saves them.
3. Miya Miya place id may point at another branch (from v424, unconfirmed).
4. Live service view not re-tested with an open day in this release (harness used past days and today so far).
5. v450: cash.html rules not deployed; the 15 Dec short needs an answer; VMENU write plan waits for Majid's yes.
7. v451: VMENU writes and vm_master sync still not done; dish book not yet saved by Majid.
6. v450 tests: t-r2.mjs (finder, track, spends, risk, pin) and t-cash.mjs (cashier page) in the harness folder.

## How to test
Quick check in the repo itself (added by the cloud master setup, see tools/CLOUD.txt): `node tools/harness/smoke.js --wide` (live data, read only, screenshots).

Deeper v426 checks:
The harness is outside the repo, kept in the project folder `/mnt/project-files/hayat-menu-harness/` (not public). It serves the repo, swaps auth for a stub, reads live Firestore over REST (cached on disk), and drops every write but records it in `window.__W`.

```
mkdir -p /home/claude/harness/cache && cp /mnt/project-files/hayat-menu-harness/* /home/claude/harness/
cd /home/claude/harness && npm install
node server.mjs /home/claude/hayat-menu 8811 > server.log 2>&1 &
node t-pro.mjs 390        # every Dishes sub-page, phone width (add a range key, e.g. all)
node t-pro.mjs 1440
node t-flow.mjs 390       # 19 taps: yardstick chips, range, lookup, merge + cost writes
node t-survey.mjs 390     # every tab, page / card errors, overflow
node t-past.mjs 390       # past day, dark theme, simple view
```
Paths inside the scripts assume `/home/claude/harness` and `/home/claude/hayat-menu`. Chromium comes from `@sparticuz/chromium` (Playwright's own download is blocked here). The "top pill follows" check in t-flow fails on its regex only; the pill is right.

---

## Handover 18 Dec 2026 — Google profile, rank check, Busy Board on the shop PC (from the PC thread)

**Where things are (all live, v515):**
- Google Business Profile (owned by zamanyemenmandhi@gmail.com): 5 Offer posts live until 18 Mar 2027 (Chicken mandi, Alfaham mandi, Mandi rice, Chicken broast 8 pcs, Chicken lollipop 6 pcs). Old price-list + old 10% posts deleted. Chinese restaurant category live. WhatsApp chat link changed to https:// — pending Google review (http:// also works).
- Majid OVERRODE his "no prices on Google" rule for these offer posts only ("post the offer for few days and see the response"; "keep the offer for 3 months"). Menu items on Google: still names only, no prices, no images.
- Review replies: PARKED until Majid asks. Never pair a dish push with "tell us what to improve".
- Owner app: v513 Google links fixed (Search-panel deep links) + "📣 Share links · counted" card (go.html, Firestore golinks). v515 rank words + automatic rank check.
- Rank on 18 Dec (rank_phone/2026-12): #1 restaurant Makkaraparamba, #1 mandi restaurant near shop, #7 kuzhimandi Malappuram, #10 mandi Perinthalmanna/Malappuram, #11 alfaham mandi; not shown for kuzhimandi Perinthalmanna, broast, fish fry, restaurant Perinthalmanna. Next fix offered (not done): put Kuzhimandi / Chicken broast / Mangalapuram fish fry / Choorum Meenum names on the profile menu + description (names only; show Majid first).

**Tomorrow (19 Dec) Majid goes to the shop PC to set up Busy Board there.** Cloud cannot reach the shop PC; guide him step by step on the phone:
1. Download https://personal-majid.github.io/hayat-menu/apk/busy-board.zip → unzip to `C:\BusyBoard` (permanent folder).
2. Make a separate Chrome profile just for this (Chrome → profile icon → Add → "Hayat reader", no sync needed), sign it in to **hayatfishandmandi@gmail.com** (my recommendation — the shop's own account, not the Business Profile owner, so automation never touches the owner account).
3. In that profile: chrome://extensions → Developer mode ON → Load unpacked → `C:\BusyBoard`. Pin it. Open its ⚙ Settings (Telegram/TomTom keys optional), press ↻ once.
4. It reads busy times every hour while Chrome is open (crowd / crowd_hist → owner app Around tab) and Google Maps ranks once a day after 11:00 (rank_phone).
5. Still TO BUILD (PC service, ships by self-update, see CLAUDE.md v498 release rule): a scheduled task as the logged-in Windows user (`schtasks /Create /SC DAILY /ST 15:00 /IT /RU <user>`; NOT SYSTEM — SYSTEM Chrome is invisible and cannot sign in) that starts that profile minimized (`chrome.exe --profile-directory="Profile N" --start-minimized`) and closes it after ~30 min. Needs the profile folder name from chrome://version on the shop PC. Daily or every 2 days (cfg.rankEvery) is enough: one read gives Google's whole week hourly curve.

**Extension source:** ~/code/busy-board on Majid's laptop is NOT in git. The same files are in apk/busy-board.zip (BusyBoard/). To change it from the cloud: unzip, edit, re-zip with `git add -f` (*.zip is git-ignored), and tell Majid to replace the files + reload the extension.

**Restaurant Guru (18 Dec):** claimed — admin.restaurantguru.com, login hayatfishandmandi@gmail.com (Majid set the password; never ask for it). Restaurant id 122331436. Set: hours 11:30–00:30 daily, description (kuzhimandi, Alfaham mandi, King fish mandi, broast, Mangalapuram fish fry, Choorum Meenum), cuisines, WhatsApp, website, Instagram, Non-AC menu image uploaded. Page shows "Verified by the owner". Price per person still shows INR 1–200 after saving $2.40–4.80 — recheck. URL slug Zaman-yemen-mandi cannot be edited in the admin.
