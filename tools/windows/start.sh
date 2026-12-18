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
if [ -f /bundle/hd-pack-v1.0.zip ] && [ ! -d data/hd_pack ]; then
  echo "正在安装高清图包……"
  echo '55b6823f7cb83bd37aa303c2a9053d8d6bffc553c5ad494f5b20aedfaaca8ec3  /bundle/hd-pack-v1.0.zip' | sha256sum -c -
  python3 - <<'PY'
from pathlib import Path
from zipfile import ZipFile
with ZipFile('/bundle/hd-pack-v1.0.zip') as z:
    for name in z.namelist():
        if name.startswith('data/hd_pack/'):
            z.extract(name, '.hd-stage')
Path('.hd-stage/data/hd_pack').rename('data/hd_pack')
PY
fi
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
node node_modules/vite/bin/vite.js --port 5180 --host 0.0.0.0 --strictPort &
cd ..
wait -n
exit 1
