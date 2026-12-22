// 战斗里的“辅助”判断，你的自动战斗（battle_ai.ts）和 AI 伙伴（companion/brain.ts）共用（12-17 老板）：
//   1. 有人倒下 → 复活（复活精灵，没有就复活药），先救人、再救宠物；
//   2. 有人血低 → 补血（补血精灵优先，没有就肉、药）；两个以上血低又有全体补血就补全体；
//   3. 有人石化、麻痹、睡着（这回合动不了）→ 先解；再解混乱、酒醉、剧毒、中毒等（净化精灵）；
//   平时不留气，该用就用，没气就算了；野战按比例抽招，Boss 战按战况选招，放之前留够一次补血 / 复活的气。
// 几个人同一回合下指令时会“登记”给谁补了多少、复活了谁、解了谁，后面的人看到已经有人管了就不重复（老板：几个队友一起给我加血浪费）。
import { practiceTarget, type Training } from './profession_training.ts';
import type { Item, Magic, ProSkill } from '../net/status.ts';
import { loadBook } from './tactics_book.ts';
import { trialMeat } from './meat_keep.ts';
import { has, MT } from './battle_ai.ts';

const X = (n: number) => n.toString(16).toUpperCase();
export const isMirrorMagic = (m: Magic) => /^(全体)?镜子的精灵/.test(m.name);
/** 单机普通角色按装备标注耗气，不能预设有家族折扣 */
export const mpCost = (m: Magic) => m.mp;

/** 服务端 battle.h 的状态位 */
export const F = { DEAD: 1 << 1, POISON: 1 << 3, PARALYSIS: 1 << 4, SLEEP: 1 << 5, STONE: 1 << 6, DRUNK: 1 << 7, CONFUSION: 1 << 8, WEAKEN: 1 << 11, DEEPPOISON: 1 << 12, BARRIER: 1 << 13, MIRROR_READY: 1 << 19 };
/** 解异常的先后：动不了的排前面。kw 是净化精灵说明里的字（data/magic.txt） */
export const CURES: { flag: number; kw: string; name: string }[] = [
  { flag: F.STONE, kw: '石化', name: '石化' },
  { flag: F.PARALYSIS, kw: '麻痹', name: '麻痹' },
  { flag: F.SLEEP, kw: '睡眠', name: '睡眠' },
  { flag: F.CONFUSION, kw: '混乱', name: '混乱' },
  { flag: F.DRUNK, kw: '酒醉', name: '酒醉' },
  { flag: F.DEEPPOISON, kw: '剧毒', name: '剧毒' },
  { flag: F.POISON, kw: '毒', name: '中毒' },
  { flag: F.WEAKEN, kw: '虚弱', name: '虚弱' },
  { flag: F.BARRIER, kw: '魔障', name: '魔障' },
];

export interface SupUnit { no: number; hp: number; maxHp: number; flags: number }

// ---------- 这场仗是不是 boss 战（服务端开战 EN 的 result：6 = BATTLE_TYPE_BOSS_BATTLE，跟 NPC 打起来的；路上遇敌是 1） ----------
let boss = false, wild = false;
export const battleKind = {
  get boss() { return boss; },
  // 只临时替换日常页，不改角色保存的方案。
  plan(active: number) { return boss && active === 1 ? 2 : active; },
  end() { boss = wild = false; claims.clear(); },
  /** 你自己的 EN 回复：以它为准 */
  fromOwner(result: number) { if (result > 0) { wild = result === 1; boss = result === 6; claims.clear(); } },
  /** 伙伴的 EN 回复：只认 boss（队员收到的类型不一定准） */
  fromCompanion(result: number) { if (result === 6) boss = true; },
};

