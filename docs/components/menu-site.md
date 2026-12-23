# Public menu site — component inventory

Files: `index.html` (one page, hash routed; inlines `menu-data.js`, `config.js`, `lang.js`, `assets/icons.js`, `assets/qr.js` as
built-in defaults via `build.py`, then loads the real files over them), the customer parts of `shop.js`, `app.css`, `premium.css`.
Usage: there is no usage log for this site. The only counts that exist are link taps written to Firestore `golinks/{YYYY-MM}`
(`d.<business day>.cart_waorder` = taps on "Order on WhatsApp"; `go.html` / `links.html` taps — see small-pages.md).
So every entry below carries **Use: n.a. (no usage log)** unless it says what is counted.

## Summary

**What it is for.** The restaurant's public face: guests scan a QR or follow a WhatsApp / Google / Instagram link and land here.
On a phone (≤ 820 px) they get a one-page ordering menu (`viewLanding`); on a laptop or the restaurant's own tablet they get the
browsing menu with a left rail (`viewHome`, `viewCat`, `viewDish`, gallery, party enquiry, review page). Ordering goes mainly
through WhatsApp (the cart writes the order as a WhatsApp message); an in-app checkout with live rider tracking and a
"call me back" ticket still exist beside it.

**Five most important components**
1. Phone landing header `kmHead` — Kuzhimandi first, Fresh Fish block the same size (both brand rules met).
2. Section list + dish rows (`catBlock` / `dishRow` / `addControl`) — where every order is built.
3. Cart + WhatsApp checkout (`viewCart`, `waoHtml`, `waoUrl`) — the main way an order reaches the shop.
4. Forgiving search (`searchDishes` / `sMatch` / `SYN`) — kuzhimandi / mandhi / porotta spellings, Malayalam.
5. Order tracking page (`viewOrder`) — the only screen a delivery customer watches after an in-app order.

**Top problems**
1. **Every visitor downloads whole private collections.** `connectFirebase` (shop.js:319-332) subscribes every page load —
   including a hungry guest's phone — to the entire `orders`, `riders`, `verify`, `pings`, `menus`, `crowd` and `settings`
   collections. `settings` holds ~65 documents, several of them very large (order-time history, weather, monthly traffic logs);
   `orders` holds every customer's name, phone and address; `verify` holds the codes used to unlock past orders on a new phone;
   `riders` holds riders' phones, positions and their sign-in codes; `pings` holds customers' phone numbers with where they were
   when they last opened the site (`pingWhereabouts`, shop.js:8737, hourly, only if location was already allowed). Slow first
   load on 4G, a heavy Firestore read bill per visitor, and a privacy leak. The comment at shop.js:315-317 says "only the recent
   window" but the code has no query or limit.
2. **Review gating is ON.** `config.js` `review.gate: true` (config.js:283) makes `#/review` / `#/rate` (index.html:2266-2267)
   send only 4-5 star guests to Google and route 1-3 stars to a private form. The code's own comment says Google treats this as
   review gating and can strip reviews or suspend the listing. It is reachable from the phone order page ("Enjoy! How was it? ★",
   shop.js:3449) and the laptop footer. Project rule: never ask only happy guests.
3. **Three competing ways to order on a phone.** WhatsApp cart (main), "Order food · we call you back" button (shop.js:2726) plus
   the floating `#callfab` "☎ Order food" (shop.js:1761-1775), and "or order here and follow the rider live" (shop.js:2031).
   The welcome card promises WhatsApp. WhatsApp orders never reach the office board, kitchen screen, autopilot or tracking.
4. **Tap targets under 40 px on the most-used controls**: dish-row stepper − / + are 30 px wide (app.css:831), size-row Add and
   stepper 32 px tall (app.css:2057-2060), cart quantity buttons 30×30 (app.css:812), search clear 32 px (app.css:2010).
5. **Pinch-zoom is blocked** on the whole public site: `maximum-scale=1,user-scalable=no` (index.html:5).
6. **Laptop home prints "[object Object]" for opening hours** in English: `esc(T("hoursText")||C.hours)` (index.html:2119) —
   `config.js` has `hours` twice (string at config.js:199, object at config.js:252; the object wins). The Malayalam
   `hoursText` (lang.js:167) gives the wrong hours.
7. Search box re-renders the whole landing page on every keystroke (`q.oninput` → `viewLanding`, shop.js:2752-2756).
8. Customers may cancel an order that the kitchen has already started (`canCancel` includes `accepted`, shop.js:3414; with the
   delivery autopilot an accepted order is on the kitchen screen at once).

