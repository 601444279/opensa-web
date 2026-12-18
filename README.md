# OpenSA Web · 石器时代 8.0

在自己的电脑上玩石器时代。下载对应系统的**完整包**，解压后从文件夹里双击启动，浏览器会自动打开游戏。

**[Windows 新手搭建教程](docs/windows.md)　·　[Mac 新手搭建教程](docs/mac.md)**

| 下载完整包 | 首次准备 | 开始游戏 | 保存并退出 |
| --- | --- | --- | --- |
| [Windows x64](https://github.com/601444279/opensa-web/releases/latest/download/OpenSA-Windows.zip) | 安装并启动 Docker Desktop，使用 Linux 容器 | Start-Windows.cmd | Stop-Windows.cmd |
| [Apple 芯片 Mac](https://github.com/601444279/opensa-web/releases/latest/download/OpenSA-Mac.zip) | 安装 Node.js 24 和苹果命令行工具 | 开始游戏.command | 停止游戏.command |

两个包都含 8.0 原图、声音、地图、界面和本机服务端。**只下一个包即可**。GitHub 的 Code → Download ZIP 和 Source code 缺少运行数据。

想换高清贴图，Windows 双击 HD-Windows.cmd，Mac 双击安装高清.command。脚本会从[高清仓库](https://github.com/ttjing218/opensa-hd-pack/releases)下载，只需首次安装。重启游戏后按 H 切换。关浏览器不会停止服务。

Windows 版为首次测试发布。已在 Windows 测试机上用模拟的 Docker 响应验证启动和停止脚本。已在 Linux x64 容器里验证启动、注册、建角、进地图、高清贴图和存档备份。尚未在 Windows 桌面完整实测。

## 开发说明

网页客户端在 `game/src/`，协议网关在 `game/gateway.mjs`，素材服务在 `game/asset_server.py`。本地服务端基于 [BismarckDD/Stoneage 的 2f73680 版本](https://github.com/BismarckDD/Stoneage/tree/2f736808ff4361f5429ee919b718c88fabb60346)，编译时应用 `tools/server_build/patches/` 中的补丁。在 Mac 上开发时，可将完整包中的 `base.tar.xz` 放到源码根目录再启动。

本项目为非官方社区项目。[MIT 许可](LICENSE) 适用于本项目自主编写的代码。第三方代码、游戏数据、美术与音频的权利归各自权利人所有。
