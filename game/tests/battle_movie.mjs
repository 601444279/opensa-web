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
