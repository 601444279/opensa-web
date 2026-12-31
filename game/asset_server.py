#!/usr/bin/env python3
"""
素材服务：新客户端所有图片和地图都从这里按"原版编号"取。

  GET /api/gra/<图号>.png        按原版源码里的“图号”（StockDispBuffer 用的编号，比如职业技能图标 29201~）取图：先换成图片编号再同 /api/gfx。
  GET /api/gfx/<图片编号>.png    一张图。先找高清替换包，没有就现解原版图（解过的会缓存）。加 ?orig=1 只要原版图（客户端“原图/高清”切换用）。
  GET /api/floors.json            全部地图名（服务端地图文件头）、无条件传送 [从图,x,y,到图,x,y]、遇敌区域 [图,x1,y1,x2,y2]
  GET /api/petbase.json           宠物模板的成长数据（运行中服务端 setup.cf 指的 enemybase 文件）：名字、造型、初始倍数、四项基础成长、成长档；客户端算成长率和打分用
  GET /api/map/<地图编号>.json   一张地图：宽高、每格的地表和物件、每格能不能走、事件格（传送点等），以及用到的图片的尺寸和偏移。
  GET /api/spr/<造型编号>.json   一个角色/宠物造型的全部动作和每帧用的图。
  GET /api/bmap/<战场编号>.json  战斗背景：客户端 data/battleMap/battle<编号>.sabex 的 33×33 格地表编号，以及用到的图片的尺寸和偏移（M6）。
  GET /api/sound/bgm/<文件名>.wav、/api/sound/se/<文件名>.wav   原版的背景音乐和音效（客户端 data/bgm、data/se 里的 WAV，原样给）。
  GET /api/ui/<路径>              方向 D 正式界面图（design/ui-v1/d-hd/ 下的 png 和 manifest.json、game/labels.json，原样给；M6）

可选高清 ZIP 直接按编号读取 WebP，缺图回到原图。界面始终使用原版。

用法：python3 game/asset_server.py        默认端口 5174，只监听本机
环境变量：SA_CLIENT_DIR 原版客户端目录；SA_ASSET_PORT 端口；SA_GMSV_DIR 运行中的服务端 gmsv 目录（默认 upstream/_run/gmsv）
"""
import io
import hashlib
import json
import os
import re
import struct
import sys
import threading
import zipfile
from functools import lru_cache
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools" / "extractor"))
from sa_unpack import REMOVED_BITMAPS, StoneAgeArchive  # noqa: E402
sys.path.insert(0, str(ROOT / "tools" / "server_build"))
import map_fix  # noqa: E402
import village_data  # noqa: E402

import original_ui

CLIENT_DIR = Path(os.environ.get("SA_CLIENT_DIR", str(ROOT / "data" / "orig" / "client")))
PORT = int(os.environ.get("SA_ASSET_PORT", "5174"))
SERVER_DATA = Path(os.environ.get("SA_SERVER_DATA", str(ROOT / "data" / "orig" / "server" / "gmsv" / "data")))
_runtime_data = Path(os.environ.get("SA_GMSV_DIR", str(ROOT / "upstream" / "_run" / "gmsv"))) / "data"
if (_runtime_data / "map/quests/78").is_file():
    SERVER_DATA = _runtime_data
# 原版图解出来的缓存（不进版本库）。12-09 调色板照原版改过（sa_unpack.load_palette），换了目录名，旧的 gfx/ 里是错色的图
CACHE_DIR = ROOT / "data" / "unpacked_raw" / "gfx_pal2"


def open_hd_zip(directories):
    # Windows 启动器把游戏目录只读挂载到 /bundle，Mac 直接在安装目录运行。
    expected = {
        2095963316: "18e37e5e3bd121c266a284ad8484844f0ca703e937dd3dbc54b62c126ca71a81",
        1778518274: "c46338aeb43d2710ce84c6eff4df3ed633d93f37669464e372b1cd36b8c8abfe",
    }
    # 同时保留旧包时优先战场新版。只接受核对过的完整包。
    candidates = []
    for directory in directories:
        for path in directory.glob("*.[zZ][iI][pP]"):
            try:
                if path.is_symlink() or not path.is_file():
                    continue
                length = path.stat().st_size
                if length in expected:
                    candidates.append((length, path))
            except OSError as exc:
                print(exc, flush=True)
    for length, path in sorted(candidates, reverse=True):
        try:
            digest = hashlib.sha256()
            with path.open("rb") as src:
                for block in iter(lambda: src.read(1024 * 1024), b""):
                    digest.update(block)
            if digest.hexdigest() == expected[length]:
                return zipfile.ZipFile(path)
        except (OSError, zipfile.BadZipFile) as exc:
            print(exc, flush=True)
    return None


