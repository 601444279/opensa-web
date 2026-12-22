import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.location = { port: '5280' };
globalThis.window = {};
globalThis.localStorage = { getItem: () => null };
const { CompanionBrain } = await import('../src/companion/brain.ts');
const { chooseAction, aiDefault } = await import('../src/ui/battle_ai.ts');
const { battleKind, beginSupportTurn } = await import('../src/ui/battle_support.ts');

const attack = { id: 1, slot: 0, field: 1, target: 6 };
function scene(count, hp = 100) {
  const units = new Map();
  for (let no = 0; no < 10 + count; no++) {
    const life = no < 10 ? 400 : hp;
    units.set(no, { no, name: String(no), hp: life, maxHp: life, flags: 0, dead: false });
  }
  return { myNo: 0, units, playerAtk: 200, petAtk: 200, mp: 100, maxMp: 100,
    items: [], magics: [], hasBattlePet: true, petSkills: [attack], first: false, catching: false };
}

test('四名伙伴先行动，主角后行动，五只弱怪分别只分一次普攻', () => {
  battleKind.fromOwner(1);
  const ctx = scene(5), sent = [];
  for (const no of [2, 1, 4, 3]) {
    const status = { player: { name:String(no), atk: 200 }, pets: [{ atk: 200 }], petSkills: [[attack]], battlePet: 0, items: [], magics: [] };
    const brain = new CompanionBrain({ status, battleCommand: cmd => sent.push(cmd) }, () => '0');
    brain.onEncounter(1);
    brain.onBattleLine('BP|' + no + '|0|64|');
    brain.units = ctx.units;
    brain.onBattleLine('BA|0|1|');
  }
  beginSupportTurn(1);
  const r = chooseAction(ctx, aiDefault());
  sent.push(r.player, r.pet);
  const hits = sent.filter(c => c !== 'G' && c !== 'W|FF|FF');
  assert.equal(sent.length, 10);
  assert.deepEqual(hits.map(c => c.split('|').at(-1)).sort(), ['A','B','C','D','E']);
  beginSupportTurn(2);
  assert.match(chooseAction(ctx, aiDefault()).player, /^H\|/);
});

test('强怪继续集火，Boss、对战、抓宠不分配弱怪', () => {
  for (const [kind, hp, catching] of [[1,151,false],[6,50,false],[2,50,false],[1,50,true]]) {
    battleKind.fromOwner(kind);
    const r = chooseAction({ ...scene(2, hp), catching }, aiDefault());
    assert.equal(r.player, 'H|A');
    assert.equal(r.pet, 'W|0|A');
  }
});

test('弱怪优先普攻，倒下的跳过，已下过指令的人不占目标，新战斗重算', t => {
  t.mock.method(Math, 'random', () => 0);
  const ctx = scene(3,150);
  ctx.petSkills.push({ ...attack, id: 10, slot: 1 });
  ctx.units.get(12).dead = true;
  battleKind.fromOwner(1);
  const r = chooseAction(ctx, aiDefault());
  assert.equal(r.player, 'H|A');
  assert.equal(r.pet, 'W|0|B');
  battleKind.fromOwner(1);
  assert.equal(chooseAction({ ...ctx, playerMenuOff: true }, aiDefault()).pet, 'W|0|A');
});

test('混合怪群先分掉弱怪，其他人继续合击强怪', () => {
  battleKind.fromOwner(1);
  const ctx = scene(2, 400);
  ctx.units.get(11).hp = 40;
  const first = chooseAction(ctx, aiDefault());
  assert.equal(first.player, 'H|B');
  assert.equal(first.pet, 'W|0|A');
  const second = chooseAction({ ...ctx, myNo: 1 }, aiDefault());
  assert.equal(second.player, 'H|A');
  assert.equal(second.pet, 'W|0|A');
});

test('治疗仍先于弱怪分配，治疗者不会占掉攻击名额', () => {
  battleKind.fromOwner(1);
  const ctx = scene(1);
  ctx.units.get(1).hp = 20;
  ctx.magics = [{slot:1,mp:16,field:0,target:1,memo:'耐久力回复 260 (单人)'}];
  const r = chooseAction(ctx, aiDefault());
  assert.equal(r.player, 'J|1|1');
  assert.equal(r.pet, 'W|0|A');
  battleKind.fromOwner(1);
  ctx.magics = [];
  ctx.petSkills.push({ id: 661, slot: 2, field: 1, target: 1 });
  const p = chooseAction(ctx, aiDefault());
  assert.equal(p.player, 'H|A');
  assert.equal(p.pet, 'W|2|1');
});
