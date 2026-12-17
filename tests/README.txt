=============================================================
 HAYAT — THE TESTS
=============================================================

Three suites. All three were green when the counter page and
the captain/waiter login went in.

  counter.test.js   the counter page: the grid stays frozen,
                    Enter adds, the steppers add up, each mode
                    demands what it should, and placing writes
                    exactly one order marked source:"counter".

  login.test.js     the staff door: who each role may open,
                    who the dropdown offers them, what a wrong
                    code does, and that a waiter cannot walk
                    into the orders board.

  rules.test.js     the security rules themselves, against the
                    Firestore emulator. THIS ONE HAS NEVER BEEN
                    RUN - the sandbox it was written in could
                    not download the emulator. Run it before
                    you trust the rules in production.


Running them
------------

  npm i -D playwright firebase firebase-tools @firebase/rules-unit-testing
  npx playwright install chromium

  node tests/counter.test.js
  node tests/login.test.js

For the rules, with firebase.json pointing firestore.rules at
the emulator on port 8085:

  npx firebase emulators:exec --only firestore \
      --project hayat-rules-test "node tests/rules.test.js"

A green run prints ALL GREEN and exits 0, so any of these can
go straight into .github/workflows.

The browser suites serve the repo folder itself on a spare
port, so they test the files as they sit on disk - not a copy.
They never touch Firebase: the store is swapped for a stub, so
nothing reaches the restaurant's database.
=============================================================


The day simulation - something to WATCH
---------------------------------------

Two simulations that replay a real day's bills on the real
staff screens, so you can see the day happen:

  DINING-SIM.bat    the waiters. Phone windows of the captain
                    app (one per waiter) and a wide window with
                    the floor. Each dine-in bill: tap the table,
                    guests, search each dish, Send KOT, add-ons,
                    Due bill, Pay.

  COUNTER-SIM.bat   the cashier. The counter (#/admin/pos).
                    Each counter and delivery bill: Takeaway or
                    Delivery, search each dish, tap its size,
                    Send KOT, then "Pay a bill".

Double-click one. It asks for a date (Enter = yesterday) and
opens the windows. A dark bar on top of each window says in
plain words what is happening, with the restaurant's clock.
At the end the black window prints a summary.

The bills are read from that date's day log (read only).
NOTHING is written to Firebase: the windows run on pretend
stores inside the program (day-sim.js + day-sim-store-stub.js)
and every request to the internet from a window is refused.

From a terminal, with more settings:

  node tests/day-sim.js MODE=dining  DATE=2026-12-04
  node tests/day-sim.js MODE=counter DATE=2026-12-04 SPEED=120

  DATE=YYYY-MM-DD   the day (default yesterday)
  SPEED=60          60 = one restaurant minute per second
  MAX=40            at most this many bills
  FROM=19:30        start at this clock time
  KEEP=20           seconds the windows stay open at the end
  HEADLESS=1        no windows, a quick check (exit 0 = clean)
  MENU=file         counter: use menu-data.js, not the menu the
                    website serves today

Good to know:
- Dining: the menu on the phones is built from that day's own
  dishes, tables are given by hall (most bills have no table
  number), guests are guessed from the bill size, staff codes
  are made up (the real ones are never read).
- Counter: the till shows the website menu. Dishes the website
  does not sell (bottled drinks, fish at market price) are left
  off and listed at the end; delivery bills get a made-up phone
  and address. The till has no bill discount, so the money can
  differ a little from the real day.
=============================================================
