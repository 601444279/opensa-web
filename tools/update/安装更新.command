#!/bin/bash
set -e
cd "$(dirname "$0")/.."
if [ ! -f Update806/app/game/src/main.ts ] || [ ! -f base.tar.xz ] || [ ! -f 开始游戏.command ]; then
  echo "请把整个 Update806 文件夹放在原来的「开始游戏.command」旁边，再重试。"
  exit 1
fi
bash 停止游戏.command </dev/null
cp -R Update806/app/. .
mkdir -p game/node_modules
cp -R Update806/deps/@noble game/node_modules/
cp Update806/开始游戏.command .
chmod +x 开始游戏.command
exec bash 开始游戏.command
