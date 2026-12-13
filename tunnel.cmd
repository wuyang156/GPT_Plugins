@echo off
setlocal
cd /d "%~dp0"
echo Keep start.cmd running before connecting the tunnel.
echo The saved encrypted key is loaded automatically when available.
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\run-tunnel.ps1" -Managed
set "bridge_exit_code=%errorlevel%"
echo.
if "%bridge_exit_code%"=="0" (
  echo Tunnel is managed in the background. This launcher can be closed.
) else (
  echo Tunnel startup failed. See the output above.
)
pause
exit /b %bridge_exit_code%
