# Handover: Hayat menu cloud master

Start here if you are the session that now owns the owner app (owner.html). Read CLAUDE.md too (collections, conventions, every release since v1).

## Working rules (from Majid)
- Hobby repo: commit straight to `main`, no PR. Bump `CACHE` in `sw.js` and `BOARD` in owner.html, add a `## vNNN` entry at the end of CLAUDE.md for every release.
- Check the deployed file, not just the version: after a push, confirm the Pages build (`gh api repos/personal-majid/hayat-menu/pages/builds/latest`) and that the new code is in the served owner.html.
- Live Firestore (project `h-menu`) may be read freely. Never change or delete order / sales data (`orders`, `vm_daylog`, `vm_meta`). New writes only for config docs a feature needs.
- Replies to Majid: short, tables and bullets, ✓ / ✗.

## What v426 changed (15 Dec 2026)
| Area | What |
|---|---|
| Sales top card | `cmpStrip()` chips: last 4 / 8 same weekdays, similar days, last 28 days, estimate... by now. Choice in localStorage `hayat-cmpsel` (CMPSEL). Days used are listed. |
| Sales order | Sales by hour → running total → Big bills → trend now → Sales trend (`owner-ux.js` FIX map). |
| Dishes page | `itemsPage()`: sub-tabs Day · Analyse · By channel · Menu profit · Big bills · Merge & costs, one shared range row. |
| Top dishes | Pareto strip instead of the pie; sizes merged / each size chips. |
| Dish names | `dishName()` keeps the trimmed raw name, so "KING FISH 450" rows no longer split. |

## Data model added
| Where | Shape | Written by |
|---|---|---|
| `settings/dish_merge` | `{g:{"Group name":["BASE NAME",...]}, at, by}` (whole doc set each save) | Merge & costs → merge sheet |
| `settings/costing.full` | `{ "DISH FAMILY": cost per full plate ₹ }` (setDoc merge; empty → deleteField) | Merge & costs → cost table |

Base names come from `dmBase(n)`: strips size words (quarter / half / full / glued MASALAHALF), a trailing 3-4 digit price (KING FISH 450), a 2-digit price on drinks (PEPSI 20), and fixes spellings (ALFHAM → ALFAHAM).

localStorage keys: `hayat-itab` (sub-tab), `hayat-rg` (range + from/to), `hayat-dl` (Analyse: level, picks, ₹/plates, sort), `hayat-bb` (big-bill threshold), `hayat-tpm` (Top dishes merged), `hayat-cmpsel`.

## Algorithms (all in the v426 block before `let unsub=null;` in owner.html)
- Channels: DL dine before 16:00, DD dine after, CO counter, DE delivery. Channel index = dish share in that channel ÷ shop share. Best / worst lists with action lines.
- Menu profit: Kasavana-Smith menu engineering. Popular if plates ≥ 0.7 ÷ N of all plates; profitable if margin ≥ weighted average margin. Stars / Plowhorses / Puzzles / Dogs, plus "profitable but slow".
- Big bills: threshold ₹1,500 / 2,000 / 3,000 / top 10%. Dish lift (share in big ÷ share in all), near-big bills, half→full size-up, companion gaps (what big tables add that others skip). Drinks never act as anchors; tips need ≥ 0.5 missed bills a day.

## Live data facts (28 days to 15 Dec)
- 2,956 bills, median ₹424, top 10% ≥ ₹1,195, ₹2,000+ about 3 a day.
- 302 raw dish names before merging.
- 156 days in `vm_meta/days` (13 Jul to 15 Dec 2026).

## Open items
1. Material costs: most are still recipe estimates. Majid can type real costs in Dishes → Merge & costs; Menu profit gets better as he does.
2. No merge groups saved yet. Suggested groups show on the Merge page; one tap saves them.
3. Miya Miya place id may point at another branch (from v424, unconfirmed).
4. Live service view not re-tested with an open day in this release (harness used past days and today so far).

## How to test
Quick check in the repo itself (added by the cloud master setup, see tools/CLOUD.txt): `node tools/harness/smoke.js --wide` (live data, read only, screenshots).

Deeper v426 checks:
The harness is outside the repo, kept in the project folder `/mnt/project-files/hayat-menu-harness/` (not public). It serves the repo, swaps auth for a stub, reads live Firestore over REST (cached on disk), and drops every write but records it in `window.__W`.

```
mkdir -p /home/claude/harness/cache && cp /mnt/project-files/hayat-menu-harness/* /home/claude/harness/
cd /home/claude/harness && npm install
node server.mjs /home/claude/hayat-menu 8811 > server.log 2>&1 &
node t-pro.mjs 390        # every Dishes sub-page, phone width (add a range key, e.g. all)
node t-pro.mjs 1440
node t-flow.mjs 390       # 19 taps: yardstick chips, range, lookup, merge + cost writes
node t-survey.mjs 390     # every tab, page / card errors, overflow
node t-past.mjs 390       # past day, dark theme, simple view
```
Paths inside the scripts assume `/home/claude/harness` and `/home/claude/hayat-menu`. Chromium comes from `@sparticuz/chromium` (Playwright's own download is blocked here). The "top pill follows" check in t-flow fails on its regex only; the pill is right.
