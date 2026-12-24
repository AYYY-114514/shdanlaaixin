#!/usr/bin/env sh
# 雪夜来信 · macOS / Linux 启动脚本
cd "$(dirname "$0")" || exit 1
AUTO_OPEN=1 node server.js