def unpacked_ui(directory):
    # 只使用与发布快照逐项一致的界面，不对外提供任意本地路径。
    ui = directory / "ui"
    if ui.is_symlink() or not (ui / "game/labels.json").is_file():
        return None
    files = {}
    total = 0
    digest = hashlib.sha256()
    for path in sorted(ui.rglob("*"), key=lambda p: p.as_posix()):
        if path.is_symlink() or path.suffix not in (".png", ".json"):
            continue
        total += path.stat().st_size
        if total > 135822604 or not path.is_file():
            return None
        name = path.relative_to(directory).as_posix()
        files[name] = path.read_bytes()
        digest.update(name.encode() + bytes([0]) + hashlib.sha256(files[name]).digest())
    if digest.hexdigest() == "a74376d94f4d91061ba6d26c0abf3655c7847113340c985834fce09ea7ed729e":
        return files
    return None


HD_ZIP = None
HD_UI = None
HD_LOCK = threading.Lock()


def refresh_hd_zip():
    global HD_ZIP, HD_UI
    if HD_ZIP is not None:
        return
    with HD_LOCK:
        if HD_ZIP is not None:
            return
        folder = Path("/bundle") if ROOT == Path("/play") else ROOT
        try:
            HD_ZIP = open_hd_zip([folder])
            if HD_ZIP is not None:
                return
            # 兼容解压工具多套一层目录和补丁文件夹。不要递归扫描存档。
            children = [d for d in folder.iterdir() if not d.is_symlink() and d.is_dir()
                        and d.name not in ("Saves", "存档备份", "upstream", ".git", "game")]
            HD_ZIP = open_hd_zip(children)
            if HD_ZIP is None and HD_UI is None:
                for directory in [folder, *children]:
                    HD_UI = unpacked_ui(directory)
                    if HD_UI is not None:
                        break
        except OSError as exc:
            print(exc, flush=True)


refresh_hd_zip()
print("读取原版素材索引…", flush=True)
ARC = StoneAgeArchive(str(CLIENT_DIR / "data"))
UI_META = original_ui.manifest(ARC)
UI_PARTS = original_ui.parts(ARC)
LOCK = threading.Lock()  # 解包器读同一个大文件，串行着用
print(f"图片 {len(ARC.adrn_map)} 张，地图图素 {len(ARC.map_no_to_bmp)} 种，造型 {len(ARC.spr_index)} 个", flush=True)

# 每张图的"能不能走"标记（索引记录第 30 字节起的 2 字节，解包器没读这个字段）。
# 规则照原版客户端 system/map.cpp 的 readHitMap：取值 %100 后，0=挡路，1=能走，2=强制能走。
HIT = {}
# 同一个字段 /100 是“前后排序类型”（原版 loadrealbin.cpp realGetPrioType）：1、3 有特殊规则，见 world.ts 的 partCoversChar
PRIO = {}
for _f in ARC.adrn_files:   # 基础包 adrn_138 加 8.0 扩展包 sbin/adrn_N
  _raw = _f.read_bytes()
  for _off in range(0, len(_raw) - 79, 80):
    _bmp = struct.unpack_from("<I", _raw, _off)[0]
    if _bmp in HIT:
        continue
    _v = struct.unpack_from("<H", _raw, _off + 30)[0]
    HIT[_bmp] = _v % 100
    if _v >= 100:
        PRIO[_bmp] = _v // 100
del _raw


