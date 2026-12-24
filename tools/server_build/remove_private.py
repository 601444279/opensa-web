#!/usr/bin/env python3
"""把私服整合包加的东西从运行数据里拿掉（老板 12-09：只要原版官服的）。

用法：python3 remove_private.py <运行目录>/gmsv/data
清单在同目录 私服内容清单.txt，每行一条（# 开头是注释）：
  file <data 下的相对路径>              整个文件或目录拿掉
  npc  <create 文件相对路径> <地图号> <名字>   只拿掉这个文件里这一个 NPC（文件里还有官服的 NPC）
  rename <data 下的相对路径> <旧字> <新字>      文件里把私服改的名字换回官服的（GBK 字节长度必须一样，地图文件头用）
  pet <宠物模板编号> [名字]                     私服宠物：enemybase1 删这一行；enemy1 里用它的怪删掉；group1 里摘掉这些怪，
                                               组空了删组；encount 里摘掉删掉的组（清单在 私服宠物清单.txt，由 compare_official.py 生成）
  officialpet <宠物模板编号> [说明]             私服把官服宠物模板那一行改成别的宠（换名字、换造型）：enemybase1 这一行换回流出 8.0 里的原行
  item <道具编号> [名字]                        私服道具：itemset6 删这一行；enemy1 里掉这个道具的格子清空（清单在 私服道具清单.txt）
  cut <data 下的相对路径> <正则>                文件里删掉匹配的文字（NPC 台词里私服作者的署名、QQ 这种）；正则里不能有 #
  cutline <data 下的相对路径> <正则>            文件里删掉含匹配文字的整行（lua 入口里加载私服商城那一行）
  officialmap <map 下地图文件相对 data 的路径> [8.0 里的路径]   地图被私服加了摆设：地表和物件换成 8.0 同号那张的（见 map_fix.py）
  mapobj <起> <止>                              所有地图里这段编号的物件拿掉（私服用石头字拼的网址）
  official <data 下的相对路径>                  官服文件被私服改过：换成流出的 8.0 数据（upstream/gavinlinasd-StoneAge）里的那份；
                                               它里面 file:xxx 用到、整合包里没有的台词文件也一起拷进来（整合包删掉的官服闲聊 NPC 要用）

拿掉的东西不删，挪到 <运行目录>/gmsv/私服已拿掉/ 下，保持原来的相对路径；改过的文件也把原件放那里。
每次运行先把那里的东西全部放回原处，再按清单重新拿，所以清单删掉一行、重启服务端，那一项就回来了。
整合包原件不动。
"""
import re
import shutil
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import village_data
import classic_events
import classic_combat
import map_fix  # noqa: E402

HERE = Path(__file__).resolve().parent
OFF80 = HERE.parents[1] / "upstream" / "gavinlinasd-StoneAge" / "gmsv" / "data"   # 流出的 8.0 数据（official 规则用）
LIST = HERE / "私服内容清单.txt"
LISTS = [LIST, HERE / "私服宠物清单.txt", HERE / "私服道具清单.txt"]


