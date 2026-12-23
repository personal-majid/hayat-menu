# Counter and office (inside `index.html` + `shop.js`, routes `#/admin/...`) — component inventory

All of these pages live in `shop.js` and are routed by `route()` (shop.js:11169). They share the staff door (`gateRoles`), the
office dock (`officeDock`) and one in-page store (`STORE` / `DB`) fed by whole-collection Firestore listeners (see
menu-site.md § A). There is no usage log for any of them: **Use: n.a. (no usage log)** throughout.

Important context for every decision below: the restaurant bills in **VMENU** on the shop PC. The owner app counts sales from
VMENU (`vm_daylog`), not from the `orders` collection these pages write. Since v654 the public cart sends orders on WhatsApp,
so only in-app checkouts and call-back tickets reach this board. The counter till, phone-order till and drawer therefore run
beside VMENU, and their totals are not the shop's sales.

## Summary

**What it is for.** The office side of the website: a live delivery board (Board / Day / Map), the rider roster and delivery
autopilot, a phone-order till, a counter till (`#/admin/pos`, takeaway / dine-in / delivery with KOT tickets), a cash drawer, the
menu and price editor, printer setup, a customer book with WhatsApp offers, and a Google page.

**Five most important components**
1. Menus & prices editor (`#/admin/menu`) — the only way to change public prices / hide dishes; also feeds the WhatsApp bot.
2. Office board (`#/admin`, `paintAdmin`) — every in-app order and call-back ticket, accept → assign → on the way → delivered.
3. Counter till (`#/admin/pos`) — the researched till (frozen usual grid, two-tap rule, search beats category, KOT delta).
4. Staff door (`gateRoles`) — every staff page's sign-in.
5. Riders page + delivery autopilot card (`#/admin/riders`).

**Top problems**
1. **Two closing tools and two ordering tills beside VMENU.** The Drawer (`#/admin/cash`, `paintCounter` shop.js:7564) closes the
   day on website-order sales only; the cashier actually closes on `cash.html` (VMENU-based). The phone-order till (`#/admin/call`)
   and counter till (`#/admin/pos`) both write `orders` that the owner's sales never count.
2. **Google page asks for "today's offer" on Google and a "five-star link"** (shop.js:6545, 6550, 6553) — breaks the public-text
   rule (no prices / discounts on Google) and Google's review-solicitation guidance; its `business.google.com/reviews|posts` links
   were found not to work on phones (owner app moved to Search deep links in v513).
3. **Outdated sign-in instructions**: the door tells people to set codes on "the Cleaning page → Staff & codes" (shop.js:4051,
   4068) — codes moved to `setup.html` (Staff & tables) in v261; "Ask <owner first name>" is hard-coded (shop.js:4084). The door
   knows only office / captain / waiter / kitchen / cleaner (`roleName`, shop.js:3943) — not cashier or runner.
4. **Shared fallback passcode in a public file** (`config.adminCode`, read by `PASSCODE()` shop.js:42); codes are checked only by
   the strict Firestore rules, which are not live (see CLAUDE.md "Rules — deliberately open").
5. **Delivery autopilot runs only while an office board is open**, and two open boards both run it with no transaction
   (`dispatchTick`, shop.js:4420-4423).
6. **Naming mix-ups**: the Drawer page's title is "Counter" (shop.js:7571) while the dock calls the till "Counter" and the
   drawer "Drawer"; the phone-order page is titled "Till" (shop.js:7807) but the dock says "Phone order".
7. **Office dock drawer is out of date** (shop.js:5741-5756): lists the old Drawer, "Cleaning … staff codes", and misses
   Day close (`cash.html`), Kitchen app (`kitchen.html`), Phones, Install phone apps.
8. Small tap targets on the counter: scope chip 28 px (shop.js:10944), Edit in open bills 30 px (10996), exit 28 px (11000),
   KOT kitchen chips 30 px (11005).