# 服务端的传送点表（data/map/mapwarp.txt，每行 条件:条件:起点地图,x,y:终点地图,x,y:…）。
# 原版服务端没开"走路时自动发地图"，客户端靠本地地图缓存知道哪里是传送格；整合包后加的出口本地地图里没有，
# 所以这里直接从服务端数据里把起点标成传送格（事件 3），踩上去发 EV，去哪由服务端决定。
WARPS = {}
try:
    _routes = village_data.warp_table((SERVER_DATA / "map" / "mapwarp.txt").read_bytes())
    for _line in _routes.decode("gbk", "replace").splitlines():
        _p = _line.split(":")
        if len(_p) >= 4:
            _src = _p[2].split(",")
            if len(_src) == 3 and all(t.strip().lstrip("-").isdigit() for t in _src):
                _f, _x, _y = (int(t) for t in _src)
                WARPS.setdefault(_f, set()).add((_x, _y))
except OSError:
    print("没找到服务端的传送点表，只用地图文件里的传送格", flush=True)
print(f"传送点表：{sum(len(v) for v in WARPS.values())} 个起点", flush=True)


# 全部地图名和无条件传送（M5-4 任务面板写“去哪”、M5-5 大地图跨图带路用）。
# 地图名取服务端地图文件头：'LS2MAP' + 2 字节地图号（大端）+ 32 字节名字（GBK，'|' 后面是别的标记）。
# 传送只收 mapwarp.txt 里条件为 NONE:NULL 的（要道具、要等级的关卡由 NPC 把守，不在这里）。
GMSV_DIR = Path(os.environ.get("SA_GMSV_DIR", str(ROOT / "upstream" / "_run" / "gmsv")))


def _petbase():
    """宠物模板（服务端 char/enemy.c enemytemp_callback 的读法）：前 6 列是名字和 5 个合成素材名，第 7 列起是整数
    （模板号、INITNUM、LVUPPOINT、体力/腕力/耐力/速度 基础成长、……、IMGNUMBER 在第 7+30 列）。
    成长档 rank 照 ENEMY_getRank：四项基础合计 >=100 是 0、>=95 是 1、>=90 是 2、>=85 是 3、>=80 是 4，其余 5
    （CHAR_PetLevelUp 每级乘 4.5~5.0 … 5.5~6.0）。本服没开 _BT_PET、_PET_ENEMY_DEVELOP_UP，setup.cf 的 BTPET、PetEnemyDevelopUp 不起作用。"""
    cf = {}
    setup = GMSV_DIR / "setup.cf"
    if setup.exists():
        for line in setup.read_bytes().decode("gbk", "replace").splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.split("=", 1)
                cf[k.strip().lower()] = v.strip()
    f = GMSV_DIR / cf.get("enemybasefile", "./data/enemybase1.txt").lstrip("./")
    if not f.exists():
        f = SERVER_DATA / "enemybase1.txt"

    def num(c, i):
        try:
            return int(float(c[i]))
        except (ValueError, IndexError):
            return 0
    out = []
    for line in f.read_bytes().decode("gbk", "replace").splitlines():
        c = line.split(",")
        if line.startswith("#") or len(c) < 37:
            continue
        base = [num(c, 9), num(c, 10), num(c, 11), num(c, 12)]
        rank = next((i for i, n in enumerate((100, 95, 90, 85, 80)) if sum(base) >= n), 5)
        out.append({"no": num(c, 6), "name": c[0], "gfx": num(c, 36), "init": num(c, 7), "lvup": num(c, 8), "base": base, "rank": rank})
    return {"file": str(f.relative_to(ROOT)) if f.is_relative_to(ROOT) else f.name, "pets": out}


