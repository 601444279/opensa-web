"""带路用的 NPC 传送边（12-17 老板：很多别的图的任务点导航不了）。asset_server._floors 调。
原来传送表只有 map/mapwarp.txt 和说暗号的守卫，漏了三大类：
1. npcgen_warp 传送点（2200 多个，.create 里 enemy=npcgen_warp|图|x|y，或 |file:xxx.arg 按条件去不同地方）。
   比如漆黑的洞窟一楼走到二楼、各种洞窟楼层，全在这里。
2. npcgen_warpman 点了对话传送的人（海底通路的通关处、各种守门人）。
3. 打赢才放行的守卫（npcenemy 类，arg 里写 warpfl/warpx/warpy）。
每条边 [从图, x, y, 到图, x, y, 方式, 有关卡]：
  方式 0 踩上去；2 点他对话并自动答「是」；3 点他对话但让玩家自己答（要打一架、要条件的）。
  有关卡 = 1：要等级以外的条件（任务、道具、打赢守卫）。前端先找没关卡的路，找不到才走有关卡的，到了能不能过看服务端。
"""
import re
from pathlib import Path

COND_OK = re.compile(r"(LV[<>=!]+\d+|GOLD[<>=]+\d+)")


def _blocks(txt):
    for blk in re.findall(r"\{([^{}]*)\}", txt):
        kv = {}
        for line in blk.splitlines():
            if "=" in line and not line.lstrip().startswith("#"):
                k, v = line.split("=", 1)
                kv[k.strip()] = v.strip()
        yield kv


def _spot(kv):
    for key in ("borncorner", "borncenter"):
        if key in kv:
            try:
                bc = [int(t) for t in kv[key].split(",")]
            except ValueError:
                return None
            if key == "borncorner" and (bc[0] != bc[2] or bc[1] != bc[3]):
                return None
            return bc[0], bc[1]
    return None


def _free_ok(cond: str) -> bool:
    """条件只看等级（或钱）：算没关卡"""
    parts = [t.strip() for t in re.split(r"[&|,]", cond) if t.strip()]
    return bool(parts) and all(COND_OK.fullmatch(t) for t in parts)


def _creates(npc: Path, need: str):
    if not npc.is_dir():
        return
    for f in npc.rglob("*.create"):
        try:
            txt = f.read_bytes().decode("gbk", "replace")
        except OSError:
            continue
        if need not in txt:
            continue
        for kv in _blocks(txt):
            try:
                fl = int(kv["floorid"].removesuffix(","))  # 萨伊洛守门兽写作 floorid=60065,
            except (KeyError, ValueError):
                continue
            sp = _spot(kv)
            if sp:
                yield fl, sp, kv


def _arg(npc: Path, name: str) -> str:
    try:
        return (npc / name).read_bytes().decode("gbk", "replace")
    except OSError:
        return ""


def npc_edges(npc: Path):
    """npcgen_warp 传送点（踩上去就传）"""
    out = []
    for fl, sp, kv in _creates(npc, "npcgen_warp|"):
        en = kv.get("enemy", "")
        if not en.startswith("npcgen_warp|"):
            continue
        p = en.split("|")
        if len(p) >= 4 and p[1].isdigit():
            try:
                tf, tx, ty = int(p[1]), int(p[2]), int(p[3])
            except ValueError:
                continue
            if tf and tf != fl:
                out.append([fl, sp[0], sp[1], tf, tx, ty, 0, 0])
            continue
        m = re.match(r"npcgen_warp\|file:(\S+)", en)
        arg = _arg(npc, m.group(1)) if m else ""
        # FREE:条件|TO:图,x,y|OVER：按顺序第一条满足的生效。只看等级的记普通边，要任务/道具的记有关卡；同一个去处只记一次
        got = set()
        for line in arg.splitlines():
            mm = re.match(r"\s*FREE:([^|]*)\|TO:(\d+),(\d+),(\d+)", line)
            if not mm:
                continue
            tf, tx, ty = int(mm.group(2)), int(mm.group(3)), int(mm.group(4))
            if not tf or tf == fl or tf in got:
                continue
            got.add(tf)
            out.append([fl, sp[0], sp[1], tf, tx, ty, 0, 0 if _free_ok(mm.group(1)) else 1])
    return out


