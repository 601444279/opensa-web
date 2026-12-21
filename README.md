# OpenSA Web · 石器时代 8.0

**[v8.0.14 累积补丁安装教程](docs/update.md)** · 已有 v8.0.3 至 v8.0.13 的玩家只需下载约 2.6 MB 补丁。新玩家先装下方完整包，再装补丁。 更新后在登录页右下角核对版本号。

## 近期重要更新

### 12 月 21 日 · [v8.0.14](https://github.com/601444279/opensa-web/releases/tag/v8.0.14)

- **快速旅行**　点右上角绿旗左侧的定位按钮，带 AI 伙伴前往已探索的村庄和伊甸四城。共 12 个地点，全队只收一次费用。[查看解锁与收费规则](docs/update.md#快速旅行怎么用)

### 12 月 21 日 · [v8.0.8](https://github.com/601444279/opensa-web/releases/tag/v8.0.8)

- **全队战斗策略**　在「自动战斗设定」选择「日常练级」或「Boss 攻坚」，分别安排人物和战宠的出招顺序。战斗中也能改，点「保存生效」后下次出手就用新策略。
- **图鉴与抓宠**　图鉴会标明捕捉所需的转数。遇到需要道具引出的宠物，可以从图鉴设置自动抓捕目标。
- **任务带路**　动物园任务会提示按饲料寻找目标宠物，飞龙迷宫、魔龙阵会按房间指引出口。

### 12 月 20 日 · [v8.0.7](https://github.com/601444279/opensa-web/releases/tag/v8.0.7)

- **全队经验倍率**　在「系统设定 → 经验倍率」选择 1～20 倍，确认后生效，也可以恢复服务器默认值。
- **职业技能练习**　自己和 AI 伙伴都能在职业技能窗口勾选要练的技能，开启练习后，野外战斗时会自动使用。
- **宠物培养**　在普通宠物技能店可以直接给伙伴的宠物学技能。自动抓宠时，队伍会配合压低目标血量，减少误杀。
- **冒险与石币**　绑定记录点不再消耗道具。默认打怪不再直接获得石币，可以卖肉、卖宠赚钱。

### 此前更新

- **村庄摆摊**　可以在村里摆摊出售物品，也能逛其他摊位。
- **宠物收集与任务**　调整了图鉴收集奖励和伙伴升级加点，任务提示更详细，地图加载也做了优化。
- **队伍和图鉴存档**　伙伴与图鉴进度会加密同步到本机游戏存档。首次升级请用原浏览器登录原角色，保留网站数据。
- **[可选高清更新](https://github.com/ttjing218/opensa-hd-pack/releases/tag/v8.0.4)**　新增 34,839 张人物和宠物动画贴图。装过 v8.0.3 高清包的玩家只需下载两个增量分卷。

[查看各版本发布说明](https://github.com/601444279/opensa-web/releases)

## 首次安装

在自己的电脑上玩石器时代。下载对应系统的**完整包**，解压后从文件夹里双击启动，浏览器会自动打开游戏。

**[Windows 新手搭建教程](docs/windows.md)　·　[Mac 新手搭建教程](docs/mac.md)**

| 下载完整包 | 首次准备 | 开始游戏 | 保存并退出 |
| --- | --- | --- | --- |
| [Windows x64](https://github.com/601444279/opensa-web/releases/download/v8.0.3/OpenSA-Windows.zip) | 安装并启动 Docker Desktop，使用 Linux 容器 | Start-Windows.cmd | Stop-Windows.cmd |
| [Apple 芯片 Mac](https://github.com/601444279/opensa-web/releases/download/v8.0.3/OpenSA-Mac.zip) | 安装 Node.js 24 和苹果命令行工具 | 开始游戏.command | 停止游戏.command |

**主包只带原版素材。** Windows 和 Mac 都从 8.0 原版文件读取场景、人物、宠物和界面，包含声音、地图和本机服务端。新增功能用原版按钮底图显示文字。**只下一个包即可**。GitHub 的 Code → Download ZIP 和 Source code 缺少运行数据。

## 可选高清包

[独立高清仓库](https://github.com/ttjing218/opensa-hd-pack/releases/tag/v8.0.3) 提供重绘界面和 45,768 张贴图。主包不含这些图片，首次启动不会自动下载。

先用原版玩一次，停止游戏后按需安装。Windows 双击 `HD-Windows.cmd`，Mac 双击 `安装高清.command`。脚本自动下载三个 ZIP（共约 5.13 GB）。重新启动后界面使用高清图，地图内按 H 可切换场景和角色画质。**只玩原版可跳过这一步。**

从 8.0.2 或更早版本更新，请先用旧版停止脚本退出并备份存档，再把新版解压到新目录。旧高清图包不与新版混用。

Windows 版为首次测试发布。已在 Windows 测试机上用模拟的 Docker 响应验证启动和停止脚本。已在 Linux x64 容器里验证启动、注册、建角、进地图、高清贴图和存档备份。尚未在 Windows 桌面完整实测。

## 开发说明

网页客户端在 `game/src/`，协议网关在 `game/gateway.mjs`，素材服务在 `game/asset_server.py`。本地服务端基于 [BismarckDD/Stoneage 的 2f73680 版本](https://github.com/BismarckDD/Stoneage/tree/2f736808ff4361f5429ee919b718c88fabb60346)，编译时应用 `tools/server_build/patches/` 中的补丁。在 Mac 上开发时，可将完整包中的 `base.tar.xz` 放到源码根目录再启动。

本项目为非官方社区项目。[MIT 许可](LICENSE) 适用于本项目自主编写的代码。第三方代码、游戏数据、美术与音频的权利归各自权利人所有。
