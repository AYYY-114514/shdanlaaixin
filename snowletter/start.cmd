@echo off
chcp 65001 >nul
cd /d "%~dp0"
title 雪夜来信 · 本地服务
echo.
echo   ✦ 雪夜来信 · 正在启动……
echo   关闭这个窗口就会停止网站服务。
echo.
set AUTO_OPEN=1
node server.js
if errorlevel 1 (
  echo.
  echo 启动失败。请确认已经安装 Node.js 20 或更高版本。
)
echo.
pause
