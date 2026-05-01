@echo off
setlocal
cd /d %~dp0..
set PORT=8050
echo Starting single-port mode on http://localhost:%PORT%
echo Installing Python backend dependencies...
call pip install -r backend_django\requirements.txt
if errorlevel 1 exit /b 1
call npm run build:web
if errorlevel 1 exit /b 1
call npm run dev:server