| Component | Use | Decision |
|---|---|---|
| Staff door `gateRoles` | n.a. (no usage log) | keep; fix words + roles |
| Office dock + More drawer | n.a. (no usage log) | keep; update drawer list |
| Office board — Board view | n.a. (no usage log) | keep |
| Board card (actions, WhatsApp texts) | n.a. (no usage log) | keep |
| Assign-a-rider sheet / Decline sheet | n.a. (no usage log) | keep |
| Day view (ledger + backup) | n.a. (no usage log) | keep; label "website orders only" |
| Office map (filters, heat, riders, traffic) | n.a. (no usage log) | keep |
| Connection banner / printer pill / past-orders approvals | n.a. (no usage log) | keep |
| Delivery autopilot card | n.a. (no usage log) | keep; move to a server job later |
| Riders page + rider app settings | n.a. (no usage log) | keep |
| Phone-order till `#/admin/call` | n.a. (no usage log) | merge with counter till (one till) |
| Order editor `#/admin/o/<id>` + side panel | n.a. (no usage log) | keep |
| Customer book `#/admin/who` + offer blast + customer page | n.a. (no usage log) | keep; check privacy |
| Drawer `#/admin/cash` | n.a. (no usage log) | hide — superseded by `cash.html` |
| Menus & prices `#/admin/menu` | n.a. (no usage log) | keep |
| Printing `#/admin/print` | n.a. (no usage log) | keep |
| Google `#/admin/google` | n.a. (no usage log) | rebuild or retire (owner app Around has the links) |
| Counter till `#/admin/pos` (all parts) | n.a. (no usage log) | keep as trial; fold off the dock until VMENU switch-over |
| Settle sheet / tender | n.a. (no usage log) | keep |

---

## A. Shared office pieces

### Staff door (`gate` shop.js:3963, `gateRoles` 3967, `PASSCODE` 42, `unlocked` 3923)
- **Where:** first thing on every `#/admin/...` page, `#/admin/pos` (office, captain, waiter), standalone pages via `hayat-auth.js`.
- **Answers:** "Who are you, and may you open this?" — staff.
- **Data:** `crew/_list` (names + roles), writes `staff/<uid>` {crew, code, role, name} (`STORE.signInCrew`); sessionStorage
  `hayat_admin` for the offline passcode path.
- **How:** already signed in with the right role → page. Wrong role → "Staff only … Sign in as somebody else". Firebase not yet
  answering → "Connecting…" for 4 s (`GATE_WAITED`), abandoned if the hash changed. No database → passcode (office only).
  Empty crew list → shared admin code. Otherwise a name dropdown + code; each allowed role is tried until the rules accept one.
- **States:** offline, connecting, nobody with this role, wrong code.
- **Cost:** one `crew/_list` read per door.
- **Use:** n.a. (no usage log)
- **Problems:** stale instructions (shop.js:4051, 4068 → setup.html); hard-coded owner name (shop.js:4084); roles list lacks
  cashier / runner (shop.js:3943-3957); `config.adminCode` fallback in a public file; with open rules any code passes.
- **Decision:** keep; fix wording and roles; remove the shared code once crew exists.

### Office dock and More drawer (`officeDock` shop.js:5730, `dockAllows` 5720)
- **Where:** bottom of every office page (board, riders, call, menu, print, google, drawer, counter).
- **Answers:** "Where are the other office screens?"
- **Data:** none; `dockAllows` hides what a role may not open (captain: pos, kds, wait, orders, captain; waiter: pos, clean,
  captain; kitchen: kds, clean, stock; cleaner: clean).
- **How:** 5 buttons (Counter, Phone order, Orders, Customers, Riders + rider count) + ⋯ More drawer (All apps, Drawer, Menu,
  Google, Printing, Owner board, Service sim, Kitchen screen, Waitlist, Cleaning, Staff & tables, Stock buys, Space planner,
  Captain app). One page-wide click handler opens / closes the drawer; Esc closes.
