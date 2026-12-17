"""Write local-service/update.json: the shop PC's watchdog downloads any service file whose sha256 differs.
Hashes the STAGED git copy (what GitHub Pages will serve, LF endings), so `git add` the service files first:
    git add local-service/daylog.py ... && python tools/make_update_manifest.py <version> && git add local-service/update.json"""
import hashlib, json, subprocess, sys
from pathlib import Path
LS = Path(__file__).resolve().parent.parent / "local-service"
FILES = ["daylog.py", "vmenu_sync.py", "watchdog.py", "probe_spend.py", "probe-spend.bat", "publish.py", "probe_today.py"]
v = int(sys.argv[1])
blob = lambda f: subprocess.run(["git", "show", ":local-service/" + f], cwd=LS.parent, capture_output=True, check=True).stdout
man = {"v": v, "files": {f: hashlib.sha256(blob(f)).hexdigest() for f in FILES if (LS / f).exists()}}
(LS / "update.json").write_text(json.dumps(man, indent=1) + "\n", encoding="utf-8")
print(json.dumps(man, indent=1))
