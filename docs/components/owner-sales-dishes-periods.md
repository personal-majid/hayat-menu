# Owner app — Sales, Dishes and Week / Month / Range views

Component inventory of `owner.html` (+ `owner-ux.js`) for three areas of the owner app:
the **Sales** tab (`TAB='sales'`), the **Dishes** tab (`TAB='items'`) and the **period views**
(`MODE='period'`: week, month, custom range; `PTAB` overview / items / money / cash / people / voids).

- Line numbers are `owner.html:<line>` at commit `1cf9629` (v684). Another session had uncommitted
  v685 edits in the working copy while this was written (a one-line "needs" strip, `needsLine`, above the
  Sales top box); those are not covered here and shift later line numbers by ~80.
- Usage bands (High / Medium / Low / None) come from the owner_ux usage summary, last 14 days.
  "n.a." = no usage key (no `data-ck`, or added in the last days).
- Behaviour only. No business figures, names or identifiers.

---

## Summary

**What the area is for.** Sales answers "how is today going, against what, and where will it end";
Dishes answers "what sold, which dishes are moving, what do they earn"; the period views answer the
same for a week, a month or any span, plus money in vs out. All three read the same day logs
(`vm_daylog/{day}`), the day index (`vm_meta/days` → `INDEX`), the order-time hour history
(`settings/ohours` → `OHS`) and the month snapshots (`vm_months/{YYYY-MM}`).

**The 5 most important components** (by use and by what they answer)

1. **Top box** (`todayBox`) — the day's customer sales by channel, paid / unpaid, vs usual, and the forecast row. High.
2. **Biggest bills** (`bigBills` / `bigBillsCard`) — the 5 biggest customer bills of the day. High.
3. **Sales by hour** (`hourly`) — bars by order hour with the usual line, forecast, unpaid stack, roads. Medium (most-tapped card historically).
4. **Running total** (`rtSwitch` → `runLine` / `chRun`) — the day as one line vs usual and forecast. Medium.
5. **Sales trend** (`stCard`) — day bars for the month with trend, catering band and month projection. Medium, but sits inside a shut fold on the current card order.

On Dishes: **Dishes by group** (`catCard`, Medium) and **Top dishes** (`topItems`, Medium).
Period views: overall Low/None in the last 14 days.

**Top problems** (details in the entries and the last two sections)

1. **Two shut folds still do all their work.** `moreG()` receives finished HTML, so every card in
   "More sales cards" (15 cards) and "🔮 Forecasts" is built on every Sales draw, and `stCard`,
   `svsCard`, `dgMini` inside the shut fold start day-log downloads (`owner.html:9509`, `9511`, `8934`, `10350`, `9274`).
2. **Too many yardsticks and "vs usual" numbers.** The top-box pill/strip, the "Compare with" dropdown in
   two charts, a checkbox for the same switch, the Why sheet's own chips, and the Dishes cards'
   own fixed yardsticks (`watchCard` has its own setting) can disagree (`10149`, `2784`, `9844`, `1868`, `10181`).
3. **"What to notice" says "vs the last 4 <weekday>s" while its numbers follow the Compare-with choice**
   (default: the morning forecast) (`owner.html:3714`, `3657-3662`).
4. **Several different forecasts of the same thing**: by-closing range (`fcRange`) vs the running-total band
   (`scnMult`); Tomorrow tab (`fcModel`) vs "Tomorrow usual" tile in the day picture (average of 4 weekdays);
   `trendCard`'s own 14-day projection vs `stCard` / Next 7 days (`3630`, `1292`, `10532`, `10478`).
5. **Cash shown three times on Sales and again on Cash & bank**: `inHandCard` and `cashNowCard` show the
   same `cashNowCalc` total; `cbCard(false)` and the compact `gapsCard` duplicate Cash & bank cards (`7822`, `3390`, `10334`, `7675`).
6. **Displayed order ≠ markup order on Sales.** `owner-ux.js:152` FIX has no entry for `inHandCard`,
   `spTodayStrip`, `peakCard`, so they drop below Payment gaps although the markup puts In hand first;
   FIX still lists `voids`, `cxCard`, `riskCard` that left Sales.
7. **Stale catering wording**: "bills over ₹4,000 … left out of averages and the forecast" in `lgCard` and
   `lgPeriod` while `PRE` is 5,000 plus a bulk rule and the forecast now counts catering partly (`2919`, `9093`, `9101`, `2808`).
8. **Dead code built on every render**: `cmp2` chips in the top box (`1261-1263`); four period cards
   (`byDay`, `sve`, `voidCard`, `payCard`) built and never shown (`8535-8545`); the old merge page's two
   full `dlAgg` runs before routing to the new Groups & costs page (`10088-10108`); `CMP_OPTS` (`2751`);
   the "+N more" in `bigBills` after `slice(0,5)` (`2241`).
9. **`trends()` ignores the chosen period** (always the last 30 index days) and its "Month by month"
   duplicates `ssMonths`; both use VMENU paid-out only while the Spends page uses the best of all sources (`8612`, `8629`, `3296`, `8171`).
10. **Dishes › Day is very long on a phone** (≈13,000 px noted in v586) and opening it starts loads of up
    to 56 + 28 + 14 day logs (`steadyCard`, `watchCard`, `periodTop`, `varCard`); `itemsOf(recs())` runs three times per draw (`10140`, `3806`).

**Component table**

| Component | Use | Decision |
|---|---|---|
| Sales page shell / order rules | High | keep; fix FIX list |
| Morning screen (`dayStart`) on Sales | Medium | keep (shared with Live) |
| Loading card | Low | keep |
| Stale-feed bar (`staleBar`) | n.a. | keep (shared) |
| Top box (`todayBox`) | High | keep; drop dead `cmp2` |
| Compare strip (`cmpStrip`) | n.a. (part of top box) | keep as the ONE yardstick control |
| Why sheet (`whySheet`) | n.a. | keep; drop its own chips |
| Forecast tiles + sheets (`fcSheet`, `fcxSheet`) | n.a. | keep |
| Speed rows (`tbMomentum`) | n.a. | keep (folded) |
| Dine lunch/dinner + add-ons rows | n.a. | keep |
| ⚙ forecast settings / traffic hint | n.a. | keep |
| CLASSIC top extras (`bigBills` strip, `fcCheck`, `avgStrip`, More numbers) | Medium | keep while classic is used |
| Sales by hour (`hourly`) | Medium | keep |
| ₹ / Bills switch (`HV`, `billsCard`) | Low | keep |
| Compare-with dropdown (`cmpChips`) | n.a. | merge into top-box strip |
| Takeaway lines (`cmpLine`, `takeHour`) | n.a. | merge into one line |
| Still expected today (`hPend`) | n.a. | merge into top-box forecast tile |
| Roads strip (`roadStrip`) | n.a. | keep |
| Day-by-day sheet (`hweekSheet`) | n.a. | keep |
| Hour detail (`hourCompare`) | n.a. | keep |
| Time slider (⏱) | n.a. | keep |
| Spent today strip (`spTodayStrip`) | None | move to the needs line / Spends |
| Running total (`runLine`) | Medium | keep; use `fcRange` band |
| Running total by channel (`chRun`) | Low | keep as switch |
| When CO / Delivery peaks (`peakCard`) | Low | move to Insights › Patterns |
| What to notice (`noticeCard`) | Medium | keep; fix label; absorb `dayMatrix` |
| Biggest bills (`bigBillsCard`) | High | keep |
| Trending (`trendNow`) | Medium | keep; absorb `varCard` |
| Cash & GPay right now (`cashNowCard`) | Low | move to Cash & bank |
| Payment gaps, compact (`gapsCard(1)`) | None | move to Cash & bank |
| In hand now (`inHandCard`) | None | merge into `cashNowCard` |
| 🔮 Forecasts fold (`fcFold`) | n.a. (new) | keep; build on open |
| Outlook tabs (`outlook`: today / tomorrow / days like today) | Low | keep in fold |
| Forecast check (`fcCheck`) | Medium | keep in fold |
| Next 7 days (`next7Card`) | n.a. | keep in fold |
| More sales cards fold (`salesMore`) | None | keep; build on open; prune |
| Sales trend (`stCard`) | Medium | move back to the main grid |
| Hours map (`hourMap`) | Medium | move to Insights › Patterns |
| Every day (`trendCard`) | Low | merge into `stCard` |
| Sales vs spends (`svsCard`) | Low | merge into period `ssCard` / Spends |
| Cash book (`cbCard(false)`) | Low | remove from Sales (on Cash & bank) |
| Categories today (`dgMini`) | Low | merge into Dishes `catCard` |
| Day in one picture (`sumCard`) | Low | keep; tomorrow tile from `fcModel` |
| Discounts (`discounts`) | Low | keep in fold |
| Lunch and evening (`dayMatrix`) | Low | merge into `noticeCard` |
| Breakdowns (`breakdown`) | None | fold; drop "By waiter" block |
| Bill times (`closures`) | None | keep in fold |
| Waiters (`waiters`) | None | keep in fold; absorb `upsell` |
| Upselling (`upsell`) | None | merge into `waiters` |
| Tables (`tables`) | None | keep in fold |
| More numbers (`kpis('more')`, fold `kpi2`) | Medium | flatten (fold inside a fold) |
| CLASSIC: Pushes (`pushCard`) | Low | remove from classic Sales |
| CLASSIC: Pace (`pace`) | None | remove |
| CLASSIC: More breakdowns fold (`sales`) | Low | keep while classic is used |
| Layout foot (`layoutFoot`) | n.a. | keep |
| Dishes page shell + sub-tabs (`itemsPage`) | Medium | keep; shorten Day |
| Dish finder (`dfBar`) | n.a. | keep; fix focus risk |
| Tracked dishes (`watchCard`) | Low | keep; use the app yardstick |
| Unusual dishes (`varCard`) | Low | merge into Trending |
| Plates per dish · next 7 days (`dfCard`) | None | keep as the one dish forecast |
| Steady or unpredictable (`steadyCard`) | Low | fold |
| Raw material used (`consumeCard`) | Low | move to Spends (already there) |
| Top dishes this week / month (`periodTop`) | None | merge into Analyse |
| Top dishes (`topItems`) | Medium | keep |
| Dishes by group (`catCard`) | Medium | keep |
| Food cost (`fcostCard`) | Low | fold |
| Juice counter (`juiceCard`) | None | fold / hide |
| Range row (`rgBar`) | n.a. | keep |
| Analyse (`labPage`) | Low | keep |
| By channel (`chPage`) | None | merge into Analyse as a channel filter |
| Menu profit (`profitPage`) | Low | keep |
| Big bills (`bbPage`) | Low | keep (home for big-bill analysis) |
| Groups & costs (`mergePage` → `dbPage`) | Low | keep; delete old merge path |
| Period shell (`period`, date bar) | Low | keep; delete dead cards |
| Averages strip (`perAvg`) | n.a. | keep |
| Period KPI row + More numbers (`pkpi2`) | Low | keep |
| Period: Sales trend (`stCard`) | None | keep |
| Period: Sales vs spend (`ssCard`) | None | keep (home for sales vs spend) |
| Period: Lunch and evening by channel (`pmCard`) | None | keep; fix load coupling |
| Period: Week on week (`weekCard`) | None | keep |
| Period: By type / By section minis | None | merge into `pmCard` / fold |
| Period: Large orders (`lgPeriod`) | None | keep; fix wording |
| Period: Month by month (`trends('months')`) | None | merge with `ssMonths` |
| Period fold `pover2` | None | keep; build on open |
| Period: Sales by day (`pdCard` + `pdTable`) | None | keep in fold |
| Period: Sales vs spend month by month (`ssMonths`) | None | merge into Month by month |
| Period: hourly avg day, bill times (detail only) | None | keep in fold |
| Period: Slow hours (`slowSlots`) | None | keep in fold |
| Period: Week of month × weekday (`womMatrix`) | None | merge with "Weeks of the month" |
| Period: Pre-bookings & large orders (`lgCard`) | None | remove (duplicate of `lgPeriod`) |
| Period: trends rest (`trends('rest')`) | None | rebuild to follow the period |
| Period Dishes tab (`items`, `fcostCard`, `juiceCard`, `chickenCard`) | None | keep top dishes; fold the rest |
| Period People tab | None | keep |
| Period Spends tab (money cards) | None | keep (see Money inventory) |
| Period Cash & bank tab | None | keep |
| Period Cancellations tab (`cxCard(RNG)`) | n.a. | keep |
| Simple view (Today / Dishes) | n.a. | keep |

