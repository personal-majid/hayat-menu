# Stock app — `stock.html` (+ `stock-read.js`)

**What it is for.** The office, cashier or kitchen enters **supplier bills for stock** from a photo (camera or upload,
or a bill photo pulled from the cashier phone): the bill is read on the phone (free OCR), lines are matched to our item
names, checked against the bill total, and saved with the photo as proof. The same page logs **releases** from the store
to the kitchen and **closing counts** (kitchen / store), with suggestions learned from past releases and sales.
Tabs: ＋ Bill · Release · Count · Bills · Items. Roles: office, cashier, kitchen (`HayatAuth.form`, once per phone).

Writes ONLY: `stock_buys/{yyyymmdd-id}`, `stock_photos/{id}` (photo data-URL), `stock_moves/{id}` (kind `release` /
`count`), `settings/stock_items` (items, aliases = learned spellings, suppliers). Reads `vm_meta/days` once (sales factor
for releases), `settings/stock_ai` (optional free AI reader URL). Never writes `vm_*` or `orders`.
`stock-read.js` (`window.StockRead`, also `module.exports` for tests) does OCR, parsing, matching and spoken-line parsing.

## 5 most important components
1. **＋ Bill — photo + reader card** (`readBill`, `readCard`) — turns a bill photo into checked lines.
2. **＋ Bill — items and total check** (`newView` step 3–4, `totals`) — the lines that get saved.
3. **Release to kitchen** (`relView`, `sugRelease`) — what left the store today, suggested from history.
4. **Closing count** (`cntView`) — what is left at night (Big 6 first).
5. **Reader engine** (`stock-read.js`: `ocr`, `parse`, `repair`, `match`, `ai`, `parseSpoken`, `parseQtys`).

## Top problems
1. **Two store ledgers.** Release / Count here (`stock_moves`) and the kitchen app's Store page (`kchat_msgs` kinds
   `recv` / `issue` / `scount`, `kitchen.html:668–686`) record the same store with different items and keys; the kitchen
   app reads only `settings/stock_items` from here. Nothing reconciles them.
2. **Bill import from the cashier phone needs the phones owner token in the same browser** (`localStorage
   hayat-phones-own`, `stock.html:107`) — a cashier or kitchen phone that never opened 📞 Phones cannot sync a bill photo;
   the toast tells them to sign in to Phones.
3. The first bill read downloads the OCR engine (several MB, `stock.html:125` says so) on whatever phone reads it.
4. Tap targets: line ✕ (`.ln .x`, `:43`, ~24 px), `.btn.sm` (`:70`, ~30 px), chips (`:62`, ~34 px).
5. Wording: empty Bills tab says "Use ＋ New bill" while the tab is "＋ Bill" (`:358`).

| Component | Use | Decision |
|---|---|---|
| Sign-in gate + header | n.a. (no usage log) | keep |
| Tabs bar | n.a. (no usage log) | keep |
| ＋ Bill · VMENU-missing banner | n.a. (no usage log) | keep |
| ＋ Bill · 1 Photo + reader card | n.a. (no usage log) | keep |
| ＋ Bill · photo from the cashier phone | n.a. (no usage log) | rebuild (no Phones token needed) |
| ＋ Bill · 2 Supplier & date | n.a. (no usage log) | keep |
| ＋ Bill · 3 Items (voice, typed line, chips, pin photo) | n.a. (no usage log) | keep |
| ＋ Bill · 4 Check the total + Save | n.a. (no usage log) | keep |
| Release to kitchen | n.a. (no usage log) | merge with kitchen.html Store |
| Closing count | n.a. (no usage log) | merge with kitchen.html Stock update / Store count |
| Bills (last 45 days) | n.a. (no usage log) | keep |
| Items (categories, store / kitchen, Big 6, AI reader) | n.a. (no usage log) | keep |
| Reader engine (`stock-read.js`) | n.a. (no usage log) | keep |
| Drafts (`hayat-stock-draft`, `-rel`, `-cnt`) | n.a. (no usage log) | keep |

---

### Sign-in gate and header (`boot`)
- **Where:** first open; header shows "name · role" and a live / offline note.
- **Data:** `staff/{uid}`; roles office / cashier / kitchen (`stock.html:80`).
- **Cost:** listeners on `settings/stock_items`, `stock_moves` (45 days), `stock_buys` (45 days), `settings/stock_ai`; one read of `vm_meta/days`.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### Tabs bar (`render`, `nav.tabs`)
- **Where:** top: ＋ Bill · Release · Count · Bills · Items.
- **States:** narrow phones (< 400 px) shrink the padding.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

