import { petGrowth } from './petgrowth.ts';
import { mixedHatFrame } from '../hat_frames.ts';
import { loadBattleScene } from './battle_scenes.ts';
import { petLabel } from './pet_label.ts';
import { petElements } from './pet_elements.ts';
// 战斗界面：双方单位（按原版编号分两排站位，血条框在头上）、指令石板、战斗记录、结算。
// M6-3 换成方向 D：指令石板（PLAYER 26369 + 9 个钮、PET 25140）、选技能窗 26389、血条框 26014/26019/26020、120 秒倒计时石头数字，
// 位置照原版 battle_menu.cpp。按钮里的字（攻击、逃跑…）还在，只是看不见，自动化脚本照旧按字找。
// 协议照服务端 battle/battle_command.c 和原版客户端 game/battle_menu.cpp、game/battle_proc.cpp、system/netproc.cpp：
//   服务端发：BP|我的编号|回合标志|气    BC|场地|每个单位 13 段…    BA|已下指令的位|回合数
//            BH|a攻击者|r目标|f..|d伤害|p..|FF|…（攻击动画）   BU（逃跑成功）   RS（结算，见 session.ts）
//   客户端发（数字都是十六进制）：
//     H|目标 攻击   G 防御   E 逃跑   T|目标 捕捉   J|精灵编号|目标 精灵   I|道具格|目标 道具
//     S|宠物格 换宠物（S|-1 收回）   W|技能格|目标 宠物下指令（W|FF|FF 宠物待机）   N 什么都不做
//   目标除了单位编号 0~19，还有 20 = 0~9 号这一边全体、21 = 10~19 号那一边全体、22 = 场上所有人、23~26 = 某一排。
//   一方全倒或收到 BU 就算结束，客户端发 EO 告诉服务端"我离开战斗了"（battle_proc.cpp 里的 lssproto_EO_send）。
import { loadSpr as sprData } from '../sprites.ts';

// 旧高清包有三套发色在同一朝向的七帧叠了黄发，只给这些帧取原图。
export function battleFrameUrl(bmp: number) {
  const offset = bmp - 17970;
  const frame = offset % 1528;
  const original = offset >= 0 && offset < 3 * 1528 && (frame === 0 || (frame >= 11 && frame <= 16));
  return `/api/gfx/${bmp}.png${original || mixedHatFrame(bmp) ? '?orig=1' : ''}`;
}
import { aiMode } from './ai_mode.ts';
import { idle } from './idle.ts';
import { autoCatch, estimateCatch } from './auto_catch.ts';
import { battleSpeed } from './battle_speed.ts';
import { petCommand } from './pet_ai.ts';
import { plans } from './tactics_book.ts';
import { autoSkills } from './training_store.ts';
import { battleKind, beginSupportTurn, isReviveMagic } from './battle_support.ts';
import { chooseAction, type AiUnit } from './battle_ai.ts';
import { aiSetting } from './ai_setting.ts';
import { imgButton, LH, LW, meta, pic, place, showBottomLine, U, uiUrl } from './skin.ts';
import type { ImgButton } from './skin.ts';
import type { Item, PetSkill, StatusStore } from '../net/status.ts';
import { tacticCommand } from './tactics.ts';
import type { ProfessionUI } from './profession.ts';
import type { BattleResult } from '../net/session.ts';
import { Actor, ANIM, RASTER_TBL, Stage } from './battle_movie.ts';
import { kit, FONT_PAL } from './panels.ts';
import type { Effect, SprJson } from './battle_movie.ts';

export interface BattleUnit {
  /** 演出报出的剩余气力。下一回合 BC 重建单位后改用各自的 BP。 */
  castMp?: number;
  catchRates?: number[]; // 按人物站位，99 表示不满足捕捉条件
  no: number; name: string; gfx: number; level: number; hp: number; maxHp: number; flags: number;
  /** 骑着宠物（BC 第 9 栏，原版 ATR_RIDE / onRide）；后面 petName… 是骑的那只 */
  ride: number; petName: string; petLevel: number; petHp: number; petMaxHp: number;
}

/** 战斗文字的一条：攻击类单独记（横幅上好合并），其它整句 */
type BannerItem = { kind: 'text'; text: string; short?: string; spell?: string; instant?: boolean } | { kind: 'hit'; atks: string[]; verb: string; tgt: string; dmgs: number[]; down: boolean };
const SIDE_OFFSET = 10;            // 服务端 battle.h：编号 0~9 是我方（0~4 人，5~9 宠物），10~19 是敌方
const BC_FLG_DEAD = 1 << 1;
const BC_NO_CAPTURE = 0x80000000;  // 0138：同名同造型的任务怪和野生宠也能区分
/** 睡眠状态位（server/gmsv/include/battle.h:379 BC_FLG_SLEEP；ui/battle_movie.ts:46） */
const BC_FLG_SLEEP = 1 << 5;
const BC_FLG_FADE_OUT = 1 << 9, BC_FLG_REVERSE = 1 << 10;
/** 服务端 petskill2.txt 里带睡眠效果的宠物技能 ID：
 *  单体催眠攻击(攻%-30)：110/511/710；群体附睡眠：564/649 肆无忌蛋、668/881 白虎之怒、714/869 分身术、733 狮王之吼(纯精灵) */
const SLEEP_SKILL_IDS = new Set([110, 511, 710, 564, 649, 668, 881, 714, 869, 733]);
const SLEEP_WEAK_IDS = new Set([110, 511, 710]);
const SLEEP_NO_DMG_IDS = new Set([733]);
/** 挑一个不会把目标打死的宠物催眠技能（优先单体，其次敌方全体） */
function pickSleepSkill(skills: PetSkill[], petAtk: number, targetHp: number): PetSkill | null {
  const cands = skills.filter((k) => {
    if (!k || k.field === 2) return false;
    if (k.target === 0 || k.target === 2) return false;   // 跳过只对自己/我方全体的技能
    const isSleep = SLEEP_SKILL_IDS.has(k.id) || /(催眠|昏睡|睡眠|沉睡)/.test(`${k.name}${k.memo}`);
    if (!isSleep) return false;
    // 估伤防打死：纯精灵无伤害放行；催眠攻击(攻%-30)按 0.7×攻击力保守估；其它带伤技按 1×攻击力保守估，>= 目标余血一半就不冒险
    if (SLEEP_NO_DMG_IDS.has(k.id) || (!SLEEP_SKILL_IDS.has(k.id) && !/攻击/.test(`${k.name}${k.memo}`))) return true;
    const estAtk = SLEEP_WEAK_IDS.has(k.id) ? petAtk * 0.7 : petAtk;
    return estAtk > 0 && estAtk < targetHp / 2;
  });
  return cands.find((k) => k.target !== 3 && k.target !== 4) ?? cands[0] ?? null;
}
const BP_PLAYER_MENU_OFF = 1 << 1;
const BP_PET_MENU_OFF = 1 << 3;
const hex = (s: string | undefined) => parseInt(s ?? '', 16) || 0;
const X = (n: number) => n.toString(16).toUpperCase();

// 目标种类（原版 systeminc/pc.h 的 MAGIC_TARGET_* / ITEM_TARGET_* / PETSKILL_TARGET_*，三者前 8 个一样）
const T = { MYSELF: 0, OTHER: 1, ALLMYSIDE: 2, ALLOTHERSIDE: 3, ALL: 4, NONE: 5, OTHER_NOT_ME: 6, NOT_ME_AND_PET: 7 } as const;
/** 精灵独有：8 某一边全体（点一个人选边）、9 敌方单人、10 敌方一排、11 敌方全体 */
const MAGIC_WHOLESIDE = 8, MAGIC_SINGLE = 9, MAGIC_ONE_ROW = 10, MAGIC_ALL_ROWS = 11;
/** 宠物技能独有：8 一排、9 一列、10 倒下的人、11 我方一排 */
const SKILL_ONE_ROW = 8, SKILL_ONE_LINE = 9, SKILL_DEATH = 10, SKILL_ROW_ALL = 11;

export function parseBC(line: string): BattleUnit[] {
  const p = line.split('|');
  const out: BattleUnit[] = [];
  for (let i = 2; i + 13 <= p.length; i += 13) {
    if (p[i] === '') break;
    out.push({
      no: hex(p[i]), name: p[i + 1], gfx: hex(p[i + 3]), level: hex(p[i + 4]), hp: hex(p[i + 5]), maxHp: hex(p[i + 6]),
      flags: hex(p[i + 7]), ride: hex(p[i + 8]) | 0, petName: p[i + 9], petLevel: hex(p[i + 10]), petHp: hex(p[i + 11]), petMaxHp: hex(p[i + 12]),
    });
  }
  // 0160 在最后一个单位后另起空栏，旧服没有这段。
  const trailer = p[3 + out.length * 13];
  if (trailer?.startsWith('C')) {
    for (const row of trailer.slice(1).match(/\d{12}/g) ?? []) {
      const u = out.find(v => v.no === Number(row.slice(0, 2)));
      if (u) u.catchRates = row.slice(2).match(/../g)!.map(Number);
    }
  }
  return out;
}

// 结算状态可能早于回放到达。只给宠物窗用，不能把回放中的旧血量写回存档状态。
export function battleMount(s: StatusStore, u?: BattleUnit) {
  if (!u) return undefined;
  if (u.ride !== 1) return { slot: -1, hp: 0 };
  const matches = s.pets.flatMap((p, i) => p && (p.freeName || p.name) === u.petName ? [i] : []);
  const saved = s.player.ridePetNo ?? -1;
  const exact = matches.filter(i => s.pets[i]?.level === u.petLevel && s.pets[i]?.maxHp === u.petMaxHp);
  const slot = matches.includes(saved) ? saved : matches.length === 1 ? matches[0] : exact.length === 1 ? exact[0] : -1;
  return slot >= 0 ? { slot, hp: u.petHp } : undefined;
}

// 主角和伙伴各自按收到的战斗串计数，避免主角还在播动画时伙伴已经开始下一回合。
export class CatchHistory {
  trained = false;
  failures = new Map<number, number>();
  setup = new Map<number, number>();
  sleeps = new Map<number, number>();
  skipped = new Set<number>();
  caught = false;
  locked?: number;

  // 只关联主角实际发出的自动培养指令。手动捕捉、失败或新战斗不能沿用。
  training?: { no:number; name:string; gfx:number; filter:number; owner:StatusStore; before:StatusStore['pets']; success:boolean };
  attempt(target: BattleUnit, owner: StatusStore) {
    const filter = autoCatch.filter;
    this.training = filter && target.level === 1 && autoCatch.isTrain(target.name, target.gfx)
      ? { no:target.no, name:target.name, gfx:target.gfx, filter, owner, before:owner.pets.slice(), success:false }
      : undefined;
  }

  release(owner: StatusStore) {
    const t = this.training;
    this.training = undefined;
    if (!t?.success || t.owner !== owner || !autoCatch.on || !autoCatch.isTrain(t.name,t.gfx)) return;
    const changed = owner.pets.flatMap((pet,i) => pet !== t.before[i] ? [i] : []);
    if (changed.length !== 1) return;
    const slot = changed[0], pet = owner.pets[slot];
    if (t.before[slot] || !pet || pet.level !== 1 || pet.name !== t.name || pet.gfx !== t.gfx ||
        pet.freeName || pet.transmigration || owner.battlePet === slot || owner.player.ridePetNo === slot ||
        owner.petGear[slot]?.some(Boolean)) return;
    const grade = petGrowth(pet).grade?.name;
    const rank = grade ? ['孱弱','普通'].indexOf(grade) : -1;
    if (rank >= 0 && rank < Math.min(t.filter, autoCatch.filter)) return { slot, name:pet.name, grade };
  }

  record(line: string, units: Map<number, BattleUnit>, myNo: number) {
    for (const [, actor, target, ok] of line.matchAll(/(?:^|\|)BT\|a([\dA-F]+)\|r([\dA-F]+)\|f([01])(?=\||$)/gi)) {
      if ((hex(actor) < SIDE_OFFSET) !== (myNo < SIDE_OFFSET)) continue;
      const u = units.get(hex(target));
      if (!u) continue;
      const t = this.training;
      if (t && hex(actor) === myNo) {
        if (ok === '1' && u.no === t.no && u.name === t.name && u.gfx === t.gfx && u.level === 1) t.success = true;
        else this.training = undefined;
      }
      if (ok === '0') this.failures.set(u.no, (this.failures.get(u.no) ?? 0) + 1);
      else if (u.level === 1 || autoCatch.hasTarget(u.name, u.gfx)) this.caught = true;
    }
  }
}

// 主角满栏时，所有客户端按同一顺序选一位伙伴接手。只代抓指定宠，图鉴放生仍由主角处理。
type CatchTeam = { owner: StatusStore; helpers: { name: string; status: StatusStore }[] };
// 各连接收到同一回合的 BC 时独立决定，避免动画快慢导致锁定不同的敌人。
export function catchOrder(units: Map<number, BattleUnit>, owner: BattleUnit, locked?: number) {
  const rank = (u: BattleUnit) => Number(u.no === locked) * 8
    + Number(autoCatch.hasTarget(u.name, u.gfx)) * 4 + Number(u.level === 1) * 2 + Number(!!(u.flags & BC_FLG_SLEEP));
  return [...units.values()].filter(u => (u.no < 10) !== (owner.no < 10)
    && u.hp > 0 && !(u.flags & (BC_FLG_DEAD | BC_NO_CAPTURE)) && u.level <= owner.level + 5
    && autoCatch.wants(u.name, u.gfx, u.level))
    .sort((a, b) => rank(b) - rank(a) || a.hp / Math.max(1, a.maxHp) - b.hp / Math.max(1, b.maxHp) || a.no - b.no);
}

export function backupCatch(units: Map<number, BattleUnit>, owner: BattleUnit, team: CatchTeam, locked?: number, candidates = catchOrder(units, owner, locked)) {
  if (!aiMode.on || !autoCatch.on || owner.hp <= 0 || (owner.flags & BC_FLG_DEAD) || team.owner.pets.filter(Boolean).length < 5) return;
  const allies = [...units.values()].filter(u => (u.no < 10) === (owner.no < 10)
    && u.no % 10 < 5 && u.hp > 0 && !(u.flags & BC_FLG_DEAD));
  const targets = candidates.filter(u => autoCatch.hasTarget(u.name, u.gfx));
  for (const target of targets) {
    for (const { name, status } of team.helpers) {
      if (status.pets.filter(Boolean).length >= 5) continue;
      const helper = allies.find(u => u.name === name && u.no !== owner.no);
      if (!helper || target.level > helper.level + 5) continue;
      const rate = chance(target, helper, status);
      if (target.catchRates ? rate !== 99 : rate > 0)
        return { helper, target, rate };
    }
  }
}

function chance(target: BattleUnit, actor: BattleUnit, status: StatusStore) {
  const pl = status.player;
  return target.catchRates?.[actor.no] ?? estimateCatch({ ...target, sleep: !!(target.flags & BC_FLG_SLEEP) },
    { level: actor.level, quick: pl.quick ?? 0, charm: pl.charm ?? 50, luck: pl.luck ?? 0 });
}

// 攻击力只是估伤，保留两倍余量。低概率时允许在 30% 以下继续尝试小伤害。
export function catchPress(units: Map<number, BattleUnit>, owner: BattleUnit, team: CatchTeam, target: BattleUnit, backup?: number, low = false) {
  const chosen = new Set<number>();
  if (!aiMode.on || owner.hp <= 0 || (!low && target.hp <= target.maxHp * 0.3) ||
      target.flags & (BC_FLG_SLEEP | BC_FLG_DEAD | BC_NO_CAPTURE)) return chosen;
  const hits: { no: number; atk: number }[] = [];
  // 麻痹、睡眠、石化、酒醉、混乱不计入可控出手。
  const ready = (u: BattleUnit | undefined) => u && u.hp > 0 && !(u.flags & (BC_FLG_DEAD | 0x1f0));
  for (const u of units.values()) {
    if ((u.no < 10) !== (owner.no < 10) || u.no % 10 >= 5 || !ready(u)) continue;
    const s = u.no === owner.no ? team.owner : team.helpers.find(h => h.name === u.name)?.status;
    if (!s) continue;
    if (u.no !== backup && u.hp > u.maxHp * 0.4 && ![4, 17, 18, 19].includes(s.items[2]?.type ?? -1)) {
      const ride = s.player.ridePetNo ?? -1;
      const atk = (s.player.atk ?? 0) + (ride >= 0 ? s.pets[ride]?.atk ?? 0 : 0);
      if (atk > 0) hits.push({ no: u.no, atk });
    }
    const pet = s.battlePet;
    if (pet < 0 || !ready(units.get(u.no + 5))) continue;
    const skills = (s.petSkills[pet] ?? []).filter(k => k && k.field !== 2);
    const atk = s.pets[pet]?.atk ?? 0;
    if (atk > 0 && skills.some(k => k.id === 1)) hits.push({ no: u.no + 5, atk });
  }
  let left = target.hp / 2;
  for (const hit of hits.sort((a,b) => b.atk - a.atk || a.no - b.no)) {
    if (hit.atk >= left) continue;
    chosen.add(hit.no);
    left -= hit.atk;
  }
  return chosen;
}

// 主角和伙伴共用同一个决策函数，各自从 BT 计失败次数，不按发出的指令计数。
function fullForCatch(s?: StatusStore) { return (s?.pets?.filter(Boolean).length ?? 0) >= 5; }

export function planCatch(units: Map<number, BattleUnit>, owner: BattleUnit, team: CatchTeam, history: CatchHistory,
  report?: (message: string) => void) {
  if (history.caught || !autoCatch.on || owner.hp <= 0 || owner.flags & BC_FLG_DEAD) return;
  const full = fullForCatch(team.owner);
  const wanted = catchOrder(units, owner, history.locked).filter(u => !history.skipped.has(u.no)
    && (!full || (autoCatch.hasTarget(u.name, u.gfx) && !autoCatch.isTrain(u.name, u.gfx))));
  for (const target of wanted) {
    const no = target.no;
    const selected = autoCatch.hasTarget(target.name, target.gfx);
    const train = target.level === 1 && autoCatch.isTrain(target.name, target.gfx);
    const backup = full ? backupCatch(units, owner, team, no, [target]) : undefined;
    const helper = backup?.helper;
    if (full && !helper) continue;
    const plan = { target, wanted, helper, press: new Set<number>(), sleep: null as PetSkill | null,
      blocked: '', hold: false };
    if (!aiMode.on) return plan;
    const rate = backup?.rate ?? chance(target, owner, team.owner);
    const failures = history.failures.get(no) ?? 0;
    const limit = selected ? 30 : 10;
    const setup = history.setup.get(no) ?? 0;
    const low = rate < (selected ? 1 : 5);
    const sleeping = !!(target.flags & BC_FLG_SLEEP);
    let reason = failures >= limit ? `已失败 ${limit} 次` : rate === 99 && target.catchRates ? '不满足捕捉条件' : '';
    if (!reason && !sleeping && setup < 6) {
      const s = team.owner, pet = s.battlePet, u = units.get(owner.no + 5);
      if ((history.sleeps.get(no) ?? 0) < 2 && pet >= 0 && u && u.hp > 0 && !(u.flags & (0x1f0 | BC_FLG_DEAD))) {
        const skills = (s.petSkills[pet] ?? []).filter(k => k && (!train || SLEEP_NO_DMG_IDS.has(k.id)));
        plan.sleep = pickSleepSkill(skills, s.pets[pet]?.atk ?? 0, target.hp);
      }
      if (!plan.sleep && !train) plan.press = catchPress(units, owner, team, target, helper?.no, low);
      if (plan.sleep || plan.press.size) {
        if (plan.sleep) history.sleeps.set(no, (history.sleeps.get(no) ?? 0) + 1);
        history.setup.set(no, setup + 1);
        plan.hold = !!plan.sleep || low;
      }
    }
    if (!reason && low && !plan.hold) reason = `捕获率 ${rate}% 且无法安全提高`;
    if (reason) {
      if (train) {
        plan.blocked = `保护 1 级${target.name}，${reason}，已切手动`;
        return plan;
      }
      history.skipped.add(no);
      report?.(`自动捉宠放弃${target.name}，${reason}`);
      continue;
    }
    history.locked = no;
    return plan;
  }
}

