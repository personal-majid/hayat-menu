#!/usr/bin/env python3
"""
Watch ONE spend being saved in VMENU. Read-only: never writes to VMENU.

Why: before the app writes a cashier's spend into VMENU, we must copy exactly
what VMENU itself does when the cashier saves a spend - every table, every row,
every column. This tool takes a picture of every table, waits while the cashier
saves a spend in VMENU, takes a second picture and lists every row that appeared
or changed. Result: probe_spend.txt next to this file, and a copy in Firestore
(svc_result/probe-spend-<time>) so it can be read from the owner side.

    probe-spend.bat            picture -> wait for a key -> compare
    probe-spend.bat after      compare against the picture taken earlier
                               (if the window was closed in between)

Best moment: enter a REAL spend (for example the missing 1 Dec spends, under
the date 1 Dec) while no bills are being made, so nothing else is mixed in.
"""
from __future__ import annotations

import datetime as dt
import decimal
import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
SNAP = HERE / "probe_spend_snapshot.json"
OUT = HERE / "probe_spend.txt"


def cell(x):
    if isinstance(x, (dt.datetime, dt.date, dt.time)):
        return str(x)
    if isinstance(x, decimal.Decimal):
        return str(x)
    if isinstance(x, (bytes, bytearray)):
        return "<%d bytes>" % len(x)
    return x


def picture(q):
    tabs = [list(r.values())[0] for r in q("SHOW TABLES")]
    pic = {"at": dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S"), "t": {}}
    for t in tabs:
        try:
            cols = q(f"SHOW COLUMNS FROM `{t}`")
            pk = [c["Field"] for c in cols if c.get("Key") == "PRI"]
            ipk = pk[0] if len(pk) == 1 and "int" in str([c for c in cols if c["Field"] == pk[0]][0]["Type"]).lower() else None
            ts = [c["Field"] for c in cols if "timestamp" in str(c["Type"]).lower() or "datetime" in str(c["Type"]).lower()]
            e = {"n": q(f"SELECT COUNT(*) AS n FROM `{t}`")[0]["n"], "pk": ipk, "ts": ts, "mx": None, "tmx": {}}
            if ipk:
                e["mx"] = q(f"SELECT MAX(`{ipk}`) AS m FROM `{t}`")[0]["m"]
            for c in ts:
                v = q(f"SELECT MAX(`{c}`) AS m FROM `{t}`")[0]["m"]
                e["tmx"][c] = str(v) if v is not None else None
            pic["t"][t] = e
        except Exception as ex:
            pic["t"][t] = {"err": str(ex)[:200]}
    return pic


def compare(q, old):
    out = []
    say = out.append
    now = dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    say(f"VMENU spend watch   before {old['at']}   after {now}")
    say("Every table where a row appeared, changed or went away between the two pictures.")
    say("=" * 100)
    found = 0
    for t, e in sorted(old["t"].items()):
        if "err" in e:
            continue
        try:
            n = q(f"SELECT COUNT(*) AS n FROM `{t}`")[0]["n"]
            new, chg = [], []
            if e.get("pk") is not None:
                new = q(f"SELECT * FROM `{t}` WHERE `{e['pk']}` > %s ORDER BY `{e['pk']}` LIMIT 300", (e["mx"] or 0,))
            for c in e.get("ts") or []:
                was = e["tmx"].get(c)
                if not was:
                    continue
                rows = q(f"SELECT * FROM `{t}` WHERE `{c}` > %s LIMIT 300", (was,))
                for r in rows:
                    if e.get("pk") is not None and (r.get(e["pk"]) or 0) > (e["mx"] or 0):
                        continue          # already listed as new
                    if r not in chg:
                        chg.append(r)
            if not new and not chg and n == e["n"]:
                continue
            found += 1
            say("")
            say(f"TABLE {t}   rows {e['n']} -> {n}   new {len(new)}   changed {len(chg)}")
            for label, rows in (("NEW", new), ("CHANGED", chg)):
                for r in rows:
                    say(f"  {label}: " + " | ".join(f"{k}={cell(v)}" for k, v in r.items()))
            if n < e["n"] + len(new):
                say(f"  GONE: {e['n'] + len(new) - n} row(s) were deleted")
        except Exception as ex:
            say(f"TABLE {t}: could not compare ({str(ex)[:150]})")
    say("")
    say(f"{found} table(s) touched.")
    return "\n".join(out)


def main(argv):
    import daylog as D
    cfg = D.VS.load_config(HERE / "config.ini")
    src = D.VS.Source(cfg)
    q = src.q
    if len(argv) > 1 and argv[1] == "after":
        if not SNAP.exists():
            print("No earlier picture. Run probe-spend.bat without 'after' first.")
            return 1
        old = json.loads(SNAP.read_text(encoding="utf-8"))
    else:
        print("Taking a picture of every VMENU table (read-only)... about a minute.")
        old = picture(q)
        SNAP.write_text(json.dumps(old, default=str), encoding="utf-8")
        print("")
        print("Picture taken at", old["at"])
        print("NOW: in VMENU, save ONE spend the normal way (for example the 1 Dec spends,")
        print("under the date 1 Dec). Then come back to this window and press Enter.")
        print("(If you close this window, run:  probe-spend.bat after )")
        input()
        src = D.VS.Source(cfg)      # fresh connection: an old one may still see the first picture
        q = src.q
    text = compare(q, old)
    OUT.write_text(text, encoding="utf-8")
    print(text[-3000:])
    print("")
    print("Saved:", OUT)
    try:
        db = D.firestore(cfg)
        if db is not None:
            sid = "probe-spend-" + dt.datetime.now().strftime("%Y%m%d-%H%M%S")
            db.collection("svc_result").document(sid).set({"id": sid, "ok": True, "kind": "probe-spend",
                                                           "text": text[:900000], "at": dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S")}, timeout=30)
            print("Copy sent for checking:", sid)
    except Exception as ex:
        print("Could not send the copy (the file above is enough):", ex)
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
