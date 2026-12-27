import test from 'node:test';
import assert from 'node:assert/strict';

// 轻量 DOM 与存储桩，供 PokedexWindow 在 node --test 下无浏览器运行。
class FakeClassList {
  #set = new Set();
  constructor(cls = '') { for (const c of cls.split(/\s+/).filter(Boolean)) this.#set.add(c); }
  add(...cs) { cs.forEach(c => this.#set.add(c)); }
  remove(...cs) { cs.forEach(c => this.#set.delete(c)); }
  contains(c) { return this.#set.has(c); }
  toggle(c, force) {
    const on = force === undefined ? !this.#set.has(c) : Boolean(force);
    if (on) this.#set.add(c); else this.#set.delete(c);
    return on;
  }
  toString() { return [...this.#set].join(' '); }
}

class FakeEl {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.parentNode = null;
    this.dataset = {};
    this.style = { setProperty() {} };
    this.attrs = new Map();
    this._cls = new FakeClassList();
    this.hidden = false;
    this.disabled = false;
    this.textContent = '';
    this.value = '';
    this.checked = false;
    this.scrollTop = 0;
    this.scrollHeight = 0;
    this.clientHeight = 100;
    this.id = '';
    this.title = '';
    this.type = '';
    this.placeholder = '';
  }
  get className() { return this._cls.toString(); }
  set className(v) { this._cls = new FakeClassList(v); }
  get classList() { return this._cls; }
  get firstChild() { return this.children[0] ?? null; }
  get isConnected() { return true; }
  appendChild(ch) { ch.parentNode = this; this.children.push(ch); return ch; }
  append(...chs) { for (const c of chs) if (c) this.appendChild(c); }
  replaceChildren(...chs) { this.children = []; this.append(...chs); }
  remove() {
    if (!this.parentNode) return;
    this.parentNode.children = this.parentNode.children.filter(c => c !== this);
    this.parentNode = null;
  }
  setAttribute(k, v) { this.attrs.set(k, String(v)); }
  getAttribute(k) { return this.attrs.get(k) ?? null; }
  focus() {}
  scrollIntoView() {}
  querySelectorAll(sel) {
    const out = [];
    const match = (n) => {
      if (sel === '[data-preview]') return 'preview' in n.dataset;
      if (sel.startsWith('.')) return n.classList.contains(sel.slice(1));
      return n.tagName === sel.toUpperCase();
    };
    const walk = (n) => {
      for (const c of n.children) {
        if (match(c)) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
  click() {
    let stopped = false;
    const ev = { stopPropagation() { stopped = true; } };
    this.onclick?.(ev);
    if (!stopped && this.parentNode) this.parentNode.click?.();
  }
}

const memStore = new Map();
globalThis.localStorage = {
  getItem: (k) => memStore.has(k) ? memStore.get(k) : null,
  setItem: (k, v) => { memStore.set(k, String(v)); },
  removeItem: (k) => { memStore.delete(k); },
  clear: () => { memStore.clear(); },
};
globalThis.document = {
  createElement: (tag) => new FakeEl(tag),
  body: new FakeEl('body'),
  getElementById: () => null,
};
globalThis.window = { setTimeout, clearTimeout };
globalThis.Image = class { src = ''; alt = ''; draggable = false; };

const { selectRole } = await import('../src/store.ts');
const { POKEDEX_PETS } = await import('../src/ui/auto_catch.ts');
const { PokedexWindow, resolveZoneTarget } = await import('../src/ui/pokedex.ts');

function byNo(no) {
  const p = POKEDEX_PETS.find(x => x.no === no);
  assert.ok(p, `应存在宠物 #${no}`);
  return p;
}

test('大象与金雷龙不可达导航落点修正为已验证可走可遇敌坐标，且保留原可达点', () => {
  const elephantRide = byNo(264); // 玛恩摩洛斯
  const elephantRed = byNo(263);  // 玛摩那斯
  const elephantQuarry = byNo(261); // 玛恩摩
  const goldThunder = byNo(254);  // 斯天多斯
  const pinkThunder = byNo(255);  // 邦恩多斯

  const z378 = elephantRide.zones.find(z => z.fl === 300 && z.x === 137 && z.y === 56);
  const z607 = elephantRide.zones.find(z => z.fl === 300 && z.x === 123 && z.y === 232);
  const z379 = elephantRide.zones.find(z => z.fl === 300 && z.x === 105 && z.y === 139);
  assert.ok(z378 && z607 && z379);
  assert.deepEqual([resolveZoneTarget(z378).x, resolveZoneTarget(z378).y], [143, 58]);
  assert.deepEqual([resolveZoneTarget(z607).x, resolveZoneTarget(z607).y], [100, 232]);
  assert.deepEqual([resolveZoneTarget(z379).x, resolveZoneTarget(z379).y], [105, 139]);

  // 玛摩那斯 1 级出没同属 enc=378
  const z378Red = elephantRed.zones.find(z => z.fl === 300 && z.x === 137 && z.y === 56);
  assert.ok(z378Red);
  assert.deepEqual([resolveZoneTarget(z378Red).x, resolveZoneTarget(z378Red).y], [143, 58]);

  // 采石场大象 31901/31903/31904/31906/31907
  for (const [fl, ox, oy, nx, ny] of [
    [31901, 40, 40, 37, 40],
    [31903, 40, 40, 45, 38],
    [31904, 30, 35, 34, 34],
    [31906, 30, 30, 30, 34],
    [31907, 30, 25, 26, 25],
  ]) {
    const z = elephantQuarry.zones.find(x => x.fl === fl && x.x === ox && x.y === oy);
    assert.ok(z, `玛恩摩应有 (${fl}, ${ox}, ${oy})`);
    assert.deepEqual([resolveZoneTarget(z).x, resolveZoneTarget(z).y], [nx, ny]);
  }

  // 金雷龙（斯天多斯）与同区雷龙（邦恩多斯）
  const z652 = goldThunder.zones.find(z => z.fl === 500 && z.x === 548 && z.y === 515);
  const z648 = goldThunder.zones.find(z => z.fl === 5507 && z.x === 51 && z.y === 51);
  const z658 = goldThunder.zones.find(z => z.fl === 5507 && z.x === 44 && z.y === 24);
  const z640 = goldThunder.zones.find(z => z.fl === 5501 && z.x === 31 && z.y === 31);
  const z651 = goldThunder.zones.find(z => z.fl === 5510 && z.x === 30 && z.y === 30);
  const z638 = goldThunder.zones.find(z => z.fl === 500 && z.x === 256 && z.y === 326);
  assert.ok(z652 && z648 && z658 && z640 && z651 && z638);
  assert.deepEqual([resolveZoneTarget(z652).x, resolveZoneTarget(z652).y], [536, 499]);
  assert.deepEqual([resolveZoneTarget(z648).x, resolveZoneTarget(z648).y], [51, 46]);
  assert.deepEqual([resolveZoneTarget(z658).x, resolveZoneTarget(z658).y], [44, 20]);
  assert.deepEqual([resolveZoneTarget(z640).x, resolveZoneTarget(z640).y], [31, 29]);
  assert.deepEqual([resolveZoneTarget(z651).x, resolveZoneTarget(z651).y], [28, 28]);
  assert.deepEqual([resolveZoneTarget(z638).x, resolveZoneTarget(z638).y], [256, 326]);

  const z652Pink = pinkThunder.zones.find(z => z.fl === 500 && z.x === 548 && z.y === 515);
  assert.ok(z652Pink);
  assert.deepEqual([resolveZoneTarget(z652Pink).x, resolveZoneTarget(z652Pink).y], [536, 499]);
});

test('图鉴收藏按角色隔离持久化、支持收藏筛选，并保留带路寻路与修正坐标', () => {
  localStorage.clear();
  const host = new FakeEl('div');
  const elephant = byNo(264);
  const goldThunder = byNo(254);

  selectRole('acc1', '角色甲');
  const win = new PokedexWindow(host, '角色甲');
  win.open();

  // 1. 收藏玛恩摩洛斯和斯天多斯
  assert.equal(win.isFavorite(elephant), false);
  assert.equal(win.toggleFavorite(elephant), true);
  assert.equal(win.toggleFavorite(goldThunder), true);
  assert.equal(win.isFavorite(elephant), true);
  assert.equal(win.isFavorite(goldThunder), true);

  // 2. 切到「收藏」页签，列表仅含已收藏的两只
  const favTab = win.box.querySelectorAll('.px-tab').find(b => b.textContent === '收藏');
  assert.ok(favTab, '应存在「收藏」页签');
  favTab.click();
  const namesInFav = win.box.querySelector('.px-list').querySelectorAll('.px-nm').map(e => e.textContent);
  assert.deepEqual(namesInFav.sort(), ['斯天多斯', '玛恩摩洛斯']);

  // 3. 在收藏页签内点选玛恩摩洛斯并点击带路（未见过但可骑乘也会展示地区），验证寻路回调收到修正坐标
  const goCalls = [];
  win.onGoCatch = (pet, zone, autoIdle) => goCalls.push({ pet: pet.name, fl: zone.fl, x: zone.x, y: zone.y, autoIdle });
  const elephantRow = win.box.querySelector('.px-list').querySelectorAll('.px-item')
    .find(r => r.querySelector('.px-nm')?.textContent === '玛恩摩洛斯');
  assert.ok(elephantRow);
  elephantRow.click();
  const firstGo = win.box.querySelector('.px-detail').querySelector('.px-go');
  assert.ok(firstGo, '玛恩摩洛斯应保留带路按钮');
  firstGo.click();
  assert.equal(goCalls.length, 1);
  assert.deepEqual(goCalls[0], { pet: '玛恩摩洛斯', fl: 300, x: 143, y: 58, autoIdle: false });
  assert.equal(win.isOpen, false, '点击带路后应关闭图鉴');

  // 4. 切换到角色乙：收藏必须为空（按角色隔离）
  selectRole('acc1', '角色乙');
  win.bindCharacter('角色乙');
  win.open();
  assert.equal(win.isFavorite(elephant), false);
  assert.equal(win.isFavorite(goldThunder), false);
  const favTabB = win.box.querySelectorAll('.px-tab').find(b => b.textContent === '收藏');
  favTabB.click();
  assert.equal(win.box.querySelector('.px-list').querySelector('.px-empty')?.textContent, '还没有收藏宠物');

  // 5. 切回角色甲并新建实例：原收藏从 localStorage 持久恢复
  selectRole('acc1', '角色甲');
  const win2 = new PokedexWindow(new FakeEl('div'), '角色甲');
  assert.equal(win2.isFavorite(elephant), true);
  assert.equal(win2.isFavorite(goldThunder), true);

  // 6. 取消收藏并持久化
  assert.equal(win2.toggleFavorite(elephant), false);
  const win3 = new PokedexWindow(new FakeEl('div'), '角色甲');
  assert.equal(win3.isFavorite(elephant), false);
  assert.equal(win3.isFavorite(goldThunder), true);
});

test('一级布伊及同遇敌区(enc=38)霍特尔村围墙内不可达落点(623,178)修正为(608,208)', () => {
  const buyi = byNo(13); // 布伊
  const lv1Zone = buyi.zones.find(z => z.fl === 100 && z.x === 623 && z.y === 178);
  const otherZone = buyi.zones.find(z => z.fl === 100 && z.x === 535 && z.y === 336);
  assert.ok(lv1Zone && otherZone);
  assert.equal(lv1Zone.lvMin, 1);
  assert.deepEqual([resolveZoneTarget(lv1Zone).x, resolveZoneTarget(lv1Zone).y], [608, 208]);
  assert.deepEqual([resolveZoneTarget(otherZone).x, resolveZoneTarget(otherZone).y], [535, 336]);

  // 同属 enc=38 的 1 级宠（布比 #11、火鸡 #291、奇宝 #294）一并修正
  for (const no of [11, 291, 294]) {
    const z = byNo(no).zones.find(x => x.fl === 100 && x.x === 623 && x.y === 178);
    assert.ok(z, `宠物 #${no} 应有 100:(623,178) 遇敌区`);
    assert.deepEqual([resolveZoneTarget(z).x, resolveZoneTarget(z).y], [608, 208]);
  }

  // 图鉴中点击布伊「1~12级」地区的「带路」按钮，应带路到 (608, 208)
  localStorage.clear();
  selectRole('acc1', '布伊测试');
  const win = new PokedexWindow(new FakeEl('div'), '布伊测试');
  win.recordSeen([{ name: '布伊', gfx: buyi.gfx }]);
  win.open();
  const goCalls = [];
  win.onGoCatch = (pet, zone, autoIdle) => goCalls.push({ pet: pet.name, fl: zone.fl, x: zone.x, y: zone.y, autoIdle });
  const row = win.box.querySelector('.px-list').querySelectorAll('.px-item')
    .find(r => r.querySelector('.px-nm')?.textContent === '布伊');
  assert.ok(row);
  row.click();
  const zoneRows = win.box.querySelector('.px-detail').querySelectorAll('.px-zrow');
  const lv1Row = zoneRows.find(z => z.querySelector('.px-zlabel')?.textContent.includes('霍特尔村附近'));
  assert.ok(lv1Row, '应展示霍特尔村附近（1~12级）遇敌区');
  const goBtn = lv1Row.querySelector('.px-go');
  assert.ok(goBtn);
  goBtn.click();
  assert.equal(goCalls.length, 1);
  assert.deepEqual(goCalls[0], { pet: '布伊', fl: 100, x: 608, y: 208, autoIdle: false });
});

test('同名异形宠按原版编号区分，融合蛋不显示固定均评', () => {
  localStorage.clear();
  selectRole('dex', '原图鉴');
  const win = new PokedexWindow(new FakeEl('div'), '原图鉴');
  const pairs = [[993,256,135,382,'史奈克特'], [994,257,136,381,'葛利斯奈'], [995,258,121,383,'艾柏瑞']];
  win.recordSeen(POKEDEX_PETS);
  win.open();
  for (const [egg, a, normal, b, name] of pairs) {
    win.query = name;
    const pets = win.filtered();
    assert.deepEqual(pets.map(p => p.no).sort((a,b) => a-b), [normal, egg]);
    for (const [id, original] of [[egg,a],[normal,b]]) {
      win.renderDetail(byNo(id));
      const box = win.box.querySelector('.px-detail');
      assert.equal(box.querySelector('.px-dname').firstChild.textContent, `原${original}·${name}`);
      assert.equal(!!box.querySelector('.px-grow'), id === normal);
    }
  }
  const eggs = POKEDEX_PETS.filter(p => p.no >= 993 && p.no <= 1033);
  assert.equal(eggs.length, 41);
  for (const pet of eggs) {
    win.renderDetail(pet);
    assert.ok(win.box.querySelector('.px-detail').querySelectorAll('.px-muted').some(t => t.textContent.includes('亲本')));
  }
});
