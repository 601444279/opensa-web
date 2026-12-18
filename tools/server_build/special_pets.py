#!/usr/bin/env python3
"""特殊宠物获取方式（老板个人设置，12-17）。不是官服内容：官服 8.0 里这 38 只宠「查不到当年怎么拿」，老板定按成长、按转生阶段放进游戏。
由 fix_data_text.py 在最后调用。开关：仓库根目录 个人设置.json 的「特殊宠物」改成 false（或环境变量 SA_NO_PERSONAL=1）就完全不加，图鉴也跟着不列；
另有 git 标记「存档-特殊宠之前-20261217」是加这些之前的版本。
也可以单独跑：python3 special_pets.py <运行目录>/gmsv/data

尺子（宠物来历核查.md「方案 A」、宠物获取规划.html）：普通野外宠成长一般 85~103；转生送的 90~104（五转机暴 104）；四圣兽 117~141。
  一档（≤106）野外正常出：里拉拉、卡拉龟、乌拉拉（萨姆吉尔 14 级区）、诺克斯（22 级区）。
  一至六转的捕捉地点与探险证见 WILD，顺序决定存档怪号。
"""
import os
import sys
from pathlib import Path

# ---------- 编号 ----------
ITEM_PASS1, ITEM_PASS3, ITEM_PASS5 = 29000, 29001, 29002
ITEM_PASS2, ITEM_PASS4, ITEM_PASS6 = 29003, 29004, 29005
OLD_SKY_PASS = 29006
ITEM_TRIAL0 = 29010          # 试炼通过证 29010~29018
ENEMY0 = 15100               # 野外能抓的版本
ENEMY_LV1_0 = 15150          # 野外的 1 级版本（12-17 老板：1 级的肯定要有），和正常等级的放同一个遇敌组
LV1_WEIGHT = (100, 2)        # 组里正常等级 : 1 级 的机率；1 级再乘 SP_LV1RATE（补丁 0092，现在 1000% ），约每 6 次遇到这只有 1 次是 1 级
ENEMY_REWARD0 = 15200        # 研究员给的 1 级版本
ENEMY_BOSS0 = 15300          # 试炼守护者（不能抓）
GROUP0 = 1600
TRIAL_FLAGS = [137, 138, 139]
VILLAGE = 1000               # 萨姆吉尔村
# 研究员和 3 个守护者排成屏幕上横着的一排。12-17 老板嫌原来村子中间太挤，挪到村子西边的空地：
# 这 4 格和周围一圈都能走，离别的 NPC 15 格以上、离传送点 8 格以上（按素材服务的碰撞图和 npc 摆放算的）
SPOTS = [(41 + 2 * k, 84 + 2 * k) for k in range(4)]   # 第一个是研究员，后面按 TRIALS 顺序；x-y 一样的格在屏幕上是横着一排
SPOT_X, SPOT_Y = SPOTS[0]

