#!/usr/bin/env python3
"""修游戏数据里的乱码文字（M3-1）。run.sh 每次启动时对运行目录 upstream/_run/gmsv/data 跑一遍，整合包原文件不动。

原因：整合包的数据整体是简体 GBK，但有几处是从台服数据里拷来的繁体 Big5，按 GBK 读就成了乱码，
比如野外长毛象 NPC 的名字“長毛象公車”在客户端显示成“□を禁そ6”。另有两处名字后面多了半个字。
2026-12-09 把 gmsv/data 全扫了一遍（规则：按 GBK 读出现假名、制表符、私用区或读不出的字，
或者大量落在 GBK 扩展区），游戏里实际会显示的只有下面这些；其余命中的是日文注释、没被任何地方引用的
文件（data/master、data/clean）和调试残留（core、vssver.scc），不用改。

做法：按“文件 + 原来那一行的字节”精确找，找到就整行换成新文字（写回 GBK）；已经改过的找不到就跳过，
所以重复跑没关系。地图名（1309 个地图文件头）、怪物和宠物名、道具名都查过，没有乱码。
乱码以外，脚本里和别处对不上、老板定了要修的文字（比如马伦认的宠物名）也放在这里改。

最后顺带跑同目录的 manor_data.py（庄园批 12-10）：补 10 个庄园要用的地图、NPC、传送点和 saac 庄园表。
run.sh 不让改，所以挂在这里；说明在 manor_data.py 开头。
再跑 official_gifts.py（12-17：官服当年活动、礼包、抽奖、任务送的宠，改成单机能拿）和 special_pets.py（老板个人设置 12-17：38 只特殊宠的获取方式，不是官服内容；SA_NO_PERSONAL=1 不加）。
"""
import os
import re
import sys

# (文件, 原行里能唯一认出这一行的字节片段, 整行换成的文字)
FIXES = [
    # 长毛象公车（野外 100 号地图等处的“长毛象客运”旁边那几只长毛象），6 个都是同一个名字
    ('npc/chatroom/bus.create', b'name=\xaa\xf8\xa4\xf2\xb6H\xa4\xbd\xa8\xae', 'name=长毛象公车'),
    # 加加～卡鲁它那线路的提示（照同类线路 bus5.arg 的简体原文）
    ('npc/chatroom/bus2.arg', b'routename1:\xa5[\xa5[', 'routename1:加加～卡鲁它那之间'),
    ('npc/chatroom/bus2.arg', b'msg_gettingon:', 'msg_gettingon:叭～（在途中乘车非常的危险请小心）'),
    ('npc/chatroom/bus2.arg', b'msg_notparty:', 'msg_notparty:叭叭～～（谢绝团队的乘车）'),
    ('npc/chatroom/bus2.arg', b'msg_overparty:', 'msg_overparty:叭叭～～（人数已经满了）'),
    ('npc/chatroom/bus2.arg', b'msg_denieditem:', 'msg_denieditem:叭叭叭叭叭！（请不要拿那个道具上车）'),
    ('npc/chatroom/bus2.arg', b'msg_stone:', 'msg_stone:叭叭～～（钱不够）'),
    ('npc/chatroom/bus2.arg', b'msg_start:', 'msg_start:叭叭叭～～～（出发～～～啰）'),
    ('npc/chatroom/bus2.arg', b'msg_end:', 'msg_end:叭（到～～～～达了）'),
    # 野外的小偷三兄弟、守门的两个、迷路的宠物
    ('npc/100/sb_nusu.create', b'name=\xa9\xc7\xa4O', 'name=怪力的小阵'),
    ('npc/100/sb_nusu.create', b'name=\xc5K\xbcm', 'name=铁帜的小守'),
    ('npc/100/sb_nusu.create', b'name=\xafe\xad\xb7', 'name=疾风的咪雅'),
    ('npc/100/sb_gd.create', b'name=\xae\xa9', 'name=悟'),
    ('npc/100/sb_gd.create', b'name=\xad\xf0', 'name=唐'),
    ('npc/300/sb_hag.create', b'name=\xa8\xab\xa5\xa2', 'name=走失的格鲁西斯'),
    # 名字后面多了半个 Big5 字
    ('npc/100/sb_sinsa.create', b'name=\xa3\xd3\xa3\xc2\xa3\xc3', 'name=ＳＢＣ审查员'),
    ('npc/100/sb_sinsa.create', b'name=\xa3\xca\xa3\xc2\xa3\xc1', 'name=ＪＢＡ审查员'),
    # 奇喀喀马伦（M7，老板 12-09 定修）：脚本要宠物名字是「加特力奴」才给葡萄，可宠物模板叫「卡特利奴」，
    # 原样交只给毒蘑菇。改成认「卡特利奴」；改过名的照脚本第二段给毒蘑菇（“就算你改了名字我也知道”）
    ('npc/jaruga/event/kikukuev', b'Pet_Name:\xbc\xd3\xcc\xd8\xc1\xa6\xc5\xab', 'Pet_Name:卡特利奴'),
    # 宠物技能「地球一周」（编号 120，12-10 总经理定改回）：整合包改成「此技能由于有bug！已被gm取消！现在替代为背水2」（攻+45 防-55）。
    # 换回流出 8.0 的原行；同一套代码「T地球一周」（121）一直在用，服务端功能是全的
    ('petskill2.txt', b'\xb5\xd8\xc7\xf2\xd2\xbb\xd6\xdc,\xb4\xcb\xbc\xbc\xc4\xdc', '地球一周,一回合从敌人背后以两倍攻击力攻击,PETSKILL_EarthRound,攻%+90,,,120,1,6,2,2000,PETSKILL_EARTHROUND1'),
    # 称号表里系统保留的两个称号是日文
    # 渔村 2000 竞技场门口的看板（老板 12-11 截图）：官服 2.5 和流出 8.0 原文就把看板上的字填进了名字，留言文件是空的；
    # 名字超过 63 字节被服务端截断，头上显示成「…\\n公开挑」加半个字的乱码。名字照萨姆吉尔那块叫「竞技场前的看板」，字挪进留言文件（WHOLE_FILES）
    ('npc/genout/shop_m.create', 'name=竞技场前看板'.encode('gbk'), 'name=竞技场前的看板'),
    ('titlename.txt', b'0,\xa5\xb5\xa5\xe0', '0,萨姆吉尔之民'),
    ('titlename.txt', b'1,\xa5\xde\xa5\xea', '1,玛丽那丝之民'),
]


