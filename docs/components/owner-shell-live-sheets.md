# Owner app — shell, Live tab, sheets and pop-ups (component inventory)

Files: `owner.html` (one big IIFE script after the CSS), `owner-ux.js` (usage + Arrange).
Line numbers are for the committed version **v684** (commit `1cf9629`, `owner.html` 12,004 lines).
Usage bands are from the owner usage log (14 days to 23 Dec): High / Medium / Low / None. Sheets, overlays, the dock and
the top bar are **not measured** by `owner-ux.js` (it only watches cards inside `#main`), so they are marked n.a.

> Note for the next step: the working tree already holds an **uncommitted v685** (`connList`/`connLine`/`connSheet`,
> `needsMore`, `slowNow`/`slowAt`, `needsLine` on Sales). It is not described as live here; see the last section.

## Summary

**What this area is for.** The shell is the frame every owner page sits in: a one-line status bar at the top, the date bar
with Day / Week / Month and the calendar, the bottom dock (Live · Sales · Dishes · Around · Money · Phones · More), the More
sheet, find-on-page, the update bar, two full-screen overlays (🧾 new orders, 🍽 tables), live pop-ups for bills / voids /
spends / payments, picture-sharing, swipes, the render grouping and the scroll anchoring. The **Live** tab (`TAB='floor'`)
answers "what is happening in the shop right now"; the **sheets** are the drill-downs that every card opens (bill, why,
forecast, dish, day-by-day, settings).

**The 5 most important components**
1. **Needs you** (`alerts`) — the only place where live problems (kitchen late, tables waiting, bill printed not paid,
   counter waiting, delivery not dispatched, feed stale) are collected.
2. **Status line + stale bar** (`liveLine`, `staleBar`, `pcPulse`) — tells whether the numbers are live at all.
3. **Tables** (`floor`) and the **🍽 overlay** (`tblView`) — the live floor, one tap from any page.
4. **Bill sheet** (`drill`) — every bill tap in the app lands here.
5. **Why / forecast sheets** from the top box (`whySheet`, `fcSheet`, `fcxSheet`) — the top box is the most-used card in
   the app (Sales), and these are its explanations.

**Top problems**
- Live problems are only on Live (Medium use, every Live card Low/None); Sales (High use) shows none of them
  (`owner.html:1356` draws `alerts()` only when `TAB==='floor'`).
- Opening any past day unsubscribes today's log: no bill / void / VMENU-spend pop-ups and no live numbers until you come
  back (`watchDay` `owner.html:11020`, `alCheck` `owner.html:10964`).
- Two different rule sets for "Needs you" (`alerts` `owner.html:1369` vs `alertList` `owner.html:1302`), and the stale
  warning is drawn twice (`staleBar` `owner.html:2466` and `feedRows` STALE `owner.html:3695`).
- The kitchen's chicken-prep plan is published only while someone has Live drawn (`prepPublish` call inside `prepCard`,
  `owner.html:2445`); with Live used little, the kitchen screen's plan goes stale.
- Live repeats money cards that belong to Money and are never used: `inHandCard`, `payCard`, `billPayCard`
  (`owner.html:9797`); `inHandCard` is also on Sales and in the simple view.
- A redraw replaces `#main` with no typing guard (`renderNow` `owner.html:9760`), and every window resize redraws
  (`owner.html:11210`) — on phones the keyboard opening can close the input you just tapped (prep record boxes).
- Before the first bill of the day, Spends, Cash & bank, Bills, Cancellations, Customers and Pre-orders show the morning
  screen instead of their own page (`NODOC_OK`, `owner.html:9786-9787`).
- Wrong numbers on screen: Live strip % includes pre-bookings, the Sales box leaves them out (`owner.html:1244-1245` vs
  `1264`); Payments received shows times in UTC (`owner.html:6558`); the 🧾 badge counts 15 min but says "last hour"
  (`owner.html:2507`).
- Stale words and dead controls in sheets (details per entry): forecast sheet, pre-booking sheet, phone-app fold,
  Telegram sheet, "Hide forecast".

| Component | Use | Decision |
|---|---|---|
| Top status line (`liveLine`) | n.a. | keep — make it tappable to a connections sheet |
| Stale bar (`staleBar`) | n.a. | merge into Needs you / connections line |
| Date bar + calendar (`placeDay`, `calendar`) | n.a. | keep — calendar beyond 3 months |
| Day / Week / Month (`goSeg`) | n.a. | keep |
| Bottom dock (`dock`) | n.a. | rebuild — 5 tabs, same order day and week |
| More sheet (`#dockMore`) | n.a. | keep — Phones link moves here |
| Find on page (`fOpen`) | n.a. | keep |
| Update bar (`verCheck`) | n.a. | keep — fix "busy" test |
| 🧾 New orders overlay (`ordView`) | n.a. | keep — fix badge window |
| 🍽 Tables overlay (`tblView`) | n.a. | keep |
| Bill / void / add-on pop-ups (`alCheck`) | n.a. | keep — keep listening to today on past days |
| Money pop-ups (`alSpendWatch`, `alVmSpend`, `alPayPoll`) | n.a. | keep |
| Card ⋯ menu, picture, share (`cardFrame`, `cardPic`) | n.a. | keep |
| Render grouping / anchoring (`render`, `anchorGet`) | n.a. | keep — add a typing guard |
| Simple view (`simpleMain`) | None | hide (keep code) |
| Old card order (`CLASSIC`) | None (Live) | retire after a check |
| Morning screen (`dayStart`) | Medium (seen on Sales) | keep — give cards keys, let money pages open |
| owner-ux (usage, Auto order, Arrange, What I look at) | n.a. | keep — fix names, measure sheets |
| Live strip (`liveStrip`) | Low | keep — fix pre-booking % |
| Needs you (`alerts`) | Low | rebuild — one rule set, also on Sales |
| Forecast settings strip (`scnBar`) | n.a. | move into the forecast sheet |
| Roads hint line (`trfHint`) | n.a. | merge into Needs you / connections |
| In hand now (`inHandCard`) | None | move to Money |
| Next customer (`nextCust`) | Low | keep |
| News & alerts (`newsCard`) | Low | keep ⭐ items only, rest fold |
| Tables (`floor`) | Low (core) | keep |
| Shop phones (`shpCard`) | Low | rebuild — one line in Needs you |
| Payments received (`payCard`) | None | merge into Payment gaps (Money) |
| Card / GPay bills · money received (`billPayCard`) | None | merge into Payment gaps (Money) |
| Last order boxes (`lastGap`) | n.a. (unmeasured) | keep — give it a key |
| Demand ahead (`demandAhead`) | None | fold |
| Coming up (`comingUp`) | Low | move into 🔮 Forecasts fold |
| Outlook tabs (`outlook`) | Low | merge into 🔮 Forecasts fold |
| Yesterday / week / month strip (`dsOpen`) | Low | keep |
| 🔮 Forecasts fold (`fcFold`) | n.a. (new) | keep |
| More live details fold (`live2`: prep, riders, kitchens) | Low | keep shut; prep publish moves out |
| Bill sheet (`drill`) | n.a. | keep |
| Table sheet (`tableSheet`) | n.a. | keep |
| Why sheet (`whySheet`) | n.a. | keep |
| Forecast sheet (`fcSheet`) | n.a. | keep — fix words |
| Bills / Avg / Next 60 min sheet (`fcxSheet`) | n.a. | keep — redraw itself when loaded |
| Forecast diary (`fcDiary`) | n.a. | keep |
| Pre-booking sheet (`preSheet`) | n.a. | keep — fix threshold text |
| Closing time sheet (`hoursSheet`) | n.a. | keep |
| Dish / group sheet (`dishSheet`) | n.a. | keep |
| Day-by-day sheet (`hweekSheet`) | n.a. | keep |
| Hour detail (`hourCompare`, `hourDetail`) | n.a. | keep |
| Kitchen timing (`kitchenSheet`) | n.a. | keep |
| Telegram sheet (`tgSheet`) | n.a. | keep — fix words |
| Our accounts (`acSheet`) | n.a. | keep |
| Dead Live code (`newsTop`, `unrealized`, `dishPace`, `chFc`, `newOrders` on Live) | None | delete or keep as library |

---

## 1. Shell

### Top line (`.top`: `h1`, `#live`, `#pc`, `#bell`, `#ordBtn`, `#tblBtn`, ⌂ Apps, `#verTag`)
- **Where:** owner app › every page, fixed at the top. Phone (≤700 px): one slim line — HAYAT + status + 🧾 / 🍽 only when
  active; bell, Apps and version are hidden (`owner.html:1097`). Laptop: also the date bar, bell, ⌂ Apps, version.
