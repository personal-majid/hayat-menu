# Captain app — `captain.html` + `captain.js`, and Setup — `setup.html` (same `captain.js` with `window.HAYAT_SETUP`)

**What it is for.** The floor app for captains, waiters, runners, cashiers, cleaners and the office: pick a table, add
dishes one-handed, send KOTs to the kitchens, print the due bill, take payment (cash / UPI / card / credit / split, part
payments, refunds), call the cleaner. It writes the **same `orders` documents** the website counter writes
(`source:"captain"`), so the kitchen screen (KDS), the print agent and the counter all see captain bills.
While **Trial** is on (`settings/captain.trial`), bills, cleaning and table locks go to `trial_orders`, `trial_cleanreq`,
`trial_tablelock` (`C_()`), and the owner app keeps counting VMENU only.
`setup.html` is the office's set-up page: Staff · Tables · Menu · Settings · Trial · Usage.

**Usage records.** The captain app logs its own use (`ux`, `captain.js:1556–1572`), on by default (`cfg('uxLog')`, no
switch in Setup): `ux_sessions/{sid}` (who, role, screen size, start / end, event count) and `ux_events/{sid}_{nnnn}`
chunks every 15 s or on hide — every tap (action, target, text, x/y), dead taps (tap on nothing), rage taps (3 taps in
800 ms), searches (query, result count, best match), adds by route (search / quick:<category> / suggest / hold / repeat /
new), undo, voids, KOT and pay timings, views, errors. Read in **Setup › Usage** (Comfort report). No owner-side band, so
every entry below says **Use: logged in ux_events** — no band available here.

## 5 most important components
1. **Floor** (`floorView`, `tableCard`) — every table's state at a glance.
2. **Order screen + dock** (`orderView` menu mode, `orderDock`) — search at the thumb, categories, suggestions, Send KOT.
3. **Bill view** (`orderView` bill mode) — what was sent, kitchen progress, Due bill / Pay.
4. **Pay sheet** (`paySheet`) — keypad, split, credit, UPI QR, part payments.
5. **Setup › Staff / Tables / Menu / Settings** — the office controls who signs in and what is sold.

## Top problems
1. **Firestore write cost of usage capture:** `uxFlush` writes 2 docs every 15 s per active phone (`captain.js:1559–1561`)
   — a phone in use all evening can make thousands of writes a day; a few phones can reach the free daily write limit.
   No switch in Setup › Settings to turn it off (`settingsAdmin`, `:1186`).
2. **Setup › Usage load:** reads 7 days of `ux_sessions`, then each session's event chunks **one doc at a time, in
   sequence** (up to 30 sessions × 200 chunks, `:1656–1661`) — slow and read-heavy.
3. Stale instructions: login "No staff yet → Owner app → More → 👥 Staff" (`:764`) — Staff moved to Setup;
   floor empty "Tap ★ Mine to see all" (`:805`) — the chip is "★ My bills"; Tables "Drag-and-drop room design comes
   later" (`:1184`) — a planner exists.
4. Tap targets under 40 px: unsent-line − / + (`.step button` 32×34, `captain.html:168`), clear-search ✕ (`.qx2` 32 px,
   `:308`), chips (~35 px, `:81`), Setup seat buttons (34×32, `:292`), `.lnk` links (~26 px, `:160`).
5. Floor summary and Bills tab show running money and paid-by-mode totals to every role incl. waiters (`:794`, `:1080–1100`).
6. "+ Add" button in Setup › Staff has no noun (`:1127`).
7. Orders listener is re-subscribed every 6 h (`setInterval(listen, 6*3600e3)`, `:1991`) — re-reads 36 h of orders each time.