# 道具表 itemset6.txt 里掉了一个字的名字和说明（12-10，老板定修）：整合包这些地方的一个汉字变成了两个空格
# （闇、虫、艳、炼、鉴、参、蒟、链、洒、喂、你），流出的 8.0 里同编号的字是全的。
# (道具编号, 掉字处的片段, 补全后的片段)：只在这一行的名字、显示名、说明三栏里把片段换掉，别的字不动；已经补过的找不到就跳过。
ITEM_GAPS = [
    (1324, '  玉', '闇玉'),  # 闇玉之骨的戒指
    (1841, '菜  的', '菜虫的'),  # 菜虫的皮
    (1842, '菜  的', '菜虫的'),  # 菜虫的牙
    (1843, '菜  的', '菜虫的'),  # 菜虫的爪
    (1844, '除  剂', '除虫剂'),  # 除虫剂
    (1871, '鲜  的', '鲜艳的'),  # 鲜艳的红珊瑚
    (2034, '森林  甲', '森林炼甲'),  # 森林炼甲
    (2095, '  灵', '闇灵'),  # 闇灵信物叁（整合包把三写成叁，只补掉的字）
    (2104, '  灵', '闇灵'),  # 闇灵信物一
    (2105, '  灵', '闇灵'),  # 闇灵信物二
    (2147, '青藤  甲', '青藤炼甲'),  # 青藤炼甲
    (2268, '星河  甲', '星河炼甲'),  # 星河炼甲
    (2313, '硬甲  甲', '硬甲炼甲'),  # 硬甲炼甲
    (2340, '龙鳞  甲', '龙鳞炼甲'),  # 龙鳞炼甲
    (2465, '所锻  的', '所锻炼的'),  # 哈恩的斧头
    (2472, '采石  定', '采石鉴定'),  # 采石鉴定书
    (2473, '采石  定', '采石鉴定'),  # 采石鉴定书(特级)
    (2474, '采石  定', '采石鉴定'),  # 采石鉴定书(超特级)
    (2485, '所锻  的', '所锻炼的'),  # 哈恩改造的斧头
    (11932, '毒人  ', '毒人参'),  # 毒人参
    (11933, '毒人  ', '毒人参'),  # 强力的毒人参
    (12551, '香料  很', '香料洒很'),  # 香料炒蔬菜
    (12562, '香料  很', '香料洒很'),  # 香料沙拉
    (12566, '香料  很', '香料洒很'),  # 香料牛排
    (12704, '市洗  的', '市洗炼的'),  # 大城市煮的蘑菇
    (19293, '雪  花', '雪蒟花'),  # 雪蒟花
    (19720, '物园  养', '物园喂养'),  # 草食性饲料一号
    (19721, '物园  养', '物园喂养'),  # 草食性饲料二号
    (19722, '物园  养', '物园喂养'),  # 肉食性饲料一号
    (19723, '物园  养', '物园喂养'),  # 肉食性饲料二号
    (19724, '物园  养', '物园喂养'),  # 杂食性饲料一号
    (19725, '物园  养', '物园喂养'),  # 杂食性饲料二号
    (20135, '贝项  制', '贝项链制'),  # 花贝项链制作元件表
    (20568, '你(  )', '你(你)'),  # 爱慕花
]


# (文件, 原来整个文件去掉空白后的内容, 换成的内容)：只在原文件还是原样时才写，重复跑没关系
WHOLE_FILES = [
    # 上面那块看板的留言（原文从名字里搬过来，\n 是看板的换行，和萨姆吉尔的 signb_1000_52_64 同样写法）
    ('npc/genout/signb_2000_87_78', b'',
     '＝＝＝＝＝玛丽娜丝的竞技场＝＝＝＝＝\\n公开挑战对战的场所\\n会场战斗的排行榜前１０名和\\n等级２０的人可以免费入场\\n此外，排名第７７和７７７位也免费。\n'),
]


def fix_whole_files(data_dir: str) -> int:
    n = 0
    for rel, old, new in WHOLE_FILES:
        path = os.path.join(data_dir, rel)
        if os.path.exists(path) and open(path, 'rb').read().strip() == old:
            open(path, 'wb').write(new.encode('gbk'))
            n += 1
    return n


def fix_item_gaps(data_dir: str) -> int:
    path = os.path.join(data_dir, 'itemset6.txt')
    if not os.path.exists(path):
        return 0
    want: dict[int, list] = {}
    for iid, bad, good in ITEM_GAPS:
        want.setdefault(iid, []).append((bad.encode('gbk'), good.encode('gbk')))
    lines = open(path, 'rb').read().split(b'\n')
    n = 0
    for i, ln in enumerate(lines):
        if ln.startswith(b'#'):
            continue
        c = ln.split(b',')
        if len(c) <= 16 or not c[16].strip().isdigit() or int(c[16]) not in want:
            continue
        hit = False
        for bad, good in want[int(c[16])]:
            for col in (0, 1, 2):
                if bad in c[col]:
                    c[col] = c[col].replace(bad, good, 1)
                    hit = True
        if hit:
            lines[i] = b','.join(c)
            n += 1
    if n:
        open(path, 'wb').write(b'\n'.join(lines))
    return n


def main(data_dir: str) -> None:
    changed = 0
    by_file: dict[str, list] = {}
    for rel, key, new in FIXES:
        by_file.setdefault(rel, []).append((key, new.encode('gbk')))
    for rel, items in by_file.items():
        path = os.path.join(data_dir, rel)
        if not os.path.exists(path):
            continue
        raw = open(path, 'rb').read()
        lines = raw.split(b'\n')
        n = 0
        for i, ln in enumerate(lines):
            body = ln.rstrip(b'\r\t ')
            for key, new in items:
                if body.lstrip().startswith(key) and body.strip() != new:
                    tail = ln[len(body):]
                    lines[i] = new + tail
                    n += 1
                    break
        if n:
            open(path, 'wb').write(b'\n'.join(lines))
            changed += n
    # 卡坦只有一个，固定到任务导航坐标，接任务和交宠都能找到。
    katan = os.path.join(data_dir, 'npc/seimu/event/event02_n.create')
    if os.path.isfile(katan):
        raw = open(katan, 'rb').read()
        fixed = raw.replace(b'borncorner=230,180,525,200', b'borncenter=230,180')
        if raw != fixed:
            open(katan, 'wb').write(fixed)
            changed += 1
    # 卡坦凭第一批的交宠戒指续办。进行中缺宠时只作提示，不走 REQUEST 的放弃逻辑。
    event = os.path.join(data_dir, 'npc/seimu/event/event02_1')
    if os.path.isfile(event):
        with open(os.path.join(os.path.dirname(__file__), 'katan.txt'), encoding='utf8') as src:
            dialog = src.read().encode('gbk')
        if open(event, 'rb').read() != dialog:
            open(event, 'wb').write(dialog)
            changed += 1
    changed += fix_item_gaps(data_dir)
    changed += fix_whole_files(data_dir)
    changed += fix_rion(data_dir)
    changed += fix_errands(data_dir)
    changed += fix_meat_shops(data_dir)
    changed += fix_pet_trans(data_dir)
    changed += fix_pet_trans2(data_dir)
    changed += fix_pet_elements(data_dir)
    changed += fix_skapik_gate(data_dir)
    changed += fix_zoo_gosgos(data_dir)
    changed += fix_trans6_msg(data_dir)
    changed += fix_eden_plane(data_dir)
    changed += fix_tiger_all(data_dir)
    changed += fix_xinglong_all(data_dir)
    print(f'数据乱码修正：改了 {changed} 行' if changed else '数据乱码修正：已是最新')
    print(f'遇敌组机率：改了 {fix_encount_weights(data_dir)} 处')
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import manor_data
    manor_data.main(manor_data.Path(data_dir).resolve())
    import official_gifts  # 12-17：官服送的宠（来吉卡、跑图和游乐场、圣兽）单机版拿法，官服内容，不受开关管
    official_gifts.main(data_dir)
    import angel_summon  # 12-17：精灵召唤奖品被私服改过，照官服整行换回（补丁 0115 开召唤）
    angel_summon.main(data_dir)
    import special_pets  # 老板个人设置（12-17）：38 只特殊宠的获取方式；SA_NO_PERSONAL=1 不加
    special_pets.main(data_dir)


