"""Hayat daily insights job (shop PC) - v588.

Runs once a business day, the first time the PC is on after 11:00 (the watchdog starts it, detached, so a slow run never
blocks the service). Reads the day logs the service already wrote to Firestore (vm_daylog/{day}), cached on this PC.
Writes two small documents the owner app shows:

  settings/dish_fc   - plates per dish for the next 7 days. Nixtla statsforecast (AutoETS weekly, CrostonSBA, ADIDA, IMAPA,
                       SeasonalNaive) with the best model per dish picked by cross-validation on the last 2 weeks; dishes that
                       sell 0-3 a day get the intermittent-demand models. If statsforecast is not installed it uses the same
                       idea with built-in code (same-weekday average, SBA) and says engine 'builtin'.
  settings/risk_daily - an unusual-activity score per waiter / cashier per day from removals (voids) after the KOT, removals
                       after the bill was printed, discounts, vanished bills and their value, each per bill. PyOD ECOD
                       (parameter-free) over the last 60 days; fallback = robust z-scores (median / MAD). The top reasons are
                       written in plain words. A high score means "look at it", never "fraud".

Read only on VMENU (it does not touch VMENU at all); writes only those two Firestore documents and logs/insights*.

  python insights_job.py run      run now (still once a business day unless --force)
  python insights_job.py run --force
  python insights_job.py install  install statsforecast + pyod into the service's .venv (the job also tries once a day)
"""
from __future__ import annotations

import datetime as dt
import json
import math
import re
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
LOG = HERE / "logs"
CACHE = LOG / "insights_cache"
STAMP = LOG / "insights.stamp"
PIPSTAMP = LOG / "insights_pip.stamp"
DAYS_BACK = 120
LOG.mkdir(exist_ok=True)
CACHE.mkdir(exist_ok=True)


def log(*a):
    line = dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S") + " " + " ".join(str(x) for x in a)
    try:
        with open(LOG / "insights.log", "a", encoding="utf-8") as f:
            f.write(line + "\n")
    except OSError:
        pass
    print(line)


def biz_today(now=None):
    now = now or dt.datetime.now()
    return (now - dt.timedelta(hours=5)).date()


# ---------------- data ----------------
def fs_client():
    sys.path.insert(0, str(HERE))
    import vmenu_sync as VS
    import daylog as DL
    cfg = VS.load_config(HERE / "config.ini")
    return DL.firestore(cfg)


def load_days(db, today):
    """{day: records} for the last DAYS_BACK finished days + today; cached, the last 3 days always re-read"""
    out = {}
    for k in range(DAYS_BACK, -1, -1):
        d = (today - dt.timedelta(days=k)).isoformat()
        p = CACHE / f"{d}.json"
        if k > 3 and p.exists():
            try:
                out[d] = json.loads(p.read_text(encoding="utf-8"))
                continue
            except Exception:
                pass
        try:
            sn = db.collection("vm_daylog").document(d).get()
            recs = (sn.to_dict() or {}).get("records") or {} if sn.exists else {}
        except Exception as e:
            log("read", d, "failed", e)
            continue
        slim = {}
        for key, r in recs.items():
            slim[key] = {f: r.get(f) for f in ("status", "kind", "total", "paid", "discount", "waiter", "cashier", "dueAt",
                                               "createdAt", "remarks")}
            slim[key]["items"] = [{"n": i.get("n"), "q": i.get("q"), "a": i.get("a")} for i in (r.get("items") or [])]
            slim[key]["edits"] = [{f: e.get(f) for f in ("at", "price", "item", "from", "to", "by", "reason", "void")}
                                  for e in (r.get("edits") or [])]
        out[d] = slim
        try:
            p.write_text(json.dumps(slim), encoding="utf-8")
        except OSError:
            pass
    return out


STAFF_WORDS = re.compile(r"\bstaff\b", re.I)


def is_customer(r):
    if r.get("status") not in ("settled", "open", "due"):
        return False
    tot = float(r.get("paid") or r.get("total") or 0)
    if tot <= 0:
        return False
    if STAFF_WORDS.search(str(r.get("remarks") or "")):
        return False
    return True


SEA = re.compile(r"(KING ?FISH|POMFRET|AVOLI|NEYMEEN|SEER|FISH|PRAWN|CHEMMEEN|KOONTHAL|SQUID|CRAB|NJANDU)", re.I)


def dish_name(n):
    n = re.sub(r"\s+", " ", str(n or "").strip().upper())
    if SEA.search(n):
        n = re.sub(r"\s+\d{3,4}$", "", n)          # seafood priced by the piece: 'KING FISH 450' = KING FISH
    return n


