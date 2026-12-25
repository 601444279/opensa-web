import assert from 'node:assert/strict';
import test from 'node:test';
globalThis.location = { port: '5280' };
globalThis.window = {};
globalThis.document = { documentElement:{ classList:{ contains:()=>false } } };
const { BattleUI } = await import('../src/ui/battle.ts');
const { sources } = await import('../src/ui/tactics.ts');
const { supportAction, resetClaims } = await import('../src/ui/battle_support.ts');

const spell = { name:'复活精灵 Lv3', slot:3, field:1, mp:20, target:1, memo:'气绝状态回复 500 (单人)' };
const unit = (no,hp=0,flags=2) => ({no,hp,maxHp:100,flags});

test('从精灵菜单选复活，双方站位只接受己方倒下的人或宠，敌方及存活单位均不发指令', () => {
  for (const side of [0,10]) for (const no of [side+1,side+5]) {
    const sent = [];
    const ui = Object.assign(Object.create(BattleUI.prototype), {
      status:{magics:[spell]}, myNo:side, mp:50, phase:'player', sub:{replaceChildren(){}},
      menu(_,opts){opts[0].fn()}, render(){}, commit(cmd){sent.push(cmd)}
    });
    ui.magicMenu();
    const foe = 10-side;
    for (const u of [unit(foe),unit(foe,100,0),unit(side+2,100,0),unit(side)]) {
      assert.equal(ui.canTarget(ui.pending,u),false);
      ui.clickUnit(u);
    }
    assert.deepEqual(sent,[]);
    assert.equal(ui.canTarget(ui.pending,unit(no,0,0)),true);
    ui.clickUnit(unit(no));
    assert.deepEqual(sent,['J|3|'+no.toString(16).toUpperCase()]);
    assert.equal(ui.carryPlayerPick().revive,true);
    ui.status.magics=[{...spell,name:'火球'}];
    assert.equal(ui.carryPlayerPick().cmd,'H');
    assert.equal(ui.canTarget({cmd:'H',kind:'plain',target:1},unit(no)),false);
  }
});

test('复活镜精灵不能作为攻击法术，自动战斗只救己方', () => {
  const m = {...spell,name:'复活镜精灵 Lv1',target:9,memo:''};
  const s = {magics:[m],items:[],proSkills:[]};
  assert.equal(sources(s,'magic').size,0);
  assert.ok(sources(s,'revive').has('J'+m.name));
  resetClaims();
  const opts = {...s,myNo:0,units:[unit(0,100,0),unit(10),unit(5)],mp:50,healBelow:0};
  assert.equal(supportAction(opts).cmd,'J|3|5');
  resetClaims();
  assert.equal(supportAction({...opts,units:opts.units.slice(0,2)}),null);
});
