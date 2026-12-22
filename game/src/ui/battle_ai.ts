// 自动战斗（原版叫“AI 模式”）：照原版 system/ai_setting.cpp 的 AI_ChooseAction()。
// 跟原版不一样的两处（老板 12-10“AI 为什么一直逃跑”）：逃跑只在人和宠物都不行又补不了血时（原版宠物血低就逃），
// 人血低宠物还好时人防御；攻击挑血最少的敌人（原版按固定站位顺序）。
// 开着的时候，轮到下指令就立刻替人和宠物各发一条，不出指令石板、不倒计时。
// 开关是 PageUp / PageDown（ai_mode.ts）；设定在「动作 → 自动战斗设定」，原版细项按账号存。
// 设定照原版存成三排数：AI_method[5]、AI_target[5]、AI_limit[5]，五行依次是 补血、补气、首次、复活、攻击。

import { bloodCommand, type Training } from './profession_training.ts';
import type { Item, Magic, PetSkill, ProSkill } from '../net/status.ts';
import { attackMagic, healClaimed, isMirrorMagic, mpCost, supportAction, sweepTarget } from './battle_support.ts';
import { loadBook } from './tactics_book.ts';
import { petCommand } from './pet_ai.ts';

/** 原版 AI_target 的取值（ai_setting.cpp TARGET_*） */
export const T = { MYSELF: 1, MYPET: 2, MYSIDE: 3, OTHERONE: 4, OTHERSIDE: 5, ALL: 6, P1: 7, P5: 11, ONE_ROW: 12 } as const;
/** 精灵的对象（pc.h MAGIC_TARGET_*） */
export const MT = { MYSELF: 0, OTHER: 1, ALLMYSIDE: 2, ALLOTHERSIDE: 3, ALL: 4, NONE: 5, OTHERWITHOUTMYSELF: 6, WITHOUTMYSELFANDPET: 7, WHOLEOTHERSIDE: 8, SINGLE: 9, ONE_ROW: 10, ALL_ROWS: 11 } as const;
/** 精灵栏格数（pc.h MAX_MAGIC）；AI_method 等于它表示“使用道具” */
export const MAX_MAGIC = 9;

export interface AiSetting {
  /** 每行用什么：-1 不能使用，0~8 精灵格，9 使用道具（攻击行这一版只有“普通攻击”，存 9） */
  method: number[];
  /** 每行给谁（T.*） */
  target: number[];
  /** 补血、补气：低于百分之几（5 的倍数） */
  limit: number[];
  /** 其它功能“自动丢肉”：战斗结束把身上的肉丢掉（原版 AI_OtherSetting[0]） */
  dropMeat: boolean;
  bloodMp?: boolean;
  /** 其它功能“宠物自动”（我们加的，原版没有）：手动打时宠物的回合自动用第一个技能打第一个敌人，不出 PET 石板 */
  petAuto?: boolean;
}
/** 原版 AI_Load 读不到存档时的值（这一次不经 AI_CheckSetting：复活对象是“自己”，等于不复活，下次登录读档时才改成宠物） */
export const aiDefault = (): AiSetting => ({
  method: [MAX_MAGIC, -1, -1, MAX_MAGIC, MAX_MAGIC],
  target: [T.MYSELF, T.MYSELF, 0, T.MYSELF, T.OTHERONE],
  limit: [30, 30, 0, 0, 0],
  dropMeat: false,
});

export interface AiUnit { no: number; hp: number; maxHp: number; dead: boolean; /** BC 的状态位（中毒、石化…） */ flags?: number }
export interface AiContext {
  tactic?: string;
  actorName?: string;
  myNo: number;
  /** 场上的单位（BC 里的；不在表里就是原版 p_party[n]->func 为空） */
  units: Map<number, AiUnit>;
  /** 自己这回合不能下指令（BP 的 PLAYER_MENU 关着） */
  playerMenuOff: boolean;
  petMenuOff: boolean;
  mp: number; maxMp: number;
  items: (Item | null)[];
  magics: (Magic | null)[];
  /** 出战宠物的技能栏；没带宠物给空 */
  petSkills: PetSkill[];
  training?: Training;
  proSkills?: (ProSkill | null)[];
  playerAtk?: number; petAtk?: number;
  hasBattlePet: boolean;
  catching: boolean;
  /** 这场战斗还没用过“首次”（原版 AI_First，每场战斗开头 InitBattle 置 1） */
  first: boolean;
}
export interface AiResult {
  safety?: boolean;
  /** 人的那条（null 不发，比如自己倒了） */
  player: string | null;
  /** 宠物的那条（观战时 null，原版只发 N） */
  pet: string | null;
  /** 自动战斗动作说明 */
  label: string;
  /** 聊天框里的提示（原版 StockChatBufferLine） */
  notes: string[];
  /** 这回合轮过“首次”了（原版 AI_First = 0） */
  usedFirst: boolean;
}

