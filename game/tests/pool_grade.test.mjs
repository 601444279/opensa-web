import assert from 'node:assert/strict';
import test from 'node:test';
import data from '../src/data/encounter.json' with { type: 'json' };
import { poolPage, poolTidyCommand } from '../src/ui/item_pool.ts';
import { parsePetPool, petGradeColor, resolvePoolPetGrade } from '../src/ui/pet_pool.ts';
import { loadPetBase, petGrowth } from '../src/ui/petgrowth.ts';
import { BTN, WIN } from '../src/net/session.ts';

let DialogUI;
test.before(async () => {
  if (globalThis.window === undefined) globalThis.window = {};
  ({ DialogUI } = await import('../src/ui/dialog.ts'));
  const orig = globalThis.fetch;
  globalThis.fetch = async () => ({ json: async () => data });
  try {
    await loadPetBase();
  } finally {
    globalThis.fetch = orig;
  }
});

// 轻量 DOM 模拟，用于无浏览器环境下测试 DialogUI 的 WIN.POOLMAIN 与 seqno 267 渲染与交互。
function createMockDom() {
  const parseClasses = (s) => (s ? s.trim().split(/\s+/).filter(Boolean) : []);
  const matches = (el, sel) => {
    const parts = sel.trim().split(/\s+/);
    if (parts.length > 1) return false;
    const token = parts[0];
    if (token.startsWith('.')) return el.classList.contains(token.slice(1));
    return el.tagName.toLowerCase() === token.toLowerCase();
  };

  class FakeEl {
    constructor(tag) {
      this.tagName = tag.toUpperCase();
      this.id = '';
      this.hidden = false;
      this.inert = false;
      this.disabled = false;
      this.title = '';
      this.textContent = '';
      this.value = '';
      this.src = '';
      this.alt = '';
      this.draggable = false;
      this.tabIndex = 0;
      this.dataset = {};
      this.style = {
        color: '',
        props: {},
        setProperty(k, v) { this.props[k] = v; },
      };
      this.attrs = new Map();
      this.children = [];
      this.parent = null;
      this._classes = new Set();
      this.classList = {
        add: (...cs) => cs.forEach((c) => { if (c) this._classes.add(c); }),
        remove: (...cs) => cs.forEach((c) => this._classes.delete(c)),
        contains: (c) => this._classes.has(c),
        toggle: (c, force) => {
          const on = force === undefined ? !this._classes.has(c) : Boolean(force);
          if (on) this._classes.add(c);
          else this._classes.delete(c);
          return on;
        },
      };
      this.onclick = null;
    }
    get className() { return [...this._classes].join(' '); }
    set className(v) { this._classes = new Set(parseClasses(v)); }
    get childElementCount() { return this.children.length; }
    setAttribute(k, v) { this.attrs.set(k, String(v)); }
    getAttribute(k) { return this.attrs.get(k) ?? null; }
    appendChild(child) {
      if (child && typeof child === 'object') {
        child.parent = this;
        this.children.push(child);
      }
      return child;
    }
    append(...nodes) {
      for (const n of nodes) {
        if (typeof n === 'string') this.textContent += n;
        else this.appendChild(n);
      }
    }
    before() {}
    remove() {
      if (!this.parent) return;
      const idx = this.parent.children.indexOf(this);
      if (idx >= 0) this.parent.children.splice(idx, 1);
      this.parent = null;
    }
    replaceChildren(...nodes) {
      this.children = [];
      this.append(...nodes);
    }
    contains(node) {
      if (node === this) return true;
      return this.children.some((c) => c.contains(node));
    }
    click() {
      if (!this.disabled && this.onclick) this.onclick({ preventDefault() {} });
    }
    querySelectorAll(selector) {
      const out = [];
      const chain = selector.trim().split(/\s+/);
      const walk = (node, depth) => {
        for (const c of node.children) {
          if (matches(c, chain[depth])) {
            if (depth === chain.length - 1) out.push(c);
            else walk(c, depth + 1);
          }
          walk(c, depth);
        }
      };
      walk(this, 0);
      return out;
    }
    querySelector(selector) {
      return this.querySelectorAll(selector)[0] ?? null;
    }
    set innerHTML(html) {
      // 专用于解析 showPool 生成的简洁骨架 HTML。
      this.children = [];
      const stack = [this];
      const tagRe = /<(\/?)([a-zA-Z0-9]+)([^>]*)>|([^<]+)/g;
      let m;
      while ((m = tagRe.exec(html))) {
        if (m[4]) {
          const txt = m[4].trim();
          if (txt) stack[stack.length - 1].textContent += txt;
          continue;
        }
        const closing = m[1] === '/';
        const tag = m[2];
        const attrs = m[3] || '';
        if (closing) {
          if (stack.length > 1) stack.pop();
          continue;
        }
        const el = new FakeEl(tag);
        const cls = attrs.match(/class="([^"]*)"/);
        if (cls) el.className = cls[1];
        if (/\bdisabled\b/.test(attrs)) el.disabled = true;
        stack[stack.length - 1].appendChild(el);
        stack.push(el);
      }
    }
  }

  return {
    FakeEl,
    document: { createElement: (tag) => new FakeEl(tag) },
    Image: class FakeImage extends FakeEl { constructor() { super('img'); } },
  };
}

