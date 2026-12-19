// 战斗里的“辅助”判断，你的自动战斗（battle_ai.ts）和 AI 伙伴（companion/brain.ts）共用（12-17 老板）：
//   1. 有人倒下 → 复活（复活精灵，没有就复活药），先救人、再救宠物；
//   2. 有人血低 → 补血（补血精灵优先，没有就肉、药）；两个以上血低又有全体补血就补全体；
//   3. 有人石化、麻痹、睡着（这回合动不了）→ 先解；再解混乱、酒醉、剧毒、中毒等（净化精灵）；
//   平时不留气，该用就用，没气就算了；攻击精灵只在 boss 战放（attackMagic），放之前留够一次补血 / 复活的气。
// 几个人同一回合下指令时会“登记”给谁补了多少、复活了谁、解了谁，后面的人看到已经有人管了就不重复（老板：几个队友一起给我加血浪费）。
import type { Item, Magic } from '../net/status.ts';
import { has, MT } from './battle_ai.ts';

const X = (n: number) => n.toString(16).toUpperCase();
/** 原版：精灵耗气按八折算 */
export const mpCost = (m: Magic) => Math.floor((m.mp * 80) / 100);

/** 服务端 battle.h 的状态位 */
const F = { DEAD: 1 << 1, POISON: 1 << 3, PARALYSIS: 1 << 4, SLEEP: 1 << 5, STONE: 1 << 6, DRUNK: 1 << 7, CONFUSION: 1 << 8, WEAKEN: 1 << 11, DEEPPOISON: 1 << 12, BARRIER: 1 << 13 };
/** 解异常的先后：动不了的排前面。kw 是净化精灵说明里的字（data/magic.txt） */
const CURES: { flag: number; kw: string; name: string }[] = [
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
let boss = false;
export const battleKind = {
  get boss() { return boss; },
  /** 你自己的 EN 回复：以它为准 */
  fromOwner(result: number) { if (result > 0) { boss = result === 6; claims.clear(); } },
  /** 伙伴的 EN 回复：只认 boss（队员收到的类型不一定准） */
  fromCompanion(result: number) { if (result === 6) boss = true; },
};

// ---------- 同一回合谁管了谁 ----------
// 认“同一回合”不能按时间：伙伴收到消息就下指令，你的自动战斗要等演出放完，能差好几秒。
// 每回合开头服务端发给大家的 BC 一样，拿我方每个人的血量当这一回合的记号，记号变了就是新回合，清掉旧登记
interface Claim { heal: number; revive: boolean; cure: number }
const claims = new Map<number, Claim>();
let roundSig = '';
function syncRound(units: SupUnit[]) {
  const sig = units.map((u) => `${u.no}:${u.hp}`).sort().join(',');
  if (sig !== roundSig) { roundSig = sig; claims.clear(); }
}
function claimOf(no: number): Claim {
  let c = claims.get(no);
  if (!c) { c = { heal: 0, revive: false, cure: 0 }; claims.set(no, c); }
  return c;
}
/** 这回合有没有人给 no 补血（你的自动战斗：伙伴在给你补，就别因为血低去防御 / 逃跑） */
export const healClaimed = (no: number) => (claims.get(no)?.heal ?? 0) > 0;
/** 测试用 */
export const resetClaims = () => { claims.clear(); roundSig = ''; };

const healAmount = (memo: string) => { const m = /耐久力\D{0,4}(\d+)/.exec(memo); return m ? +m[1] : 100; };
const isHealMagic = (m: Magic) => has(m.memo, '耐久力', '回复');
const isReviveMagic = (m: Magic) => has(m.memo, '气绝', '回复');
const isWhole = (t: number) => t === MT.WHOLEOTHERSIDE || t === MT.ALLMYSIDE;
const cureMatches = (memo: string, kw: string) => /全部状态/.test(memo) || (memo.includes(kw) && /状态/.test(memo) && !(kw === '毒' && memo.includes('剧毒')));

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
  const magics = o.magics.filter((m): m is Magic => !!m && m.field !== 2 && mpCost(m) <= o.mp);
  const items = o.items.filter((it, i): it is Item => !!it && i >= 9 && it.field !== 2);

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
  const lowOf = () => ours.filter((u) => !dead(u) && u.hp + claimOf(u.no).heal < u.maxHp * o.healBelow)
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
  const cures = magics.filter((m) => /状态/.test(m.memo) && !isReviveMagic(m) && !isHealMagic(m));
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

/** boss 战才放的攻击精灵（boss 战 = 跟 NPC 对话打起来的）。老板 12-17 的原则：先留够回复，再适当放精灵、普攻：
 *  放完还要留得下一次复活 + 一次补血的气；要打的那个已经不到两成血、普攻就能收掉时不放；敌人 3 个以上优先打一排 / 全体。返回指令或 null */
export function attackMagic(o: { myNo: number; units: Iterable<SupUnit>; mp: number; magics: (Magic | null)[]; pickEnemy: () => number; noSplash?: boolean }): string | null {
  if (!boss) return null;
  const magics = o.magics.filter((m): m is Magic => !!m && m.field !== 2);
  const cheapest = (ms: Magic[]) => (ms.length ? Math.min(...ms.map(mpCost)) : 0);
  const reserve = cheapest(magics.filter(isReviveMagic)) + cheapest(magics.filter((m) => isHealMagic(m) && !isReviveMagic(m)));
  let atk = magics.filter((m) => (m.target === MT.SINGLE || m.target === MT.ONE_ROW || m.target === MT.ALL_ROWS) && mpCost(m) + reserve <= o.mp);
  if (o.noSplash) atk = atk.filter((m) => m.target === MT.SINGLE);
  if (!atk.length) return null;
  const enemyLo = o.myNo < 10 ? 10 : 0;
  const units = [...o.units];
  const enemies = units.filter((u) => u.no >= enemyLo && u.no < enemyLo + 10 && u.hp > 0 && !(u.flags & F.DEAD)).length;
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
