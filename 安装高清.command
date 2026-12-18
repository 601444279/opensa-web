#!/bin/bash
set -e
cd "$(dirname "$0")"
if [ -d data/hd-8.0.3 ]; then echo "高清包已安装。"; exit 0; fi
echo "正在下载可选高清包，共三份约 5.13 GB。请勿解压。"
for n in 1 2 3; do
  f="hd-8.0.3-$n.zip"
  [ ! -f "$f" ] || continue
  curl -fL --retry 3 -C - -o "$f.part" "https://github.com/ttjing218/opensa-hd-pack/releases/download/v8.0.3/$f" || { echo "下载失败。双击重试或手动把 $f 放到本脚本旁边。"; exit 1; }
  mv "$f.part" "$f"
done
/usr/bin/python3 tools/install_hd.py .
