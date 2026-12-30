import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

class FakeClassList {
  constructor(el) { this.el = el; this.set = new Set(); }
  add(...xs) { for (const x of xs) if (x) this.set.add(x); }
  remove(...xs) { for (const x of xs) this.set.delete(x); }
  contains(x) { return this.set.has(x); }
  toggle(x, force) {
    if (force === undefined) { if (this.set.has(x)) { this.set.delete(x); return false; } this.set.add(x); return true; }
    if (force) this.set.add(x); else this.set.delete(x);
    return !!force;
  }
}

class FakeElement {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.parentElement = null;
    this.style = { setProperty(k, v) { this[k] = v; } };
    this.dataset = {};
    this.attrs = new Map();
    this.listeners = new Map();
    this.classList = new FakeClassList(this);
    this.hidden = false;
    this.disabled = false;
    this.textContent = '';
    this.title = '';
    this.id = '';
    this.type = '';
    this.src = '';
    this.alt = '';
    this.draggable = false;
  }
  get className() { return [...this.classList.set].join(' '); }
  set className(v) { this.classList.set = new Set(String(v).split(/\s+/).filter(Boolean)); }
  get isConnected() { return true; }
  append(...nodes) {
    for (const n of nodes) {
      if (typeof n === 'string') { this.textContent += n; continue; }
      if (!n) continue;
      n.parentElement = this;
      this.children.push(n);
    }
  }
  appendChild(n) { this.append(n); return n; }
  replaceChildren(...nodes) { this.children = []; this.append(...nodes); }
  remove() {
    if (!this.parentElement) return;
    const i = this.parentElement.children.indexOf(this);
    if (i >= 0) this.parentElement.children.splice(i, 1);
    this.parentElement = null;
  }
  setAttribute(k, v) { this.attrs.set(k, String(v)); }
  getAttribute(k) { return this.attrs.get(k) ?? null; }
  addEventListener(type, fn) {
    const arr = this.listeners.get(type) ?? [];
    arr.push(fn);
    this.listeners.set(type, arr);
  }
  removeEventListener(type, fn) {
    const arr = this.listeners.get(type);
    if (!arr) return;
    const i = arr.indexOf(fn);
    if (i >= 0) arr.splice(i, 1);
  }
  querySelector(sel) { return this.querySelectorAll(sel)[0] ?? null; }
  querySelectorAll(sel) {
    const out = [];
    const cls = sel.startsWith('.') ? sel.slice(1) : null;
    const walk = (node) => {
      for (const c of node.children) {
        if ((cls && c.classList.contains(cls)) || (!cls && c.tagName === sel.toUpperCase())) out.push(c);
        walk(c);
      }
    };
    walk(this);
    return out;
  }
  allText() {
    const parts = [];
    const walk = (n) => {
      if (n.textContent) parts.push(n.textContent);
      for (const c of n.children) walk(c);
    };
    walk(this);
    return parts;
  }
}

const body = new FakeElement('body');
const documentElement = new FakeElement('html');
globalThis.location = { port: '5280' };
globalThis.window = {
  setTimeout,
  clearTimeout,
  addEventListener() {},
  removeEventListener() {},
};
globalThis.document = {
  body,
  documentElement,
  createElement: (tag) => new FakeElement(tag),
  querySelector: (sel) => body.querySelector(sel),
};
globalThis.localStorage = {
  _m: new Map(),
  getItem(k) { return this._m.get(k) ?? null; },
  setItem(k, v) { this._m.set(k, String(v)); },
};

const { ShopUI, minLevelText } = await import('../src/ui/shop.ts');
const { ask } = await import('../src/ui/windows.ts');
const { ProfessionUI, formatProficiency } = await import('../src/ui/profession.ts');

test('商店装备在简版列表与悬停信息中显示最低等级，无等级道具不显示', () => {
  assert.equal(minLevelText(0), '');
  assert.equal(minLevelText(80), 'Lv.80');
  assert.equal(minLevelText(120), 'Lv.120');

  const host = new FakeElement('div');
  const shop = new ShopUI(host);
  shop.gold = () => 500000;
  shop.status = { player: { level: 50 }, items: [] };
  const buyPacket = [
    '0', '1', '0', '萨姆吉尔武器店', '欢迎', '选一件', '买几个', '等级不够', '确认', '包满',
    '太阳神的首饰 Lv 3', '0', '80', '120000', '24001', '防+10', '-1',
    '精灵的羽毛', '0', '0', '2000', '24076', '飞回萨姆吉尔村', '-1',
    '智慧之果2', '0', '120', '2500', '24002', '增加经验', '-1',
  ].join('|');

  shop.handle({ type: 7, text: buyPacket });
  const levels = shop.box.querySelectorAll('.glevel').map((e) => e.textContent);
  assert.deepEqual(levels, ['Lv.80', 'Lv.120']);
});

