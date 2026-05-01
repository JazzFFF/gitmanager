@echo off
setlocal
cd /d %~dp0..
set PORT=8050
echo Starting full stack (frontend 3050, backend 8050)
npm run dev
