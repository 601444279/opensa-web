/* Mac 没有 glibc 的 <error.h>。源码只 include，没用里面的 error() 函数，给个空的。（build_mac.sh 用） */
#pragma once