def talk_edges(npc: Path):
    """点了对话传送的人（npcgen_warpman，不带暗号的）：对他说话 → 服务端弹「要不要去」→ 答是就传。
    条件为空、只看等级的记方式 2（自动答是）；要任务/道具的记方式 3、有关卡"""
    out = []
    for fl, sp, kv in _creates(npc, "npcgen_warpman"):
        m = re.match(r"npcgen_warpman\|file:(\S+)", kv.get("enemy", ""))
        if not m:
            continue
        arg = _arg(npc, m.group(1))
        if not arg or "warp_msg" in arg:
            continue   # 说暗号的归 asset_server._say_warps
        # npc_warpman.c：没命中 TALKEVENT 时，NOFREE 有 NomalMsg 就只说话返回。
        # 有些拒绝对白里还留着 WARP 坐标（如盐矿杭得），不能把它当成出口。
        pairs = []
        for seg in re.split(r"TALKEVENT\d*|(?=NOFREE)", arg):
            if seg.startswith("NOFREE") and "NomalMsg:" in seg:
                continue
            fr = re.findall(r"^\s*FREE:(.*)$", seg, re.M)
            wa = re.findall(r"^\s*WARP:(\d+),(\d+),(\d+)", seg, re.M)
            if len(fr) == len(wa):
                pairs += list(zip(fr, wa))
            elif fr and wa:
                pairs.append((fr[0], wa[0]))
        got = set()
        for cond, w in pairs:
            cond = cond.strip()
            tf, tx, ty = (int(t) for t in w)
            # 水苍 8 楼的看门人把队伍送到门内，仍在同一层。
            dark_gate = (fl, *sp[:2], tf, tx, ty) == (300, 103, 228, 300, 105, 228)
            if not tf or (tf == fl and fl != 21308 and not dark_gate) or tf in got:
                continue
            got.add(tf)
            ok = not cond or _free_ok(cond)
            out.append([fl, sp[0], sp[1], tf, tx, ty, 2 if ok else 3, 0 if ok else 1])
    return out


def fight_edges(npc: Path):
    """打赢才放行的守卫（arg 里有 warpfl/warpx/warpy）：走到旁边点他，玩家自己答「是」开打，打赢传走"""
    out = []
    for fl, sp, kv in _creates(npc, "file:"):
        en = kv.get("enemy", "")
        if en.startswith(("npcgen_warp|", "npcgen_warpman|")):
            continue
        m = re.match(r"[A-Za-z_][A-Za-z0-9_]*\|file:(\S+)", en)
        arg = _arg(npc, m.group(1)) if m else ""
        if "warpfl" not in arg:
            continue
        g = {k: re.search(r"^\s*" + k + r":\s*(-?\d+)", arg, re.M) for k in ("warpfl", "warpx", "warpy")}
        if not all(g.values()):
            continue
        tf, tx, ty = (int(g[k].group(1)) for k in ("warpfl", "warpx", "warpy"))
        # 英雄战场的段末守卫在 NEWEVENT1 中指定胜后落点，同图也有隔墙房间。
        heroic = m.group(1).startswith("heroic/heroic")
        if heroic and not tf:
            target = re.search(r"^WARP:(\d+),(\d+),(\d+)", arg, re.M)
            if target:
                tf, tx, ty = map(int, target.groups())
        # 碧青 8 楼打赢守护兽才会传到另一侧，不能沿原路下楼。
        if tf and (tf != fl or fl == 21208 or heroic):
            out.append([fl, sp[0], sp[1], tf, tx, ty, 3, 1])
    return out


