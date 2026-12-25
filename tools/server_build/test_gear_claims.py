"""从原始表验证装备修正、重复启动和手工改值保护，不依赖运行服。"""
import unittest
from pathlib import Path

import gear_claims


class GearClaimsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        source = Path(__file__).resolve().parents[2] / 'data/orig/server/gmsv/data/itemset6.txt'
        cls.original = {}
        for line in source.read_text('gbk', errors='replace').splitlines():
            r = line.split(',')
            if not line.startswith('#') and len(r) >= 77 and r[16].isdigit():
                cls.original[int(r[16])] = r

    def test_scope_and_repeat(self):
        rows = {i: r[:] for i, r in self.original.items()}
        gear_claims.apply(rows)
        changed = {i for i in rows if rows[i] != self.original[i]}
        self.assertEqual(len(changed), 406)
        self.assertEqual({i for i in changed if rows[i][3:] != self.original[i][3:]},
                         {20592})
        for i in range(409, 480, 10):
            self.assertIn('睡眠的精灵 Lv5', rows[i][2])
        for i, spell in [(20584, '311'), (20585, '310'), (20592, '324')]:
            self.assertEqual(rows[i][55], spell)
            self.assertEqual(rows[i][56:], self.original[i][56:])
        for i in (20306,20307):
            self.assertEqual(rows[i][2].strip(), '攻+44')
        self.assertEqual(rows[92][:2], ['威金娜斯Lv5斧头'] * 2)
        for i, text in [(1208, '攻 -3 防 +3'), (5665, '[风]'), (6613, '猛毒的精灵 Lv1'),
                        (16058, '睡眠的精灵 Lv5'), (16410, '净化精灵(混乱) Lv2'),
                        (8674, '防+9~13'), (20357, '睡眠耐性+20~40')]:
            self.assertIn(text, rows[i][2])
        self.assertEqual(rows[18479][51:53], ['5','7'])
        self.assertEqual(rows[18530][51:53], ['7','9'])
        self.assertEqual(rows[18426][49:51], ['7','9'])
        self.assertIn('毒耐性+0~20',rows[18231][2])
        self.assertIn('回避修正+7~9',rows[18530][2])
        for i in changed:
            self.assertLess(len(rows[i][2].encode('gbk')), 128)
            self.assertEqual(len(rows[i]), len(self.original[i]))
        before = {i: r[:] for i, r in rows.items()}
        gear_claims.apply(rows)
        self.assertEqual(rows, before)

    def test_custom_and_pending(self):
        rows = {i: self.original[i][:] for i in [409, 20592, 20307, 1231, 18479, 20244]}
        rows[18479][51] = '1'
        rows[409][37] = '17'
        rows[20592][55] = '323'
        rows[20307][37] = '45'
        rows[1231][73] = '5'
        before = {i: r[:] for i, r in rows.items()}
        gear_claims.apply(rows)
        self.assertEqual(rows, before)


if __name__ == '__main__':
    unittest.main()
