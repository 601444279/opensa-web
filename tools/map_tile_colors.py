#!/usr/bin/env python3
"""
离线生成大地图/小地图的地表与物件代表色表：game/src/data/tile_colors.json。

出处：
- 原版地图图素解包：tools/extractor/sa_unpack.py（StoneAgeArchive.decode_bitmap，使用原版调色板）
- 服务端实际使用的地图：tools/server_build/map_fix.py（display，与 game/asset_server.py 一致）
- 配色目标：方向 D 暖色手绘羊皮纸风格——在原版图素真实平均色的基础上，柔和高饱和色、提亮暗部，
  使草地、森林、沙地/土路、水域、山岩、雪地层次分明且与现有石框界面协调。

用法：
  python3 tools/map_tile_colors.py
  python3 tools/map_tile_colors.py --preview /path/to/dir   # 顺便导出 100/200/300 预览图检查效果
"""
import argparse
import colorsys
import json
import os
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "tools" / "extractor"))
sys.path.insert(0, str(ROOT / "tools" / "server_build"))
from sa_unpack import StoneAgeArchive  # noqa: E402
import map_fix  # noqa: E402

CLIENT_DIR = Path(os.environ.get("SA_CLIENT_DIR", str(Path.home() / "Downloads/石器时代8.0/客户端")))
SERVER_DATA = Path(os.environ.get("SA_SERVER_DATA", str(Path.home() / "Downloads/石器时代8.0/服务端/gmsv/data")))
OUT_PATH = ROOT / "game" / "src" / "data" / "tile_colors.json"


def clamp(v: float, lo: float = 0.0, hi: float = 255.0) -> int:
    return int(round(max(lo, min(hi, v))))


