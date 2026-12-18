@echo off
REM Deploys the shop-phones server (cloudflare/phones) after pulling the latest code.
cd /d "%~dp0"
git pull
cd cloudflare\phones
call npx.cmd wrangler deploy
echo.
echo Done. Open the Phones page and refresh.
pause
