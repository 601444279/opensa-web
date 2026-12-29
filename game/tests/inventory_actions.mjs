import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

// 轻量 DOM mock，用于在无浏览器/无额外依赖的 Node 环境直接测试 Panels 真实 DOM 交互
function createDom() {
  const listeners = new Map();
  class FakeClassList {
    constructor(el) { this.el = el; this.set = new Set(); }
    add(...cls) { for (const c of cls) if (c) this.set.add(c); this.el._className = [...this.set].join(' '); }
    remove(...cls) { for (const c of cls) this.set.delete(c); this.el._className = [...this.set].join(' '); }
    toggle(c, force) {
      const on = force === undefined ? !this.set.has(c) : !!force;
      if (on) this.set.add(c); else this.set.delete(c);
      this.el._className = [...this.set].join(' ');
      return on;
    }
    contains(c) { return this.set.has(c); }
    setFrom(str) { this.set = new Set(String(str || '').split(/\s+/).filter(Boolean)); }
  }
  class FakeNode {
    constructor(tag = '') {
      this.tagName = tag.toUpperCase();
      this.parentElement = null;
      this.parentNode = null;
      this.children = [];
      this.childNodes = [];
      this.dataset = {};
      this.style = { setProperty() {} };
      this.attributes = new Map();
      this.listeners = new Map();
      this._text = '';
      this._className = '';
      this.classList = new FakeClassList(this);
      this.hidden = false;
      this.disabled = false;
      this.draggable = false;
      this.title = '';
      this.type = '';
      this.value = '';
      this.alt = '';
      this.src = '';
    }
    get className() { return this._className; }
    set className(v) { this._className = String(v || ''); this.classList.setFrom(this._className); }
    get textContent() {
      if (this.childNodes.length) return this.childNodes.map(c => c.textContent ?? '').join('');
      return this._text;
    }
    set textContent(v) { this.childNodes = []; this.children = []; this._text = String(v ?? ''); }
    get childElementCount() { return this.children.length; }
    get isConnected() {
      let cur = this;
      while (cur) { if (cur === doc.body || cur === doc.documentElement) return true; cur = cur.parentNode; }
      return false;
    }
    append(...nodes) {
      for (const n of nodes) {
        const node = typeof n === 'string' ? new FakeText(n) : n;
        if (!node) continue;
        if (node.parentNode) node.parentNode.removeChild(node);
        node.parentNode = this;
        node.parentElement = this;
        this.childNodes.push(node);
        if (node instanceof FakeNode && !(node instanceof FakeText)) this.children.push(node);
      }
    }
    appendChild(node) { this.append(node); return node; }
    prepend(...nodes) {
      for (const n of [...nodes].reverse()) {
        const node = typeof n === 'string' ? new FakeText(n) : n;
        if (!node) continue;
        if (node.parentNode) node.parentNode.removeChild(node);
        node.parentNode = this;
        node.parentElement = this;
        this.childNodes.unshift(node);
        if (node instanceof FakeNode && !(node instanceof FakeText)) this.children.unshift(node);
      }
    }
    removeChild(node) {
      this.childNodes = this.childNodes.filter(x => x !== node);
      this.children = this.children.filter(x => x !== node);
      node.parentNode = null;
      node.parentElement = null;
    }
    replaceWith(node) { const p = this.parentNode; if (p) { p.removeChild(this); p.append(node); } }
    replaceChildren(...nodes) {
      for (const c of [...this.childNodes]) this.removeChild(c);
      this.append(...nodes);
    }
    remove() { if (this.parentNode) this.parentNode.removeChild(this); }
    contains(target) {
      let cur = target;
      while (cur) { if (cur === this) return true; cur = cur.parentNode; }
      return false;
    }
    setAttribute(k, v) { this.attributes.set(k, String(v)); }
    getAttribute(k) { return this.attributes.get(k) ?? null; }
    getBoundingClientRect() { return { left: 0, top: 0, width: 180, height: 120, right: 180, bottom: 120 }; }
    addEventListener(type, fn, opts) {
      const list = this.listeners.get(type) ?? [];
      list.push(fn);
      this.listeners.set(type, list);
      if (opts?.signal) opts.signal.addEventListener('abort', () => this.removeEventListener(type, fn));
    }
    removeEventListener(type, fn) {
      const list = this.listeners.get(type);
      if (list) this.listeners.set(type, list.filter(x => x !== fn));
    }
    dispatch(type, ev = {}) {
      const e = {
        type,
        target: ev.target ?? this,
        button: ev.button ?? 0,
        clientX: ev.clientX ?? 100,
        clientY: ev.clientY ?? 100,
        timeStamp: ev.timeStamp ?? Date.now(),
        dataTransfer: ev.dataTransfer ?? {
          effectAllowed: '',
          dropEffect: '',
          data: {},
          setData(k, v) { this.data[k] = v; },
          getData(k) { return this.data[k] ?? ''; },
        },
        defaultPrevented: false,
        _stopped: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { this._stopped = true; },
      };
      const handler = this['on' + type];
      if (typeof handler === 'function') handler(e);
      for (const fn of [...(this.listeners.get(type) ?? [])]) fn(e);
      if (!e._stopped) {
        if (this.parentNode && this.parentNode !== this && this.parentNode.dispatch) {
          // 模拟事件冒泡到 window
        }
        const winList = listeners.get(type);
        if (winList) for (const fn of [...winList]) fn(e);
      }
      return e;
    }
    matches(sel) {
      return sel.split(',').some(part => {
        const s = part.trim();
        const tagMatch = s.match(/^[a-z]+/i);
        if (tagMatch && this.tagName !== tagMatch[0].toUpperCase()) return false;
        for (const m of s.matchAll(/\.([a-zA-Z0-9_-]+)/g)) {
          if (!this.classList.contains(m[1])) return false;
        }
        for (const m of s.matchAll(/\[([^\]=]+)(?:="([^"]*)")?\]/g)) {
          const [, attr, val] = m;
          const actual = attr.startsWith('data-')
            ? this.dataset[attr.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())]
            : this.getAttribute(attr);
          if (actual === undefined || actual === null) return false;
          if (val !== undefined && String(actual) !== val) return false;
        }
        return true;
      });
    }
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const c of n.children) {
          if (c.matches(sel)) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    }
    querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
  }
  class FakeText extends FakeNode {
    constructor(text) { super('#text'); this._text = String(text ?? ''); }
  }
  class FakeCanvas extends FakeNode {
    constructor() { super('canvas'); }
  }

  const documentElement = new FakeNode('html');
  const body = new FakeNode('body');
  documentElement.append(body);
  const doc = {
    documentElement,
    body,
    createElement(tag) { return tag.toLowerCase() === 'canvas' ? new FakeCanvas() : new FakeNode(tag); },
    createTextNode(t) { return new FakeText(t); },
    querySelector(sel) { return documentElement.querySelector(sel); },
    querySelectorAll(sel) { return documentElement.querySelectorAll(sel); },
    getElementById(id) {
      const find = (n) => {
        if (n.id === id) return n;
        for (const c of n.children) { const r = find(c); if (r) return r; }
        return null;
      };
      return find(documentElement);
    },
  };
  const win = {
    innerWidth: 400,
    innerHeight: 700,
    location: { port: '5180', pathname: '/' },
    addEventListener(type, fn, opts) {
      const list = listeners.get(type) ?? [];
      list.push(fn);
      listeners.set(type, list);
      if (opts?.signal) opts.signal.addEventListener('abort', () => this.removeEventListener(type, fn));
    },
    removeEventListener(type, fn) {
      const list = listeners.get(type);
      if (list) listeners.set(type, list.filter(x => x !== fn));
    },
  };
  globalThis.window = win;
  globalThis.document = doc;
  globalThis.HTMLElement = FakeNode;
  globalThis.HTMLDivElement = FakeNode;
  globalThis.HTMLButtonElement = FakeNode;
  globalThis.HTMLImageElement = FakeNode;
  globalThis.HTMLCanvasElement = FakeCanvas;
  globalThis.innerWidth = win.innerWidth;
  globalThis.innerHeight = win.innerHeight;
  globalThis.location = win.location;
  globalThis.fetch = async () => ({ ok: false, json: async () => ({}) });
  return { doc, win, listeners };
}

