# Owner app overhaul — plan and progress (23–24 Dec 2026)

Owner of this work: the cloud session started 23 Dec 08:10 IST. Times are IST.
A scheduled check-in runs every 5 hours (first 11:16 IST) while Majid is away: it reads this file and the last push,
finishes any half-done batch, then continues. It is deleted as soon as Majid sends any message.

Rules for every batch: test at 390 px and 1440 px with the harness on the LOCAL COPY of the data
(`HARNESS_OFFLINE=1`, `HARNESS_CACHE=<scratchpad>/db`: only today's day log is re-read, so the Firestore free plan is safe),
0 card errors, 0 page errors, no sideways scroll; bump `sw.js` CACHE + `owner.html` BOARD; `## vNNN` note in CLAUDE.md;
`git add` named files only; push to main; curl the live file and grep the change.

## Batch plan

| # | When (IST) | What | Status |
|---|---|---|---|
| B1 | 23 Dec 08:10–10:00 | Local copy of the database for tests and replays · find and restore the missing forecast · this plan | shipped v684 |
| B2 | 23 Dec 10:00–14:00 | Component inventory: every app, page, card, fold, sheet → `docs/components/` | |
| B3 | 23 Dec 10:00–14:00 (parallel) | Market research + new business avenues + ranked roadmap → `docs/research/` | |
| B4 | 23 Dec 09:00–10:30 (moved up) | Owner overhaul 1: "Needs you" — real-time problems up front + connection health | shipped v685 |
| B5 | 23 Dec 17:00–20:00 | Owner overhaul 2: one card design (number → verdict → chart → details), calm colours, caching / fewer reads | |
| B6 | 23 Dec 20:00–23:00 | Owner overhaul 3: simplify by real use (fold what is never used, keep what is used most), other apps' clear UI fixes | |
| B7 | 23 Dec 23:00 – 24 Dec 02:00 | Algorithms: replay every detector / forecast touched on ALL days; free social/engagement items | |
| B8 | 24 Dec 02:00–06:00 | Config-driven notes for other restaurants, finish docs, final summary | |

Plan re-checks: 11:16, 16:16, 21:16, 02:16 IST (with the scheduled check-in).

## Log

### B1 — shipped v684 (23 Dec)
- **Local copy of the database** (Majid: "keep a local copy of db so you don't exhaust the free plan"): every collection the owner
  app and the analysis use was read ONCE (634 document reads) into the session scratchpad (never the repo). The test server got an
  offline mode (`HARNESS_OFFLINE=1`): cached documents never expire, only today's day log and the shop-PC health record are re-read,
  at most every 10 min, and each run prints how many Firestore reads it made.
- **The missing forecast.** Found with the usage records (`owner_ux`) and the git history:
  - No forecast card was deleted from the code. They were moved behind folds:
    - v584 (20 Dec) put the "how today ends / Tomorrow / Forecast check / Days like today" card 9th of 16 inside the shut
      "More sales cards" fold; the 🔒 Forecast check was only a hidden tab of it.
    - "Next 7 days" lived only on Insights › Patterns, behind "⋯ more" since v470 (17 Dec).
    - "Tomorrow's dishes" sat in the shut "More live details" fold.
  - Usage shows the effect: the outlook card had screen time every day until 17 Dec and none after.
  - Fix: one **🔮 Forecasts** fold on Live and Sales, in both card orders and on every day, shut by default (remembered).
    Its title carries the numbers ("today ~₹… · tomorrow ~₹…", on a past day "said … · real …"), so even shut it shows them.
    Inside: how today ends / Tomorrow / Days like today, the 🔒 locked morning + 5 PM forecast check, Next 7 days, Tomorrow's dishes.
  - Side fix: the outlook's tab buttons and their card are one block now (card ordering had pushed the tabs to the bottom).
  - Side fix: the locked morning / 5 PM forecasts and the hourly forecast log are now saved on every Live / Sales visit
    (they only saved when someone opened the 🔒 tab — the open TODO from v587).
- Tested: simulated live evening (22 Dec), past day, morning before the first bill; current and old card order; 390 + 1440 px;
  0 card errors, 0 page errors, no sideways scroll.

### B4 — shipped v685 (23 Dec, done early while the helpers write B2/B3)
- **Sales** now starts with one line: "⚠ n need you · first problem · 🔌 what is not connected" (or "✓ Nothing waiting · all connected"); tap = Live.
- **🔌 Connections** (top of Live's "Needs you", tap for the list): shop PC heartbeat, bills feed, shop phones, Telegram, road traffic, news, Busy Board — green / amber / red / grey.
- **Needs you** also shows: quiet shop phones, missed calls not called back, payment gaps to match (today + yesterday), and a slow spell.
- **Slow spell** was replayed on every past day before shipping. A "slow last hour" alert was noise (fired 3.5 times a day and predicted
  the next hour no better than chance), so it ships as "slow for 2 hours at half the usual", which does carry on into the next hour
  about half the time (vs about a third for any hour).
- Tested on a copy of an evening as it stood at 7:05 pm (later bills removed), current and old card order, 390 + 1440 px.

## Next
B2 + B3 are running in parallel (helpers). Then B5: card design + caching.
