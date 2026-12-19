#!/usr/bin/env python3
"""拿整合包的游戏数据和“官服底子”比对，生成要拿掉的私服清单（老板 12-09：只要原版官服的）。

底子（都下在 upstream/，不进版本库；见 路线图-去私服.md 第二节「判断依据和官服底子」）：
  upstream/chenmingbiao-stone-age        官服 2.5 的服务端数据（最干净，但只到 2.5）
  upstream/gavinlinasd-StoneAge          网上流出的 8.0 服务端和数据（官服 8.0 底子，混着少量早期私服加的）
  upstream/AthenaCN-StoneAge_Longzoro    Longzoro 私服版数据（整合包就是在它上面再改的）
客户端图库：基础包 adrn_138 / spr_116；8.0 扩展包 data/sbin 1~13（造型 104001 起）。

用法：
  python3 compare_official.py pets                      # 写 私服宠物清单.txt
  python3 compare_official.py items <运行目录>/gmsv/data  # 写 私服道具清单.txt（要先跑过一次 run.sh，按拿掉私服 NPC 以后的数据查引用）
"""
import re
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent.parent
UP = Path("/Users/kane/stoneage-re/upstream") if not (ROOT / "upstream").exists() else ROOT / "upstream"
PACK = ROOT / "data/orig/server/gmsv/data"
CLIENT = ROOT / "data/orig/client/data"
OFF25 = UP / "chenmingbiao-stone-age/gmsv/data"
OFF80 = UP / "gavinlinasd-StoneAge/gmsv/data"

sys.path.insert(0, str(ROOT / "tools/extractor"))


def csv_rows(f: Path, key_col: int, min_cols: int = 40) -> dict:
    out = {}
    if not f.exists():
        return out
    for ln in f.read_bytes().decode("gbk", "replace").splitlines():
        if not ln or ln.startswith("#"):
            continue
        c = ln.split(",")
        if len(c) < min_cols:
            continue
        try:
            out[int(c[key_col])] = c
        except ValueError:
            pass
    return out


# 流出的 8.0 数据里混着的早期私服宠物：名字带 VIP 的（官服没有 VIP 宠）一律算私服，另外点名这几组
FORCE_PETS = {
    **{i: "圣斗士（穆、撒加……）：整合包在英雄战场 8211 插的「黄金12宫」守护用的；流出的 8.0 里有这些怪但没有一个 NPC 用" for i in range(10000, 10012)},
    13006: "神经病（私服怪）", 13105: "牛比的牧羊人（私服怪）",
    21002: "VIP橙虎，整合包改名「摩鲁贝卡」藏起来（12-17 查到）",
    **{i: "四神兽复制品：官服的四神兽是凯恩（青龙）、菲奇亚（朱雀）、佩露夏（白虎）、美拉（玄武），这四个只在流出 8.0 的私服目录 my/mowang3 里用（12-17）" for i in range(13001, 13005)},
    **{i: "小恶魔：只在流出 8.0 的私服目录 my/mowang6~8 里用（12-17）" for i in range(13101, 13105)},
    **{i: "流出 8.0 里只有私服 NPC 在发（12-17 老板定删）" for i in [1180, 1181, 1184, 1185, 1186, 1187, 1188, 1189, 1190, 1191]},
    **{i: "官服 2.5、17173、台服 welovesa 都没有，哪里都没用到（12-17 老板定删）" for i in [1197, 1198, 1199, 1200, 1205, 1206, 1207, 1208, 1209, 1210, 1211, 1212, 1213, 1214, 1215, 1216, 1217, 1218, 1219, 1220, 1221, 1268, 1279, 1310, 1311, 1312, 1313, 1314, 2317, 2318, 2319, 2320, 2321, 2322, 2323, 2324, 2325, 2326, 2327, 2328, 2329, 2330, 2331, 2332, 4000, 4001, 4002, 4003, 4016, 5045, 5046, 5047]},
    **{i: "不要问我从哪里来（私服怪）" for i in range(14001, 14011)},
}


