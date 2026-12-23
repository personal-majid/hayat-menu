# Component inventory — index (23 Dec 2026)

Every page, tab, card, fold, sheet, chart, chip row, button group and setting of the Hayat apps, one entry each:
what it answers, its data, how it is computed, its states, its cost, how much the owner uses it, the problems found,
and a decision (keep / merge / fold / move / rebuild / hide). 446 entries in 14 files.

Behaviour only: no business numbers, names, phone numbers, ids or keys (the repo is public). Use is a band
(High / Medium / Low / None) taken from the owner app's own usage log (`owner_ux`, seconds on screen + taps per card,
16 Oct – 23 Dec); the other apps have no usage log (`n.a.`), except the captain app's `ux_events` and counted link taps.

## Files

| File | Area | Entries | Most important decisions |
|---|---|---|---|
| [owner-shell-live-sheets.md](owner-shell-live-sheets.md) | Owner app: top line, date bar, dock, More, overlays, Live tab, every sheet / pop-up, real-time problem detectors | 62 | One "Needs you" rule set shown on Sales too · keep listening to today while a past day is open · prep plan + forecast log saved off the page drawing · trim Live of money cards nobody opens · same dock order for day and week |
| [owner-sales-dishes-periods.md](owner-sales-dishes-periods.md) | Owner app: Sales (both card orders), Dishes and its sub-tabs, Week / Month / Range | 81 | Shut folds must not build their cards (biggest cost) · one "Compare with" control · one "likely range" · cash cards belong on Money · delete dead period cards |
| [owner-money-insights-around-more.md](owner-money-insights-around-more.md) | Owner app: Spends, Cash & bank, Insights pages, Around, Busyness history, Bills, Cancellations, Customers, Pre-orders | 65 | Money opens before the first bill · one "today's spends" card on one bank matcher · fix the Compare-two-days menus · Competitors / Google & Insta pieces into Around · pages nobody opens keep their data, lose their tab |
| [kitchen.md](kitchen.md) | Kitchen masters' app (requests, stock, received, wastage, fridge, mandi rice, store, supervisor, owner view) | 44 | Keep the four-box home · masters' phones never show Supervisor marks · wastage sheet readable in dark mode · read small summaries, not whole day logs |
| [captain.md](captain.md) | Captain / waiter app and Setup | 37 | Keep floor / order / pay · usage logging slower with an on/off switch · wording fixes |
| [menu-site.md](menu-site.md) | Public menu site (landing, sections, dishes, search, cart, WhatsApp checkout, tracking) | 33 | Guests read only the menu and their own orders · review prompt never gated by stars · tap targets ≥ 40 px · hours text fixed |
| [counter-and-office.md](counter-and-office.md) | Counter till, office board, map, riders, menus & prices editor, staff gate | 23 | Keep the till (trial until VMENU is replaced) and the price editor · merge the phone-order till into the counter · retire the Drawer page |
| [cashier.md](cashier.md) | Cashier day close, add a spend, balance | 19 | Poll three numbers instead of listening to whole day logs · tap targets · balance sheet fits a phone |
| [workers-and-service.md](workers-and-service.md) | Cloudflare Workers and the shop-PC service | 17 | Keep all Workers · note the self-update trust chain · one till reader on the PC |
| [small-pages.md](small-pages.md) | Hub, nav, planner, sim, clean, waitlist, apk, links, review, go, print, service page, 3D site, auth, shared UI, service worker | 17 | Keep · service page needs a sign-in · stale wording in nav |
| [phones.md](phones.md) | Phones page + phones Worker | 16 | Six tabs or fewer · keep Today / Missed / Calls |
| [kds.md](kds.md) | Kitchen display screen | 14 | Live / stale pill from the shop-PC heartbeat · station rules in one shared file |
| [rider.md](rider.md) | Rider app | 10 | Keep · "Paid ✓" instead of "Collect" when paid |
| [stock.md](stock.md) | Stock (bill photo reader, release, count, bills, items) | 8 | Keep the reader · one store ledger with the kitchen app |

