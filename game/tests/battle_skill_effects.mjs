import test from 'node:test';
import assert from 'node:assert/strict';
import { Stage, Actor } from '../src/ui/battle_movie.ts';

function scene() {
  const stage = new Stage({sound(){}, other(){}, loadSpr:async()=>null});
  const frames = [{bmp:1},{bmp:2,snd:10000},{bmp:3}];
  stage.spr = () => ({actions:{0:Object.fromEntries(Array.from({length:8},(_,i)=>[i,{time:96,frames}]))}});
  stage.abortMovie = reason => assert.fail(String(reason));
  const units = [0,10,11].map((no,i)=>{
    const a = new Actor(no,i ? 120 : 440,180+i*40,i ? 7 : 3,i ? 500 : 200,500);
    a.spr = stage.spr();
    stage.actors.set(no,a);
    return a;
  });
  const numbers = [];
  const num = stage.num.bind(stage);
  stage.num = (a,k,y) => {numbers.push([a.no,k,a.damage]); num(a,k,y);};
  function play(line) {
    stage.play(line);
    for(let i=0;i<600 && stage.playing;i++) stage.tick();
    assert.equal(stage.playing,false,line);
  }
  return {play,stage,units,numbers};
}

test('嗜血与扣气分别结算，扣气数字不扣第二次血',()=>{
  const {play,units,numbers} = scene();
  play('Bh|a0|rA|f2|d14|p0|jA|FF|Bp|a0|rB|f2|dC|p0|j8|FF|');
  assert.deepEqual(units.map(a=>a.life),[210,480,488]);
  assert.ok(numbers.some(([no,k,d])=>no===11 && k===16 && d===8));
});

test('火线猎杀首击、原目标溅射、邻位溅射各一次',()=>{
  const {play,units} = scene();
  play('Bf|a0|rA|f2|d14|p0|n2|rA|f0|dA|p0|rB|f0|d5|p0|FF|');
  assert.deepEqual(units.map(a=>a.life),[200,470,495]);
});

test('多物件同组连击和跨组并行，包括护卫替伤',()=>{
  const {play,units} = scene();
  play('Bb|a0|rA|i0|f2|dA|p0|a18D66|rB|i0|f2|dA|p0|a18D66|rA|i1|f2|d8|p0|a18D66|gB|FF|');
  assert.deepEqual(units.map(a=>a.life),[200,490,482]);
});

test('剧毒致死后接续其他攻击',()=>{
  const {play,units} = scene();
  play('Bd|aA|rA|f2|d1F4|p0|FF|BH|a0|rB|f2|dA|p0|FF|');
  assert.deepEqual(units.map(a=>a.life),[200,0,490]);
});

test('两边结界各自展开、持续、撤销',()=>{
  const {play,stage} = scene();
  for(const [side,id] of [101789,101786].entries()) {
    play('Ba|0|'+id.toString(16).toUpperCase()+'|FF|');
    assert.equal(stage.boundaries[side]?.sprNo,id+2);
  }
  play('Ba|0|0|FF|');
  assert.equal(stage.boundaries[0],undefined);
  assert.equal(stage.boundaries[1]?.sprNo,101788);
  play('Ba|0|1|FF|');
  assert.equal(stage.boundaries[1],undefined);
});

test('魔法防御跳过已离场目标，其他目标的静态图保留 30 拍',()=>{
  const {stage} = scene();
  const source = stage.spr;
  stage.spr = id => id === 26517 ? {still:{bmp:7}} : source(id);
  stage.play('BJ|a0|m54|e188F8|e'+(26517).toString(16).toUpperCase()+'|r9|rA|rB|FF|');
  let visible = 0;
  for(let i=0;i<160 && stage.playing;i++) {
    stage.tick();
    if(stage.effects.filter(e=>e.anim?.frame?.bmp===7).length===2) visible++;
  }
  assert.ok(visible>=29);
  assert.equal(stage.playing,false);
});

test('火山泉实战战报按前后段播放并结算一次伤害',()=>{
  const {stage,play,units} = scene();
  const sprites = new Set();
  const source = stage.spr;
  stage.spr = id => {sprites.add(id);return source(id);};
  play('B$|a0|i57264E|m5A|18D41|18D38|FFFFFFFF|s0|t0|l0|0|FFFFFFCE|FFF8|FFCD|0|0|o0|o1|o0|s0|0|0|1|0|rA|FF|A|A|6F|0|5711438|');
  assert.ok(sprites.has(101697) && sprites.has(101688));
  assert.equal(units[1].life,389);
});

test('陨石冲击只列主目标时仍播放并结算邻位伤害',()=>{
  const {play,units} = scene();
  play('BJ|a0|iBC614E|m0|18B00|18B10|FFFFFFFF|s4|t0|l1|B6|BE|FFFFFFF8|FFFFFFE6|0|0|o0|o0|o0|s1|44C|898|rA|FF|B|B|13|0|A|A|2F|0|12345678|');
  assert.deepEqual(units.map(a=>a.life),[200,453,481]);
});

test('忠犬替主人受击，后续连击仍按各段目标结算',()=>{
  const {play,units} = scene();
  play('BH|a0|rA|f202|d3|p0|gB|rA|f2|d5|p0|FF|');
  assert.deepEqual(units.map(a=>a.life),[200,495,497]);
});

test('旧群攻物件按攻击造型换号，分组和伤害不变，已有物件保留',()=>{
  const {play,stage,units} = scene();
  const seen = new Set();
  const spr = stage.spr;
  stage.spr = id => { seen.add(id); return spr(id); };
  const ids = [102006,102013,102014,102015,102016,110116,110117,102024,110118,110119,
    110112,128001,110152,110153,110149,103006,110150,110088,110005,110004,110097,128000,131000,101867];
  const expected = [104181,104186,104187,104188,104189,100327,100328,104190,100329,100330,
    100873,100874,104420,104423,104418,104417,104417,104609,104588,104514,104419,104572,104583,101867];
  ids.forEach((id,i)=>{
    seen.clear();
    play('Bb|a0|rA|i0|f2|dA|p0|a'+id.toString(16).toUpperCase()+'|FF|');
    assert.ok(seen.has(expected[i]),String(id));
    assert.equal(units[1].life,500-10*(i+1));
  });
});
