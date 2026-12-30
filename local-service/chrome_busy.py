r"""Hayat Busy Chrome - keeps Chrome (with the Busy Board extension) open during shop hours.

The Busy Board extension reads Google busyness and ranks by itself, but only while Chrome is open.
  chrome_busy.py run      (task "Hayat Busy Chrome", as the signed-in Windows user, every 15 min + at sign-in)
                          -> if Chrome is not running and it is shop time (11:00 - 00:59), start it minimised.
                             If Chrome is already open, do nothing: the extension is already working.
                             v515: looked at every 15 minutes, not once an hour. Chrome closed before the reader was done
                             lost the whole hour (28 Dec, 3 pm: started, nothing read). It is opened again only while this
                             hour has no finished reading, so a normal hour still opens Chrome once.
                             v517: in the rush hours (RUSH) each half hour needs its own reading, so twice an hour.
  chrome_busy.py install  (called by the watchdog, which runs as SYSTEM) -> creates that task for the
                          Windows user who is signed in now. Needs no password (interactive task).
  chrome_busy.py status   -> prints what it would do.
Chrome is never closed by this script. config.ini [busy] chrome = no turns it off.
Nothing here touches VMENU or Firebase.

Busy Board auto-update (v525): every run also reads apk/busy-board.json {v, sha256} from the site. When it is newer than the
manifest.json in the extension folder (config.ini [busy] folder, else C:\BusyBoard\BusyBoard, else the first folder under
C:\BusyBoard holding a Busy Board manifest), it downloads apk/busy-board.zip, checks the sha256 and that the zip's manifest
says that version, and copies the files over the folder. The extension (3.5+) notices its files on disk are newer and
reloads itself (chrome.runtime.reload re-reads an unpacked extension). config.ini [busy] update = no turns this off.
"""
import base64
import configparser
import datetime as dt
import hashlib
import io
import json
import os
import shutil
import subprocess
import sys
import urllib.request
import zipfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
PYW = HERE / ".venv" / "Scripts" / "pythonw.exe"
TASK = "Hayat Busy Chrome"
HOURS = set(range(11, 24)) | {0}          # shop time; the extension itself reads 12:00 - 00:00
RUSH = {12, 13, 14, 19, 20, 21}            # two readings an hour: 12:00 - 14:59 and 19:00 - 21:59
NOWIN = 0x08000000                        # CREATE_NO_WINDOW


def enabled():
    c = configparser.ConfigParser()
    try:
        c.read(HERE / "config.ini", encoding="utf-8")
        return c.get("busy", "chrome", fallback="yes").strip().lower() not in ("no", "off", "0", "false")
    except Exception:
        return True


def log_path():
    p = HERE / "logs"
    try:
        p.mkdir(exist_ok=True)
        t = p / "chrome_busy.log"
        with open(t, "a", encoding="utf-8"):
            pass
        return t
    except Exception:
        q = Path(os.environ.get("LOCALAPPDATA", str(Path.home()))) / "Hayat"
        q.mkdir(parents=True, exist_ok=True)
        return q / "chrome_busy.log"


def log(msg):
    try:
        p = log_path()
        if p.exists() and p.stat().st_size > 200_000:
            p.write_text("", encoding="utf-8")
        with open(p, "a", encoding="utf-8") as f:
            f.write(f"{dt.datetime.now():%Y-%m-%d %H:%M:%S} {msg}\n")
    except Exception:
        pass


SITE = "https://personal-majid.github.io/hayat-menu/apk/"


def cfg(key, default):
    c = configparser.ConfigParser()
    try:
        c.read(HERE / "config.ini", encoding="utf-8")
        return c.get("busy", key, fallback=default).strip()
    except Exception:
        return default


def vtuple(v):
    try:
        return tuple(int(x) for x in str(v).strip().split("."))
    except Exception:
        return (0,)


def bb_folder():
    """the unpacked extension folder Chrome loads (the one with Busy Board's manifest.json), or None"""
    def is_bb(d):
        try:
            return json.loads((d / "manifest.json").read_text(encoding="utf-8")).get("name") == "Busy Board"
        except Exception:
            return False
    own = cfg("folder", "")
    cands = [Path(own)] if own else []
    cands += [Path(r"C:\BusyBoard\BusyBoard"), Path(r"C:\BusyBoard")]
    for d in cands:
        if is_bb(d):
            return d
    root = Path(r"C:\BusyBoard")
    if root.exists():
        for m in sorted(root.rglob("manifest.json"))[:20]:
            if is_bb(m.parent):
                return m.parent
    return None


