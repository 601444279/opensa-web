#!/bin/bash
# 双击关掉石器时代：服务端（先存档再关）、网页三个服务（还有 Docker 虚拟机，如果开着）全部关掉，不占内存。
# 存档不会丢，下次「开始游戏」接着玩。
# 测试用环境变量和「开始游戏.command」一样（SA_RUN_DIR、各端口），不设就是正在玩的那套。
cd "$(dirname "$0")"
ROOT="$PWD"
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH"
export SA_RUN_DIR="${SA_RUN_DIR:-$ROOT/upstream/_run}"
export SA_GAME_PORT="${SA_GAME_PORT:-19065}" SA_AC_PORT="${SA_AC_PORT:-10001}"
export SA_WEB_PORT="${SA_WEB_PORT:-5180}" SA_GATEWAY_PORT="${SA_GATEWAY_PORT:-5175}" SA_ASSET_PORT="${SA_ASSET_PORT:-5174}"
R="$SA_RUN_DIR"
pause() { [ -t 0 ] && read -n1 -p "按任意键关闭这个窗口"; echo; }
listen_pids() { lsof -nP -iTCP:"$1" -sTCP:LISTEN -t 2>/dev/null; }
ours_web() { ps -o command= -p "$1" 2>/dev/null | grep -qE "vite|gateway\.mjs|asset_server\.py"; }

# 「开始游戏」还在跑的话，等它做完再关（不然它刚开起来的又被关掉一半）
LOCK="$R.cmdlock"
for i in $(seq 1 300); do
  if mkdir "$LOCK" 2>/dev/null; then echo $$ > "$LOCK/pid"; break; fi
  _lp="$(cat "$LOCK/pid" 2>/dev/null)"   # ps 会把中文文件名转义，只能认 .command 结尾
  { [ -n "$_lp" ] && ps -o command= -p "$_lp" 2>/dev/null | grep -qE "\\.command"; } || { rm -rf "$LOCK"; continue; }
  [ "$i" = 1 ] && echo "「开始游戏」还在做，等它做完再关……"
  sleep 1
done
trap 'rm -rf "$LOCK"' EXIT

echo "关服务端（先把在线角色存档，最多等半分钟）……"
bash tools/server_build/run.sh stop > /dev/null 2>&1
echo "关网页……"
for _p in "$SA_WEB_PORT" "$SA_GATEWAY_PORT" "$SA_ASSET_PORT"; do
  for _pid in $(listen_pids "$_p"); do
    ours_web "$_pid" || continue   # 只关我们自己的，不按名字 pkill（会连带关掉别的）
    _pp="$(ps -o ppid= -p "$_pid" | tr -d ' ')"
    ps -o command= -p "$_pp" 2>/dev/null | grep -qE "dev\.sh|npm exec vite" && kill "$_pp" 2>/dev/null
    kill "$_pid" 2>/dev/null
  done
done
[ "$R" = "$ROOT/upstream/_run" ] && command -v colima >/dev/null 2>&1 && colima status >/dev/null 2>&1 && colima stop >/dev/null 2>&1

# 确认真关干净了
left=""
for i in $(seq 1 10); do
  left=""
  for _pp in "$SA_GAME_PORT:游戏服务端" "$SA_AC_PORT:账号服务" "$SA_WEB_PORT:页面" "$SA_GATEWAY_PORT:转接层" "$SA_ASSET_PORT:素材服务"; do
    _p="${_pp%%:*}"; _pid="$(listen_pids "$_p" | head -1)"
    [ -n "$_pid" ] && left="$left ${_pp#*:}（端口 $_p，程序 $(ps -o comm= -p "$_pid" | xargs basename)）"
  done
  [ -z "$left" ] && break
  sleep 1
done
if [ -n "$left" ]; then
  echo "【没关干净】还开着：$left"
  echo "再双击一次「停止游戏」试试；还在的话把这个窗口截图发给总经理。"
  pause; exit 1
fi
echo "已全部关掉。存档都在，下次双击「开始游戏」接着玩。"