# 宠物属性（enemybase 第 16~19 列：地、水、火、风，10 点算 1 格）。12-17 老板：抽签一等的夏克、夏基服务端数据四属性全是 0，
# 照台服资料站（welovesa.com）改：夏克水 10，夏基水 2 火 8。键是模板号（第 7 列），两份模板（1253/1254、1322/1323）都改
PET_ELEMENTS = {1253: (0, 100, 0, 0), 1322: (0, 100, 0, 0), 1254: (0, 20, 80, 0), 1323: (0, 20, 80, 0)}
# 宠物底子（enemybase 第 10~13 列：体、腕、耐、速）。12-18 老板：夏克、夏基原数据 38/60/26/60（合计 184，全游戏最高，8.0 里赛洛洛班等也是这组数，像占位），
# 照台服资料站的成长（夏克 血 10.0~11.3 攻 1.9~2.15 防 1.39~1.64 敏 1.21~1.41；夏基 血 9.2~9.8 攻 2.24~2.27 防 1.28~1.46 敏 1.2~1.3）反推，改成台服普通水平
PET_BASE = {1253: (34, 35, 23, 27), 1322: (34, 35, 23, 27), 1254: (28, 39, 20, 26), 1323: (28, 39, 20, 26),
            36: (38, 44, 27, 29)}   # 12-18 老板：史卡皮克（水蝎子）原 54/40/30/30（154，野外最高），改回官服 2.5 的 38/44/27/29（138）


# 旧版同编号、同名、同造型的初始倍率和体腕耐速，详见「宠物数值核对.md」。
PET_RESTORE = {
    123: (26, 36, 40, 18, 30),  # 多芬
    124: (26, 29, 41, 20, 39),  # 温多芬
    981: (27, 30, 39, 18, 27),  # 格林巴肯
    982: (27, 34, 39, 16, 28),  # 雷恩巴肯
    983: (27, 30, 41, 16, 28),  # 法亚巴肯
    984: (27, 29, 39, 16, 30),  # 奇欧巴肯
    1095: (26, 27, 37, 44, 20),  # 罗多克雷
}


def fix_pet_elements(data_dir):
    n = 0
    for name in ('enemybase.txt', 'enemybase1.txt'):
        path = os.path.join(data_dir, name)
        if not os.path.exists(path):
            continue
        lines = open(path, 'rb').read().split(b'\n')
        hit = 0
        for i, ln in enumerate(lines):
            c = ln.split(b',')
            if len(c) > 18 and c[6].strip().isdigit() and int(c[6]) in PET_ELEMENTS:
                want = [b'%d' % v for v in PET_ELEMENTS[int(c[6])]]
                if c[15:19] != want:
                    c[15:19] = want
                    lines[i] = b','.join(c)
                    hit += 1
            if len(c) <= 13 or not c[6].strip().isdigit():
                continue
            no = int(c[6])
            if no in PET_RESTORE:
                init, *base = PET_RESTORE[no]
                want = [b'%d' % init, c[8], *(b'%d' % v for v in base)]
            elif no in PET_BASE:
                want = c[7:9] + [b'%d' % v for v in PET_BASE[no]]
            else:
                continue
            if c[7:13] != want:
                c[7:13] = want
                lines[i] = b','.join(c)
                hit += 1
        if hit:
            open(path, 'wb').write(b'\n'.join(lines))
            n += hit
    return n


# 12-18 老板：史卡皮克底子 138，按特殊宠的尺子（126 以上）算五转档。原来在饲养丛林 7025 (91~96,70~75) 只出 1 级、约 0.1%，谁都能碰到。
# 改成：身上带「特殊宠探险证（五转）」(29002，五转后找萨姆吉尔村特殊宠物研究员领) 才会遇到它那组（组 1406，组里另有 3 种普通怪），
# 这组在遇敌表 1123 行的机率 1 → 27（这一区约 20% 是这组，组里 1/10 是史卡皮克，约 50 场一次，跟别的五转特殊宠一样）
SKAPIK_GROUP, SKAPIK_PASS, SKAPIK_ROW, SKAPIK_PROB = 1406, 29002, 1123, 27


def fix_skapik_gate(data_dir):
    n = 0
    for name, col_id, edit in (('group1.txt', 1, lambda c: (2, str(SKAPIK_PASS))),
                               ('encount.txt', 0, None)):
        path = os.path.join(data_dir, name)
        if not os.path.exists(path):
            continue
        lines = open(path, 'rb').read().split(b'\n')
        hit = 0
        for i, ln in enumerate(lines):
            c = ln.split(b',')
            if len(c) < 20 or c[col_id].strip() != (str(SKAPIK_GROUP if name == 'group1.txt' else SKAPIK_ROW)).encode():
                continue
            if name == 'group1.txt':
                if c[2].strip() != str(SKAPIK_PASS).encode():
                    c[2] = str(SKAPIK_PASS).encode(); hit += 1
            else:
                for j in range(10):
                    if c[10 + j].strip() == str(SKAPIK_GROUP).encode() and c[20 + j].strip() != str(SKAPIK_PROB).encode():
                        c[20 + j] = str(SKAPIK_PROB).encode(); hit += 1
            lines[i] = b','.join(c)
        if hit:
            open(path, 'wb').write(b'\n'.join(lines))
            n += hit
    return n


