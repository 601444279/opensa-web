import assert from 'node:assert/strict';
import test from 'node:test';

const requestedSrcs = [];
let rafCb = null;

globalThis.window = { devicePixelRatio: 1 };
globalThis.location = { port: '5280' };
const store = new Map();
globalThis.localStorage = { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) };
globalThis.requestAnimationFrame = (cb) => { rafCb = cb; return 1; };
globalThis.cancelAnimationFrame = () => { rafCb = null; };
globalThis.Image = class FakeImage {
  complete = true;
  naturalWidth = 64;
  _src = '';
  set src(v) {
    this._src = v;
    requestedSrcs.push(v);
  }
  get src() { return this._src; }
};

function makeEl(tag) {
  const el = {
    tagName: tag.toUpperCase(),
    className: '',
    dataset: {},
    style: {},
    children: [],
    isConnected: true,
    width: 0,
    height: 0,
    classList: {
      set: new Set(),
      add(...xs) { xs.forEach(x => this.set.add(x)); },
      remove(...xs) { xs.forEach(x => this.set.delete(x)); },
      contains(x) { return this.set.has(x); },
      toggle(x, on) { if (on ?? !this.set.has(x)) this.set.add(x); else this.set.delete(x); },
    },
    append(...nodes) { this.children.push(...nodes); },
    replaceChildren(...nodes) { this.children = [...nodes]; },
    remove() {},
    setAttribute() {},
    getContext() {
      return {
        setTransform() {},
        clearRect() {},
        drawImage() {},
        imageSmoothingEnabled: false,
        imageSmoothingQuality: 'high',
      };
    },
  };
  return el;
}

globalThis.document = {
  createElement: makeEl,
  createComment: () => ({}),
  body: makeEl('body'),
};

const sprMap = new Map();
globalThis.fetch = async (url) => {
  const m = String(url).match(/\/api\/spr\/(\d+)\.json$/);
  const data = m ? sprMap.get(Number(m[1])) ?? null : null;
  return { ok: Boolean(data), json: async () => data };
};

const { mixedHatFrame, mixedSaiyanFrame, mixedCharFrame } = await import('../src/hat_frames.ts');
const {
  HD_QUERY,
  PET_PREVIEW_DIR,
  PET_PREVIEW_DIRS,
  gfxFrameUrl,
  pickPreviewSeq,
  pickStillOrPreviewFrame,
} = await import('../src/sprites.ts');
const { SpritePreview } = await import('../src/ui/charmake.ts');
const { pickActionFrames } = await import('../src/ui/manor_award.ts');
const { iconUrl } = await import('../src/ui/panels.ts');
const { PokedexWindow } = await import('../src/ui/pokedex.ts');

function seq(bmps) {
  return { time: 800, frames: bmps.map(bmp => ({ bmp, w: 32, h: 32, ox: -16, oy: -32, dx: 0, dy: 0 })) };
}

test('宠物预览选向默认斜向45度(1)，保留手动指定并在缺方向时按 1→7→0→首个可用 回退', () => {
  assert.equal(PET_PREVIEW_DIR, 1);
  assert.deepEqual([...PET_PREVIEW_DIRS], [1, 7, 0]);

  const full = { spr: 1, actions: { '3': { '0': seq([100]), '1': seq([101]), '5': seq([105]), '7': seq([107]) } } };
  assert.equal(pickPreviewSeq(full, 3, PET_PREVIEW_DIR, PET_PREVIEW_DIRS)?.frames[0].bmp, 101);
  assert.equal(pickPreviewSeq(full, 3, 5, PET_PREVIEW_DIRS)?.frames[0].bmp, 105);

  const noDir1 = { spr: 2, actions: { '3': { '0': seq([200]), '7': seq([207]) } } };
  assert.equal(pickPreviewSeq(noDir1, 3, PET_PREVIEW_DIR, PET_PREVIEW_DIRS)?.frames[0].bmp, 207);
  assert.equal(pickPreviewSeq(noDir1, 3, 5, PET_PREVIEW_DIRS)?.frames[0].bmp, 207);

  const onlyDir0 = { spr: 3, actions: { '3': { '0': seq([300]), '4': seq([304]) } } };
  assert.equal(pickPreviewSeq(onlyDir0, 3, PET_PREVIEW_DIR, PET_PREVIEW_DIRS)?.frames[0].bmp, 300);

  const onlyDir6 = { spr: 4, actions: { '3': { '6': seq([406]) } } };
  assert.equal(pickPreviewSeq(onlyDir6, 3, PET_PREVIEW_DIR, PET_PREVIEW_DIRS)?.frames[0].bmp, 406);
});

test('pickStillOrPreviewFrame 与 iconUrl 保留静图道具，动画宠物默认取斜向45度站立帧', async () => {
  const itemSpr = { spr: 9001, still: { bmp: 5001, w: 24, h: 24, ox: -12, oy: -12 } };
  assert.equal(pickStillOrPreviewFrame(itemSpr)?.bmp, 5001);

  sprMap.set(9002, {
    spr: 9002,
    actions: {
      '0': { '0': seq([6000]), '1': seq([6001]) },
      '3': { '0': seq([6300]), '1': seq([6301]), '7': seq([6307]) },
    },
  });
  assert.equal(await iconUrl(9002), `/api/gfx/6301.png${HD_QUERY}`);

  sprMap.set(9003, {
    spr: 9003,
    actions: { '4': { '0': seq([6400]), '7': seq([6407]) } },
  });
  assert.equal(await iconUrl(9003), `/api/gfx/6407.png${HD_QUERY}`);
});