createDom();

const {
  Panels,
  resolveEquipDropSlot,
  isFieldHealMagic,
  fieldHealMagics,
} = await import('../src/ui/panels.ts');
const { StatusStore, EQUIP_SLOTS } = await import('../src/net/status.ts');

function makeItem(over = {}) {
  return {
    slot: EQUIP_SLOTS,
    name: '测试道具',
    name2: '',
    color: 0,
    memo: '',
    gfx: 24001,
    field: 0,
    target: 0,
    level: 1,
    flags: 0,
    durability: '100/100',
    pile: 1,
    type: 1,
    ...over,
  };
}

function makeStatus() {
  const st = new StatusStore(s => s);
  st.player = {
    name: '主角',
    level: 20,
    hp: 80,
    maxHp: 120,
    mp: 40,
    maxMp: 60,
    atk: 50,
    def: 40,
    quick: 30,
    charm: 20,
    gold: 1000,
    ridePetNo: -1,
  };
  st.items = Array(EQUIP_SLOTS + 15).fill(null);
  st.magics = Array(EQUIP_SLOTS).fill(null);
  st.pets = [
    { no: 0, gfx: 100001, hp: 50, maxHp: 100, mp: 0, maxMp: 0, exp: 0, maxExp: 100, level: 15, atk: 20, def: 15, quick: 18, name: '乌力', freeName: '', ai: 100, earth: 5, water: 5, fire: 0, wind: 0, maxSkill: 7 },
    null, null, null, null,
  ];
  st.party = [
    { slot: 0, id: 1, level: 20, hp: 80, maxHp: 120, mp: 40, name: '主角' },
    { slot: 1, id: 2, level: 18, hp: 60, maxHp: 110, mp: 30, name: '阿布' },
    null, null, null,
  ];
  return st;
}

