import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

class FakeStyle {
  constructor() { this.map = new Map(); }
  setProperty(k, v) { this.map.set(k, String(v)); }
  removeProperty(k) { this.map.delete(k); }
  getPropertyValue(k) { return this.map.get(k) ?? ''; }
}

class FakeElement {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.id = '';
    this.className = '';
    this.textContent = '';
    this.hidden = false;
    this.disabled = false;
    this.type = '';
    this.value = '';
    this.placeholder = '';
    this.enterKeyHint = '';
    this.maxLength = 0;
    this.dataset = {};
    this.style = new FakeStyle();
    this.children = [];
    this.parentElement = null;
    this.listeners = new Map();
    this.onclick = null;
    this.scrollTop = 0;
    this.scrollHeight = 0;
    this.clientHeight = 100;
  }
  append(...nodes) {
    for (const n of nodes) {
      n.parentElement = this;
      this.children.push(n);
    }
  }
  appendChild(n) { this.append(n); return n; }
  replaceChildren(...nodes) {
    this.children = [];
    this.append(...nodes);
  }
  get firstChild() { return this.children[0] ?? null; }
  remove() {
    if (!this.parentElement) return;
    this.parentElement.children = this.parentElement.children.filter(c => c !== this);
    this.parentElement = null;
  }
  addEventListener(type, fn) {
    const arr = this.listeners.get(type) ?? [];
    arr.push(fn);
    this.listeners.set(type, arr);
  }
  dispatch(type, ev = {}) {
    for (const fn of this.listeners.get(type) ?? []) fn(ev);
  }
  click() { if (!this.disabled && this.onclick) this.onclick(); }
  focus() {}
  blur() {}
  querySelector(sel) {
    const cls = sel.startsWith('.') ? sel.slice(1) : null;
    const walk = (el) => {
      for (const c of el.children) {
        if (cls && c.className.split(/\s+/).includes(cls)) return c;
        const hit = walk(c);
        if (hit) return hit;
      }
      return null;
    };
    return walk(this);
  }
  allDescendants() {
    const out = [];
    const walk = (el) => {
      for (const c of el.children) { out.push(c); walk(c); }
    };
    walk(this);
    return out;
  }
}

function createStorage() {
  const store = new Map();
  return {
    store,
    getItem(k) { return store.has(k) ? store.get(k) : null; },
    setItem(k, v) { store.set(k, String(v)); },
    removeItem(k) { store.delete(k); },
    clear() { store.clear(); },
  };
}

const storage = createStorage();
const rootEl = new FakeElement('html');
const bodyEl = new FakeElement('body');

globalThis.window = globalThis;
globalThis.localStorage = storage;
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
globalThis.requestAnimationFrame = (fn) => { fn(); return 1; };
globalThis.ResizeObserver = class { observe() {} disconnect() {} };
globalThis.document = {
  documentElement: rootEl,
  body: bodyEl,
  createElement: (tag) => new FakeElement(tag),
};

const { skey } = await import('../src/store.ts');
const { FONT_SCALES, normalizeFontScale, fontScale, ChatUI } = await import('../src/ui/chat.ts');
const { SystemWindow } = await import('../src/ui/windows.ts');

