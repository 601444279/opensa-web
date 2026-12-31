#!/bin/bash
# 在本机启动石器时代服务端（账号服务端 saac + 游戏服务端 gmsv；账号存在 SQLite 文件里）。
# 两种跑法，存档目录是同一个（upstream/_run），换跑法不影响存档：
#   SA_RUNTIME=native  直接在 Mac 上跑，用 build_mac.sh 编出的 upstream/_build_mac/{gmsv,saac}，不要 Docker 和虚拟机
#   SA_RUNTIME=docker  在 colima 虚拟机的 Docker 里跑 x86 版，用 build.sh 编出的 upstream/_build_out/{gmsv,saac}
#   不设时：编出了 Mac 版就用 native（2026-12-09 测稳后的默认），否则用 docker。
# 用法（在仓库根目录）：
#   bash tools/server_build/run.sh          # 组装运行目录（已存在则保留存档）并启动
#   bash tools/server_build/run.sh stop     # 停掉服务端（先让它存档再关）
#   bash tools/server_build/run.sh backup   # 只备份存档（启动时也会自动备份，留最近 10 份，在 存档备份/）
#   bash tools/server_build/run.sh reset    # 删掉运行目录（含存档和账号库），重新来
# 游戏端口 19065、账号服务端口 10001，只开在本机 127.0.0.1。
# 开发测试时可以另开一套，不打扰正在玩的那套（2026-12-09 加）：
#   SA_RUN_DIR=upstream/_run_test SA_GAME_PORT=19165 SA_AC_PORT=10101 bash tools/server_build/run.sh
#   运行目录不是默认的 upstream/_run 时，存档备份放在运行目录自己的 _backup/ 里，不占 存档备份/ 的 10 个名额。
# 启动日志：upstream/_run/gmsv/log/stdout.log（UTF-8）
set -u
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
U="$ROOT/upstream/BismarckDD-Stoneage"                 # 服务端源码和默认配置
PACK="${SA_PACK:-$ROOT/data/orig/server}"              # 原版服务端数据来源
R="${SA_RUN_DIR:-$ROOT/upstream/_run}"                  # 运行目录（存档在里面）；测试时可以指到一份副本
PF="--platform linux/amd64"
if [ -z "${SA_RUNTIME:-}" ]; then
  if [ -x "$ROOT/upstream/_build_mac/gmsv" ] && [ -x "$ROOT/upstream/_build_mac/saac" ]; then SA_RUNTIME=native; else SA_RUNTIME=docker; fi
fi