# 12-17 老板采纳：伊甸园动物园任务（82 号进行中）从库房第 6 个饲料筒拿「杂食性饲料二号」(19725)，带着在伊甸园 7000(98~118,146~171)
# 会遇到哥斯哥斯（怪 1758），原版用的是抓不到的模板 871（捕捉基数 100000）。改成普通哥斯哥斯模板 797，就能抓了（台服资料站也写着动物园任务拿）
def fix_zoo_gosgos(data_dir):
    n = 0
    for name in ('enemy.txt', 'enemy1.txt'):
        path = os.path.join(data_dir, name)
        if not os.path.exists(path):
            continue
        lines = open(path, 'rb').read().split(b'\n')
        hit = 0
        for i, ln in enumerate(lines):
            c = ln.split(b',')
            if len(c) > 5 and c[3] == b'1758' and c[4] == b'871':
                c[4] = b'797'
                lines[i] = b','.join(c)
                hit += 1
        if hit:
            open(path, 'wb').write(b'\n'.join(lines))
            n += hit
    return n


# 12-17 开六转（补丁 0076 撤掉关六转的一半）：精灵王 ten.arg 的 TENSEI:6 原来 nonemsg 写的是「已经把最强的力量激发出来」，
# 条件没齐的人看了以为到顶了。改成把条件说清楚（npc_transmigration.c num==5 段；碎片照原版 15 个，老板 12-17 定不缩）
TRANS6_NONE = ('nonemsg:\\n第六次转生要的条件你还没齐：\\n80 级以上；带一只二转过的出生宠（乌力乌力、凯比、克克尔或威伯）；'
               '\\n做完救孙女、夕姬、四精灵骨头、雷尔；\\n身上带 15 个魔界之门的碎片。\\n等你都准备好了再来找我。END')


def fix_trans6_msg(data_dir):
    n = 0
    for rel in ('npc/777/ten.arg', 'npc/giiru/event/sikkoku/ten.arg'):
        path = os.path.join(data_dir, rel)
        if not os.path.exists(path):
            continue
        raw = open(path, 'rb').read()
        i = raw.find(b'TENSEI:6')
        if i < 0:
            continue
        j = raw.find(b'nonemsg:', i)
        k = raw.find(b'END', j)
        if j < 0 or k < 0:
            continue
        new = TRANS6_NONE.encode('gbk')
        if raw[j:k + 3] != new:
            open(path, 'wb').write(raw[:j] + new + raw[k + 3:])
            n += 1
    return n


# 12-17 带路实测：补丁 0100 让飞机一直停在机场不飞，伊甸园那头原版靠伊尼机场的飞龙航空飞过来停，现在没有飞机，回不去。
# 在伊甸园原版停机点旁 7000(103,46) 补一架常驻的飞龙航空（点了弹补丁 0099/0110 的目的地菜单，飞回伊尼机场）
EDEN_PLANE_MARK = '#12-17 伊甸园常驻飞龙航空（fix_data_text.py fix_eden_plane）'


def fix_eden_plane(data_dir):
    # 12-17 Gemini 复测：原来复用 eden_airway_1.arg，飞机初始化（NPC_AirSetPoint）会把它挪到航线起点 5579，7000 实际没飞机。
    # 照 run.sh 奇努伊加美航空的做法，单独一份原地不动的航线。
    arg = os.path.join(data_dir, 'npc/eden1/eden_airway_sp.arg')
    body = '\n'.join(['routenum:1', 'routeto1:7000,103,46;7000,103,46;7000,103,46', 'routename1:伊甸园',
                      'waittime:180', 'needstone:10000', 'oneway:0', ''])
    n = 0
    if not os.path.exists(arg) or open(arg, 'rb').read() != body.encode('gbk'):
        open(arg, 'wb').write(body.encode('gbk'))
        n += 1
    path = os.path.join(data_dir, 'npc/eden1/eden_airway.create')
    if not os.path.exists(path):
        return n
    raw = open(path, 'rb').read()
    mark = EDEN_PLANE_MARK.encode('gbk')
    if mark in raw:
        i = raw.index(mark)
        tail = raw[i:].replace(b'eden1/eden_airway_1.arg', b'eden1/eden_airway_sp.arg', 1)
        if raw[i:] != tail:
            open(path, 'wb').write(raw[:i] + tail)
            n += 1
        return n
    add = '\n'.join(['', EDEN_PLANE_MARK, '{', 'floorid=7000', 'borncenter=103,46,1,1', 'movecenter=103,46,103,46', 'createnum=1',
                     'dir=4', 'graphicname=100362', 'name=飞龙航空', 'enemy=airplane|file:eden1/eden_airway_sp.arg', '}', ''])
    open(path, 'wb').write(raw.rstrip(b'\r\n') + b'\n' + add.encode('gbk'))
    return n + 1


# 12-17 老板：虎的训练师只按人物长相给一只老虎，单机一个存档要能集齐。四种颜色各给一次（事件结束标记 192~195，扫过全部 NPC 数据没人用）。
# 原来按长相给的那几块照旧（顺手记上这个颜色的标记）；在「领过」前面插四块：做完成人礼、30 级以上、没领过这个颜色就给，不管转没转生。
# NEWWARPMAN 按块的顺序对 TALKEVENT 号（第 n 块就得是 TALKEVENTn），所以后面几块整体往后挪 4 号。
TIGER_MARK = '#### 12-17 单机：四色老虎都能领'
TIGER_COLORS = [('红虎', 2483, 192), ('金虎', 2484, 194), ('黄虎', 2482, 195), ('绿虎', 2481, 193)]


def fix_tiger_all(data_dir):
    path = os.path.join(data_dir, 'npc/sa60/newbie/m_tiger')
    if not os.path.exists(path):
        return 0
    raw = open(path, 'rb').read()
    txt = raw.decode('gbk')
    if TIGER_MARK in txt:
        return 0
    nl = '\r\n' if '\r\n' in txt else '\n'
    blocks = txt.split('OVER')
    flag_of = {pet: f for _, pet, f in TIGER_COLORS}
    out = []
    for b in blocks:
        m = re.search(r'AddPet:(\d+)', b)
        if m and 'Event_Now:166' in b and int(m.group(1)) in flag_of:
            b = b.replace('Event_Now:166', f'Event_Now:166{nl}Event_End:{flag_of[int(m.group(1))]}', 1)
        out.append(b)
    txt = 'OVER'.join(out)
    i = txt.index('#### 领过 ####')
    start = int(re.search(r'TALKEVENT(\d+)', txt[i:]).group(1))
    # 后面的块往后挪 4 号（从大到小换，免得撞号）
    tail = txt[i:]
    for n in sorted({int(x) for x in re.findall(r'TALKEVENT(\d+)', tail)}, reverse=True):
        tail = tail.replace(f'TALKEVENT{n}', f'TALKEVENT{n + 4}')
    add = []
    for k, (name, pet, flag) in enumerate(TIGER_COLORS):
        add += [f'{TIGER_MARK}：{name} ####' if k == 0 else f'#### 12-17 单机：{name} ####', f'TALKEVENT{start + k}', 'WARP:0,0,0',
                f'FREE:LV>29&ENDEV=4&ENDEV!={flag}',
                f'FreeMsg:\\n村长说过，成年的村民都可以领骑乘的老虎。\\n这只{name}你还没有，要带走吗？\\n（四种颜色的老虎各能领一只）',
                f'AddPet:{pet}', f'Event_End:{flag}', 'OVER', '']
    txt = txt[:i] + nl.join(add) + nl + tail
    open(path, 'wb').write(txt.encode('gbk'))
    return 1


