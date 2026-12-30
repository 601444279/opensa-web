import assert from 'node:assert/strict';
import test from 'node:test';

globalThis.location = { port: '5280' };
globalThis.window = {};
const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
const { PokedexWindow, DEX_REWARDS } = await import('../src/ui/pokedex.ts');
const { Panels, previewDirs, bindPreviewTurn } = await import('../src/ui/panels.ts');
const { POKEDEX_PETS, autoCatch } = await import('../src/ui/auto_catch.ts');

test('北方洞窟地下二楼只采用生效的 645 区，保留地下一楼低等级雷龙', () => {
  for (const name of ['布洛多斯', '布拉奇多斯', '斯天多斯', '邦恩多斯']) {
    const pet = POKEDEX_PETS.find(p => p.name === name);
    for (const [fl, low] of [[5505, 95], [5506, 90]]) {
      const caught = autoCatch.encountersOf(fl).filter(p => p.name === name);
      const zones = pet.zones.filter(z => z.fl === fl);
      for (const list of [caught, zones])
        assert.deepEqual(list.map(e => [e.lvMin, e.lvMax]), [[low, 105]], name + ' ' + fl);
    }
  }
  const green = POKEDEX_PETS.find(p => p.name === '奥卡洛斯');
  assert.deepEqual(green.how.filter(h => h.fl === 5505 && h.kind === 'item').map(h => [h.x, h.y]), [[31, 51]]);
});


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
  const expected = [...family,100374,101576,100872,
    100327,100328,100329,100330,100351,100352,100353,100354,100396];
  assert.deepEqual(new Set(mounts.map(p=>p.gfx)),new Set(expected));
  assert.equal(mounts.length,26);
  assert.ok(!mounts.some(p => p.no === 524 || [100370,100369,100904].includes(p.gfx)));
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
    assert.match(p.how[0].text,/领到金布伊.*100 题.*谜之箱子/);
  }
  w.recordPets([{name:'左迪洛斯',gfx:100372}]);
  assert.equal(w.isLit(w.filtered()[0]),true);
});

