@echo off
rem Starts the game on this computer. Close this window to stop it.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is missing. Install the LTS version from https://nodejs.org and start this file again.
  pause
  exit /b
)
if not exist node_modules (
  echo Getting the parts of the server. This happens only once.
  call npm install --no-fund --no-audit
)
rem The page opens a few seconds later, when the server is ready.
start "" /b cmd /c "timeout /t 5 /nobreak >nul & start http://localhost:3000"
node server/index.js
pause
