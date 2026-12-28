import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.location = { port: '5280' };
globalThis.window = { setInterval: () => 1, setTimeout: () => 1, clearInterval() {}, clearTimeout() {} };
globalThis.localStorage = { getItem: () => null, setItem() {} };
globalThis.requestAnimationFrame = () => 1;
globalThis.cancelAnimationFrame = () => {};
globalThis.Image = class { src = ''; };

function makeNode(tag = 'div') {
  const classes = new Set();
  const attrs = new Map();
  return {
    tagName: tag.toUpperCase(),
    className: '',
    textContent: '',
    title: '',
    hidden: false,
    children: [],
    dataset: {},
    style: { setProperty() {} },
    classList: {
      add(...cs) { for (const c of cs) classes.add(c); },
      remove(...cs) { for (const c of cs) classes.delete(c); },
      toggle(c, on) { if (on === undefined) { if (classes.has(c)) classes.delete(c); else classes.add(c); } else if (on) classes.add(c); else classes.delete(c); },
      contains(c) { return classes.has(c); },
    },
    get childElementCount() { return this.children.length; },
    setAttribute(k, v) { attrs.set(k, String(v)); },
    getAttribute(k) { return attrs.get(k) ?? null; },
    append(...cs) { this.children.push(...cs); },
    prepend(...cs) { this.children.unshift(...cs); },
    after() {},
    appendChild(c) { this.children.push(c); return c; },
    insertBefore(c, ref) {
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx < 0) this.children.push(c); else this.children.splice(idx, 0, c);
      return c;
    },
    get lastElementChild() { return this.children[this.children.length - 1] ?? null; },
    replaceChildren(...cs) { this.children = [...cs]; },
    remove() {},
    getAnimations() { return []; },
    animate() { return { finished: Promise.resolve(), cancel() {} }; },
    querySelector(sel) {
      const m = /^button\[aria-label="(.+)"\]$/.exec(sel);
      if (m) return this.children.find((c) => c.getAttribute?.('aria-label') === m[1]) ?? null;
      return null;
    },
    querySelectorAll() { return []; },
    getContext() { return { clearRect() {}, drawImage() {} }; },
  };
}

globalThis.document = {
  hidden: true,
  documentElement: makeNode('html'),
  body: makeNode('body'),
  createElement: (tag) => makeNode(tag),
  addEventListener() {},
  removeEventListener() {},
};
globalThis.fetch = async () => ({ ok: false, json: async () => null });

const { BattleUI } = await import('../src/ui/battle.ts');
const { Stage, Actor } = await import('../src/ui/battle_movie.ts');
const { aiMode } = await import('../src/ui/ai_mode.ts');

const BC_LINE = 'BC|0|0|主角||186A0|32|C8|C8|0|0||0|0|0|A|威伯||18704|F|5A|5A|0|0||0|0|0|';

function createBattle() {
  const host = makeNode('div');
  const ui = new BattleUI(host);
  const sent = [];
  ui.onCommand = (cmd) => sent.push(cmd);
  ui.status = {
    player: { name: '主角', level: 50, maxMp: 100, atk: 80 },
    battlePet: -1,
    pets: [],
    petState: [0, 0, 0, 0, 0],
    petSkills: [],
    magics: [],
    items: Array(54).fill(null),
    proSkills: [],
    prof: { cls: 0 },
  };
  return { ui, sent };
}

