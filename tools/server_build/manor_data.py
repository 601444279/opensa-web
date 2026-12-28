#!/usr/bin/env python3
"""庄园批（12-10）：把 10 个家族庄园要用的数据放进运行目录。由 fix_data_text.py 在最后调用（run.sh 不改），也可以单独跑：
    python3 manor_data.py <运行目录>/gmsv/data

三级日月首饰移至渔村专卖，其余照官方泄露版 upstream/AthenaCN-StoneAge_Original（和 upstream/gavinlinasd-StoneAge 逐字节一样）；整合包原件不动。
第十庄园用“10031 那套”（总经理 12-10 定：跟 AthenaCN 一致）。AthenaCN 里这一套实际是：
  外面的庄园图 7530「瑞尔亚斯庄园」（整合包已经有，同一份文件）、族长家 10031、家族对战场 10032、商店 7535/7536/7537。
  10030 这张图在任何一份服务端数据里都没有（只有客户端缓存里有），AthenaCN 的 NPC 文件名还叫 wpm_10030_*，内容写的是 7530。

做的事（每一步都能反复跑，结果一样）：
1. 地图：补 10031、10032 两张（manor/gmsv_data/map/family/1000/，从 AthenaCN 原样拷来）。
2. NPC：第十庄园的踢馆登记人、家族对战服务员/向导/召唤员、族长家守门员、家族银行、家族管理员、留言板、医生、秘书、商店，
   按 AthenaCN 原文件整份覆盖（manor/gmsv_data/npc/family/ 下 19 个文件）。这些文件里除了第十庄园 / 瑞尔亚斯那几段，和整合包一字不差；
   整合包把它们挪到 7531（族长家）和 7506（瑞尔亚斯城首长家），覆盖后 7506 的家族管理员、家族银行、家族留言板没有了（两份官方数据里都没有）。
   整合包原来的 fmpoint10/wpm_7530_*、wpm_7532_*、family/manorsman.arg10、npc/shop10_3 不再有 .create 引用，留着不删（不认 .create 以外的文件）。
3. map/mapwarp.txt：第十庄园各门口的传送点（7530/7531/7535~7538/10031 有关的行）换成 AthenaCN 那 12 行（mapwarp.txt 每次启动先被
   remove_private.py 放回整合包原件，所以这里每次都重做）。
4. map/map_noexit.txt：加 AthenaCN 的“10032 7530 53 53 0”（在对战场下线，下次上线回庄园门口；不加的话 gmsv 写死送到不存在的 10030）。
5. saac 庄园表 <运行目录>/saac/data/fmpointdir/db_fmpoint：**只在不存在时写**（里面存着哪个家族占了庄园、占领时间，saac 自己会改写）。
   10 行照 AthenaCN 的 db_fmpoint.bak（chenmingbiao 那份一样），没人占领写 -1|-1|-1；这份 saac 开了 _FIX_FMPOINTTIME，多一栏占领时间写 0。
   saac 读这个目录下的**每个文件**、不查上限，所以这个目录里不能放备份文件。

庄园 1~9 的家族对战服务员（FmPkMan）、家族对战向导（FmWarpMan）、家族召唤员（FmPkCallMan）在 npc/genout/family.create 里本来就有，不用补。
"""
import os
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
SRC = HERE / "manor" / "gmsv_data"

# 庄园表：外面地图|x|y|族长家地图|村子编号|占领家族序号|家族名|声望|占领时间
FMPOINT_ROWS = [
    "100|607|563|1041|1|-1|-1|-1|0",
    "200|73|588|2031|2|-1|-1|-1|0",
    "300|497|354|3031|3|-1|-1|-1|0",
    "400|274|532|4031|4|-1|-1|-1|0",
    "500|354|130|5031|5|-1|-1|-1|0",
    "600|183|136|6031|6|-1|-1|-1|0",
    "700|128|52|7031|7|-1|-1|-1|0",
    "800|174|279|8031|8|-1|-1|-1|0",
    "900|307|273|9031|9|-1|-1|-1|0",
    "1000|100|100|10031|10|-1|-1|-1|0",
]

