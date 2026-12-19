"""动物园与焦热之地。沿用 8.5 的 my/sa85/moyu.create、shikusen、box、warp、doorpk。
只恢复通往焦热之地的任务。90 在伊甸已用，战斗号角改用 206。207 只读动物园永久进度。
"""
from pathlib import Path

from special_pets import rd, wr


def entrances(data: Path):
    d = data / 'npc' / 'pet_access'
    d.mkdir(exist_ok=True)
    # 巴克仍负责克拉肯的两个分支。进出由原看守员负责，避免进丛林吞掉任务对话。
    zoo = data / 'npc/eden2/kraken'
    p = zoo / 'kraken88_04'
    s = p.read_text(encoding='gbk')
    if 'FREE:ITEM=20646' in s:
        start = s.index('TALKEVENT1')
        end = s.index('TALKEVENT2', start)
        s = s[:start] + s[end:]
        for i in range(2, 7):
            s = s.replace(f'TALKEVENT{i}', f'TALKEVENT{i - 1}')
        p.write_text(s, encoding='gbk')
    p = zoo / 'dreampet'
    s = p.read_text(encoding='gbk')
    if '参观券' in s:
        s = '\n'.join('FreeMsg:要回伊甸动物园吗？以后随时可以再来。' if l.startswith('FreeMsg:') else l for l in s.splitlines())
        p.write_text(s + '\n', encoding='gbk')

    scripts = {
        'forest': """NEWWARPMAN
NOFREE
FREE:LV>0
WARP:0,0,0
NomalMsg:先去帮沙利斯园长找回跑掉的动物吧。
PartyMsg:请一个一个来。
OVER
TALKEVENT1
FREE:ENDEV=207
WARP:7025,143,134
FreeMsg:谢谢你帮忙找回动物！饲养丛林随时开放，要进去吗？
OVER
""",
        'shikusen': """EventNo:-1
TYPE:MESSAGE
EVENT:ENDEV=206
NomalWindowMsg:谢谢你夺回包裹。由伊甸园（21,63）进入地下通道，走到（6,3），穿过远征军驻地和洞窟，打赢魔界之门便能前往焦热之地。
EventEnd

EventNo:206
TYPE:ACCEPT
EVENT:NOWEV=206&ITEM=21102
AcceptMsg1:这是我被海盗抢走的包裹！愿意还给我吗？
ThanksMsg1:谢谢！由伊甸园（21,63）进入地下通道，走到（6,3），打赢魔界之门就能进入魔域。
DelItem:21102
EndSetFlg:206
EventEnd

EventNo:-1
TYPE:MESSAGE
EVENT:NOWEV=206
NomalWindowMsg:凯拉村海岸（172,80）上海盗船，打海盗拿钥匙，去船舱（7461，12,10）打开宝箱。
EventEnd

EventNo:206
TYPE:REQUEST
EVENT:LV>79&TRANS>4&ENDEV=4&ENDEV=81
RequestMsg1:我受了伤，能帮我到凯拉村海岸的海盗船上夺回包裹吗？
ThanksMsg1:在凯拉村海岸（172,80）登船，打海盗拿钥匙，打开船舱里的藏宝箱。
EventEnd

EventNo:-1
TYPE:MESSAGE
EVENT:LV>0
NomalWindowMsg:五转、80 级，完成成人仪式和伊甸寻根后再来找我。
EventEnd
""",
        'box': """NEWWARPMAN
NOFREE
FREE:LV>0
WARP:0,0,0
NomalMsg:箱子锁着。接下史库森的委托后，打海盗找钥匙。
PartyMsg:请一个一个来。
OVER
TALKEVENT1
WARP:0,0,0
FREE:NOWEV=206&ITEM=21101&ITEM!=21102&reITEM>0
ItemFullMsg:请先留出一个道具空位。
AddItem:21102
DelItem:21101*1
FreeMsg:要用海盗的钥匙打开箱子，取回史库森的包裹吗？
OVER
""",
        'warp': """FREEMORE
FREE:ENDEV=206|TO:7136,31,39|OVER
FREE:LV>0|TO:7134,31,39|OVER
""",
        'doorpk': """entype:2
askbattlemsg1:想进入魔界？除非你能通过这一关！
startmsg:想进入魔界？除非你能通过这一关！
dieact:1
warpfl:61008
warpx:41
warpy:15
enemyno:6004,6004,6004,6004,6004,6006,6005,6005,6005,6005
B_evend:206
deniedmsg:先帮史库森取回包裹。
alreadymsg:想进去也要一个一个来！
onebattle:1
endmsg:既然打败了我们，只好让你通过了！
""",
        'back': """NEWWARPMAN
NOFREE
FREE:LV>0
WARP:0,0,0
NomalMsg:请一个一个来。
PartyMsg:请一个一个来。
OVER
TALKEVENT1
WARP:60088,15,15
FREE:LV>0
FreeMsg:要回魔界之门吗？
OVER
""",
    }
    create = ['NPCCREATE']
    for floor, x, y, name, gfx, kind, script in [
        (7001, 39, 5, '饲养森林看守员', 16056, 'npcgen_warpman', 'forest'),
        (704, 124, 71, '史库森', 101157, 'changeevent', 'shikusen'),
        (7461, 12, 10, '海盗的藏宝箱', 22415, 'npcgen_warpman', 'box'),
        (60040, 6, 3, '', 0, 'npcgen_warp', 'warp'),
        (60088, 15, 14, '魔界之门', 101277, 'sb_dou', 'doorpk'),
        (61008, 41, 17, '伐魔远征军', 100071, 'npcgen_warpman', 'back'),
    ]:
        create.extend(['{', f'floorid={floor}', f'borncenter={x},{y}', 'time=0', 'createnum=1', 'ignoreinvincible=1'])
        if name:
            create.extend([f'name={name}', f'graphicname={gfx}', 'dir=4'])
        create.extend([f'enemy={kind}|file:pet_access/{script}.arg', '}'])
        (d / (script + '.arg')).write_text(scripts[script], encoding='gbk')
    wr(d / 'entrances.create', create + [''])


def main(data: Path):
    entrances(data)
    # 1108 的右边界被写成 1，与 1107 重叠。五个稀有小区被优先级 50 的大区完全覆盖。
    p = data / 'encount.txt'
    lines = rd(p)
    for i, line in enumerate(lines):
        c = line.split(',')
        if len(c) < 30 or c[1] != '7025':
            continue
        if c[0] == '1108' and c[4] == '1':
            c[4] = '149'
        if c[0] in ('1126', '1127', '1128', '1129', '1130') and c[9] == '1':
            c[9] = '60'
        lines[i] = ','.join(c)
    wr(p, lines)