# 停服务端：先给 gmsv 发 Ctrl+C（SIGINT），它会把在线角色都存一遍交给 saac 再退出（server/gmsv/msignal.c 的 sigshutdown）；
# 等它退出、saac 写完盘再删容器。以前直接 docker rm -f 等于拔电源，最近几分钟的进度（换的装备、走到的位置）会丢。
# 原生跑的：进程号记在运行目录的 gmsv/gmsv.pid、saac/saac.pid
# 12-10 M8：重启电脑后进程号文件还在，号码可能已经被别的程序用了；只认名字对得上的（gmsv.pid 是 gmsv、saac.pid 是 saac），免得关错程序
alive() { [ -f "$1" ] || return 1; local p; p="$(cat "$1" 2>/dev/null)"; [ -n "$p" ] && kill -0 "$p" 2>/dev/null && [ "$(basename "$(ps -o comm= -p "$p" 2>/dev/null)")" = "$(basename "$1" .pid)" ]; }
# 进程号文件丢了、但这套的端口还被 gmsv/saac 占着（比如上次没关干净）：按端口找出来，名字对得上才关
# 还要它的工作目录就是这套运行目录（$R/gmsv 或 $R/saac），别的运行目录的服务端不碰
port_pid() {
  local q d; d="$(cd "$R/$2" 2>/dev/null && pwd -P)"; [ -n "$d" ] || return 0
  for q in $(lsof -nP -iTCP:"$1" -sTCP:LISTEN -t 2>/dev/null); do
    [ "$(basename "$(ps -o comm= -p "$q" 2>/dev/null)")" = "$2" ] && [ "$(lsof -a -p "$q" -d cwd -Fn 2>/dev/null | sed -n 's/^n//p')" = "$d" ] && echo "$q"
  done
}
stop_native() {
  local q
  for q in $(port_pid "${SA_GAME_PORT:-19065}" gmsv); do alive "$R/gmsv/gmsv.pid" || echo "$q" > "$R/gmsv/gmsv.pid"; done
  for q in $(port_pid "${SA_AC_PORT:-10001}" saac); do alive "$R/saac/saac.pid" || echo "$q" > "$R/saac/saac.pid"; done
  if alive "$R/gmsv/gmsv.pid"; then
    kill -INT "$(cat "$R/gmsv/gmsv.pid")"
    for _ in $(seq 1 20); do alive "$R/gmsv/gmsv.pid" || break; sleep 1; done
    alive "$R/gmsv/gmsv.pid" && kill -9 "$(cat "$R/gmsv/gmsv.pid")"
    sleep 2   # 给 saac 留时间把最后一批存档写进文件
  fi
  alive "$R/saac/saac.pid" && { kill "$(cat "$R/saac/saac.pid")"; for _ in $(seq 1 10); do alive "$R/saac/saac.pid" || break; sleep 1; done; }
  alive "$R/saac/saac.pid" && kill -9 "$(cat "$R/saac/saac.pid")"
  rm -f "$R/gmsv/gmsv.pid" "$R/saac/saac.pid"
}
stop() {
  stop_native
  command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1 || return 0   # 虚拟机没开就不用管 Docker 那边
  if [ "$(docker inspect -f '{{.State.Running}}' sa-gmsv 2>/dev/null)" = "true" ]; then
    # 容器里是 x86 程序跑在模拟器上，pidof 认不出，按命令行找 ./gmsv
    docker exec sa-gmsv bash -c 'for p in /proc/[0-9]*; do [ "$(tr -d "\0" < $p/cmdline 2>/dev/null)" = "./gmsv" ] && kill -INT ${p#/proc/}; done' || true
    for _ in $(seq 1 20); do [ "$(docker inspect -f '{{.State.Running}}' sa-gmsv 2>/dev/null)" = "true" ] || break; sleep 1; done
    sleep 2   # 给 saac 留时间把最后一批存档写进文件
  fi
  docker rm -f sa-gmsv sa-saac sa-mysql >/dev/null 2>&1   # sa-mysql 是以前用 MySQL 时的容器，顺手清掉
  true
}
# 存档备份：saac 目录里的账号库 sa.db 和角色存档（char 等）打成一个包，放在仓库根目录 存档备份/，只留最近 10 份。
backup() {
  [ -d "$R/saac" ] || return 0
  local B="$ROOT/存档备份" ts="$(date +%Y%m%d-%H%M%S)"   # 12-09 修：原来 ts 只在测试服时才赋值，老板那套每次都覆盖同一个“存档-.tgz”
  [ "$R" != "$ROOT/upstream/_run" ] && B="$R/_backup"
  mkdir -p "$B"
  ( cd "$R/saac" && tar -czf "$B/存档-$ts.tgz" $(ls -d sa.db char char_sleep mail data 2>/dev/null) ) && echo "存档已备份：${B#$ROOT/}/存档-$ts.tgz"
  ls -1t "$B"/存档-*.tgz 2>/dev/null | tail -n +11 | while read -r f; do rm -f "$f"; done
}
# 同一套运行目录同时只许一个 run.sh 在跑（12-09：老板连点两次「开始游戏」，后一个的 stop 关掉了前一个刚起的 saac，
# 那时 gmsv.pid 还没写、gmsv 关不掉，结果“gmsv 活着、saac 没了”，登录一直卡在连接中）。后来的等前一个跑完再动手。
LOCK="$R.runlock"
for _ in $(seq 1 120); do
  if mkdir "$LOCK" 2>/dev/null; then echo $$ > "$LOCK/pid"; break; fi
  _lp="$(cat "$LOCK/pid" 2>/dev/null)"
  { [ -n "$_lp" ] && ps -o command= -p "$_lp" 2>/dev/null | grep -q "run.sh"; } || { rm -rf "$LOCK"; continue; }   # 上一个已经死了（或重启电脑后进程号给了别的程序），锁是残留的
  [ "$_" = 1 ] && echo "另一个启动/停止还没做完，等它……"
  sleep 1
done
trap 'rm -rf "$LOCK"' EXIT
case "${1:-start}" in
  stop)  stop; echo "已停止"; exit 0 ;;
  backup) backup; exit 0 ;;
  reset) stop; rm -rf "$R"; echo "已清空运行目录（含账号库 sa.db）"; exit 0 ;;
esac

# 先让旧的服务端存档退出，再备份存档（在覆盖程序文件之前做）
stop
backup