- **Use:** n.a. (no usage log)
- **Problems:** drawer list out of date (shop.js:5741-5756): "Cleaning … staff codes" (5750), Drawer instead of Day close, no
  Kitchen app / Phones / Install apps. The Hub (`hub.html`) is the maintained list.
- **Decision:** keep; build the drawer from `nav.js` (`HAYAT_APPS`) so there is one list.

### Connection banner, printer pill, past-orders approvals (`connBanner` 5959, `printerPill` 6146, `seenBar` 4129)
- **Where:** office board corners.
- **Answers:** "Is the database live? Is the print agent alive? Who wants their past orders on a new phone?"
- **Data:** `LIVE` / `FAULT`; `print_jobs` + agent state (`agentState`); `verify` docs (code shown, WhatsApp a code / Approve / No).
- **Use:** n.a. (no usage log)
- **Problems:** the verification code is visible in a collection every public visitor downloads (menu-site.md § A).
- **Decision:** keep.

---

## B. Office board (`#/admin`, `viewAdmin` shop.js:4121, `paintAdmin` 4580)

### Board / Day / Map tabs and top pills (`.conbar`)
- **Where:** office › Orders; tab saved in localStorage `hayat_adview`.
- **Answers:** "What is live right now and how much came in today?" — office.
- **Data:** `orders`, `riders`, settings (`print`, `dispatch`), `pings`.
- **How:** "Today ₹ · n orders · ₹ to collect" (`takings`, delivered since 05:00), "n live ₹", cancelled count, printer pill.
  `measureRoad` asks OSRM once per pinned order (config `routing.osrm`), `learnDoorsteps`, `checkCodes`, `tendRiders`.
- **States:** no orders → "No orders yet."; map view takes the whole window.
- **Cost:** full repaint on any order change (coalesced 250 ms); OSRM call per new pinned order.
- **Use:** n.a. (no usage log)
- **Problems:** "Today" counts website / counter orders only — not the shop's sales (VMENU); easy to misread next to the owner
  app.
- **Decision:** keep; label the pill "website & app orders".

### Board columns (`boardHtml` shop.js:4734) and cards (`boardCard` 4761)
- **Where:** Board tab; on a phone one column at a time with chip navigation (`colnav`, `wireColNav`).
- **Answers:** what to do next with each order — office.
- **How:** columns Placed / Accepted / Assigned / On the way / Delivered (`FLOW`), sorted by wanted time, ₹ per column. Card:
  who, time or ⏱ scheduled tag, first 3 lines (+n more), where (pickup / counter / table / short address + distance + door
  address), total, pay tag, discount, rider, trip tag, kitchen chip (In the kitchen / Ready), one main action (Accept, Assign a
  rider, On the way, Mark delivered, Collected), a "not reachable / off duty — give it to someone else" flag, then Call /
  WhatsApp (status-specific message: ask, accepted, on the way, thanks) / Maps / Edit. Tickets show "☎ Wants a call" with Call
  and "Write it down".
- **Data:** writes status via `STORE.setStatus` (forward only, `statusMoveOk`), `printJob` on accept (KOT) when auto.
- **Use:** n.a. (no usage log)
- **Problems:** delivered-but-unpaid cards stay on the board until paid (by design, `onBoard`).
- **Decision:** keep.

### Assign-a-rider sheet (`assignSheet` 4970) and Decline sheet (`declineSheet` 4891)
- **Answers:** pick a rider (off-duty riders listed greyed, "+ Add a rider"); decline with a reason sent to the customer.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### Day view — ledger and backup (`dayLedger` 4246, `backupBar` 4294, `backupAll` 4232, `backupMonth` 4240)
- **Where:** "Day" tab.
- **Answers:** "What was delivered / paid on a business day (05:00 cut)?" + download a JSON backup of collections or one month.
- **Data:** `orders` (and `archive/YYYY-MM.json` files for older days per the comment).
- **Use:** n.a. (no usage log)
- **Problems:** website orders only; JSON backup includes customers' details into the Downloads folder of whoever taps it.
- **Decision:** keep; label it.