# ---------- 安排（宠物名 → 模板号在下面按名字从 enemybase1.txt 查）----------
# (宠物, 遇敌表行号, 等级下限, 等级上限, 门槛道具, 档)
WILD = [
    ('乌拉拉', 51, 10, 14, -1, 1), ('卡拉龟', 51, 10, 14, -1, 1), ('里拉拉', 51, 10, 14, -1, 1),
    ('诺克斯', 223, 18, 22, -1, 1),
    ('固力摩', 744, 70, 75, ITEM_PASS1, 2), ('普鲁夏', 744, 70, 75, ITEM_PASS1, 2), ('哥斯哥斯', 744, 70, 75, ITEM_PASS1, 2),
    ('华雷斯', 762, 70, 75, ITEM_PASS1, 2), ('克利多斯', 762, 70, 75, ITEM_PASS2, 7),
    ('胖达利', 835, 66, 71, ITEM_PASS2, 7), ('胖达多', 835, 66, 71, ITEM_PASS2, 7),
    ('佛克斯', 745, 70, 75, ITEM_PASS2, 7),
    ('欧胖达', 638, 85, 90, ITEM_PASS3, 3), ('库胖达', 638, 85, 90, ITEM_PASS3, 3),
    ('奇朋菲德', 712, 90, 95, ITEM_PASS4, 8), ('奇朋亚斯', 712, 90, 95, ITEM_PASS4, 8),
    ('奇朋德美', 712, 90, 95, ITEM_PASS4, 8), ('奇朋洛依', 712, 90, 95, ITEM_PASS4, 8),
    ('多芬', 713, 90, 95, ITEM_PASS3, 3), ('温多芬', 713, 90, 95, ITEM_PASS4, 8),
    ('巴罗多', 659, 100, 105, ITEM_PASS3, 3), ('巴罗特', 659, 100, 105, ITEM_PASS3, 3),
    ('毕可斯', 660, 100, 105, ITEM_PASS3, 3), ('毕卡斯', 660, 100, 105, ITEM_PASS3, 3),
    ('米鲁多', 661, 100, 105, ITEM_PASS3, 3), ('多鲁多', 661, 100, 105, ITEM_PASS3, 3),
    ('夏斯德', 915, 100, 105, ITEM_PASS3, 3), ('玛那斯', 915, 100, 105, ITEM_PASS3, 3),
    ('邦诺斯娜', 714, 90, 95, ITEM_PASS3, 3),
    # 四档里不留试炼的 6 只（12-17）：库塔伊洞窟地下 1 楼 878 / 2 楼 879 / 3 楼 880，每层两只
    ('里德尔', 878, 126, 130, ITEM_PASS4, 8), ('帖伊诺斯', 878, 126, 130, ITEM_PASS6, 9),
    ('奇路卡', 879, 131, 135, ITEM_PASS4, 8), ('沃克比', 879, 131, 135, ITEM_PASS4, 8),
    ('沃斯姆', 880, 136, 140, ITEM_PASS5, 4), ('莱恩奇夫', 880, 136, 140, ITEM_PASS5, 4),
    # 只追加，不移动旧怪号。图鉴仍可提前领固定的 1 级奖励。
    ('布伊酷', 878, 126, 130, ITEM_PASS6, 9),
    ('布里萨尔', 879, 131, 135, ITEM_PASS6, 9),
    ('怀沃夫', 880, 136, 140, ITEM_PASS6, 9),
]
TRIALS = ['布伊酷', '布里萨尔', '怀沃夫']  # 四档最强的 3 只，按成长从低到高
TIER1_SHARE = 0.05   # 一档每只约占这一区遇敌的 5%
RARE_SHARE = 0.02    # 二、三档每只约 2%（约 50 场一次），只在带着探险证时算


def rd(p: Path):
    return p.read_bytes().decode('gbk', 'replace').split('\n')


def wr(p: Path, lines):
    p.write_bytes('\n'.join(lines).encode('gbk', 'replace'))


def has_id(lines, col, ids):
    s = {str(i) for i in ids}
    return any(len(c) > col and c[col].strip() in s for c in (l.split(',') for l in lines))


def templates(data: Path):
    t = {}
    for l in rd(data / 'enemybase1.txt'):
        c = l.split(',')
        if len(c) > 37 and not l.startswith('#') and c[6].strip().isdigit():
            t.setdefault(c[0].strip(), int(c[6]))   # 同名取第一个（核查过：这 38 只都是唯一的玩家宠模板）
    return t


def enemy_line(name, eid, temp, lo, hi, catch, boss=False):
    ai = 'at:5;1;1|gu:0|es:0|wa:0;0;2;0;0;0;0;' if boss else 'at:0;1;1|gu:0|es:0|wa:0;0;0;0;0;0;0;'
    mid = '1,1,1,0,0,1' if boss else '1,1,1,-1,-1,0'
    return f'{name},{ai},,{eid},{temp},{lo},{hi},{mid},{1 if catch else 0}' + ',' * 20


PASS5_DESC = '带在身上，库塔伊洞窟地下3楼、伊甸大陆饲养丛林会遇到少见的宠'
PASSES = [
    (ITEM_PASS1, '特殊宠探险证（一转）', '70~75级的地区'),
    (ITEM_PASS2, '特殊宠探险证（二转）', '伊甸大陆和亚伊欧城区'),
    (ITEM_PASS3, '特殊宠探险证（三转）', '85~105级的地区'),
    (ITEM_PASS4, '特殊宠探险证（四转）', '伊甸大陆西方和库塔伊洞窟地下1~2楼'),
    (ITEM_PASS5, '特殊宠探险证（五转）', '库塔伊洞窟地下3楼和饲养丛林'),
    (ITEM_PASS6, '特殊宠探险证（六转）', '库塔伊洞窟地下1至3楼重抓帖伊诺斯、布伊酷、布里萨尔、怀沃夫'),
]


