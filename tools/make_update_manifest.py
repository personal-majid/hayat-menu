"""Write local-service/update.json: the shop PC's watchdog downloads any service file whose sha256 differs.
Hashes the STAGED git copy (what GitHub Pages will serve, LF endings), so `git add` the service files first:
    git add local-service/daylog.py ... && python tools/make_update_manifest.py <version> && git add local-service/update.json"""
import hashlib, json, subprocess, sys
from pathlib import Path
LS = Path(__file__).resolve().parent.parent / "local-service"
import re
OK = re.compile(r"^(web/)?[A-Za-z0-9_.-]+\.(py|bat|cmd|ps1|txt|html|js|css|json)$")
NEVER = {"config.ini", "firebase-key.json", "update.json", "setup_readonly_user.sql"}
_git = subprocess.run(["git", "ls-files", "-s", "local-service"], cwd=LS.parent, capture_output=True, text=True, check=True).stdout
# every STAGED file of the service folder (this folder + web/), program types only, secrets never
FILES = sorted({ln.split("\t", 1)[1][len("local-service/"):] for ln in _git.splitlines() if "\t" in ln}
               - NEVER)
FILES = [f for f in FILES if OK.match(f)]
v = int(sys.argv[1])
blob = lambda f: subprocess.run(["git", "show", ":local-service/" + f], cwd=LS.parent, capture_output=True, check=True).stdout
man = {"v": v, "files": {f: hashlib.sha256(blob(f)).hexdigest() for f in FILES if (LS / f).exists()}}
(LS / "update.json").write_text(json.dumps(man, indent=1) + "\n", encoding="utf-8")
print(json.dumps(man, indent=1))
