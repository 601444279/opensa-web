import tempfile
import unittest
from pathlib import Path

from fix_data_text import configure_pet_recipes, pet_recipes, pet_material_shops


class PetEquipmentTest(unittest.TestCase):
    def test_every_grade_has_one_distinct_recipe(self):
        recipes = pet_recipes()
        self.assertEqual(set(recipes), set(range(27001, 27091)))
        seen = set()
        grades = {}
        for template, name, level, hp, atk, defense, quick, parts in recipes.values():
            grades.setdefault(name, set()).add(level)
            inputs = [(n, int(v)) for n, v in zip(parts[::2], parts[1::2]) if n]
            self.assertEqual(len(inputs), len(set(n for n, _ in inputs)))
            self.assertIn(len(inputs), (3, 4, 5))
            seen.add(tuple(sorted(inputs)))
        self.assertEqual(len(seen), 90)
        self.assertEqual(len(grades), 9)
        for levels in grades.values():
            self.assertEqual(levels, set(range(1, 11)))
        self.assertEqual(recipes[27036][1:3], ('头套', 4))
        self.assertEqual(recipes[27061][6], -1)
        self.assertEqual(recipes[27080][3:7], (60, 29, 18, 30))
        self.assertEqual(recipes[27090][-1][:8], ['皮', '1594', '黏土', '1594', '骨', '1594', '老虎的骨头', '1354'])

    def test_material_shops_are_repeatable_and_fit_client(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder) / 'npc/genout'
            root.mkdir(parents=True)
            create = root / 'shop_m.create'
            create.write_bytes(b'original')
            (root / 'ss_1009_27_24').write_bytes(b'buy_main:test\nItemList:1\nLimitItemNo:11800-12100\n')
            self.assertEqual(pet_material_shops(folder), 4)
            self.assertEqual(pet_material_shops(folder), 0)
            self.assertEqual(create.read_bytes().count(b'file:genout/pet_material_'), 3)
            for shop in root.glob('pet_material_*'):
                items = shop.read_text(encoding='gbk').split('ItemList:')[1].splitlines()[0]
                ranges = [list(map(int, part.split('-'))) for part in items.split(',')]
                self.assertLessEqual(sum(r[-1] - r[0] + 1 for r in ranges), 32)

    def test_generate_before_removing_legacy(self):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'itemset6.txt'
            rows = []
            for iid in (3666, 3667, 3668, 3731, 3999, 2111):
                row = ['0'] * 94
                row[0] = '合成头套' if iid != 3999 else '专用盔'
                row[16] = str(iid)
                row[19] = '31' if iid != 2111 else '1'
                row[83] = '1'
                rows.append(row)
            path.write_bytes('\n'.join(','.join(r) for r in rows).encode('gbk'))
            self.assertEqual(configure_pet_recipes(folder), 8)
            saved = path.read_bytes()
            self.assertEqual(configure_pet_recipes(folder), 0)
            self.assertEqual(path.read_bytes(), saved)
            result = [line.split(',') for line in saved.decode('gbk').splitlines()]
            self.assertEqual(result[:2], rows[4:])
            self.assertEqual(len(result), 6)
            for row, (iid, hp, defense, parts) in zip(result[2:], [
                (27001, 0, 1, ['皮', '骨', '牙']),
                (27002, 6, 2, ['皮', '骨', '木', '水龙的皮']),
                (27003, 12, 4, ['皮', '骨', '鳞', '水龙的皮']),
                (27004, 32, 9, ['石', '骨', '爪', '巨象的骨头']),
            ]):
                self.assertEqual(len(row), 94)
                self.assertEqual((int(row[16]), int(row[43]), int(row[39])), (iid, hp, defense))
                self.assertEqual(row[82:84], ['0', '1'])
                self.assertEqual(list(filter(None, row[84::2])), parts)

    def test_full_table_only_removes_420_pet_templates(self):
        source = Path(__file__).resolve().parents[2] / 'data/orig/server/gmsv/data/itemset6.txt'
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'itemset6.txt'
            path.write_bytes(source.read_bytes())
            def entries():
                return {int(c[16]): c for line in path.read_bytes().splitlines()
                        if not line.startswith(b'#') and len(c := line.split(b',')) == 94 and c[16].isdigit()}
            before = entries()
            configure_pet_recipes(folder)
            after = entries()
            removed = before.keys() - after.keys()
            self.assertEqual(len(removed), 420)
            self.assertTrue(all(31 <= int(before[i][19]) <= 37 for i in removed))
            self.assertEqual(after.keys() - before.keys(), set(range(27001, 27091)))
            self.assertTrue(all(before[i] == after[i] for i in before.keys() & after.keys()))
            self.assertTrue(all(after[i][83] == b'1' for i in range(27001, 27091)))
            self.assertEqual(configure_pet_recipes(folder), 0)
