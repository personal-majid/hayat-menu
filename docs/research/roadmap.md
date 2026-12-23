# Roadmap: what would add the most value next

Research note, 23 Dec 2026. Built from `competitors.md` (what others sell), `kerala-context.md` (the local year) and `avenues.md` (new business). Ranked for a one-person, free stack: GitHub Pages + Firestore + free Cloudflare Workers, VMENU as the till.

**Effort:** S = a day or two · M = about a week · L = several weeks.
**Value:** H / M / L (judgement).
**Flags:** 🔒 = holds personal data, keep it in the private phones Worker (D1, owner token), not in open Firestore (the live rules are open on purpose). 💰 = needs a paid service. ✅ = needs Meta or Google approval (free, but slow).

| Rank | Feature | Why (value) | Effort | Value | Needs (data / owner step) |
|---|---|---|---|---|---|
| 1 | **Catering & party desk**: enquiry button → lead list → quote from packages → advance (UPI ref) → kitchen sheet → "lost, why" | Biggest growth area; Toast sells exactly this; Malabar feast season is predictable | M | H | Owner sets 3 packages and price bands; leads 🔒; kitchen sheet feeds the kitchen-masters app |
| 2 | **Ramadan 2027 mode** (~9 Feb – ~9 Mar): hours, iftar packs pre-order, forecast hour shape for sunset / late night, staff shift | No Ramadan in the app's history, so the forecast will miss; most customers are Muslim | S–M | H | Owner decides hours and packs by mid-Jan; update Google hours; re-shape after the first 3–4 days |
| 3 | **Honest review loop**: same ask for every table and every delivered order, weekly count/rating log, reply list | Reviews drive Maps ranking and traveller choice; free | S | H | Bill footer line (VMENU print setting, owner); no rewards, no screening (Google + Tripadvisor rules) |
| 4 | **Regulars with consent**: UPI payer names + callers → "regulars", "not seen 30 days", a WhatsApp-yes tag | Evenings are locals; win them back by hand on WhatsApp; DotPe/Petpooja sell this as CRM | M | H | Counter asks "WhatsApp updates?"; store 🔒; messages stay manual (wa.me) |
| 5 | **Weekly food-cost check (actual vs theoretical)** for chicken, rice, fish, beef | Biggest costs; MarketMan/R365 core feature; Hayat has counts, spends and bills already | M | H | Weekly closing count of the 4 items; owner confirms per-plate amounts |
| 6 | **Tomorrow's prep list on the kitchen screen** (rice, chicken, fish, gravies) from the forecast | Less waste and fewer run-outs; Tenzo/Restroworks "prep from forecast" | M | M–H | Per-plate amounts (exist for chicken/rice); kitchen screen space |
| 7 | **Season planner**: exams, school breaks, Ramadan/Eid, wedding Sundays, Gulf return weeks, nercha, trawling ban, each with a staff and stock hint | Owner says exams and holidays matter most; turns "Coming up" into actions | S | M | Kerala circulars for 2027–28; owner's own notes on each event |
| 8 | **Privacy basics before 13 May 2027 (DPDP)**: short notice on menu site / table card, consent tag, delete schedule for raw logs and audio | Legal risk; phones, UPI names and audio are personal data | S | M | Owner approves the notice text; delete rules per data type |
| 9 | **Price-jump alert + "order this" number** per item (tomorrow's likely use + margin − left) | Nory/MarketMan feature; stops paying more without noticing | S–M | M | Stock-app rates and kitchen counts (exist); owner sets the alert % |
| 10 | **Simple staff rota vs forecast** (who works which shift; staff hours per ₹10K forecast) | 7shifts' core idea; plan Sundays, Eid, Ramadan nights | M | M | Staff list (exists); shift times; salaries 🔒 |
| 11 | **Menu-site funnel**: menu opened → dish opened → WhatsApp order tapped | Zomato/Swiggy show this; tells which dishes and photos sell | S | M | Counts only (like the golinks counter); no personal data |
| 12 | **Tag each call** (order / catering / booking / complaint / other) in the phones page | Phone is a sales channel; counts catering leads that never reach VMENU | S | M | Cashier taps a tag after a call; 🔒 |
| 13 | **WhatsApp "order ready" + e-bill + review link** buttons for counter and delivery | Square/Petpooja feature; free with wa.me links | S | M | Customer phone on the order (counter/captain/website orders have it; VMENU bills do not) |
| 14 | **Waiter upsell card**: drink and dessert attach rate per waiter vs team | Lightspeed server reports; data already on every bill | S | M | Waiter names on bills (exist); share with staff kindly, not as a ranking wall |
| 15 | **Delivery zone map + fee rings** | Shows which areas order; set free / small fee / minimum rings | M | M | Pins from WhatsApp orders and rider trips 🔒; owner sets ring fees |
| 16 | **Google Profile numbers** (searches, calls, directions, menu clicks) next to sales | Calls and directions are closest to visits; free | S (typed monthly) / M (API) | M | Typed monthly from the profile; API path ✅ needs Google's Business Profile API approval |
| 17 | **Weekly score card** (speed, quality, demand, money) | Swiggy's market dashboard idea, using Hayat's own data | S | M | None new |
| 18 | **Gulf-season and airport-run pre-order page** (big platters, packed for the car) | July–Aug and December peaks; airport traffic on NH 966 | S | M | Owner picks 3 platters; WhatsApp link |
| 19 | **Close-of-day brief with tomorrow's plan** (sales vs forecast, prep, staff, events, unanswered calls) | One message instead of many screens | S | M | Telegram bot token if not set yet (owner) |
| 20 | **Hospital / office lunch accounts** (headcount by 10:30, weekly bill) | Perinthalmanna "Medical City"; steady weekday lunches | M | M | Owner signs first 2–3 teams; bills 🔒 |
| 21 | **Monthly P&L export** (CSV for the accountant) | R365-style; ends retyping | S | L–M | Spend groups (exist); outside costs (exist) |
| 22 | **WhatsApp order bot live** on a number | Answers menu / hours / location at any hour | M | M | 💰 ✅ Meta app + token (owner types secrets); marketing messages about ₹0.86 each; Status can never be posted by API |
| 23 | **Aggregator or local-app trial tracker** (HYLO, Bytes, Swiggy) | Only if testing a new area; commission eats margin | S | L | 💰 commission (15–30% on big apps); owner decision |

---

## Notes on the top 5

### 1. Catering & party desk
- **Borrow from Toast:** lead form → lead tracker; quote built from the menu; terms; deposit; lead time, minimum and cap; prep and pack sheets.
- **Hayat version (free):**
  - "Party / catering" button on the menu site and links page → WhatsApp with a filled-in form.
  - Owner app page: leads with status (new / quoted / advance / done / lost + reason), event date, guests, package, ₹ quoted, advance UPI ref.
  - Quote = package × guests ± extras, shared as a WhatsApp text or picture.
  - Two days before: kitchen sheet into the kitchen-masters app (requests for rice, chicken, fish) and a pack list.
  - After: the order appears in VMENU as a bill; match it to the lead so catering revenue is counted.
- **Privacy:** phone numbers and names in the private phones Worker, not open Firestore.
- **Measure:** enquiries a month, quote-to-advance %, average guests, lost reasons.

### 2. Ramadan 2027 mode (starts ~9 Feb, 7 weeks away)
- The app's history starts mid-2026: **no Ramadan in it**. Self-correction and weekday levels will lag for days.
- **Before:** owner picks hours; Google hours updated the day before; iftar packs and "iftar party" packages ready for pre-order.
- **In the app:** a Ramadan switch that (a) moves the hour shape toward sunset and late night, (b) lowers lunch, (c) shows iftar pre-orders as known bookings, (d) after 3–4 days re-learns the shape from Ramadan days only.
- **Also:** SSLC/Plus Two exams start 1–2 March inside Ramadan; Eid ~10 March falls in exam month. Plan Eid evening staff early.

### 3. Honest review loop
- **Same ask for everyone:** table card (exists), a bill footer line, and the review link after every delivered WhatsApp order.
- **Never:** rewards, discounts, draws, staff bonuses for reviews, or asking only happy guests (Google and Tripadvisor both forbid it).
- **App side:** weekly log of count and rating (exists), a reply list (newest reviews, replied or not), and the trend next to sales.

### 4. Regulars with consent
- **Data already there:** UPI payer names on bank texts and payment notifications, repeat callers, unsaved numbers.
- **Build:** a private list: name, visits in 60 days, last visit, usual dish, "WhatsApp yes" tag. Views: regulars, new this month, not seen for 30 days.
- **Use:** the owner or cashier sends a short WhatsApp by hand to "yes" customers (new fish today, salary-day offer for locals). No bulk sends, no paid API.
- **Why consent now:** India's DPDP duties start 13 May 2027; collecting the "yes" from today makes the list usable later.

### 5. Weekly food-cost check (chicken, rice, fish, beef)
- **Rule (MarketMan):** actual use = opening count + bought − closing count; theoretical = dishes sold × amount per plate. Gap in kg and ₹.
- **Hayat has:** kitchen counts (kitchen-masters app), spends and stock bills, bills by dish, per-plate amounts for rice and chicken.
- **Build:** one weekly card: 4 rows, gap %, and "last 4 weeks"; red when the gap is above a set limit (a common target is within 2–3 points of food cost).
- **Owner step:** a reliable weekly closing count of the 4 items (same day, same time).

---

## Not recommended now
- Full POS replacement of VMENU, payroll, or accounting ledger: large effort, little gain for one site.
- Automatic WhatsApp Status posting: no official API; unofficial tools risk a ban on the shop number.
- Paid ads before the review loop and Google hours are fixed.
- Joining big aggregators for the whole menu: 15–30% commission; own riders already exist.
