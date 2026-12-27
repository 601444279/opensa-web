# Windows 新手搭建教程 · 石器时代 8.0

**[v8.0.38 累积补丁安装教程](update.md)** · 已有 v8.0.3 至 v8.0.37 的玩家只需下载累积补丁。新玩家先装下方完整包，再装补丁。 更新后在登录页右下角核对版本号。

适用于支持 Docker Desktop 的 Windows x64 电脑。按 **Win + I → 系统 → 系统信息（关于）**，查看「系统类型」。处理器标有 x64 就选这个包。首次安装原版建议预留 15 GB 空间。Windows ARM 设备暂未验证。

旧版用户请先用旧文件夹中的 `Stop-Windows.cmd` 停止游戏并备份存档，再把新版解压到新目录。

## 1. 安装运行环境，只做一次

安装 [Docker Desktop for Windows](https://docs.docker.com/desktop/setup/install/windows-install/)，选择 x86_64 版本，按安装提示启用 WSL 2 和虚拟化。如要求重启，先重启电脑。打开 Docker Desktop，等到引擎运行，保持 Linux 容器模式。已有可用环境可以跳过安装。

## 2. 下载并解压

[下载 OpenSA-Windows.zip](https://github.com/601444279/opensa-web/releases/download/v8.0.3/OpenSA-Windows.zip)，右键点「全部解压」，建议放到 `C:\Games`。打开 `opensa-web`，确认同一层有 `Start-Windows.cmd`、`base.tar.xz` 和 `opensa-linux.tar.gz`。系统可能隐藏 .cmd 后缀。

只解压最外层 ZIP。里面的两个 tar 压缩文件保持原样。若看不到它们，检查是否误下了 GitHub 的 Source code 或 Download ZIP。

## 3. 启动游戏

双击 **Start-Windows.cmd**。首次会载入随包提供的运行环境和游戏数据，可能需要几分钟。等浏览器自动打开，无需另外安装 Node.js、Python 或编译器。

1. 浏览器会自动打开 [本机游戏页面](http://127.0.0.1:5180)。这个地址只有启动后在本机才有效。
2. 自己起一个英文或数字账号，设一个仅用于游戏的密码，点「登入」。首次登入自动注册，记住这组账号密码。
3. 点「新建角色」，选人物 →「决定」，填名字、分配点数，点「下一步」。第一次可以选萨姆吉尔村，点「建好了」。看到村长家和小地图就成功了。

## 4. 退出和下次继续

玩完双击 **Stop-Windows.cmd**，等窗口提示关闭后再退出 Docker Desktop。下次先开 Docker Desktop，再双击 Start-Windows.cmd。 只关闭浏览器，游戏仍在后台运行。

进度保存在 Docker 数据卷 `opensa-data-80`，同一 Docker 环境的多个游戏目录会共用这个存档。正常停止后，游戏目录的 `Saves/latest.tgz` 会更新为最近一次备份。换电脑、重装 Docker 或清理数据卷前，把这个文件另存到安全位置。

## 5. 安装高清界面和贴图（可选）

### 轻量高清贴图（阶段版，约 1.63 GB）

先更新到 v8.0.39 或更高版本。停止游戏后，下载 [OpenSA-HD-8.0.39.zip](https://github.com/ttjing218/opensa-hd-pack/releases/download/v8.0.39/OpenSA-HD-8.0.39.zip)，原样放在 `Start-Windows.cmd` 旁边，保留文件名，无需解压或运行旧高清安装脚本。重新启动，进地图按 **H** 切换画质。

这一批包含 88,434 张贴图，部分造型和动作仍用原图。未覆盖的贴图沿用已安装的旧高清图或原图，界面保持现状。无需先装旧包。想撤回时，停止游戏并移走这个 ZIP 即可。

### 旧版高清界面和贴图（可选）

**只玩原版就到这里。** 主包里的 8.0 原图和原版界面可以独立运行。第一次开游戏不会下载高清图片。

1. 双击 `Stop-Windows.cmd` 停止游戏。高清包额外需要约 11 GB 空间，包含下载文件和解压后的图片。
2. 双击 **HD-Windows.cmd**，等三个 ZIP（共约 5.13 GB）下载并校验。中断后可再双击续传。
3. 双击 `Start-Windows.cmd`，等待界面加载。Windows 会在这次启动时解压高清包，可能要等几分钟。界面会换成高清版。进入地图按 **H** 切换场景和角色画质，界面不受 H 键影响。

下载太慢时，在[独立高清仓库的 8.0.3 发布页](https://github.com/ttjing218/opensa-hd-pack/releases/tag/v8.0.3)中手动下载下面三个文件，原样放到 `HD-Windows.cmd` 旁边，再双击这个安装脚本。不要手动覆盖 data 或 design，也不要混入旧的 v1.0 包。

- `hd-8.0.3-1.zip`
- `hd-8.0.3-2.zip`
- `hd-8.0.3-3.zip`

## 常见问题

如果显示《传奇》或其他网站，先别输入账号密码。确认地址是 `http://127.0.0.1:5180/`，检查是否开启了其他本地游戏或网页服务。

| 现象 | 怎么处理 |
| --- | --- |
| 提示 Docker 未运行 | 打开 Docker Desktop，等到引擎就绪。检查是否使用 Linux 容器。 |
| 提示端口被占用 | 检查 5180 端口是否有其他程序在用，别强行关闭不认识的程序。 |
| 系统拦截脚本 | 核对下载来源和文件，保留系统防护。 |
| 仍然启动失败 | 在 [Issues](https://github.com/601444279/opensa-web/issues) 附上系统版本、Docker Desktop 状态和窗口最后几行报错。遮住个人信息，不要上传存档和密码。 |

这是 Windows 测试版。已分开验证 Windows 启停脚本和 Linux 游戏容器，尚未在同一台 Windows 电脑上完成全流程实测。
