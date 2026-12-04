@echo off
title Hayat - dining simulation (waiters)
cd /d "%~dp0.."
echo.
echo   DINING SIMULATION - the waiters taking orders on the captain app
echo   ----------------------------------------------------------------
echo   It replays a real day's dine-in bills on the real waiter screens.
echo   Nothing is changed in the real shop. You only watch.
echo.
set "SIMDATE="
set /p SIMDATE=  Which date? Type it like 2026-12-04, or just press Enter for yesterday:
echo.
if "%SIMDATE%"=="" (
  node tests\day-sim.js MODE=dining
) else (
  node tests\day-sim.js MODE=dining DATE=%SIMDATE%
)
echo.
pause
