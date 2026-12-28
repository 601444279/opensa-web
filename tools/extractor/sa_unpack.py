#!/usr/bin/env python3
"""
StoneAge 8.0 原版资源解包器
支持解析:
- pal/Palet_*.sap (256色调色板)
- adrn_138.bin + real_138.bin (RLE 压缩位图 -> RGBA PNG)
- spradrn_116.bin + spr_116.bin (角色/宠物 8方向动作序列)
- map/*.dat (等距地图文件)
"""

import json
import os
import struct
from pathlib import Path
from typing import Dict, List, Optional, Tuple
from PIL import Image

# StoneAge 固定系统前16色与后16色 (Windows 256色标准 + SA 调色板约定)
# 索引 0 为透明色
# 调色板照原版客户端 system/directdraw.cpp 的 InitPalette（8.0 的 sa_8002.exe 里是同一组色）：
#   0~9 Windows 系统色，10~15“新系统色”，16~239 读 PALET_x.SAP 的前 224 色，240~245 六个棕色（影子用的 245 是深棕），
#   246~255 系统色；168 号强制黑。.sap 文件 708 字节 = 236 色，但原版只读前 224 个，后 12 个是垃圾（245 读出来是粉红）。
SYS_PAL_HEAD = [
    (0, 0, 0),
    (128, 0, 0),
    (0, 128, 0),
    (128, 128, 0),
    (0, 0, 128),
    (128, 0, 128),
    (0, 128, 128),
    (192, 192, 192),
    (192, 220, 192),
    (166, 202, 240),
    (0xDE, 0x00, 0x00),
    (0xFF, 0x5F, 0x00),
    (0xFF, 0xFF, 0xA0),
    (0x00, 0x5F, 0xD2),
    (0x50, 0xD2, 0xFF),
    (0x28, 0xE1, 0x28),
]

SYS_PAL_TAIL = [
    (0xF5, 0xC3, 0x96),
    (0xE1, 0xA0, 0x5F),
    (0xC3, 0x7D, 0x46),
    (0x9B, 0x55, 0x1E),
    (0x46, 0x41, 0x37),
    (0x28, 0x23, 0x1E),
    (255, 251, 240),
    (160, 160, 164),
    (128, 128, 128),
    (255, 0, 0),
    (0, 255, 0),
    (255, 255, 0),
    (0, 0, 255),
    (255, 0, 255),
    (0, 255, 255),
    (255, 255, 255),
]