| Component | Use | Decision |
|---|---|---|
| Sign-in (names + keypad) | logged in ux_events | keep |
| Halls pick | logged in ux_events | keep |
| Top bar + bottom nav + offline strip | logged in ux_events | keep |
| Floor: summary, hall chips, legend | logged in ux_events | keep, hide money from waiters |
| Floor: attention strip | logged in ux_events | keep |
| Floor: table cards (+ long-press menu) | logged in ux_events | keep |
| Guests sheet | logged in ux_events | keep |
| Order: quick pick / category list | logged in ux_events | keep |
| Order dock: suggestions | logged in ux_events | keep |
| Order dock: category stepper + grid | logged in ux_events | keep |
| Order dock: search + results | logged in ux_events | keep |
| Order dock: tray / tray2 / Send KOT | logged in ux_events | keep |
| Snackbar Undo, qty sheet, out of stock | logged in ux_events | keep |
| New dish from search | logged in ux_events | keep |
| Bill view (progress, lines, kitchen list) | logged in ux_events | keep |
| Bill sheet / bill column | logged in ux_events | keep |
| KOT options + Fire | logged in ux_events | keep |
| Notes (table / item / sent item) | logged in ux_events | keep |
| Remove / void sheet | logged in ux_events | keep |
| Due bill (print) | logged in ux_events | keep |
| Pay sheet | logged in ux_events | keep |
| Paid sheet: undo / refund | logged in ux_events | keep |
| Table menu: note, clean, move, bill, cancel | logged in ux_events | keep |
| History sheet | logged in ux_events | keep |
| Bills tab: Open / Paid / Credit book | logged in ux_events | keep, money tiles office / cashier only |
| Open bills drawer | logged in ux_events | keep |
| Cleaning tab + cleaner alerts | logged in ux_events | keep |
| Me sheet (switch user, theme, install) | logged in ux_events | keep |
| Kitchen watch (ready alerts) | logged in ux_events | keep |
| Setup › Staff | logged in ux_events | keep |
| Setup › Tables | logged in ux_events | keep |
| Setup › Menu | logged in ux_events | keep |
| Setup › Settings | logged in ux_events | keep, add usage-capture switch |
| Setup › Trial (replay a day) | logged in ux_events | keep |
| Setup › Usage + Comfort report | logged in ux_events | rebuild the loader |
| Usage capture (`ux`) | logged in ux_events | keep, slow down writes |
| Drafts and refresh safety | logged in ux_events | keep |

---

## Sign-in and shell

### Sign-in — names + keypad (`loginView`, `pinKey`, `verify`)
- **Where:** captain.html first screen; role filter chips when several roles exist.
- **Answers:** "Who is using this phone?" — any floor staff.
- **Data:** `crew/_list` (names, roles, off); `crew/{id}.code` read to check; writes `staff/{uid}`; `localStorage hayat-cap-me`.
- **How:** tap your name → 4–6 digit keypad → Sign in. Switched-off people are hidden. Only someone who signed in here
  is resumed (an office sign-in on the website does not open the captain app).
- **States:** wrong code shakes; "No staff yet" card.
- **Cost:** listener on `crew/_list`.
- **Use:** logged in ux_events
- **Problems:** the empty-state text points to the owner app's Staff page (`:764`), which moved to Setup. Codes are
  checked in the browser against `crew/{id}` — readable while the database rules are open.
- **Decision:** keep; fix the text.

### Halls pick (`spacesView`)
- **Where:** after sign-in (not office / cleaner): "Where are you working, <name>?" — tick halls, All halls, Start.
- **Data:** `localStorage hayat-cap-space` (per person per business day).
- **Use:** logged in ux_events
- **Decision:** keep.

### Top bar, bottom nav, offline strip (`topBar`, `nav`)
- **Where:** every screen: Hayat + role, TRIAL pill, live / offline pill, my name (→ Me sheet); ⌂ to the Hub for
  office / cashier; nav Tables · Bills (badge = bills printed not paid) · Clean (badge = open requests); cleaner gets Clean · Tables.
- **States:** "No internet · KOTs and payments wait until it is back".
- **Use:** logged in ux_events
- **Decision:** keep.

---

## Floor (`floorView`)

