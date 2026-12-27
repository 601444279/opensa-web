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
            for k in range(2451,2456):
                self.assertIn(' turn ', item[k][3])
            self.assertEqual(item[18560][10], 'ITEM_useRecovery')
            self.assertEqual(item[13000][20], '2')
            self.assertEqual(item[2884][19], '16')
            item.pop(2901,None)
            numeric_claims.items(item)
            self.assertEqual(item[20712][3],'4|20713|20714|20715|20716')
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
            self.assertEqual(len(numeric_claims._PET_MEMOS), 16)
            for k, (arg, _, memo) in numeric_claims._PET_MEMOS.items():
                self.assertEqual((pet[k][3],pet[k][1]), (arg,memo))
                self.assertLess(len(memo.encode('gbk')),128)
            for k in range(21151,21157):
                self.assertEqual(item[k][21],'2')
                self.assertEqual(item[k][3],'气30体200' if k<21153 else '气20体160')
            self.assertIn('20点',item[1625][2])
            self.assertIn('伤+5',item[20243][2])
            self.assertIn('武器',item[20244][2])
            self.assertEqual(magic[329][3], 'PETSKILL_Regret;666')
            magic[255][3]='吸  turn 7'
            numeric_claims.magic(magic)
            self.assertEqual(magic[255][3],'吸  turn 7')


if __name__ == '__main__':
    unittest.main()
