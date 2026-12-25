"""精炼技能和学习书。保留原来两个任务的奖励，结标后可再对话领书。"""
from pathlib import Path


def apply(data: Path):
    skills = data / 'petskill2.txt'
    skill = '精炼,精炼两至五件同成分素材,PETSKILL_Merge,,,,202,2,0,1,0,PETSKILL_NONE'.encode('gbk')
    lines = skills.read_bytes().splitlines()
    if skill not in lines:
        if any(row.split(b',')[6:7] == [b'202'] for row in lines if not row.startswith(b'#')):
            raise ValueError('宠物技能 202 已占用')
        skills.write_bytes(skills.read_bytes().rstrip(b'\r\n') + b'\n' + skill + b'\n')

    path = data / 'itemset6.txt'
    lines = path.read_bytes().splitlines(keepends=True)
    rows = {r[16]: r for r in (l.rstrip(b'\r\n').split(b',') for l in lines)
            if len(r)>=94 and not r[0].startswith(b'#')}
    scale = rows[b'11919']
    if scale[84] == '叶'.encode('gbk'):
        old = b','.join(scale)
        scale[84] = '鳞'.encode('gbk')
        lines = [line.replace(old,b','.join(scale)) for line in lines]
    for code,name,desc in [
        (b'27101','宠物精炼技能书','交给有空技能栏的宠物学习精炼'),
        (b'27102','鉴定学习书','本人使用，学会下一种材料鉴定')]:
        row = rows[b'1751'].copy()
        row[0] = row[1] = name.encode('gbk')
        row[2] = desc.encode('gbk')
        row[3] = b'202' if code==b'27101' else b'0'
        row[16:19] = [code,b'24176',b'0']
        if code==b'27102':
            row[19:22] = [b'16',b'2',b'0']
        row[82:] = [b'0',b'0'] + [b'',b'0']*5
        if code in rows:
            if rows[code]!=row:
                raise ValueError(f'学习书编号冲突 {code}')
            continue
        lines.append(b'\n'+b','.join(row)+b'\n')
    path.write_bytes(b''.join(lines))