# 12-17 老板：单机单存档要能集齐所有宠物。醒龙守护人（189 号）原来交五只 77 级人龙，随机给五只醒龙里的一只，其余四只这个存档再也拿不到。
# 改成：189 做完以后，交一只 77 级的某种人龙，换同种的醒龙，每种一次（事件结束标记 196~199、201，扫过全部 NPC 数据没人用）。
# 第一次随机给的那只没记标记，所以那一种还会再问一次，玩家答「否」就行。新块要插在「189完成」那块前面（按顺序匹配）。
XL_MARK = '#### 12-17 单机：醒龙五只都能换'
XL_PETS = [('利则诺顿', 91, 5156, 196), ('扬奇洛斯', 92, 5157, 197), ('邦奇诺', 94, 5158, 198), ('布鲁顿', 95, 5159, 199), ('邦浦洛斯', 93, 5160, 201)]


def fix_xinglong_all(data_dir):
    path = os.path.join(data_dir, 'npc/my/2d/shouhu.arg')
    if not os.path.exists(path):
        return 0
    txt = open(path, 'rb').read().decode('gbk')
    if XL_MARK in txt:
        return 0
    nl = '\r\n' if '\r\n' in txt else '\n'
    i = txt.index('####189完成####')
    add = [XL_MARK + ' ####']
    for name, base, pet, flag in XL_PETS:
        add += [f'#### 12-17 单机：换醒龙{name} ####', 'EventNo:-1', 'TYPE:ACCEPT',
                f'EVENT:LV>79&TRANS>4&ENDEV=184&ENDEV=189&ENDEV!={flag}&PET=77-{base}',
                f'AcceptMsg:醒龙家族一共有五支。你身上这只 77 级的{name}，要换成醒龙的{name}吗？',
                f'ThanksMsg:拿去吧，好好对待醒龙{name}！', f'GetPet:{pet}', f'DelPet:PET=77-{base}*1',
                'PetFullMsg:你身上宠物太多了！', f'EndSetFlg:{flag}', 'EventEnd', '']
    txt = txt[:i] + nl.join(add) + nl + txt[i:]
    open(path, 'wb').write(txt.encode('gbk'))
    return 1


# 遇敌组机率（单机化调数值）：(地图, 遇敌组号) -> 新机率。encount.txt 第 11~20 列是组号、第 21~30 列是机率，同一区里按机率加权挑组（char/enemy.c）。
# 12-17 老板：龙的巢穴 4~6 楼的三条龙（带龙的魅力之笛才出）原来机率 1，那层其它组加起来 20，每场不到 5%，打 26 场没见到。改成 6（约 22%）。
ENCOUNT_WEIGHTS = {(20804, 404): 6, (20805, 405): 6, (20806, 406): 6}


# 遇敌率（单机化调数值）：第 7、8 列是每步遇敌的起始和上限百分比（网页 world.ts 每走 6 步加 1）。
# 12-18 老板：猜谜三兄弟的家要打弟子拿参加券，原来 1~2%，走到出题的人那里一场都没遇到。弟子必掉券（掉率 600×SP_DROPRATE 200%），
# 只把遇敌调快到 8~15%，平均十来步一场；拿券这一步保留（12-17 老板：每层都要先打弟子拿券）。
ENCOUNT_RATE = {fl: (8, 15) for fl in [*range(800, 810), *range(820, 830), *range(840, 850)]}


def fix_encount_weights(data_dir):
    path = os.path.join(data_dir, 'encount.txt')
    raw = open(path, 'rb').read()
    lines = raw.split(b'\n')
    n = 0
    for i, ln in enumerate(lines):
        if not ln.strip() or ln.startswith(b'#'):
            continue
        c = ln.split(b',')
        try:
            fl = int(c[1])
        except (ValueError, IndexError):
            continue
        r = ENCOUNT_RATE.get(fl)
        if r and len(c) > 7 and (c[6].strip(), c[7].strip()) != (str(r[0]).encode(), str(r[1]).encode()):
            c[6], c[7] = str(r[0]).encode(), str(r[1]).encode()
            n += 1
        for k in range(10):
            if len(c) <= 20 + k:
                break
            try:
                g = int(c[10 + k])
            except ValueError:
                continue
            w = ENCOUNT_WEIGHTS.get((fl, g))
            if w is not None and c[20 + k].strip() != str(w).encode():
                c[20 + k] = str(w).encode()
                n += 1
        lines[i] = b','.join(c)
    if n:
        open(path, 'wb').write(b'\n'.join(lines))
    return n


# 里奥捉迷藏（npc/sainasu/event/rion）：原来每个事件的 NpcWarp 都是同一张 15 个地点的表，服务端用一个记在 NPC 身上的计数轮着挪，
# 服务端一重启计数归零、里奥回到原位 167,398，可玩家身上的娃娃还记着找到几次，网页追踪就指错地方（12-15 老板：捉迷藏一直没人）。
# 改成：每个事件只写一个地点，按这次给的娃娃是第几次（GetItem 2719 = 1/10 … 2727 = 9/10）挪到表里第几个；
# 最后一次（交 2727 领奖，不再给娃娃）回原位。这样他在哪只跟“找到几次”有关。网页 ui/quest.ts 的 RION 表跟这里同一顺序。
RION_SPOTS = ['100.215.91', '100.581.332', '1000.126.63', '100.454.120', '100.656.628', '100.661.627', '100.536.117',
              '100.117.639', '100.562.357', '1200.35.61', '100.349.343', '100.154.383', '100.416.474', '100.651.686', '100.167.398']


