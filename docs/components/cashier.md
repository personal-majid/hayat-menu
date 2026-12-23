# Cashier app — `cash.html` (page title "Hayat Day close", header "💵 Hayat cash")

**What it is for.** The cashier closes the day on the phone: counts cash and GPay / bank, adds card swipes and money
banked, takes a photo of the handwritten page, and sees at once what *should* be there (yesterday's close + VMENU sales −
VMENU spends) and whether the count matches. It is also where spends paid during the day are entered with vendor, item,
quantity, rate and tender (cash / GPay / card / split), and where the balance sheet day by day is read.
Roles: office or cashier (`HayatAuth.form`, once per phone). English only since v559.

Writes ONLY: `cashbook/{day}` (merge; `edits[]` trail, `firstBy`), `cashbook_img/{day}` (photo data-URL),
`cash_exp/{day}.lines.{id}` (spends; removed lines kept under `removed`), `settings/cash_vendors.v`.
Reads: `cashbook` (120 days), `cash_exp` (70 days), `vm_meta/days` (shop PC day index incl. `bal`, `inCash`, `inCard`,
`paidOut`, `rev`), today's `vm_daylog` (live: `paidOut`, `draftTotal`), other `vm_daylog` days on demand,
`settings/cashbook` (card in / out), `settings/cash_vendors`. Never writes `vm_*`.

## 5 most important components
1. **Day close** (`closeTab` + `audit`) — the count and the ✓ Matches / Short / Extra verdict.
2. **Right now · should be in the counter** (`nowSplit`) — cash and GPay apart, before counting.
3. **Add a spend** (`spendsTab`) — amount, vendor, tender, optional item / qty / rate.
4. **Balance sheet · day by day** (`balanceTab`) — every saved close with change and short / over.
5. **Date bar** (`dayBar` via `hayat-ui.js`) with ⚠ chips for days that did not match.

## Top problems
1. **Data cost:** a live listener on today's whole `vm_daylog` doc (`cash.html:438`, up to ~1 MB by night, re-sent on
   every bill change) and on `vm_meta/days` (`:436`, ~0.5 MB, re-written by the shop PC whenever a day changes, up to once a minute) — the cashier
   phone re-downloads megabytes all evening just to read three numbers.
2. Gap days and spend item lists read whole day logs too: `loadDL` up to 12 days (`:167`), `loadVB` 21 days first time (`:271`).
3. Balance sheet table has 6 money columns at 375 px (`:337`) — overflows or squeezes; "Off" is jargon.
4. Tap targets under 40 px: spend line ✎ / ✕ (`.el .x`, `:72`, ~26 px), vendor-sheet "Close" (`.btn.sm`, `:35`, ~30 px),
   unit chips (`.units button`, `:82`, ~34 px).
5. Dead code: language bar / `TXC` Hindi–Malayalam strings and `D.lang` handler (`:105–114`, `:395`), `#day` change handler
   (`:427`) and `nav.tabs` CSS (`:24–26`) from before the shared date bar.
6. Every keystroke in a count box re-renders the whole page (`:419`) — on slow phones the caret can jump.

| Component | Use | Decision |
|---|---|---|
| Sign-in gate | n.a. (no usage log) | keep |
| Header (who chip) | n.a. (no usage log) | keep |
| Home — three big boxes | n.a. (no usage log) | keep |
| Day close · Right now should be | n.a. (no usage log) | keep |
| Day close · count inputs + photo | n.a. (no usage log) | keep |
| Day close · check box (audit) | n.a. (no usage log) | keep |
| Day close · figures written on the page | n.a. (no usage log) | keep (folded) |
| Save bar (Save / WhatsApp) | n.a. (no usage log) | keep |
| Add a spend form | n.a. (no usage log) | keep |
| Vendor sheet | n.a. (no usage log) | keep |
| Today's spends list | n.a. (no usage log) | keep |
| Balance · money with us now | n.a. (no usage log) | keep |
| Balance · spends week / month | n.a. (no usage log) | keep |
| Balance · day by day table | n.a. (no usage log) | rebuild for phones |
| Date bar (`hayat-ui.js`) | n.a. (no usage log) | keep |
| Estimates engine (`dayVal`) | n.a. (no usage log) | keep, read a small summary instead of day logs |
| Weak-signal handling (`sendSoft`) | n.a. (no usage log) | keep |
| Demo mode | n.a. (no usage log) | keep |
| Language leftovers | n.a. (no usage log) | delete |