// ---------- 同一回合谁管了谁 ----------
// 认“同一回合”不能按时间：伙伴收到消息就下指令，你的自动战斗要等演出放完，能差好几秒。
// 即使血量没有变化，下一回合也要允许重试未成功的复活。
let claimTurn = -1;
export function beginSupportTurn(turn: number) {
  if (turn !== claimTurn) { claimTurn = turn; claims.clear(); }
}
interface Claim { covered?: boolean; mirror?: boolean; controlled?: boolean; heal: number; petHeal?: boolean; revive: boolean; cure: number }
const claims = new Map<number, Claim>();
let roundSig = '';
function syncRound(units: Pick<SupUnit, 'no' | 'hp'>[]) {
  const sig = units.map((u) => `${u.no}:${u.hp}`).sort().join(',');
  if (sig !== roundSig) { roundSig = sig; claims.clear(); }
}
function claimOf(no: number): Claim {
  let c = claims.get(no);
  if (!c) { c = { heal: 0, revive: false, cure: 0 }; claims.set(no, c); }
  return c;
}
// 只登记本回合预计一击能打倒的野怪。undefined 沿用选招，-1 表示目标已分完。
export function sweepTarget(actor: number, units: Iterable<Pick<SupUnit, 'no' | 'hp'> & { flags?: number; dead?: boolean }>, atk: number, preferred: number): number | undefined {
  if (!wild || boss || preferred < 0) return;
  let best = -1, hp = Infinity;
  for (const u of units) {
    if (u.no === actor && ((u.flags ?? 0) & 0x1f0)) return; // 不能保证按指令出手
    if (u.no >= 20 || (u.no < 10) === (actor < 10) || u.hp <= 0 || u.dead || ((u.flags ?? 0) & F.DEAD) || claims.get(u.no)?.covered) continue;
    if (u.hp < hp || (u.hp === hp && u.no === preferred)) { best = u.no; hp = u.hp; }
  }
  if (best < 0) return -1;
  // 给防御和伤害浮动留余量。打不动的目标仍允许队友合击。
  if (hp <= atk * 0.75) claimOf(best).covered = true;
  else if (best === preferred) return;
  return best;
}

/** 宠物也按同一份回合快照登记辅助指令。 */
export function petAidClaims(allies: Pick<SupUnit, 'no' | 'hp'>[]) {
  syncRound(allies);
  return claimOf;
}
/** 这回合有没有人给 no 补血（你的自动战斗：伙伴在给你补，就别因为血低去防御 / 逃跑） */
export const healClaimed = (no: number) => (claims.get(no)?.heal ?? 0) > 0;
/** 测试用 */
export const resetClaims = () => { claims.clear(); roundSig = ''; };

export const healAmount = (memo: string) => { const m = /耐久力\D{0,4}(\d+)/.exec(memo); return m ? +m[1] : 100; };
export const isHealMagic = (m: Magic) => has(m.memo, '耐久力', '回复');
export const isReviveMagic = (m: Magic) => has(m.memo, '气绝', '回复');
export const isWhole = (t: number) => t === MT.WHOLEOTHERSIDE || t === MT.ALLMYSIDE;
export const cureMatches = (memo: string, kw: string) => /全部状态/.test(memo) || (memo.includes(kw) && /状态/.test(memo) && !(kw === '毒' && memo.includes('剧毒')));

export interface SupportInput {
  myNo: number;
  units: Iterable<SupUnit>;
  mp: number;
  magics: (Magic | null)[];
  items: (Item | null)[];
  /** 血低于几成算血低（伙伴 0.4；你的自动战斗用设定里补血那一格） */
  healBelow: number;
}
export interface SupportResult { cmd: string; label: string }

