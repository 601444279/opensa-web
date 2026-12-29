#!/usr/bin/env python3
"""官服送的宠，单机版怎么拿（老板 12-17 定：官服当年靠活动、礼包、抽奖、任务送的，按官服原来的路子改成单机能拿）。
由 fix_data_text.py 调用（在 special_pets 前面，不受「个人设置.json」开关管：这些都是官服宠）。也可以单独跑：python3 official_gifts.py <运行目录>/gmsv/data

通用来吉卡不分怪物等级，每日签到得积分，神社直接抽奖。兑换时再按角色转数筛选，详见 unlock。
五转及以上达到135级找使者领白虎，沿用旧档领取标记。凯恩五转、美拉和菲奇亚六转，均需 140 级完成天空之岛。
       布尔摩（官服火牛任务奖品，活动早结束）：四转后找使者直接领一只；
       卡克亚斯、卡克戴蒙（台服勇闯怪物岛 II，8.0 没有）：改成图鉴奖励，在 game/src/ui/pokedex.ts DEX_REWARDS（网页发 [gm petmake 奖励怪号]）。
       事件标记：布尔摩 128，四圣兽 129~132（150、158 原卡克兄弟，不再用）。
  转生送（奇娜、多鲁宝、洛卡伦恩、帖拉所伊朵）官服本来就有，不动；41 只融合宠走官服宠物融合，也不在这里。

这个服务端没编进 ITEM_MysteriousGift（_MYSTERIOUS_GIFT 关着，双击只说「什麽也没有发生」），所以签和卡都是普通道具，
由交换所（官服 changeevent 那种事件 NPC，GetPet 写几只就随机给一只，同一只写几次就多几份机率）换宠。
编号：道具 29100~29129；怪 15400~（1 级奖励版）、15500~（守护者）；NPC 写到 npc/official_gifts/。每步先看有没有加过，反复跑结果一样。
"""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from special_pets import rd, wr, has_id, enemy_line, enabled  # noqa: E402

# ---------- 编号 ----------
CARD = {'初代': 29100, '马年': 29101, '羊年': 29102}
LOT3, LOT2, LOT1, LOT0 = 29110, 29111, 29112, 29113        # 三等、二等、一等、没中
PASS3, PASS5 = 29120, 29121                                 # 圣兽试炼证（三转）（五转）
TRIAL_ITEM0 = 29122                                         # 试炼通过证 29122~29128
REWARD0 = 15400
BOSS0 = 15500
FLAGS = [128, 129, 130, 131, 132, 150, 158]

# ---------- 安排（宠物都按模板号，同名的有好几个模板）----------
CARDS = [  # (系列, [模板号...])
    ('初代', [231, 311, 1072]),                      # 奇卡洛斯 布伊德 西考
    ('马年', [901, 902, 903, 904, 968]),              # 葛雷基欧 葛雷洛比 葛雷吉鲁 葛雷马恩 艾迪希洛
    ('羊年', [1056, 1057, 1058, 1059, 335, 1060]),   # 查洛四只、翟贝里恩、雷帝斯洛
]
# 旧系列卡仍只兑本系列。保留首批 22 种通用卡的原怪号顺序。
CARD_EXTRAS = (
    (732, 741, 781, 1082, 1085), (750, 1112, 789), (811, 1089), (768,),
    (125, 126, 148, 149), (80, 89, 129, 179), (118, 145, 146),
)
CARD_TURNS = {t: level for level, pets in enumerate(CARD_EXTRAS) for t in pets}
# 新怪号只追加。0137 补丁使用 15478～15481 记录图鉴领取，15482、15483 用于补抓。
CARD_NEW = {733: 0, 1097: 2}
CARD_TURNS.update(CARD_NEW)
# 只改入池条件。CARD_EXTRAS 仍按原顺序分配怪号。
CARD_TURNS.update({750: 0, 1112: 0, 1089: 1, 125: 3, 148: 3, 149: 3, 129: 4, 179: 4, 118: 5})
DEX_NEW = (119, 117, 120, 749, 1090, 1091, 1070)
QUEST_NEW = (160, 1114)
CARD_PROB = 6          # 按千分算，SP_DROPRATE=200 时每只可掉卡的怪有 1.2% 概率掉通用来吉卡。
LOTS = [  # (道具, 名字, 档, [(模板号, 份数)...])  份数＝在签里出现几次（MysteriousGift 最多 20 份）
    (LOT3, '长毛象签·三等', 3, [(4, 1), (1232, 1), (1235, 1), (1233, 1), (1234, 1)]),
    (LOT2, '长毛象签·二等', 2, [(910, 1), (965, 1), (1133, 1), (800, 1), (1075, 1), (725, 1), (1076, 1), (1253, 1), (1254, 1)]),   # 12-18 夏克、夏基调成台服普通水平（119/113），从一等挪到二等
    (LOT1, '长毛象签·一等', 1, [(1278, 2), (1277, 2), (4008, 1), (4009, 2), (4010, 2), (4011, 2),
                              (1245, 2), (1244, 2), (135, 1), (136, 1)]),
]
# 追加奖励怪号，不能挪动旧存档和图鉴引用的 15400～15444。
EXTRA = {2: (55, 56, 1049), 1: (1182, 1177, 150)}