# AthenaCN map/mapwarp.txt 4852~4863 行，原样
MAPWARP_MANOR10 = [
    "NONE:NULL:7600,293,172:7530,89,58:NULL",
    "NONE:NULL:7530,89,58:7600,293,172:NULL",
    "NONE:NULL:7530,36,57:7535,6,11:NULL",
    "NONE:NULL:7530,35,57:7535,5,11:NULL",
    "NONE:NULL:7535,6,11:7530,36,57:NULL",
    "NONE:NULL:7535,5,11:7530,35,57:NULL",
    "NONE:NULL:10031,8,19:7530,27,40:NULL",
    "NONE:NULL:10031,9,19:7530,27,40:NULL",
    "NONE:NULL:7536,6,11:7530,40,28:NULL",
    "NONE:NULL:7536,5,11:7530,40,28:NULL",
    "NONE:NULL:7537,6,11:7530,68,29:NULL",
    "NONE:NULL:7537,5,11:7530,68,29:NULL",
]
MANOR10_FLOORS = {"7530", "7531", "7532", "7533", "7534", "7535", "7536", "7537", "7538", "10030", "10031", "10032"}
NOEXIT_LINE = "10032 7530 53 53 0"


def copy_files(data: Path) -> int:
    n = 0
    for src in sorted(SRC.rglob("*")):
        if not src.is_file():
            continue
        dst = data / src.relative_to(SRC)
        if dst.is_file() and dst.read_bytes() == src.read_bytes():
            continue
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, dst)
        n += 1
    return n


def village_shop(data: Path) -> None:
    npc = data / 'npc'
    for shop in [*(npc / f'family/npc/shop{i}_1' for i in range(1, 11)), npc / 'genout/ser_26_8']:
        if not shop.exists():
            continue
        raw = shop.read_bytes()
        fields = dict(line.split(b':', 1) for line in raw.splitlines() if b':' in line)
        items = fields[b'ItemList'].split(b',')
        keep = [i for i, item in enumerate(items) if item not in (b'18548', b'20128')]
        if len(keep) == len(items):
            continue
        for key in (b'ItemList', b'ChangeItemCost', b'CostFame'):
            if not fields.get(key):
                continue
            values = fields[key].split(b',')
            raw = raw.replace(key + b':' + fields[key], key + b':' + b','.join(values[i] for i in keep))
        shop.write_bytes(raw)

    folder = npc / 'family/npc'
    template = (folder / 'shop1_1').read_bytes().split(b'ItemList:')[0]
    template = template.replace('欢迎光临！'.encode('gbk'), '三级首饰80级可买，双倍经验豆（智慧之果2）120级可买。'.encode('gbk'))
    (folder / 'village_shop').write_bytes(template + b'ItemList:20128,18548,20579\nCostFame:0,0,0\nChangeItemCost:500000,100000,2500\nspecial_rate:\nspecial_item:\n')
    (folder / 'village_shop.create').write_bytes("""NPCCREATE
{
floorid=2000
borncorner=61,58,61,58
time=0
createnum=1
dir=4
ignoreinvincible=1
graphicname=16035
name=首饰与经验豆商人
enemy=npcgen_shop|file:family/npc/village_shop
}
""".encode('gbk'))


def is_manor10_warp(line: bytes) -> bool:
    s = line.strip()
    if not s or s.startswith(b"#"):
        return False
    parts = s.split(b":")
    if len(parts) < 4:
        return False
    return any(p.split(b",")[0].decode("latin-1") in MANOR10_FLOORS for p in parts[2:4])


