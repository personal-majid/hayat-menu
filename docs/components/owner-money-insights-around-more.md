# Owner app — Money, Insights, Around and the More pages: component inventory

Scope: `owner.html` (+ `owner-ux.js`) — Money (Spends, Cash & bank; day, simple view and week/month), every Insights page,
Around (and Busyness history), and More › Pages (Bills, Cancellations, Customers, Pre-orders, Replay, the Tables / New orders
overlays, the Kitchen app link).

**Line numbers** refer to `owner.html` at commit `1cf9629` (v684). Another session was editing `owner.html` while this was
written (Live "Connections" cards), so lines in the working copy may be a few dozen higher.

**Use bands** come from `owner_ux` (16 Oct – 23 Dec, last 14 days weigh most): High / Medium / Low / None. For a whole page the
band is derived from its 14-day screen time with the same thresholds (no taps are kept per page). "n.a." = a sheet or overlay
that has no page key. Cards that are newer than the window (added 20–23 Dec) are marked "new".

---

## Summary

**What the area is for.** Money answers "where did the money go today, is every GPay / bank payment entered in VMENU, what is in
the drawer and the bank, and what will we spend next". Insights is the analysis shelf (dish groups, trends, forecast lab, price,
what moved sales, patterns, calendar, traffic, Gemini). Around shows what happens outside the shop (Google busyness of nearby
places, roads, Google search / rank, Instagram). More › Pages holds the record pages (Bills, Cancellations, Customers,
Pre-orders) and the Replay.

**The 5 most important components here**
1. **Balance sheet** (`balSheet`, Cash & bank) — the day-by-day "yesterday's count + sales − spent = should have" ledger. Medium use, the one cash truth.
2. **Vendors · bills and payments** (`vndCard`, Spends) — bank SMS debits matched to VMENU spend lines (1:1, paid together, parts, account runs). Medium use, most tapped Money card.
3. **Spends top line + Spends · day by day** (`spTop`, `sddCard`) — the period's sales − spends − outside costs and one row per date with a plain status. Medium.
4. **Payment gaps** (`gapsCard`) — bank credits vs VMENU bills, kept in `settings/pay_gaps`, shareable to the cashier. Medium.
5. **Around map + area board** (`arBar`, `arMap`) — the bottom-bar Around page, the most used new page. Medium.

**Top problems (details and `file:line` under each entry)**
- Money and several More pages show the **morning screen instead of the page before the day's first bill**: `NODOC_OK` (9786) lacks `buy`, `cash`, `lab`, `cust`, `pre`, `voids`. Cash & bank cannot be opened in the morning, when yesterday's close is wanted most.
- **Today's spends are listed three to four times with two different bank matchers**: `spDayCard` (bnkSp, ±₹1 then ±₹10, day before / next day, 3468–3496), `spCheckCard` (own ±₹1 same-day matcher, 3436–3459), `drafts` (5578) and, in the simple view, `daySpendCard` (3503). One line can read "paid by GPay" in one card and "cash" in the next.
- **Period Spends: "Compare two days" selects are hijacked** — `spCompare` uses `data-spc` (3332), the same attribute the Spends finder's capture-phase click handler claims with `preventDefault()` + `render()` (10417/10423). Tapping the select sets the finder's category to "a"/"b" (saved in `hayat-spf`) and redraws.
- **"Paid out · by party / Counter entries · live"** (`payments`) is drawn twice: in the Spends fold (9803) and inline on Cash & bank (9821).
- **Three "days not entered" checks** (`sddCard`, `spMissCard`, `spReco`) and **three salary models** (`spendFc`, `spModel`, `balFwd`) that can disagree.
- **Balance forecast headline ≠ its table**: tile "Grows a day" and the chart label use the flat rate (8116, 8120) while the rows use the weekday-and-salary model (8106–8107).
- **Orphaned pages**: Insights › Competitors (`comp`) and Google & Insta (`gbiz`) have no chip or link any more (TSUB 9399); the review QR, weekly Google jobs, post drafts and contacts card (`gbRevCard`, `gbTodoCard`, `gbPostCard`, `gbContCard`) only render there.
- **Dead code**: `cashCard` / `cashPeriod` / `cashTable` (8232–8290), WhatsApp Status maker `stStatusCard` + `wst*` (4169–4203), `pinFind` (11820), `kitchenEmbed` / `kitVis` (9755–9759), Patterns' `prof` (3012), `gbRankCard`'s `if(0)` block (4008), four unused card strings in `period()` (8544, 8545, 8560, 8562), the `data-sddn` handler (8226).
- **Public-repo exposure in code** (not repeated here): the Busy Board setup steps name a Google account address (3955); the Google links card holds an owner account address and a personal account name (4208, 4214); the Sales story notes hard-code dated business figures (1700); the Customers page guesses customers' religion from their names (`cmCard`, 5836–5840).
- **owner-ux.js does not know the new pages/cards**: `PAGES` lacks `d/around`, `d/busyh`, `d/cust`, `d/pre`, `d/voids`, `d/gbiz`; `NAMES` lacks every Money card added since v450; "Voids" / "Period · Voids" still use the old word (owner-ux.js 25–42).

| Component | Use | Decision |
|---|---|---|
| Money › Spends page (`buy`) | High | keep; make it open before the first bill |
| Spends top line `spTop` | Medium | keep (first) |
| Spends today `spDayCard` | Low (new) | **merge** with `spCheckCard` + `drafts` into one "Today's spends" card on one matcher |
| Today's spends `spCheckCard` | Low | merge (above) |
| Being entered now `drafts` / `vmWatchCard` | Low | merge (above); keep raw watch rows behind a fold |
| Spend forecast `spendFcCard` | Low | keep; share salary model with `spAheadCard` |
| Spends ahead `spAheadCard` | None (new) | keep; judge in January |
| Vendors `vndCard` | Medium | keep |
| Spends · day by day `sddCard` | Medium | keep; absorb `spMissCard` + `spReco` |
| Item by item `spMonthCards` | Medium | keep; absorb the finder's search |
| Spends over time `spHistCard` | Low | keep |
| Fold "More on spends" (`spmore`) | None | keep shut; slim |
| Spends finder `spFinder` | Low | merge into item by item |
| Salaries · fixed vs variable `fvCard` | Low | keep in fold |
| Raw material per day `consumeCard` | Low | move to Dishes only |
| Till & cash position `tillCard` | Low | move to Cash & bank (fold) |
| Spends check `spMissCard` | Low | merge into `sddCard` |
| Paper vs VMENU `spReco` | Low | retire (sddRow already shows it) |
| Paid out by party / Counter entries `payments` | Low / None | keep once (Spends fold); drop from Cash & bank |
| Cash & bank page (`cash`) | Medium | keep; open before first bill |
| Money now `moneyNowCard` | Low | keep (top) |
| Vendors strip `vndStrip` | Low | keep |
| Balance sheet `balSheet` | Medium | keep |
| Payment gaps `gapsCard` | Medium | keep |
| Bank (GPay) `bankCard` | Low | keep; fold day list |
| Balance forecast `balFwd` | Low | keep; fix headline |
| Cash book `cbCard` | Medium | keep compact; drop its own entry form |
| Day audit (being built) | n.a. | keep |
| Week/month Spends (`p/money`) | None | rebuild on the day page's cards |
| Week/month Cash (`p/cash`) | None | keep (3 cards) |
| Insights › Categories `dgPage` | Low | keep (Insights default) |
| Insights › Dishes & trends | Low | keep; fold Trends |
| Insights › Forecast lab | Low | keep; drop duplicate "Next 7 days" |
| Insights › Price & trend | None | keep, fold to one card |
| Insights › What moved sales | Low | keep; Instagram only on Around |
| Insights › Patterns | None | keep heat map; fold the rest |
| Insights › Compare | None | fold into Similar days |
| Insights › Calendar | None | keep (feeds forecast); show "Coming up" only |
| Insights › Traffic | None | merge into Around › Roads |
| Insights › Ask Gemini | None | keep, hide behind ⋯ more |
| Insights › Similar days | Low | keep |
| Competitors (`comp`, orphaned) | Low (old) | retire; Around replaces it |
| Google & Insta (`gbiz`, orphaned) | Low (old) | move its 4 unique cards to Around › Google; retire page |
| Around page | High | keep |
| Around map / area / vs / town / roads / analysis | Medium–Low | keep; merge Roads with Traffic |
| Busy Board setup + places | Medium / Low | keep folded |
| Google cards on Around (8) | Medium–None | keep links, rank, mentions, go-links; fold `rkShareCard`; hide `gbRankCard` until the key exists |
| Instagram `instaCard` | Low | keep here only |
| Busyness history (`busyh`) | None (new) | keep; judge in January |
| Bills | Low | keep |
| Cancellations page | Low | keep `cxCard`; fold `riskCard`; keep `rdCard` |
| Customers | Medium | keep; remove religion guess |
| Pre-orders | Low | keep |
| Replay | n.a. | keep |
| Tables now / New orders overlays | n.a. | keep |
| Kitchen app link | n.a. | keep; delete embed code |

