#!/bin/bash
# 双击启动石器时代（单机网页版），自动打开浏览器。关掉用同目录的「停止游戏.command」。
# 已经开着的部分不会重启；哪个服务半路挂了，再双击一次会把它补起来。
# 服务端直接在 Mac 上跑（不用虚拟机）；Mac 版程序还没编、也编不出来时，退回原来的 Docker 虚拟机跑法。
#
# 一共五个服务，各占一个端口（只开在本机）：
#   游戏服务端 gmsv 19065、账号服务 saac 10001、页面 5180、转接层 5175、素材服务 5174
# 开发测试时可以用环境变量换一套端口和运行目录，不碰正在玩的这套（12-10 M8 加）：
#   SA_RUN_DIR SA_GAME_PORT SA_AC_PORT SA_WEB_PORT SA_GATEWAY_PORT SA_ASSET_PORT SA_BIN_DIR，SA_NO_OPEN=1 不开浏览器
cd "$(dirname "$0")"
ROOT="$PWD"
export PATH="/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin:$PATH"
export SA_RUN_DIR="${SA_RUN_DIR:-$ROOT/upstream/_run}"
export SA_GAME_PORT="${SA_GAME_PORT:-19065}" SA_AC_PORT="${SA_AC_PORT:-10001}"
export SA_WEB_PORT="${SA_WEB_PORT:-5180}" SA_GATEWAY_PORT="${SA_GATEWAY_PORT:-5175}" SA_ASSET_PORT="${SA_ASSET_PORT:-5174}"
export SA_PORT="$SA_GAME_PORT"   # 转接层要连的游戏端口
R="$SA_RUN_DIR"
export SA_BIN_DIR="${SA_BIN_DIR:-$ROOT/upstream/_build_mac817}"
BIN="$SA_BIN_DIR"
URL="http://127.0.0.1:$SA_WEB_PORT"
LOG="$R/gmsv/log/stdout.log"
DEVLOG="$R/dev.log"

pause() { [ -t 0 ] && read -n1 -p "按任意键关闭这个窗口"; echo; }
fail() {   # 出错时给老板看得懂的话，附上日志最后几行
  echo; echo "【没开起来】$1"
  if [ -n "${2:-}" ] && [ -f "$2" ]; then echo "—— 日志最后几行（$2）——"; tail -n 12 "$2"; echo "——"; fi
  echo "可以先双击「停止游戏」，再双击「开始游戏」重试；还不行就把这个窗口截图发到 GitHub Issues。"
  pause; exit 1
}
listen_pids() { lsof -nP -iTCP:"$1" -sTCP:LISTEN -t 2>/dev/null; }
up() { [ -n "$(listen_pids "$1")" ]; }
who() { local p; p="$(listen_pids "$1" | head -1)"; [ -n "$p" ] && ps -o comm= -p "$p" 2>/dev/null | xargs basename; }
# 页面那三个端口上的进程是不是我们自己的（dev.sh 起的 vite / gateway.mjs / asset_server.py）
ours_web() {
  [ "$(lsof -a -p "$1" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')" = "$ROOT/game" ] || return 1
  ps -o command= -p "$1" 2>/dev/null | grep -qE "vite|gateway\.mjs|asset_server\.py"; }

# 同一套同时只许一个「开始/停止」在跑：连点两次时，后一个等前一个做完再看要不要动手
LOCK="$R.cmdlock"; mkdir -p "$(dirname "$R")"
for i in $(seq 1 300); do
  if mkdir "$LOCK" 2>/dev/null; then echo $$ > "$LOCK/pid"; break; fi
  _lp="$(cat "$LOCK/pid" 2>/dev/null)"   # ps 会把中文文件名转义，只能认 .command 结尾
  { [ -n "$_lp" ] && ps -o command= -p "$_lp" 2>/dev/null | grep -qE "\\.command"; } || { rm -rf "$LOCK"; continue; }
  [ "$i" = 1 ] && echo "另一个「开始游戏」或「停止游戏」还在做，等它做完……"
  sleep 1
done
trap 'rm -rf "$LOCK"' EXIT

