// 战斗演出（照原版客户端 oft/oft.cpp 的 master() 总调度 + monster() 单位状态机）。
// 服务端每回合发一整串演出指令（BH 攻击、BX 不听指挥、BJ 精灵……），这里按原版一条一条演完再交回 battle.ts 处理下一条消息。
//
// 原版的几个基本量（都照抄，别凭感觉改）：
//   一拍 16 毫秒（game_main.cpp SystemTime = 16，每秒 62.5 拍；battle.ts 按 battle_speed.ts 的倍数推进）；速度值 s 每拍走 s/4 像素（system/gemini.cpp 的 DELTA_TBL，速度 1 = 0x40/256）。
//   方向：32 个“航向”crs（0 朝上、8 朝右、16 朝下、24 朝左），人物 8 个朝向 dir（0 下、2 左、4 上、6 右；我方站着朝 3、敌方朝 7）。
//   动作帧：每帧停 “动作总时长 ÷ 帧数 ÷ 16” 拍（loadsprbin.cpp），帧数据里 snd ≥ 10000 表示“这一帧打中”（10100 起是连击里的前几下）。
//   有人被打死时整场慢到四分之一速（slow_flg：只在 4 拍里的 1 拍推进，battle_proc.cpp BATTLE_SUBPROC_MOVIE）；原版的闪屏 die_flash 开头就 return，不闪。
//
// 这一版照做的：普通攻击整套（跑过去、出手、打中帧结算、定格、挨打后退和抖动、走回、连击换目标、Miss、闪避、防御、暴击星、
// 打中火花、反击、倒下慢放和头上转圈的星星、打飞出画面）、伤害数字弹跳、不听指挥（BX）、捕捉（BT）、逃跑（BE）、换宠物（BS）、
// 精灵特效（BJ）、回复和扣数值（BD）、异常状态图标（BM）。职业技能（B+）、召唤（B$）和属性攻击也按战报播放。

import { SE_TABLE } from '../se_table.ts';

// 只有无配音的特效用这些现有音效。原帧有声音时保留原来的时机。
function spellSound(no: number) {
  if (no >= 101402 && no <= 101410 && no !== 101406) return [314, 302, 308, 320][(no - 101402) % 5];
  if (no >= 100601 && no <= 100604 || no >= 100607 && no <= 100609) return 102;
  if (no === 100611 || no === 100612) return 212;
  if (no === 101631 || no === 101632) return 251;
  if (no === 101769 || no === 101770 || no === 101773 || no === 101774) return 400;
  if (no >= 101777 && no <= 101797) return [308, 314, 302, 320][Math.floor((no - 101777) / 6)];
  return 100;
}

export type SprFrame = { bmp: number; w: number; h: number; ox: number; oy: number; dx?: number; dy?: number; snd?: number };
export type SprJson = { still?: SprFrame; actions?: Record<string, Record<string, { time: number; frames: SprFrame[] }>> } | null;

// 仅限 Bb 群攻的旧物件号。按当前 8.0 包的攻击帧匹配，地图、坐骑和人物造型不改。
const VOLLEY_SPRITES: Readonly<Partial<Record<number, number>>> = {
  102006: 104181, // 绅士猪
  102013: 104186, 102014: 104187, 102015: 104188, 102016: 104189, // 四色多基，避开同名骑乘图
  110088: 101734, // 燃烧火焰沿用火焰弹
  110152: 104420, 110153: 104423, 110149: 104418, // 肯菲、亚巴斯、克洛亚
  103006: 104417, 110150: 104417, // 菲罗斯两版技能
  110005: 104588, 110004: 104514, 131000: 104583, // 哥斯兽、魔人、狮虎兽
  110097: 104419, 128000: 104572, // 取对应技能持有者玛露莎尔、卡露莎特
  // 虎王和卧虎藏龙缺同版图，按虎色和水圣兽选用现有无骑手造型。
  110112: 100873, 128001: 100874,
  110116: 100327, 110117: 100328, 102024: 104190, 110118: 100329, 110119: 100330,
};

export const ANIM = { ATTACK: 0, DAMAGE: 1, DEAD: 2, STAND: 3, WALK: 4, SIT: 5, HAND: 6, HAPPY: 7, ANGRY: 8, SAD: 9, GUARD: 10, THROW: 12 } as const;

// anim_tbl.h 的图号
const SPR_STAR = 100501, SPR_EFFECT01 = 100600, SPR_SHOCK = 100551, CG_HIT_MARK_32 = 25510;
// 远程武器（oft.cpp bow/stick_bow/axe/axe_shadow/stone/stone_shadow/firecracker_shadow/boomerang）
const CG_ARROW_00 = 25630, SPR_ONO = 100504, SPR_ONOKAGE = 100505, SPR_BOOMERANG = 100502, SPR_ISIWARE = 100506;
/** 插在身上的箭：按挨打的人朝向换图（stick_ang_tbl） */
const STICK_ANG = [8, 10, 12, 14, 0, 2, 4, 6];
/** 回力镖先飞向的两个点（按目标那一排 = 编号÷5）。我方扔的用 tbl/tbl2；敌方扔的用 3/4 表，原版是 800×600 版另加了 (+160,+120)，
 *  我们的画面这一边只右移 80、不下移，所以这里 x+80（站位表同样的处理） */
const BOOM_TBL = [0x320, 0x140, 0x2EE, 0xDC, 0x186, 0x6A, 0x214, 0xAA];
const BOOM_TBL2 = [0x2EE, 0x118, 0x2BC, 0xB4, 0x154, 0x32, 0x1BE, 0x64];
const BOOM_TBL3A = [0x104, 0x1A4, 0x64, 0x14A, -0x60, 0xA0, -0x92, 0x104].map((v, i) => (i & 1 ? v : v + 80));
const BOOM_TBL4A = [0x154, 0x1C2, 0xB4, 0x190, -0x92, 0xC8, -0xC4, 0x12C].map((v, i) => (i & 1 ? v : v + 80));
const BOOM_TBL3B = [0xC4, 0x1A4, 0x44, 0x16A, -0x60, 0xA0, -0x92, 0x104].map((v, i) => (i & 1 ? v : v + 80));
const BOOM_TBL4B = [0x154, 0x1C2, 0xB4, 0x1D0, -0x92, 0xC8, -0xC4, 0x12C].map((v, i) => (i & 1 ? v : v + 80));
/** 编号 → 格子号（原版 ATR_PLACE_NO，跟 battle.ts 的 PLACE_NO 同一张表） */
const PLACE_NO = [2, 1, 3, 0, 4, 7, 6, 8, 5, 9, 12, 11, 13, 10, 14, 17, 16, 18, 15, 19];
/** set_single_jujutsu：状态号 → 头上的动画（1 毒 2 麻痹 3 睡眠 4 石化 5 酒醉 6 混乱 7 虚弱 8 剧毒 9 魔障 10 沉默） */
const STATUS_SPR = [0, 100555, 100551, 100553, 100550, 100552, 100554, 101420, 101417, 101421, 101419];
/** 职业等状态（原版 set_single_jujutsu 12~35）：12 晕眩 13 树根缠绕 14 天罗地网 15 冰爆 16 遗忘 17 冰箭 18 嗜血蛊 19 一针见血 20 挑拨
 *  21/22 火、冰附体原版不挂图，23 雷附体，32 水附体，33 恐惧，35 怒；11 是毒煞蔓延 */
const STATUS_SPR_EX: Record<number, number> = {
  11: 101702, 12: 25500, 13: 35120, 14: 35110, 15: 27692, 16: 26517, 17: 27692, 18: 27012, 19: 27012, 20: 100554,
  23: 100551, 32: 101421, 33: 100551, 35: 101292,
};
/** 原版 set_bc：身上还没挂状态图时，照 BC 状态位挑一个（后面的盖前面的；BC_WATER 原版两行都判它，结果是 33 恐惧） */
export function bcStatus(f: number): number {
  // 补丁 0138 将 BC 第 31 位用于禁抓。怒仍由 BM 状态号 35 触发。
  let d = 0;
  if (f & (1 << 3)) d = 1; else if (f & (1 << 4)) d = 2; else if (f & (1 << 5)) d = 3;
  else if (f & (1 << 6)) d = 4; else if (f & (1 << 7)) d = 5; else if (f & (1 << 8)) d = 6;
  // 0153：第 19 位给自动战斗判断能否套镜子，服务端原本就不发送冰爆术。
  const bits: [number, number][] = [[11, 7], [12, 8], [13, 9], [14, 10], [15, 11], [16, 12], [17, 13], [18, 14], [20, 16],
    [21, 17], [22, 18], [23, 19], [24, 20], [25, 21], [26, 22], [27, 23], [28, 33]];
  for (const [bit, st] of bits) if (f & (1 << bit)) d = st;
  return d;
}
/** set_damage_num 的字图：5 Capture 7 Get 8 Fail 9 Escape 10 Come! 11 Go!（anim_tbl.h CG_ICON_*） */
const ICON = { CAPTURE: 26512, GET: 26506, FAIL: 26505, ESCAPE: 26511, COME: 26501, GO: 26502, LEAVE: 26513, CAPTURE_UP: 26516 } as const;
/** 属性反转标记（原版 attrib_reverse 用的 SPR_zokusei），挂在头上 64 */
const SPR_ZOKUSEI = 100556;
/** piyo_loop 的转圈轨迹（60 拍一圈） */
const PIYO_V = [0, 1, 2, 3, 4, 4, 5, 6, 7, 8, 8, 9, 9, 9, 9, 10, 9, 9, 9, 9, 8, 8, 7, 6, 5, 5, 4, 3, 2, 1, 0, -1, -2, -3, -4, -4, -5, -6, -7, -8, -8, -9, -9, -9, -9, -10, -9, -9, -9, -9, -8, -8, -7, -6, -5, -5, -4, -3, -2, -1];
const PIYO_H = [-24, -23, -23, -22, -21, -20, -19, -17, -16, -14, -11, -9, -7, -4, -2, 0, 2, 4, 7, 9, 11, 14, 16, 17, 19, 20, 21, 22, 23, 23, 24, 23, 23, 22, 21, 20, 19, 17, 16, 14, 12, 9, 7, 4, 2, 0, -2, -4, -7, -9, -11, -14, -16, -17, -19, -20, -21, -22, -23, -23];
/** battle_map.cpp piyo_tbl：地震时背景每 8 行、单位按纵坐标上下错开的量（64 一圈） */
export const RASTER_TBL = [
  0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 11, 11, 11, 12, 12, 12, 11, 11, 11, 10, 9, 9, 8, 7, 6, 5, 4, 3, 2, 1,
  0, -1, -2, -3, -4, -5, -6, -7, -8, -9, -10, -10, -11, -11, -11, -12, -12, -12, -11, -11, -11, -10, -9, -9, -8, -7, -6, -5, -4, -3, -2, -1,
];
/** 攻击魔法（oft.cpp __ATTACK_MAGIC）：BJ 第二段是这个数就是攻击魔法，出手的人走 200 号，伤害段以 0x12345678 收尾 */
const ATTACK_MAGIC_ID = 12345678, ATTACK_MAGIC_END = 0x12345678, ATTACK_MAGIC_CASE = 200;
/** 召唤咒术 B$（原版 ATT_TOCALL、BuildToCallMagicData）：职业技能里火山泉这类法术也走它。和攻击魔法差不多，标记和收尾换成 5711438 */
const TOCALL_MAGIC_ID = 5711438, TOCALL_MAGIC_END = 0x5711438;
interface AttMagic {
  /** 召唤咒术（B$）：编号不是 2 时主特效朝向目标那一边（打 0~9 号朝 7，打 10~19 号朝 3） */
  tocall?: number;
  pre: number; cur: number; post: number; type: number; slice: number; show: number;
  sx: number; sy: number; psx: number; psy: number; qsx: number; qsy: number; preOn: number; curOn: number; postOn: number;
  /** 前段特效放完了没有（没有前段就当放完） */
  runPre: boolean;
  /** 地震从第几拍开始、到第几拍结束（毫秒 >> 4） */
  qsF: number; qeF: number;
  f1: number; f2: number;
  /** 要放几次主特效：idx 20 是放在一个固定点、同时打所有目标 */
  attacks: { idx: number; x: number; y: number; frame: number }[];
  /** 全体同时打的那些目标 */
  targets: number[];
  curAttack: number; numAttackeds: number;
  /** 伤害段：[对应的特效目标, 挨打的人, 伤害, 骑宠伤害] */
  info: [number, number, number, number][];
  finished: number;
}

// oft/vg410.h 的攻击种类位
const ATT_DEATH = 1 << 0, ATT_SATISFACTORY = 1 << 2, ATT_GUARD = 1 << 3, ATT_COUNTER = 1 << 4, ATT_DODGE = 1 << 5,
  ATT_AKO1 = 1 << 6, ATT_AKO2 = 1 << 7, ATT_GUARDIAN = 1 << 9, ATT_REFLEX = 1 << 10, ATT_ABSORPTION = 1 << 11, ATT_BALLIA = 1 << 12, ATT_CRUSH = 1 << 13,
  ATT_ARRANGE = 1 << 24, ATT_TRAP = 1 << 25, ATT_NO_DAMAGE = 1 << 26, ATT_EXPLODE = 1 << 29;
/** 原版 set_guard_mark：镜子 SPR_mirror、护盾 SPR_barrior、吸收 SPR_kyusyu（anim_tbl.h） */
const SPR_MIRROR = 100650, SPR_BARRIOR = 100651, SPR_KYUSYU = 100652;
/** Crush 字图 CG_ICON_CRUSH */
const ICON_CRUSH = 26515, ICON_GUARD_BREAK = 26514;
const ATT_G_CRASH = 1 << 8;
/** 职业技能打中（原版 ATT_ATTPREPROSKILL）：目标身上放 B+ 带来的后段动画 */
const ATT_ATTPREPROSKILL = 1 << 22, ATT_ATTNEXTPROSKILL = 1 << 23;
const ELEMENT_FX = [101403, 101404, 101402, 101405, 101408, 101409, 101407, 101410];
const HIT_STOP_TIM = 8;
const VCT_DIE = 250;
const SCREEN_W = 720, SCREEN_H = 480, SCREEN_OUT = 106;
const DAMAGE_SPD = 24;

// oft.cpp 的航向表：crs → 朝向；朝向 → crs；打飞撞墙反弹（上、右、下、左四面墙）
const CRS_TO_DIR = [4, 4, 5, 5, 5, 5, 6, 6, 6, 6, 7, 7, 7, 7, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4];
const DIR_TO_CRS = [16, 20, 24, 28, 0, 4, 8, 12];
const CRS_BOUND = [
  [16, 15, 14, 13, 12, 11, 10, 9, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 23, 22, 21, 20, 19, 18, 17],
  [0, 31, 30, 29, 28, 27, 26, 25, 24, 23, 22, 21, 20, 19, 18, 17, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 7, 6, 5, 4, 3, 2, 1, 0, 31, 30, 29, 28, 27, 26, 25, 0, 0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 15, 14, 13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1],
];
/** 原版 radar：从 (x,y) 看 (tx,ty) 的航向和距离 */
function radar(x: number, y: number, tx: number, ty: number): [number, number] {
  const dx = tx - x, dy = ty - y;
  const a = Math.atan2(dx, -dy);                       // 0 朝上，顺时针
  return [((Math.round(a / (Math.PI * 2) * 32) % 32) + 32) % 32, Math.hypot(dx, dy)];
}
const rnd = (a: number, b: number) => a + Math.floor(Math.random() * (b - a + 1));
/** 原版 radar2：每 cnt 拍把航向往 (tx,ty) 转一格（拐弯飞），返回距离 */
function radar2(o: { x: number; y: number; crs: number; dirCnt: number }, tx: number, ty: number, cnt: number): number {
  const [c0, d] = radar(o.x, o.y, tx, ty);
  if (o.dirCnt === 0) {
    let c = c0;
    if (c - o.crs > 16) c -= 32; else if (c - o.crs < -16) c += 32;
    if (c > o.crs) o.crs = (o.crs + 1) % 32; else if (c < o.crs) o.crs = (o.crs + 31) % 32;
  }
  if (++o.dirCnt >= cnt) o.dirCnt = 0;
  return d;
}

