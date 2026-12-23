# Kitchen app — `kitchen.html` (+ `kitchen-seed.js`, `hayat-ui.js`)

**What it is for.** The kitchen masters (one per station: Chinese / gravy, alfaham / shawaya, fish, fried chicken / juice,
mandi, shawarma), the store room, the end-of-day wastage person, the supervisor and the owner log what the kitchen asks
for, what is left, what came, what was thrown, and fridge / rice movements — straight into Firestore, with an optional
WhatsApp post after Save. The app then learns from the till bills (VMENU day logs) to pre-fill requests and stock counts,
and the office side compares asked vs received, counted vs estimate, taken out vs sold.

Hash routes: `#/` home (who are you) · `#/m/<master>` master home · `#/st` store · `#/w` wastage person ·
`#/s` supervisor · `#/o` owner · `#/h` history. `?demo` = everything stays on the phone (`hkd-` storage prefix).
No PIN (prototype). Every entry carries `by` / `byn` (the phone's person, picked once in `pickWho`).

**Users are novices.** The rule since v552 is: staff never see mismatch marks or blame. The master screens honour it
(`stChips` forces `bad=0`, flags in `entryCard` render only on supervisor / owner views). **But the Supervisor and Owner
screens are one tap away from every master** (home › Office › Supervisor, no PIN), and they name masters next to
"count lower than estimate", "Worth a look", "Send alert to owners" — that is the biggest trust gap in this app.

## 5 most important components
1. **Four big boxes + item sheet** (`masterView` `.big4`, `openSheet` / `drawSheet`) — the whole daily job of a master.
2. **Supervisor › Order › Tonight's list** (`supList`) — consolidated request by vendor, share / WhatsApp per vendor.
3. **Supervisor › Verify** (`supVerify`) — asked last night vs came today.
4. **Wastage sheet** (`openWaste`) — one list of daily foods, amount per row, Save once.
5. **Owner view `#/o`** (`ownerView`) — used / tomorrow / who sent / stock / deliveries / wastage in one scroll.

## Top problems
1. Masters can open Supervisor (and anyone can pick "Owner" in the who-sheet) and see mismatch marks with names —
   `kitchen.html:1055` (home Office row), `:989` (`people()` offers Supervisor / Owner to any phone), `:1162`, `:1473`.
   Anyone who picks Supervisor / Owner can also delete any entry (`canDel`, `:1006`).
2. Dark-mode bug in the wastage sheet: rows use `var(--card,#fff)` (the app defines `--surf`, not `--card`) and
   `.wun` has a hard-coded `#f1f5f9` background while the text colour is the light dark-mode ink → white rows with
   near-white text on phones in dark mode — `kitchen.html:213`.
3. Every master phone downloads the till day logs (up to 15 `vm_daylog` docs, each up to ~1 MB by night; today's doc
   again every 10 min, every 2 min on the mandi screen) plus up to 5 `kchat_sales` month docs — `loadSales` `:435`,
   `loadHist` `:498`. Heavy on mobile data and Firestore reads, and it fills `localStorage` (risk of quota errors).
4. Stock-update sheet shows the estimate arithmetic on every row ("🤖 left x + came y − sold ≈ z (bills) − wastage w",
   English only) and the request sheet stacks 3–4 numbers under each item — too dense for novices — `:1311–1315`.
5. Developer toggles in the ⋯ menu on the wastage-person page and home ("Use old WhatsApp history", "Demo mode",
   "Offer WhatsApp post") — `:1266–1268`.
6. Same jobs exist twice across apps: store "Release to kitchen" / "Store stock count" here (`kchat_msgs` kind
   `issue` / `scount`) and "Release" / "Count" in `stock.html` (`stock_moves`) — two records of one store.
7. Dead code: `dayPills` `:1181`, `openWasterSheet` `:696`, `KSUB` `:1011`, `langBar` tail after `return ''` `:661`,
   handlers for `data-day` / `data-tgall` / `data-batch` that nothing renders (`:1557`, `:1564`, `:1536`),
   `addWLine` path is unreachable from the v624 list UI.
8. Staff names are hard-coded in `MASTER0` (`:267`) and the old WhatsApp group history ships in the public repo as
   `kitchen-seed.js`.

| Component | Use | Decision |
|---|---|---|
| Install screen + install card | n.a. (no usage log) | keep |
| Who-is-entering sheet / other-station gate | n.a. (no usage log) | keep, remove Supervisor / Owner from the staff list |
| ⋯ menu | n.a. (no usage log) | keep, hide dev toggles from staff |
| Home (rings + masters + Office) | n.a. (no usage log) | keep, move Office rows behind a code |
| Master home: progress ring + due banners | n.a. (no usage log) | keep |
| Master home: four big boxes | n.a. (no usage log) | keep |
| Item sheet (Request / Stock update / Received) | n.a. (no usage log) | keep, simplify the per-row sub-lines |
| "Why so much?" question | n.a. (no usage log) | keep |
| Supervisor updates on my requests | n.a. (no usage log) | keep |
| Tomorrow line | n.a. (no usage log) | keep (folded) |
| Fridge card + move sheet | n.a. (no usage log) | keep |
| Alfaham cycle card | n.a. (no usage log) | keep |
| Daily phone reminder (.ics) | n.a. (no usage log) | keep |
| Recent entries + entry menu | n.a. (no usage log) | keep |
| Mandi batches + mandi panel | n.a. (no usage log) | keep |
| Rice cooked (old one-a-day batch) | n.a. (no usage log) | hide (legacy edit only) |
| Wastage sheet + Telegram photos | n.a. (no usage log) | keep, fix dark mode |
| Wastage person page | n.a. (no usage log) | keep |
| Store page + store sheets | n.a. (no usage log) | merge with stock.html Release / Count |
| Kitchen history | n.a. (no usage log) | keep |
| Supervisor › Tonight's list | n.a. (no usage log) | keep |
| Supervisor › Open items | n.a. (no usage log) | keep |
| Supervisor › Verify | n.a. (no usage log) | keep |
| Supervisor › Stock (5 cards) | n.a. (no usage log) | keep, fold the learning cards |
| Supervisor › Setup (Vendors / Items / Team) | n.a. (no usage log) | keep |
| Owner view (13 cards) | n.a. (no usage log) | keep, fold lower cards |
| Saved sheet + outbox | n.a. (no usage log) | keep |
| Sales / history loader + forecast engine | n.a. (no usage log) | rebuild the loader (cheaper) |
| Demo mode | n.a. (no usage log) | keep (office only) |
| `kitchen-seed.js` | n.a. (no usage log) | move out of the public repo |
| `hayat-ui.js` date bar | n.a. (no usage log) | keep |

---

## Shell (every screen)

### Install screen (`instGate` / `installScreen`) and install card (`installCard`)
- **Where:** Kitchen › any route, opened in a browser (not the installed app); card on master / store / wastage homes.
- **Answers:** "How do I put this app on my phone?" — kitchen master.
- **Data:** none in Firestore. `sessionStorage hk-skipinst`, `localStorage hk-installed`; the person rides in the URL (`?u=&un=`, `carryWho`).
- **How:** Android with Chrome's offer → one button (`window.__kOffer.prompt()`); iPhone → 3-step picture guide; WhatsApp / in-app browser → "open in Chrome / Safari" + copy link.
- **States:** never over an open form (`SH`); hidden when standalone or installed; "Continue in browser" per visit.
- **Cost:** none.
- **Use:** n.a. (no usage log)
- **Problems:** shown on every new browser visit — blocks a busy master for one tap each time (`:1072`). Picture guide styles are inline and light-only (dark mode shows light grey boxes, fine but inconsistent).
- **Decision:** keep — install is what makes reminders and the right person stick.

### Who is entering (`pickWho`) and other-station gate (`otherGate`)
- **Where:** sheet on first Save without a person; gate when a master's phone opens another master's station.
- **Answers:** "Who is using this phone?" — every staff phone.
- **Data:** `localStorage hk-who`, cookie `hk-who` (400 days); entries get `by`, `byn`, `dev`.
- **How:** `people()` = masters + Store + Wastage + Supervisor + Owner, or a typed name; `quietFix` silently re-names a phone whose saves all sit on one other station.
- **States:** scrim click does nothing (cannot be dismissed without choosing).
- **Cost:** none.
- **Use:** n.a. (no usage log)
- **Problems:** any phone can pick Supervisor or Owner (`:989`) and then delete any entry (`canDel` `:1006`) — no code. The typed-name path creates ids like `p-<name>` that no screen groups.
- **Decision:** keep; drop Supervisor / Owner from this list (office opens `#/s` / `#/o` from its own link or behind the staff code).

### ⋯ Menu (`menuView`)
- **Where:** top-right ⋯ on every screen.
- **Answers:** language, switch person, history, office shortcuts, sharing options.
- **Data:** `localStorage hk-lang-<who>`, `hk-wa`, `hk-seed`; demo flags.
- **How:** language dropdown (English / Hindi / Malayalam), "This phone: name · change", Kitchen history; on Supervisor / Owner also Supervisor + Store; on home / wastage / supervisor / owner / history also "Offer WhatsApp post after Save", "Use old WhatsApp history", "Demo mode".
- **Cost:** none.
- **Use:** n.a. (no usage log)
- **Problems:** the wastage person and home see developer toggles (`:1266–1268`); "Use old WhatsApp history" changes the estimates for everyone on that phone without saying so.
- **Decision:** keep; show the three toggles only on Supervisor / Owner.

### Home — who are you (`homeView`)
- **Where:** `#/`.
- **Answers:** "Which station am I?" and, for the office, "how many sent today?".
- **Data:** `kchat_msgs` listener (last 40 days), `kchat_cfg/main`.
- **How:** two rings (requests for tomorrow / closing stock tonight, counting only `activeMs()` = started and not on leave); one row per master with last-entry time and 🛒 / 📦 ticks; Office rows Supervisor, Store, Wastage; Kitchen history with total entry count.
- **States:** demo hint vs "Every entry is saved… Prototype: no PIN."
- **Cost:** shares the app-wide listener.
- **Use:** n.a. (no usage log)
- **Problems:** "Prototype: no PIN" shown to staff (`:1059`); the Office rows are open to everyone (`:1055–1057`); installed app jumps straight to the person's own screen, so home is mostly seen in a browser.
- **Decision:** keep; move Supervisor behind the staff sign-in (`HayatAuth`, roles office / captain) or at least out of the staff list.

### Saved sheet and outbox (`send`, `doneSheet`, `outbox`, `flushOutbox`)
- **Where:** after every Save.
- **Answers:** "Did it save?" — every user.
- **Data:** writes `kchat_msgs/{day-master-kind-id}`, photos to `kchat_photos/{id}`; `localStorage hk-outbox` keeps unsent entries.
- **How:** save to Firestore first (pending tag 🕓 → ☁ saved), then optional "Also post in the WhatsApp group" (share sheet with photos, text copied too).
- **States:** offline → stays in the outbox and is re-sent on next start; demo → "stays on this phone".
- **Cost:** one write per entry + one per photo (data-URL ≤ 1100 px).
- **Use:** n.a. (no usage log)
- **Problems:** the Telegram button path (`SHARETG`, `:302`, `:572`) can never be switched on (no toggle rendered) — dead since v546.
- **Decision:** keep; delete the Telegram leftovers.

### Kitchen history (`histView`), entry card (`entryCard`), entry menu (`msgMenu`)
- **Where:** `#/h` (menu or home), and "recent entries" lists.
- **Answers:** "What was sent, by whom, when?" — everyone.
- **Data:** `kchat_msgs` + `kitchen-seed.js` (old WhatsApp group, browser only, `SHOWSEED`); photos via `DB.photo` → `kchat_photos`.
- **How:** filter chips by kind (Request / Stock / Received / Wastage / Fridge / Notes) and by master; 60 rows, "Show older" +100. Menu: Edit (today, own), Share, Copy, Delete (own or office, second tap).
- **States:** flags ("ℹ count differs") only on supervisor / owner views; "✓ Matches the estimate" shown to everyone.
- **Cost:** photos read one doc each on screen.
- **Use:** n.a. (no usage log)
- **Problems:** "✓ Matches the estimate" (`:1149`) shows to masters on some entries and not others — an implied mark. Filter chips are 36 px high (`.fc`, `:48`).
- **Decision:** keep; hide the ✓ line from staff too.

### Version check (`checkVersion`, `tryReload`)
- **Where:** background, every 5 min and when the app returns to front.
- **Data:** HEAD request for `kitchen.html` (ETag).
- **How:** reloads only when no sheet / menu is open and nobody is typing.
- **Use:** n.a. (no usage log)
- **Problems:** none seen.
- **Decision:** keep.

---

## Master home (`#/m/<master>`, `masterView`)

### Progress ring + due banners (`.prog`, `dueFor`)
- **Where:** top of a master's home.
- **Answers:** "What have I sent today, what is due now?" — master.
- **Data:** today's `kchat_msgs` for the master.
- **How:** ring = how many of the 4 kinds are in today; banners: stock due after 9 pm, request due after 8 pm, received due 10 am–8 pm when the master asked yesterday.
- **States:** translated (EN / HI / ML).
- **Use:** n.a. (no usage log)
- **Problems:** "4 of 4" counts Received and Wastage too, which are not daily for every station — a master can never reach "All 4" on days nothing came.
- **Decision:** keep; count only the kinds that station is expected to send that day.

### Four big boxes (`.big4`: Request · Stock update · Received · Wastage)
- **Where:** master home.
- **Answers:** "Tap what I want to tell the kitchen office" — master.
- **Data:** opens the item sheet / wastage sheet.
- **How:** each box shows "Sent hh:mm · n items · tap to edit" (Request and Stock update are one entry a day, re-opened to edit — v551).
- **Use:** n.a. (no usage log)
- **Problems:** none; good tap targets (132 px).
- **Decision:** keep — the core of the app.

### Item sheet (`openSheet` / `drawSheet` / `sheetRows` / `sendSheet`)
- **Where:** bottom sheet from Request, Stock update, Received (and Store sheets).
- **Answers:** "Tick what I need / what is left / what came, with amounts" — master.
- **Data:** writes `kchat_msgs` (kind `need` / `close` / `recv`), lines `{k,n,q,u,ck?,w?,auto?,ask?}`; drafts in `localStorage hk-draft-<m>-<kind>` (only after a touch); new items to `kchat_cfg/main.items` + `lists`.
- **How:** rows sorted ticked → usual share → station order (`LIST0`). Request pre-ticks usual items (`usual()`, last 30 days) and, for trusted items, the bills suggestion (`saleSug`). Stock update pre-fills only proven estimates (`estRec` ok), else a "last night" chip. Received offers ⚖ weight for non-kg items and asks for a photo. Chips per unit, stepper ±, ✎ type, find / add item, "Same as last", Clear, note, photos.
- **States:** chicken kind chips (frozen / chilled / fresh) on chicken lines; edit mode re-opens today's entry; demo.
- **Cost:** reads nothing extra; heavy maths (`usual`, `expect`, `kbFc`) memoised per data version.
- **Use:** n.a. (no usage log)
- **Problems:** sub-lines are dense for novices: "📈 bills say ≈x · left ≈y · ⭐ usual n · m× · left z" (`:1311–1314`); Stock update rows show the estimate arithmetic in English (`r.e.how`, `:1315`). "＋ Add “x” as a new item" is not translated (`:1340`). Waster / store "From" pills are 34 px (`.pill.sm`, `:121`, `:1336–1337`). The old `data-why` reason pills (`:1339`) only appear on the generic waste path that the v624 wastage sheet replaced.
- **Decision:** keep; show one line per row (the usual amount, or the suggestion) and move the arithmetic to the office views.

### "Why so much?" question (`askFlags`, `openAsk`)
- **Where:** sheet on Save of a Request with a perishable line above 1.5× its usual.
- **Answers:** "Why is this order bigger?" — master answers, office reads.
- **Data:** answer stored on the line as `l.ask {u, why}`.
- **How:** `perUsual` = median of last 4 same weekdays (request, else received) × sales trend (±25 %) − half of last week's waste.
- **States:** never blocks; one question per Save; edit keeps the earlier answer when the amount did not grow.
- **Use:** n.a. (no usage log)
- **Problems:** none; it is a gentle question, not a mark.
- **Decision:** keep.

### Supervisor updates on my requests (`myUpdates`, `stChip`)
- **Where:** master home, under the boxes, only when there is one.
- **Answers:** "Was my request delayed, dated or declined?" — master.
- **Data:** `kchat_orders/status.st['YYYYMMDD|item']`.
- **How:** non-ordered statuses of the last 4 days with the supervisor's note.
- **Use:** n.a. (no usage log)
- **Problems:** none.
- **Decision:** keep.

### Tomorrow line (`tmrwLine`)
- **Where:** master home, folded `<details>`.
- **Answers:** "About how much will I need tomorrow?" — master.
- **Data:** bills (SALES / HIST) via `saleSug`, `dishFc`.
- **How:** only items the bills have proved (`trusted`, 4+ days within ±20 %); dishes ≈ last 4 same weekdays.
- **States:** hidden until something is trusted.
- **Use:** n.a. (no usage log)
- **Problems:** depends on the heavy bills download (see loader).
- **Decision:** keep folded.

### Fridge card and move sheet (`fridgeCard`, `fridgeBal`, `openMove`)
- **Where:** master home for stations with fridge items (`FRIDGE0`, override `kchat_cfg/main.fridge`).
- **Answers:** "What is in my fridge now?" — master; office compares with sales.
- **Data:** writes `kchat_msgs` kind `move` (`step` in / out / mar).
- **How:** now = last night's Stock update (≤ 2 days old) + in − out today; ＋ / − / 🔥 buttons open a one-number sheet.
- **Use:** n.a. (no usage log)
- **Problems:** "no count" state reads as a gap rather than a next step for a novice (`f_nocount`).
- **Decision:** keep.

### Alfaham cycle card (`cycleCard`, `cycleOf`, `cycleSug`)
- **Where:** alfaham master home.
- **Answers:** "How many birds are frozen / cut / marinated / half-cooked / re-frozen?" — alfaham master.
- **Data:** `kchat_msgs` moves with steps `in / cut / mar / half / refz`; sold from bills.
- **How:** each tap opens the amount already filled (stage before → bills forecast → yesterday).
- **States:** 5 buttons in one row (`.cyc`, `:150`).
- **Use:** n.a. (no usage log)
- **Problems:** five columns at 375 px leave ~60 px per label; Malayalam stage names wrap to 3 lines.
- **Decision:** keep; two rows on narrow phones.

### Daily phone reminder (`addReminder`, `icsFor`)
- **Where:** link on a master's home.
- **How:** downloads an `.ics` with two daily alarms (10:30 received, 21:30 stock + request).
- **Use:** n.a. (no usage log)
- **Problems:** iPhone / Android calendar import differs; no confirmation it was added.
- **Decision:** keep.

### Recent entries (master home list)
- **Where:** bottom of master home, last 10 app entries (old WhatsApp imports only in History).
- **Use:** n.a. (no usage log)
- **Decision:** keep.

---

## Mandi station

### Mandi batches and mandi panel (`openMBatch`, `mbatches`, `batchList`, `mandiPanel`)
- **Where:** mandi master home ("🍚 Start a batch" / "🌙 Close" buttons + panel); owner view "Mandi & meals".
- **Answers:** "How much rice went in, how many plates is that, how much is left?" — mandi master and owner.
- **Data:** `kchat_msgs` kind `mbatch` (one doc per pot, `t0`, `prev {kept, thrown, mkept, mthrown}`, `end`); thrown leftover also written as a waste entry `<batch>-w`; sold from today's bills by time (`MTIMED`, `mandiTimed`).
- **How:** plates = raw rice ÷ kg per Full (dine-in vs parcel from config `kchat_cfg/main.calc`); meals = rice × meals per kg; a slot with no rice entered counts the standard amount (`STD_RICE`).
- **States:** staff panel hides itself when empty; owner shows "none". Reads today's day log every 2 min on this screen.
- **Use:** n.a. (no usage log)
- **Problems:** the standard-rice assumption is shown as a hint line that a novice may read as "the app thinks I cooked this"; mandi screen refreshes the full day log every 2 minutes (`loadSales` `:435`).
- **Decision:** keep.

### Rice cooked — old one-a-day batch (`openBatch`, kind `batch`)
- **Where:** only through Edit of an old entry (`data-batch` button is not rendered any more).
- **Use:** n.a. (no usage log)
- **Problems:** dead UI path kept for old data (`:834`, `:1536`).
- **Decision:** hide (keep reading old `batch` docs in `riceIn`).

---

## Wastage

### Wastage sheet (`openWaste` / `drawWaste` / `saveWaste`, `wSendPics`)
- **Where:** Wastage box on any master home, and the wastage-person page.
- **Answers:** "What did we throw today, from which station, why?" — master / wastage person.
- **Data:** writes `kchat_msgs` kind `waste`, lines `{k,n,q,u,why,st}`; one entry per page per day (re-opens to edit); photos posted to the traffic Worker `/kphoto` (Telegram) and not stored; `localStorage hk-wst` = last station picked.
- **How:** "made once a day" foods first (`WFOOD` flag), ordered by days thrown in the last 14 (`wOrder`); amount box + unit toggle + reason toggle per row; "＋ More foods" for the rest; station pick for foods without one; big amounts ask "is that right?" (`ULIM`).
- **States:** demo → photos not sent.
- **Cost:** one write; photo uploads to the Worker.
- **Use:** n.a. (no usage log)
- **Problems:** dark mode unreadable: `.wrow` background `var(--card,#fff)` (variable not defined in this app) and `.wun` `#f1f5f9` with light ink (`:213`). The reason button `.wwhy` is ~16 px high, 12 px text (`:213`). Reason is a cycle-on-tap button — a novice cannot see the choices.
- **Decision:** keep; fix colours, make the reason a 40 px chip that opens the list.

### Wastage person page (`wasterView`, `#/w`)
- **Where:** home › Office › Wastage, or the wastage person's own link.
- **Answers:** "End of day: log what is thrown, by station" — wastage person.
- **Data:** same as the wastage sheet, `m:'waster'`.
- **How:** one big box + last 10 entries.
- **Use:** n.a. (no usage log)
- **Problems:** ⋯ menu shows developer toggles here (`:1266`).
- **Decision:** keep.

---

## Store room (`#/st`, `storeView`)

### Store page and sheets (`openStoreSheet`, `storeBal`)
- **Where:** home › Office › Store.
- **Answers:** "What came from vendors, what went to which master, what is in the store?" — store keeper.
- **Data:** `kchat_msgs` with `m:'store'` kinds `recv` / `issue` (`to` = master) / `scount`.
- **How:** Came from vendor pre-ticks last night's requests; Release pre-ticks that master's request; Store count pre-fills the balance (last count + in − out). Releases count as "came" for that master.
- **Use:** n.a. (no usage log)
- **Problems:** duplicates `stock.html` Release / Count (`stock_moves`) — two store ledgers that never meet; store counts are `auto:true` pre-filled and may be saved without counting.
- **Decision:** merge with stock.html Release / Count (pick one collection).

---

## Supervisor (`#/s`, `supView`)

### Bottom tabs and date bar (`supView` `.bnav`, `kDayBar`, `hayat-ui.js`)
- **Where:** Supervisor: Order · Verify · Stock · Setup; shared date bar ‹ date › Today above the tabs.
- **Data:** `kchat_orders/{day}` listener per picked day.
- **How:** red badges = short deliveries (Verify) and far-from-estimate counts (Stock).
- **Use:** n.a. (no usage log)
- **Problems:** badges always count today, not the picked day (`:1449`).
- **Decision:** keep.

### Order › Tonight's list (`supList`, `consolidated`, `vendText`, `allText`)
- **Where:** Supervisor › Order (default).
- **Answers:** "What do I order tonight, from whom?" — supervisor.
- **Data:** today's `need` entries; ticks in `kchat_orders/{day}.done` (mirrored to `kchat_orders/status`); rates from `settings/stock_items` (read-only).
- **How:** grouped by vendor (`vendorOf`: item vendor → vendor list → supplier of the item's last bill → category); KPIs items / masters sent / ≈ cost; "came" tag from next day's Received; per vendor WhatsApp (if phone saved), Share, Copy; "Share whole list to the WhatsApp group"; "Not sent yet … 📣 Remind".
- **Use:** n.a. (no usage log)
- **Problems:** "masters sent" counts all masters including those on leave (`sentBy.size/masters().length`, `:1455`) while the home ring uses active masters only.
- **Decision:** keep.

### Order › Open items (`supOpen`, `setSt`)
- **Where:** Supervisor › Order › Open items tab.
- **Answers:** "Which requests of the last 7 days are still not ordered or not come?" — supervisor.
- **Data:** writes `kchat_orders/status.st['YYYYMMDD|item'] = {s, note, to, by, at}`.
- **How:** buttons ✓ Ordered, ⏳ Delay (prompt for a note), 📅 Date, ✕ Decline (prompt), ↺; grouped Waiting / Delayed / Scheduled, then vendor.
- **Use:** n.a. (no usage log)
- **Problems:** notes use native `prompt()` (blocked in some in-app browsers).
- **Decision:** keep.

### Verify (`supVerify`, `verifyRows`, `vStat`)
- **Where:** Supervisor › Verify.
- **Answers:** "Did everything asked last night come, and how much?" — supervisor.
- **Data:** yesterday's `need`, today's `recv` (weights, photos), ticks `kchat_orders/{day}.ver`.
- **How:** per vendor: ✓ came / waiting / short / extra (tolerance 10 % or half a unit); "Not came · delay" / "Cancel" buttons feed the master's status chip.
- **Use:** n.a. (no usage log)
- **Problems:** none in UI; KPIs "short" in red name no master, fine.
- **Decision:** keep.

### Stock tab — Used today (`kbUsedCard`)
- **Where:** Supervisor › Stock (first), Owner view.
- **Answers:** "How much chicken / beef / rice / fish did today's bills use, and at what cost?" — supervisor / owner.
- **Data:** bills (`vm_daylog` via loader), cost prices `settings/costing.price`, today's VMENU purchases / drafts (`purchOf`).
- **How:** dishes × learned portion (`useAdj`, `kbF`) per material (`KB_MAT`).
- **Use:** n.a. (no usage log)
- **Problems:** shows money figures; fine for office, but reachable by masters (see top problem 1).
- **Decision:** keep.

### Stock tab — Tomorrow by material (`kbTomCard`, Lean / Normal / Safe)
- **Where:** Supervisor › Stock, Owner view.
- **Answers:** "What will the kitchen use tomorrow and how much should be ready?" — supervisor / owner.
- **Data:** `kchat_sales` history + bills; level saved in `kchat_cfg/main.calc.kbq` (for every phone).
- **How:** `kbFc`: half last 4 same weekdays + half weekday shape × last 14 days level, self-corrected bias (last 10 days), range from own misses (6 weeks).
- **Use:** n.a. (no usage log)
- **Problems:** Lean / Normal / Safe chips are 34 px (`.pill.sm`); the hint text is long.
- **Decision:** keep.

### Stock tab — Who sent what (`sentBoard`)
- **Where:** Supervisor › Stock, Owner view.
- **Answers:** "Which master sent Request / Stock / Received / Wastage today (or last night)?" — office.
- **Data:** app entries only (`src != wa`), leave flags in `kchat_cfg/main.masters[id].leave`.
- **How:** table with ✓ time or "not in app"; "on leave since …" / "not started in the app yet" rows.
- **States:** before the day's first entry shows last night.
- **Use:** n.a. (no usage log)
- **Problems:** a name-by-name "not in app" board is the most blame-like view; fine for the owner, not for masters.
- **Decision:** keep (office only).

### Stock tab — Stock now and tomorrow (`stockNow`)
- **Where:** Supervisor › Stock, Owner view.
- **Answers:** "What is in stock (last real count) and what to order for tomorrow?" — office.
- **Data:** last `close` per station (≤ 14 days), bills forecast for trusted items else usual ask; `stockLive` for "now after today's bills".
- **Use:** n.a. (no usage log)
- **Problems:** three-column rows are tight at 375 px.
- **Decision:** keep.

### Stock tab — stock check (`supStock`, `meterRow`)
- **Where:** Supervisor › Stock (end).
- **Answers:** "Whose count is far from the estimate?" — supervisor.
- **Data:** `close` entries + estimate `expect()`.
- **How:** KPIs (stock sent / far from predicted / wastage entries); "App estimate (not counted yet)" for late masters; "⚠ Worth a look · count differs from the estimate" with "📣 Send alert to owners"; one card per master with meters (bar = count, tick = prediction).
- **Use:** n.a. (no usage log)
- **Problems:** mismatch marks with master names (`:1162`, `:1473`) reachable from every master phone.
- **Decision:** keep for office; gate the Supervisor route.

### Setup — Vendors / Items / Team (`supVend`, `supItems`, `supTeam`)
- **Where:** Supervisor › Setup (sub-tabs via `HUI.tabs`).
- **Answers:** "Who supplies what, which vendor per item, who are the masters, who is on leave?" — supervisor.
- **Data:** writes `kchat_cfg/main.vendors`, `.items[k].v`, `.masters[id]` (name, role, emoji, leave, off).
- **How:** edit / remove (second tap) / add; import suppliers from the Stock app; per-item vendor dropdown; On leave / Back from leave.
- **Use:** n.a. (no usage log)
- **Problems:** "Names marked master are guesses from the WhatsApp group" hint (`:1503`) is stale once names are set; item search redraws the whole page on each key (`:1573`).
- **Decision:** keep.

---

## Owner (`#/o`, `ownerView`)

### Owner glance tiles
- **Where:** top of `#/o`.
- **Answers:** requests sent, closing stock, stock alerts, short deliveries — owner.
- **How:** rings + ✓/⚠n tiles from `stockRows`, `verifyRows`.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### How the forecast is learning (`kbLearnCard`)
- **Where:** Owner view.
- **Answers:** "How good is the kitchen forecast per item, and where does the portion come from?" — owner.
- **Data:** bills history, counts, deliveries.
- **Use:** n.a. (no usage log)
- **Problems:** a technical card in the middle of an operational page.
- **Decision:** fold (move to the end).

### Stock: estimate vs count / Deliveries asked vs received
- **Where:** Owner view (two cards; the second links to Supervisor › Verify).
- **Data:** same as supervisor Stock / Verify.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### Sales vs stock count (`salesCard`)
- **Where:** Owner view.
- **Answers:** "Do the bills and the counts agree per item, and is the bills estimate trusted yet?" — owner.
- **Data:** bills + close series (`closeSer`), `calib`, `fcBack`.
- **Use:** n.a. (no usage log)
- **Problems:** "Loading sales from the bills…" can stay a long time on a slow phone (15 day logs).
- **Decision:** keep.

### Tomorrow: predicted vs requested (`predictCards`)
- **Where:** Owner view.
- **Answers:** "Did each master ask what they usually ask?" — owner.
- **How:** usual items (share ≥ 45 % or ≥ ⅔ on the weekday) vs tonight's request: as usual / more / less / skipped / extra.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### Bigger than usual orders (`askCard`)
- **Where:** Owner view.
- **Answers:** "Which questioned orders were then thrown within 3 days?" — owner.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### Taken out of the fridge vs the bills (`takeoutCard`)
- **Where:** Owner view.
- **Answers:** "Was more taken out than the bills used?" (red when > 30 % over) — owner.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### Wastage · this day (`wasteTodayCard`) and last 7 days (`wasteCard`)
- **Where:** Owner view (and wastage list on Supervisor › Stock).
- **Answers:** "What was thrown today vs the usual same weekday, by station; what in the last week?" — owner.
- **Data:** `waste` entries; ₹ only where the Stock app rate has the same unit.
- **Use:** n.a. (no usage log)
- **Problems:** two wastage cards one after the other repeat the same foods.
- **Decision:** merge into one card (today first, week below).

---

## Engine (no screen of its own)

### Sales / history loader (`loadSales`, `loadHist`, `histFill`, `compactDay`)
- **Data:** reads `vm_daylog/{YYYY-MM-DD}` (15 days), `kchat_sales/{YYYY-MM}` (5 months), `settings/costing`; writes finished days into `kchat_sales` (merge); caches in `localStorage hk-sales2-*`, `hk-mt-*`, `hk-hist-*`.
- **How:** each bill item → `[master, item, portion]` via `dishUse`; forecasts `saleFc`, `kbFc`, `calib`, `expect`.
- **Cost:** first open on a phone = up to 15 full day logs (~1 MB each at night) + 5 month docs (~140 KB each); today's day log again every 10 min (2 min on mandi). Every master phone pays this.
- **Use:** n.a. (no usage log)
- **Problems:** `:435`, `:498` — the biggest data cost of any staff app; masters only need their few trusted items.
- **Decision:** rebuild — publish one small per-day "kitchen use" summary (server or office phone) and have staff phones read only that.

### Demo mode (`demoDB`, `?demo`)
- **Data:** `localStorage hkd-demo`; nothing reaches Firestore.
- **Use:** n.a. (no usage log)
- **Decision:** keep (office only).

### `kitchen-seed.js`
- **What:** the old team WhatsApp group parsed into entries, used only in the browser for "usual" amounts when `SHOWSEED` is on.
- **Problems:** business history in the public repo.
- **Decision:** move out of the repo (or into Firestore) and default `SHOWSEED` off once app history is long enough.

### `hayat-ui.js` (shared date bar `HUI.day`, sub-tabs `HUI.tabs`)
- **Where:** kitchen Supervisor / Owner, cashier Closing / Spends.
- **How:** fixed bottom bar ‹ [date ▾] › [Today], ⚠ marks, `lift()` above another bottom bar.
- **Problems:** uses `--card`, `--line2`, `--muted` fallbacks; in the kitchen app (which uses `--surf`) the bar is white in dark mode.
- **Decision:** keep.

---

## Clear UI problems worth fixing now (small, safe)
1. Wastage sheet dark mode: replace `var(--card,#fff)` with `var(--surf)` and give `.wun` / `.wrow.on` theme colours — `kitchen.html:213`.
2. Wastage reason button `.wwhy` → at least 40 px tall chip — `kitchen.html:213`.
3. Remove "Prototype: no PIN." from the staff home hint — `kitchen.html:1059`.
4. Translate "＋ Add “…” as a new item" — `kitchen.html:1340`.
5. Hide "Use old WhatsApp history", "Demo mode" and "Offer WhatsApp post" on home / wastage — show only on Supervisor / Owner — `kitchen.html:1266–1268`.
6. Drop the "✓ Matches the estimate" line for staff views — `kitchen.html:1149`.
7. `.pill.sm` (34 px) and `.fc` (36 px) → 40 px — `kitchen.html:121`, `:48`.
8. Supervisor "masters sent" should count active masters (`activeMs()`) like the home ring — `kitchen.html:1455`.
9. Stale hint "Names marked master are guesses from the WhatsApp group" — `kitchen.html:1503`.
10. Delete dead code: `dayPills` `:1181`, `openWasterSheet` `:696`, `KSUB` `:1011`, unreachable `langBar` tail `:661`, `data-day` / `data-tgall` handlers `:1557`, `:1564`.
