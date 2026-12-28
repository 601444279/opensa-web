import test from 'node:test';
import assert from 'node:assert/strict';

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
    this.style = { setProperty(k, v) { this[k] = v; } };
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
globalThis.location = { port: '5280' };
globalThis.window = { setTimeout, clearTimeout };
globalThis.Image = class { src = ''; alt = ''; draggable = false; };
globalThis.document = {
  documentElement: new FakeEl('html'),
  body: new FakeEl('body'),
  createElement: (tag) => new FakeEl(tag),
  getElementById: () => null,
};

const { petLabel, petTransText } = await import('../src/ui/pet_label.ts');
const { Panels } = await import('../src/ui/panels.ts');
const { PokedexWindow } = await import('../src/ui/pokedex.ts');
const { POKEDEX_PETS } = await import('../src/ui/auto_catch.ts');
const { selectRole } = await import('../src/store.ts');

function makePet(overrides = {}) {
  return {
    no: 0, gfx: 100373, petId: 303, name: '巴朵兰恩', freeName: '',
    level: 100, hp: 1200, maxHp: 1200, mp: 100, maxMp: 100,
    exp: 123456789, maxExp: 987654321,
    atk: 300, def: 200, quick: 180, ai: 100,
    earth: 0, water: 0, fire: 100, wind: 0, maxSkill: 7,
    transmigration: 0,
    ...overrides,
  };
}

function makePanelsStub(status, viewing = 'self') {
  const petBox = new FakeEl('div');
  const petTeam = new FakeEl('div');
  petBox.hidden = false;
  const p = Object.assign(Object.create(Panels.prototype), {
    status,
    viewing,
    petBox,
    petTeam,
    petPage: 'status',
    petNo: 0,
    petIdentity: '',
    petPreview: { gfx: status.pets[0]?.gfx ?? 0, view: { canvas: new FakeEl('canvas'), stop() {} } },
    deployTried: '',
    deployBlocked: new Set(),
    battleMount: () => undefined,
    inBattle: () => false,
    members: () => [
      { id: 'self', name: '主角', level: 100 },
      { id: 'comp1', name: '阿虎', level: 100 },
    ],
    petOwners: () => [],
    statusOf: () => status,
    onSelectPet: () => {},
    onPetState: () => {},
    onRide: () => {},
    onDropPet: () => {},
    onCompanionPetTrans: () => {},
    companionPetTransHint: () => '',
    renderPets: () => {},
    renderPetTeam: () => {},
    closePopup: () => {},
    closeName: () => {},
    transferBtn: () => {},
    dropPetBtn: () => {},
    compPetTransBtn: () => {},
    closeBtn: () => new FakeEl('button'),
  });
  return p;
}

test('旧档红暴不达出战门槛被服务端拒绝时，点状态钮可从等待顺利回到休息以便入库', () => {
  const redRex = makePet({ petId: 303, name: '巴朵兰恩', gfx: 100373 });
  const status = {
    player: { transmigration: 0, level: 120, learnride: 120, ridePetNo: -1 },
    pets: [redRex, null, null, null, null],
    petState: [0, 0, 0, 0, 0],
    battlePet: -1,
    petSkills: [[], [], [], [], []],
  };
  const p = makePanelsStub(status);
  const selectCalls = [];
  const rideCalls = [];
  const stateCalls = [];
  // 模拟服务端 PET_CanDeploy 拒绝出战（battlePet 保持 -1）
  p.onSelectPet = (no) => { selectCalls.push(no); };
  p.onRide = (no) => { rideCalls.push(no); };
  p.onPetState = (no, st) => { stateCalls.push([no, st]); status.petState[no] = st; };

  // 1. 休息 -> 等待
  p.cyclePet(0);
  assert.equal(status.petState[0], 1);

  // 2. 等待 -> 首次尝试出战（保留原门槛校验与提示）
  p.cyclePet(0);
  assert.deepEqual(selectCalls, [0]);
  assert.equal(status.battlePet, -1);
  assert.equal(status.petState[0], 1);

  // 3. 再次点击：不再卡死在等待，切到邮件
  p.cyclePet(0);
  assert.deepEqual(selectCalls, [0]);
  assert.equal(status.petState[0], 4);

  // 4. 邮件 -> 休息（状态 0 = PET_STAT_NONE，可宠物店入库，且不再误触发骑乘）
  p.cyclePet(0);
  assert.equal(status.petState[0], 0);
  assert.deepEqual(rideCalls, []);
  assert.deepEqual(stateCalls, [[0, 1], [0, 4], [0, 0]]);

  // 5. 若已有其他邮件宠：等待二次点击直接回休息
  status.petState = [1, 4, 0, 0, 0];
  p.deployTried = '';
  p.cyclePet(0); // 首次尝试出战被拒
  assert.equal(status.petState[0], 1);
  p.cyclePet(0); // 二次点击直接回休息
  assert.equal(status.petState[0], 0);
  assert.deepEqual(rideCalls, []);

  // 6. 一转后达标可正常出战并收回
  status.player.transmigration = 1;
  status.petState = [1, 0, 0, 0, 0];
  p.onSelectPet = (no) => { status.battlePet = no; };
  p.cyclePet(0);
  assert.equal(status.battlePet, 0);
  p.cyclePet(0);
  assert.equal(status.battlePet, -1);
});

