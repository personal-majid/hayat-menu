#!/bin/bash
# Setup script for the "Hayat menu cloud master" environment (Claude Code on the web).
# Paste the line below into the environment's "Setup script" box:
#     bash tools/cloud-setup.sh
# (or paste this whole file). It runs as root on Ubuntu 24.04 before Claude starts; the result is cached
# for later sessions, so it must stay well under 5 minutes.
#
# What it installs, OUTSIDE the repo folder (the repo folder is the public website - never put node_modules in it):
#   /opt/hayat-tools/node_modules/playwright-core   -> tests drive the preinstalled Chrome ($CHROME_PATH)
#   wrangler (global)                               -> deploy the Cloudflare workers (cloudflare/*)
#   firebase-tools (global)                         -> optional: publish firestore.rules
# Python 3 (build.py, tools/export_data.py) and git / gh are already in the image.
set -euo pipefail
T=/opt/hayat-tools
mkdir -p "$T"
cd "$T"
[ -f package.json ] || echo '{"private":true,"name":"hayat-tools"}' > package.json
npm install --no-audit --no-fund --loglevel=error playwright-core@1 >/dev/null
npm install -g --no-audit --no-fund --loglevel=error wrangler firebase-tools >/dev/null
# make the tools findable from any shell
cat > /etc/profile.d/hayat.sh <<'EOS'
export HAYAT_TOOLS=/opt/hayat-tools
export NODE_PATH=/opt/hayat-tools/node_modules${NODE_PATH:+:$NODE_PATH}
EOS
echo "hayat tools ready: playwright-core $(node -p "require('playwright-core/package.json').version"), wrangler $(wrangler --version 2>/dev/null | head -1), firebase $(firebase --version 2>/dev/null)"
echo "chrome: ${CHROME_PATH:-not set - smoke.js will try the Playwright Chromium}"