## ＋ Bill (`newView`)

### VMENU-missing banner (`?day=YYYY-MM-DD&vm=1`)
- **Where:** amber card on top when opened from the owner app's spends check "＋ from photo".
- **Answers:** "Enter the spends of a day VMENU does not have" — office / cashier.
- **Data:** draft `vm:true` → saved `stock_buys {…, vmMissing:true}`; "This is a normal bill" turns it off.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### 1 · Photo of the bill + reader card (`pick`, `shrink`, `readBill`, `readCard`, `paintRead`, `goodLine`)
- **Where:** first card: 📷 Camera / 🖼 Upload, preview, 🔎 Read this photo.
- **Answers:** "What does this bill say?" — office / cashier / kitchen.
- **Data:** photo shrunk to ≤ 1400 px JPEG; optional AI reader URL `settings/stock_ai.url` (free Workers AI).
- **How:** reads on the phone first (`StockRead.read`); the AI reader only when unsure and set up. Each line gets a
  confidence chip (fixed ✓ / check / new item / %) and "read “…” on the bill"; a line is pre-ticked only when its numbers
  prove themselves (qty × rate = amount, or fixed by the bill total). Mismatch warning when lines ≠ total; "🤔 does not
  look like a bill" offers 🎤 Speak the bill / 📌 Pin photo & type. "✓ Add n ticked lines" fills step 3.
- **States:** progress bar while reading ("first time downloads the reader"); error → "Enter the items below by hand".
- **Cost:** OCR download on first use; CPU-heavy reading on the phone.
- **Use:** n.a. (no usage log)
- **Problems:** the reader card is dense (chip + category + raw text + why line per row) but aimed at office users — fine.
- **Decision:** keep.

### Photo from the cashier phone (`loadPhImg`, `?phimg=dev|id&day=`)
- **Where:** opened from 📞 Phones › Photos › "📥 Sync to spends".
- **Data:** fetches the image from the phones Worker `/owner/photo` with the owner token from `localStorage hayat-phones-own`; files the bill to its day.
- **States:** no token → toast "Open 📞 Phones and sign in first"; expired photo (kept 30 days) → toast.
- **Use:** n.a. (no usage log)
- **Problems:** works only in a browser where Phones was signed in (`stock.html:107`).
- **Decision:** rebuild — pass a one-time image link from Phones instead of requiring the owner token.

### 2 · Supplier & date
- **Where:** supplier chips (recent first) or typed (datalist), business date (≤ today), bill no., "↺ Their usual items".
- **Data:** `settings/stock_items.sup`.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

### 3 · Items on the bill (`quickTools`, `voStart`, `addSpoken`, `chipItems`, `pinView`, `lineTip`)
- **Where:** quick tools: 📌 Pin the photo (fixed top panel, tap = zoom), 🎤 Speak the bill (Malayalam / English;
  iPhone = one item per tap), "Type or say a line" box (e.g. name · qty · rate · amount), chips of this supplier's / recent
  items; then one row per line: Item · Qty · Unit · Rate ₹ · Amount ₹ (amount = qty × rate, typing an amount back-fills
  the rate); per-line tip: last rate + supplier, ▲ % vs last time; ⚠ check lines amber.
- **Answers:** "Get every line right fast, even from messy handwriting" — office / cashier.
- **Data:** draft in `localStorage hayat-stock-draft` (12 h, refresh-safe).
- **How:** rows update in place while typing (no full redraw).
- **States:** "This phone's browser has no voice reader" hint; voice errors explained per platform (`voWhy`).
- **Use:** n.a. (no usage log)
- **Problems:** line ✕ ~24 px (`:43`); five fields per line wrap to two rows under 560 px (by design).
- **Decision:** keep.

### 4 · Check the total + Save (`totals`, `save`)
- **Where:** "Items add up to ₹ · Total on the bill [type] · ✓ matches / items are ₹x more / less — an item missing?"; Note; save bar "Save bill", Clear.
- **Data:** writes `stock_photos/{id}`, `stock_buys/{id}` `{v, day, at, by, supplier, billNo, lines[{c,n,q,u,r,a}], total, billTotal, note, photo, src:'stock', vmMissing?}`, learns items / aliases / supplier items in `settings/stock_items` (merge).
- **States:** refuses no supplier, no line, a line without qty or amount.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