- **Answers:** "is the app live, and is anything waiting" — owner.
- **Data:** none of its own (status from `liveLine`, badges from `ordBadge` / `tblBadge`).
- **How:** static HTML `owner.html:1134-1143`; slides away on scroll down (`body.tophid`, `owner.html:9642`).
- **States:** phone vs laptop differ (see above); `#pc` is kept hidden for old code.
- **Cost:** none.
- **Use:** n.a.
- **Problems:** the phone CSS comment says "Alerts, orders, tables … live in More" but 🧾 / 🍽 now show in the top line
  (`owner.html:1094`, stale comment). The bell is unreachable on phones except through More › Settings.
- **Decision:** keep — it is the only always-visible place; it should carry a red/amber problem count.

### Status line (`liveLine`, aliases `stamp`, `healthPill`; `pcPulse`)
- **Where:** top line, `#live` (`owner.html:11160`).
- **Answers:** "are these numbers live?" — owner. Plain words, grey (nothing to do) / green dot (live) / red dot (look at it).
- **Data:** `vm_meta/health` listener (shop PC watchdog, every 5 min: `at`, `tasks['Hayat Day Log']`), `DOC.updatedAt`
  (`vm_daylog/{day}` listener), `settings/shophours`, `OHS` (first usual bill hour via `firstUsual`).
- **How:** `pcPulse` (`owner.html:2465`) = PC checked in within 12 min and the Day Log task ok. Red: can't reach the sales
  data (`LIVE_ERR`), PC silent > 12 min, Day Log not sending, no change > 15 min without a pulse, no bill well past the
  usual first hour. Grey: past day ("final"), shop closed, waiting for first bill.
- **States:** live / past day / period (shows the span) / before first bill / after closing ("Shop closed · PC asleep").
- **Cost:** redrawn every render and every 60 s.
- **Use:** n.a.
- **Problems:** the reason is only in the `title` tooltip (task names not running, disk) — not reachable on a phone.
  Not tappable.
- **Decision:** keep — make it a button that opens one "connections" sheet (PC, bills feed, phones, Telegram, traffic, news).

### Stale bar (`staleBar`)
- **Where:** top of Live and Sales (`kpis`), simple Today; live day only, open hours only (`owner.html:2466`).
- **Answers:** "the shop PC has stopped sending / is it just quiet?" — owner.
- **Data:** `vm_meta/health`, `DOC.updatedAt`, `settings/shophours`.
- **How:** pulse ok and no change ≥ 30 min → calm green "a quiet spell, not a fault"; PC silent > 12 min → orange warning;
  PC on but Day Log silent ≥ 10 min → warning; no pulse info and ≥ 15 min → warning.
- **States:** hidden on past days, before 06:00 business time and after closing.
- **Cost:** trivial.
- **Use:** n.a. (not tracked: it has no `data-ck`).
- **Problems:** says the same thing as the status line and as the STALE row inside Needs you (`feedRows`,
  `owner.html:3695`) — three places, slightly different rules (12 / 15 / 30 / 10 min).
- **Decision:** merge — one connections line at the top of Needs you, the status line keeps the one-word state.

### Date bar (`.tday`: `#dPrev`, `#dPick`, `#dNext`, `#dToday`; `placeDay`, `stepDay`, `setDay`)
- **Where:** phone: inside the dock above the tabs (thumb reach, `placeDay` `owner.html:9469`); laptop: top bar.
- **Answers:** "which day am I looking at; go to another" — owner.
- **Data:** `DAYS` (days with a log), `INDEX`.
- **How:** ‹ › step to the previous / next day that has a log (`stepDay`, `owner.html:11186`); in a week / month they step a
  week / month (`stepPer`). Label = weekday + date, sub = "live", "as of hh:mm ⏪" (time slider) or the day's sales.
  Today button shows only away from today (always on Spends, `owner.html:9458`). Arrow keys ← → step days on laptops.
- **States:** › hidden on today; in a custom range ‹ › hidden.
- **Cost:** `setDay` re-subscribes the day log and resets replay / similar-day state.
- **Use:** n.a.
- **Problems:** the day pill's sub-line shows that day's sales for past days — a number the eye reads as "today".
- **Decision:** keep.

### Calendar pop-up (`calendar`, `#calPop`, `goRange`)
- **Where:** tap the date pill (`owner.html:11191`). Phone: full width, this month and quick chips at the bottom.
- **Answers:** "jump to a day or a span" — owner.
- **Data:** `INDEX` (shading = size of the day), `perSales` for each month's total.
- **How:** last three months of squares, darker = bigger day; tap a day with data; chips Today / This week / This month /
  Last month / Last 30 days / Range….
- **States:** days without a log are not tappable.
- **Cost:** small.
- **Use:** n.a.
- **Problems:** only 3 months back although the history starts in July; older days only by ‹ stepping.
- **Decision:** keep — add month paging.

### Day / Week / Month switch (`#dSeg`, `goSeg`, `segSpan`, `perKind`, `spanName`)
- **Where:** beside the date (phone: in the dock).
- **Answers:** "one day, the week or the month holding it" — owner.
- **Data:** month snapshots / day docs through `loadPeriod`.
- **How:** Week = Mon–Sun holding the shown day, Month = calendar month, never past today (`owner.html:9489`).
- **States:** a custom range lights none of the three.
- **Cost:** `loadPeriod` (period pages are another inventory).
- **Use:** period pages Low (p/overview).
- **Problems:** none found in the switch itself.
- **Decision:** keep.

### Bottom dock (`dock`, `#dockTabs`, `swipeTab`)
- **Where:** fixed bottom, every page (`owner.html:9409`). Hides while scrolling down, back on scroll up.
- **Answers:** "go to a page" — owner.
- **Data:** none (badges: `#liveN` busy tables on the Live icon).
- **How:** day view: Live · Sales · Dishes · Around · Money + 📞 Phones link + More (7 cells). Week / month: Live (jumps to
  today) · Sales · Money · Dishes + Phones + More. Simple view: Today · Days · Money · Dishes + Analysis.
  Swipe left / right on the page = next / previous tab (`swipeTab`, `owner.html:8653`).
- **States:** day / period / simple differ (above).
- **Cost:** rebuilt on every render (and runs `fcRecord` for the hourly forecast log, `owner.html:9446`).
- **Use:** n.a.
- **Problems:** the code comment promises "the SAME five tabs for a day and for a week / month" (`owner.html:9413`) but the
  day view has 7 cells and Money / Dishes swap places between day and week (`owner.html:9418-9420`) — the thumb target
  moves when you switch. 7 cells on a 360 px phone is ~50 px each with 12 px labels (`owner.html:432`). The Phones link
  opens another app in a new tab from a tab bar. `dock()` doing the forecast logging is a hidden side effect.
- **Decision:** rebuild — 5 tabs in one fixed order for day and week (Live · Sales · Money · Dishes · More); Phones and
  Around go to More; move `fcRecord` out of `dock()`.

### More sheet (`#dockSheet`, `#dockMore`; groups Pages / Other apps ↗ / Settings)
- **Where:** More tab.
- **Answers:** "everything that is not a main tab" — owner.
- **Data:** settings toggles in localStorage (`hayat-alerts`, `hayat-view`, `hayat-classic`); owner-ux adds ✎ Arrange and
  📊 What I look at before the version.
- **How:** Pages (day): Insights, Bills, Cancellations, 👥 Customers, 📦 Pre-orders, ▶ Replay, 🍽 Tables now, 🧾 New orders
  (with badges). Pages (period): Insights, Around us, People, Cancellations, Customers, Pre-orders. Other apps: Menu &
  prices, Kitchen app, Cashier page, Captain, Phones, Phone apps, 3D site, Shop PC files, All apps. Settings: Our accounts,
  Telegram alerts, Alerts on this phone, Simple view, back to current order (CLASSIC only), Arrange, What I look at,
  version, Sign out here (second tap confirms). The magnifier in its header opens Find.
- **States:** the More tab label shows the page name while a More page is open.
- **Cost:** none.
- **Use:** n.a.
- **Problems:** "Around us" is in Pages only for a week / month (it is a dock tab on a day) — inconsistent. Find is hidden
  behind More.
- **Decision:** keep — becomes the home for Around, Phones and Find once the dock is cut to 5.

### Sub-tab row (`subNav`, `subDock`)
- **Where:** pages with sub-pages (Insights, Money, Dishes); on phones moved into the dock above the tabs (`owner.html:9465`).
- **Answers:** "which part of this page" — owner.
- **Data:** `TSUB`, remembered last sub-page `TLAST`, `hayat-insmore`.
- **How:** first 5 chips + "⋯ more" for Insights (`SUBPRIM`).
- **States:** —
- **Cost:** none.
- **Use:** n.a.
- **Problems:** none in this area.
- **Decision:** keep.

