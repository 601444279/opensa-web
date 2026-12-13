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
"""
import os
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
    changed += fix_item_gaps(data_dir)
    changed += fix_whole_files(data_dir)
    print(f'数据乱码修正：改了 {changed} 行' if changed else '数据乱码修正：已是最新')
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import manor_data
    manor_data.main(manor_data.Path(data_dir).resolve())


if __name__ == '__main__':
    main(sys.argv[1] if len(sys.argv) > 1 else 'upstream/_run/gmsv/data')