def main(data: Path) -> None:
    store = data.parent / "私服已拿掉"
    added_log = store / "_官服补进来的文件.txt"
    # 1. 先全部放回（official 规则补进来的文件先删掉）
    if added_log.exists():
        for rel in added_log.read_text(encoding="utf-8").split("\n"):
            if rel and (data / rel).is_file():
                (data / rel).unlink()
        added_log.unlink()
    if store.exists():
        for p in sorted(store.rglob("*"), key=lambda x: -len(x.parts)):
            if p.is_file():
                dst = data / p.relative_to(store)
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.move(str(p), str(dst))
        shutil.rmtree(store)
    store.mkdir()

    def stash(rel: str) -> Path:
        """把原件挪进 store（整个文件或目录）；返回原路径"""
        src = data / rel
        dst = store / rel
        dst.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(src), str(dst))
        return src

    def keep_original(rel: str) -> bytes:
        """要改的文件：原件复制一份进 store（只第一次），返回内容"""
        src, dst = data / rel, store / rel
        if not dst.exists():
            dst.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(src, dst)
        return src.read_bytes()

    n_file = n_npc = n_ren = n_cut = n_off = 0
    added = []
    pets, items, offpets = set(), set(), set()
    for raw in [l for f in LISTS if f.exists() for l in f.read_text(encoding="utf-8").splitlines()]:
        line = raw.split("#", 1)[0].strip()
        if not line:
            continue
        kind, *args = line.split()
        if kind == "file":
            rel = args[0]
            if (data / rel).exists():
                stash(rel)
                n_file += 1
            else:
                print(f"  清单里的文件不在：{rel}")
        elif kind == "npc":
            rel, floor, name = args[0], args[1], " ".join(args[2:])
            if not (data / rel).exists():
                print(f"  清单里的文件不在：{rel}")
                continue
            text = keep_original(rel)
            nm = name.encode("gbk")
            fl = floor.encode()

            def drop(m: re.Match) -> bytes:
                blk = m.group(0)
                if re.search(rb"^\s*floorid\s*=\s*" + re.escape(fl) + rb"\s*$", blk, re.M) and \
                   re.search(rb"^\s*name\s*=\s*" + re.escape(nm) + rb"\s*$", blk, re.M):
                    return b""
                return blk

            new = re.sub(rb"\{[^{}]*\}", drop, text)
            if new == text:
                print(f"  没找到 NPC：{rel} {floor} {name}")
            else:
                (data / rel).write_bytes(new)
                n_npc += 1
        elif kind == "rename":
            rel, old, new_name = args[0], args[1], args[2]
            ob, nb = old.encode("gbk"), new_name.encode("gbk")
            text = keep_original(rel)
            # LS2MAP 的名字栏固定 32 字节，短名补零，保留 |0 等后缀和后面的尺寸。
            title = text[8:40].split(b"\0", 1)[0]
            renamed = title.replace(ob, nb)
            if text.startswith(b"LS2MAP") and ob in title and len(renamed) <= 32:
                (data / rel).write_bytes(text[:8] + renamed.ljust(32, b"\0") + text[40:])
                n_ren += 1
            else:
                print(f"  没找到要改的名字：{rel} {old}")
        elif kind in ("cut", "cutline"):
            rel, pat = line.split(None, 2)[1:]
            if not (data / rel).exists():
                print(f"  清单里的文件不在：{rel}")
                continue
            raw_b = keep_original(rel)
            try:
                enc, txt = "utf-8", raw_b.decode("utf-8")
            except UnicodeDecodeError:
                enc, txt = "gbk", raw_b.decode("gbk", "surrogateescape")
            rx = re.compile(r"^.*(?:%s).*(?:\r?\n|$)" % pat, re.M) if kind == "cutline" else re.compile(pat)
            new, k = rx.subn("", txt)
            if k:
                (data / rel).write_bytes(new.encode(enc, "surrogateescape"))
                n_cut += k
            else:
                print(f"  没找到要删的字：{rel} {pat}")
        elif kind == "official":
            rel = args[0]
            src = OFF80 / rel
            if not src.is_file():
                print(f"  流出的 8.0 里没有这个文件：{rel}")
                continue
            if (data / rel).exists():
                keep_original(rel)
            else:
                added.append(rel)
            (data / rel).parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(src, data / rel)
            n_off += 1
            for ref in set(re.findall(rb"file:([A-Za-z0-9_./-]+)", src.read_bytes())):
                r2 = "npc/" + ref.decode()
                if not (data / r2).exists() and (OFF80 / r2).is_file():
                    (data / r2).parent.mkdir(parents=True, exist_ok=True)
                    shutil.copyfile(OFF80 / r2, data / r2)
                    added.append(r2)
        elif kind in ("officialmap", "mapobj"):
            pass   # 等别的规则都做完，下面一起改地图
        elif kind == "pet":
            pets.add(int(args[0]))
        elif kind == "item":
            items.add(int(args[0]))
        elif kind == "officialpet":
            offpets.add(int(args[0]))
        else:
            print(f"  看不懂的行：{raw}")
    n_map = fix_maps(data, keep_original)
    village_data.restore(data, keep_original, added)
    classic_events.restore(data, keep_original, added)
    if added:
        added_log.write_text("\n".join(added) + "\n", encoding="utf-8")
    if pets:
        drop_pets(data, pets, keep_original, items)
    if items:
        drop_items(data, items, keep_original)
    if offpets:
        restore_pets(data, offpets, keep_original)
    classic_combat.restore(data, keep_original, _rewrite)
    print(f"私服内容：{n_map} 张地图去掉私服摆设，拿掉 {n_file} 个文件/目录、{n_npc} 处单个 NPC，改回 {n_ren} 处名字，删掉 {n_cut} 处字，{n_off} 个文件换回官服（补进 {len(added)} 个官服台词文件）（原件在 {store.name}/，清单 {LIST.name}）")


def fix_maps(data: Path, keep_original) -> int:
    """地图：officialmap 换回 8.0 的地表和物件，mapobj 拿掉石头字（规则和素材服务共用，见 map_fix.py）"""
    official, ranges = map_fix.rules(LIST)
    for rel in official:
        if not (data / rel).is_file():
            print(f"  清单里的地图不在：{rel}")
    n = 0
    for f in sorted((data / "map").rglob("*")):
        if not f.is_file() or f.stat().st_size < 44:
            continue
        rel = f.relative_to(data).as_posix()
        r = map_fix.fix(f.read_bytes(), rel, official, ranges)
        if r:
            keep_original(rel)
            f.write_bytes(r[0])
            print(f"  地图 {rel}：{r[1]}")
            n += 1
    return n