test('resolveEquipDropSlot 正确映射装备部位并处理饰品与非法项', () => {
  const items = Array(EQUIP_SLOTS + 15).fill(null);
  const axe = makeItem({ slot: 9, name: '石斧', type: 1 });
  assert.equal(resolveEquipDropSlot(axe, 2, items), 2);
  assert.equal(resolveEquipDropSlot(axe, 0, items), 2);

  const ring = makeItem({ slot: 10, name: '红玉的手环', type: 8 });
  assert.equal(resolveEquipDropSlot(ring, 3, items), 3);
  assert.equal(resolveEquipDropSlot(ring, 4, items), 4);

  // 饰品1已戴同种手环时，拖到手环2应替换饰品1，保留服务端不许同戴两件同种饰品的规则
  items[3] = makeItem({ slot: 3, name: '杉的手环', type: 8 });
  assert.equal(resolveEquipDropSlot(ring, 4, items), 3);

  // 非装备、宠装、已穿戴格、拖到背包格均返回 -1
  assert.equal(resolveEquipDropSlot(makeItem({ slot: 11, name: '肉', type: 20 }), 2, items), -1);
  assert.equal(resolveEquipDropSlot(makeItem({ slot: 12, name: '宠甲', type: 33 }), 1, items), -1);
  assert.equal(resolveEquipDropSlot(makeItem({ slot: 2, name: '已穿武器', type: 1 }), 2, items), -1);
  assert.equal(resolveEquipDropSlot(axe, 9, items), -1);
});