def ticket_pools():
    for iid, name, tier, pairs in LOTS:
        pool = [(t, w) for t, w in pairs if t not in DEX_ONLY]
        if enabled():
            pool.extend((t, 2 if t == 1182 else 1) for t in EXTRA.get(tier, ()))
        yield iid, name, tier, pool


UNIVERSAL_CARD = 29103
BEASTS = {918, 777, 1140, 933}   # 四圣兽，精灵王按这个顺序给
TRIALS = [  # (模板号, 名字, 要几转, 守护者等级)；12-18 守护者撤了，这张表只用来排奖励怪号和事件标记
    (169, '布尔摩', 4, 120),
    (918, '凯恩', 5, 145), (777, '佩露夏', 5, 145), (1140, '美拉', 6, 145), (933, '菲奇亚', 6, 145),
    (1251, '卡克亚斯', 5, 145), (1252, '卡克戴蒙', 5, 145),
]
EXCHANGER = (1000, 62, 92)              # 交换所，沿用原交换所坐标
TRIAL_FL = 32021                        # 精灵王（31,28）那层
TRIAL_SPOTS = [(35 + 2 * k, 13 + 2 * k) for k in range(8)]   # 第一个是使者，后面按 TRIALS；12-17 找过这几格和下、右一格都能走


def temp_info(data: Path):
    """模板号 → (名字, 造型)"""
    t = {}
    for l in rd(data / 'enemybase1.txt'):
        c = l.split(',')
        if len(c) > 37 and not l.startswith('#') and c[6].strip().isdigit():
            t.setdefault(int(c[6]), (c[0].strip(), c[36].strip()))
    return t


# 保持 LOTS 的历史顺序，已有存档和图鉴发奖依赖原怪号。
DEX_ONLY = {1244, 1245}


def unlock(t):
    if t in CARD_TURNS:
        return CARD_TURNS[t]
    if t in (903, 904, 1057, 335, 1060, 55, 1075, 1076):
        return 2
    if t == 968 or t in EXTRA[2]:
        return 3
    if t == 1182:
        return 4
    if t in (1177, 4009, 4010, 4011):
        return 5
    if t in (4008, 150):
        return 6
    for series, ids in CARDS:
        if t in ids:
            return {'初代': 0, '马年': 1, '羊年': 3}[series]
    for _, _, tier, pairs in LOTS:
        if any(t == template for template, _ in pairs):
            return {3: 0, 2: 1, 1: 4}[tier]
    raise ValueError(t)


def reward_ids():
    """每个要给出去的模板 → 1 级奖励版怪编号（来吉卡、签、试炼共用一套）"""
    temps = []
    for _, ts in CARDS:
        temps += ts
    for _, _, _, ps in LOTS:
        temps += [t for t, _ in ps]
    temps += [t for t, _, _, _ in TRIALS]
    if enabled():
        temps += [*EXTRA[2], *EXTRA[1]]
    out = {}
    for t in temps:
        out.setdefault(t, REWARD0 + len(out))
    # 不挤占 15400～15450，关闭个人设置也保持新编号不变。
    first = [t for group in CARD_EXTRAS for t in group]
    out.update({t: 15451 + i for i, t in enumerate((*first, *DEX_NEW[:3]))})
    out.update({t: 15476 + i for i, t in enumerate((*CARD_NEW, *DEX_NEW[3:], *QUEST_NEW))})
    return out