### Summary, hall chips, legend
- **Where:** top of Tables: tiles Tables busy / Running ₹ / Bill due / Cleaning; chips My halls · All · each hall (busy / total) · ★ My bills · ✎ Halls; legend Free / Eating / Bill given / Cleaning + seats used.
- **Answers:** "How busy is my hall?" — captain / waiter.
- **Data:** `orders` (or `trial_orders`) listener (36 h), `cleanreq`, `settings/floor` (spaces + tables, default `DEF_FLOOR`).
- **Use:** logged in ux_events
- **Problems:** the Running ₹ tile is shown to waiters too (`:794`); empty text "Tap ★ Mine" does not match the "★ My bills" chip (`:805`); chips ~35 px.
- **Decision:** keep; show Running ₹ to captain / cashier / office only.

### Attention strip (`attention`, `attnHtml`)
- **Where:** under the chips.
- **Answers:** "Which table needs me now?" — captain / waiter.
- **How:** items not sent > 4 min (top), bill given > 10 min not paid, last KOT > 35 min ago, cleaning waiting > 6 min (urgent first); max 6, tap = open the table.
- **Use:** logged in ux_events
- **Decision:** keep.

### Table cards (`tableCard`, `seatSvg`) and long press (`longPress` → `tableMenu`)
- **Where:** grid per hall.
- **Answers:** "State of each table: free, eating (cooking / ready / hold / part paid), bill given, cleaning."
- **How:** tag + table name + money left + time + guests / seats + waiter short name; unsent count instead of the seat
  dots; 📌 note in the title. Tap = open; hold = quick actions (not for cleaners).
- **Use:** logged in ux_events
- **Decision:** keep.

### Guests sheet (`guestSheet`)
- **Where:** opening a free table: "how many guests?" 1–12, Skip.
- **Data:** `pax` on the order / draft.
- **Use:** logged in ux_events
- **Decision:** keep.

---

## Order screen (menu mode) and dock

### Quick pick / category list (`itemsHtml`, `itemHtml`)
- **Where:** order screen body: "Quick pick · selling now <hour>" (top 16 by this hour) or a category's dishes; sizes as buttons (Qtr / Half / Full) with a count badge.
- **Data:** menu learned from VMENU bills (`settings/pos_menu`, office edits `settings/pos_edits`) or the website menu (`settings/captain.menuSrc`).
- **States:** out-of-stock dishes greyed ("hold to undo"); wide screens (≥ 900 px) show menu + bill column.
- **Use:** logged in ux_events
- **Decision:** keep.

### Dock — suggestions (`sugHtml`, `suggestions`)
- **Where:** row above the search.
- **How:** empty table → a Full mandi for 3+ guests + selling now; no drinks yet → a made drink × guests; "goes with · n %" from item pairs; ↻ Repeat KOT n.
- **States:** placeholder "Smart picks show here as the order grows" (keeps the row height).
- **Use:** logged in ux_events
- **Decision:** keep.

### Dock — category stepper and grid (`catsHtml`, `stepCat`, `catGrid`)
- **Where:** ‹ 🍗 Mandi · 2/12 · all ▾ › ; swipe the list left / right; tap the name = all categories as tiles.
- **Use:** logged in ux_events
- **Decision:** keep.

### Dock — search and results (`sresHtml`, `searchMenu`, `srchDone`)
- **Where:** search box at the thumb; up to 8 results stacked right above it (best nearest), each with its sizes.
- **How:** word prefixes, initials (`cmf` = Chicken Mandi Full), size tokens, one-letter typos; Enter adds the best hit; "Done" / Esc / phone Back leaves the search.
- **States:** no result → "＋ Add “<typed>” as a new dish" + the initials hint.
- **Use:** logged in ux_events (searches with no result feed the Comfort report).
- **Problems:** clear ✕ is 32 px (`captain.html:308`).
- **Decision:** keep.

