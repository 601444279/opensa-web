import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.location = { port: '5280' };
globalThis.window = {};
const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
const { PokedexWindow, DEX_REWARDS } = await import('../src/ui/pokedex.ts');
const { POKEDEX_PETS } = await import('../src/ui/auto_catch.ts');

function album() {
  const w = Object.assign(Object.create(PokedexWindow.prototype), {
    box: { hidden: true }, caught: new Set(), seen: new Set(), earned: new Set(),
    tab: 'caught', getTrans: () => 1, rewardKey: 'test', renderReward: n => w.rememberEarned(n),
  });
  w.loadCaught();
  return w;
}

test('见过仅开放资料，获得才点亮，重复获得、放生和重载均不改变种数', () => {
  store.clear();
  const w = album(), pet = POKEDEX_PETS[0];
  assert.equal(w.known(pet), false);
  w.recordSeen([pet]);
  assert.equal(w.known(pet), true);
  assert.equal(w.hasKey(pet.name, pet.gfx), false);
  assert.equal(w.filtered().length, 0);
  w.recordPets([pet, pet]);
  w.recordPets([]);
  const reload = album();
  assert.equal(reload.hasKey(pet.name, pet.gfx), true);
  assert.deepEqual(reload.filtered(), [pet]);
});

test('15% 档只按实际获得数解锁，见过整本也不提前达标', () => {
  store.clear();
  const w = album(), r = DEX_REWARDS.find(r => r.percent === 15);
  const need = Math.ceil(POKEDEX_PETS.length * r.percent / 100);
  w.recordSeen(POKEDEX_PETS);
  w.recordPets(POKEDEX_PETS.slice(0, need - 1));
  assert.equal(w.earned.has(r.name), false);
  const last = POKEDEX_PETS[need - 1];
  w.recordPets([{ petId: last.no }]);
  assert.equal(w.hasKey(last.name, last.gfx), true);
  assert.equal(w.earned.has(r.name), true);
});

test('旧档三档已领记录保留原宠，不能重复领奖或直接点亮新宠', () => {
  store.clear();
  const names = ['布伊酷', '布里萨尔', '怀沃夫'];
  store.set('test', JSON.stringify(names));
  const w = album();
  for (const [i, name] of ['鲁贝莱欧', '贝里莱欧', '多帕莱欧'].entries()) {
    const r = DEX_REWARDS.find(r => r.percent === 55 + 5 * i);
    assert.equal(r.name, name);
    assert.equal(w.received(name, w.claimedRewards()), true);
    assert.equal(w.hasKey(name, r.gfx), false);
  }
  assert.deepEqual(w.claimedRewards(), names);
});

test('旧档四个独占档位只补缺，旧宠及已捕捉记录不受影响，重登按角色回执去重', () => {
  store.clear();
  const old = ['奇卡洛斯', '艾迪希洛', '查洛奇斯', '奇朋洛依'];
  const names = ['特洛可斯', '艾斯坦', '柏洛德', '雷比特'];
  store.set('test', JSON.stringify(old));
  const w = album();
  for (const [i, name] of names.entries()) {
    const r = DEX_REWARDS.find(r => r.percent === (i+1)*10);
    assert.equal(r.name, name);
    assert.equal(r.enemy, 15478 + i);
    assert.ok(w.makeup(name, w.claimedRewards()));
    assert.ok(!w.makeup(name, []));
    w.circuit = { dexAwards: 1 << i };
    assert.ok(!w.makeup(name, w.claimedRewards()));
    w.circuit = { dexAwards: 0 };
    w.recordPets([{petId: POKEDEX_PETS.find(p => p.name === name).no}]);
    w.recordPets([]);
    const reload = album();
    assert.ok(!reload.makeup(name, reload.claimedRewards()));
    assert.ok(reload.received(name, reload.claimedRewards()));
  }
  assert.deepEqual(w.claimedRewards(), old);
  assert.equal(w.claimedTiers(['乌力布鲁', '奇卡洛斯']), 2);
  assert.equal(w.claimedTiers(['乌力布鲁', '奇卡洛斯', '特洛可斯']), 2);
});

test('可骑页按人物可用的造型列全坐骑，十座庄园都有来源，未点亮也能查蓝暴', () => {
  store.clear();
  const w = album();
  w.tab = 'ride';
  const mounts = w.filtered();
  const family = [100358,100362,100279,100288,100283,100346,100310,100372,100373,101532];
  const expected = [...family,100374,101576,100370,100369,100904,100872,
    100327,100328,100329,100330,100351,100352,100353,100354,100396];
  assert.deepEqual(new Set(mounts.map(p=>p.gfx)),new Set(expected));
  assert.equal(mounts.length,30);
  for (const p of mounts) {
    assert.ok(p.rideNote && (p.zones.length || p.how.some(h=>h.fl && h.text)),p.name);
    assert.equal(p.rideNote.includes('庄园'),family.includes(p.gfx),p.name);
  }
  for (const query of ['左迪洛斯','佐迪洛斯','蓝暴','302']) {
    w.query = query;
    const [p] = w.filtered();
    assert.equal(p.no,302);
    assert.equal(w.known(p),false);
    assert.deepEqual(p.how.map(h=>[h.fl,h.x,h.y]),[[812,32,24]]);
    assert.match(p.how[0].text,/77 级金布伊.*100 题.*谜之箱子/);
  }
  w.recordPets([{name:'左迪洛斯',gfx:100372}]);
  assert.equal(w.isLit(w.filtered()[0]),true);
});