---

## Shell

### Sign-in gate (`boot` → `HayatAuth.form`)
- **Where:** cash.html on first open on a phone.
- **Answers:** "Who is this, and may they close the day?" — cashier / office.
- **Data:** `staff/{uid}` via `hayat-auth.js`; roles `office`, `cashier`.
- **States:** error card when Firebase cannot start.
- **Cost:** one read of the crew list.
- **Use:** n.a. (no usage log)
- **Problems:** none.
- **Decision:** keep.

### Header and who chip (`#who`)
- **Where:** sticky header, "💵 Hayat cash" + "name · role".
- **Problems:** the page is called "Day close" (title, menus, Hub) but the header says "Hayat cash" (`cash.html:97`); loads Google Fonts (two families) on a cashier phone (`:14–15`).
- **Decision:** keep; use one name.

### Home — three big boxes (`homeTab`)
- **Where:** first screen: 💵 Day close (wide) · 🧾 Add a spend · 📊 Balance.
- **Answers:** "What do I need to do?" — cashier.
- **Data:** today's `cashbook` and `cash_exp`.
- **How:** Day close shows "Saved hh:mm · tap to change" when done; Add a spend shows "n spends today · ₹".
- **States:** demo strip; phone Back returns home (`history.pushState`).
- **Use:** n.a. (no usage log)
- **Problems:** "Saved" time uses `at` of the last edit, not the first save — fine but unlabelled.
- **Decision:** keep.

---

## Day close (`closeTab`)

### Right now · should be in the counter (`nowSplit`)
- **Where:** top of Day close.
- **Answers:** "Before I count, how much cash and how much GPay should there be?" — cashier.
- **Data:** yesterday's VMENU till count (`vm_meta/days.{day}.bal`: `counted`, `cash`, `card`), else the last page close
  (`prevClose`); today's `inCash` / `inCard` (shop PC) or the bills; spends = max(VMENU saved + typed-not-saved, this page).
- **How:** cash = start cash + cash bills − spends paid in cash − banked; GPay = start GPay + GPay / card bills − GPay spends − card swipes (when `settings/cashbook.card = out`). Days with no close in between are carried (`gapSum`).
- **States:** "≈ suggested" with a source note (`estNote`) when any figure is a guess; "Enter yesterday's cash and GPay once below" when no start exists; "No spends in VMENU yet — enter them in VMENU as you pay".
- **Cost:** live listeners (see top problem 1).
- **Use:** n.a. (no usage log)
- **Problems:** the two explanation lines are long arithmetic sentences (`:236–237`) — dense for a cashier at closing.
- **Decision:** keep; put the arithmetic behind a "how" fold.

### Count inputs and photo (`data-f` inputs, `#ph`, `shrink`)
- **Where:** Day close card: Cash in hand, GPay / bank balance, Card swipes, Cash moved to bank; first day only "Yesterday cash / GPay"; 📷 Photo of the day's page.
- **Data:** draft in `localStorage hayat-cashdraft`; photo saved on Save to `cashbook_img/{day}` (JPEG ≤ 1300 px, ≤ ~650 KB).
- **States:** "⏳ Saved on this phone · sends when the signal comes back".
- **Cost:** opening a day reads its photo doc (`loadDay`, `:388`) — up to ~650 KB each time the date changes.
- **Use:** n.a. (no usage log)
- **Problems:** every keystroke re-renders the page (`:419`); photo doc is loaded even when only the numbers are needed.
- **Decision:** keep; load the photo only when the cashier taps it.

