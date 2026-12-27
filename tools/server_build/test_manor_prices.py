import tempfile
import unittest
from pathlib import Path

from manor_data import village_shop


class ManorPrices(unittest.TestCase):
    def test_all_manors_by_item_id(self):
        with tempfile.TemporaryDirectory() as root:
            data = Path(root)
            folder = data / "npc/family/npc"
            folder.mkdir(parents=True)
            shops = [folder / f"shop{i}_1" for i in range(1, 11)]
            for shop in shops:
                shop.write_bytes(b"ItemList:20128,1627,18548\r\nCostFame:40000,200,60000\r\n"
                                 b"ChangeItemCost:500000,20000,500000\r\n")
            for _ in range(2):
                village_shop(data)
                for shop in shops:
                    self.assertEqual(shop.read_bytes(), b"ItemList:1627\r\nCostFame:200\r\nChangeItemCost:20000\r\n")
                goods = (folder / "village_shop").read_bytes()
                self.assertIn(b"ItemList:20128,18548,20579", goods)
                self.assertIn(b"ChangeItemCost:500000,100000,2500", goods)