### Dock — tray, tray2, Send KOT (`orderDock`, `tray2`)
- **Where:** bottom: ₹ total · n items · "n not sent" · bill ▴ ; ✎ note (KOT options) ; **Send KOT** (disabled while sending). While typing, a one-line tray2 shows the last two items.
- **Data:** drafts per phone `localStorage hayat-cap-draft` (stamped person / day / trial); sending = transaction on `orders` + `tablelock/{tableId}` (two phones on one table make one bill); idempotent by draft `sid`.
- **Use:** logged in ux_events (KOT timing = first add → send).
- **Decision:** keep.

### Snackbar Undo, quantity sheet, out of stock (`snack`, `addAndSnack`, `qtySheet`, `toggleStock`)
- **Where:** every add shows "+ dish · ₹ · UNDO" for 2.6 s; hold a size (430 ms) = quantity grid 1–10; captain / office / cashier can mark "🚫 Out of stock today (every phone)".
- **Data:** `settings/stock {day, off:{id}}` (resets next business day).
- **Use:** logged in ux_events (undo counts feed the Comfort report).
- **Decision:** keep.

### New dish from search (`newDishSheet`, `newDishSave`)
- **Where:** empty search → "＋ Add “…” as a new dish".
- **Answers:** "The dish is not on the menu — add it and put it on this order" — any signed-in staff.
- **Data:** transaction appends to `settings/pos_edits.add` `{id, name, cat, kit, ch, new:true, by, at}`.
- **How:** name (cleaned), category (guessed), goes to Main kitchen / Juice counter / No ticket, one price or Qtr / Half / Full; refuses no name, no price, a very large price, or a name already on the menu.
- **States:** if the menu source is the website menu, the toast says to switch to VMENU to see it.
- **Use:** logged in ux_events (`newdish`).
- **Decision:** keep (office checks "🆕 added by" in Setup › Menu).

---

## Bill view (bill mode) and bill actions

### Bill view (`orderView` bill mode, `progHtml`, `newCard`, `billNudge`)
- **Where:** a table with a bill opens on the bill (phones); "＋ Add items" / 🔍 switch to dishes; after Send KOT it returns here.
- **Answers:** "What is on this table, how far is the kitchen, what is left to pay?" — waiter / captain.
- **How:** progress Seated → KOT n → 🍳 Cooking → ✅ Ready → 🧾 Bill → 💰 Paid (dashed "no screen" when the KDS gives no states); amber "🆕 Not sent yet" card on top; Bill / Items summary; lines with round colours K1–K6 and times (tap = note or remove); Kitchen list per KOT (👀 saw it / 🍳 cooking / ✅ ready / 🥤 you bring / 🔥 Fire); "something sweet?" before the bill; "🕘 Everything on this bill · n steps".
- **Data:** `kds`, `kds_state` (kitchen states, `kdsWatch`).
- **Use:** logged in ux_events
- **Decision:** keep.

### Bill sheet / bill column (`billHtml`, `billSheet`)
- **Where:** tray ▴ on phones; right column on wide screens.
- **How:** Sent to kitchen / New · not sent yet groups, subtotal / discount, Total; actions: KOT options + Send, or Due bill + Pay.
- **Use:** logged in ux_events
- **Problems:** − / + on unsent lines are 32×34 px (`captain.html:168`).
- **Decision:** keep.

### KOT options and Fire (`kotSheet`, `fireKot`)
- **Where:** ✎ next to Send KOT.
- **How:** flags Urgent / No rush / Serve hot / Starters first / Serve together / Parcel / Hold + typed note; kitchens chosen from the dishes, switch one off; NO KOT dishes listed as "You bring". A held KOT prints / shows only after 🔥 Fire.
- **Data:** `kot.note`, `kot.flags`, `kot.pri`, `kot.hold`, `kot.skip`, `kot.fireAt`.
- **Use:** logged in ux_events
- **Decision:** keep.

