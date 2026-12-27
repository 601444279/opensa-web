"""只读素材对比目录：不修改游戏的画质、图集或存档。"""
from pathlib import Path
from typing import Any

CATEGORY_LABELS = {"pets": "宠物", "characters": "人物", "npc": "NPC", "items": "道具"}


def sprite_bmps(spr):
    """造型的全部动作、方向及静态图的唯一 BMP 编号。"""
    if not spr:
        return ()
    out = set()
    if spr.get("still"):
        out.add(spr["still"]["bmp"])
    for directions in spr.get("actions", {}).values():
        for anim in directions.values():
            out.update(f["bmp"] for f in anim["frames"])
    return tuple(sorted(out))


def read_hd_layers(layers):
    """与素材服务的有效图层顺序相同；只返回名字和数字 PNG 编号。"""
    names, bmps = [], set()
    for name, path in layers:
        try:
            found = {int(p.stem) for p in path.iterdir()
                     if p.suffix == ".png" and p.stem.isascii() and p.stem.isdigit()
                     and p.name == f"{int(p.stem)}.png" and p.is_file()}
        except OSError:
            continue
        if found:
            names.append(name)
            bmps.update(found)
    return names, bmps


CHARACTER_NAMES = (
    "豆丁", "赛亚人", "辫子男孩", "酷哥", "熊皮男", "大个",
    "豆丁妹", "熊皮妹", "帽子妹", "短发妹", "手套女", "辣妹",
)


def _add_catalog_entry(
    target: dict[int, dict[str, Any]], sprite: int, name: str,
) -> None:
    if sprite <= 0:
        return
    entry = target.get(sprite)
    if entry is None:
        entry = {"sprite": sprite, "name": name or f"造型 {sprite}", "names": []}
        target[sprite] = entry
    clean = name.strip()
    if clean and clean not in entry["names"]:
        entry["names"].append(clean)
        if entry["name"].startswith("造型 "):
            entry["name"] = clean


def _pet_catalog_entries(pets) -> list[dict[str, Any]]:
    target: dict[int, dict[str, Any]] = {}
    for pet in pets:
        _add_catalog_entry(target, int(pet.get("gfx") or 0), str(pet.get("name") or ""))
    return list(target.values())


def _character_catalog_entries() -> list[dict[str, Any]]:
    target: dict[int, dict[str, Any]] = {}
    for who, name in enumerate(CHARACTER_NAMES):
        for color in range(4):
            sprite = 100000 + who * 20 + color * 5
            _add_catalog_entry(target, sprite, f"{name} · 配色 {color + 1}")
    return list(target.values())


def _npc_catalog_entries(server_data: Path, gmsv_dir: Path) -> list[dict[str, Any]]:
    target: dict[int, dict[str, Any]] = {}
    npc_root = gmsv_dir / "data" / "npc"
    if not npc_root.is_dir():
        npc_root = server_data / "npc"
    if npc_root.is_dir():
        for path in sorted(npc_root.rglob("*.create")):
            try:
                text = path.read_bytes().decode("gbk", "replace")
            except OSError:
                continue
            fields: dict[str, str] = {}
            in_block = False
            for line in text.splitlines():
                stripped = line.strip()
                if stripped == "{":
                    fields = {}
                    in_block = True
                elif stripped == "}":
                    if in_block and fields.get("graphicname", "").isdigit():
                        _add_catalog_entry(
                            target, int(fields["graphicname"]), fields.get("name", ""),
                        )
                    in_block = False
                elif in_block and "=" in stripped and not stripped.startswith("#"):
                    key, value = stripped.split("=", 1)
                    fields[key.strip()] = value.strip()
    return list(target.values())


def _item_catalog_entries(server_data: Path, gmsv_dir: Path) -> list[dict[str, Any]]:
    target: dict[int, dict[str, Any]] = {}
    candidates = (gmsv_dir / "data" / "itemset6.txt", server_data / "itemset6.txt")
    path = next((candidate for candidate in candidates if candidate.is_file()), None)
    if path is None:
        return []
    try:
        lines = path.read_bytes().decode("gbk", "replace").splitlines()
    except OSError:
        return []
    for line in lines:
        cells = line.split(",")
        if line.lstrip().startswith("#") or len(cells) <= 17:
            continue
        image = cells[17].strip()
        if not image.lstrip("-").isdigit() or int(image) <= 0:
            continue
        _add_catalog_entry(target, int(image), cells[0])
    return list(target.values())



def build_catalog(pets, server_data, gmsv_dir, get_bmps, layers):
    names, hd_bmps = read_hd_layers(layers)
    entries = {
        "pets": _pet_catalog_entries(pets),
        "characters": _character_catalog_entries(),
        "npc": _npc_catalog_entries(server_data, gmsv_dir),
        "items": _item_catalog_entries(server_data, gmsv_dir),
    }
    categories = []
    for category, label in CATEGORY_LABELS.items():
        items = []
        for entry in entries[category]:
            sprite = entry["sprite"]
            bmps = set(get_bmps(sprite))
            hd = len(bmps & hd_bmps)
            record = {"id": str(sprite), "sprite": sprite, "name": entry["name"],
                      "hasHd": hd > 0,
                      "coverage": {"total": len(bmps), "hd": hd, "missing": len(bmps) - hd}}
            if len(entry["names"]) > 1:
                record["aliases"] = entry["names"]
            items.append(record)
        categories.append({"id": category, "label": label, "items": items})
    return {"version": 1, "hdPack": {"available": bool(names), "layers": names},
            "categories": categories}
