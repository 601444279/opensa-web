"""170 号任务只交两轮宠。旧四宠卷轴免交宠，同样从三转起领乌力王。"""
from pathlib import Path
import re
import sys


def shorten(script):
    # 170 已交完，202 待三转，203 已兑现。204/205 为已回收旧档补签。
    def order(match):
        block = match[0]
        item = int(match[1])
        if item < 2842:
            return re.sub(r'GetRandItem:.*', 'GetRandItem:2842,2843,2844,2845,2846', block)
        if item not in (2842, 2843, 2844, 2845, 2846, 2847, 2880, 2881, 2882):
            return block
        if item >= 2847:
            delivery = f'ITEM={item}&NOWEV=170'
            take = f'DelItem:{item}'
            early_ask = '你已交完两轮，不用再交宠。要交回旧卷轴先领一张三等签，三转后再领乌力王吗？'
            ask = '你已经完成了两轮委托。把卷轴交给我，就能带乌力王回去了。'
        else:
            delivery = block.splitlines()[2].split(':', 1)[1]
            take = '\n'.join(line for line in block.splitlines() if line.startswith(('DelItem:', 'DelPet:')))
            early_ask = '两轮交完先领一张三等签，三转后回来领乌力王。要交宠吗？'
            ask = '这是最后一轮了。让我看看你带来的三只宠物吧！'
        return f"""EventNo:-1
TYPE:ACCEPT
EVENT:TRANS<3&{delivery}
AcceptMsg1:{early_ask}
ThanksMsg1:委托完成！三转后记得找我。
{take}
GetItem:29110
EndSetFlg:170,202
ItemFullMsg:请空出一个道具栏。
EventEnd

EventNo:-1
TYPE:ACCEPT
EVENT:TRANS>2&{delivery}
AcceptMsg1:{ask}
ThanksMsg1:终于找到乌力王了！以后就拜托你好好照顾它了。
{take}
GetPet:2492
EndSetFlg:170
PetFullMsg:请先空出一个宠物栏再来领乌力王。
EventEnd"""

    prefix = """EventNo:-1
TYPE:ACCEPT
EVENT:ENDEV=204&ENDEV!=205
AcceptMsg1:之前的委托已经完成，先补领一张三等签吗？
ThanksMsg1:三转后回来找我领乌力王。
GetItem:29110
EndSetFlg:205
ItemFullMsg:请空出一个道具栏。
EventEnd

EventNo:-1
TYPE:ACCEPT
EVENT:ENDEV=202&ENDEV!=203&TRANS>2
AcceptMsg1:你已经三转了，带乌力王回去吧！
ThanksMsg1:好好照顾它。
GetPet:2492
EndSetFlg:203
PetFullMsg:请先空出一个宠物栏再来领乌力王。
EventEnd

EventNo:-1
TYPE:MESSAGE
EVENT:ENDEV=202&ENDEV!=203
NomalMsg:两轮委托已完成，三转后再来领乌力王。
EventEnd

"""
    # 启动时也会读到上版已缩短的脚本。只重写尚未分转的委托，不重复插入补领窗口。
    script = script.replace('EventEndk', 'EventEnd')
    if 'EVENT:ENDEV=204&ENDEV!=205' in script:
        prefix = ''
    return prefix + re.sub(r'EventNo:-1\nTYPE:ACCEPT\nEVENT:ITEM=(\d+)&[^\n]*\n(?s:.*?)EventEnd', order, script)


def unrestricted_orders(script):
    # 同种宠的多条条件会重复匹配同一只。检查和扣宠都按总数执行。
    def combine(match):
        pets = match[0].split(match[2])
        return f'PET>0-{match[1]}*{len(pets)}'

    script = re.sub(r'PET=\d+-([13])(?:\*1)?([&,])PET=\d+-\1(?:\*1)?(?:\2PET=\d+-\1(?:\*1)?)?', combine, script)
    return script.replace('这个卷轴给你上面有写着乌力王可能的等级，找到这些等级的乌力后，请将它们带来让我检查。', '照卷轴上的种类和数量把宠物带来吧，等级不限。')


if __name__ == '__main__':
    path = Path(sys.argv[1]) / 'npc/party/piggod/piggod'
    original = path.read_text(encoding='gbk')
    updated = unrestricted_orders(shorten(original))
    items = Path(sys.argv[1]) / 'itemset6.txt'
    raw = items.read_bytes()
    def describe(match):
        count = match[1].count('、'.encode('gbk')) + 1
        return f'寻找 {count} 只'.encode('gbk') + match[2]
    fixed = re.sub('寻找 (\\d+(?:、\\d+){1,2}) 级(乌力斯坦|乌力)'.encode('gbk'), describe, raw)
    if fixed != raw:
        items.write_bytes(fixed)
    if updated != original:
        tmp = path.with_suffix('.tmp')
        tmp.write_text(updated, encoding='gbk')
        tmp.replace(path)