def fix_rion(data_dir):
    path = os.path.join(data_dir, 'npc/sainasu/event/rion')
    if not os.path.exists(path):
        return 0
    raw = open(path, 'rb').read()
    blocks = raw.split(b'EventEnd')
    n = 0
    for bi, blk in enumerate(blocks):
        lines = blk.split(b'\n')
        get = None
        for ln in lines:
            t = ln.strip()
            if t.startswith(b'GetItem:'):
                try: get = int(t[8:].split(b',')[0])
                except ValueError: pass
        spot = RION_SPOTS[get - 2719] if get and 2719 <= get <= 2727 else '100.167.398'
        for i, ln in enumerate(lines):
            body = ln.rstrip(b'\r\t ')
            if body.lstrip().startswith(b'NpcWarp:'):
                new = b'NpcWarp:' + spot.encode()
                if body.strip() != new:
                    lines[i] = new + ln[len(body):]
                    n += 1
        blocks[bi] = b'\n'.join(lines)
    # 12-15 老板：这个任务只是找人，找 3 次就领奖（原版要 10 次，浪费时间）。
    # 领奖那段（原来交 9/10 的娃娃 2727）改成交 2/10 的娃娃 2720，也就是第 3 次找到就给奖励；它排在最前面，先匹配上。
    done3 = any(b'EVENT:LV>0&ITEM=2720' in b and b'GetRandItem' in b for b in blocks)
    for bi, blk in enumerate(blocks):
        if not done3 and b'EVENT:LV>0&ITEM=2727' in blk and b'GetRandItem' in blk:
            nb = blk.replace(b'EVENT:LV>0&ITEM=2727', b'EVENT:LV>0&ITEM=2720').replace(b'DelItem:2727', b'DelItem:2720')
            nb = nb.replace('已经是第十次了'.encode('gbk'), '已经是第三次了'.encode('gbk'))
            if nb != blk:
                blocks[bi] = nb
                n += 1
    # 已经找到 3 次以上的人（手里是 3/10~9/10 的娃娃 2721~2727）也一样直接领：照领奖那段各复制一段，接在它后面
    ri = next((i for i, b in enumerate(blocks) if b'EVENT:LV>0&ITEM=2720' in b and b'GetRandItem' in b), -1)
    if ri >= 0:
        body = blocks[ri][blocks[ri].index(b'EventNo:'):]
        lead = blocks[ri + 1][:len(blocks[ri + 1]) - len(blocks[ri + 1].lstrip())] if ri + 1 < len(blocks) else b'\r\n\r\n'
        extra = []
        for item in range(2721, 2728):
            dup = [b for b in blocks if (b'EVENT:LV>0&ITEM=%d' % item) in b and b'GetRandItem' in b]
            if dup:
                continue
            extra.append(lead + body.replace(b'ITEM=2720', b'ITEM=%d' % item).replace(b'DelItem:2720', b'DelItem:%d' % item))
        if extra:
            blocks[ri + 1:ri + 1] = extra
            n += len(extra)
    if n:
        open(path, 'wb').write(b'EventEnd'.join(blocks))
    return n

def fix_errands(data_dir):
    """12-15 老板：纯重复跑腿的任务缩短（照里奥捉迷藏 3 次领奖）。
    1. 环岛活动 SOT（12-15）、JOT 加鲁卡和 EOT 伊甸（12-17 老板：也缩短）都一样处理，下面拿 SOT 举例。
       萨伊那斯环岛活动（SOT）：原来 C、D 两条路线都要过 12 个检查点（检查石 2576=第 1 站 … 2587=第 12 站），
       改成过了第 3 站就能去终点检查员领奖：终点（sainasu/event/oev_edc、oev_edd）认的检查石从只认 2587 改成 2578~2587 都认。
       “中途退出”那几段排在领奖段后面，所以 3 站以上的不会被当成退出。
    2. 麻痹解药：药剂师（sainasu/event/nevent02_2）要 10 根逃走呼拔拔的骨（2446），改成 3 根。
    """
    n = 0
    # (终点 NPC 文件, 第 12 站的检查石, 第 3 站的检查石)：终点领奖那段认的检查石从只认第 12 站改成第 3~12 站都认
    runs = [('npc/sainasu/event/oev_edc', 2587, 2578), ('npc/sainasu/event/oev_edd', 2587, 2578),   # SOT（12-15）
            ('npc/jaruga/event/oev_ed1', 2564, 2555), ('npc/jaruga/event/oev_edb', 2564, 2555),     # JOT 加鲁卡（12-17）：检查石 2553=第 1 站 … 2564=第 12 站
            ('npc/sa50/eot/oev_ede', 1496, 1487),                                                    # EOT 伊甸 E 路线（12-17）：1485=第 1 站 … 1496=第 12 站
            ('npc/sa50/eot/oev_edf', 1527, 1518)]                                                    # EOT 伊甸 F 路线（12-17）：1516=第 1 站 … 1527=第 12 站
    for rel, last, first in runs:
        path = os.path.join(data_dir, rel)
        if not os.path.exists(path):
            continue
        ok = list(range(first, last + 1))
        key = b'EVENT:LV>0&ITEM=%d' % last
        lines = open(path, 'rb').read().split(b'\n')
        ch = 0
        for i, ln in enumerate(lines):
            body = ln.rstrip(b'\r\t ')
            tail = ln[len(body):]
            rest = body[len(key):]
            if body.startswith(key) and b',' not in body and not rest[:1].isdigit():
                lines[i] = b'EVENT:' + b','.join(b'LV>0&ITEM=%d' % k + rest for k in ok) + tail
                ch += 1
            elif body == b'DelItem:%d' % last:
                lines[i] = b'DelItem:' + b','.join(b'%d' % k for k in ok) + tail
                ch += 1
        if ch:
            open(path, 'wb').write(b'\n'.join(lines))
            n += ch
    # 报名处台词（12-17 老板：说的还是 12 个）改成过 3 站就能领奖
    talk = [('npc/sainasu/event/oev_0cd', '通过12个检查点\\n', '通过12个检查点\\n（过了3个就能去终点领奖）\\n'),
            ('npc/jaruga/event/oev_0', '到12个检查站去吧！\\n', '到12个检查站去吧！\\n（过了3站就能去终点领奖）\\n'),
            ('npc/jaruga/event/oev_0', '到１２个检查站去吧！\\n', '到１２个检查站去吧！\\n（过了3站就能去终点领奖）\\n'),
            ('npc/sa50/eot/oev_0ef', '到１２个检查站去吧！\\n', '到１２个检查站去吧！\\n（过了3站就能去终点领奖）\\n')]
    for rel, old, new in talk:
        path = os.path.join(data_dir, rel)
        if not os.path.exists(path):
            continue
        raw = open(path, 'rb').read()
        o, nw = old.encode('gbk'), new.encode('gbk')
        if nw in raw:
            continue
        if o in raw:
            open(path, 'wb').write(raw.replace(o, nw))
            n += 1
    # 12-17 老板：检查员不用打口令，点他说话就算过。各站检查员（SOT oev_N[cd]、JOT oev_N[b]、EOT oev_N[ef]）
    # 只有「答对了」那段带 KeyWord；服务端（npc_exchangeman.c）带 KeyWord 的段只认那句话，不带的点一下就触发。
    # 删掉 KeyWord 行就行：这段在每个文件里都排在同一个人会碰到的其他段前面（D 路线文件第一段要 ENDEV=17，只对 C 路线的人）
    import glob
    for pat in ('npc/sainasu/event/oev_[0-9]*', 'npc/jaruga/event/oev_[0-9]*', 'npc/sa50/eot/oev_[0-9]*'):
        for path in glob.glob(os.path.join(data_dir, pat)):
            raw = open(path, 'rb').read()
            lines = raw.split(b'\n')
            keep = [ln for ln in lines if not ln.startswith(b'KeyWord:')]
            if len(keep) != len(lines):
                open(path, 'wb').write(b'\n'.join(keep))
                n += 1
    path = os.path.join(data_dir, 'npc/sainasu/event/nevent02_2')
    if os.path.exists(path):
        raw = open(path, 'rb').read()
        new = raw.replace(b'EVENT:LV>0&ITEM=2446*10', b'EVENT:LV>0&ITEM=2446*3')
        if new != raw:
            open(path, 'wb').write(new)
            n += 1
    return n

