#!/bin/bash
set -e
cd "$(dirname "$0")/.."
if [ ! -f Update816/app/game/src/main.ts ] || [ ! -f base.tar.xz ] || [ ! -f 开始游戏.command ]; then
  echo "请把整个 Update816 文件夹放在原来的「开始游戏.command」旁边，再重试。"
  exit 1
fi
bash 停止游戏.command </dev/null
if [ ! -f 单机数值.cf ] || [ "$(shasum -a 256 单机数值.cf | cut -d' ' -f1)" = 2762b5c85bb75d0858188642cc4cf4de036bbea36e080bbe6e6ece5cca23079b ]; then
  cp Update816/单机数值.cf .
else
  # 升级旧版默认开关，保留玩家调整过的倍率。
  sed -i '' -E 's/^SP_BATTLEGOLD=0([[:space:]]*)$/SP_BATTLEGOLD=1\1/' 单机数值.cf
  if ! grep -q '^SP_BATTLEGOLD=' 单机数值.cf; then printf '\nSP_BATTLEGOLD=1\n' >> 单机数值.cf; fi
fi
cp -R Update816/app/. .
mkdir -p game/node_modules
cp -R Update816/deps/@noble game/node_modules/
cp Update816/开始游戏.command .
chmod +x 开始游戏.command
exec bash 开始游戏.command
