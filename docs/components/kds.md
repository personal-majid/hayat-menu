# Kitchen display — `kds.html` (title "Hayat Kitchen Screen")

**What it is for.** A wall tablet per kitchen block shows every KOT round that block must cook, oldest first, with
age colours, notes, holds and cancels. Cooks tap 👍 Accept → 🔥 Start → ✓ Ready. Ready goes to `kds` (the waiter's phone,
the office board and the delivery autopilot read it); Accept / Start go to `kds_state`. Online orders the office
accepted get `orders/{id}.readyAt` when every station they need is ready. Above the tickets: a red late-cleaning bar and
an amber alfaham-chicken prep bar (plan written by the owner app).
Sign-in: kitchen, captain or office code (`HayatAuth.form`), once per tablet.

Reads: `orders` (last 12 h, counter + captain + accepted website orders), `trial_orders` (only when
`settings/captain.kdsTrial`), `vm_open` (old VMENU open bills, only while the old sync ran), `kds`, `kds_state` (12 h),
`vm_meta/sync` (feed pill), `cleanplan/main`, `cleanlog` (today), `prep/{day}`, `settings/captain`.
Writes: `kds/{ticket}` (Ready / undo = delete), `kds_state/{ticket}`, `orders/{id}.readyAt`, `prep/{day}` (am / pm / back).
Local: `localStorage kds-cfg` (screen, custom stations, sound, theme), `sessionStorage kds-x` (struck-through items).

## 5 most important components
1. **Ticket grid** (`render`, `tickets`, `webOpen`) — what to cook now.
2. **✓ Ready / Accept / Start** (`bump`, `kstate`) — feeds the waiter's "ready to serve" alert and online orders.
3. **Feed pill** (`feed`) — "is the data live?".
4. **Station tabs + ⚙ stations** — which kitchen this tablet is.
5. **Chicken prep bar + dialog** (`prepBar`, `prepDlg`).

## Top problems
1. **Feed pill watches the old VMENU sync heartbeat** (`vm_meta/sync.openAt / lastRunAt`, `kds.html:194–199`, `:248`),
   written by `vmenu_sync.py`, the task CLAUDE.md (v214) says stopped. If it is still off, the pill shows
   "⚠ orders n min old: is the shop PC on?" all through service even though captain / counter orders are live. The owner
   app moved to the shop-PC pulse `vm_meta/health` (v397); the KDS should too (or judge freshness from `orders`).
2. Station rules (`station`, `kdsSt`, `SCREENS`, `kds.html:91–117`) are copied into `captain.js` (`kdsStation`, `kdsSt`)
   — "keep identical" by hand; a change in one breaks "n of m ready" on the waiter's phone.
3. Errors use `alert()` (`:185`, `:191`, `:192`, `:235`) — blocks the screen until someone taps OK at the pass.
4. The prep bar only updates while some owner app is open (plan is published by the owner page, v344) — the bar can be
   hours old; it says "plan is n h old" only after 3 h.
5. "Done just now" ↩ undo buttons are ~28 px (`.recent button`, `:56`); header buttons ~38 px (`.hb`, `:20`) — small for
   wet hands on a wall tablet.
6. The station tabs for all three screens sit in the header — one stray tap switches this tablet to another kitchen.

| Component | Use | Decision |
|---|---|---|
| Sign-in gate | n.a. (no usage log) | keep |
| Header: station tabs | n.a. (no usage log) | keep, lock per tablet |
| Header: count pill | n.a. (no usage log) | keep |
| Header: feed pill | n.a. (no usage log) | rebuild (watch the shop-PC pulse / orders) |
| Header: clock, sound, ⚙ stations, theme, full screen | n.a. (no usage log) | keep |
| Late-cleaning bar | n.a. (no usage log) | keep |
| Chicken prep bar + dialog | n.a. (no usage log) | keep |
| Ticket grid + ticket card | n.a. (no usage log) | keep |
| Accept / Start / Ready | n.a. (no usage log) | keep |
| New-ticket pop + beep | n.a. (no usage log) | keep |
| Done just now (undo) | n.a. (no usage log) | keep, bigger buttons |
| Online order ready (`readyAt`) | n.a. (no usage log) | keep |
| Empty state | n.a. (no usage log) | keep |
| Station mapping | n.a. (no usage log) | move to one shared file |