def _say_warps():
    import re
    npc = GMSV_DIR / "data" / "npc"
    out = []
    if not npc.is_dir():
        return out
    for f in npc.rglob("*"):
        if not f.is_file():
            continue
        try:
            txt = f.read_bytes().decode("gbk", "replace")
        except OSError:
            continue
        if "npcgen_warpman" not in txt:
            continue
        for blk in re.findall(r"\{([^{}]*)\}", txt):
            kv = {}
            for line in blk.splitlines():
                if "=" in line and not line.lstrip().startswith("#"):
                    k, v = line.split("=", 1)
                    kv[k.strip()] = v.strip()
            m = re.match(r"npcgen_warpman\|file:(\S+)", kv.get("enemy", ""))
            if not m:
                continue
            try:
                fl = int(kv["floorid"]); bc = [int(t) for t in kv["borncorner"].split(",")]
            except (KeyError, ValueError):
                continue
            if bc[0] != bc[2] or bc[1] != bc[3]:
                continue
            try:
                arg = (npc / m.group(1)).read_bytes().decode("gbk", "replace")
            except OSError:
                continue
            cfg = {}
            for line in arg.splitlines():
                if ":" in line:
                    k, v = line.split(":", 1)
                    cfg.setdefault(k.strip(), v.strip())
            say, free, warp = cfg.get("warp_msg"), cfg.get("FREE", ""), cfg.get("WARP", "")
            if not say or not free or "NEWWARPMAN" in arg:
                continue
            if not all(re.fullmatch(r"LV[<>=]+\d+", t.strip()) for t in re.split(r"[&|]", free)):
                continue   # 要道具、要任务的不收（带路不会替你准备道具）
            try:
                tf, tx, ty = (int(t) for t in warp.split(";")[0].split(",")[:3])
            except ValueError:
                continue
            out.append([fl, bc[0], bc[1], tf, tx, ty, say])
    return out


def _floors():
    names, edges = {}, []
    # 用服务端实际读的那份（同号多个文件用后读到的；清单挪走的私服地图不算），见 map_fix.floor_files
    for no, f in map_fix.floor_files(SERVER_DATA).items():
        try:
            with f.open("rb") as fh:
                head = fh.read(40)
        except OSError:
            continue
        names[no] = head[8:40].split(b"\0")[0].decode("gbk", "replace").split("|")[0]
    # 私服改掉的地图名改回官服的（和服务端运行数据一样，照 tools/server_build/私服内容清单.txt 的 rename 行）
    try:
        for line in (ROOT / "tools" / "server_build" / "私服内容清单.txt").read_text(encoding="utf-8").splitlines():
            p = line.split("#", 1)[0].split()
            if len(p) == 4 and p[0] == "rename" and p[1].startswith("map/"):
                for no, nm in names.items():
                    if p[2] in nm:
                        names[no] = nm.replace(p[2], p[3])
    except OSError:
        pass
    try:
        seen_src = set()
        # 导航和服务端使用同一份修正后的传送表。
        warp_file = GMSV_DIR / "data" / "map" / "mapwarp.txt"
        if not warp_file.is_file():
            warp_file = SERVER_DATA / "map" / "mapwarp.txt"
        for line in village_data.warp_table(warp_file.read_bytes()).decode("gbk", "replace").splitlines():
            p = line.strip().split(":")
            if len(p) < 4 or (p[0], p[1]) != ("NONE", "NULL"):
                continue
            try:
                a = [int(t) for t in p[2].split(",")]
                b = [int(t) for t in p[3].split(",")]
            except ValueError:
                continue
            # 同一格写了两个去处（吉鲁岛 300(444,494) 既写进没落的矿坑 1 楼、又写进 5 楼）：服务端用先写的那条，后面的不收。
            # 12-17 老板：去矿坑 5 楼带路以为门口能直通 5 楼，在 1 楼和吉鲁岛之间反复进出
            if len(a) == 3 and len(b) == 3 and tuple(a) not in seen_src:
                seen_src.add(tuple(a))
                edges.append(a + b)
    except OSError:
        pass
    # 说暗号的传送守卫（npc_warpman 带 warp_msg、条件只看等级的）：带路走到守卫旁边说暗号。
    # 一条记成 [地图, 守卫x, 守卫y, 去的地图, x, y, 暗号]。12-16 强恩一族的洞窟 4→5、6→7 楼是山贼守卫（补丁 0096 让队长带全队过）
    edges += _say_warps()
    # NPC 传送（踩上去的传送点、对话传送员、飞机船、打赢放行的守卫），见 game/nav_warps.py。12-17 老板：别的图的任务点很多导航不了
    try:
        import nav_warps
        edges += nav_warps.all_edges(GMSV_DIR / "data" / "npc")
    except Exception as e:  # noqa: BLE001  带路少几条路也比素材服务起不来强
        print("nav_warps 出错：", e, file=sys.stderr)
    # 遇敌区域（原地挂机看这一格会不会遇敌用）：服务端 char/encount.c 读 data/encount.txt，
    # 每行 编号,地图,x1,y1,x2,y2,遇敌率下限,上限,…；格子落在框里（含边）就按那一行的遇敌率在走路时判
    enc = []
    for d in (GMSV_DIR / "data", SERVER_DATA):
        f = d / "encount.txt"
        if not f.is_file():
            continue
        for line in f.read_bytes().decode("gbk", "replace").splitlines():
            p = line.split("#", 1)[0].split(",")
            try:
                fl, x1, y1, x2, y2, lo, hi = (int(t) for t in p[1:8])
            except (ValueError, IndexError):
                continue
            if hi > 0:
                enc.append([fl, min(x1, x2), min(y1, y2), max(x1, x2), max(y1, y2)])
        break
    names.pop(1997, None)  # 旧地下商店只保留离场通道
    return {"names": names, "warps": edges, "encount": enc, "pure80": (GMSV_DIR / ".pure80").is_file()}


