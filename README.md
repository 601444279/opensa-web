# OpenSA Web · 石器时代 8.0

在自己的 Mac 上运行游戏，用浏览器玩。账号、角色和进度保存在本机。

**[下载 Mac 完整游戏包](https://github.com/601444279/opensa-web/releases/latest/download/OpenSA-Mac.zip)　·　[第一次玩？看新手搭建教程](新手搭建教程.md)**

| 你想做什么 | 怎么做 |
| --- | --- |
| 玩原图版 | 下载上面的完整包，按教程装好 Node.js 和苹果命令行工具，解压后双击「开始游戏.command」。 |
| 换高清图 | 在同一文件夹双击「安装高清.command」，回到游戏按 H 切换。 |
| 退出并保存 | 双击「停止游戏.command」。只关浏览器，游戏服务还在运行。 |

## 下载时认准文件名

- 主仓库的 [Releases](https://github.com/601444279/opensa-web/releases) 提供 **OpenSA-Mac.zip**，含网页客户端、8.0 原图和声音、地图、必需界面图、服务端源码与数据。首次启动自动展开、编译并安装依赖。
- [高清仓库](https://github.com/ttjing218/opensa-hd-pack/releases) 单独提供可选贴图。不装高清也能建角色、进地图。
- GitHub 的 **Code → Download ZIP** 和 **Source code** 只有开发文件，缺少运行数据。Windows 和 Linux 暂无本教程对应的一键整合包。

## 开发说明

网页客户端在 `game/src/`，协议网关在 `game/gateway.mjs`，素材服务在 `game/asset_server.py`。本地服务端基于 [BismarckDD/Stoneage 的 2f73680 版本](https://github.com/BismarckDD/Stoneage/tree/2f736808ff4361f5429ee919b718c88fabb60346)，编译时应用 `tools/server_build/patches/` 中的补丁。需要开发时，可将完整包中的 `base.tar.xz` 放到源码根目录再启动。

本项目为非官方社区项目。[MIT 许可](LICENSE) 适用于本项目自主编写的代码。第三方代码、游戏数据、美术与音频的权利归各自权利人所有。