# 端口被别的程序占了就直说，不去关别人的程序
for _pp in "$SA_GAME_PORT:游戏服务端:gmsv" "$SA_AC_PORT:账号服务:saac"; do
  IFS=: read -r _p _n _c <<< "$_pp"
  _w="$(who "$_p")"
  if [ -n "$_w" ] && [ "$_w" != "$_c" ] && ! echo "$_w" | grep -qiE "docker|limactl|ssh|vpnkit"; then
    fail "端口 $_p（$_n 要用）被别的程序「$_w」占着。先把那个程序关掉再开游戏。"
  fi
done
for _p in "$SA_WEB_PORT" "$SA_GATEWAY_PORT" "$SA_ASSET_PORT"; do
  for _pid in $(listen_pids "$_p"); do
    ours_web "$_pid" || fail "端口 $_p（网页要用）被别的程序「$(ps -o comm= -p "$_pid" | xargs basename)」占着。先把那个程序关掉再开游戏。"
  done
done

if [ -f base.tar.xz ] && [ ! -f data/.base-installed ]; then
  echo "正在展开 8.0 原图、地图和服务端，请等窗口提示完成……"
  /usr/bin/tar -xf base.tar.xz --strip-components 1 && touch data/.base-installed || fail "展开游戏数据失败。请检查磁盘空间或重新下载完整包。"
fi
for f in data/orig/client/data/{real_138,spr_116,sbin/real_13}.bin data/orig/server/gmsv/data/enemy1.txt upstream/BismarckDD-Stoneage/db/setup.cf upstream/gavinlinasd-StoneAge/gmsv/data/enemybase1.txt; do
  [ -s "$f" ] || fail "缺少 $f。请下载完整游戏包 https://github.com/601444279/opensa-web/releases/latest 并解压，Code → Download ZIP 只有源码。"
done
[[ "$ROOT" != *" "* ]] || fail "请把游戏文件夹移到不含空格的路径，例如 ~/Games/opensa-web"
xcode-select -p >/dev/null 2>&1 || fail "打开终端运行 xcode-select --install，安装完成后再双击开始游戏。"
node -e 'process.exit(+process.versions.node.split(".")[0] < 22 ? 1 : 0)' 2>/dev/null && command -v npm >/dev/null || fail "请从 https://nodejs.org 安装 Node.js 24 LTS 后重试。"
if ! .venv/bin/python3 -c 'from PIL import Image' 2>/dev/null; then
  echo "正在安装图片读取工具 Pillow……"
  /usr/bin/python3 -m venv .venv && .venv/bin/python3 -m pip install pillow || fail "Pillow 安装失败，请检查网络后重试。"
fi
export PATH="$ROOT/.venv/bin:$PATH"
python3 tools/update/hd.py . || echo "高清更新未安装，继续使用当前画质。"
if [ ! -d game/node_modules/@noble/ciphers ] || [ ! -x game/node_modules/.bin/vite ] || [ ! -d game/node_modules/ws ]; then
  echo "正在安装网页依赖……"
  (cd game && npm ci --no-audit --no-fund) || fail "网页依赖安装失败，请检查网络后重试。"
fi

# 用哪种跑法：有 Mac 版程序就直接跑；没有就先编一次（要 Xcode 命令行工具，约 1 分钟）；编不出来用 Docker
if [ ! -x "$BIN/gmsv" ] || [ ! -x "$BIN/saac" ]; then
  echo "【准备】第一次在这台 Mac 上编译服务端（约 1 分钟）"
  SA_BUILD_OUT="$BIN" bash tools/server_build/build_mac.sh > "$R.build.log" 2>&1
fi
if [ -x "$BIN/gmsv" ] && [ -x "$BIN/saac" ]; then export SA_RUNTIME=native; else
  export SA_RUNTIME=docker
  command -v docker >/dev/null 2>&1 || fail "服务端程序编译失败，也没装 Docker。要先装 Xcode 命令行工具（终端里运行 xcode-select --install）。" "$R.build.log"
fi

if [ "$SA_RUNTIME" = native ]; then
  echo "【1/2】游戏服务端（直接在 Mac 上跑）"
  running() { [ "$(who "$SA_GAME_PORT")" = gmsv ] && [ "$(who "$SA_AC_PORT")" = saac ]; }