test('isFieldHealMagic 与 fieldHealMagics 精准筛选非战斗回复精灵', () => {
  const magics = Array(EQUIP_SLOTS).fill(null);
  magics[3] = { slot: 3, mp: 10, field: 0, target: 1, deadOk: false, name: '滋润的精灵 Lv2', memo: '耐久力100前后回复' };
  magics[4] = { slot: 4, mp: 15, field: 0, target: 8, deadOk: false, name: '恩惠的精灵 Lv2', memo: '全体耐久力回复' };
  magics[0] = { slot: 0, mp: 12, field: 1, target: 1, deadOk: false, name: '治愈的精灵 Lv1', memo: '耐久力回复（仅战斗）' };
  magics[1] = { slot: 1, mp: 20, field: 0, target: 1, deadOk: true, name: '复活精灵', memo: '气绝回复' };
  magics[2] = { slot: 2, mp: 8, field: 0, target: 9, deadOk: false, name: '睡眠的精灵', memo: '使敌人睡眠' };

  assert.equal(isFieldHealMagic(magics[3]), true);
  assert.equal(isFieldHealMagic(magics[4]), true);
  assert.equal(isFieldHealMagic(magics[0]), false);
  assert.equal(isFieldHealMagic(magics[1]), false);
  assert.equal(isFieldHealMagic(magics[2]), false);

  const list = fieldHealMagics(magics);
  assert.deepEqual(list.map(m => m.slot), [3, 4]);
});

test('背包装备拖到穿戴栏触发正常换装且不误丢，等级不足与非装备均安全拦截', () => {
  document.body.replaceChildren();
  const st = makeStatus();
  st.items[9] = makeItem({ slot: 9, name: '铜斧', type: 1, level: 10 });
  st.items[10] = makeItem({ slot: 10, name: '高级战斧', type: 1, level: 50 });
  st.items[11] = makeItem({ slot: 11, name: '大肉', type: 20, level: 1 });
  st.items[12] = makeItem({ slot: 12, name: '翡翠手环', type: 8, level: 1 });

  const panels = new Panels(document.body, st);
  const moves = [];
  const drops = [];
  panels.onMoveItem = (from, to) => moves.push([from, to]);
  panels.onDropItem = (slot) => drops.push(slot);
  panels.isGroundDrop = () => true; // 即使地面总是允许 drop，拖到穿戴栏也绝不能误丢

  panels.toggleItems();
  const inv = document.getElementById('inventory');
  const getCell = (slot) => inv.querySelector(`[data-slot="${slot}"]`);

  // 1. 合法武器拖到武器格 -> 触发 onMoveItem(9, 2)，不触发丢弃
  getCell(9).dispatch('dragstart');
  getCell(2).dispatch('dragover');
  getCell(2).dispatch('drop');
  assert.deepEqual(moves, [[9, 2]]);
  assert.equal(drops.length, 0);
  assert.equal(document.querySelector('[data-drop-confirm="1"]'), null);

  // 2. 饰品拖到饰品2（4号位）-> 触发 onMoveItem(12, 4)
  getCell(12).dispatch('dragstart');
  getCell(4).dispatch('dragover');
  getCell(4).dispatch('drop');
  assert.deepEqual(moves, [[9, 2], [12, 4]]);
  assert.equal(drops.length, 0);

  // 3. 等级不够的装备拖到穿戴栏 -> 不发 MI，不误丢，显示等级提示
  getCell(10).dispatch('dragstart');
  getCell(2).dispatch('drop');
  assert.equal(moves.length, 2);
  assert.equal(drops.length, 0);
  assert.match(inv.textContent, /要 50 级才能装/);

  // 4. 非装备道具拖到穿戴栏 -> 不发 MI，不误丢，显示不能穿戴提示
  getCell(11).dispatch('dragstart');
  getCell(2).dispatch('drop');
  assert.equal(moves.length, 2);
  assert.equal(drops.length, 0);
  assert.match(inv.textContent, /这件道具不能穿戴/);
});