def fetch(url, timeout=60):
    req = urllib.request.Request(url + ("&" if "?" in url else "?") + "t=" + dt.datetime.now().strftime("%Y%m%d%H%M"),
                                 headers={"User-Agent": "hayat-shop-pc", "Cache-Control": "no-cache"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()


def bb_update(folder=None, get=fetch):
    """bring the Busy Board files up to the version the site offers. Returns a short text for the log."""
    if cfg("update", "yes").lower() in ("no", "off", "0", "false"):
        return "busy board update: off in config.ini"
    d = folder or bb_folder()
    if not d:
        return "busy board update: extension folder not found (unzip it to C:\\BusyBoard)"
    try:
        have = json.loads((d / "manifest.json").read_text(encoding="utf-8")).get("version", "0")
        info = json.loads(get(SITE + "busy-board.json").decode("utf-8"))
        want = str(info.get("v", "0"))
        if vtuple(want) <= vtuple(have):
            return f"busy board {have} is up to date"
        blob = get(SITE + "busy-board.zip", 120)
        if hashlib.sha256(blob).hexdigest() != info.get("sha256"):
            return f"busy board update {want}: zip does not match its checksum (site still publishing?) - next hour"
        z = zipfile.ZipFile(io.BytesIO(blob))
        names = [n for n in z.namelist() if n.startswith("BusyBoard/") and not n.endswith("/")]
        man = json.loads(z.read("BusyBoard/manifest.json").decode("utf-8"))
        if man.get("name") != "Busy Board" or str(man.get("version")) != want:
            return f"busy board update {want}: the zip holds {man.get('version')} - skipped"
        tmp = d.parent / (d.name + ".new")
        if tmp.exists():
            shutil.rmtree(tmp, ignore_errors=True)
        tmp.mkdir(parents=True)
        for n in names:
            out = tmp / n[len("BusyBoard/"):]
            out.parent.mkdir(parents=True, exist_ok=True)
            out.write_bytes(z.read(n))
        for f in tmp.rglob("*"):          # copy over the live folder; manifest.json LAST so Chrome never sees a half update
            if f.is_file() and f.name != "manifest.json":
                t = d / f.relative_to(tmp)
                t.parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(f, t)
        shutil.copyfile(tmp / "manifest.json", d / "manifest.json")
        shutil.rmtree(tmp, ignore_errors=True)
        return f"busy board updated {have} -> {want} in {d} (the extension reloads itself)"
    except Exception as e:
        return f"busy board update failed: {e}"[:200]


def chrome_exe():
    c = []
    for env in ("PROGRAMFILES", "PROGRAMFILES(X86)", "LOCALAPPDATA"):
        v = os.environ.get(env)
        if v:
            c.append(Path(v) / "Google" / "Chrome" / "Application" / "chrome.exe")
    for p in c:
        if p.exists():
            return p
    return None


def chrome_running():
    try:
        r = subprocess.run(["tasklist", "/FI", "IMAGENAME eq chrome.exe", "/NH"], capture_output=True, text=True,
                           timeout=30, creationflags=NOWIN)
        return "chrome.exe" in (r.stdout or "").lower()
    except Exception:
        return False


HEALTH = ("https://firestore.googleapis.com/v1/projects/h-menu/databases/(default)/documents/settings/busyboard_health"
          "?mask.fieldPaths=run")


def read_this_hour(now=None, get=None):
    """True / False: has the reader finished in this clock hour (rush hours: in this half hour)? None = could not ask"""
    now = now or dt.datetime.now()
    try:
        run_ = json.loads((get or fetch)(HEALTH, 20).decode("utf-8"))["fields"]["run"]["mapValue"]["fields"]
        at = dt.datetime.fromisoformat(run_["at"]["stringValue"].replace("Z", "+00:00")).astimezone().replace(tzinfo=None)
        n = int(run_.get("read", {}).get("integerValue", 0))
        return n > 0 and at >= now.replace(minute=30 if now.hour in RUSH and now.minute >= 30 else 0, second=0, microsecond=0)
    except Exception:
        return None


def decide(now=None, running=None, exe="x", on=True, done=None):
    """what run() should do: (start?, reason). done = read_this_hour()"""
    now = now or dt.datetime.now()
    if not on:
        return False, "off in config.ini"
    if now.hour not in HOURS:
        return False, "outside shop time"
    if running:
        return False, "Chrome already open - the extension is working"
    if not exe:
        return False, "Chrome not found on this PC"
    if done:
        return False, "read already"
    if done is None and now.minute >= 15:
        return False, "cannot tell if this hour was read - next hour"
    return True, "Chrome was closed - opening it minimised"


def run():
    now = dt.datetime.now()
    if now.minute < 15:                   # once an hour is enough for new files
        try:
            log(bb_update())
        except Exception as e:
            log("busy board update error: " + str(e))
    exe, running = chrome_exe(), chrome_running()
    go, why = decide(now, running=running, exe=exe, on=enabled(), done=None if running or now.hour not in HOURS else read_this_hour(now))
    log(why)
    if not go:
        return 0
    try:
        subprocess.Popen([str(exe), "--start-minimized", "--no-first-run", "--no-default-browser-check", "about:blank"],
                         close_fds=True, creationflags=0x00000008)     # DETACHED_PROCESS
        log("started " + str(exe))
    except Exception as e:
        log("could not start Chrome: " + str(e))
        return 1
    return 0


def ps(script, timeout=90):
    enc = base64.b64encode(("$ProgressPreference='SilentlyContinue';" + script).encode("utf-16-le")).decode()
    r = subprocess.run(["powershell", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-EncodedCommand", enc],
                       capture_output=True, text=True, timeout=timeout, creationflags=NOWIN)
    out = (r.stdout or "").strip()
    err = "\n".join(l for l in (r.stderr or "").splitlines() if l.strip() and "CLIXML" not in l and not l.startswith("<Objs"))
    return r.returncode, (out if r.returncode == 0 else (out + "\n" + err).strip())


def signed_in_user():
    rc, out = ps("$p=Get-CimInstance Win32_Process -Filter \"Name='explorer.exe'\" | Select-Object -First 1;"
                 "if($p){$o=Invoke-CimMethod -InputObject $p -MethodName GetOwner; if($o.User){\"$($o.Domain)\\$($o.User)\"}}")
    u = out.strip().splitlines()[-1].strip() if out.strip() else ""
    return u if rc == 0 and "\\" in u else ""


def install():
    """create / refresh the hourly task for the signed-in user. Returns (ok, text)."""
    if not enabled():
        rc, _ = ps(f"Unregister-ScheduledTask -TaskName '{TASK}' -Confirm:$false -ErrorAction SilentlyContinue")
        return True, "off in config.ini"
    u = signed_in_user()
    if not u:
        return False, "nobody signed in to Windows yet"
    q = lambda s: s.replace("'", "''")
    script = (
        f"$u='{q(u)}';"
        f"$a=New-ScheduledTaskAction -Execute '{q(str(PYW))}' -Argument '\"{q(str(HERE / 'chrome_busy.py'))}\" run' -WorkingDirectory '{q(str(HERE))}';"
        "$t1=New-ScheduledTaskTrigger -Once -At ((Get-Date).Date.AddMinutes(3)) -RepetitionInterval (New-TimeSpan -Minutes 15) -RepetitionDuration (New-TimeSpan -Days 3650);"
        "$t2=New-ScheduledTaskTrigger -AtLogOn -User $u;"
        "$p=New-ScheduledTaskPrincipal -UserId $u -LogonType Interactive -RunLevel Limited;"
        "$s=New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Minutes 5);"
        f"Register-ScheduledTask -TaskName '{TASK}' -Action $a -Trigger $t1,$t2 -Principal $p -Settings $s -Force | Out-Null; 'ok'"
    )
    rc, out = ps(script)
    return (rc == 0 and out.endswith("ok")), (f"task for {u}" if rc == 0 else out[-200:])


def main(argv):
    cmd = argv[1] if len(argv) > 1 else "run"
    if cmd == "install":
        ok, txt = install()
        print(("ok " if ok else "FAIL ") + txt)
        return 0 if ok else 1
    if cmd == "update":
        print(bb_update())
        return 0
    if cmd == "status":
        exe = chrome_exe()
        print("chrome:", exe, "| running:", chrome_running(), "| on:", enabled(), "|", decide(running=chrome_running(), exe=exe, on=enabled())[1])
        return 0
    return run()


if __name__ == "__main__":
    sys.exit(main(sys.argv))
