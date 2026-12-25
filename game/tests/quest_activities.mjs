import assert from 'node:assert/strict';
import test from 'node:test';
import data from '../src/data/quest_activities.json' with { type:'json' };
import { COMPANION_DEFS } from '../src/companion/types.ts';
import { HANDBOOK, RECRUIT_ENTRY } from '../src/ui/quest_handbook.ts';
import { ACTIVITY_QUESTS } from '../src/ui/quest_activities.ts';

globalThis.location = { port:'5180' };
globalThis.window = {};
const { QUESTS } = await import('../src/ui/quest.ts');
const state = (id, extra = {}, items = []) => QUESTS.find(q => q.id === id).state({
  gold:100000, level:140, pets:[], end:n => n === 4, now:() => false, compHas:() => '',
  has:name => items.includes(name), count:name => items.filter(s => s === name).length, ...extra,
});

test('三村守护石从暗号门一路指向梦德，取石后先交卡坦再交霍特尔', () => {
  const goal = (floor, items = []) => state('e9', { floor, now:n => [9,10,11].includes(n) }, items).step.where;
  for (const floor of [100,11101,11102,11103,11104,11105,11106,11107]) {
    const w = goal(floor);
    assert.deepEqual([w.floor,w.x,w.y], [11107,24,6]);
  }
  assert.equal(goal(11107, ['卡坦的保护石','霍特尔的保护石']).floor, 1400);
  assert.equal(goal(1400, ['霍特尔的保护石']).floor, 1300);
});

test('手册的每条任务都有效，覆盖全部活动和装备挑战', () => {
  const ids = Object.values(HANDBOOK).flat().flatMap(t => t.quests ?? []);
  for (const id of ids) assert.equal(QUESTS.filter(q => q.id === id).length, 1, id);
  for (const q of [...ACTIVITY_QUESTS,...QUESTS.filter(q => q.id.startsWith('gear-'))]) assert.ok(ids.includes(q.id), q.id);
});
test('玩法手册招募石器队友集中入口与四位AI伙伴代码数据一致', () => {
  const chapter = HANDBOOK[RECRUIT_ENTRY.book]?.[RECRUIT_ENTRY.index];
  assert.ok(chapter);
  assert.match(chapter.title, /招募石器队友/);
  assert.deepEqual(chapter.quests, ['e15', 'e16', 'e13', 'g20', 'twind']);
  assert.deepEqual(
    chapter.places.map(({ floor, x, y }) => ({ floor, x, y })),
    COMPANION_DEFS.map(({ home: { floor, x, y } }) => ({ floor, x, y })),
  );
  const text = Array.isArray(chapter.guide) ? chapter.guide.join('\n') : chapter.guide;
  for (const { home } of COMPANION_DEFS) {
    assert.ok(text.includes(home.place), home.place);
    assert.ok(text.includes(`${home.x},${home.y}`), `${home.x},${home.y}`);
  }
  for (const keyword of ['恐龙博士', '萨顿', '强恩', '玄黄的洞窟', '邀请入队']) {
    assert.ok(text.includes(keyword), keyword);
  }
});
test('撤下自创装备战，保留魔王存档顺序和移除指定兑换任务', () => {
  for (const n of [0,1,2,3,8,9,10,11,12,13,14]) assert.ok(!QUESTS.some(q=>q.id==='gear-'+n));
  assert.equal(state('gear-5',{gear:16}).kind,'locked');
  assert.equal(state('gear-5',{gear:16<<16}).kind,'todo');
  assert.ok(!QUESTS.some(q=>q.id==="gear-bank"));
  assert.deepEqual(Object.values(HANDBOOK).flat().filter(t => t.checkin).map(t => t.title.split(' · ')[0]).sort(), ['每日签到', '神社积分抽奖']);
});
test('61～132层按分段、传入坐标和守卫位置追踪', () => {
  assert.equal(data.guards.length,72);
  for (const {number:n,place,entryX,entryY} of data.guards) {
    const flags = n < 81 ? 152 : n < 121 ? 153 : 154;
    for (const [x,y] of [[entryX,entryY],[place.x,place.y]]) {
      const r = state('activity-hero',{floor:place.floor,x,y,end:i => i === flags && (n < 81 || n > 100 && n < 121),now:i => i === flags && (n > 80 && n <= 100 || n > 120)});
      assert.deepEqual(r.step.where,place,'第'+n+'层');
    }
  }
});
test('四路召唤依次指向牙齿、古斯特、头目、交付与领奖', () => {
  for (const [i,name] of ['帖尼布','帖尼贝','帖尼恩','帖尼斯'].entries()) {
    const c = {angel:[i+1,2],end:n=>[224,225].includes(n),now:n=>[225,226].includes(n)};
    const bag = ['精灵勇者信物','不可思议的贝壳','燃烧的火把'];
    const next = () => state('activity-angel',c,bag).step;
    assert.match(next().text,/0\/5/);
    bag.push(...Array(5).fill('魔兽'+name+'的牙'));
    assert.equal(next().where.who,'古斯特');
    c.floor = 158+2*i;
    assert.equal(next().where.who,name+'头目');
    bag.push('魔兽'+name+'头目的牙');
    assert.match(next().text,/交给/);
    c.angel[1] = 3;
    assert.equal(next().where.who,'流浪旅人');
  }
});
test('23项村庄委托、三职业制作与中秋材料分流', () => {
  assert.equal(data.orders.length,23);
  for(const order of data.orders) {
    const s = state('activity-pet-'+order.floor,{},[order.name]).step;
    assert.equal(s.where.who,'委托管理员');
    for(const target of order.targets) assert.ok(s.text.includes(target.name));
  }
  for(const [prof,floor] of [[1,8216],[2,8218],[3,8217]]) assert.equal(state('activity-guild',{prof}).step.where.floor,floor);
  assert.equal(state('activity-moon').step.where.y,61);
  assert.equal(state('activity-moon',{},['苦涩的调味粉']).step.where.y,44);
  assert.equal(state('activity-reception',{floor:1000}).kind,'locked');
  assert.equal(state('activity-reception',{floor:887}).step.where.x,59);
});

