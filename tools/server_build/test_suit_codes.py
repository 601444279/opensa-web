"""用实际道具表核对客户端的每个套装，避免只改到预览或只改到计件。"""
import json
from pathlib import Path
import tempfile
import unittest

from fix_data_text import fix_item_gaps, fix_suit_codes


class SuitCodes(unittest.TestCase):
    def test_groups(self):
        root = Path(__file__).resolve().parents[2]
        source = root / 'upstream/_run/gmsv/data/itemset6.txt'
        if not source.exists():
            source = root / 'data/orig/server/gmsv/data/itemset6.txt'
        sets = json.loads((root / 'game/src/data/equipment_sets.json').read_text())
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'itemset6.txt'
            path.write_bytes(source.read_bytes())
            fix_item_gaps(folder)
            fix_suit_codes(folder)
            self.assertEqual(fix_suit_codes(folder), 0)
            groups = {}
            for line in path.read_bytes().splitlines():
                fields = line.split(b',')
                if line.startswith(b'#') or len(fields) < 35:
                    continue
                if fields[16] in (b'19567', b'19569'):
                    self.assertEqual(fields[34], b'0')
                if fields[11] == b'ITEM_suitEquip' and fields[34].isdigit():
                    groups.setdefault(int(fields[34]), set()).add(fields[0].decode('gbk'))
            for suit in sets:
                names = {p['name'] for p in suit['parts']}
                self.assertIn(names, groups.values(), suit['name'])
            self.assertEqual(groups[58], {p['name'] for s in sets if s['name'] == '尖牙' for p in s['parts']})
            self.assertIn('龙头霸主斧', groups[21])


if __name__ == '__main__':
    unittest.main()