# ---------------- 1. dish forecast ----------------
def dish_series(days, today):
    """open days (with customer bills) before today -> {dish: [qty per open day]}"""
    open_days = [d for d in sorted(days) if d < today.isoformat() and any(is_customer(r) for r in days[d].values())]
    S = {}
    for i, d in enumerate(open_days):
        for r in days[d].values():
            if not is_customer(r):
                continue
            for it in r.get("items") or []:
                q = float(it.get("q") or 0)
                if q <= 0 or not it.get("n"):
                    continue
                n = dish_name(it["n"])
                S.setdefault(n, [0.0] * len(open_days))[i] += q
    return open_days, S


def pick_dishes(open_days, S):
    n = len(open_days)
    last28 = {k: sum(v[-28:]) for k, v in S.items()}
    sold56 = {k: sum(1 for x in v[-56:] if x > 0) for k, v in S.items()}
    top = sorted(last28, key=lambda k: -last28[k])[:70]
    rare = [k for k in sorted(S, key=lambda k: -sold56[k]) if k not in top and sold56[k] >= 5][:40]
    return [k for k in top + rare if last28[k] > 0 or sold56[k] >= 5]


def builtin_forecast(y, wd, h_wd):
    """y = history (open days), wd = weekday of each, h_wd = weekdays to forecast. returns (forecast, model, mae)"""
    def same_wd(hist, hwd, w):
        out = []
        for d in w:
            v = [hist[i] for i in range(len(hist) - 1, -1, -1) if hwd[i] == d][:4]
            out.append(sum(v) / len(v) if v else (sum(hist[-14:]) / max(1, len(hist[-14:]))))
        return out

    def sba(hist, steps, a=0.1):
        z = p = None
        q = 1
        for x in hist:
            if x > 0:
                z = x if z is None else z + a * (x - z)
                p = q if p is None else p + a * (q - p)
                q = 1
            else:
                q += 1
        v = 0.0 if z is None else (1 - a / 2) * z / p
        return [v] * steps

    def wd_level(hist, hwd, w):
        """weekday shape over 8 weeks x level of the last 14 days (steady sellers)"""
        h56, w56 = hist[-56:], hwd[-56:]
        m = sum(h56) / max(1, len(h56))
        shape = {}
        for d in set(w56):
            v = [x for x, k in zip(h56, w56) if k == d]
            shape[d] = (sum(v) / len(v)) / m if m and v else 1.0
        lvl = sum(hist[-14:]) / max(1, len(hist[-14:]))
        return [lvl * shape.get(d, 1.0) for d in w]

    steady = sum(1 for x in y[-28:] if x > 0) >= 21 and sum(y[-28:]) / max(1, len(y[-28:])) >= 3
    models = {"SeasonalAvg": lambda hist, hwd, w: same_wd(hist, hwd, w), "WeekdayLevel": wd_level}
    if not steady:
        models["SBA"] = lambda hist, hwd, w: sba(hist, len(w))
    best, bm = None, None
    if len(y) > 28:
        for name, f in models.items():
            err = []
            for cut in (len(y) - 14, len(y) - 7):
                pr = f(y[:cut], wd[:cut], wd[cut:cut + 7])
                err += [abs(a - b) for a, b in zip(pr, y[cut:cut + 7])]
            m = sum(err) / len(err)
            if bm is None or m < bm:
                best, bm = name, m
    best = best or "SeasonalAvg"
    return models[best](y, wd, h_wd), best, bm


