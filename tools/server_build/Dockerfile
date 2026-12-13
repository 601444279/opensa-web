# 编译石器时代服务端源码（upstream/BismarckDD-Stoneage）用的 x86_64 Linux 环境
FROM --platform=linux/amd64 ubuntu:22.04
ENV DEBIAN_FRONTEND=noninteractive
RUN sed -i 's@//.*archive.ubuntu.com@//mirrors.aliyun.com@g; s@//security.ubuntu.com@//mirrors.aliyun.com@g' /etc/apt/sources.list \
 && apt-get update \
 && apt-get install -y --no-install-recommends build-essential libmysqlclient-dev zlib1g-dev libreadline-dev libsqlite3-dev sqlite3 ca-certificates \
 && rm -rf /var/lib/apt/lists/*
RUN mkdir -p /home/franklin/csa/gmsv /home/franklin/csa/saac
WORKDIR /src