export function supportAction(o: SupportInput): SupportResult | null {
  const mySide = o.myNo < 10 ? 20 : 21;
  const lo = o.myNo < 10 ? 0 : 10;
  const ours = [...o.units].filter((u) => u.no >= lo && u.no < lo + 10 && u.maxHp > 0);
  syncRound(ours);
  const dead = (u: SupUnit) => u.hp <= 0 || !!(u.flags & F.DEAD);
  if (!ours.some(u => u.no === o.myNo && !dead(u))) return null;
  const magics = o.magics.filter((m): m is Magic => !!m && m.field !== 2 && mpCost(m) <= o.mp);
  const items = o.items.filter((it, i): it is Item => !!it && i >= 9 && it.field !== 2 && !trialMeat(it.name));

  // 1. 复活：人（0~4）先于宠物（5~9），已经有人去救的跳过
  const down = ours.filter((u) => u.no !== o.myNo && dead(u) && !claimOf(u.no).revive).sort((a, b) => a.no - b.no);
  if (down.length) {
    const m = magics.find(isReviveMagic);
    const it = m ? null : items.find((x) => /气绝/.test(x.memo));
    if (m || it) {
      const whole = !!m && isWhole(m.target);
      for (const u of whole ? down : [down[0]]) claimOf(u.no).revive = true;
      return m ? { cmd: `J|${X(m.slot)}|${X(whole ? mySide : down[0].no)}`, label: '使用气绝回复精灵' }
        : { cmd: `I|${X(it!.slot)}|${X(down[0].no)}`, label: '使用气绝回复道具' };
    }
  }

  // 2. 补血：算上别人这回合已经补的，还低于 healBelow 的才补
  const lowOf = () => ours.filter((u) => !dead(u) && u.hp < u.maxHp && u.hp + claimOf(u.no).heal < u.maxHp * o.healBelow)
    .sort((a, b) => a.hp / a.maxHp - b.hp / b.maxHp);
  const low = lowOf();
  if (low.length) {
    const heals = magics.filter((m) => isHealMagic(m) && !isReviveMagic(m));
    const whole = low.length >= 2 ? heals.find((m) => isWhole(m.target)) : undefined;
    if (whole) {
      const amt = healAmount(whole.memo);
      for (const u of ours) if (!dead(u)) claimOf(u.no).heal += amt;
      return { cmd: `J|${X(whole.slot)}|${X(mySide)}`, label: '使用耐久力回复精灵（全体）' };
    }
    for (const u of low) {
      const need = u.maxHp - u.hp - claimOf(u.no).heal;
      const ok = heals.filter((m) => !isWhole(m.target) && (m.target !== MT.MYSELF || u.no === o.myNo));
      // 够补满的里挑最省气的，都不够就挑补得最多的
      const enough = ok.filter((m) => healAmount(m.memo) >= need).sort((a, b) => a.mp - b.mp);
      const m = enough[0] ?? ok.sort((a, b) => healAmount(b.memo) - healAmount(a.memo))[0] ?? heals.find((x) => isWhole(x.target));
      if (m) {
        claimOf(u.no).heal += healAmount(m.memo);
        return { cmd: `J|${X(m.slot)}|${X(isWhole(m.target) ? mySide : u.no)}`, label: '使用耐久力回复精灵' };
      }
      const it = items.filter((x) => has(x.memo, '耐久力', '回复') && !/气绝/.test(x.memo))
        .sort((a, b) => Number(b.name.includes('肉')) - Number(a.name.includes('肉')) || healAmount(a.memo) - healAmount(b.memo))[0];
      if (it) {
        claimOf(u.no).heal += healAmount(it.memo);
        return { cmd: `I|${X(it.slot)}|${X(u.no)}`, label: '使用耐久力回复道具' };
      }
    }
  }

  // 3. 解异常
  const cures = magics.filter((m) => /状态/.test(m.memo) && /回复|解除/.test(m.memo) && !isReviveMagic(m) && !isHealMagic(m));
  if (cures.length) {
    for (const c of CURES) {
      const hit = ours.filter((u) => !dead(u) && (u.flags & c.flag) && !(claimOf(u.no).cure & c.flag));
      if (!hit.length) continue;
      const ok = cures.filter((m) => cureMatches(m.memo, c.kw));
      const m = (hit.length >= 2 && ok.find((x) => isWhole(x.target))) || ok.find((x) => !isWhole(x.target)) || ok[0];
      if (!m) continue;
      const whole = isWhole(m.target);
      for (const u of whole ? hit : [hit[0]]) claimOf(u.no).cure |= c.flag;
      return { cmd: `J|${X(m.slot)}|${X(whole ? mySide : hit[0].no)}`, label: `解除${c.name}` };
    }
  }
  return null;
}

