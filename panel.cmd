@echo off
setlocal
cd /d "%~dp0"
node src\cli.js panel
if errorlevel 1 pause