test('manor_award 的 pickActionFrames 默认斜向45度且支持手动覆盖与回退', () => {
  const spr = { spr: 10, actions: { '3': { '0': seq([10]), '1': seq([11]), '3': seq([13]), '7': seq([17]) } } };
  assert.equal(pickActionFrames(spr, 3)?.frames[0].bmp, 11);
  assert.equal(pickActionFrames(spr, 3, [3])?.frames[0].bmp, 13);

  const noDiag = { spr: 11, actions: { '3': { '0': seq([20]), '4': seq([24]) } } };
  assert.equal(pickActionFrames(noDiag, 3)?.frames[0].bmp, 20);
});

test('SpritePreview 宠物预览默认斜向45度，可手动切换方向且缺失方向自动回退；创角默认朝向不变', async () => {
  sprMap.set(9101, {
    spr: 9101,
    actions: {
      '3': { '0': seq([7000]), '1': seq([7001]), '3': seq([7003]), '7': seq([7007]) },
      '4': { '0': seq([7400]), '1': seq([7401]), '3': seq([7403]), '7': seq([7407]) },
    },
  });

  // 人物默认 dir 仍为 0
  const charPv = new SpritePreview(64, 76, 1);
  assert.equal(charPv.dir, 0);
  charPv.stop();

  // 宠物预览设为默认斜向 45°
  requestedSrcs.length = 0;
  const petPv = new SpritePreview(116, 96);
  petPv.dir = PET_PREVIEW_DIR;
  petPv.fallbackDirs = PET_PREVIEW_DIRS;
  petPv.action = 3;
  await petPv.set(9101);
  assert.ok(requestedSrcs.includes(`/api/gfx/7001.png${HD_QUERY}`));

  // 手动切换方向到 3
  requestedSrcs.length = 0;
  petPv.dir = 3;
  rafCb?.();
  assert.ok(requestedSrcs.includes(`/api/gfx/7003.png${HD_QUERY}`));

  // 手动切换到不存在的方向 5 时回退到 1
  requestedSrcs.length = 0;
  petPv.dir = 5;
  rafCb?.();
  assert.ok(requestedSrcs.includes(`/api/gfx/7001.png${HD_QUERY}`));
  petPv.stop();
});

test('图鉴 playIcon 大小预览均默认斜向45度且依据斜向站立帧决定动作', async () => {
  sprMap.set(9201, {
    spr: 9201,
    actions: {
      '3': { '0': seq([8000, 8001]), '1': seq([8100]) },
      '4': { '1': seq([8401, 8402]) },
    },
  });
  const win = Object.assign(Object.create(PokedexWindow.prototype), {
    previews: new Map(),
  });
  const slot = makeEl('span');
  slot.classList.add('px-big');
  slot.dataset.preview = '9201';
  requestedSrcs.length = 0;
  await win.playIcon(slot);
  const view = win.previews.get(slot);
  assert.equal(view.dir, PET_PREVIEW_DIR);
  assert.deepEqual([...view.fallbackDirs], [...PET_PREVIEW_DIRS]);
  // 方向 1 的站立只有单帧，因此应切到走路动作 4 并拉取 8401/8402
  assert.equal(view.action, 4);
  assert.ok(requestedSrcs.includes(`/api/gfx/8401.png${HD_QUERY}`));
  view.stop();
});

test('创角/地图叠色帧：帽子妹27帧与赛亚人21帧(含绿发)精准切回 ?orig=1，相邻高清帧不变', async () => {
  for (const base of [59179, 60707, 62235, 63763, 65291]) {
    for (let n = -1; n <= 17; n++) {
      const expectHat = base >= 60707 && base <= 63763 && ((n >= 0 && n <= 2) || (n >= 11 && n <= 16));
      assert.equal(mixedHatFrame(base + n), expectHat);
      assert.equal(mixedCharFrame(base + n), expectHat);
      assert.equal(gfxFrameUrl(base + n).endsWith('?orig=1'), expectHat);
    }
  }
  for (const start of [16442, 17970, 19498, 21026, 22554]) {
    for (let i = -1; i <= 17; i++) {
      const expectSaiyan = start >= 17970 && start <= 21026 && (i === 0 || (i >= 11 && i <= 16));
      assert.equal(mixedSaiyanFrame(start + i), expectSaiyan);
      assert.equal(mixedCharFrame(start + i), expectSaiyan);
      assert.equal(gfxFrameUrl(start + i).endsWith('?orig=1'), expectSaiyan);
    }
  }

  // 验证 SpritePreview 创角转向遇到帽子妹/绿色赛亚人叠色帧时请求 ?orig=1
  sprMap.set(100025, {
    spr: 100025,
    actions: {
      '3': { '0': seq([17969]), '1': seq([17970]), '2': seq([60707]) },
    },
  });
  requestedSrcs.length = 0;
  const pv = new SpritePreview(120, 130, 1);
  pv.action = 3;
  pv.dir = 0;
  await pv.set(100025);
  assert.ok(requestedSrcs.includes(`/api/gfx/17969.png${HD_QUERY}`));

  requestedSrcs.length = 0;
  pv.dir = 1;
  rafCb?.();
  assert.ok(requestedSrcs.includes('/api/gfx/17970.png?orig=1'));

  requestedSrcs.length = 0;
  pv.dir = 2;
  rafCb?.();
  assert.ok(requestedSrcs.includes('/api/gfx/60707.png?orig=1'));
  pv.stop();
});