### Office map (`drawAdminMap` 5821, `mapFilterBar` 5504, `drawClusters` 5575, `riderStrip` 5676, `trafficStrip` 5304, `mapTop` 5654)
- **Where:** "Map" tab (laptop screen).
- **Answers:** where orders and riders are, which areas order most, traffic on the highway.
- **Data:** orders with pins, rider positions (`pings` / order `rLat`), TomTom flow tiles + route times (`config.traffic.tomtomKey`),
  localStorage `hayat_mapview`, `hayat_mapfilter`, `hayat_mapheat`, `hayat_ridopen`, `hayat_trafopen2`.
- **How:** Leaflet map built once and kept (v405: container swapped back in on repaint, pins moved in place by id); filter chips
  by status / range; heat clusters; one row of two pills (riders summary, traffic summary) with drop-downs; ⌂ frames all pins.
- **States:** a ride live → `liveWatch` keeps dots moving without rebuilding.
- **Cost:** map tiles, TomTom requests when the traffic pill is open.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### Delivery autopilot card (`dispatchCard` 4486, `dispatchTick` 4420, `bestDropOrder` 4383, `tripResequence` 4400)
- **Where:** Riders page.
- **Answers:** "Send accepted orders to the kitchen screen, give ready ones to a free rider, group nearby drops."
- **Data:** `settings/dispatch` {kitchen, assign, group, km, wait, max}; order fields `kitchenAt`, `readyAt` (set by
  `kds.html`), `riderId`, `trip`, `tripSeq`, `tripN`, `autoAt`.
- **How:** every store change + every 5 s on an office browser: ready orders within `km` share a trip (≤ `max` drops), wait up to
  `wait` min for a neighbour still cooking, else the free rider with fewest deliveries; drop order = least riding (straight line).
- **States:** assign off by default; does nothing with no office board open.
- **Use:** n.a. (no usage log)
- **Problems:** browser-only and duplicated across open office tabs without a transaction (shop.js:4420-4466); WhatsApp orders
  never enter it.
- **Decision:** keep; later move the tick to a Worker cron.

---

## C. Riders page (`#/admin/riders`, `viewRiders` 8353, `paintRiders` 8372)
- **Where:** office › Riders.
- **Answers:** who rides, who is available, invite a rider, rider-app switches.
- **Data:** `riders` (name, phone, avail, off, uid, claimedAt, code), `settings/rider` {today, slide, earn}
  (`riderAppCard` 8358), `settings/dispatch` (autopilot card).