---

## How these pages are built (read this first)

- `render()` (`owner.html:9750`) groups redraws: a user event draws at once (`renderNow`), anything else at most
  every 0.4 s (1.2 s during boot). `renderNow` resets `FC_MEMO` (so `fcToday()` is computed once per draw).
- `render0()` (`9779-9864`): Sales = `kpis()` (top part) + `pgHead()` + a `.grid` of cards + the Forecasts fold +
  "More sales cards" fold + `layoutFoot()`; CLASSIC has its own markup line (`9794`). Dishes = `itemsPage()`
  (the final `else`). Period = `period()` (`8514`).
- `SAFE(fn,name)` (`9767`) catches a throwing card (shows "⚠ This card could not draw") and `ckTag` (`9766`)
  writes `data-ck="<name>"` on the **first** element only. Functions that return several cards (`breakdown`,
  period `mini` cards, `trends`) leave the later ones untagged; their usage shows up as `h:<heading>` keys.
- `moreG(key,title,what,html,shut)` (`9511`) wraps already-built HTML in `<details>`; `shut=1` folds start
  closed (open state in localStorage `hayat-more`). The HTML is built whether or not the fold is open.
- Card order on screen is CSS `order` set by `owner-ux.js` `apply()` (`owner-ux.js:140-160`): hand order
  (Arrange, `hayat-layout`) or once-a-day auto order by use (`hayat-autoord`, scores from `owner_ux`), then on
  Sales the fixed `FIX` map (`owner-ux.js:152`) overrides: hourly −30, runLine/chRun −20, noticeCard −18,
  bigBills −17, trendNow −15, cashNowCard −13, gapsCard −12, then the fold cards. Cards not in FIX get 1000+i.
- Layouts: **current** (default), **CLASSIC** = the "old card order" (`hayat-classic`, per device), **simple view**
  (`hayat-view=simple`, partners/family). Usage keys do not tell layouts apart; `avgStrip` / top-box `fcCheck`
  usage (classic-only places) shows at least one device runs CLASSIC.
- Laptop ≥ 1100 px: `body.pgday` makes the Sales grid two columns; `.wide` cards span the row (v418).
- Usage keys: `d/sales|<ck>`, `d/items|<ck>`, `p/<PTAB>|<ck>`, folds `mg:<key>`.

---

## Sales tab (`TAB='sales'`, day view)

