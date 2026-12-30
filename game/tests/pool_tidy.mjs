import assert from 'node:assert/strict';
import test from 'node:test';
import data from '../src/data/encounter.json' with { type: 'json' };
import { poolPage, poolTidyCommand } from '../src/ui/item_pool.ts';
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

test('仓库一键整理能力判定与指令格式', () => {
  const withItems = poolPage('1|店|提示|满|page:2:5:528:48|肉|3@101|0|10|21591|说明|2|');
  assert.equal(withItems.tidySupported, true);
  assert.equal(withItems.canTidy, true);

  // 当前页为空但仓库仍有道具（跨页空洞）也允许一键整理。
  const emptyPage = poolPage('1|店|提示|满|page:5:5:528:48|');
  assert.equal(emptyPage.tidySupported, true);
  assert.equal(emptyPage.canTidy, true);

  // 空仓库不可整理。
  const emptyPool = poolPage('1|店|提示|满|page:0:0:528:48|');
  assert.equal(emptyPool.canTidy, false);

  // 旧服无分页或无 token 不启用一键整理。
  const legacyNoToken = poolPage('1|店|提示|满|page:0:1:528:48|肉|3|0|10|21591|说明|2|');
  assert.equal(legacyNoToken.tidySupported, false);
  assert.equal(legacyNoToken.canTidy, false);
  const legacyNoPage = poolPage('1|店|提示|满|确认|肉|0|1|0|20|说明|3|');
  assert.equal(legacyNoPage.tidySupported, false);

  // 寄放背包界面不启用仓库一键整理。
  const deposit = poolPage('0|526|店|提示|满|bag:204:45|尖牙之靴|0|50|21717|敏+13|1|12@47|');
  assert.equal(deposit.tidySupported, false);
  assert.equal(deposit.canTidy, false);

  assert.equal(poolTidyCommand(0), 'sort:auto:0:0');
  assert.equal(poolTidyCommand(3, 0), 'sort:auto:3:0');
  assert.equal(poolTidyCommand(-2, 0), 'sort:auto:0:0');
});

test('DialogUI 仓库点击一键整理发原地整理指令，不经过取出存回且不破坏底部按钮', () => {
  const prevDoc = globalThis.document;
  const prevImg = globalThis.Image;
  const dom = createMockDom();
  globalThis.document = dom.document;
  globalThis.Image = dom.Image;
  try {
    const host = dom.document.createElement('div');
    const dialog = new DialogUI(host);
    const replies = [];
    dialog.onReply = (_w, select, data) => replies.push({ select, data });

    const win = {
      type: WIN.POOLMAIN,
      buttons: 0,
      seqno: 100,
      objindex: 1,
      text: '1|店|提示|满|page:1:2:528:48|肉|50@101|0|10|0|说明|2|尖牙之靴|55@205|0|5000|0|敏+13|1|',
    };
    dialog.show(win);

    const box = host.children[0];
    const tidyBtn = box.querySelector('.pool-tidy');
    assert.ok(tidyBtn);
    assert.equal(tidyBtn.disabled, false);

    // 底部按钮顺序未受 .pool-tidy 干扰：上一页可用、下一页可用、确认禁用、返回可用。
    const footerBtns = box.querySelectorAll('.buttons button');
    assert.equal(footerBtns.length, 4);
    assert.equal(footerBtns[0].disabled, false);
    assert.equal(footerBtns[2].disabled, true);

    // 点击一键整理只发 sort:auto:1:0，保留窗口并置 inert 防连点，绝不发取出/存回指令。
    tidyBtn.click();
    tidyBtn.click();
    assert.deepEqual(replies, [{ select: 0, data: 'sort:auto:1:0' }]);
    assert.equal(box.inert, true);
    assert.equal(dialog.isOpen, true);

    // 寄放界面不渲染仓库一键整理按钮。
    dialog.show({
      ...win,
      text: '0|526|店|提示|满|bag:0:45|尖牙之靴|0|50|0|敏+13|1|12@47|',
    });
    assert.equal(box.querySelector('.pool-tidy'), null);
  } finally {
    if (prevDoc === undefined) delete globalThis.document;
    else globalThis.document = prevDoc;
    if (prevImg === undefined) delete globalThis.Image;
    else globalThis.Image = prevImg;
  }
});
