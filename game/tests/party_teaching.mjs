import test from 'node:test';
import assert from 'node:assert/strict';
globalThis.window = {};
globalThis.location = { port: '5280' };
const { PetSkillShopUI } = await import('../src/ui/petskillshop.ts');

function setup() {
  const pet = () => ({ pets: [{ petId: 253, level: 20, maxSkill: 4, name: '布拉奇多斯' }], petSkills: [[]], player: { gold: 0 } });
  const self = pet(), mate = pet();
  self.player.gold = 500;
  const sent = [], skill = { no: 7, price: 300, name: '连续攻击' };
  const ui = Object.assign(Object.create(PetSkillShopUI.prototype), {
    s: self, owner: 'c2', partyShop: true, win: {}, pick: { skill, pet: 0 },
    members: () => [{ id: 'c2', name: '青川', inParty: true }],
    statusOf: id => id === 'c2' ? mate : null,
    render() {}, onReply: (_, __, msg) => sent.push(msg),
  });
  return { ui, self, mate, sent, skill };
}

test('伙伴教学用主角余额，只有目标伙伴技能回包才能确认，等待时不可重复付款', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { ui, self, mate, sent, skill } = setup();
  ui.send(skill, 0, 2, -1);
  ui.send(skill, 0, 2, -1);
  assert.deepEqual(sent, ['7|1|3|300|2|253|20|-1']);
  self.petSkills[0] = [{ slot: 2, name: skill.name }];
  ui.onStatus('W');
  self.player.gold = 200;
  ui.onStatus('P');
  assert.ok(ui.waiting);
  mate.petSkills[0] = self.petSkills[0];
  ui.onStatus('W', 'c1');
  assert.ok(ui.waiting);
  ui.onStatus('W', 'c2');
  assert.match(ui.note, /青川的布拉奇多斯/);
  assert.equal(ui.waiting, null);
});

test('伙伴离队、余额不足、旧技能变化和越界都不提交', () => {
  const { ui, self, mate, sent, skill } = setup();
  ui.send(skill, 0, 4, -1);
  self.player.gold = 299;
  ui.send(skill, 0, 0, -1);
  self.player.gold = 300;
  mate.petSkills[0] = [{ slot: 0, id: 4 }];
  ui.send(skill, 0, 0, 3);
  ui.members = () => [];
  ui.send(skill, 0, 0, 4);
  assert.deepEqual(sent, []);
});

test('自己替换技能附上原技能号，旧版店保持原四段协议', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { ui, self, skill, sent } = setup();
  ui.owner = 'self';
  self.petSkills[0] = [{ slot: 0, id: 1 }];
  ui.send(skill, 0, 0, 1);
  t.mock.timers.tick(5001);
  assert.equal(ui.waiting, null);
  ui.partyShop = false;
  ui.send(skill, 0, 0, 1);
  assert.deepEqual(sent, ['7|1|1|300|0|253|20|1', '7|1|1|300']);
});