## What runs through every app

1. **Cost of reads.** Several pages listen to whole collections or whole day logs when they need a few numbers
   (public menu site, cashier page, kitchen masters' phones). The owner app re-read day logs and the forecast log on every
   open (fixed in v686) and builds the cards inside shut folds (v687).
2. **One answer, one home.** The same question ("are we above usual?", "how will today end?", "what did we spend today?")
   is answered by two to four cards with slightly different rules. Each inventory file ends with the duplicates and the
   one home chosen for each.
3. **Live problems hide.** Detectors exist (kitchen late, bill printed not paid, delivery not dispatched, quiet phones,
   missed calls, payment gaps, slow spell) but used to show only on Live, which the owner rarely opens. Fixed in v685/v686:
   one rule set, a line on Sales, connection health.
4. **Staff screens stay simple.** Kitchen masters are novices: no mismatch marks, no estimate arithmetic, big buttons.
5. **Config hard-coded to Hayat.** Names, place ids, sections, tables, dish rules and thresholds live in code; each file
   lists what would become a setting for another restaurant (see the roadmap in `docs/research/roadmap.md`).

## Status of the decisions (23 Dec)

| Finding (file) | Done | Release |
|---|---|---|
| Forecast views lost in folds (owner Sales / Live) | One 🔮 Forecasts fold on Live and Sales, numbers in its title | v684 |
| Live problems only on Live; two "Needs you" rule sets (owner-shell-live-sheets) | One rule set; a line on Sales; connection health; quiet phones, missed calls, payment gaps, slow spell | v685, v686 |
| Day logs re-downloaded every open; forecast log re-read every 30 min (owner) | Fixed: ~200 → ~60 reads on a repeat open | v686 |
| Money pages blocked before the first bill (owner-money…) | Fixed | v686 |
| Compare-two-days menus swallowed (owner-money…) | Fixed | v686 |
| Shut folds built every card (owner-sales…) | Folds build only when opened (Sales redraw ~97 → ~40 ms) | v687 |
| Prep plan / forecast locks saved only when their card was drawn (owner-shell…) | Saved every 5 min from any page | v687 |
| Guests read every order, rider and settings doc (menu-site) | Guests read the menu and their own orders only | v688 |
| Review prompt gated by stars (menu-site) | Every guest asked the same way | v688 |
| "[object Object]" hours on the laptop home; Malayalam hours (menu-site) | Fixed | v688 |
| Buttons under 40 px (menu-site, cashier, kitchen, captain) | Cart / dish / size buttons, cashier and kitchen buttons 40 px | v688, v689 |
| Kitchen masters can reach supervisor marks; dark-mode wastage (kitchen) | Fixed | v689 |
| Cashier page re-downloads whole documents all evening (cashier) | Polls every 2 min while on screen | v689 |
| Captain usage log every 15 s, no switch (captain) | 60 s + a switch | v689 |
| Five reds / three greens; invisible dark-mode text (owner) | One green, one red; contrast fixed | v690 |
| Same big bill asked about twice (owner-sales…) | Fixed | v690 |
| Alerts stop while a past day is open; typing wiped by redraws (owner-shell…) | Fixed | v694 |
| Balance forecast headline ≠ its rows; "What to notice" names the wrong comparison; two bank matchers on Spends (owner) | Fixed | v695 |
| Google jobs, post drafts and review QR unreachable (owner-money…) | On Around › Google | v693, v695 |
| Left as is, with reason | `dbq.html` without sign-in and the open Firestore rules (owner's choice, see CLAUDE.md "Rules — deliberately open"); repainting the validated chart palette; removing per-chart "Compare with" dropdowns (same single setting); the kitchen screen's live pill (its source is still written every 2 min); customers cancelling accepted orders (owner to decide) | — |
