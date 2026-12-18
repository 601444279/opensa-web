"""从 8.0 客户端的图号表读取界面。单机新增操作用原版空白底和网页文字。"""
import io
from PIL import Image


def manifest(arc):
    entries = {}
    for g, bmp in arc.map_no_to_bmp.items():
        if g == 99 or 25000 <= g < 27000 or 28000 <= g < 31000 or 35000 <= g < 36000:
            ox, oy, w, h = arc.adrn_map[bmp][2:6]
            entries[g] = dict(w=w, h=h, ox=ox, oy=oy)
    for g in range(99100, 99108):
        entries[g] = dict(w=40, h=45, ox=-105, oy=10)
    for g in range(99110, 99117):
        w = 70 if g in (99110, 99111, 99114) else 80
        entries[g] = dict(w=w, h=16, ox=-w // 2, oy=-8)
    entries[99120] = dict(w=295, h=54, ox=-2, oy=0)
    for g in range(99121, 99145):
        entries[g] = dict(w=28, h=28, ox=0, oy=0)
    return entries


def parts(arc):
    def image(g):
        return arc.decode_bitmap(arc.map_no_to_bmp[g])[0]

    # 取原版按钮没有文字的左右两段，拼成可写字的按钮。
    def blank(g, edge):
        im = image(g)
        strip = im.crop((edge, 0, edge + 1, im.height))
        im.paste(strip.resize((im.width - 2 * edge, im.height)), (edge, 0))
        return im

    stone = Image.new('RGBA', (192, 144))
    for i in range(9):
        stone.paste(image(26001 + i), (i % 3 * 64, i // 3 * 48))
    bar = image(28553)
    short = bar.crop((0, 0, 295, 54))
    short.paste(bar.crop((bar.width - 12, 0, bar.width, 54)), (283, 0))
    images = {'99120.png': short, 'game/frame_stone.png': stone,
              'game/blank_btn.png': blank(26091, 9), 'game/blank_plank.png': blank(26150, 12)}
    for size in (32, 48, 64):
        images[f'game/cursor-{size}.png'] = image(25000).resize((size, size), Image.NEAREST)
    result = {}
    for name, im in images.items():
        buf = io.BytesIO()
        im.save(buf, 'PNG')
        result[name] = buf.getvalue()
    return result
