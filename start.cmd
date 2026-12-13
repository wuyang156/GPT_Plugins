@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Install Node.js 22 or newer first: https://nodejs.org/
  pause
  exit /b 1
)
if not exist "node_modules\@modelcontextprotocol\sdk\package.json" (
  call npm ci --ignore-scripts
  if errorlevel 1 (
    pause
    exit /b 1
  )
)
node src\cli.js start --open
set "bridge_exit_code=%errorlevel%"
echo.
if not "%bridge_exit_code%"=="0" echo Startup failed. See the error above.
echo Press any key to close this launcher window.
pause >nul
exit /b %bridge_exit_code%
