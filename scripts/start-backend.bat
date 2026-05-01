@echo off
setlocal
cd /d %~dp0..
set PORT=3050
echo Starting backend on http://localhost:%PORT%
npm run dev:server
