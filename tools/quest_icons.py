"""从本版运行表提取任务用图号。新增道具引用时运行 python3 tools/quest_icons.py。"""
import json
import os
from pathlib import Path

root = Path(__file__).resolve().parents[1]
src = root / 'game/src'
data = Path(os.environ.get('SA_GMSV_DATA', root / 'upstream/_run/gmsv/data'))
out = src / 'data/quest_icons.json'
sources = [*src.glob('ui/quest*.ts'), *src.glob('data/quest*.json')]
text = '\n'.join(p.read_text() for p in sources if p != out)
icons = {}
for line in (data / 'itemset6.txt').read_text('gbk', 'replace').splitlines():
    fields = line.split(',')
    if len(fields) <= 17 or not fields[16].isdigit() or not fields[17].isdigit():
        continue
    name = fields[0].strip()
    if name and name in text and int(fields[17]) > 0:
        icons.setdefault(name, set()).add(int(fields[17]))
# 同名异图不能仅凭名称确定外观。
unique = {name: next(iter(values)) for name, values in icons.items() if len(values) == 1}
out.write_text(json.dumps(unique, ensure_ascii=False, sort_keys=True, indent=2) + '\n')
print(len(unique), out)
