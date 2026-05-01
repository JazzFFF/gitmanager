@echo off
setlocal
cd /d %~dp0..
echo Starting frontend on http://localhost:3050
npm run dev:web
