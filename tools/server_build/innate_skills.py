"""We Love SA petskill.php「出生技能」及同站宠物页「初期技能」。"""
# 模板号 -> (原造型, 技能, 旧版默认技能)。不按造型批改同图敌人。
BIRTH = {
    813: (100908,921,0),
    **{i: (101612+i-35, 915, 0) for i in range(35,39)},
    **{i: (101725+i-117, 916, 0) for i in range(117,121)},
    123: (101705,646,645), 124: (101706,646,645),
    150: (101875,919,0),
    335: (101437,603,0), 725: (100820,211,0),
    **{i: (101493+i-1052,606,0) for i in range(1052,1056)},
    **{i: (101284+i-957,575,0) for i in range(957,961)},
    985: (101438,601,0), 1048: (101443,604,0),
    1060: (101501,612,0),
    **{i: (101572+i-1116,917,0) for i in range(1116,1120)},
    1178: (101867,641,638), 1179: (101868,641,638),
    1254: (102000,918,0),
    1277: (101885,643,0), 1278: (101884,643,0),
}


# 参考页、复用技能、名称、本服效果、参数覆盖、可用模板。空元组禁止学习和使用。
# 编号固定，查到原版后原位更新，不能重排。
SUBSTITUTES = {
    920: (24,581,'尖啸','邦洛洛克斯系吓退卡恩系蛇','957|958|959|960',(331,332,333,334)),
    921: (42,800,'召唤饲主','阿米朵随机施放地水火风初级魔法','综合法|4|470|500|530|560',(813,)),
    922: (47,581,'凯比逆袭','凯比敏升30%，吓退帖拉所伊朵','304|698|967',(112,)),
    923: (51,857,'进化','攻防敏升30%，有机会麻痹目标','麻 turn 2 攻%+30 防%+30 敏%+30',()),
    924: (72,607,'威威的吸引','威威退场并带离忠诚低于60的敌宠',None,(32,)),
    925: (80,800,'龙吻','随机施放四系高级魔法','综合法|4|490|520|550|580',()),
    926: (86,914,'刺皮一击','攻敏升30%防降30%，出手时附针刺','攻%+30 防%-30 敏%+30',()),
    927: (88,625,'幻化','有机会使目标宠物变成狐狸',None,()),
    928: (90,506,'空袭','单体攻击并损耗目标魔力',None,()),
    929: (92,622,'挑衅','吸引一个敌人的普通攻击并附针刺',None,()),
    930: (132,651,'愤怒改','改人攻敏升80%防降70%，不爆炸','攻%+80 防%-70 敏%+80',tuple(range(2061,2066))),
    931: (151,803,'冰浪涌现','施放高级水魔法','综合法|1|520',()),
    932: (153,150,'雪地藏迹','本回合不攻击，提高回避和反击',None,()),
    933: (155,622,'挑衅反击','狗年兽吸引一敌普攻并附针刺',None,tuple(range(4008,4012))),
    934: (157,619,'大嘴逆袭','攻击力提升50%，攻击敌方一排','攻%+50',()),
    935: (159,884,'狂野之心','单个目标攻击提升50%，持续5回合','5|50|STR',()),
    936: (160,808,'灵魂掠夺','随机施放高级火魔法',None,()),
}
TEACHABLE = (920,922,924,930,933)


