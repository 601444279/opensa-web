import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from gallery_catalog import build_catalog, read_hd_layers, sprite_bmps


class GalleryCatalogTests(unittest.TestCase):
    def test_unique_bmp_numbers_across_actions(self):
        self.assertEqual(sprite_bmps({
            "still": {"bmp": 4},
            "actions": {"3": {"0": {"frames": [{"bmp": 1}, {"bmp": 2}, {"bmp": 1}]},
                              "1": {"frames": [{"bmp": 2}, {"bmp": 3}]}}}
        }), (1, 2, 3, 4))
        self.assertEqual(sprite_bmps(None), ())

    def test_layers_skip_noncanonical_and_count_overlap_once(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            first, second = root / "a", root / "b"
            first.mkdir()
            second.mkdir()
            for path in [first / "1.png", first / "001.png", first / "x.png",
                         second / "1.png", second / "2.png"]:
                path.touch()
            (second / "3.png").mkdir()
            self.assertEqual(read_hd_layers([("a", first), ("b", second), ("c", root / "absent")]),
                             (["a", "b"], {1, 2}))

    def test_catalog_categories_aliases_and_coverage(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            data = root / "data"
            npc = data / "npc"
            npc.mkdir(parents=True)
            (npc / "a.create").write_bytes("{\ngraphicname=500\nname=守卫\n}\n".encode("gbk"))
            cells = [""] * 18
            cells[0], cells[17] = "道具", "100"
            (data / "itemset6.txt").write_bytes(",".join(cells).encode("gbk"))
            hd = root / "hd"
            hd.mkdir()
            (hd / "1.png").touch()
            bmps = {200: [1, 2, 2], 500: [1], 100: [3]}
            result = build_catalog(
                [{"gfx": 200, "name": "宠物"}, {"gfx": 200, "name": "别名"}],
                data, root / "missing", lambda sprite: bmps.get(sprite, []),
                [("hd", hd)])
            cats = {c["id"]: c["items"] for c in result["categories"]}
            self.assertEqual(len(cats["characters"]), 48)
            self.assertEqual(cats["pets"][0]["aliases"], ["宠物", "别名"])
            self.assertEqual(cats["pets"][0]["coverage"], {"total": 2, "hd": 1, "missing": 1})
            self.assertEqual(cats["npc"][0]["coverage"]["missing"], 0)
            self.assertFalse(cats["items"][0]["hasHd"])


if __name__ == "__main__":
    unittest.main()
