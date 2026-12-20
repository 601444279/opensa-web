#!/bin/bash
set -e
cd "$(dirname "$0")/.."
if [ ! -f Update807/app/game/src/main.ts ] || [ ! -f base.tar.xz ] || [ ! -f 开始游戏.command ]; then
  echo "请把整个 Update807 文件夹放在原来的「开始游戏.command」旁边，再重试。"
  exit 1
fi
bash 停止游戏.command </dev/null
if [ ! -f 单机数值.cf ] || [ "$(shasum -a 256 单机数值.cf | cut -d' ' -f1)" = 2762b5c85bb75d0858188642cc4cf4de036bbea36e080bbe6e6ece5cca23079b ]; then
  cp Update807/单机数值.cf .
fi
cp -R Update807/app/. .
mkdir -p game/node_modules
cp -R Update807/deps/@noble game/node_modules/
cp Update807/开始游戏.command .
chmod +x 开始游戏.command
exec bash 开始游戏.command