## Release (`relView`, `sugRelease`, `saveRelease`, `relHistory`)
- **Where:** Release tab: "Release to kitchen · <day>".
- **Answers:** "What goes from the store to the kitchen today?" — store / office.
- **Data:** writes `stock_moves/{yyyymmdd-rel-ts}` `{kind:'release', place:'kitchen', day, at, by, lines, sug}`; drafts `localStorage hayat-stock-rel`.
- **How:** suggested = mean of what went out on the last 4 same weekdays (or last 7 release days) × sales factor (recent sales vs before, from `vm_meta/days`, capped), minus what already went out today; an item offered earlier today is not suggested again. Voice / typed line ("rice 25 kg, oil 15 L", Malayalam too), "or did you mean …" chips for close names, ✕ = not today, ＋ another item, "✓ Release n items · ≈ ₹"; "Gone out today" with undo (second tap; office any time, others 10 min, own release); last 7 days folded.
- **States:** first time → every store item with an empty box.
- **Use:** n.a. (no usage log)
- **Problems:** duplicates kitchen.html Store › Release to kitchen (`kchat_msgs` kind `issue`).
- **Decision:** merge with the kitchen app's store page (one collection, one screen).

## Count (`cntView`, `saveCount`)
- **Where:** Count tab: "Closing count · <day>", 🍳 Kitchen / 🏬 Store.
- **Answers:** "What is left in the kitchen / store tonight?" — kitchen / store.
- **Data:** writes `stock_moves/{yyyymmdd-count-place}` (one per place per day, saving again overwrites); drafts `hayat-stock-cnt`.
- **How:** Kitchen = Big 6 + anything counted there before; Store = store items that are Big 6 or counted before; each row "last n · day"; "0" button = none left; voice ("mathi illa" = 0).
- **Use:** n.a. (no usage log)
- **Problems:** the kitchen masters already send a nightly Stock update in kitchen.html — a second closing count for the same kitchen.
- **Decision:** merge with kitchen.html Stock update (kitchen) and Store count (store).

## Bills (`billsView`)
- **Where:** Bills tab: last 45 days by day with day totals; each bill: supplier, # no., items count, who, time, 📷 / "no photo", "bill says ₹x"; tap = lines table + 📷 See photo + Delete (office, second tap).
- **Data:** `stock_buys` (45 days); photo from `stock_photos/{id}` on tap.
- **States:** empty → "No bills yet. Use ＋ New bill." (`:358`).
- **Use:** n.a. (no usage log)
- **Decision:** keep.

## Items (`itemsView`)
- **Where:** Items tab: every item (Big 6 first) with rate / supplier / date, category picker, 🏬 Store / 🍳 Kitchen toggle, ★ Big 6 toggle, learned spellings count; office only: AI reader URL box.
- **Data:** `settings/stock_items` (`items[k].c`, `.w`, `.big`), `settings/stock_ai.url`.
- **Use:** n.a. (no usage log)
- **Decision:** keep.

## Reader engine — `stock-read.js`
- **`ocr` / `ocrLines` / `prep`:** bundled Tesseract (in `assets/ocr`, loaded only when a photo is read), photo upscaled + contrast-stretched, per-word confidence; faint item lines dropped or flagged.
- **`parse` / `parseLine` / `repair` / `sure`:** header lines (date, bill no.) never items; qty × rate = amount searched among the numbers; look-alike digits fixed (O→0, l→1, one-slip edits); the bill total is the referee for doubtful lines; totals must match exactly (≤ ₹1).
- **`match`:** learned alias → our items → built-in dictionary (~200 items, Malayalam / Manglish names) with spelling-tolerant scoring; returns alternatives for "or did you mean".
- **`ai`:** only when unsure and a reader URL is set; AI lines pass the same proof rules.
- **`parseSpoken` / `spokenToText` / `parseQtys`:** number words in English, Manglish and Malayalam script; Malayalam item names → English; several items per breath for Release / Count.
- **Use:** n.a. (no usage log)
- **Problems:** none in UI; tests live outside the repo (scratchpad), not in `tests/`.
- **Decision:** keep; bring its parse tests into `tests/`.

---

## Clear UI problems worth fixing now (small, safe)
1. Line ✕ and other icon buttons to 40 px — `stock.html:43`; `.btn.sm` to 40 px — `stock.html:70`; chips to 40 px — `stock.html:62`.
2. Bills empty text: "Use ＋ Bill" (match the tab name) — `stock.html:358`.
3. Bill sync from Phones: say *why* it needs the Phones sign-in and link to it in the toast — `stock.html:107`.
4. The reader note says "~7 MB" — keep it accurate to the bundled size (check `assets/ocr`) — `stock.html:125`.