def load_palette(sap_path: str) -> List[Tuple[int, int, int, int]]:
    """加载 StoneAge .sap 调色板：只读前 224 个 BGR 填 16..239，其余用原版固定色（见上面 SYS_PAL_HEAD/TAIL 的说明）"""
    raw = Path(sap_path).read_bytes()
    pal: List[Tuple[int, int, int, int]] = [(0, 0, 0, 0)] * 256
    for i in range(16):
        r, g, b = SYS_PAL_HEAD[i]
        pal[i] = (r, g, b, 255)
    for i in range(16):
        r, g, b = SYS_PAL_TAIL[i]
        pal[240 + i] = (r, g, b, 255)
    for i in range(min(len(raw) // 3, 224)):
        b, g, r = raw[i * 3], raw[i * 3 + 1], raw[i * 3 + 2]
        pal[16 + i] = (r, g, b, 255)
    pal[168] = (0, 0, 0, 255)   # 原版 InitPalette：不在转生特效里时 168 号强制黑
    pal[0] = (0, 0, 0, 0)       # 0 号永远透明
    return pal


def decode_rle(data: bytes, expected_len: int) -> bytearray:
    """解码 StoneAge real_*.bin 的 RLE 字节流"""
    out = bytearray()
    i = 0
    n = len(data)
    while i < n and len(out) < expected_len:
        head = data[i]
        i += 1
        if (head & 0x80) == 0:
            # 原始像素拷贝
            mode = head & 0xF0
            if mode == 0x00:
                cnt = head
            elif mode == 0x10:
                cnt = ((head & 0x0F) << 8) | data[i]
                i += 1
            elif mode == 0x20:
                cnt = ((head & 0x0F) << 16) | (data[i] << 8) | data[i + 1]
                i += 2
            else:
                # 兜底: 0x00..0x7F 某些版本用 bit6 区分
                if (head & 0x40) == 0:
                    cnt = head & 0x3F
                else:
                    cnt = ((head & 0x3F) << 8) | data[i]
                    i += 1
            out.extend(data[i : i + cnt])
            i += cnt
        else:
            # 重复填充
            mode = head & 0xF0
            if mode == 0x80:
                cnt = head & 0x0F
                val = data[i]
                i += 1
            elif mode == 0x90:
                val = data[i]
                cnt = ((head & 0x0F) << 8) | data[i + 1]
                i += 2
            elif mode == 0xA0:
                val = data[i]
                cnt = ((head & 0x0F) << 16) | (data[i + 1] << 8) | data[i + 2]
                i += 3
            elif mode == 0xC0:
                cnt = head & 0x0F
                val = 0
            elif mode == 0xD0:
                cnt = ((head & 0x0F) << 8) | data[i]
                i += 1
                val = 0
            elif mode == 0xE0:
                cnt = ((head & 0x0F) << 16) | (data[i] << 8) | data[i + 1]
                i += 2
                val = 0
            else:
                break
            out.extend(bytes([val]) * cnt)
    if len(out) < expected_len:
        out.extend(bytes(expected_len - len(out)))
    return out[:expected_len]


# 旧安装的扩展包仍可能带这些造型。四段位图只被这些造型使用，不含地图和骑乘帧。
REMOVED_SPRITES = {*range(104462, 104466), 104598, 104599, 104600, 104609, *range(104756, 104760)}
REMOVED_BITMAPS = {*range(578178, 579346), *range(618657, 619345),
                   *range(621385, 621721), *range(676769, 677697)}


class StoneAgeArchive:
    def __init__(self, client_data_dir: str, pal_name: str = "PALET_1.SAP"):
        self.data_dir = Path(client_data_dir)
        self.palette = load_palette(str(self.data_dir / "pal" / pal_name))
        self.adrn_map: Dict[int, Tuple[int, int, int, int, int, int, int, int, int]] = {}
        self.map_no_to_bmp: Dict[int, int] = {}
        self.real_path = self.data_dir / "real_138.bin"
        self.spr_path = self.data_dir / "spr_116.bin"
        self.spr_index: Dict[int, Tuple[int, int]] = {}
        # 扩展包里的图和造型各自在自己的 real_N / spr_N 里（编号 -> 文件），基础包的不记，用上面两个
        self.bmp_real: Dict[int, Path] = {}
        self._invalid_width = {}
        self._checked_sprites = set()
        self.spr_file: Dict[int, Path] = {}
        self.adrn_files: List[Path] = [self.data_dir / "adrn_138.bin"]
        self._load_adrn(self.data_dir / "adrn_138.bin")
        self._load_spradrn(self.data_dir / "spradrn_116.bin")
        # 8.0 客户端的扩展包 data/sbin/{adrn,real,spr,spradrn}_1~13.bin：后加的宠物、NPC、装备图
        # （图号 397360 起、造型 104001 起，和基础包不重叠）。不读的话这些 NPC 只有名字没有身子
        sbin = self.data_dir / "sbin"
        for n in range(1, 100):
            adrn, real = sbin / f"adrn_{n}.bin", sbin / f"real_{n}.bin"
            if adrn.exists() and real.exists():
                self._load_adrn(adrn, real)
                self.adrn_files.append(adrn)
            spradrn, spr = sbin / f"spradrn_{n}.bin", sbin / f"spr_{n}.bin"
            if spradrn.exists() and spr.exists():
                self._load_spradrn(spradrn, spr)

    def _load_adrn(self, path: Path, real: Optional[Path] = None):
        raw = path.read_bytes()
        for off in range(0, len(raw), 80):
            rec = raw[off : off + 80]
            if len(rec) < 80:
                break
            bmp_no, addr, size, ox, oy, w, h, east, south = struct.unpack_from(
                "<IIIiiiiBB", rec, 0
            )
            (map_no,) = struct.unpack_from("<I", rec, 76)
            if bmp_no in REMOVED_BITMAPS:
                continue
            if w <= 0 and h > 0 and size > 16:
                self._invalid_width.setdefault(bmp_no, (real or self.real_path, (addr, size, ox, oy, w, h, east, south, map_no)))
            if w > 0 and h > 0 and size > 0:
                if real is not None:
                    if bmp_no in self.adrn_map:   # 和先读的包撞号：先读的为准
                        continue
                    self.bmp_real[bmp_no] = real
                self.adrn_map[bmp_no] = (addr, size, ox, oy, w, h, east, south, map_no)
                if map_no != 0 and map_no != 0xFFFF0000 and map_no not in self.map_no_to_bmp:
                    self.map_no_to_bmp[map_no] = bmp_no

    def _load_spradrn(self, path: Path, spr: Optional[Path] = None):
        raw = path.read_bytes()
        for off in range(0, len(raw), 12):
            rec = raw[off : off + 12]
            if len(rec) < 12:
                break
            spr_no, addr, anim_cnt, _unk = struct.unpack("<IIHH", rec)
            if spr_no in REMOVED_SPRITES:
                continue
            if spr is not None:
                if spr_no in self.spr_index:
                    continue
                self.spr_file[spr_no] = spr
            self.spr_index[spr_no] = (addr, anim_cnt)

    def decode_bitmap(self, bmp_no: int) -> Optional[Tuple[Image.Image, dict]]:
        info = self.adrn_map.get(bmp_no)
        if not info:
            return None
        addr, size, ox, oy, w, h, east, south, map_no = info
        with open(self.bmp_real.get(bmp_no, self.real_path), "rb") as f:
            f.seek(addr)
            chunk = f.read(size)
        if len(chunk) < 16 or chunk[:2] != b"RD":
            return None
        comp_flag = chunk[2]
        rw, rh, rsize = struct.unpack_from("<III", chunk, 4)
        payload = chunk[16:]
        if comp_flag & 1:
            pixels = decode_rle(payload, rw * rh)
        else:
            pixels = payload[: rw * rh]
        # StoneAge 位图是从下到上存储的 (BMP bottom-up)
        img = Image.new("RGBA", (rw, rh))
        rgba = bytearray(rw * rh * 4)
        pal = self.palette
        for y in range(rh):
            src_row = (rh - 1 - y) * rw
            dst_row = y * rw * 4
            for x in range(rw):
                c = pal[pixels[src_row + x]]
                idx = dst_row + x * 4
                rgba[idx] = c[0]
                rgba[idx + 1] = c[1]
                rgba[idx + 2] = c[2]
                rgba[idx + 3] = c[3]
        img.frombytes(bytes(rgba))
        meta = {
            "bmpNo": bmp_no,
            "width": rw,
            "height": rh,
            "xOffset": ox,
            "yOffset": oy,
            "east": east,
            "south": south,
            "mapNo": map_no,
        }
        return img, meta

    def get_sprite_anims(self, spr_no: int) -> List[dict]:
        """解析 spr_116.bin 中指定 sprNo 的所有方向与动作帧"""
        entry = self.spr_index.get(spr_no)
        if not entry:
            return []
        addr, anim_cnt = entry
        anims = []
        with open(self.spr_file.get(spr_no, self.spr_path), "rb") as f:
            f.seek(addr)
            for _ in range(anim_cnt):
                hdr = f.read(12)
                if len(hdr) < 12:
                    break
                direction, action, anim_time, frame_cnt = struct.unpack("<HHII", hdr)
                frames = []
                for _ in range(frame_cnt):
                    frec = f.read(10)
                    if len(frec) < 10:
                        break
                    bmp_no, fx, fy, snd = struct.unpack("<IhhH", frec)
                    # snd：原版 FRAMELIST.SoundNo，<10000 是这一帧放的音效，≥10000 是“这一帧打中”（10100 起是连击），战斗演出要用
                    frames.append({"bmpNo": bmp_no, "dx": fx, "dy": fy, "snd": snd})
                anims.append(
                    {
                        "dir": direction,
                        "action": action,
                        "time": anim_time,
                        "frames": frames,
                    }
                )
        if spr_no not in self._checked_sprites:
            self._check_frame_widths(anims)
            self._checked_sprites.add(spr_no)
        return anims

    def _check_frame_widths(self, anims):
        # 部分动作索引宽度被减去若干倍高度，既会漏帧也会压扁正宽帧。
        # 只读当前造型引用的 RD 头，核对长度和高度后按实际像素宽度显示。
        from contextlib import ExitStack
        with ExitStack() as stack:
            files = {}
            for no in sorted({f["bmpNo"] for a in anims for f in a["frames"]}):
                if no in self.adrn_map:
                    path, info = self.bmp_real.get(no, self.real_path), self.adrn_map[no]
                elif no in self._invalid_width:
                    path, info = self._invalid_width[no]
                else:
                    continue
                if path not in files:
                    files[path] = stack.enter_context(path.open("rb"))
                f = files[path]
                f.seek(info[0])
                head = f.read(16)
                if len(head) != 16 or head[:2] != b"RD":
                    continue
                w, h, size = struct.unpack_from("<III", head, 4)
                if size == info[1] and h == info[5] and 0 < w <= 4096 and w != info[4]:
                    self.adrn_map[no] = (*info[:4], w, *info[5:])
                    if path != self.real_path:
                        self.bmp_real[no] = path


if __name__ == "__main__":
    import sys

    client_data = str(Path(__file__).resolve().parents[2] / "data/orig/client/data")
    out_dir = Path(__file__).resolve().parents[2] / "data/unpacked_preview"
    out_dir.mkdir(parents=True, exist_ok=True)

    arc = StoneAgeArchive(client_data)
    print(f"Loaded {len(arc.adrn_map)} bitmaps, {len(arc.spr_index)} sprites")

    # 导出经典宠物: 乌力乌力 (100251), 贝鲁伊卡红虎 (100328), 贝鲁卡绿虎 (100327), 巴朵兰恩红暴 (100373)
    targets = [
        ("wuliwuli", 100251),
        ("red_tiger", 100328),
        ("green_tiger", 100327),
        ("red_rex", 100373),
    ]
    for name, spr_no in targets:
        anims = arc.get_sprite_anims(spr_no)
        print(f"Sprite {name} ({spr_no}): {len(anims)} anims")
        # 挑朝向 6 (斜右下经典战斗/正面视角) 的站立动画 (action == 0) 第一帧
        chosen = None
        for a in anims:
            if a["action"] == 0 and a["dir"] == 6 and a["frames"]:
                chosen = a
                break
        if not chosen:
            for a in anims:
                if a["action"] == 0 and a["frames"]:
                    chosen = a
                    break
        if not chosen and anims:
            chosen = anims[0]
        if chosen and chosen["frames"]:
            bmp_no = chosen["frames"][0]["bmpNo"]
            res = arc.decode_bitmap(bmp_no)
            if res:
                img, meta = res
                p = out_dir / f"{name}_orig.png"
                img.save(p)
                print(f"  Saved {p} ({meta['width']}x{meta['height']}, bmp={bmp_no})")