def add_items(data: Path, rid):
    p = data / 'itemset6.txt'
    lines = rd(p)
    retired = {str(PASS3), str(PASS5)} | {str(TRIAL_ITEM0 + k) for k in range(len(TRIALS))}
    clean = [l for l in lines if len(l.split(',')) <= 16 or l.split(',')[16] not in retired]
    if clean != lines:
        wr(p, clean)
        lines = clean
    if has_id(lines, 16, [CARD['初代']]):   # 加过了：只把「不是双击用的」和没中的说明对齐（改过 item() 时用）
        ids = {str(v) for v in [*CARD.values(), LOT3, LOT2, LOT1, LOT0]}
        n = 0
        for i, l in enumerate(lines):
            c = l.split(',')
            if len(c) > 20 and c[16] in ids and (c[20] != '0' or (c[16] == str(LOT0) and '丢掉' not in c[2])):
                c[20] = '0'
                if c[16] == str(LOT0):
                    c[2] = '没中，这张没用，直接丢掉就行。下次运气会更好'
                lines[i] = ','.join(c)
                n += 1
        for i, line in enumerate(lines):
            if '长毛象神社旁的交换所' in line:
                lines[i] = line.replace('长毛象神社旁的交换所', '神社交换所')
                n += 1
        if n:
            wr(p, lines)
        return n
    split = [l.split(',') for l in lines]
    card_icon = '24309'  # 来吉卡沿用原图标，不依赖已过滤的私服礼盒。
    plain = next(c for c in split if len(c) > 17 and c[0] == '通行证')
    sign = next(c for c in split if len(c) > 17 and c[16] == '2615')     # 官服神签，借它的图

    def item(base, iid, name, desc, gfx=None):
        c = list(base)
        c[0] = c[1] = name
        c[2] = desc
        c[16] = str(iid)
        if gfx:
            c[17] = gfx
        c[20] = '0'   # 12-17 老板：签双击「什麽也没有发生」也不消失。这些都是拿去给 NPC 的，不是双击用的（通行证那行是 2＝平时能用）
        return ','.join(c)

    new = []
    for s, ts in CARDS:
        new.append(item(plain, CARD[s], f'来吉卡（{s}）', '萨村神社兑换。旧系列卡按转数与等级抽本系列宠或装备。', gfx=card_icon))
    for iid, name, _, ps in LOTS:
        new.append(item(plain, iid, name, '拿到萨姆吉尔村神社交换所换一只宠', gfx=sign[17]))
    new.append(item(plain, LOT0, '长毛象签·没中', '没中，这张没用，直接丢掉就行。下次运气会更好', gfx=sign[17]))
    while lines and not lines[-1].strip():
        lines.pop()
    wr(p, lines + new + [''])
    return len(new)


# 挑战战绩 216~219 与赠宠记录分开。每场一只主将、四名护卫。
BEAST_TRIALS = [
    ('青龙·凯恩', 1275, 198, 1289, 124),
    ('白虎·佩露夏', 1273, 196, 1124, 18),
    ('玄武·美拉', 1274, 195, 1288, 335),
    ('朱雀·菲奇亚', 1276, 197, 17, 303),
]


def add_enemies(data: Path, rid, info):
    p = data / 'enemy1.txt'
    lines = rd(p)
    existing = {c[3].strip() for c in (line.split(',') for line in lines) if len(c) > 3}
    new = [enemy_line(info[t][0], e, t, 1, 1, True) for t, e in rid.items()]
    # 飞龙蛋原任务仍给20级布洛多多，神社补抽固定1级。
    if 1042 in info:
        new.append(enemy_line(info[1042][0], 15484, 1042, 1, 1, True))
    for k, (t, n, _, lv) in enumerate(TRIALS):
        new.append(enemy_line(f'试炼的{n}', BOSS0 + k, t, lv, lv, False, boss=True))
    new = [line for line in new if line.split(',')[3] not in existing]
    lines = [l for l in lines if not l.startswith('圣战·')]
    # 已安装的羊年卡保留奖励怪号，更新旧行的物种名。
    for i, line in enumerate(lines):
        if line.startswith(('雷帝斯洛,', '翟贝里恩,')) and line.split(',')[3:5] == ['15412', '335']:
            lines[i] = info[335][0] + ',' + line.split(',', 1)[1]
    occupied = {c[3].strip() for c in (l.split(',') for l in lines) if len(c) > 3}
    for i, (_, *team) in enumerate(BEAST_TRIALS):
        for j, t in enumerate(team):
            eid = 15510 + i * 4 + j
            if str(eid) in occupied:
                raise ValueError(f'圣兽挑战怪编号冲突 {eid}')
            lv = 165 if j == 0 else 105
            row = enemy_line('圣战·' + info[t][0], eid, t, lv, lv, False, boss=True)
            new.append(row.replace('wa:0;0;2;0;0;0;0;', 'wa:0;0;2;2;2;2;2;'))
    while lines and not lines[-1].strip():
        lines.pop()
    wr(p, lines + new + [''])
    return len(new)