test('购买羽毛时使用道具或离店未回包不会卡死商店，且数量窗随背包变化收敛', () => {
  const host = new FakeElement('div');
  const shop = new ShopUI(host);
  const openEvents = [];
  const replies = [];
  let gold = 10000;
  const items = new Array(24).fill(null);
  items[9] = { name: '精灵的羽毛', memo: '', pile: 1 };
  shop.gold = () => gold;
  shop.status = { player: { level: 100 }, items };
  shop.onOpenChange = (open) => openEvents.push(open);
  shop.onReply = (_w, _sel, data) => replies.push(data);

  // 1) 打开菜单页 -> 点「买东西」-> 此时玩家用羽毛传走，服务端距离>3静默不回 WN
  shop.handle({ type: 6, text: '道具店|欢迎光临' });
  assert.equal(shop.isOpen, true);
  const buyBtn = shop.box.querySelectorAll('button').find((b) => b.textContent === '买东西');
  assert.ok(buyBtn);
  buyBtn.onclick();
  assert.deepEqual(replies, ['1']);
  // 未收到 WN 时商店依然算打开状态，Esc/离开都可以正常关闭并解冻
  assert.equal(shop.isOpen, true);
  assert.equal(shop.box.hidden, false);
  shop.leave();
  assert.equal(shop.isOpen, false);
  assert.equal(shop.box.hidden, true);
  assert.equal(openEvents.at(-1), false);

  // 2) 在买东西数量窗期间使用道具导致石币减少，重绘不会卡死且可正常离开
  const buyPacket = [
    '0', '1', '0', '道具店', '欢迎', '选一件', '买几个', '等级不够', '确认', '包满',
    '精灵的羽毛', '0', '0', '2000', '24076', '飞回萨姆吉尔村', '-1',
  ].join('|');
  shop.handle({ type: 7, text: buyPacket });
  shop.pick(shop.goods[0]);
  assert.equal(shop.sub, 'qty');
  shop.cnt = 5;
  gold = 2000; // 外部消耗石币后只买得起 1 个
  shop.render();
  assert.equal(shop.maxCnt(), 1);
  shop.leave();
  assert.equal(shop.isOpen, false);
  assert.equal(shop.box.hidden, true);
});

test('windows.ts 的 ask 确认框关闭幂等，不会残留遮罩', async () => {
  body.replaceChildren();
  const p = ask('确认操作？');
  const modal = body.querySelector('.sk-modal');
  assert.ok(modal);
  const yes = modal.querySelectorAll('button').find((b) => b.textContent === '是');
  const no = modal.querySelectorAll('button').find((b) => b.textContent === '否');
  yes.onclick();
  no.onclick();
  assert.equal(await p, true);
  assert.equal(body.querySelector('.sk-modal'), null);
});

test('职业技能页显示真实熟练度（格子与悬停详情）', () => {
  assert.equal(formatProficiency(0), '0%');
  assert.equal(formatProficiency(52.32), '52.32%');
  assert.equal(formatProficiency(99.96), '99.96%');
  assert.equal(formatProficiency(100), '100%');

  const host = new FakeElement('div');
  const status = {
    player: { name: '阿石', mp: 100 },
    prof: { cls: 2, level: 30, point: 2 },
    proSkills: [
      { slot: 0, use: 1, id: 6, target: 1, kind: 1, icon: 29249, mp: 10, level: 52.32, name: '召雷术', memo: '雷电攻击' },
      { slot: 1, use: 1, id: 1, target: 1, kind: 1, icon: 29248, mp: 10, level: 99.96, name: '火山泉', memo: '火焰攻击' },
      { slot: 2, use: 1, id: 12, target: 1, kind: 1, icon: 29250, mp: 10, level: 100, name: '冰箭术', memo: '冰霜攻击' },
    ],
  };
  const ui = new ProfessionUI(host, status);
  ui.toggle();
  const profTexts = host.querySelectorAll('.pf-prof').map((e) => e.textContent);
  assert.deepEqual(profTexts, ['52.32%', '99.96%', '100%']);

  const hits = host.querySelectorAll('.pf-hit');
  assert.equal(hits[0].getAttribute('aria-label'), '召雷术 · 熟练度 52.32%');
  assert.equal(hits[2].getAttribute('aria-label'), '冰箭术 · 熟练度 100% · 满级');

  hits[0].onpointerenter();
  const infoText = host.querySelector('.pf-info').allText().join(' ');
  assert.match(infoText, /熟练度：52\.32%/);
});

