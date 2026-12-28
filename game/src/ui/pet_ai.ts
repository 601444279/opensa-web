// 主角、伙伴和手动战斗的「宠物自动」共用。编号取自 petskill2.txt。
import { loadBook, triggered, type Rule } from './tactics_book.ts';
import type { PetSkill } from '../net/status.ts';
import { battleKind, petAidClaims, sweepTarget } from './battle_support.ts';

const range = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, i) => a + i);
export const petGroups = {
  普攻: [1],
  单体: [3, ...range(10,18), ...range(39,42), 543, ...range(544,547), ...range(568,571),
    596,615,616,618,621, ...range(655,657), ...range(825,829), 898,914,916],
  强攻: [...range(50,54),515,518,519,520,521,541,542,566,640,651,652,665,666,670,671,718,830,878,896],
  蓄力: [30,31,120,121,605],
  异常: [60,61,80,90,100, ...range(110,114), ...range(509,514),517,558,560,575,576,577,578,579,
    586,590,594,617,620,625,628,629,631,635,674,673, ...range(707,712),733,831,847,851,857,865,874,875,877,897,915,917],
  群攻: [516,561,562,563,564,567,613,619,624,638,641,649,650,653,654,664,667,668,669,
    ...range(713,716),719,720,721, ...range(812,823),832, ...range(838,842),845, ...range(848,850),
    852, ...range(859,864), ...range(866,872), ...range(879,883),888,891,895],
  魔法: [...range(553,557),630, ...range(800,811), ...range(899,912)],
  吸血: [503,504,505,623,659,853],
  防护: [20,21,22,150,151,152,212,552,565,595,601,603,604,658,660,662,663,790,791,792,793,
    834,836,837,844,854,855,856,884,889,892,893,894,913],
  治疗: [523,602,645,646,661,717,726,794,835,843,846,873,885],
  净化: [522,583,584,591,592,593,637,648],
  手动: [...range(920,936),0,2,130,140,210,211,506,507,508, ...range(548,551),573,581,585,587,600,606,607,609,610,611,
    559,580,582,614,622,633,634,642,643,644,647,672,876,918,919,612,626,627,632,636,639, ...range(697,705),724,725,727,728,734,824,833,858,886,887,890],
  非战斗: [200,201,202,540,572],
  敌方专用: [...range(301,325),500,501,502,574,588,589,608, ...range(675,679),688,689],
};
type Group = keyof typeof petGroups;
const groups = new Map<number, Group>();
for (const key of Object.keys(petGroups) as Group[]) for (const id of petGroups[key]) groups.set(id, key);

export function petSources(skills: PetSkill[], action: string) {
  return new Map(skills.filter(k => k && k.field !== 2 && groups.get(k.id) === action).map(k => [String(k.id), k.name]));
}

// 先抽是否出招，再按当回合可用类别的相对权重抽一次，同类技能平分。
export const petWeights: Partial<Record<Group, [number, number]>> = {
  单体: [35,25], 强攻: [20,20], 蓄力: [5,10], 异常: [10,20],
  群攻: [15,10], 魔法: [5,5], 吸血: [5,5], 防护: [5,5],
};
const status: Record<number, number> = {
  60:8,61:8,80:64,90:256,100:128,110:32,111:16,112:2048,113:4096,114:4096,
  509:64,510:256,511:32,512:16,513:4096,514:16,558:4096,560:8192,575:2048,576:2048,
  577:4096,578:4096,579:8192,594:8192,617:32768,673:8192,707:4096,708:64,709:256,710:32,
  711:2048,712:16,875:4096,877:8192,897:16,917:256,
};
const cleanse: Record<number, number> = { 583:16384,584:4096,591:8192,593:2048 };
type Unit = { no: number; hp: number; maxHp: number; flags?: number; dead?: boolean };
type Move = { skill: PetSkill; target: number };
const hex = (n: number) => n.toString(16).toUpperCase();