const X = (n: number) => n.toString(16).toUpperCase();
/** 原版 GetBattelTarget：按这个顺序挑第一个活着的敌人（我在 10~19 那边就挑 0~9） */
const ORDER = [19, 17, 15, 16, 18, 14, 12, 10, 11, 13, 9, 7, 5, 6, 8, 4, 2, 0, 1, 3];
/** 原版 Ordinal：玩家一~五对应的站位（后排中间是队长） */
const ORDINAL = [4, 2, 0, 1, 3];
/** memo 里先有 a、后面还有 b（原版 strstr(memo, a) 再在后半段找 b） */
export const has = (memo: string, a: string, b: string) => { const i = memo.indexOf(a); return i >= 0 && memo.indexOf(b, i) >= 0; };
/** 原版：精灵要的气按八折算（pc.familySprite == 0，没有家族守护精灵） */
const enoughMp = (m: Magic, mp: number) => mpCost(m) <= mp;

export function enemyTarget(ctx: AiContext): number {
  const order = ctx.myNo < 10 ? ORDER.slice(0, 10) : ORDER.slice(10);
  for (const no of order) { const u = ctx.units.get(no); if (u && !u.dead) return no; }
  return -1;
}
/** 攻击挑谁（老板 12-10 改的，原版是按 ORDER 挑第一个活着的）：挑血最少的敌人先打死，一样少再照原版顺序。
 *  普通遇敌再由 sweepTarget 分配弱怪。属性克制没做：BC 里不带敌人的属性。 */
export function attackTarget(ctx: AiContext): number {
  const order = ctx.myNo < 10 ? ORDER.slice(0, 10) : ORDER.slice(10);
  let best = -1, bestHp = Infinity;
  for (const no of order) { const u = ctx.units.get(no); if (u && !u.dead && u.hp < bestHp) { best = no; bestHp = u.hp; } }
  return best;
}

/** 原版 GetCureTarget / GetResurrectTarget / GetFirstTarget：玩家几那一格，先人后宠 */
function partyTarget(ctx: AiContext, flag: number, ok: (u: AiUnit) => boolean): number {
  if (flag < T.P1 || flag > T.P5) return -1;
  for (let i = 0, s = ORDINAL[flag - T.P1]; i < 2; i++, s += 5) { const u = ctx.units.get(s); if (u && ok(u)) return s; }
  return -1;
}