test('宠物仓库行解析兼容旧格式、原始成长属性和直接评级标签', () => {
  const header = '请选择宠物（第 1/2 页，寄放了 4/20 只）';
  const lines = [
    header,
    'LV. 1 MaxHP 30 暴龙 #100777 @94,0,0,0,0,0,0,0,0,0,1,0x1a281216,0',
    'LV. 101 MaxHP 900 暴龙 #100777 @94,0,400,0,0,1,30,0,0,0,-1,0,10',
    'LV. 80 MaxHP 750 奇宝 #100888 @grade:稀有',
    'LV. 50 MaxHP 500 乌力 #100001',
  ];
  const parsed = parsePetPool(lines, 1);
  assert.ok(parsed);
  assert.equal(parsed.page, 1);
  assert.equal(parsed.pages, 2);
  assert.equal(parsed.count, 4);
  assert.equal(parsed.capacity, 20);
  assert.equal(parsed.pets.length, 4);

  // 1 级四项全 +2 预估为完美。
  const g0 = resolvePoolPetGrade(parsed.pets[0]);
  assert.equal(g0?.color, '#ffdf58');
  assert.match(g0?.tip ?? '', /^完美/);

  // 101 级带 peakGrowth=10 锁定完美。
  const g1 = resolvePoolPetGrade(parsed.pets[1]);
  assert.equal(g1?.color, '#ffdf58');
  assert.match(g1?.tip ?? '', /^完美/);

  // 直接评级标签映射与 petgrowth.ts 保持一致。
  const g2 = resolvePoolPetGrade(parsed.pets[2]);
  assert.equal(g2?.color, petGradeColor('稀有'));
  assert.equal(g2?.color, '#c77dff');

  // 旧格式无成长数据返回 null，保持默认颜色。
  assert.equal(resolvePoolPetGrade(parsed.pets[3]), null);

  // 非法后缀不接管。
  assert.equal(parsePetPool([header, 'LV. 1 MaxHP 30 暴龙 #100777 unknown_tail'], 1), null);
  assert.equal(parsePetPool([header, 'LV. 1 MaxHP 30 暴龙 #100777 @grade:不存在'], 1), null);
});

test('DialogUI 宠物领回窗按成长评级给寄存宠物名字着色，与身上宠物一致', () => {
  const prevDoc = globalThis.document;
  const dom = createMockDom();
  globalThis.document = dom.document;
  try {
    const host = dom.document.createElement('div');
    const dialog = new DialogUI(host);
    const replies = [];
    dialog.onReply = (_w, select, data) => replies.push({ select, data });

    // 主角第 1 格有一只 1 级完美暴龙，其余为空格以便领回。
    const carriedPerfect = {
      petId: 94, level: 1, maxHp: 30, atk: 0, def: 0, quick: 0,
      petRank: 1, allocPoint: 0x1a281216, transmigration: 0, gfx: 0,
    };
    dialog.shopRows = () => [{
      idx: 0,
      obj: 0,
      name: '主角',
      pets: [{ name: '暴龙', level: 1, maxHp: 30, pet: carriedPerfect }, null, null, null, null],
    }];

    const lowDragon = petGrowth({
      petId: 94, level: 1, maxHp: 30, atk: 0, def: 0, quick: 0,
      petRank: 1, allocPoint: 0x16240e12, transmigration: 0,
    });

    const text = [
      '1',
      '请选择宠物（第 1/1 页，寄放了 3/10 只）',
      'LV. 1 MaxHP 30 暴龙 #0 @94,0,0,0,0,0,0,0,0,0,1,0x1a281216,0',
      'LV. 1 MaxHP 30 暴龙 #0 @94,0,0,0,0,0,0,0,0,0,1,0x16240e12,0',
      'LV. 50 MaxHP 500 乌力 #0',
    ].join('\n');

    dialog.show({
      type: WIN.SELECT,
      buttons: BTN.CANCEL,
      seqno: 267,
      objindex: 1,
      text,
    });

    const box = host.children[0];
    const storedRow = box.querySelector('.pet-stored');
    assert.ok(storedRow);
    const cards = storedRow.querySelectorAll('.pet-card');
    assert.equal(cards.length, 3);

    // 第 1 只寄存宠（完美）与身上同款宠物颜色一致。
    const carriedCard = box.querySelector('.pet-row .pet-card');
    assert.equal(cards[0].querySelector('b').style.color, '#ffdf58');
    assert.equal(cards[0].querySelector('b').style.color, carriedCard.querySelector('b').style.color);
    assert.match(cards[0].title, /完美/);

    // 第 2 只寄存宠（孱弱）着对应颜色。
    assert.equal(cards[1].querySelector('b').style.color, lowDragon.grade.color);
    assert.match(cards[1].title, /孱弱/);

    // 第 3 只旧格式寄存宠无强制颜色，点击领回仍发正确目标格+槽位（主角第2格=pos 1 => (1+1)*100 + 3 = 203）。
    assert.equal(cards[2].querySelector('b').style.color, '');
    cards[2].click();
    assert.deepEqual(replies, [{ select: 0, data: '203' }]);
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
  }
});