FLOORS = _floors()
print(f"地图名 {len(FLOORS['names'])} 个，无条件传送 {len(FLOORS['warps'])} 条", flush=True)


def hit_of(bmp: int) -> int:
    if 369715 <= bmp <= 369847 or bmp == 369941 or 369641 <= bmp <= 369654:
        return 1  # 原版客户端里写死的几段"强制能走"地表
    return HIT.get(bmp, 1)


def block_grid(w, h, tiles, objs):
    """算出每格能不能走：0 能走，1 挡路。照原版客户端 readHitMap。"""
    # 同一种图素只查一次阻挡、占地。地表逐格赋值，物件按原顺序覆盖，强制通行(2)优先。
    small_block = {1, 2, 5, 6, 9, 10}

    def state(no):
        if no > 99 or 60 <= no <= 79:
            bmp = ARC.map_no_to_bmp.get(no)
            hit = hit_of(bmp) if bmp is not None else 1
            return 1 if hit == 0 else 2 if hit == 2 else 0
        return 1 if no == 0 or no in small_block else 2 if no == 4 else 0

    ground = {no: state(no) for no in set(tiles)}
    hm = [ground[no] for no in tiles]
    covers = {}
    for no in set(objs):
        if not no:
            continue
        value = state(no)
        if not value:
            continue
        info = ARC.adrn_map.get(ARC.map_no_to_bmp.get(no)) if no > 99 else None
        hx, hy = (max(1, info[6]), max(1, info[7])) if info else (1, 1)
        covers[no] = value, hx, hy
    for k, no in enumerate(objs):
        if no not in covers:
            continue
        value, hx, hy = covers[no]
        if hx == hy == 1:
            hm[k] = max(hm[k], value)
            continue
        i, j = divmod(k, w)
        for y in range(i, max(-1, i - hy), -1):
            for x in range(j, min(w, j + hx)):
                idx = y * w + x
                hm[idx] = max(hm[idx], value)
    return [1 if v == 1 else 0 for v in hm]


def bmp_meta(bmp_no: int):
    info = ARC.adrn_map.get(bmp_no)
    if not info:
        return None
    _addr, _size, ox, oy, w, h, east, south, _map_no = info
    m = {"bmp": bmp_no, "w": w, "h": h, "ox": ox, "oy": oy}
    # 地图物件和人物谁挡谁要用（原版 map.cpp checkPrioPartsVsChar）：占地格数 ax/ay（atari_x/atari_y）、排序类型 pt、能不能走 hit
    if east > 1 or south > 1:
        m["ax"], m["ay"] = east, south
    if PRIO.get(bmp_no):
        m["pt"] = PRIO[bmp_no]
    if hit_of(bmp_no) != 1:
        m["hit"] = hit_of(bmp_no)
    return m


def gfx_png(bmp_no: int, orig: bool = False):
    if bmp_no in REMOVED_BITMAPS:
        return None, False
    if not orig and HD_ZIP is not None:
        try:
            return HD_ZIP.read(f"{bmp_no}.webp"), True
        except (KeyError, OSError, zipfile.BadZipFile):
            pass
    cached = CACHE_DIR / f"{bmp_no}.png"
    if cached.exists():
        return cached.read_bytes(), False
    with LOCK:
        res = ARC.decode_bitmap(bmp_no)
    if not res:
        return None, False
    img, _meta = res
    buf = io.BytesIO()
    img.save(buf, "PNG")
    data = buf.getvalue()
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    cached.write_bytes(data)
    return data, False


