@echo off
title Hayat - counter simulation (cashier)
cd /d "%~dp0.."
echo.
echo   COUNTER SIMULATION - the cashier ringing up takeaway and delivery
echo   ------------------------------------------------------------------
echo   It replays a real day's counter and delivery bills on the real till.
echo   Nothing is changed in the real shop. You only watch.
echo.
set "SIMDATE="
set /p SIMDATE=  Which date? Type it like 2026-12-04, or just press Enter for yesterday:
echo.
if "%SIMDATE%"=="" (
  node tests\day-sim.js MODE=counter
) else (
  node tests\day-sim.js MODE=counter DATE=%SIMDATE%
)
echo.
pause