test('开场定时比 holdUntil 提前 1ms 触发时不卡死首回合，自动正常出手且同回合不重复出手', async (t) => {
  let now = 1000;
  t.mock.method(performance, 'now', () => now);
  const timers = [];
  const origSet = globalThis.setTimeout;
  const origClear = globalThis.clearTimeout;
  globalThis.setTimeout = (fn, ms) => {
    const entry = { fn, ms, cleared: false };
    timers.push(entry);
    return entry;
  };
  globalThis.clearTimeout = (entry) => { if (entry && typeof entry === 'object') entry.cleared = true; };
  t.after(() => {
    globalThis.setTimeout = origSet;
    globalThis.clearTimeout = origClear;
    aiMode.set(false);
  });

  aiMode.set(true);
  const { ui, sent } = createBattle();
  ui.start(-1, 0);
  await Promise.resolve();
  ui.handle('BP|0|0|32');
  ui.handle(BC_LINE);
  ui.handle('BA|0|0');

  assert.equal(ui.turn, -1);
  assert.deepEqual(sent, []);
  const hold = timers.findLast((x) => !x.cleared);
  assert.ok(hold, '应挂上开场等待定时器');

  // 模拟定时器比 performance.now() + wait 早 0.5ms 触发
  now = ui.holdUntil - 0.5;
  hold.fn();

  assert.equal(ui.turn, 0);
  assert.equal(ui.holdUntil, 0);
  assert.equal(sent.length, 2); // 人物指令 + 宠物待机
  // 同回合重发 BA 不重复出手
  ui.handle('BA|1|0');
  assert.equal(sent.length, 2);
});

test('开场等待期间切手动，到点立刻显示人物行动阶段，且重复 BC 不再次延长等待', async (t) => {
  let now = 2000;
  t.mock.method(performance, 'now', () => now);
  const timers = [];
  const origSet = globalThis.setTimeout;
  const origClear = globalThis.clearTimeout;
  globalThis.setTimeout = (fn, ms) => {
    const entry = { fn, ms, cleared: false };
    timers.push(entry);
    return entry;
  };
  globalThis.clearTimeout = (entry) => { if (entry && typeof entry === 'object') entry.cleared = true; };
  t.after(() => {
    globalThis.setTimeout = origSet;
    globalThis.clearTimeout = origClear;
    aiMode.set(false);
  });

  aiMode.set(true);
  const { ui, sent } = createBattle();
  ui.start(-1, 0);
  await Promise.resolve();
  ui.handle('BP|0|0|32');
  ui.handle(BC_LINE);
  ui.handle('BA|0|0');

  // 等待期间用户切手动
  aiMode.set(false);
  const hold = timers.findLast((x) => !x.cleared);
  hold.fn();

  assert.equal(ui.turn, 0);
  assert.equal(ui.phase, 'player');
  assert.deepEqual(sent, []);

  // 若在另一场里开场等待已结束但首回合 BA 还没到，再次收到 BC 不应重新触发进场等待
  ui.start(-1, 0);
  await Promise.resolve();
  ui.handle('BP|0|0|32');
  ui.handle(BC_LINE);
  const hold2 = timers.findLast((x) => !x.cleared);
  hold2.fn();
  assert.equal(ui.holdUntil, 0);
  ui.handle(BC_LINE.replace('186A0', '186A5'));
  assert.equal(ui.holdUntil, 0);
  assert.equal(ui.root.classList.contains('entering'), false);
  ui.handle('BA|0|0');
  assert.equal(ui.phase, 'player');
  assert.equal(ui.root.classList.contains('entering'), false);
});

test('后台 backgroundStep 在 holdUntil 到点后能推进排队 BA，不阻塞自动战斗', async (t) => {
  let now = 5000;
  t.mock.method(performance, 'now', () => now);
  const origSet = globalThis.setTimeout;
  const origClear = globalThis.clearTimeout;
  globalThis.setTimeout = () => ({});
  globalThis.clearTimeout = () => {};
  t.after(() => {
    globalThis.setTimeout = origSet;
    globalThis.clearTimeout = origClear;
    aiMode.set(false);
  });

  aiMode.set(true);
  const { ui, sent } = createBattle();
  ui.start(-1, 0);
  await Promise.resolve();
  ui.handle('BP|0|0|32');
  ui.handle(BC_LINE);
  ui.handle('BA|0|0');
  assert.equal(sent.length, 0);

  now = ui.holdUntil + 10;
  ui.backgroundStep();
  assert.equal(ui.turn, 0);
  assert.equal(sent.length, 2);
});

