import test from 'node:test';
import assert from 'node:assert/strict';
import { Stage, Actor, bcStatus } from '../src/ui/battle_movie.ts';

test('禁抓标记不挂怒图标，也不覆盖中毒、睡眠或职业状态', () => {
  assert.equal(bcStatus(0x80000000), 0);
  assert.equal(bcStatus(0x80000008), 1);
  assert.equal(bcStatus(0x80000020), 3);
  assert.equal(bcStatus(0x81000000), 20);
});

test('禁抓怪仍可通过 BM 显示和解除怒，解除后不会重新挂图', () => {
  const stage = new Stage({sound(){},other(){},loadSpr:async()=>null});
  const target = new Actor(10,140,145,7,500,500);
  stage.actors.set(10,target);
  for (const st of ['23','0']) {
    stage.play(`BM|rA|${st}|FF|`);
    for (let i=0;stage.playing && i<10;i++) stage.tick();
    stage.bcStatus(target,0x80000000);
    if (st === '23') assert.equal(target.status?.sprNo,101292);
    else assert.equal(target.status,null);
  }
});

for (const missing of [false, true]) test(missing ? '合击中途缺少命中标记仍能交接' : '多人合击逐个出手，伤害只结算一次', () => {
  const stage = new Stage({sound(){},other(){},loadSpr:async()=>null});
  const target = new Actor(10,140,145,7,500,500);
  const order = [];
  for(let i=0;i<8;i++) {
    const a = new Actor(i,400+20*i,230+10*i,3,500,500);
    const frames = Array.from({length:12}, (_,j)=>({snd:j===9 && (!missing || i!==2) ? 10000 : 0}));
    a.spr = {actions:{0:Object.fromEntries(frames.slice(0,8).map((_,dir)=>[dir,{time:2000,frames}]))}};
    stage.actors.set(i,a);
  }
  stage.actors.set(10,target);
  stage.play('BY|rA|'+Array.from({length:8},(_,i)=>'a'+i+'|f0|dA|p0|').join('')+'FF|');
  for(let i=0;stage.playing && i<400;i++) {
    stage.tick();
    for(const a of stage.actors.values()) if(a.vct===2 && !order.includes(a.no)) order.push(a.no);
  }
  assert.deepEqual(order,[0,1,2,3,4,5,6,7]);
  assert.equal(target.life,420);
  assert.equal(stage.playing,false);
});

test('麻痹和属性反转持续显示，起始音效只在挂上时播放一次', () => {
  const played = [];
  const stage = new Stage({sound:n=>played.push(n),other(){},loadSpr:async()=>null});
  const actor = new Actor(0,140,145,7,500,500);
  const frames = [{snd:1},{}];
  stage.spr = () => ({actions:{0:{0:{time:32,frames}}}});
  for (const mode of ['status','mark']) {
    const e = stage.animFx(mode === 'status' ? 100551 : 100556, actor, mode, 0);
    for (let i=0;i<20;i++) {
      assert.equal(stage.stepAnim(e),true);
      assert.equal(e.anim.frame,frames[i%2]);
    }
  }
  assert.deepEqual(played,[1,1]);
});

test('合击成员中途离场，超时后其余成员归位并能继续下一回合', async () => {
  const stage = new Stage({sound(){},other(){},loadSpr:async()=>null});
  for (const i of [0,1,10]) stage.actors.set(i,new Actor(i,i<10?440:120,200,3,500,500));
  const played = stage.play('BY|rA|a0|f0|d2|p0|a1|f0|d3|p0|FF|');
  stage.tick();
  stage.actors.get(1).hidden = true;
  for (let i=0;stage.playing && i<610;i++) stage.tick();
  assert.equal(stage.playing,false);
  await played;
  const actor = stage.actors.get(0);
  assert.deepEqual([actor.vct,actor.sync,actor.x,actor.isMaster],[0,0,actor.homeX,false]);
  stage.play('BH|a0|rA|f0|d2|p0|FF|');
  for (let i=0;stage.playing && i<300;i++) stage.tick();
  assert.equal(stage.playing,false);
  assert.equal(stage.actors.get(10).life,498);
});