export function petCommand(skills: PetSkill[], myNo: number, units: Iterable<Unit>, enemy: number, catching: boolean, atk?: number, name?: string): string {
  const cmd = (k: PetSkill, t: number) => `W|${hex(k.slot)}|${hex(t)}`;
  const available = skills.filter(k => k && k.field !== 2);
  const normal = available.find(k => k.id === 1);
  const fallback = normal && enemy >= 0 ? cmd(normal, enemy) : 'W|FF|FF';
  if (catching || enemy < 0) return fallback;

  const field = [...units];
  const alive = field.filter(u => u.hp > 0 && !u.dead && !((u.flags ?? 0) & 2));
  const mine = myNo < 10 ? 20 : 21;
  const allies = alive.filter(u => (u.no < 10) === (myNo < 10));
  const foes = alive.filter(u => (u.no < 10) !== (myNo < 10) && u.no < 20).sort((a,b) => b.hp - a.hp);
  const pet = allies.find(u => u.no === myNo + 5);
  const owner = allies.find(u => u.no === myNo);
  if (!pet || !owner || !foes.length) return 'W|FF|FF';
  const hp = pet.hp / pet.maxHp;
  const claim = petAidClaims(field.filter(u => (u.no < 10) === (myNo < 10) && u.maxHp > 0));
  const boss = battleKind.boss;
  const offensiveTarget = (g: Group, id: number, type: number, r?: Rule) => {
    const ranked = r?.target === 'weak' ? [...foes].reverse() : foes;
    let target = r ? ranked[0].no : enemy;
    if (g === '普攻') return target;
    if (g === '强攻' && hp < ([520,670].includes(id) ? 0.8 : 0.6)) return;
    if (g === '吸血' && (hp >= (r ? r.percent/100 : 0.8) || (id === 623 && hp >= 0.5))) return;
    if (g === '群攻' && foes.length < 2) return;
    if (g === '蓄力' || g === '异常') {
      const hit = ranked.find(u => u.hp >= u.maxHp * (g === '蓄力' ? 0.5 : 0.2) && !((u.flags ?? 0) & (status[id] ?? 0)));
      if (!hit) return;
      target = hit.no;
    }
    if (g === '防护') {
      if (id >= 20 && id <= 22) {
        if (owner.hp >= owner.maxHp * (r ? r.percent/100 : 0.4) || hp < 0.5) return;
      } else if (type === 0 || type === 5) {
        if (hp >= (r ? r.percent/100 : 0.4)) return;
        target = type === 0 ? pet.no : myNo;
      } else {
        if (r ? owner.hp >= owner.maxHp*r.percent/100 : !boss) return;
        target = type === 2 ? mine : owner.no;
      }
    } else if (type === 3) target = mine === 20 ? 21 : 20;
    else if (type === 8) target = target < 5 ? 26 : target < 10 ? 25 : target < 15 ? 23 : 24;
    else if (type !== 1 && type !== 6 && type !== 7) return;
    return target;
  };
  // 全队共用规则，换宠后只用当前出战宠已学的招式。抓捕时上面已直接返回。
  const book = name && loadBook();
  let useSystem = !book;
  if (book) for (const r of book.pets[battleKind.plan]) {
    if (!triggered(r)) continue;
    if (r.action === 'auto') { useSystem = true; break; }
    if (r.action === 'petGuard') {
      const guard = available.find(k => k.id === 2);
      if (guard) return cmd(guard, myNo + 5);
      continue;
    }
    if (r.action === 'wait') return 'W|FF|FF';
    for (const k of available) {
      const g = groups.get(k.id);
      if (!g || g !== r.action || (r.source && String(k.id) !== r.source)) continue;
      if (g === '治疗' || g === '净化') {
        const mask = cleanse[k.id] ?? 0x79f8;
        const hits = allies.filter(u => {
          if (r.target === 'self' && u !== owner || r.target === 'pet' && u !== pet ||
              r.target === 'people' && u.no % 10 >= 5 || r.target === 'pets' && u.no % 10 < 5) return false;
          if (k.target === 0 && u !== pet || k.target === 5 && u !== owner) return false;
          if (g === '治疗' && r.source && r.percent === 100) return true;
          const c = claim(u.no);
          return g === '治疗' ? u.hp < u.maxHp*r.percent/100 && !c.heal && !c.petHeal : (u.flags ?? 0) & mask & ~c.cure;
        }).sort((a,b) => a.hp/a.maxHp - b.hp/b.maxHp);
        if (!hits.length || ![0,1,2,5].includes(k.target)) continue;
        for (const u of k.target === 2 ? allies : [hits[0]]) {
          if (g === '治疗') claim(u.no).petHeal = true;
          else claim(u.no).cure |= mask & (u.flags ?? 0);
        }
        return cmd(k, k.target === 2 ? mine : hits[0].no);
      }
      if (foes.length < r.count) continue;
      const to = offensiveTarget(g, k.id, k.target, r);
      if (to !== undefined) {
        const target = g === '普攻' && r.target === 'weak' ? sweepTarget(pet.no,field,atk ?? 0,to) ?? to : to;
        return target < 0 ? 'W|FF|FF' : cmd(k,target);
      }
    }
  }
  if (!useSystem) {
    if (!normal) return 'W|FF|FF';
    const target = sweepTarget(pet.no,field,atk ?? 0,enemy) ?? enemy;
    return target < 0 ? 'W|FF|FF' : cmd(normal,target);
  }
  const low = allies.filter(u => u.hp < u.maxHp * 0.4 && !claim(u.no).heal && !claim(u.no).petHeal).sort((a,b) => a.hp/a.maxHp - b.hp/b.maxHp);
  const heal = available.find(k => groups.get(k.id) === '治疗' && k.target === 2)
    ?? available.find(k => groups.get(k.id) === '治疗' && k.target === 1);
  if (low.length && heal) {
    // 同一回合其他宠物不再重复治疗。随机回复量未知，只登记已安排。
    for (const u of heal.target === 2 ? low : [low[0]]) claim(u.no).petHeal = true;
    return cmd(heal, heal.target === 2 ? mine : low[0].no);
  }
  for (const k of available) {
    if (groups.get(k.id) !== '净化') continue;
    const mask = cleanse[k.id] ?? 0x79f8;
    const hits = allies.filter(u => (u.flags ?? 0) & mask & ~claim(u.no).cure);
    if (!hits.length) continue;
    for (const u of k.target === 2 ? hits : [hits[0]]) claim(u.no).cure |= mask & (u.flags ?? 0);
    return cmd(k, k.target === 2 ? mine : hits[0].no);
  }

  if (normal && atk !== undefined) {
    const target = sweepTarget(pet.no, field, atk, enemy);
    if (target !== undefined) return target < 0 ? 'W|FF|FF' : cmd(normal, target);
  }
  if (normal && Math.random() >= (boss ? 0.55 : 0.35)) return fallback;
  const choices = new Map<Group, Move[]>();
  for (const skill of available) {
    const { id, target: type } = skill;
    const g = groups.get(id);
    if (!g || !petWeights[g]) continue;
    const target = offensiveTarget(g, id, type);
    if (target === undefined) continue;
    if (!choices.has(g)) choices.set(g, []);
    choices.get(g)!.push({ skill, target });
  }
  const weight = (g: Group) => petWeights[g]![boss ? 1 : 0];
  let roll = Math.random() * [...choices.keys()].reduce((sum,g) => sum + weight(g), 0);
  for (const [g, moves] of choices) {
    roll -= weight(g);
    if (roll < 0) {
      const pick = moves[Math.floor(Math.random() * moves.length)];
      return cmd(pick.skill, pick.target);
    }
  }
  return fallback;
}
