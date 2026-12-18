"""Hayat Busy Chrome - keeps Chrome (with the Busy Board extension) open during shop hours.

The Busy Board extension reads Google busyness and ranks by itself, but only while Chrome is open.
  chrome_busy.py run      (task "Hayat Busy Chrome", as the signed-in Windows user, every hour + at sign-in)
                          -> if Chrome is not running and it is shop time (11:00 - 00:59), start it minimised.
                             If Chrome is already open, do nothing: the extension is already working.
  chrome_busy.py install  (called by the watchdog, which runs as SYSTEM) -> creates that task for the
                          Windows user who is signed in now. Needs no password (interactive task).
  chrome_busy.py status   -> prints what it would do.
Chrome is never closed by this script. config.ini [busy] chrome = no turns it off.
Nothing here touches VMENU or Firebase.
"""
import base64
import configparser
import datetime as dt
import os
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
PYW = HERE / ".venv" / "Scripts" / "pythonw.exe"
TASK = "Hayat Busy Chrome"
HOURS = set(range(11, 24)) | {0}          # shop time; the extension itself reads 12:00 - 00:00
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


def decide(now=None, running=None, exe="x", on=True):
    """what run() should do: (start?, reason)"""
    now = now or dt.datetime.now()
    if not on:
        return False, "off in config.ini"
    if now.hour not in HOURS:
        return False, "outside shop time"
    if running:
        return False, "Chrome already open - the extension is working"
    if not exe:
        return False, "Chrome not found on this PC"
    return True, "Chrome was closed - opening it minimised"


def run():
    exe = chrome_exe()
    go, why = decide(running=chrome_running(), exe=exe, on=enabled())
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
        "$t1=New-ScheduledTaskTrigger -Once -At ((Get-Date).Date.AddMinutes(3)) -RepetitionInterval (New-TimeSpan -Hours 1) -RepetitionDuration (New-TimeSpan -Days 3650);"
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
    if cmd == "status":
        exe = chrome_exe()
        print("chrome:", exe, "| running:", chrome_running(), "| on:", enabled(), "|", decide(running=chrome_running(), exe=exe, on=enabled())[1])
        return 0
    return run()


if __name__ == "__main__":
    sys.exit(main(sys.argv))
