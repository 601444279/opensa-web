"""服务端地图文件（LS2MAP）的读写和去私服改动，remove_private.py 和素材服务（game/asset_server.py）共用。

服务端地图文件：'LS2MAP' + 地图号(2) + 名字(32, GBK) + 宽高(各 2) + 地表 w*h + 物件 w*h（都是高位在前的 2 字节）+ 后面的不管。
原版客户端进图后服务端按格把地表和物件发过来（M 指令），客户端照收照写进自己的 map/<号>.dat（system/map.cpp writeMap），
所以玩家看到的地图以服务端这份为准。

私服在地图上动的两类东西（私服内容清单.txt）：
  officialmap <data 下的相对路径> [8.0 data 下的相对路径]   这张图被私服加了摆设：地表和物件换成流出的 8.0 里同号那张的（名字不动）
  mapobj <起> <止>                                    所有地图里这段编号的物件都拿掉（石头字：私服拿它在地图上拼网址）
"""
import os
import struct
import village_data
from pathlib import Path

HERE = Path(__file__).resolve().parent
OFF80 = HERE.parents[1] / "upstream" / "gavinlinasd-StoneAge" / "gmsv" / "data"
LIST = HERE / "私服内容清单.txt"


def parse(raw: bytes):
    """返回 (地图号, 宽, 高, 地表 list, 物件 list)；不是地图文件返回 None"""
    if len(raw) < 44 or raw[:6] != b"LS2MAP":
        return None
    floor = struct.unpack_from(">H", raw, 6)[0]
    w, h = struct.unpack_from(">HH", raw, 40)
    n = w * h
    if len(raw) < 44 + 4 * n:
        return None
    return floor, w, h, list(struct.unpack_from(f">{n}H", raw, 44)), list(struct.unpack_from(f">{n}H", raw, 44 + 2 * n))


def build(raw: bytes, tiles, objs) -> bytes:
    """把地表和物件写回原文件内容（其余字节不动）"""
    n = len(tiles)
    return raw[:44] + struct.pack(f">{n}H", *tiles) + struct.pack(f">{n}H", *objs) + raw[44 + 4 * n:]


def rules(list_path: Path = LIST):
    """读清单里的地图规则：({相对路径: 8.0 相对路径}, [(起, 止), …])"""
    official, ranges = {}, []
    for line in list_path.read_text(encoding="utf-8").splitlines():
        p = line.split("#", 1)[0].split()
        if len(p) >= 2 and p[0] == "officialmap":
            official[p[1]] = p[2] if len(p) > 2 else p[1]
        elif len(p) == 3 and p[0] == "mapobj":
            ranges.append((int(p[1]), int(p[2])))
    return official, ranges


def _marju_shortcuts(floor, w, h, tiles, objs):
    # 马祖送信。前两层沿原有路口打通三格宽的折线，保留宝袋支路。
    roads = {
        (122, 300, 200): [(7, 6, 78, 8), (76, 9, 78, 60), (79, 58, 174, 60),
                          (172, 61, 174, 114), (175, 112, 258, 114),
                          (256, 115, 258, 162), (259, 160, 288, 162),
                          (156, 11, 161, 12)],  # 接通 (162,12) 宝袋旁的断路
        (118, 250, 180): [(180, 12, 231, 14), (180, 15, 182, 33),
                          (70, 31, 179, 33), (70, 9, 72, 30), (13, 9, 69, 11)],
    }.get((floor, w, h))
    if (floor, w, h) == (119, 200, 200):
        # 每圈两排石墙的锚点错开，连同墙下的阻挡格一起清掉。
        roads = [(x, y, x + 5, y + 4) for x, y in (
            (95, 13), (87, 21), (99, 29), (102, 36),
            (92, 43), (85, 50), (97, 57), (91, 64))]
    if not roads:
        return False
    for left, top, right, bottom in roads:
        for y in range(top, bottom + 1):
            for x in range(left, right + 1):
                i = y * w + x
                if objs[i] in (2, 15201, 15205):
                    objs[i] = 0
                if not 4000 <= tiles[i] <= 4008:
                    tiles[i] = 4000 + (x * 7 + y * 5 + x * y) % 9
    return True


