import assert from 'node:assert/strict';
import test from 'node:test';
globalThis.window ??= {};
const { QuestPanel } = await import('../src/ui/quest.ts');
import { LATE_ISLAND_QUESTS } from '../src/ui/quest_late_island.ts';
import { LATE_REGION_QUESTS } from '../src/ui/quest_late_region.ts';
import { LATE_TRANS_QUESTS } from '../src/ui/quest_late_trans.ts';
import { teamInventory } from '../src/ui/quest_inventory.ts';

const item = (name, count = 1, memo = '') => ({ name, count, memo });
const bag = (...list) => [...Array(9).fill(null), ...list];

function makeCtx(over = {}) {
  const own = teamInventory(over.items ?? []);
  const team = teamInventory([...(over.items ?? []), ...(over.partyItems ?? [])]);
  const endSet = new Set(over.endList ?? [4]);
  const nowSet = new Set(over.nowList ?? []);
  return {
    ...team,
    ownItems: own,
    equipped: () => false,
    end: (n) => endSet.has(n),
    now: (n) => nowSet.has(n),
    carriedPets: over.carriedPets,
    ownPets: over.ownPets ?? over.carriedPets ?? [],
    pets: over.pets ?? over.carriedPets ?? [],
    level: over.level ?? 90,
    floor: over.floor ?? 100,
    x: over.x ?? 0,
    y: over.y ?? 0,
    hp: 1000,
    maxHp: 1000,
    learnride: 0,
    gold: 10000,
    name: '测试',
    companion: over.companion ?? null,
    seen: () => false,
    compHas: (name) => (over.partyItems ?? []).some((i) => i?.name === name) ? '岚歌' : '',
    habitats: over.habitats ?? 0,
  };
}

function makePanel(ownerItems, partyItems = [], nowList = [], endList = [4], carriedPets = []) {
  const p = Object.create(QuestPanel.prototype);
  p.got = true;
  p.now = [];
  p.end = [];
  for (const n of nowList) p.now[n >> 5] = (p.now[n >> 5] ?? 0) | (1 << (n & 31));
  for (const n of endList) p.end[n >> 5] = (p.end[n >> 5] ?? 0) | (1 << (n & 31));
  p.status = { items: ownerItems, pets: carriedPets, player: { name: '测试', level: 90, hp: 1000, maxHp: 1000 } };
  p.partyItems = () => partyItems.flat();
  p.partyPets = () => [];
  p.companionInfo = () => null;
  p.companionHolding = (name) => partyItems.flat().some((i) => i?.name === name) ? '岚歌' : '';
  p.currentFloor = () => 11215;
  p.currentPos = () => ({ x: 10, y: 10 });
  p.seen = () => false;
  p.history = { forPlayer: () => new Map() };
  return p;
}

const twind = LATE_TRANS_QUESTS.find((q) => q.id === 'twind');
const l41 = LATE_ISLAND_QUESTS.find((q) => q.id === 'l41');
const tjob = LATE_TRANS_QUESTS.find((q) => q.id === 'tjob');
const ljpot = LATE_REGION_QUESTS.find((q) => q.id === 'ljpot');
const lsgai = LATE_REGION_QUESTS.find((q) => q.id === 'lsgai');
const ls45 = LATE_REGION_QUESTS.find((q) => q.id === 'ls45');

test('带布鲁顿可直接接风任务，威尔的宠物对白只在完成 42 后出现', async () => {
  const {readFileSync} = await import('node:fs');
  const rules = JSON.parse(readFileSync(new URL('../../tools/server_build/quest_dialogue.json',import.meta.url),'utf8'));
  assert.equal(rules['sainasu/event/genou_1']['EVENT:LV>0&ENDEV=42&ENDEV=4&PET>0-95,LV>0&PET>0-95'],'EVENT:LV>0&ENDEV=42&ENDEV=4&PET>0-95');
  const withPet = makeCtx({ floor: 11215, carriedPets: [{ petId: 95, name: '布鲁顿', shown: '布鲁顿', level: 80 }] });
  for (const q of [twind,l41]) {
    const step = q.state(withPet).step;
    assert.match(step.where.who,/威尔/);
    assert.doesNotMatch(step.text,/寄放/);
  }
  // 布鲁顿不在随身宠物栏（仅在伙伴或寄放处）时不拦截
  const stored = makeCtx({
    floor: 11215,
    carriedPets: [],
    pets: [{ holder: '岚歌', petId: 95, name: '布鲁顿', shown: '布鲁顿', level: 80 }],
  });
  const s2 = twind.state(stored);
  assert.equal(s2.step.where.floor, 11215);
  assert.match(s2.step.where.who, /威尔/);
});