def add_drops(data: Path):
    # 旧卡沿用各自宠池，装备池共用。覆盖旧运行目录已有的卡面说明。
    items = data / 'itemset6.txt'
    lines = rd(items)
    description = '萨村神社兑换。旧系列卡按转数与等级抽本系列宠或装备。'
    legacy = {str(v) for v in CARD.values()}
    for i, line in enumerate(lines):
        c = line.split(',')
        if len(c) > 16 and c[16] in legacy:
            c[2] = description
            lines[i] = ','.join(c)
    for i, line in enumerate(lines):
        c = line.split(',')
        if len(c) > 16 and c[16] == str(UNIVERSAL_CARD):
            break
    else:
        c = next(c for c in (line.split(',') for line in lines)
                 if len(c) > 16 and c[16] == str(CARD['初代']))
        c[0] = c[1] = '来吉卡（通用）'
        c[16] = str(UNIVERSAL_CARD)
        while lines and not lines[-1].strip():
            lines.pop()
        i = len(lines)
        lines.extend(['', ''])
    c[2] = '萨村神社抽补给、宠物或装备。零至五转保底10、50、300抽。'
    lines[i] = ','.join(c)
    wr(items, lines)
    p = data / 'enemy1.txt'
    lines = rd(p)
    cards = {str(v) for v in [*CARD.values(), UNIVERSAL_CARD]}
    n = 0
    for i, line in enumerate(lines):
        c = line.split(',')
        if len(c) < 34 or not c[3].strip().isdigit() or int(c[3]) >= 15000 or c[13].strip() != '1':
            continue
        slot = next((j for j in range(10) if c[14+j].strip() in cards), None)
        if slot is None:
            slot = next((j for j in range(10) if c[14+j].strip() in ('', '0', '-1')), None)
        if slot is not None:
            c[14+slot], c[24+slot] = str(UNIVERSAL_CARD), str(CARD_PROB)
            if line != ','.join(c):
                lines[i] = ','.join(c)
                n += 1
    if n:
        wr(p, lines)
    return n


CHECKIN = (1000, 110, 28)
# 装备下标写进角色存档，只在末尾追加，不重排。
ISLAND_ITEMS = (20571,20572,20570,20595,20596,20597,2122,2123,2119,2120,2121)
POINT_GEAR = (*ISLAND_ITEMS,
              *range(20720, 20743), None, 10076,1452,8998,10092,18312,18364,18547,
              15206,14634,14933,17559,17060)
POINT_ITEMS = (13067,2435,11879,19011,13090,13092,18558,19013)


def trim_forest(data, info):
    """只从饲养丛林撤出 28 种，包括同名同造型的别号。"""
    targets = {info[t] for t in (*CARD_TURNS, *DEX_NEW[3:], *QUEST_NEW) if t not in (145, 146)}
    enemies = {c[3] for line in rd(data / 'enemy1.txt') if not line.startswith('#')
               for c in [line.split(',')] if len(c) > 4 and c[4].isdigit() and info.get(int(c[4])) in targets}
    areas = rd(data / 'encount.txt')
    groups = rd(data / 'group1.txt')
    forest, other, empty = set(), set(), set()
    for line in areas:
        c = line.split(',')
        if len(c) >= 30 and not line.startswith('#'):
            (forest if c[1] == '7025' else other).update(c[10:20])

    def compact(c, start, excluded):
        pairs = [(i, w) for i, w in zip(c[start:start+10], c[start+10:start+20]) if i and i not in excluded]
        if not pairs:
            return False
        pairs += [('', '')] * (10 - len(pairs))
        c[start:start+20] = [i for i, _ in pairs] + [w for _, w in pairs]
        return True

    for n, line in enumerate(groups):
        c = line.split(',')
        if len(c) < 24 or line.startswith('#') or c[1] not in forest or enemies.isdisjoint(c[4:14]):
            continue
        if not compact(c, 4, enemies):
            empty.add(c[1])
        elif c[1] in other:
            raise ValueError(f'饲养丛林与外区共用遇敌组 {c[1]}')
        else:
            groups[n] = ','.join(c)
    for n, line in enumerate(areas):
        c = line.split(',')
        if len(c) >= 30 and c[1] == '7025' and not line.startswith('#') and not empty.isdisjoint(c[10:20]):
            if not compact(c, 10, empty):
                raise ValueError(f'饲养丛林遇敌区 {c[0]} 无可用组')
            areas[n] = ','.join(c)
    wr(data / 'group1.txt', groups)
    wr(data / 'encount.txt', areas)