def all_edges(npc: Path):
    return npc_edges(npc) + talk_edges(npc) + fight_edges(npc)


def plane_edges(npc: Path):
    """飞机、船（airplane 类：在起点等人，说话上机，沿 routeto 飞到别的图）。起点 → 航线上最后一张别的图的点，
    记方式 3、有关卡（要付钱、要等它停在那里，让玩家自己点它上机）。oneway:0 的回程也记一条"""
    out = []
    for fl, sp, kv in _creates(npc, "airplane|"):
        m = re.match(r"airplane\|file:(\S+)", kv.get("enemy", ""))
        arg = _arg(npc, m.group(1)) if m else ""
        r = re.search(r"^\s*routeto1:(.*)$", arg, re.M)
        if not r:
            continue
        pts = []
        for t in r.group(1).split(";"):
            try:
                f2, x2, y2 = (int(v) for v in t.split(",")[:3])
            except ValueError:
                continue
            pts.append((f2, x2, y2))
        far = [p for p in pts if p[0] != fl]
        if not far:
            continue
        dst = far[-1]
        out.append([fl, sp[0], sp[1], dst[0], dst[1], dst[2], 3, 1])
        if not re.search(r"^\s*oneway:\s*1", arg, re.M):
            out.append([dst[0], dst[1], dst[2], fl, sp[0], sp[1], 3, 1])
    return out


def all_edges(npc: Path):
    return npc_edges(npc) + talk_edges(npc) + fight_edges(npc)


def plane_edges(npc: Path):
    """飞机、船（airplane 类：在起点等人，说话上机，沿 routeto 飞到别的图）。起点 → 航线上最后一张别的图的点，
    记方式 3、有关卡（要付钱、要等它停在那里，让玩家自己点它上机）。oneway:0 的回程也记一条"""
    out = []
    for fl, sp, kv in _creates(npc, "airplane|"):
        m = re.match(r"airplane\|file:(\S+)", kv.get("enemy", ""))
        arg = _arg(npc, m.group(1)) if m else ""
        r = re.search(r"^\s*routeto1:(.*)$", arg, re.M)
        if not r:
            continue
        pts = []
        for t in r.group(1).split(";"):
            try:
                f2, x2, y2 = (int(v) for v in t.split(",")[:3])
            except ValueError:
                continue
            pts.append((f2, x2, y2))
        far = [p for p in pts if p[0] != fl]
        if not far:
            continue
        dst = far[-1]
        out.append([fl, sp[0], sp[1], dst[0], dst[1], dst[2], 3, 1])
        if not re.search(r"^\s*oneway:\s*1", arg, re.M):
            out.append([dst[0], dst[1], dst[2], fl, sp[0], sp[1], 3, 1])
    return out


def quest_edges(npc: Path):
    """任务 NPC 脚本里的传送（交换类 NPC 做完某一步把人送走，WARP:图,x,y）：最后才考虑的路，
    走到他跟前说话、玩家自己答。只收去别的图、上面几类没收过的 NPC"""
    out = []
    for fl, sp, kv in _creates(npc, "file:"):
        en = kv.get("enemy", "")
        if en.startswith(("npcgen_warp|", "npcgen_warpman|", "airplane|")):
            continue
        m = re.match(r"[A-Za-z_][A-Za-z0-9_]*\|file:(\S+)", en)
        arg = _arg(npc, m.group(1)) if m else ""
        if "warpfl" in arg:
            continue
        got = set()
        for w in re.finditer(r"WARP:\s*(\d+),(\d+),(\d+)", arg):
            tf, tx, ty = (int(t) for t in w.groups())
            if tf and tf != fl and tf not in got:
                got.add(tf)
                out.append([fl, sp[0], sp[1], tf, tx, ty, 3, 1])
    return out


def all_edges(npc: Path):
    return npc_edges(npc) + talk_edges(npc) + fight_edges(npc) + plane_edges(npc)