test('2. 带持有风的竖琴的伙伴接玄黄不误判为交任务，supplies 也不调取竖琴', () => {
  const harp = item('风的竖琴 [风]');
  // 未接 41 时伙伴带竖琴：仍指引接 41，不误交任务
  const sTodo = twind.state(makeCtx({ floor: 11215, partyItems: [harp], nowList: [], endList: [4] }));
  assert.equal(sTodo.kind, 'todo');
  assert.match(sTodo.step.text, /答应找风的竖琴/);
  assert.doesNotMatch(sTodo.step.text, /交给威尔/);

  // 刚接 41 未接 42 时伙伴带竖琴：指引找姆哈萨
  const s41 = twind.state(makeCtx({ floor: 100, partyItems: [harp], nowList: [41], endList: [4] }));
  assert.equal(s41.step.where.floor, 100);
  assert.match(s41.step.where.who, /姆哈萨/);

  // 接 41+42 未完 41 时伙伴带竖琴：指引找梦德
  const s42 = twind.state(makeCtx({ floor: 100, partyItems: [harp], nowList: [41, 42], endList: [4] }));
  assert.equal(s42.step.where.floor, 11107);
  assert.match(s42.step.where.who, /梦德/);

  // supplies 在未完 41 时不应要求调取伙伴的竖琴
  const p = makePanel(bag(), [bag(harp)], [], [4]);
  assert.equal(p.supplies(11215, 10, 10, 'twind').has('风的竖琴 [风]'), false);

  // 完 41 且持竖琴时才回威尔交任务；完 41 但丢了竖琴可回梦德补领
  const sTurnIn = twind.state(makeCtx({ floor: 11215, items: [harp], nowList: [42], endList: [4, 41] }));
  assert.equal(sTurnIn.kind, 'doing');
  assert.match(sTurnIn.step.text, /风的竖琴交给威尔/);

  const sReclaim = twind.state(makeCtx({ floor: 100, items: [], nowList: [42], endList: [4, 41] }));
  assert.equal(sReclaim.step.where.floor, 11107);
  assert.match(sReclaim.step.text, /补领风的竖琴/);
});

test('3. 白狼勇士打赢熊后核对拉奇鲁哥随身、8219 无出口回城提示及未拿信物四重进指引', () => {
  const baseItems = ['白狼信物一', '白狼信物二', '白狼信物叁', '匕首'].map((n) => item(n));
  const withFour = [...baseItems, item('白狼信物四')];
  const laki = { petId: 99, name: '拉奇鲁哥', shown: '拉奇鲁哥', level: 20 };

  // 拿到白狼信物四但滞留 8219：提示试炼洞无步行出口，需羽毛/回记录点离开
  const stuck = tjob.state(makeCtx({ floor: 8219, x: 40, y: 74, items: withFour, carriedPets: [laki], nowList: [145] }));
  assert.match(stuck.step.text, /无步行出口|羽毛|记录点/);
  assert.equal(stuck.step.where.floor, 8216);

  // 回到 8216 但拉奇鲁哥在伙伴身上：提示先从伙伴取回
  const noLaki = tjob.state(makeCtx({
    floor: 8216, items: withFour, carriedPets: [],
    pets: [{ ...laki, holder: '岚歌' }], nowList: [145],
  }));
  assert.match(noLaki.step.text, /岚歌.*拉奇鲁哥/);
  assert.equal(noLaki.step.where.floor, 8216);

  // 随身带齐信物与拉奇鲁哥：正常找拉斐尔交任务
  const ready = tjob.state(makeCtx({ floor: 8216, items: withFour, carriedPets: [laki], nowList: [145] }));
  assert.match(ready.step.text, /回公会找拉斐尔交信物/);
  assert.equal(ready.step.where.floor, 8216);

  // 在 8219 打熊区但没拿信物四：仍指向打熊并提示留 1 格空位
  const bear = tjob.state(makeCtx({ floor: 8219, x: 9, y: 84, items: baseItems, carriedPets: [], nowList: [145] }));
  assert.deepEqual(bear.step.where, { floor: 8219, x: 40, y: 74, who: '勇士试炼者' });
  assert.match(bear.step.tip, /背包留 1 格空位/);

  // 没拿信物四却在 8216 且随身带拉奇鲁哥：提示先暂存拉奇鲁哥再找拉斐尔重进
  const reenterBlocked = tjob.state(makeCtx({ floor: 8216, items: baseItems, carriedPets: [laki], nowList: [145] }));
  assert.match(reenterBlocked.step.text, /暂管拉奇鲁哥|寄放/);
  assert.equal(reenterBlocked.step.where.floor, 8216);
});

