# 从 v8.0.3 更新到 v8.0.4

本次更新包括村庄摆摊、宠物收集与奖励、任务提示、伙伴加点和地图加载改进。需要停服重启。保留原来的游戏目录、浏览器和登录账号。

1. 首次安装请先按 [Windows](windows.md) 或 [Mac](mac.md) 教程装好 v8.0.3，启动一次再正常退出。已经装过 v8.0.3 的玩家直接继续。更早的版本请先备份，本补丁只针对 v8.0.3。
2. Windows 双击 Stop-Windows.cmd，另存一份 `Saves/latest.tgz`，保留 Docker 数据卷 `opensa-data-80`。Mac 双击「停止游戏.command」，另存一份 `upstream/_run/saac` 文件夹。
3. [下载两个系统通用的更新包](https://github.com/601444279/opensa-web/releases/download/v8.0.4/OpenSA-Update-8.0.4.zip)，全部解压。把整个 **Update804** 文件夹放进原来的游戏目录，和 `base.tar.xz` 放在同一层。不要多套一层文件夹。
4. 打开 **Update804**。Windows 保持 Docker Desktop 运行，双击 **Install-Windows.cmd**。Mac 双击 **安装更新.command**，首次会重新编译服务端。安装完成自动启动。
5. 用原账号登录，确认角色和进度。以后照常双击原目录的 Start-Windows.cmd 或「开始游戏.command」。请保留 Update804 文件夹，Windows 每次启动都要读取它。

## 可选高清更新

使用原版画质可以跳过。先安装 [v8.0.3 高清基础包](https://github.com/ttjing218/opensa-hd-pack/releases/tag/v8.0.3) 并成功启动一次，再停止游戏。到[独立高清仓库](https://github.com/ttjing218/opensa-hd-pack/releases/tag/v8.0.4)下载两个 hd-update 分卷，共约 3.46 GB。两个 ZIP 原样放在 base.tar.xz 旁边，保留原名，无需解压。重启游戏时自动校验和安装，请预留至少 8 GB 空间，Windows 还需确保 Docker 磁盘有空间。

下载中断或校验失败时，保留旧高清包，重新下载报错的分卷再启动。只有游戏补丁也可以玩。
