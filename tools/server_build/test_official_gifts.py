"""离线检查使者脚本的分段和优先级，不改运行服和存档。"""
import re
import tempfile
import unittest
from pathlib import Path

import official_gifts as gifts
import pet_access


BEAST_INFO = {boss: (name, 100000 + boss) for name, boss, *_ in gifts.BEAST_TRIALS}


def make_teachers(data):
    folder = data / 'npc/sa70'
    folder.mkdir(parents=True)
    for job, stem in enumerate(('warsk', 'wizsk', 'hunsk'), 1):
        for n, suffix in enumerate(('', '2', '3')):
            (folder / (stem + suffix)).write_text(f'profession_skill:{job*10+n}\n')


class MessengerTest(unittest.TestCase):
    def test_pet_entrances(self):
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp)
            zoo = data / 'npc/eden2/kraken'
            zoo.mkdir(parents=True)
            buck = zoo / 'kraken88_04'
            buck.write_text('TALKEVENT1\nFREE:ITEM=20646\nOVER\nTALKEVENT2\nFREE:NOWEV=88\nOVER\n', encoding='gbk')
            (zoo / 'dreampet').write_text('FreeMsg:参观券\n', encoding='gbk')
            areas = data / 'encount.txt'
            areas.write_text('1108,7025,51,75,1,140,0,10,0,50' + ',0' * 20 + '\n'
                             '1126,7025,1,1,20,20,0,10,0,1' + ',0' * 20 + '\n')
            pet_access.main(data)
            snapshot = {p: p.read_bytes() for p in data.rglob('*') if p.is_file()}
            pet_access.main(data)
            self.assertEqual(snapshot, {p: p.read_bytes() for p in data.rglob('*') if p.is_file()})
            self.assertEqual(buck.read_text(encoding='gbk'), 'TALKEVENT1\nFREE:NOWEV=88\nOVER\n')
            self.assertEqual([r.split(',')[i] for r, i in zip(areas.read_text().splitlines(), (4, 9))], ['149', '60'])
            def script(name):
                return (data / 'npc/pet_access' / (name + '.arg')).read_text(encoding='gbk')
            self.assertIn('FREE:ENDEV=207\nWARP:7025,143,134', script('forest'))
            self.assertIn('EndSetFlg:206', script('shikusen'))
            self.assertIn('AddItem:21102\nDelItem:21101*1', script('box'))
            self.assertLess(script('warp').index('ENDEV=206|TO:7136'), script('warp').index('LV>0|TO:7134'))
            self.assertIn('dieact:1\nwarpfl:61008', script('doorpk'))
            self.assertIn('B_evend:206', script('doorpk'))

    def test_dialog_order(self):
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp)
            make_teachers(data)
            gifts.add_npcs(data, gifts.reward_ids(), BEAST_INFO)
            script = (data / 'npc/official_gifts/messenger.arg').read_text(encoding='gbk')
        self.assertNotIn(r'\n', script)
        self.assertIn('53,49', script)
        # npc_warpman.c 对整个分段做 strstr，包括注释。
        default, *events = script.strip().split('OVER')
        self.assertNotIn('TALKEVENT', default)
        self.assertIn('NomalMsg:', default)
        self.assertEqual(events.pop(), '')
        self.assertEqual(len(events), 8)
        for i, event in enumerate(events, 1):
            self.assertEqual(event.strip().splitlines()[0], f'TALKEVENT{i}')
            self.assertIn('FreeMsg:', event)
            if 'AddPet:' in event:
                self.assertLess(event.index('AddPet:'), event.index('Event_End:'))

        def reward(trans, lv, flags):
            def eligible(term):
                if term.startswith('ENDEV!='):
                    return int(term[7:]) not in flags
                if term.startswith('ENDEV='):
                    return int(term[6:]) in flags
                field, value = term.split('>')
                return {'LV': lv, 'TRANS': trans}[field] > int(value)
            for event in events:
                conditions = re.search(r'FREE:(.+)', event)[1]
                if all(map(eligible, conditions.split('&'))):
                    match = re.search(r'Event_End:(\d+)', event)
                    return int(match[1]) if match else None
            return None

        self.assertIsNone(reward(2, 140, set()))
        self.assertIsNone(reward(3, 140, set()))
        self.assertEqual(reward(4, 120, set()), 128)
        self.assertIsNone(reward(3, 120, {128}))
        self.assertEqual(reward(5, 139, {128, 72}), 130)
        self.assertIsNone(reward(5, 139, {128, 72, 130}))
        self.assertEqual(reward(5, 140, {128}), 130)
        self.assertIsNone(reward(5, 140, {128, 130}))
        flags = {72, 128, 130}
        self.assertEqual(reward(5, 140, flags), 129)
        flags.add(129)
        self.assertIsNone(reward(5, 140, flags))
        self.assertIsNone(reward(6, 139, flags))
        for flag in (131, 132):
            self.assertEqual(reward(6, 140, flags), flag)
            flags.add(flag)
        self.assertIsNone(reward(5, 140, flags))
        self.assertEqual(reward(5, 140, flags - {128}), 128)