| Component | Use | Decision |
|---|---|---|
| Public data subscription (`connectFirebase` watch list) | n.a. (no usage log) | rebuild — guests read only their own orders |
| Customer whereabouts ping (`pingWhereabouts`) | n.a. (no usage log) | hide (turn off) |
| Phone header `kmHead` (Kuzhimandi + Fresh Fish) | n.a. (no usage log) | keep |
| Language pill / find button / status chips | n.a. (no usage log) | keep (enlarge pill) |
| Contact strip (WhatsApp / Call / Directions) | n.a. (no usage log) | keep |
| Instagram line + review line | n.a. (no usage log) | keep |
| Live-order banner `landlive` | n.a. (no usage log) | keep |
| Landing search + results + empty state | n.a. (no usage log) | keep; stop full re-render |
| Chef section row `pchef` | n.a. (no usage log) | keep |
| Welcome card | n.a. (no usage log) | keep |
| "Order food · call back" button + floating `#callfab` | n.a. (no usage log) | fold into WhatsApp path / hide fab |
| "Same as last time" | n.a. (no usage log) | keep |
| Instagram video strip + player | n.a. (no usage log) | keep |
| Section list + dish rows + Ask price | n.a. (no usage log) | keep; enlarge stepper |
| Landing footer (call, your orders, install) | n.a. (no usage log) | keep |
| Cart bar `#cartfab` | n.a. (no usage log) | keep |
| Cart + WhatsApp checkout | counted: `cart_waorder` taps per day | keep |
| In-app checkout (3 steps) | n.a. (no usage log) | keep, demote behind WhatsApp (already a link) |
| Call-back ticket `#/quick` | n.a. (no usage log) | merge into WhatsApp ("ask us to call") or hide |
| Order tracking `#/o/<id>` | n.a. (no usage log) | keep; fix cancel rule + review link |
| Your orders / past orders on a new phone | n.a. (no usage log) | keep; move codes out of public read |
| Laptop / tablet home `viewHome` | n.a. (no usage log) | keep; fix hours line |
| Section / dish / search pages (laptop) | n.a. (no usage log) | keep |
| Gallery | n.a. (no usage log) | keep |
| Party enquiry `#/party` | n.a. (no usage log) | rebuild — leads live only on the tablet |
| Rate / review page `#/review` (gated) | n.a. (no usage log) | rebuild — ungate or send to review.html |
| Intro video overlay (tablet) | n.a. (no usage log) | keep (tablet only) |
| Kiosk vs guest mode | n.a. (no usage log) | keep |
| Theme / view / language toggles | n.a. (no usage log) | keep |
| Crash screen | n.a. (no usage log) | keep |
| SEO head (title, description, JSON-LD) | n.a. (no usage log) | keep; add Kuzhimandi to og:title |

---

## A. Data the public page loads (affects every component)

### Public data subscription (`connectFirebase`, shop.js:255)
- **Where:** every load of `index.html` (and `rider.html`), before anything is drawn; customer, tablet, office alike.
- **Answers:** keeps the in-page store `DB` live so the cart, order page, office board and rider app all work from one file.
- **Data:** anonymous Firebase sign-in, then `getDoc staff/<uid>`; `onSnapshot` on whole collections `orders`, `riders`,
  `verify`, `pings`, `menus`, `crowd`, `settings` (shop.js:327-333). `print_jobs` + `pos_days` only after the office opens
  (`__printWatch`). One REST probe `riders?pageSize=1` to name a missing database (shop.js:338-346).
  localStorage `hayat_shop_v1` (offline copy), `hayat_custbook`, `hayat_device`, `hayat_mine`, `hayat_cart`.
- **How:** `watch(name)` replaces `DB[name]` on each snapshot, then `fire()` → `quietSig()` decides whether to repaint
  (250 ms coalescing, shop.js:11243-11265).
- **States:** no `firebase.projectId` in config = local demo mode (this browser only). Server not answering = `FAULT` set.
- **Cost:** one read per document in seven collections on every visit plus every later change to any of them. The `settings`
  collection includes multi-megabyte documents written for the owner app. This is the single biggest cost and speed item on the
  site.
- **Use:** n.a. (no usage log)
- **Problems:** shop.js:319-333 no query/limit although the comment (shop.js:315-317) promises "only the recent window";
  customer names / phones / addresses (`orders`), verification codes (`verify`, also shown in `seenBar`, shop.js:4136-4142),
  rider phones / positions / invite codes (`riders`, `riderInvite` shop.js:204), customers' last-seen locations keyed by phone
  (`pings`, `STORE.pingSeen` shop.js:869) and owner settings reach every visitor; relies on the open Firestore rules.
- **Decision:** rebuild — a guest phone should read only `menus/active` + `menus/layout` + its own orders (query by device /
  uid) and the one or two `settings` docs it needs (`settings/rider`, `settings/dispatch`); staff pages subscribe to the rest.

