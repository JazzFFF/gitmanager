@echo off
setlocal
cd /d %~dp0..
set PORT=3050
echo Starting single-port mode on http://localhost:%PORT%
call npm run build:web
if errorlevel 1 exit /b 1
call npm run dev:server
