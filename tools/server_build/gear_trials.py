"""常驻装备挑战。序号同时是存档位，不能重排。"""
from special_pets import rd, wr

# 名称、地图、坐标、门槛、职业、前置位、奖励、原敌人编号（按顺序，首位为主将）
TRIALS = {
    4: ('魔王的挑战一', 147, 14, 5, 75, 0, 0, [2388, 2389, 2390], [2049, 1894, 1895, 1896, 1897]),
    5: ('魔王的挑战二', 154, 14, 5, 80, 0, 16, [1822, 20615, 20621], [2544, 2537, 2545, 2542, 2543]),
    6: ('魔王的挑战三', 155, 14, 5, 90, 0, 32, [1823, 20616, 20622], [2536, 2541, 2540, 2539, 2538]),
    7: ('魔王的挑战四', 156, 14, 5, 100, 0, 64, [1824, 20617, 20623], [2545, 2543, 2536, 2544, 2542, 2536]),
}


def main(data):
    path = data / 'npc/gear_trials'
    path.mkdir(exist_ok=True)
    # 旧槽位停用，保留其他挑战的存档位。
    for slot in (0, 1, 2, 3, 8, 9, 10, 11, 12, 13, 14):
        (path / f't{slot}.arg').unlink(missing_ok=True)
    create = ['NPCCREATE']

    def npc(name, floor, x, y, file, kind, gfx, args):
        create.extend(['{', 'name='+name, f'floorid={floor}', f'borncenter={x},{y}', 'dir=4', 'time=0',
                       'createnum=1', 'ignoreinvincible=1', f'enemy={kind}|file:gear_trials/{file}.arg',
                       f'graphicname={gfx}', '}'])
        wr(path / (file+'.arg'), args + [''])

    def portal(name, floor, x, y, dest, dx=14, dy=14):
        npc(name, floor, x, y, f'w{floor}_{dest}', 'npcgen_warpman', 100444, [
            'NEWWARPMAN', 'NOFREE', 'FREE:LV>0', 'WARP:0,0,0', 'NomalMsg:魔王竞技场', 'OVER',
            'TALKEVENT1', f'WARP:{dest},{dx},{dy}', 'FREE:LV>0', f'FreeMsg:{name}？', 'OVER'])

    portal('进入魔王竞技场', 1000, 76, 78, 147)
    for floor, dest in zip([147, 154, 155, 156], [154, 155, 156, None]):
        portal('返回萨姆吉尔村', floor, 26, 17, 1000, 76, 79)
        if dest:
            portal('前往下一关', floor, 23, 14, dest)

    enemy = data / 'enemy1.txt'
    lines = rd(enemy)
    source = {int(c[3]): c for c in (s.split(',') for s in lines) if len(c) > 13 and c[3].isdigit()}
    lines = [s for s in lines if not s.startswith('试炼·')]
    while lines and not lines[-1].strip():
        lines.pop()
    for i, (name, floor, x, y, level, job, requires, rewards, enemies) in TRIALS.items():
        ids = []
        for j, old in enumerate(enemies):
            eid = 17000 + 10*i + j
            if eid in source and not source[eid][0].startswith('试炼·'):
                raise ValueError(f'试炼怪编号冲突 {eid}')
            c = source[old][:14]
            c[0] = '试炼·' + c[0].removeprefix('魔王挑战')
            c[3] = str(eid)
            c[5] = c[6] = str(level + (5 if not j else -5))
            c[13] = '0'
            lines.append(','.join(c) + ',' * 20)
            ids.append(str(eid))
        args = ','.join(map(str, [i, level, job, requires, *rewards]))
        npc(name, floor, x, y, f't{i}', 'sb_dou', 100445, [
            'entype:1', f'askbattlemsg1:{name}，{level}级起。胜后再对话选一件，可重复挑战。现在开始吗？',
            'startmsg:接受挑战吧！', 'dieact:0', 'enemyno:'+','.join(ids), 'GearTrial:'+args,
            'alreadymsg:还有人在挑战，请稍候。', 'onebattle:1', 'deniedmsg:请先满足挑战条件。'])
    wr(enemy, lines + [''])
    wr(path / 'gear.create', create + [''])