### Notes — table, item, sent item (`onoteSheet`, `noteSheet`, `sentNoteSheet`)
- **Where:** ⋯ → Note for this table / tap the banner; item note chips (less spicy, no onion, kids portion, allergy…); tap a sent dish → change note.
- **Data:** `o.note`, `lines[].note` (never printed on the customer bill); edits logged `kind:'note'`.
- **States:** a changed note on a sent dish updates the KDS but not the printed ticket (toast says so).
- **Use:** logged in ux_events
- **Decision:** keep.

### Remove / void (`voidSheet`, `reasonSheet`, `voidLine`)
- **Where:** tap a sent dish → Remove; reasons Customer changed mind / Wrong entry / Out of stock / Taking too long / Complimentary.
- **Data:** `edits[]`, cancel ticket `kots[] kind:'cancel'`, print job.
- **States:** refused below money already taken.
- **Use:** logged in ux_events (`void`).
- **Decision:** keep.

### Due bill (`dueBill`, `printBill`)
- **Where:** Due bill / 🖨 Bill again on the bill and the dock.
- **Data:** `dueAt`, `dueCount`, `print_jobs` kind `bill` (shop PC prints).
- **Use:** logged in ux_events (`due`).
- **Decision:** keep.

### Pay sheet (`paySheet`, `upiLink`, `markPaid`)
- **Where:** Pay ₹ on the bill / dock.
- **Answers:** "Take the money, give change, close the bill" — captain / cashier.
- **How:** modes Cash · UPI · Card · Credit · Split; own keypad (no phone keyboard); fields Cash received, Discount (₹ / % chips, round off), Tip, Split parts; note buttons (exact, next 50 / 100 / 500…); "Give back ₹x"; UPI QR with the amount (second tap "₹x arrived?"); part payments ("Take ₹x now · rest stays"); Credit needs a name (phone optional) → credit book; "Call the cleaner when paid" tick.
- **Data:** `o.pays[]`, `o.credit`, `creditOpen`, `moneyDay`, `paid*`; what was typed kept 15 min in `localStorage hayat-cap-pay` (per person) and re-opened after a refresh.
- **States:** refuses if the total changed since shown, or ₹0.
- **Use:** logged in ux_events (pay timing, mode).
- **Decision:** keep.

### Paid sheet — undo, refund (`paidSheet`, `undoPay`, `undoPart`, `refundSheet`)
- **Where:** opening a paid bill.
- **How:** Undo payment (10 min for anyone, any time for office / cashier; refused after credit money, a refund or a new bill on the table); "↩ Undo the last part payment"; Refund (office / cashier, up to money paid).
- **Data:** `undone[]`, `refunds[]`.
- **Use:** logged in ux_events
- **Decision:** keep.

### Table menu (`tableMenu`), move (`moveSheet`), cancel (`cancelBill`), clean (`cleanSheet`)
- **Where:** ⋯ on the order head, or hold a table.
- **How:** Note for this table · Call cleaner (kind + Normal / 🔴 Urgent + note) · Move to another table (free tables only) · Due bill · Cancel bill (reason; every cooked item gets a cancel ticket).
- **Use:** logged in ux_events
- **Decision:** keep.

### History sheet (`histSheet`, `histEvents`)
- **Where:** "🕘 Everything on this bill".
- **How:** seated, KOTs with items / notes / hold, fire, cancels, note changes, moves, bill printed, paid — time + who.
- **Use:** logged in ux_events
- **Decision:** keep.

---

## Bills, drawer, cleaning, me

### Bills tab (`billsView`, `creditView`, `creditInSheet`)
- **Where:** nav › Bills: Open · n / Paid / 📒 Credit book.
- **Answers:** "Which bills are open, what came in today by mode, who owes us?" — captain / cashier.
- **Data:** orders (36 h), `creditOpen == true` listener, `moneyDay == today` listener.
- **How:** Open: count + Running ₹ + rows; Paid: Cash / UPI / Card / … money in today (part pays + credit received − refunds) + tips; Credit: grouped by person, Receive part / full with mode + ref.
- **Use:** logged in ux_events
- **Problems:** money tiles visible to every role (`:1080–1100`).
- **Decision:** keep; tiles for cashier / captain / office.