// 单人和一方全体也可以选友方，按精灵名称区分施加异常与净化。
export const ailments: Record<string, number> = {
  猛毒: F.POISON, 毒雾: F.POISON, 睡眠: F.SLEEP, 昏睡: F.SLEEP,
  硬化: F.STONE, 石化: F.STONE, 混乱: F.CONFUSION, 混迷: F.CONFUSION,
  酒: F.DRUNK, 酩酊: F.DRUNK, 麻痹: F.PARALYSIS, 剧毒: F.DEEPPOISON, 全体剧毒: F.DEEPPOISON,
};

// 技能编号来自 profession.txt。只用当前角色学会、能在战斗中施放且付得起的技能。
function professionAction(no: number, units: SupUnit[], enemies: SupUnit[], skills: (ProSkill | null)[], mp: number, atk: number) {
  const me = units.find(u => u.no === no);
  if (!me || me.hp <= 0 || me.flags & (F.DEAD | F.SLEEP | F.STONE | F.PARALYSIS | F.CONFUSION)) return null;
  // 小怪能普攻解决时让原来的分散攻击接手。野外只对明显耐打的目标耗气。
  const hard = enemies.filter(u => u.hp > (boss ? Math.max(atk * .65, u.maxHp * .2) : Math.max(180, atk * 2)))
    .sort((a,b) => b.hp - a.hp);
  if (!hard.length) return null;
  const ready = skills.filter((k): k is ProSkill => !!k && k.use > 0 && k.mp > 0 && k.mp <= mp);
  const cast = (id: number, target: number) => {
    const k = ready.find(k => k.id === id);
    return k ? `P|${X(k.slot)}|${X(target)}` : null;
  };
  const foe = hard[0].no;
  // 舍己为友按熟练度自动覆盖自己的宠物、全队宠物或全队。
  const guard = ready.find(k => k.id === 34);
  if (guard && me.hp > me.maxHp * .6 && units.some(u => u.no !== no && (u.no < 10) === (no < 10)
    && u.hp > 0 && !(u.flags & F.DEAD) && u.hp < u.maxHp * .55
    && (guard.level >= 100 || (guard.level > 50 ? u.no % 10 >= 5 : u.no === no + 5)))) return cast(34, no);
  // 控制不同目标。天罗地网在敌人多时成功率更高，单体优先缠绕。
  const target = hard.find(u => !(u.flags & (F.SLEEP | F.STONE | F.PARALYSIS | (1 << 17) | (1 << 18)))
    && !claimOf(u.no).controlled);
  if (target) {
    const control = (hard.length >= 3 ? cast(48, target.no) : null) ?? cast(46, target.no) ?? cast(48, target.no);
    if (control) { claimOf(target.no).controlled = true; return control; }
  }
  // 陷阱仅保护自己，间隔三回合才考虑再放。
  if (boss && claimTurn >= 0 && claimTurn % 3 === 0 && me.hp <= me.maxHp * .8) {
    const trap = cast(47, no);
    if (trap) return trap;
  }
  if (hard.length >= 3) {
    const side = no < 10 ? 21 : 20;
    const group = cast(4, side) ?? cast(7, side) ?? cast(8, side);
    if (group) return group;
  }
  const preferred = (hard[0].hp > atk * 2 ? cast(24, foe) ?? cast(23, foe) : null)
    ?? cast(22, foe) ?? cast(23, foe) ?? cast(24, foe)
    ?? cast(1, foe) ?? cast(6, foe) ?? cast(12, foe);
  if (preferred || boss) return preferred;
  // 没有首选招式时，普通野战也可用其他已学攻击招式，不主动抽取防御或结界。
  const attacks = ready.filter(k => {
    const target = practiceTarget(k);
    return target === 'enemy' || (hard.length >= 2 && (target === 'row' || (target === 'enemies' && k.id !== 72)));
  });
  return practice(no, units, hard, attacks, mp);
}