def forecast_dishes(days, today):
    open_days, S = dish_series(days, today)
    if len(open_days) < 21:
        return {"err": f"only {len(open_days)} open days of history"}
    dishes = pick_dishes(open_days, S)
    ahead = [(today + dt.timedelta(days=k)) for k in range(7)]
    wd = [dt.date.fromisoformat(d).weekday() for d in open_days]
    h_wd = [d.weekday() for d in ahead]
    res, engine, err = {}, "builtin", ""
    try:
        import pandas as pd
        from statsforecast import StatsForecast
        from statsforecast.models import AutoETS, CrostonSBA, ADIDA, IMAPA, SeasonalNaive
        rows = []
        # statsforecast wants a regular calendar: use open-day index as a daily series (closed days are rare and skipped)
        base = dt.date(2020, 1, 1)
        for k in dishes:
            for i, v in enumerate(S[k]):
                rows.append((k, base + dt.timedelta(days=i), v))
        df = pd.DataFrame(rows, columns=["unique_id", "ds", "y"])
        df["ds"] = pd.to_datetime(df["ds"])
        # keep weekdays aligned: start index on the same weekday as the first open day
        shift = (dt.date.fromisoformat(open_days[0]).weekday() - base.weekday()) % 7
        df["ds"] = df["ds"] + pd.Timedelta(days=shift)
        models = [AutoETS(season_length=7), CrostonSBA(), ADIDA(), IMAPA(), SeasonalNaive(season_length=7)]
        sf = StatsForecast(models=models, freq="D", n_jobs=1)
        cv = sf.cross_validation(df=df, h=7, n_windows=2, step_size=7)
        names = [m.__class__.__name__ if not hasattr(m, "alias") else m.alias for m in models]
        mae = {}
        for k, g in cv.groupby("unique_id"):
            mae[k] = {n: float((g[n] - g["y"]).abs().mean()) for n in names if n in g}
        fc = sf.forecast(df=df, h=7)
        fc = fc.reset_index() if "unique_id" not in fc.columns else fc
        for k, g in fc.groupby("unique_id"):
            m = mae.get(k) or {}
            best = min(m, key=m.get) if m else "AutoETS"
            vals = [max(0.0, float(x)) for x in g[best].tolist()][:7]
            res[k] = {"f": [round(v, 1) for v in vals], "m": best, "mae": round(m.get(best, 0), 2)}
        engine = "statsforecast"
    except Exception as e:
        err = f"{type(e).__name__}: {e}"[:300]
        res = {}
    if not res:
        for k in dishes:
            f, m, e = builtin_forecast(S[k], wd, h_wd)
            res[k] = {"f": [round(max(0.0, v), 1) for v in f], "m": m, "mae": round(e, 2) if e is not None else None}
    for k in res:
        res[k]["avg"] = round(sum(S[k][-28:]) / min(28, len(open_days)), 1)
        res[k]["sold"] = sum(1 for x in S[k][-28:] if x > 0)
    return {"at": dt.datetime.now().isoformat(timespec="seconds"), "engine": engine, "err": err,
            "days": [d.isoformat() for d in ahead], "hist": len(open_days), "items": res, "v": 1}


# ---------------- 2. unusual activity ----------------
def person_days(days, today, back=60):
    rows = []
    for d in sorted(days):
        if d >= today.isoformat() or d < (today - dt.timedelta(days=back)).isoformat():
            continue
        P = {}
        def g(name):
            name = (name or "").strip()
            if not name:
                return None
            return P.setdefault(name, {"bills": 0, "sales": 0.0, "rem_n": 0, "rem_v": 0.0, "rem_after": 0, "disc_v": 0.0,
                                       "gone_n": 0, "gone_v": 0.0})
        for r in days[d].values():
            w = g(r.get("waiter")) or g(r.get("cashier"))
            tot = float(r.get("paid") or r.get("total") or 0)
            if r.get("status") == "gone":
                if w:
                    w["gone_n"] += 1
                    w["gone_v"] += float(r.get("total") or 0) or sum(float(i.get("a") or 0) for i in (r.get("items") or []))
                continue
            if not is_customer(r):
                continue
            if w:
                w["bills"] += 1
                w["sales"] += tot
            c = g(r.get("cashier"))
            disc = float(r.get("discount") or 0)
            if disc > 0 and (c or w):
                (c or w)["disc_v"] += disc
            for e in r.get("edits") or []:
                try:
                    lost = (float(e.get("from") or 0) - float(e.get("to") or 0)) * float(e.get("price") or 0)
                except ValueError:
                    lost = 0
                if lost <= 0 and not e.get("void"):
                    continue
                who = g(e.get("by")) or w
                if not who:
                    continue
                who["rem_n"] += 1
                who["rem_v"] += max(0.0, lost)
                if r.get("dueAt") and str(e.get("at") or "") > str(r.get("dueAt")):
                    who["rem_after"] += 1
        for name, f in P.items():
            if f["bills"] + f["gone_n"] + f["rem_n"] == 0:
                continue
            b = max(1, f["bills"])
            feat = {"rem_per_bill": f["rem_n"] / b, "rem_value_pct": f["rem_v"] / max(1.0, f["sales"]) * 100,
                    "rem_after_print": f["rem_after"], "disc_pct": f["disc_v"] / max(1.0, f["sales"]) * 100,
                    "gone_bills": f["gone_n"], "gone_value": f["gone_v"]}
            rows.append({"d": d, "p": name, "raw": f, "x": feat})
    return rows