// 指令石板的锚点：原版 buttonX 从 820+DX 滑进来停在 -325 处，buttonY = 65（battle_menu.cpp）；方向 D 的图整体再挪 (-34, +10)，和设计稿一致
const SLAB_X = 820 + 80 - 325 - 34, SLAB_Y = 65 + 10;
/** 每回合下指令的时间（全队共用 120 秒），到点照原版：人发 N（不动），宠物发 W|FF|FF（待机） */
const CNT_MS = 120000;
const CG_CNT_0 = 25900;
// 不听指挥：pet_nix_tbl 展开成每帧相对原朝向转了几格（60 帧一秒）；“No!”图标弹起 12 帧、落回 12 帧、停 60 帧
const NIX_SPIN: number[] = (() => {
  const steps: [number, number][] = [[1, 13], [0, 5], [-1, 13], [0, 5], [1, 13], [0, 5], [-1, 13], [0, 5]];
  return steps.flatMap(([d, n]) => Array<number>(n).fill(d));
})();
const NIX_ICON_FRAMES = 84;
// 720×480 逻辑画面。保留原版格子顺序，拉开后排骑宠，和前排错位。
//   单位编号先查 monster_place_no 换成格子号（0 号站中间格，1、2 号在两边，3、4 号在最外）
const PLACE_NO = [2, 1, 3, 0, 4, 7, 6, 8, 5, 9, 12, 11, 13, 10, 14, 17, 16, 18, 15, 19];
export function battlePos(no: number): [number, number] {
  const s = PLACE_NO[no] ?? no, row = Math.floor(s / 5), k = s % 5;
  const [x0, y0, dx, dy] = ([[410, 432, 65, -40], [302, 388, 65, -40], [50, 244, 65, -36], [158, 288, 65, -36]] as const)[row] ?? [360, 240, 0, 0];
  return [x0 + dx * k, y0 + dy * k];
}
/** 战斗背景画布盖住的逻辑画面范围（宽屏也够），画布 2 倍像素 */
/** 双方站定后到第一回合之间至少停多久（毫秒），倍速再高也不短于它 */
const SETTLE_MIN_MS = 800;
const GROUND_BOX = { X0: -240, Y0: -160, W: 1200, H: 800, K: 2 } as const;
/** 场地属性图标（BV|编号|属性：1 地 2 水 3 火 4 风）：优先用 40×40 大图 25132~25135，缺图时退回宠物属性大图标 */
const FIELD_ATTR: Record<number, { name: string; icon: number; fallback: number }> = {
  1: { name: '地', icon: 25132, fallback: 25120 },
  2: { name: '水', icon: 25133, fallback: 25123 },
  3: { name: '火', icon: 25134, fallback: 25126 },
  4: { name: '风', icon: 25135, fallback: 25129 },
};
interface UnitEl { root: HTMLDivElement; body: HTMLImageElement; hp: HTMLDivElement; rhp: HTMLDivElement; no: HTMLImageElement; gfx: number; bmp: number; actor: Actor; drawnLife?: number; drawnPetLife?: number; x?: number; y?: number; z?: number; hidden?: boolean }

/** 战斗里单位和特效的帧图：下好、解码好才换上去（没好之前接着画上一帧，图和位置都不动）。
 *  原来是位置先按新帧挪、img 的 src 换了还在下，高清图一张 100 多 KB，出招时人会闪（老板 12-10 提） */
const imgReady = new Set<number>();
const imgLoading = new Set<number>();
function loadImg(bmp: number) {
  if (imgReady.has(bmp) || imgLoading.has(bmp)) return;
  imgLoading.add(bmp);
  const im = new Image();
  // 只在下载中保留标记，临时断线后允许重新取图。
  const failed = () => { setTimeout(() => imgLoading.delete(bmp), 3000); };
  im.onload = () => {
    void im.decode().then(() => {
      imgLoading.delete(bmp);
      imgReady.add(bmp);
    }, failed);
  };
  im.onerror = failed;
  im.src = battleFrameUrl(bmp);
}
/** 单位一进场就把它朝着的方向上所有动作的帧都先下好 */
function preloadUnit(d: SprJson, dir: number) {
  const acts = d?.actions; if (!acts) { if (d?.still) loadImg(d.still.bmp); return; }
  for (const a of Object.values(acts)) for (const fr of (a[String(dir)] ?? Object.values(a)[0])?.frames ?? []) loadImg(fr.bmp);
}

/** 等着点目标的那条指令：cmd 是 H/T/J/I/W，arg 是精灵/道具/技能编号，kind 区分三套目标规则 */
interface Pending { revive?: boolean; cmd: 'H' | 'T' | 'J' | 'I' | 'W' | 'P'; arg?: number; target: number; kind: 'magic' | 'item' | 'skill' | 'plain'; label: string }

export interface ManualActor {
  no: number; flags: number; mp: number; done: number; status: StatusStore;
  send(cmd: string): void;
  auto(): void;
}

export class BattleUI {
  takePartner?: (turn: number) => ManualActor | undefined;
  private partner?: ManualActor;
  private partnerPicks = new WeakMap<StatusStore, { player?: Pending; pet?: BattleUI['lastPetPick'] }>();
  private get picks() {
    let picks = this.partnerPicks.get(this.s);
    if (!picks) this.partnerPicks.set(this.s, picks = {});
    return picks;
  }
  private expired = false;
  private get actorNo() { return this.partner?.no ?? this.myNo; }
  private get actorMp() { return this.partner?.mp ?? this.mp; }
  private sendPick(cmd: string, target?: BattleUnit) {
    if (!this.partner && target && cmd.startsWith("T|")) this.catches.attempt(target, this.s);
    if (this.partner) this.partner.send(cmd);
    else this.onCommand(cmd);
  }

  // 伙伴连接的 BA 可能先于主角进场，也可能在主角选完后才到。
  partnerReady() {
    if (!this.active || this.ending || this.turn < 0 || this.phase !== 'none') return;
    this.advanceTeam();
    this.render();
  }

  private advanceTeam() {
    this.partner = undefined;
    let next;
    while ((next = this.takePartner?.(this.turn))) {
      if (aiMode.on) { next.auto(); continue; }
      this.partner = next;
      this.playerPickedLabel = '';
      this.beginManual(next.done);
      if (this.expired) this.skipRemaining();
      if (this.phase !== 'none') {
        if (!this.cntTimer) this.startCountdown();
        return;
      }
      this.partner = undefined;
    }
  }

  private beginManual(done: number) {
    const flags = this.partner?.flags ?? this.bpFlag;
    const me = this.units.get(this.actorNo);
    this.pending = null;
    this.needPet = true;
    if (flags & BP_PLAYER_MENU_OFF || done & (1 << this.actorNo) || !me || me.hp <= 0 || me.flags & BC_FLG_DEAD) {
      if (flags & BP_PLAYER_MENU_OFF) this.sendPick('N');
      this.enterPetPhase();
    } else {
      this.phase = 'player';
      this.pending = this.carryPlayerPick();
    }
  }

  private switchToAuto() {
    if (this.partner) {
      if (this.phase === 'player') this.partner.auto();
      else if (this.phase === 'pet') this.petAutoCommand();
      this.phase = 'none';
      this.pending = null;
      this.sub.replaceChildren();
      this.stopCountdown();
    } else if (this.phase !== 'none') this.runAi(this.phase === 'pet');
    this.advanceTeam();
  }

  private root: HTMLDivElement;
  /** 战场：单位直接站在上面，沿用原版前后排编号 */
  private fieldBox: HTMLDivElement;
  private ground!: HTMLCanvasElement;
  private quakeCv!: HTMLCanvasElement;
  private groundNo = -1;
  private opaque = false;
  get coversMap() {
    // 背景居中。地震在底部最多移走 24 行，缩放边缘再留 2 格像素。
    return this.active && this.opaque && !this.root.hidden && !this.ground.hidden &&
      LW <= GROUND_BOX.W - 4 && LH <= GROUND_BOX.H - 2 * (24 + 2);
  }
  /** 战斗背景画好（或放弃）时 resolve，进场切场要等它 */
  private groundReady: Promise<void> = Promise.resolve();
  /** 开场切场（地图碎块掉下去、战场碎块掉下来）还在放：这时不处理服务端消息（原版 BATTLE_SUBPROC_IN_PRODUCE 放完才收 BC） */
  private introPlaying = false;
  /** 开场进场等待每场只触发一次，避免首回合 BA 到达前重复延迟 */
  private introHeld = false;
  /** 双方走进场、站定之前不处理后面的消息（第一条 BA，也就是第一回合下指令），到这个时间（performance.now）为止 */
  private holdUntil = 0;
  private holdTimer: ReturnType<typeof setTimeout> | undefined;
  /** 进战斗那一刻地图画面的快照（main 接 world.snapshot），切场时把它切成碎块往下掉 */
  mapShot: () => { canvas: HTMLCanvasElement; rect: DOMRect } | null = () => null;
  private unitEls = new Map<number, UnitEl>();
  private animRaf: number | null = null;
  backgroundStep() {
    if (!this.active || this.ending) return;
    if (!this.introPlaying && this.holdUntil && performance.now() >= this.holdUntil) {
      this.releaseIntroHold();
      this.pump();
    }
    this.advanceStage(true);
  }
  /** 演出舞台（battle_movie.ts，照原版 oft.cpp）：单位的位置、动作都在里面一拍一拍推进（一拍 = 原版 16 毫秒 ÷ 战斗速度） */
  private stage!: Stage;
  /** 演出放着的时候，后面的消息（BC、BA…）排队等它演完，照原版 battle_proc 的顺序 */
  private queue: string[] = [];
  /** 这场还没用过自动战斗的“首次”（原版 AI_First，InitBattle 置 1） */
  private aiFirst = true;
  /** BK 文字框（原版 MakeWindowDisp(640-4-64*4, 4, 4×2 格)，白字一行 18 像素） */
  private kanjiEl!: HTMLDivElement;
  /** 文字框打开前那 10 帧从中间放大的黑线框（原版 WindowDisp case 0） */
  private kanjiOpen!: HTMLDivElement;
  private kanjiRaf = 0;
  /** 这条演出里自己逃跑成功了（演完就收场） */
  private escapedSelf = false;
  /** 服务端把人放回地图后，正等着看还有没有演出 */
  private leftWait = false;
  private leftReady = false;
  private battleId = 0;
  private lastTick = 0;
  private lastTextTick = 0;
  private effBox!: HTMLDivElement;
  private effEls = new Map<Effect, { el: HTMLElement; x?: number; y?: number; z?: number; hidden?: boolean }>();
  private fieldAttr!: HTMLDivElement;
  private drawnField = -1;

  private bar: HTMLDivElement;
  private sub: HTMLDivElement;
  private logBox: HTMLDivElement;
  private banner: HTMLDivElement;
  private reportBtn: HTMLButtonElement;
  /** 横幅上这一组（同一回合）的条目：攻击同一个目标的合并成一条，打倒了接“，倒下” */
  private bItems: BannerItem[] = [];
  private bLine: HTMLDivElement | null = null;
  private bTurn = -99;
  private bLast = 0;
  private bHide = 0;
  private tip: HTMLDivElement;
  private resultBox: HTMLDivElement;
  private slabP: HTMLDivElement;
  private playerBtns = new Map<string, ImgButton>();
  private playerPickedLabel = '';
  private slabPet: HTMLDivElement;
  /** 右下常驻自动战斗开关，与指令石板共用 aiMode */
  private autoBtn!: ImgButton;
  private shortcuts!: HTMLDivElement;
  private petSkillBtn: ImgButton;
  private petCancelBtn: ImgButton;
  private petName: HTMLDivElement;
  private cnt: HTMLDivElement;
  private cntEnd = 0;
  private cntTimer = 0;
  units = new Map<number, BattleUnit>();
  myNo = 0;
  bpFlag = 0;
  mp = 0;
  turn = -1;
  active = false;
  /** 'player'：等人下指令；'pet'：等给宠物下指令；'none'：这回合指令下完了 */
  phase: 'player' | 'pet' | 'none' = 'none';
  private pending: Pending | null = null;
  /** 沿用上回合（12-16 老板：每回合都要先点动作再点对象太麻烦）：人和宠物各记上一次选的“要点目标”的指令，
   *  下回合一开始就带上，直接点对象就出手；想换再点别的动作。原版也是这样记着上回合的。道具不记（可能用完了） */
  private lastPlayerPick: Pending | null = null;
  private lastPetPick: { p: Pending; pet: number; petKey: string; skillId?: number; skillName: string } | null = null;
  private needPet = false;          // 这回合人下完指令后还要给宠物下指令
  private ending = false;
  private goldAtStart = 0;
  /** 开打时身上几只宠物（打完多了就是抓到了，结算卡片多停一会儿） */
  private petsAtStart = 0;
  private lastResult: BattleResult | null = null;
  /** M9 AI 伙伴本场战斗的经验结算（可能比老板的 RS 早到或晚到） */
  private companionGains: { name: string; exp: number; levelUp: boolean; level: number; isPet?: boolean }[] = [];
  /** 勾上后宠物每回合自己用第一个技能打第一个活着的敌人（里程碑 1 的做法） */
  /** 宠物自动（我们加的）：设在“自动战斗设定 → 其它功能”里；以前战斗画面上那个勾存的 sa.petAuto 照旧认 */
  get petAuto(): boolean {
    return !!aiSetting().petAuto;
  }
  status: StatusStore | null = null;
  /** 职业技能窗（画选技能那一块） */
  prof: ProfessionUI | null = null;
  /** 发战斗指令（B 消息） */
  onCommand: (cmd: string) => void = () => {};
  /** 别人的气（12-15 老板：气条常驻）：服务端战斗包不带气，只有自己和伙伴（main.ts 从伙伴的连线拿）知道，其他人给 null */
  mpOf: (u: BattleUnit) => { mp: number; maxMp: number } | null = () => null;
  /** 战斗结束、界面关掉之后 */
  onEnd: () => void = () => {};
  /** 战斗里右下角的图鉴钮（main.ts 接到 PokedexWindow.toggle） */
  onPokedex: () => void = () => {};
  trainingRelease(owner: StatusStore) { return this.catches.release(owner); }
  private catches = new CatchHistory();

  catchTeam: () => CatchTeam = () => ({ owner: this.s, helpers: [] });
  onCatchBlocked: (msg: string) => void = () => {};
  /** 战斗里右下「宠物」钮：开关宠物窗（12-17 老板：战斗时宠物面板也常驻） */
  onPets: () => void = () => {};
  onTactics: () => void = () => {};
  /** 每回合场上的单位（图鉴解锁资料用） */
  onSeen: (units: { name: string; gfx: number }[]) => void = () => {};
  /** 战斗中的音效钩子（M2-5 接声音用）：attack / hurt / capture / levelup / win / lose */
  onSound: (kind: string) => void = () => {};
  /** 换背景音乐（捕捉成功那段），返回原来那首的编号 */
  onBgm: (no: number) => number = () => -1;
  /** 演出里按原版编号放的音效（play_se） */
  onSeNo: (no: number) => void = () => {};

  constructor(host: HTMLElement) {
    const el = (cls: string, parent: HTMLElement) => { const d = document.createElement('div'); d.className = cls; parent.appendChild(d); return d; };
    this.root = document.createElement('div');
    this.root.id = 'battle';
    this.root.hidden = true;
    host.appendChild(this.root);
    // 战斗背景（原版 battle_map.cpp）：开战时按战场编号把 33×33 格地表画在一张画布上，单位站在它上面
    this.ground = document.createElement('canvas');
    this.ground.className = 'bground';
    this.root.prepend(this.ground);   // 放最底下，提示字、单位、石板都压在它上面
    // 地震时用的第二张：每帧把地表按 8 行一条上下错开画上来（原版 DrawBattleMap 的 raster），平时藏着
    this.quakeCv = document.createElement('canvas');
    this.quakeCv.className = 'bground'; this.quakeCv.hidden = true;
    this.ground.after(this.quakeCv);
    this.fieldBox = el('bfield', this.root);
    this.effBox = el('beff', this.root);
    this.fieldAttr = el('bfield-attr', this.root);
    this.fieldAttr.hidden = true;
    this.newStage();
    this.tip = el('tip', this.root);
    this.bar = el('cmds', this.root);
    this.sub = el('submenu', this.root);
    // 战斗文字（12-11 老板：左下那串不明显也不好看）：上方正中一条横幅只写这一回合正在发生的事（同一回合合并成一行），
    // 完整记录收进左下“战报”钮，点开才看；默认收起
    this.banner = el('bbanner', this.root);
    this.logBox = el('blog', this.root);
    this.logBox.hidden = true;
    this.reportBtn = document.createElement('button'); this.reportBtn.type = 'button'; this.reportBtn.className = 'breport'; this.reportBtn.textContent = '战报';
    this.reportBtn.onclick = () => { this.logBox.hidden = !this.logBox.hidden; this.reportBtn.classList.toggle('on', !this.logBox.hidden); if (!this.logBox.hidden) this.logBox.scrollTop = this.logBox.scrollHeight; };
    this.reportBtn.onpointerenter = () => showBottomLine('战报：这一场的全部战斗记录，点一下展开 / 收起。');
    this.reportBtn.onpointerleave = () => showBottomLine('');
    this.root.append(this.reportBtn);
    // 12-11 老板：左下“战报”钮一般不看，删掉（上方横幅留着，写短句）。文字记录照样写进去，只是不显示
    this.reportBtn.hidden = true;
    this.kanjiEl = el('sk-win kanji', this.root);
    this.kanjiEl.hidden = true;
    this.kanjiOpen = el('kanji-open', this.root);
    this.kanjiOpen.hidden = true;
    Object.assign(this.kanjiOpen.style, { position: 'absolute', boxSizing: 'border-box', border: '1px solid #000', pointerEvents: 'none', zIndex: '950' });
    aiMode.onChange(() => { if (!aiMode.on) { if (this.active) this.render(); return; } if (!this.active || this.ending || !this.status) return; this.switchToAuto(); this.render(); });
    this.cnt = el('sk-cnt', this.root);
    this.cnt.hidden = true;
    // 人的指令石板：底板和 9 个钮都画在同一个锚点上（各自的偏移在图里）
    const todo = (what: string) => () => { showBottomLine(`${what}还没做（原版有，这一版先不开）。`); this.log(`${what}还没做`); };
    this.slabP = this.slab(26369, [
      [26362, '攻击', '攻击：点了再点一个敌人。', () => this.pickAttack()],
      [26368, '精灵', '精灵（咒术）：花气施法。', () => this.magicMenu()],
      [26379, '职业技能', '职业技能。', () => this.proSkillMenu()],
      [26375, '捕捉', '捕捉：点一只敌人，试着抓来当宠物。', () => { if (this.phase !== 'player') return; if (fullForCatch(this.s)) return showBottomLine('宠物栏已满，请先腾出空位'); this.choose({ cmd: 'T', target: T.OTHER, kind: 'plain', label: '捕捉' }); }],
      [26364, '求救', '求救：叫附近的玩家来帮忙。', todo('求救')],
      [26366, '防御', '防御：这回合挨打少掉血。', () => this.commit('G')],
      [26377, '道具', '道具：用身上的药和道具。', () => this.itemMenu()],
      [26373, '宠物', '宠物：换出战的宠物或收回。', () => this.petSwitchMenu()],
      [26371, '逃跑', '逃跑：不一定跑得掉。', () => this.commit('E')],
      // 第二排最左边原版空着，12-11 老板要放“自动战斗”（原版没有这个钮；图 99101/99100 是照这套钮的画风新画的）
      [99101, '自动战斗', '自动战斗：点了这回合起替全队下指令。和 G、PageUp/PageDown、右上「動作」面板、右下角“自动战斗/手动”是同一个开关；开着时战斗里点右下角那行字关。', () => aiMode.set(!aiMode.on)],
    ]);
    // 战斗快捷钮随整排一起缩放，给后排队员留出位置。
    {
      this.shortcuts = el('battle-shortcuts', this.bar);
      this.shortcuts.hidden = true;
      const b = imgButton(99101, null, 0, 0, 'abs', '自动战斗', '自动战斗：点一下切换自动或手动。', () => aiMode.set(!aiMode.on)) as ImgButton;
      this.autoBtn = b;
      const ib = imgButton(99103, null, 0, 0, 'abs', '原地遇敌', '原地遇敌（Shift+F）：开启时图标亮起，点一下关；关着时点一下，这场打完就开始。', () => idle.toggle()) as ImgButton;
      ib.id = 'idleBattle';
      const paintIdle = () => {
        ib.setOn(idle.on || idle.pendingStart);
        ib.title = idle.on ? '原地遇敌开着：点一下关' : idle.pendingStart ? '这场打完就开原地遇敌：再点一下取消' : '原地遇敌关着：点一下，这场打完就开';
      };
      paintIdle();
      idle.onChange(paintIdle);
      const db = imgButton(99105, 99104, 0, 0, 'abs', '宠物图鉴', '宠物图鉴：战斗里也能打开看，再点一下关。', () => this.onPokedex());
      db.id = 'dexBattle';
      const pb = imgButton(99107, 99106, 0, 0, 'abs', '宠物', '宠物窗：战斗里也能打开看血、技能，再点一下关。', () => this.onPets());
      pb.id = 'petBattle';
      const tactics = imgButton(99107, 99106, 0, 0, 'abs', '战斗策略', '战斗策略：设置全队人物和战宠的行动，保存后下次出手生效。', () => this.onTactics());
      tactics.id = 'tacticsBattle';
      tactics.setAttribute('aria-haspopup', 'dialog');
      this.shortcuts.append(tactics, pb, db, ib, b);
    }
    // 宠物的指令石板：中间一条写选了的技能，下面“選擇技能”钮；选了技能等点目标时换成“取消”
    this.slabPet = this.slab(25140, []);
    const pm = meta(25140) ?? { ox: 0, oy: 0 };
    const pax = -pm.ox, pay = -pm.oy;
    this.petSkillBtn = imgButton(25141, 25142, pax, pay, 'abs', '宠物技能', '选宠物这回合用的技能。', () => this.petSkillMenu()) as ImgButton;
    this.petCancelBtn = imgButton(25143, null, pax, pay, 'abs', '取消', '不用这个技能，重新选。', () => { this.pending = null; this.render(); }) as ImgButton;
    this.petName = document.createElement('div'); this.petName.className = 'sk-bname';
    place(this.petName, 25141, pax - 56, pay - 24, 'abs');
    this.petName.style.width = 'calc(var(--u) * 196)';
    this.petName.onclick = () => {
      const p = this.pending;
      const instant = p ? this.instantTargetNo(p) : null;
      if (this.phase === 'pet' && p && instant != null) {
        const arg = p.arg != null ? `|${X(p.arg)}` : '';
        this.commit(`${p.cmd}${arg}|${X(instant)}`);
      }
    };
    const wait = document.createElement('button'); wait.className = 'sk-bwait'; wait.textContent = '待机';
    wait.title = '宠物这回合不动'; wait.onclick = () => this.commit('W|FF|FF');
    this.slabPet.append(this.petSkillBtn, this.petCancelBtn, this.petName, wait);
    this.resultBox = document.createElement('div');
    this.resultBox.id = 'battleResult';
    this.resultBox.hidden = true;
    this.resultBox.onclick = () => { this.resultBox.hidden = true; };
    host.appendChild(this.resultBox);
  }