### Customer whereabouts ping (`pingWhereabouts`, shop.js:8737; `STORE.pingSeen` 869)
- **Where:** runs 4 s after any customer page loads (not the tablet, not the rider app).
- **Answers:** gives the office a rough "where this customer usually is" hint for the customer book.
- **Data:** writes `pings/<phone>` {phone, lat, lng, at}; localStorage `hayat_seen_at`, `hayat_me` (the saved phone).
- **How:** only when the device has a saved phone AND location permission is already granted; at most once an hour; low accuracy.
- **Use:** n.a. (no usage log)
- **Problems:** silent location capture with no on-screen notice; stored by phone number in a collection every visitor
  downloads (see above).
- **Decision:** hide (turn off) until there is a notice and a private store; the address book on the device already covers
  repeat delivery.

---

## B. Phone landing (`#/` on ≤ 820 px, `viewLanding`, shop.js:2654)

Shown when `wantsLanding()` (shop.js:2158) is true: not the rider app, not the tablet (`?us`), width ≤ 820 px.

### Kuzhimandi + Fresh Fish header (`kmHead`, shop.js:2520)
- **Where:** menu site › phone landing › top; also the laptop home (`viewHome`, `wide=true`).
- **Answers:** "Is this the mandi place, and do they do fish?" — for a guest arriving from Google / WhatsApp.
- **Data:** none beyond the live menu (`liveMenu()`); art files `assets/art/hayat.webp`, `caravan.webp`, `boat.webp`.
- **How:** finds the section whose `catArt()` is `mandi` / `fish` and wires "See the Kuzhimandi menu ›" / "See the fish menu ›"
  (`data-catgo` on the phone, `data-go #/c/<id>` on the laptop). Two equal blocks with orange Malayalam / English bands.
- **States:** no mandi / fish section in the active menu → buttons go to `#/`. Night theme keeps the wall cream (by design).
- **Cost:** two hero images (first one `fetchpriority=high`).
- **Use:** n.a. (no usage log)
- **Problems:** Hayat-only text hard-coded ("Fish & Mandi · Makkaraparamba · NH 966", Malayalam bands, dish lines,
  shop.js:2525-2547). Brand rules met: Kuzhimandi first and big; Fresh Fish block same size.
- **Decision:** keep.

### Language pill, find button, status chips (`#ldLang`, `.wfind`, `.phchips`)
- **Where:** inside the header (phone).
- **Answers:** switch English/Malayalam; jump to search; "open now? how long? how to pay?".
- **Data:** `config.hours` (`openNow`, shop.js:2178), `etaRange()` (shop.js:1782, `config.shop.prepMin` + 3 min/km),
  localStorage `hayatLang`.
- **How:** language pill clicks the header `#langbtn`; find scrolls + focuses `#mq`.
- **States:** before opening / after closing → "Opens at …".
- **Use:** n.a. (no usage log)
- **Problems:** pill ~29 px tall (premium.css:234), find button 38 px (premium.css:264). `openNow` reads only `config.hours`,
  not the owner's `settings/shophours` closing times — two sources of truth.
- **Decision:** keep; enlarge to 40 px; read closing time from one place.

### Contact strip — WhatsApp / Call / Directions (`.pcontact`, shop.js:2674)
- **Where:** phone landing, under the header.
- **Answers:** "How do I reach them / get there?" — the three things a Google visitor wants.
- **Data:** `config.whatsapp`, `config.whatsappText`; Google Maps link with a hard-coded place id (shop.js:2683).
- **How:** `wa()` link; `tel:` on phones (`canDial`), otherwise a button that shows the number; Maps search link.
- **States:** hidden when `config.whatsapp` is empty; ≤ 360 px hides the small sub-lines (premium.css:21).
- **Use:** n.a. (no usage log)
- **Problems:** place id hard-coded in shop.js instead of config.
- **Decision:** keep.

### Instagram line and review line (`.pcig`, `.pcig.pcrev`, shop.js:2689-2698)
- **Where:** phone landing, under the contact strip.
- **Answers:** "Follow us" / "Ate with us? Write a review" (opens `review.html`, ungated, both Google and Tripadvisor).
- **Data:** `config.instagram`.
- **Use:** n.a. (no usage log)
- **Problems:** none; this review path is the policy-safe one (unlike `#/review`).
- **Decision:** keep.