inplace=(-i)
if [ "$(uname)" = Darwin ]; then inplace=(-i ''); fi
# 1. 运行目录：程序 + 作者的默认配置 + 整合包的数据 + 作者自带的 Lua
if [ ! -d "$R/gmsv/data" ]; then
  mkdir -p "$R/gmsv" "$R/saac"
  cp "$U/db/setup.cf" "$R/gmsv/"
  cp "$U/db/acserv.cf" "$U/db/sql.cf" "$R/saac/"
  cp -R "$PACK/gmsv/data" "$R/gmsv/data"
  mkdir -p "$R/gmsv/data/lua" && cp -R "$U/server_lua/lua/." "$R/gmsv/data/lua/"
  cp -R "$U/server_lua/ablua" "$R/gmsv/data/ablua"
  mkdir -p "$R/gmsv/log" && cp "$PACK/gmsv/log/log.cf" "$R/gmsv/log/"
fi
mkdir -p "$R/gmsv/Dengon" "$R/gmsv/Schedule"            # 留言板和日程的存放处，缺了会刷屏报错
sed "${inplace[@]}" -E 's/^AutoReg[[:space:]]+[0-9]+/AutoReg          1/' "$R/saac/acserv.cf"   # 本机测试服：账号不存在就自动注册
# 单机用不到上千人同时在线：把人数、宠物数、对象数等上限和预先分配的内存池调小（原来 gmsv 启动就占约 1.9GB）。
# 每项的原值写在后面，要改回去照着改。
sed "${inplace[@]}" -E \
  -e 's/^usememoryunitnum=.*/usememoryunitnum=8000000/' \
  -e 's/^fdnum=.*/fdnum=100/' -e 's/^charnum=.*/charnum=100/' \
  -e 's/^petnum=.*/petnum=5000/' -e 's/^othercharnum=.*/othercharnum=15000/' \
  -e 's/^objnum=.*/objnum=25000/' -e 's/^itemnum=.*/itemnum=30000/' -e 's/^battlenum=.*/battlenum=100/' \
  "$R/gmsv/setup.cf"   # 原值：16000000、1000、800、30000、45000、45000、50000、500
# 去私服（12-09 M7 加）：setup.cf 里几个私服玩法开关写成关闭。12-10 核对：这四个开关的读取和使用代码都包在
#  _MAP_HEALERALLHEAL / _CTRL_TRANS_DEVELOP / _PLAYER_MOVE / _PLAYER_ANNOUNCE 里，这四个宏源码里哪儿都没定义，
#  编出的 gmsv（含老板那套正在跑的）里没有这几个配置名和对应函数，所以现在写什么都不生效、原版行为本来就是这样。
#  留着是防以后有人把这些宏编进去：MAPHEAL 打完仗自动回满血（全写 -1，32 个）、CTRLTRANS 宠物出生浮动交给不存在的 lua（0 = 原版）、
#  PMOVE /go 瞬移、PANNOUNCE /gg 喇叭（-1 关掉）
sed "${inplace[@]}" -E -e "s/^MAPHEAL=.*/MAPHEAL=$(printf -- '-1,%.0s' {1..31})-1/" -e 's/^CTRLTRANS=.*/CTRLTRANS=0/' \
  -e 's/^PMOVE=.*/PMOVE=-1/' -e 's/^PANNOUNCE=.*/PANNOUNCE=-1/' "$R/gmsv/setup.cf"
# enemy1.txt 里有一行小标题「8隆魔王」漏了注释符 #，启动时报“文件语法错误 第3214行”；补上 #（整合包原文件不动）。
perl -pi -e 's/^8\xc2\xa5\xc4\xa7\xcd\xf5$/#$&/' "$R/gmsv/data/enemy1.txt"
# 老板 12-09：只要原版官服的。私服整合包加的 NPC 等按 私服内容清单.txt 挪到 gmsv/私服已拿掉/（不删，清单删一行重启就回来；理由见 路线图-去私服.md）
python3 "$ROOT/tools/server_build/remove_private.py" "$R/gmsv/data" || exit 1
# 数据里混着几处繁体 Big5 的名字和台词（比如长毛象公车），按 GBK 显示是乱码；逐行换成简体 GBK，道具表掉字的名字补全（M3-1、12-10，说明在脚本开头）。
# 要排在 remove_private.py 后面：它每次启动先把原件放回、再从原件重写道具表，排在前面补的字会被盖掉
python3 "$ROOT/tools/server_build/fix_data_text.py" "$R/gmsv/data" || exit 1
python3 "$ROOT/tools/server_build/piggod.py" "$R/gmsv/data" || exit 1
python3 - "$R/gmsv/data" "$ROOT/tools/server_build/quest_updates.json" <<'PYQUEST' || exit 1
import json, sys
from pathlib import Path
root = Path(sys.argv[1]).resolve()
npc = root / 'npc'
for key, text in json.loads(Path(sys.argv[2]).read_text(encoding='utf8')).items():
    target = npc / key
    if not target.resolve().is_relative_to(npc):
        raise ValueError(key)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(text.encode('gb18030'))
