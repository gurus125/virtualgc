@echo off
title Game Slot
cd /d "%~dp0"
where node >nul 2>nul || (echo Node.js is not installed. Install the LTS version from https://nodejs.org then try again. & pause & exit /b 1)
node scripts\start.mjs
pause