// 只在普通野战练习。先确定能安全出手的技能，再加权抽一次，避免多学技能改变出手比例。
function practice(no: number, units: SupUnit[], foes: SupUnit[], skills: (ProSkill | null)[], mp: number, ids?: number[]) {
  const me = units.find(u => u.no === no);
  if (!me || me.hp <= 0 || me.flags & (F.DEAD | F.SLEEP | F.STONE | F.PARALYSIS | F.CONFUSION) || !foes.length) return null;
  const enemy = foes.slice().sort((a,b) => b.hp - a.hp)[0].no;
  const side = no < 10 ? 20 : 21;
  const options = [];
  let total = 0;
  for (const k of skills) {
    if (!k || (ids && (!ids.includes(k.id) || k.level >= 100)) || k.mp > mp) continue;
    const target = practiceTarget(k);
    if (!target) continue;
    let to = enemy;
    if (target === 'control') {
      const free = foes.find(u => !(u.flags & (F.SLEEP | F.STONE | F.PARALYSIS | (1 << 17) | (1 << 18))) && !claimOf(u.no).controlled);
      if (!free) continue;
      to = free.no;
    } else if (target === 'self') {
      if ((k.id === 34 || k.id === 35) && me.hp <= me.maxHp * .6) continue;
      if (k.id === 34 && k.level <= 50 && !units.some(u => u.no === no + 5 && u.hp > 0 && !(u.flags & F.DEAD))) continue;
      to = no;
    } else if (target === 'allies') to = side;
    else if (target === 'enemies') to = side === 20 ? 21 : 20;
    else if (target === 'row') to = enemy < 5 ? 25 : enemy < 10 ? 26 : enemy < 15 ? 23 : 24;
    total += 2 - k.level / 100;
    options.push({ k, to, target, total });
  }
  if (!options.length) return null;
  const roll = Math.random() * total;
  const pick = options.find(o => roll < o.total)!;
  if (pick.target === 'control') claimOf(pick.to).controlled = true;
  return `P|${X(pick.k.slot)}|${X(pick.to)}`;
}

