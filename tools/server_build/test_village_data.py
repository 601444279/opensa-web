"""四村地图、渔村门和 NPC 复原的回归检查，不依赖玩家档案。"""
import struct
import unittest

import map_fix
import village_data as villages


class VillageTest(unittest.TestCase):
    def test_layers_and_size_are_shared(self):
        for floor in villages.FLOORS:
            ref = (villages.SOURCE / f'{floor}.map').read_bytes()
            w, h = struct.unpack_from('>HH', ref, 40)
            old = ref[:8] + b'old title'.ljust(32, b'\0') + struct.pack('>HH', 50, 50) + bytes(10000)
            fixed, _ = map_fix.fix(old, 'map/test', {}, [])
            self.assertEqual(fixed[:40], old[:40])
            self.assertEqual(fixed[40:], ref[40:])
            self.assertEqual(len(fixed), 44 + 4*w*h)
            self.assertEqual(map_fix.fix(fixed, 'map/test', {}, [])[0], fixed)

    def test_warp_both_ways(self):
        before = (b'NONE:NULL:2000,73,92:2005,25,49:NULL\n'
                  b'NONE:NULL:2005,26,49:2000,73,92:NULL\n'
                  b'NONE:NULL:2012,16,21:2000,50,71:NULL\n'
                  b'NONE:NULL:1997,2,26:2000,77,76:NULL\n'
                  b'NONE:M:2000,103,80:2011,15,21:NULL\n')
        after = villages.warp_table(before)
        self.assertEqual(after, b'NONE:NULL:2000,66,82:2005,10,16:NULL\n'
                                b'NONE:NULL:2005,10,15:2000,66,82:NULL\n'
                                b'NONE:NULL:2000,51,71:2012,16,21:NULL\n'
                                b'NONE:NULL:2012,16,21:2000,51,71:NULL\n'
                                b'NONE:M:2000,103,80:2011,15,21:NULL\n')
        self.assertEqual(villages.warp_table(after), after)

    def test_marinas_arena_and_closed_shop(self):
        back = b'NONE:NULL:1997,8,25:2000,86,88:NULL\n'
        self.assertEqual(villages.warp_table(b'NONE:NULL:2000,86,88:1997,8,25:NULL\n' + back), back)
        src = b'{\nfloorid=2000\nborncorner=87,78,87,78\n}'
        self.assertIn(b'87,81,87,81', villages.move_npcs(src, villages.MOVES['chatroom/chatroom']))
        self.assertEqual(villages.move_npcs(src, villages.MOVES['genout/shop_m']), src)

    def test_only_target_npc_moves(self):
        moves = villages.MOVES['newguest/familyman']
        block = b'{\r\nfloorid=2006\r\nborncenter=13,5,1,1\r\nmovecenter=13,5,13,5\r\nenemy=test|13,5\r\n}'
        other = block.replace(b'2006', b'1006')
        out = villages.move_npcs(block + other, moves)
        self.assertIn(b'borncenter=15,12,1,1\r\nmovecenter=15,12,15,12\r\nenemy=test|13,5', out)
        self.assertTrue(out.endswith(other))
        self.assertEqual(villages.move_npcs(out, moves), out)


if __name__ == '__main__':
    unittest.main()