# 12-16 老板：一键卖肉卖完身上还剩肉。各村肉店（限定商店 npc/genout/lbis_*）原版只收 1234~1249 这 16 种普通肉，
# 打怪掉的“贝恩达斯的肉”“凯比特的肉”这类只有萨姆吉尔的肉店（ss_1004_17_13）收。单机改成：只收普通肉的店都照萨姆吉尔那份肉的清单收
# （去掉它清单里 19285~19602 那段，那段混着别的东西）；收购价不变（限定商店 sell_rate 1.0，萨姆吉尔普通肉也是 1.0）。
MEAT_IDS = ('1234-1249,1612-1617,1642-1647,1684-1689,1708-1713,1732-1737,1762-1773,1798-1803,1846-1851,1864-1869,'
            '1882-1887,1900-1905,1930-1941,1990-2001,2014-2019,2044-2049,2062-2067,2134-2139,2200-2205,2212-2223,'
            '2230-2235,2248-2253,2320-2325,2344-2347')


def fix_meat_shops(data_dir):
    # 12-16 老板在塔姆塔姆的肉店卖不掉乌力斯坦的肉：原来只扫 genout/lbis_*，漏了 genout/ss_*（塔姆塔姆、超商的肉店）
    # 和新手村 sa60/newbie/butcher。改成扫整个 npc 目录，凡是收购清单只有 1234-1249 那行都换成全部的肉。
    d = os.path.join(data_dir, 'npc')
    if not os.path.isdir(d):
        return 0
    n = 0
    paths = sorted(os.path.join(root, f) for root, _dirs, files in os.walk(d) for f in files)
    for path in paths:
        raw = open(path, 'rb').read()
        if b'LimitItemNo:1234-1249' not in raw:
            continue
        lines = raw.split(b'\n')
        ch = 0
        for i, ln in enumerate(lines):
            body = ln.rstrip(b'\r\t ')
            if body.strip() == b'LimitItemNo:1234-1249':
                lines[i] = b'LimitItemNo:' + MEAT_IDS.encode() + ln[len(body):]
                ch += 1
        if ch:
            open(path, 'wb').write(b'\n'.join(lines))
            n += ch
    return n

# 12-17 老板宠物转生方案（配合补丁 0109：转宠时玛蕾菲雅一律按喂满算）：
# 1. 玛蕾菲雅直接给 79 级（原版 1479 号怪是 1 级，要自己练到刚好 79 级才能用，超过就被精灵王当非法删掉）。新加怪 16900，模板同 718。
# 2. 能重复领：做完 70 号以后，身上没有玛蕾菲雅时找愿藏的祖母 2000(49,47)（king/event69_7）再领一只；有的话只说一句。
#    对话条件只能写「有这只宠」（PET>0-718），不能写「没有」，所以靠先后顺序：第一段「有」只说话，第二段才给。
#    这两段排在文件最前面，之后补项链、镶项链那几段就碰不到了——喂项链本来是为了把玛蕾菲雅的四项喂高，现在一律按喂满算，用不着。
MAREY_ENEMY = 16900   # 15100~15599 被 special_pets、official_gifts 占了


def fix_pet_trans(data_dir):
    n = 0
    path = os.path.join(data_dir, 'enemy1.txt')
    if os.path.exists(path):
        lines = open(path, 'rb').read().split(b'\n')
        if not any(l.split(b',')[3:4] == [b'%d' % MAREY_ENEMY] for l in lines):
            src = next((l for l in lines if l.split(b',')[3:5] == [b'1479', b'718']), None)
            if src:
                c = src.rstrip(b'\r').split(b',')
                c[3] = b'%d' % MAREY_ENEMY
                c[5] = c[6] = b'79'
                while lines and not lines[-1].strip():
                    lines.pop()
                lines += [b','.join(c), b'']
                open(path, 'wb').write(b'\n'.join(lines))
                n += 1
    path = os.path.join(data_dir, 'npc/king/event69_7')
    if os.path.exists(path):
        raw = open(path, 'rb').read()
        mark = '#12-17 玛蕾菲雅能重复领'.encode('gbk')
        old2 = '#确认玩家解过二代玛蕾菲雅'.encode('gbk')
        if mark in raw and old2 in raw and raw.index(mark) > raw.index(old2):
            # 早一版插在补项链那段后面（12-17 实测会被挡），拿掉重新插到最前面
            m = raw.index(mark)
            e = raw.index(b'EventEnd', raw.index(b'GetPet:', m)) + len(b'EventEnd')
            while raw[e:e + 1] in (b'\n', b'\r'):
                e += 1
            raw = raw[:m] + raw[e:]
            n += 1
        if mark not in raw:
            raw = raw.replace(b'GetPet:1479', b'GetPet:%d' % MAREY_ENEMY)
            add = '\n'.join([
                '#12-17 玛蕾菲雅能重复领（tools/server_build/fix_data_text.py fix_pet_trans）',
                'EventNo:-1', 'TYPE:MESSAGE', 'EVENT:ENDEV=4&ENDEV=69&ENDEV=70&PET>0-718',
                'NomalWindowMsg:\\n你身上已经带着玛蕾菲雅了。\\n她已经 79 级、吃得饱饱的，不用再喂项链。\\n带她去找精灵王，帮你的宠物转生吧。',
                'EventEnd', '', '',
                'EventNo:-1', 'TYPE:MESSAGE', 'EVENT:ENDEV=4&ENDEV=69&ENDEV=70',
                'NomalWindowMsg:\\n又来接玛蕾菲雅啦？\\n这只已经 79 级、吃得饱饱的，\\n带她去找精灵王，帮你的宠物转生吧。',
                'PetFullMsg:\\n你身边的宠物太多了，空出一格再来接玛蕾菲雅吧。',
                'GetPet:%d' % MAREY_ENEMY, 'EventEnd', '', '', '']).encode('gbk')
            # 插在最前面：后面「确认玛蕾菲雅被收回」只是一句感谢的话、「解过二代玛蕾菲雅」只补发项链（做过 71、180 的人先拿到项链，
            # 12-17 实测踩到），都会挡住重复领。项链现在用不着（一律按喂满算）
            i = raw.index('#确认玩家解过二代玛蕾菲雅'.encode('gbk')) if '#确认玩家解过二代玛蕾菲雅'.encode('gbk') in raw else raw.index(b'EventNo:')
            raw = raw[:i] + add + raw[i:]
            open(path, 'wb').write(raw)
            n += 1
    return n