def _rewrite(data: Path, rel: str, keep_original, fn) -> int:
    """逐行改一个 GBK 的逗号表格文件：fn(列表) 返回 None 表示删这一行，返回列表表示改成它。返回改动行数"""
    if not (data / rel).exists():
        print(f"  数据文件不在：{rel}")
        return 0
    raw = keep_original(rel)
    out, changed = [], 0
    for ln in raw.split(b"\n"):
        body = ln.rstrip(b"\r")
        if not body or body.startswith(b"#"):
            out.append(ln)
            continue
        cols = body.split(b",")
        new = fn(cols)
        if new is None:
            changed += 1
            continue
        if new is not cols:
            changed += 1
            ln = b",".join(new) + ln[len(body):]
        out.append(ln)
    if changed:
        (data / rel).write_bytes(b"\n".join(out))
    return changed


def _int(b: bytes):
    try:
        return int(b.strip())
    except ValueError:
        return None


def drop_pets(data: Path, pets: set, keep_original, items: set) -> None:
    """私服宠物：模板 -> 用它的怪 -> 遇敌组 -> 遇敌表，一层层摘干净（服务端各表的列见 include/enemy.h、encount.h）"""
    # 宠物底表 enemybase1：第 7 列是模板编号
    n_base = _rewrite(data, "enemybase1.txt", keep_original,
                      lambda c: None if len(c) > 6 and _int(c[6]) in pets else c)
    # 怪物表 enemy1：第 4 列是怪的编号，第 5 列是用哪个模板
    dead_enemy = set()

    def f_enemy(c):
        # 偷菜谱的小偷仅用于爱雪大厨事件。保留共用的宠物模板 3042。
        chef = 21175 in items and c[3:5] == [b"6047", b"3042"]
        if chef or (len(c) > 4 and _int(c[4]) in pets):
            if _int(c[3]) is not None:
                dead_enemy.add(_int(c[3]))
            return None
        return c
    n_enemy = _rewrite(data, "enemy1.txt", keep_original, f_enemy)
    # 遇敌组 group1：名字,组号,要道具,不要道具,怪 1~10,机率 1~10
    dead_group = set()

    def f_group(c):
        if len(c) < 14:
            return c
        slots = [i for i in range(4, 14) if _int(c[i]) in dead_enemy]
        if not slots:
            return c
        new = list(c)
        for i in slots:
            new[i] = b""
            if i + 10 < len(new):
                new[i + 10] = b""
        if all(_int(new[i]) in (None, 0, -1) for i in range(4, 14)):
            if _int(c[1]) is not None:
                dead_group.add(_int(c[1]))
            return None
        return new
    n_group = _rewrite(data, "group1.txt", keep_original, f_group)
    # 遇敌表 encount：第 11~20 列是组号，第 21~30 列是对应机率（char/encount.c 的 CREATEPROB_TOKEN=11）
    n_enc = 0
    if dead_group:
        def f_enc(c):
            if len(c) < 20:
                return c
            slots = [i for i in range(10, 20) if _int(c[i]) in dead_group]
            if not slots:
                return c
            new = list(c)
            for i in slots:
                new[i] = b""
                if i + 10 < len(new):
                    new[i + 10] = b""
            return new
        n_enc = _rewrite(data, "encount.txt", keep_original, f_enc)
    print(f"私服宠物：模板 {n_base} 个，怪物 {n_enemy} 只，遇敌组改/删 {n_group} 个（删掉 {len(dead_group)} 个），遇敌表改 {n_enc} 行")


def restore_pets(data: Path, ids: set, keep_original) -> None:
    """官服宠物模板被私服改成别的宠（12-17 老板：图鉴里两个青龙）：enemybase1 那一行换回流出 8.0 的原行"""
    off = {}
    for ln in (OFF80 / "enemybase1.txt").read_bytes().split(b"\n"):
        c = ln.rstrip(b"\r").split(b",")
        if len(c) > 6 and _int(c[6]) in ids:
            off[_int(c[6])] = c
    miss = ids - set(off)
    if miss:
        print(f"  流出 8.0 里找不到这些宠物模板：{sorted(miss)}")
    n = _rewrite(data, "enemybase1.txt", keep_original,
                 lambda c: off[_int(c[6])] if len(c) > 6 and _int(c[6]) in off else c)
    print(f"私服改过的官服宠物模板：换回 {n} 行")


def drop_items(data: Path, items: set, keep_original) -> None:
    """私服道具：道具表删行，怪物掉落里清掉（道具表第 17 列是编号；enemy1 第 15~24 列掉落道具、第 25~34 列机率，见 include/enemy.h）"""
    n_item = _rewrite(data, "itemset6.txt", keep_original,
                      lambda c: None if len(c) > 16 and _int(c[16]) in items else c)

    def f_enemy(c):
        slots = [i for i in range(14, min(24, len(c))) if _int(c[i]) in items]
        if not slots:
            return c
        new = list(c)
        for i in slots:
            new[i] = b""
            if i + 10 < len(new):
                new[i + 10] = b""
        return new
    n_drop = _rewrite(data, "enemy1.txt", keep_original, f_enemy)
    print(f"私服道具：道具表删 {n_item} 个，怪物掉落改 {n_drop} 行")


if __name__ == "__main__":
    main(Path(sys.argv[1]))
