import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from nav_warps import all_edges, quest_passages


class QuestPassagesTest(unittest.TestCase):
    def test_dragon_gate_requires_active_guard_and_script(self):
        with tempfile.TemporaryDirectory() as directory:
            npc = Path(directory)
            (npc / "genout").mkdir()
            create = npc / "genout/20800npc.create"
            script = npc / "genout/wpm_20807_11_37"
            block = "{\nfloorid=20807\nborncorner=11,37,11,37\nenemy=npcgen_warpman|file:genout/wpm_20807_11_37\n}"
            create.write_text(block)
            self.assertEqual(quest_passages(npc), [])
            script.write_text("WARP:20807,13,35\nFREE:ITEM=2457&ITEM=2458&ITEM=2459\n")
            self.assertEqual(all_edges(npc), [[20807, 11, 37, 20807, 13, 35, 3, 1]])
            create.write_text("\n".join("#" + line for line in block.splitlines()))
            self.assertEqual(all_edges(npc), [])

    def test_both_dream_entrances_land_on_day_map_after_victory(self):
        with tempfile.TemporaryDirectory() as directory:
            npc = Path(directory)
            (npc / "400").mkdir()
            blocks = []
            expected = []
            for floor in (41, 42):
                for i, x in ((1, 34), (2, 33)):
                    blocks.append(f"{{\nfloorid={floor}\nborncenter={x},41,1,1\nenemy=sb_muge{i}|file:400/sb_muge{i}.arg\n}}")
                    (npc / f"400/sb_muge{i}.arg").write_text(f"warpfl:41\nwarpx:{x}\nwarpy:39\n")
                    expected.append([floor, x, 41, 41, x, 39, 3, 1])
            (npc / "400/sb_mugen.create").write_text("\n".join(blocks))
            self.assertCountEqual(all_edges(npc), expected)

    def test_gated_teleports_and_trial_victory(self):
        with tempfile.TemporaryDirectory() as directory:
            npc = Path(directory)
            paths = [
                (40, "king/event69_9", "npcgen_warpman", "WARP:30621,25,22\nwarp_msg:地为界水为凭火为引风为信"),
                (8221, "sa70/class/mquest2", "npcgen_warpman", "WARP:0,0,0\nwarp_msg:塔希摩比奥\nWARP:8221,125,30"),
                (8219, "sa70/class/wquest6", "sb_dou", "warpfl:60312\nWARP:8216,27,23\nWARP:8219,120,85"),
                (60101, "eden3/earth/earth60101_22_5", "npcgen_warpman", "TALKEVENT1\nFREE:ITEM=19558\nWARP:60101,15,32"),
                (30017, "sa75/spirit/spirit30019_42_87.arg", "sb_dou", "warpfl:0\nWARP:30022,43,7"),
            ]
            for floor, path, kind, script in paths:
                (npc / path).parent.mkdir(parents=True, exist_ok=True)
                (npc / path).write_text(script, encoding="gbk")
                (npc / f"{floor}.create").write_text(f"{{\nfloorid={floor}\nborncenter=1,2\nenemy={kind}|file:{path}\n}}")
            self.assertCountEqual(all_edges(npc), [
                [40,1,2,30621,25,22,"地为界水为凭火为引风为信",1],
                [8221,1,2,8221,125,30,"塔希摩比奥",1],
                [8219,1,2,8216,27,23,3,1],
                [60101,1,2,60101,15,32,3,1],
                [30017,1,2,30022,43,7,3,1],
            ])
