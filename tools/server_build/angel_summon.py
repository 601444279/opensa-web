# 精灵召唤（12-17 老板定先做；服务端补丁 0115 开 _ANGEL_SUMMON、加 "@angel"）的运行数据修正。
# 召唤奖品被私服改过：四套勇者装备（2903~2922）成了「强化的」版本，攻防翻几倍；使者奖品月亮首饰、太阳神首饰、变身镜改过，
# 驯兽手环 19549 那行被注释掉还改成 30 倍经验。这里照官服数据（upstream/gavinlinasd-StoneAge 的 itemset6.txt，
# 抽出来存在 angel_items_official.txt，GBK）按道具号整行换回去。重复跑不会多改。
import os

HERE = os.path.dirname(os.path.abspath(__file__))


def _key(line):
    f = line.rstrip(b'\r\n').split(b',')
    for k in (14, 15, 16):
        if len(f) > k + 1 and f[k].strip().isdigit() and f[k + 1].strip().isdigit():
            return int(f[k])
    return None


def main(data_dir):
    official = {}
    for l in open(os.path.join(HERE, 'angel_items_official.txt'), 'rb'):
        if l.strip():
            official[_key(l)] = l.rstrip(b'\r\n')
    path = os.path.join(data_dir, 'itemset6.txt')
    if not os.path.exists(path):
        return 0
    lines = open(path, 'rb').read().split(b'\n')
    n = 0
    for i, l in enumerate(lines):
        k = _key(l)
        if k not in official and k not in (18546, 18547):
            continue
        new = official.get(k, l.rstrip(b'\r')) + (b'\r' if l.endswith(b'\r') else b'')
        if k in (18546, 18547, 18548, 20128):
            fields = new.split(b',')
            fields[2] = ('随身携带可开关不遇敌' if k == 20128 else '装备后可开关不遇敌').encode('gbk')
            new = b','.join(fields)
        if new != l:
            lines[i] = new
            n += 1
    if n:
        open(path, 'wb').write(b'\n'.join(lines))
    print(f'精灵召唤奖品照官服改回：{n} 行')
    return n


if __name__ == '__main__':
    import sys
    main(sys.argv[1] if len(sys.argv) > 1 else 'upstream/_run/gmsv/data')
