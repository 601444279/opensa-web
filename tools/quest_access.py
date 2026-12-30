"""从游戏服数据提取过门、交付和遇敌时必须携带的道具。"""
import json
import os
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'game'))
from nav_warps import _creates, _arg

data = Path(os.environ.get('SA_GMSV_DATA', ROOT / 'upstream/_run/gmsv/data'))
pure = (data.parent / '.pure80').is_file()


def rows(name):
    path = data.parent / 'itemset6.80' if pure and name == 'itemset6' else data / (name + '.txt')
    for line in path.read_text(encoding='gbk', errors='replace').splitlines():
        if line.strip() and not line.startswith('#'):
            yield line.split(',')


names = {p[16]: p[0].strip() for p in rows('itemset6') if len(p) > 16 and p[16].isdigit()}
groups = {p[1]: names[p[2]] for p in rows('group' if pure else 'group1') if len(p) > 2 and p[2] in names and int(p[2]) > 0}
zones = {}
for p in rows('encount'):
    if len(p) < 10 or not p[1].isdigit() or int(p[9] or 0)<=0:
        continue
    # ENCOUNT_getEncountAreaArray 只选择优先级最高的一行，同级取第一行。
    # 没有任务敌群的高优先级区域也必须保留，否则会错误地向下匹配。
    items = [groups[g] for g,w in zip(p[10:20],p[20:30]) if g in groups and int(w or 0)>0]
    left,top,right,bottom = map(int,p[2:6])
    zone = [min(left,right), min(top,bottom), max(left,right), max(top,bottom), *dict.fromkeys(items)]
    zones.setdefault(p[1],[]).append((int(p[9]),zone))
areas = {f:[z for _,z in sorted(ls,key=lambda row:-row[0])]
         for f,ls in zones.items() if any(len(z)>4 for _,z in ls)}

gates, deliveries = {}, {}
npc = data / 'npc'
for fl, (x, y), kv in _creates(npc, 'file:'):
    enemy = kv.get('enemy', '')
    if '|file:' not in enemy:
        continue
    arg = _arg(npc, enemy.split('|file:')[1].strip())
    key = f'{fl},{x},{y}'
    for line in arg.splitlines():
        line = line.strip()
        if line.startswith('FREE:') and (re.search(r'(?:^|\n)\s*WARP:[1-9]\d*,',arg) or '|TO:' in line):
            for num in re.findall(r'\bITEM=(\d+)', line):
                if num in names:
                    gates.setdefault(key, {})[names[num]] = 1
        elif line.startswith('DelItem:'):
            totals = {}
            for num, count in re.findall(r'(\d+)(?:\*(\d+))?', line):
                if num in names:
                    name = names[num]
                    totals[name] = totals.get(name, 0) + int(count or 1)
            for name, count in totals.items():
                entry = deliveries.setdefault(key, {})
                entry[name] = min(entry.get(name, count), count)

out = {'gates': gates, 'deliveries': deliveries, 'areas': areas}
(ROOT / 'game/src/data/quest_access.json').write_text(json.dumps(out, ensure_ascii=False, sort_keys=True, indent=1) + '\n')
print(len(gates), len(deliveries), len(areas))