### Check box — Matches / Short / Extra (`audit`, `.audit`)
- **Where:** under the inputs.
- **Answers:** "Does the money match what VMENU says we should have?" — cashier (and owner via the shared numbers).
- **How:** should have = yesterday's closing (+ gap days) + VMENU sales − paid out (VMENU or this page, the bigger) − card swipes (if out) − banked; diff = cash + GPay − should have. Within ±₹100 = ✓ Matches (green), small = amber, else red.
- **States:** "Enter yesterday's closing once" before any start; "of which typed in VMENU, not saved yet"; "Expenses entered here" vs VMENU.
- **Use:** n.a. (no usage log)
- **Problems:** the note "Settle all bills and enter all expenses in VMENU before closing, or the check is off" (`:258`) is the most important instruction but sits in small grey text under the box.
- **Decision:** keep; move that instruction above the inputs while bills are still open.

### Figures written on the page (`<details>`)
- **Where:** folded card under the check: sales, expenses, expenses cash / GPay, difference on the page.
- **Data:** saved with the close (`csales`, `cexp`, `ecash`, `egpay`, `cdiff`).
- **Use:** n.a. (no usage log)
- **Decision:** keep folded.

### Save bar (`#savebar`: ✓ Save, 📤 WhatsApp)
- **Where:** fixed at the bottom on phones (static on ≥ 900 px).
- **How:** Save writes `cashbook/{day}` (merge, keeps an `edits[]` trail of cash / GPay / card / banked changes) and the photo; WhatsApp shares a text summary (+ photo when the phone can share files).
- **States:** "Fill cash and GPay first"; "⏳ Saved on this phone"; "Could not save — check the signal".
- **Use:** n.a. (no usage log)
- **Problems:** the summary text includes the short / extra figure — shared to whoever the cashier picks.
- **Decision:** keep.

---

## Add a spend (`spendsTab`)

### Spend form
- **Where:** Add a spend: Amount ₹ (big), Paid to (8 vendor chips + "＋ Other / new"), 💵 Cash / 📱 GPay / 💳 Card; fold "More details" = What you bought (VMENU item list), Group (auto), Quantity + unit chips, Rate ₹ / unit (rate ↔ total both ways), last price + ▲▼ %, Note, ⚡ Part cash, part GPay.
- **Answers:** "Record what I just paid, to whom, how" — cashier.
- **Data:** writes `cash_exp/{day}.lines.{id}` `{cat, vendor, n, amt, mode, cash, gpay, vm, vmId, q, unit, by, at, hist}`; new vendors to `settings/cash_vendors`; VMENU item heads from the last 21 `vm_daylog` purchases (`loadVB`, cached `hayat-vbook2`).
- **How:** one tap = one line; the id is fixed per attempt (`EF.pid`) so a double tap saves once.
- **States:** past day → amber warning "You are on <date>, not today… jump back"; edit mode "✓ Save changes".
- **Cost:** first open of the day reads up to 21 day logs (only unseen days later).
- **Use:** n.a. (no usage log)
- **Problems:** unit chips ~34 px (`:82`); the VMENU item list needs 21 full day logs (`:271`).
- **Decision:** keep.

### Vendor sheet (`vendorSheet`)
- **Where:** "＋ Other / new" → bottom sheet: search, list (with usual tender icon and group), "＋ Add vendor".
- **Data:** vendor list = `settings/cash_vendors` + vendors already used here + every VMENU spend head.
- **Use:** n.a. (no usage log)
- **Problems:** "Close" button ~30 px (`.btn.sm`, `:35`, `:293`); typing re-renders the sheet on each key (`:418`).
- **Decision:** keep.

### Today's spends list
- **Where:** under the form: total, Cash / GPay / VMENU tiles, "✓ Same as VMENU" or "VMENU is missing ₹x — enter it in VMENU too", one row per spend with ✎ and ✕.
- **Data:** `cash_exp/{day}`; delete moves the line to `removed.{id}` with who / when.
- **How:** remove uses `confirm()`.
- **Use:** n.a. (no usage log)
- **Problems:** ✎ / ✕ are ~26 px icons side by side (`.el .x`, `:72`, `:321`) — easy to hit the wrong one; native `confirm()` (`:406`).
- **Decision:** keep; 40 px buttons.

