"""给实际野外遇敌补上九阶素材和料理南瓜，保留原有掉落。"""
from pathlib import Path

# https://welovesa.com/source.php?source_type=15、16、17 给出了九阶素材和怪名。
# 本服没有莫那卡，沿用在伊甸、泪之海出没的同名怪。没有普通遇敌的
# 奥特森、奥乐奇用同图号的克雷多、培罗多承接，毕卡斯、毕可斯的鸟衣草
# 也交给这组冠头龙。仅改指定野怪，不改 1 级宠、任务怪或捕捉条件。
# 2012 年万圣节在五十年前波拉岛打巴朵兰恩、奥卡洛斯，集藤换南瓜。
# https://games.sina.com.cn/o/n/2012-10-31/1225665184.shtml
# 常驻版由这两只怪直接掉料理原料 20665。权重为本服取值，素材参照
# 九阶水晶材料 12008 的 5，南瓜参照普通食材 50，均再乘服内掉落倍率。
# enemy1 编号 -> (enemybase1 编号, 道具编号)
DROPS = {
    1714: (775, (12018,)),  # 芭拉芭
    1710: (810, (12028,)),  # 塔斯夫
    1713: (773, (12028,)),  # 史凯鲁
    1732: (774, (12038,)),  # 耶普鲁
    1728: (808, (12048,)),  # 摩里
    2443: (121, (11948, 11978, 11988)),  # 艾柏瑞
    2444: (122, (11948, 11978, 11988)),  # 呼萨瑞
    2446: (80, (11938, 11948, 11958)),   # 克雷多
    2447: (89, (11938, 11948, 11958)),   # 培罗多
    1473: (303, (20665,)),  # 巴朵兰恩
    1474: (301, (20665,)),  # 奥卡洛斯
}


def apply(data: Path) -> int:
    path = data / 'enemy1.txt'
    lines = path.read_bytes().splitlines(keepends=True)
    changed = 0
    seen = set()
    for index, line in enumerate(lines):
        raw = line.rstrip(b'\r\n')
        row = raw.split(b',')
        if raw.lstrip().startswith(b'#') or len(row) < 34 or not row[3].strip().isdigit():
            continue
        enemy = int(row[3])
        if enemy not in DROPS:
            continue
        base, items = DROPS[enemy]
        if enemy in seen or int(row[4]) != base or int(row[5]) <= 1:
            raise ValueError(f'野怪配置不符 {enemy}')
        seen.add(enemy)
        for item in items:
            code = b'%d' % item
            if any(row[j].strip() == code and int(row[j + 10].strip() or 0) > 0 for j in range(14, 24)):
                continue
            for j in range(14, 24):
                if row[j].strip() in (b'', b'0') and row[j + 10].strip() in (b'', b'0'):
                    row[j] = code
                    row[j + 10] = b'50' if item == 20665 else b'5'
                    changed += 1
                    break
            else:
                raise ValueError(f'野怪 {enemy} 没有空掉落格，无法补入 {item}')
        lines[index] = b','.join(row) + line[len(raw):]
    if seen != DROPS.keys():
        raise ValueError(f'缺少野怪 {sorted(DROPS.keys() - seen)}')
    if changed:
        path.write_bytes(b''.join(lines))
    return changed