- **How:** add (name + phone), edit, remove, available / off toggles, WhatsApp invite with a 6-digit code (`riderInvite`,
  rider.html#join=…), sign a rider out, `mendRiders`.
- **Use:** n.a. (no usage log)
- **Problems:** the phone placeholder shows a real-looking number (shop.js:8421) — use a dummy pattern.
- **Decision:** keep.

---

## D. Phone-order till (`#/admin/call`, `viewCall` 7416, `paintCall` 7800, `tillMenu` 7695)
- **Where:** office › Phone order (page title "Till").
- **Answers:** take an order on the phone and put it on the board — office.
- **Data:** writes `orders/<id>`; customer book (`STORE.customerMatch`, `customerFetch`, `rememberCustomer`); held tickets in
  localStorage `hayat_hold`.
- **How:** menu as tiles under category chips (popular first, `popularDishes`), search, size sheet, per-line and per-order note
  chips (`ORDER_CHIPS`, `LINE_CHIPS`), phone / name / address / comment, known-customer match + "same as last time", discount %
  or ₹, delivery / packing charge, pay now or later, hold / recall ("Parked"), "Put it on the board".
- **Use:** n.a. (no usage log)
- **Problems:** a second till next to `#/admin/pos` with a different layout; title "Till" vs dock "Phone order" (shop.js:7807).
- **Decision:** merge into the counter till (delivery mode already needs phone + address).

## E. Order editor (`#/admin/o/<id>`, `viewEdit` 8103, `paintEdit` 8107, `orderBody` 8135, side panel `orderPanel` 8314)
- **Where:** card "Edit" / order id links; opens as a side panel on the board, full page for a shared link.
- **Answers:** change lines, address, pay, notes, cancel with reason; see history.
- **Data:** `orders/<id>`, `STORE.edit`, `STORE.cancel`, `STORE.setPaid`.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

## F. Customer book (`#/admin/who`, `viewCustomers` 6974, `paintCustomers` 6978, `#/admin/c/<id>` `paintCustomer` 7268)
- **Where:** office › Customers.
- **Answers:** who ordered, how often, favourites, where they live; send an offer one by one on WhatsApp.
- **Data:** the book is kept in the office browser's localStorage `hayat_custbook` (one-time pull from `customers` when empty),
  `orders`; offer text + sent marks in sessionStorage `hayat_offer`, `hayat_osent`; sort `hayat_csort`; customer map
  (`drawCustomerMap` 7360).
- **How:** search by name / address / digits; "Send an offer to these N" walks the list opening wa.me one at a time (`offerBar`
  7176, default text `offerDefault` 7170).
- **Use:** n.a. (no usage log)
- **Problems:** the `customers` collection is world-readable while rules are open (CLAUDE.md). Per-browser book means two
  office devices see different books.
- **Decision:** keep; keep the book server-side once rules are strict.

## G. Drawer (`#/admin/cash`, `viewCounter` 7562, `paintCounter` 7564)
- **Where:** office › ⋯ › Drawer (page title "Counter").
- **Answers:** float, cash in / paid out, "should be in the drawer", close the day, share the day on WhatsApp.
- **Data:** `pos_days/<day>` {float, ins[], outs[], closed}; `daySales()` from `orders` only.
- **States:** "Loading the drawer…" until `pos_days` answers (saves blocked before that, v294).
- **Use:** n.a. (no usage log)
- **Problems:** counts website / counter orders, not VMENU bills, so its "should be" is not the shop's; the cashier now closes
  on `cash.html` (Day close) — two closing records. Page title "Counter" (shop.js:7571) collides with the counter till.
- **Decision:** hide (remove from dock / hub) — superseded by `cash.html`.

## H. Menus & prices (`#/admin/menu`, `viewMenuAdmin` 6562, `paintMenuAdmin` 6811)

### 💰 Prices (`peHtml` 6605, `peWire` 6707, state `PE`)
- **Where:** top of Menus.
- **Answers:** "Change a price now" — office.
- **Data:** active imported menu `menus/<id>` (`STORE.saveMenu`, same id), `hist` [{at, by, ch:[{n,l,a,b}], undo?, csv?, add?}]
  (last 30).
- **How:** search, every dish with one box per size, typed changes kept across repaints (`PE.draft`), sticky "N prices changed ·
  Undo typing · Save"; refuses prices outside 1–20,000, asks when a price moves by more than half; "Recent price changes" with
  Undo (only prices still at the new value). Built-in menu active → "Make an editable copy".
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### Menus list, CSV download / upload (`peCsv` 6654, `peCsvCard` 6694, `peMerge` 6668, `parseMenuCsv` 2238)
- **Answers:** which menu is served; bulk price changes in Excel.
- **How:** "Make active" / Remove per imported menu; download live menu CSV (Excel UTF-8 BOM); upload → preview (prices that
  change, new dishes, dishes missing) → "Update the live menu" (merge by section + name, keeps id / photo / story / place) or
  "Add as a separate menu". Template + README links in `menu-imports/`.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### Arrange the menu (`layoutOf` 6566, `moveIn` 6582)
- **Answers:** order of sections and dishes, hide a section, hide a dish for today.
- **Data:** `menus/layout` {cats, items, hide, off:{id: business day}}.
- **How:** drag or ▲▼, 👁 / 🙈; "Hide today" stores the day (old `true` values never expire).
- **Use:** n.a. (no usage log)
- **Problems:** ▲▼ / 👁 buttons are small on phones (desk-first page).
- **Decision:** keep.

## I. Printing (`#/admin/print`, `viewPrintAdmin` 6154, `paintPrintAdmin` 6158)
- **Answers:** where tickets go — kitchens (name, printer IP or `win:` name, copies, cancel tickets, categories, items, default),
  bill printer, paper width, bill header (address, phone), recent jobs.
- **Data:** `settings/print` (kitchens; mirrored to old main / front keys for older agents), `print_jobs` (read by
  `print_agent.py` on the shop PC), `kotStation()` (4527), `printJob()` (4554).
- **Use:** n.a. (no usage log)
- **Decision:** keep.

## J. Google (`#/admin/google`, `viewGoogleAdmin` 6313, `paintGoogleAdmin` 6527, `gbpBlock` 6448, `crowdBlock` 6319)
- **Answers:** links to the Business Profile, listing, review link + printable QR, Google Business Profile API block (needs
  `config.google.clientId`, empty), crowd reader block.
- **Data:** `config.review.writeLink`, `config.reviewLink`; GBP OAuth token in memory (`GBP`); `crowd` collection.
- **Use:** n.a. (no usage log)
- **Problems:** "Posts — Put today's offer on Google too" (shop.js:6550) breaks the "no prices / discounts on Google" rule;
  "The five-star link" / "scans to the five stars" (6545, 6553) is solicitation wording; `business.google.com/reviews|posts`
  links do not open on phones; GBP API block can never work without a client id; duplicates the owner app's Around › Google
  links card.
- **Decision:** rebuild as a link to the owner app's Google card, or retire; fix the words now.

---

## K. Counter till (`#/admin/pos`, `viewPos` 10276, `paintPos` 10280, styles `posStyle` 10907)

Shape fixed by research (CLAUDE.md "The counter"): frozen usual grid, never more than two taps, search beats the category,
tiles ≥ 96 px. Writes the same `orders` collection with `source:"counter"`, `mode`, `token`. Roles: office, captain, waiter.

### Usual grid and dish cards (`posFavourites` 9736, `posCardsHtml` 9825, `posTileHtml` 9846)
- **Answers:** the dishes that sell most, always in the same place — counter staff.
- **How:** computed once per page load from past counter sales (`POS_FAV`), never re-ranked; one card per dish with its sizes as
  buttons (`data-pos`), count badge (`data-n`) for sizes on the ticket.
- **States:** before `orders` has answered once, menu order; falls back to menu order until counter sales exist.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### Category tabs, "All categories" sheet, scope chip (`.postab data-poscat`, `#posSheet`, `#posScope`)
- **How:** a category shortlists the grid in place (no navigation, no scroll). While searching the category steps aside; one chip
  "Only <category>" narrows back.
- **Problems:** scope chip 28 px tall (shop.js:10944).
- **Decision:** keep; chip to 40 px.

### Search (`#posFind`, `findDishes` 1628)
- **How:** forgiving search over the whole menu (`window.MENU`, includes hidden-today dishes); ↑↓ / Enter / Esc with a real
  keyboard; on phones the keyboard is not raised after a tap (`posKbd`).
- **Decision:** keep.

### 💰 Pay a bill (`#posPay`, `posPaySheet` 10150)
- **Answers:** "Who is paying?" over every unpaid open bill (table / token / phone match, printed first, oldest first) → Take ₹,
  Bill, Add items.
- **Decision:** keep.

### Help, tour, tips (`posTour` 10227, `posHelp` 10256, `posTipToday` 10220)
- **Data:** localStorage `hayat-pos-tour1|<name>`, `hayat-pos-tips`; `window.__posNoTour` skips in tests.
- **Decision:** keep.

### Open bills strip and board (`posOpenBills` 9685, `#posOpen`, `posBoard` 10031, F2)
- **Answers:** every live order (any source) — Edit resumes it onto the till (Place becomes Update bill).
- **Problems:** Edit button 30 px (shop.js:10996).
- **Decision:** keep.

### Token, mode, dine-in floor (`posNextToken` 9664, `#posMode`, `posSpaces` 10128, `POS_DEF_FLOOR` 10121)
- **How:** token = highest today + 1; Takeaway / Dine-in (needs a table; floor plan from `settings/floor`, else a built-in
  default table list) / Delivery (needs phone + address). Hall chips saved in `hayat-pos-space`.
- **Problems:** built-in default floor (table names) is Hayat-specific (shop.js:10121).
- **Decision:** keep.

### Ticket, KOT chips, Send KOT, Undo (`#posTicket`, `#posKot`, `#posGo`, `posDelta` 9719, `posVoids` 9879, `posCommit` 9902)
- **How:** Send KOT is guarded and says why it is off ("No changes", "Pick a table"); an updated bill sends only the delta;
  removing a sent item needs a reason (`POS_REASONS`) and prints a CANCEL ticket; every KOT in `o.kots`, every edit in `o.edits`;
  kitchen chips preselected from `autoKot()`, nothing prints that is not lit.
- **Problems:** KOT chips 30 px (shop.js:11005).
- **Decision:** keep.

### "Who it is for" fold (`#posWhoBox`)
- **How:** folded shut; name / phone / address only when needed (the owner asked that no name field sit at the top).
- **Decision:** keep.

### Bill preview, print, settle, cancel, move, history (`posBillSheet` 9969, `posSettle` 10001, `posCancelBill` 9935, `posMoveSheet` 10085, `posHistory` 10010)
- **How:** preview → Print bill (`dueAt`, `dueCount`) → Settle (tender sheet: cash / UPI / card / credit / split, `settleSheet`
  7493, `tenderHtml` 7434); move between tables; history of KOTs and edits.
- **Decision:** keep.

### Phone dock and bill sheet (`#posDock`, `body.posbill`)
- **How:** ≤ 720 px: bottom bar with ₹ total + "n items · bill ▴" + Send KOT; the ticket panel becomes a bottom sheet.
- **Decision:** keep.

**Counter decision overall:** keep the code (it is the planned replacement for VMENU billing) but take it off the office dock's
first row and label it "Trial" until the switch-over day, because its bills are not counted anywhere the owner looks.

---

## Clear UI problems worth fixing now (small, safe)
1. shop.js:4051, 4068 — "Open the Cleaning page as office → Staff & codes" → "Open Staff & tables (setup.html)".
2. shop.js:4084 (and hayat-auth.js:50, 56) — replace the owner's first name with "the office".
3. shop.js:3943-3957 — add cashier and runner to `roleName` / `rolePhrase`.
4. shop.js:7571 — Drawer page title "Counter" → "Drawer"; shop.js:7807 "Till" → "Phone order".
5. shop.js:5750 — drawer item "Cleaning … staff codes" → "Today's cleaning, overdue"; add Day close, Kitchen app, Phones.
6. shop.js:6550 — remove "Put today's offer on Google too"; 6545 / 6553 — "Review link" instead of "five-star link".
7. shop.js:8421 — placeholder phone → a dummy pattern.
8. shop.js:10944, 10996, 11000, 11005 — counter chips / Edit / exit to ≥ 40 px.
9. Board "Today" pill (shop.js:4613) → "Website & app orders today".
10. Loading / empty states exist for the drawer and board; the Customers page has no "loading the book" state on first pull.

## Hard-coded to Hayat (would need to become settings)
- `POS_DEF_FLOOR` table names (shop.js:10121), `POS_REASONS` (9948), `ORDER_CHIPS` / `LINE_CHIPS` (7654-7655), KOT main/front
  station split (config `kot`, `kotStation` 4527), business day 05:00 (`openHourMin` 4204), WhatsApp message texts
  (`msgOnWay` … `riderMsg`, 5064-5137), offer default text (7170), sign-in owner name (4084),
  `PASSCODE()` fallback (42), dock / drawer list (5733-5756), Google links (6540-6551), OSRM / TomTom endpoints (config).
