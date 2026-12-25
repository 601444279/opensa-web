"""校验原表到运行表的数值修订、重复开服、无关记录与玩家特调。"""
from pathlib import Path
import shutil
import tempfile
import unittest

import numeric_claims


class NumericClaimsTest(unittest.TestCase):
    def test_tables(self):
        source = Path(__file__).resolve().parents[2] / 'data/orig/server/gmsv/data'
        with tempfile.TemporaryDirectory() as directory:
            data = Path(directory)
            files = ['magic.txt','petskill2.txt','itemset6.txt']
            for name in files:
                shutil.copyfile(source / name, data / name)
            numeric_claims.apply(data)
            before = [(data / name).read_bytes() for name in files]
            numeric_claims.apply(data)
            self.assertEqual(before, [(data / name).read_bytes() for name in files])

            def rows(table, key):
                lines = (data / table).read_text('gb18030', errors='replace').splitlines()
                return {int(r[key]):r for line in lines if not line.startswith('#')
                        for r in [line.split(',')] if len(r)>key and r[key].isdigit()}

            magic = rows('magic.txt',4)
            pet = rows('petskill2.txt',6)
            item = rows('itemset6.txt',16)
            for k in (23,26,27,28,29,30,31):
                self.assertIn('回复 ' + magic[k][3] + ' ', magic[k][1])
            self.assertEqual(magic[59][6],'1')
            self.assertEqual([magic[k][3] for k in (255,465,466,468)],
                             ['吸  turn 3','乱 turn 6 成 60','醉 turn 9 成 90','虚 turn 6 成 80'])
            self.assertEqual([pet[k][3] for k in (50,51)],['攻%+25 防%-35','攻%+45 防%-55'])
            self.assertEqual([pet[k][3].split('|')[5] for k in (664,668,669)],
                             ['攻%-15','攻%-12','攻%-22'])
            self.assertEqual([pet[k][8] for k in (790,791,792,854,855,856)],['2']*6)
            self.assertEqual([item[k][3] for k in (12731,12792,12884)],['毒  turn 5 成 60','体50','体20'])
            for k in range(13103,13109):
                self.assertEqual(item[k][10],'ITEM_useRecovery')
            magic[255][3]='吸  turn 7'
            numeric_claims.magic(magic)
            self.assertEqual(magic[255][3],'吸  turn 7')


if __name__ == '__main__':
    unittest.main()
