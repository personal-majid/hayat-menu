#!/usr/bin/env python3
"""
The shop PC looks after itself.

Every 5 minutes (Task Scheduler, SYSTEM, from boot):
  1. every Hayat task must exist - a missing one is re-created;
  2. every task must be alive - a stale log or a stopped agent is restarted;
  3. once an hour the last 14 days are checked against Firebase and any day
     that differs is rebuilt from VMENU (daylog.py sync);
  4. a health note goes to Firebase (vm_meta/health) so the owner board can
     show "shop PC ok" from anywhere.

    python watchdog.py           one round (what the task runs)
    python watchdog.py status    print the health note, change nothing
"""
from __future__ import annotations

import datetime as dt
import json
import re
import logging
import logging.handlers
import os
import platform
import socket
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
PYW = HERE / ".venv" / "Scripts" / "pythonw.exe"
PY = HERE / ".venv" / "Scripts" / "python.exe"
LOG = logging.getLogger("watchdog")

# name -> (script, args, schedule, every, log file, max quiet minutes)
TASKS = {
    "Hayat Day Log":    ("daylog.py",     "tick", "MINUTE",  1,  "logs/daylog.log",     4),
    "Hayat VMENU Sync": ("vmenu_sync.py", "tick", "MINUTE",  2,  "logs/vmenu_sync.log", 8),
    "Hayat Publish":    ("publish.py",    "",     "MINUTE",  10, "logs/publish.log",    35),
    "Hayat Print Agent":("print_agent.py","run",  "ONSTART", 0,  None,                  0),
    "Hayat Watchdog":   ("watchdog.py",   "",     "MINUTE",  5,  "logs/watchdog.log",   0),
}


def sch(*args, timeout=60):
    r = subprocess.run(["schtasks", *args], capture_output=True, text=True, timeout=timeout)
    return r.returncode, (r.stdout or "") + (r.stderr or "")


def task_state(name):
    """(exists, status text) from schtasks."""
    rc, out = sch("/Query", "/TN", name, "/FO", "CSV", "/NH")
    if rc != 0:
        return False, ""
    line = [l for l in out.splitlines() if l.strip()]
    if not line:
        return True, ""
    cols = [c.strip('"') for c in line[-1].split('","')]
    return True, (cols[2] if len(cols) >= 3 else "")


def create_task(name, script, args, schedule, every):
    tr = f'"{PYW}" "{HERE / script}"' + (f" {args}" if args else "")
    cmd = ["/Create", "/F", "/TN", name, "/SC", schedule, "/RU", "SYSTEM", "/RL", "HIGHEST", "/TR", tr]
    if schedule == "MINUTE":
        cmd += ["/MO", str(every)]
    rc, out = sch(*cmd)
    return rc == 0, out.strip()


def log_age_min(rel):
    if not rel:
        return None
    p = HERE / rel
    if not p.exists():
        return None
    return (dt.datetime.now() - dt.datetime.fromtimestamp(p.stat().st_mtime)).total_seconds() / 60


def last_line(rel):
    if not rel:
        return ""
    p = HERE / rel
    if not p.exists():
        return ""
    try:
        with p.open("rb") as f:
            f.seek(0, 2)
            n = f.tell()
            f.seek(max(0, n - 4000))
            lines = f.read().decode("utf-8", "replace").strip().splitlines()
        return lines[-1] if lines else ""
    except Exception:
        return ""


def has_publish_token():
    try:
        import configparser
        c = configparser.ConfigParser(inline_comment_prefixes=(";", "#"))
        c.read(HERE / "config.ini", encoding="utf-8")
        return bool(c.get("publish", "token", fallback="").strip())
    except Exception:
        return False


