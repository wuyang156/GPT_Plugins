@echo off
setlocal
cd /d "%~dp0"
echo Paste your tunnel ID when prompted. Do not enter an API key here.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\configure-tunnel.ps1"
if errorlevel 1 (
  echo Setup failed. See the error above.
  pause
  exit /b 1
)
echo Setup complete. Double-click tunnel.cmd to connect.
pause
