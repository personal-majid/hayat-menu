@echo off
title Hayat - delivery simulation
cd /d "%~dp0.."
echo.
echo   DELIVERY SIMULATION - customer, office, kitchen and two riders in ONE window
echo   ----------------------------------------------------------------------------
echo   Part 1: one online order, start to finish.
echo   Part 2: rush hour - six orders, neighbours grouped into one rider trip.
echo   Everything runs 10x fast in a pretend shop. The real Hayat orders are not touched.
echo   Read the yellow bar at the bottom: it says what is happening.
echo   Buttons on top: Full screen, zoom (- + Fit), Focus = one screen big. Each screen has its own - + fit.
echo   It takes about 8 minutes. Zoom as you like, but do not click inside the screens while it plays.
echo.

where node >nul 2>&1 || (
  echo   Node is not installed on this PC. Get it from https://nodejs.org
  echo.
  pause & exit /b 1
)

if not exist "node_modules\playwright" (
  echo   === First run: installing the test tools. A few minutes, only once. ===
  echo.
  call npm install --no-audit --no-fund --save-dev playwright || (
    echo   Install failed - send this window to Claude.
    pause & exit /b 1
  )
  call npx playwright install chromium
)

node tests\delivery-sim.js %*
echo.
if errorlevel 1 (
  echo   RED - something failed. Scroll up: the FAIL lines say what.
) else (
  echo   GREEN - it all worked.
)
echo.
pause
