@echo off
cd /d "%~dp0"
.venv\Scripts\python probe_spend.py %1
pause