test('默认原样、档位校验、偏好持久化与无痕模式容错', () => {
  storage.clear();
  rootEl.style = new FakeStyle();
  fontScale.reload(rootEl);

  assert.equal(fontScale.get('chat'), 1);
  assert.equal(fontScale.get('system'), 1);
  assert.equal(rootEl.style.getPropertyValue('--chat-fs-scale'), '');
  assert.equal(rootEl.style.getPropertyValue('--sys-fs-scale'), '');

  assert.equal(normalizeFontScale('1.3'), 1.3);
  assert.equal(normalizeFontScale(99), 1);
  assert.equal(normalizeFontScale('bad'), 1);
  assert.equal(normalizeFontScale(null), 1);

  assert.equal(fontScale.step('chat', -1, rootEl), false);
  assert.equal(fontScale.step('chat', 1, rootEl), true);
  assert.equal(fontScale.get('chat'), 1.15);
  assert.equal(storage.getItem(skey('sa.fontScale.chat')), '1.15');
  assert.equal(rootEl.style.getPropertyValue('--chat-fs-scale'), '1.15');

  assert.equal(fontScale.set('system', 1.5, rootEl), true);
  assert.equal(fontScale.step('system', 1, rootEl), false);
  assert.equal(fontScale.set('system', 2, rootEl), false);
  assert.equal(storage.getItem(skey('sa.fontScale.system')), '1.5');
  assert.equal(rootEl.style.getPropertyValue('--sys-fs-scale'), '1.5');

  // 刷新重载后保持已保存偏好
  rootEl.style = new FakeStyle();
  fontScale.reload(rootEl);
  assert.equal(fontScale.get('chat'), 1.15);
  assert.equal(fontScale.get('system'), 1.5);
  assert.equal(rootEl.style.getPropertyValue('--chat-fs-scale'), '1.15');
  assert.equal(rootEl.style.getPropertyValue('--sys-fs-scale'), '1.5');

  // 恢复默认清除 CSS 变量
  assert.equal(fontScale.reset(rootEl), true);
  assert.equal(fontScale.reset(rootEl), false);
  assert.equal(rootEl.style.getPropertyValue('--chat-fs-scale'), '');
  assert.equal(rootEl.style.getPropertyValue('--sys-fs-scale'), '');

  // 无痕模式抛错时不崩溃
  const prevStorage = globalThis.localStorage;
  globalThis.localStorage = {
    getItem() { throw new Error('blocked'); },
    setItem() { throw new Error('blocked'); },
  };
  try {
    assert.equal(fontScale.step('chat', 1, rootEl), true);
    assert.equal(fontScale.get('chat'), FONT_SCALES[1]);
  } finally {
    globalThis.localStorage = prevStorage;
    storage.clear();
    fontScale.reload(rootEl);
  }
});

test('系统设定「字体大小」子页调节聊天与系统列表字号并支持 Esc 返回', () => {
  storage.clear();
  rootEl.style = new FakeStyle();
  fontScale.reload(rootEl);

  const beeps = [];
  const host = new FakeElement('div');
  const win = new SystemWindow(host, {
    hd: () => {},
    hdLabel: () => '高清',
    logout: () => {},
    recordPoint: () => {},
    aiSetting: () => {},
    expRate: { get: () => 1, set: () => {} },
    sound: {
      get: () => ({ bgm: 8, se: 8, stereo: true, pitch: 0 }),
      set: () => {},
      beep: (ok) => beeps.push(ok),
    },
  });

  win.open();
  assert.equal(win.box.dataset.page, 'main');
  const fontEntry = win.box.allDescendants().find(el => el.tagName === 'BUTTON' && el.textContent === '字体大小');
  assert.ok(fontEntry, '系统设定主页应包含「字体大小」');

  fontEntry.click();
  assert.equal(win.box.dataset.page, 'font');
  assert.equal(win.box.querySelector('.title').textContent, '字体大小');

  const getControls = () => {
    const all = win.box.allDescendants();
    const notes = all.filter(el => el.className.includes('sk-optnote')).map(el => el.textContent);
    const buttons = all.filter(el => el.tagName === 'BUTTON');
    return { notes, buttons };
  };

  let ui = getControls();
  assert.deepEqual(ui.notes, ['◆ 聊天文字 100% ◆', '◆ 系统列表 100% ◆']);
  const [chatDec, chatInc, sysDec, sysInc, resetBtn] = ui.buttons;
  assert.equal(chatDec.disabled, true);
  assert.equal(sysDec.disabled, true);
  assert.equal(resetBtn.disabled, true);

  // 分别放大聊天文字与系统列表
  chatInc.click();
  ui = getControls();
  assert.equal(ui.notes[0], '◆ 聊天文字 115% ◆');
  assert.equal(rootEl.style.getPropertyValue('--chat-fs-scale'), '1.15');
  assert.equal(storage.getItem(skey('sa.fontScale.chat')), '1.15');

  // 系统列表连点到上限 150%
  for (let i = 0; i < 3; i++) getControls().buttons[3].click();
  ui = getControls();
  assert.equal(ui.notes[1], '◆ 系统列表 150% ◆');
  assert.equal(ui.buttons[3].disabled, true);
  assert.equal(rootEl.style.getPropertyValue('--sys-fs-scale'), '1.5');
  assert.equal(storage.getItem(skey('sa.fontScale.system')), '1.5');
  assert.equal(ui.buttons[4].disabled, false);

  // 恢复默认
  ui.buttons[4].click();
  ui = getControls();
  assert.deepEqual(ui.notes, ['◆ 聊天文字 100% ◆', '◆ 系统列表 100% ◆']);
  assert.equal(rootEl.style.getPropertyValue('--chat-fs-scale'), '');
  assert.equal(rootEl.style.getPropertyValue('--sys-fs-scale'), '');
  assert.ok(beeps.every(Boolean));

  // Esc 返回主页
  win.escape();
  assert.equal(win.box.dataset.page, 'main');
});

