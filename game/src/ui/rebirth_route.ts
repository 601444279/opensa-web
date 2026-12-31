import { maleyProgress } from './maley.ts';
import type { Ctx } from './quest.ts';

// 只按服务端结算标记计分。部分任务在最后回村领谢礼前就已经记分。
export const scoreEvents: Record<string, number> = {
  e2: 2, e3: 5, e15: 15, e16: 16, g1: 1, g6: 8, g18: 19, e4: 4,
  e13: 14, g20: 22, g17: 17, m35: 35, l37: 38, ls32: 34, lj27: 27,
  e9: 12, lj28: 31, lj29: 30, l44: 44, ls45: 45,
};
// 精灵王检查主角随身的所有宠物，出战和骑乘也算。旧服没给宠物编号时才看原名。
export function starterTurns(c: Pick<Ctx, 'carriedPets' | 'ownPets' | 'pets'>) {
  let turns = 0;
  for (const p of c.carriedPets ?? c.ownPets ?? c.pets) {
    if (p.holder || (p.trans !== 1 && p.trans !== 2)) continue;
    if (p.petId != null ? [2,112,102,34].includes(p.petId) : ['乌力乌力','凯比','克克尔','威伯'].includes(p.name))
      turns = Math.max(turns, p.trans);
  }
  return turns;
}
export function rebirthRoute(c: Ctx) {
  const turn = c.trans ?? 0;
  const scored = (n: number) => c.end(n) || (n === 14 && c.end(13));
  const score = Object.values(scoreEvents).filter(scored).length;
  const blessings = [208, 209, 210, 211, 212].filter(c.end).length;
  const jade = new Set(c.memo('萨姆吉尔的勾玉').map(m => m.replace('叁', '三').match(/第([一二三四五])块/)?.[1]).filter(Boolean)).size;
  const steps: {id: string; done: boolean; level: number; label: string}[] = [];
  function add(id: string, done = scored(scoreEvents[id]), level = 1, label = '') {
    steps.push({ id, done, level, label });
  }
  add('e2', undefined, c.pure80 && !turn && !c.now(2) ? 9 : 1); add('e3'); add('e15', undefined, 10); add('e16', undefined, 16);
  add('g1', undefined, 15); add('g6', undefined, 15); add('g18', c.end(18), 15); // 19 号造斧计分，18 号交给巴尔才换目标
  add('e4', undefined, 30); add('e13'); add('g20', c.end(21)); add('g17'); add('m35');
  add('l44', undefined, 30);
  add('l37', undefined, 50); add('ls32'); add('lj27');
  add('e9', c.end(9)); // 霍特尔拿勾玉时计分（12），回柯尔克领谢礼后才换任务（9）
  add('lj28'); add('lj29', c.end(30) && c.end(29) && c.end(54));
  add('tearth', c.end(39), 65); add('tfire', c.end(40), 65); add('twind', c.end(42), 70);
  add('twater', c.end(46), 65); add('ls45', undefined, 60);
  add('tmaley', c.end(70) && maleyProgress(c.maley,1).full, 90, '黑蛙王与一代玛蕾菲雅培养');
  add('lb63', c.now(63) || c.end(63), 80, '接救孙女 · 顺路备齐补品');
  add('lbJade', jade === 5 || blessings === 5 || ((c.jade ?? 0) & 31) === 31, 80, '找萨姆吉尔集齐五块勾玉');
  add('lb63', c.end(63), 80, '救孙女 · 见龙王');
  add('lbJade', blessings === 5, 80, '交五块勾玉 · 英雄的祝福 ×5');
  add('l136', c.end(136), 80, '夕姬的眼泪 · 泪之石 ×5');
  if (turn === 3 || turn === 4) {
    add('tpet', c.now(71) || c.end(71), 80, '主角首次转宠');
    add('tpet2', c.end(180) && maleyProgress(c.maley,2).full, 80, '二代玛蕾菲雅培养');
  }
  if (turn === 5) {
    const starter = starterTurns(c);
    add('tpet', !!starter && (c.now(71) || c.end(71)), 80, '出生宠一转 · 由主角办理');
    add('ld81', c.end(81) && !c.has('飞龙研究报告'), 81);
    add('ld82', c.end(82) && c.end(83), 81, '动物园 · 交宠前完成里拉拉和拉拉');
    add('tpet2', c.end(72) && c.end(180) && maleyProgress(c.maley,2).full && starter === 2, 80, '天空之岛、水晶洞窟及出生宠二转');
    add('ld84', c.end(84) && c.end(85), 140);
    add('ld87', c.end(87), 140);
    add('ld98', c.end(105), 140);
    // 白天救出团长后还要再对话一次。还石没有单独的完成标记，老存档在牢外且没有石头时放行。
    add('lf171', [171,172,173,174].every(c.end) && !c.has('威灵石') && c.floor !== 60082 && c.floor !== 60083, 140);
    for (const [id, n] of Object.entries({ lf110:110,
      lf111:111, lf112:112, lf113:113, lf114:114, lf115:115, lf116:116, t175:175, t176:176 }))
      add(id, c.end(n), 140);
    add('tshards', c.count('魔界之门的碎片') >= 15, 140);
  }
  add('ttrans', false, 140, '漆黑洞窟 · 人物转生');
  const next = steps.findIndex(s => !s.done);
  return { score, blessings, steps, next, current: steps[next] };
}