def add_items(data: Path):
    p = data / 'itemset6.txt'
    lines = rd(p)
    base = next(l for l in lines if l.split(',')[0] == '通行证' and len(l.split(',')) > 17)
    def item(iid, name, desc):
        c = base.split(',')
        c[0] = c[1] = name
        c[2] = desc
        c[16] = str(iid)
        c[20] = '0'   # 12-17：带在身上起作用、交给 NPC 的，不是双击用的（通行证那行是 2，双击会说「什麽也没有发生」）
        return ','.join(c)
    managed = {str(OLD_SKY_PASS)} | {str(i) for i, _, _ in PASSES} | {str(ITEM_TRIAL0 + k) for k in range(len(TRIALS))}
    lines = [l for l in lines if len(l.split(',')) <= 16 or l.split(',')[16] not in managed]
    new = [item(i, name, PASS5_DESC if i == ITEM_PASS5 else '带着它去' + area) for i, name, area in PASSES]
    while lines and not lines[-1].strip():
        lines.pop()
    wr(p, lines + new + [''])
    return len(new)


def add_enemies(data: Path, temp):
    p = data / 'enemy1.txt'
    lines = rd(p)
    existing = {c[3] for c in (line.split(',') for line in lines) if len(c) > 3}
    new = []
    for k, (n, _, lo, hi, _, _) in enumerate(WILD):
        new.append(enemy_line(n, ENEMY0 + k, temp[n], lo, hi, True))
        new.append(enemy_line(n, ENEMY_LV1_0 + k, temp[n], 1, 1, True))
    for k, n in enumerate(TRIALS):
        new.append(enemy_line(n, ENEMY_REWARD0 + k, temp[n], 1, 1, True))
        new.append(enemy_line(f'试炼的{n}', ENEMY_BOSS0 + k, temp[n], 145, 145, False, boss=True))
    new = [line for line in new if line.split(',')[3] not in existing]
    if not new:
        return 0
    while lines and not lines[-1].strip():
        lines.pop()
    wr(p, lines + new + [''])
    return len(new)


def add_groups(data: Path):
    p = data / 'group1.txt'
    lines = rd(p)
    existing = set()
    for j, line in enumerate(lines):
        c = line.split(',')
        if len(c) > 3 and c[1].isdigit() and GROUP0 <= int(c[1]) < GROUP0 + len(WILD):
            existing.add(int(c[1]))
            c[2] = str(WILD[int(c[1]) - GROUP0][4])
            lines[j] = ','.join(c)
    new = []
    for k, (n, _, _, _, item, _) in enumerate(WILD):
        if GROUP0 + k in existing:
            continue
        # 组的格式：名字,组号,要带的道具,-1,怪1..怪10,机率1..机率10；正常等级和 1 级各占一格（官服 1 级宠也是这样混在组里）
        new.append(f'特殊宠_{n},{GROUP0 + k},{item},-1,{ENEMY0 + k},{ENEMY_LV1_0 + k},,,,,,,,,{LV1_WEIGHT[0]},{LV1_WEIGHT[1]},,,,,,,,')
    while lines and not lines[-1].strip():
        lines.pop()
    wr(p, lines + new + [''])
    return len(new)


def add_encount(data: Path):
    """往选好的遇敌区加组。稀有的：把这一区原来的机率一起放大（原来各组之间的比例不变），让每只约占 2%。"""
    p = data / 'encount.txt'
    lines = rd(p)
    by_row = {}
    for k, (n, row, _, _, item, tier) in enumerate(WILD):
        by_row.setdefault(row, []).append((GROUP0 + k, tier))
    done = 0
    for i, l in enumerate(lines):
        c = l.split(',')
        if len(c) < 30 or not c[0].strip().isdigit():
            continue
        row = int(c[0])
        if row not in by_row:
            continue
        groups = [x.strip() for x in c[10:20]]
        add = [(gid, tier) for gid, tier in by_row[row] if str(gid) not in groups]
        if not add:
            continue
        probs = [int(x) if x.strip().isdigit() else 0 for x in c[20:30]]
        total = sum(probs[j] for j in range(10) if groups[j])
        free = [j for j in range(10) if not groups[j]]
        if len(free) < len(add):
            print(f'特殊宠：遇敌表第 {row} 行空位不够，跳过')
            continue
        if add[0][1] == 1:
            mult, w = 1, max(1, round(total * TIER1_SHARE))
        else:
            mult = max(1, round(1 / (RARE_SHARE * total)))
            w = 1
        for j in range(10):
            if groups[j]:
                c[20 + j] = str(probs[j] * mult)
        for (gid, _), j in zip(add, free):
            c[10 + j] = str(gid)
            c[20 + j] = str(w)
        lines[i] = ','.join(c)
        done += 1
    wr(p, lines)
    return done