---

### Sign-in gate (`HayatAuth.form`)
- **Where:** first open on a tablet.
- **Answers:** "Is this a kitchen tablet?" — kitchen / captain / office.
- **Data:** `staff/{uid}`; roles `kitchen`, `office`, `captain`.
- **States:** "Not allowed…" when the rules refuse; "Could not reach Firebase".
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### Header — station tabs (`#stTabs`) and ⚙ stations dialog (`#cfg`, `#dlg`)
- **Where:** header: Mandi kitchen · Main kitchen · Juice Hut block; ⚙ = which stations (Mandi, Alfaham, Fish fry, Gravy & Chinese, Meals, Porotta & chapati, Juice, Tea, Shawaya) this tablet shows.
- **Answers:** "Which kitchen am I?" — cook.
- **Data:** `localStorage kds-cfg`; URL `?k=mandi|main|juice` picks the screen.
- **How:** each screen has a default station set (`SCREENS`); ⚙ overrides it, "Saved on this tablet only".
- **Use:** n.a. (no usage log)
- **Problems:** the three tabs are always one tap away (`:152`) — easy to change by accident; screen names are fixed in code.
- **Decision:** keep; hide the tabs behind ⚙ once a tablet is set (the `?k=` link already sets it).

### Header — count pill (`#count`)
- **How:** "n open" tickets for this screen.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### Header — feed pill (`feed`)
- **Where:** header, next to the count.
- **Answers:** "Is what I see live?" — cook / office.
- **Data:** `vm_meta/sync` (`openAt`, `lastRunAt`).
- **How:** older than 3 min → red "⚠ orders n min old: is the shop PC on?"; between 00:45 and 10:30 IST → "● closed · opens 11:30"; else "● live".
- **States:** "no data from the shop PC yet" when the doc is missing.
- **Cost:** one listener.
- **Use:** n.a. (no usage log)
- **Problems:** measures the old VMENU sync, not the orders this screen shows (`:194–199`, `:248`) — false alarms when that task is off; "opens 11:30" is fixed text, not `settings/shophours`.
- **Decision:** rebuild — use `vm_meta/health` (shop-PC pulse) for VMENU tickets and the newest `orders` change for captain / counter tickets.

### Header — clock, 🔔 sound, ◐ theme, ⤢ full screen
- **How:** clock every 15 s (IST); sound beeps on new tickets / late cleaning (off by default); theme dark / light.
- **Use:** n.a. (no usage log)
- **Problems:** sound is off by default and the icon (🔇) is the only hint — a new tablet stays silent.
- **Decision:** keep; turn sound on by default after the first tap (browsers need one tap).

### Late-cleaning bar (`cleanBar`, `subLogs`)
- **Where:** red bar under the header when washrooms / floors / glass are overdue (≤ 120 min late).
- **Answers:** "Which cleaning task is late?" — kitchen / pass.
- **Data:** `cleanplan/main`, `cleanlog` where `day == today` (re-subscribed after 05:00), `hayat-clean.js` rules.
- **How:** up to 6 tasks with minutes late; beeps when the list changes (if sound is on).
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### Chicken prep bar and dialog (`prepBar`, `prepDlg`, `subPrep`)
- **Where:** amber bar under the header; tap = dialog.
- **Answers:** "How many alfaham birds to half-cook for lunch and evening, how many to take out tonight?" — alfaham cook.
- **Data:** `prep/{bizDate}` — `plan` written by the owner app (`prepPublish`), the kitchen's `am`, `pm`, `back`, `by`, `at`.
- **How:** bar: Morning n (done x) · Afternoon n · take out tonight for tomorrow · likely left; dialog: plan details (usual range, sold so far, chicken mandi line) + three number boxes, Save.
- **States:** hidden without a plan; "plan is n h old" after 3 h.
- **Use:** n.a. (no usage log)
- **Problems:** the plan is fresh only while an owner page is open somewhere; Save errors use `alert()` (`:235`); the same numbers are also entered in kitchen.html's alfaham cycle (moves `cut / mar / half / refz`) — two places to record half-cooked birds.
- **Decision:** keep; publish the plan server-side and link the two records.

