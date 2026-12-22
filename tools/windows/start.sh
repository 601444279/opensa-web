#!/bin/bash
set -eu
cd /play
export SA_RUNTIME=native SA_BIN_DIR=/opt/bin SA_BIND_ADDR=127.0.0.1
# 只在 Docker 的 Linux 文件系统展开，保留原文件名、大小写和权限。
if [ ! -f .base-80 ]; then
  echo "正在准备 8.0 原素材……"
  tar --warning=no-unknown-keyword -xJf /bundle/base.tar.xz --strip-components=1
  touch .base-80
fi
cp -R /opt/app/. .
cp /bundle/Update819/单机数值.cf .
cp -R /bundle/Update819/app/. .
cp -R /bundle/Update819/deps/@noble /opt/node_modules/
mkdir -p /play/bin804
cp /bundle/Update819/linux/{saac,gmsv} /play/bin804/
chmod +x /play/bin804/{saac,gmsv}
export SA_BIN_DIR=/play/bin804
if [ -f /bundle/hd-8.0.3-1.zip ] && [ ! -d data/hd-8.0.3 ]; then
  python3 tools/install_hd.py /bundle || echo "高清包不完整，继续使用原版。"
fi
python3 tools/update/hd.py /bundle || echo "高清更新未安装，继续使用当前画质。"
shutdown() {
  trap - EXIT TERM INT
  bash tools/server_build/run.sh stop
  bash tools/server_build/run.sh backup
  if [ -d /backup ] && [ -f upstream/_run/saac/sa.db ]; then
    latest=$(ls -1t 存档备份/存档-*.tgz | head -1)
    cp "$latest" /backup/latest.tmp && mv -f /backup/latest.tmp /backup/latest.tgz
  fi
  exit "$1"
}
trap 'shutdown 0' TERM INT
trap 'shutdown $?' EXIT
bash tools/server_build/run.sh
for i in {1..180}; do
  grep -q 'Connect SAAC SUCCEED' upstream/_run/gmsv/log/stdout.log 2>/dev/null && break
  sleep 1
done
grep -q 'Connect SAAC SUCCEED' upstream/_run/gmsv/log/stdout.log || exit 1
cd game
python3 asset_server.py &
node gateway.mjs &
# 只接受来自当前默认网关、且浏览器来源为游戏本机地址的同步请求。
export SA_DESKTOP_GATEWAY="$(python3 -c 'import socket; print(next((socket.inet_ntoa(bytes.fromhex(row[2])[::-1]) for row in map(str.split,open("/proc/net/route")) if len(row)>2 and row[1]=="00000000"),""))')"
node node_modules/vite/bin/vite.js --port 5180 --host 0.0.0.0 --strictPort &
cd ..
wait -n
exit 1
