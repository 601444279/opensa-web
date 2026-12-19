#!/usr/bin/env python3
"""特殊宠物获取方式（老板个人设置，12-17）。不是官服内容：官服 8.0 里这 38 只宠「查不到当年怎么拿」，老板定按成长、按转生阶段放进游戏。
由 fix_data_text.py 在最后调用。开关：仓库根目录 个人设置.json 的「特殊宠物」改成 false（或环境变量 SA_NO_PERSONAL=1）就完全不加，图鉴也跟着不列；
另有 git 标记「存档-特殊宠之前-20261217」是加这些之前的版本。
也可以单独跑：python3 special_pets.py <运行目录>/gmsv/data

怪号按下面的顺序固定，供旧档、图鉴奖励和任务捕捉使用。只有前四只加入普通遇敌。
"""
import os
import sys
from pathlib import Path

ENEMY0 = 15100
ENEMY_LV1_0 = 15150
ENEMY_REWARD0 = 15200
GROUP0 = 1600
TIER1_SHARE = 0.05
WILD = [('乌拉拉', 51, 10, 14), ('卡拉龟', 51, 10, 14), ('里拉拉', 51, 10, 14), ('诺克斯', 223, 18, 22)]
# 保留旧怪物编号，即使部分已经转到环岛签池。
BONUS = [
    '固力摩', '普鲁夏', '哥斯哥斯', '华雷斯', '克利多斯', '胖达利',
    '胖达多', '佛克斯', '欧胖达', '库胖达', '奇朋菲德', '奇朋亚斯',
    '奇朋德美', '奇朋洛依', '多芬', '温多芬', '巴罗多', '巴罗特',
    '毕可斯', '毕卡斯', '米鲁多', '多鲁多', '夏斯德', '玛那斯',
    '邦诺斯娜', '里德尔', '帖伊诺斯', '奇路卡', '沃克比', '沃斯姆',
    '莱恩奇夫', '布伊酷', '布里萨尔', '怀沃夫',
]
# 只保留旧档的怪号 15200～15202，现行图鉴奖励由 encounter_table 分配。
REWARDS = ['布伊酷', '布里萨尔', '怀沃夫']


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


def retire_passes(data: Path):
    # 对已生成的运行目录也要生效，关掉个人设置后不会再运行下面的新增逻辑。
    p = data / 'itemset6.txt'
    ids = {str(i) for i in range(29000, 29007)} | {str(i) for i in range(29010, 29019)}
    lines = rd(p)
    keep = [l for l in lines if len(l.split(',')) <= 16 or l.split(',')[16].strip() not in ids]
    if len(keep) != len(lines):
        wr(p, keep)
    d = data / 'npc' / 'special_pets'
    for f in [d / 'special.create', d / 'researcher.arg', d / 'trial.template', *d.glob('guard*.arg')]:
        f.unlink(missing_ok=True)
    p = data / 'group1.txt'
    lines = rd(p)
    keep = [l for l in lines if not l.startswith('特殊宠_') or l.split(',')[1] not in RETIRED_GROUPS]
    if len(keep) != len(lines):
        wr(p, keep)


RETIRED_GROUPS = {str(i) for i in range(1604, 1638)}


def add_enemies(data: Path, temp):
    p = data / 'enemy1.txt'
    lines = rd(p)
    existing = {c[3] for c in (line.split(',') for line in lines) if len(c) > 3}
    new = []
    for k, (n, _, lo, hi) in enumerate(WILD):
        new.append(enemy_line(n, ENEMY0 + k, temp[n], lo, hi, True))
        new.append(enemy_line(n, ENEMY_LV1_0 + k, temp[n], 1, 1, True))
    for k, n in enumerate(BONUS, len(WILD)):
        new.append(enemy_line(n, ENEMY_LV1_0 + k, temp[n], 1, 1, True))
    for k, n in enumerate(REWARDS):
        new.append(enemy_line(n, ENEMY_REWARD0 + k, temp[n], 1, 1, True))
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
    existing = {c[1] for c in (line.split(',') for line in lines) if len(c) > 1}
    new = []
    for k, (n, *_) in enumerate(WILD):
        if str(GROUP0 + k) in existing:
            continue
        # 组的格式：名字,组号,要带的道具,-1,怪1..怪10,机率1..机率10；正常等级和 1 级各占一格（官服 1 级宠也是这样混在组里）
        new.append(f'特殊宠_{n},{GROUP0 + k},-1,-1,{ENEMY0 + k},{ENEMY_LV1_0 + k},,,,,,,,,100,2,,,,,,,,')
    while lines and not lines[-1].strip():
        lines.pop()
    wr(p, lines + new + [''])
    return len(new)


def add_encount(data: Path):
    """清理旧组及其权重，只给前期四只加普通遇敌。"""
    p = data / 'encount.txt'
    lines = rd(p)
    by_row = {}
    if enabled():
        for k, (_, row, *_) in enumerate(WILD):
            by_row.setdefault(row, []).append(GROUP0 + k)
    for i, l in enumerate(lines):
        c = l.split(',')
        if len(c) < 30 or not c[0].strip().isdigit():
            continue
        row = int(c[0])
        for j in range(10):
            if c[10 + j].strip() in RETIRED_GROUPS:
                c[10 + j] = c[20 + j] = ''
        # 743 会挡住 744 的动物园补抓区域。
        if row == 744 and int(c[9]) <= 1:
            c[9] = '2'
        lines[i] = ','.join(c)
        groups = [x.strip() for x in c[10:20]]
        add = [gid for gid in by_row.get(row, []) if str(gid) not in groups]
        if not add:
            continue
        probs = [int(x) if x.strip().isdigit() else 0 for x in c[20:30]]
        total = sum(probs[j] for j in range(10) if groups[j])
        free = [j for j in range(10) if not groups[j]]
        if len(free) < len(add):
            print(f'特殊宠：遇敌表第 {row} 行空位不够，跳过')
            continue
        w = max(1, round(total * TIER1_SHARE))
        for gid, j in zip(add, free):
            c[10 + j] = str(gid)
            c[20 + j] = str(w)
        lines[i] = ','.join(c)
    wr(p, lines)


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
    retire_passes(data)
    add_encount(data)
    if not enabled():
        print('特殊宠物（个人设置）：开关关着（个人设置.json 或 SA_NO_PERSONAL=1），没加')
        return
    temp = templates(data)
    names = [n for n, *_ in WILD] + BONUS + REWARDS
    missing = set(names) - temp.keys()
    if missing:
        raise ValueError(f'特殊宠物模板找不到：{missing}')
    print(f'特殊宠物：新增怪 {add_enemies(data, temp)}，遇敌组 {add_groups(data)}')


def names_json() -> str:
    import json
    return json.dumps({'enabled': enabled(), 'wild': [n for n, *_ in WILD], 'bonus': BONUS}, ensure_ascii=False)


if __name__ == '__main__':
    if sys.argv[1] == '--names':
        print(names_json())
    else:
        main(sys.argv[1])