/** 先留复活和补血用气。Boss 优先战术，野战只抽一次出手类别。 */
export function attackMagic(o: { myNo: number; units: Iterable<SupUnit>; mp: number; magics: (Magic | null)[]; pickEnemy: () => number; noSplash?: boolean; training?: Training; proSkills?: (ProSkill | null)[]; atk?: number }): string | null {
  if (!boss && (!wild || o.noSplash)) return null;
  const magics = o.magics.filter((m): m is Magic => !!m && m.field !== 2);
  const cheapest = (ms: Magic[]) => (ms.length ? Math.min(...ms.map(mpCost)) : 0);
  const reserve = cheapest(magics.filter(isReviveMagic)) + cheapest(magics.filter((m) => isHealMagic(m) && !isReviveMagic(m)));
  const affordable = magics.filter(m => mpCost(m) + reserve <= o.mp);
  const enemyLo = o.myNo < 10 ? 10 : 0;
  const units = [...o.units];
  const alive = units.filter(u => u.no >= enemyLo && u.no < enemyLo + 10 && u.hp > 0 && !(u.flags & F.DEAD));
  // 先取人、宠各自当前 HP 最低的一位，再检查镜子，避免给全队逐个套镜。
  const mirrors = affordable.filter(m => isMirrorMagic(m) && (m.target === MT.OTHER || isWhole(m.target)));
  // 自定义方案只允许镜子规则主动施放，避免默认策略绕过停用、目标或概率。
  if (boss && mirrors.length && alive.length && !loadBook().active) {
    const lo = enemyLo === 10 ? 0 : 10;
    const allies = units.filter(u => u.no >= lo && u.no < lo + 10 && u.maxHp > 0);
    syncRound(allies);
    const living = allies.filter(u => u.hp > 0 && !(u.flags & F.DEAD)).sort((a,b) => a.hp - b.hp || a.no - b.no);
    const targets = [living.find(u => u.no < lo + 5), living.find(u => u.no >= lo + 5)]
      .filter((u): u is SupUnit => !!u && !!(u.flags & F.MIRROR_READY) && !claimOf(u.no).mirror);
    if (targets.length) {
      const single = mirrors.find(m => m.target === MT.OTHER);
      const whole = mirrors.find(m => isWhole(m.target));
      const m = targets.length > 1 && whole ? whole : single ?? mirrors[0];
      const group = isWhole(m.target);
      for (const u of group ? living : [targets[0]]) claimOf(u.no).mirror = true;
      return `J|${X(m.slot)}|${X(group ? (lo === 0 ? 20 : 21) : targets[0].no)}`;
    }
  }
  if (!boss) {
    if (!alive.length) return null;
    const plan = o.training;
    const roll = Math.random();
    if (roll < (plan?.enabled ? .85 : .30)) {
      return plan?.enabled
        ? practice(o.myNo, units, alive, o.proSkills ?? [], o.mp - reserve, plan.ids)
        : professionAction(o.myNo, units, alive, o.proSkills ?? [], o.mp - reserve, o.atk ?? 0);
    }
    if (roll >= (plan?.enabled ? .90 : .45)) return null;
  } else if (o.proSkills?.length && !o.noSplash) {
    const cmd = professionAction(o.myNo, units, alive, o.proSkills, o.mp - reserve, o.atk ?? 0);
    if (cmd) return cmd;
  }
  // 每人只掷一次，装备多个精灵不叠加概率。单体优先找血多、没有同种异常的敌人。
  const options: { m: Magic; target: number }[] = [];
  for (const m of affordable) {
    const flag = ailments[m.name?.split('的精灵')[0]];
    if (!flag || (m.target !== MT.OTHER && (o.noSplash || m.target !== MT.WHOLEOTHERSIDE))) continue;
    const target = alive.filter(u => !(u.flags & flag) && u.hp >= u.maxHp * 0.2).sort((a,b) => b.hp - a.hp)[0];
    if (target) options.push({ m, target: m.target === MT.OTHER ? target.no : (o.myNo < 10 ? 21 : 20) });
  }
  if (options.length && Math.random() < 0.15) {
    const { m, target } = options[Math.floor(Math.random() * options.length)];
    return `J|${X(m.slot)}|${X(target)}`;
  }
  let atk = affordable.filter(m => m.target === MT.SINGLE || m.target === MT.ONE_ROW || m.target === MT.ALL_ROWS);
  if (o.noSplash) atk = atk.filter((m) => m.target === MT.SINGLE);
  if (!atk.length) return null;
  const enemies = alive.length;
  const rank = (m: Magic) => (enemies >= 3 ? (m.target === MT.ALL_ROWS ? 3 : m.target === MT.ONE_ROW ? 2 : 1) : (m.target === MT.SINGLE ? 3 : 1)) * 10000 + m.mp;
  const m = atk.sort((a, b) => rank(b) - rank(a))[0];
  const enemy = o.pickEnemy();
  if (enemy < 0) return null;
  const eu = units.find((u) => u.no === enemy);
  if (m.target === MT.SINGLE && eu && eu.maxHp > 0 && eu.hp < eu.maxHp * 0.2) return null;   // 普攻就能收掉，不浪费气
  const t = m.target === MT.SINGLE ? enemy
    : m.target === MT.ONE_ROW ? (enemy < 5 ? 25 : enemy < 10 ? 26 : enemy < 15 ? 23 : 24)
    : (o.myNo < 10 ? 21 : 20);
  return `J|${X(m.slot)}|${X(t)}`;
}