# 环岛终点撤掉后没有其他来源的三只，沿用原本的 1 级怪号，不改旧签。
POINT_ONLY = {324: 361, 784: 1617, 813: 1646}


def point_pool(data: Path, info):
    # Retire route NPCs and their question boards, keeping unrelated events.
    for path in ('sainasu/event/oev2.create','jaruga/event/oev.create','sa50/eot/oev2.create',
                 'genout/oev.create','genout/oev2.create','genout/eotkb.create'):
        (data/'npc'/path).unlink(missing_ok=True)
    # 复用积分表的四列。类型 11/12/13 为宠物、装备、道具。第三列为转数或装备存档位。
    ids = reward_ids()
    rows = [(info[t][0], ids[t], unlock(t), 11) for *_, pool in ticket_pools() for t, _ in pool]
    rows.extend((info[t][0], enemy, 0, 11) for t, enemy in POINT_ONLY.items())
    names = {int(c[16]): c[0] for c in (l.split(',') for l in rd(data/'itemset6.txt'))
             if len(c)>16 and c[16].isdigit()}
    rows.extend((names[i], i, k, 12) for k, i in enumerate(POINT_GEAR) if i is not None)  # 34 为已撤下的周年庆之棒，不能挪用旧存档位
    rows.extend((names[i], i, 0, 13) for i in POINT_ITEMS)
    if len(rows) >= 100 or len(POINT_GEAR) > 54:
        raise ValueError('神社奖池超过服务端容量')
    wr(data/'gambleitems.txt', [f"{''.join(name.split())} {i} {value} {kind}"
                                for name, i, value, kind in rows] + ['END 0 0 0'])


# 0129 只在成功交付后记永久解锁。水量按最初装水选择，老壶按交付时的物品区分。
def supply_medicine(data: Path):
    # 尊尼仍按原配方收三件。老存档带水回来时，只补缺少的肉。
    path = data / 'npc/sa70/true/true1.arg'
    lines = rd(path)
    start = lines.index('###身上有三种材料###')
    end = lines.index('#### 未接任务对话 ####', start)
    recipe = [(1817, '治愈之水'), (1940, '格尔顿的肉'), (2231, '奇宝的肉')]
    intro = [s for s in lines[start:end] if s.startswith(('AcceptMsg1:', 'AcceptMsg2:'))][:2]
    events = ['###身上有三种材料###']
    for mask in range(7, -1, -1):
        missing = [(i, n) for j, (i, n) in enumerate(recipe) if not mask & (1 << j)]
        check = ''.join(f'&ITEM{"=" if mask & (1 << j) else "!="}{i}' for j, (i, _) in enumerate(recipe))
        events += ['EventNo:-1', 'TYPE:ACCEPT' if missing else 'TYPE:MESSAGE', 'EVENT:LV>0&ENDEV=4' + check]
        if not missing:
            events += ['NomalWindowMsg:材料都齐了！带去奇努伊村找尊尼，打赢他就能拿到特效药。']
        else:
            if not mask & 1:
                events += intro + ['AcceptMsg3:我备好了治愈之水、格尔顿的肉和奇宝的肉。可是奇努伊村的尊尼非要跟人比试，赢了才肯配药。',
                                   'AcceptMsg4:你愿意替我去一趟，把特效药带回来救克莱姆吗？']
            else:
                events += ['AcceptMsg1:你还缺' + '、'.join(n for _, n in missing) + '，我这儿有，给你补上好吗？']
            events += ['ThanksMsg1:快带着这三样材料去奇努伊村找尊尼吧！',
                       'GetItem:' + ','.join(str(i) for i, _ in missing),
                       f'ItemFullMsg:请先在背包里腾出{len(missing)}格，装下缺的材料。']
        events += ['EventEnd', '']
    updated = lines[:start] + events + lines[end:]
    if lines != updated:
        wr(path, updated)


def add_habitats(data: Path):
    for filename, tag, entries in [
        ('sa70/wish/wish.arg', 'Habitat', {'GetItem:1811*1': 1}),
        ('sa70/honor/honor1.arg', 'Habitat', {'GetItem:2009': 2}),
        ('sa70/actuality/actuality6.arg', 'Habitat', {'GetItem:1815': 3}),
        ('sa70/true/true1.arg', 'Habitat', {'GetItem:1819': 4}),
        ('giiru/event/sink/sink03', 'WaterFill', {'GetItem:2709': 3, 'GetItem:2710': 2, 'GetItem:2711': 1}),
        ('giiru/event/sink/sink06', 'Habitat', {f'DelItem:{i}': 7 if i < 2715 else 6 if i == 2715 else 5
                                              for i in range(2712, 2719)}),
    ]:
        path = data / 'npc' / filename
        lines = rd(path)
        updated = []
        for line in lines:
            if line.startswith(tag + ':'):
                continue
            updated.append(line)
            if line.strip() in entries:
                updated.append(f'{tag}:{entries[line.strip()]}')
        if updated != lines:
            wr(path, updated)