### Ticket grid and ticket card (`render`, `tickets`, `webOpen`)
- **Where:** main area, one card per KOT round (or cancel ticket) for this screen's stations.
- **Answers:** "What do I cook now, for which table, with which notes?" — cook.
- **Data:** `orders` (+ `trial_orders`, + `vm_open`); a ticket over 12 h old is dropped; paid bills keep uncooked tickets; delivered website orders / cancelled orders clear (cancel tickets stay 45 min).
- **How:** sorted urgent first, held last, then oldest; colour by age vs station prep time (green / amber / red pulse); big table number + section (or 🛍️ #token for parcel / online); 👤 waiter · 👥 guests; tags TRIAL / ⚡ URGENT / 🐢 no rush / ⏸ HOLD / 🔥 FIRE NOW / 🌐 Online · 🛵 delivery; 📌 table note, 📝 KOT note, amber item notes (lines with different notes never merge); tap an item = strike it through (this tablet only); bottled drinks skipped.
- **Cost:** full re-render every 15 s and on every snapshot.
- **Use:** n.a. (no usage log)
- **Problems:** a re-render every 15 s rebuilds every card — a tap landing during the redraw can be lost.
- **Decision:** keep.

### Accept / Start / Ready (`kstate`, `bump`)
- **Where:** card footer: 👍 Accept (queue timer) → 🔥 Start (cooking timer vs target) → ✓ Ready.
- **Data:** `kds_state/{id}` `{screen, inv, round, at, acceptAt, prepAt, table}`; `kds/{id}` `{doneAt, kotAt, items, table, section, parcel}`.
- **States:** held tickets show "waiting for the waiter to fire" and no Ready button.
- **Use:** n.a. (no usage log)
- **Problems:** save errors use `alert()` (`:185`, `:191`).
- **Decision:** keep.

### New-ticket pop and beep (`pop`, `beep`)
- **Where:** full-width banner for 6 s: NEW KOT / ✕ CANCEL, table or token, first 4 items.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### Done just now — undo (`recentHtml`, `unbump`)
- **Where:** under the grid: last 5 ready tickets as "↩ <table>".
- **Data:** deletes `kds/{id}`; for online orders clears `readyAt` while no rider has it.
- **Use:** n.a. (no usage log)
- **Problems:** buttons ~28 px (`.recent button`, `:56`); undo errors use `alert()` (`:192`).
- **Decision:** keep; 44 px buttons.

### Online order ready (`webReady`, `webAllDone`)
- **Where:** background on Ready / undo.
- **Answers:** "Is the whole online order ready for the rider?" — office board, customer page, delivery autopilot.
- **Data:** `orders/{id}.readyAt`.
- **How:** set when every station the order needs has a done ticket on any tablet; undo clears it while status is `accepted` and no rider is assigned.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### Empty state
- **How:** "No orders for <screen> right now ✓" + the undo row.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### Station mapping (`station`, `kdsSt`, `BOTTLED`, `PREP`, `KNAME`, `SCREENS`)
- **How:** dish name → station(s) by name rules; no rule → the line's own station, else the main kitchen; bottled drinks never.
- **Problems:** a copy lives in `captain.js` (`kdsStation`, `kdsSt`, `KDS_SCREENS`); both must change together (`kds.html:91–117`).
- **Decision:** move to one shared script loaded by both.

---

## Clear UI problems worth fixing now (small, safe)
1. Replace `alert()` with an on-screen toast for save / undo errors — `kds.html:185`, `:191`, `:192`, `:235`.
2. "Done just now" undo buttons to 44 px — `kds.html:56`; header `.hb` to 44 px — `kds.html:20`.
3. Feed pill: read `vm_meta/health` (the shop-PC pulse the owner app uses) instead of `vm_meta/sync` — `kds.html:248`, `:194`.
4. "closed · opens 11:30" should come from `settings/shophours`, not fixed text — `kds.html:198`.
5. Sound defaults to off with only an icon as hint — add "tap to turn on sound" text on first load — `kds.html:93`, `:201`.
