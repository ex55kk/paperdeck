@echo off
setlocal
chcp 65001 >nul
cd /d "%~dp0"
title PaperDeck
node -e "if (+process.versions.node.split('.')[0] < 22) process.exit(1)" >nul 2>&1
if errorlevel 1 (
  echo Please install Node.js 22 or newer from https://nodejs.org/
  goto failed
)
echo [1/3] Checking dependencies...
call npm.cmd ls --all --silent >nul 2>&1
if errorlevel 1 (
  call npm.cmd ci --ignore-scripts --no-fund --no-audit
  if errorlevel 1 goto failed
)
echo [2/3] Building PaperDeck...
call npm.cmd run build
if errorlevel 1 goto failed
echo [3/3] Starting local dashboard...
node dist\main.js --open
if errorlevel 1 goto failed
exit /b 0
:failed
echo Startup failed. See README.md for troubleshooting.
pause
exit /b 1
