import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from nav_warps import talk_edges


class TalkEdgesTest(unittest.TestCase):
    def test_dark_cave_guard_crosses_wall_on_same_map(self):
        with tempfile.TemporaryDirectory() as directory:
            npc = Path(directory)
            (npc / "door.create").write_text(
                "{\nfloorid=300\nborncorner=103,228,103,228\nenemy=npcgen_warpman|file:guard\n}"
            )
            (npc / "guard").write_text("WARP:300,105,228\nFREE:LV>79&ENDEV=39&ENDEV=40&ENDEV=42&ENDEV=46\n")
            self.assertEqual(talk_edges(npc), [[300, 103, 228, 300, 105, 228, 3, 1]])

    def test_salt_guard_only_warps_with_license(self):
        with tempfile.TemporaryDirectory() as directory:
            npc = Path(directory)
            (npc / "guard.create").write_text(
                "{\nfloorid=7109\nborncorner=24,4,24,4\nenemy=npcgen_warpman|file:guard\n}"
            )
            (npc / "guard").write_text(
                "NEWWARPMAN\nNOFREE\nFREE:LV>0\nNomalMsg:我负责管制这个盐矿的进出人员。\n"
                "WARP:30691,87,68\nOVER\nTALKEVENT1\nWARP:60100,55,69\n"
                "FREE:LV>90&ENDEV=81&ENDEV=86&ENDEV=87&ITEM=20122\nOVER\n",
                encoding="gbk",
            )
            self.assertEqual(talk_edges(npc), [[7109, 24, 4, 60100, 55, 69, 3, 1]])

    def test_dodo_guard_floor_with_trailing_comma(self):
        with tempfile.TemporaryDirectory() as directory:
            npc = Path(directory)
            (npc / "dodo.create").write_text(
                "{\nfloorid=60065,\nborncenter=74,57\nenemy=npcgen_warpman|file:guard\n}"
            )
            (npc / "guard").write_text(
                "NEWWARPMAN\nTALKEVENT1\nWARP:60069,32,38\nFREE:NOWEV=125&ITEM=1482&ITEM=2414\nOVER\n"
                "TALKEVENT6\nWARP:60066,32,38\nFREE:NOWEV=125&ITEM=2414\nOVER\n"
            )
            self.assertEqual(talk_edges(npc), [
                [60065, 74, 57, 60069, 32, 38, 3, 1],
                [60065, 74, 57, 60066, 32, 38, 3, 1],
            ])