def _client_map(floor: int):
    for name in (f"{floor}.dat", f"{floor}.DAT"):
        if (CLIENT_DIR / "map" / name).exists():
            return CLIENT_DIR / "map" / name


# 只排除实测会截断通道的旧传送格。普拓洞穴出口在 x=0，(5,3) 是守卫，不能整图过滤。
STALE_WARP_CELLS = {1214: {(1, 27), (1, 28)}}


def map_json(floor: int):
    path = _client_map(floor)
    # 地表和物件以服务端地图为准：原版客户端进图后服务端按格发过来（M 指令），客户端照写进自己的 .dat（system/map.cpp writeMap），
    # 整合包客户端 .dat 里私服自己加的摆设玩家其实看不到。服务端那份再按 私服内容清单.txt 去掉私服摆设（tools/server_build/map_fix.py）
    srv = map_fix.display(SERVER_DATA, floor)
    if not path and not srv:
        return None
    events = []
    if path:
        raw = path.read_bytes()
        w, h = struct.unpack_from("<II", raw, 0)
        n = w * h
        if not srv:
            tiles = list(struct.unpack_from(f"<{n}H", raw, 8))
            objs = list(struct.unpack_from(f"<{n}H", raw, 8 + n * 2))
        # 第三层是事件层（原版 system/map.cpp 的 readMap），低 12 位：1=NPC 2=遇敌 3=传送 4=门 6/7/8=早/午/晚才开的传送
        if len(raw) >= 8 + n * 6 and (not srv or (srv[0], srv[1]) == (w, h)):
            for i, e in enumerate(struct.unpack_from(f"<{n}H", raw, 8 + n * 4)):
                # 渔村旧 .dat 的门会覆盖新布局，传送格统一按服务端表补回。
                if (e & 0x0FFF) in (3, 6, 7, 8):
                    xy = (i % w, i // w)
                    warps = WARPS.get(floor, ())
                    stale = warps and xy in STALE_WARP_CELLS.get(floor, ())
                    if (floor in (1997, 2000, 2005, 2006) or stale) and xy not in warps:
                        continue
                if e & 0x0FFF:
                    events.append([i % w, i // w, e & 0x0FFF])
    if srv:
        w, h, tiles, objs = srv
    else:
        _, ranges = map_fix.rules()
        objs = [0 if any(a <= v <= b for a, b in ranges) else v for v in objs]
    have = {(x, y) for x, y, _ in events}
    for x, y in sorted(WARPS.get(floor, ())):
        if (x, y) not in have:
            events.append([x, y, 3])
    gfx = {}
    for no in set(tiles) | set(objs):
        if no == 0:
            continue
        bmp = ARC.map_no_to_bmp.get(no)
        meta = bmp_meta(bmp) if bmp is not None else None
        if meta:
            gfx[str(no)] = meta
    return {"floor": floor, "w": w, "h": h, "tiles": tiles, "objs": objs, "block": block_grid(w, h, tiles, objs), "events": events, "gfx": gfx}


def _stamp(path):
    if path is None or not path.is_file():
        return None
    st = path.stat()
    return path, st.st_mtime_ns, st.st_ctime_ns, st.st_size


def map_response(floor: int):
    # 客户端事件、服务端地形、清单和替换图任何一份有改动，下一次进图就重新生成。
    server = map_fix.floor_files(SERVER_DATA).get(floor)
    override = None
    if server:
        official, _ = map_fix.rules()
        src = official.get(server.relative_to(SERVER_DATA).as_posix())
        if src:
            override = map_fix.OFF80 / src
    if floor in village_data.FLOORS:
        override = village_data.SOURCE / f"{floor}.map"
    files = (_client_map(floor), server, map_fix.LIST, override)
    return _map_bytes(floor, tuple(_stamp(f) for f in files))


@lru_cache(maxsize=8)
def _map_bytes(floor, version):
    """只保留最近八份序列化结果，不把百万格的 Python 列表常驻内存。"""
    data = map_json(floor)
    if data is None:
        return None, None
    body = json.dumps(data, separators=(",", ":")).encode()
    return body, '"' + hashlib.sha256(body).hexdigest() + '"'


def bmap_json(no: int):
    """战斗背景（原版 game/battle_map.cpp ReadBattleMap）：文件头 "SAB "，后面 33×33 个地表编号（高位在前），
    第 i 行第 j 个画在 (-416 + 32*(i+j), 272 + 24*(i-j))，原版 640×480 画面坐标。编号超出 0~219 原版用 0 号。"""
    if not 0 <= no < 220:
        no = 0
    path = CLIENT_DIR / "data" / "battleMap" / f"battle{no:02d}.sabex"
    if not path.exists():
        return None
    raw = path.read_bytes()
    if len(raw) == 804:  # 217 号是 20 × 20 的旧格式，按行列循环铺满。
        small = struct.unpack_from(">400H", raw, 4)
        tiles = [small[i % 20 * 20 + j % 20] for i in range(33) for j in range(33)]
    else:
        tiles = list(struct.unpack_from(">1089H", raw, 4))
    gfx = {}
    for t in set(tiles):
        bmp = ARC.map_no_to_bmp.get(t) if t else None
        meta = bmp_meta(bmp) if bmp is not None else None
        if meta:
            gfx[str(t)] = meta
    return {"no": no, "tiles": tiles, "gfx": gfx}


def spr_json(spr_no: int):
    with LOCK:
        anims = ARC.get_sprite_anims(spr_no)
    if not anims:
        # 10 万以下的编号不是动画造型，而是一张静态图（很多站着不动的 NPC 用这种）
        bmp = ARC.map_no_to_bmp.get(spr_no)
        meta = bmp_meta(bmp) if bmp is not None else None
        return {"spr": spr_no, "still": meta} if meta else None
    actions = {}
    for a in anims:
        frames = []
        for pos, f in enumerate(a["frames"]):
            meta = bmp_meta(f["bmpNo"])
            if not meta and f["bmpNo"] != 0xFFFFFFFF:
                # 仅从同一造型、动作、朝向借相邻画面，保留本帧偏移、命中标记和时长。
                for n in sorted(range(len(a["frames"])), key=lambda i: abs(i - pos)):
                    meta = bmp_meta(a["frames"][n]["bmpNo"])
                    if meta:
                        break
                if not meta:  # 整个方向的单帧动作损坏时，借同一动作的最近方向
                    same = (b for b in anims if b["action"] == a["action"] and b is not a and b["frames"])
                    for other in sorted(same, key=lambda b: abs((b["dir"] - a["dir"] + 4) % 8 - 4)):
                        meta = bmp_meta(other["frames"][min(pos, len(other["frames"]) - 1)]["bmpNo"])
                        if meta:
                            break
            if meta:
                frames.append({**meta, "dx": f["dx"], "dy": f["dy"], **({"snd": f["snd"]} if f.get("snd") else {})})
        if frames:
            actions.setdefault(str(a["action"]), {})[str(a["dir"])] = {"time": a["time"], "frames": frames}
    return {"spr": spr_no, "actions": actions}


class Handler(BaseHTTPRequestHandler):
    # 同一画面的数百张图复用本机连接，空闲后放掉线程。
    protocol_version = "HTTP/1.1"
    timeout = 15
    disable_nagle_algorithm = True

    def _send(self, code, body: bytes, ctype: str, extra=None):
        self.send_response(code)
        self.send_header("Content-Type", ctype)
        if code != 304:
            self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        if code == 200 and "Cache-Control" not in (extra or {}):  # 图片可以缓存；地图和造型的数据开发期常改，不缓存
            self.send_header("Cache-Control", "max-age=3600" if ctype in ("image/png", "audio/wav") else "no-store")
        for k, v in (extra or {}).items():
            self.send_header(k, v)
        self.end_headers()
        self.wfile.write(body)

    def _json(self, obj):
        if obj is None:
            return self._send(404, b'{"error":"not found"}', "application/json")
        self._send(200, json.dumps(obj, separators=(",", ":")).encode(), "application/json")

    def do_GET(self):  # noqa: N802
        s = re.fullmatch(r"/api/sound/(bgm|se)/([a-z0-9_]+)\.wav", self.path.split("?")[0])
        if s:
            f = CLIENT_DIR / "data" / s.group(1) / f"{s.group(2)}.wav"
            if not f.is_file():
                return self._send(404, b"not found", "text/plain")
            return self._send(200, f.read_bytes(), "audio/wav")
        battle = re.fullmatch(r"/api/(battle/[0-9]{3}[.]webp)", self.path.split("?")[0])
        if battle:
            if HD_ZIP is None or battle[1] not in HD_ZIP.NameToInfo:
                return self._send(404, b"not found", "text/plain")
            return self._send(200, HD_ZIP.read(battle[1]), "image/webp", {"Cache-Control": "max-age=3600"})
        market = re.fullmatch(r"/api/market/(3534[345])[.]png", self.path)
        if market:
            bmp = ARC.map_no_to_bmp.get(int(market[1]))
            if bmp is not None:
                return self._send(200, gfx_png(bmp, True)[0], "image/png")
        u = re.fullmatch(r"/api/ui/([A-Za-z0-9_/.-]+\.(png|json|svg))", self.path.split("?")[0])
        if u:
            name = u.group(1)
            # 安装程序会自动启动游戏，高清包经常在服务启动后才放进目录。
            if name in ("manifest.json", "game/labels.json"):
                refresh_hd_zip()
            if HD_ZIP is not None or HD_UI is not None:
                try:
                    data = HD_ZIP.read("ui/" + name) if HD_ZIP is not None else HD_UI["ui/" + name]
                    if name == "game/labels.json" and HD_ZIP is None:
                        return self._json({**json.loads(data), "uiOnly": True})
                except KeyError:
                    return self._send(404, b"not found", "text/plain")
                mime = "application/json" if name.endswith(".json") else "image/png"
                return self._send(200, data, mime, {"Cache-Control": "no-cache"})
            if name == "manifest.json":
                return self._json(UI_META)
            if name == "game/labels.json":
                return self._json({"btn": {}, "title": {}, "original": True, "hdGraphics": HD_ZIP is not None})
            data = UI_PARTS.get(name)
            if data is None and re.fullmatch(r"[0-9]+[.]png", name):
                g = int(name[:-4])
                if g in UI_META and g in ARC.map_no_to_bmp:
                    data, _ = gfx_png(ARC.map_no_to_bmp[g], True)
            if not data:
                return self._send(404, b"not found", "text/plain")
            return self._send(200, data, "image/png", {"Cache-Control": "no-cache"})
        if self.path.split("?")[0] == "/api/floors.json":
            return self._json(FLOORS)
        if self.path.split("?")[0] == "/api/petbase.json":
            return self._json(_petbase())
        m = re.fullmatch(r"/api/(gfx|gra|map|spr|bmap)/(\d+)\.(png|json)", self.path.split("?")[0])
        if not m:
            return self._send(404, b"not found", "text/plain")
        kind, num = m.group(1), int(m.group(2))
        if kind == "gra":
            b = ARC.map_no_to_bmp.get(num)
            if b is None:
                return self._send(404, b"not found", "text/plain")
            kind, num = "gfx", b
        try:
            if kind == "gfx":
                data, is_hd = gfx_png(num, "orig=1" in self.path.partition("?")[2].split("&"))
                if data is None:
                    return self._send(404, b"not found", "text/plain")
                mime = "image/webp" if data.startswith(b"RIFF") else "image/png"
                return self._send(200, data, mime, {"X-SA-HD": "1" if is_hd else "0", "Cache-Control": "no-cache"})
            if kind == "map":
                data, tag = map_response(num)
                if data is None:
                    return self._json(None)
                headers = {"ETag": tag, "Cache-Control": "no-store"}
                if self.headers.get("If-None-Match") == tag:
                    return self._send(304, b"", "application/json", headers)
                return self._send(200, data, "application/json", headers)
            if kind == "bmap":
                return self._json(bmap_json(num))
            return self._json(spr_json(num))
        except Exception as e:  # 单个素材坏了不该拖垮服务
            return self._send(500, str(e).encode(), "text/plain")

    def log_message(self, *_):
        pass


if __name__ == "__main__":
    print(f"素材服务已启动：http://127.0.0.1:{PORT}/api/…", flush=True)
    ThreadingHTTPServer(("127.0.0.1", PORT), Handler).serve_forever()
