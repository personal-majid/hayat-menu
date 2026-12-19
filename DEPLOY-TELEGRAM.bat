@echo off
REM v546: deploys the hayat-traffic Worker (Telegram feed: bills, spend, kitchen requests)
cd /d "%~dp0"
git pull
cd cloudflare\traffic
call npx.cmd wrangler deploy
echo.
echo Done. Kitchen requests now post to the Telegram channel (from the next new request).
pause