def fix_mapwarp(data: Path) -> bool:
    path = data / "map" / "mapwarp.txt"
    if not path.exists():
        return False
    raw = path.read_bytes()
    nl = b"\r\n" if b"\r\n" in raw else b"\n"
    lines = raw.split(b"\n")
    out, inserted = [], False
    for ln in lines:
        if is_manor10_warp(ln):
            if not inserted:
                out.extend(w.encode() + (b"\r" if nl == b"\r\n" else b"") for w in MAPWARP_MANOR10)
                inserted = True
            continue
        out.append(ln)
    if not inserted:   # 原文件一行都没有：加在末尾
        if out and out[-1] == b"":
            out.pop()
        out.extend(w.encode() + (b"\r" if nl == b"\r\n" else b"") for w in MAPWARP_MANOR10)
        out.append(b"")
    new = b"\n".join(out)
    if new != raw:
        path.write_bytes(new)
        return True
    return False


def fix_noexit(data: Path) -> bool:
    path = data / "map" / "map_noexit.txt"
    if not path.exists():
        return False
    raw = path.read_bytes()
    for ln in raw.split(b"\n"):
        f = ln.split()
        if f and f[0] == b"10032":
            return False
    nl = b"\r\n" if b"\r\n" in raw else b"\n"
    if raw and not raw.endswith(b"\n"):
        raw += nl
    path.write_bytes(raw + NOEXIT_LINE.encode() + nl)
    return True


def write_fmpoint(data: Path) -> str:
    d = data.parent.parent / "saac" / "data" / "fmpointdir"
    if not d.parent.parent.is_dir():   # 没有 saac 目录（单独对一份数据跑）：不管
        return "没有 saac 目录，跳过"
    d.mkdir(parents=True, exist_ok=True)
    f = d / "db_fmpoint"
    if f.exists():
        return "已有，不动"
    f.write_text("\n".join(FMPOINT_ROWS) + "\n", encoding="ascii")
    return "新写入 10 行"


def riding_officers(data: Path) -> None:
    import json
    rows = json.loads((Path(__file__).resolve().parents[2] / 'game/src/data/manor_rides.json').read_text())
    create = ['NPCCREATE']
    certs = {}
    for i, row in enumerate(rows, 1):
        certs[str(row['item'])] = row['name']
        create.extend(['{', 'name=骑乘认证官', f"floorid={row['floor']}", f"borncenter={row['x']},{row['y']}",
                       'createnum=1', 'time=0', 'dir=4', 'ignoreinvincible=1', 'graphicname=16017',
                       f'enemy=riderman|ManorRide:{i}', '}'])
    (data / 'npc/family/npc/manor_rides.create').write_bytes(('\n'.join(create)+'\n').encode('gbk'))
    certs['20767'] = certs['20766']
    items = data / 'itemset6.txt'
    lines = items.read_bytes().splitlines(keepends=True)
    for i, line in enumerate(lines):
        fields = line.split(b',')
        if len(fields) < 18 or line.startswith(b'#'):
            continue
        name = certs.get(fields[16].decode('ascii', 'ignore'))
        if name:
            fields[0] = fields[1] = (name + '骑宠证').encode('gbk')
            fields[2] = ('双击使用，全队永久获得骑乘' + name + '的资格。').encode('gbk')
            lines[i] = b','.join(fields)
    items.write_bytes(b''.join(lines))
    titles = data / 'titlename.txt'
    raw = titles.read_bytes()
    title = '2,十大庄园骑乘大师'.encode('gbk')
    if title not in raw.splitlines():
        if any(line.startswith(b'2,') for line in raw.splitlines()):
            raise ValueError('庄园骑乘称号编号冲突')
        titles.write_bytes(raw.rstrip() + b'\n' + title + b'\n')


def main(data: Path) -> None:
    n = copy_files(data)
    village_shop(data)
    riding_officers(data)
    w = fix_mapwarp(data)
    e = fix_noexit(data)
    fp = write_fmpoint(data)
    print(f"庄园数据：拷了 {n} 个文件；传送点{'改了' if w else '已是最新'}；对战场下线点{'加了' if e else '已有'}；庄园表{fp}")


if __name__ == "__main__":
    main(Path(sys.argv[1] if len(sys.argv) > 1 else "upstream/_run/gmsv/data").resolve())
