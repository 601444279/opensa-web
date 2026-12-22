"""只合并与来包、旧 8.0 一致的奖励和对话，不覆盖本服后期事件或喂养脚本。"""
from hashlib import sha256
from pathlib import Path

TALK_SOURCE = Path(__file__).with_name('villages')

# 只改发奖行，已有特级酒、超级魅力橘子和旧任务进度均保留。
REWARDS = {
    'npc/king/event69_26': (b'WARP:30689,41,29', b'WARP:30689,12,34'),
    'npc/eden3/gan/wuwan': (b'GetRandItem:21161,21162,21163,21164,20599,20600',
                           b'GetRandItem:20210,20211,20212,20213,20599,20600'),
    'npc/sa70/beers/beers1.arg': (b'GetItem:21165', b'GetItem:1602'),
}


def restore(data: Path, keep_original, added):
    # 排行榜是可变文件，不能放进开服时自动还原的备份目录。
    history = data / 'autopk/autopkhistory.txt'
    if history.exists() and sha256(history.read_bytes()).hexdigest() == (
            '3cc951f6c688f1e757962d8b5a05ef67c032ed4a94c64e57412a9ef060a8d1e8'):
        history.write_bytes(b'0|0||0||0||0||0||\n')

    for rel, (old, new) in REWARDS.items():
        raw = (data / rel).read_bytes()
        result = b''.join(line.replace(old, new) if line.rstrip() == old else line
                          for line in raw.splitlines(keepends=True))
        if result != raw:
            keep_original(rel)
            (data / rel).write_bytes(result)

    # 原编号 02～04 已用于喂养解锁。另存三个脚本，旧条目仍在菜单前八位。
    rel = 'npc/pettalk/pettalk.menu'
    menu = (data / rel).read_bytes()
    entries = []
    for source, pet in [('ptalk02.arg', 2), ('ptalk03.arg', 913), ('ptalk04.arg', 914)]:
        if f',{pet}END'.encode() in menu:
            continue
        filename = f'classic{pet}.arg'
        dest = 'npc/pettalk/' + filename
        if (data / dest).exists():
            keep_original(dest)
        else:
            added.append(dest)
        (data / dest).write_bytes((TALK_SOURCE / source).read_bytes())
        entries.append(f'PETTEMPNO:{filename},{pet}END\n'.encode())
    if entries:
        keep_original(rel)
        (data / rel).write_bytes(menu.rstrip(b'\r\n') + b'\n' + b''.join(entries))
