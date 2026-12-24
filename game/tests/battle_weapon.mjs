import test from 'node:test';
import assert from 'node:assert/strict';
import { Stage, Actor, ANIM } from '../src/ui/battle_movie.ts';

const shortFx = (snd = 0) => ({
  actions: { 0: { 0: { time: 48, frames: [{ bmp: 1 }, { bmp: 2, snd }, { bmp: 3 }] } } },
});

function makeStage(overrides = {}) {
  const sounds = [];
  const gfxCalls = [];
  const stage = new Stage({
    sound: (se) => sounds.push(se),
    other() {},
    nix() {},
    spawn: () => null,
    loadSpr: async () => null,
    bgm: () => 0,
    text() {},
    gfx: (no, gfx) => gfxCalls.push([no, gfx]),
    ...overrides,
  });
  return { stage, sounds, gfxCalls };
}

function runUntilDone(stage, limit = 800) {
  for (let i = 0; i < limit && stage.playing; i++) stage.tick();
  assert.equal(stage.playing, false, '演出未在预期拍数内结束');
}

test('打击音按原版 play_damage 分武器，弓(10005)和投掷斧(10006)不误播 250', () => {
  const expected = [
    [10000, 250],
    [10001, 254],
    [10002, 251],
    [10003, 251],
    [10004, 252],
    [10005, null],
    [10006, null],
    [10007, 254],
  ];
  for (const [hitCode, se] of expected) {
    const { stage, sounds } = makeStage();
    const a = new Actor(0, 400, 240, 3, 500, 500);
    const t = new Actor(10, 200, 200, 7, 500, 500);
    const frames = [{ bmp: 1 }, { bmp: 2, snd: hitCode }, { bmp: 3 }];
    a.spr = { actions: { 0: Object.fromEntries(Array.from({ length: 8 }, (_, d) => [d, { time: 48, frames }])) } };
    stage.actors.set(0, a);
    stage.actors.set(10, t);
    stage.play('BH|a0|rA|f2|dA|p0|FF|');
    runUntilDone(stage, 400);
    assert.equal(t.life, 490);
    if (se === null) {
      assert.equal(sounds.includes(250), false, `hitCode=${hitCode} 不应播放 250`);
    } else {
      assert.equal(sounds.includes(se), true, `hitCode=${hitCode} 应播放 ${se}`);
    }
  }
});

test('多段普攻帧命中闪避目标时只触发一次闪避位移与 Counter 图标', () => {
  const { stage, sounds } = makeStage();
  const a = new Actor(0, 400, 240, 3, 500, 500);
  const t = new Actor(10, 200, 200, 7, 500, 500);
  const frames = [
    { bmp: 1 },
    { bmp: 2, snd: 10101 },
    { bmp: 3 },
    { bmp: 4, snd: 10101 },
    { bmp: 5 },
    { bmp: 6, snd: 10001 },
    { bmp: 7 },
  ];
  a.spr = { actions: { 0: Object.fromEntries(Array.from({ length: 8 }, (_, d) => [d, { time: 112, frames }])) } };
  stage.actors.set(0, a);
  stage.actors.set(10, t);

  // ATT_DODGE (0x20) | ATT_COUNTER (0x10) = 0x30
  stage.play('BH|a0|rA|f30|d0|p0|FF|');
  let maxDist = 0;
  let maxCounterIcons = 0;
  for (let i = 0; i < 400 && stage.playing; i++) {
    stage.tick();
    const dist = Math.hypot(t.x - t.homeX, t.y - t.homeY);
    if (dist > maxDist) maxDist = dist;
    const cnt = stage.effects.filter((e) => e.kind === 'icon' && e.img === 26507).length;
    if (cnt > maxCounterIcons) maxCounterIcons = cnt;
  }
  assert.equal(stage.playing, false);
  assert.ok(Math.abs(maxDist - 80) < 0.01, `闪避后退应恰好 80px(20拍)，实际 ${maxDist}`);
  assert.equal(maxCounterIcons, 1, 'Counter 图标只应弹出一次');
  assert.equal(sounds.filter((n) => n === 8).length, 3, '三段挥空各播一次音效 8');
  assert.deepEqual([t.x, t.y], [t.homeX, t.homeY]);
});

test('装备挡格 ATT_ARRANGE 弹出 Guard 图标并切防御动作', () => {
  const { stage } = makeStage();
  const a = new Actor(0, 400, 240, 3, 500, 500);
  const t = new Actor(10, 200, 200, 7, 500, 500);
  stage.actors.set(0, a);
  stage.actors.set(10, t);

  // ATT_ARRANGE = 1 << 24 = 0x1000000
  stage.play('BH|a0|rA|f1000000|d0|p0|FF|');
  let sawGuardIcon = false;
  let sawGuardAct = false;
  for (let i = 0; i < 400 && stage.playing; i++) {
    stage.tick();
    if (stage.effects.some((e) => e.kind === 'icon' && e.img === 26510)) sawGuardIcon = true;
    if (t.act === ANIM.GUARD) sawGuardAct = true;
  }
  assert.equal(stage.playing, false);
  assert.equal(sawGuardIcon, true);
  assert.equal(sawGuardAct, true);
});