def _layers(raw: bytes, rel: str, official: dict, ranges: list):
    """只解析一次。素材服务直接取图层，离线清理工具需要写回时才重新打包。"""
    m = parse(raw)
    if not m:
        return None
    floor, w, h, tiles, objs = m
    if floor in village_data.FLOORS:
        source = parse((village_data.SOURCE / f"{floor}.map").read_bytes())
        if not source or source[0] != floor:
            raise ValueError(f"四村参考图不匹配 {floor}")
        return source[1:], ["恢复四村常态地图"]
    notes = []
    src = official.get(rel)
    if src:
        o = parse((OFF80 / src).read_bytes()) if (OFF80 / src).is_file() else None
        if not o or o[0] != floor or (o[1], o[2]) != (w, h):
            notes.append(f"8.0 里没有同号同大小的 {src}，没换")
        else:
            tiles, objs = o[3], o[4]
            notes.append("换成 8.0 的地表和物件")
    k = 0
    remove = {v for a, b in ranges for v in range(max(0, a), min(65535, b) + 1)}
    for i, v in enumerate(objs):
        if v in remove:
            objs[i] = 0
            k += 1
    if k:
        notes.append(f"拿掉 {k} 个石头字")
    if _marju_shortcuts(floor, w, h, tiles, objs):
        notes.append("打通马祖送信迷宫近路")
    return (w, h, tiles, objs), notes


def fix(raw: bytes, rel: str, official: dict, ranges: list):
    """按规则改一张图；没改返回 None。返回 (新内容, 说明)"""
    result = _layers(raw, rel, official, ranges)
    if not result or not result[1]:
        return None
    (w, h, tiles, objs), notes = result
    if (w, h) != struct.unpack_from(">HH", raw, 40):
        # 玛丽娜丝医院的旧图是 50×50，恢复 30×30 时不能带回旧图尾部。
        raw = raw[:40] + struct.pack(">HH", w, h)
    return build(raw, tiles, objs), "，".join(notes)


_INDEX = {}


def map_files(map_dir: Path):
    """地图目录下的文件，顺序和服务端一样（map/readmap.c MAP_readMapDir → legacy_util.c rgetFileName：
    readdir 原样顺序，碰到目录就钻进去，最多 2000 个）。同一个地图号有两个文件时服务端用后读到的那个"""
    out = []

    def walk(d):
        for e in os.scandir(d):
            if len(out) >= 2000:
                return
            if e.name.startswith("."):
                continue
            if e.is_dir():
                walk(e.path)
            else:
                out.append(Path(e.path))
    walk(map_dir)
    return out


def floor_files(server_data: Path) -> dict:
    """{地图号: 文件}，和运行数据里服务端用的那份一样：清单 file 行挪走的私服地图不算，同号的用后读到的"""
    key = str(server_data)
    stamp = LIST.stat()
    version = stamp.st_mtime_ns, stamp.st_ctime_ns, stamp.st_size
    if key not in _INDEX or _INDEX[key][0] != version:
        removed = []
        for line in LIST.read_text(encoding="utf-8").splitlines():
            p = line.split("#", 1)[0].split()
            if len(p) == 2 and p[0] == "file" and p[1].startswith("map/"):
                removed.append(p[1])
        idx = {}
        for f in map_files(server_data / "map"):
            rel = f.relative_to(server_data).as_posix()
            if any(rel == r or rel.startswith(r + "/") for r in removed):
                continue
            try:
                with f.open("rb") as fp:
                    head = fp.read(8)
            except OSError:
                continue
            if head[:6] == b"LS2MAP":
                idx[struct.unpack_from(">H", head, 6)[0]] = f
        _INDEX[key] = version, idx
    return _INDEX[key][1]


def display(server_data: Path, floor: int):
    """素材服务用：这张图玩家实际看到的地表和物件（整合包服务端那份 + 去私服改动），找不到返回 None。
    返回 (宽, 高, 地表, 物件)"""
    f = floor_files(server_data).get(floor)
    if not f:
        return None
    raw = f.read_bytes()
    official, ranges = rules()
    result = _layers(raw, f.relative_to(server_data).as_posix(), official, ranges)
    return result[0] if result else None