### Page head (`pgHead`)
- **Where:** top of every day page (`owner.html:9403`). Live and Sales carry "🔍 Similar days".
- **Answers:** "which page, which day" — owner.
- **Data:** `PG_N`.
- **How:** page name + day + one line of what the page shows.
- **States:** Customers / Pre-orders / Busyness history show no date (all days).
- **Cost:** none. **Use:** n.a.
- **Problems:** on Live the "🔍 Similar days" link opens an Insights page that has no chip of its own.
- **Decision:** keep.

### Find on page (`#fbar`, `fOpen`, `fRun`, `fOthers`, `fGo`, `fAfter`)
- **Where:** magnifier in the More sheet header (`owner.html:9617`).
- **Answers:** "where is that number / word" — owner.
- **Data:** localStorage `hayat-find` (headings learned per page).
- **How:** marks every match, ↑ ↓ / Enter walk them, opens closed folds on the way, survives live redraws; "On other pages"
  offers pages whose headings matched before.
- **States:** —
- **Cost:** marks re-applied after every render while open.
- **Use:** n.a.
- **Problems:** two taps deep (More › magnifier); no keyboard shortcut on laptops.
- **Decision:** keep.

### Update bar (`verCheck`, `verTag`, `verReload`, `#verBar`)
- **Where:** thin bar under the top line (`owner.html:2399`).
- **Answers:** "is a newer owner page published" — owner.
- **Data:** HEAD request of `owner.html` (ETag / Last-Modified) every 5 min and on return; sessionStorage
  `hayat-vertried`.
- **How:** bar "🔄 New version ready · tap to update" (✕ = not now); back after 10+ min away with a newer page → reloads by
  itself unless busy.
- **States:** —
- **Cost:** one small HEAD request every 5 min.
- **Use:** n.a.
- **Problems:** the "busy" test looks for `.sheet.open, .sheetbg.open, .fcset.open` (`owner.html:2408`) but owner sheets
  are `.sheetwrap` elements and `.fcset` never gets `open`, so a self-reload can drop an open sheet.
- **Decision:** keep — test for `body>.sheetwrap` / `#tblv` instead.

### 🧾 New orders overlay (`ordView` + `newOrders`, opened by `tblView` with `TBLV='ord'`)
- **Where:** top-line 🧾 (shown only when there are new bills), More › Pages › 🧾 New orders, Live's "🧾 New orders, last
  hour ›" button (`owner.html:2523`).
- **Answers:** "what came in during the last hour" — owner.
- **Data:** `DOC` records; add-ons seen while open from localStorage `hayat-ao`.
- **How:** the last-order boxes (`lastGap`) on top, then bills made + add-on KOTs of the last 60 min, newest first (6 on a
  phone, 9 on a laptop); tap = bill sheet on top.
- **States:** today only; past day → "No new orders".
- **Cost:** redrawn after every render while open.
- **Use:** n.a.
- **Problems:** the 🧾 badge counts bills of the last **15** minutes but its title says "in the last hour"
  (`ordBadge`, `owner.html:2507`) while the overlay lists 60 minutes.
- **Decision:** keep — one window (60 min) for badge, title and list.

### 🍽 Tables & counter overlay (`tblView`, `tblBadge`)
- **Where:** top-line 🍽 (only when a dine table is busy), More › Pages › 🍽 Tables now (`owner.html:2475`).
- **Answers:** "which tables and tokens are open right now, how long a table usually takes" — owner.
- **Data:** `DOC`, `vm_meta/floor` (`FLOOR`).
- **How:** full-screen `floor()` + "⏱ Table time ~n min · counter ~n min" (median order→paid of today's paid bills,
  counter bills under a small amount left out); tap busy table = bill, free table = table sheet; Esc / ✕ / Back closes.
- **States:** past day = that day's floor; `#tblBtn` hidden when nothing is busy.
- **Cost:** redrawn after every render while open.
- **Use:** n.a.
- **Problems:** the 🍽 icon disappears exactly when no table is busy, so on a quiet evening there is no way to the overlay
  from the top line (More only).
- **Decision:** keep.

### Bill / add-on / void pop-ups (`alCheck`, `alToast`, `alBar`, `alGone`, `alBeep`)
- **Where:** stacked toasts (max 3 on a phone, 4 on a laptop), any page, live day only (`owner.html:10946-10990`).
- **Answers:** "a new bill / an add-on / a void just happened" — owner.
- **Data:** each `vm_daylog/{today}` snapshot vs the previous one; localStorage `hayat-ao` (add-ons), `hayat-alerts`.
- **How:** first snapshot = baseline; new record with an amount = 🧾 (₹0 KOT waits until it has an amount), more `edits` =
  ✂ void (lower beep, 30 s), more KOTs / item qty with a higher total = ＋ add-on; tap = bill; swipe / ✕ = dismiss; tab
  title flashes; phones vibrate.
- **States:** off with `hayat-alerts=off`; nothing while viewing another day.
- **Cost:** per snapshot, small.
- **Use:** n.a.
- **Problems:** `alCheck` returns when `DAY!==bizToday()` and `watchDay` drops today's listener when a past day is opened
  (`owner.html:10964`, `11020`) — browsing history silences every live alert. Only while this browser has the app open.
- **Decision:** keep — keep a second listener on today while a past day is shown.

### Money pop-ups (`alSpendWatch`, `alVmSpend`, `alPayPoll`)
- **Where:** same toast stack (`owner.html:10991-11017`).
- **Answers:** "the cashier entered a spend / VMENU got a spend / money came in or went out" — owner.
- **Data:** `cash_exp/{today}` listener (cashier page), `DOC.purchases` / `DOC.payments`, phones Worker
  `/owner/pay?dir=all` polled every 60 s with the token in localStorage `hayat-phones-own`.
