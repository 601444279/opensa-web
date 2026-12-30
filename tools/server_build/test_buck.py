"""在本机已生成的 NPC 数据上验证通路。写入测试只用临时副本。"""
import os
import re
import shutil
import sys
import tempfile
import unittest
from pathlib import Path

import fix_data_text as fixes
import pet_access


ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'game'))
import nav_warps

DATA = Path(os.environ.get('SA_GMSV_DATA', ROOT / 'upstream/_run/gmsv/data'))


@unittest.skipUnless((DATA / 'npc').is_dir(), '请先生成运行数据')
class SideRoutes(unittest.TestCase):
    def test_buck_claim(self):
        with tempfile.TemporaryDirectory() as d:
            data = Path(d)
            for name in ('kraken88_03', 'kraken88_04', 'kraken88_06', 'kraken88_08', 'ev88_05.arg', 'ev88_07.arg'):
                path = Path('npc/eden2/kraken') / name
                (data/path).parent.mkdir(parents=True, exist_ok=True)
                shutil.copyfile(DATA/path, data/path)
            (data/'map').mkdir()
            noexit = data/'map/map_noexit.txt'
            noexit.write_bytes(b'60212 7001 41 5 0\n60211 7001 41 5 0\n')
            pet_access.buck_reward(data)
            snapshot = {p: p.read_bytes() for p in data.rglob('*') if p.is_file()}
            pet_access.buck_reward(data)
            self.assertEqual(snapshot, {p: p.read_bytes() for p in snapshot})
            self.assertEqual(noexit.read_bytes(), b'60211 7001 41 5 0\n')
            zoo = data/'npc/eden2/kraken'
            for script in ('ev88_05.arg', 'ev88_07.arg'):
                self.assertEqual((zoo/script).read_bytes().count(b'Event_Now:214'), 1)
            for script in ('kraken88_04', 'kraken88_06', 'kraken88_08'):
                s = (zoo/script).read_text(encoding='gbk')
                self.assertNotIn('NPCPOINT:', s)
                self.assertEqual(s.count('AddPet:1802'), 1)
                self.assertEqual(s.count('EvClr:214'), 1)
                self.assertLess(s.index('ENDEV=89'), s.index('AddPet:1802'))
                self.assertLess(s.index('NOWEV=89'), s.index('AddPet:1802'))
                nums = list(map(int, re.findall(r'^TALKEVENT(\d+)', s, re.M)))
                self.assertEqual(nums, list(range(1, len(nums)+1)))
            door = (zoo/'kraken88_04').read_text(encoding='gbk')
            self.assertIn('ENDEV=88&NOWEV=214', door)
            self.assertIn('NOWEV=88&NOWEV=214', door)
            mother = (zoo/'kraken88_03').read_bytes()
            self.assertLess(mother.index(b'PET>0-908'), mother.index(b'NOWEV=88&NOWEV=214'))
            self.assertLess(mother.index(b'NOWEV=88&NOWEV=214'), mother.index(b'EventNo:88'))
