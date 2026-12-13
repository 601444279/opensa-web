/* 编译时强制包含（clang -include）。Linux 上 64 位文件接口带 64 后缀，Mac 本来就是 64 位的，直接对上。（build_mac.sh 用） */
#pragma once
#define dirent64 dirent
#define readdir64 readdir
#define stat64 stat
#define fstat64 fstat
#define lstat64 lstat
#define off64_t off_t
#define fopen64 fopen
#define lseek64 lseek
