"""用原包验证装备过滤、旧存档位和十三精灵印两个交付分支。"""
from pathlib import Path
import shutil
import tempfile
import unittest

from compare_official import FORCE_ITEMS
from fix_data_text import fix_spirit_seal_rewards
from official_gifts import POINT_GEAR
from remove_private import drop_items


class EquipmentCleanup(unittest.TestCase):
    def test_filter_and_rewards(self):
        here = Path(__file__).resolve().parent
        source = here.parents[1] / 'data/orig/server/gmsv/data'
        removed = {int(s.split()[1]) for s in (here/'私服道具清单.txt').read_text().splitlines()
                   if s.startswith('item ')}
        self.assertTrue({1979, 2858, 2964, 2965, 2966, 20763, 20920, 21015, 21128,
                         *range(21228, 21308)} <= removed & FORCE_ITEMS.keys())
        self.assertEqual(POINT_GEAR[34:36], (None, 10076))
        self.assertTrue(removed.isdisjoint(POINT_GEAR))
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp)
            npc = Path('npc/my/ruieryasi')
            (data/npc).mkdir(parents=True)
            for rel in ['itemset6.txt', 'enemy1.txt', npc/'sp.arg', npc/'mother.arg', npc/'nitixisi.arg']:
                shutil.copyfile(source/rel, data/rel)
            drop_items(data, removed, lambda rel: (source/rel).read_bytes())
            fix_spirit_seal_rewards(data)
            before = (data/'itemset6.txt').read_bytes()
            fix_spirit_seal_rewards(data)
            self.assertEqual(before, (data/'itemset6.txt').read_bytes())
            rows = {int(c[16]): c for line in before.splitlines() if not line.startswith(b'#')
                    and len(c := line.split(b',')) > 50 and c[16].isdigit()}
            self.assertTrue(removed.isdisjoint(rows))
            self.assertTrue({2119, 2123, 2326, 2349, 2968, 18091} <= rows.keys())
            for person, iid, col in [('nitixisi', 29114, 43), ('mother', 29115, 45)]:
                arg = (data/npc/(person+'.arg')).read_bytes()
                self.assertIn(f'GetItem:{iid}*1'.encode(), arg)
                self.assertNotIn(b'GetRandItem:2964', arg)
                row = rows[iid]
                self.assertEqual(row[col:col+2], [b'40', b'40'])
                self.assertEqual(row[49:51], [b'5', b'5'])
                self.assertEqual(row[78:80], [b'0', b'0'])
            self.assertIn(b'GetItem:2968*1', (data/npc/'sp.arg').read_bytes())


if __name__ == '__main__':
    unittest.main()