### Sales page shell (`render0`, `pgHead`)
- **Where:** Owner › bottom bar Sales (day). Current: `owner.html:9795`; CLASSIC: `9794`; simple view: `simpleMain` Today (`1320-1325`).
- **Answers:** how today (or the shown day) is selling — owner.
- **Data:** `vm_daylog/{day}` (`DOC`, live listener for today), `INDEX`, `OHS`, `YDOC` (yesterday's log).
- **How:** top part `kpis()` (`1345`), page head `pgHead()` (`9403`, "Sales · <day> · live" + "🔍 Similar days"), then the grid.
- **States:** no log for today → morning screen `dayStart()`; past day without log → "No day log for …"; loading → "Loading today's sales…".
- **Cost:** one listener on today's log; every card below adds its own.
- **Use:** High (page).
- **Problems:** the v577 comment "top box + 7 cards" (`9506-9508`) is out of date (10 cards now); markup order and displayed order differ (see FIX, `owner-ux.js:152`).
- **Decision:** keep — fix the FIX list and the comment so the code says what the screen shows.

### Morning screen (`dayStart`, `dsOpen`)
- **Where:** Sales (and Live) for today before the first bill (`9787`); also Dishes before the first bill.
- **Answers:** today's outlook, yesterday / last open day, week and month so far, shortcuts — owner.
- **Data:** `INDEX`, `fcModel`, `preFor` (`vm_prebook`), `OHS`; no day-log reads.
- **How:** `dayStart()` `9689-9708`, wiring `wireDayStart()`; `dayUsual()` for "vs usual".
- **States:** amber warning when past the usual first-bill hour + 1 h with nothing in.
- **Cost:** cheap (index only) plus the first `fcBacktest()` if not yet run.
- **Use:** Medium ("today's outlook", "so far", "yesterday …", "analysis" headings).
- **Problems:** usage splits into one key per date heading (`h:yesterday <day>`), so its use is hard to read.
- **Decision:** keep — documented in the Live inventory; give its cards fixed `data-ck` names.

### Loading card
- **Where:** Sales / Live before today's first snapshot (`9785`).
- **Answers:** "today's bills are coming" — owner. **Data:** `DOCWAIT`, `DOCSLOW`; "↻ Try again" re-runs `watchDay()`.
- **How:** static card with app version. **States:** after 10 s → "Still waiting for the database".
- **Cost:** none. **Use:** Low. **Problems:** none. **Decision:** keep.

### Stale-feed bar (`staleBar`)
- **Where:** first line of the top part on Sales and Live (`kpis`, `1356-1357`), simple Today.
- **Answers:** "is the shop PC still sending?" — owner. **Data:** `DOC.updatedAt`, `vm_meta/health` (`pcPulse`).
- **How:** `staleBar()` `2466-2471`; calm green line when the PC checks in, red when silent.
- **States:** open hours only. **Cost:** cheap. **Use:** n.a. (no `data-ck`).
- **Problems:** being replaced by the v685 needs line in progress. **Decision:** keep (Live inventory owns it).

### Top box (`todayBox`)
- **Where:** top of Sales (current, CLASSIC, simple Today); Live shows `liveStrip` instead.
- **Answers:** customer sales so far by channel (Dine / CO / Delivery / Pre-order·catering / Staff apart), paid vs unpaid vs late payments, bills, average bill, % vs the chosen usual, forecast to closing — owner.
- **Data:** `DOC.records` (`recs()`), `INDEX`, `OHS`, `YDOC`, `FCL` (`vm_forecast/{day}` lock), `vm_forecast` collection (range), pre-bookings (`preToday`), `settings/fc_mods`; localStorage `hayat-tbmo`, `hayat-cmpsel`.
- **How:** `todayBox()` `1249-1298`: rows per kind; `usualByNow()` (`1225`) for the pill; `cmpStrip()`; `tbMomentum()` for speed rows; forecast row from `fcToday()` + `preToday()`, likely range `fcRange()` (`2054`), bills via `abRef()` + `chRestH()`.
- **States:** live = forecast row (or a one-line "🏁 Day closing" when < ₹300 is left); past day = vs `dayUsual(DAY)`, no Unpaid column when nothing is unpaid; no forecast → "needs a few more past days".
- **Cost:** per draw: `recs()` filters ×6, `cmpStrip` (9 yardsticks, incl. `simDays`), `tbMomentum` (needs the compared days' logs: `dgLoad` if missing), `fcRange` → `fcRecLoad` (`getDocs` of all `vm_forecast`, every 30 min).
- **Use:** High.
- **Problems:** `cmp2` chips are computed and never shown (`owner.html:1261-1263`, also two `byNowDay` calls); the forecast row repeats in `hPend`, `runLine` key and the Forecasts fold title; on a 390 px phone the 5-column table plus sub-rows is long.
- **Decision:** keep — delete `cmp2`; keep it as the single answer for "so far" and "by closing".

### Compare strip (`cmpStrip`, "change ▾")
- **Where:** inside the top box verdict line (`1297`).
- **Answers:** today by now against every yardstick (forecast, last same day, avg 4 / 8 same days, previous day, last 7 / 28 days, weekdays/weekend, 2 similar days); tap sets the one the charts use — owner.
- **Data:** `INDEX` hours, `FCL`/`fcModel`, `simDays()`; writes localStorage `hayat-cmpsel`, `hayat-ov`; "📌 keep this pick on every phone" writes `settings/owner_prefs.cmp`.
- **How:** `cmpStrip()` `10149-10158` over `CMPS` (`10148`) with `weekdayAvgK()` (`2753`).
- **States:** shows only a "−₹X · change ▾" pill when the verdict line already states the same comparison.
- **Cost:** 9 × `weekdayAvgK` (INDEX filter + sort each) + `simDays()` (not memoised) every draw.
- **Use:** n.a. (inside top box).
- **Problems:** three option lists for the same choice with different labels: `CMPS` (`10148`), `CMP_CH` (`2783`), unused `CMP_OPTS` (`2751`); the Why sheet has a fourth set (`1868`).
- **Decision:** keep — make it the one yardstick control; delete `CMP_OPTS`; one label list.

### Why sheet (`whySheet`, "Why? ›")
- **Where:** tap the top-box verdict pill (`data-why`).
- **Answers:** why today is above/below the usual: step charts by time block and channel, each compared day, school/holiday context, dishes — owner.
- **Data:** `dgDay` of the compared days (loads missing ones and redraws itself, up to 10 tries), `calEffects`, weather, traffic, fx; localStorage `hayat-whyc`.
- **How:** `whySheet()` `1866-1927` on `whyData()`.
- **States:** live = by this minute; past = whole day; 🖼 picture export.
- **Cost:** up to 8 day logs on first open; `calEffects` loop over all days.
- **Use:** n.a. (sheet).
- **Problems:** its own "Compare with" chips (`WHYC`, `1829`, `1868`) can differ from the top box it explains.
- **Decision:** keep — default to the top-box choice and drop its chips (or show the choice read-only).

### Forecast tiles and their sheets (`#fcTile` → `fcSheet`; `.fcx` → `fcxSheet`)
- **Where:** top box right column, today only (`1283-1293`).
- **Answers:** by closing (with likely range), bills by closing by channel, average bill, next 60 minutes — owner.
- **Data:** `fcToday()`, `fcRange()`, `chRestH()` (last 4 same weekdays' logs), `abRef()` (INDEX).
- **How:** tiles inline in `todayBox`; sheets `fcSheet()` `7158-7178` (why this number, adjust), `fcxSheet(kind)` `1946-1979`.
- **States:** after closing the row collapses to "🏁 Day closing … vs the morning forecast".
- **Cost:** `chRestH` may trigger `dgLoad` of 4 days. **Use:** n.a. (inside top box).
- **Problems:** the same closing number appears in `hPend` ("by closing"), the running-total key and the fold title, with a different likely range in `runLine` (see Duplicates).
- **Decision:** keep — this is the home of "how will today end".

### Speed rows (`tbMomentum`, "▾ speeding up or slowing?")
- **Where:** top box, under each channel row, live only, folded by default (`hayat-tbmo`).
- **Answers:** last 60 min per channel vs the same minutes on the compared days — owner.
- **Data:** compared days' `dgDay` (`dgLoad` if missing). **How:** `tbMomentum()` `1235-1240`.
- **States:** "quiet hour" when usual < ₹300. **Cost:** dgDay on 4–8 days. **Use:** n.a.
- **Problems:** none beyond the shared yardstick. **Decision:** keep (folded).

### Dine lunch / dinner row and add-ons row
- **Where:** top box, under Dine (`sesRow`, `aoRow`, `1272-1280`).
- **Answers:** dine-in lunch (before 4 pm) vs dinner money and bills vs usual; first-order vs add-on money — owner.
- **Data:** `recs()`, `tbMomentum().ses`. **How:** inline in `todayBox`. **Cost:** cheap.
- **Use:** n.a. **Problems:** same lunch/evening split is shown again in `noticeCard`, `dayMatrix`, `sumCard`.
- **Decision:** keep — this is the day's home for dine lunch/dinner.

### ⚙ Forecast settings and traffic hint (`fcGear` → `scnBar`, `trfHint`)
- **Where:** under the top box, today only (`1356-1357`).
- **Answers:** outlook (pessimistic/neutral/optimistic), closing time, pre-booking, nudges; "roads busier than usual" — owner.
- **Data:** `settings/shophours`, `settings/fc_mods`, `vm_prebook`, traffic readings. **How:** `scnBar()` `7095`, `trfHint()` `7090`.
- **Cost:** cheap. **Use:** n.a. **Problems:** none here. **Decision:** keep (Live/forecast inventory).

### CLASSIC top extras (`bigBills` strip, `fcCheck`, `kpis('more')`)
- **Where:** CLASSIC only: top part of Sales (`1355-1356`).
- **Answers:** biggest bills, the locked forecasts, average a day (week, month, 30 days, 4 same weekdays, with spends a day) and "More numbers" (seats / tables busy, table time, cash · card, paid out) — owner.
- **Data:** `recs()`, `FCL`, `INDEX`; fold `kpi2`. **How:** `avgStrip()` `9545-9556`, `kpis('more')` `1358-1364`.
- **States:** current layout: `avgStrip` not drawn; More numbers sits inside the shut "More sales cards" fold.
- **Cost:** cheap (index). **Use:** Medium (`avgStrip`, `fcCheck`, `mg:kpi2`).
- **Problems:** usage shows the classic order is still used on some device, so two layouts must be kept in step.
- **Decision:** keep while classic is used — then retire CLASSIC and keep `avgStrip` only as part of `perAvg`.

### Sales by hour (`hourly`, `data-ck hourly`)
- **Where:** Sales grid, first by FIX (current and CLASSIC); simple Today; period overview fold (average day, only after "Load hours…").
- **Answers:** money by the hour the bill was made: paid bars with a white line between bills, unpaid stacked, forecast still to come, the usual as a step line, yesterday marker, large orders as grey caps — owner.
- **Data:** `recs()`, `YDOC`, `INDEX` hours (yardstick), `fcToday()`, weather (`settings/weather`), traffic; localStorage `hayat-ov`, `hayat-cmpsel`, `hayat-hv`.
- **How:** `hourly()` `3720-3746` (+ wrapper `3751-3754` for the ₹ / Bills switch) → `hbars()` `2729-2747`; hours 12 pm–12 am fixed (`hfix`).
- **States:** live = now label above the plot + red now line; span (period) = average day, no switches; phone < 640 px drops neighbour labels.
- **Cost:** moderate per draw (hbucket, rparts per bill, weekdayAvg); no reads of its own.
- **Use:** Medium (most tapped card over all time).
- **Problems:** two controls for one switch: the "Compare with … nothing" option and the "avg" tick both set `OV.avg` (`2786`, `9844`); dense on a phone (switch, dropdown, days line, 2 takeaway lines, pending line, bars, ± row, roads, key, ticks, notes).
- **Decision:** keep — move the dropdown into the top-box strip and merge the takeaway lines to make it shorter.

### ₹ / Bills switch and Bills per hour (`HV`, `billsCard`)
- **Where:** chips under the Sales-by-hour title (current layout); CLASSIC shows `billsCard` as its own card.
- **Answers:** bills, guests (only when covers exist) and average bill per hour, today vs usual and forecast — owner.
- **Data:** `recs()`, `OHS` b/p/v, `fcToday()`, `abRef`. **How:** `billsCard()` `3588-3619`, swap in `3751-3754`.
- **Cost:** cheap. **Use:** Low.
- **Problems:** the swap is done by regex-stripping `billsCard`'s wrapper and `<h2>` (`3753`), fragile if its markup changes.
- **Decision:** keep — render the inner part from a function instead of string surgery.

### Compare-with dropdown (`cmpChips`)
- **Where:** top of Sales by hour and Running total (`2784-2786`).
- **Answers:** which "usual" the charts draw, and which days that is — owner.
- **Data:** `CMPSEL`, `OV.avg`; change handler `9112`. **Cost:** cheap. **Use:** n.a.
- **Problems:** the same state as the top-box strip, shown twice more; the "days" line repeats under each chart.
- **Decision:** merge into the top-box strip; charts keep a one-word label of the yardstick.

### Takeaway lines (`cmpLine`, `takeHour`)
- **Where:** under the dropdown in Sales by hour (`3745`).
- **Answers:** "Against X: today vs usual, lost most at …, won back at …" and "Last hour vs usual, best hour so far, rest of this + next hour" — owner.
- **Data:** INDEX hours, `takeData()` (`3657`) which needs `dgDay(DAY)`. **How:** `cmpLine()` `2787-2792`, `takeHour()` `3664-3672`.
- **Cost:** `takeData()` is recomputed by each caller (`takeHour`, `takeRun`, `noticeCard`) — 3× per draw, each recomputing today's `dgDay`.
- **Use:** n.a. **Problems:** two sentences on the same comparison; overlap with `noticeCard`.
- **Decision:** merge into one line; memoise `takeData` per draw.

### Still expected today (`hPend`)
- **Where:** Sales by hour, live day, before closing (`2685-2687`).
- **Answers:** forecast still to come today, this hour, after, and by closing — owner.
- **Data:** `fcToday()`. **Cost:** memo. **Use:** n.a.
- **Problems:** repeats the top box "By closing" tile one screen lower.
- **Decision:** merge into the top-box forecast tile (or keep only "in this hour").

### Roads strip (`roadStrip`)
- **Where:** inside Sales by hour, below the ± row (`3745`).
- **Answers:** extra minutes on the road per hour today vs usual, with forecast hours — owner.
- **Data:** `settings/trf_YYYY-MM` (traffic log), `traffic_fc/{day}` via the traffic loaders (`TRU`, `TRT`).
- **How:** `roadStrip(lo,hi)` `7010-7026`. **Cost:** cached traffic reads (1 h / 30 min).
- **Use:** n.a. **Problems:** traffic is kept out of the forecast (no measured link yet), but it sits inside the main sales chart.
- **Decision:** keep — the owner asked for it on this chart.

### Day-by-day sheet (`hweekSheet`, 📅)
- **Where:** 📅 in the Sales-by-hour and Running-total titles.
- **Answers:** each day's hour bars (or running total) on one scale: 1 week / 2 weeks / month / last 8 same weekdays / days like today, with now line, stats and today's forecast — owner.
- **Data:** `INDEX` hours, `fcToday()`, `simDays()`; localStorage `hayat-hw`. **How:** `hweekSheet()` `2692-2724`.
- **Cost:** index only; `simDays()` for the similar-days list. **Use:** n.a. (sheet).
- **Problems:** its "Expected close" is a fourth place that states the closing forecast.
- **Decision:** keep.

### Hour detail (`hourCompare`)
- **Where:** tap an hour bar in Sales by hour (sets `HSEL`), drawn inside the card (`4931-4944`).
- **Answers:** that hour vs forecast / yesterday / last same weekday / average, and the bills made in it — owner.
- **Data:** `recs()`, `INDEX`, `YDOC`. **Cost:** cheap. **Use:** n.a. **Problems:** none found. **Decision:** keep.

### Time slider (⏱, `SL`, `TCUT`)
- **Where:** ⏱ in the Sales-by-hour title; slider row lives in the dock (`slRow`, `9662`).
- **Answers:** the day as it stood at any minute (bills after the cut reopened) — owner.
- **Data:** `recs()` respects `cutTs()` (`1185`). **Cost:** a redraw per step. **Use:** n.a.
- **Problems:** closes when leaving Sales; note line "showing the day as of …" sits outside the grid (`9795`).
- **Decision:** keep.

### Spent today strip (`spTodayStrip`)
- **Where:** Sales grid (current), today only (`3497-3502`); shown below Payment gaps (not in FIX).
- **Answers:** spends saved in VMENU today, typed-not-saved, and GPay spends with no bank debit — owner.
- **Data:** `DOC.payments`, `DOC.draftTotal`, `cash_exp/{day}` (`cxLoad`, 60 s cache), bank feed `BNK` (Workers endpoint `hayat-phones /owner/bank`, needs the phones owner token in localStorage `hayat-phones-own`).
- **How:** one button line, tap → Spends. **Cost:** one small read a minute. **Use:** None.
- **Problems:** a Spends item on the Sales page; not in FIX so its position is accidental.
- **Decision:** move — into the needs line (v685) / Money › Spends top card (`spDayCard` already shows it).

### Running total (`rtSwitch` → `runLine`)
- **Where:** Sales grid (current and CLASSIC), FIX −20.
- **Answers:** today's sales bill by bill as one line vs the usual, yesterday, and the forecast to closing with a likely range — owner.
- **Data:** `recs()`, `YDOC`, INDEX hours, `fcToday(true)`, `scnMult`, `modMult`, `preToday`; localStorage `hayat-rtv`.
- **How:** `rtSwitch()` `3699-3701` (Total | Breakup | Both), `runLine()` `3620-3654`, takeaway `takeRun()` `3673-3678`.
- **States:** live = forecast tail + band; slider = faint "what really came after"; past day = whole day.
- **Cost:** moderate (rparts per bill). **Use:** Medium.
- **Problems:** its "likely" band uses the outlook spread `scnMult` (`3630`, `3645`, `3652`) while the top box shows the measured range `fcRange` (`1292`) — two different ranges for the same close.
- **Decision:** keep — draw the band from `fcRange` so both agree.

### Running total by channel (`chRun`)
- **Where:** Running total "Breakup" / "Both" (`rtSwitch`).
- **Answers:** cumulative Dine / CO / Delivery, real vs usual vs forecast, with a closing table — owner.
- **Data:** `dgDay` of the last 4 same weekdays (`dgLoad`), `fcToday()`, `chRestH`. **How:** `chRun()` `2013-2040`.
- **Cost:** up to 4 day logs. **Use:** Low. **Problems:** none specific. **Decision:** keep as the switch.

### When CO / Delivery peaks (`peakCard`)
- **Where:** Sales grid (current and CLASSIC), not in FIX → shown near the end.
- **Answers:** counter or delivery money by hour: the day vs same weekday vs all days, plus a weekday × hour heat — owner.
- **Data:** `dgDay` of the last 28 finished days already on the device; "Load the other N days" button (`data-pkload`); localStorage `hayat-pk`.
- **How:** `peakCard()` `5937-5961`. **States:** builds from what is loaded (no automatic 28-day download since v672).
- **Cost:** dgDay on ≤ 28 days per draw (cached). **Use:** Low.
- **Problems:** a pattern card (weekday × hour) on the today page; 13-column heat table is tight at 390 px.
- **Decision:** move to Insights › Patterns (as a channel switch on the hours map).

### What to notice (`noticeCard`)
- **Where:** Sales grid, FIX −18 (current and CLASSIC).
- **Answers:** lunch and evening vs usual, busiest hour, weakest / strongest hour vs usual — owner.
- **Data:** `takeData()` → today's `dgDay`, `weekdayAvg(DAY)`. **How:** `noticeCard()` `3703-3714`.
- **Cost:** another `takeData()` run. **Use:** Medium.
- **Problems:** the heading says "vs the last N <weekday>s" (`3714`) but `U` is the Compare-with yardstick — with the default (morning forecast) the lines are against the forecast; with "last 7 days" it says "last 7 <weekday>s".
- **Decision:** keep — fix the label (use `K.lab`) and absorb the `dayMatrix` table.

### Biggest bills (`bigBillsCard` → `bigBills`, ck `bigBills`)
- **Where:** Sales grid (current, FIX −17); CLASSIC top part; simple Today; link to Dishes › Big bills.
- **Answers:** the 5 biggest customer bills of the day, share of sales, where, open or paid, pre-booking flag; tap = bill — owner.
- **Data:** `recs()`. **How:** `bigBills()` `2237-2241`, wrapper `10145`.
- **Cost:** cheap. **Use:** High.
- **Problems:** `L.slice(0,6)` and "+N more" after `slice(0,5)` can never show (`2237`, `2241`).
- **Decision:** keep — remove the dead branch.

### Trending (`trendNow`)
- **Where:** Sales grid (FIX −15), compact (3 + 3 rows, "Show all"); CLASSIC too.
- **Answers:** dishes selling faster / slower than usual for a window (now, this hour, last 2 h, lunch, dinner, today, month, all time) and channel; tap → dish sheet — owner.
- **Data:** compared days' `dgDay` (`dgLoad`); month / all time = month snapshots via `mspGet` → `monthDoc` (`vm_months`, built from day logs if missing).
- **How:** `trendNow()` `2115-2131`, `trendData()` `2099-2114`, `trendLong()` `2093-2098`.
- **States:** "Loading the last 4 <weekday>s…" (wording ignores the actual compared days); "All time" first open can take minutes.
- **Cost:** compared days' logs; all time = every month snapshot (writes `vm_months`).
- **Use:** Medium.
- **Problems:** overlaps with `varCard` (Dishes) and `sumCard` "well below usual"; loading text hard-codes "last 4" (`2115`).
- **Decision:** keep — make it the one "dishes off usual" card (absorb `varCard`).

### Cash & GPay right now (`cashNowCard`)
- **Where:** Sales grid (current, FIX −13).
- **Answers:** what cash and GPay should be now (yesterday's count + paid bills − spends), and the bank balance from the last SMS — owner.
- **Data:** `INDEX[y].bal`, `cashbook_hist` (`CASHHIST`), `DOC` / `tdDoc()`, bank feed (`hayat-phones /owner/bank`, 2-min refresh), `spPaidBy`.
- **How:** `cashNowCard()` `3390-3406` on `cashNowCalc()` `3374-3389` + `bnkWhy`/`bnkRecon`.
- **Cost:** bank feed every 2 min when the token is present. **Use:** Low.
- **Problems:** same number as `inHandCard` on the same page and as `moneyNowCard` on Cash & bank.
- **Decision:** move to Money › Cash & bank (merge with `moneyNowCard`); Sales keeps a one-line link.

### Payment gaps, compact (`gapsCard(1)`)
- **Where:** Sales grid (current, FIX −12), every group folded; full version on Cash & bank.
- **Answers:** bank payments vs bills that do not match, with a share-to-cashier text — owner.
- **Data:** `settings/pay_gaps` (`gapsLoad`), bank feed; `gapsScan()` every 30 min loads up to 9 day logs and writes `settings/pay_gaps`; notes write `settings/pay_gaps.notes`.
- **How:** `gapsCard()` `7675-7696`, `gapsScan()` `7602-7666`. **States:** hidden without the phones owner token.
- **Cost:** a scan every 30 min while Sales is open (day logs + write). **Use:** None on Sales (Medium on Cash & bank).
- **Problems:** duplicate of the Cash & bank card; triggers a background scan from the Sales page.
- **Decision:** move — Cash & bank only; Sales/needs line shows the count.

### In hand now (`inHandCard`)
- **Where:** Sales grid markup first, but shown after Payment gaps (not in FIX); also Live and simple Today.
- **Answers:** cash + bank that should be with us now; tap → Cash & bank — owner.
- **Data:** `moneyNow()` `7804-7812` → `cashNowCalc()`. **Cost:** same as above. **Use:** None.
- **Problems:** same total as `cashNowCard` one card away; its markup position is overridden by FIX.
- **Decision:** merge into `cashNowCard` (and that into Cash & bank).

### 🔮 Forecasts fold (`fcFold`, key `fcfold`)
- **Where:** after the grid on Sales and Live, both layouts, shut by default (v684).
- **Answers:** how today ends, tomorrow, days like today, the locked morning / 5 PM forecasts, next 7 days; the title carries the numbers — owner.
- **Data:** see the cards; title via `fcFoldSum()` (`9528-9532`).
- **How:** `fcFold(where)` `9533-9539`. **States:** past day on Sales: Days like today instead of the outlook (current layout).
- **Cost:** all cards are built on every draw although shut (`todayLab`/`tdBacktest`, `tmCardBig`/`tmBacktest`, `fcCheck`/`fcLock`, `fcNext7`).
- **Use:** n.a. (new in v684).
- **Problems:** building `fcCheck` here on every draw is also what runs `fcLock()` writes (intended in v684, but a render side effect).
- **Decision:** keep — build the cards only when opened, and call `fcLock()` from the data loader instead of a card.

### Outlook tabs (`outlook`: ☀️ Today · how it ends / 🌙 Tomorrow / 🔍 Days like today)
- **Where:** Forecasts fold (and Live).
- **Answers:** today's close by four ways with their replayed accuracy; tomorrow by three ways; the closest past days — owner.
- **Data:** `INDEX`, `simBase`, `fcModel`; localStorage `hayat-out`, `hayat-tmr`.
- **How:** `outlook()` `9515-9518` → `todayLab()` `6972-6990` (`tdBacktest` `6962`), `tmCardBig()` `6924-6949` (`tmBacktest` `6916`), `likeCard()` `3681-3686` (`simDays`).
- **States:** after closing opens on Tomorrow; "Come back after the first hour of sales".
- **Cost:** `tdBacktest` = 30-day replay at the same clock time (cached per 15-min slot); `tmBacktest` = 30 days (cached by filter + index size).
- **Use:** Low.
- **Problems:** today's "best way" number can differ from the top box "By closing" with no note saying which one the app uses.
- **Decision:** keep in the fold — label it "other ways", point to the top box as the app's number.

### Forecast check (`fcCheck`)
- **Where:** Forecasts fold (current); CLASSIC top part.
- **Answers:** 🔒 morning forecast, 🔒 5 PM forecast, now / really ended, what is in the forecast, diary link — owner.
- **Data:** `vm_forecast/{day}` (`fcLock` getDoc + transaction writes of `m0`, `p17`, `e0`, `at[h]`), `FCREC` (`vm_forecast` collection).
- **How:** `fcCheck()` `2291-2298`, `fcLock()` `2279-2284`, `fcApplies`.
- **States:** past days fall back to the saved plan. **Cost:** one doc read + first-writer transactions per day.
- **Use:** Medium (most likely from the CLASSIC top, where it was always visible).
- **Problems:** "walk-in sales, pre-bookings out" while the top box total includes pre-orders — label is right but the two numbers look different side by side.
- **Decision:** keep in the fold.

### Next 7 days (`next7Card`)
- **Where:** Forecasts fold (Sales, Live).
- **Answers:** the app's forecast for each of the next 7 days, pre-bookings in — owner.
- **Data:** `fcNext7()` `3058` (`fcModel`, `preFor`). **How:** `next7Card()` `9525-9527`.
- **Cost:** cached models. **Use:** n.a. (new). **Problems:** overlaps `trendCard`'s own projection. **Decision:** keep.

### More sales cards fold (`salesMore`, key `sales3`)
- **Where:** end of Sales (current), shut by default.
- **Answers:** everything else about the day (15 cards) — owner.
- **Data / How:** `salesMore()` `9509-9510` builds every card, then `moreG()`.
- **Cost:** all 15 cards are computed on every draw, shut or open; `stCard`, `svsCard`, `dgMini` start day-log downloads, `cbCard` reads `cashbook_hist`.
- **Use:** None (fold key not seen in usage); some cards inside have Medium use from CLASSIC/earlier.
- **Problems:** cost while shut (`9509`, `9511`); fold inside a fold for More numbers.
- **Decision:** keep — build on open; prune with the decisions below.

### Sales trend (`stCard`)
- **Where:** Sales "More sales cards" fold (current); CLASSIC grid; period overview (first card).
- **Answers:** one series day by day (all, dine, dine lunch/dinner, CO, delivery, lunch, evening) for a range, trend line, weekends, catering band, holidays/events, month projection and "vs last month" — owner.
- **Data:** `dgDay` for every past day in the range + 6-week share days (`dgLoad`), `fcModel`, `moParts`; localStorage `hayat-st`.
- **How:** `stCard()` `8923-8983`, `stRange()` `8909-8918`, `stShare()` `8922`, `stLarge()` `8919-8921`.
- **States:** "Loading N days of bills…"; "Since the start" loads every day log; period view adds "This period".
- **Cost:** heavy on first load (one log per day of the range); cached in IndexedDB afterwards.
- **Use:** Medium (Sales); None (period).
- **Problems:** inside a shut fold it still downloads (`8934`); its usage is Medium with taps, yet it was moved out of the main grid.
- **Decision:** move back into the main grid after Running total (it fits once cash/gaps leave Sales); absorb `trendCard`.

### Hours map (`hourMap`)
- **Where:** Sales "More sales cards" fold.
- **Answers:** weekday × hour average sales over 4–26 weeks, hot/weak hours, daily line + 7-day average, weekday bars — owner.
- **Data:** `INDEX` hours only; localStorage `hayat-hmw`. **How:** `hourMap()` `10451-10466`.
- **Cost:** cheap. **Use:** Medium.
- **Problems:** a long-run pattern on the "today" page; Insights › Patterns has a similar heat map; `peakCard` and `slowSlots` are more hour heats.
- **Decision:** move to Insights › Patterns (merge with `peakCard` as a channel switch).

### Every day (`trendCard`)
- **Where:** Sales "More sales cards" fold.
- **Answers:** daily sales with 7/14/28-day moving average and a 14-day projection; 28-day comparison — owner.
- **Data:** `INDEX`; localStorage `hayat-trd`. **How:** `trendCard()` `10488-10509`, `trendProj()` `10478-10483`, `d28()` `10486`.
- **Cost:** cheap. **Use:** Low.
- **Problems:** its projection is its own method (8 same weekdays × recent pace), not the app forecast used by `stCard` / Next 7 days; line uses pre-bookings out (`cnrev`) while its boxes use pre-bookings in (`nrev`).
- **Decision:** merge into `stCard` (moving-average option; projection from `fcModel`).

### Sales vs spends (`svsCard`)
- **Where:** Sales "More sales cards" fold.
- **Answers:** last 7/28 days of sales, spends and materials — owner.
- **Data:** `INDEX` (`paidOut`/`purchases`), `matOf()` per day (needs day logs: `rgReady` → `dgLoad`); localStorage `hayat-svs`.
- **How:** `svsCard()` `10350-10358`. **Cost:** up to 28 day logs. **Use:** Low.
- **Problems:** a fourth "sales vs spend" (with period `ssCard`, `ssMonths`, Month by month); downloads while the fold is shut.
- **Decision:** merge into the period `ssCard` / Spends page.

### Cash book (`cbCard(false)`)
- **Where:** Sales "More sales cards" fold; the full version (`cbCard(true)`) is on Cash & bank.
- **Answers:** cashier's counted balance vs should-be, week and month short/over — owner.
- **Data:** `cashbook`, `cashbook_hist` (`loadCashHist`, getDocs). **How:** `cbCard()` `10334-10346` on `balChain`.
- **Cost:** one collection read. **Use:** Low.
- **Problems:** duplicate of Cash & bank. **Decision:** remove from Sales.

### Categories today (`dgMini`)
- **Where:** Sales "More sales cards" fold (current); CLASSIC grid.
- **Answers:** each dish group so far vs the usual by the same minute, tap → group sheet; dish type / ingredient switch — owner.
- **Data:** compared days' `dgDay` (`dgLoad`), `dayUsual()`. **How:** `dgMini()` `9272-9283`.
- **Cost:** compared days' logs. **Use:** Low.
- **Problems:** downloads while the fold is shut (`9274`); same groups as Dishes › `catCard` (no usual there).
- **Decision:** merge into Dishes › Day `catCard` (add the "vs usual" column there).

### Day in one picture (`sumCard`)
- **Where:** Sales "More sales cards" fold.
- **Answers:** a shareable summary: sales vs usual, channel/lunch split, hours, top dishes, dishes well below usual, voids, discounts, spends, cash book, tomorrow — owner (to share on WhatsApp).
- **Data:** `dlDay(d)`, `dlAgg`, `dayVoids`, `matOf`, `cbRow`, `INDEX`. **How:** `sumCard()` `10512-10533`.
- **Cost:** one day; `keyAvg` on up to 60 dishes × 6 days. **Use:** Low.
- **Problems:** "Tomorrow usual" tile (`10532`) = average of the last 4 same weekdays — not the app's tomorrow forecast shown in the Forecasts fold.
- **Decision:** keep — take the tomorrow number from `fcModel`.

### Discounts (`discounts`)
- **Where:** Sales "More sales cards" fold; CLASSIC "More breakdowns".
- **Answers:** bills billed below their items (the real discounts), by person, % of gross — owner.
- **Data:** `recs()`, `discOf()`. **How:** `discounts()` `2547-2560`. **Cost:** cheap. **Use:** Low.
- **Problems:** the same thing appears in period People, period More numbers, `pmCard` (discounts a day), `sumCard` tile.
- **Decision:** keep in the fold (day home); People tab is the span home.

### Lunch and evening (`dayMatrix`)
- **Where:** Sales "More sales cards" fold; CLASSIC grid.
- **Answers:** Dine / CO / Delivery × lunch / evening money and bills — owner.
- **Data:** `dgDay(DAY)`. **How:** `dayMatrix()` `3715-3719`. **Cost:** cheap. **Use:** Low.
- **Problems:** fourth lunch/evening view on the page (top box Dine row, `noticeCard`, `sumCard`).
- **Decision:** merge into `noticeCard` as its small table.

### Breakdowns (`breakdown`: By section, By payment, By waiter; CLASSIC adds By type)
- **Where:** Sales "More sales cards" fold; CLASSIC "More breakdowns".
- **Answers:** money by section, by payment mode (and "not paid yet"), by waiter — owner.
- **Data:** `recs()`. **How:** `breakdown()` `3756-3761` returns 3–4 small cards; only the first is tagged.
- **Cost:** cheap. **Use:** None.
- **Problems:** "By waiter" duplicates `waiters()` (`3760`, `8644`); untagged cards cannot be arranged.
- **Decision:** fold — keep By section and By payment, drop By waiter.

### Bill times (`closures`)
- **Where:** Sales "More sales cards" fold; CLASSIC "More breakdowns"; period fold after "Load hours…".
- **Answers:** order → bill printed → paid, and order → out the door, per section — owner.
- **Data:** `recs()` (`closeStats`). **How:** `closures()` `2561-2566`. **Cost:** cheap. **Use:** None. **Problems:** none. **Decision:** keep in the fold.

### Waiters (`waiters`) and Upselling (`upsell`)
- **Where:** Sales "More sales cards" fold; CLASSIC "More breakdowns"; period People tab (after "Load hours…").
- **Answers:** per waiter bills, money, open bills, edits; per waiter extras sold (drinks, desserts…) — owner.
- **Data:** `recs()`. **How:** `waiters()` `8644-8650`, `upsell()` `1454-1460`. **Cost:** cheap. **Use:** None.
- **Problems:** two cards on one person list; overlaps `breakdown` "By waiter".
- **Decision:** keep `waiters` in the fold and merge `upsell` into it.

### Tables (`tables`)
- **Where:** Sales "More sales cards" fold; CLASSIC "More breakdowns"; period People.
- **Answers:** per table bills, money, average stay, covers — owner.
- **Data:** `recs()`. **How:** `tables()` `1424-1429`. **Cost:** cheap. **Use:** None. **Problems:** none. **Decision:** keep in the fold.

### More numbers (`kpis('more')`, fold `kpi2`)
- **Where:** last card inside "More sales cards" (current); CLASSIC top part.
- **Answers:** seats / tables busy, average table time, cash · card, paid out (+ likely spend today) — owner.
- **Data:** `recs()`, `FLOOR`, `DOC.paidOut`, `spendFc()`. **How:** `kpis()` `1358-1364`. **Cost:** cheap.
- **Use:** Medium (`mg:kpi2`, mostly CLASSIC).
- **Problems:** a fold inside a shut fold in the current layout; "Paid out" repeats `spTodayStrip`.
- **Decision:** flatten — show the four boxes directly inside the fold.

### CLASSIC-only cards: Pushes (`pushCard`), Pace (`pace`), More breakdowns fold (`sales`)
- **Where:** CLASSIC Sales grid / fold (`9794`).
- **Answers:** logged pushes vs dish result; today vs yesterday / last week / 7-day average by the same minute; the breakdown cards — owner.
- **Data:** `pushCard` reads `settings/events` + `dgDay`; `pace` reads INDEX + `YDOC`. **How:** `pushCard()` `4864-4894`, `pace()` `1403-1423`.
- **Cost:** `pushCard` loads days. **Use:** Low (pushCard, More breakdowns), None (pace).
- **Problems:** pushes live on Insights › Dishes & trends; pace repeats the running total in words.
- **Decision:** remove `pushCard` and `pace` from classic Sales; keep the classic fold while classic is used.

### Layout foot (`layoutFoot`)
- **Where:** end of Sales / Live in CLASSIC (`1344`). **Answers:** "you are on the classic layout · back to current". **Data:** `hayat-classic`.
- **How/Cost:** static. **Use:** n.a. **Problems:** none. **Decision:** keep.

---

## Dishes tab (`TAB='items'`, day view)

### Dishes page shell (`itemsPage`, sub-tabs `ITABS`)
- **Where:** bottom bar Dishes. Sub-tabs: Day · Analyse · By channel · Menu profit · Big bills · Groups & costs (`9874`, localStorage `hayat-itab`); simple view shows `topDishes(15)` instead.
- **Answers:** what sold and how dishes behave — owner.
- **Data:** see each card. **How:** `itemsPage()` `10137-10141` = `dfBar()` + tab row + body.
- **States:** an error inside a sub-page shows "This page hit an error".
- **Cost:** Day sub-tab triggers several day-list loads at once (see cards).
- **Use:** Medium (page).
- **Problems:** Day is ≈13,000 px tall on a phone (CLAUDE.md v586 note); no FIX order, so auto order may shuffle used cards.
- **Decision:** keep — shorten Day (fold `steadyCard`, `fcostCard`, `juiceCard`, move `consumeCard`, merge `periodTop`, `varCard`).

### Dish finder (`dfBar`, `#dfq`)
- **Where:** top of every Dishes sub-tab.
- **Answers:** find any dish by a forgiving name; today vs usual; ☆ track; Analyse — owner.
- **Data:** `dayRaw()` over today + last 28 days (`rgReady` → `dgLoad` when typing ≥ 2 letters); `settings/dish_watch` (☆ writes), localStorage `hayat-wl`.
- **How:** `dfBar()` `10215-10224`, `termRe`/`nrmQ` matching, debounce 250 ms (`10440-10442`).
- **Cost:** 28 day logs on first search. **Use:** n.a. (no `data-ck`).
- **Problems:** the debounced `render()` is not a user event, so it may be delayed up to 0.4 s while focus is restored after 0 ms (`10442`, `9750-9752`) — risk of the phone keyboard dropping mid-typing; yardstick fixed to last 4 same weekdays.
- **Decision:** keep — call `renderNow()` there (or restore focus after the draw).

### Tracked dishes (`watchCard`)
- **Where:** Dishes › Day, first card.
- **Answers:** tracked dishes or words: today vs the chosen yardstick, and the last 14 days — owner.
- **Data:** `dayRaw` for yardstick days + 14 days; localStorage `hayat-wl`, `hayat-wly`; `settings/dish_watch`.
- **How:** `watchCard()` `10227-10235`. **Cost:** up to ~22 day logs. **Use:** Low.
- **Problems:** its own yardstick setting (`WLY`, `10181`) separate from the app's Compare-with.
- **Decision:** keep — default to the app yardstick (`CMPSEL` days).

### Unusual dishes (`varCard`)
- **Where:** Dishes › Day.
- **Answers:** dishes far above / below their last 6 same weekdays today — owner.
- **Data:** `dayRaw` for 6 same weekdays. **How:** `varCard()` `10253-10264`. **Cost:** 6 day logs. **Use:** Low.
- **Problems:** same question as Trending (Sales) with a different yardstick (6 same weekdays, z-rule).
- **Decision:** merge into Trending.

### Plates per dish · next 7 days (`dfCard`)
- **Where:** Dishes › Day.
- **Answers:** plates per dish for the next 7 days, worked out by the shop PC — owner / kitchen planning.
- **Data:** `settings/dish_fc`, `settings/risk_daily` (`ijLoad`, every 30 min). **How:** `dfCard()` `10874-10892`.
- **States:** "Waiting for the shop PC" until saved. **Cost:** 2 small reads. **Use:** None.
- **Problems:** a third dish forecast next to Live's Tomorrow's dishes (`tmDishes`) and `steadyCard`'s prep numbers.
- **Decision:** keep as the one dish forecast; point the others to it.

### Steady or unpredictable (`steadyCard`, usage key `prepCard`)
- **Where:** Dishes › Day.
- **Answers:** per dish over 56 days: plates a day, swing, zero days, prep for tomorrow (P70 of 8 same weekdays), verdict — owner / kitchen.
- **Data:** `dlDay` for 56 days (`rgReady`). **How:** `steadyCard()` `10627-10641`.
- **Cost:** heavy first open (56 day logs). **Use:** Low.
- **Problems:** biggest single load on the Day tab; its prep number is another tomorrow forecast.
- **Decision:** fold (open on demand).

### Raw material used per day (`consumeCard`)
- **Where:** Dishes › Day; also Money › Spends "More on spends" fold.
- **Answers:** chicken / rice / beef / fish / oil… used per day from dishes sold × weights, ₹ a day, used vs bought — owner.
- **Data:** `dlDay` for CSN days (default 28, `hayat-csn`), `settings/consume`, `settings/costing`. **How:** `consumeCard()` `10773-10795`.
- **Cost:** 28 day logs. **Use:** Low.
- **Problems:** shown on two pages; a costs question rather than a dishes one.
- **Decision:** move — keep it on Spends only.

### Top dishes this week / month (`periodTop`)
- **Where:** Dishes › Day.
- **Answers:** top 15 dishes this/last week or month with rank moves — owner.
- **Data:** `dlAgg` over the span and the span before (`rgReady`); localStorage `hayat-ptop`. **How:** `periodTop()` `10244-10250`.
- **Cost:** up to ~60 day logs. **Use:** None.
- **Problems:** Analyse with a range does the same; the period Dishes tab too.
- **Decision:** merge into Analyse (range chips already exist).

### Top dishes (`topItems`)
- **Where:** Dishes › Day; period Dishes tab; (Sales no longer).
- **Answers:** ranked dishes: plates, money taken (after bill discounts), ₹ each, channel split, share strip, search, Top 10–30, sizes merged / each size — owner.
- **Data:** `itemsOf(recs())` (shown day) or month snapshot items (period); localStorage `hayat-topn`, `hayat-tpm`.
- **How:** `items()` `3805-3810` → `topItems()` `3785-3804`. **Cost:** `itemsOf` (not memoised; 3× per Day draw). **Use:** Medium.
- **Problems:** many other rankings (see Duplicates).
- **Decision:** keep — the day's dish ranking.

### Dishes by group (`catCard`)
- **Where:** Dishes › Day (with Top dishes); period Dishes tab.
- **Answers:** dish groups (dish type or ingredient) by money and plates, open a group to its dishes — owner.
- **Data:** same rows as Top dishes; `dgFam` / dish book (`settings/dish_book`); localStorage `hayat-dgv`. **How:** `catCard()` `3781-3784`.
- **Cost:** cheap. **Use:** Medium.
- **Problems:** no "vs usual" — that lives in `dgMini` on Sales.
- **Decision:** keep — absorb `dgMini`'s vs-usual column.

### Food cost (`fcostCard`)
- **Where:** Dishes › Day; period Dishes tab.
- **Answers:** raw material used, food cost %, fixed-cost share, profit per plate per dish — owner.
- **Data:** `settings/costing`, month snapshot via `fxMonth` (`vm_months`, 30-min cache). **How:** `fcostCard()` `8460-8477`.
- **Cost:** one month doc. **Use:** Low.
- **Problems:** cost model also in Menu profit and Groups & costs.
- **Decision:** fold (Menu profit is the home for dish profit).

### Juice counter (`juiceCard`)
- **Where:** Dishes › Day; period Dishes tab.
- **Answers:** juice vs bottled drinks sales and their cost % (bottled over 3 months) — owner.
- **Data:** `itemsOf`, day spend lines, 3 month snapshots (`drink3m`). **How:** `juiceCard()` `6875-6887`.
- **Cost:** 3 month docs (cached 30 min). **Use:** None.
- **Problems:** low value on the daily page. **Decision:** fold / hide.

### Range row (`rgBar`)
- **Where:** top of Analyse, By channel, Menu profit, Big bills, Groups & costs.
- **Answers:** which days: this day, 7, 14, 28, 8 weeks, 90, this month, till date, from–to — owner.
- **Data:** localStorage `hayat-rg`. **How:** `rgBar()` `9910-9912`, `rgDays()` `9903-9906`, `rgReady()` `9909`.
- **Cost:** "Till date" loads every day log (all kept in memory). **Use:** n.a.
- **Problems:** the Day sub-tab cards each use their own fixed windows instead of this row.
- **Decision:** keep.

### Analyse (`labPage`)
- **Where:** Dishes › Analyse.
- **Answers:** compare up to 6 dishes (dish / size / type / ingredient; ₹ or plates) over the range; sortable "Every dish" table with trend; size mix — owner.
- **Data:** `dlDay`/`dlAgg` over the range; localStorage `hayat-dl`. **How:** `labPage()` `9955-9989`.
- **Cost:** range logs. **Use:** Low ("compare dishes", "every dish").
- **Problems:** the table search (`#dlq`) redraws the whole page per key (trusted, so fast). **Decision:** keep — home for "any dish, any dates".

### By channel (`chPage`)
- **Where:** Dishes › By channel.
- **Answers:** money by dine lunch / dine dinner / CO / delivery, dish × channel index, best and weakest per channel, what to do — owner.
- **Data:** `dlAgg`. **How:** `chPage()` `9992-10009`. **Cost:** range logs. **Use:** None.
- **Problems:** a whole sub-tab for one switch Analyse could carry. **Decision:** merge into Analyse as a channel filter.

### Menu profit (`profitPage`)
- **Where:** Dishes › Menu profit.
- **Answers:** stars / plowhorses / puzzles / dogs from material costs, profitable-but-slow list, scatter, costs to fix — owner.
- **Data:** `dlAgg`, `settings/costing` (`plateCost`). **How:** `profitPage()` `10013-10032`.
- **States:** needs costs for ≥ 4 dishes. **Cost:** range logs. **Use:** Low. **Problems:** none specific. **Decision:** keep.

### Big bills (`bbPage`)
- **Where:** Dishes › Big bills (also linked from Sales Biggest bills).
- **Answers:** bills over a threshold over days: when and where, dishes that make a big bill, near-big bills, ideas, the biggest N — owner.
- **Data:** `dlDay` over the range; localStorage `hayat-bb`. **How:** `bbPage()` `10036-10080`.
- **Cost:** range logs. **Use:** Low. **Problems:** overlaps period `lgPeriod` for pre-bookings ("pre-bookings in" toggle). **Decision:** keep — home for big-bill analysis.

### Groups & costs (`mergePage` → `dbPage`)
- **Where:** Dishes › Groups & costs.
- **Answers:** which items form one dish group and which category, new items to check, full-plate material cost per dish, costs to fix — owner.
- **Data:** `settings/dish_book` (writes), `settings/costing.full` (writes, `fcfSave`), `settings/dish_merge` (old path).
- **How:** `mergePage()` `10088-10113` → `dbPage()` `10576-10591` unless `window.__oldMerge`.
- **Cost:** `mergePage` runs `dlAgg` twice and clears the dish-key cache before deciding to show `dbPage` (`10088`, `10108`).
- **Use:** Low.
- **Problems:** the old merge page's work is done on every draw and thrown away.
- **Decision:** keep `dbPage`; delete the old merge path (or move the check to the top).

### Simple view Dishes (`topDishes(15)`)
- **Where:** simple view › Dishes (`1322`). **Answers:** top 15 dishes + others. **Data:** `itemsOf(recs())`.
- **Cost:** cheap. **Use:** n.a. **Problems:** none. **Decision:** keep.

---

## Period views (`MODE='period'`: week, month, range)

### Period shell and date bar (`period`, `.pbar`)
- **Where:** Week / Month / ‹ › in the dock date bar; custom dates fold "📅 Custom dates"; "↻ Rebuild"; "Load hours, tables and waiters ↓".
- **Answers:** the chosen span — owner.
- **Data:** full past month = one `vm_months/{m}` snapshot (IndexedDB `month:` cache); other spans load every day log in the span; "Load hours…" loads them for a month.
- **How:** `period()` `8514-8567`, `loadPeriod()` `6149-6161`, `loadDetail()` `6162-6164`, `monthDoc()` `6132-6142`.
- **States:** "Loading…" / "Building from the day logs…"; month in progress = partial snapshot rebuilt every 30 min.
- **Cost:** day logs loaded one after another (no concurrency) (`6157`, `6163`, `6137`); `monthDoc` writes `vm_months/{m}` from the viewing browser.
- **Use:** Low (`p/overview`); other tabs None.
- **Problems:** four cards built every draw and never shown: `byDay`, `sve`, `voidCard`, `payCard` (`8535`, `8537`, `8544`, `8545`).
- **Decision:** keep — delete the dead cards; load days 4 at a time.

### Averages strip (`perAvg`)
- **Where:** top of every period tab.
- **Answers:** average a day vs the previous span, average bill, Mon–Fri vs Sat–Sun, best and slowest day — owner.
- **Data:** snapshot `S.byDay`, `idxSum`. **How:** `perAvg()` `9558-9570`.
- **States:** today left out until it closes. **Cost:** cheap. **Use:** n.a. (no `data-ck`).
- **Problems:** none. **Decision:** keep — home for span averages.

### Period KPI row and More numbers (`pkpi2`)
- **Where:** under the averages, every period tab.
- **Answers:** Sales (a day vs before), Forecast · month end (partial months), Expenses (goods / salary / other), Net; folded: Discounts, Staff food, Cancellations — owner.
- **Data:** month snapshot `S`, `moParts()` (`10473`), `idxSum`. **How:** inline in `period()` `8524-8531`.
- **Cost:** cheap. **Use:** Low.
- **Problems:** Expenses/Net come from VMENU spend lines in the snapshot; the Spends page uses the best of VMENU, cashier page and paper book.
- **Decision:** keep — state the source, or use the Spends page figure.

### Period Overview — main cards

#### Sales trend (`stCard`, period)
- **Where:** first card of Overview (range "This period" available). Same function as on Sales.
- **Use:** None. **Problems/Cost:** as on Sales (loads every day of the range). **Decision:** keep.

#### Sales vs spend (`ssCard`)
- **Where:** Overview.
- **Answers:** sales and spend per day (tap = that day's spends), totals, net, days spend > sales, running totals — owner.
- **Data:** `ssDays()` `3280` (INDEX `nrev`, `paidOut`; today = live doc + draft). **How:** `ssCard()` `3281-3294`.
- **Cost:** cheap. **Use:** None.
- **Problems:** spend = VMENU paid out only (days the cashier never entered read as zero spend).
- **Decision:** keep — home for "sales vs spend"; read spend with `spentOf()` (`8171`).

#### Lunch and evening by channel (`pmCard`)
- **Where:** Overview.
- **Answers:** lunch / evening / all day × Dine / CO / Delivery / All: ₹ a day, ₹ a week, bills a day, average bill, discounts a day vs the span before — owner.
- **Data:** `dgDay` of the span and the span before. **How:** `pmCard()` `9059-9072`.
- **States:** returns nothing until those days are loaded — it relies on `pdCard` (in the shut fold) to start the load (`9060`).
- **Cost:** two spans of day logs. **Use:** None.
- **Problems:** silent dependency on a card in another fold; breaks if folds become lazy.
- **Decision:** keep — start its own load.

#### Week on week (`weekCard`)
- **Where:** Overview.
- **Answers:** average a day for each Mon–Sun week (16), % vs the week before, 4-week average — owner.
- **Data:** `INDEX` (`weeksData` `8593-8595`). **How:** `weekCard()` `8596-8610`. **Cost:** cheap. **Use:** None.
- **Problems:** shows the same 16 weeks whatever span is chosen. **Decision:** keep.

#### By type / By section (period `mini`)
- **Where:** Overview.
- **Answers:** money by kind (dine / counter / delivery…) and by section over the span — owner.
- **Data:** snapshot `S.kinds`, `S.sections`. **How:** `mini()` inside `period()` `8536`. **Cost:** cheap. **Use:** None.
- **Problems:** By type repeats `pmCard`'s channel rows; both cards are untagged.
- **Decision:** merge By type into `pmCard`; fold By section.

#### Large orders · pre-bookings (`lgPeriod`)
- **Where:** Overview.
- **Answers:** pre-booking / large orders in the span vs before: count, money, share, by week, channel, hall, lunch/evening, weekday, dishes; bills over the threshold to confirm (Customer / Pre-booking); every order — owner.
- **Data:** span + previous span day logs (`CACHE`), `settings/large_orders` (writes via `lgSetId`). **How:** `lgPeriod()` `9077-9101`.
- **States:** returns nothing until days are loaded (same dependency on `pdCard`, `9078`).
- **Cost:** two spans of logs. **Use:** None.
- **Problems:** heading and note say "bills over ₹4,000" and "left out of averages, trends and the forecast" (`9093`, `9101`) — the rule is `PRE` 5,000 + bulk shape (`2808`, `2814`) and catering now counts in records and partly in the forecast.
- **Decision:** keep — fix the wording to the current rule.

#### Month by month (`trends('months')`)
- **Where:** Overview (last main card).
- **Answers:** per month: days, sales, average a day, paid out, net, margin — owner.
- **Data:** `INDEX` (`rev`, `bills`, `paidOut`). **How:** `trends()` `8611-8636`, part `'months'` (`8629-8634`).
- **Cost:** cheap. **Use:** None.
- **Problems:** same question as `ssMonths` (in the fold); spend = VMENU paid out only.
- **Decision:** merge with `ssMonths` into one month table.

### Period Overview — fold "More period cards" (`pover2`, shut)
- **Where:** end of Overview; title counts its cards.
- **Answers:** extra analysis of the span — owner.
- **How:** built eagerly in `period()` `8554-8556`. **Cost:** all built on every draw; `pdCard` starts the day-log load the main cards depend on.
- **Use:** None. **Problems:** eager build; hidden dependency. **Decision:** keep — build on open, after fixing `pmCard`/`lgPeriod` loads.

#### Sales by day (`pdCard` + `pdTable`)
- **Where:** `pover2` fold.
- **Answers:** day / week / month bars or lines by channel or total, ₹ / bills / average, lunch / evening, one dish group or dish, compare with the previous span or last month, events and offer runs; table of dish groups or dishes by channel vs before — owner.
- **Data:** span, previous span and last-month day logs (`dgLoad`), `settings/events`, price changes (`dgChanges`); localStorage `hayat-pd`.
- **How:** `pdCard()` `8986-9028`, `pdTable()` `9040-9054`. **Cost:** up to 3 spans of logs. **Use:** None.
- **Problems:** overlaps `stCard` (day bars) and Dishes › Analyse (dish over dates). **Decision:** keep in the fold (it is the channel/dish filter version).

#### Sales vs spend · month by month (`ssMonths`)
- **Where:** `pover2` fold. **Answers:** last 6 months sales / spend / net. **Data:** `INDEX` paid out. **How:** `ssMonths()` `3295-3301`.
- **Cost:** cheap. **Use:** None. **Problems:** duplicate of Month by month. **Decision:** merge into Month by month.

#### Average day by hour and bill times (period `hourly`, `closures`)
- **Where:** `pover2` fold, only after "Load hours, tables and waiters ↓" (`W()` with `PER.V`).
- **Answers:** average day's sales by hour; bill times by section — owner.
- **Data:** `PER.V` (every record of the span). **Cost:** span logs. **Use:** None. **Problems:** none. **Decision:** keep in the fold.

#### Slow hours (`slowSlots`)
- **Where:** `pover2` fold.
- **Answers:** day × hour against that weekday-hour's normal; boxed under 55% — owner.
- **Data:** `INDEX` hours. **How:** `slowSlots()` `8572-8582`. **Cost:** cheap. **Use:** None.
- **Problems:** another hour heat (with `hourMap`, `peakCard`). **Decision:** keep in the fold.

#### Week of month × weekday (`womMatrix`)
- **Where:** `pover2` fold. **Answers:** average day by week of month and weekday. **Data:** `INDEX` all days (not the span).
- **How:** `womMatrix()` `8583-8590`. **Cost:** cheap. **Use:** None.
- **Problems:** same question as `trends('rest')` "Weeks of the month" and "Start vs end of month"; ignores the span.
- **Decision:** merge with "Weeks of the month" into one card.

#### Pre-bookings & large orders, old list (`lgCard`)
- **Where:** `pover2` fold.
- **Answers:** marked large orders with Undo; unusual hours to review — owner.
- **Data:** `settings/large_orders` (`LARGE`), `lgUnusual()`. **How:** `lgCard()` `2918-2921`. **Cost:** cheap. **Use:** None.
- **Problems:** duplicate of `lgPeriod`; stale "over ₹4,000 … left out of the forecast" text (`2919`).
- **Decision:** remove (keep the Undo in `lgPeriod`).

#### Trends, rest (`trends('rest')`)
- **Where:** `pover2` fold.
- **Answers:** weeks of the month, start vs end of month, day of the week, and day series: sales, bills, average bill, paid out, order → paid minutes per section — owner.
- **Data:** `INDEX` (last 30 index days / all days). **How:** `trends()` `8611-8636`. **Cost:** cheap. **Use:** None.
- **Problems:** ignores the chosen period — always the last 30 days (`8612`); "Sales by day" repeats `pdCard`/`stCard`; first card only is tagged.
- **Decision:** rebuild — follow `PER.from/to`, keep bills / average bill / order→paid, drop the duplicates.

### Period Dishes tab (`PTAB='items'`)
- **Where:** period › Dishes.
- **Answers:** top dishes and groups, food cost, juice counter, chicken estimate for the span — owner.
- **Data:** month snapshot items (or `PER.V` records after "Load…"), spend lines. **How:** `period()` `8557`: `items()`, `fcostCard()`, `juiceCard()`, `chickenCard()` `8318-8326`.
- **Cost:** snapshot only unless detail loaded. **Use:** None (`topItems`, `catCard`, `fcostCard`, `juiceCard`).
- **Problems:** Dishes › Analyse with a range answers the same with more tools.
- **Decision:** keep Top dishes / groups; fold food cost, juice, chicken.

### Period People tab (`PTAB='people'`)
- **Where:** period › More › People.
- **Answers:** waiters / upselling / tables (after "Load…"), discounts by person, staff food by person, every staff-food bill, every discounted bill (filter by person) — owner.
- **Data:** snapshot `S.disc`, `S.staff`; `PER.V`. **How:** `period()` `8556`. **Cost:** cheap. **Use:** None.
- **Problems:** the "by person" mini cards are untagged. **Decision:** keep (span home for discounts and staff food).

### Period Spends tab (`PTAB='money'`)
- **Where:** period › Spends (sub-nav Spends | Cash & bank).
- **Answers:** paper vs app, days not entered, spends day by day, spends over time, bought vs used, duplicates, spend explorer, salary, compare two days, by who was paid — owner.
- **Data / How:** `spReco` `8129`, `spMissCard` `1807`, `expDaily` `3302`, `spHistCard` `8023`, `bvuCard` `10770`, `spDupCard` `3556`, `spendExplorer` `6177`, `salaryCard` `3519`, `spCompare` `3327` (`period()` `8558-8563`).
- **Cost:** `bvuCard` loads the span's day logs; `spHistCard` reads month snapshots. **Use:** None.
- **Problems:** `spHistCard()` ignores the chosen span (its own period chip); belongs to the Money inventory.
- **Decision:** keep — covered in detail by the Money / Spends inventory.

### Period Cash & bank tab (`PTAB='cash'`)
- **Where:** period › Cash & bank. **Answers:** money now, balance sheet for the span, balance forecast.
- **Data / How:** `moneyNowCard` `7813`, `balSheet` `7748`, `balFwd` `8087`. **Use:** None.
- **Problems:** "money now" is not a span question. **Decision:** keep (Money inventory).

### Period Cancellations tab (`PTAB='voids'`)
- **Where:** period › More › Cancellations. **Answers:** every removal in the span by person, before/after bill, reason, dish, hour.
- **Data / How:** `cxCard({from,to,label})` `10666-10693` over the span's logs (`rgReady`). **Use:** n.a.
- **Problems:** none specific here. **Decision:** keep (Cancellations inventory).

---

## Simple view (partners / family) — touch points in this area
- Today: `staleBar` + `todayBox` + `bigBills` + grid (`inHandCard`, `needsYou`, `hourly`, `topDishes(5)`) (`1324`); Dishes: `topDishes(15)`.
- Use n.a. (`s/…` keys barely present). Decision: keep; follows whatever is decided for the full cards.

---

## Duplicates and overlaps

Each row: the question, every card that answers it, and the one recommended home.

| Question | Cards answering it | Recommended home |
|---|---|---|
| How is today going vs usual? | top-box pill (`usualByNow`), `cmpStrip` chips, `liveStrip` (Live), `cmpLine`, `takeHour`, `takeRun`, `noticeCard`, `runLine` key (yesterday + usual by now), speed rows, Dine lunch/dinner row, `dgMini`, `sumCard`, `hweekSheet` stats, `whySheet`, CLASSIC `avgStrip`, `fcxSheet` | Top-box pill + Why sheet; charts only show the shape. Merge `cmpLine`+`takeHour` into one line; fix `noticeCard`'s label |
| What is "usual"? (yardstick controls) | `cmpStrip` chips, `cmpChips` dropdown (Sales by hour, Running total), Sales-by-hour "avg" tick, `whySheet` chips (`WHYC`), `watchCard` (`WLY`), `dfBar` (fixed 4 weekdays), `varCard` (fixed 6), `peakCard` (fixed), `abRef` (fixed 4) | One control: `cmpStrip` (`CMPSEL`); dish cards use its `days`; others show their yardstick in words |
| How will today end? | top-box By closing + `fcRange` range, `hPend` "by closing", `runLine` forecast end + `scnMult` band, `todayLab` (4 ways), `hweekSheet` "Expected close", `fcCheck` "Now says" (pre-bookings out), Forecasts fold title, `avgStrip` (vs today's forecast), `billsCard` forecast | Top box "By closing" with the `fcRange` range; every other place shows the same number or says "another way" |
| Tomorrow | `tmCardBig`, fold title "tomorrow ~", `next7Card` day 1, `sumCard` "Tomorrow usual" (avg of 4 weekdays), `steadyCard` prep, `dfCard`, Live `tmDishes` | Forecasts fold › 🌙 Tomorrow (`fcModel`); `sumCard` takes that number; dish-level → `dfCard` |
| Next days / month | `stCard` projection (`fcModel`/`moParts`), period KPI "Forecast · month end" (same), `next7Card` / Patterns (`fcNext7`), `trendCard` (`trendProj`, own method) | `stCard` for the month, `next7Card` for the week; drop `trendProj` |
| Which dishes sell most? | `topItems`, `catCard`, `dgMini`, `periodTop`, `labPage` "Every dish", `chPage` top × channel, `pdTable`, `sumCard` top dishes, period Dishes tab, simple `topDishes`, Insights Dish groups / Dishes & trends | Dishes › Day (`topItems` + `catCard`) for one day; Dishes › Analyse for any range |
| Which dishes are off usual? | `trendNow` (Trending), `varCard` (Unusual dishes), `sumCard` "well below usual", `dgMini`, `watchCard` | Trending (absorb `varCard`); `watchCard` stays for the owner's own list |
| Big bills / catering | `bigBills` (Sales), `bbPage` (Dishes › Big bills), `lgPeriod`, `lgCard`, `lgStrip` in Sales by hour, top-box "Pre-order · catering" row, `stCard` catering band | Today: `bigBills`; analysis: `bbPage`; pre-bookings in a span: `lgPeriod`; remove `lgCard` |
| Cash / money right now | `inHandCard`, `cashNowCard` (Sales), `moneyNowCard`, `balSheet`, `cbCard(true)` (Cash & bank), `cbCard(false)` (Sales fold), `sumCard` cash-book tile, period Cash tab | Money › Cash & bank; Sales gets one line |
| Payment gaps | `gapsCard(1)` (Sales), `gapsCard()` (Cash & bank) | Cash & bank; count in the needs line |
| Spends today | `spTodayStrip`, More numbers "Paid out", `sumCard` Spends tile, Spends `spDayCard` | Money › Spends |
| Sales vs spend | `svsCard` (Sales fold), `ssCard`, `ssMonths`, Month by month (`trends('months')`), period KPIs Expenses / Net, Spends `spTop` / `fvCard` | Period `ssCard` (days) + one month table; all reading spend with `spentOf` |
| Lunch vs evening / channels | top-box rows + Dine lunch/dinner row, `noticeCard`, `dayMatrix`, `sumCard`, `chRun`, `peakCard`, CLASSIC "By type", period "By type", `pmCard`, `chPage` | Day: top box + `noticeCard` (with `dayMatrix` table); span: `pmCard` |
| Hour patterns across days | `hourMap`, `peakCard` heat, `slowSlots`, `hweekSheet`, `womMatrix`, `trends` weeks of month / start vs end, Insights Patterns heat | Insights › Patterns (hours map with channel switch); keep `slowSlots` in the period fold |
| Day-by-day trend | `stCard`, `trendCard`, `pdCard`, `trends` "Sales by day", dead period `byDay`, `weekCard`, simple Days | `stCard` (day + period); `pdCard` for channel / dish filters; `weekCard` for weeks |
| Waiters | `breakdown` "By waiter", `waiters`, `upsell`, People tab | `waiters` (with `upsell` inside) |
| Discounts | `discounts`, period More numbers, People `discCard` + by-person mini, `pmCard` "discounts a day", `sumCard` tile, `lgPeriod` | Day: `discounts`; span: People tab |
| Averages | CLASSIC `avgStrip`, `perAvg`, `cmpStrip` "Avg last 7 / 28 days", `hweekSheet` | `perAvg` for spans, `cmpStrip` for a day |
| Forecast accuracy | `fcCheck`, `todayLab` proof box, `tmCardBig` backtest, top-box range coverage, Insights › Forecast lab | `fcCheck` (day) + Forecast lab (method) |
| Food / material cost | `fcostCard`, `profitPage`, `dbPage` costs, `consumeCard`, `sumCard` materials, `svsCard` materials | Menu profit (per dish), Spends (`consumeCard`, bought vs used) |

---

## Heavy maths and reads

What loads many day logs or replays history during a draw, and whether it is remembered.

| Function | What it reads / computes | Runs when | Memoised? | Notes |
|---|---|---|---|---|
| `loadDay` / `loadDay0` (`6032-6040`) | one `vm_daylog/{day}` (large document) → IndexedDB `day:` (finished days), static JSON fallback, `prep()` | any card that needs a past day | yes: `CACHE` in memory (never evicted), in-flight dedupe `LDP`, IndexedDB | "Till date" keeps every day in memory |
| `dgLoad` (`9332-9333`) | `loadDay` for a list, 4 at a time | `tbMomentum`, `trendData`, `chRun`, `chRestH`, `dgMini`, `stCard`, `pdCard`, `pushCard`, `prepCard`, `rgReady` | waits for the top cards (`ESS`) | one `render()` before and after |
| `rgReady` (`9909`) | starts `dgLoad` for any missing day of a list | every Dishes sub-page and Day card draw (`dfBar`, `watchCard`, `varCard`, `steadyCard`, `consumeCard`, `periodTop`, `svsCard`, `cxCard`, `bvuCard`) | no (cheap check) | Day tab alone can ask for 56 + 28 + ~60 days |
| `loadPeriod` / `loadDetail` / `monthDoc` (`6149-6164`, `6132-6142`) | every day of a span, **one after another**; `monthDoc` builds and writes `vm_months/{m}` | opening a week / range / partial month; "Load hours…"; month snapshots (Trending all time, food cost, juice) | month snapshots: IndexedDB `month:` + 30-min freshness | sequential awaits make a range slow; a viewing browser writes snapshots |
| `dgDay` (`9317-9330`) | per-day aggregation (channel × lunch/evening, groups, items, bills `bs`) | most Sales and period dish/channel cards | past days in `DG.dd`; **today recomputed every call** | `takeData` alone calls it 3× per draw |
| `dlDay` / `dlAgg` (`9916-9931`) | a second per-day aggregation for the Dishes pages | Dishes Day cards, Analyse, By channel, Menu profit, Big bills, Groups & costs, `sumCard` | `dlDay` past days in `DLC`; `dlAgg` not memoised | `mergePage` runs `dlAgg` twice and clears the key cache each draw (`10088`) |
| `itemsOf` (`3763-3765`) | dish totals of a record set | `items()`, `fcostCard`, `juiceCard` on Dishes Day | no | 3× per Dishes Day draw (`10140`) |
| `simDays` / `simBase` (`5407-5439`) | today's hours vs every index day | `cmpStrip` (every top-box draw via `weekdayAvgK('sim2')`), `likeCard`, `hweekSheet`, any `weekdayAvg` call when "2 similar days" is the choice | **no** | with "2 similar days" chosen it runs ~10× per draw |
| `weekdayAvgK` (`2753-2772`) | filters + sorts `INDEX`, averages hours | ~20 calls per Sales draw (`cmpStrip` ×9, `usualByNow`, `takeData` ×3, `trendData`, `hourly`, `runLine`, `dayUsual`, `tbMomentum`, `sumCard`, `cmpChips`) | no | cheap each, many calls |
| `takeData` (`3657-3662`) | today's hours from bills + the yardstick | `takeHour`, `takeRun`, `noticeCard` | no | memoise per draw |
| `fcToday` (`6816-6817`) | live forecast | ~10 callers per draw | yes, per draw (`FC_MEMO`) | — |
| `fcModel` / `fcBacktest` (`6223`, `6606-6624`) | day plans; full backtest when history changes | first forecast use after history changes | yes: `FC_MC`, `FC_RC`, `FC_SC`, `FC_KEEP` by `fcSig()` | first build is the slowest single step |
| `fcRange` → `fcAcc` → `fcRecLoad` (`2054`, `2045`, `2042`) | **getDocs of the whole `vm_forecast` collection** | top box every draw (load at most every 30 min) | `FCA` by index size + load time | collection grows by one document a day, each with hourly entries |
| `tdBacktest` (`6962-6969`) | 30-day replay of four ways at the same clock time | `todayLab` (Forecasts fold, built while shut) | per 15-min slot + filter + index size | — |
| `tmBacktest` (`6916-6923`) | 30 finished days, three ways | `tmCardBig` (Forecasts fold) | by filter + index size | — |
| `fcLock` (`2279-2284`) | getDoc `vm_forecast/{day}` + first-writer transactions | every Live/Sales draw via `fcCheck` in the fold | per day state `FCL` | a write path started by drawing a card |
| `trendLong` / `mspGet` (`2093`, `3356`) | every month snapshot (built from day logs if missing) | Trending "This month" / "All time" | `MSP` 30 min | first "All time" can take minutes and writes `vm_months` |
| `stCard` (`8923-8983`) | `dgDay` for every past day in its range + 6-week share days | Sales (inside the shut fold), CLASSIC grid, period Overview | through `CACHE`/IndexedDB | "Since the start" = every day log |
| `gapsScan` (`7602-7666`) | up to 9 day logs + bank reconciliation, then `setDoc settings/pay_gaps` | every 30 min while Sales or Cash & bank is open with the phones token | `GAPS.scanAt` | background write started from Sales |
| `cashNowCalc` → `bnkLoad` (`3374`, `7269`) | Workers endpoint `hayat-phones /owner/bank` | `inHandCard`, `cashNowCard`, `moneyNowCard` | `BNK.at` (2 min) | only with the phones owner token |
| `loadCashHist` | getDocs `cashbook_hist` | `cbCard` (Sales fold, Cash & bank) | once per session | — |
| `cxLoad` (`3510`) | getDoc `cash_exp/{day}` | `spTodayStrip` each draw | 60 s | — |
| `ijLoad` (`10869-10871`) | getDoc `settings/dish_fc`, `settings/risk_daily` | `dfCard` | 30 min | — |
| `fxMonth`, `drink3m` (`8403`, `6890`) | 1 and 3 month snapshots | `fcostCard`, `juiceCard` | 30 min | — |
| `moreG` (eager folds) (`9511`) | — | `salesMore` (15 cards), `fcFold` (3–4), `pover2` (≈8) | — | shut folds still compute everything and start downloads (`stCard`, `svsCard`, `dgMini`, `pdCard`) |
| `period()` dead locals (`8535-8545`) | maps every discount / void / payment of the span into HTML | every period draw | — | never shown |

**Instrumentation that already exists:** `window.__PERF` (draw count, ms per card via `SAFE`), `FC_GEN`
(forecast rebuilds), `CARD_ERR` (cards that failed to draw).

**Biggest wins, in order:** build fold contents only when a fold is opened (and let `pmCard` /
`lgPeriod` start their own loads); memoise `simDays`, `takeData` and today's `dgDay` per draw;
delete the dead period cards, `cmp2` and the old merge path; load period days 4 at a time.