### Open bills drawer (`billsDrawer`)
- **Where:** swipe from the right edge.
- **Use:** logged in ux_events
- **Decision:** keep.

### Cleaning tab (`cleanView`, `cleanStep`, `onClean`)
- **Where:** nav › Clean (cleaner's home).
- **Answers:** "Which tables need cleaning, who is on it?" — cleaner / captain.
- **Data:** `cleanreq` (or `trial_cleanreq`) listener; statuses open / taken / done / cancelled.
- **How:** Waiting / Done today / average minutes; cards with 🙋 On it and ✓ Done; urgent first; new request beeps + vibrates.
- **Use:** logged in ux_events
- **Decision:** keep.

### Me sheet (`meSheet`)
- **Where:** tap my name: Switch user, Theme (auto / dark / light), Install.
- **Data:** signs out and reloads on switch; `hayat-cap-theme`.
- **Use:** logged in ux_events
- **Decision:** keep.

### Kitchen watch (`kdsWatch`, `kotState`, `kdsSt`)
- **Where:** background on the floor app.
- **Answers:** "Is this KOT seen / cooking / ready?" — waiter.
- **Data:** `kds` (done tickets) and `kds_state` listeners (12 h); station map copied from kds.html — keep identical.
- **How:** "🍽️ A4 · ready to serve" with beep + vibrate to the table's waiter (or office / runner); "n of m ready" per kitchen screen.
- **Use:** logged in ux_events
- **Problems:** duplicated station rules (also in `kds.html:99`) — a change in one breaks "n of m ready".
- **Decision:** keep; move the mapping into one shared file.

---

## Setup (`setup.html`, office only)

### Setup › Staff (`staffAdmin`, `personSheet`, `addPerson`)
- **Where:** Setup first tab.
- **Answers:** "Who can sign in, with which role and code?" — office.
- **Data:** writes `crew/{id}` `{name, role, code, phone, off}` and `crew/_list`.
- **How:** Add a person (name, role, phone, 4–6 digit code prefilled random); tap a person = edit role / phone / new code, Show code, Switch off / on, Remove (confirm).
- **Use:** n.a. (Setup does not log — `uxOn` is off there)
- **Problems:** "+ Add" without a noun (`:1127`); "Show code" reveals a code in a toast (works only while rules are open).
- **Decision:** keep.

### Setup › Tables (`tablesAdmin`, `saveFloor`)
- **Where:** Setup › Tables.
- **Data:** `settings/floor {spaces:[{id, name, tables:[{id, name, seats, shape, rot}]}]}`.
- **How:** per space: name, delete, table rows (name, seats 2–12, shape), + Add table; + Add a space; Save tables.
- **Use:** n.a. (Setup does not log)
- **Problems:** seat buttons 34×32 px (`captain.html:292`); "Drag-and-drop room design comes later" (`:1184`) is stale.
- **Decision:** keep.

### Setup › Menu (`menuAdmin`, `buildPosMenu`, `ensurePosMenu`)
- **Where:** Setup › Menu.
- **Answers:** "What do the captains sell, at what price?" — office.
- **Data:** `settings/pos_menu` (learned from VMENU bills: last 7 day logs + 2 months; rebuilt when > 20 h old by the first phone under a lease `settings/pos_menu_lease`, and every 3 h); `settings/pos_edits {price, hide, add}`.
- **How:** VMENU list / Website menu switch, "↻ Learn again from VMENU now", find a dish, price per size, hide, "🆕 added by" marks, Add a dish VMENU has not sold yet.
- **Cost:** a rebuild reads several full day logs (~1 MB each) on whichever phone wins the lease.
- **Use:** n.a. (Setup does not log)
- **Decision:** keep.

### Setup › Settings (`settingsAdmin`, `saveCfg`)
- **Where:** Setup › Settings.
- **Data:** `settings/captain`: `callRelay` (in-app calls relay link), `upi`, `upiName`, `trial`, `printKot`, `kdsTrial`, `printBill`, `cleanAfter`.
- **States:** printer line reads `settings/print` (shop PC agent / kitchens).
- **Use:** n.a. (Setup does not log)
- **Problems:** no switch for usage capture (`uxLog`), which writes the most to Firestore.
- **Decision:** keep; add the switch.

### Setup › Trial — replay a real day (`trialAdmin`, `simPrepare`, `simStep`, `clearTrial`)
- **Where:** Setup › Trial.
- **Answers:** "Watch the floor fill with real-looking traffic before going live" — office.
- **Data:** reads a `vm_daylog`; writes `trial_orders` (`source:"sim"`), `trial_tablelock`, `trial_cleanreq`; "Clear trial data" deletes them.
- **How:** dine bills from an hour, N bills, speed 1 / 5 / 20 / 120×: seat → KOT → add-on → due → paid.
- **Use:** n.a. (Setup does not log)
- **Decision:** keep.

### Setup › Usage + Comfort report (`usageAdmin`, `uxLoad`, `uxEvents`, `comfortHtml`)
- **Where:** Setup › Usage.
- **Answers:** "What troubles staff most in the captain app?" — office.
- **Data:** `ux_sessions` (7 days) + `ux_events` chunks.
- **How:** Comfort report ranks problems (errors ×5, rage taps ×4, searches with no result ×3, undo ×2, dead taps / gave-up searches / slow KOT > 90 s ×1.5) with what to try; medians Order → KOT, Pay sheet; dead / rage / undo rates; adds by route; no-result searches; errors; each session step by step; JSON download.
- **Cost:** sequential per-chunk reads (`:1656–1661`) — slow and up to thousands of reads per open.
- **Use:** n.a. (Setup does not log)
- **Decision:** rebuild the loader (one query per day of `ux_events`, or a nightly summary doc).

---

## Background

### Usage capture (`ux`, `uxStart`, `uxFlush`)
- **Where:** captain app only (off in Setup).
- **Data:** `ux_sessions/{sid}`, `ux_events/{sid}_{nnnn}`.
- **Cost:** 2 writes per 15 s per active phone (`:1559–1561`).
- **Use:** logged in ux_events (it is the log).
- **Problems:** write volume; tap text (`innerText`, first characters) can contain dish names and customer notes.
- **Decision:** keep; flush every 60 s (or at 60 events) and drop the per-flush `ux_sessions` merge.

### Drafts and refresh safety (`saveDraft`, `pruneDrafts`, `saveUI`, `restoreUI`)
- **Data:** `localStorage hayat-cap-draft`, `hayat-cap-ui` (45 min), `hayat-cap-pay` (15 min); Firestore persistent cache.
- **How:** unsent items, screen, table, search and the pay sheet come back after a refresh or a killed app; someone else's drafts are not shown.
- **Use:** logged in ux_events
- **Decision:** keep.

---

## Clear UI problems worth fixing now (small, safe)
1. Login empty state: point to "Setup › Staff" (setup.html), not the owner app — `captain.js:764`.
2. Floor empty text: "Tap ★ My bills to see all" — `captain.js:805`.
3. Setup › Staff button "+ Add person" — `captain.js:1127`.
4. Remove "Drag-and-drop room design comes later" — `captain.js:1184`.
5. Unsent-line − / + to 40 px — `captain.html:168`; clear-search ✕ to 40 px — `captain.html:308`; chips to 40 px — `captain.html:81`; Setup seat buttons to 40 px — `captain.html:292`.
6. Hide the Running ₹ tile and Bills money tiles from waiter / runner / cleaner roles — `captain.js:794`, `:1080–1100`.
7. Add a "Usage capture" on / off switch to Setup › Settings (the code already reads `cfg('uxLog')`) — `captain.js:1194`, `:1556`.