def sample_rgb(img) -> tuple[int, int, int] | None:
    """取图片非透明像素的平均 RGB（忽略全透明像素）。"""
    if img.mode != "RGBA":
        img = img.convert("RGBA")
    data = img.getdata()
    rs = gs = bs = cnt = 0
    for r, g, b, a in data:
        if a >= 128:
            rs += r
            gs += g
            bs += b
            cnt += 1
    if cnt < 4:
        return None
    return (rs // cnt, gs // cnt, bs // cnt)


def grade_handdrawn(r: int, g: int, b: int) -> int:
    """
    将原始平均色调整为柔和的暖色手绘地图色（方向 D）：
    - 适度柔化过高的饱和度，融入轻微羊皮纸暖底色
    - 保留地貌区分度（海/水蓝、草地绿、森林深绿、沙地暖黄、山岩灰棕、雪地亮白）
    - 提亮极暗色，避免山体/洞窟/深海糊成纯黑
    返回 0xRRGGBB 整数。
    """
    rf, gf, bf = r / 255.0, g / 255.0, b / 255.0
    h, s, v = colorsys.rgb_to_hsv(rf, gf, bf)

    # 压低过于刺眼的饱和度，但保留足够色彩辨识度
    s = s * 0.78

    # 针对不同色相微调，贴合暖色古典手绘地图观感
    # 蓝色水域（色相约 0.50~0.70）：调成柔和古典海蓝，不要太暗也不要荧光蓝
    if 0.48 <= h <= 0.72 and s > 0.12:
        h = 0.55 + (h - 0.55) * 0.55
        s = min(0.52, max(0.24, s * 0.95))
        v = min(0.76, max(0.38, v * 0.92 + 0.12))
    # 绿色草地/树林（色相约 0.20~0.48）：偏一点暖橄榄/苔藓绿
    elif 0.19 <= h < 0.48 and s > 0.12:
        h = h - 0.025
        s = min(0.55, s * 0.92)
        v = min(0.80, max(0.28, v * 0.95 + 0.06))
    # 沙地/土路/暖棕（色相约 0.05~0.19）：保持柔和羊皮纸沙黄
    elif 0.04 <= h < 0.19 and s > 0.10:
        s = min(0.50, s * 0.88)
        v = min(0.86, max(0.30, v * 0.96 + 0.07))
    else:
        # 灰白雪地、山岩、红土等
        v = min(0.90, max(0.26, v * 0.92 + 0.08))

    nr, ng, nb = colorsys.hsv_to_rgb(h % 1.0, s, v)
    # 轻混 10% 暖米色 (#dfd2b2) 统一全图色调
    mix = 0.10
    rr = clamp((nr * 255.0) * (1 - mix) + 223 * mix)
    gg = clamp((ng * 255.0) * (1 - mix) + 210 * mix)
    bb = clamp((nb * 255.0) * (1 - mix) + 178 * mix)
    return (rr << 16) | (gg << 8) | bb


def render_preview(out_dir: Path, colors: dict[str, int], floors=(100, 200, 300, 1000)):
    """按和前端 minimap.ts 相同的混合规则渲染斜 45° 预览图，方便肉眼验收地貌配色。"""
    from PIL import Image

    out_dir.mkdir(parents=True, exist_ok=True)
    for fl in floors:
        srv = map_fix.display(SERVER_DATA, fl)
        if not srv:
            continue
        w, h, tiles, objs = srv
        img = Image.new("RGB", (w, h), (38, 58, 72))
        px = img.load()
        for y in range(h):
            row = y * w
            for x in range(w):
                t = tiles[row + x]
                o = objs[row + x]
                tc = colors.get(str(t))
                oc = colors.get(str(o))
                if tc is None and oc is None:
                    continue
                if tc is None:
                    r, g, b = (oc >> 16) & 255, (oc >> 8) & 255, oc & 255
                elif oc is None:
                    r, g, b = (tc >> 16) & 255, (tc >> 8) & 255, tc & 255
                else:
                    tr, tg, tb = (tc >> 16) & 255, (tc >> 8) & 255, tc & 255
                    or_, og, ob = (oc >> 16) & 255, (oc >> 8) & 255, oc & 255
                    # 物件叠在地表上并略压暗，突出森林/山岩/建筑层次
                    r = int((tr * 0.35 + or_ * 0.65) * 0.86)
                    g = int((tg * 0.35 + og * 0.65) * 0.86)
                    b = int((tb * 0.35 + ob * 0.65) * 0.86)
                px[x, y] = (r, g, b)
        # 旋转成游戏斜 45° 视角（x 往右上、y 往右下）
        iso_w = w + h
        iso_h = int(iso_w * 0.75)
        scale = min(900 / iso_w, 680 / iso_h)
        W, H = max(1, int(iso_w * scale)), max(1, int(iso_h * scale))
        out = Image.new("RGB", (W, H), (22, 26, 30))
        opx = out.load()
        ox = 0.0
        oy = w * scale * 0.75
        for py in range(H):
            for px_ in range(W):
                a = (px_ - ox) / scale
                b = (py - oy) / (scale * 0.75)
                gx = int((a - b) / 2)
                gy = int((a + b) / 2)
                if 0 <= gx < w and 0 <= gy < h:
                    opx[px_, py] = px[gx, gy]
        p = out_dir / f"preview_{fl}.png"
        out.save(p)
        print(f"Saved preview: {p} ({W}x{H})")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--preview", type=str, default="", help="可选：导出几张大地图预览图的目录")
    args = ap.parse_args()

    t0 = time.time()
    print("读取原版素材索引…", flush=True)
    arc = StoneAgeArchive(str(CLIENT_DIR / "data"))
    files = map_fix.floor_files(SERVER_DATA)

    used_ids: set[int] = set()
    for no in files:
        srv = map_fix.display(SERVER_DATA, no)
        if srv:
            _, _, tiles, objs = srv
            used_ids.update(tiles)
            used_ids.update(objs)
    used_ids.discard(0)
    print(f"扫描 {len(files)} 张地图，收集到 {len(used_ids)} 个图号（耗时 {time.time() - t0:.2f}s）", flush=True)

    colors: dict[str, int] = {}
    missing = 0
    for no in sorted(used_ids):
        bmp = arc.map_no_to_bmp.get(no)
        if bmp is None:
            missing += 1
            continue
        res = arc.decode_bitmap(bmp)
        if not res:
            missing += 1
            continue
        rgb = sample_rgb(res[0])
        if rgb is None:
            missing += 1
            continue
        colors[str(no)] = grade_handdrawn(*rgb)

    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(colors, separators=(",", ":")), encoding="utf-8")
    size_kb = OUT_PATH.stat().st_size / 1024
    print(f"已写入 {OUT_PATH}：{len(colors)} 条颜色（缺 {missing} 条），大小 {size_kb:.1f} KB，总耗时 {time.time() - t0:.2f}s")

    if args.preview:
        render_preview(Path(args.preview), colors)


if __name__ == "__main__":
    main()