test('没见过的蓝暴保留剪影和未点亮状态，带路去认定场交箱子', async () => {
  store.clear();
  const w = album();
  w.favorites = new Set();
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
      if ((p.deployTrans ?? 0) > required) {
        assert.equal(w.catchTag(p, true).textContent, '新宠一转可出战');
        w.getTrans = () => p.deployTrans;
      }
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
  dexSeen[14] = (1 << 19) | 0xff00; // 八个已移除位不计数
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
  assert.deepEqual(ids.splice(442, 8), [2448,2449,2455,2456,3028,3029,3030,3031]);
  assert.match(patch, /CHAR_DEX_LAST \? 0xf00ff/);
  const turns = readFileSync(new URL('../../tools/server_build/patches/0244-pet-turns.patch', import.meta.url), 'utf8');
  for (const r of DEX_REWARDS)
    assert.ok((r.enemy === 15474 ? turns : patch).includes(`{${r.enemy}, ${Math.ceil(ids.length * r.percent / 100)}, ${r.trans}}`));
  assert.deepEqual(ids, POKEDEX_PETS.map(p => p.no));
  assert.equal(new Set(ids).size, 446);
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

test('宠物预览方向提取与单击转向只循环现有方向素材且保持动画', () => {
  const spr = {
    actions: {
      3: {
        0: { time: 800, frames: [{ bmp: 1 }] },
        2: { time: 800, frames: [{ bmp: 2 }] },
        5: { time: 800, frames: [] },
        6: { time: 800, frames: [{ bmp: 3 }] },
      },
      4: {
        2: { time: 800, frames: [{ bmp: 11 }, { bmp: 12 }] },
        6: { time: 800, frames: [{ bmp: 13 }, { bmp: 14 }] },
      },
    },
  };
  assert.deepEqual(previewDirs(spr, 3), [0, 2, 6]);
  assert.deepEqual(previewDirs(spr, 4), [2, 6]);
  assert.deepEqual(previewDirs(spr, 9), [0, 2, 6]);

  const view = { dir: 0, action: 4, canvas: { style: {}, title: '', onclick: undefined } };
  bindPreviewTurn(view, spr);
  assert.equal(view.canvas.style.pointerEvents, 'auto');
  assert.equal(view.canvas.style.cursor, 'pointer');
  let stopped = 0;
  view.canvas.onclick({ stopPropagation() { stopped++; } });
  assert.equal(view.dir, 6);
  view.canvas.onclick({ stopPropagation() { stopped++; } });
  assert.equal(view.dir, 2);
  view.canvas.onclick({ stopPropagation() { stopped++; } });
  assert.equal(view.dir, 6);
  assert.equal(view.action, 4);
  assert.equal(stopped, 3);

  const single = { dir: 0, action: 3, canvas: { style: {}, title: '', onclick: undefined } };
  bindPreviewTurn(single, { actions: { 3: { 0: { frames: [{ bmp: 1 }] } } } });
  assert.equal(single.canvas.onclick, undefined);
  assert.equal(single.canvas.style.pointerEvents, undefined);
});

test('图鉴详情大图与宠物面板状况页预览单击切换朝向，列表缩略图和面板重绘不受影响', async () => {
  const makeNode = (tag, cls = '') => {
    const classes = new Set(cls ? cls.split(/\s+/).filter(Boolean) : []);
    const node = {
      tag,
      className: cls,
      dataset: {},
      style: { setProperty(k, v) { this[k] = v; } },
      children: [],
      get firstChild() { return this.children[0] ?? null; },
      classList: {
        add(...xs) { xs.forEach(x => classes.add(x)); node.className = [...classes].join(' '); },
        remove(...xs) { xs.forEach(x => classes.delete(x)); node.className = [...classes].join(' '); },
        contains(x) { return classes.has(x); },
        toggle(x, on) { const next = on ?? !classes.has(x); if (next) classes.add(x); else classes.delete(x); node.className = [...classes].join(' '); return next; },
      },
      querySelector: () => makeNode('span'),
      get firstElementChild() { return null; },
      setAttribute(k, v) { this[k] = v; },
      addEventListener() {},
      append(...xs) { this.children.push(...xs); },
      appendChild(x) { this.children.push(x); return x; },
      replaceChildren(...xs) { this.children = [...xs]; },
      remove() {},
    };
    return node;
  };
  const oldDoc = globalThis.document;
  const oldFetch = globalThis.fetch;
  const oldRaf = globalThis.requestAnimationFrame;
  const oldCaf = globalThis.cancelAnimationFrame;
  const oldImage = globalThis.Image;
  const cancelled = [];
  let rafId = 1;
  const sprData = {
    spr: 199901,
    actions: {
      3: {
        0: { time: 800, frames: [{ bmp: 1, w: 10, h: 10, ox: 0, oy: 0, dx: 0, dy: 0 }, { bmp: 2, w: 10, h: 10, ox: 0, oy: 0, dx: 0, dy: 0 }] },
        3: { time: 800, frames: [{ bmp: 3, w: 10, h: 10, ox: 0, oy: 0, dx: 0, dy: 0 }, { bmp: 4, w: 10, h: 10, ox: 0, oy: 0, dx: 0, dy: 0 }] },
        6: { time: 800, frames: [{ bmp: 5, w: 10, h: 10, ox: 0, oy: 0, dx: 0, dy: 0 }, { bmp: 6, w: 10, h: 10, ox: 0, oy: 0, dx: 0, dy: 0 }] },
      },
    },
  };
  globalThis.document = {
    documentElement: makeNode('html', 'skin'),
    querySelector: () => null,
    createElement: (tag) => makeNode(tag),
    createComment: () => makeNode('#comment'),
  };
  globalThis.fetch = async (url) => ({
    ok: String(url).includes('/api/spr/199901.json'),
    json: async () => sprData,
  });
  globalThis.requestAnimationFrame = () => rafId++;
  globalThis.cancelAnimationFrame = (id) => { cancelled.push(id); };
  globalThis.Image = class { src = ''; };
  try {
    // 图鉴：详情大图可单击转向，列表缩略图不绑转向
    const w = album();
    w.previews = new Map();
    const bigSlot = makeNode('span', 'px-big');
    bigSlot.dataset.preview = '199901';
    const thumbSlot = makeNode('span', 'px-thumb');
    thumbSlot.dataset.preview = '199901';
    await w.playIcon(bigSlot);
    await w.playIcon(thumbSlot);
    const bigView = w.previews.get(bigSlot);
    const thumbView = w.previews.get(thumbSlot);
    assert.equal(bigView.action, 3);
    assert.equal(bigView.dir, 0);
    assert.equal(typeof bigView.canvas.onclick, 'function');
    assert.equal(thumbView.canvas.onclick, undefined);
    bigView.canvas.onclick({ stopPropagation() {} });
    assert.equal(bigView.dir, 3);
    bigView.canvas.onclick({ stopPropagation() {} });
    assert.equal(bigView.dir, 6);
    bigView.canvas.onclick({ stopPropagation() {} });
    assert.equal(bigView.dir, 0);
    assert.equal(cancelled.length, 0);

    // 宠物面板状况页：单击转向并在状态包重绘时保持朝向与动画
    const pet = {
      name: '乌力', freeName: '', gfx: 199901, level: 10, exp: 100, maxExp: 200,
      hp: 80, maxHp: 80, mp: 10, maxMp: 10, atk: 20, def: 15, quick: 12, ai: 100,
      earth: 50, water: 50, fire: 0, wind: 0, maxSkill: 7,
    };
    const panels = Object.assign(Object.create(Panels.prototype), {
      petBox: makeNode('div', 'panel'), petTeam: Object.assign(makeNode('div'), {querySelectorAll: () => []}),
      petPage: 'status',
      petNo: 0,
      viewing: 'self',
      status: { player: { ridePetNo: -1 }, pets: [pet], petState: [0], petSkills: [[]], battlePet: -1, items: [] },
      members: () => [],
      battleMount: () => undefined,
    });
    panels.renderPetsSkin();
    await new Promise(r => setTimeout(r, 0));
    const pv = panels.petPreview;
    assert.ok(pv);
    assert.equal(pv.view.canvas.style.pointerEvents, 'auto');
    assert.equal(pv.view.canvas.style.cursor, 'pointer');
    assert.equal(pv.view.dir, 0);
    pv.view.canvas.onclick({ stopPropagation() {} });
    assert.equal(pv.view.dir, 3);
    panels.renderPetsSkin();
    assert.equal(panels.petPreview, pv);
    assert.equal(panels.petPreview.view.dir, 3);
    assert.equal(cancelled.length, 0);
  } finally {
    if (oldDoc === undefined) delete globalThis.document; else globalThis.document = oldDoc;
    if (oldFetch === undefined) delete globalThis.fetch; else globalThis.fetch = oldFetch;
    if (oldRaf === undefined) delete globalThis.requestAnimationFrame; else globalThis.requestAnimationFrame = oldRaf;
    if (oldCaf === undefined) delete globalThis.cancelAnimationFrame; else globalThis.cancelAnimationFrame = oldCaf;
    if (oldImage === undefined) delete globalThis.Image; else globalThis.Image = oldImage;
  }
});

test('骑乘训练师下发 SHOWRIDEPET 空文本窗口时打开图鉴可骑筛选且不弹空白对话', async () => {
  const { DialogUI } = await import('../src/ui/dialog.ts');
  const { WIN, BTN } = await import('../src/net/session.ts');
  assert.equal(WIN.SHOWRIDEPET, 30);

  const oldDoc = globalThis.document;
  const makeEl = (tag) => {
    const classes = new Set();
    return {
      tagName: tag.toUpperCase(),
      hidden: false,
      scrollTop: 0,
      value: '',
      children: [],
      classList: {
        add: (...cs) => cs.forEach(c => classes.add(c)),
        remove: (...cs) => cs.forEach(c => classes.delete(c)),
        contains: c => classes.has(c),
      },
      appendChild(c) { this.children.push(c); return c; },
      replaceChildren(...cs) { this.children = cs; },
    };
  };
  globalThis.document = { createElement: makeEl };
  try {
    const host = makeEl('div');
    const dialog = new DialogUI(host);
    const box = makeEl('div');
    box.hidden = true;
    box.classList.add('reward-page', 'progress-page');
    let rendered = 0, opened = 0;
    const w = Object.assign(album(), {
      box,
      searchInput: { value: '蓝暴' },
      query: '蓝暴',
      tab: 'all',
      detailEl: { scrollTop: 99 },
      render() { rendered++; },
      onOpenChange(open) { if (open) opened++; },
    });
    const showRideWin = { type: WIN.SHOWRIDEPET, buttons: BTN.OK, seqno: -1, objindex: -1, text: '' };

    // 未接入 special 时也不弹出空白普通对话框
    dialog.show(showRideWin);
    assert.equal(dialog.isOpen, false);

    // 接入后：忽略非 SHOWRIDEPET 窗口，接管 SHOWRIDEPET 并打开图鉴「可骑」筛选
    dialog.special = (win) => w.handle(win);
    assert.equal(w.handle({ type: WIN.MESSAGE, buttons: BTN.OK, seqno: -1, objindex: -1, text: 'hi' }), false);
    assert.equal(w.isOpen, false);

    dialog.show(showRideWin);
    assert.equal(dialog.isOpen, false);
    assert.equal(w.isOpen, true);
    assert.equal(w.tab, 'ride');
    assert.equal(w.query, '');
    assert.equal(w.searchInput.value, '');
    assert.equal(w.detailEl.scrollTop, 0);
    assert.equal(box.classList.contains('reward-page'), false);
    assert.equal(box.classList.contains('progress-page'), false);
    assert.equal(rendered, 1);
    assert.equal(opened, 1);
    assert.equal(w.filtered().length, 26);
  } finally {
    if (oldDoc === undefined) delete globalThis.document; else globalThis.document = oldDoc;
  }
});
