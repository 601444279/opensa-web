#!/bin/bash
# 一键启动新客户端的三个本地进程：素材服务(5174)、转接层(5175)、页面(5180)。
# 游戏服务端要先另外启动：bash tools/server_build/run.sh
# 打开 http://127.0.0.1:5180 。按 Ctrl+C 一起停掉。
# SA_LAN=1 时页面服务对同一局域网开放（朋友用 http://<这台 Mac 的局域网地址>:5180 进来）；
# 另开一套测试用：SA_WEB_PORT（页面，默认 5180）、SA_GATEWAY_PORT（转接层，默认 5175）、SA_PORT（游戏服务端，默认 19065）、
# SA_ASSET_PORT（素材服务，默认 5174）。
# 素材服务和转接层始终只在本机，朋友的浏览器经页面服务转过去（vite.config.ts 的 proxy）。
cd "$(dirname "$0")"
trap 'kill 0' EXIT
# 素材服务要用 PIL（图片库）。PATH 里第一个 python3 不一定装了它（双击「开始游戏」时是 Homebrew 的新版），挑一个能用的
PY=""
for c in ../.venv/bin/python3 python3 /opt/homebrew/opt/python@3.11/libexec/bin/python3 /opt/homebrew/bin/python3.11 /usr/bin/python3; do
  command -v "$c" >/dev/null 2>&1 && "$c" -c 'import PIL' 2>/dev/null && { PY="$c"; break; }
done
[ -n "$PY" ] || { echo "找不到装了 PIL 的 python3，素材服务起不来。装一下：python3 -m pip install pillow"; exit 1; }
"$PY" asset_server.py &
node gateway.mjs &
HOST=127.0.0.1; [ -n "${SA_LAN:-}" ] && HOST=0.0.0.0
npx vite --port "${SA_WEB_PORT:-5180}" --host "$HOST" --strictPort