test('4. 巴那姆水壶地下不下楼、看守者房间直接出门、组队提示先解散再找带路人', () => {
  const pot = [item('巴那姆的水壶')];

  // 无水壶在地下 2 楼 30502：指引先出洞到吉鲁岛 (388,337)，不下楼
  const buyFromB2 = ljpot.state(makeCtx({ floor: 30502, items: [] }));
  assert.deepEqual(buyFromB2.step.where, { floor: 300, x: 388, y: 337, who: '巴那姆湖看守者房间入口' });
  assert.match(buyFromB2.step.text, /不要下楼/);

  // 买完水壶在看守者房间 30504：走 (22,19) 出门，不走 (22,5) 下地下 3 楼
  const exitRoom = ljpot.state(makeCtx({ floor: 30504, items: pot }));
  assert.deepEqual(exitRoom.step.where, { floor: 30504, x: 22, y: 19, who: '看守者房间出口' });
  assert.match(exitRoom.step.text, /不要下楼/);

  // 组队在吉鲁岛湖外：提示先解散队伍再找 (394,340) 带路人
  const inParty = ljpot.state(makeCtx({
    floor: 300, x: 388, y: 337, items: pot,
    companion: { name: '岚歌', joined: true, floor: 300, x: 388, y: 337 },
  }));
  assert.match(inParty.step.text, /解散队伍/);
  assert.deepEqual(inParty.step.where, { floor: 300, x: 394, y: 340, who: '巴那姆湖带路人' });

  // 单人在吉鲁岛湖外：指向 (394,340) 巴那姆湖带路人
  const solo = ljpot.state(makeCtx({ floor: 300, x: 388, y: 337, items: pot }));
  assert.deepEqual(solo.step.where, { floor: 300, x: 394, y: 340, who: '巴那姆湖带路人' });

  // 已过湖到达老人身边：指向 (407,298) 巴那姆湖的老人
  const atElder = ljpot.state(makeCtx({ floor: 300, x: 407, y: 301, items: pot }));
  assert.deepEqual(atElder.step.where, { floor: 300, x: 407, y: 298, who: '巴那姆湖的老人' });

  // 已在深红洞窟内：不再指回湖边，指向 9 楼火的使者
  const inCrimson = ljpot.state(makeCtx({ floor: 30008, items: pot }));
  assert.equal(inCrimson.step.where.floor, 30016);
});

test('5. 火的宝珠与运货恐龙去吉鲁岛(159,116)经北吉鲁通路下地底 3 层走另一出口，不在一层折返', () => {
  const gaiCtx = (floor) => makeCtx({ floor, items: [item('富商的货物')] });
  const orbCtx = (floor) => makeCtx({
    floor,
    items: [item('结晶石'), item('地的宝珠'), item('水的宝珠')],
    nowList: [45],
  });

  for (const [name, getStep] of [
    ['运货恐龙', (f) => lsgai.state(gaiCtx(f)).step],
    ['火的宝珠', (f) => ls45.state(orbCtx(f)).step],
  ]) {
    // 30201(1层) -> 30202(2层) -> 30203(3层) -> 30204(3层另一出口) -> 30205(西出口) -> 300(159,116)
    assert.equal(getStep(30201).where.floor, 30202, `${name} 在 30201 不折返 300`);
    assert.equal(getStep(30202).where.floor, 30203, `${name} 在 30202 下地底 3 层`);
    assert.equal(getStep(30203).where.floor, 30204, `${name} 在 30203 走另一出口去 30204`);
    assert.equal(getStep(30204).where.floor, 30205, `${name} 在 30204 去西出口 30205`);
    assert.deepEqual(getStep(30205).where, { floor: 300, x: 159, y: 116, who: name === '运货恐龙' ? '吉鲁岛西北部（159,116）' : '吉鲁岛西北角' });
    assert.deepEqual(getStep(300).where, { floor: 300, x: 159, y: 116, who: name === '运货恐龙' ? '吉鲁岛西北部（159,116）' : '吉鲁岛西北角' });
    assert.match(getStep(300).tip, /地底 3 层.*另一出口/);
    // 经南侧 65 级洞窟 30301~30305 同样不折返，指引去北出口 30307
    assert.equal(getStep(30301).where.floor, 30307, `${name} 在 30301 不折返南口`);
    assert.equal(getStep(30305).where.floor, 30307, `${name} 在 30305 去北出口`);
  }
});

test('玄黄 15 楼组队未接任务时提示离队，已完成 41 则优先交竖琴', () => {
  for (const q of [l41,twind]) {
    const c = {...makeCtx({floor:11215}),inParty:true};
    assert.match(q.state(c).step.text,/先离队/);
    const done = {...makeCtx({floor:11215,endList:[4,41],nowList:[42],items:[item('风的竖琴 [风]')]}),inParty:true};
    assert.match(q.state(done).step.text,/竖琴/);
    assert.doesNotMatch(q.state(done).step.text,/先离队/);
  }
});
test('加入巴那姆带路人队伍后说出发，装水后地下 1、2 楼继续往深红', () => {
  const c = makeCtx({floor:300,x:394,y:340,items:[item('巴那姆的水壶')]});
  assert.match(ljpot.state({...c,inParty:true,partyLeader:'巴那姆湖带路人'}).step.text,/出发/);
  for (const floor of [300,30501,30502]) {
    const s = ljpot.state(makeCtx({floor,items:[item('巴那姆的水壶',1,'装有巴那姆湖水的水壶 现在的水量：7/7')]}));
    assert.equal(s.step.where.floor,30016);
  }
});
