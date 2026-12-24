@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 雪夜来信 · 停止网站
node scripts\stop.mjs
echo.
pause