else
  echo "【1/3】Linux 虚拟机"
  docker info >/dev/null 2>&1 || colima start || fail "Docker 虚拟机（colima）启动失败。"
  echo "【2/3】游戏服务端（在虚拟机里跑）"
  running() { [ "$(docker inspect -f '{{.State.Running}}' sa-gmsv 2>/dev/null)" = "true" ] && [ "$(docker inspect -f '{{.State.Running}}' sa-saac 2>/dev/null)" = "true" ]; }
fi
# 端口通了不代表游戏服务好了：游戏服务端和账号服务都得活着，日志里有连上账号服务那一行才算好
server_up() { up "$SA_GAME_PORT" && up "$SA_AC_PORT" && running && grep -q "Connect SAAC SUCCEED" "$LOG" 2>/dev/null; }
if server_up; then echo "已经开着"; else
  up "$SA_GAME_PORT" && echo "游戏服务端或账号服务有一个没在正常跑，整个服务端重开一次（会先存档）"
  bash tools/server_build/run.sh > "$R.run.log" 2>&1 || fail "启动服务端的脚本出错了。" "$R.run.log"
  grep -E "存档已备份" "$R.run.log"
  echo "等服务端读完游戏数据（一般 10~30 秒）……"
  for i in $(seq 1 180); do
    server_up && break
    grep -q "^EXIT=" "$LOG" 2>/dev/null && fail "游戏服务端启动到一半退出了。" "$LOG"
    sleep 1
  done
  server_up || fail "等了 3 分钟游戏服务端还没准备好。" "$LOG"
fi

echo "【最后】网页（页面、转接层、素材服务）"
client_up() { up "$SA_WEB_PORT" && up "$SA_GATEWAY_PORT" && up "$SA_ASSET_PORT"; }
if client_up; then echo "已经开着"; else
  # 有一个挂了就三个一起重开：只关这三个端口上我们自己的进程（连同管它们的 dev.sh），不按名字 pkill
  for _p in "$SA_WEB_PORT" "$SA_GATEWAY_PORT" "$SA_ASSET_PORT"; do
    for _pid in $(listen_pids "$_p"); do
      ours_web "$_pid" || continue
      _pp="$(ps -o ppid= -p "$_pid" | tr -d ' ')"
      ps -o command= -p "$_pp" 2>/dev/null | grep -qE "dev\.sh|npm exec vite" && kill "$_pp" 2>/dev/null
      kill "$_pid" 2>/dev/null
    done
  done
  for i in $(seq 1 10); do up "$SA_WEB_PORT" || up "$SA_GATEWAY_PORT" || up "$SA_ASSET_PORT" || break; sleep 1; done
  # 单独开一个会话跑 dev.sh：它退出时会 kill 0 关掉同组进程，放在一起会把这个窗口也带走；关掉这个窗口也不影响它
  nohup perl -MPOSIX -e 'POSIX::setsid(); exec @ARGV' bash game/dev.sh > "$DEVLOG" 2>&1 < /dev/null &
  for i in $(seq 1 120); do client_up && break; sleep 1; done
  client_up || fail "网页服务等了 2 分钟没起来。" "$DEVLOG"
fi
# 页面真能打开才算好（第一次开 vite 要预处理依赖，可能慢几秒）
for i in $(seq 1 60); do [ "$(curl --noproxy '*' -s -o /dev/null -w '%{http_code}' "$URL/")" = 200 ] && break; sleep 1; done
[ "$(curl --noproxy '*' -s -o /dev/null -w '%{http_code}' "$URL/")" = 200 ] || fail "网页服务开着，但打开 $URL 没反应。" "$DEVLOG"

curl --noproxy '*' -fsS --max-time 5 "$URL/" | grep -q 'content="OpenSA-Web"' || fail "页面不是 OpenSA，请检查端口 $SA_WEB_PORT。"
[ -z "${SA_NO_OPEN:-}" ] && open "$URL"
echo
echo "好了：$URL"
echo "登录时填你自己的账号名和一个随便的密码（本机会自动注册，别用真实密码）。"
echo "如果浏览器里早就开着游戏、刚才服务端重开过：那边会弹“与服务器切断连线”，点“确定”重新登入就行。"
echo "这个窗口可以关掉，游戏会继续开着。"