test('职业13级和26级按本人职业和领取进度提示，不读取剩余技能点', () => {
  for (const [prof, floor, total] of [[1,8216,15],[2,8218,14],[3,8217,14]]) {
    const check = (profLevel, done = 0) => state('gear-mastery-' + prof,{
      prof, profLevel, end:n=>n===144+prof, guildGear:14 | (done << (4+6*(prof-1))),
    });
    const first = total - 7;
    assert.equal(check(12).kind,'locked');
    assert.equal(check(13).kind,'doing');
    assert.equal(check(25,first-1).kind,'doing');
    assert.equal(check(25,first).kind,'locked');
    assert.equal(check(26,first).kind,'doing');
    assert.equal(check(26,38).kind,'done');
    assert.equal(check(26).kind,'doing');
    assert.equal(check(26).step.where.floor,floor);
    assert.ok(check(26,3).step.text.includes('3/'+total));
    assert.equal(check(26,total).kind,'done');
    assert.equal(state('gear-mastery-'+prof).kind,'locked');
  }
});

test('白虎骑乘只认四种胜场，领取记录不抵胜场，转生后保留解锁', () => {
  const trial = (trans, level, wins) => state('beast-trials', { trans, level, end:n => wins.includes(n) });
  assert.equal(trial(4, 140, []).kind, 'locked');
  assert.equal(trial(5, 139, []).kind, 'locked');
  assert.equal(trial(5, 140, [129,130,131,132]).kind, 'todo');
  for (let missing = 216; missing <= 219; missing++) {
    const s = trial(6, 140, [216,217,218,219].filter(n => n !== missing));
    assert.equal(s.kind, 'doing');
    assert.equal(s.step.where.x, 37 + 2 * (missing - 216));
  }
  assert.equal(trial(6, 1, [216,217,218,219]).kind, 'done');
});
