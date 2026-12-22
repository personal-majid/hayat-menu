@echo off
REM v546+: deploys the hayat-traffic Worker (Telegram feed: bills, spend, kitchen requests, wastage photos v625, nightly kitchen who-sent v644)
cd /d "%~dp0"
git pull
cd cloudflare\traffic
call npx.cmd wrangler deploy
echo.
echo Done. Telegram now gets kitchen requests, wastage photos and the 1:30 AM kitchen who-sent summary.
pause