test('精灵名随施法动作送到顶部信息条，后续回血仍按原指令解析', () => {
  const events = [];
  const stage = new Stage({ sound(){}, other:(tag, parts)=>events.push([tag,...parts]), loadSpr:async()=>null });
  stage.spr = () => null;
  const actor = new Actor(0,400,200,3,320,500);
  stage.actors.set(0,actor);
  stage.play('BJ|a0|n:滋润的精灵 Lv2|m58|e188F8|e188FA|r0|FF|BD|r0|0|1|d50|p0|');
  for (let i=0;stage.playing && i<500;i++) stage.tick();
  assert.equal(stage.playing,false);
  assert.deepEqual(events[0].slice(0,4),['BJ','a0','n:滋润的精灵 Lv2','m58']);
  assert.equal(events[1][0],'BD');
  assert.equal(actor.life,400);
});

test('可套镜子的标记不显示冰爆术或覆盖中毒', () => {
  assert.equal(bcStatus(1 << 19),0);
  assert.equal(bcStatus((1 << 19) | 8),1);
});

test('骑乘回力镖从两排边位起手，逐个命中后归位并继续下一条演出', () => {
  for (const [line,expected] of [
    ['BO|a0|r13|f4|d78|p0|r11|f2|d66|p0|rF|f4|d81|p0|r10|f20|d0|p0|r12|f2|d68|p0|FF|',[120,102,129,0,104]],
    ['BO|a0|rE|f4|d91|p0|rA|f20|d0|p0|rB|f20|d0|p0|rD|f20|d0|p0|FF|',[145,0,0,0,0]],
  ]) {
    const stage=new Stage({sound(){},other(){},loadSpr:async()=>null});
    const a=new Actor(0,540,352,3,500,500);
    stage.actors.set(0,a);
    for (const [i,no] of [19,17,15,16,18,14,12,10,11,13].entries()) {
      const k=4-i%5;
      stage.actors.set(no,new Actor(no,(i<5?158:50)+65*k,(i<5?288:244)-36*k,7,500,500));
    }
    stage.play(line+'BH|a0|rA|f0|d5|p0|FF|');
    for(let i=0;stage.playing && i<400;i++) stage.tick();
    assert.equal(stage.playing,false);
    assert.deepEqual([a.vct,a.dir,a.boom,stage.flies.length],[0,a.baseDir,null,0]);
    const ids=line.includes('r13|')?[19,17,15,16,18]:[14,12,10,11,13];
    assert.deepEqual(ids.map(no=>500-stage.actors.get(no).life-(no===10?5:0)),expected);
    assert.equal(stage.actors.get(10).life,495);
  }
});

test('缺少 100502 动作表时，回力镖飞出和回收都能看到旋转帧', async () => {
  const ready = new Set();
  const stage = new Stage({
    sound(){}, other(){}, preloadImg: bmp => ready.add(bmp),
    loadSpr: async no => no >= 25670 && no <= 25677
      ? { still: { bmp: 8590 + no - 25670, w: 28, h: 66, ox: -10, oy: -52 } } : null,
  });
  const a = new Actor(0,540,352,3,500,500);
  const target = new Actor(10,158,288,7,500,500);
  stage.actors.set(0,a);
  stage.actors.set(10,target);
  stage.play('BO|a0|rA|f2|d66|p0|FF|');
  const out = new Set(), back = new Set();
  for (let i = 0; stage.playing && i < 400; i++) {
    stage.tick();
    await Promise.resolve();
    const b = a.boom;
    if (b && !b.e.hide && ready.has(b.an.frame?.bmp)) (b.back ? back : out).add(b.an.frame.bmp);
  }
  assert.equal(out.size,8);
  assert.equal(back.size,8);
  assert.equal(target.life,398);
  assert.equal(stage.playing,false);
});

function replay(line, spr, actorSpr) {
  const sounds = [], seen = new Map();
  const stage = new Stage({sound:n=>sounds.push(n),other(){}});
  stage.spr = spr;
  for (const no of [0,1,10,15]) stage.actors.set(no,new Actor(no,no<10?540:158,no<10?352:288,no<10?3:7,500,500));
  stage.actors.get(0).spr = actorSpr;
  stage.play(line);
  for (let i=0; i<600 && stage.playing; i++) {
    stage.tick();
    for (const e of stage.effects) {
      if (e.anim?.frame && !e.hide && !seen.has(e.sprNo)) seen.set(e.sprNo,[e.x,e.y]);
    }
  }
  assert.equal(stage.playing,false);
  return {sounds,seen,target:stage.actors.get(10)};
}
const shortFx = (snd=0) => ({actions:{0:{0:{time:48,frames:[{bmp:1},{bmp:2,snd},{bmp:3}]}}}});