table = root / 'encount.txt'
raw = table.read_bytes()
before = b'1041,8253,1,1,60,60,1,3,5,10,1290,'
after = b'1041,8253,1,1,60,60,0,0,5,10,1290,'
if raw.count(before) + raw.count(after) != 1:
    raise ValueError('七逃狼出没区域配置变化')
table.write_bytes(raw.replace(before, after))
import base64
sys.path.insert(0,str(Path(sys.argv[2]).parent))
from map_fix import parse, build
routes = json.loads(Path(sys.argv[2]).with_name('quest_routes.json').read_text(encoding='utf8'))
def append_rows(path, rows):
    raw = path.read_bytes()
    seen = set(raw.splitlines())
    missing = [line for line in rows if line not in seen]
    if missing:
        path.write_bytes(raw.rstrip(b'\r\n') + b'\n' + b'\n'.join(missing) + b'\n')
for name, column in [('itemset6.txt',16), ('enemybase1.txt',6), ('enemy1.txt',3)]:
    path = root / name
    records = routes['tables'][name]
    for line in path.read_bytes().splitlines():
        fields = line.split(b',')
        if len(fields) <= column or line.startswith(b'#'):
            continue
        key = fields[column].decode('ascii','ignore')
        if key in records and records[key].encode('gb18030') != line:
            raise ValueError('重复编号 ' + name + ' ' + key)
    append_rows(path, [line.encode('gb18030') for line in records.values()])
maps = root / 'map'
folder = maps / 'quests'
folder.mkdir(exist_ok=True)
for key, encoded in routes['maps'].items():
    raw = base64.b64decode(encoded)
    if parse(raw)[0] != int(key):
        raise ValueError('任务地图编号不符 ' + key)
    (folder / str(int(key))).write_bytes(raw)
append_rows(maps/'mapwarp.txt', [s.encode('gb18030') for s in routes['roads']])
for key, points in routes['ice'].items():
    path = maps / 'longzoro/ruieryashi' / str(int(key))
    raw = path.read_bytes()
    floor, width, height, tiles, objects = parse(raw)
    for x, y in points:
        index = y * width + x
        if floor != int(key) or objects[index] or tiles[index] not in (61,9652):
            raise ValueError('流冰回廊地图变化 ' + key)
        tiles[index] = 9652
    path.write_bytes(build(raw,tiles,objects))
PYQUEST
# 12-17 老板：加美航空点一下就全队传送（补丁 0099），飞机也不再起飞（补丁 0100）。原版奇努伊没有常驻的飞机，
#  都是从四个村子飞过来的，飞机不飞了奇努伊就没飞机可点，这里补一架常驻（停在落点 42,84 旁边）。只加一次
AIRF="$R/gmsv/data/npc/chatroom/airplane.create"
if [ -f "$AIRF" ]; then
  # 飞机生成时会被挪到航线的第 2 个点（NPC_AirSetPoint），所以单独配一条全在奇努伊的“航线”，原地不动
  printf '%s\n' "routenum:1" "routeto1:6000,44,81;6000,44,81;6000,44,81" "routename1:奇努伊" "waittime:180" "needstone:1000" "oneway:0" \
    | iconv -f UTF-8 -t GBK > "$R/gmsv/data/npc/chatroom/airplane_sp_kinui.arg"
  perl -0pi -e 's/#SP-kinui-plane.*?\}\n//s' "$AIRF"   # 先删旧的再加，改了这里重启就生效
  printf '%s\n' "#SP-kinui-plane 单机：奇努伊机场常驻一架加美航空（补丁 0099、0100）" "{" "floorid=6000" \
    "borncenter=44,81,1,1" "movecenter=44,81,44,81" "createnum=1" "dir=4" "graphicname=100828" "name=加美航空" \
    "enemy=airplane|file:chatroom/airplane_sp_kinui.arg" "}" | iconv -f UTF-8 -t GBK >> "$AIRF"