/** 服务端演出串的读法（原版 get_num / get_command）：按“|”分段，每段去掉开头的小写字母前缀（a、r、f、d、p、counter…）读十六进制 */
export class Cmd {
  private t: string[];
  i = 0;
  constructor(line: string) { this.t = line.split('|'); }
  get done() { return this.i >= this.t.length; }
  /** 下一个指令名（BH、BJ…），跳过中间零碎；没有了返回 null */
  command(): string | null {
    while (this.i < this.t.length) { const s = this.t[this.i++]; if (/^[Bb][A-Za-z!#$%+]$/.test(s)) return s; }
    return null;
  }
  /** 下一个数（FF = 255）；没有了返回 -1 */
  num(): number {
    while (this.i < this.t.length) {
      const raw = this.t[this.i];
      if (/^[Bb][A-Za-z!#$%+]$/.test(raw)) return -1;      // 到下一条指令了（BE、BD 这些指令名本身也像十六进制，先认指令名）
      this.i++;
      const s = raw.replace(/^[a-z]+/, '');
      if (/^[0-9A-F]+$/.test(s)) return parseInt(s, 16);
    }
    return -1;
  }
  /** 按位置读下一段当数（原版 get_num）：不认指令名，32 位带符号（服务端 %X 发负数是 FFFFFFxx）；没有了返回 NaN */
  word(): number {
    while (this.i < this.t.length) {
      const s = this.t[this.i++].replace(/^[a-z]+/, '');
      if (/^[0-9A-F]+$/.test(s)) return parseInt(s, 16) | 0;
    }
    return NaN;
  }
  /** 偷看往后第 k 段（0 是下一段），不挪位置 */
  peek(k: number) { return this.t[this.i + k] ?? ''; }
  /** 原样取到某一段为止（含这一段） */
  until(end: string): string[] {
    const out: string[] = [];
    while (this.i < this.t.length) { const s = this.t[this.i++]; out.push(s); if (s === end) break; }
    return out;
  }
  /** 原样取下一段（名字这种不是数的） */
  raw(): string { return this.t[this.i++] ?? ''; }
  /** 下一段开头是不是这个小写前缀（原版 BattleCmd[command_point] == 'p'） */
  next(prefix: string) { return (this.t[this.i] ?? '').startsWith(prefix); }
  /** 忠犬的 g 是替伤单位。未置护卫位时 g 仍是属性技能号。 */
  hitTarget() {
    const target = this.num();
    if (target < 0 || target === 255 || !this.next('f')) return target;
    const flag = parseInt(this.peek(0).slice(1), 16);
    const guard = this.peek(2).startsWith('p') ? this.peek(3) : this.peek(2);
    if (!(flag & ATT_GUARDIAN) || !guard.startsWith('g')) return target;
    const no = parseInt(guard.slice(1), 16);
    return no >= 0 && no < 20 ? no : target;
  }
  /** 一段的 标志|伤害|骑宠伤害（p）；带属性强化、属性转换的还跟一个 g（技能号，原版 _ATTDOUBLE_ATTACK 读进 BATTLEGRANO），先读掉免得当成下一个目标 */
  hit(): [number, number, number, number] {
    const k = this.num(), pow = this.num(), pet = this.next('p') ? this.num() : 0;
    const skill = this.next('g') ? this.num() : -1;
    return [k, pow, pet, k & ATT_GUARDIAN ? -1 : skill];
  }
  /** 原版 get_next_flg：偷看下一段（目标|标志）的标志，不挪位置 */
  peekFlag(): number {
    const save = this.i;
    const tg = this.num();
    const f = tg < 0 || tg === 255 ? 0 : this.num();
    this.i = save;
    return f < 0 ? 0 : f;
  }
  /** 这条指令自己的那几段（到下一个指令名之前） */
  chunk(): string[] {
    const out: string[] = [];
    while (this.i < this.t.length && !/^[Bb][A-Za-z!#$%+]$/.test(this.t[this.i])) out.push(this.t[this.i++]);
    return out;
  }
}

/** 一个单位的演出状态（原版 ACTION 里战斗用到的那些栏位） */
export class Actor {
  x: number; y: number;
  homeX: number; homeY: number;
  baseDir: number;           // 站着的朝向（我方 3，敌方 7）
  dir: number;
  crs = 0;
  spd = 0;
  act: number = ANIM.STAND;
  private frameI = 0;
  private frameTim = 0;
  private actOld = -1; private dirOld = -1;
  spr: SprJson = null;
  /** 当前要画的那一帧 */
  frame: SprFrame | undefined;
  /** 打中标记（原版 ATR_HIT） */
  hit = 0;
  /** 这一拍动作帧上要放的音效，Stage 推进完一拍统一放 */
  se: number[] = [];
  vct = 0;                   // 状态号，照 monster() 的 case 编号
  first = false;
  hitTiming = false;
  stimer = 0;
  hitStop = 0;
  life: number; maxLife: number;
  petLife: number; petMaxLife: number;
  // 被打时用到的
  damage = 0; petDamage = 0; mpDamage = 0;
  kaishin = false; guard = false; combo = false; counterFlg = false; ako = 0;
  damageAng = 0;
  // 出手时用到的
  target: Actor | null = null;
  kind = 0; pow = 0; petPow = 0; skill = -1;
  /** 原版 ATR_ATTACK_KIND(1, 被打的人)：这一下带不带“必死” */
  deathFlag = false;
  /** 这一下是自己打在镜子上挨的（原版看 ATTACK_KIND(0,自己) 的 REFLEX 位；我们单记一个，免得被打的人身上留着上回出手的位） */
  reflected = false;
  hidden = false;
  /** 这一下演出里“出手的人”（原版 ATR_COUNTER(p_master)） */
  isMaster = false;
  /** 头上挂着的异常状态动画（原版 ATR_JUJUTSU_WORK） */
  status: Effect | null = null;
  /** 捕捉：中途挣脱（原版 ATR_DAMAGE 借来当旗标）；逃跑：跟着跑的宠物 */
  broke = false;
  pet: Actor | null = null;
  /** 逃跑时每 8 拍换一次速度的计数（原版借 ATR_COUNTER_FLG） */
  counterTim = 0;
  /** 远程武器：0 弓 1 投掷斧 2 石头 3 鞭炮（BB 的 w，原版 LONG_WORK(0)）；弓这一轮射了几支（原版借 ATR_DAMAGE） */
  wtype = 0; arrows = 0;
  /** 扔回力镖时盯着镖转头（原版 CRS_OLD）、扔出去的镖 */
  crsOld = 0; boom: Fly | null = null; dirCnt = 0;
  /** 合击（BY）：1 前面几个、2 最后一个（原版 SYNC_FLG）；打中后轮到谁（BODY_WORK(1)） */
  sync = 0; syncNext: Actor | null = null;
  /** 被合击的人：还有几个没跑到（原版 LONG_WORK(0)）、第一个出手的 */
  syncLeft = 0; syncFirst: Actor | null = null;
  /** 属性反转标记（原版 ATTRIB_WORK） */
  reverse: Effect | null = null;
  /** B# 偷东西、B! 带走同伴：成功没有（原版 LONG_WORK(1)）；BN 换上的新造型 */
  okFlag = 0; newGfx = 0;
  no: number;
  constructor(no: number, x: number, y: number, dir: number, life: number, maxLife: number, petLife = 0, petMaxLife = 0) {
    this.no = no;
    this.x = this.homeX = x; this.y = this.homeY = y;
    this.dir = this.baseDir = dir; this.crs = DIR_TO_CRS[dir];
    this.life = life; this.maxLife = maxLife;
    this.petLife = petLife; this.petMaxLife = petMaxLife;
  }
  get dead() { return this.vct >= VCT_DIE; }
  /** 原版 gemini：按航向走 spd/4 像素 */
  move() {
    if (!this.spd) return;
    const a = this.crs / 32 * Math.PI * 2, d = this.spd / 4;
    this.x += Math.sin(a) * d; this.y -= Math.cos(a) * d;
  }
  faceTo(tx: number, ty: number) { const [c] = radar(this.x, this.y, tx, ty); this.crs = c; this.dir = CRS_TO_DIR[c]; }
  /** 回到站位朝向（原版 GROUP_FLG 0 → 3，1 → 7） */
  faceHome() { this.dir = this.baseDir; this.crs = DIR_TO_CRS[this.dir]; }
  /** 原版 pattern()：推进一拍动作；不循环的放完返回 true */
  pattern(loop: boolean, speed = 0): boolean {
    if (this.act !== this.actOld || this.dir !== this.dirOld) { this.actOld = this.act; this.dirOld = this.dir; this.frameTim = 0; this.frameI = 0; }
    if (this.frameTim > 0) { this.frameTim--; return false; }
    const acts = this.spr?.actions;
    let anim = acts?.[String(this.act)]?.[String(this.dir)];
    // 骑乘造型常只有普通攻击。优先借同朝向的攻击，再找邻近方向，不能拿待机帧空挥。
    const attacking = this.no >= 0 && !loop && (this.act === ANIM.ATTACK || this.act === ANIM.THROW);
    if (attacking && !anim?.frames.length) {
      for (const delta of [0, 1, -1, 2, -2, 3, -3, 4]) {
        const dir = (this.dir + delta + 8) % 8;
        anim = acts?.[this.act]?.[dir] ?? acts?.[ANIM.ATTACK]?.[dir];
        if (anim?.frames.length) break;
      }
    }
    // 特效（编号 -1）只画了一个方向时，朝向设成别的也照放这一个（召唤咒术会给主特效设朝向）
    if (!anim && this.no === -1 && acts?.[String(this.act)]) anim = Object.values(acts[String(this.act)])[0];
    if (!anim?.frames.length) {
      // 原版：没有这个动作时，攻击直接算打中（finishMissingAnimation），别的退回站着
      if ((this.act === ANIM.ATTACK || this.act === ANIM.THROW) && !loop) { if (this.frameI === 0) { this.frameI = 1; this.hit = 10000; return false; } return true; }
      anim = acts?.[String(ANIM.STAND)]?.[String(this.dir)] ?? (acts ? Object.values(acts[String(ANIM.STAND)] ?? {})[0] : undefined);
      // 特效图（精灵、星星、状态）只有动作 0 方向 0
      if (!anim && acts) { const first = Object.values(acts)[0]; anim = first ? Object.values(first)[0] : undefined; }
    }
    if (!anim || !anim.frames.length) { this.frame = this.spr?.still; return !loop; }
    // 合击要逐个交接，限制单人出手时长，仍逐帧经过所有命中标记。
    const duration = this.sync && this.act === ANIM.ATTACK ? Math.min(anim.time, 320) : anim.time;
    const per = speed || Math.max(1, Math.floor(duration / anim.frames.length / 16));
    if (this.frameI >= anim.frames.length) {
      if (!loop) { this.frameTim = 255; return true; }
      this.frameI = 0;
    }
    const f = anim.frames[this.frameI];
    // 帧上带的号：小于 10000 是这一帧要放的音效（挥拳、叫声），10000 起是“打中”
    if (f.snd) {
      if (f.snd >= 10000) this.hit = f.snd;
      // 素材包缺一角鲸、老鹰原声。其余无映射的攻击音用挥动声。
      else if (f.snd === 409 || f.snd === 410 || (attacking && !SE_TABLE[f.snd])) this.se.push(5);
      else this.se.push(f.snd);
    }
    // 没有收尾命中标记时只补一次。多段攻击保留前面的连击，最后一下负责结算。
    if (attacking && !anim.frames.some(fr => fr.snd && fr.snd >= 10000 && fr.snd < 10100)) {
      const last = anim.frames.reduce((i, fr, j) => (fr.snd ?? 0) >= 10100 ? j : i, -1);
      if (this.frameI === (last < 0 ? Math.floor(anim.frames.length / 2) : last)) this.hit = 10000;
    }
    this.frame = f;
    this.frameI++;
    this.frameTim = per - 1;
    return false;
  }
  /** 换了图：先把第一帧摆出来，不推进（飞行道具换图那一拍就要看得到新图） */
  show() {
    const acts = this.spr?.actions;
    const anim = acts?.[String(this.act)]?.[String(this.dir)] ?? (acts ? Object.values(Object.values(acts)[0] ?? {})[0] : undefined);
    this.frame = anim?.frames[0] ?? this.spr?.still;
  }
  /** 立刻重画当前动作的第一帧（换动作后让画面马上跟上） */
  restart() { this.actOld = -1; }
  /** 原版 ATR_CHR_CNT -= 3：倒回去几帧（弓连射时接着拉弓） */
  back(n: number) { if (this.frameI >= n) this.frameI -= n; else this.restart(); }
  /** 开场走进来的那几拍（原版 VCT_NO_APPEAR），站着的状态里放走路动作 */
  appear = 0;
  /** 服务端说他倒了、演出里没演到（比如一进战斗就是倒着的）：在原位放倒下动作 */
  fall() { this.x = this.homeX; this.y = this.homeY; this.faceHome(); this.vct = VCT_DIE + 1; this.restart(); }
  /** 服务端说他活着（复活、换上来的）：回原位站好 */
  revive() { this.hidden = false; this.x = this.homeX; this.y = this.homeY; this.faceHome(); this.vct = 0; this.restart(); }
}

/** 飞行道具（原版 GetAction(T_PRIO_BOW) 出来的那些 ACTION：箭和箭影、斧头和斧影、石头和石影、鞭炮、回力镖） */
type FlyKind = 'bow' | 'stickBow' | 'axeShadow' | 'axe' | 'stoneShadow' | 'stone' | 'fireShadow' | 'boomerang';
export class Fly {
  kind: FlyKind;
  x = 0; y = 0; crs = 0; spd = 0; vct = 0; dir = 0;
  stimer = 0; hitStop = 0;
  /** 原版 GROUP_FLG：影子还要飞几拍到；回力镖借来记是哪一边扔的 */
  group = 0;
  /** 影子这一拍走了多少（原版 INT_WORK2/3），本体跟着挪 */
  dx = 0; dy = 0;
  /** 插在身上的箭相对挨打的人的位置（原版 INT_WORK0/1） */
  ox = 0; oy = 0;
  /** 影子到了以后要换成的图（原版 LONG_WORK(0)）；目标被这一下打死了（原版 LONG_WORK(1)） */
  img = 0; died = false;
  /** 回力镖每几拍转一格（原版 LONG_WORK(1)）、往哪一排飞（LONG_WORK(0)）、快回到手上了（LONG_WORK(2)）、正在往回飞（COUNTER_FLG） */
  turn = 1; row = 0; caught = false; back = false; dirCnt = 0; place = 0; first = false;
  /** 石头碎块：落地计数、还要躺几拍（原版 LONG_WORK(0)/(1)）；落地后的等待（LONG_WORK(2)/(3)） */
  cnt = 0; lie = 0; wait = 0; land = false;
  target: Actor | null = null;
  shooter: Actor | null = null;
  /** 影子 ↔ 本体 */
  partner: Fly | null = null;
  bits = 0; pow = 0; petPow = 0;
  e: Effect;
  dead = false;
  constructor(kind: FlyKind, e: Effect) { this.kind = kind; this.e = e; }
  get an() { return this.e.anim!; }
  move() { if (!this.spd) return; const a = this.crs / 32 * Math.PI * 2, d = this.spd / 4; this.x += Math.sin(a) * d; this.y -= Math.cos(a) * d; }
  /** 换图：10 万以上是有动作的造型，以下是一张静态图 */
  setImg(no: number) { if (this.e.sprNo !== no) { this.e.sprNo = no; this.e.ready = false; } }
  hide() { this.e.hide = true; }
  kill() { this.dead = true; this.e.kill = true; }
}

/** 画面上飘的东西：伤害数字、Miss/Guard/Counter 字图、打中火花 */
export interface Effect {
  kind: 'num' | 'icon' | 'spark' | 'anim';
  /** 先不画（飞行道具藏起来的时候） */
  hide?: boolean;
  x: number; y: number;
  text?: string; color?: number; sub?: string;
  /** 字左边对齐在 x（原版颜色 36~40 的绿字），不居中 */
  left?: boolean;
  img?: number;               // 字图（界面图号）或火花（原版图号）
  t: number;                  // 已经过了几拍
  life: number;
  // 数字弹跳用（原版 damage_num 的 vct/spd/crs）
  vct: number; spd: number; crs: number; moves: boolean;
  // 火花用
  imgStep?: number[];
  // 动画特效用（精灵、状态、倒地星星）：自己有一套动作帧，跟着某个单位走
  anim?: Actor; sprNo?: number; follow?: Actor; offY?: number;
  /** 跟着单位时再往右挪多少（攻击魔法的特效位置） */
  offX?: number;
  /** 不跟单位、自己算位置（攻击魔法放在固定点的那种） */
  pos?: () => [number, number];
  travel?: number;
  /** 画在哪层：不填在所有人前面；'under' 在所有人脚下（原版 DISP_PRIO_TILE + 1）；'over' 紧贴在跟着的那个人前面 */
  layer?: 'under' | 'over';
  /** 'magic' 放一遍就收（放完调 done）；'status' 一直循环到解除；'piyo' 绕着头转圈；'fly' 飞行道具，位置和动作由 Fly 推 */
  mode?: 'magic' | 'status' | 'piyo' | 'fly' | 'mark';
  kill?: boolean;
  speed?: number; done?: () => void;
  ready?: boolean; sounded?: boolean;
}

export interface StageHooks {
  sound: (se: number, x: number) => void;
  /** 交回 battle.ts 处理这一条（日志、换宠物等还没做演出的指令） */
  other: (tag: string, parts: string[]) => void;
  /** 不听指挥（BX）：battle.ts 自己画“No!”和扭头 */
  nix: (no: number) => void;
  /** 派出宠物（BS 派出）：battle.ts 建好这个单位，交回它的演出状态 */
  spawn: (no: number, u: { gfx: number; level: number; hp: number; name: string; maxHp: number }) => Actor | null;
  /** 取原版动画图号的动作帧（特效、星星） */
  loadSpr: (no: number) => Promise<SprJson>;
  preloadImg?: (bmp: number) => void;
  imgReady?: (bmp: number) => boolean;
  /** 换背景音乐（原版 play_bgm），返回换之前放的那首 */
  bgm: (no: number) => number;
  /** BK 画面右上的文字框：给几行字打开，null 关掉 */
  text: (lines: string[] | null) => void;
  /** BN 换装备：这个单位换造型 */
  gfx: (no: number, gfx: number) => void;
  /** BV 场地属性变化（0 无、1 地、2 水、3 火、4 风） */
  field?: (attr: number) => void;
}

/** 一场战斗的演出舞台：所有单位的位置和动作都在这里推进，battle.ts 只负责照着画 */
export class Stage {
  actors = new Map<number, Actor>();
  effects: Effect[] = [];
  private slow = 0;
  private tickNo = 0;
  private effectSounds = new Set<number>();
  private effectSound(n: number, x: number) {
    if (this.effectSounds.has(n)) return;
    this.effectSounds.add(n);
    this.hooks.sound(n, x);
  }
  private cmd: Cmd | null = null;
  /** 原版 p_master：当前这条指令的状态 */
  private m = { busy: false, done: 0, cnt: 0, wait: 0, who: null as Actor | null };
  private resolveLine: (() => void) | null = null;
  private hooks: StageHooks;
  private sprs = new Map<number, SprJson | undefined>();
  private flies: Fly[] = [];
  // 每个动作单独计时，正常的长回合不会被截掉。
  private actionTicks = 0;
  /** 战场编号（原版 BattleMapNo）：148~150 号回力镖接得远一点 */
  mapNo = -1;
  /** BK 文字框还要开几拍（原版 p_kanji 的 INT_WORK0） */
  private kanji = 0;
  /** 场地属性（原版 ATR_ATTRIB(p_master)：0 无、1 地、2 水、3 火、4 风） */
  field = 0;
  /** 正在放的攻击魔法（原版 AttMgc / bRunAttMgc） */
  /** 上一条 B+ 的后段动画号（打中时放在目标身上） */
  private proNext = 0;
  private drain: { hp: boolean; amount: number } | null = null;
  private boundaries: (Effect | undefined)[] = [];
  private launchFire: (() => void) | null = null;
  private att: AttMagic | null = null;
  /** 地震（原版 g_iRunEarthQuake 0 没有 1 刚开 2 震着 3 收）、还剩几拍、错开到第几格；piyo_point 战斗里每 8 拍走一格 */
  private quake = 0; private quakeNum = 0;
  quakeCur = 0; piyoPoint = 0;
  get quaking() { return this.quake === 2; }
  constructor(hooks: StageHooks) { this.hooks = hooks; }

  // 8.0 素材包没有 100502 的动作表，镖身和影子在连续的八张静态图里。
  private async loadBoomerang(): Promise<SprJson> {
    const pictures = await Promise.all(Array.from({ length: 8 }, (_, i) => this.hooks.loadSpr(25670 + i)));
    const frames = pictures.flatMap(d => d?.still ? [d.still] : []);
    return frames.length ? { actions: { 0: { 0: { time: 256, frames } } } } : null;
  }

  /** 特效图的动作帧：第一次要的时候去拿，拿到之前返回 undefined（特效原地等着） */
  private spr(no: number): SprJson | undefined {
    if (!this.sprs.has(no)) {
      this.sprs.set(no, undefined);
      const data = no === SPR_BOOMERANG ? this.loadBoomerang() : this.hooks.loadSpr(no);
      void data.then(d => {
        this.sprs.set(no, d);
        if (d?.still) this.hooks.preloadImg?.(d.still.bmp);
        for (const dir of Object.values(d?.actions?.[0] ?? {}))
          for (const frame of dir.frames) this.hooks.preloadImg?.(frame.bmp);
      }, () => this.sprs.set(no, null));
    }
    return this.sprs.get(no);
  }
  private begin(a: Actor, cnt: number) { this.m = { busy: true, done: 0, cnt, wait: 0, who: a }; }

  get playing() { return this.cmd !== null; }

  /** 播一整串演出，演完 resolve */
  play(line: string): Promise<void> {
    this.cmd = new Cmd(line);
    this.m.busy = false;
    this.actionTicks = 0;
    return new Promise((r) => { this.resolveLine = r; });
  }

  /** 推进一拍（原版 16 毫秒一拍；battle.ts 按战斗速度缩短） */
  tick() {
    this.tickNo++;
    this.effectSounds.clear();
    // 原版 battle_proc：piyo_point 每 8 拍走一格（慢放时 32 拍）
    if (!(this.tickNo & (this.slow > 0 ? 31 : 7))) this.piyoPoint = (this.piyoPoint + 1) & 63;
    // 有人倒下时整场慢放：只在 4 拍里的 1 拍推进；超时计数仍按实际拍数推进，避免慢放卡死被拉长 4 倍
    if (this.slow > 0 && (this.tickNo & 3)) {
      if (this.cmd && ++this.actionTicks > (this.m.who?.sync ? 600 : 1800)) this.abortMovie('动作超时');
      return;
    }
    const att0 = this.att;
    this.master();
    if (this.att && this.att === att0 && this.m.busy) this.runAttMagic();   // 原版读到 BJ 的那一拍不跑，下一拍起每拍跑
    for (const a of this.actors.values()) {
      this.monster(a);
      if (a.se.length) { for (const n of a.se) this.hooks.sound(n, a.x); a.se.length = 0; }
    }
    // 原版 battle_quake（跟在 RunAction 后面，慢放时一样慢）：地震每拍错开 16 格，最后不到 16 拍时少走
    if (this.quake === 1) this.quake = 2;
    else if (this.quake === 2) { this.quakeCur = (this.quakeCur + Math.min(16, this.quakeNum)) & 63; if (--this.quakeNum === 0) this.quake = 0; }
    // 飞行道具（新扔出来的下一拍才开始飞）
    const fl = this.flies;
    this.flies = [];
    for (const f of fl) if (!f.dead) this.stepFly(f);
    this.flies = fl.filter((f) => !f.dead).concat(this.flies);
    // 推进特效；推进中新冒出来的（精灵放完接着在目标身上放）留到下一拍。伤害数字和字图不在这里推，走 tickText()
    const cur = this.effects;
    this.effects = [];
    const keep = cur.filter((e) => Stage.isText(e) || this.stepEffect(e));
    this.effects = keep.concat(this.effects);
  }
  /** 伤害数字、Miss/Counter/Crush 这类字图：单独一个钟推（battle.ts 按战斗速度但最多 2 倍），高倍速也看得清。
   *  它们不挡演出（原版也是演出接着走、数字自己飘完），所以跟演出钟分开不影响流程。 */
  private textNo = 0;
  tickText() {
    // 有人倒下的慢放照样跟着慢（原版飘字、文字框都在 RunAction 里，慢放时一起慢）
    if (this.slow > 0 && (++this.textNo & 3)) return;
    // 右上文字框（BK）也按这个钟数，高倍速时字能读完
    if (this.kanji > 0 && --this.kanji === 0) { this.hooks.text(null); if (this.m.busy && this.m.wait === -1) this.m.done = this.m.cnt; }
    this.effects = this.effects.filter((e) => !Stage.isText(e) || this.stepEffect(e));
  }
  private static isText(e: Effect) { return e.kind === 'num' || e.kind === 'icon'; }

  // ---------- 总调度（原版 master） ----------
  private master() {
    const c = this.cmd;
    if (!c) return;
    const m = this.m;
    if (++this.actionTicks > (this.m.who?.sync ? 600 : 1800)) {
      this.abortMovie('动作超时');
      return;
    }
    if (m.busy) {
      if (m.wait > 0) { if (--m.wait === 0) m.done = m.cnt; }   // -1：等 BK 文字框关掉
      if (m.done < m.cnt) return;
      // 一条演完：还要等所有活着的单位回到站着（原版 master case 1 的检查）
      for (const a of this.actors.values()) if (a.life > 0 && a.vct !== 0 && !a.dead && !a.hidden) return;
      this.actionTicks = 0;
      m.busy = false; this.proNext = 0; this.drain = null;
      if (m.who) m.who.isMaster = false;
      m.who = null;
      for (const a of this.actors.values()) { a.sync = 0; a.syncNext = null; a.syncFirst = null; }
    }
    // 读下一条指令
    for (;;) {
      const tag = c.command();
      if (!tag) { this.finishLine(); return; }
      if (tag !== 'BK' && tag !== 'BX') {
        const save = c.i;
        const body = tag === 'BJ' && c.peek(1) === 'iBC614E' ? c.until('12345678') : tag === 'B$' ? c.until('5711438') : tag === 'BD' ? this.bdChunk(c) : c.chunk();
        this.hooks.other(tag, body);
        c.i = save;
      }   // 写战斗记录（攻击魔法和 BD 里的裸十六进制数可能长得像指令名，按位置读）
      if (tag === 'Bz') { c.chunk(); continue; }   // 施放名称和下一条动作同帧显示，不增加动画等待
      if (tag === 'Bh' || tag === 'Bp') {
        if (!this.startAttack(c)) continue;
        this.drain = { hp: tag === 'Bh', amount: c.next('j') ? c.num() : 0 };
        return;
      }
      if (tag === 'BH') { if (this.startAttack(c)) return; continue; }
      if (tag === 'BI') {   // 从地底冒出来打（原版 ATT_IN：先摆到画面外的角上，再当普通攻击演）
        const save = c.i; const a = this.actors.get(c.num()); c.i = save;
        if (a && !a.hidden) { if (a.baseDir === 3) { a.x = -SCREEN_OUT; a.y = 8; } else { a.x = SCREEN_W + SCREEN_OUT; a.y = SCREEN_H - 8; } }
        if (this.startAttack(c)) return; continue;
      }
      if (tag === 'BY') { if (this.startCombo(c)) return; continue; }
      if (tag === 'BK') {
        // 文字：画面右上开个框（音效 202），一行 60 拍，最少 60 拍；演完这条才读下一条（原版 master ATT_KANJI、disp_kanji）
        const lines = c.raw().split('\t').slice(0, 4);
        this.hooks.other(tag, [lines.join('\t')]);
        this.hooks.text(lines);
        this.hooks.sound(202, 320);
        this.kanji = 60 + 60 * lines.filter((l) => l).length;
        m.busy = true; m.done = 0; m.cnt = 1; m.wait = -1; m.who = null;
        return;
      }
      if (tag === 'BX') {
        const no = c.num();
        if (no >= 0 && no !== 255) { this.hooks.nix(no); m.busy = true; m.done = 0; m.cnt = 1; m.wait = 84; m.who = null; return; }
        continue;
      }
      if (this.startOther(tag, c)) return;
    }
  }

  /** BT 捕捉、BE 逃跑、BS 换宠物、BJ 精灵、BD 加减数值、BM 异常状态（原版 master 的 switch(command_no)）。要等演完返回 true */
  private startOther(tag: string, c: Cmd): boolean {
    const who = c.num();
    const a = this.actors.get(who);
    switch (tag) {
      case 'Bd': { // 剧毒到期，按战报结算，不让中毒者冲向自己
        const t = this.actors.get(c.num());
        const [, damage, pet] = c.hit();
        if (!t || t.hidden) return false;
        this.begin(t, 1);
        this.damageHp(t, damage, pet);
        return true;
      }
      case 'Ba': { // 结界的施放图、展开图和常驻图是连续的三个号
        const state = c.num();
        const side = state < 2 ? state : [101789, 101777, 101783, 101795].includes(state) ? 0 :
          [101786, 101774, 101780, 101792].includes(state) ? 1 : -1;
        if (side < 0) return false;
        const old = this.boundaries[side];
        if (old) old.kill = true;
        this.boundaries[side] = undefined;
        if (state < 2) return false;
        const anchor = new Actor(-1, 320, 240, 3, 1, 1);
        this.begin(anchor, 1);
        this.animFx(state + 1, anchor, 'magic', 0, { layer: 'under', done: () => {
          this.boundaries[side] = this.animFx(state + 2, anchor, 'mark', 0, { layer: 'under' });
          this.m.done = this.m.cnt;
        } });
        return true;
      }
      case 'Bb':
      case 'Bf':
        return !!a && !a.hidden && this.petVolley(a, c, tag === 'Bf');
      case 'BF': {   // BF|编号：钻进地里——背过身走出画面，停在外面（原版 ATT_FADE_OUT，下回合 BI 从角上冒出来打）
        if (!a || a.hidden) return false;
        a.vct = 80; a.first = false;
        this.begin(a, 1); return true;
      }
      case 'BN': {   // BN|a编号|新造型：背过身坐下 60 拍，换上新造型站起来（原版 ATT_NEXT_EQUIP）
        const g = c.num();
        if (!a || a.hidden) return false;
        a.newGfx = g; a.vct = 82; a.first = false;
        this.begin(a, 1); return true;
      }
      case 'Bc': {   // Bc|a编号|上马造型|…：宠技骑乘换回上马造型（原版 master case ATT_RIDE）
        const g = c.num();
        c.num();
        if (!a || a.hidden) return false;
        if (g > 0) this.hooks.gfx(a.no, g);
        a.vct = 0; a.act = ANIM.STAND; a.first = false; a.restart(); a.pattern(true);
        return false;
      }
      case 'BV': {   // BV|编号|属性：场地属性变了，施法的人身上放一遍特效 100600（原版 ATT_VARIABLE）；编号不在场上（BV|15|0 回合到了恢复）只记属性
        const attr = c.num();
        if (!a || a.hidden) { this.field = attr; this.hooks.field?.(attr); return false; }
        a.faceHome(); a.restart(); a.pattern(true);
        this.animFx(SPR_EFFECT01, a, 'magic', this.midY(a), { speed: 5, done: () => { this.field = attr; this.hooks.field?.(attr); this.m.done = this.m.cnt; } });
        this.begin(a, 1); return true;
      }
      case 'BR': {   // BR|编号|1 开 0 关：属性反转，头上挂标记（原版 ATT_REVERSE，不等）
        const on = c.num();
        if (!a) return false;
        if (on) this.setReverse(a); else if (a.reverse) { a.reverse.kill = true; a.reverse = null; }
        return false;
      }
      case 'BQ': {   // BQ|e宠物：宠物走到主人身边站 40 拍，冒“Leave!”，再停 40 拍走出画面（原版 ATT_QUIT，monster 87~89）
        if (!a || a.hidden) return false;
        a.vct = 87; a.first = false;
        this.begin(a, 1); return true;
      }
      case 'B!': {   // B!|a出手|d目标|f成功：跑到目标身边，成功就带着他一起走出画面（原版 ATT_COMPANIONS，monster 95/96/98）
        const t = this.actors.get(c.num()); const ok = c.num();
        if (!a || a.hidden || !t) return false;
        a.target = t; a.okFlag = ok; a.vct = 95; a.first = false;
        this.begin(a, 1); return true;
      }
      case 'B#': {   // B#|a出手|d目标|f成功：跑过去出手，冒 Get/Fail；偷到就背过身跑出画面（目标生气），没偷到走回去（原版 ATT_STEAL，monster 100~104）
        const t = this.actors.get(c.num()); const ok = c.num();
        if (!a || a.hidden || !t) return false;
        a.target = t; a.okFlag = ok; a.vct = 100; a.first = false; a.isMaster = true;
        this.begin(a, 1); return true;
      }
      case 'B%': {   // B%|编号|种类：头上冒“Capture Up!”，停 60 拍（原版 ATT_TALK，monster 110）
        c.num();
        if (!a || a.hidden) return false;
        this.icon(a, ICON.CAPTURE_UP, -64);
        a.vct = 110; a.stimer = 60;
        this.begin(a, 1); return true;
      }
      case 'BL': {   // BL|r目标|h血：救活，当场站起来（原版 master case ATT_LIFE，不等）
        const hp = c.num();
        if (!a) return false;
        a.life = Math.min(Math.max(hp, 0), a.maxLife || hp);
        a.vct = 0; a.act = ANIM.STAND; a.first = false; a.restart(); a.pattern(true);
        return false;
      }
      case 'BT': {   // BT|a出手|r目标|f成功：跑过去（35）、出手（36）、拖回来（38）
        const t = this.actors.get(c.num()); const kind = c.num();
        if (!a || !t || a.hidden || t.hidden) return false;
        a.target = t; a.kind = kind; a.first = false; a.broke = false; a.vct = 35;
        this.begin(a, 1); return true;
      }
      case 'BE': {   // BE|e出手|f成功：原地越跑越快（52），成功跑出画面（50），失败慢下来垂头丧气（53、54）；宠物跟着
        const ok = c.num();
        if (!a || a.hidden) return false;
        a.kind = ok; a.first = false; a.vct = 52;
        const pet = who % 10 < 5 ? this.actors.get(who + 5) : undefined;
        a.pet = pet && !pet.hidden && pet.ako === 0 ? pet : null;
        this.begin(a, a.pet ? 2 : 1); return true;
      }
      case 'BS': {   // BS|s主人|f0 收回（60、61）；BS|s主人|f1|g造型|l等级|h血|名字|m最大血 派出（62、63）
        const f = c.num();
        if (!a) return false;
        if (f === 0) {
          const p = this.actors.get(who + 5);
          if (!p || p.hidden) return false;
          p.target = a; p.first = false; p.vct = 60;
          this.begin(p, 1); return true;
        }
        const gfx = c.num(), level = c.num(), hp = c.num(), name = c.raw(), maxHp = c.num();
        const p = this.hooks.spawn(who + 5, { gfx, level, hp, name, maxHp });
        if (!p) return false;
        p.target = a; p.first = false; p.vct = 62;
        p.x = a.x; p.y = a.y - 1; p.hidden = false;   // 从主人脚下出来（原版 62 第一拍才显示，这里先摆好，免得被当成不在场跳过）
        this.begin(p, 1); return true;
      }
      case 'B+': {   // B+|a出手|r目标|f标志|d伤害|p骑宠|e效果|s前段|h后段|FF：职业技能（原版 ATT_PROSKILL、monster PROSKILL）
        const tgt = this.actors.get(c.hitTarget());
        if (!a || !tgt || a.hidden) return false;
        [a.kind, a.pow, a.petPow, a.skill] = c.hit();
        const eff = c.num(), pre = c.num(), post = c.num();
        this.proNext = post > 0 && post < 0xffffffff ? post : 0;
        a.target = tgt; a.first = false; a.isMaster = true;
        for (const u of this.actors.values()) u.counterFlg = false;
        this.m = { busy: true, done: 0, cnt: 1, wait: 0, who: a };
        a.dir = a.baseDir; a.crs = DIR_TO_CRS[a.dir];   // 原版：先转向敌方
        if (pre > 0 && pre < 0xffffffff) {
          // 前段动画在出手的人头上 35（101631、101632 是 65）；效果 1 放完才冲出去，效果 2 一边放一边冲
          a.vct = eff === 2 ? 1 : 0;
          this.animFx(pre, a, 'magic', pre === 101631 || pre === 101632 ? -65 : -35, { done: () => { if (eff !== 2 && a.vct === 0) a.vct = 1; } });
        } else a.vct = 1;
        return true;
      }
      case 'B$': {   // B$|a出手|i5711438|m气|…：召唤咒术（原版 ATT_TOCALL；不是这个标记的不演）
        if (c.num() !== TOCALL_MAGIC_ID) return false;
        return this.startAttMagic(a, c, true);
      }
      case 'BJ': {   // BJ|a出手|m气|e自己身上的特效|e目标身上的特效|r目标…|FF：后面几段在特效放的时候再读（75、76）
        if (c.num() === ATTACK_MAGIC_ID) return this.startAttMagic(a, c);
        if (!a || a.hidden) return false;
        a.vct = 75;
        this.begin(a, 1); return true;
      }
      case 'BB': {   // BB|a出手|w武器(0 弓 1 投掷斧 2 石头 3 鞭炮)|r目标|f标志|d伤害|p骑宠|…|FF（原版 master case ATT_BOW）
        const w = c.num();
        if (!a || a.hidden) { c.chunk(); return false; }
        a.wtype = w; a.vct = w === 0 ? 32 : 30; a.stimer = 0; a.arrows = 1; a.first = false;
        const t = this.actors.get(c.hitTarget());
        [a.kind, a.pow, a.petPow, a.skill] = c.hit();
        if (!t) { c.chunk(); a.vct = 0; return false; }
        a.target = t;
        this.begin(a, 1); return true;
      }
      case 'BO': {   // BO|a出手|r目标|f标志|d伤害|p骑宠|…|FF：回力镖（70~73），目标在镖飞到的时候才读
        if (!a || a.hidden) { c.chunk(); return false; }
        a.wtype = 0;
        this.spr(SPR_BOOMERANG);
        a.vct = 70; a.first = false;
        this.begin(a, 1); return true;
      }
      case 'BD': return a ? this.damage(a, c) : false;
      case 'BM': {   // BM|r目标|状态号：0 解除；2 麻痹要停 60 拍（105）；别的挂上就接着演
        const st = c.num();
        if (!a) return false;
        if (st === 0) { this.clearStatus(a); return false; }
        if (st === 2) {
          if (a.life <= 0) return false;
          this.setStatus(a, st); a.vct = 105; a.stimer = 60;
          this.begin(a, 1); return true;
        }
        this.setStatus(a, st); return false;
      }
    }
    return false;
  }

  private damagePet(t: Actor, pet: number) {
    if (pet > 0 && t.petMaxLife > 0) t.petLife = Math.max(0, t.petLife - pet);
  }

  private healPet(t: Actor, pet: number) {
    if (pet > 0 && t.petMaxLife > 0) t.petLife = Math.min(t.petMaxLife, t.petLife + pet);
  }

  private damageHp(t: Actor, damage: number, pet: number, volley = false) {
    if (t.life <= 0) { if (!volley) this.m.done = this.m.cnt; return; }
    t.damage = damage; t.petDamage = pet;
    this.num(t, 6, -64);
    if (t.life > 0 && damage >= t.life) this.slow++;
    t.life = Math.max(0, t.life - damage);
    this.damagePet(t, pet);
    this.jujutsuMark(t);
    t.act = ANIM.DAMAGE; t.restart(); t.pattern(true);
    t.vct = volley ? 241 : 78; t.stimer = 0;
  }

  // Bb 每个攻击物件可以依次打多个目标。Bf 先发射火焰，再在该排分散。
  private petVolley(a: Actor, c: Cmd, fire: boolean) {
    const groups = new Map<number, { target: Actor; sprite: number; kind: number; damage: number; pet: number }[]>();
    let first: Actor | undefined;
    while (c.next('r')) {
      const target = this.actors.get(c.num());
      const id = fire ? groups.size : c.num();
      const [kind, damage, pet] = c.hit();
      const model = fire ? (first ? 101735 : 101734) : c.num();
      const sprite = fire ? model : VOLLEY_SPRITES[model] ?? model;
      const t = c.next('g') ? this.actors.get(c.num()) ?? target : target;
      if (fire && c.next('n')) c.num();
      if (!t || t.hidden) continue;
      first ??= t;
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id)!.push({ target: t, sprite, kind, damage, pet });
    }
    if (!first) return false;
    this.begin(a, groups.size);
    const origin = first;
    const send = (id: number, from: Actor) => {
      const hit = groups.get(id)!.shift();
      if (!hit) { this.m.done++; return; }
      const { target: t, sprite, kind, damage, pet } = hit;
      const x = from.x, y = from.y - 30;
      const frames = Math.max(1, Math.ceil(Math.hypot(t.x - x, t.y - 30 - y) / 15));
      let frame = 0;
      const e = this.animFx(sprite, t, 'magic', 0, {
        travel: frames, pos: () => {
          const k = ++frame / frames;
          return [x + (t.x - x) * k, y + (t.y - 30 - y) * k];
        },
        done: () => {
          if (kind & (ATT_REFLEX | ATT_BALLIA | ATT_ABSORPTION)) this.guardMark(kind, t);
          if (kind & ATT_DODGE) this.num(t, 0, -64);
          else if (kind & ATT_ABSORPTION) {
            t.life = Math.min(t.maxLife, t.life + damage);
            this.healPet(t, pet);
            t.damage = damage; t.petDamage = pet; this.num(t, 14, -64);
          } else if (!(kind & ATT_BALLIA)) this.damageHp(kind & ATT_REFLEX ? a : t, damage, pet, true);
          if (fire && id === 0) for (const i of groups.keys()) if (i) send(i, origin);
          send(id, t);
        },
      });
      e.anim!.dir = CRS_TO_DIR[radar(x, y, t.x, t.y - 30)[0]];
    };
    if (fire) {
      a.faceTo(first.x, first.y); a.act = ANIM.ATTACK; a.restart(); a.vct = 240;
      this.launchFire = () => send(0, a);
    } else for (const id of groups.keys()) send(id, a);
    return true;
  }

  /** 按位置取一条 BD 的参数段：r目标|种类|方向|数值|[p骑宠]|[m气]，避免数值 0xBA~0xBF 被误认成指令名截断 */
  private bdChunk(c: Cmd): string[] {
    const out: string[] = [];
    for (let k = 0; k < 4 && !c.done; k++) out.push(c.raw());
    if (c.next('p')) out.push(c.raw());
    if (c.next('m')) out.push(c.raw());
    return out;
  }

  /** BD|r目标|种类(0 血 1 气)|方向(0 减 1 加)|d数值|p骑宠：原版 master case ATT_DAMAGE。紧接着同种类同方向的 BD 一起冒数字 */
  private damage(a: Actor, c: Cmd): boolean {
    const kind = c.num(), up = c.num();
    a.vct = 79; a.stimer = 0;
    this.begin(a, 1);
    for (let t = a; ;) {
      const dmg = c.word();
      t.damage = Number.isNaN(dmg) ? 0 : dmg;
      t.petDamage = c.next('p') ? c.num() : 0;
      if (kind === 0 && up === 0) {         // 扣血：红字、受伤火花、受伤动作，停 60 拍；扣死了接着倒下
        this.damageHp(t, t.damage, t.petDamage);
      } else if (kind === 0 && up === 1) {  // 回血：绿字，音效 102
        this.num(t, 14, -64);
        t.life = Math.min(t.maxLife, t.life + t.damage);
        this.healPet(t, t.petDamage);
        this.effectSound(102, t.x);
      } else if (kind === 1 && up === 0) {  // 扣气：蓝字
        this.num(t, 16, -64);
      } else if (kind === 1 && up === 1) {  // 加气：黄字，音效 102
        this.num(t, 15, -64);
        this.effectSound(102, t.x);
      } else if (kind === 0 && up >= 2 && up <= 6) {
        // 2 回合补血（绿字数字，带 m 时下面一行黄字加气）、3 回避、4 攻、5 防、6 敏 上升/下降：原版 set_damage_num 颜色 36~40，绿字
        if (up === 2) {
          const mp = c.next('m') ? c.num() | 0 : 0;
          t.mpDamage = mp;
          t.life = Math.min(t.maxLife, t.life + (t.damage | 0));
          if (t.petDamage && t.petMaxLife > 0) t.petLife = Math.max(0, Math.min(t.petMaxLife, t.petLife + (t.petDamage | 0)));
        }
        this.num(t, 34 + up, -64);
        t.restart(); t.pattern(true);
        t.vct = 78; t.stimer = 0;
      } else {                              // 其它种类（原版要另开的技能才有）：只停 60 拍
        t.vct = 78; t.stimer = 0;
      }
      // 下一条也是 BD、种类和方向一样：一起演
      const save = c.i;
      if (c.command() === 'BD') {
        const s0 = c.i;
        const n = this.actors.get(c.num());
        if (n && c.num() === kind && c.num() === up) {
          const s2 = c.i; c.i = s0; this.hooks.other('BD', this.bdChunk(c)); c.i = s2;
          t = n; continue;
        }
      }
      c.i = save;
      break;
    }
    return true;
  }

  // 只清理本地动作。保留后续 BC、BA 和结算消息，由服务器校正血量和状态。
  abortMovie(reason: unknown) {
    console.warn('[battle] 跳过异常演出', reason, this.cmd?.i, this.m.who?.no, this.m.who?.vct);
    this.m = { busy: false, done: 0, cnt: 0, wait: 0, who: null };
    this.slow = this.proNext = 0;
    this.launchFire = this.drain = null;
    this.boundaries = [];
    this.flies = [];
    this.effects = [];
    for (const a of this.actors.values()) {
      a.sync = a.syncLeft = a.hitStop = 0;
      a.syncNext = a.syncFirst = a.target = null;
      a.isMaster = a.counterFlg = a.reflected = a.combo = false;
      a.status = null; a.boom = null;
      a.reverse = null;
      if (a.hidden) a.vct = 0;
      else if (a.life > 0) a.revive();
      else a.fall();
    }
    this.finishLine();
  }

  private finishLine() {
    this.cmd = null;
    if (this.kanji) { this.kanji = 0; this.hooks.text(null); }
    this.att = null; this.quake = 0;
    const r = this.resolveLine; this.resolveLine = null;
    r?.();
  }

  /** BH|a出手|r目标|f标志|d伤害|p骑宠伤害|…|FF（原版 master case ATT_HIT） */
  private startAttack(c: Cmd): boolean {
    const atk = this.actors.get(c.num());
    const tgt = this.actors.get(c.hitTarget());
    if (!atk || !tgt || atk.hidden) { c.chunk(); return false; }   // 场上没有这个人：跳过这条
    [atk.kind, atk.pow, atk.petPow, atk.skill] = c.hit();
    atk.target = tgt;
    atk.vct = 1; atk.first = false;
    atk.isMaster = true;
    this.m = { busy: true, done: 0, cnt: 1, wait: 0, who: atk };
    for (const a of this.actors.values()) { a.counterFlg = false; }
    return true;
  }

  /** BY|r目标|a出手|f标志|d伤害|p骑宠伤害|a出手|…|FF 合击（原版 master case ATT_SYNCHRONOUS）：
   *  几个人一起跑向同一个目标，到齐了一个接一个打；前面的打中只让目标定格（不出数字），最后一个打的时候伤害加总一次出数字 */
  private startCombo(c: Cmd): boolean {
    const tgt = this.actors.get(c.num());
    const list: Actor[] = [];
    let sum = 0, sumPet = 0;
    for (;;) {
      const no = c.num();
      if (no === 255 || no < 0) break;
      const a = this.actors.get(no);
      const [kind, pow, petPow, skill] = c.hit();
      if (!a || !tgt || a.hidden) continue;   // 原版：场上没有这个人（我们这边离场的人只是藏起来），这一段跳过
      a.kind = kind; a.pow = pow; a.petPow = petPow; a.skill = skill;
      if (!(kind & (ATT_REFLEX | ATT_ABSORPTION | ATT_BALLIA))) { sum += pow; sumPet += petPow; }   // 反弹、吸收、护盾的不算进合计
      a.target = tgt; a.vct = 1; a.first = false; a.sync = 1;
      list.push(a);
    }
    if (!tgt || !list.length) return false;
    const last = list[list.length - 1];
    last.sync = 2;
    if (sum) last.pow = sum;
    if (sumPet) last.petPow = sumPet;
    list.forEach((a, i) => { a.syncNext = list[i + 1] ?? null; });
    tgt.syncLeft = list.length; tgt.syncFirst = list[0];
    for (const a of this.actors.values()) a.counterFlg = false;
    list[0].isMaster = true;
    this.m = { busy: true, done: 0, cnt: list.length, wait: 0, who: list[0] };
    return true;
  }

  // ---------- 单位状态机（原版 monster，只做普通攻击用到的那些 case） ----------
  private monster(a: Actor) {
    if (a.hidden) return;
    const m = this.m;
    switch (a.vct) {
      case 0: {   // 待机：站着；有人正在跑过来打的时候，敌方的人转头看着他
        a.act = ANIM.STAND;
        if (a.appear > 0) { a.appear--; a.act = ANIM.WALK; }
        const w = m.who;
        if (w && w.vct === 1 && (w.no >= 10) !== (a.no >= 10) && w.x < SCREEN_W && w.x > 64) {
          const [c] = radar(a.x, a.y, w.x, w.y);
          if (Math.abs(c - a.crs) >= 2) { a.dir = CRS_TO_DIR[c]; a.crs = c; }
        }
        a.pattern(true);
        break;
      }
      case 1: {   // 前进：速度 32 朝目标跑，离 64 像素内停下出手
        const t = a.target!;
        a.spd = 32;
        const [c, d] = radar(a.x, a.y, t.x, t.y);
        a.crs = c; a.dir = CRS_TO_DIR[c];
        if (d <= 64) {
          a.first = false; a.hitStop = 0;
          if (a.sync) { a.vct = 19; t.syncLeft--; } else a.vct = 2;   // 合击：到了先站着等别人
        } else a.move();
        a.act = ANIM.WALK;
        a.pattern(true); a.pattern(true);   // 原版跑的时候动作也放两倍快
        break;
      }
      case 2: this.attack(a); break;
      case 3: {   // 打完停一下：再读下一段，同一人还有目标就接着打，FF 就回去
        if (--a.stimer > 0) break;
        if (a.sync) { a.faceTo(a.homeX, a.homeY); a.vct = 4; a.spd = 32; break; }   // 合击的人打完直接回去
        const c = this.cmd!;
        const no = c.hitTarget();
        if (no === 255 || no < 0) { a.faceTo(a.homeX, a.homeY); a.vct = 4; a.spd = 32; break; }
        const prev = a.target;
        const t = this.actors.get(no) ?? prev!;
        a.target = t;
        [a.kind, a.pow, a.petPow, a.skill] = c.hit();
        a.vct = t === prev ? 5 : 1;
        a.faceTo(t.x, t.y);
        break;
      }
      case 5: if (a.target!.vct === 0) a.vct = 1; break;   // 同一个目标还在后退，等它站稳再打
      case 19: {  // 合击：站着等，人到齐了第一个先打，后面的等前一个打中再上
        const t = a.target!;
        if (!t.syncLeft && t.syncFirst === a) { a.vct = 2; break; }
        a.act = ANIM.STAND; a.pattern(true);
        break;
      }
      case 4: {   // 走回原位
        const [c, d] = radar(a.x, a.y, a.homeX, a.homeY);
        a.crs = c; a.move();
        if (d <= a.spd / 4) {
          if ((a.isMaster || a.sync) && m.done !== m.cnt) m.done++;
          a.x = a.homeX; a.y = a.homeY; a.faceHome(); a.vct = 0;
        }
        a.act = ANIM.WALK; a.pattern(true); a.pattern(true);
        break;
      }
      case 10: this.hurt(a); break;
      case 11: {  // 挨打后定格并左右抖（每拍航向翻 180 度走 4 像素）
        if (a.damage) { a.move(); a.crs = (a.crs + 16) & 31; if (--a.stimer > 0) break; }
        if (a.reflected) {   // 打在镜子上：后面还有目标就站在原地接着打，没有就照常被打退
          a.reflected = false;
          if (!this.peekEnd()) {
            const c = this.cmd!;
            const t = this.actors.get(c.hitTarget());
            [a.kind, a.pow, a.petPow, a.skill] = c.hit();
            if (t) a.target = t;
            a.hitStop = 0; a.vct = 2; a.first = false; a.restart();
            break;
          }
        }
        if (a.counterFlg) { this.counter(a); break; }
        if (a.life <= 0) this.slow--;
        if (a.ako) { a.first = false; a.vct = 55; break; }
        a.spd = a.kaishin ? 35 : 28;
        a.vct = 12;
        break;
      }
      case 12: {  // 被打退：速度每拍减 2，减到负的停
        a.pattern(false); a.move(); a.spd -= 2;
        if (a.spd < 0) { a.spd = 10; a.vct = 13; a.stimer = 16; }
        break;
      }
      case 13: {  // 退完停 16 拍；活着走回去，死了慢慢走回去倒下
        if (--a.stimer > 0) break;
        if (a.life > 0) {
          // 合击里打在镜子上被退回来的人也走 4（回去时把 done 加一）
          if (a.isMaster || a.sync) { a.faceTo(a.homeX, a.homeY); a.spd = 32; a.vct = 4; } else { a.vct = 14; a.first = false; }
        } else {
          // 原版：出手的人或打在镜子上的人倒了，转向原位；镜子的只算自己这一个，出手的算整条完
          const refl = !!(a.kind & ATT_REFLEX) && (a.isMaster || a.sync);
          if (a.isMaster || refl) a.faceTo(a.homeX, a.homeY);
          if (refl) { if (m.done < m.cnt) m.done++; } else if (a.isMaster) m.done = m.cnt;
          a.vct = VCT_DIE;
        }
        break;
      }
      case 14: {  // 慢慢走回原位（速度 10）
        const [c, d] = radar(a.x, a.y, a.homeX, a.homeY);
        if (!a.first) { a.dir = CRS_TO_DIR[c]; a.first = true; }
        a.crs = c; a.move();
        if (d <= a.spd / 4) { a.x = a.homeX; a.y = a.homeY; a.vct = 0; a.spd = 32; a.crs = DIR_TO_CRS[a.dir]; }
        a.act = ANIM.WALK; a.pattern(true);
        break;
      }
      case 16: {  // 闪避：侧身往后走 20 拍
        a.act = ANIM.WALK; a.spd = 16; a.dir = (a.damageAng + 4) & 7;
        a.move(); a.pattern(true);
        if (++a.stimer === 20) { a.crs = (a.crs + 16) & 31; a.vct = 17; a.stimer = 0; }
        break;
      }
      case 17: {  // 站一下：等出手的人收招
        a.act = ANIM.STAND; a.pattern(true);
        a.stimer++;
        const go = a.first ? a.target?.vct !== 2 : a.stimer === 10;
        if (go) {
          if (a.isMaster && (this.cmd ? this.peekEnd() : true)) { a.stimer = 1; a.vct = 3; break; }
          a.vct = 18; a.stimer = 0;
        }
        break;
      }
      case 18: {  // 走回来 20 拍
        a.move(); a.act = ANIM.WALK; a.pattern(true);
        if (++a.stimer === 20) {
          if (a.isMaster) { a.stimer = 1; a.vct = 3; } else if (a.counterFlg) this.counter(a); else { a.x = a.homeX; a.y = a.homeY; a.vct = 0; }
        }
        break;
      }
      case 35: {  // 捕捉：速度 32 跑到目标 64 像素内
        const t = a.target!;
        a.spd = 32;
        const [c, d] = radar(a.x, a.y, t.x, t.y);
        a.crs = c;
        if (!a.first) { a.dir = CRS_TO_DIR[c]; a.first = true; }
        if (d <= 64) { a.vct = 36; a.first = false; } else a.move();
        a.act = ANIM.WALK; a.pattern(true); a.pattern(true);
        break;
      }
      case 36: {  // 出手：打中那一帧冒“Capture”，目标被抓住（45），两人都放慢到速度 8
        const t = a.target!;
        if (!a.first) { a.hit = 0; a.faceTo(t.x, t.y); a.first = true; }
        a.act = ANIM.ATTACK;
        if (a.pattern(false)) { a.vct = 37; a.first = false; a.stimer = 60; break; }
        if (a.hit && a.hit < 10100) {
          const se = this.hitSe(a.hit);
          if (se > 0) this.hooks.sound(se, a.x);
          this.icon(a, ICON.CAPTURE, -64);
          t.vct = 45; t.target = a;
          t.spd = a.spd = 8;
          a.hit = 0;
        }
        break;
      }
      case 37: if (a.stimer) a.stimer--; else a.vct = 38; break;   // 停 60 拍
      case 38: {  // 拖着目标走回原位；没抓到的目标每拍有 1/101 的机会挣脱
        const [c, d] = radar(a.x, a.y, a.homeX, a.homeY);
        a.crs = c; a.move();
        if (!a.first) { a.dir = CRS_TO_DIR[c]; a.first = true; }
        const t = a.target!;
        if (d <= a.spd / 4) {
          a.faceHome(); a.x = a.homeX; a.y = a.homeY;
          if (a.kind === 0) {
            if (t.vct === 45) { a.vct = 40; a.broke = false; } else a.vct = 42;
          } else {
            // 抓到了：冒“Get!!”，高兴 255 拍；原版记下现在的音乐、改放 0 号（sabgm_s0），高兴完再换回来
            a.vct = 44; this.icon(a, ICON.GET, -64); a.stimer = 255;
            a.damage = this.hooks.bgm(0);
          }
        }
        if (a.kind === 0 && t.vct === 45 && rnd(0, 100) === 0) { a.vct = 40; a.broke = true; }
        a.act = ANIM.WALK; a.pattern(true);
        if (a.spd === 32) a.pattern(true);
        break;
      }
      case 40: {  // 没抓到：目标走回去（46），自己冒“Fail”生气 100 拍；中途挣脱的先转过身
        const t = a.target!;
        t.vct = 46; t.first = false;
        this.icon(a, ICON.FAIL, -64);
        a.stimer = 100;
        if (a.broke) a.dir = (a.dir + 4) & 7;
        a.vct = 41;
        break;
      }
      case 41:
        if (!--a.stimer) {
          if (a.broke) { a.vct = 38; a.dir = (a.dir + 4) & 7; a.spd = 32; a.first = true; } else a.vct = 42;
          a.act = ANIM.WALK;
        } else a.act = ANIM.ANGRY;
        a.pattern(true);
        break;
      case 42:    // 站着等目标走回去
        a.act = ANIM.STAND; a.pattern(true);
        if (a.target!.vct === 0) { m.done = m.cnt; a.vct = 0; }
        break;
      case 44:    // 抓到了：高兴 255 拍
        if (!--a.stimer) { m.done = m.cnt; a.vct = 0; this.hooks.bgm(a.damage); }
        a.act = ANIM.HAPPY; a.pattern(true);
        break;
      case 45: {  // 被抓住：跟着拖走，一边转圈一边受伤动作；抓的人站定了就消失
        const w = a.target!;
        if (w.vct === 38) { const [c] = radar(a.x, a.y, w.x, w.y); a.crs = c; a.move(); }
        if (w.vct === 0) { a.hidden = true; return; }
        a.act = ANIM.DAMAGE; a.dir = (a.dir + 1) & 7;
        a.pattern(true);
        break;
      }
      case 46: {  // 挣脱后速度 16 走回原位
        const [c, d] = radar(a.x, a.y, a.homeX, a.homeY);
        a.crs = c; a.spd = 16; a.move();
        if (!a.first) { a.dir = CRS_TO_DIR[c]; a.first = true; }
        if (d <= a.spd / 4) { a.faceHome(); a.x = a.homeX; a.y = a.homeY; a.vct = 0; }
        a.act = ANIM.WALK; a.pattern(true);
        break;
      }
      case 50: {  // 逃跑成功：速度 16 背过身跑出画面
        if (!a.first) {
          a.spd = 16;
          const away = (a.baseDir + 4) & 7;
          a.crs = DIR_TO_CRS[away];
          if (a.life > 0) a.dir = away;
          a.first = true;
        }
        a.move();
        if (a.life > 0) { a.act = ANIM.WALK; a.pattern(true, 1); }
        if (a.x > SCREEN_W + SCREEN_OUT || a.x < -SCREEN_OUT) { a.hidden = true; a.vct = 0; m.done++; }
        break;
      }
      case 52: {  // 逃跑：冒“Escape”，背过身原地跑，每 8 拍跑快一点
        if (!a.first) {
          if (a.life <= 0) { if (a.pet) { a.pet.vct = 50; a.pet.first = false; } a.vct = 50; break; }
          this.icon(a, ICON.ESCAPE, -64);
          a.dir = (a.baseDir + 4) & 7;
          a.stimer = 12; a.counterTim = 0;
          a.act = ANIM.WALK; a.first = true;
        }
        a.pattern(true, a.stimer);
        a.counterTim = (a.counterTim + 1) & 7;
        if (!a.counterTim && --a.stimer === 1) {
          if (a.kind === 0) a.vct = 53;
          else { a.vct = 50; a.first = false; if (a.pet) { a.pet.vct = 50; a.pet.first = false; } }
        }
        break;
      }
      case 53:    // 没逃掉：慢下来，冒“Fail”
        a.pattern(true, a.stimer);
        a.counterTim = (a.counterTim + 1) & 7;
        if (!a.counterTim && ++a.stimer === 12) { a.stimer = 60; a.vct = 54; this.icon(a, ICON.FAIL, -64); }
        break;
      case 54:    // 垂头丧气 60 拍，转回原朝向
        a.act = ANIM.SAD; a.pattern(false);
        if (!--a.stimer) { m.done += a.pet ? 2 : 1; a.faceHome(); a.vct = 0; }
        break;
      case 60: {  // 收回宠物：主人冒“Come!”，停 40 拍（音效 216）
        const w = a.target!;
        if (!a.first) { this.icon(w, ICON.COME, -64); a.stimer = 40; this.hooks.sound(216, a.x); w.faceHome(); a.first = true; }
        if (!--a.stimer) { a.first = false; a.vct = 61; }
        a.pattern(true);
        break;
      }
      case 61: {  // 速度 12 走回主人身上消失
        const w = a.target!;
        a.spd = 12;
        const [c, d] = radar(a.x, a.y, w.homeX, w.homeY);
        a.crs = c;
        if (!a.first) { if (a.life > 0) { a.dir = CRS_TO_DIR[c]; a.act = ANIM.WALK; } a.first = true; }
        a.move();
        if (d <= a.spd / 4) { a.hidden = true; a.vct = 0; m.done = m.cnt; break; }
        a.pattern(true);
        break;
      }
      case 62: {  // 派出宠物：主人冒“Go!”，宠物从主人脚下出来，停 40 拍（音效 216）
        const w = a.target!;
        if (!a.first) {
          this.icon(w, ICON.GO, -64); w.faceHome();
          a.x = w.x; a.y = w.y - 1; a.hidden = false; a.spd = 12;
          a.faceTo(a.homeX, a.homeY);
          a.act = ANIM.STAND; a.restart(); a.ako = 0; this.clearStatus(a);
          this.hooks.sound(216, a.x);
          a.stimer = 40; a.first = true;
        }
        if (!--a.stimer) { a.first = false; a.vct = 63; }
        a.pattern(true);
        break;
      }
      case 63: {  // 速度 12 走到自己的站位
        const [c, d] = radar(a.x, a.y, a.homeX, a.homeY);
        a.crs = c; a.move();
        if (d <= a.spd / 4) { a.x = a.homeX; a.y = a.homeY; a.faceHome(); a.vct = 0; m.done = m.cnt; }
        a.act = ANIM.WALK; a.pattern(true);
        break;
      }
      case 80: {  // 钻进地里：背过身（速度 32）走出画面就停，不藏（原版不藏，下回合 BI 从角上冒出来）
        if (!a.first) { a.dir = (a.baseDir + 4) & 7; a.crs = DIR_TO_CRS[a.dir]; a.spd = 32; a.act = ANIM.WALK; a.first = true; }
        a.move();
        if (a.x > SCREEN_W + SCREEN_OUT || a.x < -SCREEN_OUT) { a.vct = 0; m.done = m.cnt; }
        a.pattern(true);
        break;
      }
      case 82: {  // 换装备：背过身坐 60 拍，换造型，转回来站着
        if (!a.first) { a.dir = (a.baseDir + 4) & 7; a.crs = DIR_TO_CRS[a.dir]; a.act = ANIM.SIT; a.restart(); a.pattern(true); a.stimer = 60; a.first = true; }
        if (!--a.stimer) {
          this.hooks.gfx(a.no, a.newGfx);
          a.faceHome(); a.act = ANIM.STAND; a.restart(); a.pattern(true);
          a.vct = 0; m.done = m.cnt;
        }
        break;
      }
      // 原版客户端开了 _SKILL_ROAR（version.h），BQ 走那一支：走过去不转头，站着时是挨打动作，然后速度 60 背过身跑掉
      case 87: {  // 宠物离开：速度 32 走到主人身边（64 以内），朝向不变
        const w = this.actors.get(a.no - 5) ?? a;
        a.spd = 32;
        const [c, d] = radar(a.x, a.y, w.x, w.y);
        a.crs = c;
        if (d <= 64) { a.first = false; a.vct = 88; } else a.move();
        a.act = ANIM.WALK; a.pattern(true); a.pattern(true);
        break;
      }
      case 88: {  // 挨打的样子站 40 拍，冒“Leave!”，背过身
        if (!a.first) { a.stimer = 40; a.spd = 60; a.act = ANIM.DAMAGE; a.first = true; }
        if (!a.stimer--) {
          a.vct = 89; a.stimer = 40;
          this.icon(a, ICON.LEAVE, -64);
          a.dir = (a.baseDir + 4) & 7; a.crs = DIR_TO_CRS[a.dir];
        }
        a.pattern(true);
        break;
      }
      case 89: {  // 再停 40 拍，然后（速度 60）走出画面，消失
        if (a.stimer) { a.stimer--; break; }
        a.move();
        if (a.x > SCREEN_W + SCREEN_OUT || a.x < -SCREEN_OUT) { a.hidden = true; a.vct = 0; m.done = m.cnt; break; }
        a.act = ANIM.WALK; a.pattern(true, 1);
        break;
      }
      case 95: {  // 带走同伴：速度 32 追着目标跑，到了（64 以内）成功的话目标跟着一起走
        const t = a.target!;
        if (!a.first) { const [c] = radar(a.x, a.y, t.homeX, t.homeY); a.crs = c; a.dir = CRS_TO_DIR[c]; a.act = ANIM.WALK; a.spd = 32; a.first = true; }
        const [c, d] = radar(a.x, a.y, t.x, t.y);
        a.crs = c; a.move();
        if (d <= 64) { a.vct = 96; if (a.okFlag) { t.vct = 98; t.spd = a.spd; t.crs = a.crs; } }
        a.pattern(true); a.pattern(true);
        break;
      }
      case 96: {  // 接着往前走出画面（上下左右任一边），消失；带走的也消失
        a.move(); a.pattern(true); a.pattern(true);
        if (a.x > SCREEN_W + SCREEN_OUT || a.x < -SCREEN_OUT || a.y > SCREEN_H + SCREEN_OUT || a.y < -SCREEN_OUT) {
          a.hidden = true; a.vct = 0; m.done = m.cnt;
          if (a.okFlag) { const t = a.target!; t.hidden = true; t.vct = 0; }
        }
        break;
      }
      case 98: a.move(); break;   // 被带走：跟着走（不换动作）
      case 100: { // 偷东西：速度 32 追着目标跑，到了出手
        const t = a.target!;
        if (!a.first) { const [c] = radar(a.x, a.y, t.homeX, t.homeY); a.crs = c; a.dir = CRS_TO_DIR[c]; a.act = ANIM.WALK; a.spd = 32; a.first = true; }
        const [c, d] = radar(a.x, a.y, t.x, t.y);
        a.crs = c; a.move();
        if (d <= 64) { a.vct = 101; a.first = false; }
        a.pattern(true); a.pattern(true);
        break;
      }
      case 101:   // 出手动作放一遍
        if (!a.first) { a.act = ANIM.ATTACK; a.first = true; }
        if (a.pattern(false)) { a.restart(); a.vct = 102; a.first = false; }
        break;
      case 102: { // 冒 Get!!（偷到）或 Fail（没偷到），停 30 拍；偷到背过身跑，目标生气；没偷到走回去
        if (!a.first) { a.stimer = 30; this.icon(a, a.okFlag ? ICON.GET : ICON.FAIL, -64); a.first = true; }
        if (--a.stimer === 0) {
          if (a.okFlag) {
            a.vct = 103; a.dir = (a.baseDir + 4) & 7; a.crs = DIR_TO_CRS[a.dir];
            a.target!.vct = 104;
          } else { a.faceTo(a.homeX, a.homeY); a.spd = 32; a.vct = 4; }
        }
        break;
      }
      case 103:   // 偷到了跑出画面，消失；目标消气站好
        a.move();
        if (a.x > SCREEN_W + SCREEN_OUT || a.x < -SCREEN_OUT) { a.hidden = true; a.vct = 0; m.done = m.cnt; a.target!.vct = 0; break; }
        a.act = ANIM.WALK; a.pattern(true, 1);
        break;
      case 104: a.act = ANIM.ANGRY; a.pattern(true); break;   // 被偷的人生气
      case 110:   // Capture Up：停 60 拍
        if (!--a.stimer) { m.done = m.cnt; a.vct = 0; }
        break;
      case 240: {
        a.hit = 0;
        const ended = a.pattern(false);
        if (ended || (a.hit >= 10000 && a.hit < 10100)) {
          this.launchFire?.(); this.launchFire = null;
        }
        if (ended) { a.vct = 0; a.faceHome(); }
        break;
      }
      case 30: {  // 投掷斧、石头、鞭炮：转向目标放投掷动作，打中帧扔出去（一次一个目标）
        const t = a.target!;
        if (!a.first) { a.faceTo(t.x, t.y); a.act = a.wtype === 0 ? ANIM.ATTACK : ANIM.THROW; a.first = true; }
        a.hit = 0;
        if (a.pattern(false)) { a.restart(); a.vct = 31; a.first = false; break; }
        if (a.hit >= 10000 && a.hit < 10100) { a.stimer = 0; this.throwFly(a); }
        break;
      }
      case 31: {  // 等扔出去的落地（影子把 stimer 设成 1），再读下一个目标，FF 就收
        a.act = ANIM.STAND; a.pattern(true);
        if (!a.stimer) break;
        const c = this.cmd!;
        const no = c.hitTarget();
        if (no === 255 || no < 0) { m.done = m.cnt; a.vct = 0; break; }
        a.vct = 30; a.first = false;
        a.target = this.actors.get(no) ?? a.target;
        [a.kind, a.pow, a.petPow, a.skill] = c.hit();
        break;
      }
      case 32: {  // 弓：拉弓，每到打中帧射一支，马上读下一个目标、倒回三帧接着射
        const t = a.target!;
        if (!a.first) { a.faceTo(t.x, t.y); a.act = ANIM.ATTACK; a.first = true; }
        a.hit = 0;
        if (a.pattern(false)) { a.vct = 33; break; }
        if (a.hit >= 10000 && a.hit < 10100) {
          this.throwFly(a);
          const c = this.cmd!;
          const no = c.hitTarget();
          if (no !== 255 && no >= 0) {
            a.back(3);
            a.arrows++;
            a.first = false;
            a.target = this.actors.get(no) ?? a.target;
            [a.kind, a.pow, a.petPow, a.skill] = c.hit();
          }
        }
        break;
      }
      case 33:    // 射完站着，等每支箭都落定
        a.act = ANIM.STAND; a.pattern(true);
        if (a.stimer >= a.arrows) { m.done = m.cnt; a.vct = 0; }
        break;
      case 70: {  // 回力镖：朝目标那一排的第一个点转身，打中帧扔出去
        if (!a.first) {
          const row = Math.floor(this.peekNum() / 5);
          const [px, py] = this.boomPoint(a.no >= 10, a.no, row, false);
          a.faceTo(px, py); a.crsOld = a.crs;
          a.act = a.wtype === 0 ? ANIM.ATTACK : ANIM.THROW;
          a.first = true;
        }
        a.hit = 0;
        if (a.pattern(false)) { a.restart(); a.vct = 71; break; }
        if (a.hit >= 10000 && a.hit < 10100) this.throwBoomerang(a);
        break;
      }
      case 71: {  // 站着，眼睛跟着镖转（每 2 拍转一格，差 2 格以上才换朝向）
        a.act = ANIM.STAND;
        const b = a.boom;
        if (b) {
          radar2(a, b.x, b.y, 2);
          if (Math.abs(a.crs - a.crsOld) >= 2) { a.dir = CRS_TO_DIR[a.crs]; a.crsOld = a.crs; }
        }
        a.pattern(true);
        break;
      }
      case 72:    // 接住：挥手动作，停 16 拍
        a.act = ANIM.HAND; a.pattern(true);
        a.vct = 73; a.stimer = 16;
        break;
      case 73:
        if (!--a.stimer) { m.done = m.cnt; a.vct = 0; a.faceHome(); }
        break;
      case 75: {  // 精灵：转回原朝向，在自己身上放特效（读 e 第一段），放完再在每个目标身上放（76、77）
        a.faceHome();
        const no = this.cmd!.num();
        this.magic(a, no, true);
        a.vct = 0; a.restart(); a.pattern(true);
        break;
      }
      case ATTACK_MAGIC_CASE: {   // 攻击魔法：转回原朝向，有前段特效就在自己身上放（放完主特效才开始）
        a.faceHome(); a.crsOld = a.crs;
        const g = this.att;
        if (g && g.pre !== -1) {
          // 原版开了 _BATTLESKILL：前段是 101120（施法的圈）时照“前层”画在所有人前面或脚下，别的前段紧贴在出手的人前面
          this.animFx(g.pre, a, 'magic', g.psy, { offX: g.psx, layer: g.pre !== 101120 ? 'over' : g.preOn === 1 ? undefined : 'under', done: () => { g.runPre = true; } });
        }
        a.vct = 0; a.restart(); a.pattern(true);
        break;
      }
      case ATTACK_MAGIC_CASE + 4: {   // 攻击魔法打中：原地抖 40 拍（每拍掉头走一步），打死的就地倒下
        if (a.stimer > 40) a.stimer = 0;
        a.stimer++;
        a.crs = (a.crs + 16) & 31; a.move();
        const g = this.att;
        if (a.stimer === 40) {
          if (a.life <= 0) { a.vct = VCT_DIE + 1; this.slow--; } else a.vct = 0;
          a.crs = DIR_TO_CRS[a.baseDir]; a.move();
          if (g) g.finished++;
        }
        if (g && g.info.length === g.finished) this.endAttMagic();
        break;
      }
      case ATTACK_MAGIC_CASE + 5:   // 攻击魔法没打中（伤害 0）：站 60 拍，还要等后续目标
        if (a.stimer > 60) a.stimer = 0;
        if (++a.stimer === 60) { a.vct = 0; if (this.att && ++this.att.finished === this.att.info.length) this.endAttMagic(); }
        break;
      case 241:   // 群攻由最后一个攻击物件结束，目标只负责受伤动作
      case 78:    // 扣血后停 60 拍；扣死了就地倒下
        if (++a.stimer === 60) {
          if (a.vct === 78) m.done = m.cnt;
          a.stimer = 0;
          if (a.life <= 0) { a.vct = VCT_DIE + 1; this.slow--; } else a.vct = 0;
        }
        break;
      case 79:    // 回复后停 60 拍
        if (++a.stimer === 60) { a.vct = 0; m.done = m.cnt; }
        a.pattern(true);
        break;
      case 105:   // 麻痹：停 60 拍
        if (!--a.stimer) { m.done = m.cnt; a.vct = 0; }
        break;
      case 55: this.flyAway(a); break;
      case VCT_DIE: {   // 打死：慢慢（速度 4）走回原位，走路动作隔拍才动
        a.spd = 4;
        const [c, d] = radar(a.x, a.y, a.homeX, a.homeY);
        a.crs = c; a.move();
        if (d <= a.spd / 4) { a.x = a.homeX; a.y = a.homeY; a.vct = VCT_DIE + 1; }
        a.act = ANIM.WALK;
        if (this.tickNo & 1) a.pattern(true);
        break;
      }
      case VCT_DIE + 1: {   // 倒下动作放一遍，然后躺着（音效 6）
        a.act = ANIM.DEAD;
        if (a.pattern(false)) { a.vct = VCT_DIE + 2; this.piyo(a); this.hooks.sound(6, a.x); }
        break;
      }
      case VCT_DIE + 2: break;
    }
  }

  private peekNum() { const c = this.cmd!; const s = c.i; const n = c.num(); c.i = s; return n; }
  private peekEnd() { const c = this.cmd!; const s = c.i; const n = c.num(); c.i = s; return n === 255 || n < 0; }

  /** case 2 出手（原版 monster case 2 的普通攻击部分） */
  private attack(a: Actor) {
    if (a.hitStop) { if (--a.hitStop) return; }
    const t = a.target!;
    if (!a.first) {
      a.hit = 0;
      a.hitTiming = false;
      a.faceTo(t.x, t.y);
      // 下一段是反击：出手的人等着挨反击，不急着收
      const nf = a.isMaster && !a.sync ? this.cmd!.peekFlag() : 0;   // 合击不读反击
      if (nf & ATT_COUNTER) { a.counterFlg = true; t.counterFlg = true; a.stimer = 255; } else { a.counterFlg = false; t.counterFlg = false; a.stimer = 20; }
      // 原版 oft.cpp 的宠技图和职业技能命中前图，每次出手只挂一次。
      if (a.kind & (1 << 15)) this.animFx(101415, a, 'magic', -48);
      if (a.kind & ((1 << 16) | (1 << 21))) {
        const fx = ELEMENT_FX[a.skill - 70];
        if (fx) this.animFx(fx, a, 'magic', -48);
      }
      if (a.kind & (1 << 17)) this.icon(a, 25869, -48);
      if (a.kind & ((1 << 18) | ATT_EXPLODE)) {
        if (a.kind & ATT_EXPLODE) a.life = 1;
        this.animFx(101418, a, 'magic', -48);
      }
      if (a.kind & ATT_ATTPREPROSKILL && this.proNext) this.animFx(this.proNext, t, 'magic', -39);
      if (a.kind & ATT_G_CRASH) this.icon(a, ICON_GUARD_BREAK, -64 + 16);   // 破除防御：出手的人头上冒“Guard Break”
      a.first = true;
    }
    if (t.dead) {   // 目标已经倒了
      if (a.sync === 1) this.syncPass(a);   // 合击：照样叫下一个（原版开演前把倒下的目标 vct 归 0，不会走到这里；我们不让死人站起来，改成直接叫人，免得后面的人干站着）
      if (a.kind & ATT_COUNTER && !a.isMaster) a.vct = 0; else { a.vct = 3; a.stimer = 20; }
      return;
    }
    a.act = ANIM.ATTACK;
    if (a.pattern(false)) {   // 动作放完
      // 动作缺少最后的命中帧时也要交接，不能让余下的人一直停在 19。
      if (a.sync === 1) this.syncPass(a);
      if (a.kind & ATT_COUNTER && !a.isMaster) a.vct = 0; else a.vct = 3;
      return;
    }
    if (!a.hit) return;
    // 打中的那一帧
    const k = a.kind & ATT_TRAP ? a.kind | ATT_REFLEX : a.kind;
    if (k & (ATT_REFLEX | ATT_ABSORPTION | ATT_BALLIA)) this.guardMark(k, t);   // 镜子、护盾、吸收的图挂在目标身上
    // 打在镜子上：挨打的换成出手的人自己（原版 a1 = BODY_WORK(0,a0) = a0）
    t.deathFlag = !!(k & ATT_DEATH);   // 原版在换人之前记在原目标身上
    const v = k & ATT_REFLEX ? a : t;
    if (v === a) a.deathFlag = false;
    if (this.drain && a.hit < 10100 && a.isMaster) {
      const { hp, amount } = this.drain;
      this.drain = null;
      if (amount > 0) {
        const u = hp ? a : t;
        u.damage = amount; u.petDamage = 0;
        if (hp) u.life = Math.min(u.maxLife, u.life + amount);
        this.num(u, hp ? 14 : 16, hp ? -64 : -96);
      }
    }
    v.combo = false;
    if (k & ATT_DODGE) {   // 闪开了：对方侧身退一步，出手的人挥空（音效 8）；多段命中帧只触发一次闪避（原版 ATR_HIT_TIMING）
      if (!a.hitTiming) {
        a.hitTiming = true;
        v.vct = 16; v.crs = a.crs; v.damageAng = a.dir; v.stimer = 0; v.first = true; v.target = a;
        if (k & ATT_COUNTER) this.icon(a, 26507, -64 + 16);
        if (a.sync === 1) this.syncPass(a);   // 原版合击里闪开不叫下一个（服务端合击不发闪避）；这里叫上，免得后面的人干站着
      }
      a.hit = 0;
      this.hooks.sound(8, a.x);
      return;
    }
    if (a.hit < 10100 && k & ATT_CRUSH) this.icon19(v);   // 破防：头上 112 冒“Crush”
    v.ako = k & ATT_AKO2 ? 2 : k & ATT_AKO1 ? 1 : 0;
    if (a.hit >= 10100) {
      if (k & ATT_REFLEX) { a.hit -= 100; if (a.sync === 1) this.syncPass(a); }   // 连击打在镜子上：每下都算整下
      else v.combo = true;
    } else if (a.sync === 1) {   // 合击前面几个：目标只定格不出数字，叫下一个上
      if (!(k & ATT_REFLEX)) v.combo = true;
      this.syncPass(a);
    }
    v.damageAng = k & ATT_REFLEX ? (a.dir + 4) & 7 : a.dir;   // 反弹：往出手方向的反面退
    if (k & ATT_ABSORPTION) {   // 吸收：这一下变成回血，冒绿字
      if (a.sync ? a.hit >= 10000 && a.hit < 10100 : !v.combo) {
        v.damage = a.pow; v.petDamage = a.petPow;
        v.life = Math.min(v.maxLife || v.life + a.pow, v.life + a.pow);
        this.healPet(v, a.petPow);
        this.num(v, 14, -64);
        a.pow = 0; a.petPow = 0;
      }
    } else if (k & ATT_BALLIA) { a.pow = 0; a.petPow = 0; }   // 护盾：这一下不扣
    else if (!(k & ATT_NO_DAMAGE)) v.vct = 10;
    if (v === a && !a.sync && v.vct === 10) a.reflected = true;
    v.kaishin = !!(k & ATT_SATISFACTORY);
    v.damage = a.pow; v.petDamage = a.petPow;
    v.guard = !!(k & ATT_GUARD);
    if (k & ATT_ARRANGE) {
      if (!v.combo) this.icon(v, 26510, -64);
      v.act = ANIM.GUARD;
    }
    if (!v.combo) {
      if (k & (1 << 19)) this.animFx(101411, v, 'magic', -64);
      if (k & (1 << 20)) this.animFx(101416, v, 'magic', -64);
      if (k & ATT_ATTNEXTPROSKILL && this.proNext) this.animFx(this.proNext, v, 'magic', -39);
    }
    if ((v.life - v.damage <= 0 || (k & ATT_DEATH)) && !v.combo) v.kaishin = true;
    a.hitStop = v.kaishin ? HIT_STOP_TIM * 4 : HIT_STOP_TIM;
    if (v.damage || v.petDamage || k & (ATT_BALLIA | ATT_ABSORPTION)) {
      if (k & ATT_COUNTER && !v.combo) this.icon(a, 26507, -64 + 16);   // 反击的人头上冒“Counter!”
      const se = this.hitSe(a.hit);
      if (se > 0) this.hooks.sound(se, a.x);
      this.sparks(k, a.hitStop, v);
      if (v.combo) a.hitStop = a.sync ? 2 : HIT_STOP_TIM;
    }
    a.hit = 0;
    if (!(a.pow || a.petPow)) { a.hitStop = 0; if (!(k & ATT_NO_DAMAGE)) this.hooks.sound(8, a.x); }
  }

  /** 合击：轮到下一个人打（原版 VCT_NO(BODY_WORK(1)) = 2，COUNTER(p_master) 换成他） */
  private syncPass(a: Actor) {
    const n = a.syncNext;
    if (!n || n.vct !== 19) return;   // 已经叫过了（多段打中帧）就不再叫
    n.vct = 2; n.first = false;
    a.isMaster = false; n.isMaster = true;
    this.m.who = n;
  }

  /** 原版 play_damage：打中音效按“打中”标记分武器（10005 弓、10006 投掷斧不播近战打击音） */
  private hitSe(hit: number) {
    if (hit >= 10100) hit -= 100;
    return ({ 10000: 250, 10001: 254, 10002: 251, 10003: 251, 10004: 252, 10005: 0, 10006: 0, 10007: 254 } as Record<number, number>)[hit] ?? 250;
  }

  /** case 10 挨打 */
  private hurt(a: Actor) {
    if (!a.damage && a.life > 0 && !a.petDamage) {   // 没打中：Miss
      if (!a.combo) {
        this.num(a, 0, -64);
        const f = this.cmd ? this.cmd.peekFlag() : 0;
        if (f & ATT_COUNTER && a.counterFlg) { a.vct = 11; return; }
      }
      a.pattern(true);
      a.vct = 0;
      // 打在镜子上弹回 0：原版出手的人就站在对方面前不回去，整条卡住；我们让他照常收招（读下一段或走回去）
      if (a.reflected) { a.reflected = false; a.vct = 3; a.stimer = 20; }
      return;
    }
    if (a.guard) { if (!a.combo) this.icon(a, 26510, -64 + 16); a.act = ANIM.GUARD; } else a.act = ANIM.DAMAGE;
    a.dir = (a.damageAng + 4) & 7;            // 转过来对着打他的人
    a.crs = DIR_TO_CRS[a.damageAng];          // 往打来的方向退
    a.restart();
    a.pattern(false);
    a.vct = 11;
    a.stimer = a.combo ? 255 : a.kaishin ? HIT_STOP_TIM * 4 : HIT_STOP_TIM;
    if (a.reflected) a.stimer = HIT_STOP_TIM * 4;   // 打在镜子上：抖得久
    a.spd = 16;
    if (!a.combo) {
      this.num(a, 6, -64);
      a.life -= a.damage;
      this.damagePet(a, a.petDamage);
      if (a.life <= 0 || a.deathFlag) { a.life = 0; this.slow++; }   // 原版这里还会开 die_flash 闪屏，但那个函数开头就 return 了，实际不闪
    }
  }

  /** 挨打后反击（case 11 的 COUNTER_FLG 那段）：读反击那一段，原地打回去 */
  private counter(a: Actor) {
    const c = this.cmd!;
    const no = c.hitTarget();
    const t = this.actors.get(no);
    [a.kind, a.pow, a.petPow, a.skill] = c.hit();
    a.counterFlg = false;
    if (!t) { a.vct = 14; return; }
    a.target = t;
    a.dir = (a.damageAng + 4) & 7;
    a.hitStop = HIT_STOP_TIM;
    a.vct = 2; a.first = false; a.restart();
  }

  /** case 55 被打飞：速度 63 飞出画面，AKO1 撞墙弹三次（音效 11、66） */
  private flyAway(a: Actor) {
    if (!a.first) {
      a.spd = 63;
      a.stimer = a.ako === 2 ? 3 : 0;   // 借 stimer 记还能弹几次：AKO2 撞墙弹三次，AKO1 直接飞走（原版 LONG_WORK 从 0 或 3 数到 3）
      if (a.ako !== 2) this.hooks.sound(11, a.x);
      a.first = true;
    }
    a.move();
    if (a.stimer > 0) {
      let wall = -1;
      if ((a.crs < 8 || a.crs > 24) && a.y <= 0) wall = 0;
      else if (a.crs < 16 && a.crs > 0 && a.x >= SCREEN_W) wall = 1;
      else if (a.crs > 8 && a.crs < 24 && a.y >= SCREEN_H) wall = 2;
      else if (a.crs > 16 && a.x <= 0) wall = 3;
      if (wall >= 0) { a.crs = CRS_BOUND[wall][a.crs]; a.stimer--; this.hooks.sound(66, a.x); }
    } else if (a.x > SCREEN_W + SCREEN_OUT || a.x < -SCREEN_OUT || a.y > SCREEN_H + SCREEN_OUT || a.y < -SCREEN_OUT) {
      a.hidden = true;
      a.vct = VCT_DIE + 2;
      if (a.isMaster || this.m.who?.target === a) this.m.done = this.m.cnt;
    }
    a.act = ANIM.DAMAGE; a.pattern(true);
  }

  // ---------- 远程武器（原版 bow/stick_bow/axe/axe_shadow/stone/stone_shadow/firecracker_shadow/boomerang） ----------
  private mkFly(kind: FlyKind, img: number, x: number, y: number): Fly {
    const an = new Actor(-1, x, y, 0, 0, 0);
    an.act = ANIM.ATTACK;
    const e: Effect = { kind: 'anim', x, y, t: 0, life: 0, vct: 0, spd: 0, crs: 0, moves: false, anim: an, sprNo: img, mode: 'fly' };
    this.effects.push(e);
    const f = new Fly(kind, e);
    f.x = x; f.y = y;
    this.flies.push(f);
    return f;
  }
  /** 推一拍以后把位置交给画面 */
  private syncFly(f: Fly) { f.e.x = f.x; f.e.y = f.y; }

  /** 出手的打中帧：扔出影子（贴地直线飞）和本体（在影子上方划弧线），本体飞的拍数先算好，弧顶在一半处 */
  private throwFly(a: Actor) {
    const t = a.target!, w = a.wtype;
    this.hooks.sound(5, a.x);
    // 武器号不认识的按弓（原版 switch 的 default）
    const shadowKind: FlyKind = w === 1 ? 'axeShadow' : w === 2 ? 'stoneShadow' : w === 3 ? 'fireShadow' : 'bow';
    const shadowImg = w === 1 ? SPR_ONOKAGE : w === 2 || w === 3 ? 25786 : CG_ARROW_00 + (a.crs >> 1) + 20;
    const sh = this.mkFly(shadowKind, shadowImg, a.x, a.y);
    sh.dir = a.dir; sh.target = t; sh.shooter = a; sh.bits = a.kind; sh.pow = a.pow; sh.petPow = a.petPow;
    sh.an.dir = a.dir;
    sh.crs = DIR_TO_CRS[sh.dir]; sh.spd = 32; sh.move(); sh.move(); sh.move();
    const bodyKind: FlyKind = w === 1 ? 'axe' : w === 2 || w === 3 ? 'stone' : 'stickBow';
    const bodyImg = w === 1 ? SPR_ONO : w === 2 ? 25785 : w === 3 ? 24350 : CG_ARROW_00 + (a.crs >> 1);
    const b = this.mkFly(bodyKind, bodyImg, sh.x, sh.y);
    sh.img = bodyImg; sh.partner = b; b.partner = sh; b.target = t; b.shooter = a;
    b.dir = sh.dir; b.an.dir = sh.dir;
    // 影子要飞几拍：速度 32 一路追到 20 像素内
    let n = 0, x = sh.x, y = sh.y;
    for (; n < 400; n++) {
      const [c, d] = radar(x, y, t.x, t.y);
      if (d <= 20) break;
      const r = c / 32 * Math.PI * 2; x += Math.sin(r) * 8; y -= Math.cos(r) * 8;
    }
    sh.group = n || 1;
    b.spd = n >> 1; b.crs = 0;
    b.x = sh.x; b.y = sh.y - 28;
    this.syncFly(sh); this.syncFly(b);
  }

  /** 影子飞到了：结算这一下（各个影子共用的那段）。返回 dead（目标已倒）、dodge、miss、hit */
  private flyHit(f: Fly, se: number, dmgAng: number): 'dead' | 'dodge' | 'miss' | 'hit' {
    const t = f.target!, k = f.bits;
    if (t.life <= 0) return 'dead';
    if (k & (ATT_REFLEX | ATT_ABSORPTION | ATT_BALLIA)) this.guardMark(k, t);   // 远程打在镜子上也只挂图，照样打目标（原版远程不换人）
    t.combo = false;
    if (k & ATT_DODGE) {
      this.hooks.sound(8, f.x);
      t.vct = 16; t.crs = f.crs; t.damageAng = dmgAng; t.stimer = 0; t.first = false;
      return 'dodge';
    }
    if (!(k & (ATT_BALLIA | ATT_ABSORPTION)) && !f.pow && !f.petPow) { this.hooks.sound(8, f.x); this.num(t, 0, -64); return 'miss'; }
    if (k & ATT_CRUSH) this.icon19(t);
    t.ako = k & ATT_AKO2 ? 2 : k & ATT_AKO1 ? 1 : 0;
    t.deathFlag = !!(k & ATT_DEATH);
    if (t.deathFlag) t.life = 0;        // 原版这里直接把血设成 0：下面一定算“打死”，挨打时也不会当成 Miss
    t.damageAng = dmgAng;
    if (k & ATT_ABSORPTION) {   // 吸收：变成回血，冒绿字
      t.damage = f.pow; t.petDamage = f.petPow;
      t.life = Math.min(t.maxLife || t.life + f.pow, t.life + f.pow);
      this.healPet(t, f.petPow);
      this.num(t, 14, -64);
      f.pow = 0; f.petPow = 0;
    } else if (k & ATT_BALLIA) { f.pow = 0; f.petPow = 0; }   // 护盾：这一下不扣
    else t.vct = 10;
    t.kaishin = !!(k & ATT_SATISFACTORY);
    t.damage = f.pow; t.petDamage = f.petPow;
    t.guard = !!(k & ATT_GUARD);
    if (t.life - t.damage <= 0 || t.deathFlag) { f.died = true; t.kaishin = true; }
    f.hitStop = t.kaishin ? HIT_STOP_TIM * 4 : HIT_STOP_TIM;
    if (t.damage || t.petDamage || k & (ATT_BALLIA | ATT_ABSORPTION)) {
      if (k & ATT_COUNTER) this.effects.push({ kind: 'icon', img: 26507, x: f.x, y: f.y - 80, t: 0, life: 0, vct: 0, spd: DAMAGE_SPD, crs: 0, moves: false });
      this.hooks.sound(se, f.x);
      this.sparks(k, f.hitStop, t);
    }
    return 'hit';
  }
  /** 影子贴地追目标；到了返回 true，没到就走一步并记下这一步（本体跟着挪） */
  private shadowStep(f: Fly): boolean {
    const t = f.target!;
    const [c] = radar(f.x, f.y, t.x, t.y);
    f.crs = c;
    if (!--f.group) return true;
    const ox = f.x, oy = f.y;
    f.move();
    f.dx = f.x - ox; f.dy = f.y - oy;
    return false;
  }
  /** 本体划弧：先往上（航向 0）速度每拍减 step，减到 0 掉头往下（16）每拍加 step，再加上影子这一拍的位移 */
  private arc(f: Fly, step: number) {
    if (f.crs === 0) { if (f.spd === 0) f.crs = 16; else f.spd -= step; } else f.spd += step;
    f.move();
    f.x += f.partner!.dx; f.y += f.partner!.dy;
  }
  /** 目标站定了（回到 0）或倒了 */
  private settled(t: Actor | null) { return !t || t.hidden || t.vct >= VCT_DIE || t.vct === 0; }

  private stepFly(f: Fly) {
    switch (f.kind) {
      case 'bow': this.flyBow(f); break;
      case 'stickBow': this.flyStickBow(f); break;
      case 'axeShadow': this.flyAxeShadow(f); break;
      case 'axe': this.flyAxe(f); break;
      case 'stoneShadow': this.flyStoneShadow(f); break;
      case 'stone': this.flyStone(f); break;
      case 'fireShadow': this.flyFireShadow(f); break;
      case 'boomerang': this.flyBoomerang(f); break;
    }
    this.syncFly(f);
  }

  /** 箭影（bow）：到了结算；打中就变成插在身上的箭（stick_bow 1），没打中原地停一下消失，出手的人 stimer+1 */
  private flyBow(f: Fly) {
    switch (f.vct) {
      case 0: {
        if (this.shadowStep(f)) {
          const r = this.flyHit(f, 12, f.dir);
          if (r !== 'hit') {
            f.hitStop = r === 'dodge' ? 32 : HIT_STOP_TIM;
            f.vct = 1; f.setImg(f.img);
            break;
          }
          f.ox = rnd(0, 8) - 4; f.oy = rnd(0, 8) - 4 - 28;
          f.kind = 'stickBow'; f.vct = 1; f.setImg(f.img);
          f.y -= 28; f.spd = 40;
          f.partner = null;
        }
        f.an.act = ANIM.WALK; f.an.pattern(true);
        break;
      }
      case 1:
        if (--f.hitStop) break;
        f.stimer = f.bits & ATT_DODGE ? 32 : 64;
        f.vct = 2; f.hide();
        break;
      case 2:
        if (--f.stimer) break;
        f.shooter!.stimer++;
        f.kill();
        break;
    }
  }
  /** 箭（stick_bow）：0 在箭影上方划弧；1~3 插在挨打的人身上跟着走，他站定或倒下就算这支箭演完 */
  private flyStickBow(f: Fly) {
    if (f.vct === 0) {
      if (f.partner!.vct === 1 || f.partner!.kind !== 'bow') { f.kill(); return; }
      this.arc(f, 1);
      f.an.pattern(true);
      return;
    }
    const t = f.target!;
    if (f.vct === 2) { if (t.vct >= VCT_DIE + 1) { f.kill(); return; } }
    else if (f.vct === 3) { if (f.shooter!.vct === 0) { f.kill(); return; } }
    else if (t.vct >= VCT_DIE || t.vct === 0 || t.hidden) {
      f.shooter!.stimer++;
      if (t.hidden) f.hide();
      if (t.vct === 0 || t.hidden) { f.vct = 3; return; }
      f.vct = 2;
    }
    if (t.hidden) f.hide();
    f.x = t.x + f.ox; f.y = t.y + f.oy;
    const d = (t.dir + 4) & 7;
    f.setImg(CG_ARROW_00 + STICK_ANG[d]);
    f.crs = DIR_TO_CRS[t.dir]; f.spd = 40; f.move(); f.move();
    f.an.pattern(true);
  }
  /** 斧影（axe_shadow）：打中后斧头弹起来往前再飞 35 拍落地（音效 251），停 30 拍，等目标站定 */
  private flyAxeShadow(f: Fly) {
    const b = f.partner!;
    switch (f.vct) {
      case 0:
        if (this.shadowStep(f)) {
          const r = this.flyHit(f, 252, f.dir);
          if (r === 'hit') { f.hitStop = (f.hitStop / 4) | 0; f.vct = 3; b.vct = 1; b.an.act = 1; break; }
          f.hitStop = r === 'dodge' ? 32 : HIT_STOP_TIM;
          f.vct = 1; f.setImg(f.img);
          if (r !== 'dead') f.an.act = 1;
          if (r === 'dodge') f.move();
        }
        break;
      case 1:
        if (--f.hitStop > 0) break;
        f.an.act = 0;
        f.stimer = f.bits & ATT_DODGE ? 32 : 64;
        f.vct = 2; f.hide();
        break;
      case 2:
        if (--f.stimer) break;
        f.shooter!.stimer = 1;
        f.kill();
        break;
      case 3:
        if (--f.hitStop > 0) break;
        b.an.act = 0;
        f.group = 35; f.spd = 16;
        b.vct = 2; b.spd = 32; b.crs = 0;
        f.vct = 4;
        break;
      case 4: {
        const ox = f.x, oy = f.y;
        f.move(); f.dx = f.x - ox; f.dy = f.y - oy;
        if (!--f.group) { if (f.died) f.shooter!.stimer = 1; f.vct = 5; }
        break;
      }
      case 5:
        b.vct = 4;
        this.hooks.sound(251, f.x);
        f.vct = 6; f.stimer = 30;
        break;
      case 6:
        if (f.stimer) { f.stimer--; break; }
        f.hide(); b.hide();
        if (this.settled(f.target)) {
          if (!f.died) f.shooter!.stimer = 1;
          f.kill(); b.kill();
        }
        break;
    }
    f.an.pattern(true);
  }
  /** 斧头（axe）：0 划弧飞过去；3 打中后弹起（每拍 ±2）；4 落地躺着（动作 1） */
  private flyAxe(f: Fly) {
    const sh = f.partner!;
    switch (f.vct) {
      case 0: if (sh.vct === 1) { f.kill(); return; } this.arc(f, 1); break;
      case 2: f.vct = 3; break;
      case 3: if (sh.vct === 1) { f.kill(); return; } this.arc(f, 2); break;
      case 4: f.x = sh.x; f.y = sh.y; f.an.act = 1; break;
    }
    f.an.pattern(true);
  }
  /** 石影（stone_shadow）：打中后石头碎成两半（100506 碎裂动画），两半各往两边飞 10 拍落地（音效 251），躺 60 拍 */
  private flyStoneShadow(f: Fly) {
    const b = f.partner!;
    switch (f.vct) {
      case 0:
        if (this.shadowStep(f)) {
          const r = this.flyHit(f, 252, f.dir);
          if (r === 'hit') { f.vct = 3; b.vct = 1; break; }
          f.hitStop = r === 'dodge' ? 32 : HIT_STOP_TIM;
          f.vct = 1; f.setImg(f.img);
          if (r === 'dodge') f.move();
        }
        f.an.act = ANIM.WALK; f.an.pattern(true);
        break;
      case 1:
        if (--f.hitStop > 0) break;
        f.stimer = f.bits & ATT_DODGE ? 32 : 64;
        f.vct = 2; f.hide();
        break;
      case 2:
        if (--f.stimer) break;
        f.shooter!.stimer = 1;
        f.kill();
        break;
      case 3: {
        b.setImg(SPR_ISIWARE);
        if (!b.e.ready) break;   // 碎裂动画还没拿到
        if (b.an.spr && !b.an.pattern(false) && !b.an.pattern(false)) break;
        f.group = 10; f.spd = 6;
        f.crs = DIR_TO_CRS[f.dir];
        const d0 = f.crs, half = d0 >= 4 && d0 < 20;
        b.setImg(half ? 25784 : 25783);
        f.crs = (f.crs - 8) & 31;
        b.vct = 2; b.spd = 0; b.crs = 16; b.lie = 30;
        f.vct = 4;
        // 另一半：再来一对影子和碎块，往另一边飞（副碎块不重复驱动 shooter.stimer，避免击杀后串扰下一目标）
        const s2 = this.mkFly('stoneShadow', f.e.sprNo!, f.x, f.y);
        s2.dir = f.dir; s2.target = f.target; s2.shooter = null; s2.died = f.died; s2.bits = f.bits; s2.pow = f.pow; s2.petPow = f.petPow;
        s2.crs = (f.crs + 15) & 31; s2.spd = f.spd; s2.group = f.group; s2.vct = 4;
        const b2 = this.mkFly('stone', half ? 25783 : 25784, b.x, b.y);
        b2.partner = s2; s2.partner = b2;
        b2.vct = b.vct; b2.spd = b.spd; b2.crs = b.crs; b2.lie = 30;
        break;
      }
      case 4: {
        const ox = f.x, oy = f.y;
        f.move(); f.dx = f.x - ox; f.dy = f.y - oy;
        if (!--f.group) { f.wait = 60; f.land = true; f.vct = 7; }
        break;
      }
      case 5:
        f.hide(); b.vct = 4; f.vct = 6;
        break;
      case 6:
        if (this.settled(f.target)) {
          if (!f.died && f.shooter) f.shooter.stimer = 1;
          f.kill(); b.kill();
        }
        break;
      case 7:
        if (f.land) { f.land = false; this.hooks.sound(251, f.x); f.hide(); b.vct = 4; }
        if (!--f.wait) { if (f.died && f.shooter) f.shooter.stimer = 1; f.vct = 5; }
        break;
    }
  }
  /** 石头 / 碎块（stone）：0 划弧；3 碎块往下掉（每两拍加速 2）；4 落地躺 30 拍消失 */
  private flyStone(f: Fly) {
    const sh = f.partner!;
    switch (f.vct) {
      case 0: if (sh.vct === 1) { f.kill(); return; } this.arc(f, 1); break;
      case 2: f.vct = 3; break;
      case 3:
        if (sh.vct === 1) { f.kill(); return; }
        if (++f.cnt & 1) f.spd += 2;
        f.move(); f.x += sh.dx; f.y += sh.dy;
        break;
      case 4:
        if (f.lie && !--f.lie) f.hide();
        f.x = sh.x; f.y = sh.y;
        break;
    }
    // 停在 1 的时候是影子在推它的动作（碎裂、鞭炮），这里不再推，免得一拍推三次还绕回开头
    if (f.vct !== 1) f.an.pattern(true);
  }
  /** 鞭炮影（firecracker_shadow）：到了就藏起来，本体换成 101121 往右 50 放一遍（每帧 36），放完等目标站定 */
  private flyFireShadow(f: Fly) {
    const b = f.partner!;
    if (f.vct === 0) {
      if (this.shadowStep(f)) {
        f.vct = 1; b.vct = 1;
        f.shooter!.stimer = 0;
        f.hide();
        b.setImg(101121); b.x += 50;
      } else { f.an.act = ANIM.WALK; f.an.pattern(true); }
      return;
    }
    if (!b.e.ready || (b.an.spr && !b.an.pattern(false, 36))) return;
    if (this.settled(f.target)) {
      if (!f.died) f.shooter!.stimer = 1;
      f.kill(); b.kill();
    }
  }

  /** 回力镖扔出去（monster case 70 打中帧） */
  private throwBoomerang(a: Actor) {
    this.hooks.sound(5, a.x);
    const b = this.mkFly('boomerang', SPR_BOOMERANG, a.x, a.y);
    a.boom = b;
    b.shooter = a; b.dir = a.dir; b.an.dir = a.dir;
    b.row = Math.floor(this.peekNum() / 5);
    const enemy = a.no >= 10;
    b.turn = !enemy ? (b.row <= 1 ? 1 : 2) : (b.row <= 1 ? 2 : 1);
    b.group = enemy ? 1 : 0; b.place = PLACE_NO[a.no] ?? a.no;
    b.crs = DIR_TO_CRS[b.dir]; b.spd = 32; b.move(); b.move(); b.move();
    this.syncFly(b);
  }
  /** 回力镖先后飞向的两个点 */
  private boomPoint(enemy: boolean, no: number, row: number, second: boolean): [number, number] {
    const place = PLACE_NO[no] ?? no;
    const tb = !enemy ? (second ? BOOM_TBL2 : BOOM_TBL) : place >= 15 ? (second ? BOOM_TBL4B : BOOM_TBL3B) : (second ? BOOM_TBL4A : BOOM_TBL3A);
    const r = Math.max(0, Math.min(3, row));
    return [tb[r * 2], tb[r * 2 + 1]];
  }
  // 近距离急转时，固定转速会让镖绕目标打转。限制偏航在 45° 内，
  // 让每一步都靠近目标，远处仍按原来的速度拐弯。
  private steerBoomerang(f: Fly, x: number, y: number) {
    radar2(f, x, y, f.turn);
    const [to] = radar(f.x, f.y, x, y);
    const offset = ((f.crs - to + 48) % 32) - 16;
    if (Math.abs(offset) > 4) f.crs = (to + Math.sign(offset) * 4 + 32) % 32;
    f.move();
  }
  /** 回力镖（boomerang）：0 飞向第一个点（速度 40），1 拐向第二个点（减到 32），到了读目标；2 一个个追着打（加到 40），
   *  打完最后一个飞回出手的人，离 80 以内他挥手接（音效 14） */
  private flyBoomerang(f: Fly) {
    if (f.hitStop) { if (--f.hitStop) return; }
    const a = f.shooter!;
    switch (f.vct) {
      case 0: {
        const [px, py] = this.boomPoint(f.group === 1, a.no, f.row, false);
        if (!f.first) { f.spd = 40; f.crs = radar(f.x, f.y, px, py)[0]; f.first = true; } else radar2(f, px, py, f.turn);
        f.move();
        if (Math.hypot(px - f.x, py - f.y) < 20) f.vct = 1;
        break;
      }
      case 1: {
        if (f.spd !== 32) f.spd--;
        const [px, py] = this.boomPoint(f.group === 1, a.no, f.row, true);
        this.steerBoomerang(f, px, py);
        if (Math.hypot(px - f.x, py - f.y) < 40) {
          const c = this.cmd!;
          const no = c.hitTarget();
          if (no === 255 || no < 0) { this.m.done = this.m.cnt; a.vct = 0; a.boom = null; f.kill(); return; }
          f.target = this.actors.get(no) ?? null;
          [f.bits, f.pow, f.petPow] = c.hit();
          if (!f.target) { f.target = a; f.back = true; }   // 场上没有这个人：直接飞回去
          f.vct = 2;
        }
        break;
      }
      case 2: {
        if (f.spd !== 40) f.spd++;
        const t = f.target!;
        this.steerBoomerang(f, t.x, t.y);
        const d = Math.hypot(t.x - f.x, t.y - f.y);
        if (d > 1000) {   // 原版：离得太远（大于 1000）直接挪到目标右上方，改成往回飞
          f.back = true; f.caught = false; f.target = a;
          const k = (PLACE_NO[t.no] ?? t.no) === 17 ? 1 : 2;   // 原版看格子号
          f.x = t.x + 128 * k; f.y = t.y - 96 * k;
          return;
        }
        const wave = this.mapNo >= 148 && this.mapNo <= 150;   // 一直晃的那几张战场，接住、打中的距离放宽一半
        const near = f.back ? (wave ? 15 : 10) : (wave ? 30 : 20);
        if (d < 80 && f.back && !f.caught) { f.caught = true; a.vct = 72; this.hooks.sound(14, f.x); }
        if (d >= near) break;
        if (f.back) { a.boom = null; f.kill(); return; }
        f.caught = false;
        if (t.life <= 0) f.hitStop = HIT_STOP_TIM;
        else {
          const r = this.flyHit(f, 252, f.group === 0 ? 1 : 5);
          if (r === 'dodge') { t.crs = DIR_TO_CRS[f.group === 0 ? 3 : 7]; t.damageAng = CRS_TO_DIR[t.crs]; }
          if (r !== 'hit') f.hitStop = r === 'dodge' ? 0 : f.hitStop;
        }
        f.hitStop = (f.hitStop / 4) | 0;
        const c = this.cmd!;
        const no = c.hitTarget();
        if (no === 255 || no < 0) { f.target = a; f.back = true; }
        else {
          [f.bits, f.pow, f.petPow] = c.hit();
          const n = this.actors.get(no);
          if (n) f.target = n; else { f.target = a; f.back = true; }   // 场上没有这个人：当作打完了，飞回去
        }
        break;
      }
    }
    f.an.pattern(true);
  }

  // ---------- 动画特效（原版 monster 76/77、katino、piyo_loop） ----------
  private animFx(no: number, follow: Actor, mode: 'magic' | 'status' | 'piyo' | 'mark', offY: number, extra: Partial<Effect> = {}): Effect {
    const an = new Actor(-1, follow.x, follow.y + offY, 0, 0, 0);
    an.act = ANIM.ATTACK;
    const e: Effect = { kind: 'anim', x: an.x, y: an.y, t: 0, life: 0, vct: 0, spd: 0, crs: 0, moves: false, anim: an, sprNo: no, follow, offY, mode, ...extra };
    this.effects.push(e);
    return e;
  }
  // ---------- 攻击魔法（原版 BuildAttackMagicData、RunTimeMagic、monster 200~205） ----------
  /** BJ|a出手|i12345678|m气|前段|主|后段|方式|间隔|显示|x|y|前x|前y|后x|后y|前层|主层|后层|震|震起|震止|r目标…|FF|伤害段…|12345678| */
  /** tocall=true 是 B$：震止后面多“后段放完就消失”“召唤术编号”两段，收尾是 5711438 */
  private startAttMagic(a: Actor | undefined, c: Cmd, tocall = false): boolean {
    const v = () => c.word();
    // 旧表用 16 位补码存偏移（FFF8、FFCD），也有 32 位的 FFFFFFCE。只对坐标取符号。
    const offset = () => (v() << 16) >> 16;
    v();   // 出手的人剩的气
    const pre = v(), cur = v(), post = v(), type = v(), slice = v(), show = v(), sx = offset(), sy = offset(),
      psx = offset(), psy = offset(), qsx = offset(), qsy = offset(), preOn = v(), curOn = v(), postOn = v();
    v();   // 震不震（原版不看这个，只看起止时间）
    const qs = v(), qe = v();
    let callNo: number | undefined;
    if (tocall) { v(); callNo = v(); }   // wIsPostDisappear（原版读了没用上）、wToCallMagicNo
    const idx: number[] = [];
    for (;;) { const k = v(); if (k === 255 || Number.isNaN(k)) break; idx.push(k); }
    const info: AttMagic['info'] = [];
    for (;;) {
      const k = v();
      if (k === (tocall ? TOCALL_MAGIC_END : ATTACK_MAGIC_END) || Number.isNaN(k)) break;
      info.push([k, v(), v(), v()]);
    }
    // 范围魔法有时只预告主目标，邻位只出现在伤害段。漏掉它会一直等不到结算。
    for (const [key] of info) if (key >= 0 && key < 20 && !idx.includes(key)) idx.push(key);
    if (!a || a.hidden || !idx.length) return false;
    const attacks: AttMagic['attacks'] = [];
    if (show === 1) {
      // 原版画面上的固定点：我们把 0~9 号这一边整体右移了 80，打这一边的也跟着挪
      attacks.push({ idx: 20, x: sx + (idx[0] < 10 ? 80 : 0), y: sy, frame: 0 });
    } else if (type === 2 || type === 4) {   // 同时打：放在所有目标的正中间
      let mx = 0, my = 0, n = 0;
      for (const k of idx) { const t = this.actors.get(k); if (t) { mx += t.x; my += t.y; n++; } }
      attacks.push({ idx: 20, x: Math.trunc(mx / Math.max(1, n)) + sx, y: Math.trunc(my / Math.max(1, n)) + sy, frame: 0 });
    } else {   // 一个个打：每人身上放一次，间隔 slice 毫秒
      let count = 0;
      for (const k of idx) { attacks.push({ idx: k, x: sx, y: sy, frame: count }); count += slice >> 4; }
    }
    this.att = {
      tocall: callNo,
      pre, cur, post, type, slice, show, sx, sy, psx, psy, qsx, qsy, preOn, curOn, postOn,
      runPre: pre === -1, qsF: qs >> 4, qeF: qe >> 4, f1: 0, f2: 0,
      attacks, targets: idx, curAttack: 0, numAttackeds: 0, info, finished: 0,
    };
    a.vct = ATTACK_MAGIC_CASE;
    this.begin(a, 1);
    return true;
  }
  /** 原版 RunTimeMagic：等这条指令时每拍跑一次。管地震起止；前段放完后按拍数在目标身上放主特效 */
  private runAttMagic() {
    const g = this.att!;
    if (g.qsF === g.f1) { this.quake = 1; this.quakeNum = g.qeF - g.qsF; }
    if (g.qeF === g.f1) this.quake = 3;
    g.f1++;
    if (!g.runPre) return;
    while (g.curAttack < g.attacks.length && g.attacks[g.curAttack].frame <= g.f2) this.attFx(g, g.attacks[g.curAttack++]);
    g.f2++;
  }
  /** 主特效：idx 20 放在固定点（地震时跟着地面上下晃），否则跟着那个目标 */
  private attFx(g: AttMagic, at: AttMagic['attacks'][number]) {
    const layer = g.curOn === 1 ? undefined : 'under';
    const done = () => this.attHit(g, at.idx);
    if (at.idx === 20) {
      const anchor = new Actor(-1, at.x, at.y, 0, 0, 0);
      this.animFx(g.cur, anchor, 'magic', 0, { layer, done, pos: () => [at.x, at.y + (this.quaking ? RASTER_TBL[(this.piyoPoint + this.quakeCur) & 63] + 12 : 0)] });
      return;
    }
    const t = this.actors.get(at.idx);
    if (!t) { done(); return; }
    const p0 = g.attacks[0];   // 原版这里一律用第一个的偏移
    const e = this.animFx(g.cur, t, 'magic', p0.y, { offX: p0.x, layer, done });
    if (g.tocall != null && g.tocall !== 2 && at.idx < 20) { e.anim!.dir = at.idx < 10 ? 7 : 3; }
  }
  /** 主特效放完：没有后段就直接结算伤害，有后段就在每个目标身上放后段、放完再结算 */
  private attHit(g: AttMagic, idx: number) {
    if (this.att !== g) return;
    if (g.post === -1) {
      g.numAttackeds++;
      for (const k of idx === 20 ? g.targets : [idx]) this.attDamage(g, k, true);
    } else {
      for (const k of idx === 20 ? g.targets : [idx]) {
        const t = this.actors.get(k);
        const done = () => {
          if (this.att !== g) return;
          g.numAttackeds++; this.attDamage(g, k, false);
          if (g.numAttackeds === g.targets.length && !g.info.length) this.endAttMagic();
        };
        if (!t) { done(); continue; }
        this.animFx(g.post, t, 'magic', g.qsy, { offX: g.qsx, layer: g.postOn === 1 ? undefined : 'under', done });
      }
    }
    if (g.post === -1 && g.numAttackeds === g.attacks.length && !g.info.length) this.endAttMagic();
  }
  /** 结算这个目标对应的伤害段：红字（伤害 0 冒 Miss）、精灵火花、受伤动作，然后抖 40 拍（204）或站 60 拍（205） */
  private attDamage(g: AttMagic, key: number, canMiss: boolean) {
    for (const [k, no, dmg, pet] of g.info) {
      if (k !== key) continue;
      const t = this.actors.get(no);
      // 原版每个编号都有人；我们这边不在场或藏着的不会跑 204，直接算它抖完，免得整条魔法等不到头
      if (!t || t.hidden) { g.finished++; if (g.info.length === g.finished) this.endAttMagic(); continue; }
      t.damage = dmg; t.petDamage = pet; t.stimer = 0;
      const miss = canMiss && dmg === 0 && pet === 0;
      this.num(t, miss ? 0 : 6, -64);
      t.vct = miss ? ATTACK_MAGIC_CASE + 5 : ATTACK_MAGIC_CASE + 4;
      t.life -= dmg;
      this.damagePet(t, pet);
      this.jujutsuMark(t);
      if (t.life <= 0) { t.life = 0; this.slow++; }
      t.act = miss ? ANIM.STAND : ANIM.DAMAGE; t.restart(); t.pattern(true);
    }
  }
  private endAttMagic() {
    this.att = null;
    this.quake = 0;
    this.m.done = this.m.cnt;
  }
  /** 属性反转标记：头上 64 循环放，单位不在场就收（原版 set_attrib_reverse / attrib_reverse） */
  setReverse(a: Actor) {
    if (a.reverse) return;
    a.reverse = this.animFx(SPR_ZOKUSEI, a, 'mark', -64);
  }
  /** 单位身上的特效画在身体正中（原版 anim_y + 高/2） */
  private midY(a: Actor) { const f = a.frame ?? a.spr?.still; return f ? f.oy + (f.dy ?? 0) + f.h / 2 : -32; }
  /** 精灵特效：先在出手的人身上放一遍，放完读目标身上的特效号和目标，每个目标身上各放一遍，全部放完这条才算演完 */
  private magic(a: Actor, no: number, caster: boolean) {
    this.animFx(no, a, 'magic', this.midY(a), {
      speed: no === SPR_EFFECT01 ? 5 : 0,
      done: () => {
        if (!caster) { this.m.done = this.m.cnt; return; }
        const c = this.cmd!;
        const tno = c.num();
        let n = 0;
        for (;;) {
          const k = c.num();
          if (k === 255 || k < 0) break;
          const t = this.actors.get(k);
          if (t) { this.magic(t, tno, false); n++; }
        }
        if (!n) this.m.done = this.m.cnt;
      },
    });
  }
  /** 异常状态（set_single_jujutsu）：头上往上 64 挂一个循环动画，麻痹画在脚下 */
  private setStatus(a: Actor, st: number) {
    if (a.life === 0) return;
    const no = STATUS_SPR[st] ?? STATUS_SPR_EX[st];
    if (!no) return;
    this.clearStatus(a);
    a.status = this.animFx(no, a, 'status', no === SPR_SHOCK ? 0 : -64);
  }
  /** BC 包：没挂状态图的照状态位挂上（原版 set_bc 里 JUJUTSU_WORK 为空才挂） */
  bcStatus(a: Actor, flags: number) {
    if (a.status || a.dead || a.hidden) return;
    const st = bcStatus(flags);
    if (st) this.setStatus(a, st);
  }
  private clearStatus(a: Actor) {
    if (a.status) { const s = a.status; this.effects = this.effects.filter((e) => e !== s); a.status = null; }
  }
  /** 倒下后头上转圈的三颗星（set_piyo_loop），活过来或消失就收 */
  private piyo(a: Actor) {
    const f = a.frame ?? a.spr?.still;
    const ox = f ? f.ox + (f.dx ?? 0) + f.w / 2 : 0, oy = f ? f.oy + (f.dy ?? 0) : -64;
    for (let k = 0; k < 3; k++) this.animFx(SPR_STAR, a, 'piyo', oy, { vct: k * 20, crs: ox });
  }
  /** 精灵打中的火花（set_jujutsu_hit_mark）：25510 往下换两张，8 拍 */
  private jujutsuMark(t: Actor) {
    this.effects.push({ kind: 'spark', img: CG_HIT_MARK_32, imgStep: [CG_HIT_MARK_32, CG_HIT_MARK_32 - 1, CG_HIT_MARK_32 - 2], x: t.x, y: t.y - 32, t: 0, life: HIT_STOP_TIM, vct: 0, spd: 0, crs: 0, moves: false });
  }
  private stepAnim(e: Effect): boolean {
    const persistent = e.mode === 'status' || e.mode === 'mark';
    const r = this.stepAnim1(e);
    const an = e.anim!;
    for (const n of an.se) {
      if (!persistent) this.effectSound(n, e.x);
      else if (!e.sounded) this.hooks.sound(n, e.x);
    }
    if (persistent && an.se.length) e.sounded = true;
    an.se.length = 0;
    return r;
  }
  private stepAnim1(e: Effect): boolean {
    const an = e.anim!, w = e.follow!;
    if (e.mode === 'fly') {   // 飞行道具：只管把图拿来，位置、动作 Fly 自己推；拿不到图就不画，照样飞
      if (e.kill) return false;
      if (!e.ready) { const d = this.spr(e.sprNo!); if (d === undefined) return true; an.spr = d; an.restart(); an.show(); e.ready = true; }
      return true;
    }
    if (!e.ready) {   // 动作帧还没拿到就原地等；这个图号没有就收掉（精灵照样往下演）
      let d = this.spr(e.sprNo!);
      if (d === undefined) return true;
      // 旧表引用的扩展造型不在当前包时，用施技宠物自己的攻击帧。
      if (!d && e.travel && this.m.who?.spr) d = this.m.who.spr;
      if (!d) { if (e.mode === 'magic') e.done?.(); return false; }
      if (e.mode === 'magic') {
        const frames = d.actions?.[0]?.[an.dir]?.frames ?? Object.values(d.actions?.[0] ?? {})[0]?.frames;
        // 短特效在高速播放时可能早于首图解码结束。等首帧，但坏图不能卡住战斗。
        const first = frames?.[0] ?? d.still;
        if (first && this.hooks.imgReady && !this.hooks.imgReady(first.bmp) && e.t < 30) return true;
        if (!frames?.some(f => f.snd && SE_TABLE[f.snd])) this.effectSound(spellSound(e.sprNo!), e.x);
      }
      an.spr = d; e.ready = true;
      if (d.still) an.frame = d.still;
    }
    if (e.mode === 'piyo') {
      if (w.hidden || w.life !== 0) return false;
      const k = e.vct; e.vct = (k + 1) % 60;
      e.x = w.x + PIYO_H[k] + e.crs; e.y = w.y + PIYO_V[k] + e.offY!;
      an.pattern(true);
      return true;
    }
    if (e.mode === 'mark') {   // 属性反转标记：人倒下也挂着，离场或被打飞才收
      if (e.kill || w.hidden || w.vct === VCT_DIE + 2) { if (w.reverse === e) w.reverse = null; return false; }
      e.x = w.x; e.y = w.y + e.offY!;
      an.pattern(true);
      return true;
    }
    if (e.mode === 'status') {
      if (w.hidden || w.life === 0 || w.vct === VCT_DIE + 2) { if (w.status === e) w.status = null; return false; }
      e.x = w.x; e.y = w.y + e.offY!;
      an.pattern(true);
      return true;
    }
    if (e.pos) [e.x, e.y] = e.pos();
    else { e.x = w.x + (e.offX ?? 0); e.y = w.y + e.offY!; }
    if (e.travel !== undefined) {
      an.pattern(true);
      if (--e.travel > 0) return true;
      e.done?.(); return false;
    }
    if (an.spr?.still) {
      an.frame = an.spr.still;
      if (++e.vct < 30) return true;
      e.done?.(); return false;
    }
    if (an.pattern(false, e.speed)) { e.done?.(); return false; }
    return true;
  }

  // ---------- 飘字和火花（原版 set_damage_num / damage_num / set_hit_mark） ----------
  /** 数字：color 0 Miss（字图 26504）、6 伤害（红）、14 回复（绿）、15 加气（黄）、16 扣气（蓝） */
  num(a: Actor, color: number, vpos: number) {
    if (color === 0) { this.effects.push({ kind: 'icon', img: 26504, x: a.x, y: a.y + vpos, t: 0, life: 0, vct: 0, spd: DAMAGE_SPD, crs: 0, moves: true }); return; }
    if (color >= 36) {
      // 原版 damage_num case 36~40：绿字，左边对齐在 x-20（不居中）；数值是带正负号的
      const v = a.damage | 0, dir = v > 0 ? '上升' : '下降';
      const text = color === 36 ? (v ? String(v).padStart(4) : '') : color === 37 ? `回避 ${dir}` : `${'攻防敏'[color - 38]} ${dir}${v}％`;
      const mp = color === 36 && a.mpDamage ? String(a.mpDamage).padStart(4) : undefined;
      this.effects.push({ kind: 'num', text, sub: mp, left: true, color, x: a.x - 20, y: a.y + vpos, t: 0, life: 0, vct: 0, spd: DAMAGE_SPD, crs: 0, moves: true });
      return;
    }
    const sub = a.petDamage && (color === 6 || color === 14) ? String(a.petDamage) : undefined;   // 原版 6、14、15、16 骑着宠物都在下面另写一行；15、16 是加减气，不带宠物数
    this.effects.push({ kind: 'num', text: String(a.damage), sub, color, x: a.x, y: a.y + vpos, t: 0, life: 0, vct: 0, spd: DAMAGE_SPD, crs: 0, moves: true });
  }
  /** 原版 set_guard_mark：在挨打的人身上（脚底往上 32）放一遍镜子 / 护盾 / 吸收的图 */
  private guardMark(kind: number, t: Actor) {
    const no = kind & ATT_TRAP ? (t.no < 10 ? 101696 : 101630) : kind & ATT_REFLEX ? SPR_MIRROR : kind & ATT_BALLIA ? SPR_BARRIOR : SPR_KYUSYU;
    this.animFx(no, t, 'magic', -32);
  }
  /** Crush 字图（damage_num case 19）：脚底往上 112，不跳 */
  private icon19(a: Actor) {
    this.effects.push({ kind: 'icon', img: ICON_CRUSH, x: a.x, y: a.y - 112, t: 0, life: 0, vct: 0, spd: DAMAGE_SPD, crs: 0, moves: false });
  }
  /** 字图（Counter 26507、Guard 26510 …）：画在脚底往上 80，不跳 */
  icon(a: Actor, img: number, _vpos: number) {
    this.effects.push({ kind: 'icon', img, x: a.x, y: a.y - 80, t: 0, life: 0, vct: 0, spd: DAMAGE_SPD, crs: 0, moves: false });
  }
  /** 打中火花：普通一颗红星（25507→25506→25505），防御是蓝星（25504→…），暴击五颗（25501→25500）往五个方向飞 */
  private sparks(kind: number, hitStop: number, t: Actor) {
    const crit = !!(kind & ATT_SATISFACTORY);
    const n = crit ? 5 : 1;
    for (let k = 5; k > 5 - n; k--) {
      const base = crit ? 25501 : t.guard ? 25504 : 25507;
      const life = hitStop;
      const steps = crit ? [base, base - 1] : [base, base - 1, base - 2];
      this.effects.push({ kind: 'spark', img: base, imgStep: steps, x: t.x, y: t.y - 32, t: 0, life, vct: 0, spd: rnd(4, 7), crs: k * 6, moves: true });
    }
  }
  /** 推进一个飘字一拍；返回 false 就删掉 */
  private stepEffect(e: Effect): boolean {
    e.t++;
    if (e.kind === 'anim') return this.stepAnim(e);
    if (e.kind === 'spark') {
      const a = e.crs / 32 * Math.PI * 2;
      e.x += Math.sin(a) * e.spd / 4; e.y -= Math.cos(a) * e.spd / 4;
      const k = Math.min(e.imgStep!.length - 1, Math.floor(e.t / Math.max(1, e.life) * e.imgStep!.length));
      e.img = e.imgStep![k];
      return e.t < e.life;
    }
    // 原版 damage_num：先往上弹（速度 24 每拍减 2），再落回（每拍加 2），停 60 拍消失
    if (e.moves && e.spd) { const a = e.crs / 32 * Math.PI * 2; e.y -= Math.cos(a) * e.spd / 4; e.x += Math.sin(a) * e.spd / 4; }
    if (e.vct === 0) { e.spd -= 2; if (!e.spd) { e.crs = 16; e.vct = 1; } }
    else if (e.vct === 1) { e.spd += 2; if (e.spd >= DAMAGE_SPD) { e.life = 60; e.vct = 2; } }
    else { e.spd = 0; if (--e.life <= 0) return false; }
    return true;
  }
}
