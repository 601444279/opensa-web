"""按原值修复数值说明。启动时在既有复原规则之后执行，不改存档。"""
from pathlib import Path

import gear_claims


def magic(rows):
    for k, r in rows.items():
        if k in (23, 26, 27, 28, 29, 30, 31) and r[0].startswith('恩惠的精灵'):
            # 旧 8.0 各包高阶描述不同，但基础值相同。Lv4 另有老攻略佐证。
            old, base = {23:(320,300), 26:(800,720), 27:(980,840), 28:(1180,960),
                         29:(1360,1080), 30:(1560,1200), 31:(1800,1640)}[k]
            if r[3] == str(base):
                r[1] = r[1].replace(f'回复 {old} ', f'回复 {base} ')
        elif k == 59 and r[0] == '复活精灵 Lv10' and '一方全体' in r[1] and r[6] == '1':
            r[1] = r[1].replace('一方全体','单人')
        elif k in (263,264,265,273,274,275) and r[0].startswith('全体') and r[6] == '8':
            r[1] = r[1].replace('(单人)', '(一方全体)')
        elif k in (448,449) and r[2] == 'MAGIC_StatusChange2' and r[3].startswith('剧 turn '):
            # 清除错抄的虚弱说明。该入口传入 turn + 2，不承诺固定持续时间。
            if '防御跟敏捷下降' in r[1]:
                r[1] = '使敌单体陷入剧毒状态' if k == 448 else '使敌全体陷入剧毒状态'
        elif k in (255,465,466,468):
            # 两份旧表与说明一致，恢复原次数、回合和成功参数。
            old, new = {255:('吸  turn 10','吸  turn 3'), 465:('乱 turn 3 成 40','乱 turn 6 成 60'),
                        466:('醉 turn 5 成 40','醉 turn 9 成 90'), 468:('虚 turn 5 成 40','虚 turn 6 成 80')}[k]
            if r[3] == old:
                r[3] = new


# 同名异号技能保留各自参数，旧说明和原参数均一致才换文案。
_PET_MEMOS = {
    39: ('倍3 回避500', '给予两倍的攻击伤害但是命中率下降',
          '基础伤害3倍，命中率大幅下降'),
    111: ('麻 turn 2  攻%-30', '攻击力减50%两回合前后让敌人麻痹',
          '攻击力减30%，有机会使敌人麻痹2回合'),
    112: ('虚 turn 9  攻%-30', '攻击力减50%九回合前后让敌人虚弱',
          '攻击力减30%，有机会使敌人虚弱9回合'),
    563: ('5|5|罗|2|30|攻%-30 防%-10 敏%-20|101565', '攻击力下降20% 有几率网住对方',
          '攻击下降30% 防御下降10% 敏捷下降20%，攻击敌全体，有机会网住对方2回合'),
    589: ('命%20 攻%-30 防-30%', '使时无视敌方装备防御攻击前后方敌人，使用时攻上升60%防御下降20%',
          '攻防各降30%，打后排时连击正前方目标，前排伤害80%，可致晕'),
    656: ('150', '撕裂旧伤口 增加100%伤害',
          '攻降10% 防降20%，追加目标已损体力的150%伤害，满血无效'),
    657: ('200', '撕裂旧伤口 增加150%伤害',
          '攻降10% 防降20%，追加目标已损体力的200%伤害，满血无效'),
    847: ('麻 turn 2 攻%60 敏%40', '攻击力提高70% 敏捷上升50% 有60%的机率使对手麻痹两回合',
          '攻击力提高60% 敏捷上升40%，有60%的机率使对手麻痹2回合'),
    852: ('5|5|麻|2|30|攻%5|101885 101884', '猫人专属技能，攻击力上升15% 全体麻痹1回合',
          '猫人专属技能，攻击力上升5%，有机会使敌全体麻痹2回合'),
    879: ('5|5|麻|2|30|攻%-5|101819', '机械人龙专属技能 攻击下降30% 全体麻痹2回合',
          '机械人龙专属技能，攻击下降5%，有机会使敌全体麻痹2回合'),
    881: ('5|5|眠|3|30|攻%-5|100872', '攻击力下降15% 附加睡眠效果3回合',
          '攻击力下降5%，有机会使敌全体睡眠3回合'),
    882: ('5|5|石|3|30|攻%-5|101616', '攻击力下降15% 附加石化效果3回合',
          '攻击力下降5%，有机会使敌全体石化3回合'),
    888: ('10|10|晕|6|23|攻%45  敏%5|104512 104511 104513 104518 104516 104517 104519 104585 104580 104581', '神兽专有技能 攻击力上升32% 攻击全体附加对方晕眩效果2回合',
          '神兽专有技能，攻击力上升45% 敏捷上升5%，有机会使敌全体晕眩6回合'),
    889: ('9|90', '三回合内闪避率上升90\u3000有效时间三回合',
          '自身持续9回合，额外闪避判定基础概率91%，生效时不刷新'),
    895: ('10', '3D人龙专署技能乱数攻击对手8次 攻%+20  敏%+5 上升',
          '随机攻击最多10次，攻击下降20% 防御下降30%'),
    914: ('攻%+15 防%+15 敏%+15 命+%50 回避%+30', '命中率与回避率上升50% 攻防敏上升15%',
          '攻防敏上升15%，本回合出手前回避修正+30'),
}