WHY = {"rem_per_bill": "removals per bill", "rem_value_pct": "value removed (% of sales)", "rem_after_print": "removals after the bill was printed",
       "disc_pct": "discounts (% of sales)", "gone_bills": "bills that vanished", "gone_value": "value of vanished bills"}


def score_risk(days, today):
    rows = person_days(days, today)
    if len(rows) < 30:
        return {"err": f"only {len(rows)} person-days"}
    keys = list(WHY)
    X = [[r["x"][k] for k in keys] for r in rows]
    med = [sorted(c)[len(c) // 2] for c in zip(*X)]
    mad = []
    for j, c in enumerate(zip(*X)):
        dev = sorted(abs(v - med[j]) for v in c)
        mad.append(dev[len(dev) // 2] * 1.4826 or (sum(dev) / len(dev)) or 1.0)
    Z = [[(x[j] - med[j]) / mad[j] for j in range(len(keys))] for x in X]
    engine, err = "builtin", ""
    try:
        from pyod.models.ecod import ECOD
        m = ECOD()
        m.fit(X)
        sc = list(m.decision_scores_)
        engine = "pyod-ecod"
    except Exception as e:
        err = f"{type(e).__name__}: {e}"[:300]
        sc = [sum(max(0.0, z) for z in zz) for zz in Z]
    srt = sorted(sc)
    out = {}
    for r, s, zz in zip(rows, sc, Z):
        pct = round(100 * sum(1 for v in srt if v <= s) / len(srt))
        why = [f"{WHY[k]} {r['x'][k]:.1f}" if isinstance(r['x'][k], float) else f"{WHY[k]} {r['x'][k]}"
               for k, z in sorted(zip(keys, zz), key=lambda t: -t[1]) if z >= 2][:3]
        out.setdefault(r["d"], {})[r["p"]] = {"pct": pct, "why": why, "bills": r["raw"]["bills"],
                                              "rem": r["raw"]["rem_n"], "remv": round(r["raw"]["rem_v"]), "after": r["raw"]["rem_after"],
                                              "disc": round(r["raw"]["disc_v"]), "gone": r["raw"]["gone_n"], "gonev": round(r["raw"]["gone_v"])}
    keep = sorted(out)[-30:]
    return {"at": dt.datetime.now().isoformat(timespec="seconds"), "engine": engine, "err": err, "n": len(rows),
            "days": {d: out[d] for d in keep}, "v": 1}


# ---------------- install + run ----------------
PKGS = ["statsforecast", "pyod"]


def have_pkgs():
    try:
        import statsforecast  # noqa: F401
        import pyod  # noqa: F401
        return True
    except Exception:
        return False


def install(force=False):
    if have_pkgs():
        return True
    if not force and PIPSTAMP.exists() and time.time() - PIPSTAMP.stat().st_mtime < 86400:
        return False
    PIPSTAMP.write_text(dt.datetime.now().isoformat())
    log("installing", PKGS)
    try:
        r = subprocess.run([sys.executable, "-m", "pip", "install", "-q", *PKGS], capture_output=True, text=True, timeout=1800)
        log("pip exit", r.returncode, (r.stderr or "")[-400:])
    except Exception as e:
        log("pip failed", e)
    return have_pkgs()


def run(force=False):
    today = biz_today()
    if not force and STAMP.exists() and STAMP.read_text().strip() == today.isoformat():
        return "already ran today"
    if not force and dt.datetime.now().hour < 11 and dt.datetime.now().hour >= 5:
        return "waits for 11:00"
    STAMP.write_text(today.isoformat())
    install()
    db = fs_client()
    t0 = time.time()
    days = load_days(db, today)
    log("days loaded", len(days), f"{time.time() - t0:.0f}s")
    fc = forecast_dishes(days, today)
    rk = score_risk(days, today)
    db.collection("settings").document("dish_fc").set(fc)
    db.collection("settings").document("risk_daily").set(rk)
    msg = f"dish_fc {fc.get('engine')} {len(fc.get('items') or {})} dishes {fc.get('err') or ''} · risk {rk.get('engine')} {rk.get('n')} rows {rk.get('err') or ''}"
    log("done", msg, f"{time.time() - t0:.0f}s")
    return msg


if __name__ == "__main__":
    cmd = sys.argv[1] if len(sys.argv) > 1 else "run"
    try:
        if cmd == "install":
            print(install(force=True))
        else:
            print(run(force="--force" in sys.argv))
    except Exception as e:
        log("FAILED", type(e).__name__, e)
        raise