fi
# 单机数值开关：把仓库根目录 单机数值.cf 里的 SP_ 开头的几项写进 setup.cf（先删旧的再追加）。服务端靠补丁 0012 认这几项。
#  名字里可以带数字（12-16 加 SP_LV1RATE 时发现原来只认字母，补丁 0092 那项被漏掉）
sed "${inplace[@]}" -E '/^SP_[A-Z0-9]+=/d' "$R/gmsv/setup.cf"
[ -f "$ROOT/单机数值.cf" ] && grep -E '^SP_[A-Z0-9]+=-?[0-9]+' "$ROOT/单机数值.cf" >> "$R/gmsv/setup.cf"
# 端口：默认 19065 / 10001；另开测试服时用 SA_GAME_PORT、SA_AC_PORT 换掉（每次启动都按环境变量重写，不设就写回默认）
sed "${inplace[@]}" -E -e "s/^port=.*/port=${SA_GAME_PORT:-19065}/" -e "s/^acservport=.*/acservport=${SA_AC_PORT:-10001}/" "$R/gmsv/setup.cf"
sed "${inplace[@]}" -E "s/^port[[:space:]]+[0-9]+/port ${SA_AC_PORT:-10001}/" "$R/saac/acserv.cf"
for d in data log lock char char_sleep mail data/wklog data/family data/fmpointdir data/fmsmemodir; do mkdir -p "$R/saac/$d"; done
# 删除人物时 saac 不真删存档，而是挪进 char_delet/0x??/（char.c unlinkCharFile，目录名写死、不会自己建）；缺了就删不掉，选人物画面报「人物无法删除.」
for i in $(seq 0 255); do mkdir -p "$R/saac/char_delet/$(printf '0x%x' "$i")"; done
BIN="$ROOT/upstream/_build_out"; [ "$SA_RUNTIME" = native ] && BIN="$ROOT/upstream/_build_mac"
[ -n "${SA_BIN_DIR:-}" ] && BIN="$SA_BIN_DIR"   # 用另编的一份程序（比如 upstream/_build_mac_m7），测试服用
cp -f "$BIN/gmsv" "$R/gmsv/gmsv"
cp -f "$BIN/saac" "$R/saac/saac"

if [ "$SA_RUNTIME" = native ]; then
  # 2'. 直接在 Mac 上跑。SA_BIND_ADDR（补丁 0015）让两个端口只开在本机 127.0.0.1，和 Docker 版一样不对外。
  export SA_BIND_ADDR=127.0.0.1
  ( cd "$R/saac" || exit 1; nohup ./saac > log/stdout.log 2>&1 < /dev/null & echo $! > saac.pid )
  sleep 2
  rm -f "$R/gmsv/log/stdout.log"   # 删掉上一次的日志，开始游戏.command 靠这个日志判断这次启动好了没有
  ( cd "$R/gmsv" || exit 1; nohup bash -c './gmsv > log/stdout.log 2>&1 < /dev/null & echo $! > gmsv.pid; wait $!; echo "EXIT=$?" >> log/stdout.log' > /dev/null 2>&1 < /dev/null & )
  echo "启动中（直接在 Mac 上跑；开始游戏.command 会等它连上账号服务再往下走）"
  exit 0
fi

# 2. 账号服务端 saac：账号存在 SQLite 文件 upstream/_run/saac/sa.db（补丁 0008），不再需要 MySQL。
#    游戏端口 19065、账号端口 10001 都开在 saac 这个容器上，gmsv 和它共用网络，所以配置里的 127.0.0.1 不用改。
docker run -d --name sa-saac $PF -p 127.0.0.1:19065:19065 -p 127.0.0.1:10001:10001 \
  -v "$R":/run/sa -w /run/sa/saac sa-build bash -c './saac > log/stdout.log 2>&1' >/dev/null
sleep 3
rm -f "$R/gmsv/log/stdout.log"   # 删掉上一次的日志，开始游戏.command 靠这个日志判断这次启动好了没有
docker run -d --name sa-gmsv $PF --network container:sa-saac -v "$R":/run/sa -w /run/sa/gmsv sa-build \
  bash -c './gmsv > log/stdout.log 2>&1; echo "EXIT=$?" >> log/stdout.log' >/dev/null
echo "启动中（开始游戏.command 会等它连上账号服务再往下走）"