def pets(rows):
    for k, r in rows.items():
        if k in _PET_MEMOS:
            arg, old, new = _PET_MEMOS[k]
            if r[3] == arg and r[1] == old:
                r[1] = new
        elif k in (50,51) and r[2] == 'PETSKILL_PowerBalance':
            # 2.5 及两份 8.0 的实际参数一致，保留原有攻防代价。
            if k == 50 and r[3] == '攻%+25 防%-35':
                r[1] = '防御力减35% 攻击力提高25%'
            if k == 51 and r[3] == '攻%+45 防%-55':
                r[1] = '防御力减55% 攻击力提高45%'
        elif k == 30 and r[3] == '1 攻%+90':
            r[1] = r[1].replace('就会有两倍的攻击力','攻击力提高90%')
        elif k == 671 and r[3] == '攻%+115 防%-25 回避10':
            r[1] = r[1].replace('攻击力加120%', '攻击力加115%')
        elif k in (664,668,669) and r[2] == 'PETSKILL_BattleModel':
            # 两套 8.0 参考数值相同，保留本端已有的动画与技能代码。
            old,new,text = {
                664:('5|5|麻|2|30|攻%-5','5|5|麻|2|30|攻%-15','机械人龙专属技能 攻击下降15% 全体麻痹2回合'),
                668:('5|5|眠|3|30|攻%-5','5|5|眠|4|30|攻%-12','攻击力下降12% 附加睡眠效果4回合'),
                669:('5|5|石|3|30|攻%-5','5|5|石|3|30|攻%-22','攻击力下降22% 附加石化效果3回合'),
            }[k]
            if r[3].startswith(old+'|'):
                r[3], r[1] = new + r[3][len(old):], text
        elif k == 11 and r[3] == '3':
            r[1] = r[1].replace('3回合连续攻击', '同一回合连续攻击3次')
        elif k in (120,121) and r[2] == 'PETSKILL_EarthRound' and r[3] in ('攻%+90','攻%+200'):
            r[1] = r[1].replace('一回合从敌人背后以两倍攻击力攻击', '绕到敌人背后，下一回合攻击修正' + r[3][2:] + '%')
        elif k == 513 and r[0] == '剧毒攻击' and r[3].startswith('剧 '):
            r[1] = r[1].replace('让敌人麻痹','让敌人中剧毒')
        elif k == 582 and r[2] == 'PETSKILL_Explode' and '三倍损伤' in r[1]:
            r[1] = '非玩家对战时普通攻击，玩家对战时自爆，基础伤害为对方当前体力的一半'
        elif k == 605 and r[3] == '3 攻%+150':
            r[1] = r[1].replace('就会有三倍以上的攻击力', '攻击力提高150%')
        elif k in (606,727) and r[2] == 'PETSKILL_BattleTimid' and '命中之敌会逃跑' in r[1]:
            r[1] = '攻降30% 防降60% 敏降20% 伤害大于1时有几率令敌逃跑'
        elif k in (790,791,792,854,855,856) and r[2] == 'PETSKILL_SetMagicPet' and '我方全体' in r[1] and r[8] == '1':
            r[8] = '2'
            r[1] = r[1].replace('全体体防御力', '全体防御力')
        elif k == 596 and r[0] == '撕裂伤口3' and r[3] == '50' and '70%' in r[1]:
            # 同名同说明的 655 以及另一条撕裂伤口3 均为 70。
            r[3] = '70'
        elif k in (825,826,827,828) and r[3].endswith('|9999'):
            r[1] = r[1].replace('99999%', '9999%')


