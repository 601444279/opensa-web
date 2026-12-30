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
from pathlib import Path
import csv
import json
import os
import re
import sys

# (文件, 原行里能唯一认出这一行的字节片段, 整行换成的文字)
FIXES = [
    # 一楼和精灵王房间共用门外的返程落点，避免落在两道入洞守卫之间。
    ('map/mapwarp.txt', b'NONE:NULL:32001,29,3:300,108,225:', 'NONE:NULL:32001,29,3:300,93,228:NULL'),
    ('map/mapwarp.txt', b'NONE:NULL:32021,53,49:300,108,225:', 'NONE:NULL:32021,53,49:300,93,228:NULL'),
    ('npc/genout/sikkoku.create', b'enemy=npcgen_warp|300|108|225', 'enemy=npcgen_warp|300|93|228'),
    # 吉鲁采石场、精灵之石、两位长老和扬恩米都。
    ('npc/giiru/event/event30_1', 'NomalMainMsg:我是吉鲁采石场的管'.encode('gbk'), 'NomalMainMsg:我是吉鲁采石场的管理人。这里很危险，别乱碰石头。,采石场里要当心落石。'),
    ('npc/giiru/event/event30_1', 'AcceptMsg:原来是我们打扰到精灵们的生活了摆？\\n我霹想说这里可以采取'.encode('gbk'), 'AcceptMsg:原来采石打扰了精灵的生活！我只顾着这里的吉鲁石纯度高，却没想到会伤害它们。'),
    ('npc/giiru/event/event30_1', 'AcceptMsg:原来是我们打扰到精灵们的生活了摆？\\n我霹想说这里可以采到'.encode('gbk'), 'AcceptMsg:原来我们打扰了精灵的生活！再这样挖下去，精灵就没有家了。'),
    ('npc/giiru/event/event30_1', 'ThanksMsg:我知道了，我们也不渧无视精'.encode('gbk'), 'ThanksMsg:我们会停止在这里采石。谢谢你查明真相！'),
    ('npc/giiru/event/event30_1', 'AcceptMsg:谅谅你以前跃我们秆决与精灵之间的问题，我们已经很久没有在这里采撷矿石了，'.encode('gbk'), 'AcceptMsg:谢谢你当年帮我们解决了和精灵的纷争。我们早就停采了，我这就给你写份协议书。'),
    ('npc/giiru/event/event30_1', 'NomalMsg:既然已经拿到协议书'.encode('gbk'), 'NomalMsg:协议书已经给你了，快去吧！'),
    ('npc/giiru/event/event30_1', 'AcceptMsg:谅谅你以前跃我们秆决与精灵之间的问题，我们已经很久没有在这里采撷矿石了。'.encode('gbk'), 'AcceptMsg:多亏你当年帮忙，我们才知道精灵需要这些石头。这里已经停采很久了。'),
    ('npc/giiru/event/event30_1', 'ThanksMsg:你想要协议书我可以'.encode('gbk'), 'ThanksMsg:我可以签协议书，不过你先去问问帖尼姆团长的意见吧。'),
    ('npc/giiru/event/event30_1', 'ThanksMsg:我知道了，我们也不渧无视于'.encode('gbk'), 'ThanksMsg:谢谢你查出了真相。我们会停止采石，以免惹怒精灵。钥匙就交给你保管吧。'),
    ('npc/giiru/event/event30_1', 'ThanksMsg:哎呀！我真是开始担'.encode('gbk'), 'ThanksMsg:这次可要收好了，再给你一把钥匙吧！'),
    ('npc/giiru/event/event30_1', 'RequestMsg1:这个采石场是大约于'.encode('gbk'), 'RequestMsg1:大约一年前，我们从山外往里挖，发现了这座洞窟。这里的石头洁白坚硬，纯度也格外高。'),
    ('npc/giiru/event/event30_1', 'RequestMsg2:因此，我们便在这里'.encode('gbk'), 'RequestMsg2:可开采还不到一年，怪事就接连发生。明明没有风，灯却突然灭了。洞里地动山摇，出了洞却什么事也没有。矿工们都不敢来了。'),
    ('npc/giiru/event/event30_1', 'RequestMsg3:怎么样？愿不愿意跃'.encode('gbk'), 'RequestMsg3:你愿意帮我们查明原因吗？'),
    ('npc/giiru/event/event30_1', 'ThanksMsg:那就陈烦你了。\\n'.encode('gbk'), 'ThanksMsg:那就拜托你了。带上钥匙，给二楼的看门人看，他会放你上去。'),
    ('npc/giiru/event/event30_1', 'StopMsg:霹是没办法吗？'.encode('gbk'), 'StopMsg:你没法继续调查了吗？'),
    ('npc/giiru/event/event30_1', 'EndStopMsg:那真是太对不起了。'.encode('gbk'), 'EndStopMsg:那我只好再找别人帮忙了。'),
    ('npc/giiru/event/event30_2', 'NomalWindowMsg:快去‘真知之间’吧'.encode('gbk'), 'NomalWindowMsg:快去真知之间吧！我的使者会在那里帮你。'),
    ('npc/giiru/event/event30_2', 'RequestMsg:似乎都已经找好线索'.encode('gbk'), 'RequestMsg:你找到真实之眼了。想知道怎么用它吗？'),
    ('npc/giiru/event/event30_2', 'ThanksMsg1:其实这个‘真实之眼'.encode('gbk'), 'ThanksMsg1:你手上的真实之眼只是第一步。去找哈恩的使者，让他带你进入真知之间。'),
    ('npc/giiru/event/event30_2', 'ThanksMsg2:然后用你的这个眼睛'.encode('gbk'), 'ThanksMsg2:找到真正的使者，你就能明白这些石头为什么对精灵如此重要。'),
    ('npc/giiru/event/event30_2', 'NomalWindowMsg:似乎霹没找齐线索的'.encode('gbk'), 'NomalWindowMsg:你还没找到真实之眼。去问问达那村和福尔德村的长老吧。'),
    ('npc/giiru/event/event30_2', 'RequestMsg2:若是想要知道你所追'.encode('gbk'), 'RequestMsg2:要弄清采石场里发生了什么，你得先找到真实之眼。你愿意去找吗？'),
    ('npc/giiru/event/event30_3', 'NomalMainMsg:欢迎光临达那村，达'.encode('gbk'), 'NomalMainMsg:欢迎来到达那村。这里是世界最北端的村庄。,以前村里加工石料，很热闹。如今生意少了，村里也冷清了。,最近来拜访哈恩的人倒是多了起来。'),
    ('npc/giiru/event/event30_3', 'NomalWindowMsg:\\n\\n原来你已经'.encode('gbk'), 'NomalWindowMsg:原来你已经见过伊拉大人，得到他的帮助了。'),
    ('npc/giiru/event/event30_3', 'NomalWindowMsg:\\n\\n想要安全的'.encode('gbk'), 'NomalWindowMsg:要安全穿过裂缝，恐怕只有伊拉大人能帮你。去深红洞窟找他吧。'),
    ('npc/giiru/event/event30_3', 'NomalWindowMsg:没想到你能潣见到扬'.encode('gbk'), 'NomalWindowMsg:你竟然见到了扬恩米都大人，真幸运！'),
    ('npc/giiru/event/event30_3', 'AcceptMsg:喔！你见过哈恩大人'.encode('gbk'), 'AcceptMsg:你见过哈恩大人了？那你也是来找真实之眼的吧？'),
    ('npc/giiru/event/event30_3', 'ThanksMsg1:那我就给你个提示吧'.encode('gbk'), 'ThanksMsg1:哈恩说过，眼睛看见的未必就是真的。'),
    ('npc/giiru/event/event30_3', 'ThanksMsg2:我所知道的就只有这'.encode('gbk'), 'ThanksMsg2:听说要找到真实之眼，得先有一面镜子。福尔德村的长老也许还记得详情。'),
    ('npc/giiru/event/event30_4', 'NomalMainMsg:欢迎来到福尔德的村'.encode('gbk'), 'NomalMainMsg:欢迎来到福尔德村！,村子在吉鲁岛南方，这里的土地多石，草木稀少。,这里也曾繁荣一时，如今大家的日子不太好过。'),
    ('npc/giiru/event/event30_4', 'NomalWindowMsg:你已经见到扬恩米都'.encode('gbk'), 'NomalWindowMsg:你已经见到扬恩米都了？真幸运！'),
    ('npc/giiru/event/event30_4', 'AcceptMsg:你是要见哈恩．罗乌'.encode('gbk'), 'AcceptMsg:你是为哈恩大人来的？想问真实之眼的事吧？'),
    ('npc/giiru/event/event30_4', 'ThanksMsg1:好吧！那我就告诉你'.encode('gbk'), 'ThanksMsg1:要看清真相，先得看清自己的心。'),
    ('npc/giiru/event/event30_4', 'ThanksMsg2:这就是要靠所谓的‘'.encode('gbk'), 'ThanksMsg2:去北边找库伊老爷爷吧。他有一面心性之镜，能帮上你的忙。'),
    ('npc/giiru/event/event30_6', 'NomalMainMsg:有客人呀…！霹真是'.encode('gbk'), 'NomalMainMsg:很少有人能走到这里。,你是从萨伊那斯还是加鲁卡来的？'),
    ('npc/giiru/event/event30_6', 'NomalWindowMsg:谅谅你，真的很感谅'.encode('gbk'), 'NomalWindowMsg:谢谢你愿意倾听精灵的心声。请把这里的事告诉采石场的管理人。'),
    ('npc/giiru/event/event30_6', 'AcceptMsg1:来得好，我是吉鲁的'.encode('gbk'), 'AcceptMsg1:我是吉鲁岛的守护精灵扬恩米都。你想知道采石场为何会发生怪事吧？吉鲁岛的石头格外纯净，其中又以这座山的石头最为纯净。'),
    ('npc/giiru/event/event30_6', 'AcceptMsg2:这附近的石头又白又'.encode('gbk'), 'AcceptMsg2:这些石头洁白坚硬，是精灵栖身的地方。这样的石头并不多，一旦被挖光，精灵就无家可归了。'),
    ('npc/giiru/event/event30_6', 'AcceptMsg3:因此，在这里聚栋的'.encode('gbk'), 'AcceptMsg3:许多高阶精灵因此聚集在吉鲁岛。我们一起守护这座岛，维持大自然的平衡。'),
    ('npc/giiru/event/event30_6', 'AcceptMsg4:烿然精灵也是可以直'.encode('gbk'), 'AcceptMsg4:精灵有力量阻止人类采石，可一旦动用这种力量，人与精灵之间的平衡也会被打破。'),
    ('npc/giiru/event/event30_6', 'AcceptMsg5:不过，届时所有的生'.encode('gbk'), 'AcceptMsg5:若人类继续破坏自然，精灵终有一天会反击。到那时，所有生灵都可能遭殃。我们愿意相信人类，你能替我们把这番话带给采石场的管理人吗？'),
    ('npc/giiru/event/event30_6', 'ThanksMsg:我们相信你的心。\\'.encode('gbk'), 'ThanksMsg:谢谢你愿意帮忙。请收下这件守护精灵的衣服，愿它能保护你。'),
    ('npc/giiru/event/event30_7', 'NomalMsg:你已经答莱哈恩先生'.encode('gbk'), 'NomalMsg:你答应哈恩先生的请求了吗？'),
    ('npc/giiru/event/event30_7', 'PartyMsg:如果是舱成团钉我无'.encode('gbk'), 'PartyMsg:请让队长来和我说话。'),
    ('npc/giiru/event/event30_7', 'FreeMsg:让我带烩你到‘真知'.encode('gbk'), 'FreeMsg:让我带你去真知之间吧。'),
    # 阿斯玛鲁矿山：两位团长和最上层守卫，区分采矿和参赛许可证，六楼见 fix_mine_access。
    ('npc/giiru/event/giruev2_1', 'NomalMainMsg:你如果更强壮'.encode('gbk'), 'NomalMainMsg:我们还缺个选手，谁愿意帮忙？,等你到了30级，再来找我吧。'),
    ('npc/giiru/event/giruev2_1', 'AcceptMsg:你为我们夺得'.encode('gbk'), 'AcceptMsg:你把采掘权利书带回来了！我们赢了！'),
    ('npc/giiru/event/giruev2_1', 'NomalWindowMsg:巴巴洛的家伙'.encode('gbk'), 'NomalWindowMsg:巴巴洛答应让你参赛了！\\n带上参加许可证，去找矿工巴卡斯吧。'),
    ('npc/giiru/event/giruev2_1', 'RequestMsg:我的名字是帖'.encode('gbk'), 'RequestMsg:我是帖尼姆，采矿团的团长。\\n我们和巴巴洛的采矿团约好，\\n用比赛决定这座矿山的采矿权。\\n谁知他们竟在赛前给我们的选手\\n喝了掺毒的水！'),
    ('npc/giiru/event/giruev2_1', 'RequestMsg2:现在是一胜两'.encode('gbk'), 'RequestMsg2:我们已经赢了一场，输了两场。\\n眼下连一个能上场的人都没有了。\\n要是让巴巴洛拿到采矿权，\\n他肯定会抬高矿价。\\n最后一场，你愿意替我们出赛吗？'),
    ('npc/giiru/event/giruev2_1', 'ThanksMsg:真的可以吗？'.encode('gbk'), 'ThanksMsg:太好了！不过还得让对方点头。\\n请去找巴巴洛，问问他肯不肯让你参赛。'),
    ('npc/giiru/event/giruev2_1', 'StopMsg:怎么了？'.encode('gbk'), 'StopMsg:你改变主意，不想替我们出赛了吗？'),
    ('npc/giiru/event/giruev2_1', 'EndStopMsg:这样呀…'.encode('gbk'), 'EndStopMsg:好吧，这事确实让你为难了。'),
    ('npc/giiru/event/giruev2_1', 'NoStopMsg:不要吓我们粪'.encode('gbk'), 'NoStopMsg:吓我一跳！那就拜托你了！'),
    ('npc/giiru/event/giruev2_1', 'NomalWindowMsg:感谅你纯经跃'.encode('gbk'), 'NomalWindowMsg:多亏你帮我们赢得了采矿权！\\n什么？你说我们采得太多了？\\n美鲁娜族也在采矿啊！\\n先请他们同意减少开采，再来找我吧。'),
    ('npc/giiru/event/giruev2_1', 'RequestMsg:哼～！居然鲁'.encode('gbk'), 'RequestMsg:美鲁娜族真的同意了？\\n好吧，看在你帮过我们的份上，\\n我们也会减少开采。'),
    ('npc/giiru/event/giruev2_2', 'NomalMainMsg:我就是巴巴洛'.encode('gbk'), 'NomalMainMsg:我是采矿团的团长巴巴洛。,这场比赛的赢家就能拿到采矿权。'),
    ('npc/giiru/event/giruev2_2', 'NomalWindowMsg:这次是我们块'.encode('gbk'), 'NomalWindowMsg:这次算我们输了。\\n下次我一定会赢！我还留了一手呢。'),
    ('npc/giiru/event/giruev2_2', 'NomalWindowMsg:真是…'.encode('gbk'), 'NomalWindowMsg:你竟然打败了巴卡斯！\\n给我记着，咱们走着瞧！'),
    ('npc/giiru/event/giruev2_2', 'NomalWindowMsg:怎么了？害怕'.encode('gbk'), 'NomalWindowMsg:怎么，怕了？现在逃跑还来得及！'),
    ('npc/giiru/event/giruev2_2', 'AcceptMsg:你真的要跃我'.encode('gbk'), 'AcceptMsg:还真让你找到了阿斯玛鲁矿石！\\n把它交给我，我就准你参赛。'),
    ('npc/giiru/event/giruev2_2', 'ThanksMsg:哈哈哈！'.encode('gbk'), 'ThanksMsg:哈哈，省得我自己去挖了！\\n拿好参加许可证，去找矿工巴卡斯吧。\\n就凭你也想赢他？小心别受伤了！'),
    ('npc/giiru/event/giruev2_2', 'ItemFullMsg:你不是要来拿'.encode('gbk'), 'ItemFullMsg:背包都满了，怎么拿参加许可证？\\n先腾个空位吧！'),
    ('npc/giiru/event/giruev2_2', 'NomalWindowMsg:怎样？要放弃'.encode('gbk'), 'NomalWindowMsg:怎么，想放弃了？现在认输还来得及！'),
    ('npc/giiru/event/giruev2_2', 'RequestMsg:什么？'.encode('gbk'), 'RequestMsg:什么？你想替帖尼姆的采矿团出赛？'),
    ('npc/giiru/event/giruev2_2', 'ThanksMsg:这是我们干这'.encode('gbk'), 'ThanksMsg:这是我们矿工之间的事，外人别插手！\\n非要参赛，就拿着我的许可证下到一至三楼，\\n打倒阿斯玛鲁原石，带一块阿斯玛鲁矿石回来。\\n我就给你参加许可证。'),
    ('npc/giiru/event/giruev2_2', 'StopMsg:怎样？你要放'.encode('gbk'), 'StopMsg:怎么，想放弃了？'),
    ('npc/giiru/event/giruev2_2', 'EndStopMsg:哈哈哈！！！'.encode('gbk'), 'EndStopMsg:哈哈！我就知道你办不到，快回家吧！'),
    ('npc/giiru/event/giruev2_2', 'NoStopMsg:哎呀。。'.encode('gbk'), 'NoStopMsg:还要逞强？那就让我看看你的本事！'),
    ('npc/giiru/event/giruev2_2', 'ItemFullMsg:你不是要来取'.encode('gbk'), 'ItemFullMsg:先腾出一个空位，才能拿我的许可证。'),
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
    (2871, '苍贝之甲', '苍贝炼甲'),  # 恢复 8.0 同编号原名
    (21174, '爱雪石器宠物DIY专用饲料', '宠物成长用的饲料'),  # ptalk02～04 仍检查此编号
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


def enable_party_feathers(data_dir):
    path = Path(data_dir) / 'itemset6.txt'
    if not path.exists():
        return 0
    lines = path.read_bytes().splitlines(keepends=True)
    changed = 0
    for i, line in enumerate(lines):
        if not line.startswith('精灵的羽毛,'.encode('gbk')):
            continue
        fields = line.split(b',')
        if fields[10] != b'ITEM_useWarp' or not fields[3].startswith(b'0 '):
            continue
        fields[3] = b'1' + fields[3][1:]
        fields[2] = fields[2].replace('单人'.encode('gbk'), '全体'.encode('gbk'))
        lines[i] = b','.join(fields)
        changed += 1
    if changed:
        path.write_bytes(b''.join(lines))
    return changed


def fix_suit_codes(data_dir):
    """按道具编号修复旧表的串套，保留装备属性和存档编号。"""
    path = Path(data_dir) / 'itemset6.txt'
    if not path.exists():
        return 0
    fixes = {i: (b'24', b'58') for i in range(2349, 2355)}  # 尖牙独立于巨石
    fixes[2129] = (b'20', b'21')  # 青龙组的敏捷斧
    for i in (19567, 19569):  # 战士盾、战士靴无套装
        fixes[i] = (b'24', b'0')
    lines = path.read_bytes().splitlines(keepends=True)
    changed = 0
    for i, line in enumerate(lines):
        fields = line.split(b',')
        if line.startswith(b'#') or len(fields) <= 35 or not fields[16].isdigit():
            continue
        fix = fixes.get(int(fields[16]))
        if fix and fields[34] == fix[0]:
            fields[34] = fix[1]
            lines[i] = b','.join(fields)
            changed += 1
    if changed:
        path.write_bytes(b''.join(lines))
    return changed


def restore_axe7(data_dir):
    """2.5 原表 3180～3185。石7+骨7 按 We Love SA，耐久沿用相邻等级。"""
    path = Path(data_dir) / 'itemset6.txt'
    if not path.exists():
        return 0
    raw = path.read_bytes()
    ids = {line.split(b',')[16] for line in raw.splitlines() if line.count(b',') >= 16}
    rows = (Path(__file__).with_name('axe7.csv')).read_text(encoding='utf8').splitlines()
    missing = [row.encode('gbk') for row in rows if row.split(',')[16].encode() not in ids]
    if missing:
        with path.open('ab') as out:
            if raw and not raw.endswith(b'\n'):
                out.write(b'\n')
            out.write(b'\n'.join(missing) + b'\n')
    return len(missing)


def pet_recipes():
    # 普通素材 1～13，宠物专属素材 1～6 对应普通素材 7～12。
    scores = (10, 30, 65, 125, 205, 305, 425, 565, 725, 905, 1125, 1354, 1594)
    recipes = {}
    with Path(__file__).with_name('pet_equipment.csv').open(encoding='utf8') as f:
        reader = csv.reader(f)
        next(reader)
        for row in reader:
            iid, template, name, level, hp, atk, defense, quick = row[:8]
            materials = []
            for part in row[8:13]:
                if part:
                    atom, grade = re.fullmatch(r'(.+?)([0-9]+)', part).groups()
                    offset = 6 if '的' in atom else 0
                    materials.extend([atom, str(scores[int(grade) - 1 + offset])])
                else:
                    materials.extend(['', '0'])
            recipes[int(iid)] = (int(template), name, int(level), int(hp), int(atk),
                                 int(defense), int(quick), materials)
    return recipes


def pet_material_shops(data_dir):
    # 萨村便利商店。补齐现有四个素材柜台和野怪掉落缺少的材料，沿用素材原价。
    root = Path(data_dir) / 'npc/genout'
    create = root / 'shop_m.create'
    if not create.is_file():
        return 0
    raw = create.read_bytes()
    template = (root / 'ss_1009_27_24').read_bytes().decode('gbk')
    shops = [
        (26, '精炼与水晶', '3006-3007,3015-3016,3024-3025,3039-3040,3048-3049,3081,3096-3097,3114-3115,3147-3148,12005-12007'),
        (22, '皮与尖刺', '3191-3193,3195,3200,3202-3205,3220,3222-3225,3260-3261,3264-3265,3639-3644'),
        (30, '骨头', '3230-3233,3250,3252-3255,3610-3615,3620-3625'),
    ]
    changed = 0
    for y, name, items in shops:
        key = f'pet_material_{y}'
        body = re.sub(r'(?m)^ItemList:[^\r\n]*', 'ItemList:' + items, template)
        body = re.sub(r'(?m)^buy_main:[^\r\n]*', f'buy_main:这里出售宠装素材（{name}）。', body)
        body = body.replace('LimitItemNo:11800-12100', 'LimitItemNo:' + items)
        path = root / key
        if not path.exists() or path.read_bytes() != body.encode('gbk'):
            path.write_bytes(body.encode('gbk'))
            changed += 1
        if f'file:genout/{key}'.encode() not in raw:
            raw += (f'\n{{\nfloorid=1009\nborncorner=27,{y},27,{y}\ntime=0\ncreatenum=1\n'
                    f'dir=6\nignoreinvincible=1\ngraphicname=16033\nname=宠装素材({name})\n'
                    f'enemy=npcgen_shop|file:genout/{key}\n}}\n').encode('gbk')
    if raw != create.read_bytes():
        create.write_bytes(raw)
        changed += 1
    return changed


def configure_pet_recipes(data_dir):
    """先借旧模板生成独立编号宠装，再从运行表移除旧合成宠装。"""
    path = Path(data_dir) / 'itemset6.txt'
    if not path.is_file():
        return 0
    recipes = pet_recipes()
    lines = path.read_bytes().split(b'\n')
    positions = {}
    legacy = set()
    changed = 0
    for i, line in enumerate(lines):
        if line.startswith(b'#'):
            continue
        row = line.split(b',')
        if len(row) != 94 or not row[16].isdigit():
            continue
        iid = int(row[16])
        positions[iid] = i
        if (3666 <= iid <= 4877 and row[19] in (b'31', b'32', b'33', b'34', b'35', b'36', b'37')
                and row[0].startswith('合成'.encode('gbk'))):
            legacy.add(i)
    for iid, (template, name, level, hp, atk, defense, quick, materials) in recipes.items():
        if template not in positions:
            continue
        row = lines[positions[template]].rstrip(b'\r').decode('gbk').split(',')
        row[0] = row[1] = f'合成{name}{level}'
        row[2] = f'宠物{name}{level}'
        row[16], row[18], row[22] = str(iid), '0', str(level)
        # 表内只存基础值。0221 仅在生成实例时独立浮动，重登不再抽取。
        row[37:45] = [str(v) for v in (atk, defense, quick, hp) for _ in range(2)]
        row[82:84] = ['0', '1']
        row[84:] = materials
        line = ','.join(row).encode('gbk')
        if iid in positions:
            idx = positions[iid]
            if lines[idx].rstrip(b'\r') == line:
                continue
            if not lines[idx].startswith(row[0].encode('gbk') + b','):
                raise ValueError(f'宠装编号已占用 {iid}')
            lines[idx] = line
        else:
            lines.insert(len(lines) - (lines[-1] == b''), line)
        changed += 1
    if legacy:
        lines = [line for i, line in enumerate(lines) if i not in legacy]
        changed += len(legacy)
    if changed:
        path.write_bytes(b'\n'.join(lines))
    return changed


def fix_item_gaps(data_dir: str) -> int:
    path = os.path.join(data_dir, 'itemset6.txt')
    if not os.path.exists(path):
        return 0
    want: dict[int, list] = {}
    for iid, bad, good in ITEM_GAPS:
        want.setdefault(iid, []).append((bad.encode('gbk'), good.encode('gbk')))
    lines = Path(path).read_bytes().split(b'\n')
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
        Path(path).write_bytes(b'\n'.join(lines))
    return n


def fix_quest_dialogue(data_dir):
    """按脚本路径和完整原句匹配，包括缺少分隔符的旧对白。保留原换行和未匹配的字节。"""
    table = Path(__file__).with_name('quest_dialogue.json')
    changed = 0
    for rel, pairs in json.loads(table.read_text(encoding='utf8')).items():
        path = Path(data_dir) / 'npc' / rel
        if not path.is_file():
            continue
        fixes = {a.encode('gbk'): b.encode('gbk') for a, b in pairs.items()}
        before = path.read_bytes()
        lines = before.splitlines(keepends=True)
        for i, raw in enumerate(lines):
            key = raw.strip()
            if key in fixes:
                newline = b'\r\n' if raw.endswith(b'\r\n') else b'\n'
                lines[i] = raw.replace(key, fixes[key].replace(b'\n', newline), 1)
                changed += 1
        after = b''.join(lines)
        if before != after:
            path.write_bytes(after)
    return changed


def fix_giiru_words(data_dir):
    """同批吉鲁岛脚本的重复错字。按 GBK 整行解码，只替换对白字段。"""
    words = {
        '谅谅': '谢谢', '感谅': '感谢', '跃我锣交': '帮我转交', '跃我': '帮我', '跃忙': '帮忙',
        '秆决': '解决', '这掔': '这些', '没岿': '没错', '烿然': '当然', '归霹': '归还',
        '霹是': '还是', '霹给': '还给', '搂物': '礼物', '烯开': '离开', '其龟': '其实',
        '真龟之眼': '真实之眼', '加疭洛族': '加特洛族', '行怲不明': '下落不明', '坨贵': '高贵',
        '怿于': '关于', '计千年前': '数千年前', '坨度的文明': '高度的文明', '最坨潮': '最高潮',
    }
    changed = 0
    folder = Path(data_dir) / 'npc/giiru/event'
    for path in folder.glob('*'):
        if not path.is_file() or path.suffix:
            continue
        before = path.read_bytes()
        lines = before.splitlines(keepends=True)
        for i, raw in enumerate(lines):
            if not re.match(rb'^[A-Za-z]+Msg[0-9]*:', raw):
                continue
            try:
                line = raw.decode('gbk')
            except UnicodeDecodeError:
                continue
            for old, new in words.items():
                line = line.replace(old, new)
            if line != raw.decode('gbk'):
                lines[i] = line.encode('gbk')
                changed += 1
        if b''.join(lines) != before:
            path.write_bytes(b''.join(lines))
    return changed


def fix_mine_access(data_dir):
    """27 号任务完成标志永久放行。保留帖尼姆的蛇牙和其他任务分支。"""
    root = Path(data_dir) / 'npc'
    chief = root / 'giiru/event/giruev2_1'
    gate = root / 'genout/wpm_31805_22_4'
    if not (chief.exists() and gate.exists()):
        return 0
    raw = chief.read_bytes().replace(b'\r\n', b'\n')
    start = raw.find(b'EventNo:-1\nTYPE:REQUEST\nEVENT:ENDEV=27&ITEM!=2391')
    info = r'六楼已永久开放，找五楼入场管理人免费进入。\n六楼能遇到奇卡宝斯和奥卡洛斯。'
    spots = r'找1级宠物？奇卡宝斯在(5,7)附近，\n奥卡洛斯在(38,38)附近。'
    if start >= 0:
        end = raw.index(b'EventEnd', raw.index(b'EVENT:ITEM=2533&ENDEV!=27', start)) + len(b'EventEnd')
        block = [
            'EventNo:-1', 'TYPE:MESSAGE', 'EVENT:ENDEV=27&ITEM!=2391',
            'NomalWindowMsg:' + info + r'\n' + spots, 'EventEnd', '',
            'EventNo:27', 'TYPE:ACCEPT', 'EVENT:ITEM=2533&ENDEV!=27',
            'AcceptMsg:你把采掘权利书带回来了！我们赢了！',
            'ThanksMsg:' + info, 'ThanksMsg2:' + spots,
            'DelItem:2533', 'EndSetFlg:27', 'EventEnd',
        ]
        raw = raw[:start] + '\n'.join(block).encode('gbk') + raw[end:]
    door = '\n'.join([
        'WARP:31806,34,6', 'FREE:ENDEV=27', 'MONEY:-1',
        'FreeMsg:六楼已永久开放，免费进入。现在上去吗？',
        'PayMsg:先帮帖尼姆赢得采掘权，再来这里上六楼。',
        'MoneyMsg:完成采掘权任务后，六楼永久免费开放。', '',
    ]).encode('gbk')
    changed = 0
    for path, data in [(chief, raw), (gate, door)]:
        if path.read_bytes() != data:
            path.write_bytes(data)
            changed += 1
    return changed


# 白狼、暗灵、追猎三份资格各自永久保留，同时只接一种试炼。
def fix_wolf_stations(root):
    # 每站只收上一站的信物。固定位置使保存后续跑、不同队伍互不影响。
    create = root / 'war.create'
    if not create.exists():
        return
    text = create.read_bytes().decode('gbk')
    pattern = r'\{[^{}]*file:sa70/class/wquest3(?:_[1-5])?\s*\}'
    match = re.search(pattern, text)
    if not match:
        return
    points = [(37, 21), (28, 9), (29, 29), (25, 19), (15, 20)]
    blocks = []
    for i, (x, y) in enumerate(points):
        block = re.sub(r'borncenter=.*', f'borncenter={x},{y}', match[0])
        blocks.append(re.sub(r'wquest3(?:_[1-5])?', f'wquest3_{i+1}', block))
        condition = 'LV>0&ENDEV=4&NOWEV=145&ITEM=2100&ITEM=2101&ITEM!=2102'
        if i == 0:
            condition += '&reITEM>0' + ''.join(f'&ITEM!={n}' for n in range(2090, 2094))
        else:
            condition += f'&ITEM={2089+i}'
        give = 2090+i if i < 4 else 2102
        take = f'DelItem:{2089+i}\n' if i else ''
        warp = '0,0,0' if i < 4 else '8219,120,85'
        next_step = '下一站（%d，%d）。' % points[i+1] if i < 4 else '拿到白狼信物叁后，送你去熔炉区。'
        msg = f'第 {i+1}/5 站。点「是」领取{"信物一" if not i else "下一件信物"}，收到才计数。{next_step}'
        script = f"""NEWWARPMAN

NOFREE
FREE:LV>0
WARP:0,0,0
NomalMsg:这是第 {i+1} 站。请按任务追踪的坐标前往，带齐前两关和上一站的信物，背包留一格。
PartyMsg:请队长领取。
OVER

TALKEVENT1
FREE:{condition}
{take}AddItem:{give}*1
WARP:{warp}
FreeMsg:{msg}
OVER
"""
        (root / f'wquest3_{i+1}').write_bytes(script.encode('gbk'))
    text = re.sub(pattern + r'(?:\s*' + pattern + r')*', '\n'.join(blocks), text, count=1)
    create.write_bytes(text.encode('gbk'))


def fix_guild_trials(data_dir):
    fix_wolf_stations(Path(data_dir) / "npc/sa70/class")
    root = Path(data_dir) / 'npc/sa70/class'
    # 试炼者按顺序匹配，已有职业的队长也能凭当前试炼的信物续关。
    # 确认窗口按位置反查 TALKEVENT 编号，移动兜底对话时必须一起重排。
    for name in ('mquest2', 'mquest3', 'aquest1', 'aquest2', 'aquest3', 'wquest2', 'wquest4'):
        path = root / name
        if not path.exists():
            continue
        raw = path.read_bytes()
        header, *blocks = re.split(rb'(?m)^TALKEVENT\d+\r?\n', raw)
        ordered = sorted(blocks, key=lambda b: b.splitlines()[:1] == [b'FREE:LV>0&CLASS>0'])
        if ordered != blocks:
            nl = b'\r\n' if b'\r\n' in raw else b'\n'
            path.write_bytes(header + b''.join(
                b'TALKEVENT%d' % i + nl + block.rstrip(b'\r\n') + nl * 2
                for i, block in enumerate(ordered, 1)))
    # 独立的就职赠宠，不改野外森林乌力和其他来源的等级。
    enemies = Path(data_dir) / 'enemy1.txt'
    if enemies.exists():
        raw = enemies.read_bytes()
        rows = {p[3]: p for line in raw.splitlines() if len(p := line.split(b',')) >= 7}
        for src, gift in [(b'2393', b'16902'), (b'2353', b'16903')]:
            pet = rows[src].copy()
            pet[3] = gift
            pet[5:7] = [b'20', b'20']
            if gift not in rows:
                raw = raw.rstrip(b'\r\n') + b'\n' + b','.join(pet) + b'\n'
            elif rows[gift][4:7] != pet[4:7]:
                raise ValueError(f'就职赠宠编号冲突 {gift}')
        if raw != enemies.read_bytes():
            enemies.write_bytes(raw)
        for name, old, new in [
            ('war.arg', 'AddPet:2393', 'AddPet:16902'),
            ('war.arg', '通过试炼并把它训练到二十级才算通过喔', '这只拉奇鲁哥已经二十级，试炼后请带回来'),
            ('war.arg', '等完成试炼后把它养大再带过来就职', '等完成试炼后再带过来就职'),
            ('aquest2', 'WARP:0,0,0\nFreeMsg:追猎者最强的技能之一就是驯伏宠物，让我来看看你有没有这个天份吧，只要抓一只一级的乌力给我，我就让你过关，要在这里抓的才能算数喔。',
             'WARP:0,0,0\nAddPet:16903\nFreeMsg:送你一只20级森林乌力。带着它和猎人信物一再跟我说话就能过关。'),
            ('aquest2', '这么快就抓到了？好吧…这个东西给你，过关…。', '收下森林乌力了，给你猎人信物二。'),
        ]:
            path = root / name
            if path.exists():
                before = path.read_bytes()
                after = before.replace(old.encode('gbk').replace(b'\n', b'\r\n' if b'\r\n' in before else b'\n'), new.encode('gbk'))
                if after != before:
                    path.write_bytes(after)
    # 熔炉固定给任务匕首。显式写数量，否则交换 NPC 会收走全部同名材料。
    forge = root / 'wquest5'
    if forge.exists():
        raw = forge.read_bytes()
        out = raw.replace(b'GetRandItem:2087,2088,2089,2099', b'GetItem:2099')
        out = out.replace(b'DelItem:2087,2088,2089', b'DelItem:2087*1,2088*1,2089*1')
        out = out.replace('随机得到匕首'.encode('gbk'), '必得匕首'.encode('gbk'))
        out = out.replace('希望能成功。'.encode('gbk'), '三样材料各用一份。'.encode('gbk'))
        out = out.replace('ThanksMsg1:这…'.encode('gbk'), 'ThanksMsg1:匕首打好了！找旁边的勇士试炼者去最后一关吧。'.encode('gbk'))
        if out != raw:
            forge.write_bytes(out)
    # 白狼试炼各关不相通，掉线后留在原关，否则带着试炼宠会被挡在公会。
    noexit = Path(data_dir) / 'map/map_noexit.txt'
    if noexit.exists():
        raw = noexit.read_bytes()
        out = b''.join(line for line in raw.splitlines(True) if line.split()[:1] != [b'8219'])
        if out != raw:
            noexit.write_bytes(out)
    for name, event in [('war', 145), ('mag', 146), ('arch', 147)]:
        path = root / (name + '.arg')
        if not path.exists():
            continue
        original = path.read_bytes()
        if event == 146:
            # 旧运行目录也要补，不能只凭信物直接结算未接的试炼。
            fixed = original.replace(b'ENDEV=4&ITEM=2104&ITEM=2105&ITEM=2095', b'ENDEV=4&NOWEV=146&ITEM=2104&ITEM=2105&ITEM=2095')
            if fixed != original:
                path.write_bytes(fixed)
                original = fixed
        if b'#team-guild' in original:
            continue
        text = original.decode('gbk').replace('\r\n', '\n')
        header, *blocks = re.split(r'(?m)^TALKEVENT\d+\n', text)
        kept = []
        for block in blocks:
            rule = block.split('\n', 1)[0]
            if any(f'ENDEV={other}' in rule for other in (145, 146, 147) if other != event):
                continue
            if f'ENDEV={event}' in rule:
                who = {145:'吉可因', 146:'希尔', 147:'可叶'}[event]
                block = re.sub(r'(?m)^FreeMsg:.*', f'FreeMsg:全队已通过试炼。找{who}为自己或伙伴办理就职。', block)
            kept.append(block.replace('&CLASS=0\n', '\n'))
        text = header + ''.join(f'TALKEVENT{i}\n{b}' for i, b in enumerate(kept, 1))
        path.write_bytes((text + '\n#team-guild\n').encode('gbk'))
    # 马尔可以取消进行中的试炼，但不能清除已解锁的公会。
    path = root / 'clean'
    if path.exists():
        raw = path.read_bytes()
        out = re.sub(rb'(?ms)^EventNo:-1\r?\nTYPE:CLEAN\r?\nEVENT:ENDEV=14[567]&CLASS=0\r?\n.*?^EventEnd\r?\n', b'', raw)
        if raw != out:
            path.write_bytes(out)


def fix_spirit_seal_rewards(data):
    """巴哈 1571/3327，交给母女的奖励不同。29114、29115 是本服新编号。"""
    folder = data / 'npc/my/ruieryasi'
    if not folder.exists():
        return
    path = data / 'itemset6.txt'
    raw = path.read_bytes()
    rows = {c[16]: c for line in raw.splitlines() if not line.startswith(b'#')
            and len(c := line.split(b',')) > 50}
    additions = []
    for npc, iid, name, stat, column in (
        ('nitixisi', b'29114', '健康手环', '体力', 43),
        ('mother', b'29115', '智慧手环', '气力', 45),
    ):
        row = rows[b'2594'].copy()  # 普通手环，无套装、精灵或附加效果
        row[0] = row[1] = name.encode('gbk')
        row[2] = f'{stat}+40 魅力+5'.encode('gbk')
        row[16] = iid
        row[column:column+2] = [b'40', b'40']
        row[49:51] = [b'5', b'5']
        row[78:82] = [b'0', b'0', b'1', b'1']  # 正常装备，重登保留
        if iid not in rows:
            additions.append(b','.join(row))
        elif rows[iid] != row:
            raise ValueError(f'十三精灵印奖励编号被占用 {iid}')
        arg = folder / (npc + '.arg')
        old = arg.read_bytes()
        new = old.replace(b'GetRandItem:2964,2965,2966', b'GetItem:' + iid + b'*1')
        if new != old:
            arg.write_bytes(new)
    if additions:
        path.write_bytes(raw.rstrip(b'\r\n') + b'\n' + b'\n'.join(additions) + b'\n')
    # 记录点 GetItem 是收取条件，按对白收修尼修尼的肉。
    arg = folder / 'sp.arg'
    old = arg.read_bytes()
    new = old.replace(b'GetItem:20920*1', b'GetItem:2968*1')
    if old != new:
        arg.write_bytes(new)


def main(data_dir: str) -> None:
    # 萨村饲育员保留镶宝石及两只来吉卡宠的旧档补学。出生技不依赖购买。
    codes = Path(data_dir) / 'skillcode.txt'
    if codes.is_file():
        raw = codes.read_bytes()
        if not re.search(rb'(?m)^\S+\s+\d+\s+335\s+', raw):
            codes.write_bytes(raw.rstrip(b'\r\n') + '\n翟貝 15412 335 La&\n'.encode('gbk'))
    trainer = Path(data_dir) / 'npc/genout/psks_1003_18_13'
    if trainer.is_file():
        raw = trainer.read_bytes()
        updated = re.sub(rb'(?m)^pet_skill:0,1,2,3,10,50,100,200,201(?:,572(?:,612,603(?:,506,[0-9,]+)?)?)?(?=\r?$)',
                         b'pet_skill:0,1,2,3,10,50,100,200,201,572,612,603', raw)
        if raw != updated:
            trainer.write_bytes(updated)
    fix_guild_trials(data_dir)
    fix_spirit_seal_rewards(Path(data_dir))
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
    changed += enable_party_feathers(data_dir)
    changed += fix_suit_codes(data_dir)
    changed += restore_axe7(data_dir)
    changed += configure_pet_recipes(data_dir)
    changed += pet_material_shops(data_dir)
    changed += fix_whole_files(data_dir)
    changed += fix_rion(data_dir)
    changed += fix_errands(data_dir)
    changed += fix_samugiru_jade(data_dir)
    changed += fix_blessing_receipts(data_dir)
    # 13 可以被重接对话清掉，14 单独保留至人物转生。
    sarton = Path(data_dir) / 'npc/sainasu/event/event13_1'
    if sarton.exists():
        raw = sarton.read_bytes()
        fixed = re.sub(rb'(?m)^EndSetFlg:13(?=\r?$)', b'EndSetFlg:13,14', raw)
        if fixed != raw:
            sarton.write_bytes(fixed)
            changed += 1
    changed += fix_stone_pets(data_dir)
    changed += fix_meat_shops(data_dir)
    changed += add_recycler(data_dir)
    changed += fix_pet_trans(data_dir)
    changed += fix_pet_trans2(data_dir)
    changed += fix_mine_access(data_dir)
    changed += fix_giiru_words(data_dir)
    changed += fix_pet_elements(data_dir)
    changed += fix_skapik_gate(data_dir)
    changed += fix_zoo_gosgos(data_dir)
    changed += fix_zoo_radishes(data_dir)
    changed += fix_volcano_escape(data_dir)
    changed += fix_princess_level(data_dir)
    changed += fix_love_materials(data_dir)
    changed += boost_zoo_bobodun(data_dir)
    changed += fix_trans6_msg(data_dir)
    changed += fix_eden_plane(data_dir)
    changed += fix_mammoth(data_dir)
    changed += fix_eden_guards(data_dir)
    changed += fix_prince_letter(data_dir)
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
    import pet_access
    pet_access.main(Path(data_dir))
    import gear_trials
    gear_trials.main(Path(data_dir))
    print(f'任务对白修正：改了 {fix_quest_dialogue(data_dir)} 行')

    fix_delivery_quests(Path(data_dir))
    import numeric_claims
    numeric_claims.apply(data_dir)
    import innate_skills
    innate_skills.apply(Path(data_dir))
    import refine_data, refine_drops, craft_ingredients
    refine_data.apply(Path(data_dir))
    refine_drops.apply(Path(data_dir))
    craft_ingredients.apply(Path(data_dir))
    import express_cleanup
    express_cleanup.apply(data_dir)
    innate_skills.remove_obsolete(Path(data_dir))


def fix_delivery_quests(data):
    # 抓宠和任务赠宠都可直接交。保留领取流程、模板号、数量、转生和分档兑换规则。
    elephant = [('成年大象', '大象'), ('这种成象', '这种大象'), ('白色Lv82以上的大象', '白色的大象')]
    quiz = [(r'还有若是宠物的等级超过了LV77\n的话就无法去认定所\n个别要注意喔。', '拿到金布伊就带给伊那多看吧！')]
    edits = {
        'quiz/equiz_01': quiz,
        'quiz/equiz_02': quiz + [('把我交给你的稀有宠物练到77级，再带回来给我看', '把我交给你的金布伊带给我看')],
        'eden3/pig/oody': [],
        'eden3/pig/bess': [('帮我训练他到六十级好吗？', '帮我把他带回欧弟身边好吗？')],
        'eden3/karo/kidd': [('啊～公主真的五十级了（真是没想到啊～）', '啊～你把公主带来了')],
        'sa50/dodo/dodo4.arg': [],
        'my/ruieryasi/gmother.arg': [],
        'sa70/class/war.arg': [('宠物等级还不够耶，这样是不能过关的，记得要二十级才行。', '带着拉奇鲁哥、匕首和四件信物回来吧。')],
        **{f'poru/{file}': [('你把加美训练到33级了？！', '你把加美带来啦！')]
           for file in ('team01', 'team02', 'team03', 'mary04', 'mary05', 'mary06', 'mary14', 'mary15', 'mary16')},
        'sainasu/event/event15_1': [('１５级的鲁尼帖斯', '鲁尼帖斯'), ('３０级的贝鲁卡', '一只贝鲁卡'),
            (r'喂喂、就是那一只。要是有两只以上\n的话，把可以给我的那一只鲁尼帖斯先拿好，\n要不然我就自己挑了唷！', r'只收休息中的鲁尼帖斯，骑宠和战宠会保留。\n同种有多只休息时，收排在前面的一只。现在交吗？'),
            (r'喂喂！就是那一只。如果你有两只以上的话，\n就把可以给我的那一只先拿着，\n不然的话，我就自己挑了唷！', r'只收休息中的贝鲁卡，骑宠和战宠会保留。\n同种有多只休息时，收排在前面的一只。现在交吗？'),
            (r'嗯…没有鲁尼帖斯啊…。\n这样啊…不太可能啊…。\n怎么样都没办法吗？', r'还缺一只休息中的鲁尼帖斯。\n要放弃任务吗？'),
            (r'这样啊…不能帮我啊…\n再怎么样都不行吗？', r'还缺一只休息中的贝鲁卡。\n要放弃任务吗？')],
        'sainasu/event/event15_2': [('他希望能得到等级１５级以上的恐龙。不过，如果没有的话，帮我们养到１５级也行。', '抓到一只就能带回来交给博士，等级不限。')],
        'jaruga/event/kikukuev': [],
        'eden3/earth/earth7107_12_13': elephant,
        'eden3/earth/earth7107_12_13.arg': elephant,
        'sa50/haidao/hij2.arg': [('１００级的砂鲨', '砂鲨')],
        'sa60/hidao2/hidao21.arg': [('还有人龙等级不能超过８０级喔！因为等级太高的人龙兽性太强，我的年纪太大了怕力量不够控制不住它。', '三种各一只，等级不限。')],
        'sa70/wish/wish.arg': [],
        'sa70/crisis/crisis1.arg': [('对了？邦洛洛克斯我要纯种的喔！纯种的意思就是要一级的啦，不是纯种的我就不收喔。', '带一只来就能换铁壁之石，等级不限。')],
        'my/ruieryasi/diyien.arg': [('不过年纪太大的宠物皮肤会硬化，希望你可以抓幼小点的来，这样才有办法抽取出纯粹的红色成分。', '抓到就带来吧，等级不限。')],
        'eden1/zoo1/manager82_01': [],
        'eden1/zoo1/employee82_01': [],
        'eden1/zoo1/employee82_02': [('刚出生的波波顿', '波波顿')],
    }
    for name, replacements in edits.items():
        path = data / 'npc' / name
        if not path.exists():
            continue
        raw = path.read_bytes()
        text = raw.decode('gbk', 'surrogateescape')
        # 原来的低等级提示不能跟着放宽，否则会与交付条件重叠。
        text = re.sub(r'(?m)^EventNo:-?\d+\r?\nTYPE:MESSAGE\r?\nEVENT:[^\n]*'
                      r'PET(?:<60-966|<49-1042|[<>][56]-946|<30-7(?:19|20)|<33-721|>1-786)\r?\n'
                      r'(?:NomalWindowMsg\d*:.*\n)+EventEnd\r?\n', '', text)
        text = re.sub(r'PET[<=>]\d+-', 'PET>0-', text)
        for old, new in replacements:
            text = text.replace(old, new)
        updated = text.encode('gbk', 'surrogateescape')
        if updated != raw:
            path.write_bytes(updated)


# 宠物属性（enemybase 第 16~19 列：地、水、火、风，10 点算 1 格）。12-17 老板：抽签一等的夏克、夏基服务端数据四属性全是 0，
# 照台服资料站（welovesa.com）改：夏克水 10，夏基水 2 火 8。键是模板号（第 7 列），两份模板（1253/1254、1322/1323）都改
PET_ELEMENTS = {335: (0, 0, 100, 0), 1253: (0, 100, 0, 0), 1322: (0, 100, 0, 0), 1254: (0, 20, 80, 0), 1323: (0, 20, 80, 0)}
# 宠物底子（enemybase 第 10~13 列：体、腕、耐、速）。12-18 老板：夏克、夏基原数据 38/60/26/60（合计 184，全游戏最高，8.0 里赛洛洛班等也是这组数，像占位），
# 照台服资料站的成长（夏克 血 10.0~11.3 攻 1.9~2.15 防 1.39~1.64 敏 1.21~1.41；夏基 血 9.2~9.8 攻 2.24~2.27 防 1.28~1.46 敏 1.2~1.3）反推，改成台服普通水平
PET_BASE = {1253: (34, 35, 23, 27), 1322: (34, 35, 23, 27), 1254: (28, 39, 20, 26), 1323: (28, 39, 20, 26),
            36: (38, 44, 27, 29)}   # 12-18 老板：史卡皮克（水蝎子）原 54/40/30/30（154，野外最高），改回官服 2.5 的 38/44/27/29（138）


# 旧版七种宠物的初始倍率和四项底子，见宠物数值核对.md。
PET_INIT = {123: 26, 124: 26, 981: 27, 982: 27, 983: 27, 984: 27, 1095: 26}
PET_BASE.update({
    335: (24, 44, 24, 26),  # 101437 翟贝里恩，与原表 986 同底子。保留来吉卡和图鉴使用的编号。
    123: (36, 40, 18, 30), 124: (29, 41, 20, 39),
    981: (30, 39, 18, 27), 982: (34, 39, 16, 28),
    983: (30, 41, 16, 28), 984: (29, 39, 16, 30),
    1095: (27, 37, 44, 20),
    # 四圣兽领取版沿用原编号、初始倍率和技能，成长与挑战版 1273～1276 一致。
    777: (24, 42, 18, 46), 1140: (29, 42, 54, 10),
    918: (25, 44, 22, 40), 933: (27, 49, 20, 37),
})


# 原版图鉴 245、411～414、423。限定模板和造型，避免改到共用造型的敌人。
PET_NAMES = {
    (335, 101437): '翟貝', (985, 101438): '赫拉',
    (1047, 101442): '洛奇', (1048, 101443): '繆那',
    (2061, 101820): '利则诺顿改', (2062, 101821): '扬奇洛斯改',
    (2063, 101822): '邦奇诺改', (2064, 101823): '布鲁顿改', (2065, 101874): '邦浦洛斯改',
}


def fix_pet_elements(data_dir):
    n = 0
    codes = Path(data_dir) / 'skillcode.txt'
    if codes.exists():
        raw = updated = codes.read_bytes()
        for (pet, _), species in PET_NAMES.items():
            if pet in (335, 985, 1047, 1048):
                updated = re.sub(rb'(?m)^\S+(?=[ \t]+\d+[ \t]+%d\s)' % pet,
                                 lambda _: species.encode('gbk'), updated)
        if updated != raw:
            codes.write_bytes(updated)
    for name in ('enemybase.txt', 'enemybase1.txt'):
        path = os.path.join(data_dir, name)
        if not os.path.exists(path):
            continue
        lines = open(path, 'rb').read().split(b'\n')
        hit = 0
        for i, ln in enumerate(lines):
            c = ln.split(b',')
            if len(c) > 36 and c[6].strip().isdigit() and c[36].strip().isdigit():
                # 狗年兽奖励模板误用骑乘人物，沿用同名 2410～2413 的单宠图。
                if 4008 <= int(c[6]) <= 4011 and int(c[36]) in (104057, 104058, 104059, 104060):
                    c[36] = b'%d' % (104186 + int(c[6]) - 4008)
                    lines[i] = b','.join(c)
                    hit += 1
                species = PET_NAMES.get((int(c[6]), int(c[36])))
                if species and c[0] != species.encode('gbk'):
                    c[0] = species.encode('gbk')
                    lines[i] = b','.join(c)
                    hit += 1
            if len(c) > 13 and c[6].strip().isdigit() and int(c[6]) in PET_INIT:
                want = b'%d' % PET_INIT[int(c[6])]
                if c[7] != want:
                    c[7] = want
                    lines[i] = b','.join(c)
                    hit += 1
            if len(c) > 18 and c[6].strip().isdigit() and int(c[6]) in PET_ELEMENTS:
                want = [b'%d' % v for v in PET_ELEMENTS[int(c[6])]]
                if c[15:19] != want:
                    c[15:19] = want
                    lines[i] = b','.join(c)
                    hit += 1
            if len(c) > 13 and c[6].strip().isdigit() and int(c[6]) in PET_BASE:
                want = [b'%d' % v for v in PET_BASE[int(c[6])]]
                if c[9:13] != want:
                    c[9:13] = want
                    lines[i] = b','.join(c)
                    hit += 1
        if hit:
            open(path, 'wb').write(b'\n'.join(lines))
            n += hit
    return n


def fix_skapik_gate(data_dir):
    # 史卡皮克改走 125 号任务。普通组恢复原权重，保留其余三个怪。
    changed = 0
    for name, col, key in [('group1.txt', 1, b'1406'), ('encount.txt', 0, b'1123')]:
        path = Path(data_dir) / name
        if not path.exists():
            continue
        lines = path.read_bytes().split(b'\n')
        for i, ln in enumerate(lines):
            c = ln.split(b',')
            if len(c) < 20 or c[col].strip() != key:
                continue
            if name == 'group1.txt':
                c[2] = b'-1'
                if c[4] == b'2246':
                    for j in (4, 14):
                        c[j:j+4] = c[j+1:j+4] + [b'']
            elif b'1406' in c[10:20]:
                c[c.index(b'1406', 10, 20) + 10] = b'1'
            lines[i] = b','.join(c)
            if lines[i] != ln:
                path.write_bytes(b'\n'.join(lines))
                changed += 1
            break
    return changed


def boost_zoo_bobodun(data_dir):
    # 只调整水边肉食性饲料二号组。1762 保留 1～70 级，1619 是同种固定 1 级，受 SP_LV1RATE 加权。
    changed = 0
    for name in ('group.txt', 'group1.txt'):
        path = Path(data_dir) / name
        if not path.exists():
            continue
        lines = path.read_bytes().split(b'\n')
        for i, line in enumerate(lines):
            fields = line.split(b',')
            if fields[1:6] != [b'942', b'19723', b'-1', b'1762', b''] or fields[14:16] != [b'1', b'']:
                continue
            fields[5] = b'1619'
            fields[14:16] = [b'90', b'1']
            lines[i] = b','.join(fields)
            path.write_bytes(b'\n'.join(lines))
            changed += 1
            break
    return changed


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


def fix_zoo_radishes(data_dir):
    """伯特收菜园里任意一红一白，保留原来的任务条件和商店红萝卜。"""
    path = Path(data_dir) / 'npc/eden1/zoo2/event83_2a'
    if not path.exists():
        return 0
    text = path.read_bytes().decode('gbk')
    if 'DelItem:12090*1,19702*1,19701' in text:
        return 0
    start = text.index('EventNo:-1\nTYPE:ACCEPT\nEVENT:ITEM=12093&ITEM=19703')
    end = text.index('EventEnd', start) + len('EventEnd')
    # 每个组合只扣命中的两根。铲子若已归还，不要求再借一次。
    blocks = []
    for red in (12090, 12091, 12092, 12093):
        for white in (19702, 19703):
            pair = f'ITEM={red}&ITEM={white}'
            blocks.append(f"""EventNo:-1
TYPE:ACCEPT
EVENT:{pair}&NOWEV=83&NOWEV=82&ENDEV=81&NOWEV=71,{pair}&ENDEV=83&NOWEV=82&ENDEV=81&NOWEV=71
AcceptMsg1:一根红萝卜、一根白萝卜，正好！换一根拉拉最爱吃的上等白萝卜吧。借我的铲子也一起还给我。
KeyWord:啦啦
ThanksMsg1:拿好这根上等白萝卜，带上贝壳去找里拉拉吧！
ItemFullMsg:先给上等白萝卜腾个空位吧。
DelItem:{red}*1,{white}*1,19701
GetItem:19704
EventEnd""")
    path.write_bytes((text[:start] + '\n\n'.join(blocks) + text[end:]).encode('gbk'))
    return 1


def fix_prince_letter(data_dir):
    """114 号：比凯只验信，出门补血或战败可以再进，领奖才收信。"""
    folder = Path(data_dir) / 'npc/eden3/prince'
    changed = 0
    for name in ('bekai', 'king'):
        path = folder / name
        if not path.exists():
            continue
        raw = path.read_bytes()
        if name == 'bekai':
            out = re.sub(rb'(?m)^DelItem:20575\r?\n', b'', raw)
        else:
            out = re.sub(rb'(?m)^GetItem:20184(\r?\n)EndSetFlg:114\b',
                         rb'GetItem:20184\g<1>DelItem:20575\g<1>EndSetFlg:114', raw)
        if out != raw:
            path.write_bytes(out)
            changed += 1
    return changed


def fix_love_materials(data_dir):
    # 只在莉娜开启 93、95 时发材料。喀尔斯给表、莉娜补表都不重复发。
    folder = Path(data_dir) / 'npc/eden2/love'
    changed = 0
    for npc in ('love-lina', 'love-kurs'):
        path = folder / npc
        if not path.exists():
            continue
        raw = path.read_bytes()
        out = raw
        for target, event, changes in (
            ('love-lina', b'EventNo:93', {
                'ThanksMsg4': '四种材料我都给你了。去找喀尔斯说“花贝项炼”，拿到元件表再跟他说话吧！',
                'ItemFullMsg': '请先在背包留出四个空位，我才能把材料交给你。',
                'GetItem': '11899,11881,11903,13085',
            }),
            ('love-lina', b'EventNo:95', {
                'ThanksMsg2': '元件表和四种材料都交给你了。再跟我说话，我就能帮你做花贝项炼。',
                'ItemFullMsg': '请先在背包留出五个空位，装下元件表和四种材料。',
                'GetItem': '20135,11899,11881,11903,13085',
            }),
            ('love-kurs', b'EVENT:ITEM!=20135&NOWEV=93', {
                'AcceptMsg5': '莉娜交给你的四种材料都带来了吗？',
                'ThanksMsg1': '这是元件表，带着它和四种材料再和我说话吧。',
            }),
        ):
            if target != npc:
                continue
            nl = b'\r\n' if b'\r\n' in out else b'\n'
            start = out.find(event + nl + b'TYPE:REQUEST' if npc == 'love-lina' else event + nl)
            if start < 0:
                continue
            end = out.index(b'EventEnd', start)
            block = out[start:end]
            nl = b'\r\n' if b'\r\n' in block else b'\n'
            for key, value in changes.items():
                prefix = key.encode() + b':'
                line = prefix + value.encode('gbk')
                if prefix in block:
                    block = re.sub(rb'(?m)^' + prefix + rb'[^\r\n]*', lambda _: line, block)
                else:
                    block += line + nl
            out = out[:start] + block + out[end:]
        if out != raw:
            path.write_bytes(out)
            changed += 1
    return changed


def fix_princess_level(data_dir):
    # 多莉给的任务宠，吉德要求至少 50 级。
    path = Path(data_dir) / 'enemy1.txt'
    if not path.exists():
        return 0
    raw = path.read_bytes()
    updated = raw.replace(b',,1893,946,1,1,', b',,1893,946,50,50,')
    if updated == raw:
        return 0
    path.write_bytes(updated)
    return 1


def fix_volcano_escape(data_dir):
    # 火灵祭的四只 120 级祭品怪不逃跑，普通同名怪保留原行动。
    path = Path(data_dir) / 'enemy1.txt'
    if not path.exists():
        return 0
    lines = path.read_bytes().split(b'\n')
    changed = 0
    for i, line in enumerate(lines):
        fields = line.split(b',')
        if len(fields) < 7 or fields[3] not in (b'1849', b'1850', b'1851', b'1852') or fields[5:7] != [b'120', b'120']:
            continue
        actions = re.sub(rb'\|es:[1-9]\d*(?=\||$)', b'|es:0', fields[1])
        if actions != fields[1]:
            fields[1] = actions
            lines[i] = b','.join(fields)
            changed += 1
    if changed:
        path.write_bytes(b'\n'.join(lines))
    return changed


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
def fix_eden_guards(data_dir):
    """伊甸寻根：只改任务进行中的胜利传送，保留未接任务的拦截。"""
    changed = 0
    for stage, dest in enumerate(('5576,28,88', '5576,32,88', '5582,33,87'), 6):
        path = Path(data_dir) / f'npc/eden1/init/event81_{stage}f.arg'
        if not path.exists():
            continue
        raw = path.read_bytes()
        new = re.sub(rb'(?m)(^FREE:NOWEV=81\r?\nWARP:)[^\r\n]+',
                     rb'\g<1>' + dest.encode(), raw, count=1)
        if stage == 7:
            new = new.replace('哼～～打倒我们不是代表会这样让你简单通过的！'.encode('gbk'),
                              '第二层也被你们攻破了！前面还有第三层！'.encode('gbk'))
        if new != raw:
            path.write_bytes(new)
            changed += 1
    return changed


def fix_mammoth(data_dir):
    # 0165：每站留一辆，萨姆吉尔和加加的第二辆分别移到柯奥和塔姆塔姆。
    npc = Path(data_dir) / 'npc'
    template = npc / 'chatroom/bus.template'
    create = npc / 'chatroom/bus.create'
    if not template.exists() or not create.exists():
        return 0
    changed = 0
    raw = template.read_bytes()
    if b'templatename=mammoth' not in raw:
        block = raw[raw.index(b'{'):].replace(b'templatename=bus', b'templatename=mammoth').replace(b'functionset=Bus', b'functionset=Mammoth')
        template.write_bytes(raw + b'\n' + block)
        changed += 1
    raw = create.read_bytes()
    new = raw.replace(b'enemy=bus|', b'enemy=mammoth|')
    for old, dest in [(b'631,485', b'464,628'), (b'566,389', b'424,101')]:
        new = new.replace(old, dest)
    if new != raw:
        create.write_bytes(new)
        changed += 1
    # 萨村原始文件把 2403 写成了 403，统一六个站的禁带物品。
    arg = npc / 'chatroom/bus.arg'
    if arg.exists():
        raw = arg.read_bytes()
        new = raw.replace(b'denieditem:2402,403,2404,', b'denieditem:2402,2403,2404,')
        if new != raw:
            arg.write_bytes(new)
            changed += 1
    for station in ('100_635_487', '100_114_658', '100_469_629', '200_568_382', '200_307_600', '200_426_98'):
        path = npc / 'genout' / ('signb_' + station)
        text = '请队长点长毛象公车，选择目的地。\\n车费按人数计算，由队长支付。\\n确认后全队直接到站，不用等车。\n'.encode('gbk')
        if path.exists() and path.read_bytes() != text:
            path.write_bytes(text)
            changed += 1
    return changed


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
# 改成：189 做完以后，交一只任意等级的某种人龙，换同种的醒龙，每种一次（事件结束标记 196~199、201，扫过全部 NPC 数据没人用）。
# 第一次随机给的那只没记标记，所以那一种还会再问一次，玩家答「否」就行。新块要插在「189完成」那块前面（按顺序匹配）。
XL_MARK = '#### 12-17 单机：醒龙五只都能换'
XL_PETS = [('利则诺顿', 91, 5156, 196), ('扬奇洛斯', 92, 5157, 197), ('邦奇诺', 94, 5158, 198), ('布鲁顿', 95, 5159, 199), ('邦浦洛斯', 93, 5160, 201)]


def fix_xinglong_all(data_dir):
    path = os.path.join(data_dir, 'npc/my/2d/shouhu.arg')
    if not os.path.exists(path):
        return 0
    txt = open(path, 'rb').read().decode('gbk')
    original = txt
    txt = (txt.replace('PET=77-', 'PET>0-').replace('这只 77 级的', '这只')
           .replace('５色７７级人龙', '五色人龙各一只')
           .replace('。。让我看看！确实都是77级的！呵呵', '交出研究报告和五色人龙各一只，换一只随机醒龙吗？会先收你身上的，再收在队伙伴的。')
           .replace('帮我找５色人龙来吧！不过等级不能超过７７级噢！！', '请带五色人龙各一只，等级不限。在队伙伴也可以帮你带。'))
    if XL_MARK in txt:
        if txt == original:
            return 0
        Path(path).write_bytes(txt.encode('gbk'))
        return 1
    nl = '\r\n' if '\r\n' in txt else '\n'
    i = txt.index('####189完成####')
    add = [XL_MARK + ' ####']
    for name, base, pet, flag in XL_PETS:
        add += [f'#### 12-17 单机：换醒龙{name} ####', 'EventNo:-1', 'TYPE:ACCEPT',
                f'EVENT:LV>79&TRANS>4&ENDEV=184&ENDEV=189&ENDEV!={flag}&PET>0-{base}',
                f'AcceptMsg:醒龙家族一共有五支。队伍中的这只{name}，要换成醒龙的{name}吗？',
                f'ThanksMsg:拿去吧，好好对待醒龙{name}！', f'GetPet:{pet}', f'DelPet:PET>0-{base}*1',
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

def fix_stone_pets(data_dir):
    """四圣石专属赠宠直接达标。队长照常收宠，材料由部队提供。"""
    root = Path(data_dir) / 'npc/poru'
    enemies = Path(data_dir) / 'enemy1.txt'
    if not root.is_dir() or not enemies.exists():
        return 0
    changed = 0
    for event, team, giver, hint, enemy, template, level, pet, material, npc in [
        (55, 'team01', 'mary04', 'mary14', 1483, 720, 30, '鲁乌', 2474, '小队长'),
        (56, 'team02', 'mary06', 'mary16', 1481, 719, 30, '迪欧', 2478, '小队长'),
        (57, 'team03', 'mary05', 'mary15', 1482, 721, 33, '加美', 2432, '训练师'),
    ]:
        # 只匹配这三个 GetPet 专用编号及其原模板，保留野外同名宠物。
        raw = enemies.read_bytes()
        key = f',{enemy},{template},1,1,'.encode()
        updated = raw.replace(key, f',{enemy},{template},{level},{level},'.encode())
        if updated != raw:
            enemies.write_bytes(updated)
            changed += 1
        for name in (team, giver, hint):
            path = root / name
            if not path.exists():
                continue
            raw = path.read_bytes()
            text = raw.decode('gbk')
            if name == hint:
                # 萨姆吉尔原提示还检查了旧版的宠物和材料编号。
                text = re.sub(rf'(?m)^EVENT:NOWEV=64&NOWEV={event}&PET=.*$',
                              f'EVENT:NOWEV=64&NOWEV={event}&PET={level}-{template}', text)
                text = re.sub(rf'(?m)^EVENT:NOWEV=64&NOWEV={event}&ITEM!=.*\nNomalWindowMsg:.*$',
                              f'EVENT:NOWEV=64&NOWEV={event}&PET<{level}-{template}\nNomalWindowMsg:材料已经备好了，带上达标的{pet}找队长吧！', text)
            else:
                text = text.replace(f'&ITEM={material}', '')
                text = re.sub(rf'(?m)^DelItem:{material}\r?\n', '', text)
                if name == team:
                    text = re.sub(r'(?m)^ThanksMsg:.*(?:鉴定书|采伐许可证|仙人钓竿).*$',
                                  f'ThanksMsg:去找{npc}领一只{level}级的{pet}，带回来交给我。材料已经备好了！', text)
                    text = re.sub(r'(?m)^AcceptMsg:.*采伐许可证.*$', 'AcceptMsg:迪欧已经准备好了，交给我吧！', text)
                else:
                    text = re.sub(r'(?m)^ThanksMsg:.*$', f'ThanksMsg:这是{level}级的{pet}，直接带去交给队长吧！', text)
                    text = re.sub(r'(?m)^NomalWindowMsg:.*(?:鉴定书|采伐许可证|仙人钓竿).*$',
                                  f'NomalWindowMsg:材料已备好，带{level}级的{pet}去找队长吧！', text)
            if text.encode('gbk') != raw:
                path.write_bytes(text.encode('gbk'))
                changed += 1
    return changed


def fix_blessing_receipts(data_dir):
    """208~212 对应五块勾玉，随人物转生清空。只在真实交付后记账。"""
    path = Path(data_dir) / 'npc/poru/girl'
    if not path.exists():
        return 0
    original = path.read_bytes()
    blocks = original.split(b'EventEnd')
    for i, block in enumerate(blocks):
        if b'GetItem:' not in block or b'18543' not in block or b'EndSetFlg:' in block:
            continue
        delivered = re.search(rb'(?m)^DelItem:([0-9,]+)', block)
        if delivered:
            flags = [str(n + 208).encode() for n in range(5) if str(n + 18538).encode() in delivered[1].split(b',')]
            if flags:
                blocks[i] = block.replace(b'GetItem:', b'EndSetFlg:' + b','.join(flags) + b'\nGetItem:')
    updated = b'EventEnd'.join(blocks)
    if updated == original:
        return 0
    path.write_bytes(updated)
    return 1


def fix_samugiru_jade(data_dir):
    """救孙女期间默认备齐补品，沿用原来的五次确认和勾玉顺序。"""
    path = Path(data_dir) / 'npc/poru/samugiru'
    if not path.exists():
        return 0
    original = path.read_bytes()
    blocks = original.decode('gbk').split('EventEnd')
    for i, gift in enumerate((1501, 1512, 12667, 12507, 12849)):
        jade = 18538 + i
        block = blocks[i + 1]  # 第一段是已经领齐时的对话
        if f'DelItem:{gift}*1' not in block or f'GetItem:{jade}' not in block:
            continue
        previous = f'&ITEM={jade - 1}' if i else ''
        part = '一二三四五'[i]
        block = re.sub(r'^EVENT:.*$', f'EVENT:NOWEV=63{previous}&ITEM!={jade}', block, flags=re.M)
        block = re.sub(r'^(AcceptMsg|NoStopMsg):.*$', rf'\1:补品已备好，要领取第{part}块勾玉吗？', block, flags=re.M)
        tip = '再和我说话就能领下一块。' if i < 4 else '五块都收好了，再去找龙王吧！'
        block = re.sub(r'^ThanksMsg:.*$', f'ThanksMsg:谢谢你的帮助！这是第{part}块勾玉。{tip}', block, flags=re.M)
        blocks[i + 1] = block.replace(f'DelItem:{gift}*1', '')
    updated = 'EventEnd'.join(blocks).encode('gbk')
    if updated == original:
        return 0
    path.write_bytes(updated)
    return 1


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


def add_recycler(data_dir):
    """萨村神社旁只收常规商店可出售的装备、肉、药品和材料。"""
    folder = Path(data_dir) / 'npc'
    if not folder.is_dir():
        return 0
    folder = folder / 'recycler'
    folder.mkdir(exist_ok=True)
    create = """NPCCREATE
{
floorid=1000
borncorner=65,92,65,92
time=0
createnum=1
dir=6
ignoreinvincible=1
graphicname=16207
name=回收商人
enemy=npcgen_limitshop|file:recycler/buyer.arg
}
"""
    arg = f"""LIMITSHOP
RECYCLER
sell_rate:0.3
main_msg:回收常用装备、肉、药品和材料。
sell_main:选好要卖的物品，确认价格和数量。
stone_msg:你的金额已满。
realy_msg:确定出售吗？
LimitItemType:OFFENCE,DEFENCE,ACCESSORY
LimitItemNo:{MEAT_IDS},1500-1550,11800-12213
"""
    changed = 0
    for name, text in [('buyer.arg', arg), ('buyer.create', create)]:
        path = folder / name
        data = text.encode('gbk')
        if not path.exists() or path.read_bytes() != data:
            path.write_bytes(data)
            changed += 1
    return changed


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
             2548: 19305, 2549: 19306, 2550: 19307, 2551: 19308,
             # 卡罗的回忆：四层神圣怪各掉一段咒语，保留上一段触发下一层的条件。
             1879: 20192, 1880: 20193, 1881: 20194, 1882: 20195}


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
