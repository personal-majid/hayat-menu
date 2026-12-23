# Restaurant software: what others sell, what Hayat can borrow

Research note, 23 Dec 2026. Prices change often and most vendors quote privately, so every price below is "broad terms, check before trusting". Sources are linked under each product and at the end.

**How to read this.** For each product: who it is for, the main parts, what stands out, rough price, and **what Hayat could borrow for free** (on GitHub Pages + Firestore + free Cloudflare Workers, with VMENU as the till). A feature table comes after.

---

## India-first products

### Petpooja
- **Who for:** Indian restaurants of every size, from one outlet to chains. Says 1,00,000+ food outlets, mostly India, UAE, South Africa.
- **Main parts:** cloud billing, 80+ reports, inventory with auto-deduction from sales, CRM, Swiggy/Zomato order sync, central kitchen. Add-ons: kitchen display, captain (waiter) app, website, QR ordering, loyalty, token display, feedback QR.
- **Stands out:**
  - Raw material is deducted as dishes sell, with low-stock alerts.
  - "Marketing Manager" bundle: CRM, loyalty wallet on WhatsApp, WhatsApp e-bills, feedback QR, review management, WhatsApp message credits.
  - Zomato / Swiggy payment reconciliation.
- **Price (broad):** yearly licence per outlet. Third-party sites quote a base plan around ₹10,000–12,000 a year, bundles ₹10,000–40,000 more. Official page says "book a demo".
- **Hayat could borrow for free:**
  - Stock that **moves itself** from bills (Hayat's kitchen app already estimates use from bills; add a simple "running low" line per item).
  - A **feedback QR** that goes to the owner privately, while still showing the Google review link to everyone (see review rules in `kerala-context.md`).
  - A **WhatsApp e-bill**: after paying, the cashier taps one button that opens WhatsApp with the bill text and the review link (wa.me link, no API cost).
- Sources: [Petpooja pricing](https://www.petpooja.com/poss/pricing), [Petpooja POS](https://www.petpooja.com/us/poss), [UAE plan table](https://www.petpooja.com/ae/poss/pricing), [DineOpen review](https://www.dineopen.com/blog/petpooja-review-2026), [GetApp](https://www.getapp.com/all-software/a/petpooja/)

### Restroworks (formerly Posist)
- **Who for:** chains, QSRs, cloud kitchens, hotel F&B. Renamed from Posist in April 2024. Says 25,000+ restaurants in 50+ countries.
- **Main parts:** POS, inventory, recipes, supply chain, central/base kitchen, kitchen automation, analytics.
- **Stands out:**
  - **Kitchen production forecast**: predicts next day's use from history and season, then drives "indents" (requests) with approval and auto purchase orders at par level.
  - Wastage, variance, vendor performance reports; barcode stock intake.
- **Price:** quote only; enterprise onboarding.
- **Hayat could borrow for free:**
  - **Par levels** per item (the least stock the store should hold) set once by the supervisor; the kitchen app flags anything below par.
  - **Request → approve → order** in one chain: masters' requests (exists) → supervisor ticks (exists) → one WhatsApp order text per vendor (exists). Add "approved by" and "why changed" so the owner sees edits.
- Sources: [Restroworks inventory](https://www.restroworks.com/restaurant-inventory-management-software/), [G2](https://www.g2.com/products/restroworks-inventory-management/reviews), [review](https://restaurantinventorymanagementsoftware.com/solutions/restroworks)

### DotPe and Rista (Rista is DotPe's POS)
- **Who for:** digital-first restaurants, cafés, cloud kitchens that want direct customers outside Swiggy/Zomato.
- **Main parts:** POS, waiter app, KDS, QR ordering, WhatsApp ordering and chat ordering, inventory with PO/GRN, reviews and social management, AI upsell.
- **Stands out:**
  - Ordering by **QR + chat**, re-order in two taps.
  - **WhatsApp digital bills**, automatic customer groups, re-engagement messages.
  - Records part-payments for **credit orders**.
- **Price:** quote; an old listing says premium POS from about ₹1,200 a month.
- **Hayat could borrow for free:**
  - **Customer groups** from what Hayat already sees (UPI payer names, phones that call, WhatsApp orders): "new", "regular", "not seen for 30 days". Messages stay manual (wa.me), only to people who agreed.
  - **Re-order link**: a WhatsApp message that already lists the customer's last order (built from the WhatsApp order text Hayat's site writes).
- Sources: [DotPe](https://dotpe.in/landing.html), [Rista by DotPe](https://dotpe.in/rista-restaurant-management-software.html), [Capterra India](https://www.capterra.in/software/1073288/Rista), [comparison](https://www.indostra.com/blog/best-restaurant-pos-software-india-2027)

### UrbanPiper (Hub, Prime POS, Meraki, Orderline)
- **Who for:** delivery-heavy restaurants and cloud kitchens; started as middleware between POS and aggregators.
- **Main parts:** Hub (Swiggy, Zomato and other channels into one POS, menu and stock toggles, payment reconciliation), Prime POS, Meraki (own ordering site/app), Orderline AI (answers phone orders).
- **Stands out:** one screen for every online channel; switching a store on/off on aggregators; an AI that takes phone orders.
- **Price:** quote; one listing shows about ₹8,475 a year for Prime.
- **Hayat could borrow for free:** the **phone is a channel** idea. Hayat already logs calls and missed calls not called back. Next step: tag a call as "order", "catering", "booking", "complaint" with one tap, so phone demand is counted like any other channel.
- Sources: [UrbanPiper Hub](https://www.urbanpiper.com/in/hub), [Prime on Google Play](https://play.google.com/store/apps/details?id=com.urbanpiper.satellite_prime&hl=en), [G2](https://www.g2.com/products/urbanpiper/reviews)

### Zomato Restaurant Partner (dashboard)
- **Who for:** restaurants listed on Zomato.
- **Main parts:** live orders, menu and stock toggles, business reports, payouts, offers and ads, customer feedback, "rush hour" extra prep time.
- **Stands out:** **customer funnel** (who saw the menu, who made a cart, who ordered), **dish trends**, **menu score** (how complete and easy the menu is; cart drop-off).
- **Price:** free dashboard; Zomato earns by commission and ads. Commission figures online are third-party estimates (often 15–30%).
- **Hayat could borrow for free:** a **funnel for the menu site**: menu opened → dish opened → "Order on WhatsApp" tapped. Hayat already counts link taps in Firestore (golinks); add menu opens and dish opens the same way (counts only, no personal data).
- Sources: [Zomato Partner on App Store](https://apps.apple.com/in/app/zomato-restaurant-partner/id1515073489), [Google Play](https://play.google.com/store/apps/details/Zomato_Restaurant_Partner?id=com.application.services.partner&hl=en_US&gl=US), [Menu Score blog](https://www.zomato.com/blog/menu-score-how-we-cracked-the-menu-code-and-you-can-too/), [dashboard guide](https://platefulconsulting.com/swiggy-and-zomato-partner-app-dashboard-guide-for-restaurants)

### Swiggy partner dashboard
- **Who for:** restaurants listed on Swiggy.
- **Main parts:** orders, menu, ratings, payouts; since July 2024 a **Market Intelligence Dashboard**; since Aug 2026 an AI helper called Guru (reported).
- **Stands out:** compares your outlet with similar restaurants on business, operations, funnel and spend, with an **overall score and a score per area**.
- **Price:** free dashboard; commission per order (third-party estimates 15–30%).
- **Hayat could borrow for free:** a **weekly score card**: one score each for speed (order to paid), quality (reviews, cancellations), demand (bills vs usual), and money (cash/bank gap). Hayat has every input already.
- Sources: [YourStory on the dashboard](https://yourstory.com/2024/07/swiggy-launches-market-intelligence-dashboard-for-restaurants), [Restaurant India](https://www.restaurantindia.in/news/swiggy-launches-market-intelligence-dashboard-to-empower-restaurant-partners.n11503), [Swiggy Launchpad](https://blog.swiggy.com/news/swiggy-announces-swiggy-launchpad-with-0-commission-for-new-restaurant-partners/)

### Google Business Profile (Performance)
- **Who for:** every business with a Google listing. Free.
- **Main parts:** profile (hours, menu, photos, posts, products), reviews and replies, **Performance**: views, searches people used, calls (taps), direction requests, website clicks.
- **Stands out:** the **search words** that showed your profile; calls and directions, which are closer to real visits than views. Data runs 2–3 days behind and keeps about 18 months. Native chat was switched off in July 2024; a WhatsApp contact button and post scheduling are offered in some regions.
- **Price:** free. A Performance API exists (free, but API access needs Google's approval).
- **Hayat could borrow for free:** a **monthly copy** of the Performance numbers (typed in, or pulled by the API if approved) next to Hayat's own sales, so "more direction requests" can be checked against "more evening dine-in".
- Sources: [AgencyAnalytics metrics guide](https://agencyanalytics.com/blog/google-business-profile-metrics), [Sterling Sky](https://www.sterlingsky.ca/interpret-google-business-profile-performance/), [chat ended](https://ranksphere.io/marketing-glossary/google-business-profile-messaging), [what still works in 2026](https://maplewebdesign.ca/local-seo/google-business-profile-guide/)

---

## Global POS suites

### Toast
- **Who for:** US-centred full-service and quick-service restaurants; about 189,000 locations (Sept 2026).
- **Main parts:** POS, handhelds, KDS, online ordering, payroll and team, loyalty, xtraCHEF (invoices, recipe cost), **Catering & Events**, Benchmarking, Toast IQ (AI).
- **Stands out:**
  - **Catering & Events:** web form → lead tracker; quotes and banquet event orders (BEO) built from the menu; contract terms; card deposit from the quote email; lead times, minimums, order caps; prep lists, pack sheets, labels; a guest page with event details.
  - **Benchmarking** against anonymous nearby restaurants (prices, sales, turn times).
- **Price:** POS from $0 (Starter, higher card fees) or about $69–79 a month, plus card processing and hardware.
- **Hayat could borrow for free:** the whole **catering flow** (lead → quote → deposit → kitchen sheet) as a small Firestore page. See `roadmap.md` rank 1.
- Sources: [Toast Catering & Events](https://pos.toasttab.com/products/catering-and-events), [launch news](https://pos.toasttab.com/news/toast-launches-catering-events-platform), [Toast overview](https://koronapos.com/blog/toast-pos-overview/), [review](https://whichpos.com/toast-pos-review)

### Square for Restaurants
- **Who for:** small and mid restaurants that want a simple start (US, UK, AU, CA and more).
- **Main parts:** POS, online ordering site, menus, floor plans, tableside ordering, KDS (paid per screen), time tracking, loyalty and marketing.
- **Stands out:** a **free plan** that already includes online ordering and staff time tracking; **"order ready" text** to the customer when the kitchen marks it done.
- **Price:** Free / $49 / $149 per location per month, plus card fees; KDS $20–30 per screen per month.
- **Hayat could borrow for free:** an **"order ready" WhatsApp tap** for counter and phone pick-ups (opens WhatsApp with "Your order is ready", no API needed).
- Sources: [pricing summary](https://expresso.io/blog/square-for-restaurants-pricing), [Merchant Maverick review](https://www.merchantmaverick.com/reviews/square-for-restaurants-pos-review/), [restauranttools review](https://restauranttools.ai/tools/square-restaurants)

### Lightspeed Restaurant
- **Who for:** independent restaurants and small groups (North America, Europe, AU/NZ).
- **Main parts:** POS, KDS, online ordering, **Advanced Insights** add-on (needs Lightspeed Payments).
- **Stands out:**
  - **"Magic Menu Quadrant"**: Greatest Hits, One-Hit Wonders, Underperformers, Hidden Gems, and "did this menu change work".
  - **Server reports** against upsell goals; which dishes bring guests back.
- **Price:** subscription plus payments; Insights tied to Lightspeed Payments.
- **Hayat could borrow for free:** a **waiter upsell card**: drink and dessert "attach rate" per waiter (share of tables that also ordered a drink / dessert), compared with the team. Hayat's bills already carry the waiter.
- Sources: [Advanced Insights](https://www.lightspeedhq.com/uk/pos/restaurant/advanced-insights/), [launch](https://www.lightspeedhq.com/news/lightspeed-restaurant-launches-advanced-insights/), [support doc](https://k-series-support.lightspeedhq.com/hc/en-us/articles/7625714308763-About-Advanced-Insights)

---

## Back office, labour and analytics

### 7shifts
- **Who for:** restaurant scheduling (labour), single sites to groups.
- **Main parts:** rota builder, shift swaps, time off, labour budget, sales forecast from the POS, actual vs planned labour cost, compliance alerts, "schedule with weather".
- **Stands out:** the rota is built against **forecast sales and a labour % target**, and checked after the shift.
- **Price:** free basic plan; paid about $35–150 per location per month (sources differ).
- **Hayat could borrow for free:** a **simple weekly rota** (who works which day and shift) next to Hayat's forecast, with "staff hours per ₹10,000 of forecast sales". No payroll, no clock-in needed at first.
- Sources: [Capterra pricing](https://www.capterra.com/p/123038/7shifts-Restaurant-Scheduling/pricing/), [Hivedesk review](https://www.hivedesk.com/7shifts-review)

### MarketMan
- **Who for:** restaurants that want food cost control and purchasing.
- **Main parts:** invoice scanning (photo/email), live recipe cost, par-level suggested orders, **actual vs theoretical (AvT) food cost**, waste.
- **Stands out:** AvT: actual = opening stock + purchases − closing stock; theoretical = recipe × dishes sold. Supplier price changes flagged. A common target is AvT gap under 2–3 points.
- **Price:** third-party sites list about $249–449 a month.
- **Hayat could borrow for free:** a **weekly AvT for the 4 big items** (chicken, rice, fish, beef) using the kitchen counts + spends + bills Hayat already has, and a **rate-jump alert** when a vendor price moves more than a set %.
- Sources: [MarketMan AvT](https://www.marketman.com/page/actual-vs-theoretical-food-cost-report), [opening/closing counts](https://www.marketman.com/blog/beginning-and-ending-inventory), [comparison](https://hackceleration.com/labs/best/restaurant-inventory-recipe-costing-software)

### Restaurant365
- **Who for:** multi-unit groups (5+ sites) wanting accounting + operations in one.
- **Main parts:** restaurant accounting (daily sales journal, AP, bank), inventory and purchasing, recipes, **prep**, scheduling, payroll, AI labour forecast.
- **Stands out:** food cost and labour tied directly to the books.
- **Price:** quote; third-party figures about $250–490 per location per month.
- **Hayat could borrow for free:** a **monthly P&L export** (sales, spends by group, salary, outside costs) as CSV for the accountant, from numbers the owner app already shows.
- Sources: [R365 inventory](https://www.restaurant365.com/inventory/), [Perfect Venue review](https://www.perfectvenue.com/post/restaurant365-review), [Software Advice](https://www.softwareadvice.com/accounting/restaurant365-profile/)

### Tenzo
- **Who for:** multi-site groups that want one analytics view.
- **Main parts:** dashboards over POS, labour, stock, reviews, bookings; ML sales forecast up to 3 weeks; labour targets; prep from forecast.
- **Stands out:**
  - Forecast uses weather, holidays, local events and **your own uploaded event calendar**.
  - **Manager override with approval**, so local knowledge is counted and judged.
  - Prep quantities set from the forecast, not from "last week".
  - Reviews from all sites in one place.
- **Price:** quote.
- **Hayat could borrow for free:** Hayat already has forecast nudges (wedding Sunday, function nearby, strike…) and a nudge track record. Borrow the **prep list from forecast** for more items (rice, fish, gravies), shown on the kitchen screen.
- Sources: [Tenzo forecast](https://www.gotenzo.com/forecast-demand/), [labour help](https://support.gotenzo.com/docs/labour-optimisation/), [review](https://restauranttools.ai/tools/tenzo)

### Nory
- **Who for:** multi-site groups (UK/IE/US); not a POS.
- **Main parts:** forecasting, scheduling, ordering, invoicing, payroll, BI, run by "AI assistants".
- **Stands out:** forecast refreshed every 15 minutes; **ordering assistant** = forecast + recent use + current stock → what to order; invoice PDF updates stock and flags price changes; prime cost (food + labour) live.
- **Price:** quote. Nory itself says single sites often find it too heavy.
- **Hayat could borrow for free:** the **ordering assistant rule** for the supervisor: tomorrow's likely use + safety margin − what is left = order. Hayat's kitchen app already has each part; join them into one "order this" number per item.
- Sources: [Nory product](https://www.nory.ai/product), [Nory inventory](https://www.nory.ai/us/product/inventory), [MakerStack review](https://makerstack.co/reviews/nory-review/)

---

## Feature table

Legend: ✓ = has it · partial = some of it · ✗ = not offered · ? = not clear from public information. "✓" for a paid product often means a paid add-on.

### Table A: POS suites (and Hayat)

| Feature | Petpooja | Restroworks | DotPe / Rista | UrbanPiper | Toast | Square | Lightspeed | **Hayat today** |
|---|---|---|---|---|---|---|---|---|
| Billing / till | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | partial (VMENU is the till; own counter app) |
| Waiter (captain) app | ✓ | ✓ | ✓ | partial | ✓ | ✓ | ✓ | ✓ |
| Kitchen display | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Own online / WhatsApp ordering | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ (menu site → WhatsApp) |
| Swiggy / Zomato order sync | ✓ | ✓ | ✓ | ✓ | partial | partial | partial | ✗ (own riders) |
| Own rider app + live tracking | ? | ? | ? | ? | partial | ✗ | ✗ | ✓ |
| Live sales dashboard | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |
| Sales forecast | ? | ✓ | ? | ? | partial | ✗ | partial | ✓ |
| Prep / production forecast | ? | ✓ | ? | ? | partial | ✗ | ✗ | partial (chicken prep, request hints) |
| Stock counts and wastage | ✓ | ✓ | ✓ | ✓ | partial | partial | ✓ | ✓ (kitchen app) |
| Recipe cost / actual vs theoretical | partial | ✓ | partial | partial | ✓ | ✗ | partial | partial (estimates) |
| Bill / invoice photo reading | ? | ✓ | ? | ? | ✓ | ✗ | ? | ✓ (on-phone reader) |
| Labour scheduling | ✗ | ? | ✗ | ✗ | ✓ | ✓ | partial | ✗ |
| Menu engineering (stars / dogs) | ? | ? | partial | ? | partial | ✗ | ✓ | ✓ |
| Sales by waiter / upsell | partial | ✓ | ✓ | ? | ✓ | ✓ | ✓ | partial |
| Cancellation / fraud watch | partial | partial | partial | ? | partial | partial | partial | ✓ |
| Cash and bank reconciliation | partial | partial | partial | partial | partial | partial | partial | ✓ (bank SMS) |
| Benchmark vs other restaurants | ✗ | ✗ | ✗ | ✗ | ✓ | ✗ | ? | partial (Google busyness, rank) |
| CRM / loyalty | ✓ | ✓ | ✓ | partial | ✓ | ✓ | ✓ | partial (UPI payer names, callers) |
| Reviews / reputation | ✓ | ? | ✓ | ? | ? | ? | ? | partial (QR card, review page) |
| Catering and events desk | ✗ | ? | ✗ | ✗ | ✓ | ✗ | ? | partial (pre-booking detection only) |
| Phone calls / missed calls | partial | ✗ | ✗ | partial (AI phone) | ✗ | ✗ | ✗ | ✓ |
| AI "ask your data" | ✓ | partial | ✓ | partial | ✓ | partial | partial | partial (Ask Gemini) |

### Table B: back office, labour, analytics and platforms (and Hayat)

| Feature | 7shifts | MarketMan | R365 | Tenzo | Nory | Zomato | Swiggy | Google Profile | **Hayat today** |
|---|---|---|---|---|---|---|---|---|---|
| Sales forecast | ✓ | partial | ✓ | ✓ | ✓ | ✗ | ✗ | ✗ | ✓ |
| Forecast uses weather / events / own calendar | partial | ✗ | ? | ✓ | ✓ | ✗ | ✗ | ✗ | ✓ (holidays, exams, nudges) |
| Prep from forecast | ✗ | ✗ | ✓ | ✓ | partial | ✗ | ✗ | ✗ | partial |
| Labour rota vs forecast | ✓ | ✗ | ✓ | partial | ✓ | ✗ | ✗ | ✗ | ✗ |
| Stock, par levels, suggested orders | ✗ | ✓ | ✓ | partial | ✓ | partial | ✗ | ✗ | partial |
| Actual vs theoretical food cost | ✗ | ✓ | ✓ | partial | ✓ | ✗ | ✗ | ✗ | partial |
| Invoice reading + price-change flag | ✗ | ✓ | ✓ | ✗ | ✓ | ✗ | ✗ | ✗ | partial (reads bills; no price alert yet) |
| Accounting / P&L | ✗ | ✗ | ✓ | partial | partial | ✗ | ✗ | ✗ | partial (spends, break-even) |
| Customer funnel (views → orders) | ✗ | ✗ | ✗ | ✗ | ✗ | ✓ | ✓ | partial | partial (link taps counted) |
| Benchmark vs similar restaurants | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✓ | ✗ | partial |
| Reviews in one place | ✗ | ✗ | ✗ | ✓ | ✗ | ✓ (own) | ✓ (own) | ✓ (own) | ✗ |
| Search words people used | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✗ | ✓ | partial (rank tracker, suggestions) |
| Live alerts to phone | ✓ | partial | ✓ | ✓ | ✓ | ✓ | ✓ | partial | ✓ (Telegram, in-app) |

**Where Hayat is already unusual:** missed calls not called back, bank-SMS cash/GPay checks, Google busyness of nearby places, an own forecast that learns from its own misses, and Malayalam/English kitchen app. **Where Hayat is behind:** catering desk, labour rota, reviews in one place, customer list with consent, price-change alerts, and a P&L export.

---

## All sources

- Petpooja: <https://www.petpooja.com/poss/pricing>, <https://www.petpooja.com/us/poss>, <https://www.petpooja.com/ae/poss/pricing>, <https://www.dineopen.com/blog/petpooja-review-2026>, <https://www.getapp.com/all-software/a/petpooja/>
- Restroworks: <https://www.restroworks.com/restaurant-inventory-management-software/>, <https://www.g2.com/products/restroworks-inventory-management/reviews>, <https://restaurantinventorymanagementsoftware.com/solutions/restroworks>
- DotPe / Rista: <https://dotpe.in/landing.html>, <https://dotpe.in/rista-restaurant-management-software.html>, <https://www.capterra.in/software/1073288/Rista>, <https://www.indostra.com/blog/best-restaurant-pos-software-india-2027>
- UrbanPiper: <https://www.urbanpiper.com/in/hub>, <https://play.google.com/store/apps/details?id=com.urbanpiper.satellite_prime&hl=en>, <https://www.g2.com/products/urbanpiper/reviews>
- Zomato: <https://apps.apple.com/in/app/zomato-restaurant-partner/id1515073489>, <https://www.zomato.com/blog/menu-score-how-we-cracked-the-menu-code-and-you-can-too/>, <https://platefulconsulting.com/swiggy-and-zomato-partner-app-dashboard-guide-for-restaurants>
- Swiggy: <https://yourstory.com/2024/07/swiggy-launches-market-intelligence-dashboard-for-restaurants>, <https://blog.swiggy.com/news/swiggy-announces-swiggy-launchpad-with-0-commission-for-new-restaurant-partners/>
- Google Business Profile: <https://agencyanalytics.com/blog/google-business-profile-metrics>, <https://www.sterlingsky.ca/interpret-google-business-profile-performance/>, <https://ranksphere.io/marketing-glossary/google-business-profile-messaging>, <https://maplewebdesign.ca/local-seo/google-business-profile-guide/>
- Toast: <https://pos.toasttab.com/products/catering-and-events>, <https://pos.toasttab.com/news/toast-launches-catering-events-platform>, <https://koronapos.com/blog/toast-pos-overview/>, <https://whichpos.com/toast-pos-review>
- Square: <https://expresso.io/blog/square-for-restaurants-pricing>, <https://www.merchantmaverick.com/reviews/square-for-restaurants-pos-review/>
- Lightspeed: <https://www.lightspeedhq.com/uk/pos/restaurant/advanced-insights/>, <https://www.lightspeedhq.com/news/lightspeed-restaurant-launches-advanced-insights/>
- 7shifts: <https://www.capterra.com/p/123038/7shifts-Restaurant-Scheduling/pricing/>, <https://www.hivedesk.com/7shifts-review>
- MarketMan: <https://www.marketman.com/page/actual-vs-theoretical-food-cost-report>, <https://www.marketman.com/blog/beginning-and-ending-inventory>
- Restaurant365: <https://www.restaurant365.com/inventory/>, <https://www.perfectvenue.com/post/restaurant365-review>
- Tenzo: <https://www.gotenzo.com/forecast-demand/>, <https://support.gotenzo.com/docs/labour-optimisation/>
- Nory: <https://www.nory.ai/product>, <https://www.nory.ai/us/product/inventory>, <https://makerstack.co/reviews/nory-review/>
- Menu engineering background: <https://ahlei.servsafebrands.com/resources-overview/news-and-insights/the-power-of-menu-engineering-part-one>
