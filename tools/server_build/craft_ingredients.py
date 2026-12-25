"""修复原料理表误用的加工成分，保留原成分值和随机匹配。"""
from pathlib import Path


def apply(data: Path):
    # 12827 也是贝+碳火。12194～12197 的可食用成分为贝，12206～12209 为饮用水。
    # 贝壳和水分别属于加工的壳料、属性料，不能由料理技能投入。
    names = {b'12824': ('贝壳', '贝'), b'12825': ('贝壳', '贝'),
             b'12826': ('贝壳', '贝'), b'12851': ('水', '饮用水')}
    path = data / 'itemset6.txt'
    lines = path.read_bytes().splitlines(keepends=True)
    for n, line in enumerate(lines):
        fields = line.split(b',')
        if len(fields) < 88 or fields[16] not in names or fields[19] != b'20':
            continue
        old, new = names[fields[16]]
        if fields[84] == old.encode('gbk') and fields[86] == '碳火'.encode('gbk'):
            fields[84] = new.encode('gbk')
            lines[n] = b','.join(fields)
    path.write_bytes(b''.join(lines))