def pets() -> None:
    from sa_unpack import StoneAgeArchive
    arc = StoneAgeArchive(str(CLIENT))
    pk = csv_rows(PACK / "enemybase1.txt", 6)
    o25 = csv_rows(OFF25 / "enemybase1.txt", 6)
    o80 = csv_rows(OFF80 / "enemybase1.txt", 6)
    lines = []
    n = {"ext": 0, "base": 0, "nogfx": 0}
    for tid in sorted(pk):
        c = pk[tid]
        forced = FORCE_PETS.get(tid) or ("名字带 VIP，官服没有 VIP 宠" if "VIP" in c[0] else None)
        if (tid in o25 or tid in o80) and not forced:
            continue   # 官服 2.5 或流出的 8.0 数据里有：留着
        g = int(c[36]) if c[36].strip().lstrip("-").isdigit() else -1
        kind = "ext" if g in arc.spr_file else ("base" if g in arc.spr_index else "nogfx")
        n[kind] += 1
        note = {"ext": "扩展图", "base": "基础图", "nogfx": "图库里没有这个造型"}[kind]
        lines.append(f"pet {tid:<6} {c[0]:<14} # 造型 {g}，{note}" + (f"；流出的 8.0 里也有，但{forced}" if forced else ""))
    head = [
        "# 私服加的宠物（宠物模板编号）。由 compare_official.py pets 生成，remove_private.py 在 run.sh 启动时用。",
        "# 判断：整合包 enemybase1.txt 里有、官服 2.5 数据和流出的 8.0 数据里都没有的模板编号；再加上流出的 8.0 里混着的早期私服宠（名字带 VIP 的、FORCE_PETS 点名的）。",
        f"# 共 {len(lines)} 个：用扩展图 {n['ext']}、用基础图 {n['base']}、图库里没造型 {n['nogfx']}。名字里多是 VIP、DIY、土豪、草泥马、猪年、炼狱、阎罗……",
        "# 拿掉一个模板时：宠物底表 enemybase1 删这一行；怪物表 enemy1 里用它的行也删；遇敌组 group1 里摘掉这些怪；组空了就删组，遇敌表 encount 里摘掉这个组。",
        "# 想留哪只：删掉那一行，重启服务端。",
        "",
    ]
    (HERE / "私服宠物清单.txt").write_text("\n".join(head + lines) + "\n", encoding="utf-8")
    print(f"写了 {len(lines)} 个私服宠物模板：{n}")


# 被留下来的数据用到、但明显是私服往官服东西里塞的道具（官服怪物掉的精炼材料、私服登录送的礼包等），照样拿掉
FORCE_ITEMS = {
    19042: "宝石精炼秘方（沉睡洞窟的牛掉，私服精炼系统）",
    19055: "红珊瑚原液（官服怪物修格尔掉，私服精炼系统）", 19056: "绿珊瑚原液", 19057: "蓝珊瑚原液", 19058: "黄珊瑚原液",
    19398: "欢乐派派送No3", 19399: "欢乐派派送No4", 19400: "欢乐派派送No5",
    19415: "神奇的糖果（财神掉）", 19416: "神奇的糖果", 19417: "神奇的糖果",
    20798: "一等奖声望", 20799: "二等奖声望", 20800: "三等奖声望",
    30000: "等级突破戒指", 30001: "等级突破戒指",
    **{i: "搜魂水晶（私服黄金12宫的圣斗士掉）" for i in range(21207, 21228)},
    21180: "VIP祈福戒指（私服会员戒指）", 21202: "VIP荣誉之戒（VIP会员专属）",
    **{i: "私服登录送的骑乘证/礼包（ablua/freecharlogin.lua）" for i in range(40001, 40010)},
    **{i: "百变卡（私服登录送）" for i in range(50001, 50006)},
    # 编号在流出的 8.0 里有（求婚戒指、炎龙装备、套装魔盒……），整合包把这几行改成了私服的会员冲值/点卷/喇叭；
    # 8.0 那几行本身也只有它的 npc/my、npc/vipshop 在用，同样是早期私服加的，所以不换回、直接拿掉（12-10，M7 e2f6f61 注释的那 42 件里漏的）
    20794: "79级MM制作书（GM 功能）", 20812: "大喇叭（炎龙斑竹专用）", 20815: "VIP骑乘学习同意书",
    **{i: "会员冲值面值卡" for i in range(20820, 20824)},
    **{i: "点卷（会员点数）" for i in range(21312, 21318)},
}


# 整套里的一部分被官服数据用到，整套留着（公仔：零件是官服怪物掉的，拼成的整只公仔也要在）
KEEP_ITEMS = {21185, 21189, 21193, 21197, 21201}