test('宠物爆弹 ATT_EXPLODE 播放 101418 特效并将出手者血量置 1', () => {
  const { stage } = makeStage();
  stage.spr = () => shortFx();
  const a = new Actor(5, 400, 240, 3, 300, 500);
  const t = new Actor(10, 200, 200, 7, 500, 500);
  stage.actors.set(5, a);
  stage.actors.set(10, t);

  // ATT_EXPLODE = 1 << 29 = 0x20000000
  stage.play('BH|a5|rA|f20000002|d64|p0|FF|');
  let sawExplodeFx = false;
  for (let i = 0; i < 400 && stage.playing; i++) {
    stage.tick();
    if (stage.effects.some((e) => e.sprNo === 101418)) sawExplodeFx = true;
  }
  assert.equal(stage.playing, false);
  assert.equal(sawExplodeFx, true);
  assert.equal(a.life, 1);
  assert.equal(t.life, 400);
});

test('Bc 上马换图指令调用 gfx 回调并保持待机，不阻塞后续攻击', () => {
  const { stage, gfxCalls } = makeStage();
  const a = new Actor(0, 400, 240, 3, 500, 500);
  const t = new Actor(10, 200, 200, 7, 500, 500);
  stage.actors.set(0, a);
  stage.actors.set(10, t);

  stage.play('Bc|a0|18C18|0|BH|a0|rA|f2|d14|p0|FF|');
  runUntilDone(stage, 400);
  assert.deepEqual(gfxCalls, [[0, 0x18c18]]);
  assert.equal(t.life, 480);
  assert.equal(a.vct, 0);
});

test('石头投掷多目标且首目标被击杀时，副碎块不串扰次目标结算', () => {
  const { stage } = makeStage();
  stage.spr = () => shortFx();
  const a = new Actor(0, 500, 320, 3, 500, 500);
  const t1 = new Actor(10, 180, 220, 7, 50, 500);
  const t2 = new Actor(11, 240, 190, 7, 500, 500);
  stage.actors.set(0, a);
  stage.actors.set(10, t1);
  stage.actors.set(11, t2);

  stage.play('BB|a0|w2|rA|f2|d64|p0|rB|f2|d1E|p0|FF|');
  runUntilDone(stage, 1200);
  assert.equal(t1.life, 0);
  assert.equal(t2.life, 470);
  assert.equal(a.vct, 0);
});

test('弓连射多目标、投掷斧、鞭炮及骑乘缺 THROW 动作均正常完成', () => {
  for (const [line, expectedHp] of [
    ['BB|a0|w0|rA|f2|dA|p0|rB|f2|d14|p0|FF|', [490, 480]],
    ['BB|a0|w1|rA|f2|d19|p0|FF|', [475, 500]],
    ['BB|a0|w3|rA|f0|d0|p0|FF|', [500, 500]],
  ]) {
    const { stage } = makeStage();
    stage.spr = () => shortFx();
    const a = new Actor(0, 500, 320, 3, 500, 500);
    // 骑乘造型只有 ANIM.ATTACK(0)，没有 ANIM.THROW(12)
    a.spr = { actions: { 0: { 3: { time: 48, frames: [{ bmp: 1 }, { bmp: 2, snd: 10005 }, { bmp: 3 }] } } } };
    const t1 = new Actor(10, 180, 220, 7, 500, 500);
    const t2 = new Actor(11, 240, 190, 7, 500, 500);
    stage.actors.set(0, a);
    stage.actors.set(10, t1);
    stage.actors.set(11, t2);

    stage.play(line);
    runUntilDone(stage, 800);
    assert.deepEqual([t1.life, t2.life], expectedHp, line);
    assert.equal(a.vct, 0, line);
  }
});

test('回力镖超距(>1000)触发强制回收时切回投掷者目标并正常接住收尾', () => {
  const { stage } = makeStage();
  stage.spr = () => shortFx();
  const a = new Actor(0, 500, 320, 3, 500, 500);
  const t = new Actor(10, -800, -800, 7, 500, 500);
  stage.actors.set(0, a);
  stage.actors.set(10, t);

  stage.play('BO|a0|rA|f2|d14|p0|FF|');
  runUntilDone(stage, 800);
  assert.equal(a.vct, 0);
  assert.equal(a.boom, null);
});

test('合击中前位成员触发镜子反弹致死，后位成员继续出手且整条合击正常结束', () => {
  const { stage } = makeStage();
  stage.spr = () => shortFx();
  const a0 = new Actor(0, 440, 260, 3, 50, 500);
  const a1 = new Actor(5, 480, 280, 3, 500, 500);
  const t = new Actor(10, 180, 220, 7, 500, 500);
  stage.actors.set(0, a0);
  stage.actors.set(5, a1);
  stage.actors.set(10, t);

  // a0 触发 ATT_REFLEX(0x400) 自伤 100 致死，a1 正常命中 30
  stage.play('BY|rA|a0|f402|d64|p0|a5|f2|d1E|p0|FF|');
  runUntilDone(stage, 800);
  assert.equal(a0.life, 0);
  assert.equal(t.life, 470);
  assert.equal(a1.vct, 0);
});