test('ChatUI 启动恢复字号偏好，字号变更时仅在贴底状态自动滚到底部', () => {
  storage.clear();
  rootEl.style = new FakeStyle();
  storage.setItem(skey('sa.fontScale.chat'), '1.3');
  storage.setItem(skey('sa.fontScale.system'), '1.15');

  const host = new FakeElement('div');
  const chat = new ChatUI(host);
  assert.equal(rootEl.style.getPropertyValue('--chat-fs-scale'), '1.3');
  assert.equal(rootEl.style.getPropertyValue('--sys-fs-scale'), '1.15');

  const logEl = host.allDescendants().find(el => el.className === 'log');
  assert.ok(logEl);
  logEl.clientHeight = 100;
  logEl.scrollHeight = 260;
  logEl.scrollTop = 160;
  logEl.dispatch('scroll');

  // 贴底时放大字号，内容增高后自动滚到底部
  logEl.scrollHeight = 340;
  fontScale.set('chat', 1.5, rootEl);
  assert.equal(logEl.scrollTop, 340);

  // 用户往上翻看历史记录时，调整字号不打断当前阅读位置
  logEl.scrollTop = 40;
  logEl.dispatch('scroll');
  logEl.scrollHeight = 220;
  fontScale.set('chat', 1, rootEl);
  assert.equal(logEl.scrollTop, 40);

  chat.add('测试消息');
  assert.equal(logEl.children.length, 1);
});

test('CSS 规则接入字体倍率、防裁切滚动与窄屏兼容', () => {
  const skinCss = fs.readFileSync(new URL('../src/ui/skin.css', import.meta.url), 'utf8');
  const mobileCss = fs.readFileSync(new URL('../src/ui/mobile.css', import.meta.url), 'utf8');

  assert.match(skinCss, /#chat \.log[\s\S]*var\(--chat-fs-scale, 1\)/);
  assert.match(skinCss, /#chat \.log[\s\S]*overflow-y:\s*auto/);
  assert.match(skinCss, /#chat \.bar[\s\S]*height:\s*auto;\s*min-height:/);
  assert.match(skinCss, /#chat input[\s\S]*height:\s*auto;\s*min-height:[\s\S]*var\(--chat-fs-scale, 1\)/);

  assert.match(skinCss, /#systemWin\[data-page="font"\]/);
  assert.match(skinCss, /#systemWin \.sk-body[\s\S]*overflow-y:\s*auto[\s\S]*var\(--sys-fs-scale, 1\)/);
  assert.match(skinCss, /#systemWin \.sk-body > \* \{ flex-shrink: 0; \}/);
  assert.match(skinCss, /#systemWin \.sk-opt[\s\S]*white-space:\s*pre-wrap;\s*overflow-wrap:\s*anywhere/);

  assert.match(mobileCss, /html\.skin\.bar2 body #chat \.log/);
  assert.match(mobileCss, /html\.skin\.bar2 body #systemWin/);
  assert.match(mobileCss, /#systemWin \.sk-optnote \{ font-size: max\(12px, calc\(var\(--fs\) \* var\(--sys-fs-scale, 1\)\)\); \}/);
  assert.match(mobileCss, /#chat input \{ font-size: max\(16px, calc\(var\(--fs\) \* var\(--chat-fs-scale, 1\)\)\);/);
});