  /** 画战斗背景（原版 game/battle_map.cpp ReadBattleMap，8.0 的 33×33 格 .sabex）：
   *  第 i 行第 j 格画在原版画面 (-416 + 32*(i+j), 272 + 24*(i-j))，图按自己的偏移摆。
   *  原版画面 640 宽，这里的逻辑画面 720 宽（右边界面挪了 80），背景整体右移 40 居中。只画看得见的范围，画布 2 倍像素。 */
  private drawGround(no: number) {
    if (this.stage) this.stage.mapNo = no;
    if (no < 0) { this.ground.hidden = true; this.groundNo = -1; this.groundReady = Promise.resolve(); return; }
    this.ground.hidden = false;
    if (no === this.groundNo) return;
    this.groundNo = no;
    this.opaque = false;
    this.wavePhase = -1;
    const { X0, Y0, W, H, K } = GROUND_BOX;
    const cv = this.ground;
    cv.style.transform = '';
    cv.width = W * K; cv.height = H * K;
    cv.style.left = `calc(50% + var(--u, 1px) * ${X0 - 360})`; cv.style.top = `calc(50% + var(--u, 1px) * ${Y0 - 240})`;
    cv.style.width = `calc(var(--u, 1px) * ${W})`; cv.style.height = `calc(var(--u, 1px) * ${H})`;
    const g = cv.getContext('2d')!;
    g.clearRect(0, 0, cv.width, cv.height);
    type G = { bmp: number; w: number; h: number; ox: number; oy: number };
    this.groundReady = (async () => {
      const scene = await loadBattleScene(no);
      if (this.groundNo !== no) return;
      if (scene) {
        // 顶边保留景物，底部给地震留足 24 行。
        cv.style.left = '50%'; cv.style.top = '0';
        cv.style.transform = 'translateX(-50%)';
        cv.style.width = 'max(100vw, 144vh)'; cv.style.height = 'max(106vh, 56vw)';
        this.wavePhase = -1;
        g.drawImage(scene, 0, 0, cv.width, cv.height);
        this.opaque = true;
        return;
      }
      const r = await fetch(`/api/bmap/${no}.json`);
      const d: { tiles: number[]; gfx: Record<string, G> } | null = r.ok ? await r.json() : null;
      if (!d || this.groundNo !== no) return;
      const imgs = new Map<number, Promise<HTMLImageElement | null>>();
      const img = (bmp: number) => {
        let p = imgs.get(bmp);
        if (!p) {
          p = new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = battleFrameUrl(bmp); });
          imgs.set(bmp, p);
        }
        return p;
      };
      const draws: { m: G; x: number; y: number }[] = [];
      // 原版 640 宽的画面正好被 33×33 格盖住；这里宽屏能看到格子外面，就把同一张地表接着往外铺（行列取模），不留黑角
      const mod = (v: number) => ((v % 33) + 33) % 33;
      for (let i = -12; i < 45; i++) {
        for (let j = -12; j < 45; j++) {
          const m = d.gfx[String(d.tiles[mod(i) * 33 + mod(j)])];
          if (!m) continue;
          const x = -416 + 32 * (i + j) + 40 + m.ox, y = 272 + 24 * (i - j) + m.oy;
          if (x + m.w < X0 || y + m.h < Y0 || x > X0 + W || y > Y0 + H) continue;
          draws.push({ m, x, y });
        }
      }
      const loaded = await Promise.all(draws.map((t) => img(t.m.bmp)));
      if (this.groundNo !== no) return;
      this.wavePhase = -1;
      draws.forEach((t, k) => { const im = loaded[k]; if (im) g.drawImage(im, (t.x - X0) * K, (t.y - Y0) * K, t.m.w * K, t.m.h * K); });
      // 切换战场时只验一次透明度。缺图、透底或窗口超出战场时继续画下面的地图。
      const check = () => {
        if (this.groundNo !== no) return;
        const pixels = g.getImageData(0, 0, cv.width, cv.height).data;
        for (let i = 3; i < pixels.length; i += 4) if (pixels[i] !== 255) return;
        this.opaque = true;
      };
      if (typeof requestIdleCallback !== 'undefined') requestIdleCallback(check, { timeout: 1500 });
      else setTimeout(check, 0);
    })().catch(() => { /* 取不到就留着暗下去的地图 */ });
  }

  /**
   * 进战斗的切场，照原版 produce.cpp ProduceHagare（battle_proc.cpp 进场 PRODUCE_HAGARE_OCHI_OUT / IN）：
   * 画面切成 8×8 块。先是地图那张：每拍随机挑一块开始往下掉，掉的速度每拍加 1（原版 a++、y += a），掉出画面为止（模式 2）；
   * 全掉完再来战场那张：每拍挑一块从画面上方掉下来，掉到自己的位置停住（模式 3），64 块都停住才算完，然后双方才走进场。
   * 原版 1 倍时两段各约 1.5 秒；这里按战斗速度缩短（一拍 = 16 ÷ 倍数 毫秒）。
   */
  private inProduce(): Promise<void> {
    if (document.hidden) return Promise.resolve();
    const snap = this.mapShot();
    const host = this.root.parentElement;
    if (!host) return Promise.resolve();
    // 只盖住地图画布那一块（四周的界面不动），没有快照就盖整个窗口
    const r = snap?.rect ?? new DOMRect(0, 0, innerWidth, innerHeight);
    const dpr = devicePixelRatio || 1;
    const W = Math.max(1, Math.round(r.width * dpr)), H = Math.max(1, Math.round(r.height * dpr));
    const cv = document.createElement('canvas');
    cv.className = 'bintro';
    cv.width = W; cv.height = H;
    Object.assign(cv.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    host.append(cv);
    const g = cv.getContext('2d')!;
    const cw = W / 8, ch = H / 8, f = H / 480;   // 原版 640×480 切 80×60；掉的速度按画面高度同比放大
    const make = (start: number) => Array.from({ length: 64 }, (_, i) => ({ px: (i % 8) * cw, py: Math.floor(i / 8) * ch, y: start < 0 ? -ch : Math.floor(i / 8) * ch, a: 0, st: 0 }));
    // 战场那张：背景色 + 战场地表画布（按它在屏幕上的位置画进来）
    const battleShot = () => {
      const t = document.createElement('canvas'); t.width = W; t.height = H;
      const tg = t.getContext('2d')!;
      tg.fillStyle = '#1e1810'; tg.fillRect(0, 0, W, H);
      if (!this.ground.hidden && this.ground.width) {
        const gr = this.ground.getBoundingClientRect();
        tg.drawImage(this.ground, (gr.left - r.left) * dpr, (gr.top - r.top) * dpr, gr.width * dpr, gr.height * dpr);
      }
      return t;
    };
    let mode: 2 | 3 = 2, img: HTMLCanvasElement | null = snap?.canvas ?? null, ps = make(0), started = 0, done = 0, frame = 0;
    const id = this.battleId;
    return new Promise<void>((resolve) => {
      let t0 = performance.now();
      let ended = false;
      const end = () => {
        if (ended) return;
        ended = true;
        clearTimeout(guard);
        document.removeEventListener('visibilitychange', end);
        cv.remove();
        resolve();
      };
      // 窗口被遮挡或浏览器节流 rAF 时兜底放行，避免 introPlaying 长期阻塞首回合 BA
      const guard = setTimeout(end, Math.max(4000, Math.ceil(battleSpeed.ms(260) + 2000)));
      document.addEventListener('visibilitychange', end);
      const stepOne = () => {
        if (started < 64) {
          const left = ps.filter((p) => p.st === 0);
          left[Math.floor(Math.random() * left.length)].st = 1;
          started++;
        }
        for (const p of ps) {
          if (p.st !== 1) continue;
          p.a++; p.y += p.a * f;
          if (mode === 2 && p.y >= 500 * f) { p.st = 2; done++; }
          if (mode === 3 && p.y >= p.py) { p.y = p.py; p.st = 2; done++; }
        }
      };
      const tick = () => {
        if (!cv.isConnected || id !== this.battleId || !this.active) { end(); return; }
        const want = Math.floor((performance.now() - t0) / battleSpeed.tickMs);
        while (frame < want && done < 64) { stepOne(); frame++; }
        g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
        if (img) {
          for (const p of ps) {
            // 模式 2：没开始掉的在原位，掉着的往下；模式 3：停好的和正在掉的画出来，没开始的还不出现
            const show = mode === 2 ? p.st !== 2 : p.st !== 0;
            if (show) g.drawImage(img, p.px, p.py, cw, ch, p.px, p.y, cw, ch);
          }
        }
        if (done >= 64) {
          if (mode === 3) { end(); return; }
          // 地图掉完：等战场背景画好（最多等 1.5 秒）再掉战场那张
          mode = 3; ps = make(-1); started = 0; done = 0; frame = 0; img = null;
          let go = false;
          const begin = () => { if (go || !cv.isConnected) return; go = true; img = battleShot(); t0 = performance.now(); requestAnimationFrame(tick); };
          void this.groundReady.then(begin); setTimeout(begin, 1500);
          return;
        }
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }

  /** 石板滑出去的那段（下一块要等它滑完才进来） */
  private slabExit: Promise<void> = Promise.resolve();
  /**
   * 石板进出照原版 battle_menu.cpp：进来时 buttonA 从 25 每帧减 1、x 每帧左移 buttonA（共 300，越来越慢）；
   * 下完指令 buttonA 从 0 每帧加 1、x 右移 buttonA，到 26 才算滑完（共 351，越来越快），滑完了宠物的石板才开始进来。
   */
  private showSlab(el: HTMLDivElement, want: boolean) {
    const now = el.dataset.want === '1';
    if (want === now) return;
    el.dataset.want = want ? '1' : '';
    if (want) {
      void this.slabExit.then(() => {
        if (el.dataset.want !== '1') return;
        el.getAnimations().forEach((a) => a.cancel());
        el.hidden = false;
        el.animate([{ transform: `translateX(${300 * U}px)` }, { transform: 'none' }], { duration: battleSpeed.ms(25), easing: 'cubic-bezier(.333,.667,.667,1)' });
      });
    } else if (!el.hidden) {
      el.style.pointerEvents = 'none';
      const a = el.animate([{ transform: 'none' }, { transform: `translateX(${351 * U}px)` }], { duration: battleSpeed.ms(26), easing: 'cubic-bezier(.333,0,.667,.333)', fill: 'forwards' });
      this.slabExit = a.finished.then(() => { if (el.dataset.want !== '1') el.hidden = true; el.style.pointerEvents = ''; a.cancel(); }, () => { el.style.pointerEvents = ''; });
    }
  }

  /** 一块指令石板：底板图 + 一组图钮，都按原版同一个锚点摆。放在 .cmds 里用绝对定位（自动化脚本靠 offsetParent 判断看不看得见） */
  private slab(base: number, btns: [number, string, string, () => void][]): HTMLDivElement {
    const box = document.createElement('div');
    box.className = 'sk-bslab';
    place(box, base, SLAB_X, SLAB_Y, 'tr');
    box.style.position = 'absolute';
    const m = meta(base) ?? { ox: 0, oy: 0 };
    const ax = -m.ox, ay = -m.oy;
    const bg = pic(base, ax, ay, 'abs'); bg.style.zIndex = '0';
    box.append(bg);
    // 普通指令按下用图号减一，自动战斗用亮度表示开关。
    for (const [up, label, tip, fn] of btns) {
      const btn = imgButton(up, up === 99101 ? null : up - 1, ax, ay, 'abs', label, tip, () => { if (this.phase === 'player') fn(); }) as ImgButton;
      if (up !== 99101) this.playerBtns.set(label, btn);
      box.append(btn);
    }
    box.hidden = true;
    this.bar.append(box);
    return box;
  }

  private newStage() {
    this.stage = new Stage({
      sound: (n) => this.onSeNo(n),
      // 每条指令开演时才写战斗记录，不提前剧透后面的结果
      other: (tag, parts) => { const l = [tag, ...parts].join('|'); if (['Bh', 'Bp', 'Bf', 'Bb', 'Bd'].includes(tag)) this.logSkillHits(tag, parts); else if (tag === 'B+' || tag === 'BH' || tag === 'BB' || tag === 'BO' || tag === 'BY' || tag === 'BI') this.logAttacks(l); else this.movie(l); },
      gfx: (no, g) => {   // BN 换装备换了造型：直接换图，不重建单位
        const u = this.units.get(no); if (u) u.gfx = g;
        const ue = this.unitEls.get(no); if (!ue) return;
        ue.gfx = g; void sprData(g).then((d) => {
          if (ue.gfx !== g || this.unitEls.get(no) !== ue) return;
          preloadUnit(d, ue.actor.baseDir); ue.actor.spr = d; ue.actor.restart();
        });
      },
      text: (lines) => this.showKanji(lines),
      nix: (no) => this.startNix(no),
      spawn: (no, p) => {
        const u: BattleUnit = { no, name: p.name, gfx: p.gfx, level: p.level, hp: p.hp, maxHp: p.maxHp, flags: 0, ride: 0, petName: '', petLevel: 0, petHp: 0, petMaxHp: 0 };
        this.units.set(no, u);
        const ue = this.unitEl(u);
        ue.actor.life = p.hp; ue.actor.maxLife = p.maxHp;
        this.render();
        return ue.actor;
      },
      loadSpr: (no) => sprData(no),
      preloadImg: loadImg,
      imgReady: bmp => imgReady.has(bmp),
      bgm: (no) => this.onBgm(no),
      field: () => this.drawFieldAttr(),
    });
    this.queue = []; this.lastTick = 0; this.lastTextTick = 0;
    for (const { el } of this.effEls.values()) el.remove();
    this.effEls.clear();
  }

  // ---------- 倒计时（原版 BattleCntDownDisp：画面正中石头数字） ----------
  private startCountdown() {
    if (!this.cntEnd) this.cntEnd = Date.now() + CNT_MS;
    if (!this.cntTimer) this.cntTimer = window.setInterval(() => this.tick(), 200);
    this.tick();
  }
  private stopCountdown() {
    clearInterval(this.cntTimer); this.cntTimer = 0;
    this.cnt.hidden = true;
  }
  private tick() {
    if (!this.active || this.ending || this.phase === 'none') { this.stopCountdown(); return; }
    const rest = this.cntEnd - Date.now();
    if (rest <= 0) { this.timeUp(); return; }
    const t = String(Math.ceil(rest / 1000));
    const key = t;
    if (this.cnt.dataset.t !== key) {
      this.cnt.dataset.t = key;
      this.cnt.replaceChildren();
      [...t].forEach((ch, i) => { if (ch !== ' ') this.cnt.append(pic(CG_CNT_0 + Number(ch), 360 + (i - (t.length - 1) / 2) * 32, 240, 'c', 'sk-digit')); });
    }
    this.cnt.hidden = false;
  }
  /** 时间到：照原版，人还没下指令就发 N，再给宠物发待机 */
  private timeUp() {
    this.stopCountdown();
    this.sub.replaceChildren();
    this.pending = null;
    this.playerPickedLabel = '';
    this.expired = true;
    this.skipRemaining();
    this.advanceTeam();
    this.log('时间到，未操作的队员和宠物待机');
    this.render();
  }

  private skipRemaining() {
    if (this.phase === 'player') this.sendPick('N');
    if (this.phase !== 'none' && this.needPet) this.sendPick('W|FF|FF');
    this.phase = 'none';
    this.pending = null;
  }

  private get s() { return this.partner?.status ?? this.status!; }
  private get player() { return this.s.player; }

  /** 进战斗（EN 回复 result>0，field 是战场编号，决定背景） */
  start(field = -1, floor = 0) {
    this.battleFloor = floor;
    this.catches = new CatchHistory();

    this.drawGround(floor === 817 && battleKind.wild && field >= 0 ? 99 : field);
    this.newStage();
    this.partner = undefined;
    this.partnerPicks = new WeakMap();
    this.units.clear(); this.turn = -1; this.active = true; this.ending = false; this.phase = 'none'; this.pending = null;
    this.playerPickedLabel = '';
    if (this.lastPlayerPick?.cmd === 'T') this.lastPlayerPick = null;   // 捕捉只沿用到这一场打完，新的一场默认攻击
    this.leftReady = false; this.leftWait = false; this.escapedSelf = false; this.battleId++; this.aiFirst = true;
    this.fieldBox.replaceChildren(); this.unitEls.clear(); this.nix.clear();
    this.lastResult = null;
    this.companionGains = [];
    this.goldAtStart = this.player.gold ?? 0;
    this.petsAtStart = this.s.pets.filter((p) => p).length;
    this.logBox.replaceChildren(); this.logBox.hidden = true; this.reportBtn.classList.remove('on');
    this.banner.replaceChildren(); this.bItems = []; this.bLine = null; this.bTurn = -99; this.downLogged.clear();
    this.root.hidden = false;
    this.onSound('battleStart');
    this.resultBox.hidden = true;
    this.log(aiMode.on ? '自动战斗 · '+plans[battleKind.plan] : '遇到敌人了！');
    this.introHeld = false;
    this.releaseIntroHold();
    this.drawnField = -1;
    this.drawFieldAttr();
    this.introPlaying = true;
    this.root.classList.add('entering');
    const id = this.battleId;
    void this.inProduce().then(() => { if (id !== this.battleId) return; this.introPlaying = false; this.pump(); });
    this.render();
  }

  private releaseIntroHold() {
    clearTimeout(this.holdTimer);
    this.holdTimer = undefined;
    this.holdUntil = 0;
    this.root?.classList?.remove('entering');
  }

  private drawFieldAttr() {
    if (!this.fieldAttr) return;
    const attr = this.stage?.field ?? 0;
    const show = this.active && !this.ending && !!FIELD_ATTR[attr];
    const key = show ? attr : 0;
    if (key === this.drawnField) return;
    this.drawnField = key;
    if (!show) {
      this.fieldAttr.hidden = true;
      this.fieldAttr.replaceChildren();
      delete this.fieldAttr.dataset.attr;
      return;
    }
    const info = FIELD_ATTR[attr];
    const iconId = meta(info.icon) ? info.icon : info.fallback;
    const im = document.createElement('img');
    im.src = uiUrl(iconId);
    im.alt = `${info.name}属性`;
    im.draggable = false;
    this.fieldAttr.dataset.attr = String(attr);
    this.fieldAttr.title = `场地属性：${info.name}`;
    this.fieldAttr.replaceChildren(im);
    this.fieldAttr.hidden = false;
  }

  /** 服务端发来的一行战斗消息 */
  handle(line: string) {
    if (!this.active) this.start();
    this.queue.push(line);
    this.pump();
  }

  /** 按顺序处理排着的消息；碰到演出就等它演完再往下（原版 BATTLE_SUBPROC_MOVIE 演完才收下一条 BC） */
  private pump() {
    while (this.queue.length && this.active && !this.stage.playing) {
      if (this.introPlaying) return;
      // 双方还在走进场、或刚站定：先别处理第一回合（BA 一到 AI 就下指令，没看清就开打了）
      const wait = this.holdUntil - performance.now();
      if (wait > 0) {
        if (!this.holdTimer) {
          const id = this.battleId;
          this.holdTimer = setTimeout(() => {
            if (id !== this.battleId) return;
            this.releaseIntroHold();
            this.pump();
          }, Math.ceil(wait));
        }
        return;   // 到点 holdTimer 会再叫 pump
      }
      if (this.holdUntil) this.releaseIntroHold();
      this.process(this.queue.shift()!);
    }
  }

  private process(line: string) {
    if (line === '__LEFT__') { this.leftByServer(); return; }
    const tag = line.slice(0, 2);
    if (tag === 'BP') {
      const p = line.split('|');
      this.myNo = hex(p[1]); this.bpFlag = hex(p[2]); this.mp = hex(p[3]);
    } else if (tag === 'BC') {
      const prev = this.units;
      this.units = new Map(parseBC(line).map((u) => [u.no, u]));

      // 自己的宠物不在场上了（被打飞、跑掉、被偷走，或开战时耐久力 0 没上场）：服务端已经把出战取消了（CHAR_DEFAULTPET = -1）
      // 但不另外通知客户端。原版在宠物离场的演出里自己把 pc.battlePetNo 改成 -1（oft.cpp monster() case 11/89/96），这里照样改，
      // 不然宠物窗还写“出战中”，下一场宠物却不出来。
      // 战场位置属于主角，即使手动指令已经切换给伙伴。
      const owner = this.status;
      if (owner && owner.battlePet >= 0 && !this.units.has(this.myNo + 5)) {
        const missing = owner.pets[owner.battlePet];
        if (!prev.size) this.log(`${missing?.freeName || missing?.name || '宠物'} 没有上场（耐久力为 0 或不能出战）`);
        owner.battlePet = -1;
      }
      for (const [no, u] of this.units) {
        const old = prev.get(no);
        if (old && !(old.flags & BC_FLG_DEAD) && (u.flags & BC_FLG_DEAD) && !this.downLogged.delete(u.name)) this.log(`${u.name} 倒下了`);
        // 演出里的血量是自己扣的，以服务端这条为准；演出没演到的倒下、复活在这里补上
        const a = this.unitEls.get(no)?.actor;
        if (a) {
          if (u.flags & BC_FLG_REVERSE) this.stage.setReverse(a);   // 原版 set_bc：属性反转中的挂上标记（只挂不摘）
          if (!(u.flags & BC_FLG_DEAD) && u.hp > 0) this.stage.bcStatus(a, u.flags);   // 原版 set_bc：异常、职业状态头上挂图
          a.life = u.hp; a.maxLife = u.maxHp;
          a.petLife = u.petHp; a.petMaxLife = u.petMaxHp;
          const dead = !!(u.flags & BC_FLG_DEAD) || u.hp <= 0;
          if (dead && !a.dead) a.fall(); else if (!dead && (a.dead || a.hidden)) a.revive();
          // 原版 set_bc：钻在地里（BF 之后）的活人摆在画面外的角上，等 BI 冒出来；不在地里的摆回站位（放在 revive 后面，免得又被摆回去）
          if (!dead && !a.hidden && a.vct === 0) {
            if (u.flags & BC_FLG_FADE_OUT) { if (a.baseDir === 3) { a.x = 720 + 106; a.y = 480 + 16; } else { a.x = -106; a.y = -18; } }
            else { a.x = a.homeX; a.y = a.homeY; }
          }
        }
      }
      this.onSeen([...this.units.values()]);
      this.render();
      this.checkEnd();
    } else if (tag === 'BA') {
      const p = line.split('|');
      const done = hex(p[1]), turn = hex(p[2]);
      if (turn !== this.turn && !this.ending) {
        if (this.turn < 0) this.releaseIntroHold();
        this.turn = turn;
        beginSupportTurn(turn);
        this.bLine?.querySelectorAll('.spell').forEach(row => row.remove());
        this.stopCountdown();
        this.playerPickedLabel = '';
        this.cntEnd = 0;
        this.expired = false;
        this.partner = undefined;
        this.needPet = true;
        this.pending = null;
        if (aiMode.on && this.status) this.runAi(!!(this.bpFlag & BP_PLAYER_MENU_OFF) || !!(done & (1 << this.myNo)));
        else this.beginManual(done);
        if (this.phase !== 'none') this.startCountdown();
        else this.advanceTeam();
        this.render();
      }
    } else if (tag === 'BU') {
      this.log('逃跑成功');
      this.finish();
    } else if (/^[Bb][A-Za-z!#$%+]$/.test(tag)) {   // 其余 B 开头的都是演出串（以前只认 BH 等几种开头，BB、BY、BL、BK 开头的整串会被漏掉）
      (this.catches ??= new CatchHistory()).record(line, this.units, this.myNo);
      const id = this.battleId;
      const played = this.stage.play(line);
      this.render();   // 先开演再重画：演出时血条收起
      void played.then(() => {
        if (id !== this.battleId) return;
        // 自己逃掉了：服务端不再发别的，演完跑出画面就收场（原版 action_inf = 2）
        if (this.escapedSelf) { this.escapedSelf = false; this.finish(); return; }
        this.render(); this.pump();
      });
    }
    // 其他动画行（技能、道具、bn 等）这个临时界面先不逐条显示，原始内容在 window.__battleLog 里
  }

  /** 战斗结算（RS）。可能在界面关掉前或后到，都显示出来 */
  result(r: BattleResult) {
    this.lastResult = r;
    this.showResult();
  }

  /** M9 AI 伙伴战斗结算（伙伴 Session 收到 RS 后转发进来）：在老板下面追加显示 */
  addCompanionResult(gains: { name: string; exp: number; levelUp: boolean; level: number; isPet?: boolean }[]) {
    if (!gains.length) return;
    // 12-17 老板：里拉拉升级了结算窗里没有。几个伙伴各自收到结算、各发一次，原来后一个把前一个整个盖掉，只剩最后一个伙伴；改成叠加（同名的以新的为准）
    const names = new Set(gains.map((g) => g.name));
    this.companionGains = [...this.companionGains.filter((g) => !names.has(g.name)), ...gains];
    this.showResult();
  }

  private showKanji(lines: string[] | null) {
    cancelAnimationFrame(this.kanjiRaf);
    this.kanjiOpen.hidden = true;
    this.kanjiEl.replaceChildren(...(lines ?? []).map((t) => { const d = document.createElement('div'); d.textContent = t; return d; }));
    this.kanjiEl.hidden = true;
    if (!lines) return;
    // 原版 MakeWindowDisp + WindowDisp case 0：先从窗口中心（原版 508,52，我们是框的中心）画黑线框，
    // 每帧横向各放大 12、竖向各放大 4，画满 10 帧才画窗；窗画出来字才出（disp_kanji 看窗的 hp）
    const t0 = performance.now(), b = this.kanjiOpen;
    const step = () => {
      const k = Math.floor((performance.now() - t0) / battleSpeed.tickMs);
      if (k >= 10) { b.hidden = true; this.kanjiEl.hidden = false; return; }
      const u = (n: number) => `calc(var(--u, 1px) * ${n})`;
      Object.assign(b.style, {
        left: `calc(50% + var(--u, 1px) * ${188 - 12 * k})`, top: `calc(50% - var(--u, 1px) * ${188 + 4 * k})`,
        width: u(24 * k + 1), height: u(8 * k + 1),
      });
      b.hidden = false;
      this.kanjiRaf = requestAnimationFrame(step);
    };
    step();
  }

  private name(no: number) { const u = this.units.get(no); return u ? petLabel(u) : `#${no}`; }

  /** 宠物不听指挥（原版 oft.cpp ATT_NIX → 动作 90）：头上冒紫色“No!”（CG_ICON_NO 26509，set_damage_num(a0, 18, -64)：
   *  先往上弹、落回，再停 60 帧消失），同时照 pet_nix_tbl 左右扭头：右转 1 格停 13 帧、转回停 5 帧、左转 1 格停 13 帧、转回停 5 帧，来回两遍共 72 帧。
   *  同步写入战报。卡片每次重画都会重建，所以按时间算该朝哪边，render() 里接着放。 */
  private nix = new Map<number, number>();
  /** 鼠标正指着的单位（底部那行跟着血量刷新） */
  private hoverNo = -1;
  private startNix(no: number) {
    this.log(`${this.name(no)} 不听指挥`);
    this.nix.set(no, performance.now());
    this.render();
  }

  // ---------- 战场上的单位（原版 oft.cpp 的站位表和 battle_menu.cpp HpMeterDisp） ----------
  /** 每帧：按原版每拍 16 毫秒推进演出（battle_movie.ts；战斗速度 1.5~4 倍时一拍相应变短；飘字最多 2 倍），再照着摆单位、换图、画飘字 */
  private requestFrame() {
    // 演出中刷新血条、换人或冒 No! 也会触发 render。同一帧只排一次下一拍。
    if (this.active && this.animRaf === null) this.animRaf = requestAnimationFrame(this.animate);
  }

  private animate = () => {
    this.animRaf = null;
    if (!this.active) return;
    if (!document.hidden) {
      this.advanceStage(false);
      this.draw();
    } else this.drawFieldAttr();
    this.requestFrame();
  };

  private advanceStage(background: boolean) {
    const now = performance.now();
    const T = battleSpeed.tickMs;
    if (!this.lastTick) this.lastTick = now;
    let n = Math.floor((now - this.lastTick) / T);
    this.lastTick += n * T;
    const limit = background ? 250 : 30;
    if (n > limit) { n = limit; this.lastTick = now; }   // 切到后台回来，别一口气补几千拍
    try {
      for (let k = 0; k < n; k++) { this.nixTick(now); this.stage.tick(); }
    } catch (error) {
      this.stage.abortMovie(error);
    }
    // 飘字单独一个钟：3、4 倍时最多按 2 倍走，看得清
    const TT = battleSpeed.textTickMs;
    if (!this.lastTextTick) this.lastTextTick = now;
    let nt = Math.floor((now - this.lastTextTick) / TT);
    this.lastTextTick += nt * TT;
    if (nt > limit) { nt = limit; this.lastTextTick = now; }
    for (let k = 0; k < nt; k++) this.stage.tickText();
  }

  /** 不听指挥：照 pet_nix_tbl 左右扭头，“No!”到时收起 */
  private nixTick(now: number) {
    for (const [no, t0] of this.nix) {
      const ue = this.unitEls.get(no);
      const f = Math.floor((now - t0) / battleSpeed.tickMs);
      if (f >= NIX_ICON_FRAMES) { this.nix.delete(no); if (ue) { ue.no.hidden = true; ue.actor.faceHome(); } this.render(); continue; }
      if (ue && ue.actor.vct === 0) ue.actor.dir = (ue.actor.baseDir + (f < NIX_SPIN.length ? NIX_SPIN[f] : 0) + 8) % 8;
    }
  }

  private draw() {
    const pos = (el: HTMLElement, x: number, y: number) => {
      el.style.left = `calc(50% + var(--u, 1px) * ${x - 360})`; el.style.top = `calc(50% + var(--u, 1px) * ${y - 240})`;
    };
    const st = this.stage;
    this.drawFieldAttr();
    this.drawQuake();
    // 地震时单位按自己的纵坐标上下错开（原版 set_raster_pos）；跟着单位的特效一起错开
    const qdy = (y: number) => (st.quaking ? -RASTER_TBL[((Math.floor(y) >> 3) + st.piyoPoint + st.quakeCur) & 63] : 0);
    for (const ue of this.unitEls.values()) {
      const a = ue.actor;
      if (a.life !== ue.drawnLife || a.petLife !== ue.drawnPetLife || a.hidden !== ue.hidden) {
        const u = this.units.get(a.no);
        if (u) this.drawMeters(u, ue);
      }
      const y = a.y + qdy(a.y);
      if (ue.x !== a.x || ue.y !== y) {
        pos(ue.root, a.x, y);
        ue.x = a.x; ue.y = y;
      }
      const z = Math.round(a.y);
      if (ue.z !== z) { ue.root.style.zIndex = String(z); ue.z = z; }
      const fr = a.frame ?? a.spr?.still;
      if (fr && fr.bmp !== ue.bmp && !imgReady.has(fr.bmp)) loadImg(fr.bmp);
      else if (fr && fr.bmp !== ue.bmp) {
        ue.bmp = fr.bmp;
        const st = ue.body.style;
        st.left = `calc(var(--u, 1px) * ${fr.ox + (fr.dx ?? 0)})`; st.top = `calc(var(--u, 1px) * ${fr.oy + (fr.dy ?? 0)})`;
        st.width = `calc(var(--u, 1px) * ${fr.w})`; st.height = `calc(var(--u, 1px) * ${fr.h})`;
        ue.body.src = battleFrameUrl(fr.bmp);
      }
    }
    // 飘字：伤害数字（原版字体，颜色照调色板）、Miss/Guard/Counter 字图、打中火花
    if (this.effEls.size) {
      const live = new Set(st.effects);
      for (const [e, view] of this.effEls) if (!live.has(e)) { view.el.remove(); this.effEls.delete(e); }
    }
    for (const e of this.stage.effects) {
      let view = this.effEls.get(e);
      if (!view) {
        let el: HTMLElement;
        if (e.kind === 'num') {
          el = document.createElement('div'); el.className = `bnum c${e.color}${e.left ? ' left' : ''}`; el.textContent = e.text ?? '';
          if (e.sub) { const s = document.createElement('div'); s.className = 'sub'; s.textContent = e.sub; el.append(s); }
        } else {
          const im = document.createElement('img'); im.className = 'beffimg'; im.alt = ''; im.draggable = false;
          if (e.kind === 'icon') {
            const m = meta(e.img!) ?? { ox: -32, oy: -12, w: 64, h: 24 };
            im.src = uiUrl(e.img!);
            im.style.marginLeft = `calc(var(--u, 1px) * ${m.ox})`; im.style.marginTop = `calc(var(--u, 1px) * ${m.oy})`;
            im.style.width = `calc(var(--u, 1px) * ${m.w})`; im.style.height = `calc(var(--u, 1px) * ${m.h})`;
          }
          el = im;
        }
        if (e.layer) {   // 攻击魔法：画在人脚下，或者紧贴在出手的人前面（和单位一起按纵坐标排）
          el.style.position = 'absolute'; el.style.pointerEvents = 'none';
          this.fieldBox.append(el);
        } else this.effBox.append(el);
        view = { el };
        this.effEls.set(e, view);
      }
      const { el } = view;
      // 缓存逻辑坐标，缩放仍由 --u 控制。跟随特效要计入地震偏移和角色前后层次。
      const y = e.y + (e.kind === 'anim' && e.follow && !e.pos && e.follow.no >= 0 ? qdy(e.follow.y) : 0);
      if (view.x !== e.x) { view.x = e.x; el.style.left = `calc(50% + var(--u, 1px) * ${e.x - 360})`; }
      if (view.y !== y) { view.y = y; el.style.top = `calc(50% + var(--u, 1px) * ${y - 240})`; }
      if (e.layer) {
        const z = e.layer === 'under' ? 0 : Math.round(e.follow!.y) + 1;
        if (view.z !== z) { view.z = z; el.style.zIndex = String(z); }
      }
      if (e.kind === 'anim') {
        // 精灵、状态、倒地星星：自己的动作帧，跟单位一样摆
        const f = e.anim!.frame, im = el as HTMLImageElement;
        const hidden = !f || !!e.hide;
        if (view.hidden !== hidden) { view.hidden = hidden; el.style.display = hidden ? 'none' : ''; }
        if (f && im.dataset.img !== String(f.bmp) && !imgReady.has(f.bmp)) loadImg(f.bmp);
        else if (f && im.dataset.img !== String(f.bmp)) {
          im.dataset.img = String(f.bmp);
          im.src = battleFrameUrl(f.bmp);
          im.style.marginLeft = `calc(var(--u, 1px) * ${f.ox + (f.dx ?? 0)})`; im.style.marginTop = `calc(var(--u, 1px) * ${f.oy + (f.dy ?? 0)})`;
          im.style.width = `calc(var(--u, 1px) * ${f.w})`; im.style.height = `calc(var(--u, 1px) * ${f.h})`;
        }
        continue;
      }
      if (e.kind === 'spark' && el.dataset.img !== String(e.img)) {
        // 火花是原版图号（不在界面图里），按原版图号取一张静态图
        const im = el as HTMLImageElement, g = e.img!;
        el.dataset.img = String(g);
        void sprData(g).then((d) => {
          const f = d?.still; if (!f || im.dataset.img !== String(g)) return;
          im.src = battleFrameUrl(f.bmp);
          im.style.marginLeft = `calc(var(--u, 1px) * ${f.ox})`; im.style.marginTop = `calc(var(--u, 1px) * ${f.oy})`;
          im.style.width = `calc(var(--u, 1px) * ${f.w})`; im.style.height = `calc(var(--u, 1px) * ${f.h})`;
        });
      }
    }
  }

  private wavePhase = -1;
  /** 地震（攻击魔法放的时候）：背景每 8 行一条，各自往上错开 piyo_tbl[(条号 + piyo_point + 地震格) & 63] + 12（原版 DrawBattleMap raster） */
  private drawQuake() {
    const st = this.stage, on = st.quaking && !this.ground.hidden;
    if (!on) {
      if (!this.quakeCv.hidden) { this.quakeCv.hidden = true; this.ground.style.visibility = ''; }
      return;
    }
    // 地震时按实际偏移更新。相位没变就沿用上一张画布。
    const value = (st.piyoPoint + st.quakeCur) & 63;
    const cv = this.quakeCv;
    if (!cv.hidden && this.wavePhase === value) return;
    const reset = cv.hidden || this.wavePhase < 0;
    this.wavePhase = value;
    const { Y0, W, H, K } = GROUND_BOX;
    if (cv.width !== this.ground.width) { cv.width = this.ground.width; cv.height = this.ground.height; }
    if (reset) {
      cv.style.cssText = this.ground.style.cssText;
      cv.style.visibility = '';
      cv.hidden = false; this.ground.style.visibility = 'hidden';
    }
    const g = cv.getContext('2d')!;
    g.clearRect(0, 0, cv.width, cv.height);
    // 波峰、波谷相邻条带的偏移相同时，合成一次等尺寸拷贝，仍逐条按原表取值。
    for (let y: number = Y0; y < Y0 + H;) {
      const off = RASTER_TBL[((y >> 3) + value) & 63] + 12;
      let end = y + 8;
      while (end < Y0 + H && RASTER_TBL[((end >> 3) + value) & 63] + 12 === off) end += 8;
      const h = (end - y) * K;
      g.drawImage(this.ground, 0, (y + off - Y0) * K, W * K, h, 0, (y - Y0) * K, W * K, h);
      y = end;
    }
  }

  /** 鼠标指着单位时底部那行（原版 mouse.cpp PROC_BATTLE）：自己写血和气，同一边写血，对面只写等级 */
  private unitInfo(u: BattleUnit) {
    if (u.no === this.myNo) return `${u.name} Lv:${u.level} HP:${u.hp}/${u.maxHp} MP:${this.mp}`;
    if ((u.no >= SIDE_OFFSET) === (this.myNo >= SIDE_OFFSET)) return `${u.name} Lv:${u.level} HP:${u.hp}/${u.maxHp}`;
    return `${petLabel(u)}  Lv:${u.level}${u.flags & BC_NO_CAPTURE ? " · 不可捕捉" : ""}`;
  }

  private unitEl(u: BattleUnit): UnitEl {
    let ue = this.unitEls.get(u.no);
    if (ue && ue.gfx === u.gfx) return ue;
    ue?.root.remove();
    const [x, y] = battlePos(u.no);
    const old = ue?.actor;
    const root = document.createElement('div');
    root.className = 'bunit';
    root.classList.toggle('enemy', (u.no >= SIDE_OFFSET) !== (this.myNo >= SIDE_OFFSET));
    root.dataset.no = String(u.no);
    const body = document.createElement('img'); body.className = 'body'; body.draggable = false; body.alt = '';
    const hp = document.createElement('div'); hp.className = 'hp';
    // 骑宠的血条（原版 HpMeterDisp onRide）：自己骑着宠物时，在自己的框往右 20、往下 25 再画一个 PET 框（26020）
    const rhp = document.createElement('div'); rhp.className = 'hp'; rhp.hidden = true;
    const rm = meta(26020) ?? { ox: -24, oy: -7, w: 48, h: 15 };
    rhp.style.backgroundImage = `url(${uiUrl(26020)})`;
    rhp.style.left = `calc(var(--u, 1px) * ${20 + rm.ox})`; rhp.style.top = `calc(var(--u, 1px) * ${-80 + 25 + rm.oy})`;
    rhp.style.width = `calc(var(--u, 1px) * ${rm.w})`; rhp.style.height = `calc(var(--u, 1px) * ${rm.h})`;
    const no = document.createElement('img'); no.className = 'nixno'; no.src = uiUrl(26509); no.alt = 'No!'; no.hidden = true;
    // “No!”画在脚底往上 64（set_damage_num(a0, 18, -64)），图自己的偏移是 (-25, -12)
    const nm = meta(26509) ?? { ox: -25, oy: -12 };
    no.style.left = `calc(var(--u, 1px) * ${nm.ox})`; no.style.top = `calc(var(--u, 1px) * ${-64 + nm.oy})`;
    root.append(body, hp, rhp, no);
    root.onpointerenter = () => { this.hoverNo = u.no; const cur = this.units.get(u.no); if (cur) showBottomLine(this.unitInfo(cur)); };
    root.onpointerleave = () => { this.hoverNo = -1; showBottomLine(''); };
    root.onclick = () => { const cur = this.units.get(u.no); if (cur) this.clickUnit(cur); };
    this.fieldBox.appendChild(root);
    // 0~9 号这一边面朝左上（3），10~19 号面朝右下（7）；开场从画面外走进来（原版 VCT_NO_APPEAR，起点各往外 300）
    const mineSide = u.no < SIDE_OFFSET;
    // 换了造型（骑上宠物等）沿用原来的演出状态；新来的照站位表放
    const actor = old ?? new Actor(u.no, x, y, mineSide ? 3 : 7, u.hp, u.maxHp, u.petHp, u.petMaxHp);
    this.stage.actors.set(u.no, actor);
    ue = { root, body, hp, rhp, no, gfx: u.gfx, bmp: -1, actor };
    if (u.flags & BC_FLG_DEAD && !old) actor.fall();
    if (this.turn < 0) {
      const off = mineSide ? 300 : -300;
      actor.appear = 42;
      // 原版走完进场（VCT_NO_APPEAR）才进指令阶段：走的这段时间不出指令石板、倒计时和血条。
      // 走完再站一会儿才开第一回合（老板 12-11：“战斗开始还没看清直接就开干了”）：至少 0.8 秒，1 倍时 60 拍（0.96 秒）；
      // 手动、AI 自动、原地挂机都一样（pump 里第一条 BA 等到这时才处理）
      if (!this.introHeld) {
        this.root.classList.add('entering');
        this.introHeld = true;
        const wait = Math.ceil(battleSpeed.ms(42) + Math.max(SETTLE_MIN_MS, battleSpeed.ms(60)));
        this.holdUntil = performance.now() + wait;
        const id = this.battleId;
        clearTimeout(this.holdTimer);
        this.holdTimer = setTimeout(() => {
          if (id !== this.battleId) return;
          this.releaseIntroHold();
          this.pump();
        }, wait);
      }
      root.animate([{ transform: `translate(calc(var(--u, 1px) * ${off}), calc(var(--u, 1px) * ${off}))` }, { transform: 'none' }], { duration: battleSpeed.ms(42), easing: 'ease-out' });
    }
    const keep = ue;
    const gfx = u.gfx;
    void sprData(gfx).then((d) => {
      if (keep.gfx !== gfx || this.unitEls.get(u.no) !== keep) return;
      keep.actor.spr = d; preloadUnit(d, keep.actor.baseDir);
      // 高坐骑的框抬到头顶。取整组站立帧的最高点，避免随呼吸抖动。
      const frames = d?.actions?.[ANIM.STAND]?.[keep.actor.baseDir]?.frames ?? [];
      const top = Math.min(-80, ...frames.map(f => f.oy + (f.dy ?? 0) - 10));
      const lift = Math.min(40, -top - 80, Math.max(0, keep.actor.homeY - 98));
      // 最右侧的高坐骑和战宠上方是指令石板，箭头移到血条左侧。
      hp.classList.toggle('turn-side', keep.actor.homeX >= SLAB_X && keep.actor.homeY - lift < 270);
      hp.style.transform = rhp.style.transform = `translateY(calc(var(--u, 1px) * ${-lift}))`;
    });
    this.unitEls.set(u.no, ue);
    return ue;
  }

  /** 攻击动画行：BH|a攻击者|r目标|f标志|d伤害|p宠物伤害|FF|，可能连着好几段 */
  private movie(line: string) {
    const p = line.split('|');
    for (let i = 0; i < p.length; i++) {
      // 这些指令不占动画时间，同一拍的动作合在一行，战报仍逐人记录。
      if (['bg', 'bn', 'bt'].includes(p[i]) && /^[0-9a-f]+$/i.test(p[i + 1])) {
        const action = p[i] === 'bg' ? '防御' : p[i] === 'bt' ? '蓄力' : '未行动';
        this.addEntry({ kind: 'text', text: `${this.name(hex(p[i + 1]))} ${action}`, instant: true });
        continue;
      }
      if (p[i] === 'Bc' && p[i + 1]?.startsWith('a')) {
        this.log(`${this.name(hex(p[i + 1].slice(1)))} 骑上了宠物`);
        continue;
      }
      if (p[i] === 'Ba') {
        const state = hex(p[i + 2]);
        this.log(state < 2 ? '结界解除了' : '结界展开了');
        continue;
      }
      // 捕捉：BT|a出手|r目标|f1|（f1 成功，battle_event.c 的 BATTLE_Capture）
      if (p[i] === 'BT' && p[i + 1]?.[0] === 'a') {
        const who = hex(p[i + 1].slice(1)), tgt = hex(p[i + 2]?.slice(1)), ok = p[i + 3] === 'f1';
        this.log(`${this.name(who)} 捕捉 ${this.name(tgt)}${ok ? '，成功！' : '，失败'}`);
        continue;
      }
      // 逃跑：BE|e编号|f1|（f1 成功、f0 失败，battle_event.c 的 BATTLE_Escape）。自己逃掉了服务端就等我们发 EO，不再发别的
      if (p[i] === 'BE' && p[i + 1]?.[0] === 'e') {
        const who = hex(p[i + 1].slice(1)), ok = p[i + 2] === 'f1';
        this.log(`${this.name(who)} ${ok ? '逃跑成功' : '逃跑失败'}`);
        if (ok && who === this.myNo) this.escapedSelf = true;
        continue;
      }
      // 其它演出指令（battle_event.c / battle_magic.c / battle.c）
      if (p[i] === 'BF') { this.log(`${this.name(hex(p[i + 1]))} 钻进了地里`); continue; }
      if (p[i] === 'BN' && p[i + 1]?.[0] === 'a') { this.log(`${this.name(hex(p[i + 1].slice(1)))} 换了装备`); continue; }
      if (p[i] === 'BV') { const n = hex(p[i + 1]); const at = ['无', '地', '水', '火', '风'][hex(p[i + 2])] ?? '?'; this.log(this.units.has(n) ? `${this.name(n)} 把场地属性变成了${at}` : '场地属性恢复了'); continue; }
      if (p[i] === 'BR') { this.log(`${this.name(hex(p[i + 1]))} 的属性${p[i + 2] !== '0' ? '反转了' : '恢复了'}`); continue; }
      if (p[i] === 'BQ' && p[i + 1]?.[0] === 'e') { this.log(`${this.name(hex(p[i + 1].slice(1)))} 离开了战斗`); continue; }
      if ((p[i] === 'B!' || p[i] === 'B#') && p[i + 1]?.[0] === 'a') {
        const who = this.name(hex(p[i + 1].slice(1))), tgt = this.name(hex(p[i + 2]?.slice(1))), ok = p[i + 3] === 'f1';
        this.log(p[i] === 'B!' ? (ok ? `${who} 带走了 ${tgt}` : `${who} 想带走 ${tgt}，没成功`) : (ok ? `${who} 偷了 ${tgt} 的东西` : `${who} 想偷 ${tgt}，没偷到`));
        continue;
      }
      if (p[i] === 'B%') { this.log(`${this.name(hex(p[i + 1]))} 的捕获率上升了`); continue; }
      // 复活：BL|r目标|h血（battle_magic.c）
      if (p[i] === 'BL' && p[i + 1]?.[0] === 'r') { this.log(`${this.name(hex(p[i + 1].slice(1)))} 复活了`); continue; }
      // 文字：BK|一行\t一行…（“装备受到损伤”“使用××不成功”这类，画面右上也开框）
      if (p[i] === 'BK') { this.log((p[i + 1] ?? '').split('\t').filter((x) => x).join(' ')); continue; }
      // 0238 在消耗前保存道具名，随实际演出发送，避免背包格已清空或换位。
      if (p[i] === 'Bz' && /^a[0-9A-F]+$/.test(p[i + 1]) && p[i + 2]?.startsWith('i:')) {
        const item = /^i:([0-9A-F]+):(.+)$/.exec(p[i + 2]);
        if (item) {
          const no = hex(p[i + 1].slice(1)), target = hex(item[1]), spell = item[2];
          const to = target === no ? '自己' : target < 20 ? this.name(target) :
            target === 22 ? '全场' : target === 20 || target === 21 ?
              ((target === 20) === (this.myNo < SIDE_OFFSET) ? '我方全体' : '敌方全体') : '';
          this.addEntry({ kind: 'text', text: `${this.name(no)} ${to ? '对' + to : ''}使用 ${spell}`, spell });
          continue;
        }
      }
      // 0189 按实际出手发一次名字，后面的特效可能有多段，也可能由道具触发。
      if (p[i] === 'Bz' && /^a[0-9A-F]+$/.test(p[i + 1]) && /^[pms]:./.test(p[i + 2])) {
        const label = p[i + 2], spell = label.slice(2);
        const kind = label.startsWith('p:') ? '职业技能' : label.startsWith('s:') ? '技能' : '精灵';
        this.addEntry({ kind: 'text', text: `${this.name(hex(p[i + 1].slice(1)))} 释放${kind} ${spell}`, spell });
        continue;
      }
      if ((p[i] === 'BJ' || p[i] === 'B$') && p[i + 1]?.startsWith('a')) {
        const no = hex(p[i + 1].slice(1));
        let j = i + 2;
        if (p[j]?.startsWith('i')) j++;
        // 兼容旧服直接写在精灵演出里的名字。
        if (p[j]?.startsWith('n:')) {
          const spell = p[j++].slice(2);
          if (spell) this.addEntry({ kind: 'text', text: `${this.name(no)} 释放精灵 ${spell}`, spell });
        }
        if (/^m[0-9A-F]+$/.test(p[j])) {
          const mp = hex(p[j].slice(1));
          const u = this.units.get(no);
          if (no === this.myNo) this.mp = mp;
          else if (u) u.castMp = mp;
          const el = this.unitEls.get(no);
          if (u && el) this.drawMeters(u, el);
        }
        if (p[i] === 'B$' || p[i + 2] === 'iBC614E') {
          // 数值本身也可能是 BE、BD、FF，跳过固定头部后按四个一组读伤害。
          const summon = p[i] === 'B$', end = summon ? '5711438' : '12345678';
          const first = p.indexOf('FF', j + (summon ? 21 : 19));
          const hits: string[] = [];
          if (first >= 0) for (let k = first + 1; k + 3 < p.length && p[k] !== end; k += 4) {
            const damage = hex(p[k + 2]) | 0, mount = hex(p[k + 3]) | 0;
            const target = hex(p[k + 1]);
            if (target === no && damage > 0 && !mount) this.log(`${this.name(no)} 耐久力 -${damage}`);
            else hits.push(`${this.name(target)} ${damage}${mount ? '（骑宠 ' + mount + '）' : ''}`);
          }
          if (hits.length) this.log(`${this.name(no)} 造成伤害　${hits.join('、')}`);
          const last = p.indexOf(end, j);
          if (last >= 0) i = last;
        }
        continue;
      }
      // 回复或扣数值：BD|r目标|种类(0 耐久力 1 气力)|方向(1 加 0 减)|d数值|p..
      if (p[i] === 'BD' && p[i + 1]?.[0] === 'r') {
        // 第三段 0 减 1 加；2~6 是回合补血、回避、攻、防、敏的升降（数值带正负，服务端按 %X 发，负数是 FFFFFFxx）
        // 数值前面的小写 d/m 是前缀，有时服务端不带（%X 是大写，不会和前缀混）
        const tgt = hex(p[i + 1].slice(1)), kind = p[i + 2] === '1' ? '气力' : '耐久力', sub = Number(p[i + 3]);
        const v = hex((p[i + 4] ?? '0').replace(/^[a-z]/, '')) | 0;
        const stat = ['', '', '', '回避', '攻', '防', '敏'][sub];
        if (sub === 3) this.log(`${this.name(tgt)} 回避 ${v >= 0 ? '上升' : '下降'}`);
        else if (stat) this.log(`${this.name(tgt)} ${stat} ${v >= 0 ? '上升' : '下降'}${v}%`);
        else {
          const mount = kind === '耐久力' && p[i + 5]?.startsWith('p') ? hex(p[i + 5].slice(1)) : 0;
          const mpPart = p[i + 5]?.startsWith('p') ? p[i + 6] : p[i + 5];
          const mp = sub === 2 && mpPart?.startsWith('m') ? hex(mpPart.slice(1)) | 0 : 0;
          const delta = kind === '气力' ? (sub === 0 ? -Math.abs(v) : v) : mp;
          const unit = this.units.get(tgt);
          if (delta && unit) {
            const own = tgt === this.myNo;
            const meter = own ? { mp: this.mp, maxMp: this.status?.player.maxMp } : this.mpOf?.(unit);
            if (meter?.maxMp) {
              const next = Math.max(0, Math.min(meter.maxMp, (unit.castMp ?? meter.mp) + delta));
              if (own) this.mp = next;
              else unit.castMp = next;
              const el = this.unitEls.get(tgt);
              if (el) this.drawMeters(unit, el);
            }
          }
          const sign = sub === 0 || v < 0 ? '-' : '+';
          const changes = [];
          if (v || (!mount && !mp)) changes.push(`${kind} ${sign}${Math.abs(v)}`);
          if (mount) changes.push(`骑宠耐久力 ${sign}${mount}`);
          if (mp) changes.push(`气力 ${mp > 0 ? '+' : ''}${mp}`);
          this.log(`${this.name(tgt)} ${changes.join('，')}`);
        }
        i += 4;
        continue;
      }
      // 换宠物：BS|s主人|f0 收回；BS|s主人|f1|g造型|l等级|h血|名字|m最大血 派出
      if (p[i] === 'BS' && p[i + 1]?.[0] === 's') {
        const who = this.name(hex(p[i + 1].slice(1)));
        this.log(p[i + 2] === 'f1' ? `${who} 派出了 ${p[i + 6] ?? '宠物'}` : `${who} 收回了宠物`);
        continue;
      }
      // 异常状态：BM|r目标|状态号|…（毒、麻痹、睡眠、石化、酒醉、混乱…）
      if (p[i] === 'BM' && p[i + 1]?.[0] === 'r') {
        const st = ['', '中毒', '麻痹', '睡眠', '石化', '酒醉', '混乱', '虚弱', '剧毒', '障碍', '沉默'][hex(p[i + 2])] ?? `状态${p[i + 2]}`;
        this.log(`${this.name(hex(p[i + 1].slice(1)))} ${st ? '陷入' + st : '状态恢复'}`);
        continue;
      }
    }
  }

  // 将物件编号、护卫和溅射记录转成普通技能命中，复用反弹、护盾、吸收的日志。
  private logSkillHits(tag: string, parts: string[]) {
    if (!parts[0]?.startsWith('a')) return;
    const hits = ['B+', parts[0]];
    for (let i = 1; i < parts.length; i++) {
      if (!parts[i].startsWith('r')) continue;
      const flag = i + (tag === 'Bb' ? 2 : 1);
      if (!parts[flag]?.startsWith('f') || !parts[flag+1]?.startsWith('d')) continue;
      const guard = tag === 'Bb' && parts[flag+4]?.startsWith('g') ? parts[flag+4] : null;
      const target = parts[i];
      if (tag === 'Bd') {
        const name = this.name(hex(target.slice(1)));
        this.logHit([name], '剧毒发作', name, hex(parts[flag+1].slice(1)), true);
        return;
      }
      hits.push(target, guard ? 'f' + (hex(parts[flag].slice(1)) | 0x200).toString(16) : parts[flag], parts[flag+1]);
      if (guard) hits.push(guard);
    }
    if (hits.length > 2) this.logAttacks(hits.join('|') + '|FF|');
    const j = parts.find(x => x.startsWith('j'));
    if (j && tag === 'Bh') this.log(`${this.name(hex(parts[0].slice(1)))} 吸收了 ${hex(j.slice(1))} 点体力`);
    if (j && tag === 'Bp' && hits[2]) this.log(`${this.name(hex(hits[2].slice(1)))} 损失了 ${hex(j.slice(1))} 点气力`);
  }

  /** 攻击写进战斗记录（演出由 battle_movie.ts 放）：BH|a攻击者|r目标|f标志|d伤害|p宠物伤害|…|FF；
   *  远程武器 BB|a攻击者|w武器|r目标…、回力镖 BO|a攻击者|r目标… 一样记 */
  private logAttacks(line: string) {
    const p = line.split('|');
    for (let i = 0; i < p.length; i++) {
      const tag = p[i - 1];
      // 合击：BY|r目标|a出手|f|d|p|a出手|…|FF（battle_event.c BATTLE_Combo）
      if (tag === 'BY' && p[i][0] === 'r') {
        const tgt = hex(p[i].slice(1));
        // 反弹、吸收、护盾那一下不算进合计（照演出 startCombo），骑宠受的伤害也加上
        const who: string[] = []; let sum = 0, f = 0, dead = false;
        for (let j = i + 1; j < p.length && p[j] !== 'FF'; j++) {
          const k = p[j][0], v = hex(p[j].slice(1)) | 0;
          if (k === 'a') who.push(this.name(v));
          else if (k === 'f') { f = v; if (f & 1) dead = true; }
          else if ((k === 'd' || k === 'p') && !(f & 0x1c00)) sum += v;
        }
        this.logHit(who, '合击', this.name(tgt), sum, dead);
        continue;
      }
      if ((tag !== 'B+' && tag !== 'BH' && tag !== 'BB' && tag !== 'BO' && tag !== 'BI') || p[i][0] !== 'a') continue;
      const atk = hex(p[i].slice(1));
      const verb = tag === 'B+' ? '技能攻击' : tag === 'BH' ? '攻击' : tag === 'BI' ? '从地底冒出来攻击' : tag === 'BO' ? '用回力镖打' : ['射', '扔斧头打', '扔石头打', '扔鞭炮吓'][hex(p[i + 1]?.slice(1) ?? '0')] ?? '攻击';
      let last = atk;
      for (let j = i + (tag === 'BB' ? 2 : 1); j < p.length && p[j] !== 'FF' && p[j] !== tag; j++) {
        if (p[j][0] !== 'r') { if (/^[a-z]/.test(p[j])) continue; break; }   // p、g（属性强化带的技能号）这些跳过
        const original = hex(p[j].slice(1)), f = hex(p[j + 1]?.slice(1) ?? '0'), d = p[j + 2] ?? '';
        const guard = p[j + 3]?.startsWith('p') ? p[j + 4] : p[j + 3];
        const cover = (f & 0x200) && guard?.startsWith('g') ? hex(guard.slice(1)) : 255;
        const tgt = cover < 20 ? cover : original;
        if (tgt !== original) this.addEntry({ kind: 'text', text: `${this.name(tgt)} 护卫 ${this.name(original)}`, instant: true });
        // r目标|f标志|d伤害|p..；反击段是 r被反击者|f..|counter伤害|p..，出手的是上一段挨打的人（battle_event.c）
        if (d.startsWith('counter')) this.logHit([this.name(last)], '反击', this.name(tgt), hex(d.slice(7)), !!(f & 1));
        else {
          const n = hex(d.slice(1));
          // 标志位（oft/vg410.h）：反弹 1<<10 打回自己、吸收 1<<11 对方回血、护盾 1<<12 挡住
          const what = f & (1 << 10) ? `，被镜子反弹，自己受伤 ${n}` : f & (1 << 11) ? `，被吸收，对方回复 ${n}` : f & (1 << 12) ? '，被护盾挡住' : '';
          if (what) this.log(`${this.name(atk)} ${verb} ${this.name(tgt)}${what}`, `${this.name(atk)} ${verb}${what}`);
          // 标志位 1<<0 打倒（ATT_DEATH）、1<<5 躲开（ATT_DODGE）：打最后一下时服务端不再发 BC，倒下要从这里认
          else if (f & (1 << 5)) this.log(`${this.name(atk)} ${verb} ${this.name(tgt)}，被躲开了`, `${this.name(atk)} ${verb} ${this.name(tgt)}，没打中`);
          else this.logHit([this.name(atk)], verb, this.name(tgt), n, !!(f & 1));
        }
        last = tgt;
      }
    }
  }

  // ---------- 下指令 ----------
  private get myPetNo() { return this.actorNo + 5; }
  private petInBattle(): boolean {
    const u = this.units.get(this.myPetNo);
    return !!u && !(u.flags & BC_FLG_DEAD) && u.hp > 0;
  }

  /** 自动战斗（原版 AI_ChooseAction）：人和宠物各发一条，不出石板、不倒计时 */
  private runAi(playerOff: boolean) {
    const units = new Map<number, AiUnit>();
    for (const u of this.units.values()) units.set(u.no, { no: u.no, hp: u.hp, maxHp: u.maxHp, dead: !!(u.flags & BC_FLG_DEAD) || u.hp <= 0, flags: u.flags });
    const pet = this.s.battlePet;
    const me = this.units.get(this.actorNo);
    const plan = me && autoCatch.on ? planCatch(this.units, me, this.catchTeam(),
      this.catches ??= new CatchHistory(), msg => this.log(msg)) : undefined;
    const r = chooseAction({
      actorName: this.s.player.name,
      tactic: playerOff || plan?.blocked ? undefined : tacticCommand(this.s, this.actorNo, this.units.values(), this.actorMp, !!plan, plan && !plan.helper ? this.catches : undefined),
      myNo: this.actorNo, units,
      proSkills: battleKind.wild ? autoSkills(this.s) : this.s.proSkills, playerAtk: this.player.atk, petAtk: this.s.pets[pet]?.atk,
      playerMenuOff: playerOff, petMenuOff: !!(this.bpFlag & BP_PET_MENU_OFF),
      mp: this.actorMp, maxMp: this.player.maxMp ?? 100,
      items: this.s.items, magics: this.s.magics,
      petSkills: pet >= 0 ? this.s.petSkills[pet] ?? [] : [], hasBattlePet: pet >= 0 && this.petInBattle(),
      catching: !!plan, first: this.aiFirst && !plan,
    }, aiSetting());
    if (r.usedFirst) this.aiFirst = false;
    if (plan && me && r.player !== 'E') {
      const { target, press, sleep, helper, blocked } = plan;
      const id = X(target.no);
      r.pet = 'W|FF|FF';
      if (blocked) {
        this.log(blocked);
        idle.stop('');
        aiMode.set(false);
        this.onCatchBlocked(blocked);
        if (!playerOff) r.player = 'G';
      } else if (!playerOff && !r.safety) {
        if (sleep && !(this.bpFlag & BP_PET_MENU_OFF)) {
          const dst = sleep.target === 3 ? (this.actorNo < SIDE_OFFSET ? 21 : 20) : sleep.target === 4 ? 22 : target.no;
          r.player = 'G';
          r.pet = `W|${X(sleep.slot)}|${X(dst)}|FIX`;
        } else if (helper || plan.hold || press.has(me.no) || press.has(this.myPetNo)) {
          r.player = press.has(me.no) ? `H|${id}|FIX` : 'G';
          const normal = press.has(this.myPetNo) && !(this.bpFlag & BP_PET_MENU_OFF) &&
            this.s.petSkills[pet]?.find(k => k && k.field !== 2 && k.id === 1);
          if (normal) r.pet = `W|${X(normal.slot)}|${id}|FIX`;
        } else {
          r.player = `T|${id}|FIX`;
          autoCatch.noteTry(target.name, target.gfx, target.level);
        }
      }
    }
    if (r.player && (!playerOff || this.bpFlag & BP_PLAYER_MENU_OFF)) this.sendPick(r.player, plan?.target);
    if (this.needPet && r.pet !== null) this.sendPick(pet >= 0 && this.petInBattle() ? r.pet : 'W|FF|FF');
    for (const n of r.notes) this.log(n);
    this.phase = 'none'; this.pending = null;
    this.playerPickedLabel = '';
    this.stopCountdown();
    this.sub.replaceChildren();
  }

  private petIdentity(pet: number): string {
    const p = this.s.pets?.[pet];
    if (p) return `${p.petId ?? ''}|${p.name}|${p.freeName ?? ''}|${p.gfx}`;
    const u = this.units.get(this.myPetNo);
    return u ? `|${u.name}||${u.gfx}` : '';
  }

  private rememberPetPick(p: Pending) {
    const pet = this.s.battlePet;
    if (pet < 0 || p.arg == null) return;
    const sk = (this.s.petSkills?.[pet] ?? []).find((k) => k && k.slot === p.arg);
    if (!sk || sk.field === 2) return;
    const pick = { p: { ...p, target: sk.target, label: sk.name }, pet, petKey: this.petIdentity(pet), skillId: sk.id, skillName: sk.name };
    if (this.partner) this.picks.pet = pick; else this.lastPetPick = pick;
  }

  private carryPetPick(): Pending | null {
    const lp = this.partner ? this.picks.pet : this.lastPetPick;
    const pet = this.s.battlePet;
    if (!lp || pet < 0) return null;
    if (lp.pet !== pet || lp.petKey !== this.petIdentity(pet)) { if (this.partner) this.picks.pet = null; else this.lastPetPick = null; return null; }
    const sk = (this.s.petSkills?.[pet] ?? []).find((k) => k && k.slot === lp.p.arg);
    if (!sk || sk.field === 2 || (lp.skillId != null && sk.id !== lp.skillId) || sk.name !== lp.skillName) {
      if (this.partner) this.picks.pet = null; else this.lastPetPick = null;
      return null;
    }
    const next: Pending = { cmd: 'W', arg: sk.slot, target: sk.target, kind: 'skill', label: sk.name };
    return this.hasValidTarget(next) ? next : null;
  }

  private hasValidTarget(p: Pending): boolean {
    for (const u of this.units.values()) {
      const dead = !!(u.flags & BC_FLG_DEAD) || (u.hp != null && u.hp <= 0);
      if (p.kind === 'skill' && p.target === SKILL_DEATH) {
        if (dead && this.canTarget(p, u)) return true;
        continue;
      }
      if (!dead && this.canTarget(p, u)) return true;
    }
    return false;
  }

  private instantTargetNo(p: Pending): number | null {
    const t = p.target;
    const mine = this.actorNo < SIDE_OFFSET ? 20 : 21, theirs = this.actorNo < SIDE_OFFSET ? 21 : 20;
    if (t === T.MYSELF && p.kind !== 'plain') return p.cmd === 'W' ? this.myPetNo : this.actorNo;
    if (t === T.ALLMYSIDE) return mine;
    if (t === T.ALLOTHERSIDE) return theirs;
    if (t === T.ALL) return 22;
    if (p.kind === 'magic' && t === MAGIC_ALL_ROWS) return theirs;
    if (t === T.NONE) return this.actorNo;
    return null;
  }

  private playerCmdLabel(cmd: string): string {
    if (cmd.startsWith('H|')) return '攻击';
    if (cmd.startsWith('T|')) return '捕捉';
    if (cmd === 'G') return '防御';
    if (cmd === 'E') return '逃跑';
    if (cmd.startsWith('J|')) return '精灵';
    if (cmd.startsWith('P|')) return '职业技能';
    if (cmd.startsWith('I|')) return '道具';
    if (cmd.startsWith('S|')) return '宠物';
    return '';
  }

  private playerSelectedLabel(): string {
    if (this.phase === 'player') {
      if (this.pending) {
        if (this.pending.cmd === 'H') return '攻击';
        if (this.pending.cmd === 'T') return '捕捉';
        if (this.pending.cmd === 'J') return '精灵';
        if (this.pending.cmd === 'P') return '职业技能';
        if (this.pending.cmd === 'I') return '道具';
      }
      if (this.sub?.childElementCount > 0) {
        if (this.sub.classList?.contains('pfbattle')) return '职业技能';
        const kind = this.sub.dataset?.kind;
        if (kind === 'magic') return '精灵';
        if (kind === 'item') return '道具';
        if (kind === 'pet') return '宠物';
        const title = this.sub.querySelector?.('.title')?.textContent;
        if (title === '精灵') return '精灵';
        if (title === '道具') return '道具';
        if (title === '换宠物') return '宠物';
      }
      return '';
    }
    return this.playerPickedLabel ?? '';
  }

  /** 人下完指令（或这回合人不能动）后：有宠物在场就轮到宠物，否则这回合结束 */
  private enterPetPhase(capturing = false) {
    this.pending = null;
    if (!this.needPet) { this.phase = 'none'; return; }
    if (!this.petInBattle() || this.s.battlePet < 0) { this.sendPick('W|FF|FF'); this.phase = 'none'; return; }
    if ((this.partner?.flags ?? this.bpFlag) & BP_PET_MENU_OFF) { this.sendPick('W|FF|FF'); this.phase = 'none'; return; }
    if (this.petAuto && capturing) { this.sendPick('W|FF|FF'); this.phase = 'none'; return; }
    if (this.petAuto) { this.petAutoCommand(); return; }   // 自动战斗设定 → 其它功能 → 宠物自动
    this.phase = 'pet';
    this.pending = this.carryPetPick();
  }

  /** 这回合人一开始带上的指令：上回合选的（精灵要气够），没有就是攻击 */
  private carryPlayerPick(): Pending {
    const lp = this.partner ? this.picks.player : this.lastPlayerPick;
    if (lp && lp.kind === 'magic') {
      const m = this.s.magics.find((x) => x && x.slot === lp.arg);
      if (m && this.actorMp >= m.mp && m.name === lp.label) return lp;
    } else if (lp && (lp.cmd !== 'T' || !fullForCatch(this.s))) return lp;
    return { cmd: 'H', target: T.OTHER, kind: 'plain', label: '攻击' };
  }

  private petAutoCommand() {
    const skills = this.s.petSkills[this.s.battlePet] ?? [];
    const target = this.firstEnemy();
    this.sendPick(petCommand(skills, this.actorNo, this.units.values(), target?.no ?? -1, false, undefined, this.s.player.name));
    this.phase = 'none';
  }

  private firstEnemy() {
    const enemySide = this.actorNo < SIDE_OFFSET ? 1 : 0;
    return [...this.units.values()].find((u) => (u.no >= SIDE_OFFSET ? 1 : 0) === enemySide && !(u.flags & BC_FLG_DEAD));
  }

  /** 发出这一阶段的指令，然后进入下一阶段 */
  private commit(cmd: string) {
    if (this.phase === 'player') {
      this.playerPickedLabel = this.playerCmdLabel(cmd);
      this.sendPick(cmd);
      this.enterPetPhase(cmd.startsWith('T|'));
    } else if (this.phase === 'pet') {
      this.sendPick(cmd);
      this.phase = 'none';
      this.pending = null;
    } else {
      this.pending = null;
    }
    this.sub.replaceChildren();
    if (this.phase === 'none') this.advanceTeam();
    this.render();
  }

  /** 选了需要目标的指令：要点人的进入选目标状态，不用点人的（全体、自己）直接发 */
  private choose(p: Pending) {
    if (this.phase === 'pet' && p.cmd === 'W') this.rememberPetPick(p);
    const arg = p.arg != null ? `|${X(p.arg)}` : '';
    const instant = this.instantTargetNo(p);
    if (instant != null) return this.commit(`${p.cmd}${arg}|${X(instant)}`);
    if (p.kind !== 'item' && this.phase === 'player') {
      if (this.partner) this.picks.player = p; else this.lastPlayerPick = p;
    }
    this.pending = p;
    this.sub.replaceChildren();
    this.render();
  }

  /** 点了一个单位：按等着的那条指令的规则换算成目标编号 */
  private clickUnit(u: BattleUnit) {
    const p = this.pending;
    if (!p || this.phase === 'none') return;
    if (p.cmd === 'T' && fullForCatch(this.s)) return showBottomLine('宠物栏已满，请先腾出空位');
    if (p.cmd === 'T' && (u.flags & BC_NO_CAPTURE)) {
      showBottomLine(`这只${u.name}不可捕捉`);
      return;
    }
    if (!this.canTarget(p, u)) return;
    const arg = p.arg != null ? `|${X(p.arg)}` : '';
    const rowOf = (n: number) => (n < 5 ? 26 : n < 10 ? 25 : n < 15 ? 23 : 24);   // 原版：20+6/5/3/4
    const instant = this.instantTargetNo(p);
    let tgt = instant ?? u.no;
    if (instant == null) {
      if (p.kind === 'magic' && p.target === MAGIC_WHOLESIDE) tgt = u.no < SIDE_OFFSET ? 20 : 21;
      else if ((p.kind === 'magic' && p.target === MAGIC_ONE_ROW) || (p.kind === 'skill' && (p.target === SKILL_ONE_ROW || p.target === SKILL_ROW_ALL))) tgt = rowOf(u.no);
    }
    this.commit(`${p.cmd}${arg}|${X(tgt)}`);
  }

  /** 这个单位能不能当这条指令的目标（只用来高亮和挡掉明显不对的点击，最终由服务端判） */
  private canTarget(p: Pending, u: BattleUnit): boolean {
    const enemy = (u.no >= SIDE_OFFSET) !== (this.actorNo >= SIDE_OFFSET);
    if (p.kind === 'skill' && p.target === SKILL_DEATH) return !enemy && (!!(u.flags & BC_FLG_DEAD) || u.hp <= 0);
    const dead = !!(u.flags & BC_FLG_DEAD) || u.hp <= 0;
    if (p.revive) return !enemy && dead && u.no !== this.actorNo;
    if (dead && !(p.kind === 'skill' && p.target === SKILL_DEATH)) return false;
    const self = p.cmd === 'W' ? this.myPetNo : this.actorNo;
    if (p.kind === 'item' && p.label === '神圣驱魔咒语') return this.isSardon(u);
    if (p.cmd === 'T') return enemy && !fullForCatch(this.s) && !(u.flags & BC_NO_CAPTURE);
    if (p.target === T.MYSELF && p.kind !== 'plain') return u.no === self;
    if (p.target === T.ALLMYSIDE) return !enemy;
    if (p.target === T.ALLOTHERSIDE) return enemy;
    if (p.target === T.NONE) return u.no === self;
    if (p.kind === 'magic' && (p.target === MAGIC_SINGLE || p.target === MAGIC_ONE_ROW)) return enemy;
    if (p.target === T.OTHER_NOT_ME) return u.no !== self;
    if (p.target === T.NOT_ME_AND_PET) return u.no !== this.actorNo && u.no !== this.myPetNo;
    if (p.kind === 'skill' && p.target === SKILL_ROW_ALL) return !enemy;
    return true;
  }

  private pickAttack() {
    if (this.phase === 'player') this.choose({ cmd: 'H', target: T.OTHER, kind: 'plain', label: '攻击' });
  }

  // ---------- 子菜单：精灵、道具、宠物、宠物技能 ----------
  /** 子菜单（没有原版图时的后备）：石框小窗列一排按钮。skill=true 时下面多一块写指着那条的说明。
   *  有原版图时精灵、宠物技能、道具、换宠物各走自己的窗（magicWin、wazaWin、itemWin、petWin），26389 只给职业技能用 */
  private menu(title: string, rows: { label: string; note?: string; disabled?: boolean; fn: () => void }[], skill = false, memo = '') {
    this.pending = null;
    const box = this.sub;
    box.replaceChildren();
    box.className = 'submenu'; delete box.dataset.kind;
    box.classList.toggle('skillwin', skill);
    const h = document.createElement('div'); h.className = 'title'; h.textContent = title; box.appendChild(h);
    if (memo) { const m = document.createElement('div'); m.className = 'memo'; m.textContent = memo; box.appendChild(m); }
    const list = document.createElement('div'); list.className = 'sk-list'; box.appendChild(list);
    const desc = document.createElement('div'); desc.className = 'sk-desc';
    if (!rows.length) { const e = document.createElement('div'); e.className = 'empty'; e.textContent = '（没有可用的）'; list.appendChild(e); }
    for (const r of rows) {
      const b = document.createElement('button');
      b.className = 'noskin sk-row';   // 技能名、道具名是活的字，不配图
      b.textContent = r.label;
      if (r.note) b.title = r.note;
      b.disabled = !!r.disabled;
      b.onclick = r.fn;
      b.onpointerenter = () => { desc.textContent = r.note ?? ''; };
      list.appendChild(b);
    }
    if (skill) box.appendChild(desc);
    const close = document.createElement('button'); close.className = 'close'; close.textContent = '返回';
    close.onclick = () => { box.replaceChildren(); this.render(); };
    box.appendChild(close);
    this.render();
  }

  private magicMenu() {
    if (document.documentElement.classList.contains('skin') && meta(26068)) return this.magicWin();
    const list = this.s.magics.filter((m): m is NonNullable<typeof m> => !!m && m.field !== 2);
    this.menu('精灵', list.map((m) => ({
      label: `${m.name}（气 ${m.mp}）`, note: m.memo, disabled: this.actorMp < m.mp,
      fn: () => this.choose({ cmd: 'J', arg: m.slot, target: m.target, kind: 'magic', label: m.name, revive: isReviveMagic(m) }),
    })), true, `现在的气 ${this.actorMp}`);
  }

  private battleFloor = 0;
  private chooseItem(it: Item) {
    if (this.phase !== 'player' || this.s.items[it.slot] !== it) return;
    if (it.field === 2) return showBottomLine('这个只能在地图上用');
    if (!this.player.transmigration && (this.player.level ?? 0) < it.level) return showBottomLine(`要 ${it.level} 级才能用`);
    // 两场敌人都叫萨登，只有第二场的模板 963 能被咒语驱散。错用也会消耗。
    if (it.name === '神圣驱魔咒语' && (this.battleFloor !== 60312 ||
        ![...this.units.values()].some(u => this.isSardon(u)))) {
      return showBottomLine('神圣驱魔咒语只能在第二次进入伊塔工作室时对萨登使用');
    }
    this.choose({ cmd: 'I', arg: it.slot, target: it.target % 100, kind: 'item', label: it.name });
  }

  private isSardon(u: BattleUnit) {
    return u.name === '萨登' && (u.no >= SIDE_OFFSET) !== (this.actorNo >= SIDE_OFFSET) && !(u.flags & BC_FLG_DEAD);
  }

  private itemMenu() {
    if (document.documentElement.classList.contains('skin') && meta(26061)) return this.itemWin();
    const items = this.s.items.filter((it, slot): it is NonNullable<typeof it> => !!it && slot >= 9 && (it.field === 0 || it.field === 1));
    this.menu('道具', items.map((it) => ({
      label: it.name + (it.pile > 1 ? ` ×${it.pile}` : ''), note: it.memo,
      fn: () => this.chooseItem(it),
    })));
  }

  /** 原版战斗道具窗（battle_menu.cpp BattleButtonItem）：26061 底图 + 26072「ITEM」木牌，在画面右边 (W-280, 160)。
   *  背包 5×3 一页（InitItem2：格子中心 x 32+51 列、y 41+48 行），指着写名字（16,173）和说明（16,199 起一行 24、28 字），
   *  单击选择，需要目标的道具再点战场单位，下面「關閉」 */
  private itemPage = 0;
  private itemWin() {
    this.pending = null;
    const box = this.sub;
    box.replaceChildren();
    box.className = 'submenu bwin'; box.dataset.kind = 'item';
    const k = kit(box);
    k.pic(26072, 0, -21);
    const items = this.s.items, lv = this.player.level ?? this.s.player.level ?? 0;
    const pages = Math.max(1, Math.min(3, Math.ceil(Math.max(items.length - 9, 15) / 15)));
    if (this.itemPage >= pages) this.itemPage = 0;
    const info = document.createElement('div'); info.className = 'bw-info'; box.append(info);
    const show = (it: (typeof items)[number] | null) => {
      info.replaceChildren();
      if (!it) return;
      const ik = kit(info);
      ik.txt(it.name, 16, 173, 240, 'left', !Number((this.s.player as Record<string, unknown>).transmigration ?? 0) && lv < it.level ? FONT_PAL[6] : FONT_PAL[0]);
      const memo = it.memo ?? '';
      for (let i = 0, n = 0; i < memo.length && n < 3; i += 28, n++) ik.txt(memo.slice(i, i + 28), 16, 199 + n * 24, 240, 'left');
    };
    for (let n = 0; n < 15; n++) {
      const slot = 9 + this.itemPage * 15 + n, it = items[slot];
      if (!it) continue;
      const cx = 32 + (n % 5) * 51, cy = 41 + Math.floor(n / 5) * 48;
      k.sprite(it.gfx, cx, cy);
      const c = k.pos(document.createElement('div'), cx - 24, cy - 24, 49, 47);
      c.className = 'sk-cell'; c.dataset.slot = String(slot); c.title = it.name;
      if (it.pile > 1) c.append(k.pos(Object.assign(document.createElement('span'), { className: 'sv pile', textContent: String(it.pile) }), 34, 18, 20));
      c.onpointerenter = () => show(it);
      c.onpointerleave = () => show(null);
      c.onclick = () => this.chooseItem(it);
      box.append(c);
    }
    if (pages > 1) for (let i = 0; i < pages; i++) {
      const t = k.pos(document.createElement('button'), -18, 10 + i * 50, 18, 44);
      t.className = 'sk-page noskin' + (i === this.itemPage ? ' on' : ''); t.textContent = String(i + 1);
      t.onclick = () => { this.itemPage = i; this.itemWin(); };
      box.append(t);
    }
    k.btn(26042, null, 96, 255, '关闭', '关闭道具窗', () => { box.replaceChildren(); box.className = 'submenu'; this.render(); });
    this.render();
  }

  private petSwitchMenu() {
    if (document.documentElement.classList.contains('skin') && meta(26040)) return this.petWin();
    const rows: { label: string; disabled?: boolean; fn: () => void }[] = [];
    this.s.pets.forEach((p, no) => {
      if (!p) return;
      const out = this.s.battlePet === no;
      rows.push({ label: `${petLabel(p)} Lv${p.level} 血${p.hp}/${p.maxHp}${out ? '（在场）' : ''}`, disabled: out || p.hp <= 0, fn: () => this.commit(`S|${no}`) });
    });
    if (this.s.battlePet >= 0) rows.push({ label: '收回宠物', fn: () => this.commit('S|-1') });
    this.menu('换宠物', rows);
  }

  /** 原版换宠物窗（BattleButtonPet）：26040 底图（PET CHANGE，三格），只列“参战”的宠物（原版 pc.selectPetNo：等待或出战中），
   *  名字居中、青字，在场的黄字、倒下的红字，点名字换上；右上属性小图标；下面「收回」「關閉」 */
  private petWin() {
    this.pending = null;
    const box = this.sub;
    box.replaceChildren();
    box.className = 'submenu bwin'; box.dataset.kind = 'pet';
    const k = kit(box);
    const s = this.s;
    const list = s.pets.map((p, no) => ({ p, no })).filter(({ p, no }) => p && (no === s.battlePet || s.petState[no] === 1));
    list.slice(0, 3).forEach(({ p, no }, i) => {
      const pet = p!;
      const y = 38 + i * 87;
      const color = no === s.battlePet ? FONT_PAL[4] : pet.hp <= 0 ? FONT_PAL[6] : FONT_PAL[1];
      const nm = k.txt(petLabel(pet), 16, y, 128, 'center', color);
      nm.classList.add('link'); nm.dataset.no = String(no);
      nm.onclick = () => { if (pet.hp > 0 && no !== s.battlePet) this.commit(`S|${no}`); else showBottomLine(pet.hp <= 0 ? '这只倒下了' : '已经在场上了'); };
      // 地水火风：有的属性按顺序最多画两个，大于 50 用大图标（中心 213/229, y+8）
      petElements(pet).forEach((g, j) => { const m = meta(g) ?? { w: 16, h: 16 }; k.pic(g, 213 + j * 16 - m.w / 2, y + 8 - m.h / 2); });
      // 原版是等宽字 "%3d"/"%4d"，这里右对齐到底图上各条横线的右端（Lv 74、耐 162、/ 216、忠誠度 104）
      k.txt(pet.level, 40, y + 26, 34, 'right', color);
      k.txt(pet.hp, 122, y + 26, 40, 'right', color);   // 右端 162，别压到底图上的“/”
      k.txt(pet.maxHp, 176, y + 26, 40, 'right', color);
      k.txt(pet.ai ?? '', 70, y + 51, 34, 'right', color);
    });
    const close = () => { box.replaceChildren(); box.className = 'submenu'; this.render(); };
    if (!list.length) {
      k.txt('没有参战的宠物', 27, 38, 200, 'left');
      k.btn(26042, null, 88, 292, '关闭', '关闭换宠物窗', close);
    } else if (s.battlePet >= 0) {
      k.btn(26041, null, 29, 292, '收回宠物', '把在场的宠物收回来', () => this.commit('S|-1'));
      k.btn(26042, null, 146, 292, '关闭', '关闭换宠物窗', close);
    } else k.btn(26042, null, 88, 292, '关闭', '关闭换宠物窗', close);
    this.render();
  }

  /** 职业技能（原版 BattleButtonPPLSKILL）：26389 选技能窗，三页图标；选了按技能的目标种类（和宠物技能同一套）去点人，发 P|技能格|目标 */
  private proSkillMenu() {
    if (!this.prof) return;
    if (this.sub.classList.contains('pfbattle') && this.sub.childElementCount) { this.sub.replaceChildren(); this.render(); return; }   // 再按一次钮就收起来
    if (!this.s.prof.cls) { showBottomLine('你尚未就职。'); return; }
    this.pending = null;
    const me = this.units.get(this.actorNo);
    this.prof.battleWindow(this.sub, this.actorMp, me?.hp ?? 0,
      (k) => this.choose({ cmd: 'P', arg: k.slot, target: k.target, kind: 'skill', label: k.name }),
      () => { this.sub.replaceChildren(); this.render(); }, this.s);
    this.render();
  }

  /** 原版咒术窗（battle_menu.cpp BattleButtonJujutsu）：窗 (W-280, 140, 271, 281)，26068 贴在窗中心往下 4，
   *  所以底图左上角在窗的 (-1, -8)，下面坐标都是底图里的（= 原版窗坐标 +1, +8）。
   *  五个精灵名字 (30, 35) 起一行 28，在 28 个半角宽里居中：白字，气不够红字，只能在地图上用的灰字；
   *  指着的那个：右边「消耗氣力」后写 "耗气/现在的气" (155, 183)，说明 (74, 208) 起一行 24、22 字一行，
   *  左边方框里画那件装备的道具图 (37, 220)；点名字去选目标（发的指令和原来一样 J|格|目标）；「關閉」在窗中心 y+272 */
  private magicWin() {
    this.pending = null;
    const box = this.sub;
    box.replaceChildren();
    box.className = 'submenu bwin'; box.dataset.kind = 'magic';
    const k = kit(box);
    const X = 1, Y = 8;   // 原版窗坐标 → 底图坐标
    const mp = this.actorMp;
    const info = document.createElement('div'); info.className = 'bw-info'; box.append(info);
    const show = (m: NonNullable<(typeof this.s.magics)[number]> | null) => {
      info.replaceChildren();
      if (!m) return;
      const ik = kit(info);
      ik.txt(`${String(m.mp).padStart(2)}/${String(mp).padStart(2)}`, 155 + X, 183 + Y, 60, 'left');
      const memo = m.memo ?? '';
      for (let i = 0, n = 0; i < memo.length && n < 3; i += 22, n++) ik.txt(memo.slice(i, i + 22), 74 + X, 208 + Y + n * 24, 190, 'left');
      const it = this.s.items[m.slot];
      if (it) ik.sprite(it.gfx, 37 + X, 220 + Y);
    };
    const list = this.s.magics.filter((m): m is NonNullable<typeof m> => !!m).slice(0, 5);
    list.forEach((m, i) => {
      const map = m.field === 2, low = m.mp > mp;
      const t = k.txt(m.name, 30 + X, 35 + Y + i * 28, 28 * 7, 'center', map ? FONT_PAL[7] : low ? FONT_PAL[6] : FONT_PAL[0]);
      t.classList.add('link'); t.dataset.slot = String(m.slot);
      t.onpointerenter = () => show(m);
      t.onpointerleave = () => show(null);
      t.onclick = () => {
        if (map || low) { this.onSeNo(220); return; }   // 原版只放错误音
        this.choose({ cmd: 'J', arg: m.slot, target: m.target, kind: 'magic', label: m.name, revive: isReviveMagic(m) });
      };
    });
    if (!list.length) k.txt('没有咒术', 30 + X, 35 + Y, 200, 'left');
    k.btn(26042, null, 96, 272, '关闭', '关闭咒术窗', () => { box.replaceChildren(); box.className = 'submenu'; this.render(); });
    this.render();
  }

  /** 原版宠物技能窗（BattleButtonWaza）：窗 (364, 92, 272, 348)，26130 正好铺满窗，技能条 26131+i 画到宠物的技能格数。
   *  宠物名 (12, 32) 在 16 个半角宽里居中；技能名一格一行 (15 + 7 个空格, 58 + 25×格)（和宠物窗技能页同一套，取 57/59），
   *  能在战斗用的白字、只能在地图上用的灰字；指着的那条在 (32, 252) 起写说明，一行 20、24 字一行；
   *  点名字去选目标（发的指令和原来一样 W|格|目标）；「關閉」在窗中心 y+330 */
  private wazaWin() {
    this.pending = null;
    const box = this.sub;
    box.replaceChildren();
    box.className = 'submenu bwin'; box.dataset.kind = 'waza';
    const k = kit(box);
    const no = this.s.battlePet, pet = this.s.pets[no];
    const wm = meta(26130) ?? { ox: -136, oy: -174 };
    for (let i = 0; i < (pet?.maxSkill || 7) && i < 7; i++) { const m = meta(26131 + i); if (m) k.pic(26131 + i, -wm.ox + m.ox, -wm.oy + m.oy); }
    if (pet) k.txt(petLabel(pet), 12, 32, 16 * 7, 'center');
    const info = document.createElement('div'); info.className = 'bw-info'; box.append(info);
    const show = (memo: string) => {
      info.replaceChildren();
      const ik = kit(info);
      for (let i = 0, n = 0; i < memo.length && n < 3; i += 24, n++) ik.txt(memo.slice(i, i + 24), 32, 252 + n * 20, 230, 'left');
    };
    for (const sk of this.s.petSkills[no] ?? []) {
      if (!sk) continue;
      const map = sk.field === 2;
      const t = k.txt(sk.name, 57, 59 + sk.slot * 25, 190, 'left', map ? FONT_PAL[7] : FONT_PAL[0]);
      t.classList.add('link'); t.dataset.slot = String(sk.slot);
      t.onpointerenter = () => show(sk.memo ?? '');
      t.onpointerleave = () => show('');
      t.onclick = () => {
        if (map) { this.onSeNo(220); return; }   // 原版只放错误音
        this.choose({ cmd: 'W', arg: sk.slot, target: sk.target, kind: 'skill', label: sk.name });
      };
    }
    k.btn(26042, null, 96, 322, '关闭', '关闭宠物技能窗', () => { box.replaceChildren(); box.className = 'submenu'; this.render(); });
    this.render();
  }

  private petSkillMenu() {
    if (document.documentElement.classList.contains('skin') && meta(26130)) return this.wazaWin();
    const skills = (this.s.petSkills[this.s.battlePet] ?? []).filter((k) => k.field !== 2);
    this.menu('宠物技能', skills.map((k) => ({
      label: k.name, note: k.memo,
      fn: () => this.choose({ cmd: 'W', arg: k.slot, target: k.target, kind: 'skill', label: k.name }),
    })), true, this.s.pets[this.s.battlePet]?.freeName || this.s.pets[this.s.battlePet]?.name || '');
  }

  private checkEnd() {
    if (this.ending || this.units.size === 0) return;
    const alive = (side: 0 | 1) => [...this.units.values()].some((u) => (u.no >= SIDE_OFFSET ? 1 : 0) === side && !(u.flags & BC_FLG_DEAD));
    const mySide = this.myNo >= SIDE_OFFSET ? 1 : 0;
    if (!alive((1 - mySide) as 0 | 1)) { this.log('胜利！'); this.onSound('win'); this.finish(); }
    else if (!alive(mySide as 0 | 1)) { this.log('全军覆没…'); this.onSound('lose'); this.finish(); }
  }

  /** 服务端已经把人移出战斗（没有发正常的结束消息）：直接收场。人物倒下时服务端就是这样判负的 */
  leftByServer() {
    if (!this.active || this.ending) return;
    // 服务端判完就把人放回地图，演出可能还没放完：排在后面，等演完再收场（原版演完才退场）
    if (this.stage.playing || this.queue.length) { this.queue.push('__LEFT__'); return; }
    // 逃跑成功时服务端先把人放回地图（XYD），逃跑那段演出后脚才到：等半秒，有演出就先演完再收场
    if (!this.leftReady) {
      if (!this.leftWait) { this.leftWait = true; const id = this.battleId; setTimeout(() => { if (id !== this.battleId) return; this.leftWait = false; this.leftReady = true; this.leftByServer(); }, 500); }
      return;
    }
    const me = this.units.get(this.myNo);
    this.log(me && (me.flags & BC_FLG_DEAD || me.hp <= 0) ? '人物倒下，战斗失败' : '战斗结束');
    this.finish();
  }

  private finish() {
    if (this.ending) return;
    this.partner = undefined;
    this.ending = true; this.phase = 'none'; this.pending = null;
    this.playerPickedLabel = '';
    this.releaseIntroHold();
    this.stopCountdown();
    this.sub.replaceChildren();
    this.render();
    // 原版 BATTLE_SUBPROC_OUT_PRODUCE：音乐淡出，最后一个画面切成四块往四个角滑出去（Produce4Way(0)，每帧 4 像素，90 帧），滑完回地图
    this.onSound('bgmFade');
    const id = this.battleId;
    void this.outProduce().then(() => {
      if (id !== this.battleId) return;
      this.active = false;
      if (this.animRaf !== null) cancelAnimationFrame(this.animRaf);
      this.animRaf = null;
      this.root.hidden = true;
      this.hoverNo = -1;
      showBottomLine('');
      this.onEnd();
      this.showResult();
    });
  }

  /** 收场的四块滑出：把战斗画面复制成四份，各留一个角，往外斜着滑；底下是黑的 */
  private outProduce(): Promise<void> {
    if (document.hidden) return Promise.resolve();
    const root = this.root, host = root.parentElement;
    if (!host) return Promise.resolve();
    const back = document.createElement('div');
    back.className = 'bout';
    host.append(back);
    const srcCanvas = [...root.querySelectorAll('canvas')];
    const clip = ['inset(0 50% 50% 0)', 'inset(0 0 50% 50%)', 'inset(50% 50% 0 0)', 'inset(50% 0 0 50%)'];
    const dir = [[-1, -1], [1, -1], [-1, 1], [1, 1]];
    const pieces = clip.map((cp, i) => {
      const c = root.cloneNode(true) as HTMLElement;
      c.querySelectorAll('canvas').forEach((cv, k) => { const s = srcCanvas[k]; if (s && !s.hidden && s.style.visibility !== 'hidden' && s.width) cv.getContext('2d')?.drawImage(s, 0, 0); });
      c.style.clipPath = cp; c.style.pointerEvents = 'none';
      host.append(c);
      return c.animate([{ transform: 'none' }, { transform: `translate(${dir[i][0] * 360 * U}px, ${dir[i][1] * 360 * U}px)` }], { duration: battleSpeed.ms(90), easing: 'linear', fill: 'forwards' });   // 原版 Produce4Way 90 帧
    });
    root.style.visibility = 'hidden';
    const skip = () => pieces.forEach(a => a.finish());
    const guard = setTimeout(skip, Math.max(1500, Math.ceil(battleSpeed.ms(120) + 500)));
    document.addEventListener('visibilitychange', skip);
    return Promise.all(pieces.map((a) => a.finished.catch(() => {}))).then(() => {
      clearTimeout(guard);
      document.removeEventListener('visibilitychange', skip);
      pieces.forEach((a) => (a.effect as KeyframeEffect).target?.remove());
      back.remove();
      root.style.visibility = '';
    });
  }

  /** 结算卡片：经验（人和宠物）、升级、石币变化、捡到的道具。点一下、自己走路或到时间就消失：
   *  12-11 老板嫌停太久，改成 1 倍 3 秒、按战斗速度同比缩短（默认 2 倍 1.5 秒，最短 1 秒）；升级、抓到宠物停两倍 */
  showResult() {
    if (this.active && !this.ending) return;
    const r = this.lastResult;
    const goldNow = this.player.gold ?? 0;
    const gold = goldNow - this.goldAtStart;
    const rows: string[] = [];
    for (const g of r?.gains ?? []) {
      const who = g.pet === -2 ? (this.player.name ?? '人物') : (this.s.pets[g.pet]?.freeName || this.s.pets[g.pet]?.name || `宠物${g.pet + 1}`);
      if (g.exp > 0 || g.levelUp) rows.push(`${who}　经验 +${g.exp}${g.levelUp ? '\u0001' : ''}`);
    }
    for (const cg of this.companionGains) {
      if (cg.exp > 0 || cg.levelUp) {
        rows.push(`${cg.name}　经验 +${cg.exp}${cg.levelUp ? `（升到 Lv.${cg.level}）\u0001` : ''}`);
      }
    }
    if (gold) rows.push(`石币 ${gold > 0 ? '+' : ''}${gold}`);
    if (r?.items.length) rows.push(`得到：${r.items.join('、')}`);
    const newPets = this.s.pets.filter((p) => p).length - this.petsAtStart;
    if (newPets > 0) rows.push(`抓到宠物 ${newPets} 只！`);
    if (!rows.length) return;
    const big = newPets > 0 || (r?.gains ?? []).some((g) => g.levelUp) || this.companionGains.some((g) => g.levelUp);
    this.resultBox.replaceChildren();
    const h = document.createElement('b'); h.textContent = '战斗结算'; this.resultBox.appendChild(h);
    for (const t of rows) {
      const d = document.createElement('div'); d.textContent = t.replace('\u0001', '');
      // 升级的那行后面照原版写黄字 LvUp!（menu.cpp 结算窗 FONT_PAL_YELLOW）
      if (t.endsWith('\u0001')) { const u = document.createElement('b'); u.className = 'lvup'; u.textContent = '　LvUp!'; d.appendChild(u); }
      this.resultBox.appendChild(d);
    }
    this.resultBox.hidden = false;
    // 原版 menu.cpp 结算窗打开时：有人（自己或宠物）升级放 211，没有就放开窗的 202（同一份结算只放一次）
    if (r && r !== this.resultSounded) { this.resultSounded = r; this.onSound(r.gains.some((g) => g.levelUp) ? 'levelup' : 'open'); }
    clearTimeout(this.resultTimer);
    this.resultTimer = window.setTimeout(() => { this.resultBox.hidden = true; }, Math.max(1000, 3000 / battleSpeed.value) * (big ? 2 : 1));
  }
  private resultTimer = 0;
  private resultSounded: BattleResult | null = null;
  /** 取消选目标或收起战斗子菜单，不向服务器发送指令。 */
  get commandOpen() { return this.active && (!!this.pending || this.sub.childElementCount > 0); }
  closeCommand() {
    this.pending = null;
    this.sub.replaceChildren();
    this.sub.className = 'submenu';
    this.render();
  }

  /** 收起结算卡片（玩家自己走路时） */
  get resultOpen() { return !this.resultBox.hidden; }
  hideResult() { this.resultBox.hidden = true; clearTimeout(this.resultTimer); }

  /** 记一行战斗文字：战报里一行（上色），横幅上并进这一回合那行 */
  log(t: string, short?: string) { this.addEntry({ kind: 'text', text: t, short }); }
  /** 攻击类：谁 怎么打 谁 多少伤害（横幅上同一目标同一种打法的合并成“甲、乙 攻击 丙 39、41”） */
  private logHit(atks: string[], verb: string, tgt: string, dmg: number, down = false) {
    if (down) this.downLogged.add(tgt);
    this.addEntry({ kind: 'hit', atks, verb, tgt, dmgs: [dmg], down });
  }
  /** 这一场已经在攻击那条里写过“倒下”的（BC 再报倒下就不重复写） */
  private downLogged = new Set<string>();

  private addEntry(e: BannerItem) {
    // 战报：一条一行，不合并
    const d = document.createElement('div');
    this.paint(d, e);
    this.logBox.appendChild(d);
    if (!this.logBox.hidden) this.logBox.scrollTop = this.logBox.scrollHeight;
    // 名称和没有独立动画的动作保留三秒，避免被同一拍的伤害挤掉。
    const now = performance.now();
    if (this.turn !== this.bTurn || now - this.bLast > 3000) {
      this.bItems = []; this.bTurn = this.turn;
    }
    this.bLast = now;
    if (!this.bLine) {
      this.bLine = document.createElement('div');
      this.bLine.className = 'bline';
      this.banner.append(this.bLine);
    }
    const line = this.bLine;
    line.classList.remove('out');
    clearTimeout(this.bHide);
    this.bHide = window.setTimeout(() => line.classList.add('out'), 4000);
    if (e.kind === 'text' && e.instant) {
      this.bItems = [];
      let row = line.querySelector<HTMLElement>('.instant');
      if (!row) {
        row = document.createElement('span');
        row.className = 'spell instant';
        line.append(row);
        window.setTimeout(() => row?.remove(), 3000);
      }
      if (row.textContent) row.append('、');
      this.paint(row, e);
      return;
    }
    line.querySelector('.event')?.remove();
    if (e.kind === 'text' && e.spell) {
      this.bItems = [];
      const row = document.createElement('span');
      row.className = 'spell';
      row.append((e.short ?? e.text).slice(0, -e.spell.length));
      const name = document.createElement('span');
      name.className = 'good'; name.textContent = e.spell;
      row.append(name);
      const casts = line.querySelectorAll('.spell:not(.instant)');
      if (casts.length >= 2) casts[0].remove();
      line.append(row);
      window.setTimeout(() => row.remove(), 3000);
      return;
    }
    const last = this.bItems[this.bItems.length - 1];
    const downOf = e.kind === 'text' ? /^(.+) 倒下了$/.exec(e.text)?.[1] : undefined;
    if (downOf && last?.kind === 'hit' && last.tgt === downOf) last.down = true;
    else if (e.kind === 'hit' && last?.kind === 'hit' && !last.down && last.tgt === e.tgt && last.verb === e.verb && e.verb !== '合击') {
      for (const a of e.atks) if (!last.atks.includes(a)) last.atks.push(a);
      last.dmgs.push(...e.dmgs);
    } else this.bItems.push(e.kind === 'hit' ? { ...e, atks: [...e.atks], dmgs: [...e.dmgs] } : e);
    const event = document.createElement('span');
    event.className = 'event';
    this.paint(event, this.bItems[this.bItems.length - 1], true);
    line.append(event);
  }

  /** 名字按哪边上色、数字醒目、倒下/成功/胜利这类强调 */
  /** brief：上方横幅用的短句（12-11 老板：只写谁做了什么、造成什么，不写对谁，不然太长）；战报记录里照写全 */
  private paint(host: HTMLElement, e: BannerItem, brief = false) {
    const side = new Map<string, string>();
    for (const u of this.units.values()) side.set(u.name, (u.no >= SIDE_OFFSET) === (this.myNo >= SIDE_OFFSET) ? 'me' : 'foe');
    const span = (t: string, c: string) => { const x = document.createElement('span'); x.className = c; x.textContent = t; return x; };
    const names = (list: string[]) => list.flatMap((n, k) => (k ? [document.createTextNode('、'), span(n, side.get(n) ?? 'me')] : [span(n, side.get(n) ?? 'me')]));
    if (e.kind === 'hit') {
      // 12-16 老板：横幅不写对谁，敌人打过来时看不出谁挨打 → 敌方出手的写上打的是我方谁；我方出手的照旧不写
      const foeHit = brief && e.atks.length > 0 && side.get(e.atks[0]) === 'foe' && side.get(e.tgt) === 'me';
      // 12-16 老板：敌方打过来就写「谁 攻击 谁，受伤 多少」，0 写「没受伤」
      if (foeHit) {
        const total = e.dmgs.reduce((s, d) => s + (Number(d) || 0), 0);
        host.append(...names(e.atks), ` ${e.verb} `, span(e.tgt, 'me'), total > 0 ? '，受伤 ' : '，没受伤');
        if (total > 0) host.append(span(String(total), 'dmg'));
      }
      else if (brief) host.append(...names(e.atks), ` ${e.verb} `, span(e.dmgs.join('、'), 'dmg'));
      else host.append(...names(e.atks), ` ${e.verb} `, span(e.tgt, side.get(e.tgt) ?? 'foe'), ' ', span(e.dmgs.join('、'), 'dmg'));
      if (e.down) host.append('，', span('倒下', 'bad'));
      return;
    }
    // 普通一行：认出名字、数字、关键字上色
    const text = brief && e.short ? e.short : e.text;
    const keys = [...side.keys()].filter((n) => n).sort((a, b) => b.length - a.length).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const re = new RegExp(`(${[...keys, '倒下了', '倒下', '全军覆没…', '人物倒下，战斗失败', '失败', '成功！', '成功', '胜利！', '复活了', '升级', '\\d+'].join('|')})`, 'g');
    let at = 0;
    for (const m of text.matchAll(re)) {
      if (m.index! > at) host.append(text.slice(at, m.index));
      const t = m[0];
      host.append(side.has(t) ? span(t, side.get(t)!) : /^\d+$/.test(t) ? span(t, 'dmg') : /倒下|失败|覆没/.test(t) ? span(t, 'bad') : span(t, 'good'));
      at = m.index! + t.length;
    }
    if (at < text.length) host.append(text.slice(at));
  }

  // 演出扣血时只改当事人的血条，不重建全场的血条、指令和按钮。
  private drawMeters(u: BattleUnit, ue: UnitEl) {
    const dead = !!(u.flags & BC_FLG_DEAD);
    // 血条框照原版（battle_menu.cpp HpMeterDisp）：画在脚底往上 80，自己 26019（带 PLAYER 牌），自己的宠物 26020（带 PET 牌），其他人 26014。
    // 框里画 1 像素高的细线：两根绿线是血，自己的框下面再两根黄线是气（原版用 pc.mp / pc.maxMp）；满条 40 像素，从框左边第 3 像素起。
    // 线的位置照原版坐标换到框图左上角：26019 血 9~10 行、气 13~14 行；26020 血 9~10 行；26014 血 4~5 行。血 0 原版不画框。
    const hp = ue.hp;
    const frame = u.no === this.actorNo ? 26019 : u.no === this.myPetNo ? 26020 : 26014;
    if (hp.dataset.f !== String(frame)) {
      hp.dataset.f = String(frame);
      hp.style.backgroundImage = `url(${uiUrl(frame)})`;
      const m = meta(frame) ?? { ox: -24, oy: -5, w: 48, h: 10 };
      hp.style.left = `calc(var(--u, 1px) * ${m.ox})`; hp.style.top = `calc(var(--u, 1px) * ${-80 + m.oy})`;
      hp.style.width = `calc(var(--u, 1px) * ${m.w})`; hp.style.height = `calc(var(--u, 1px) * ${m.h})`;
    }
    let lines = 0;
    const line = (cls: string, top: number, v: number, max: number, box = hp) => {
      const index = box === hp ? lines++ : 0;
      let l = box.children[index] as HTMLElement | undefined;
      if (l?.className !== cls) {
        l = document.createElement('i'); l.className = cls;
        box.insertBefore(l, box.children[index] ?? null);
      }
      // 取整到整像素：--u 不是整数时线会落在半个像素上，边发虚
      l.style.top = `round(calc(var(--u) * ${top}), 1px)`;
      l.style.width = `round(calc(var(--u) * ${max > 0 ? Math.floor(Math.max(0, Math.min(1, v / max)) * 40) : 0}), 1px)`;
    };
    // 12-16 老板：扣血要当场看到——演出单位的 life 是演出里实时扣的（每回合开头跟服务端同步），血条照它画
    const lv = ue.actor.maxLife > 0 ? ue.actor.life : u.hp, lm = ue.actor.maxLife > 0 ? ue.actor.maxLife : u.maxHp;
    ue.drawnLife = ue.actor.life;
    if (ue.hidden !== ue.actor.hidden) {
      ue.hidden = ue.actor.hidden;
      ue.root.style.display = ue.hidden ? 'none' : '';
    }
    line('hpl', frame === 26014 ? 4 : 9, lv, lm);
    // 12-16 老板说看不到伙伴气条：其实画了，只是伙伴打连场气常是 0，线长 0 看不见——气条底下垫一根暗黄的底槽，空了也看得出
    if (frame === 26019 && this.status) { line('mpt', 13, 1, 1); line('mpl', 13, this.actorMp, this.s.player.maxMp ?? 0); }
    else if (frame === 26014) { const m = u.no === this.myNo && this.status ? { mp: this.mp, maxMp: this.status.player.maxMp ?? 0 } : this.mpOf(u); if (m) { line('mpt', 6.5, 1, 1); line('mpl', 6.5, u.castMp ?? m.mp, m.maxMp); } }
    // 12-15 老板：敌我双方的血条、气条常驻，演出时、等结果时也画（倒下的、冒“No!”的那一下照旧不画）
    // 12-16 老板：怪死了血条还在——演出里已经打倒了（演出单位的 life 归 0），新血量要等这回合演完才到；以演出里的为准
    hp.hidden = dead || u.hp <= 0 || ue.actor.life <= 0 || this.nix.has(u.no) || ue.actor.hidden;
    // 12-16 老板：1 级宠出现做个标记（1 级抓回来成长最好），敌方 1 级的在血条左边挂个金色「1级」
    if (u.level === 1 && (u.no >= SIDE_OFFSET) !== (this.myNo >= SIDE_OFFSET)) {
      if (hp.children[lines]?.className !== 'lv1') {
        const tag = document.createElement('b'); tag.className = 'lv1'; tag.textContent = '1级';
        hp.insertBefore(tag, hp.children[lines] ?? null);
      }
      lines++;
    }
    while (hp.childElementCount > lines) hp.lastElementChild!.remove();
    const plv = (ue.actor.petMaxLife ?? 0) > 0 ? ue.actor.petLife : u.petHp;
    const plm = (ue.actor.petMaxLife ?? 0) > 0 ? ue.actor.petMaxLife : u.petMaxHp;
    ue.drawnPetLife = ue.actor.petLife;
    const allyRider = this.myNo >= 0 && (u.no < SIDE_OFFSET) === (this.myNo < SIDE_OFFSET) && u.no % SIDE_OFFSET < 5;
    ue.rhp.hidden = hp.hidden || !allyRider || !(u.ride > 0) || !(plm > 0) || plv <= 0;
    if (!ue.rhp.hidden) line('hpl', 9, plv, plm, ue.rhp);
  }

  private render() {
    const manualNo = aiMode.on || this.ending || this.phase === 'none' ? -1
      : this.phase === 'pet' ? this.myPetNo : this.actorNo;
    for (const [no, ue] of this.unitEls) if (!this.units.has(no)) { ue.root.remove(); this.unitEls.delete(no); }
    for (const u of this.units.values()) {
      const ue = this.unitEl(u);
      const dead = !!(u.flags & BC_FLG_DEAD);
      ue.hp.classList.toggle('manual-turn', u.no === manualNo);
      ue.root.classList.toggle('dead', dead);
      ue.root.classList.toggle('target', !!(this.pending && this.phase !== 'none' && this.canTarget(this.pending, u)));
      this.drawMeters(u, ue);
      const t0 = this.nix.get(u.no);
      if (t0 != null && ue.no.hidden) {
        ue.no.hidden = false;
        ue.no.style.animation = 'none'; void ue.no.offsetWidth; ue.no.style.animation = '';
      }
    }
    if (this.hoverNo >= 0) { const hu = this.units.get(this.hoverNo); showBottomLine(hu ? this.unitInfo(hu) : ''); }
    this.drawFieldAttr();
    this.requestFrame();

    // 指令石板：人的回合出 PLAYER 石板，宠物的回合出 PET 石板，指令下完滑出画面
    const selectedPlayer = this.playerSelectedLabel();
    if (this.playerBtns) {
      for (const [label, btn] of this.playerBtns) {
        const on = label === selectedPlayer;
        btn.classList.toggle('hot', on);
        btn.setOn(on);
        btn.style.zIndex = on ? '2' : '';
      }
    }
    (this.slabP.querySelector('button[aria-label="自动战斗"]') as ImgButton | null)?.setOn(aiMode.on);
    this.showSlab(this.slabP, this.phase === 'player' && !this.ending);
    this.showSlab(this.slabPet, this.phase === 'pet' && !this.ending);
    this.shortcuts.hidden = !this.active || this.ending;
    this.autoBtn.setOn(aiMode.on);
    const petPending = this.phase === 'pet' && !!this.pending;
    const petInstant = petPending && this.instantTargetNo(this.pending!) != null;
    this.petSkillBtn.hidden = petPending;
    this.petCancelBtn.hidden = !petPending;
    this.petName.textContent = petPending ? this.pending!.label : '';
    this.petName.style.cursor = petInstant ? 'pointer' : '';

    const who = this.units.get(this.actorNo)?.name ?? '';
    const pet = this.phase === 'pet' ? ' · ' + (this.units.get(this.myPetNo)?.name ?? '宠物') : '';
    const round = `第 ${Math.max(0, this.turn) + 1} 回合`;
    const turn = `${round} · ${who}${pet}`;
    this.tip.textContent = this.ending ? '战斗结束'
      : this.pending?.kind === 'item' && this.pending.label === '神圣驱魔咒语' ? round + ' · 已选神圣驱魔咒语，请点敌方萨登'
      : petInstant ? `${turn}：宠物「${this.pending!.label}」点目标或技能名释放，点取消改选`
      : this.pending ? `${turn}：${this.phase === 'pet' ? '宠物' : ''}「${this.pending.label}」点一个目标`
      : this.phase === 'player' ? `${turn}：选择指令`
      : this.phase === 'pet' ? `${turn}：给宠物下指令`
      : round;
    this.tip.hidden = !this.tip.textContent;
  }

  /** 调试/自动化：当前画面状态 */
  snapshot() {
    return { active: this.active, turn: this.turn, phase: this.phase, pending: this.pending?.label ?? null, myNo: this.myNo, units: [...this.units.values()].map((u) => [u.no, u.name, u.hp, u.maxHp, u.flags]) };
  }
  /** 调试/自动化：按名字点指令和单位 */
  debugClickUnit(no: number) { const u = this.units.get(no); if (u) this.clickUnit(u); }
}
