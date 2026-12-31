#!/bin/bash
set -e
cd "$(dirname "$0")/.."
if [ ! -f Update847/app/game/src/main.ts ] || [ ! -f base.tar.xz ] || [ ! -f 开始游戏.command ]; then
  echo "请把整个 Update847 文件夹放在原来的「开始游戏.command」旁边，再重试。"
  exit 1
fi
bash 停止游戏.command </dev/null
if [ ! -f 单机数值.cf ] || shasum -a 256 单机数值.cf | grep -Eq '^(2762b5c85bb75d0858188642cc4cf4de036bbea36e080bbe6e6ece5cca23079b|d11182ab4e4b3b3f90376dacd040166b3b4e8b4a464adbf088395b02abd75d04) '; then
  cp Update847/单机数值.cf .
else
  sed -i '' 's/^SP_EXPRATE=2000$/SP_EXPRATE=500/' 单机数值.cf
  if ! grep -q '^SP_BATTLEGOLD=' 单机数值.cf; then printf '\nSP_BATTLEGOLD=1\n' >> 单机数值.cf; fi
fi
cp -R Update847/app/. .
if [ -f 安装高清.command ] && [ ! -e .安装高清.command.disabled ]; then
  mv 安装高清.command .安装高清.command.disabled
fi
mkdir -p game/node_modules
cp -R Update847/deps/@noble game/node_modules/
cp Update847/开始游戏.command .
chmod +x 开始游戏.command
exec bash 开始游戏.command
