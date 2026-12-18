#!/bin/bash
# 在 Mac（Apple 芯片）上直接编译服务端，不用 Docker。和 build.sh 做的事一样，只是编译器换成 Mac 自带的 clang。
# 用法（在仓库根目录）：bash tools/server_build/build_mac.sh
# 产物：upstream/_build_mac/{gmsv,saac}，日志也在那里。源码目录 upstream/BismarckDD-Stoneage 不改，
# 在 upstream/_build_mac/work 这份副本上按顺序打 tools/server_build/patches/ 里的补丁再编译。
# 需要：Xcode 命令行工具（clang、make）。SQLite 用系统自带的。
set -u
ROOT="$(cd "$(dirname "$0")/../.." && pwd)"
OUT="${SA_BUILD_OUT:-$ROOT/upstream/_build_mac}"   # SA_BUILD_OUT：另编一份（比如 M7 编到 upstream/_build_mac_m7），不覆盖正在用的
W="$OUT/work"
mkdir -p "$OUT"
# SA_SRC：原始源码在哪（工作副本里没有 upstream，就指向主目录那份）。先 cd -P 解析成真实目录再复制：
# 12-16 出过事，工作副本里放了指向源码的软链接，cp -R 只复制了链接本身，补丁全打进了原始源码。
SRC="$(cd -P "${SA_SRC:-$ROOT/upstream/BismarckDD-Stoneage}" && pwd)" || exit 1
rm -rf "$W" "$OUT/gmsv" "$OUT/saac" && cp -R "$SRC" "$W" && cd "$W" || exit 1
ln -s . shared/lua51/lua

for p in "$ROOT"/tools/server_build/patches/*.patch; do
  [ -e "$p" ] || continue
  echo "##### 打补丁 $(basename "$p")"
  patch -s -p1 --no-backup-if-mismatch < "$p" || { echo "补丁打不上：$p"; exit 1; }
done

# 这套源码是照 Linux + gcc 写的老代码，clang 默认把几类老写法当错误，这里降成警告（和 gcc 下的行为一样）：
# 没先声明就调用的函数、int 和指针混用、指针类型不一致等。
OLD="-Wno-error=implicit-function-declaration -Wno-error=int-conversion -Wno-error=incompatible-pointer-types -Wno-error=implicit-int -Wno-error=return-type -Wno-error=incompatible-function-pointer-types"
export CC="clang $OLD -I$ROOT/tools/server_build/mac_compat -include $ROOT/tools/server_build/mac_compat/compat.h"
# Mac 的链接器不认 --start-group/--end-group（它本来就会在所有静态库里来回找），去掉
sed -i '' -e 's/-Wl,--start-group//; s/-Wl,--end-group//' server/gmsv/Makefile server/saac/Makefile
# 两个 Makefile 只在 Linux 下给出程序放哪、连什么数据库库；在副本里改成认 Mac，程序放 upstream/_build_mac/，账号库用系统的 SQLite
sed -i '' -E -e 's/^ifeq \(\$\(shell uname\),Linux\)/ifeq ($(shell uname),Darwin)/' \
  -e "s|^([[:space:]]*TARGET=).*/gmsv/gmsv$|\1$OUT/gmsv|; s|^([[:space:]]*TARGET=).*/saac/saac$|\1$OUT/saac|" \
  -e 's|^([[:space:]]*SQL=).*mysqlclient.*$|\1-lsqlite3 -lz -lpthread|' server/gmsv/Makefile server/saac/Makefile

J=$(sysctl -n hw.ncpu)
step() { echo "##### $1"; }
step lua;    (cd shared/lua51 && make -f build-gmsv.mk CC="$CC" CFLAGS="-O2 -w -fcommon" -j"$J" > "$OUT/lua.log" 2>&1; echo "exit=$?")
step common; (cd server/common && make CC="$CC" BUILD=release -j"$J" > "$OUT/common.log" 2>&1; echo "exit=$?")
step gmsv;   (cd server/gmsv && make CC="$CC" BUILD=release -j"$J" > "$OUT/gmsv.log" 2>&1; echo "exit=$?")
step saac;   (cd server/saac && make CC="$CC" BUILD=release -j"$J" > "$OUT/saac.log" 2>&1; echo "exit=$?")
ls -la "$OUT"/gmsv "$OUT"/saac 2>/dev/null