test('召唤法术的16位和32位负偏移都在场内，保留非首帧原声', () => {
  const line = 'B$|a0|i57264E|m16|18D41|18D38|FFFFFFFF|s0|t0|l0|0|FFFFFFCE|FFF8|FFCD|0|0|o0|o1|o0|s0|0|0|1|0|rF|FF|F|F|6B|0|5711438|';
  const {seen,sounds} = replay(line,n=>shortFx(n===101697?304:397));
  assert.deepEqual(seen.get(101697),[532,301]);
  assert.deepEqual(seen.get(101688),[158,238]);
  assert.deepEqual(sounds,[304,397]);
});

test('群体精灵的无声动画有施法和回复音，两个目标同拍只响一次', () => {
  const {seen,sounds} = replay('BJ|a0|m20|e188F8|e188F9|r0|r1|FF|',()=>shortFx());
  assert.deepEqual([...seen.keys()],[100600,100601]);
  assert.deepEqual(sounds,[100,102]);
});

test('职业技能命中后特效和宠物属性攻击都播放，普通攻击不沿用上次特效', () => {
  const {seen,sounds,target} = replay('B+|a0|rA|f800002|dA|p0|e1|s18D41|h18D36|FF|BH|a0|rA|f10002|dA|p0|g46|FF|',n=>shortFx(n===101686?395:100));
  assert.deepEqual([...seen.keys()],[101697,101686,101403]);
  assert.equal(sounds.filter(n=>n===395).length,1);
  assert.equal(target.life,480);
});

test('造型缺投掷方向和命中标记时，普攻、弓、斧、石和回旋镖仍只命中一次', () => {
  for (const cmd of ['BH|a0','BB|a0|w0','BB|a0|w1','BB|a0|w2','BO|a0']) {
    const {target,seen,sounds} = replay(cmd+'|rA|f2|dA|p0|FF|',()=>shortFx(),shortFx());
    assert.equal(target.life,490,cmd);
    if (!cmd.startsWith('BH')) assert.ok(seen.size,cmd);
    assert.ok(sounds.length,cmd);
  }
});

test('短法术等首图解码，坏图不会无限卡住，常驻状态非首帧原声只响一次', () => {
  const sounds = [];
  const stage = new Stage({sound:n=>sounds.push(n),other(){},imgReady:()=>false});
  stage.spr = () => shortFx(300);
  const a = new Actor(0,540,352,3,500,500);
  stage.animFx(100600,a,'magic',0);
  for (let i=0;i<10;i++) stage.tick();
  assert.deepEqual(sounds,[]);
  for (let i=0;i<40;i++) stage.tick();
  assert.equal(stage.effects.length,0);
  stage.animFx(100551,a,'status',0);
  for (let i=0;i<20;i++) stage.tick();
  assert.deepEqual(sounds,[300,300]);
});

test('攻击帧引用缺失的宠物叫声时改用挥动声，正常音效不变', () => {
  for (const n of [409,410,332,63]) {
    const a = new Actor(0,540,352,0,500,500);
    a.spr = shortFx(n);
    a.act = 0;
    a.pattern(false);
    a.pattern(false);
    assert.deepEqual(a.se,[n===63?63:5]);
  }
});

test('BD 裸十六进制数值为 BE/BF/BC 等时不被误认成逃跑或钻地指令', () => {
  const logs = [];
  const stage = new Stage({ sound() {}, other(tag, parts) { logs.push([tag, ...parts].join('|')); } });
  stage.spr = () => shortFx();
  const hero = new Actor(0, 540, 352, 0, 500, 500);
  const foe = new Actor(17, 160, 120, 3, 1000, 1000);
  stage.actors.set(0, hero);
  stage.actors.set(17, foe);
  stage.play('BD|r11|0|0|BE|p0|BD|r11|0|0|BF|p0|BD|r11|0|0|BC|p0|');
  for (let i = 0; i < 400 && !stage.idle; i++) {
    stage.tick();
    assert.equal(hero.vct, 0, '0 号位主角不应被触发逃跑或钻地');
    assert.equal(hero.x, 540);
  }
  assert.equal(foe.life, 1000 - 0xBE - 0xBF - 0xBC);
  assert.deepEqual(logs, ['BD|r11|0|0|BE|p0', 'BD|r11|0|0|BF|p0', 'BD|r11|0|0|BC|p0']);
});
