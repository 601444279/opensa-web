"""四村常态图。只换地表、物件和指定坐标，保留本服任务及后期房间。"""
import re
from pathlib import Path

SOURCE = Path(__file__).with_name("villages")
FLOORS = {1000, 2000, 2005, 2006, 3000, 4000}

# 2000→2003 宠店、2005 医院、2020 道场。旧 2012 柜台少了右侧入口。
# 2.5 不含 1998 秘室和 1999 召唤房，分别移到村长身后与南码头尽头。
PORTALS = {
    # 北墙外的厨房旧门和海盗船回村点无法从村内步行到达。
    b'2000,65,31': b'2000,64,33', b'2000,66,31': b'2000,65,33',
    b'2000,9,2': b'2000,64,58', b'2000,10,2': b'2000,65,58',
    b'2000,80,58': b'2000,75,57', b'2000,80,59': b'2000,75,58',
    b'2000,73,92': b'2000,66,82', b'2000,79,45': b'2000,69,51',
    b'2005,25,49': b'2005,10,16', b'2005,26,49': b'2005,10,15',
    b'2006,20,3': b'2006,20,12',
    b'2000,84,130': b'2000,81,120', b'2000,84,131': b'2000,82,120',
}


def warp_table(raw):
    lines = []
    for line in raw.splitlines(keepends=True):
        parts = line.split(b':')
        if parts[:2] == [b'NONE', b'NULL'] and len(parts) >= 5:
            # 私服融合中心已停用。只留回村出口，让旧档能离开。
            if parts[2:4] == [b'2000,86,88', b'1997,8,25']:
                continue
            if parts[2] in (b'1997,2,25', b'1997,2,26', b'1997,2,27') and parts[3] == b'2000,77,76':
                continue
            if parts[2:4] == [b'2012,16,21', b'2000,50,71']:
                lines.append(b'NONE:NULL:2000,51,71:2012,16,21:NULL\n')
                parts[3] = b'2000,51,71'
            for pos in (2, 3):
                parts[pos] = PORTALS.get(parts[pos], parts[pos])
        lines.append(b':'.join(parts))
    return b''.join(lines)


# 文件、楼层、原站位和新站位。只调整出生格和移动中心，脚本内容保持原样。
MOVES = {
    'chatroom/chatroom': {(2000,87,78):(87,81)},  # 避开竞技场看板与门口的向导
    'genout/shop_m': {
        (2005,23,9):(11,8), (2005,29,9):(15,7), (2005,26,10):(18,7),
        (2005,34,14):(19,15), (2006,20,8):(20,14), (2006,23,4):(23,14),
    },
    'genout/sp': {(2000,91,51):(67,58)},
    'chatroom/duelranking': {(2000,70,60):(63,55)},
    'newguest/familyman': {(2006,13,5):(15,12)},
    'sainasu/event/event02': {(2000,54,97):(55,92)},
    'sa50/alchemy/alchemy': {(2000,62,33):(66,33)},
    'sa70/collect/collect': {(2000,71,112):(67,93)},
    'sa70/crisis/crisis': {(2000,78,75):(64,77)},
}


def move_npcs(raw, moves):
    def block(m):
        s = m.group()
        floor = re.search(rb'(?m)^floorid=(\d+)', s)
        origin = re.search(rb'(?m)^born(?:corner|center)=(\d+),(\d+)', s)
        if not floor or not origin:
            return s
        x, y = map(int, origin.groups())
        dest = moves.get((int(floor[1]), x, y))
        if not dest:
            return s
        old = b'%d,%d' % (x, y)
        new = b'%d,%d' % dest
        def move(field):
            tail = field[2]
            # borncenter 的末两项是范围，borncorner 的末两项是另一个角。
            if field[1] != b'borncenter' and tail == b',' + old:
                tail = b',' + new
            return field[1] + b'=' + new + tail
        return re.sub(rb'(?m)^(borncorner|borncenter|movecenter)=' + old + rb'((?:,\d+,\d+)?)\b', move, s)
    return re.sub(rb'\{[^{}]*\}', block, raw)


def restore(data, keep_original, added):
    for src in SOURCE.iterdir():
        if src.suffix == '.map' or not src.name.startswith(('2000npc_', 'msg_', 'tman_')):
            continue
        rel = 'npc/genout/' + src.name
        if (data / rel).exists():
            keep_original(rel)
        else:
            added.append(rel)
        (data / rel).write_bytes(src.read_bytes())
    for key, moves in MOVES.items():
        rel = 'npc/' + key + '.create'
        (data / rel).write_bytes(move_npcs(keep_original(rel), moves))
    rel = 'npc/genout/sp_2000_67_58'
    (data / rel).write_bytes(keep_original(rel).replace(b'Born:2000,89,51', b'Born:2000,65,58'))
    rel = 'map/mapwarp.txt'
    (data / rel).write_bytes(warp_table(keep_original(rel)))