test('核实商店通行证 1000买2000卖 根因与 tools/server_build/patches/0286-pass.patch 最小修复', () => {
  const patchFile = path.join(root, 'tools/server_build/patches/0286-pass.patch');
  const patch = fs.readFileSync(patchFile, 'utf8');
  assert.match(patch, /npc\/npc_itemshop\.c/);
  assert.match(patch, /19330/);
  assert.match(patch, /19339/);
  assert.match(patch, /20809/);
  assert.match(patch, /2422/);
  assert.match(patch, /meat \|\| pass \? 100 : getSpGoldRate\(\)/);

  // 模拟服务端买卖公式（SP_GOLDRATE = 400, buy_rate = 1.0, sell_rate = 0.5）
  const spGoldRate = 400;
  const buyPrice = (base, buyRate) => Math.trunc(base * buyRate);
  const oldSellPrice = (base, sellRate, meat) => Math.trunc(base * sellRate * (meat ? 100 : spGoldRate) / 100);
  const newSellPrice = (base, sellRate, meat, pass) => Math.trunc(base * sellRate * (meat || pass ? 100 : spGoldRate) / 100);

  // 修复前：家族商店通行证（ID 19330, ITEM_COST=1000）1000 买、2000 卖
  assert.equal(buyPrice(1000, 1.0), 1000);
  assert.equal(oldSellPrice(1000, 0.5, false), 2000);
  // 修复后：1000 买、500 卖，消除套利；其他非肉普通道具原逻辑不受影响
  assert.equal(newSellPrice(1000, 0.5, false, true), 500);
  assert.equal(newSellPrice(200, 0.5, false, true), 100);
  assert.equal(newSellPrice(100, 0.2, false, false), 80);
});

test('普通商店统计全队背包，主角满包能买给伙伴，同格出售只扣对应伙伴', () => {
  const shop = new ShopUI(new FakeElement('div'));
  const replies = [];
  shop.onReply = (_, __, data) => replies.push(data);
  shop.gold = () => 5000;
  const item = { name: '羽毛', gfx: 24076, pile: 2 };
  shop.status = { player: { level: 50 }, items: Array(24).fill({ ...item, gfx: 1 }) };
  shop.status.items[9] = item;
  const partner = { player: { level: 50 }, items: [] };
  partner.items[0] = item;
  partner.items[9] = { ...item, pile: 3 };
  shop.buyers = () => [{ idx: 0, name: '你', status: shop.status }, { idx: 4, name: '小明', status: partner }];
  shop.memberName = () => '小明';
  shop.handle({ type: 7, text: '0|1|0|道具店|你好|买|数量|等级|确认|包满|羽毛|0|0|100|24076|传送|0' });
  assert.equal(shop.freeSlots(), 0);
  assert.match(shop.box.querySelector('.gname').textContent, /全队已有 5　你有 2/);
  const click = label => shop.box.querySelectorAll('button').find(b => b.textContent === label).onclick();
  click('买给：你');
  assert.ok(shop.freeSlots() > 0);
  assert.match(shop.box.querySelector('.gname').textContent, /小明有 3/);
  click('买');
  shop.handle({ type: 7, text: '1|1|0|道具店|你好|卖|钱满|确认|羽毛|0|50|24076||9|2|羽毛|0|50|24076||409|3|不可卖|1|0|1||410|1|' });
  assert.deepEqual(shop.goods.map(g => g.name), ['羽毛', '小明·羽毛']);
  shop.pick(shop.goods[1]);
  shop.commit();
  assert.deepEqual(replies, ['1|1|4', '409|1']);
  assert.deepEqual(shop.goods.map(g => g.count), [2, 2]);
});

test('素材屋保留保护标记，伙伴的皮毛与普通皮都能卖', () => {
  const shop = new ShopUI(new FakeElement('div'));
  shop.memberName = () => '青川';
  const text = '1|1|0|素材屋(牙、皮)|欢迎光临。|要卖什么呢？|钱满|确认|受保护物品|1|0|24127||110|1|';
  shop.handle({ type: 7, text });
  assert.equal(shop.box.querySelector('.goods').textContent, '这家店没有可收购的背包物品');
  shop.handle({ type: 7, text: text + '贝鲁卡的皮毛|0|1|24127||111|1|破烂的皮|0|44|24124||112|1|' });
  assert.deepEqual(shop.goods.map(g => g.name), ['青川·贝鲁卡的皮毛', '青川·破烂的皮']);
});