---

## How each page is reached (navigation map)

- **Bottom bar (day, full view)**: Live · Sales · Dishes · **Around** · **Money** · Phones ↗ · More (`dock()` 9408–9426). Money = sub-tabs **Spends | Cash & bank** (TSUB `buy`, 9399). Around = sub-tabs **🗺 Around us | 📈 Busyness history** (TSUB `around`) plus a link button `data-bhgo` (3971) — two ways to the same page.
- **Bottom bar (week/month)**: Live · Sales · Money · Dishes · More. Money = `money` (Spends) | `cash` (8564, 9791).
- **Simple view**: Today · Days · Money · Dishes · Analysis; Money is its own short page (`simpleMain` 1323).
- **More › Pages (day)**: Insights (`data-dtab="patterns"` → opens TLAST = Categories), Bills, Cancellations, 👥 Customers, 📦 Pre-orders, ▶ Replay the day, 🍽 Tables now, 🧾 New orders (9423–9430). Week/month: Insights, Around us, People, Cancellations, Customers, Pre-orders.
- **More › Other apps ↗**: Menu & prices, 🍳 Kitchen app (`kitchen.html#/o`, new tab), Cashier page, Captain, Phones, Phone apps, 3D site, Shop PC files, All apps.
- **Insights chips** (TSUB `patterns`, `SUBPRIM` 5 shown, rest behind "⋯ more", `hayat-insmore`): Categories · Dishes & trends · Forecast lab · Price & trend · What moved sales | ⋯ Patterns · Compare · Calendar · Traffic · Ask Gemini. Similar days has no chip (opened from Sales' "🔍 Similar days" and the Days-like-today card). `TABFWD` forwards old `trend` → `dish`, `growth` → `drivers` (9398).
- **Not reachable from any button**: `comp` (Competitors), `gbiz` (Google & Insta), `kitchen` (embedded kitchen). They still render if `TAB` is set (e.g. from "Find on other pages" history).

---

## Money › Spends (TAB `buy`, day view, full layout)

Render: `owner.html` 9803. Order on screen (CSS order fixed by `owner-ux.js` FIXB 157: spDayCard −50, spCheckCard −45,
drafts −44, spendFcCard −30, spAheadCard −29): grid 1 [Spends today · Today's spends · Being entered now] → `spTop` line →
grid 2 [Spend forecast · Spends ahead · Vendors · Spends day by day · Item by item · Spends over time] → fold "More on spends".

**Page-level problem:** before today's first bill `DOC` is null and `buy` is not in `NODOC_OK` (9786), so the page draws the
morning screen (outlook / yesterday / so far — confirmed by usage keys `d/buy|h:todays outlook`, `h:so far`, `h:yesterday …`)
instead of spends. **Decision:** add `buy` and `cash` to `NODOC_OK`; every Money card already reads `tdDoc()` / INDEX.

### Spends today (`spDayCard`, `spDayCalc`)
- **Where:** Money › Spends, first card (day, full + simple view).
- **Answers:** owner — how much went out today, how much is saved / being typed in VMENU, which GPay / bank payments are not in VMENU yet.
- **Data:** `vm_daylog/{day}` (DOC, `tdDoc()` re-read every 60 s when another day is shown, `CACHE[d]`) — purchases, payments, drafts; hayat-phones Worker `/owner/bank` (owner token `localStorage hayat-phones-own`, `BNK`, refreshed ≥2 min).
- **How:** `spRows(doc)` lines; bank debits of the business day paired by `bnkSp` (same ₹ ±1, then ±10, line that day or the day before), else a typed draft (same ₹), else a line saved the next day; the rest = "paid by GPay, not entered yet".
- **States:** no token → "open 📞 Phones once"; bank texts don't reach the day → note; today vs past wording; KPI tiles 2×2 on phones (`.kpis.balk`).
- **Cost:** reuses loaded day docs; `bnkSp` per day (cached by key); the bank feed request every 2 min while visible.
- **Use:** Low (new, 22 Dec).
- **Problems:** overlaps `spCheckCard` (same lines, different matcher — `spCheckCard` 3445–3447 only takes same-day ±₹1, `spDayCalc` 3472 uses `bnkSp`), so the two cards can label one line differently; overlaps `drafts` ("Being typed" tile).
- **Decision:** **merge** with `spCheckCard` and `drafts` into one "Today's spends" card driven by `spDayCalc` (one matcher, shared with `cashNowCalc` / `spPaidBy`).

### Today's spends (`spCheckCard`)
- **Where:** Money › Spends, second card (day, full view only).
- **Answers:** owner — every spend line of the day, biggest first, with its proof (bank SMS / cash / GPay claimed with no debit); "Days to check (last 14)" chips.
- **Data:** day doc (as above) + `cash_exp/{day}` (cashier page, `cxLoad` getDoc, 60 s) + `BNK.rows`; day chips via `sddRow`.
- **How:** rows = VMENU saved + VMENU typed + cashier lines (same ₹ ±1 merged); its own greedy ±₹1 same-day debit matcher (cashier GPay claims first); leftover debits listed "no spend line".
- **States:** no feed → note; "No spends for this day…"; `data-spday` chip opens that day (document listener 3460).
- **Cost:** one `cash_exp` read per day shown per minute; 14 `sddRow` calls.
- **Use:** Low.
- **Problems:** second matcher (see above); the "Days to check" chips duplicate `sddCard` statuses.
- **Decision:** **merge** into `spDayCard` (keep the per-line proof column and the cashier-page merge; drop the day chips — `sddCard` has them).

### Being entered now / Today's spends in VMENU (`drafts`) + Entered in VMENU just now (`vmWatchCard`)
- **Where:** Money › Spends grid 1, only when today and `draftTotal>0` (9803).
- **Answers:** owner — lines the cashier has typed on VMENU's purchase screen but not saved; raw rows the shop PC saw appear in VMENU tables.
- **Data:** `vm_daylog/{today}.drafts`, `.draftTotal`, `.vmWatch` (daylog.py `read_drafts` / `watch_entries`).
- **How:** a table of drafts (tap = `purchaseSheet`); `vmWatchCard` shows the last 15 raw rows.
- **States:** the "nothing yet" branch of `drafts()` (5579) is never reached from the page (the call is gated on `draftTotal>0`), so `vmWatchCard` also only shows while drafts exist.
- **Cost:** none extra.
- **Use:** Low.
- **Problems:** third list of the same typed lines (`spDayCard` tile, `spCheckCard` rows); dead "nothing yet" branch.
- **Decision:** **merge** into the one Today's spends card; keep `vmWatchCard` as a fold for debugging the shop PC.

### Spends top line (`spTop`, `spPerPick`, `fvCalc`, `beDay`)
- **Where:** Money › Spends, between grid 1 and grid 2 (also first on the simple view Money page).
- **Answers:** owner — "this period: sales − spends − outside costs = ±X; break-even ₹ a day vs what we average"; holds the **Period** select that drives every Spends card.
- **Data:** INDEX (`vm_meta/days`), `sddRow` (VMENU / cashier page / paper book `cashbook_hist`), month spend lines (`spDayLines`), `settings/costing.ohl`; period = `localStorage hayat-spp` (`SPP`: This month / Last month / 28 / 91 days).
- **How:** `fvCalc(spPer().L)` over finished days; break-even from `beDay()` (fixed a day ÷ (1 − goods share)).
- **States:** "No finished day in this period yet"; loading N days note.
- **Cost:** loads the period's day docs once (`rgReady`), cached.
- **Use:** Medium.
- **Problems:** the only period control for the page sits in a plain line, not a card header; `vndCard` (7506) and `sddCard` (8216) still say "pick … at the top" / "the Period box in the first card" — stale wording.
- **Decision:** keep; fix the two stale notes.

### Spend forecast (`spendFcCard`, `spendFc`)
- **Where:** Money › Spends grid 2 (day full + simple).
- **Answers:** owner — what we will likely spend today (or that day), which bills usually fall on this weekday / date, how much is still to come.
- **Data:** month snapshots `vm_months/{YYYY-MM}` via `mspGet` / `monthDoc` (IDB `month:` cache, 30 min), INDEX sales, today's DOC paidOut / draftTotal.
- **How:** 16 weeks of spend items; each item classed weekly / monthly / every-N-days (taken out of the everyday pool) or everyday goods scaled by the weekday's sales; salary placed on its usual weekdays.
- **States:** fewer than 14 spend days → hidden; loading months; past day = "that day".
- **Cost:** month docs once; recomputed every render (no memo).
- **Use:** Low.
- **Problems:** its own salary / rhythm model; `spAheadCard` uses `spModel` (different windows and rules), `balFwd` a third salary split — three answers to "when is salary paid".
- **Decision:** keep; compute both from `spModel` (one model, today = `spDayExp`).

### Spends ahead (`spAheadCard`, `spModel`, `spBills`, `spNextOf`)
- **Where:** Money › Spends grid 2, right after the forecast.
- **Answers:** owner — the next 7 days' likely spend, the month's likely total, every regular buy with its next likely date and its own hit record.
- **Data:** every month snapshot since the first INDEX day (`mspGet`), INDEX, `spentOf` / `mnSales`.
- **How:** item rhythms from all history; next date = last + median gap / weekday / day of month; replay on the last 90 days gives "Right n of m".
- **States:** loading; "Show all regular buys" (`SPA.all`).
- **Cost:** loads all months once; `spModel` memo on a key of month `asOf` + INDEX size.
- **Use:** None (new, 23 Dec).
- **Problems:** too new to judge; duplicate month-total logic with the period KPI.
- **Decision:** keep; review use mid-January.

### Vendors · bills and payments (`vndCard`, `vndRun`, `vndCalc`, `vndView`)
- **Where:** Money › Spends grid 2 (day full + simple view).
- **Answers:** owner — per vendor: entered in VMENU vs paid by bank vs cash, which bank payments are not in VMENU, which entries have no payment record, who was paid ahead.
- **Data:** bank feed (`/owner/bank`), every day doc from the bank feed's start − 14 days (`dlDoc` / `rgReady`), `cash_exp` range query (`vcxLoad`), `settings/vendor_alias` (read + **write** from the "This payee is…" select).
- **How:** `vndCalc` stages: 1:1 → same-vendor later → 2–3 paid together / one paid in parts → account run → part / ahead / not in VMENU; leftovers cash only with a VMENU payment or cashier line.
- **States:** no token; reading; loading N days; period before the bank feed → note; tap a vendor (`VNDU.open`).
- **Cost:** heavy first open (~45+ day docs); cached on a key of bank rows + day versions + aliases.
- **Use:** Medium (most tapped Money card).
- **Problems:** stale "Pick This month or 28 days at the top" (7506); names are matched to 12-letter bank names (explained in note).
- **Decision:** keep.

### Spends · day by day (`sddCard`, `sddRow`, `sddBody`)
- **Where:** Money › Spends grid 2 (day full + simple).
- **Answers:** owner — one row per date of the period: spent (biggest of VMENU / cashier page / paper book), sales, a plain status (in VMENU, only on paper, only on cashier page, entered next day, nothing anywhere, typed not saved); tap = that day's lines.
- **Data:** INDEX, `cashbook_hist` (`loadCashHist`), `stock_buys` + `cash_exp` range (`spxLoad`), `tdDoc()`; `loadDay` on open.
- **How:** `sddRow(d)` rules; bars spent vs sales; `spUsual` = "usual spend a day".
- **States:** today row shows drafts / shop PC last sent; weekends shaded; rows open lazily (`details` toggle listener 8224).
- **Cost:** one `stock_buys` + one `cash_exp` query per period (2 min cache); day docs only when a row is opened.
- **Use:** Medium.
- **Problems:** `data-sddn` handler (8226) is dead (`SDD.n` no longer used); same title "Spends · day by day" as the week/month `expDaily`, built from different sources.
- **Decision:** keep; absorb `spMissCard`'s cashier message + "＋ from photo" button and retire `spReco`; delete the `data-sddn` handler.

### Spends · <month> so far, item by item (`spMonthCards` → `spendExplorer`)
- **Where:** Money › Spends grid 2.
- **Answers:** owner — the month's spend grouped by category / item / day / week, searchable.
- **Data:** `vm_months/{YYYY-MM}.spend` (previous month when the current one has < 3 spend days).
- **How:** `spendExplorer(sp)` with its own group / sort / search state (`SP`).
- **States:** loading month; "No spends entered in <month>".
- **Cost:** one month doc (cached 30 min).
- **Use:** Medium (recorded under its heading `h:spends … item by i`).
- **Problems:** when it falls back to the previous month it returns a `<p>` first, so `ckTag` cannot tag it and usage loses the card key (3362); fourth item-by-item view (with `spFinder`, `spHistCard`'s picker, period `spendExplorer`).
- **Decision:** keep; wrap in a card div; absorb the finder's search + category chips.

### Spends over time (`spHistCard`)
- **Where:** Money › Spends grid 2, and week/month Money.
- **Answers:** owner — spend by month or by week, stacked by group (Salary & staff, Chicken, Fish & seafood, Beef & mutton, Gas & fuel, Rent & bills, Other goods, Not itemised), salary % of sales, one item / group alone, biggest movers 4 weeks vs 4 before.
- **Data:** `spModel` (month snapshots), `spentOf`, `mnSales`; state `localStorage hayat-sph`.
- **How:** periods = months since the first day or 16 weeks; "Not itemised" = days where the paper book / cashier page beats VMENU lines.
- **States:** phones show 4 periods in the table, laptops 6; unfinished period dimmed.
- **Cost:** shared model.
- **Use:** Low.
- **Problems:** fine.
- **Decision:** keep.

### Fold "More on spends · tap to open" (`moreG('spmore', …, shut)`)
- **Where:** end of Money › Spends.
- **Contents:** Spends finder, Salaries · fixed vs variable, Raw material used per day, Till & cash position, Spends check, Paid out by party + Counter entries.
- **Use:** None (fold opens).
- **Decision:** keep shut; after the moves below it holds Finder (until merged), Salaries and Paid out.

### Spends finder (`spFinder`, `gemQ`)
- **Where:** fold `spmore`.
- **Answers:** owner — spends by category / item / vendor in the period, materials % of sales, weekly bars, "Ask Gemini: are these prices good?".
- **Data:** `spDayLines` per loaded day; hayat-traffic Worker `/ai` (POST) or clipboard + gemini.google.com; state `hayat-spf`.
- **How:** groups by `spCatOf`; search over item names.
- **States:** day mode hides its own range chips (uses the page period).
- **Cost:** loads the period's day docs.
- **Use:** Low.
- **Problems:** `data-spc` attribute shared with `spCompare`'s select (see period Spends) and with the render-time `onchange` binder (9829).
- **Decision:** merge into item by item; rename its attribute.

### Salaries · fixed vs variable costs (`fvCard`)
- **Where:** fold `spmore`.
- **Answers:** owner — salary a week / month, fixed vs variable, cost curve with break-even, weekly dots.
- **Data:** `fvCalc` (as `spTop`), `settings/costing.ohl`.
- **States:** < 7 finished days → note.
- **Use:** Low.
- **Problems:** chart text uses fixed light-theme colours (`#eee`, `#888`) — weak in dark mode.
- **Decision:** keep in fold.

### Raw material used per day (`consumeCard`, `csDay`, `bvuTable`)
- **Where:** fold `spmore` **and** Dishes › Day (10140).
- **Answers:** owner — chicken / rice / beef / king fish pieces / flour / oil / eggs used per day from dishes sold × weights; bought vs used.
- **Data:** day docs (dishes), `settings/consume` (weights, prices; edit sheet `csSheet`), `settings/costing.price`, spend lines.
- **Use:** Low.
- **Problems:** duplicate on two pages; estimates labelled as such.
- **Decision:** **move** to Dishes only.

### Till & cash position (`tillCard`)
- **Where:** fold `spmore` (day) and the simple-view Money page.
- **Answers:** owner — VMENU's till: money at the start, sales collected, paid out, expected, counted, short / over (VMENU's own).
- **Data:** `vm_daylog/{day}.balances` (shop PC `read_balances`).
- **States:** closed / open (live) / never closed.
- **Use:** Low.
- **Problems:** a cash topic on the Spends page; shows VMENU's "expected", which the balance sheet deliberately does not use (`balSheet` note 7797) — two short/over numbers for one day.
- **Decision:** **move** to Cash & bank inside a fold "VMENU's own till", labelled as not the judged figure.

### Spends check (`spMissCard`, `spMissData`, `spmWire`)
- **Where:** fold `spmore` (day), and first-ish on week/month Money.
- **Answers:** owner / cashier — days with sales and no spends, very low days, "looks like 2 days in one", days held in the app from a photo; ready WhatsApp message for the cashier; "＋ from photo" opens `stock.html?day=…&vm=1`.
- **Data:** INDEX, `stock_buys` + `cash_exp` (`spxLoad`).
- **Use:** Low.
- **Problems:** third "missing days" check; its kinds differ slightly from `sddRow`'s.
- **Decision:** **merge** into `sddCard` (keep the message + photo button).

### Days the paper book has spends but VMENU does not (`spReco`)
- **Where:** simple-view Money (1323) and week/month Money (8563); not on the full day page (v510).
- **Answers:** owner — dates in the cashier's paper book that never reached VMENU, and days entered a day late.
- **Data:** `cashbook_hist`, INDEX `paidOut`.
- **Use:** Low.
- **Problems:** shown on simple and period pages but not on the full day page — inconsistent; `sddRow` already marks "only on paper" and "entered next day".
- **Decision:** retire; `sddCard` carries it.

### Paid out · by party + Counter entries · live (`payments`)
- **Where:** fold `spmore` (9803) **and** inline on Cash & bank (9821).
- **Answers:** owner — VMENU payments grouped by party, with mode; every payment row with search (`#q`, shared `Q`).
- **Data:** `vm_daylog/{day}.payments`; `spPaidBy` for the bank / cash split.
- **Use:** Low (Spends) / None (Cash & bank).
- **Problems:** drawn twice; returns two cards but only the first gets `data-ck` (second recorded as `h:counter entries live`).
- **Decision:** keep once, in the Spends fold.

---

## Money › Spends — simple view (`simpleMain`, 1323)

- **Where:** simple view bottom bar Money › Spends.
- **Cards:** `spTop`, `spDayCard`, `spendFcCard`, `sddCard`, `vndCard`, `spReco`, `tillCard`, `daySpendCard`, then "Every entry and bill →" (`data-full`).
- **Use:** n.a. in the window (no `s/buy` records).
- **Problems:** includes `daySpendCard` (a fourth list of the same lines, 3503) and `spReco` / `tillCard` which the full view folds or drops; no `spCheckCard`.
- **Decision:** after the merge use the same first three cards as the full view (Today's spends, spTop, Spend forecast) + `sddCard`; drop `daySpendCard`, `spReco`, `tillCard` here.

### Spends · <day> (`daySpendCard`, with `cxBlock`)
- **Where:** simple view Money only (the full day page dropped it in v677).
- **Answers:** owner — the day's VMENU spend lines with group, bank/cash split, plus "📝 Entered by the cashier" (`cxBlock`, `cash_exp`).
- **Use:** Low (old full-view records).
- **Decision:** retire; `cxBlock` stays inside `sddBody`.

---

## Money › Spends — week / month (PTAB `money`, `period()` 8558–8563)

Top of every period tab: period bar (custom dates, ↻ Rebuild), `perAvg`, KPI row (Sales, Forecast to month end, Expenses → Money,
Net) and fold **More numbers** (`pkpi2`: discounts, staff food, cancellations).

- **Cards (in order):** `spReco`, `spMissCard`, `expDaily` "Spends · day by day", `spHistCard`, `bvuCard` (data-ck `buyUse`) "Bought vs used", `spDupCard` "Possible duplicates" (filled by `spScan` from `spWire`), `spendExplorer` "Spend · whole period", `salaryCard` "Salary", `spCompare` "Compare two days", mini "Expenses · by who was paid" (only with more than one party).
- **Data:** `vm_months` snapshot `S.spend`, `S.pay`; `spScan` loads every day of the span ±7 days (`loadDay`); `cashbook_hist`; `stock_buys`/`cash_exp`.
- **Use:** page None; every card None.
- **Problems:**
  - `spCompare`'s two selects carry `data-spc` (3332); the capture-phase document click handler (10417) matches `[data-spc]`, calls `preventDefault()`, sets `SPF.c` to "a"/"b", saves `hayat-spf` and redraws (10423, 10439) — the selects are effectively broken and the day finder gets a bogus filter.
  - `expDaily` and the day page's `sddCard` share a title but use different sources (snapshot lines + payments vs biggest of VMENU / cashier page / paper).
  - Unused card strings built every time: `voidCard` (8544), `payCard` (8545), `itemCard` (8560), `dayCard` (8562).
  - `spDupCard` "Remove from <day>" writes into the day log copy (`removeEntry`) — a write from the owner app into `vm_daylog`, undone by the next sync (note says so).
- **Decision:** **rebuild** week/month Money on the day page's cards with a fixed range (spTop line, Vendors, Spends day by day, Item by item, Spends over time, Possible duplicates); delete the four unused strings; rename `spCompare`'s attribute.

---

## Money › Cash & bank (TAB `cash`, day view, 9821)

Order: `moneyNowCard` (outside the grid) → grid [`vndStrip`, `balSheet`, `gapsCard`, `bankCard`, `balFwd`, `cbCard(true)`, `payments`].
Same `NODOC_OK` problem as Spends (9786).

### 💰 Money now / Money at the end of <day> (`moneyNowCard`, `moneyNow`, `cashNowCalc`)
- **Where:** Cash & bank, top (day, simple, week/month); same maths as Live "In hand now" (`inHandCard`) and Sales "Cash & GPay right now" (`cashNowCard`).
- **Answers:** owner — cash + bank we should hold right now.
- **Data:** INDEX `bal`, `inCash`/`inCard`, `paidOut`; `cashbook_hist`; today's DOC / `tdDoc`; bank feed (last SMS balance); `spPaidBy`.
- **How:** yesterday's VMENU count (or the cash book) + today's cash / card bills − spends paid in cash (bank-matched ones off GPay); bank = last SMS balance; if no count yesterday, walks back up to 7 days and adds till sales − spent.
- **States:** no count anywhere → hidden; no token → bank = "GPay should be".
- **Use:** Low.
- **Problems:** three cards on three tabs show the same figure (by design: one source).
- **Decision:** keep.

### 🧾 Vendors strip (`vndStrip`)
- **Where:** Cash & bank grid, first.
- **Answers:** owner — one line: bank payments match VMENU, or "no payment record ₹X / n bank payments not in VMENU"; tap → Spends › Vendors (`data-vgo`).
- **Data:** `vndRun` (same as `vndCard`).
- **Use:** Low.
- **Decision:** keep.

### 💼 Balance sheet (`balSheet`, `balChain`, `balDay`)
- **Where:** Cash & bank grid (day, simple, week/month).
- **Answers:** owner — each day: yesterday's balance + sales (VMENU till total, incl. staff food) − spent = should have; counted at closing (cash · GPay); short / over. KPIs: at the last count, sales − spent, short/over total, money in hand grew.
- **Data:** `cashbook_hist` (whole collection, once) + `vm_meta/tillhist` (`loadCashHist`), INDEX `bal` / `revPC` / `paidOut`, today's DOC.
- **How:** `balDay(d)` = paper book first, else VMENU till close, else till history; `balChain` carries yesterday's count.
- **States:** chips This month / Last 30 days / 3 months / Everything (`BALR`, not persisted); phones = one receipt card per day (`.bgrid`), laptops = one table (`.btab`); open day "till not closed yet"; big gap flag ≥ ₹20K; "spends missing" flag.
- **Cost:** two reads once per session.
- **Use:** Medium.
- **Problems:** empty-state text hard-codes the paper book's date span (7752); `BALR` resets on reload; "Sales (till)" differs from the customer-sales figure everywhere else (explained in the note, but a frequent source of questions).
- **Decision:** keep; persist the range chip.

### Payment gaps (`gapsCard`, `gapsScan`, `gapShareText`)
- **Where:** Cash & bank grid; also compact on Sales.
- **Answers:** owner / cashier — card/GPay bills not seen in the bank, GPay less / more than the bill, GPay with no bill, GPay for bills entered as cash, card money on its way; likely explanations; Note per line; "📤 Share the N with the cashier".
- **Data:** bank feed; day docs of the last 8 business days (`loadDay`); `settings/pay_gaps` (read; **write** every 30 min by any owner browser with the token; notes written per line); `balChain`.
- **How:** `bnkRecon` per day + card-settlement matching (largest subset 95.5–100 %), removed orders used only to explain a GPay.
- **States:** no token → card hidden (returns ''), unlike `bankCard` which explains; "✓ every GPay and card bill matches"; noted lines fold to the bottom.
- **Cost:** a scan loads up to 9 day docs and writes one settings doc every 30 min per open owner browser.
- **Use:** Medium.
- **Problems:** silent when the browser has no token (7675); several owner devices rescan and overwrite `items` independently (`mergeFields` 7663).
- **Decision:** keep; show the "open 📞 Phones once" hint; scan from one device (e.g. office role only).

### 🏦 Bank (GPay) (`bankCard`, `bnkRecon`, `bnkWhy`, `bnkMatch`, `vndNote`)
- **Where:** Cash & bank grid. `bnkWhy` ("Why the bank is ±₹X against GPay") is drawn inside Sales' `cashNowCard`.
- **Answers:** owner — bank balance from the bank's own SMS, money in / out 7 days, each business day opening / in / out / closing with "adds up" and "= cashier's GPay count"; tap a day → every movement matched to a bill or a VMENU / cashier spend.
- **Data:** hayat-phones `/owner/bank` (45 days), day docs, `vndRun`.
- **States:** no token → hint (`shpAuto`); reading; no SMS for the account.
- **Cost:** every day of the feed listed; detail computed only for the opened day.
- **Use:** Low.
- **Problems:** the header names the bank and account digits in the UI (fine in-app, but keep it out of docs/screenshots); the day list is long on phones.
- **Decision:** keep; show last 7 days with "show all".

### 🔮 Balance forecast (`balFwd`)
- **Where:** Cash & bank grid (day, simple, week/month).
- **Answers:** owner — money (cash + bank) in 7 and 14 days, with a ± band; salary days marked.
- **Data:** `balChain`, `moneyNow`, month snapshots for salary lines (`mspGet`).
- **How:** each day = that weekday's usual sales − usual non-salary spend − weekly salary placed on the weekdays it is paid (falls back to one flat rate while months load).
- **Use:** Low.
- **Problems:** the "Grows a day" tile (8120) and the chart label "dashed = from today at ±rate a day" (8116) show the **flat rate** while the table and the 7 / 14-day tiles use the weekday model (8106–8107); third salary model in the app.
- **Decision:** keep; show the model's own average net a day in the tile and the label.

### 📒 Cash book · the cashier's page (`cbCard(true)`, `cbRow`, `cbForm`, `cbImg`)
- **Where:** Cash & bank grid (full); compact version elsewhere (`cbCard()`).
- **Answers:** owner — this day's short / over (balance-sheet maths), this week / month totals, the cashier's page vs VMENU checks, the page photo; an owner entry form.
- **Data:** `cashbook` (listener, 11272), `cashbook_hist`, `cashbook_img/{day}` (read); **writes** `cashbook/{day}` (form), `settings/cashbook.card`.
- **Use:** Medium.
- **Problems:** the owner entry form duplicates `cash.html`'s Day close; the "checks" use `cbRow`'s own maths, not `balChain`.
- **Decision:** keep head + totals + photo; drop the entry form (link to cash.html).

### Day audit / suspicious activity (being built)
- **Where:** planned for Cash & bank by another session; **not present** in commit `1cf9629`.
- **Decision:** keep; when it lands, place it after the balance sheet and give it a `NAMES` entry in `owner-ux.js`.

---

## Money › Cash & bank — week / month (PTAB `cash`, 8564)

- **Cards:** `moneyNowCard` (end of the period, or today), `balSheet(PER.from, PER.to)` (no chips), `balFwd`.
- **Use:** None (`p/cash`).
- **Problems:** `balFwd` always forecasts from today regardless of the period shown.
- **Decision:** keep (3 cards).

## Money — dead code

| Component | Lines | Use | Decision |
|---|---|---|---|
| Cash & bank drawer chain `cashCard`, `cashPeriod`, `cashTable` (`CASHV`, `loadCash`) | 8232–8290, SAFE wrap 9769 | Low (old) | delete |
| Period `voidCard` / `payCard` / `itemCard` / `dayCard` strings | 8544, 8545, 8560, 8562 | — | delete |
| `data-sddn` click handler | 8226 | — | delete |
| `drafts()` "nothing yet" branch | 5579 | — | delete with the merge |

---

## Insights (TSUB `patterns`, opened from More › Pages › Insights)

All pages read finished days from INDEX (`vm_meta/days`) and day docs loaded through `dgLoad` (IDB cached, 4 at a time).
Page header from `PG_N` (9402).

### Categories (TAB `dgrp`, `dgPage`, `dgChangeCard`)
- **Where:** Insights, first chip (default page, `TLAST`).
- **Answers:** owner — every finished day × dish group (₹ or plates, lunch / evening, channel), coloured vs the last 4 same weekdays; price changes found in the bills and what they did; CSV.
- **Data:** `dgDay` per day; state `localStorage hayat-dg`, `hayat-dgv` (dish type / ingredient).
- **States:** loading N days; today's "now" column; phones scroll sideways.
- **Cost:** 14–56 day docs.
- **Use:** page Low; "Categories day by day" heading None; "Price changes" None.
- **Problems:** chip says "Categories", page header says "Insights · Dish groups" (`PG_N` 9402) — two names for one page.
- **Decision:** keep; one name.

### Dishes & trends (TAB `dish`)
- **Cards:** 📣 Pushes (`pushCard`, None), Offer check (`ofCard`, Low), pointer card "Every dish, any dates" → Dishes › Analyse, then **Trends** (`trPage`: `trSmart` "What changed", `trChart` "Compare over time", `trSugg` "Suggestions · combos and price points", all None).
- **Data:** `dgDay`; `settings/events` (pushes / offers, **write**: add / remove); state `hayat-of`, `hayat-tr`.
- **Cost:** up to ~70 day docs for Trends.
- **Use:** page Low.
- **Problems:** `pushCard` also appears on Sales (classic); Trends duplicates Sales' "Trending" and Dishes' analysis in parts.
- **Decision:** keep Pushes + Offer check; fold Trends shut.

### Forecast lab (TAB `lab`, `fcAccCard`, `lab`, `labRun`)
- **Cards:** How good was the forecast? (`fcAccCard`, Low), Leaderboard, Next 7 days, Forecast vs real · last 60 days, Where they miss, Which signals help, What each event does to sales (Low), Biggest misses, How the lab works.
- **Data:** `vm_forecast` records (`fcAccHtml`), INDEX, `settings/fc_pick`, `settings/events` (reason for a day, **write**), `calEffects`.
- **Cost:** heavy replay (`labRun`) — cached by key, re-run in the background every 15 min (lines near `labBg`).
- **Use:** page Low; leaderboard and the rest None.
- **Problems:** "Next 7 days" (3207) repeats Patterns' "Next 7 days" (3029, both `fcNext7`); not in `NODOC_OK`, so before the first bill it shows the morning screen (usage keys `d/lab|h:todays outlook`).
- **Decision:** keep accuracy + leaderboard + biggest misses; drop the duplicate Next 7 days (keep the "lab's …" line in Patterns); add `lab` to `NODOC_OK`.

### Price & trend (TAB `price`, `pricePage`)
- **Cards:** Trend · past 14 weeks and the next 6 (`psTrendCard`), Same days of the month (`psWomCard`), What changed (`psDiagCard`), Entry offers (`psHookCard`), Price simulator (sliders, `psRun`).
- **Data:** last 21 finished days (`psBase`), month snapshots, `settings/costing` (`plateCost`), `beDay`; state `hayat-psim`, `hayat-psref`.
- **Cost:** 21+ day docs; slider repaint in place (`PS.drag` holds redraws).
- **Use:** page None; all cards None.
- **Problems:** five long cards for a rarely used question; "Try the review's prices" refers to a one-off review.
- **Decision:** keep the simulator; fold the four analysis cards.

### What moved sales + Why we grew (TAB `drivers`, `mvPage`, `growthPage`)
- **Cards:** What moved sales (`mvPage`: channel lines, "What each event did" OLS table, "The story, period by period"), 💱 Gulf money and oil (`fxCard`), Sales story notes (`storyNotes`); then **Why we grew**: Average a day week by week, What grew, What we did — did it move sales?, 📱 Instagram (`instaCard`), New and returning customers (`custHtml`).
- **Data:** `dgDay` (12–20 weeks), `mvEvents` / `settings/events`, `settings/fx`, `settings/brent`, `settings/insta` + `settings/insta_cfg`, day docs for customers (phones on bills); state `hayat-mv`.
- **Cost:** 84–140 day docs; OLS per cell.
- **Use:** page Low; `mvPage` Low, `growthPage` Low; every other card None.
- **Problems:** `storyNotes` is static text with dated business figures hard-coded in the public file (1700); `instaCard` is drawn here **and** on Around (3971, 6784); `custHtml` relies on phone numbers on bills, which VMENU does not carry — superseded by the Customers page; "What moved sales" vs Around's "What moves our sales" — near-identical names for different analyses.
- **Decision:** keep `mvPage` + `growthPage` card 1–3; move story notes to a Firestore doc or delete; Instagram only on Around (link from here); remove `custHtml`; rename Around's card "Busyness vs our sales".

### Patterns (TAB `patterns`)
- **Cards:** Show me (weekday / week of month / look back), A normal <weekday>, Every <weekday> hour by hour (`ptLines`), Busiest hours of the week (heat map, recent vs usual / this week + forecast), Does the week of the month matter?, Next 7 days, Which days this is based on.
- **Data:** INDEX hours (order time, pre-bookings out), `fcModel` / `fcNext7`.
- **Use:** page None; every card None.
- **Problems:** a weekday profile card `prof` is built and never returned (3012–3016 vs 3043).
- **Decision:** keep the heat map + Next 7 days; fold the rest; delete `prof`.

### Compare (TAB `cmp`, `compare`)
- **Cards:** Compare (day vs chosen day, quick picks), Last 7 days · sales, Sales by hour, By section, By waiter, Top dishes.
- **Data:** DOC + the chosen day's doc (`pickCompare`), INDEX.
- **Use:** page None.
- **Problems:** overlaps Similar days and the Sales "Compare with" selector.
- **Decision:** fold into Similar days as "Compare with any day".

### Calendar (TAB `cal`, `calPage`)
- **Cards:** Coming up · next 60 days, Measured effects, Add a date, All dates.
- **Data:** `settings/calendar` (**write**), built-in holidays / spans, `calEffects`.
- **Use:** page None.
- **Problems:** none in code; the data matters (it feeds the forecast) even though the page is not opened.
- **Decision:** keep; reach it from Live's "Coming up" card instead of a chip.

### Traffic (TAB `traffic`, `trfPage`)
- **Cards:** Traffic header (collector health + "Do roads move sales?"), Road traffic (`trafficCard`, today only), Roads · the next hours (`trfNextCard`), Traffic history (`trfHist` in host), Road speed history (`flowSheet` in host).
- **Data:** `settings/trf_YYYY-MM` (3 months), `traffic_flow/{day}`, `traffic_fc/{day}`, `settings/trf_health`, TomTom (live reading).
- **Cost:** ~3 × 0.5 MB months + flow docs.
- **Use:** page None.
- **Problems:** Around already has Roads (`roadCard`) and road delay inside "What moves our sales" (`anCard`); "Do roads move sales?" (`trfEffect`) is a second answer to the same question.
- **Decision:** **merge** into Around (Roads card + a fold with the two histories); retire the chip.

### Ask Gemini (TAB `ai`, `aiPage`, `aiAsk`)
- **Answers:** owner — sends a data pack of the last 56 days (no names / phones) + standing prompt to Gemini for a second opinion.
- **Data:** `dgDay`, events, calendar, dishes, forecast; hayat-traffic Worker `/ai` (POST); `settings/gemini.prompt` (**write**); answers in `localStorage hayat-ai`.
- **Use:** page None (card Low historically).
- **Problems:** the setup note tells how to set a Worker secret on-screen; the Worker URL is a hard-coded constant (1725).
- **Decision:** keep behind "⋯ more".

### Similar days (TAB `similar`, `similar`, `simWire`)
- **Where:** no chip; from Sales "🔍 Similar days", Days like today.
- **Cards:** Similar days (match on ₹ / bills / avg bill, tolerance, filter, finished range, any-day picker, ▶ Play → Replay), Best matches, What usually comes next?
- **Data:** INDEX hours, OHS, `simDays`; state `hayat-simm`.
- **Use:** page Low; best matches Low; next hour None.
- **Decision:** keep.

### Orphaned: Competitors (TAB `comp`, `compPage`, `compPhone`, `compGuide`)
- **Where:** no button reaches it (removed from TSUB in v469; Around replaced it).
- **Cards:** Right now, Busiest places · last 7 days, Us vs them · day by day, Crowd signals, fold "Read places · setup" (Read on this phone + Places read).
- **Data:** `crowd_hist/{day}` read **one by one in a loop** (`compLoad` 3819), `settings/crowd_health`, `settings/crowd_req` (**write**, asks the collector), `settings/competitors`.
- **Use:** Low (old, last mid-Dec).
- **Problems:** `compGuide` (Termux steps) is no longer called anywhere; sequential reads.
- **Decision:** retire the page; keep `compPhone` inside Around's Busy Board fold if the phone reader is still wanted.

### Orphaned: Google & Insta (TAB `gbiz`, `gbPage`)
- **Cards:** On Google now, Google links, Share links, What people search, Where Hayat ranks, Where Hayat stands (Places), **Posts ready to use** (`gbPostCard`), **Customer numbers → contacts** (`gbContCard`), **⭐ Reviews** (`gbRevCard`: review QR, weekly count + rating log), **📅 This week / 🧱 Set up once** (`gbTodoCard`), Instagram pointer.
- **Data:** `settings/gbiz_log` / `gbiz_todo` / `gbiz_contacts` / `gbiz_health` (listeners 11283; **writes** ticks and counts), `gbiz_rank/{YYYY-MM}`.
- **Use:** page Low (old); posts / reviews / week / set up / customer numbers None.
- **Problems:** the four bold cards exist nowhere else.
- **Decision:** move Reviews (QR + weekly log) and This week to Around › Google; drop Customer numbers (VMENU bills carry no phones; Customers page covers it); retire the page.

---

## Around (TAB `around`, `aroundPage` 3964 + the `AR` module 11298–11999)

Order: [AR.page: hour + kind chips, Map, Areas, Town demand | Hayat vs other restaurants, Roads | "What moves our sales"] →
link "📈 Busyness history" → **Busy Board** section (setup + places; folded once working) → **Google** section (8 cards) →
**Instagram** section. Around is in `NODOC_OK`, so it works before the first bill. Page Use: **High**.

### Hour and kind chips (`arBar`)
- **Answers:** owner — which hour of the shown day to look at (hours with readings), and Everything / Restaurants / Bus stands / Supermarkets.
- **Data:** `crowd_hist` (`chaLoad` reads the **whole collection** every 30 min; today's doc by `onSnapshot` while Around is open — `liveToday` 11337).
- **Use:** Medium.
- **Problems:** `chaLoad` (3927) cost grows by one doc a day for ever.
- **Decision:** keep; read only the last 60 days (range query on the doc id).

### 🗺 Around us at <hour> (`arMap`, `mapCard`, `drawMap`, `arPlay`)
- **Answers:** owner — each place coloured busier / usual / quieter than its own usual, sized by how busy; area labels; live TomTom traffic on the roads (today); ▶ play the day / 7 days / 30 days.
- **Data:** `crowd_hist` pins (`n.{id}.lat/lng`) or area centres; Leaflet from unpkg / jsdelivr (`loadLF` 11399); OSM tiles; TomTom flow tiles (`trfKey`).
- **States:** phones: one finger scrolls the page, two fingers zoom; no pin → near the area centre.
- **Use:** Medium.
- **Problems:** needs two outside CDNs (no local Leaflet in `assets/`).
- **Decision:** keep.

### 📍 Areas at <hour> (`arArea`, `areaCard`)
- **Answers:** owner — per area: restaurants / bus stands / supermarkets busy now vs usual (mean of the places read).
- **Use:** Low.
- **Decision:** keep.

### ★ Hayat vs other restaurants (`arVs`, `vsCard`)
- **Answers:** owner — hour by hour: Hayat's Google busyness, the nearest rival, the others' average, dashed usuals, our sales bars.
- **Data:** `crowd_hist`, OHS hours (`settings/ohours`) / INDEX.
- **Use:** Low.
- **Decision:** keep.

### 🚌🛒 Town demand (`arTown`, `townCard`)
- **Answers:** owner — bus stands and supermarkets now vs usual through the day.
- **Use:** Low.
- **Decision:** keep.

### 🚦 Roads (`arRoad`, `roadCard`)
- **Answers:** owner — extra minutes on the main route each hour vs the weekday usual.
- **Data:** `TRU` / `TRT` (`settings/trf_YYYY-MM`).
- **Use:** Low.
- **Problems:** third road view (Sales roads strip, Insights › Traffic).
- **Decision:** keep; becomes the one Roads card (absorb Traffic page histories in a fold).

### 🔬 What moves our sales (`arAn`, `anCard`)
- **Answers:** owner — for each factor (Hayat's own Google busyness, nearest rival, rivals near us, town, road delay): our sales vs normal in hours when it was busier vs quieter; verdict.
- **Data:** every finished hour with readings; `normalHour` (INDEX); medians.
- **Use:** Low.
- **Problems:** name clashes with Insights › What moved sales; road verdict repeats `trfEffect`.
- **Decision:** keep; rename "Busyness vs our sales".

### 🧭 Busy Board on the shop PC (`bbSetupCard`, `bbVerLine`)
- **Where:** Around › Busy Board section; inside fold `arSetup` once working, else open with fold `bbPlaces`.
- **Answers:** owner — is the Chrome extension on the shop PC reading and saving; version; download + install steps.
- **Data:** `settings/busyboard_health` (listener), `apk/busy-board.json`.
- **Use:** Medium.
- **Problems:** step 4 names the Google account to sign in with, in plain text in a public file (3955).
- **Decision:** keep folded; say "the shop's Google account" instead.

### Places read (`placesCard`, `compSave`, `cmpMax`)
- **Where:** same section (fold).
- **Answers:** owner — which places Busy Board reads (max 15 / 20), by area, all on / off, add a new place (place id needed only then).
- **Data:** `settings/competitors` (**write**), fallback `collector/places.mjs`.
- **Use:** Low (fold `bbPlaces` Low).
- **Decision:** keep folded.

### 📋 On Google now (`gbLiveCard`)
- **Answers:** owner — what is live on the Google profile (categories, hours, description, posts, menu names), saved when the profile is changed.
- **Data:** `settings/gbiz_live` (getDoc, 10 min).
- **Use:** None (new).
- **Decision:** keep.

### 🔗 Google, Restaurant Guru & our pages (`gbLinksCard`, `ownLinks`)
- **Answers:** owner — one-tap links to every owner page (reviews, performance, edit profile, listings), "🔑 Our accounts", copy the customer review link.
- **Data:** constants in code; `acSheet` (accounts sheet).
- **Use:** Medium.
- **Problems:** an owner account address constant and a personal account name are in the public file (4208, 4214).
- **Decision:** keep; move account identities to `settings/accounts` (already exists) and read them at run time.

### 📰 Where Hayat is mentioned (`mentionsCard`)
- **Answers:** owner — news / web mentions saved over time; "Look for new" (Worker `/mentions`), manual paste, search shortcuts.
- **Data:** `settings/mentions` (**write**), `localStorage hayat-mnseen`.
- **Use:** Low.
- **Decision:** keep.

### 📣 Share links · counted (`goCard`)
- **Answers:** owner — copy a counted link (`go.html?to=…&from=…`) per platform × destination; taps per day and per link.
- **Data:** `golinks/{YYYY-MM}` (2 months).
- **Use:** Low.
- **Problems:** counts from the table card, review page and links page (`table_review`, `table_ta`, `links_*`) show raw keys because `GO_FROM` / `GO_TO` (4380) do not list them.
- **Decision:** keep; add those labels.

### 🔍 What people search near us (`sgCard`)
- **Answers:** owner — Google autocomplete for dish × town seeds, rivals in red, Hayat in green, new suggestions; "↻ Ask Google again".
- **Data:** `suggestqueries.google.com` (JSONP, from the phone), `search_sug/{day}` (15 days read; today **written** once).
- **Use:** Low.
- **Decision:** keep.

### 🔎 Where Hayat ranks on Google (`rkCard`)
- **Answers:** owner — Hayat's place per tracked search (town view), change since the previous check, "▶ Check all" (userscript tab chain), map on the town / where this phone is.
- **Data:** `rank_phone/{YYYY-MM}` (2 months; written by Busy Board / userscript), `localStorage hayat-rkpin`.
- **Use:** Medium.
- **Decision:** keep.

### 👀 Who Google shows (`rkShareCard`)
- **Answers:** owner — share of result lists where each place is top 3 / top 8, by search group.
- **Data:** `rank_phone` (last 14 days).
- **Use:** None.
- **Problems:** fallback group `RK_GRP[3]` is "Fish searches", not "Everything" (4106).
- **Decision:** fold under `rkCard`; fix the fallback index.

### 🔎 Where Hayat stands on Google (`gbRankCard`)
- **Answers:** owner — Places API rank from three spots (needs the Worker's `PLACES_KEY`).
- **Data:** `gbiz_rank/{YYYY-MM}` (2 months, re-read every 10 min), `settings/gbiz_health`.
- **Use:** None.
- **Problems:** the key is not set, so the card is normally empty (`return ''`) while still reading two docs; dead `if(0)` setup block (4008).
- **Decision:** hide until data exists; delete the dead block.

### 📱 Instagram (`instaCard`, `igStudyHtml`)
- **Where:** Around › Instagram section (also What moved sales).
- **Answers:** owner — followers, weekly reach vs sales, posts that reached far and whether sales moved.
- **Data:** `settings/insta_cfg.url` (**write** on Save), `settings/insta` (filled by the Instagram Worker via `instaPull`).
- **States:** not connected → URL box; reading.
- **Use:** Low.
- **Decision:** keep here only.

---

## Around › 📈 Busyness history (TAB `busyh`, `AR.hist`, wrapped by the BX module 11971)

- **Cards:** explainer (`bhHead`), 🏆 Busiest places (`bhRank`: kind / area / lunch-evening chips, tap = detail grid), 🏘 Towns, week by week (`bhAreas`), ⚔️ They were busy, we were not (`bhRivals`), 🗓 How much is saved (`bhCover`), 🗺 Heat map by hour (`bxHeat`), 🔮 Busyness forecast (`bxFc`), 🏪 What's near busy spots (`bxNear`).
- **Data:** `crowd_hist` (whole collection, `CHA`), `settings/place_pins` (read), OSM Overpass on tap (`nearFetch`, cached in `localStorage hayat-near1`), pins cache `hayat-pins1`, INDEX hours.
- **Cost:** `bhAll` over every reading (memo by key); Overpass only on tap.
- **Use:** None (page added 20 Dec, no records yet).
- **Problems:** `pinFind` (Nominatim lookup, 11820) is never called; the BX decorator also calls `ijWire` (11985), so the Cancellations page's `rdCard` chips only wire because Around's `AR.wire` runs on every render — a hidden coupling.
- **Decision:** keep; judge in January; delete `pinFind`; call `ijWire` from the main wiring list.

---

## More › Pages

### Bills (TAB `bills`, `bills()`)
- **Answers:** owner — every bill of the day: filters (type incl. pre-orders, status, waiter, section, sort), search, where / table / KOT / waiter / times / items / edits; downloads (Day JSON, Bills / Items / Payments / Purchases / Month CSV).
- **Data:** DOC records; `BF`, `Q`; `BILLTXT` search cache.
- **States:** phones (< 900 px at render time) = cards, laptops = table; not resized live.
- **Use:** Low.
- **Problems:** shares the global search `Q` and the `#q` id with `payments()`; not in `NODOC_OK` (fine — needs bills).
- **Decision:** keep.

### ❌ Cancellations (TAB `voids`; period = PTAB `voids`)
Page Use Low.

#### Cancellations & removals (`cxCard`, `cxData`)
- **Answers:** owner — ₹ removed per day, bills that vanished (no other bill took the order), gone-then-re-billed, joined; a tree per waiter / cashier with every removal (before bill / after bill printed / after paid, tap = bill); by reason, dish, hour; "worth a look" flags; picture export.
- **Data:** day docs of 7 / 28 / 56 days (`CXN`, `hayat-cxn`) or the period.
- **Use:** None in 14 days.
- **Decision:** keep (the page's core).

#### 🚩 Unusual activity score (`rdCard`, `ijLoad`)
- **Answers:** owner — per waiter / cashier per day, a 0–100 "how unusual" score made by the shop PC, with a 14-day mini trend.
- **Data:** `settings/risk_daily` (shop PC `insights_job.py`, read every 30 min).
- **States:** "waiting for the shop PC" until the job runs.
- **Use:** None.
- **Problems:** its date chips are wired by `ijWire`, which is only called from Around's wrapped `AR.wire` (11985).
- **Decision:** keep; fix the wiring.

#### 🛡 Fraud & unusual watch (`riskCard`)
- **Answers:** owner — missing bill numbers, edits after printing, big discounts / voids, cash share per cashier, staff food, cash-book short days.
- **Data:** day docs (This day / 7 / 28 / 90, `hayat-rsk`), `cbRow`.
- **Use:** None.
- **Problems:** "Cash book short" uses `cbRow`'s own maths (10379), not the balance sheet's `balChain`, so it can disagree with Cash & bank; per-person table repeats `cxCard`'s tree and `rdCard`.
- **Decision:** fold under `cxCard`; switch to `balChain`.

### 👥 Customers (TAB `cust`, `custPage`, `custBuild`)
- **Cards:** Customers we can recognise (KPIs), ⭐ All customers (search, seen / paid / sort chips, portfolio sheet), customer mix by name (`cmCard`), 🔁 Win back, 📞 Repeat callers, 👔 Staff & riders, not customers.
- **Data:** hayat-phones `/owner/bank` (UPI sender names), `/owner/callers` (120 days); day docs for bill links; `localStorage hayat-custlink`, `hayat-custtag`, `hayat-cust-sort`.
- **States:** no token → hint; reading; phone vs laptop tables.
- **Use:** Medium (`custPage`), Low (`cmCard`).
- **Problems:** every card shares `data-ck="custPage"` (5854), so usage / Arrange cannot tell them apart; `cmCard` (5836–5840) classifies customers by religion guessed from their names — sensitive personal data, not needed for any decision; not in `NODOC_OK` though it needs no day log.
- **Decision:** keep; give each card its own `data-ck`; **remove `cmCard`**; add `cust` to `NODOC_OK`.

### 📦 Pre-orders & catering (TAB `pre`, `prePage`, `preHist`, `preFc`)
- **Cards:** Pre-orders & catering (today / 30 / 90 days / usual size), 🔮 Next 7 days, 📅 When they come, 🗓 Month by month, 🧾 Every pre-order (tap = that day's bills filtered to pre-orders).
- **Data:** `settings/ohours` (OHS `lg`), `settings/large_orders` (LARGE), the code's seed list, today's day log.
- **Use:** Low.
- **Problems:** every card shares `data-ck="prePage"` (5745); not in `NODOC_OK`.
- **Decision:** keep; per-card `data-ck`; add to `NODOC_OK`.

### ▶ Replay the day (`openReplay`, `rpPaint`, `recStart`)
- **Where:** More › Pages (day); also Similar days "▶ Play".
- **Answers:** owner — the day (and up to 4 compared days) on one clock: Floor (isometric people), Running total, By hour, Tables, KOTs & bills, Bills paid; speed; live; save as GIF / WhatsApp MP4.
- **Data:** day docs (`rpDoc`), `vm_meta/floor`, forecast for today.
- **Use:** n.a. (overlay, no page key).
- **Decision:** keep.

### 🍽 Tables now / 🧾 New orders (`tblView`, `ordView`)
- **Where:** More › Pages and the top bar icons (shown only when active).
- **Answers:** owner — every hall's tables + open counter / delivery tokens; the last-order boxes + bills of the last hour.
- **Use:** n.a.
- **Decision:** keep (covered in detail by the Live inventory).

### 🍳 Kitchen app
- **Where:** More › Other apps ↗ (`kitchen.html#/o`, new tab).
- **Problems:** the v601 embedded version (`kitchenEmbed` / `kitVis` / `KIT`, 9755–9759; `kitchen` in `NODOC_OK`) is unreachable — no button sets `TAB='kitchen'`.
- **Decision:** keep the link; delete the embed code.

---

## owner-ux.js (usage + Arrange) for this area

- `FIXB` (157) pins the Spends order — fine; Cash & bank and Around have no fixed order, so auto-order may shuffle the balance sheet below the bank card once scores grow.
- `PAGES` (38–42) lacks `d/around`, `d/busyh`, `d/cust`, `d/pre`, `d/voids`, `d/gbiz`; `NAMES` (25–36) lacks `spTop`, `spDayCard`, `spCheckCard`, `vndCard`, `sddCard`, `spHistCard`, `spAheadCard`, `spendFcCard`, `balSheet`, `gapsCard`, `bankCard`, `balFwd`, `cbCard`, `moneyNowCard`, `vndStrip`, `arBar`, `arMap`, … — "📊 What I look at" shows raw keys for them.
- Still says "Voids" / "Period · Voids" (renamed Cancellations in v471).
- **Decision:** add the names and pages; give Cash & bank a fixed order (moneyNow, balSheet, gapsCard, bankCard, balFwd).

---

## Pages nobody opens (None band) — and what to do without losing anything

| Page | Why it is not opened | Do this (nothing is deleted from the data) |
|---|---|---|
| Insights › Patterns (`patterns`) | behind "⋯ more"; heat map duplicates Sales' hour map | keep the page; put a one-line "busiest hours this week" link on Sales; fold its 6 secondary cards |
| Insights › Price & trend (`price`) | one-off question (price change) | keep; open it from the Dishes › Menu profit page ("try a price") |
| Insights › Compare (`cmp`) | Sales already has "Compare with" | fold into Similar days as "any day" |
| Insights › Calendar (`cal`) | edited rarely, but feeds the forecast | keep; reach it from Live › Coming up ("add / fix a date") |
| Insights › Traffic (`traffic`) | Around has Roads | merge into Around › Roads (fold with both histories) |
| Insights › Ask Gemini (`ai`) | needs a Worker secret; rarely needed | keep behind "⋯ more" |
| Trends (`trend` → Dishes & trends) | forwarded | keep forwarding; fold Trends shut on Dishes & trends |
| Why we grew (`growth` → What moved sales) | forwarded | keep forwarding |
| Week / month Money (`p/money`) | different cards from the day page | rebuild on the day page's cards (same names, fixed range) |
| Week / month Cash (`p/cash`) | the day page covers it | keep (3 cards, cheap) |
| Busyness history (`busyh`) | new (20 Dec) | keep; judge in January |
| Competitors (`comp`), Google & Insta (`gbiz`) | no button reaches them | move the 2–3 unique Google cards to Around; retire both pages |
| Kitchen embed (`kitchen`) | replaced by a link | delete the embed code |

---

## Free social / engagement items — already built vs missing

**Already built (free, no paid API):**
- Google owner links + review link copy (`gbLinksCard`); what is live on the profile (`gbLiveCard`, `settings/gbiz_live`).
- Where Hayat ranks for tracked searches (`rkCard`, Busy Board / userscript into `rank_phone`) and who Google shows (`rkShareCard`).
- What people search near us (`sgCard`, Google autocomplete).
- Mentions finder (`mentionsCard`, Worker `/mentions` + manual paste).
- Counted share links (`go.html` → `golinks`, `goCard`), the public links page (`links.html` + `links.json`), the review page and table card (`review.html`, `go.html?to=review|ta`).
- Busyness of nearby places (Busy Board → `crowd_hist`, Around + Busyness history).
- Instagram reach vs sales (`instaCard`) — built, but only works once the Instagram Worker URL is saved (`settings/insta_cfg`).
- Telegram alerts (More › Settings) and the WhatsApp bot Worker (`cloudflare/whatsapp`, not surfaced in the owner app).

**Built but hidden or dead:**
- Review QR + weekly review count / rating log (`gbRevCard`), weekly Google jobs checklist (`gbTodoCard`), Google post drafts (`gbPostCard`) — only on the orphaned `gbiz` page.
- WhatsApp Status poster maker (`stStatusCard`, `wstShare`, state `hayat-wast`) — never rendered. WhatsApp Status has **no API**; the maker (image + caption, one manual tap to post) is the only route.
- Customer numbers → phone contacts (`gbContCard`) — little value: VMENU bills carry no phone numbers.

**Missing (free options):**
- A WhatsApp bot health line in the owner app (`settings/wa_health` exists, nothing reads it).
- Review-count trend next to sales without typing (Google gives no free review API; the weekly manual log is the free route — needs `gbRevCard` back).
- Tripadvisor / Justdial / Facebook / YouTube activity: only links; no counts (none of them offer a free read API) — `golinks` counts from our own links are the measurable part.
- Instagram post planner tied to Pushes (`pushCard` already logs a reel / status as a push; no reminder or calendar view).

**Decision:** move Reviews + This week to Around › Google, re-wire the WhatsApp Status maker into the Instagram section (or Pushes), and add a one-line WhatsApp bot status card; leave paid APIs (Places, Business Profile) switched off.