### Live-order banner (`.landlive`, shop.js:2701)
- **Where:** phone landing, only while the guest has an unfinished in-app order on this device.
- **Answers:** "Where is my order?" — one tap to the tracking page.
- **Data:** `STORE.myOrders()` (device's own order ids in `hayat_mine` + uid).
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### Landing search (`#mq`, `.msearch`; results `.mitems.flat`; empty `.mnone`)
- **Where:** phone landing, below the strips.
- **Answers:** "Do they have X and what does it cost?"
- **Data:** `searchDishes(MQ)` over `liveMenu()`.
- **How:** see "Forgiving search" below. Results replace the sections with a flat list of dish rows.
- **States:** empty → "Nothing called “…”. Try “mandi” or “fish”." + "Ask us on WhatsApp ›" with the query prefilled.
- **Cost:** every keystroke rebuilds the whole landing (`viewLanding`) and re-focuses the box (shop.js:2752-2756).
- **Use:** n.a. (no usage log)
- **Problems:** full re-render per key (images, header, strips) can flicker the keyboard on older phones; clear button 32 px
  (app.css:2010).
- **Decision:** keep; redraw only the results block.

### Forgiving search (`searchDishes` shop.js:2411, `sMatch` 2397, `sPrep` 2390, `sNorm` 2382, `SYN` 2374, `sFishy` 2396)
- **Where:** landing search, laptop search (`SHOP.searchDishes` from `viewSearch`, index.html:2829), office finder and
  counter search (`findDishes`, shop.js:1628).
- **Answers:** finds a dish however it is spelled (kuzhimandi, mandhi, manthi, biriyani, porotta, alfahm, chiken, meen).
- **How:** exact words first; only if nothing matches, a folded spelling (h dropped, y=i, d=t, o/u=a, c=k, doubles once).
  `SYN` drops "kuzhi"/Malayalam prefix before mandi, maps choorum meenum → meals, meen / seafood / മീൻ → fish, parotta spellings,
  kuboos spellings. Every word must appear in name, sub, section, Malayalam section, description, or "fish seafood" for fish
  dishes. Ranked by where the match is (name → sub → section → story).
- **Use:** n.a. (no usage log)
- **Problems:** `sFishy` hard-codes section id `from-the-sea` and an English fish-name regex (shop.js:2396); `SYN` is Kerala-
  specific. Counter search (`findIndex`, shop.js:1601) indexes `window.MENU`, so it also finds dishes hidden for the day.
- **Decision:** keep; move synonyms to config for other restaurants.

### Chef section row (`.pchef`, shop.js:2717)
- **Where:** phone landing, after the search box (normal page only).
- **Answers:** "What sections are there?" — one tap opens and scrolls to that section.
- **Data:** `liveMenu()`; art via `catArt()` (shop.js:2504), else first dish photo (`catImg`), else emoji (`catIcon`).
- **How:** buttons `data-catgo` open the section (never close) and scroll to it. Names in Malayalam when `mlOn()`.
- **States:** horizontal scroller; active section gets `.on`.
- **Use:** n.a. (no usage log)
- **Problems:** Hayat chef/hand art and tagline "Made fresh, served hot / ചൂടോടെ വിളമ്പുന്നു" hard-coded (shop.js:2722).
- **Decision:** keep.

### Welcome card (`welcomeCard`, shop.js:2618)
- **Where:** phone landing, first visit only (no orders, `hayat_welcome` not set).
- **Answers:** "How does ordering here work?" — 3 steps (pick, send on WhatsApp, we confirm and cook), time, cash/UPI, radius.
- **Data:** localStorage `hayat_welcome`; `etaRange()`, `homeRadiusKm()` (config `shop.radiusKm`).
- **How:** ✕ or "Show me the menu" sets the flag and removes the card.
- **Use:** n.a. (no usage log)
- **Problems:** close button 34 px (app.css:2733). It promises WhatsApp while two other order paths sit right under it.
- **Decision:** keep.

### "Order food · Give us your number, we call you back" (`#ldCall`, shop.js:2726) and floating `#callfab` (shop.js:1761)
- **Where:** phone landing under the welcome card; the fab floats on section/dish pages while the cart is empty.
- **Answers:** for people who will not browse — a call-back ticket (`#/quick`).
- **Data:** see "Call-back ticket".
- **Use:** n.a. (no usage log)
- **Problems:** a second (and third) ordering path competing with WhatsApp; the fab label "Order food" reads like the main
  order button. Accepts requests while the shop is closed.
- **Decision:** fold — one "Prefer a call? Tap to ask us to ring you" line inside the WhatsApp cart; hide the fab.

### "Same as last time" (`#ldAgain`, shop.js:2730)
- **Where:** phone landing, when the device has a delivered order.
- **Answers:** one-tap reorder.
- **How:** `repriceLines()` (shop.js:1578) reprices at today's menu, drops gone/hidden dishes with a toast, fills the cart.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### Instagram video strip and player (`igStrip` shop.js:2637, `igOpen` 2641)
- **Where:** phone landing, above the section list.
- **Answers:** "Show me the food" — reels made with the restaurant's page.
- **Data:** `config.trending` [{url, title, img}]; covers in `assets/reels`.
- **How:** only covers load; tapping opens Instagram's embed in a dialog; phone Back / Esc / ✕ closes (history.pushState).
- **Use:** n.a. (no usage log)
- **Problems:** depends on Instagram's embed working inside the page (some browsers block third-party embeds).
- **Decision:** keep.

### Section list and dish rows (`catBlock` shop.js:2484, `dishRow` 2440, `addControl` 9294, `repaintRows` 9316)
- **Where:** phone landing, the menu itself; search results use the same rows.
- **Answers:** what each dish costs and how to add it.
- **Data:** `liveMenu()` (active imported menu + `menus/layout` order / hide / hide-today, shop.js:2334-2366); thumbnails
  `photos/th/…`.
- **How:** sections closed by default (`MOPEN`); a one-price dish has Add → − n + in the row; a multi-size dish has
  "Choose" that opens its sizes (`MDISH`) each with Add / stepper. Dishes without a price show "Ask price" → WhatsApp asking
  today's price. A capture listener scrolls the row above the cart bar after an add (shop.js:1790-1798).
- **States:** dish hidden today / section hidden → not shown; count per section shown.
- **Cost:** opening a section re-renders the whole landing.
- **Use:** n.a. (no usage log)
- **Problems:** stepper buttons 30 px wide (app.css:831); size rows 32 px tall (app.css:2057-2060); row Add 36 px
  (app.css:2049); "Choose" pill ~33 px (premium.css:85). Section header shows the English name plus Malayalam even in
  Malayalam mode; dish names stay English in Malayalam mode (few dishes have Malayalam names). WhatsApp fallback number
  hard-coded (shop.js:2456).
- **Decision:** keep; raise every control to ≥ 40 px.

### Landing footer (`.landfoot`, shop.js:2743)
- **Where:** bottom of the phone landing.
- **Answers:** call the restaurant, see your orders, install the app.
- **Data:** `config.delivery[0].number` or WhatsApp number; `installLink()` (shop.js:9395).
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### Cart bar (`#cartfab`, `paintFab` shop.js:1800)
- **Where:** fixed bottom bar on every menu page once the cart has items.
- **Answers:** count · total · "pay on delivery" · View cart.
- **Data:** localStorage `hayat_cart`.
- **Use:** n.a. (no usage log)
- **Problems:** the button is `display:flex`, so it needs the explicit `#cartfab[hidden]` rule (known trap, in place).
- **Decision:** keep.

---

## C. Ordering flow

### Cart and WhatsApp checkout (`viewCart` shop.js:1993, `waoHtml` 2584, `waoText` 2559, `waoUrl` 2572, `waoCount` 2573, `waoWire` 2599)
- **Where:** `#/cart`.
- **Answers:** "What am I ordering, what does it cost, send it."
- **Data:** cart lines (`hayat_cart`); localStorage `hayat_wao` {mode, note, sent} (location kept in memory only);
  writes one count to `golinks/{YYYY-MM}` `d.<day>.cart_waorder` (REST commit with the public web key).
- **How:** lines with photo, − / +, amount; bill card (items, Delivery ETA or "About 20–25 min" for pick-up, to pay, "Cash or
  UPI when you get it"); Delivery / Pick up switch; optional "Add my location" (GPS → maps link in the message); optional
  kitchen note; green "Order on WhatsApp · ₹X" opens wa.me with the order written (`orderName` adds the section for shakes /
  mojitos / fried rice). After the tap: "press Send there" + "Clear the cart" for 6 hours.
- **States:** empty cart → "Nothing in it yet" + finder + Browse; amending an app order → amend bar, no WhatsApp.
- **Cost:** one tiny REST write per tap.
- **Use:** counted — taps on "Order on WhatsApp" per business day (`cart_waorder`); no record of whether Send was pressed.
- **Problems:** cart quantity buttons 30×30 (app.css:812). Pick-up time "about 20–25 min" and the pick-up address are
  hard-coded (shop.js:2022, shop.js:2590) instead of `config.shop.prepMin`. WhatsApp orders never become `orders` documents —
  the office board, kitchen screen, autopilot and the owner never see them until typed into VMENU.
- **Decision:** keep; enlarge quantity buttons; take pick-up time from config.

### Cart finder (`cartFinder` / `wireCartFinder` shop.js:1974-1990, `openFinder` 1664)
- **Where:** top of the cart.
- **Answers:** add another dish without leaving the cart.
- **How:** sheet with the forgiving search over the whole menu; tapping a size adds it.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### In-app checkout (`viewCheckout` shop.js:2935; steps `stepPhone`, `stepWhere`, `stepConfirm`)
- **Where:** `#/checkout`, reached by "or order here and follow the rider live" (shop.js:2031) or "Update the order".
- **Answers:** place an order the office board, kitchen and rider see, with live tracking.
- **Data:** localStorage `hayat_me` (name, phone, up to 6 addresses with pins, newest first); writes `orders/<id>` via
  `STORE.place`; Leaflet map picker (`openPinPicker`, shop.js:3265), optional reverse geocoding.
- **How:** 1 phone + name (10-digit check) → 2 saved address cards or a new one (text and/or map pin) → 3 confirm with
  "No map pin yet" warning and rider note. Repeat customers skip to step 3. `AMEND` updates an order still `placed`.
- **States:** an accepted order cannot be amended ("please call us").
- **Use:** n.a. (no usage log)
- **Problems:** a fourth step-like flow beside WhatsApp; no shop-open check before placing.
- **Decision:** keep as the secondary path (already a link).

### Call-back ticket (`viewQuick`, shop.js:2810, `#/quick`)
- **Where:** from `#ldCall` and `#callfab`.
- **Answers:** "Call me and take my order."
- **Data:** writes `orders/<id>` {kind:"ticket", lines:[], total:0, source:"ticket", optional lat/lng}; `hayat_me`.
- **How:** only the phone number is required; optional name, address, map pin, note → tracking page "We are calling you back".
  The office board shows it as "☎ Wants a call · nothing written down yet" with Call / "Write it down".
- **Use:** n.a. (no usage log)
- **Problems:** accepted when closed; overlaps with WhatsApp.
- **Decision:** merge into the WhatsApp cart as an optional line, or hide.

### Order tracking page (`viewOrder` shop.js:3399, `orderHero` 3384, `drawTrackMap`, `trackLine`, `payBlock` 1521, `noteThread`)
- **Where:** `#/o/<id>` after an in-app order or ticket.
- **Answers:** "Where is my food and when does it arrive?"
- **Data:** `orders/<id>`, rider from `riders`, rider position from the order's `rLat/rLng`; `calls/<orderId>` for the in-app
  call button (call.js); `config.upi` for a UPI QR (empty = cash only).
- **How:** hero card (status, "Arriving in ~N min" counting down from `o.at + etaRange` upper bound, 5-step bar, trip stops
  before yours), step list with times, rider card (Call + 📞 In app), Leaflet map built once per order (`TMAP_ID`), pins moved in
  place, follows until the person touches it (⤢ re-frames), lines + totals (discount shown), address, WhatsApp / Maps buttons,
  ticket / scheduled notes, pay block, note thread, Change (only `placed`), Cancel, "Enjoy! How was it? ★" after delivery,
  install sheet after 1.8 s.
- **States:** not found on this device; cancelled (by you / by us + reason); scheduled order; delivered.
- **Cost:** map tiles; live order listener (whole collection, see A).
- **Use:** n.a. (no usage log)
- **Problems:** `canCancel` allows cancelling an `accepted` order (shop.js:3414) — the kitchen may already be cooking. The
  "How was it?" button (shop.js:3449) opens the gated `#/review` page. ETA is a formula (prep + 3 min/km), not measured.
- **Decision:** keep; cancel only while `placed`; point the review button at `review.html`.

### Your orders (`viewMyOrders`, shop.js:1927, `#/orders`) and past orders on a new phone (`viewSeeOld`, shop.js:1843, `#/seen`)
- **Where:** landing footer "Your orders"; `#/seen` from the orders page.
- **Answers:** "What did I order before?" / "Bring my orders to this new phone."
- **Data:** device order ids; `verify/<id>` request; the office approves or WhatsApps a code (`seenBar`, shop.js:4129);
  `STORE.tryCode`.
- **Use:** n.a. (no usage log)
- **Problems:** the verification codes sit in `verify`, which every visitor downloads (see A) — anyone could read a code.
- **Decision:** keep; keep codes server-side only.

### Install offer (`installLink` 9395, `installSheet` 9466, `installBar` 9523)
- **Where:** landing footer link; sheet on the order page; bar elsewhere.
- **Answers:** add the menu to the home screen (Chrome one tap; iPhone two steps).
- **Data:** localStorage `hayat_noinstall` (7-day snooze); `window.__hayatOffer` caught in `<head>`.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

---

## D. Laptop / tablet menu (index.html, > 820 px or the tablet in `?us` mode)

### Header, rail and footer (index.html:69-90, `drawNav` index.html:2012, `applyChrome` 1658)
- **Where:** every laptop/tablet page. Phones in ordering mode hide most of this (`body.phoneorder`, `markPhone`).
- **Answers:** brand, search, theme (night ↔ paper), photo/list view, language, full screen, gallery; footer Home Delivery /
  Catering sheets, Instagram, Rate Us, 🔗 Links.
- **Data:** localStorage `hayatTheme`, `hayatView`, `hayatLang`, `hayatMode`.
- **Use:** n.a. (no usage log)
- **Problems:** theme button icon 🌿 and title "Colour theme" though only two themes remain. Footer "Rate Us" goes to the
  gated review page. Five taps on the logo exports tablet-saved enquiries (hidden feature, uses `confirm()`).
- **Decision:** keep; point Rate Us at `review.html`.

### Laptop home (`viewHome`, index.html:2030)
- **Where:** `#/` on a laptop/tablet.
- **Answers:** browse the whole offer.
- **How:** `kmHead(…, true)`, "Watch the intro", slideshow, section tiles (wall art, else category slides, else emoji plate),
  Celebrate block (occasions, Plan a party, call), local reels, Instagram posts (QR on the tablet), three QR cards (WhatsApp,
  Instagram, review), promo boxes (delivery numbers, catering, large orders), address · hours · directions, Instagram bar.
- **Data:** `config` (celebrate, delivery, catering, reels, trending, address, mapsLink), static QR images `assets/qr/*.png`.
- **Use:** n.a. (no usage log)
- **Problems:** hours prints "[object Object]" in English (index.html:2119; duplicate `hours` key config.js:199/252); Malayalam
  hours text wrong (lang.js:167). Static QR PNGs can drift from config numbers. The "review" QR card links to the gated page.
- **Decision:** keep; fix hours; generate QRs from config (`qrSvg` exists).

### Section page, dish page, search page (`viewCat` index.html:2478, `viewDish` 2659, `viewSearch` 2829)
- **Where:** `#/c/<id>`, `#/d/<cid>/<did>`, header search.
- **Answers:** dish list with photos or table view; one dish large with sizes, upsell strip ("goes well with", `config.upsell`).
- **Data:** live menu, `config.upsell` item ids, Instagram links per dish.
- **Use:** n.a. (no usage log)
- **Problems:** `config.upsell` holds built-in menu ids (`d15`, `x2`…) that may not exist in an imported menu.
- **Decision:** keep.

### Gallery (`viewGallery`, index.html:2771)
- **Where:** `#/gallery` (rail first item).
- **Answers:** photos and videos of the place (`config.gallery`), tabs via `data-tab` (reserved attribute — the counter avoids it).
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### Party enquiry (`viewParty`, index.html:2175)
- **Where:** `#/party` from the Celebrate block.
- **Answers:** "Book a birthday / reunion / office party."
- **Data:** saved ONLY in the device's localStorage `hayatLeads` (`saveLead`, index.html:1774), then a WhatsApp link.
- **Use:** n.a. (no usage log)
- **Problems:** leads stay on the tablet (lost if storage is cleared; customer phones kept in a shared device) unless someone
  exports them by tapping the logo five times.
- **Decision:** rebuild — send straight to WhatsApp (already does) and drop the local copy, or save to a staff-only store.

### Rate / review page (`viewRate`, index.html:2247, `#/rate` tablet, `#/review` guest)
- **Where:** footer Rate Us; order page "How was it?"; old printed cards with `#/review`.
- **Answers:** star picker → Google (or QR on the tablet) for 4-5 stars; private form (text, voice note, photos → WhatsApp) for 1-3.
- **Data:** `config.review` {gate, writeLink, topics, starters}; localStorage `hayatFeedback`.
- **How:** `GATE = R.gate !== false` (index.html:2266); tap-to-copy review "starters".
- **Use:** n.a. (no usage log)
- **Problems:** gating is ON (config.js:283) — against Google's policy and the project rule. Pre-written "starter" sentences
  (config.js:298-307) put words in guests' mouths.
- **Decision:** rebuild — set `gate:false` or redirect both routes to `review.html`; drop starters.

### Intro video overlay (`INTRO`, index.html:2984)
- **Where:** tablet only, full screen on load / after 15 min idle (`config.intro`).
- **Answers:** a welcome reel for the next table; swipe up for the menu.
- **Data:** `intro/*.mp4` (not cached by the service worker), localStorage `hayat_intro_seen`.
- **Use:** n.a. (no usage log)
- **Decision:** keep (tablet only).

### Kiosk vs guest mode (`MODE`, index.html:1850)
- **Where:** decided at load: `?us` / `#/us` = our tablet (links open as QR sheets), `?guest` = own phone; remembered in
  `hayatMode`; default `config.defaultMode` "guest".
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### Crash screen (`window.onerror`, index.html:1579)
- **Where:** any uncaught error.
- **Answers:** shows the error + "Clear cache and reload" (unregisters service workers, empties caches).
- **Use:** n.a. (no usage log)
- **Decision:** keep.

---

## E. Malayalam mode
- **Where:** header `#langbtn` / landing pill; localStorage `hayatLang` = `ml`.
- **How:** `T(k)` from `lang.js` (falls back to English), `SN()` section names (live menu `c.ml` first), `NM()` dish names from
  `LANG.items` (few entries), landing chips use `c.ml || CAT_ML`, `etaLine` "സാധാരണ".
- **Problems:** most dish names stay English; section list header shows English + Malayalam; `CAT_ML` keys (shop.js:2478) match
  only built-in section ids, not imported ones; `hoursText` wrong (lang.js:167).
- **Decision:** keep; fill dish names in the menu CSV `section_ml`/a new `item_ml` column.

---

## F. Public text and SEO (index.html head)
- **Title** "Hayat Fish and Mandi — Mandhi Spot, Kuzhimandi & Fish Fry | …" (index.html:43) — mandi first, kuzhimandi, fish. OK.
- **Description** (index.html:14) — mandhi spot, Kuzhimandi, Alfaham, King Fish Mandi, Broast, Mangalapuram fish fry; no prices.
  OK.
- **og:title** (index.html:36) "Mandi, Broast & Mangalapuram Fish Fry" — no "Kuzhimandi". Minor breach of "the word kuzhimandi
  in every public text".
- **JSON-LD** (index.html:17-32) valid JSON; no prices or offers; `servesCuisine` lists Mandi first. OK.
- **"Family"**: the site never calls itself a family restaurant. Only a review starter "Brought the whole family and"
  (config.js:304) and a dish story mention families — not a breach, but starters should go (see review page).
- **Office Google page** "Posts — Put today's offer on Google too" (shop.js:6550) and "five-star link" wording (shop.js:6545,
  6553) conflict with "no prices / discounts in public Google text" — listed in counter-and-office.md.

---

## Clear UI problems worth fixing now (small, safe)
1. index.html:2119 — laptop home hours shows "[object Object]"; use `clockWords(C.hours.open)`–`clockWords(C.hours.close)`;
   delete the string `hours` at config.js:199; fix Malayalam `hoursText` (lang.js:167).
2. config.js:283 — `review.gate: true` → `false`; and shop.js:3449 "How was it? ★" → `review.html`.
3. app.css:831 / 812 / 2057-2060 / 2049 — stepper, cart qty, size Add/stepper, row Add to ≥ 40 px.
4. app.css:2010 (search clear 32 px), app.css:2733 (welcome ✕ 34 px), premium.css:234 (language pill ~29 px),
   premium.css:264 (find 38 px), premium.css:85 ("Choose" ~33 px) → 40 px.
5. index.html:5 — drop `maximum-scale=1,user-scalable=no` so guests can zoom prices.
6. shop.js:2022 and 2590 — pick-up "about 20–25 min" → from `config.shop.prepMin`.
7. shop.js:3414 — `canCancel` only while `placed`.
8. shop.js:1761-1775 — hide the floating "☎ Order food" fab (it competes with the WhatsApp cart).
9. index.html:36 — add "Kuzhimandi" to `og:title`.
10. shop.js:2752 — redraw only the result list on search input.
11. Loading state: the landing draws from built-in data at once; there is no "menu is loading" state for an imported menu that
    arrives a second later — the list jumps from the built-in menu to the live one (`applyMenu` → repaint). Consider a short
    skeleton for the section list until `menus` has answered once.

## Hard-coded to Hayat (would need to become settings for another restaurant)
- shop.js: Google place id in Directions (2683); fallback WhatsApp number (2456, 2572, 2741); "Hi Hayat" message texts (2563,
  2456, 2741); `kmHead` brand, NH 966 / Makkaraparamba, Kuzhimandi / Fresh Fish copy, Malayalam bands and art files
  (2520-2549); pick-up address (2590); chef / hand art and Malayalam tagline (2717-2722); `catArt` regex → art map (2504);
  `CAT_ML` section names (2478); `SYN` Kerala spellings and `sFishy` section id (2374-2396); business day 05:00 (4204);
  the cancel / ETA formula constants (1782-1787).
- index.html: title, description, og tags, JSON-LD block (name, address, geo, phone, areaServed, sameAs), header H1,
  static QR images `assets/qr/*.png`, `exportAll` text.
- config.js already holds most shop facts (name, address, hours, numbers, firebase, theme, intro, reels, trending, upsell, kot
  categories, review links) — but `adminCode` (a shared fallback passcode) is in this public file, and the file's comments mix
  Hayat instructions with settings.
- lang.js: Hayat-specific sentences (delivery area, celebrate copy).
- Images: `assets/art/*` (wall cartoons), `assets/place/*`, `photos/*`.
