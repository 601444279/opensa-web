#!/bin/bash
# 双击开一局能让同一个 Wi-Fi / 局域网里的朋友、自己的手机进来的游戏。
# 和「开始游戏」一样启动服务端和客户端，只是页面服务对局域网开放，然后告诉你朋友该打开哪个地址。
# 只对同一个局域网开放，不碰路由器、不对外网开放。玩完用「停止游戏」全部关掉（下次「开始游戏」又只给本机用）。
cd "$(dirname "$0")"
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
# 客户端如果已经以“只给本机”的方式开着，先关掉，下面按联机方式重开（服务端不动）
for _p in 5180 5175 5174; do for _pid in $(lsof -nP -iTCP:$_p -sTCP:LISTEN -t); do
  [ "$(lsof -a -p "$_pid" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')" = "$PWD/game" ] || continue
  _pp=$(ps -o ppid= -p $_pid | tr -d " "); ps -o command= -p $_pp 2>/dev/null | grep -qE "dev.sh|npm exec vite" && kill $_pp; kill $_pid; done; done   # 只按老板这套的端口关，不按名字 pkill（会连带关掉开发会话的测试服）
sleep 1
SA_LAN=1 bash ./开始游戏.command || exit 1
IP="$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null)"
echo
if [ -n "$IP" ]; then
  echo "自己的手机或朋友（连着同一个 Wi-Fi）在浏览器里打开：  http://$IP:5180"
  echo "手机横过来玩更顺手；Safari 点“分享 → 添加到主屏幕”，以后从主屏幕图标打开是全屏。"
  echo "朋友登录时填他自己的账号名和一个随便的密码（会自动注册，别用真实密码）。"
else
  echo "没查到这台 Mac 的局域网地址：先确认连着 Wi-Fi 或网线。"
fi
echo "注意：开着的时候，同一个网络里的任何人都能打开这个地址注册账号进来；在外面的公共 Wi-Fi 上别开。"
read -n1 -p "按任意键关闭这个窗口（游戏继续开着）"