# ---------------------------------------------------------------- self-update (v498)
# The shop PC keeps its own service files current, so a fix reaches it while nobody is there.
# Once an hour (or when the owner side asks) it reads update.json from the Hayat website:
#   {"v": 498, "files": {"daylog.py": "<sha256>", ...}}
# Every changed file is downloaded, its sha256 must match (a half-published site is refused), a .py
# must compile, the old copies go to backup/<time>/, the new ones replace them in one step, and a
# fresh Python must import daylog + vmenu_sync. Then it is "on trial": if the Day Log stops writing
# its log within 20 minutes, the backup goes back and that version is never tried again.
# config.ini, firebase-key.json and the .venv are never touched. Turn off: [update] auto = no
UPD_URLS = ["https://personal-majid.github.io/hayat-menu/local-service/",
            "https://raw.githubusercontent.com/personal-majid/hayat-menu/main/local-service/"]
UPD_FILES = {"daylog.py", "vmenu_sync.py", "watchdog.py", "probe_spend.py", "probe-spend.bat", "publish.py", "probe_today.py"}
# v505: ANY program file the manifest lists is deployed (Majid: change any PC program from anywhere).
# Plain names in this folder or web/, program-type endings only; secrets and settings are never touched.
UPD_OK = re.compile(r"^(web/)?[A-Za-z0-9_.-]+\.(py|bat|cmd|ps1|txt|html|js|css|json)$")
UPD_NEVER = {"config.ini", "firebase-key.json", "update.json", "setup_readonly_user.sql"}
UPD_EVERY = 600          # seconds between checks (10 min); the first run after the PC starts always checks


def upd_allowed(k):
    return (k in UPD_FILES or bool(UPD_OK.match(k))) and k not in UPD_NEVER and ".." not in k and not k.startswith("/")
UPD_STATE = HERE / "logs" / "update.json"


def upd_state():
    try:
        return json.loads(UPD_STATE.read_text(encoding="utf-8"))
    except Exception:
        return {}


def upd_save(st):
    UPD_STATE.parent.mkdir(exist_ok=True)
    UPD_STATE.write_text(json.dumps(st, indent=1), encoding="utf-8")


def upd_on():
    try:
        import configparser
        c = configparser.ConfigParser(inline_comment_prefixes=(";", "#"))
        c.read(HERE / "config.ini", encoding="utf-8")
        return c.get("update", "auto", fallback="yes").strip().lower() not in ("no", "off", "0", "false")
    except Exception:
        return True


