#!/bin/bash
set -e
cd "$(dirname "$0")"
if [ -e data/hd_pack ]; then
  echo "已有 data/hd_pack，保留原有高清包。游戏内按 H 切换画质。"
  exit 0
fi
file=hd-pack-v1.0.zip
url=https://github.com/ttjing218/opensa-hd-pack/releases/download/v1.0/$file
if [ ! -f "$file" ]; then
  echo "正在下载高清图包（约 863 MB）。中断后可再次双击继续。"
  curl -fL --retry 3 -C - -o "$file.part" "$url" || { echo "下载失败。也可以用浏览器下载 $url 放在本脚本旁边后重试。"; exit 1; }
  mv "$file.part" "$file"
fi
echo "55b6823f7cb83bd37aa303c2a9053d8d6bffc553c5ad494f5b20aedfaaca8ec3  $file" | shasum -a 256 -c - || { echo "文件校验失败，请移走 $file 后重新下载。"; exit 1; }
mkdir -p data
stage=$(mktemp -d data/.hd.XXXXXX)
unzip -q "$file" 'data/hd_pack/*' -d "$stage"
test -f "$stage/data/hd_pack/gfx/22620.png"
mv "$stage/data/hd_pack" data/
rmdir "$stage/data" "$stage"
echo "高清包已安装。刷新游戏页面，按 H 切换原图和高清。"
