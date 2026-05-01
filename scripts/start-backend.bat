@echo off
setlocal
cd /d %~dp0..
set PORT=8050
echo Starting backend on http://localhost:%PORT%
echo Installing Python backend dependencies...
call pip install -r backend_django\requirements.txt
if errorlevel 1 exit /b 1
npm run dev:server