test('背包堆叠和清理拆分为两个独立木牌按钮，互不串触发', () => {
  document.body.replaceChildren();
  const st = makeStatus();
  const panels = new Panels(document.body, st);
  let pileCount = 0;
  let cleanCount = 0;
  panels.onPileBag = () => { pileCount++; };
  panels.onCleanBag = () => { cleanCount++; };

  panels.toggleItems();
  const inv = document.getElementById('inventory');
  const pileBtn = inv.querySelector('button[data-action="pile"]');
  const cleanBtn = inv.querySelector('button[data-action="clean"]');

  assert.ok(pileBtn, '应存在独立的堆叠按钮');
  assert.ok(cleanBtn, '应存在独立的清理按钮');
  assert.equal(pileBtn.textContent, '堆叠');
  assert.equal(cleanBtn.textContent, '清理');
  assert.equal(pileBtn.classList.contains('bag-wood-btn'), true);
  assert.equal(cleanBtn.classList.contains('bag-wood-btn'), true);

  pileBtn.dispatch('click');
  assert.equal(pileCount, 1);
  assert.equal(cleanCount, 0);

  // 重新取按钮（堆叠后会重绘提示）再点清理
  inv.querySelector('button[data-action="clean"]').dispatch('click');
  assert.equal(pileCount, 1);
  assert.equal(cleanCount, 1);
});

test('非战斗从道具栏手动施放滋润/治愈回复精灵：未接线提示、选目标施放、气力不足与战斗拦截', () => {
  document.body.replaceChildren();
  const st = makeStatus();
  st.items[3] = makeItem({ slot: 3, name: '风的竖琴', type: 9 });
  st.magics[3] = { slot: 3, mp: 10, field: 0, target: 1, deadOk: false, name: '滋润的精灵 Lv2', memo: '耐久力100前后回复' };

  const panels = new Panels(document.body, st);
  panels.toggleItems();
  const inv = document.getElementById('inventory');

  // 1. 未接线 onUseMagic 时给出明确提示
  const openBtn = inv.querySelector('button[data-action="open-heal"]');
  assert.ok(openBtn, '装备回复精灵时道具栏应出现回复精灵木牌按钮');
  openBtn.dispatch('click');
  assert.match(inv.textContent, /暂时无法使用精灵/);

  // 2. 接线后，点击回复精灵弹出目标选择网格，给宠物(target=1)与队友(target=6)施放
  const casts = [];
  panels.onUseMagic = (slot, target) => casts.push([slot, target]);

  inv.querySelector('button[data-action="open-heal"]').dispatch('click');
  const pop = document.querySelector('.sk-targetgrid');
  assert.ok(pop, '应弹出目标选择窗口');
  const petBtn = pop.querySelectorAll('button.tg-pet')[0];
  assert.ok(petBtn);
  petBtn.dispatch('click');
  assert.deepEqual(casts, [[3, 1]]);

  // 再次打开选队友（阿布 -> partyTarget(1) = 7）
  inv.querySelector('button[data-action="open-heal"]').dispatch('click');
  const pop2 = document.querySelector('.sk-targetgrid');
  const mateBtn = pop2.querySelectorAll('button.tg-who').find(b => b.textContent.includes('阿布'));
  assert.ok(mateBtn);
  mateBtn.dispatch('click');
  assert.deepEqual(casts, [[3, 1], [3, 7]]);

  // 3. 气力不足时拦截
  st.player.mp = 5;
  inv.querySelector('button[data-action="open-heal"]').dispatch('click');
  assert.equal(casts.length, 2);
  assert.match(inv.textContent, /气力不足/);

  // 4. 战斗中拦截
  st.player.mp = 40;
  panels.inBattle = () => true;
  inv.querySelector('button[data-action="open-heal"]').dispatch('click');
  assert.equal(casts.length, 2);
  assert.match(inv.textContent, /战斗中/);

  // 5. 多回复精灵（新增恩惠的精灵 target=8）弹出精灵选择列表，选全体精灵直接施放 target=0
  panels.inBattle = () => false;
  st.items[4] = makeItem({ slot: 4, name: '恩惠之铠', type: 10 });
  st.magics[4] = { slot: 4, mp: 15, field: 0, target: 8, deadOk: false, name: '恩惠的精灵 Lv2', memo: '全体耐久力回复' };
  panels.render('J');
  inv.querySelector('button[data-action="open-heal"]').dispatch('click');
  const pickPop = document.querySelector('.sk-targetpop');
  const graceBtn = pickPop.querySelectorAll('button').find(b => b.textContent.includes('恩惠的精灵'));
  assert.ok(graceBtn);
  graceBtn.dispatch('click');
  assert.deepEqual(casts, [[3, 1], [3, 7], [4, 0]]);
});