EXCHANGE_HEAD = '''###########################################################
# 长毛象神社交换所：签换宠、来吉卡混抽（12-17，tools/server_build/official_gifts.py 生成）
###########################################################

NomalMainMsg:零至五转通用卡抽补给、宠物或装备，六转七成宠三成装备。二等签一转、一等签四转起，五转起可换部分狗年兽，布鲁多基六转起。
'''

EXCHANGE_ONE = '''
EventNo:-1
TYPE:ACCEPT
EVENT:LV>0&ITEM={item}{gate}
AcceptMsg:\\n\\n　　要用「{name}」{action}吗？
ThanksMsg:\\n\\n　　{space}，兑换结果见聊天栏。
PetFullMsg:\\n{space}再来吧。
DelItem:{item}*1
{draw}GetPet:{pets}
EventEnd
'''

EXCHANGE_BLANK = '''
EventNo:-1
TYPE:MESSAGE
EVENT:LV>0&ITEM={item}
NomalWindowMsg:\\n\\n　　没中的签我帮你收走啦。\\n
DelItem:{item}*1
EventEnd
'''

EXCHANGE_NONE = '''
EventNo:-1
TYPE:MESSAGE
EVENT:LV>0
NomalWindowMsg:\\n\\n　　零至五转通用卡抽补给、宠物或装备，六转七成宠三成装备。二等签一转、一等签四转起，五转起可换部分狗年兽，布鲁多基六转起。\\n萨村（110,28）签到领积分，神社20分一抽。同等签连续重复两次，下次必出未集齐的宠。野外怪偶尔掉通用卡。
EventEnd
'''

# 服务端在整段中搜索 TALKEVENT，连注释也会匹配。首段只放默认对话。
# 首个满足条件的事件生效，所以已领完排在最前，四圣兽倒序排列。
MESSENGER = '''NEWWARPMAN
NOFREE
FREE:LV>0
NomalMsg:四转后可以来领布尔摩，五转及以上达到135级可领白虎。140级且走过天空之岛后，五转可领凯恩，六转再领美拉和菲奇亚。要回吉鲁岛，请走（53,49）的出口。
WARP:0,0,0
OVER

{events}'''

GIVE = '''TALKEVENT{n}
WARP:0,0,0
FREE:{cond}
FreeMsg:{msg}
{act}OVER

'''

EXCHANGE = '''TALKEVENT{a}
WARP:0,0,0
FREE:LV>0&ENDEV={flag}&ITEM={item}
FreeMsg:{name}已经给过你了，这张通过证我收回啦。
DelItem:{item}*1
OVER

TALKEVENT{b}
WARP:0,0,0
FREE:LV>0&ITEM={item}
FreeMsg:你通过了{name}的试炼！它现在是你的了，好好照顾它。
DelItem:{item}*1
AddPet:{enemy}
Event_End:{flag}
OVER
'''