RESEARCHER = '''NEWWARPMAN
NOFREE
FREE:LV>0
NomalMsg:一至六转可领探险证。
WARP:0,0,0
OVER

'''


def add_npcs(data: Path, temp):
    d = data / 'npc' / 'special_pets'
    d.mkdir(exist_ok=True)
    text = RESEARCHER
    for level, (item, name, area) in reversed(list(enumerate(PASSES, 1))):
        text += f'''TALKEVENT{7-level}
WARP:0,0,0
FREE:LV>0&TRANS>{level-1}&ITEM!={item}
FreeMsg:这是{name}，带上它去{area}。再和我说话可以补领其他证。
AddItem:{item}
OVER

'''
    files = {'researcher.arg': text}
    create = ['NPCCREATE', '{', 'name=特殊宠物研究员', f'floorid={VILLAGE}', f'borncenter={SPOT_X},{SPOT_Y}', 'time=0', 'dir=4',
              'createnum=1', 'ignoreinvincible=1', 'enemy=npcgen_warpman|file:special_pets/researcher.arg', 'graphicname=100446', '}']
    for old in [d / 'trial.template', *d.glob('guard*.arg')]:   # 12-18 撤掉的守护者（含更早 9 个时留下的）
        if old.exists():
            old.unlink()
    files['special.create'] = '\n'.join(create) + '\n'
    n = 0
    for name, text in files.items():
        b = text.encode('gbk')
        f = d / name
        if not f.exists() or f.read_bytes() != b:
            f.write_bytes(b)
            n += 1
    return n


def enabled() -> bool:
    """开关：仓库根目录 个人设置.json 的「特殊宠物」；环境变量 SA_NO_PERSONAL=1 强制关。图鉴生成（tools/encounter_table.mjs）读同一个文件。"""
    if os.environ.get('SA_NO_PERSONAL') == '1':
        return False
    f = Path(__file__).resolve().parents[2] / '个人设置.json'
    try:
        import json
        return bool(json.loads(f.read_text(encoding='utf-8')).get('特殊宠物', True))
    except FileNotFoundError:
        return True


def main(data) -> None:
    data = Path(data)
    if not enabled():
        print('特殊宠物（个人设置）：开关关着（个人设置.json 或 SA_NO_PERSONAL=1），没加')
        return
    temp = templates(data)
    miss = [n for n, *_ in WILD if n not in temp] + [n for n in TRIALS if n not in temp]
    if miss:
        print('特殊宠物：模板找不到，没加：', miss)
        return
    r = (add_items(data), add_enemies(data, temp), add_groups(data), add_encount(data), add_npcs(data, temp))
    print(f'特殊宠物（个人设置）：道具 {r[0]}，怪 {r[1]}，遇敌组 {r[2]}，遇敌区 {r[3]}，NPC 文件 {r[4]}')


def names_json() -> str:
    """给图鉴生成（tools/encounter_table.mjs）用：哪些宠是特殊宠、哪一档、研究员和守护者站哪。"""
    import json
    items = {-1: '', **{i: name for i, name, _ in PASSES}}
    return json.dumps({
        'enabled': enabled(),
        'village': VILLAGE,
        'researcher': list(SPOTS[0]),
        'wild': [{'name': n, 'tier': t, 'pass': items[i]} for n, _, _, _, i, t in WILD],
        'trials': [{'name': n, 'tier': 9 if n == '怀沃夫' else 4, 'reward': ENEMY_REWARD0 + k} for k, n in enumerate(TRIALS)],
        # 12-18 老板：官服野外宠史卡皮克底子 138 算五转档，带五转探险证才遇得到（门槛在 fix_data_text.py fix_skapik_gate，不受个人设置开关管）
        'extra': [{'name': '史卡皮克', 'tier': 4, 'pass': '特殊宠探险证（五转）', 'always': True,
                   'note': '五转后找{who}领「特殊宠探险证（五转）」，带着它在伊甸大陆饲养丛林 (91~96,70~75) 遇敌才会遇到，只出 1 级，约 50 场一次'}],
    }, ensure_ascii=False)


if __name__ == '__main__':
    if sys.argv[1] == '--names':
        print(names_json())
    else:
        main(sys.argv[1])
