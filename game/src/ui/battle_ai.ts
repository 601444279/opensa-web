// 自动战斗（原版叫“AI 模式”）：照原版 system/ai_setting.cpp 的 AI_ChooseAction()。
// 跟原版不一样的两处（老板 12-10“AI 为什么一直逃跑”）：逃跑只在人和宠物都不行又补不了血时（原版宠物血低就逃），
// 人血低宠物还好时人防御；攻击挑血最少的敌人（原版按固定站位顺序）。
// 开着的时候，轮到下指令就立刻替人和宠物各发一条，不出指令石板、不倒计时。
// 开关是 PageUp / PageDown（ai_mode.ts）；设定在 ESC 系统菜单“自动战斗设定”窗里改（ai_setting.ts），按账号存。
// 设定照原版存成三排数：AI_method[5]、AI_target[5]、AI_limit[5]，五行依次是 补血、补气、首次、复活、攻击。

import type { Item, Magic, PetSkill } from '../net/status.ts';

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

export interface AiUnit { no: number; hp: number; maxHp: number; dead: boolean }
export interface AiContext {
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
  hasBattlePet: boolean;
  /** 这场战斗还没用过“首次”（原版 AI_First，每场战斗开头 InitBattle 置 1） */
  first: boolean;
}
export interface AiResult {
  /** 人的那条（null 不发，比如自己倒了） */
  player: string | null;
  /** 宠物的那条（观战时 null，原版只发 N） */
  pet: string | null;
  /** 演出时右下黄字写的（原版 AI_Choosen） */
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
const enoughMp = (m: Magic, mp: number) => Math.floor(m.mp * 80 / 100) <= mp;

export function enemyTarget(ctx: AiContext): number {
  const order = ctx.myNo < 10 ? ORDER.slice(0, 10) : ORDER.slice(10);
  for (const no of order) { const u = ctx.units.get(no); if (u && !u.dead) return no; }
  return -1;
}
/** 攻击挑谁（老板 12-10 改的，原版是按 ORDER 挑第一个活着的）：挑血最少的敌人先打死，一样少再照原版顺序。
 *  人和宠物打同一个，也容易凑出合击。属性克制没做：BC 里不带敌人的属性。 */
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
  if (!me || me.hp <= 0 || ctx.playerMenuOff) {
    if (ctx.playerMenuOff) player = 'N';
  } else {
    // 首次：这场战斗第一次轮到时放设定的精灵
    if (ctx.first) {
      usedFirst = true;
      const m = magic(method[2]);
      if (m) {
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
    // 补血：先找回复耐久力的道具（肉优先），再看设定的精灵
    if (!player) {
      let itemId = -1, meat = -1, magicId = -1, target = -1;
      for (const it of ctx.items) {
        if (it && has(it.memo, '耐久力', '回复')) { itemId = it.slot; if (it.name.includes('肉')) { meat = it.slot; break; } }
      }
      const cm = magic(method[0]);
      if (cm && has(cm.memo, '耐久力', '回复') && enoughMp(cm, ctx.mp)) magicId = method[0];
      target = partyTarget(ctx, tgt[0], (u) => u.hp > 0 && Math.floor(u.maxHp * limit[0] / 100) > u.hp);
      if (target === -1) {
        if (tgt[0] === T.MYSELF) target = low(me) ? ctx.myNo : low(pet) ? petNo : -1;
        else target = low(pet) ? petNo : low(me) ? ctx.myNo : -1;
      }
      if (target > -1) {
        if (itemId > -1 || magicId > -1) {
          if (meat > -1) { player = `I|${X(meat)}|${X(target)}`; label = '使用肉回复耐久力'; }
          else {
            // 原版只看设定的是不是精灵格（0~8），格里没精灵了也照样走这里（对象按 0 算），提示“无法使用”再改用道具
            if (method[0] >= 0 && method[0] < MAX_MAGIC && ((cm?.target ?? MT.MYSELF) !== MT.MYSELF || target === ctx.myNo)) {
              if (magicId > -1) {
                const t = cm!.target === MT.WHOLEOTHERSIDE ? mySide : target;
                player = `J|${X(magicId)}|${X(t)}`; label = '使用耐久力回复精灵';
              } else notes.push('无法使用耐久力回复的精灵');
            }
            if (!player) {
              if (itemId > -1) { player = `I|${X(itemId)}|${X(target)}`; label = '使用耐久力回复道具'; }
              else notes.push('没有耐久力回复的道具');
            }
          }
        } else notes.push('无法回复耐久力了');
      }
    }
    // 复活
    if (!player) {
      let target = -1;
      if (tgt[3] === T.MYSIDE) {
        if (pet && pet.hp <= 0) target = petNo;
        else {
          const s = ctx.myNo >= 10 ? 10 : 0;
          for (let i = s; i < s + 10; i++) {
            if (i === ctx.myNo || i === petNo) continue;
            const u = ctx.units.get(i);
            if (u && u.hp <= 0) { target = i; break; }
          }
        }
      } else if (tgt[3] === T.MYPET) { if (pet && pet.hp <= 0) target = petNo; }
      else target = partyTarget(ctx, tgt[3], (u) => u.hp <= 0);
      if (target > -1) {
        if (method[3] === MAX_MAGIC) {
          const it = ctx.items.find((i) => i && i.memo.includes('气绝回复'));
          if (it) { player = `I|${X(it.slot)}|${X(target)}`; label = '使用气绝回复道具'; } else notes.push('没有气绝回复的道具');
        } else {
          const m = magic(method[3]);
          if (m && has(m.memo, '气绝状态', '回复')) {
            if (enoughMp(m, ctx.mp)) { player = `J|${X(method[3])}|${X(target)}`; label = '使用气绝回复精灵'; } else notes.push('MP不足无法使用气绝回复的精灵');
          } else notes.push('没有设定气绝回复的精灵');
        }
      }
    }
    // 补气（原版另有职业技能“嗜血成性”，这边没有职业，只用道具）
    if (!player && Math.floor(ctx.maxMp * limit[1] / 100) > ctx.mp) {
      const it = ctx.items.find((i) => i && has(i.memo, '气', '回复'));
      if (it) { player = `I|${X(it.slot)}|${X(ctx.myNo)}`; label = '使用回复气力道具'; }
    }
    // 原版这里：人血低、或者宠物血低 / 倒了，又没设补血精灵（或气不够）就逃跑——包里没肉以后，宠物一掉到三成以下 AI 就回回逃。
    // 老板 12-10 嫌“AI 一直逃跑”，改成：
    //   人和宠物都不行了（人血低，宠物也低或倒了、或者没带宠物）又补不了血，才逃；
    //   只有人血低、宠物还好：人防御，宠物照打；
    //   只有宠物血低或倒了：人照打。
    if (!player && low(me)) {
      const cm = magic(method[0]);
      if (!(cm && enoughMp(cm, ctx.mp))) {
        const petOk = !!pet && pet.hp > 0 && !low(pet) && ctx.hasBattlePet;
        if (petOk) { player = 'G'; label = '血低防御'; }
        else { player = 'E'; escape = true; label = '打不过，逃跑'; }
      }
    }
    // 普通攻击（原版攻击行还能选职业技能，这边没有职业）
    if (!player) {
      const t = attackTarget(ctx);
      player = `H|${X(t >= 0 ? t : 0)}`; label = '自动攻击';
    }
  }
  // 宠物：有普通攻击（技能 1）就用；没有就用最后一个不是“无”(0)、“防御”(2) 的技能；都没有就第一个能用的
  let petCmd = 'W|FF|FF';
  if (ctx.hasBattlePet && pet && pet.hp > 0 && !(ctx.petMenuOff || !me || me.hp <= 0 || escape)) {
    let pick: PetSkill | null = null;
    for (const k of ctx.petSkills) {
      if (!k || k.field === 2) continue;
      if (!pick) pick = k;
      if (k.id !== 2 && k.id !== 0) pick = k;
      if (k.id === 1) { pick = k; break; }
    }
    if (pick) {
      // PETSKILL_TARGET_*：0 自己 1 别人 2 我方全体 3 敌方全体 4 全体 6 除自己外的别人
      const t = pick.target === 0 ? petNo : pick.target === 2 ? mySide : pick.target === 3 ? otherSide : pick.target === 4 ? 22 : attackTarget(ctx);
      petCmd = `W|${X(pick.slot)}|${X(t)}`;
    }
  }
  return { player, pet: petCmd, label, notes, usedFirst };
}