# 12-17 老板采纳的宠物二转简化（研究见 tools/gemini_tasks/20261217-pet-2trans/结果.md）：
# 1. 必掉：封印迷宫原石 19633~19636（怪 1669~1672）、宝石 19637~19640（怪 1673~1676），水晶洞窟四色水晶 19305~19308（矿 2548~2551）。
#    掉率列按千分比算（补丁 0012），写 1000 就是一定掉。天空之岛、黑暗精灵王、火山巨岩这些仗不动。
# 2. 伊拉（giiru/event/sink/sink02）收任何巴那姆水壶（2708~2718）都给火的守护，不用再调刚好 1/7 的水。
# 3. 第二只玛蕾菲雅（PETID 401）直接 79 级（新怪 16901，抄 2547）。领过一次（180 号）以后，没落矿坑老学者 31201(41,6) 能再给，
#    身上有就只说一句——原版重复领要整条线再跑一遍，火的使者那边也回不去（红岩石要 177 号）。四项按喂满算由补丁 0109 管。
MAREY2_ENEMY = 16901
DROP_SURE = {1669: 19633, 1670: 19634, 1671: 19635, 1672: 19636, 1673: 19637, 1674: 19638, 1675: 19639, 1676: 19640,
             2548: 19305, 2549: 19306, 2550: 19307, 2551: 19308}


def fix_pet_trans2(data_dir):
    n = 0
    path = os.path.join(data_dir, 'enemy1.txt')
    if os.path.exists(path):
        lines = open(path, 'rb').read().split(b'\n')
        has2 = False
        for i, l in enumerate(lines):
            c = l.rstrip(b'\r').split(b',')
            if len(c) < 34 or not c[3].strip().isdigit():
                continue
            eid = int(c[3])
            if eid == MAREY2_ENEMY:
                has2 = True
            item = DROP_SURE.get(eid)
            if item is None:
                continue
            for k in range(14, 24):   # 第 15~24 列是掉的道具，后 10 列是对应掉率
                if c[k].strip() == b'%d' % item and c[k + 10].strip() != b'1000':
                    c[k + 10] = b'1000'
                    lines[i] = b','.join(c) + (b'\r' if l.endswith(b'\r') else b'')
                    n += 1
        if not has2:
            src = next((l for l in lines if l.split(b',')[3:5] == [b'2547', b'401']), None)
            if src:
                c = src.rstrip(b'\r').split(b',')
                c[3] = b'%d' % MAREY2_ENEMY
                c[5] = c[6] = b'79'
                while lines and not lines[-1].strip():
                    lines.pop()
                lines += [b','.join(c), b'']
                n += 1
        open(path, 'wb').write(b'\n'.join(lines))

    # 火的使者第一次给的也换成 79 级的
    path = os.path.join(data_dir, 'npc/sa75/spirit/spirit30026_11_14.arg')
    if os.path.exists(path):
        raw = open(path, 'rb').read()
        if b'GetPet:2547' in raw:
            open(path, 'wb').write(raw.replace(b'GetPet:2547', b'GetPet:%d' % MAREY2_ENEMY))
            n += 1

    # 老学者：领过以后能再领
    path = os.path.join(data_dir, 'npc/sa75/spirit/spirit31201_41_6.arg')
    if os.path.exists(path):
        raw = open(path, 'rb').read()
        mark = '#12-17 第二只玛蕾菲雅能重复领'.encode('gbk')
        if mark not in raw:
            add = '\n'.join([
                '#12-17 第二只玛蕾菲雅能重复领（tools/server_build/fix_data_text.py fix_pet_trans2）',
                'EventNo:-1', 'TYPE:MESSAGE', 'EVENT:LV>79&ENDEV=72&ENDEV=180&PET>0-401',
                'NomalWindowMsg:\\n你身上已经带着玛蕾菲雅的灵体了。\\n她已经 79 级、能力也恢复了，\\n带她去找精灵王，帮转过一次的宠物再转生吧。',
                'EventEnd', '', '',
                'EventNo:-1', 'TYPE:MESSAGE', 'EVENT:LV>79&ENDEV=72&ENDEV=180',
                'NomalWindowMsg:\\n咳咳～～你又找到一缕玛蕾菲雅的灵体了？\\n这只已经 79 级、能力也恢复了，\\n带她去找精灵王吧。',
                'PetFullMsg:\\n你身边的宠物太多了，空出一格再来吧。',
                'GetPet:%d' % MAREY2_ENEMY, 'EventEnd', '', '', '']).encode('gbk')
            i = raw.index(b'#')
            open(path, 'wb').write(raw[:i] + add + raw[i:])
            n += 1

    # 伊拉：任何巴那姆水壶都行
    path = os.path.join(data_dir, 'npc/giiru/event/sink/sink02')
    if os.path.exists(path):
        raw = open(path, 'rb').read()
        mark = '#12-17 任何水壶都给火的守护'.encode('gbk')
        if mark not in raw:
            blocks = ['#12-17 任何水壶都给火的守护（tools/server_build/fix_data_text.py fix_pet_trans2；原版要刚好 1/7 的 2717）']
            for pot in range(2708, 2719):
                blocks += ['EventNo:-1', 'TYPE:MESSAGE', 'EVENT:LV>79&ENDEV=177&ENDEV=4&ITEM=%d&ITEM!=19292' % pot,
                           'NomalWindowMsg:\\n做的好，你对于火的热情我能感受到。\\n请带着火精灵的守护，你将可以把大自然的伤害降到最低。',
                           'GetItem:19292*1', 'DelItem:%d*1' % pot, 'ItemFullMsg:你所拥有的东西太多了。', 'EventEnd', '']
            add = '\n'.join(blocks + ['', '']).encode('gbk')
            # 插在「你想要通过火山裂缝」那段（没壶时的提示）前面
            k = raw.find(b'EVENT:LV>79&ENDEV=177&ENDEV=4&ITEM!=2717')
            k = raw.rfind(b'EventNo:', 0, k)
            open(path, 'wb').write(raw[:k] + add + raw[k:])
            n += 1
    return n


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'upstream/_run/gmsv/data')