def fetch(name, timeout=30):
    import urllib.request
    import time
    err = None
    for base in UPD_URLS:
        try:
            req = urllib.request.Request(base + name + "?t=" + str(int(time.time())), headers={"Cache-Control": "no-cache", "User-Agent": "hayat-shop-pc"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                return r.read()
        except Exception as e:
            err = e
    raise RuntimeError(f"{name}: {err}")


def sha(b):
    import hashlib
    return hashlib.sha256(b).hexdigest()


def import_ok():
    r = subprocess.run([str(PY), "-c", "import daylog, vmenu_sync"], cwd=str(HERE), capture_output=True, text=True, timeout=120)
    return r.returncode == 0, ((r.stderr or "") + (r.stdout or "")).strip()[-300:]


def restore(backup_dir):
    import shutil
    b = Path(backup_dir)
    if not b.exists():
        return False
    for f in b.rglob("*"):
        if f.is_file():
            k = f.relative_to(b).as_posix()
            if upd_allowed(k):
                shutil.copy2(f, HERE / k)
    return True


def auto_update(force=False):
    """returns a short note for the health record ('' = nothing to do)"""
    import shutil
    st = upd_state()
    now = dt.datetime.now()
    if not force:
        if not upd_on():
            return ""
        last = st.get("checked")
        if last and (now - dt.datetime.fromisoformat(last)).total_seconds() < UPD_EVERY:
            return ""
    st["checked"] = now.isoformat(timespec="seconds")
    try:
        man = json.loads(fetch("update.json"))
    except Exception as e:
        st["err"] = f"could not read update.json: {e}"[:200]
        upd_save(st)
        return ""
    v = int(man.get("v") or 0)
    if v in (st.get("bad") or []) and not force:
        upd_save(st)
        return ""
    files = {k: h for k, h in (man.get("files") or {}).items() if upd_allowed(k)}
    todo = {k: h for k, h in files.items() if not (HERE / k).exists() or sha((HERE / k).read_bytes()) != h}
    if not todo:
        st.update({"v": max(v, int(st.get("v") or 0)), "err": ""})
        upd_save(st)
        return ""
    new = {}
    for k, h in todo.items():
        b = fetch(k)
        if sha(b) != h:
            st["err"] = f"{k}: download does not match update.json (site still publishing?) - try again in 10 min"
            upd_save(st)
            return ""
        if k.endswith(".py"):
            try:
                compile(b.decode("utf-8"), k, "exec")
            except Exception as e:
                st["err"] = f"{k} does not compile: {e}"[:200]
                upd_save(st)
                return ""
        new[k] = b
    bdir = HERE / "backup" / now.strftime("%Y%m%d-%H%M%S")
    bdir.mkdir(parents=True, exist_ok=True)
    for k in new:
        if (HERE / k).exists():
            (bdir / k).parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(HERE / k, bdir / k)
    for k, b in new.items():
        (HERE / k).parent.mkdir(parents=True, exist_ok=True)
        tmp = HERE / (k + ".new")
        tmp.write_bytes(b)
        os.replace(tmp, HERE / k)
    if "requirements.txt" in new:
        # a new Python package: install it into the service's own Python before the import test
        try:
            subprocess.run([str(PY), "-m", "pip", "install", "-q", "-r", str(HERE / "requirements.txt")],
                           cwd=str(HERE), capture_output=True, text=True, timeout=600)
        except Exception:
            pass
    ok, out = import_ok()
    if not ok:
        restore(bdir)
        st.setdefault("bad", []).append(v)
        st["err"] = f"v{v} failed to start, old files put back: {out}"[:300]
        upd_save(st)
        return f"update v{v} FAILED, rolled back"
    st.update({"prev": int(st.get("v") or 0), "v": v, "at": now.isoformat(timespec="seconds"), "trial": str(bdir),
               "files": sorted(new), "err": ""})
    upd_save(st)
    old = sorted((HERE / "backup").iterdir())
    for d in old[:-6]:                      # keep the last 6 backups
        shutil.rmtree(d, ignore_errors=True)
    return f"updated to v{v} ({', '.join(sorted(new))})"


def trial_check(tasks):
    """after an update: keep it once the Day Log has been writing for 20 min; put the old files back if it went quiet"""
    st = upd_state()
    if not st.get("trial"):
        return ""
    at = dt.datetime.fromisoformat(st["at"])
    mins = (dt.datetime.now() - at).total_seconds() / 60
    dl = tasks.get("Hayat Day Log") or {}
    age, last = dl.get("logAge"), dl.get("last") or ""
    broken = (age is None or age > 6) or ("Traceback" in last)
    if mins >= 8 and broken:
        restore(st["trial"])
        st.setdefault("bad", []).append(st.get("v"))
        st["err"] = f"v{st.get('v')} stopped the Day Log, old files put back"
        st["v"], st["trial"] = st.get("prev"), ""
        upd_save(st)
        sch("/Run", "/TN", "Hayat Day Log")
        return st["err"]
    if mins >= 20 and not broken:
        st["trial"] = ""
        st["kept"] = dt.datetime.now().isoformat(timespec="seconds")
        upd_save(st)
        return f"v{st.get('v')} kept (Day Log healthy for 20 min)"
    return ""


def keep_awake():
    """once a day: the PC must never sleep or hibernate on mains power (a sleeping PC sends nothing)"""
    stamp = HERE / "logs" / "power.stamp"
    if stamp.exists() and (dt.datetime.now() - dt.datetime.fromtimestamp(stamp.stat().st_mtime)).total_seconds() < 86400:
        return ""
    done = []
    for a in (["/change", "standby-timeout-ac", "0"], ["/change", "hibernate-timeout-ac", "0"]):
        try:
            r = subprocess.run(["powercfg", *a], capture_output=True, text=True, timeout=30)
            if r.returncode == 0:
                done.append(a[1])
        except Exception:
            pass
    stamp.parent.mkdir(exist_ok=True)
    stamp.write_text(dt.datetime.now().isoformat())
    return "power: never sleep" if done else ""


def busy_chrome(fix, actions):
    """make sure the 'Hayat Busy Chrome' task exists for the signed-in user; never marks the PC unhealthy"""
    if not (HERE / "chrome_busy.py").exists():
        return {"ok": True, "note": "chrome_busy.py missing"}
    exists, status = task_state("Hayat Busy Chrome")
    stamp = HERE / "logs" / "busychrome.stamp"
    old = (not stamp.exists()) or (dt.datetime.now() - dt.datetime.fromtimestamp(stamp.stat().st_mtime)).total_seconds() > 6 * 3600
    note = status.lower() or "?"
    if fix and (not exists or old):
        try:
            r = subprocess.run([str(PY), str(HERE / "chrome_busy.py"), "install"], capture_output=True, text=True, timeout=120)
            out = ((r.stdout or "") + (r.stderr or "")).strip().splitlines()
            res = out[-1] if out else f"exit {r.returncode}"
            if r.returncode == 0:
                stamp.parent.mkdir(exist_ok=True)
                stamp.write_text(res)
            if not exists:
                actions.append("busy chrome: " + res[:120])
            note = res[:120]
        except Exception as e:
            note = f"install failed: {e}"[:120]
    lf = "logs/chrome_busy.log"
    return {"ok": True, "note": note, "logAge": (lambda a: None if a is None else round(a, 1))(log_age_min(lf)), "last": last_line(lf)[-160:]}


def round_once(fix=True):
    actions, tasks = [], {}
    publish_on = has_publish_token()
    for name, (script, args, schedule, every, logf, quiet) in TASKS.items():
        if name == "Hayat Publish" and not publish_on:
            tasks[name] = {"ok": True, "note": "no token - off"}
            continue
        if name == "Hayat Print Agent" and not (HERE / "print_agent.log").exists():
            tasks[name] = {"ok": True, "note": "not installed - off (print-install.bat)"}
            continue
        if not (HERE / script).exists():
            tasks[name] = {"ok": False, "note": f"{script} missing"}
            continue
        exists, status = task_state(name)
        if not exists and fix:
            ok, out = create_task(name, script, args, schedule, every)
            actions.append(f"created {name}" if ok else f"could not create {name}: {out[:80]}")
            exists, status = task_state(name)
        age = log_age_min(logf)
        note, ok = status.lower() or "?", True
        if schedule == "ONSTART":
            if status.lower() != "running":
                ok = False
                if fix:
                    rc, _ = sch("/Run", "/TN", name)
                    actions.append(f"restarted {name}" if rc == 0 else f"could not start {name}")
                    ok = task_state(name)[1].lower() == "running"
        elif quiet and (age is None or age > quiet):
            ok = False
            note = f"quiet {int(age)} min" if age is not None else "no log yet"
            if fix:
                sch("/Change", "/TN", name, "/ENABLE")
                rc, _ = sch("/Run", "/TN", name)
                actions.append(f"kicked {name} ({note})" if rc == 0 else f"could not run {name}")
        tasks[name] = {"ok": ok, "note": note, "logAge": None if age is None else round(age, 1), "last": last_line(logf)[-160:] if logf else ""}

    # Busy Board: a task as the signed-in Windows user opens Chrome each hour if it is closed (chrome_busy.py)
    try:
        tasks["Hayat Busy Chrome"] = busy_chrome(fix, actions)
        try:   # v588: daily insights job (dish forecasts + unusual activity), once a business day after 11:00, detached
            ij, st = HERE / "insights_job.py", HERE / "logs" / "insights.stamp"
            bd = (dt.datetime.now() - dt.timedelta(hours=5)).date().isoformat()
            if ij.exists() and dt.datetime.now().hour >= 11 and not (st.exists() and st.read_text().strip() == bd):
                import subprocess as _sp
                _sp.Popen([str(PYW if PYW.exists() else PY), str(ij), "run"], cwd=str(HERE), creationflags=0x00000008 | 0x00000200)
                actions.append("insights job started")
        except Exception as e:
            actions.append(f"insights job not started: {e}"[:120])
    except Exception as e:
        tasks["Hayat Busy Chrome"] = {"ok": True, "note": f"check failed: {e}"[:120]}

    # once an hour: the last 14 days must match Firebase, else rebuild from VMENU
    integrity = None
    stamp = HERE / "logs" / "integrity.stamp"
    last = dt.datetime.fromtimestamp(stamp.stat().st_mtime) if stamp.exists() else None
    if fix and (last is None or (dt.datetime.now() - last).total_seconds() > 3600):
        since = (dt.datetime.now() - dt.timedelta(days=14)).strftime("%Y-%m-%d")
        try:
            r = subprocess.run([str(PY), str(HERE / "daylog.py"), "sync", "--since", since], capture_output=True, text=True, timeout=900)
            head = (r.stdout or "").strip().splitlines()
            integrity = (head[0] if head else "") + ("" if r.returncode == 0 else f" (exit {r.returncode})")
            actions.append("integrity: " + integrity[:120])
        except Exception as e:
            integrity = f"failed: {e}"
            actions.append("integrity failed")
        stamp.parent.mkdir(exist_ok=True)
        stamp.write_text(dt.datetime.now().isoformat())

    if fix:
        for fn in (lambda: trial_check(tasks), auto_update, keep_awake):
            try:
                note = fn()
                if note:
                    actions.append(note)
            except Exception as e:
                actions.append(f"self-care step failed: {str(e)[:120]}")
    us = upd_state()
    health = {"at": dt.datetime.now().strftime("%Y-%m-%d %H:%M:%S"), "host": socket.gethostname(),
              "svc": {"v": us.get("v"), "at": us.get("at"), "trial": bool(us.get("trial")), "err": us.get("err") or "", "checked": us.get("checked"), "bad": (us.get("bad") or [])[-3:]},
              "os": platform.platform(), "tasks": tasks, "actions": actions,
              "ok": all(t["ok"] for t in tasks.values()), "integrity": integrity or (last.strftime("%Y-%m-%d %H:%M") if last else None),
              "disk": disk_free()}
    return health


def disk_free():
    try:
        import shutil
        u = shutil.disk_usage(str(HERE))
        return round(u.free / 1e9, 1)
    except Exception:
        return None


def push_health(health):
    try:
        sys.path.insert(0, str(HERE))
        import daylog as D
        db = D.firestore(D.VS.load_config(HERE / "config.ini"))
        db.collection("vm_meta").document("health").set(health, timeout=30)
        return True
    except Exception as e:
        LOG.error("health not sent: %s", e)
        return False


def main(argv):
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
    (HERE / "logs").mkdir(exist_ok=True)
    fh = logging.handlers.RotatingFileHandler(HERE / "logs" / "watchdog.log", maxBytes=300_000, backupCount=2, encoding="utf-8")
    fh.setFormatter(logging.Formatter("%(asctime)s %(levelname)s %(message)s"))
    LOG.addHandler(fh)
    status_only = len(argv) > 1 and argv[1] == "status"
    h = round_once(fix=not status_only)
    for n, t in h["tasks"].items():
        LOG.info("%-18s %s %s", n, "ok " if t["ok"] else "BAD", t.get("note", ""))
    for a in h["actions"]:
        LOG.warning(a)
    if status_only:
        print(json.dumps(h, indent=1, ensure_ascii=False))
    else:
        push_health(h)
    return 0 if h["ok"] else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