- **How:** baseline on first look, then a toast per new / changed line or payment (in = 💰, out = 📤).
- **States:** needs the phones token for payments; VMENU spend toasts only while today is shown.
- **Cost:** one Worker call a minute while the page is visible (in addition to `shpLoad`'s own call to the same endpoint).
- **Use:** n.a.
- **Problems:** `/owner/pay` is fetched twice (here and by `shpLoad` every 2 min); VMENU spend pop-ups share the past-day
  silence above.
- **Decision:** keep — one shared payment poll.

### Pop-up back / double-tap module (anonymous IIFE after `bigBills`)
- **Where:** every `body>.sheetwrap` and `#tblv` (`owner.html:2244-2255`).
- **Answers:** phone Back closes the top pop-up, not the page; double tap / double click closes.
- **Data:** `history.pushState({hayatPop})`.
- **How:** a MutationObserver pushes one history step per open pop-up and pops them when closed by ✕.
- **States:** — **Cost:** tiny. **Use:** n.a.
- **Problems:** pop-ups that are not `.sheetwrap` (`#uxRep`, `#calPop`, `#kitWrap`) do not get Back.
- **Decision:** keep.

### Card ⋯ menu on phones (`cardFrame`)
- **Where:** every card title on phones ≤640 px (`owner.html:2488`).
- **Answers:** keeps titles on one line; 🖼 / 📤 / ⏱ / 📅 move into a ⋯ menu; chart compare controls fold into "⚙ Compare
  with …".
- **Data:** in-memory `CFO`.
- **How:** moves the real buttons (handlers kept); runs in `renderNow` before anchoring.
- **States:** laptop unchanged. **Cost:** DOM walk per render (also called again from `ordBadge`). **Use:** n.a.
- **Problems:** called twice per render (`renderNow` and `ordBadge`).
- **Decision:** keep.

### Card picture and share (`addPics`, `addShare`, `cardPic`, `cardPic0`, `picSplit`, `shareText`, `cardText`)
- **Where:** 🖼 and 📤 on every card title (`owner.html:11126-11127`), 🖼 in the Why and dish sheets.
- **Answers:** "send this card to someone" — owner.
- **Data:** loads `assets/html-to-image.js` on first use.
- **How:** picture of the card without chips / inputs + a caption line of what is selected; tall sheets cut into pages at
  gaps (`picSplit`); phones use the share sheet; 📤 = text version to WhatsApp.
- **States:** phone share sheet vs laptop preview with Save / Copy.
- **Cost:** only when used.
- **Use:** n.a.
- **Problems:** two share buttons per card (picture and text) — on laptops both sit in every title.
- **Decision:** keep.

### Render grouping (`render`, `renderNow`, `render0`, `SAFE`, `ckTag`)
- **Where:** core (`owner.html:9750-9779`).
- **Answers:** draws the page; a card that throws shows "⚠ This card could not draw" instead of blanking the page.
- **Data:** —
- **How:** taps / keys redraw at once; snapshots are grouped (≥0.4 s, 1.2 s while loading); `SAFE` wraps cards and adds
  `data-ck`; a full redraw also every 60 s (`owner.html:11293`).
- **States:** a page-level throw shows a red note with "reload".
- **Cost:** a Live redraw builds every card including the shut folds (forecast fold, prep, riders, kitchens).
- **Use:** n.a.
- **Problems:** no focus / typing guard — `#main.innerHTML` is replaced while someone types (prep record inputs, news,
  find is outside `#main` and safe); every window resize redraws (`owner.html:11210`), which on Android fires when the
  keyboard opens.
- **Decision:** keep — skip a background redraw while an input inside `#main` has focus.

### Scroll anchoring (`anchorGet`, `anchorSet`, `ancTake`, `ckHold`)
- **Where:** core (`owner.html:9726-9748`).
- **Answers:** the card under the reading line stays still through live redraws; loading cards keep last height.
- **Data:** localStorage `hayat-ckh`.
- **How:** reading line = a third down the screen; ResizeObserver re-pins.
- **States:** — **Cost:** small. **Use:** n.a.
- **Problems:** cards without `data-ck` (last-order card, morning-screen cards) cannot be anchors.
- **Decision:** keep.

### Folds (`moreG`, `moreWire`, `MOREG`)
- **Where:** "More …" `<details>` on Live and Sales (`owner.html:9511`).
- **Answers:** keeps rarely used cards one tap away.
- **Data:** localStorage `hayat-more` (open state per key).
- **How:** `shut=1` folds start closed (`live2`, `sales3`, `fcfold`, `spmore`); others start open.
- **States:** —
- **Cost:** the fold's cards are built even when shut.
- **Use:** `mg:live2` Low, `mg:live` None.
- **Problems:** a shut fold still pays the full build cost every redraw.
- **Decision:** keep — build a shut fold's body lazily on open.

### Simple view (`VIEW`, `setView`, `simpleMain`, `daysSimple`, `topDishes`, `needsYou`, `alertList`)
- **Where:** More › Settings › ◧ Simple view (`owner.html:1320`). Pages Today · Days · Money · Dishes + "Analysis".
- **Answers:** a short version for partners / family.
- **Data:** same as the full view; localStorage `hayat-view`, `hayat-view-v298`.
- **How:** Today = stale bar, top box, 5 biggest bills, In hand now, Needs you (`alertList`, max 4), Sales by hour, top 5
  dishes; Days = last 14 days bars + This week / month / last month; Money / Dishes = short lists.
- **States:** —
- **Cost:** low.
- **Use:** None (every `s/` key).
- **Problems:** its Needs you uses `alertList` (`owner.html:1302`), a second copy of the rules without "kitchen running late"
  and "delivery not dispatched".
- **Decision:** hide — keep the code, drop the menu item; if kept, share one alert function.

### Old card order (`CLASSIC`, `setClassic`, `layoutFoot`)
- **Where:** per device (localStorage `hayat-classic`); More › Settings shows "✦ Back to the current card order" only on a
  device already on it.
- **Answers:** the pre-v367 Live / Sales layout.
- **Data:** —
- **How:** separate branches in `kpis` and `render0` (`owner.html:1354-1356`, `9794`, `9796`).
- **States:** —
- **Cost:** a second layout to keep in step with every change.
- **Use:** `d/floor|mg:live` None; no sign of current use.
- **Problems:** doubles every Live / Sales change; outlook in CLASSIC hides the "Days like today" tab but a saved
  `hayat-out=like` then shows the today card with no tab lit (`owner.html:9516-9518`).
- **Decision:** retire after checking no device still has `hayat-classic=1`.

### Morning screen (`dayStart`, `wireDayStart`, `lastOpen`, `firstUsual`) and the loading card
- **Where:** today before the first bill, on any day tab not in `NODOC_OK` (`owner.html:9786-9787`, `9689`). Loading card
  "Loading today's sales…" while the first snapshot is awaited (`owner.html:9785`).
- **Answers:** "what to expect today, how yesterday went, week and month so far" — owner, mornings.
- **Data:** `fcModel` (forecast), `vm_prebook/{day}`, `INDEX`, `OHS`, `settings/weather` (rain line).
- **How:** cards ☀️ Today's outlook, 🌙 Yesterday / Last open day (vs usual), 📅 So far (week / month), 🔎 Analysis;
  amber warning when it is past the usual first bill + 1 h and nothing arrived.
- **States:** only today; a past day without a log shows "No day log … Is the shop PC running Hayat Day Log?".
- **Cost:** may run the forecast backtest (`fcBacktest`) on first draw.
- **Use:** Medium (seen on the Sales tab), Low on Live.
- **Problems:** its cards have no `data-ck`, so usage keys carry the date ("h:yesterday fri dec") and fragment
  (`owner.html:9701-9706`); Spends, Cash & bank, Bills, Cancellations, Customers and Pre-orders are not in `NODOC_OK`, so
  before the first bill they show this screen instead of today's spends / all-days pages (`owner.html:9786`). The loading
  card is seen for minutes (Low use) — first load is slow on phones.
- **Decision:** keep — add keys; let money and all-days pages draw with no day log.

### owner-ux.js — usage capture, Auto order, Arrange, What I look at, fixed orders
- **Where:** loaded by `owner.html`; menu items in More › Settings (`owner-ux.js:259-266`).
- **Answers:** "what do I actually look at", arrange cards per device, cards used most move up once a day.
- **Data:** writes `owner_ux/{day}_{device}` every 60 s and on hide (`owner-ux.js:92-102`); reads `owner_ux` of the last
  14 days once a business day (`aggLoad`, `owner-ux.js:111`) and 7 days for the report; localStorage `hayat-ux`,
  `hayat-uxagg`, `hayat-autoord`, `hayat-layout`, `hayat-dev`.
- **How:** seconds per card while ≥50% on screen and someone touched in the last 3 min, taps per card, fold opens;
  Auto order swaps only used cards (score ≥120) inside each grid; `PIN`, `FIX` (Sales), `FIXL` (Live: Needs you −50, Next
  customer −40, fold cards 30–32), `FIXB` (Spends) override.
- **States:** a hand arrangement switches auto order off for that page.
- **Cost:** a 1 s timer; one Firestore write a minute while the app is open.
- **Use:** n.a.
- **Problems:** `NAMES` lacks many current cards (`inHandCard`, `shpCard`, `payCard`, `billPayCard`, `dsOpen`,
  `cashNowCard`, `gapsCard`, `spTodayStrip`, `peakCard`, `liveStrip`…) and `PAGES` lacks Around, Cancellations,
  Customers, Pre-orders, Busyness history, Google & Insta, Kitchen; `'d/items'` is listed twice (`owner-ux.js:25-43`) —
  the report shows raw function names. Sheets, overlays and the dock are never measured (`cardsIn` only reads `#main`,
  `owner-ux.js:45`). Cards without `data-ck` get title keys that change with the date.
- **Decision:** keep — fix the name maps; count sheet opens and dock taps.

### Sign-in remembered (`ownMe`, `ownResign`, Sign out here)
- **Where:** `go()` (`owner.html:11235-11249`); Sign out in More › Settings.
- **Answers:** no code every time on this browser.
- **Data:** localStorage `hayat-owner-me`; writes `staff/{uid}` to re-sign as office.
- **How:** if the shared anonymous sign-in was replaced by another app, quietly re-signs; refused = the sign-in form with
  the name preselected.
- **States:** — **Cost:** one write on boot when needed. **Use:** n.a.
- **Problems:** the code is kept in the browser in plain text (agreed earlier; still worth knowing).
- **Decision:** keep.

### Boot (`go`, `watchDay`)
- **Where:** page load (`owner.html:11240`).
- **Answers:** today's bills first, then what the top cards need, then everything else.
- **Data:** `vm_daylog/{today}` listener first; then about 35 document listeners (`vm_meta/floor`, `vm_meta/health`,
  `settings/*` …), `vm_prebook` for today and tomorrow, a **collection** listener on `cashbook`, `vm_meta/days`,
  `settings/ohours`, weather, traffic, Instagram, etc.
- **How:** three stages (`WD_FIRST`, `ESS`).
- **States:** "Still waiting for the database … ↻ Try again" after 10 s.
- **Cost:** heavy first load on phones (several large settings documents); the `cashbook` listener reads every document.
- **Use:** n.a.
- **Problems:** see loading card above.
- **Decision:** keep — measure first-load time per stage.

---

## 2. Live tab (`TAB='floor'`)

Current card order (`owner.html:1356-1357`, `9797`): top part = stale bar · **Live strip** · **Needs you** (live day) ·
forecast settings strip (when opened on Sales) · roads hint line; grid = In hand now · Next customer · News (here when
something matters) · Tables · Shop phones · Payments received · Card / GPay bills · Last order boxes · Demand ahead ·
Coming up · News (here otherwise) · Outlook · Yesterday strip; then 🔮 Forecasts fold (shut) · More live details fold
`live2` (shut) · old-order footer.
Old card order (`owner.html:9796`): Needs you is a grid card, prep and riders sit in the grid, and a `live` fold (open)
holds Outlook + Kitchens. Page use: Medium (14 days); every card Low or None.

### Live strip (`liveStrip`)
- **Where:** Live › top, both orders (`owner.html:1243`).
- **Answers:** "how much so far, how many bills, ahead or behind, where it will close" — owner.
- **Data:** `DOC`; `usualByNow` (INDEX / OHS hours, "Compare with" choice `CMPSEL`); `fcToday` + `vm_prebook`.
- **How:** customer bills Dine + CO + Delivery, paid + unpaid; ±% vs usual by now; "~by closing" when ≥₹300 is still
  to come; tap = Sales.
- **States:** past day = "Sales · <day>" without % or forecast.
- **Cost:** `fcToday` (memoised per render).
- **Use:** Low.
- **Problems:** the % counts pre-bookings (`tot` includes them, `owner.html:1244-1245`) while the Sales top box leaves them out
  (`owner.html:1264`) — on a catering day Live and Sales give two different %.
- **Decision:** keep — use the same "pre-bookings out" rule.

### Needs you (`alerts`, `feedRows`)
- **Where:** Live › top part on the live day (current order); first grid card in the old order (`owner.html:1369`).
- **Answers:** "what is waiting too long right now" — owner.
- **Data:** `DOC` records; `settings/kitchen` prep times (`KSET`); `vm_meta/floor`; `vm_meta/health`; `INDEX` for
  spends-not-entered (`spMissData`).
- **How:** per open bill: bill printed not paid >10 min (bad >25, not deliveries), dine seated >75 min (bad >110), counter
  token >15 min (bad >30), delivery open >90 min (bad >150), delivery not dispatched >35 min (bad >60), kitchen running
  late (`lineState`, an estimate); plus "spends not entered for N days this month"; `feedRows` adds NO FEED (no floor
  layout) and STALE (no change >10 min and no PC pulse). Header counts edits / voids today.
- **States:** hidden on past days; "all calm" when empty.
- **Cost:** small.
- **Use:** Low.
- **Problems:** not shown on Sales, the most-used page; a second rule set lives in `alertList` (`owner.html:1302`);
  "kitchen running late" comes from a prep-time model, not from the kitchen (`owner.html:1381`, `2623-2629`), so it can
  flag served food; sorting uses `parseInt(ago)` on rows with an empty age (spends row) (`owner.html:1387`); STALE
  duplicates the stale bar; the header "edits/voids" counts every edit, not only voids.
- **Decision:** rebuild — one rule function used by Live, Sales (one line), simple view and Telegram.

### Forecast settings strip (`FCSET`, `scnBar`) and roads hint line (`trfHint`)
- **Where:** under the top part on Live and Sales when ⚙ forecast settings was opened (only Sales' top box has the gear)
  (`owner.html:7095`, `7090`).
- **Answers:** pessimistic / neutral / optimistic outlook, closing time, + pre-booking; "roads busier / quieter than usual".
- **Data:** localStorage `hayat-fc-scn`; `settings/shophours`; `vm_prebook`; traffic readings (`TRR`, `trfUsual`).
- **How:** scenario buttons, links to the closing-time and pre-booking sheets; the roads hint needs a reading ≤45 min old.
- **States:** live day only.
- **Cost:** small. **Use:** n.a.
- **Problems:** "Hide forecast" (`#fcHide`, `owner.html:7095`) has no handler — dead since the forecast became always on;
  the strip can be opened only from Sales but then also shows on Live; the roads line renders an empty `.fcline` div most
  of the time.
- **Decision:** move — scenario / closing time / pre-booking into the forecast sheet; roads hint into the connections /
  Needs you line.

### In hand now (`inHandCard`)
- **Where:** Live › grid first card; also first card on Sales (`owner.html:9795`) and in simple Today (`owner.html:7822`).
- **Answers:** "cash + bank that should be with us now" — owner.
- **Data:** `moneyNow` → `cashNowCalc` / `balDay` (VMENU till close, `cashbook`, `cashbook_hist`, `cash_exp`), bank SMS
  rows (phones Worker `/owner/bank`).
- **How:** yesterday's count + today's cash and bank bills − spends; bank from the last SMS when the feed is on.
- **States:** today only.
- **Cost:** moderate (cash chain).
- **Use:** None (Live and Sales).
- **Problems:** the same money is on Sales (`cashNowCard`) and Money › Cash & bank (`moneyNowCard`) — three cards.
- **Decision:** move — Money › Cash & bank only.

### Next customer (`nextCust`, `ncAt`, `ncBack`, `ncTrack`)
- **Where:** Live › grid, pinned near the top (`FIXL`) (`owner.html:1523`).
- **Answers:** "when the next new customer is likely, which channel, about how much; get ready in a rush" — owner, floor.
- **Data:** past day docs (`dgDay` via `dgLoad`, IndexedDB cache); localStorage `hayat-nclog`, `hayat-ncopen`.
- **How:** per-minute arrival rate from the last 8 same weekdays + last 14 days, × today's pace; wait range (25th–75th),
  channel share, usual amount; "Next 3 customers" table opens by itself in a rush (≥2.5 expected in 30 min) with a "Get
  ready" line (keep a rider free). Replay score of the last 14 days runs in idle time.
- **States:** today only; "Closed for today" after closing; "Learning from N past days…" on first load.
- **Cost:** first load reads many past day documents; replay ~2 s once (idle).
- **Use:** Low (highest of the Live cards).
- **Problems:** long notes (replay, live score) push the useful line down on phones; the amount guess is admittedly rough.
- **Decision:** keep — fold the "how right is this" notes.

### News & alerts (`newsCard`, `newsLoad`, `newsWhy`, `newsImp`)
- **Where:** Live › grid; near the top when an item matters for the shop or is pinned 📌, lower down otherwise
  (`owner.html:1573`).
- **Answers:** hartal / school holiday / rain alert / road trouble / big match / prices near us — owner.
- **Data:** `news/{today}`, `news/{yesterday}`, `settings/news_health` (read every 10 min); writes
  `news/{day}.items.{id}.ok` (📌).
- **How:** same story grouped (3+ shared words), betting pages dropped, other-state hartals not starred; 3 stories + "All N".
- **States:** today only.
- **Cost:** 3 document reads every 10 min.
- **Use:** Low.
- **Problems:** long list for a card that is rarely tapped; the note tells the owner to use nudges "⚙ on the top box",
  which is on Sales, not Live.
- **Decision:** keep — only ⭐ / 📌 items on Live, the rest folded.

### Tables (`floor`, `lineState`)
- **Where:** Live › grid (wide); also the 🍽 overlay (`owner.html:2584`).
- **Answers:** "which tables are busy, how long, how much, what is late, who is waiting to pay; counter and delivery tokens"
  — owner, floor.
- **Data:** `DOC` records, `vm_meta/floor`, `settings/kitchen` (prep times).
- **How:** halls with busy tables open, all-free halls folded; tile = age, amount, waiter, KOTs, "Bill printed hh:mm · n m
  waiting to pay", "n late / cooking / served" (estimate); counter / delivery tiles (late after 20 / 90 min); tap busy = bill,
  free = table sheet.
- **States:** past day = free tiles with that day's turns; no floor layout = "Waiting for the shop PC to send the floor".
- **Cost:** small.
- **Use:** Low (was the most tapped Live card all-time).
- **Problems:** kitchen state is an estimate (see Needs you); no seat counts from the shop PC, so "covers" stay blank.
- **Decision:** keep.

### Shop phones (`shpCard`, `shpLoad`, `shpAuto`, `shpGet`)
- **Where:** Live › grid (`owner.html:6490`).
- **Answers:** "are the shop phones on; calls in, answered, not picked; who was never called back; regulars who called" —
  owner.
- **Data:** phones Worker `/owner/devices`, `/owner/data`, `/owner/pay`, `/owner/callers` (every 2 min max),
  `/owner/login` with the remembered office sign-in; localStorage `hayat-phones-own`.
- **How:** per phone: on / quiet (no check-in 15 min), battery, battery not unrestricted, app version / update waiting,
  settings off; calls in / answered / not picked / never called back (no later connected call to that number on any
  phone); 🔁 regulars; links to Listen / Control in the phones page; "⬇ Get the phone app" fold.
- **States:** no token → one line "Signing in to the phone logs…" / "open 📞 Phones"; error keeps the last copy.
- **Cost:** 4 Worker calls every 2 min while Live is drawn.
- **Use:** Low.
- **Problems:** the phone-app fold says "One app for every shop phone. The pairing code decides…" while it offers two apps
  and pairing codes were removed (`owner.html:6474`); a long card for what should be two warnings; the problems it finds
  (phone quiet, never called back) reach the owner only if he opens Live.
- **Decision:** rebuild — phone quiet / not called back go into Needs you; the card shrinks to one line + link.

### Payments received (`payCard`, `payMatch`)
- **Where:** Live › grid, today, only with the bank feed (`owner.html:6554`).
- **Answers:** "each GPay / bank money-in text, and the bill it paid" — owner.
- **Data:** `SHP.pay` (phones Worker `/owner/pay`), `DOC`.
- **How:** amount ±₹1 and ≤9 min to a settled bill; "no bill of ₹X near this".
- **States:** hidden without payments.
- **Cost:** small.
- **Use:** None.
- **Problems:** times are shown in UTC: `hm(new Date(p.at).toISOString())` (`owner.html:6558`) — 5½ h off; the same
  matching lives in Payment gaps (Sales / Cash) and the bank card.
- **Decision:** merge — into Payment gaps on Money; fix the time.

### Card / GPay bills · money received (`billPayCard`, `billPayCalc`)
- **Where:** Live › grid, today (`owner.html:6538`).
- **Answers:** "did every card / GPay bill's money arrive; credit bills not paid" — owner.
- **Data:** `DOC`, `SHP.pay`.
- **How:** cash / card-GPay / credit / open totals; each card part looks for a money-in text of the same ₹ within 15 min.
- **States:** without the bank feed: totals + a list to tick by hand.
- **Cost:** small.
- **Use:** None.
- **Problems:** the card says card-machine swipes always look "not received" (no per-bill text) — so the warning count is
  noisy by design; duplicates Payment gaps.
- **Decision:** merge — into Payment gaps on Money.

### Last order boxes (`lastGap`) + "🧾 New orders, last hour ›"
- **Where:** Live › grid card `lgcard`; also on top of the 🧾 overlay (`owner.html:2509`, `9797`).
- **Answers:** "how long since the last new order, last delivery, last counter order, last bill paid" — owner.
- **Data:** `DOC`, `OHS` bills per hour (usual gap).
- **How:** minutes tick every 20 s; the first box turns amber / red when the gap is >2× / >3× the usual gap for this hour.
- **States:** today only.
- **Cost:** tiny.
- **Use:** n.a. — the card has no `data-ck` and no heading, so it is not measured, not arrangeable and not anchorable
  (`owner.html:9797`).
- **Problems:** see Use; the amber / red "quiet" signal is the closest thing to a slow-hour alert and it sits mid-page.
- **Decision:** keep — add a key; feed its red state into Needs you.

### Demand ahead (`demandAhead`, `chRestH`)
- **Where:** Live › grid (`owner.html:1998`).
- **Answers:** "last 60 min by channel beside the next 30 / 60 / 120 min forecast; pre-bookings timed soon" — owner.
- **Data:** `fcToday`, past day docs (channel mix), `vm_prebook`.
- **How:** forecast rest of the day split by the last 4 same weekdays' channel mix; bills = ₹ ÷ channel average bill.
- **States:** today, hidden after closing; "Loading N past days…".
- **Cost:** past day documents on first load.
- **Use:** None.
- **Problems:** a 5-column table on phones; overlaps Next customer (next 30 min) and the forecast row.
- **Decision:** fold — into 🔮 Forecasts.

### Coming up (`comingUp`)
- **Where:** Live › grid (`owner.html:1605`).
- **Answers:** "holidays, school breaks, salary days, matches, own events in the next 4 weeks and how such days went" —
  owner.
- **Data:** `settings/calendar`, built-in holidays / spans, `settings/events`, fixed fixture list, `calEffects` (INDEX).
- **How:** each item with its measured past effect or "no past day yet".
- **States:** shows on past days too (always from today).
- **Cost:** `calEffects` (cached).
- **Use:** Low.
- **Problems:** the fixtures list is typed into the code (`FIXTURES`) and goes out of date; on a past day it still lists
  "coming up" from today.
- **Decision:** move — into 🔮 Forecasts.

### Outlook tabs (`outlook`: `todayLab` | `tmCardBig` | `likeCard`)
- **Where:** Live › grid (current order); `live` fold (old order); Sales › 🔮 Forecasts fold (`owner.html:9515`).
- **Answers:** ☀️ how today ends (several ways with their track record), 🌙 tomorrow, 🔍 days like today — owner.
- **Data:** `fcToday`, `INDEX`, `OHS`, `simDays`; localStorage `hayat-out`, `hayat-tmr`.
- **How:** only the shown tab is built; after closing it opens on Tomorrow unless picked.
- **States:** today only.
- **Cost:** replays (`tdBacktest`, `tmBacktest`) cached per 15-min slot.
- **Use:** Low.
- **Problems:** on Live it sits in the grid *and* there is a 🔮 Forecasts fold whose summary promises "how today ends ·
  tomorrow" but on Live holds only the check, next 7 days and tomorrow's dishes (`owner.html:9539`, `9797`).
- **Decision:** merge — into the 🔮 Forecasts fold, same as Sales.

### Yesterday / week / month strip (`dsOpen`)
- **Where:** Live › grid, last card (`owner.html:9710`).
- **Answers:** "yesterday, this week, this month so far" in one line, each a link.
- **Data:** `INDEX`, `perSales`, `dayUsual`.
- **How:** same numbers and buttons as the morning screen (`wireDayStart`).
- **States:** any day (relative to the shown day).
- **Cost:** tiny. **Use:** Low.
- **Problems:** none.
- **Decision:** keep.

### 🔮 Forecasts fold (`fcFold('floor')`: `fcCheck`, `next7Card`, `tmDishes`)
- **Where:** Live and Sales, shut by default (key `fcfold`), new in v684 (`owner.html:9533`).
- **Answers:** "what did the locked morning / 5 PM forecasts say, the next 7 days, tomorrow's plates" — owner.
- **Data:** `vm_forecast/{day}` (read + `fcOnce` transactions that add `m0`, `p17`, `e0` and hourly `at[h]`), `fcModel`,
  past day docs.
- **How:** the title carries today's and tomorrow's forecast so a shut fold still says them. Building it runs `fcLock()`,
  so the locks and the hourly log no longer depend on a hidden tab.
- **States:** past day = "said ~X · real Y".
- **Cost:** built even when shut (7 forecast models, `tmDishes` past days).
- **Use:** n.a. (new).
- **Problems:** the summary text is the same on Live and Sales but the contents differ (see Outlook); `tmDishes` shows
  "Pre-bookings expected: ₹X" using the forecast-weighted amount, not the booked amount (`owner.html:4928`).
- **Decision:** keep — make it the one forecast place on Live.

### More live details fold (`moreG('live2')`: `prepCard`, `riderCard`, `kitchens`)
- **Where:** Live, bottom, shut (`owner.html:9797`).
- **Answers:** chicken prep batches (+ kitchen record), when to keep riders free, the kitchen pass — owner, kitchen.
- **Data:** `prep/{day}` (read; writes `plan` for the kitchen screen and the kitchen record `am/pm/back`), past day docs,
  `settings/kitchen`; localStorage `hayat-prepq`, `hayat-trip`.
- **How:** prep = percentile of the last 6 same weekdays × forecast; riders = Poisson on delivery arrivals × trip time;
  kitchens = estimated cooking / late lines per station.
- **States:** riders today only; prep publishes only on the live day.
- **Cost:** built on every Live redraw although shut.
- **Use:** Low (fold), prep Low, riders None, kitchens None.
- **Problems:** `prepPublish` runs only inside `prepCard` (`owner.html:2445`) — the kitchen screen's plan updates only while
  someone has Live drawn; the prep record inputs (`owner.html:2454`) are wiped by live redraws while typing; `riderCard`
  never starts loading its own past days (relies on other cards).
- **Decision:** keep shut — move prep publishing to a background task that runs on any page.

### Old order only: `live` fold (`moreG('live')`: Outlook + Kitchens)
- **Where:** Live in CLASSIC (`owner.html:9796`), open by default.
- **Use:** None. **Decision:** retire with CLASSIC.

### Dead or off-Live code
- `newsTop` (`owner.html:1570`), `unrealized` (`owner.html:2537`), `dishPace` (`owner.html:2254`), `chFc` (`owner.html:4644`), `newOrders` as a
  Live card, `trafficCard` (moved to Insights), `avgStrip` on Live: not drawn on Live any more. `kpis('more')` More numbers
  is Sales-only. **Use:** None. **Decision:** delete what nothing calls; keep `newOrders` (🧾 overlay uses it).

---

## 3. Sheets and pop-ups

All sheets are `body>.sheetwrap` (Back / double tap close them). Most use the id `drill`, so opening one replaces the
previous (no stacking) — except the dish sheet (`#dishs` / `#grps`), day-by-day (`#hwk`), pre-booking (`#preSheet`), which
stack.

### Bill sheet (`drill`, `ncCheck`, `billHourFc`, `billPayBlock`, `custBlock`, `lgButton`)
- **Where:** any `[data-drill]` (tables, new orders, big bills, alerts pop-ups, last-order boxes…) (`owner.html:5964`).
- **Answers:** "the whole story of one bill" — owner.
- **Data:** `DOC` / range doc; bank rows (phones Worker `/owner/bank`) for the payment block; customer block; writes
  `settings/large_orders` via the large-order switch.
- **How:** timeline of KOTs, edits / voids, moves, joins, bill printed, paid; then the payment match, the customer, then
  "Did we see this customer coming?" + "Was this hour forecast?" filled 30 ms later.
- **States:** range bills skip the forecast checks.
- **Cost:** the forecast checks may load past days.
- **Use:** n.a.
- **Problems:** `(DOC.records||{})` throws when `DOC` is null (a tap during a reload) (`owner.html:5965`); customer phone
  numbers are shown in the sheet (fine for the owner, but the sheet can be pictured / shared).
- **Decision:** keep.

### Table sheet (`tableSheet`)
- **Where:** tap a free table tile (`owner.html:2571`).
- **Answers:** "who sat at this table today, how long, how much".
- **Data:** `DOC`. **How:** one row per order, tap = bill sheet. **Use:** n.a.
- **Problems:** none. **Decision:** keep.

### Why sheet (`whySheet`, `whyData`, `whyDays`, `wyFall`, `whySchool`)
- **Where:** "Why? ›" on the top box verdict (Sales, simple Today) (`owner.html:1866`).
- **Answers:** "why are we higher / lower than usual by now" — owner.
- **Data:** past day docs (`dgLoad`), `calEffects`, weather, traffic, news, Gulf rates; localStorage `hayat-whyc`.
- **How:** own "Compare with" chips; headline; step charts by time of day and by channel; what pulled down / went well;
  where to act; school and holidays first; dishes; around the shop; 🖼 picture in pages.
- **States:** "Loading…" then redraws itself (up to 10 tries).
- **Cost:** past day documents.
- **Use:** n.a. (the top box that opens it is High).
- **Problems:** its default compare can differ from the top box pill if the Why chip was changed earlier (remembered per
  device).
- **Decision:** keep.

### Forecast sheet (`fcSheet`, `modsHtml`, `nearEnds`, `abReviewHtml`, `modHistory`)
- **Where:** "By closing · why?" tile and the 🏁 Day closing tile on the top box (`owner.html:7158`).
- **Answers:** "why ~₹X by closing, how sure, what can I adjust" — owner.
- **Data:** `fcToday`, `fcRange`, `fcBacktest`, `settings/fc_mods` (nudges), `settings/fc_pick` (lab method switch), traffic.
- **How:** so far + still to come = by closing, rest by hour, what made it, diary link, likely range, nudges, days that ended
  near it, roads, avg-bill review, nudge history, the chain table and method backtest.
- **States:** live day only (returns nothing without a forecast).
- **Cost:** backtest (cached).
- **Use:** n.a.
- **Problems:** headline "Why ~₹X by closing" uses the forecast without pre-bookings while the body uses it with them
  (`owner.html:7173`); "counted at a quarter" is stale — today's pace weight is no longer a quarter (`owner.html:7164`);
  the chain row says growth is capped ±15% but not that it counts at a quarter (`owner.html:7174`); "Rain and road traffic
  come later" (`owner.html:7176`) is out of date.
- **Decision:** keep — fix the words; take the scenario / closing / pre-booking controls in here.

### Bills / Avg bill / Next 60 min sheet (`fcxSheet`, `abHist`)
- **Where:** the three forecast tiles on the top box (`owner.html:1946`).
- **Answers:** "bills / average bill / next hour today vs usual, last same weekday, yesterday".
- **Data:** past day docs via `whyData`, `INDEX`.
- **How:** by-channel tables; avg-bill history line (56 days).
- **States:** "Loading N past days… open this again in a few seconds" (`owner.html:1949`).
- **Cost:** past day documents.
- **Use:** n.a.
- **Problems:** unlike the Why sheet it does not redraw itself when the days arrive — the owner must close and reopen.
- **Decision:** keep — redraw on load like `whySheet`.

### Forecast diary (`fcDiary`, `fcDiaryDraw`)
- **Where:** 📒 in the forecast check and in the forecast sheet (`owner.html:2304`).
- **Answers:** "what the app said each hour of a day and why it moved".
- **Data:** `vm_forecast/{day}` (one read), the day doc for past days.
- **How:** evening-before / morning / 5 PM locks vs now or real; every saved hour with what came in since; ‹ › days.
- **States:** old days show less. **Cost:** one read. **Use:** n.a.
- **Problems:** none found.
- **Decision:** keep.

### Pre-booking sheet (`preSheet`, `preFor`, `catW`)
- **Where:** "+ Pre-booking" in the forecast settings strip; Pre-orders page (`owner.html:6854`).
- **Answers:** "orders we already know about today / another day".
- **Data:** reads and writes `vm_prebook/{day}`.
- **How:** list, add, remove; counted in the forecast at a reduced weight by size.
- **States:** today vs another day.
- **Cost:** one listener per watched day. **Use:** n.a.
- **Problems:** says "Bills over ₹4,000 are counted as pre-bookings" (`owner.html:6856`) — the rule is now a higher
  threshold plus a bulk-dish test; the same old number is in a Patterns note (`owner.html:8824`).
- **Decision:** keep — fix the rule text.

### Closing time sheet (`hoursSheet`)
- **Where:** "closes … · change" in the forecast settings strip (`owner.html:6420`).
- **Answers:** "what time do we close each weekday" — owner.
- **Data:** reads / writes `settings/shophours`.
- **How:** per weekday time, with "last order usually" from cached logs.
- **Use:** n.a. **Problems:** reachable only through a strip that opens from Sales' gear. **Decision:** keep — reachable
  from the forecast sheet.

### Dish / group sheet (`dishSheet`)
- **Where:** Trending, Top dishes, Dish groups rows (Sales / Dishes) (`owner.html:2144`).
- **Answers:** "how is this dish / group doing today, this hour, next hour, by closing, and why".
- **Data:** past day docs (`dgLoad`).
- **How:** today vs usual by now, forecast tiles, running total, channel split, why up / down, every bill; 14 / 28-day view;
  🖼 picture.
- **States:** "Loading…" then redraws. **Cost:** past day documents. **Use:** n.a.
- **Problems:** none in this area.
- **Decision:** keep.

### Hour detail (`hourCompare`, `hourDetail`)
- **Where:** tap an hour bar on Sales by hour (inline panel, not a sheet) (`owner.html:4931`, `4596`).
- **Answers:** "this hour vs forecast / yesterday / usual; which bills, channels, dishes".
- **Data:** `DOC`, `INDEX`. **Use:** n.a. (part of Sales by hour). **Problems:** none. **Decision:** keep.

### Day-by-day sheet (`hweekSheet`)
- **Where:** 📅 on Sales by hour and Running total (`owner.html:2692`).
- **Answers:** "the same hour chart for each day of a week / month / same weekdays / similar days".
- **Data:** `INDEX` hours, `simDays`, `fcToday`; localStorage `hayat-hw`.
- **How:** one shared scale, now line, today's forecast dashed, stat boxes.
- **Use:** n.a. **Problems:** none found. **Decision:** keep.

### Kitchen timing (`kitchenSheet`)
- **Where:** "kitchen timing" link in the Kitchens card (`owner.html:2639`).
- **Answers:** "minutes each kind of dish needs" (feeds the late estimate).
- **Data:** writes `settings/kitchen` (whole document). **Use:** n.a.
- **Problems:** hidden two levels deep (shut fold); the late alerts depend on it.
- **Decision:** keep.

### Telegram alerts (`tgSheet`)
- **Where:** More › Settings › 📨 Telegram alerts (page-wide listener) (`owner.html:6434`).
- **Answers:** "is Telegram connected, which kinds, test it, check now" — owner.
- **Data:** `settings/telegram`, `settings/tg_health` (one read each); writes `settings/telegram`; POST to the traffic
  Worker's `/tg`.
- **How:** connected name, last check + error, on / off, kinds, Check now, Send a test, set-up steps.
- **States:** not connected → steps open.
- **Use:** n.a.
- **Problems:** the text says alerts are "checked once an hour" and missed calls "every 15 minutes" (`owner.html:6443`);
  spends and payments go out every minute and there is a shop-PC watchdog kind — the sheet does not say so.
- **Decision:** keep — fix the text.

### Our accounts (`acSheet`)
- **Where:** More › Settings › 🔑 Our accounts; also Around › Google links (`owner.html:4304`).
- **Answers:** "where is Hayat registered, username, sign-in page" — owner.
- **Data:** `settings/accounts` (no passwords); `settings/accounts_safe` (passwords encrypted on the device with a master
  password).
- **How:** search, copy, open, edit, add, remove; locks after 5 min.
- **Use:** n.a. **Problems:** none found. **Decision:** keep.

### What I look at / Arrange (owner-ux `report`, `arrangeUI`)
- **Where:** More › Settings (`owner-ux.js:229`, `168`).
- **Answers:** "pages and cards I use most, folds opened, clean-up ideas"; move / hide cards per device.
- **Data:** `owner_ux` (7 / 14 days).
- **Use:** n.a. **Problems:** raw function names (see owner-ux above). **Decision:** keep.

---

## 4. Real-time problems the owner should see first

Where each live problem is already detected in the code today (v684), where it is shown, and whether it is easy to miss.
"Easy to miss" = shown only on Live (Medium page use, cards Low / None), inside a shut fold, only as a pop-up while this
browser is open on today with alerts on, or only in a sheet.

| Problem | Detected by (file:line) | Rule today | Shown today | Easy to miss? |
|---|---|---|---|---|
| Kitchen ticket late | `lineState` (`owner.html:2623`) → `alerts` (`:1381`), `floor` tile "n late" (`:2599`), `kitchens` (`:2630`) | item age ≥ its prep time (estimate from `settings/kitchen`; nobody marks done) | Live Needs you; Live Tables tile; Kitchens card in the shut `live2` fold | **Yes** — Live only, fold shut, and it is an estimate (can be wrong) |
| Table seated a long time | `alerts` (`owner.html:1376`), `alertList` (`:1306`), `floor` class `late` (`:2598`) | dine bill open > 75 min (bad > 110) | Live Needs you; tile colour; simple Today | **Yes** — not on Sales |
| No KOT on a seated table | — (owner app sees a table only after VMENU has a KOT; the captain app has its own attention strip) | not detectable from VMENU data | nowhere in the owner app | n/a — gap |
| Bill printed, not paid | `alerts` (`owner.html:1375`), `alertList` (`:1305`), `floor` tile "Bill printed hh:mm · n m waiting to pay" (`:2599`) | due > 10 min (bad > 25), not deliveries | Live Needs you; tile; simple Today | **Yes** — not on Sales |
| Counter token waiting | `alerts` (`owner.html:1377`), `floor` counter tile late > 20 min (`:2603`) | open counter bill > 15 min (bad > 30) | Live Needs you; tile | **Yes** |
| Late payments (counter / delivery open long) | `todayBox` `late()` (`owner.html:1252`) | counter / delivery unpaid > 20 min | Sales top box "late payments ₹ · n" and Total row | Moderate — visible on Sales but only as small text |
| Delivery not dispatched / still open | `alerts` (`owner.html:1379-1380`) | no dispatch > 35 min (bad > 60); open > 90 min (bad > 150) | Live Needs you; delivery tile "cooking" | **Yes** — Live only; not in `alertList` |
| Riders needed soon | `riderCard` (`owner.html:2354`), `nextCust` "keep a rider free" (`:1532`) | expected deliveries per 30 min, rush ≥ 2.5 in 30 min | shut `live2` fold; Next customer card | **Yes** |
| Money: card / GPay bill with no money in | `billPayCalc` (`owner.html:6528`) | no money-in text of the same ₹ within 15 min | Live Card / GPay bills card | **Yes** — None use, noisy for card-machine swipes |
| Money: payment with no bill | `payMatch` (`owner.html:6518`) | no settled bill ±₹1 within 9 min | Live Payments received card | **Yes** — None use |
| Money: payment gaps (bank vs bills, daily) | `gapsScan` (`owner.html:7602`) → `gapsCard` (`:7675`) | bank SMS vs bills, saved in `settings/pay_gaps` | Sales (all groups folded) and Cash & bank | Moderate — Sales shows it folded |
| Money: GPay spend with no bank debit | `spTodayStrip` (`owner.html:3497`) | cashier GPay line with no bank debit ±₹1 | Sales strip "⚠ n GPay with no bank debit" | Low risk (on Sales) |
| Money: spends not entered | `spMissData` (`owner.html:1799`) → `alerts` (`:1383`), `alertList` (`:1303`), Spends check | days with sales and no spend this month | Live Needs you; Spends page | **Yes** on Live; fine on Spends |
| Money: new spend / money in or out | `alSpendWatch`, `alVmSpend`, `alPayPoll` (`owner.html:10991-11017`) | any new line / payment | pop-ups (any page) | **Yes** — only while open, on today, alerts on |
| Voids / cancellations as they happen | `alCheck` (`owner.html:10964`); `alerts` header count (`:1384`) | more `edits` on a bill | ✂ pop-up; "n edits/voids today" in Needs you | **Yes** — pop-up only; header count mixes edits and voids |
| Shop PC offline / Day Log not sending | `pcPulse` (`owner.html:2465`) → `staleBar` (`:2466`), `liveLine` (`:11160`), `feedRows` STALE (`:3695`), `dayStart` late first bill (`:9708`) | no check-in > 12 min; Day Log not ok; no change > 10–15 min without pulse | status line (all pages); bar on Live / Sales / simple Today; Needs you | No — visible everywhere (but three wordings) |
| Sales data unreachable | `LIVE_ERR` → `liveLine` (`owner.html:11165`) | day-log listener error | status line red | Moderate — one short line |
| Floor layout missing | `feedRows` NO FEED (`owner.html:3693`) | no `vm_meta/floor` | Live Needs you | **Yes** |
| Shop phones offline | `shpCard` (`owner.html:6499-6501`) | no check-in for 15 min; battery not unrestricted; update waiting; settings off | Live Shop phones card | **Yes** — Live only, Low use |
| Missed calls not called back | `shpCard` never-called-back (`owner.html:6494-6497`), regulars not picked (`:6506-6510`) | missed / rejected with no later connected call to that number on any phone | Live Shop phones card (also the Telegram Worker and the phones page, outside this app) | **Yes** in the owner app |
| Slow hour vs usual | `lastGap` gap warn / bad (`owner.html:2517`); `tbMomentum` speed rows (`:1235`, shut by default `TBMO` `:1233`); `noticeCard` weakest hour (`:3711`); `liveStrip` / top-box ±% by now (`:1245`, `:1264`); `nextCust` pace (`:1534`) | gap > 2× / 3× usual; last 60 min ≤ 0.75× usual; finished hour ≥ ₹1,000 under usual | Live last-order box; Sales top box (folded rows), What to notice, pill | **Yes** — no single "slow now" alert; pieces are folded or only colour |
| Roads busier than usual | `trfHint` (`owner.html:7090`) | latest reading ≥ 3 min and ≥ 1.4× usual | one line under the top part (Live, Sales) | **Yes** — small grey line |
| News that touches the shop (hartal, holiday, alert) | `newsCard` ⭐ (`owner.html:1573`) | collector's importance rule | Live News card (moves up when ⭐) | **Yes** — Live only |
| Chicken prep gap | `prepCard` (`owner.html:2435`, record check after `:2454`) | cooked − sold vs recorded back > 1 bird | shut `live2` fold | **Yes** |
| App out of date | `verCheck` (`owner.html:2399`) | owner page ETag changed | bar on every page | No |
| Telegram not working | `tgSheet` "no check for a while" (`owner.html:6441`) | last Worker check > 45 min | only inside the Telegram sheet | **Yes** |

**What already exists but is uncommitted (working tree, v685, not live):** `needsMore()` adds phones quiet, missed calls not
called back, payment gaps to match and "last hour slow" (`slowAt` / `slowNow`: last 60 min ≤ 0.6× the same hour on the last
4 same weekdays, with a replay hook) to Needs you; `connList` / `connLine` / `connSheet` show PC, bills feed, phones,
Telegram, traffic, news and Busy Board health as one line + sheet; `needsLine()` puts one Needs-you line above the top box
on Sales. That work answers most "Yes" rows above; the remaining gaps would be: one shared rule set for simple view and
Telegram, keeping today's listener alive while a past day is open, and moving the prep publish out of the Live render.