export function chooseAction(ctx: AiContext, set: AiSetting): AiResult {
  const notes: string[] = [];
  let label = '';
  let player: string | null = null;
  let escape = false;
  let safety = false;
  let usedFirst = false;
  const { method, target: tgt, limit } = set;
  const me = ctx.units.get(ctx.myNo);
  const petNo = ctx.myNo + 5;
  const pet = ctx.units.get(petNo);
  const mySide = ctx.myNo < 10 ? 20 : 21, otherSide = ctx.myNo < 10 ? 21 : 20;
  const low = (u: AiUnit | undefined) => !!u && u.hp > 0 && Math.floor(u.maxHp * limit[0] / 100) > u.hp;
  const magic = (i: number) => (i >= 0 && i < MAX_MAGIC ? ctx.magics[i] ?? null : null);
  // 观战
  if (ctx.myNo >= 20) return { player: 'N', pet: null, label, notes, usedFirst };
  if (!me || me.dead || ((me.flags ?? 0) & 2) || me.hp <= 0 || ctx.playerMenuOff) {
    if (ctx.playerMenuOff) player = 'N';
  } else {
    if (ctx.tactic) {
      player = ctx.tactic;
      label = '战术指令';
      safety = true;
      usedFirst = ctx.first;
    }
    // 首次：这场战斗第一次轮到时放设定的精灵
    if (!player && ctx.first) {
      usedFirst = true;
      const m = magic(method[2]);
      // 回复类交给下面的辅助判断，避免开场强制给满血或倒下的目标补血。
      if (m && !(isMirrorMagic(m) && loadBook().active) && !has(m.memo, '耐久力', '回复') && !has(m.memo, '气绝', '回复')) {
        if (enoughMp(m, ctx.mp)) {
          let t = -1;
          switch (tgt[2]) {
            case T.MYSELF: t = ctx.myNo; break;
            case T.MYPET: if (pet) t = petNo; break;
            case T.MYSIDE: if (m.target === MT.WHOLEOTHERSIDE || m.target === MT.ALLMYSIDE) t = mySide; break;
            case T.OTHERONE: t = enemyTarget(ctx); break;
            case T.OTHERSIDE: if (m.target === MT.ALL_ROWS || m.target === MT.WHOLEOTHERSIDE || m.target === MT.ALLOTHERSIDE) t = otherSide; break;
            case T.ALL: t = 22; break;
            case T.ONE_ROW: { const e = enemyTarget(ctx); t = e < 5 ? 25 : e < 10 ? 26 : e < 15 ? 23 : 24; break; }
            default: t = partyTarget(ctx, tgt[2], () => true);
          }
          if (t > -1) { player = `J|${X(method[2])}|${X(t)}`; label = '使用首次精灵'; }
        } else notes.push('MP不足无法使用首次的精灵');
      }
    }
    // 复活、补血、解异常（12-17 老板）：不再照原版那两行设定只用道具 / 只救宠物，改成看场上情况——
    //   有人倒下先复活（复活精灵，没有就复活药，人先于宠物），有人血低于设定的比例就补（精灵优先，没有就吃肉喝药），
    //   有人石化、麻痹、睡着等就用净化精灵解；跟 AI 伙伴同一套（ui/battle_support.ts），同一回合伙伴管了的不重复
    if (!player) {
      const s = supportAction({ myNo: ctx.myNo, units: [...ctx.units.values()].map((u) => ({ ...u, flags: (u.flags ?? 0) | (u.dead ? 2 : 0) })),
        mp: ctx.mp, magics: ctx.magics, items: ctx.items, healBelow: (limit[0] || 30) / 100 });
      if (s) { safety = true; player = s.cmd; label = s.label; }
    }
    if (!player && ctx.mp < ctx.maxMp * limit[1] / 100) {
      if (set.bloodMp && !loadBook().active && ctx.proSkills?.some(k => k?.use && k.id === 11)) {
        const cmd = bloodCommand(ctx.proSkills, me, ctx.mp, ctx.catching);
        if (cmd) { player = cmd; label = '嗜血成性'; }
      } else {
        const it = ctx.items.find(i => i && has(i.memo, '气', '回复') && !i.memo.includes('气绝'));
        if (it) { player = `I|${X(it.slot)}|${X(ctx.myNo)}`; label = '使用回复气力道具'; }
      }
    }
    // 原版这里：人血低、或者宠物血低 / 倒了，又没设补血精灵（或气不够）就逃跑——包里没肉以后，宠物一掉到三成以下 AI 就回回逃。
    // 老板 12-10 嫌“AI 一直逃跑”，改成：
    //   人和宠物都不行了（人血低，宠物也低或倒了、或者没带宠物）又补不了血，才逃；
    //   只有人血低、宠物还好：人防御，宠物照打；
    //   只有宠物血低或倒了：人照打。
    if (!player && low(me) && !healClaimed(ctx.myNo)) {
      const cm = magic(method[0]);
      if (!(cm && enoughMp(cm, ctx.mp))) {
        const petOk = !!pet && pet.hp > 0 && !low(pet) && ctx.hasBattlePet;
        if (petOk) { safety = true; player = 'G'; label = '血低防御'; }
        else { player = 'E'; escape = true; label = '打不过，逃跑'; }
      }
    }
    // 职业技能和攻击精灵，留够一次补血 / 复活的气
    if (!player && !ctx.catching) {
      const c = attackMagic({ training: ctx.training, proSkills: ctx.proSkills, atk: ctx.playerAtk, myNo: ctx.myNo, units: [...ctx.units.values()].map((u) => ({ ...u, flags: (u.flags ?? 0) | (u.dead ? 2 : 0) })), mp: ctx.mp, magics: ctx.magics, pickEnemy: () => attackTarget(ctx) });
      if (c) {
        player = c;
        const slot = parseInt(c.split('|')[1], 16);
        label = c.startsWith('P|') ? ctx.proSkills?.find(k => k?.slot === slot)?.name || '使用职业技能' : magic(slot)?.name || '使用攻击精灵';
      }
    }
    // 普通攻击
    if (!player) {
      const preferred = attackTarget(ctx);
      const t = ctx.catching ? preferred : sweepTarget(ctx.myNo, ctx.units.values(), ctx.playerAtk ?? 0, preferred) ?? preferred;
      player = t < 0 ? 'G' : `H|${X(t)}`; label = t < 0 ? '防御' : '自动攻击';
    }
  }
  let petCmd = 'W|FF|FF';
  if (ctx.hasBattlePet && pet && pet.hp > 0 && !(ctx.petMenuOff || !me || me.hp <= 0 || escape)) {
    petCmd = petCommand(ctx.petSkills, ctx.myNo, ctx.units.values(), attackTarget(ctx), ctx.catching, ctx.petAtk, ctx.actorName);
  }
  return { player, pet: petCmd, label, notes, usedFirst, safety };
}
