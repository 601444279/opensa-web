"""从当前运行数据生成两本配方。普通成分是参考投料，宠装按 rollPetGear 的精确档位。"""
import csv
import json
import os
import re
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DATA = Path(os.environ.get('SA_GMSV_DATA', ROOT / 'upstream/_run/gmsv/data'))
OUT = ROOT / 'game/src/data/craft.json'


def rows(name):
    for line in (DATA / name).read_text('gbk', errors='replace').splitlines():
        line = line.partition('#')[0].strip()
        if line:
            yield [s.strip() for s in line.split(',')]


def sources():
    # 只认实际生成的商人和销售表，不把回收列表当成销售。
    found = defaultdict(list)
    npc = DATA / 'npc'
    for path in sorted(npc.rglob('*.create')):
        for block in re.findall(r'\{([^{}]+)\}', path.read_text('gbk', errors='ignore')):
            fields = dict(re.findall(r'(?m)^\s*(\w+)=(.+)$', block))
            match = re.match(r'npcgen_shop\|file:([^|\s]+)', fields.get('enemy', ''))
            if not match or fields.get('createnum') == '0':
                continue
            shop = npc / match[1]
            if not shop.is_file():
                continue
            place = [int(fields['floorid']), *map(int, fields['borncorner'].split(',')[:2]), fields['name'].strip()]
            for line in re.findall(r'(?mi)^ItemList:(.*)', shop.read_text('gbk', errors='ignore')):
                for token in line.partition('#')[0].split(','):
                    pair = token.strip().split('-')
                    if all(n.isdigit() for n in pair):
                        for i in range(int(pair[0]), int(pair[-1])+1):
                            if place not in found[i]:
                                found[i].append(place)
    # 怪物掉落只关联普通遇敌区，按敌人编号连接，不按同名怪推测。
    names = {r[6]: r[0] for r in rows('enemybase1.txt') if len(r)>6}
    enemies = {r[3]: r for r in rows('enemy1.txt') if len(r)>=34}
    groups = {r[1]: [r[j] for j in range(4,14) if int(r[j+10] or 0)>0]
              for r in rows('group1.txt') if len(r)>=24 and r[2] in ('','-1')}
    seen = set()
    for r in rows('encount.txt'):
        if len(r)<30 or int(r[7] or 0)<=0:
            continue
        fl,x,y,x2,y2 = map(int,r[1:6])
        for j in range(10,20):
            if int(r[j+10] or 0)<=0:
                continue
            for eid in groups.get(r[j], []):
                e = enemies.get(eid)
                if not e or e[4] not in names:
                    continue
                # 0227 在龙巢一楼生成敌人时补上空置的第四掉落格。
                dragon_hide = (fl==20801 and 540<=int(eid)<=545 and 331<=int(e[4])<=333
                               and not int(e[27] or 0))
                for k in range(14,24):
                    if k==17 and dragon_hide:
                        i = 3190
                    elif not e[k].isdigit() or int(e[k+10] or 0)<=0:
                        continue
                    else:
                        i = int(e[k])
                    key = (i,fl,names[e[4]])
                    if key not in seen:
                        found[i].append([fl,(x+x2)//2,(y+y2)//2,names[e[4]],1])
                        seen.add(key)
    # 184 号任务交惩戒令，npc/sa60/hidao2/hidao2.arg。
    found[20826].append([8007,7,12,'贝克（任务 184 领取或补粉）',2])
    found[2506].append([31205,12,12,'加洛（需满足任务条件）',2])
    found[11968].append([1000,117,101,'阿喇吉（交高级烧酒）',2])
    # 集市随机刷新，没有固定摊位坐标。
    for i in (1240,1241,1242):
        found[i].append([0,0,0,'村镇集市 · 随机出售'+('（15级起）' if i==1242 else ''),3])
    # 大范围遇敌框的中心可能落在水面。优先显示已经实战掉落的站位。
    for m,fl,x,y in [(11938,21007,55,51),(11948,21007,55,51),(11958,21007,55,51),
                     (11978,8000,27,34),(11988,8000,27,34),(12018,701,290,217),
                     (12028,701,290,217),(12038,706,102,291),(12048,705,137,223),
                     (20665,500,400,400)]:
        for place in found[m]:
            # 塔斯夫也在 701，但仅出现在东侧窄带，不能套用史凯鲁的坐标。
            if place[0]==fl and place[-1]==1 and (m!=12028 or place[3]=='史凯鲁'):
                place[1:3]=[x,y]
        found[m].sort(key=lambda p:p[:3]!=[fl,x,y])
    return found


def generate():
    places = sources()
    with (ROOT / 'tools/server_build/pet_equipment.csv').open(encoding='utf8') as f:
        gear_stats = {int(r['编号']): ' '.join(k+'+'+r[k] for k in ('生命','攻击','防御','敏捷')
                      if int(r[k])) for r in csv.DictReader(f)}
    items = {int(r[16]): r for r in rows('itemset6.txt') if len(r)>=94 and r[16].isdigit()}
    # 与 0260 refineId 对照。每经过 24 个精炼编号，跳过 6 件装备。
    refine = []
    for f in range(14):
        for level in range(1,21):
            n = f*9+level-12
            m = ((12000 if f==13 else 11800+10*f)+level-1 if level<=10 else
                 13074+f if level==11 else 3006+n+6*(n//24))
            row = items[m]
            if row[84]!=items[13074+f][84] or row[86] or row[82]!='1':
                raise ValueError(f'精炼成分不匹配 {m}')
            if level>1:
                places[m].append([0,0,0,'宠物精炼',4])
            refine.append([m,row[0],int(row[17]),row[84],level,places[m][:6]])
    OUT.with_name('refine.json').write_text(json.dumps(refine,ensure_ascii=False,separators=(',',':'))+'\n')
    atoms = {r[0] for r in rows('itematom.txt')}
    def parts(r):
        return [(r[j],int(r[j+1] or 0)) for j in range(84,94,2) if r[j] in atoms]
    pool = defaultdict(list)
    for i,r in items.items():
        p = parts(r)
        if r[82]=='1' and len(p)==1 and r[19] in ('16','20'):
            pool[r[19]=='20',p[0][0]].append((i,p[0][1]))
    needs = {}
    book = {'materials':{},'needs':[],'recipes':[]}
    for i,r in items.items():
        if r[83]!='1' or not parts(r):
            continue
        cook = r[19]=='20'
        gear = 27001<=i<=27090
        required = []
        for j,(atom,value) in enumerate(parts(r)):
            grades = {value}
            if gear:
                if (i==27002 and j in (1,2)) or (i==27003 and j==3):
                    grades.add(565)
                if i==27050 and j==3:
                    grades.add(1125)
                if j<3 and i in (27028,27048,27068,27078,27088):
                    grades.add(1354)
            # 排除修复石、渔具和同成分的任务道具，避免自动选入。
            candidates = [(m,s) for m,s in pool[cook,atom] if
                          (cook and (12050<=m<12300 or 1234<=m<=1245 or m in (2567,2568,20665) or items[m][0].endswith('的肉')))
                          or (not cook and (11800<=m<12050 or 2943<=m<=2962 or 3000<=m<=3699
                                           or 13070<=m<=13090 or 21182<=m<=21205 or m in (2506,20826)))]
            if not gear and candidates:
                # 近似档位只作投料建议，不能保证随机合成结果。
                grades = {min((s for _,s in candidates), key=lambda s:abs(s-value))}
            ids = [m for m,s in candidates if s in grades and m!=i]
            # 部分肉料理的最近档只有朵洛将恩的肉，优先按食谱使用肉 1～3。
            if cook and atom=='肉' and ids and all(13103<=m<=13107 for m in ids):
                meat = min(((m,s) for m,s in candidates if 1234<=m<=1236), key=lambda ms:abs(ms[1]-value))
                ids.append(meat[0])
            ids.sort(key=lambda m:(not places[m],not (11800<=m<12300 or 3000<=m<=3699),m))
            key = (atom,value,tuple(ids))
            if key not in needs:
                needs[key]=len(needs)
                book['needs'].append([atom,value,ids])
                for m in ids:
                    shops=sorted((p for p in places[m] if len(p)==4 or p[4] in (2,3)),key=lambda p:p[0])
                    wild=[p for p in places[m] if len(p)==5 and p[4]==1]
                    book['materials'][m]=[items[m][0],int(items[m][17]),shops[:6]+wild[:4]+[p for p in places[m] if p[-1]==4]]
            required.append(needs[key])
        if len(required)==1:
            required *= 2
        desc = ' '.join(r[2].split())

        if cook and desc.endswith(' '+r[0]):
            desc = desc[:-len(r[0])-1]
        if gear:
            desc += '  '+gear_stats[i]
        book['recipes'].append([i,r[0],int(r[17]),int(r[19]),desc,required])
    OUT.write_text(json.dumps(book,ensure_ascii=False,separators=(',',':'))+'\n')
    print('配方、用料、材料',len(book['recipes']),len(needs),len(book['materials']))
    print('缺材料',Counter(n[0] for n in book['needs'] if not n[2]))
    print('缺来源',sum(not m[2] for m in book['materials'].values()))


if __name__=='__main__':
    generate()