def add_npcs(data: Path, rid, info):
    d = data / 'npc' / 'official_gifts'
    d.mkdir(exist_ok=True)
    beasts = [(t, n, FLAGS[k]) for k, (t, n, trans, _) in enumerate(TRIALS) if t in BEASTS]
    bull = next((t, n, FLAGS[k]) for k, (t, n, trans, _) in enumerate(TRIALS) if t == 169)
    c5 = 'LV>139&TRANS>4&ENDEV=72'
    tiger = next(x for x in beasts if x[0] == 777)
    beasts.remove(tiger)
    ev = []
    give = lambda t, n, f: f'AddPet:{rid[t]}\nEvent_End:{f}\n'
    ev.append(('LV>134&TRANS>4&ENDEV!=130', '五转135级的礼物，白虎佩露夏。五转140级起，战胜四圣兽才能骑白虎。', give(*tiger)))
    last = beasts[-1][2]
    ev.append((f'LV>0&ENDEV={last}&ENDEV={bull[2]}', '四圣兽和布尔摩都已经交给你了，好好照顾它们。', ''))
    ev.append((f'LV>0&TRANS>3&ENDEV={last}', f'这是{bull[1]}，交给你了。', give(*bull)))
    for k in range(len(beasts) - 1, 0, -1):
        t, n, f = beasts[k]
        ev.append((f'LV>139&TRANS>5&ENDEV=72&ENDEV={beasts[k - 1][2]}', f'这是{n}，交给你了。（天空奖励 {k + 1}/3）', give(t, n, f)))
    t, n, f = beasts[0]
    ev.append((f'{c5}&ENDEV!={f}', f'精灵王看到了你的力量。这是{n}，交给你了。（六转后再领美拉和菲奇亚）', give(t, n, f)))
    ev.append((f'LV>0&ENDEV={bull[2]}', '布尔摩已领。五转及以上达到135级可领白虎，140级且走过天空之岛后，五转可领凯恩，六转再领美拉和菲奇亚。', ''))
    ev.append(('LV>0&TRANS>3', f'四转了啊。这是{bull[1]}，交给你了。', give(*bull)))
    events = ''.join(GIVE.format(n=i + 1, cond=c, msg=m, act=act) for i, (c, m, act) in enumerate(ev))
    def pets(pairs):
        ids = []
        for t, c in pairs:
            ids += [str(rid[t])] * c
        return ','.join(ids)
    def exchange(item, name, pairs, tier=0):
        # 先匹配高转数的完整池，再回退到低转数池。未开放的签、卡不收走。
        blocks = []
        for level in sorted({unlock(t) for t, _ in pairs}, reverse=True):
            available = [(t, w) for t, w in pairs if unlock(t) <= level]
            gate = f'&TRANS>{level - 1}' if level else ''
            if tier:
                draw = f'CircuitDraw:{tier}\n'
            else:
                # 本转候选排在末尾；旧系列已过最后一转时全池等概率。
                available.sort(key=lambda pair: unlock(pair[0]))
                older = sum(w for t, w in available if unlock(t) < level)
                draw = f'CardDraw:{item - CARD["初代"]},{level},{older}\n'
            blocks.append(EXCHANGE_ONE.format(item=item, name=name, gate=gate, pets=pets(available),
                                              draw=draw, action='换一只宠物' if tier else '抽奖',
                                              space='请留一个空宠位' if tier else '请各留一格背包和宠位'))
        return ''.join(blocks)

    exch = EXCHANGE_HEAD
    for iid, name, tier, ps in ticket_pools():
        exch += exchange(iid, name, ps, tier)
    for s, ts in CARDS:
        exch += exchange(CARD[s], f'来吉卡（{s}）', [(t, 1) for t in ts])
    exch += exchange(UNIVERSAL_CARD, '来吉卡（通用）', [(t, 1) for _, ts in CARDS for t in ts] + [(t, 1) for t in CARD_TURNS])
    exch += EXCHANGE_BLANK.format(item=LOT0)
    exch += EXCHANGE_NONE
    files = {
        'exchange': exch,
        'messenger.arg': MESSENGER.format(events=events),
    }
    mx, my = TRIAL_SPOTS[0]
    create = ['NPCCREATE',
              '{', 'name=神社交换所', f'floorid={EXCHANGER[0]}', f'borncenter={EXCHANGER[1]},{EXCHANGER[2]}', 'time=0', 'dir=4',
              'createnum=1', 'ignoreinvincible=1', 'enemy=changeevent|file:official_gifts/exchange', 'graphicname=100445', '}',
              '{', 'name=精灵王的使者', f'floorid={TRIAL_FL}', f'borncenter={mx},{my}', 'time=0', 'dir=4', 'createnum=1',
              'ignoreinvincible=1', 'enemy=npcgen_warpman|file:official_gifts/messenger.arg', 'graphicname=100444', '}']
    files['finish.arg'] = '{\nGAMBLE_TYPE:3\n}\n'
    floor, x, y = CHECKIN
    create.extend(['{', 'name=每日签到员', f'floorid={floor}', f'borncenter={x},{y}',
                       'time=0', 'dir=6', 'createnum=1', 'ignoreinvincible=1',
                       'enemy=GambleBank|file:official_gifts/finish.arg', 'graphicname=16096', '}'])
    # 按原导师顺序合并，每种职业单独列出，学习条件由技能店统一检查。
    master = ['{', 'main_msg:绿色已学会，灰色暂时不能学。', 'profession_class:0', 'skill_rate:1.0']
    for job, stem in enumerate(('warsk', 'wizsk', 'hunsk'), 1):
        lessons = []
        for suffix in ('', '2', '3'):
            teacher = data / 'npc/sa70' / (stem + suffix)
            lines = teacher.read_bytes().splitlines()
            lessons.append(next(line.split(b':', 1)[1].decode('ascii') for line in lines if line.startswith(b'profession_skill:')))
        master.append(f"lessons{job}:" + ','.join(lessons))
    files['master.arg'] = '\n'.join(master + ['}', ''])
    create.extend(['{', 'name=职业技能大师', f'floorid={floor}', f'borncenter={x-2},{y}',
                   'time=0', 'dir=6', 'createnum=1', 'ignoreinvincible=1',
                   'enemy=ProfessionShop|file:official_gifts/master.arg', 'graphicname=16185', '}'])
    for i, (name, boss, *_) in enumerate(BEAST_TRIALS):
        x, y = TRIAL_SPOTS[i + 1]
        file = f'beast{i}.arg'
        create.extend(['{', f'name={name}', f'floorid={TRIAL_FL}', f'borncenter={x},{y}',
                       'time=0', 'dir=4', 'createnum=1', 'ignoreinvincible=1',
                       f'enemy=sb_dou|file:official_gifts/{file}', f'graphicname={info[boss][1]}', '}'])
        ids = [str(15510 + 4 * i + j) for j in (0, 1, 2, 3, 3)]
        files[file] = '\n'.join([
            'entype:1', f'askbattlemsg1:{name}，五转140级起。战胜全部四圣兽可解锁白虎骑乘。现在挑战吗？',
            'startmsg:接受挑战吧！', 'dieact:0', 'enemyno:' + ','.join(ids), f'BeastTrial:{216+i}',
            'alreadymsg:还有人在挑战，请稍候。', 'onebattle:1', 'deniedmsg:请先满足挑战条件。', ''])
    for old in [d / 'trial.template', *d.glob('guard*.arg')]:   # 12-18 试炼守护者撤了
        if old.exists():
            old.unlink()
    files['official_gifts.create'] = '\n'.join(create) + '\n'
    n = 0
    for name, text in files.items():
        b = text.encode('gbk')
        f = d / name
        if not f.exists() or f.read_bytes() != b:
            f.write_bytes(b)
            n += 1
    return n