---

## Balance (`balanceTab`)

### Money with us now
- **Where:** Balance, first card: Cash · GPay / bank · Total "End of <date>".
- **Data:** latest saved `cashbook` close.
- **Problems:** ignores the VMENU till close when the page was not used that night (the Day close uses it — `prevClose`), so the two screens can disagree.
- **Decision:** keep; use the same "latest close" rule as `prevClose`.

### Spends — this week / this month / last month + by group
- **Data:** `cash_exp` lines, else VMENU `paidOut` (`spendOf`).
- **Use:** n.a. (no usage log)
- **Problems:** group bars only count lines entered here, the totals also count VMENU-only days — the bars do not add up to the tile.
- **Decision:** keep; say "groups = spends entered here".

### Balance sheet · day by day (table)
- **Where:** Balance, full width: Day · Cash · GPay · Total · Change · Off; tap a day = open its close.
- **Data:** last 45 saved closes, `audit` per row.
- **Use:** n.a. (no usage log)
- **Problems:** 6 money columns at 375 px (`:337`); "Off" (`:338`) needs the footnote to be understood.
- **Decision:** rebuild for phones as one row per day (date · total · short/over), details on tap.

---

## Shared parts

### Date bar (`dayBar` → `HUI.day`)
- **Where:** bottom (above the save bar on phones) on Day close and Add a spend.
- **How:** ‹ date › Today; ⚠ chips = saved closes of the last 14 days off by more than ₹100 (`dayMarks`).
- **States:** future days refused.
- **Use:** n.a. (no usage log)
- **Problems:** on Day close the default day is "now − 2 h" (closing after midnight), on Add a spend it is the business day — two screens, two "today"s (`:393`).
- **Decision:** keep.

### Estimates engine (`dayVal`, `prevClose`, `gapSum`, `estNote`, `loadDL`, `VLD`)
- **How:** every figure has a best guess: shop PC → that day's bills → spends entered here → usual (median of last 4 same weekdays). Guesses marked ≈.
- **Cost:** see top problems 1–2.
- **Use:** n.a. (no usage log)
- **Decision:** keep the logic; feed it from `vm_meta/days` once instead of live day logs.

### Weak-signal handling (`sendSoft`, `PEND`)
- **How:** waits 5 s for Firestore, then shows ⏳ and lets the offline cache send later (`localStorage hayat-cashpend`).
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### Demo mode (`?demo`, `demoCtx`)
- **Data:** stand-in database in `localStorage hcash-demo2`; drafts in `hayat-cashdraft-demo`.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### Language leftovers (`TXC`, `langBar`, `D.lang`)
- **Problems:** English only since v559 but the Hindi / Malayalam strings and handlers remain (`:105–114`, `:395`).
- **Decision:** delete.

---

## Clear UI problems worth fixing now (small, safe)
1. Spend row ✎ / ✕ to 40 px buttons with space between — `cash.html:72`, `:321`.
2. Vendor sheet "Close" and other `.btn.sm` to 40 px — `cash.html:35`, `:293`.
3. Unit chips to 40 px — `cash.html:82`.
4. Balance table: hide Cash / GPay / Change columns under 420 px, rename "Off" to "Short / over" — `cash.html:337–338`.
5. One name: header "Day close" (not "Hayat cash") — `cash.html:97`.
6. Move "Settle all bills and enter all expenses in VMENU before closing" above the count boxes — `cash.html:258`.
7. Delete dead code: `#day` handler `:427`, `nav.tabs` CSS `:24–26`, `langBar` / `TXC` non-English strings `:105–114`.
8. Native `confirm()` for removing a spend → second-tap confirm like the other apps — `cash.html:406`.