def items(run_data: Path) -> None:
    def rd(f):
        out = {}
        for ln in f.read_bytes().decode("gbk", "replace").splitlines():
            if not ln or ln.startswith("#"):
                continue
            c = ln.split(",")
            if len(c) > 20 and c[16].strip().isdigit():
                out[int(c[16])] = c
        return out
    pk = rd(PACK / "itemset6.txt")
    off = set(rd(OFF80 / "itemset6.txt")) | set(rd(OFF25 / "itemset.txt"))
    # 流出的 8.0 道具表不全：它自己的怪物掉落、NPC 脚本里用到的编号，有些表里没有。这些也算官服底子
    num0 = re.compile(r"(?<![0-9])([0-9]{4,5})(?![0-9])")
    for ln in (OFF80 / "enemy1.txt").read_bytes().decode("gbk", "replace").splitlines():
        off |= {int(x) for x in ln.split(",")[14:24] if x.strip().isdigit()}
    for f in (OFF80 / "npc").rglob("*"):
        if f.is_file() and "/my/" not in str(f) and "vipshop" not in str(f) and "freeshop" not in str(f):
            for ln in f.read_bytes().decode("gbk", "replace").splitlines():
                if re.match(r"\s*(GetItem|AddItem|ItemList|GetRandItem|special_item)\s*:", ln, re.I):
                    off |= {int(m.group(1)) for m in num0.finditer(ln)}
    off |= KEEP_ITEMS
    priv = {i: c for i, c in pk.items() if i not in off or i in FORCE_ITEMS}
    # 留下来的数据里谁还用到：NPC 脚本里带 item 字样的行（ItemList、GetItem、DelItem、ITEM= ……）、怪物掉落、几张道具相关的表
    refs = {}
    num = re.compile(r"(?<![0-9])([0-9]{4,5})(?![0-9])")
    key = re.compile(r"item[a-z_]*\s*[:=]", re.I)
    for f in (run_data / "npc").rglob("*"):
        if not f.is_file() or f.suffix in (".bak", ".scc", ".old"):
            continue
        for ln in f.read_bytes().decode("gbk", "replace").splitlines():
            k = re.split(r"[:=]", ln, 1)[0]
            if not key.search(ln) or "msg" in k.lower() or k.strip().lower() == "limititemno":   # LimitItemNo 是店里肯收哪些道具，不会给出道具
                continue
            ids = {int(m.group(1)) for m in num.finditer(ln)}
            for a, b in re.findall(r"(?<![0-9])([0-9]{4,5})-([0-9]{4,5})(?![0-9])", ln):   # 货单里的 12050-12073 这种范围
                ids |= set(range(int(a), int(b) + 1)) if int(b) - int(a) < 500 else set()
            for i in ids & set(priv):
                refs.setdefault(i, set()).add("npc/" + str(f.relative_to(run_data / "npc")))
    # 怪物表读原件（运行目录里那份已经被 remove_private 清过掉落格子，读它会把「只有怪掉」的道具误判成没人用），跳过私服宠物的怪
    en = run_data.parent / "私服已拿掉" / "enemy1.txt"
    en = en if en.exists() else run_data / "enemy1.txt"
    dead = {int(l.split()[1]) for l in (HERE / "私服宠物清单.txt").read_text(encoding="utf-8").splitlines() if l.startswith("pet ")}
    for ln in en.read_bytes().decode("gbk", "replace").splitlines():
        c = ln.split(",")
        if len(c) > 4 and c[4].strip().isdigit() and int(c[4]) in dead:
            continue
        for x in c[14:24]:
            if x.strip().isdigit() and int(x) in priv:
                refs.setdefault(int(x), set()).add("enemy1 " + c[0])
    for name in ["gambleitems.txt", "mission.txt", "jobdaily.txt", "itemquitparty.txt", "bmitem.txt", "needitemeneny.txt"]:
        if (run_data / name).exists():
            for m in num.finditer((run_data / name).read_bytes().decode("gbk", "replace")):
                if int(m.group(1)) in priv:
                    refs.setdefault(int(m.group(1)), set()).add(name)
    drop = [i for i in sorted(priv) if i not in refs or i in FORCE_ITEMS]
    kept = [i for i in sorted(priv) if i in refs and i not in FORCE_ITEMS]
    lines = [f"item {i:<6} {priv[i][0]:<16} # {FORCE_ITEMS[i] if i in FORCE_ITEMS else '没有地方用到'}" for i in drop]
    head = [
        "# 私服加的道具（道具编号）。由 compare_official.py items 生成，remove_private.py 在 run.sh 启动时用。",
        f"# 判断：整合包 itemset6.txt 有、官服 2.5 和流出的 8.0 道具表都没有、流出的 8.0 数据（怪物掉落、官服目录的 NPC 给道具）也没用到的编号共 {len(priv)} 个。",
        f"# 其中拿掉 {len(drop)} 个：拿掉私服 NPC 以后已经没有任何 NPC、怪物、表格用到的，加上 FORCE_ITEMS 里点名的私服道具。",
        f"# 留下 {len(kept)} 个：还被留下来的 NPC 或怪物用到（多是私服照官服 8.0 重做的黄泉、瑞尔亚斯、慰灵碑等剧情的任务道具），清单见 路线图-去私服.md。",
        "# 拿掉一个道具：道具表 itemset6 删这一行；怪物表 enemy1 里掉这个道具的格子清空。玩家身上已有的这种道具，读档时服务端认不出来会丢掉。",
        "# 想留哪个：删掉那一行，重启服务端。",
        "",
    ]
    (HERE / "私服道具清单.txt").write_text("\n".join(head + lines) + "\n", encoding="utf-8")
    (HERE / "私服道具_留下的.txt").write_text(
        "# compare_official.py items 生成：官服底子里没有、但还被留下的数据用到，所以没拿掉的道具\n" +
        "\n".join(f"{i} {priv[i][0]}  <- {'; '.join(sorted(refs[i])[:3])}" for i in kept) + "\n", encoding="utf-8")
    print(f"私服道具 {len(priv)} 个：拿掉 {len(drop)}，留下 {len(kept)}")


if __name__ == "__main__":
    if sys.argv[1] == "items":
        items(Path(sys.argv[2]))
    else:
        {"pets": pets}[sys.argv[1]]()