def names_json(data: Path) -> str:
    """给图鉴生成（tools/encounter_table.mjs）用：每个模板号怎么拿。"""
    import json
    rid = reward_ids()
    out = {t: [{'kind': 'lot', 'trans': 0}] for t in POINT_ONLY}
    for s, ts in CARDS:
        for t in ts:
            out.setdefault(t, []).append({'kind': 'card', 'series': s, 'trans': unlock(t)})
    for t, level in CARD_TURNS.items():
        out[t] = [{'kind': 'card', 'trans': level, 'axe': t in (145, 146)}]
    for _, name, tier, ps in ticket_pools():
        for t, _ in ps:
            if t not in DEX_ONLY:
                out.setdefault(t, []).append({'kind': 'lot', 'name': name, 'tier': tier, 'trans': unlock(t)})
    for k, (t, n, trans, lv) in enumerate(TRIALS):
        kind = 'beast' if t in BEASTS else 'bull' if t == 169 else 'dex'
        out.setdefault(t, []).append({'kind': kind, 'trans': trans, 'reward': reward_ids()[t]})
    return json.dumps({'dexNew': {t: rid[t] for t in DEX_NEW}, 'exchanger': list(EXCHANGER), 'trialFl': TRIAL_FL, 'messenger': list(TRIAL_SPOTS[0]),
                       'temps': {str(k): v for k, v in out.items()}, 'n': len(rid)}, ensure_ascii=False)


def main(data) -> None:
    data = Path(data)
    info = temp_info(data)
    rid = reward_ids()
    missing = [t for t in rid if t not in info]
    if missing:
        print(f'官服送的宠：模板 {missing} 不在 enemybase1.txt，跳过')
        return
    a = add_items(data, rid)
    b = add_enemies(data, rid, info)
    c = add_drops(data)
    trim_forest(data, info)
    point_pool(data, info)
    supply_medicine(data)
    add_habitats(data)
    e = add_npcs(data, rid, info)
    print(f'官服送的宠（来吉卡、签到和神社抽奖、圣兽）：道具 {a}，怪 {b}，掉来吉卡的怪 {c}，NPC 文件 {e}')


if __name__ == '__main__':
    if sys.argv[1] == '--names':
        print(names_json(Path(sys.argv[2]) if len(sys.argv) > 2 else Path('.')))
    else:
        main(sys.argv[1])