test('伙伴宠物详情显示转生字，且宠物经验值加宽右对齐不重叠', () => {
  assert.equal(petTransText(0), '');
  assert.equal(petTransText(undefined), '');
  assert.equal(petTransText(1), '1转');
  assert.equal(petTransText(2), '2转');
  assert.equal(petLabel({ name: '巴朵兰恩', gfx: 100373 }), '巴朵兰恩');

  const compPet = makePet({
    name: '扬奇洛斯', gfx: 100350, petId: 85,
    level: 135, transmigration: 2, exp: 123456789, maxExp: 987654321,
  });
  const status = {
    player: { transmigration: 5, level: 140, learnride: 140, ridePetNo: -1 },
    pets: [compPet, null, null, null, null],
    petState: [0, 0, 0, 0, 0],
    battlePet: -1,
    petSkills: [[], [], [], [], []],
  };
  const p = makePanelsStub(status, 'comp1');
  p.renderPetsSkin();

  const transEl = p.petBox.querySelector('.pet-trans');
  assert.ok(transEl, '伙伴宠物详情应显示转生字');
  assert.equal(transEl.textContent, '2转');
  assert.equal(transEl.style.color, '#a0f43a');
  assert.equal(transEl.style.left, 'calc(var(--u) * 100)');
  assert.equal(transEl.style.top, 'calc(var(--u) * 85)');

  const svs = p.petBox.querySelectorAll('.sv');
  const expEl = svs.find(e => e.textContent === '123456789');
  const maxExpEl = svs.find(e => e.textContent === '987654321');
  assert.ok(expEl && maxExpEl, '应渲染当前经验与升级经验');
  assert.equal(expEl.style.textAlign, 'right');
  assert.equal(maxExpEl.style.textAlign, 'right');
  assert.equal(expEl.style.left, 'calc(var(--u) * 50)');
  assert.equal(expEl.style.width, 'calc(var(--u) * 88)');
  assert.equal(maxExpEl.style.left, 'calc(var(--u) * 50)');
  assert.equal(maxExpEl.style.width, 'calc(var(--u) * 88)');

  // 0 转宠物不显示转生字，负经验保持空白
  compPet.transmigration = 0;
  compPet.exp = -1;
  p.renderPetsSkin();
  assert.equal(p.petBox.querySelector('.pet-trans'), null);
  assert.ok(!p.petBox.querySelectorAll('.sv').some(e => e.textContent === '-1'));
});

test('相册图鉴列表属性圆点固定在收藏钮前对齐，详情属性条标签与数值不压缩错位', () => {
  localStorage.clear();
  selectRole('acc1', '图鉴对齐');
  const host = new FakeEl('div');
  const win = new PokedexWindow(host, '图鉴对齐');

  // 让可骑宠和普通宠混合可见/不可见
  const ridePet = POKEDEX_PETS.find(p => p.ride && p.attr.some(v => v > 0));
  const normalPet = POKEDEX_PETS.find(p => !p.ride && p.attr.some(v => v > 0));
  const unseenPet = POKEDEX_PETS.find(p => p !== ridePet && p !== normalPet && p.attr.some(v => v > 0));
  assert.ok(ridePet && normalPet && unseenPet);
  win.recordPets([ridePet]);
  win.recordSeen([normalPet]);
  win.open();

  const items = win.box.querySelector('.px-list').querySelectorAll('.px-item');
  const rowOf = (pet) => items.find(r => r.querySelector('.px-nm')?.textContent === petLabel(pet));
  for (const [pet, visible] of [[ridePet, true], [normalPet, true], [unseenPet, false]]) {
    const row = rowOf(pet);
    assert.ok(row, `应存在 ${pet.name}`);
    const mini = row.querySelector('.px-mini');
    const children = mini.children;
    const dotIdx = children.findIndex(c => c.classList.contains('px-dot'));
    const favIdx = children.findIndex(c => c.classList.contains('px-fav-btn'));
    assert.ok(dotIdx >= 0 && favIdx === dotIdx + 1, `${pet.name} 属性点应紧贴收藏钮前对齐`);
    const dot = children[dotIdx];
    assert.equal(dot.style.flexShrink, '0');
    if (visible) {
      assert.ok(dot.style.background, `${pet.name} 已知宠应有属性色`);
      assert.notEqual(dot.style.visibility, 'hidden');
    } else {
      assert.equal(dot.style.visibility, 'hidden');
      assert.equal(dot.getAttribute('aria-hidden'), 'true');
    }
  }

  // 详情页属性条
  win.renderDetail(ridePet);
  const rows = win.box.querySelector('.px-detail').querySelectorAll('.attrrow');
  assert.equal(rows.length, 4);
  for (const r of rows) {
    assert.equal(r.children[0].style.flexShrink, '0');
    assert.equal(r.children[2].style.flexShrink, '0');
  }
});