test('慢放状态下异常动作仍按 1800 拍超时中止，不被拉长 4 倍', () => {
  const stage = new Stage({ sound() {}, other() {}, loadSpr: async () => null });
  const a = new Actor(0, 400, 200, 3, 500, 500);
  stage.actors.set(0, a);
  stage.play('BH|a0|r0|f0|d0|p0|FF|');
  stage.tick();
  // 模拟慢放卡死
  stage.slow = 1;
  a.vct = 999;
  for (let i = 0; i < 1810 && stage.playing; i++) stage.tick();
  assert.equal(stage.playing, false);
});

test('施放属性精灵显示对应地水火风图标，恢复或新开战时隐藏', async () => {
  const { ui } = createBattle();
  ui.start(-1, 0);
  await Promise.resolve();
  ui.introPlaying = false;
  ui.holdUntil = 0;
  ui.handle('BP|0|0|32');
  ui.handle(BC_LINE);
  ui.releaseIntroHold();

  assert.equal(ui.fieldAttr.hidden, true);

  const expected = [
    [1, '地', '25120'],
    [2, '水', '25123'],
    [3, '火', '25126'],
    [4, '风', '25129'],
  ];
  for (const [attr, name, fallbackId] of expected) {
    ui.stage.spr = () => null;
    ui.handle(`BV|0|${attr}|`);
    for (let i = 0; i < 10 && ui.stage.playing; i++) ui.stage.tick();
    assert.equal(ui.stage.field, attr);
    assert.equal(ui.fieldAttr.hidden, false);
    assert.equal(ui.fieldAttr.dataset.attr, String(attr));
    assert.equal(ui.fieldAttr.title, `场地属性：${name}`);
    const img = ui.fieldAttr.children[0];
    assert.ok(img && img.src.includes(fallbackId), `应显示${name}属性图标`);
  }

  // 场地属性恢复（BV|15|0）后隐藏图标
  ui.handle('BV|15|0|');
  for (let i = 0; i < 10 && ui.stage.playing; i++) ui.stage.tick();
  assert.equal(ui.stage.field, 0);
  assert.equal(ui.fieldAttr.hidden, true);
});

test('三套发色只在叠色的21帧切回原图，保留相邻高清帧', async () => {
  const { battleFrameUrl } = await import('../src/ui/battle.ts');
  for (const start of [17970, 19498, 21026]) {
    for (let i = -1; i <= 17; i++) {
      assert.equal(battleFrameUrl(start+i).endsWith('?orig=1'), i === 0 || (i >= 11 && i <= 16));
    }
  }
  assert.equal(battleFrameUrl(16442), '/api/gfx/16442.png');
});

test('特效在同一位置只写一次样式，跟随、地震、显隐和结束仍逐帧生效', () => {
  const { ui } = createBattle();
  const follow = { no:1, y:48 };
  const fx = { kind:'anim', x:100, y:120, layer:'over', follow, anim:{ frame:null } };
  const num = { kind:'num', x:100, y:120, text:'321', color:1 };
  ui.stage = {effects:[fx,num], quaking:false, piyoPoint:0, quakeCur:0};
  ui.ground.hidden = true;
  ui.draw();
  const im = ui.effEls.get(fx).el, text = ui.effEls.get(num).el;
  const writes = [];
  im.style = new Proxy(im.style, {set(o,k,v) { writes.push(k); o[k]=v; return true; }});
  assert.equal(im.style.display, 'none');
  assert.equal(im.style.zIndex, '49');
  ui.draw();
  assert.deepEqual(writes, []);
  follow.y = 64.5;
  ui.stage.quaking = true;
  num.y -= 6;
  ui.draw();
  assert.equal(im.style.zIndex, '66');
  assert.match(im.style.top, /\* -128\)/);
  assert.match(text.style.top, /\* -126\)/);
  fx.anim.frame = {bmp:123};
  im.dataset.img = '123';
  ui.draw();
  assert.equal(im.style.display, '');
  fx.hide = true;
  fx.pos = () => [100,120];
  ui.draw();
  assert.equal(im.style.display, 'none');
  assert.match(im.style.top, /\* -120\)/);
  ui.stage.effects = [];
  ui.draw();
  assert.equal(ui.effEls.size, 0);
});
