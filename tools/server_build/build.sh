#!/bin/bash
# 在容器里编译 upstream/BismarckDD-Stoneage 的服务端。
# 用法（在仓库根目录）：
#   docker build -t sa-build tools/server_build
#   docker run --rm --platform linux/amd64 \
#     -v "$PWD/upstream/BismarckDD-Stoneage":/src:ro \
#     -v "$PWD/tools/server_build":/tools:ro \
#     -v "$PWD/upstream/_build_out":/out sa-build bash /tools/build.sh
# 产物和日志放在 upstream/_build_out/。源码目录只读，不会被改动。
# 我们对服务端源码的修改都做成补丁放在 tools/server_build/patches/，
# 编译时在 /work 这份副本上按文件名顺序打上（upstream/ 本身不改）。
set -u
rm -rf /work && cp -r /src /work && cd /work

# 源码里写的是 #include "lua/lua.h"，但仓库里没有 lua/ 这层目录，补一个指向自身的链接
ln -s . shared/lua51/lua

for p in /tools/patches/*.patch; do
  [ -e "$p" ] || continue
  echo "##### 打补丁 $(basename "$p")"
  patch -p1 --no-backup-if-mismatch < "$p" || { echo "补丁打不上：$p"; exit 1; }
done

step() { echo "##### $1"; }
step lua;    (cd shared/lua51 && make -f build-gmsv.mk -j8 > /out/lua.log 2>&1; echo "exit=$?")  # 只编普通 Lua 5.1，不用 LuaJIT
step common; (cd server/common && make BUILD=release -j8 > /out/common.log 2>&1; echo "exit=$?")
step gmsv;   (cd server/gmsv && make BUILD=release -j8 > /out/gmsv.log 2>&1; echo "exit=$?")
step saac;   (cd server/saac && make BUILD=release -j8 > /out/saac.log 2>&1; echo "exit=$?")
cp -f /home/franklin/csa/gmsv/gmsv /home/franklin/csa/saac/saac /out/ 2>/dev/null
ls -la /out