def items(rows):
    gear_claims.apply(rows)
    for k, r in rows.items():
        if k in (2451,2452,2453,2454,2455,19136,19137,19138,19139) and r[10] in ('ITEM_useFieldChange','ITEM_useStatusChange'):
            r[3] = r[3].replace(' 回合 ', ' turn ')
        elif k == 18560 and r[0] == '波拉岛的水' and r[3] in ('','气30体30') and not r[10]:
            r[3], r[10] = '气30体30', 'ITEM_useRecovery'
            if r[2].strip() == '水1':
                r[2] = '自己耐久力和气力各回复约30'
        elif k == 13000 and r[10] == 'ITEM_useEffectTohelos' and r[3] == '-80|100':
            r[20] = '2'
            if r[2].strip() == '有多黑洛斯效果的肉':
                r[2] = '行走100步内降低80%遇敌率'
        elif k == 2884 and r[10] == 'ITEM_AngelToken' and r[19] == '10':
            r[19] = '16'
        elif k == 20712 and r[3] == '5|20713|20714|20715|20716|2901' and 2901 not in rows:
            r[3] = '4|20713|20714|20715|20716'
        elif 21151 <= k <= 21156 and r[10] == 'ITEM_useRecovery' and '全体' in r[2] and r[21] == '1':
            r[21] = '2'
        elif k == 1625 and r[3] == '忠-20':
            r[2] = r[2].replace('宠物的忠诚度-2左右下降','宠物忠诚度下降约20点')
        elif k in (20243,20244) and r[19] == '1' and r[37:43] == ['7','11','-4','-2','-4','-2']:
            if k == 20243 and r[32] == '5' and r[2].strip() == '攻+5 伤+5 敏-10 魅-5':
                r[2] = '攻+7~11 防-4~-2 敏-4~-2 伤+5'
            if k == 20244 and r[33] == '5' and r[2].strip() == '防+5 伤-5 敏-2 魅-5':
                r[2] = '武器 攻+7~11 防-4~-2 敏-4~-2 伤-5'
        elif k in (2166,12731,12792,12884,13113,20666):
            arg,target,old,new = {
                2166:('体1000','1','(自己)','(单体)'),
                12731:('毒  turn 5 成 60','1','施毒3回合','施毒5回合'),
                12792:('体50','2','耐久力5回复','耐久力50回复'),
                12884:('体20','1','耐久力120回复','耐久力20回复'),
                13113:('气60','0','(1人)','(自己)'),
                20666:('气1000','0','(单体)','(自己)'),
            }[k]
            if r[3] == arg and r[21] == target:
                r[2] = r[2].replace(old,new)
        elif 12788 <= k <= 12791 and r[10] == 'ITEM_useStatusChange':
            turns = (3,4,4,5)[k-12788]
            r[3] = r[3].replace(f'醉 turn{turns} ', f'醉 turn {turns} ')
        elif 13103 <= k <= 13108 and r[0] == '朵洛将恩的肉' and r[3].startswith('体') and not r[10]:
            r[10] = 'ITEM_useRecovery'
        elif k in (1752,2357) and r[10] == 'ITEM_useSkillCanned':
            if r[3] == '607':
                r[2] = r[2].replace('旅途夥伴2', '旅程伙伴2')
            elif r[3] == '623':
                r[2] = r[2].replace('浴血狂狼', '浴血狂袭')


def apply(data):
    for name, col, width, change in [('magic',4,9,magic), ('petskill2',6,12,pets), ('itemset6',16,94,items)]:
        path = Path(data) / (name + '.txt')
        if not path.is_file():
            continue
        raw = path.read_bytes()
        lines = raw.splitlines(keepends=True)
        rows, positions = {}, {}
        for i, line in enumerate(lines):
            fields = line.rstrip(b'\r\n').split(b',')
            if line.startswith(b'#') or len(fields) != width or not fields[col].isdigit():
                continue
            k = int(fields[col])
            rows[k] = [f.decode('gb18030', 'surrogateescape') for f in fields]
            positions[k] = i
        change(rows)
        for k, r in rows.items():
            i = positions[k]
            end = lines[i][len(lines[i].rstrip(b'\r\n')):]
            lines[i] = ','.join(r).encode('gb18030','surrogateescape') + end
        updated = b''.join(lines)
        if raw != updated:
            path.write_bytes(updated)