def apply(data):
    path = data / 'petskill2.txt'
    raw = path.read_bytes()
    lines = raw.splitlines(keepends=True)
    rows = {}
    for i,line in enumerate(lines):
        c = line.rstrip(b'\r\n').split(b',')
        if not line.startswith(b'#') and len(c)==12 and c[6].isdigit():
            rows[int(c[6])] = (i,c)
    for no,desc,option in [
        (541,'攻升100% 防降30% 命中降30%，攻击3～6次','攻%+100 防%-30 回避30'),
        (651,'攻敏升60% 防降90%','攻%+60 防%-90 敏%+60'),
        (646,'随机用恩惠的精灵 Lv1～5 回复己方全体','综合法|5|20|21|22|23|24'),
        (641,'攻降30%，攻击敌全体，有机会麻痹2回合','5|10|麻|2|30|攻%-30|101867 101868'),
        (643,'使忠诚低于40且准备普攻的敌宠转攻同伴','39'),
        (606,'攻降30% 防降50%，命中后有机会令对手逃跑',''),
    ]:
        i,c = rows[no]
        c[1],c[3] = desc.encode('gbk'),option.encode('gbk')
        if no==541:
            c[10]=b'1000000'
        if no==643:
            c[8]=b'1'
        lines[i]=b','.join(c)+lines[i][len(lines[i].rstrip(b'\r\n')):]
    additions = [
        (919,582,'爆裂攻击','体力高于60%发动，命中升50% 防降30%，击中人物落马且自身剩1点体力','命%50 防%-30'),
        (915,111,'剧毒深入','攻防降40%，随机使用麻痹或毒攻击','麻 turn 2 攻%-40 防%-40'),
        (916,618,'狮吼','击中前排时，后排承受一半伤害',''),
        (917,90,'妖惑','攻降30% 防降40%，有机会使对手混乱攻击己方','乱 turn 3 攻%-30 防%-40'),
        (918,703,'灸烈','将战场转为火属性','综合法|1|214'),
    ]
    for no,(_,source,name,desc,option,_) in SUBSTITUTES.items():
        if option is None:
            option = rows[source][1][3].decode('gbk')
        additions.append((no,source,name+'(代用)','代用：'+desc,option))
    for no,source,name,desc,option in additions:
        c=rows[918 if source == 703 and 703 not in rows else source][1].copy()
        c[0],c[1],c[3],c[5],c[6]=name.encode('gbk'),desc.encode('gbk'),option.encode('gbk'),b'',str(no).encode()
        if no in SUBSTITUTES:
            pets = SUBSTITUTES[no][-1]
            c[5] = ('@|' + ''.join(f'{n}|' for n in pets)).encode()
            if no in (929,933,935):
                c[8] = b'1'
            if no not in TEACHABLE:
                c[10] = b'0'
        if no == 919:
            c[10]=b'0'  # 出生技，无商店售价
        if no in rows:
            if rows[no][1] != c:
                raise ValueError(f'宠技编号冲突 {no}')
        else:
            if not lines[-1].endswith(b'\n'):
                lines[-1]+=b'\n'
            lines.append(b','.join(c)+b'\n')
    if b''.join(lines)!=raw:
        path.write_bytes(b''.join(lines))

    path=data/'enemybase1.txt'
    raw=path.read_bytes()
    lines=raw.splitlines(keepends=True)
    for i,line in enumerate(lines):
        c=line.split(b',')
        if line.startswith(b'#') or len(c)<=36 or not c[6].isdigit() or int(c[6]) not in BIRTH:
            continue
        gfx,skill,old=BIRTH[int(c[6])]
        if c[36]!=str(gfx).encode():
            raise ValueError(f'宠物造型不符 {c[6]}')
        if str(skill).encode() in c[25:32]:
            continue
        slot=27 if old and c[27]==str(old).encode() else c.index(b'',25,25+int(c[35]))
        c[slot]=str(skill).encode()
        lines[i]=b','.join(c)
    if b''.join(lines)!=raw:
        path.write_bytes(b''.join(lines))

    for name in ('psks_1003_18_13', 'psks_10920_41_51', 'psks_20712_20_4'):
        offered = TEACHABLE if name == 'psks_1003_18_13' else (210,541,918)
        path = data/'npc/genout'/name
        if not path.is_file():
            continue
        lines = path.read_bytes().splitlines(keepends=True)
        for j,line in enumerate(lines):
            if not line.startswith(b'pet_skill:'):
                continue
            body = line.rstrip(b'\r\n')
            skills = [v for v in body[10:].split(b',') if v.strip() != b'702']
            for number in offered:
                skill = str(number).encode()
                if skill not in skills:
                    skills.append(skill)
            lines[j] = b'pet_skill:' + b','.join(skills) + line[len(body):]
        if b''.join(lines) != path.read_bytes():
            path.write_bytes(b''.join(lines))


REMOVED = {b'515', b'701', b'702', b'703', b'704', b'707', b'708', b'709', b'710'}


def remove_obsolete(data):
    # Keep the derived skill 918, and leave all other slots in place.
    for filename in ('petskill2.txt', 'enemybase1.txt'):
        path = data / filename
        raw = path.read_bytes()
        out = []
        for line in raw.splitlines(keepends=True):
            c = line.split(b',')
            if len(c) > 6 and c[6].isdigit() and not line.lstrip().startswith(b'#'):
                if filename == 'petskill2.txt':
                    if c[6] in REMOVED:
                        continue
                elif len(c) >= 36 and REMOVED.intersection(c[25:32]):
                    c[25:32] = [b'-1' if v in REMOVED else v for v in c[25:32]]
                    if not any(v.isdigit() and int(v) > 0 for v in c[25:32]):
                        c[25] = b'1'
                    line = b','.join(c)
            out.append(line)
        if raw != b''.join(out):
            path.write_bytes(b''.join(out))
