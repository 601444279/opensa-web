"""只修数值说明审计命中的装备。列号从零算，跳过已调整的效果。"""
import re

# 仅修说明，不重掷已有装备。2.5 和 8.0 的八把弓均为 50 级睡眠弓。
_LABELS = {
    1675: (55,'14','滋润的精灵 Lv6','滋润的精灵 Lv5'),
    2132: (41,'22','敏+32','敏+22'),
    2133: (41,'10','敏+20','敏+10'),
    2149: (43,'20','体力+30','体力+20'),
    2150: (43,'20','（5-7） 体力+30','（4-6） 体力+20'),
    2873: (59,'10','顺序15%','顺序10%'),
    19315: (51,'10','回避率+20%','回避修正+10'),
    20306: (37,'44','攻+36','攻+44'),
    20307: (37,'44','攻+40','攻+44'),
    20420: (39,'54','防+44 敏-11','防+54 敏-18'),
    20584: (55,'311','Lv3-2','Lv3-3'),
    20585: (55,'310','Lv3-3','Lv3-2'),
    20723: (41,'6','敏+18','敏+6'),
}
_RESIST = {1231,1333,1476,1595,1858,2158,2318,2332,*range(18231,18406),
           *range(20157,20160),20357,*range(20367,20377),*range(20534,20539)}
_COLUMNS = {'毒':63,'睡眠':67,'石化':69,'酒醉':71,'混乱':73}


def bounds(row, index):
    low, high = row[index:index+2]
    return low if low == high else low + '~' + high


def resistance(r):
    # 只显示说明所列抗性。其他抗性可能带负值，不以标称数覆盖。
    m = re.search(r'((?:毒|睡眠|石化|酒醉|混乱)(?:、(?:毒|睡眠|石化|酒醉|混乱))?)耐性 *[+]([0-9]+)[?]?(?![0-9~])', r[2])
    if not m or m[2] not in ('15','60','75','85','100'):
        return
    values = {bounds(r,_COLUMNS[name]) for name in m[1].split('、')}
    if len(values) != 1 or not values <= {'0~20','20~40','50~70','5~25','30'}:
        return
    text = r[2][:m.start()] + m[1] + '耐性+' + values.pop() + r[2][m.end():]
    r[2] = re.sub(r'魅[+]\d+[?]?', '魅+' + bounds(r,49), ' '.join(text.split()))


_AXES = {6600 + level * 60 + elem * 6 + slot
         for level in range(5) for elem in range(1, 5) for slot in range(1, 6)} | {16058}
_CLEANSE = {16410: '101', 16411: '111', 16412: '121', 16454: '121', 16765: '111'}


def apply(rows):
    for i, r in rows.items():
        if i in range(409,480,10) and r[0].startswith(('特洛西','特洛金')):
            if r[22]=='50' and r[35:41]==['3','5','18','18','-18','-18'] and r[55]=='184':
                r[2] = '攻 +18 防 -18 (3-5) 睡眠的精灵 Lv5'
        elif i in _LABELS:
            col, value, old, new = _LABELS[i]
            if r[col] == value and (i!=2150 or r[35:37]==['4','6']) and (i!=20420 or r[41]=='-18'):
                r[2] = r[2].replace(old,new)
        elif i in _RESIST:
            resistance(r)
        elif i == 20592 and r[0]=='风魔法戒指4' and '风魔法 Lv4' in r[2] and r[55]=='312':
            r[55] = '324'
        elif i == 92 and r[:2] == ['威金娜斯Lv10斧头'] * 2 and r[55] == '159':
            r[:2] = ['威金娜斯Lv5斧头'] * 2
        elif i in (1206, 1208):
            # 同系 1209–1214 每档分攻防、攻敏、防敏三种；旧说明抄了上一件。
            if i == 1206 and r[37:43] == ['3', '3', '3', '3', '-3', '-3'] and r[49:51] == ['2', '2']:
                r[2] = r[2].replace('攻 +2 防 +2 敏 -2 魅 +1', '攻 +3 防 +3 敏 -3 魅 +2')
            if i == 1208 and r[37:41] == ['-3', '-3', '3', '3']:
                r[2] = r[2].replace('攻 +3 防 -3', '攻 -3 防 +3')
        elif 5664 <= i <= 5669 and '[风]' in r[0] and r[53] == '4':
            r[2] = r[2].replace('[水]', '[风]')
        elif i in _AXES and r[0].startswith('合成投掷斧头') and r[55]:
            # 延续 classic_combat 对无属性版的修正，按实际单体绑定显示。
            for base, old, new in ((130, '毒雾的', '猛毒的'), (150, '石化', '硬化的'),
                                   (160, '混迷的', '混乱的'), (170, '酩酊的', '酒的'),
                                   (180, '昏睡的', '睡眠的')):
                if base <= int(r[55]) <= base + 4:
                    r[2] = r[2].replace(old + '精灵', new + '精灵')
        elif i in _CLEANSE and r[55] == _CLEANSE[i]:
            r[2] = r[2].replace('Lv5', 'Lv2')
        elif i == 2349 and r[55] == '403':
            r[2] = r[2].replace('净化精灵(毒)Lv2', '净化精灵(剧毒)Lv2')
        elif i in range(8674, 8703, 7) and r[39:41] == ['9', '13']:
            r[2] = r[2].replace('防+15?', '防+9~13')
        elif i in (10700, 11400, 11405, 11410, 11415, 11420, 18411, 18416, 18426):
            mid = 1 if i < 18000 else 6
            if r[2].startswith(f'魅+{mid}?') and r[49:51] == [str(mid+1), str(mid+3)]:
                r[2] = r[2].replace(f'魅+{mid}?', '魅+' + bounds(r,49))
        elif 18479 <= i <= 18530 and r[19] == '13':
            mid = 8 if i < 18481 else 9 if i < 18506 else 10
            if f'回避率上升+{mid}?' in r[2].replace(' ','') and r[51:53] == [str(mid-3), str(mid-1)]:
                r[2] = r[2].split('回避率上升')[0].strip() + ' 回避修正+' + bounds(r,51)
