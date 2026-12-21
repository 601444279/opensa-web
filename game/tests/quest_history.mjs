import assert from 'node:assert/strict';
import test from 'node:test';
import { QuestHistory, circuits, onceOnly } from '../src/ui/quest_history.ts';

const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k), setItem: (k,v) => store.set(k,v) };

test('环岛活动不归档，转生材料和主线不算可重复委托', () => {
  const h = new QuestHistory().forPlayer('甲');
  for (const id of ['sot','ljot','lfeot']) {
    assert(circuits.has(id));
    assert(!onceOnly({ id, title: '跑图（能反复做）' }));
    h.set(id,'已跑完');
    assert.equal(h.get(id), undefined);
  }
  assert(!onceOnly({ id:'tshards', title:'魔界之门的碎片（可重复）' }));
  assert(!onceOnly({ id:'m170', title:'寻找乌力王' }));
  assert(onceOnly({ id:'ljpil', title:'皮尔的勇士火锅' }));
});

test('记录在同一角色重新登录后保留，手动标记可撤销', () => {
  const h = new QuestHistory().forPlayer('甲');
  h.set('gjba','JBA认定证');
  h.set('ljpot','');
  assert.equal(h.forPlayer('乙').get('gjba'), undefined);
  const reload = new QuestHistory().forPlayer('甲');
  assert.equal(reload.get('gjba'), 'JBA认定证');
  assert.equal(reload.get('ljpot'), '');
  reload.set('ljpot',undefined);
  assert.equal(h.forPlayer('甲').get('ljpot'), undefined);
});

test('母亲的日记按角色记住交付，使用眼泪后仍完成，服务端解锁也算凭据', async () => {
  globalThis.window = {};
  const { QuestPanel } = await import('../src/ui/quest.ts');
  const panel = Object.create(QuestPanel.prototype);
  const state = (name, item, flags) => {
    panel.history = new QuestHistory();
    panel.habitats = flags;
    const ctx = { name, level: 50, floor: 6000, end: n => n === 4, now: () => false,
      has: n => n === item, equipped: () => false, pets: [], memo: () => [], count: () => 0,
      compHas: () => '', seen: () => false };
    return panel.rows(ctx).find(r => r.q.id === 'lsdia').s.kind;
  };
  assert.equal(state('丙', '母亲的日记'), 'doing');
  assert.equal(state('丙', '真诚的眼泪'), 'done');
  assert.equal(state('丙'), 'done');
  assert.equal(state('丁', null, 0), 'todo');
  assert.equal(state('丁', null, 1 << 3), 'done');
  new QuestHistory().forPlayer('戊').set('lsdia', '');
  assert.equal(state('戊', null, 0), 'done');
});

test('两项交付在奖励用掉、标记暂缺时不回到推荐，其他角色不受影响', async () => {
  globalThis.window = {};
  const { QuestPanel } = await import('../src/ui/quest.ts');
  const p = Object.create(QuestPanel.prototype);
  p.history = new QuestHistory();
  const c = { name: '己', level: 80, floor: 6000, end: n => n === 4, now: () => false,
    has: n => n === '富商的货物', equipped: () => false, pets: [], memo: () => [], count: () => 0,
    compHas: () => '', seen: () => false };
  p.ctx = () => c;
  const states = () => p.rows(c).filter(r => ['lsdia','lsgai'].includes(r.q.id)).map(r => r.s.kind).sort();
  assert.deepEqual(states(), ['doing','todo']);
  p.onExchange('拿到母亲的日记。');
  assert.deepEqual(states(), ['doing','todo']);
  p.onExchange('拿到真诚的眼泪。');
  p.onExchange('拿到宠物忠诚肉片。');
  assert.deepEqual(states(), ['done','done']);
  c.name = '庚';
  assert.deepEqual(states(), ['doing','todo']);
  c.habitats = p.habitats = 10;
  assert.deepEqual(states(), ['done','done']);
  c.habitats = p.habitats = undefined;
  p.history = new QuestHistory();
  assert.deepEqual(states(), ['done','done']);
});
