"""从当前服配置和客户端索引核对战斗资源。参数是已编译的 gmsv 路径。"""
import argparse
import re
import struct
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "game"))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("binary", type=Path)
    args = parser.parse_args()
    import asset_server as assets
    data = assets.GMSV_DIR / "data"
    binary = args.binary.read_bytes()

    def rows(table):
        lines = (data / (table + ".txt")).read_text("gbk", errors="replace").splitlines()
        return [line.strip().split(",") for line in lines if line.strip() and not line.lstrip().startswith("#")]

    tables = {k: rows(k) for k in ("magic", "profession", "petskill2", "petskill")}
    failed = False
    for name, records in tables.items():
        funcs = {r[2] for r in records}
        absent = sorted(f for f in funcs if f.encode() + b"\0" not in binary)
        print(name, len(records), "条，函数名", len(funcs), "个，二进制未找到", absent)
        failed |= bool(absent)

    lessons = set()
    for file in (data / "npc" / "sa70").rglob("*"):
        if file.is_file():
            for line in file.read_bytes().splitlines():
                if line.startswith(b"profession_skill:"):
                    lessons.update(map(int, re.findall(rb"\d+", line)))
    print("sa70 导师清单以外", [(r[4], r[0]) for r in tables["profession"] if int(r[4]) not in lessons])
    movie = (ROOT / "game/src/ui/battle_movie.ts").read_text()
    effects = {int(s) for s in re.findall(r"\b10[01]\d{3}\b", movie)}
    effects.update([25500, 35120, 35110, 27692, 26517, 27012, 101411, 101802, 101803, 101804])
    effects.update(range(100600, 100613))
    effects.update(range(101774, 101798))
    effects.update([24350, 25785, 25786, 25508, 25509, 25510])
    effects.update(range(25630, 25646))
    effects.update(range(25650, 25666))
    effects.update(range(25670, 25678))  # 回力镖由这八张原图合成
    effects.discard(100502)
    effects.update(int(x) for r in tables["profession"] for x in r[11:13] if x.isdigit() and int(x))
    effects.update(int(r[3].split("|")[0]) for r in tables["magic"] if r[2] == "MAGIC_ToCallDragon")
    attacks = list(struct.iter_unpack("<33i", (data / "attmagic.bin").read_bytes()))
    effects.update(r[0] for r in attacks if r[0] > 0)
    models = {int(x) for r in tables["petskill2"] if r[2] == "PETSKILL_BattleModel"
              for x in r[3].split("|")[6].split() if x.isdigit() and int(x)}
    mounts = {int(x) for row in rows("ride")[1:] for x in row[1:] if x.strip().isdigit() and int(x) > 0}
    pets = {row["gfx"] for row in assets._petbase()["pets"]}
    index = set(assets.ARC.spr_index)
    print("攻击魔法", len(attacks), "条")
    for name, ids in [("战斗特效", effects), ("攻击物件", models), ("骑乘", mounts), ("宠物和怪物", pets)]:
        missing, still, partial = [], [], []
        for number in sorted(ids):
            sprite = assets.spr_json(number)
            if not sprite:
                missing.append(number)
            elif sprite.get("still"):
                still.append(number)
            elif not sprite["actions"] or (name in ("骑乘", "宠物和怪物") and
                    set(sprite["actions"].get("0", {})) != set("01234567")):
                partial.append(number)
        print(name, len(ids), "个，缺号", missing, "静图", still, "动作不完整", partial)
        failed |= bool(partial or (name == "战斗特效" and missing))

    count = blanks = 0
    lost = {}
    for number in sorted(index):
        for action in assets.ARC.get_sprite_anims(number):
            for frame in action["frames"]:
                count += 1
                if frame["bmpNo"] == 0xFFFFFFFF:
                    blanks += 1
                elif frame["bmpNo"] not in assets.ARC.adrn_map:
                    lost.setdefault(number, set()).add(frame["bmpNo"])
    print(len(index), "个造型，原始帧引用", count, "缺图造型", len(lost), "缺图编号", len(set().union(*lost.values())))
    print("空帧标记", blanks, "原始缺图造型号", sorted(lost))
    for number in lost:
        sprite = assets.spr_json(number)
        for action in assets.ARC.get_sprite_anims(number):
            expected = sum(f["bmpNo"] != 0xFFFFFFFF for f in action["frames"])
            actual = sprite["actions"].get(str(action["action"]), {}).get(str(action["dir"]), {})
            if expected > len(actual.get("frames", [])):
                failed = True
                print("无法补帧", number, action["action"], action["dir"])
    return int(failed)


if __name__ == "__main__":
    sys.exit(main())
