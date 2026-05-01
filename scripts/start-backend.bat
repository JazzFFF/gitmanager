@echo off
setlocal
cd /d %~dp0..
set PORT=8050
echo Starting backend on http://localhost:%PORT%
npm run dev:server