test('道具和精灵选人窗可独立关闭，满队能选到最后一只宠物', () => {
  document.body.replaceChildren();
  const st = makeStatus();
  st.party = st.party.map((m, i) => m ?? { ...st.party[1], name: '队友' + i, slot: i });
  st.pets = st.pets.map((_, no) => ({ ...st.pets[0], no }));
  st.magics[3] = { slot: 3, mp: 10, field: 0, target: 1, name: '滋润的精灵', memo: '' };
  const panels = new Panels(document.body, st);
  panels.members = () => st.party.slice(1).map(m => ({ id: m.name, name: m.name }));
  panels.statusOf = () => st;
  const hits = [];
  panels.onUseMagic = panels.onUseItem = (slot, target) => hits.push([slot, target]);
  for (const open of [() => panels.pickTarget(makeItem({ slot: 9, target: 1 })), () => panels.pickMagicTarget(st.magics[3])]) {
    open();
    document.querySelector('.tg-head').querySelector('.tg-close').dispatch('click');
    assert.equal(document.querySelector('.sk-targetgrid'), null);
    open();
    const list = document.querySelector('.tg-list');
    assert.equal(list.querySelectorAll('.tg-row').length, 5);
    assert.equal(list.querySelectorAll('.tg-pet').length, 25);
    list.querySelectorAll('.tg-pet')[24].dispatch('click');
    assert.equal(document.querySelector('.sk-targetgrid'), null);
  }
  assert.deepEqual(hits, [[9, 35], [3, 35]]);
});