class CollectionTest(unittest.TestCase):
    def test_cards_without_private_gift_box(self):
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp)
            path = data / 'itemset6.txt'
            gifts.wr(path, ['通行证' + ',' * 16 + '1,20000,0,16,2',
                            '神签' + ',' * 16 + '2615,24313,0,16,2'])
            gifts.add_items(data, gifts.reward_ids())
            cards = [s.split(',') for s in gifts.rd(path) if s.startswith('来吉卡')]
            self.assertEqual({int(c[16]) for c in cards}, set(gifts.CARD.values()))
            self.assertTrue(all(c[17] == '24309' and c[20] == '0' for c in cards))

    def test_pool_progression(self):
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp)
            make_teachers(data)
            ids = gifts.reward_ids()
            gifts.add_npcs(data, ids, BEAST_INFO)
            folder = data / 'npc/official_gifts'
            self.assertNotIn('official_gifts/shrine', (folder/'official_gifts.create').read_text(encoding='gbk'))
            text = (folder/'exchange').read_text(encoding='gbk')
        self.assertNotIn('DelStone:', text)
        pools = re.findall(r'ITEM=29103(?:&TRANS>(\d))?\n[^#]*?GetPet:([\d,]+)', text)
        self.assertEqual([gate for gate, _ in pools], ['5', '4', '3', '2', '1', '0', ''])
        self.assertEqual([len(pool.split(',')) for _, pool in pools], [38, 36, 33, 30, 22, 15, 11])
        sheep = re.findall(rf"ITEM={gifts.CARD['羊年']}&TRANS>(\d)\n[^#]*?GetPet:([\d,]+)", text)
        self.assertEqual([gate for gate, _ in sheep], ['2', '1'])
        self.assertEqual(set(map(int, sheep[1][1].split(','))), {ids[335], ids[1060], ids[1057]})
        self.assertEqual(len(sheep[0][1].split(',')), 6)
        for gate, pool in pools:
            level = int(gate) + 1 if gate else 0
            self.assertEqual(set(map(int, pool.split(','))),
                             {ids[t] for _, ts in gifts.CARDS for t in ts if gifts.unlock(t) <= level} |
                             {ids[t] for t, turn in gifts.CARD_TURNS.items() if turn <= level})
            older = sum(gifts.unlock(t) < level for t in ids if str(ids[t]) in pool.split(','))
            self.assertIn(f'CardDraw:3,{level},{older}\n', text)
        for n in gifts.DEX_ONLY:
            self.assertNotIn(str(ids[n]), text)

    def test_circuit_pools_and_shops(self):
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp)
            make_teachers(data)
            ids = gifts.reward_ids()
            gifts.add_npcs(data, ids, BEAST_INFO)
            folder = data / 'npc/official_gifts'
            shops = (folder/'official_gifts.create').read_text(encoding='gbk')
            text = (folder/'exchange').read_text(encoding='gbk')
            master = (folder/'master.arg').read_text(encoding='gbk')
        self.assertIn('name=职业技能大师\nfloorid=1000\nborncenter=108,28', shops)
        self.assertIn('lessons1:10,11,12\nlessons2:20,21,22\nlessons3:30,31,32', master)
        self.assertEqual(shops.count('每日签到员'), 1)
        self.assertEqual([ids[n] for n in [4, 135, 136, 169, 1252]], [15414, 15436, 15437, 15438, 15444])
        self.assertEqual(text.count('CircuitDraw:'), 7)
        for tier, levels in [(3, {0: 5}), (2, {1: 7, 2: 10, 3: 12}), (1, {4: 5, 5: 9, 6: 11})]:
            pools = [b for b in text.split('EventEnd') if f'CircuitDraw:{tier}' in b]
            self.assertEqual(len(pools), len(levels))
            for block, level in zip(pools, reversed(levels)):
                gate = f'&TRANS>{level - 1}' if level else ''
                self.assertIn(f'ITEM={29113-tier}{gate}\n', block)
                self.assertIn(f'DelItem:{29113-tier}*1', block)
                draws = list(map(int, re.search(r'GetPet:([0-9,]+)', block)[1].split(',')))
                if tier == 1:
                    self.assertEqual(draws.count(ids[1182]), 2 if level >= 4 else 0)
                    self.assertEqual(draws.count(ids[4008]), 1 if level >= 6 else 0)
                pets = set(draws)
                self.assertEqual(len(pets), levels[level])
                self.assertFalse(pets & {ids[t] for t in gifts.DEX_ONLY})

    def test_circuit_rewards(self):
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp)
            route = data/'npc/jaruga/event/oev.create'
            route.parent.mkdir(parents=True)
            route.touch()
            prizes = data/'gambleitems.txt'
            info = {t: (f'pet{t}', 0) for t in (*gifts.reward_ids(), *gifts.POINT_ONLY)}
            gear, items = gifts.POINT_GEAR, gifts.POINT_ITEMS
            self.assertIsNone(gear[34])
            self.assertEqual(gear[35], 10076)
            self.assertNotIn(1979, gear)
            self.assertEqual((len(gear), len(items), len(set(gear + items))), (47, 8, 55))
            gifts.wr(data/'itemset6.txt', [f'item{i}' + ','*16 + str(i) for i in gear + items if i is not None])
            for _ in range(2):
                gifts.point_pool(data, info)
            self.assertFalse(route.exists())
            rows = [l.split() for l in prizes.read_text(encoding='gbk').splitlines()[:-1]]
            self.assertEqual([sum(int(r[2])<=turn for r in rows if r[3]=='11') for turn in range(7)],
                             [8,15,18,20,25,29,31] if gifts.enabled() else [8,15,17,17,21,24,25])
            self.assertEqual([r[1:] for r in rows if r[1] in ('361', '1617', '1646')],
                             [['361', '0', '11'], ['1617', '0', '11'], ['1646', '0', '11']])
            self.assertEqual([(int(r[1]),int(r[2])) for r in rows if r[3]=='12'],
                             [(k,i) for i,k in enumerate(gear) if k is not None])
            self.assertEqual([int(r[1]) for r in rows if r[3]=='13'], list(items))

    def test_medicine_only_gives_missing_items(self):
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp)
            folder = data / 'npc/sa70/true'
            folder.mkdir(parents=True)
            dick = folder / 'true1.arg'
            gifts.wr(dick, ['GetItem:1819', 'Habitat:4', '###身上有三种材料###',
                            'AcceptMsg1:故事', 'AcceptMsg2:故事', '#### 未接任务对话 ####'])
            gifts.supply_medicine(data)
            snapshot = gifts.rd(dick)
            gifts.supply_medicine(data)
            self.assertEqual(snapshot, gifts.rd(dick))
            self.assertIn('Habitat:4', snapshot)
            recipe = {1817, 1940, 2231}
            events = '\n'.join(snapshot).split('EventNo:-1')[1:]
            self.assertEqual(len(events), 8)
            for event in events:
                have = set(map(int, re.findall(r'ITEM=(\d+)', event)))
                missing = set(map(int, re.findall(r'ITEM!=(\d+)', event)))
                self.assertEqual(missing, recipe - have)
                give = re.search(r'GetItem:([0-9,]+)', event)
                self.assertEqual(set(map(int, give[1].split(','))) if give else set(), missing)

    def test_growth_and_routes(self):
        import json
        path = Path(__file__).resolve().parents[2] / 'game/src/data/encounter.json'
        pets = json.loads(path.read_text())['pets']
        self.assertEqual(len({p['no'] for p in pets}), 446)
        self.assertFalse(any(p['no'] in (2448, 2449, 2455, 2456) or 3024 <= p['no'] <= 3031 for p in pets))
        data = path.parent
        self.assertTrue({104097, 104455, 104348, 104080, 104598, 104602}.isdisjoint(
            json.loads((data / 'crowd_animations.json').read_text())))
        retired = set('卡卡摩 西基摩 沙比基斯 沙比西奥 马普立 马普奇 阿莱德 阿基德'.split())
        self.assertFalse(retired.intersection(name for _, name in json.loads((data / 'crowd_pets.json').read_text())))
        self.assertEqual({p['no']: p['gfx'] for p in pets if 4008 <= p['no'] <= 4011},
                         {4008: 104186, 4009: 104187, 4010: 104188, 4011: 104189})
        for p in pets:
            self.assertTrue(p['zones'] or p['how'], p['name'])
            # 分档按攻防敏满档期望核验，见 game/tests/pet_turns.mjs。
            classic = {35:[25,45,36,26], 37:[27,51,28,29], 38:[25,45,27,42]}
            if p['no'] in classic:
                self.assertEqual(p['base'], classic[p['no']])
            if p.get('reward'):
                route = next(h for h in p['how'] if h.get('source') == '图鉴奖励')
                self.assertEqual(route['trans'], p['reward']['trans'])
            if 993 <= p['no'] <= 1033:
                self.assertTrue(any('主宠' in h['text'] and '副宠' in h['text'] for h in p['how']))
        self.assertNotIn('试炼证', str(pets))
        for p in pets:
            if p['no'] in (1182, 1177, 150):
                self.assertIn('长毛象签', str(p['how']))
                self.assertNotIn('reward', p)
            if p['no'] in gifts.CARD_TURNS:
                card = next(h for h in p['how'] if h.get('source') == '来吉卡')
                self.assertEqual(card['trans'], gifts.CARD_TURNS[p['no']])
                self.assertFalse(any(z['fl'] == 7025 for z in p['zones']))

    def test_early_pet_unlocks(self):
        import json
        root = Path(__file__).resolve().parents[2]
        pets = json.loads((root / 'game/src/data/encounter.json').read_text())['pets']
        by_id = {p['no']: p for p in pets}
        # 四只任务或活动宠可以提前取得，不能拦住动物园交付。
        for n in (813, 905, 914, 1042):
            self.assertFalse(by_id[n].get('minTrans'))
            self.assertIn('未满一转不能出战', str(by_id[n]['how']))
        self.assertFalse(by_id[797].get('minTrans'))
        self.assertEqual(by_id[1106]['minTrans'], 2)
        for n, turn in {742:0, 969:0, 1050:3, 125:3, 122:1, 766:2, 1117:2, 1065:2,
                        1052:3, 1055:3, 1096:3, 134:4}.items():
            self.assertEqual(by_id[n].get('minTrans', 0), turn, n)
        for n in (126, 755, 1095, 134):
            self.assertEqual(by_id[n]['minTrans'], 4)
        for level, expected in [(1, 28), (2, 22), (3, 15), (4, 8), (5, 5), (6, 6)]:
            wild = [p for p in pets if p.get('minTrans') == level and
                    any('所有捕捉地点' in h['text'] for h in p['how'])]
            self.assertEqual(len(wild), expected)

    def test_quest_alternatives(self):
        import json
        root = Path(__file__).resolve().parents[2]
        pets = json.loads((root / 'game/src/data/encounter.json').read_text())['pets']
        for text in ('探险证', '特殊宠物研究员', '带证'):
            self.assertNotIn(text, str(pets))
        bonus = [p for p in pets if p.get('special') in (2, 3)]
        for kind, count, text in [(2, 29, '可反复抓'), (3, 6, '长毛象签')]:
            pets_of_kind = [p for p in bonus if p['special'] == kind]
            self.assertEqual(len(pets_of_kind), count)
            for pet in pets_of_kind:
                self.assertFalse(pet['zones'], pet['name'])
                self.assertIn(text, str(pet['how']), pet['name'])
        routes = {p['no']: h for p in pets for h in p['how'] if 'questId' in h}
        self.assertEqual({n: h['questTrans'] for n, h in routes.items()}, {
            91: 0, 92: 0, 93: 0, 94: 0, 95: 0, 799: 1, 776: 1, 1099: 1,
            90: 2, 96: 2, 147: 2, 108: 2, 115: 2, 1103: 2, 165: 3, 166: 3, 167: 4, 168: 4,
            160: 1, 1114: 2, 797: 0, 1050: 3, 1106: 2, 1071: 3, 109: 3, 116: 3, 754: 3, 123: 3,
            124: 4, 110: 4, 130: 4, 1178: 4, 1179: 5, 178: 5, 36: 5, 203: 6,
        })
        self.assertEqual(len({h['questId'] for h in routes.values()}), 24)
        self.assertEqual({h['questBit'] for h in routes.values()}, set(range(1, 27)))

    def test_small_habitat_has_priority_on_upgrade(self):
        import special_pets
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp)
            f = data / 'encount.txt'
            f.write_text('744,704,244,272,248,277,1,3,5,1,895,896,1604,1605,1606,,,,,,50,1,1,1,1,,,,,,,\n')
            special_pets.add_encount(data)
            first = f.read_bytes()
            special_pets.add_encount(data)
            self.assertEqual(f.read_bytes(), first)
            self.assertEqual(f.read_text().split(',')[9], '2')
            self.assertEqual(f.read_text().split(',')[10:13], ['895', '896', ''])
            self.assertEqual(f.read_text().split(',')[20:23], ['50', '1', ''])

    def test_retire_researcher(self):
        import special_pets
        import fix_data_text
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp)
            npc = data / 'npc/special_pets'
            npc.mkdir(parents=True)
            for name in ['researcher.arg', 'special.create', 'other.arg']:
                (npc/name).touch()
            items = data / 'itemset6.txt'
            special_pets.wr(items, [',' * 16 + str(i) for i in range(29000, 29006)] + [',' * 16 + '29103'])
            groups = data / 'group1.txt'
            special_pets.wr(groups, ['特殊宠_固力摩,1604,29000,-1', '普通,1406,29002,-1,2246,1748,1707,1090,,,,,,,1,3,3,3,,,,,,'])
            for _ in range(2):
                special_pets.retire_passes(data)
                fix_data_text.fix_skapik_gate(data)
            self.assertEqual(special_pets.rd(items), [',' * 16 + '29103'])
            self.assertEqual(list(npc.iterdir()), [npc/'other.arg'])
            self.assertEqual(special_pets.rd(groups), ['普通,1406,-1,-1,1748,1707,1090,,,,,,,,3,3,3,,,,,,,'])

    def test_universal_drops(self):
        with tempfile.TemporaryDirectory() as tmp:
            data = Path(tmp)
            old = str(gifts.CARD['初代'])
            (data/'itemset6.txt').write_text(','.join(['0'] * 16 + [old]) + '\n')
            rows = []
            for i, level in enumerate([1, 55, 140, 140, 1]):
                row = ['0'] * 34
                row[3], row[13] = str(i + 1), '0' if i == 3 else '1'
                row[4] = row[5] = str(level)
                if i == 1:
                    row[14], row[15] = '42', old
                if i == 4:
                    row[14:24] = ['42'] * 10
                rows.append(','.join(row))
            path = data/'enemy1.txt'
            path.write_text('\n'.join(rows) + '\n')
            self.assertEqual(gifts.add_drops(data), 3)
            self.assertEqual(gifts.CARD_PROB, 6)
            self.assertEqual(gifts.add_drops(data), 0)
            result = path.read_text().splitlines()
            self.assertEqual(result[3:], rows[3:])
            self.assertEqual(result[1].split(',')[14:16], ['42', str(gifts.UNIVERSAL_CARD)])
            for row in result[:3]:
                self.assertEqual(row.split(',')[14:24].count(str(gifts.UNIVERSAL_CARD)), 1)