test('没见过的蓝暴保留剪影和未点亮状态，带路去认定场交箱子', async () => {
  store.clear();
  const w = album();
  const p = POKEDEX_PETS.find(p=>p.no===302);
  const old = globalThis.document;
  const elements = [];
  globalThis.document = { createElement(tag) {
    const node = {tag, dataset:{}, setAttribute(k,v){this[k]=v;}, children:[], append(...xs){this.children.push(...xs);}, appendChild(x){this.append(x);}};
    elements.push(node);
    return node;
  }};
  try {
    let goal;
    w.close = ()=>{};
    w.onGoPlace = h=>{goal=h;};
    w.io = {observe(slot){assert.equal(slot.dataset.preview, String(p.gfx));}};
    w.detailEl = {querySelectorAll:()=>[],replaceChildren(...nodes){assert.equal(nodes.length,2);}};
    w.renderDetail(p);
    assert.ok(elements.some(e=>e.role==='img' && e.className.includes('silhouette') && e['aria-label']===p.name));
    const go = elements.find(e=>e.tag==='button' && e.textContent==='带路');
    go.onclick();
    assert.deepEqual([goal.fl,goal.x,goal.y],[812,32,24]);
    assert.equal(w.isLit(p),false);
  } finally { globalThis.document = old; }
});

test('捕捉转数未达标只显示门槛，达标显示原难度', () => {
  const w = album();
  const original = globalThis.document;
  globalThis.document = { createElement: () => ({}) };
  try {
    for (const p of POKEDEX_PETS) {
      const required = p.minTrans ?? 0;
      if (required) {
        w.getTrans = () => required - 1;
        const tag = w.catchTag(p, true);
        assert.equal(tag.textContent, `需${'零一二三四五六'[required]}转才能捕捉`, p.name);
        assert.equal(tag.className, 'px-tag catch-locked');
        assert.equal(tag.title, undefined);
        assert.equal(w.catchTag(p, false).textContent, tag.textContent);
      }
      w.getTrans = () => required;
      assert.equal(w.catchTag(p, false), null);
      assert.equal(w.catchTag(p, true).textContent, p.get >= 5 ? '捕捉易' : p.get >= 0 ? '捕捉中' : '捕捉难', p.name);
    }
  } finally {
    if (original === undefined) delete globalThis.document;
    else globalThis.document = original;
  }
});

test('图鉴16档回执独立，未到账、错误档位和旧记录不会误认本次成功', () => {
  store.clear();
  const w = album();
  const ids = [15478,15479,15480,15481,15414,15422,15159,15163,15169,15473,15474,15475,15443,15444,15434,15435];
  assert.equal(ids.length, DEX_REWARDS.length);
  for (const [i, enemy] of ids.entries()) {
    w.circuit = { dexAwards: 1 << i };
    assert.deepEqual(w.claimedRewards(), [DEX_REWARDS.find(r => r.enemy === enemy).name]);
  }
  w.claiming = { enemy: 15414 };
  w.refreshCollection = () => {};
  w.syncCollection(0, { dexAwards: 1, seen: 0 });
  assert.ok(w.claiming);
  w.syncCollection(0, { dexAwards: 17, seen: 0 });
  assert.equal(w.claiming, undefined);
  assert.equal(w.claimedRewards().length, 2);
  w.claiming = { enemy: 15414 };
  w.syncCollection(0, { dexAwards: 17, seen: 0 });
  assert.equal(w.claiming, undefined);
  assert.equal(store.get('test'), undefined);
});

test('历史收集位与本地图鉴取并集，奖励资格只按角色确认种数', () => {
  store.clear();
  const w = album();
  w.refreshCollection = () => {};
  w.recordPets([{petId: POKEDEX_PETS[1].no}]);
  const dexSeen = Array(15).fill(0);
  dexSeen[0] = 1;
  dexSeen[14] = 1 << 19;
  w.syncCollection(0, {seen:0, pity:0, dexSeen, dexAwards:0});
  assert.equal(w.verifiedCount(),2);
  assert.equal(w.filtered().length,3);
  w.syncCollection(0, {seen:0, pity:0, dexSeen:[3,...dexSeen.slice(1)], dexAwards:0});
  assert.equal(w.verifiedCount(),3);
});

test('角色收集位与客户端图鉴逐种对应，变体不另占位置', async () => {
  const {readFileSync} = await import('node:fs');
  const patch = readFileSync(new URL('../../tools/server_build/patches/0198-dex-receipts.patch', import.meta.url), 'utf8');
  const ids = patch.split('species[] = {')[1].split('};')[0].match(/\d+/g).map(Number);
  assert.deepEqual(ids, POKEDEX_PETS.map(p => p.no));
  assert.equal(new Set(ids).size, 454);
});

test('旧角色十二档以服务端进度为准，保留旧记录且四档既有回执不重发', () => {
  store.clear();
  const old = JSON.stringify(DEX_REWARDS.map(r => r.name));
  store.set('test', old);
  const w = album();
  w.getTrans = () => 6;
  w.circuit = { dexSeen: [0x3fffff], dexAwards: 15 };
  assert.equal(w.readyRewards().length, 0);
  w.circuit.dexSeen = [0x7fffff];
  assert.deepEqual(w.readyRewards().map(r => r.enemy), [15414]);
  w.circuit.dexSeen = Array(15).fill(0x7fffffff);
  assert.equal(w.readyRewards().length, 12);
  w.circuit.dexAwards = 65535;
  assert.equal(w.readyRewards().length, 0);
  assert.equal(store.get('test'), old);
});