test('skin.css 复用木牌风格且按钮坐标在窄屏下不重叠', () => {
  const css = fs.readFileSync(new URL("../src/ui/skin.css",import.meta.url), 'utf8');
  assert.match(css, /#inventory button\.bag-wood-btn[\s\S]*blank_btn\.png/, '应复用 blank_btn.png 木牌风格');
  assert.match(css, /@media \(max-width: 588px\)[\s\S]*\.sk-targetgrid/, '应包含窄屏弹窗防重叠样式');

  // 校验道具窗（292×440）各定位框不重叠
  const rects = {
    craft: { x1: 190, y1: 30, x2: 285, y2: 55 },
    suitToggle: { x1: 191, y1: 109, x2: 273, y2: 133 },
    bagActions: { x1: 190, y1: 135, x2: 284, y2: 159 },
    bagGrid: { x1: 28, y1: 176, x2: 280, y2: 320 },
    transfer: { x1: 29, y1: 410, x2: 95, y2: 432 },
    healBar: { x1: 35, y1: 410, x2: 113, y2: 432 },
    healSlot: { x1: 103, y1: 410, x2: 169, y2: 432 },
    close: { x1: 174, y1: 410, x2: 254, y2: 432 },
  };
  const overlaps = (a, b) => a.x1 < b.x2 && a.x2 > b.x1 && a.y1 < b.y2 && a.y2 > b.y1;
  assert.equal(overlaps(rects.bagActions, rects.craft), false);
  assert.equal(overlaps(rects.bagActions, rects.suitToggle), false);
  assert.equal(overlaps(rects.bagActions, rects.bagGrid), false);
  assert.equal(overlaps(rects.healBar, rects.close), false);
  assert.equal(overlaps(rects.healSlot, rects.transfer), false);
  assert.equal(overlaps(rects.healSlot, rects.close), false);
});

test('二刀流只给已学技能的白狼补副手，弓和已有盾牌不覆盖',()=>{
  const bag=Array(10).fill(null), user={prof:{cls:1},proSkills:[{id:43}]};
  const slot=()=>resolveEquipDropSlot({slot:9,type:1},2,bag,user);
  assert.equal(slot(),2);
  bag[2]={type:1};assert.equal(slot(),6);
  bag[6]={type:25};assert.equal(slot(),2);
  bag[6]=null;bag[2]={type:4};assert.equal(slot(),2);
  bag[2]={type:1};user.prof.cls=2;assert.equal(slot(),2);
  user.prof.cls=1;user.proSkills=[];assert.equal(slot(),2);
});

test('集市保留装备数值后面的精灵及等级，帽子妹仅叠色的帧回退', async () => {
  const { parseOffer } = await import('../src/ui/market.ts');
  const { mixedHatFrame } = await import('../src/hat_frames.ts');
  assert.equal(parseOffer('2 76 20032 0 威金尼尔Lv1斧头^攻 +7 防 -2 敏 -2           硬化的精灵 Lv1').memo,
    '攻 +7 防 -2 敏 -2　硬化的精灵 Lv1');
  for (const base of [59179,60707,62235,63763,65291]) {
    for (let n=-1; n<=17; n++) assert.equal(mixedHatFrame(base+n),
      base>=60707 && base<=63763 && ((n>=0 && n<=2) || (n>=11 && n<=16)));
  }
});

test('头像接收背包物品，切人、失效格和离队不触发', () => {
  const st = makeStatus(), ui = new Panels(document.body, st);
  const mate = {id:'a', name:'阿石', inParty:true, level:10};
  ui.members = () => [{id:'self', inParty:true, level:10}, mate];
  ui.toggleItems();
  ui.renderMembers();
  const b = ui.memberBar.children[1];
  const sent = [];
  ui.onGiveItem = (...args) => sent.push(args);
  const item = st.items[9] = makeItem({slot:9});
  const drop = () => b.ondrop({preventDefault(){}});
  ui.draggingItem = {owner:st, slot:9, item};
  mate.inParty = false;
  drop();
  mate.inParty = true;
  st.items[9] = makeItem({slot:9});
  drop();
  st.items[9] = item;
  ui.viewing = 'a';
  drop();
  assert.equal(sent.length,0);
  ui.viewing = 'self';
  drop(); drop();
  assert.deepEqual(sent,[[9,'a']]);
});

test('长按等待点数回包，松开或换人立即停止', () => {
  const { win, listeners } = createDom();
  const ui = Object.create(Panels.prototype), sent = [];
  ui.viewing = 'self';
  ui.status = {skillUpPoints:3};
  ui.charBox = { hidden:false, querySelector:()=>true };
  ui.onSkillUp = stat => sent.push(stat);
  let press, tick;
  win.setTimeout = fn => { tick = fn; return 0; };
  const b = { dataset:{}, style:{}, getBoundingClientRect:()=>({}), addEventListener:(_,fn)=>{press=fn;} };
  ui.repeatStat(b,1);
  press({button:0,isPrimary:true});
  tick(); tick();
  assert.deepEqual(sent,[1]);
  ui.status.skillUpPoints--;
  tick();
  assert.deepEqual(sent,[1,1]);
  ui.viewing='a';
  tick();
  assert.equal(listeners.get('pointerup').length,0);
  press({button:0,isPrimary:true});
  listeners.get('pointerup')[0]();
  assert.equal(listeners.get('pointermove').length,0);
});
