# OpenSA Web Client

一个在浏览器里运行的经典 2D 回合制网游开源客户端引擎（TypeScript + Vite + Node.js 协议网关 + Python 素材服务）。支持原图与高清皮肤包一键切换、单机游玩与朋友联机。

> **免责声明 / Disclaimer**
>
> 本仓库仅包含自主编写的网页客户端渲染引擎、协议网关、素材解包工具与启动脚本，**不包含任何原版游戏美术资源、音效、地图数据或服务端程序**。本项目与任何版权方或官方运营方均无关联，仅供技术学习与个人研究使用。运行前请自行准备合法获取的原版客户端与兼容服务端文件。

---

## 一、运行前准备

你需要提前在电脑上装好以下基础环境：

1. **Node.js 18+**（[nodejs.org](https://nodejs.org/)）和 **pnpm**（装好 Node 后终端运行 `npm install -g pnpm`）
2. **Python 3.10+**，并安装图片处理库 Pillow：
   ```bash
   pip3 install pillow
   ```
3. **你自己的原版游戏文件**（本仓库不提供）：
   - 原版客户端目录（里面应包含 `data/` 子目录，含图片与音效包）
   - 兼容服务端的数据目录（`gmsv/data/`）以及运行中的兼容服务端（默认端口 `19065`）

---

## 二、安装与启动（通用方式，macOS / Linux / Windows 均可）

### 第 1 步：下载代码并安装依赖

```bash
git clone https://github.com/601444279/opensa-web.git
cd opensa-web/game
pnpm install
```

### 第 2 步：告诉程序你的原版文件在哪

回到仓库根目录，设置两个环境变量指向你本机的目录：

**macOS / Linux：**
```bash
export SA_CLIENT_DIR="/你的路径/客户端"
export SA_SERVER_DATA="/你的路径/服务端/gmsv/data"
```

**Windows (PowerShell)：**
```powershell
$env:SA_CLIENT_DIR="D:\你的路径\客户端"
$env:SA_SERVER_DATA="D:\你的路径\服务端\gmsv\data"
```

> 可选环境变量：如果服务端不在本机或端口不是默认的 `19065`，可以额外设置 `SA_HOST`（默认 `127.0.0.1`）和 `SA_PORT`（默认 `19065`）。

### 第 3 步：启动网页客户端

**macOS / Linux：**
```bash
bash game/dev.sh
```

**Windows（开 3 个终端分别运行）：**
```powershell
# 终端 1：素材服务（默认端口 5174）
python game/asset_server.py

# 终端 2：协议网关（默认端口 5175）
node game/gateway.mjs

# 终端 3：网页前端（默认端口 5180）
cd game
pnpm dev
```

看到服务都起来后，用浏览器打开：

**http://127.0.0.1:5180**

登录时输入你服务端里可用的账号密码（本机测试服一般填任意账号密码即可自动注册，请勿使用常用真实密码）。

---

## 三、macOS 一键启停（已自备服务端时）

如果你在 macOS 上已经把兼容服务端放进本仓库的 `upstream/` 目录（配套测试版本为 `BismarckDD/Stoneage` 的 `master` 分支 `2f73680`，放入 `upstream/BismarckDD-Stoneage/`，编译脚本会自动应用 `tools/server_build/patches/` 下的补丁）：

- 双击 **`开始游戏.command`**：自动编译/启动服务端与网页三件套，并自动打开浏览器。
- 双击 **`停止游戏.command`**：先自动存档再安全关闭全部服务，不占内存，下次打开接着玩。

---

## 四、安装高清皮肤包（可选）

本客户端支持**原版像素图**和**外部高清皮肤包**无缝切换，无需改代码：

1. 将兼容的高清皮肤包压缩包直接解压到本仓库**根目录**。
2. 确认根目录里出现了以下文件结构：
   ```text
   opensa-web/
   ├── data/
   │   └── hd_pack/
   │       ├── gfx/            # 高清场景、角色、宠物贴图（<图片编号>.png）
   │       └── manifest.json
   └── design/
       └── ui-v1/
           └── d-hd/           # 高清界面贴图
   ```
3. 刷新浏览器页面即可生效；游戏内也可随时切换原图 / 高清显示。

---

## 五、常见问题

- **打开页面后地图或角色是黑的 / 404**  
  检查 `SA_CLIENT_DIR` 是否指对了目录（目录下必须直接能看到 `data/` 文件夹），以及 `asset_server.py` 终端里有没有报错。
- **登录一直转圈连不上**  
  确认你的兼容游戏服务端已经启动并监听在 `19065` 端口（或已通过 `SA_PORT` 指定正确端口）。
- **提示端口被占用**  
  默认用到 `5180`（网页）、`5175`（网关）、`5174`（素材），可通过环境变量 `SA_WEB_PORT`、`SA_GATEWAY_PORT`、`SA_ASSET_PORT` 更换端口。

---

## 目录说明

| 路径 | 作用 |
|---|---|
| `game/src/` | 网页客户端前端源码（TypeScript） |
| `game/gateway.mjs` | 浏览器 WebSocket 与游戏 TCP 协议的转接网关 |
| `game/asset_server.py` | 本地素材 HTTP 服务（按需解包原版图 + 热加载高清包） |
| `tools/extractor/sa_unpack.py` | 原版客户端素材包解包读取模块 |
| `tools/server_build/` | 兼容服务端的本地编译与启动辅助脚本 |

## License

[MIT](LICENSE)
