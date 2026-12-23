# Making the Hayat apps work for another restaurant (commercial-grade notes)

23 Dec 2026. Built from the "hard-coded to Hayat" sections of the component inventory (`docs/components/*.md`).
The apps stay built for Hayat; this lists what would have to become a setting, in the order it would pay off.

## What is Hayat-specific today

| Area | Where it lives today | What another restaurant would need |
|---|---|---|
| Identity and brand | `config.js` (name, address, hours, numbers, theme), `index.html` head (title, description, JSON-LD), `kmHead` copy and art in `shop.js`, `assets/art/*`, page titles ("Hayat Rider", "Hayat Kitchen"), `nav.js` | One brand pack: name, short name, logo, colours, header art, taglines per language, social links |
| Location and calendar | Business day cut at 05:00 IST in every app and Worker; Kerala holidays and spans (`HOLI`, `LAB_SPANS` in `owner.html`); Malayalam strings (`lang.js`); news queries and districts (traffic Worker); road routes and the flow point | Time zone + day cut per shop; a locale pack per state (holidays, school / exam calendar, religious seasons); news and traffic settings per area |
| Till (POS) | The shop-PC service reads VMENU's MySQL tables (`svr_*`, `act_*`) and writes `vm_daylog`, `vm_meta`; staff-food rules (`is_staff`, note words) | A POS adapter contract: every till maps to one bill schema (kind, made / paid times, items with KOT time, payments, edits). VMENU is one adapter |
| Menu and dishes | Dish-name rules (sizes, `dbBase`, `sizeOf`, `DBCATS`, `catOf`, `dgType`, `SEA_RE`), search synonyms (`SYN`), section art map (`catArt`), recipes / weights (`csUse`, `recGuess`) | A dish taxonomy file: groups, size words, synonyms, per-plate amounts — editable in the app, with the current rules as the Kerala default |
| Business rules | Pre-booking line (over ₹5,000 + a main dish × 8), staff-food words, slow-spell and alert thresholds, catering weights in the forecast, cash / GPay conventions | A rules document with these numbers and sensible defaults |
| Floor and roles | Table names (`POS_DEF_FLOOR`), halls, KOT stations (main / front), roles list, cleaning areas | Already partly in `settings/floor`, `settings/print`, `crew/_list`, `cleanplan/main`; the defaults in code would come from the same documents |
| Integrations | Worker URLs and allowed origins, phones Worker, Telegram chat, TomTom routes, Busy Board places, WhatsApp number, review / Tripadvisor links, Firebase project in page code (`go.html`, `links.html`, `dbq.html`) | One integrations document per shop; pages read it instead of carrying ids |

## Target shape

1. **One tenant document** (`tenants/{id}/config`) read at start by every page, holding the brand pack, locale pack name, rules, floor,
   integrations and feature flags (catering desk, phones, Around, kitchen app…). `config.js` becomes the default tenant.
2. **Data per tenant**: every collection under `tenants/{id}/…` (or one Firebase project per restaurant, which is simpler to sell and
   to isolate). Strict security rules per tenant — the open rules Hayat chose for itself cannot be sold.
3. **Private data out of Firestore**: phone numbers, customer names, call logs and audio stay in a private store (the phones Worker's
   D1 already does this for Hayat).
4. **POS adapters**: the shop-PC service becomes "adapter + uploader"; the apps only ever read the common bill schema.
5. **Locale packs**: `locale/kerala.json` (holidays by year, school and exam spans, Ramadan / Sabarimala / wedding seasons, language)
   — the forecast's span learning (v691) then works for any region without code changes.
6. **Workers per tenant**: origins, routes, news queries and message texts come from the tenant document.

## Order of work (if it is ever sold)

| Step | Effort | Why first |
|---|---|---|
| Brand pack + integrations document (no more ids in page code) | S | Removes most of the copy-paste work for a second shop |
| Rules document (thresholds, day cut, time zone) | S | Numbers move out of code with Hayat's values as defaults |
| Locale pack for the calendar | M | The forecast depends on it |
| Dish taxonomy file + editor | M | Every dish card and the food-cost cards depend on it |
| Strict rules + sign-in for every page | M | Needed before any second customer |
| POS adapter contract | L | Only needed for a till other than VMENU |
| Tenant paths or one project per shop | L | Last: the biggest change, and one project per shop may be enough |

## What should stay simple

- One page per job (owner, counter, captain, kitchen, cashier, rider, menu) — no app store, no build step.
- Free hosting and free Workers as the default; anything paid stays optional.
- The owner's words, not accounting words, on every card.
