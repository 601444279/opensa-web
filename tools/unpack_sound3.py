#!/usr/bin/env python3
"""
按原版《石器时代 8.0》客户端 data/soundaddr_3.txt 的 offset:size:name 索引，
将 data/sound_3.bin 中的 27 个攻击魔法/魔法阵音效 (saam_01.wav ~ saam_27.wav)
精准解包到 client/public/audio/se/，并同步复制核心战斗/UI 散装经典 SE。
"""
import os
import shutil
import sys

SRC_DATA_DIR = os.environ.get("SA_CLIENT_DIR", "./client") + "/data"
DST_SE_DIR = "./audio/se"

# 根据原版客户端 sndcnf.h + oft.cpp + battlemenu.cpp 核对确认的经典 SE 文件
CLASSIC_SE_FILES = [
    "sas_17.wav",  # ID 217: 界面按钮点击 (battlemenu.cpp / menu.cpp)
    "sas_20.wav",  # ID 220: 取消 / 气力不足提示 (battlemenu.cpp)
    "sas_15.wav",  # ID 215: 胜利 / 升级凯旋音
    "sas_16.wav",  # ID 216: 捕捉收服成功 / 召唤 (oft.cpp case 60/62)
    "sad_01.wav",  # ID 250: 普通近战打击 (oft.cpp play_damage default)
    "sad_02.wav",  # ID 251: 棍/斧打击 (oft.cpp play_damage)
    "sad_03.wav",  # ID 252: 暴击 / 会心一击命中 (oft.cpp ATR_KAISHIN)
    "sad_05.wav",  # ID 254: 合击 / 爪击重创 (oft.cpp play_damage)
    "sap_05.wav",  # ID 5:   捕捉投掷 / 飞扑 (oft.cpp case 66)
    "sap_08.wav",  # ID 8:   闪避 / 挥空 (oft.cpp ATT_DODGE)
    "sap_11.wav",  # ID 11:  击飞出屏幕 (oft.cpp case 55)
    "sam_01.wav",  # ID 100: 经典精灵施法 (oft.cpp amelioration)
    "sam_03.wav",  # ID 102: 滋润回血 (oft.cpp 回血结算)
]


def unpack_sound3() -> int:
    addr_path = os.path.join(SRC_DATA_DIR, "soundaddr_3.txt")
    bin_path = os.path.join(SRC_DATA_DIR, "sound_3.bin")
    os.makedirs(DST_SE_DIR, exist_ok=True)

    with open(bin_path, "rb") as bf:
        blob = bf.read()

    count = 0
    with open(addr_path, "r", encoding="utf-8", errors="ignore") as af:
        for raw in af:
            line = raw.strip()
            if not line:
                continue
            off_s, size_s, name = line.split(":")
            off, size = int(off_s), int(size_s)
            chunk = blob[off : off + size]
            if len(chunk) != size or chunk[:4] != b"RIFF":
                raise ValueError(f"Invalid WAV chunk for {name}: off={off} size={size}")
            out_path = os.path.join(DST_SE_DIR, name)
            with open(out_path, "wb") as out:
                out.write(chunk)
            count += 1

    print(f"[OK] Unpacked {count} saam_*.wav files from sound_3.bin -> {DST_SE_DIR}")
    return count


def copy_classic_se() -> int:
    se_src = os.path.join(SRC_DATA_DIR, "se")
    copied = 0
    for name in CLASSIC_SE_FILES:
        src = os.path.join(se_src, name)
        dst = os.path.join(DST_SE_DIR, name)
        if not os.path.exists(src):
            print(f"[WARN] Missing source SE: {src}", file=sys.stderr)
            continue
        shutil.copy2(src, dst)
        copied += 1
    print(f"[OK] Copied {copied} classic SE wav files from data/se/ -> {DST_SE_DIR}")
    return copied


if __name__ == "__main__":
    unpack_sound3()
    copy_classic_se()
