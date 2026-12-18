// 伙伴战斗大脑：挂在伙伴自己的 Session 上，监听战斗消息（BP / BC / BA / BU / XYD），
// 每回合自动下指令（协议照服务端 battle/battle_command.c 和原版 battle_menu.cpp）：
//   1. 复活、补血（低于 40%）、解异常：照 ui/battle_support.ts，跟你的自动战斗同一套，同一回合别人管了的不重复（12-17 老板）；
//   2. boss 战（跟 NPC 打起来的）才放攻击精灵，留够一次补血 / 复活的气（12-17 老板：平时练级不放）；
//   3. 再不然普通攻击打血最少的敌人（H|目标）；
//   宠物：魔法 > 连续攻击、地球一周 > 一击必杀 > 普通攻击（petSkillScore），打血最少的敌人；没宠物或不能动发 W|FF|FF；
//   4. 战斗结束（一方全倒、收到 BU 或 XYD）后发 EO（battleOut）退出战斗。
import type { Session } from '../net/session.ts';
import type { PetSkill } from '../net/status.ts';
import { aiMode } from '../ui/ai_mode.ts';
import { catchOrder, backupCatch, caughtTarget, parseBC, type BattleUnit } from '../ui/battle.ts';
import { autoCatch } from '../ui/auto_catch.ts';
import { attackMagic, battleKind, supportAction } from '../ui/battle_support.ts';

const BC_FLG_DEAD = 1 << 1;
const BP_PLAYER_MENU_OFF = 1 << 1;
const BP_PET_MENU_OFF = 1 << 3;
/** 站位顺序同原版 GetBattelTarget（ui/battle_ai.ts:69） */
const ORDER = [19, 17, 15, 16, 18, 14, 12, 10, 11, 13, 9, 7, 5, 6, 8, 4, 2, 0, 1, 3];
const hex = (s: string | undefined) => parseInt(s ?? '', 16) || 0;
const X = (n: number) => n.toString(16).toUpperCase();


/** 宠物技能打分（0 = 不用）：魔法 5，连续攻击 / 地球一周 4，一击必杀 3，普通攻击 1（服务端 petskill.txt） */
function petSkillScore(k: PetSkill): number {
  const t = `${k.name}${k.memo}`;
  if (k.id === 1) return 1;
  if (/魔法/.test(t)) return 5;
  if (/连续攻击|段攻击|地球一周/.test(t)) return 4;
  if (/一击必杀/.test(t)) return 3;
  return 0;
}

export class CompanionBrain {
  private session: Session;
  private ownerName: () => string;
  private inBattle = false;
  private myNo = 0;
  private bpFlag = 0;
  private mp = 0;
  private turn = -1;
  private units = new Map<number, BattleUnit>();
  private eoTimer: ReturnType<typeof setTimeout> | null = null;
  /** 本场战斗中是否见过老板在场（用来识别老板逃跑/离场后伙伴也跟着逃跑） */
  private sawOwner = false;
  private catchLock?: number;
  private caughtThisBattle = false;
  catchTeam?: () => Parameters<typeof backupCatch>[2];
  /** 退出战斗回调（通知管理器检查是否需要战后回队） */
  onBattleEnd: () => void = () => {};
  /** 记录最近几次出招，方便测试验收和排查 */
  readonly log: string[] = [];

  constructor(session: Session, ownerName: () => string) {
    this.session = session;
    this.ownerName = ownerName;
  }

  get active() { return this.inBattle; }

  onEncounter(result: number) {
    battleKind.fromCompanion(result);
    if (result > 0) {
      this.inBattle = true;
      this.turn = -1;
      this.sawOwner = false;
      this.catchLock = undefined;
      this.caughtThisBattle = false;
      this.units.clear();
      this.clearEo();
    }
  }

  onPlaceSelf() {
    if (this.inBattle) this.leaveBattle();
  }

  onBattleLine(line: string) {
    const tag = line.slice(0, 2);
    if (tag === 'BP') {
      const p = line.split('|');
      this.myNo = hex(p[1]);
      this.bpFlag = hex(p[2]);
      this.mp = hex(p[3]);
      this.inBattle = true;
    } else if (tag === 'BC') {
      this.inBattle = true;
      this.units = new Map(parseBC(line).map((u) => [u.no, u]));
      if (this.findOwnerUnit()) this.sawOwner = true;
      this.checkBattleEnd();
    } else if (tag === 'BA') {
      const p = line.split('|');
      const done = hex(p[1]);
      const turn = hex(p[2]);
      if (turn !== this.turn) {
        this.turn = turn;
        this.actTurn(done);
      }
    } else if (tag === 'BU') {
      this.leaveBattle();
    } else {
      this.caughtThisBattle ||= caughtTarget(line, this.units, this.myNo);
    }
  }

  /** 非捕捉回合按剩余血量选择敌人。 */
  private pickLowestEnemy(): number {
    const order = this.myNo < 10 ? ORDER.slice(0, 10) : ORDER.slice(10);
    let best = -1;
    let bestHp = Infinity;
    for (const no of order) {
      const u = this.units.get(no);
      if (!u || (u.flags & BC_FLG_DEAD) || u.hp <= 0) continue;
      if (u.hp < bestHp) { best = no; bestHp = u.hp; }
    }
    return best;
  }

  private findOwnerUnit(): BattleUnit | null {
    const want = this.ownerName();
    if (!want) return null;
    const min = this.myNo < 10 ? 0 : 10;
    const max = min + 5;
    for (let no = min; no < max; no++) {
      if (no === this.myNo) continue;
      const u = this.units.get(no);
      if (u && u.name === want) return u;
    }
    return null;
  }






  private actTurn(doneMask: number) {
    const me = this.units.get(this.myNo);
    const playerOff = !!(this.bpFlag & BP_PLAYER_MENU_OFF) || !!(doneMask & (1 << this.myNo));
    const mySide = this.myNo < 10 ? 20 : 21;
    const otherSide = this.myNo < 10 ? 21 : 20;

    const owner = this.findOwnerUnit();
    const team = this.catchTeam?.();
    const wanted = !this.caughtThisBattle && owner && autoCatch.on ? catchOrder(this.units, owner, this.catchLock) : [];
    const plan = wanted.length && owner && team ? backupCatch(this.units, owner, team, this.catchLock) : undefined;
    const lock = plan?.target ?? wanted[0];
    this.catchLock = lock?.no;
    const reserve = new Set(wanted.filter(u => !aiMode.on || u === lock || u.name !== lock.name || u.gfx !== lock.gfx).map(u => u.no));
    // 清场时每个敌人只分给一个人或一只宠，先处理残血的。只用单体普攻。
    const clear = lock ? [...this.units.values()].filter(u => (u.no < 10) !== (this.myNo < 10)
      && u.hp > 0 && !(u.flags & BC_FLG_DEAD) && !reserve.has(u.no)).sort((a,b) => a.hp - b.hp || a.no - b.no) : [];
    const actors = [...this.units.values()].filter(u => (u.no < 10) === (this.myNo < 10)
      && u.hp > 0 && !(u.flags & BC_FLG_DEAD) && u.no % 10 < 5 && u.no !== owner?.no && u.no !== plan?.helper.no)
      .sort((a,b) => a.no - b.no);
    const order = actors.map(u => u.no).concat(actors.filter(u => (this.units.get(u.no + 5)?.hp ?? 0) > 0).map(u => u.no + 5));
    const enemyFor = (no: number) => lock ? clear[order.indexOf(no)]?.no ?? -1 : this.pickLowestEnemy();

    // 1. 人物指令
    if (playerOff || !me || me.hp <= 0 || (me.flags & BC_FLG_DEAD)) {
      if (this.bpFlag & BP_PLAYER_MENU_OFF) {
        this.sendCmd('N');
      }
    } else {
      let cmd: string | null = null;
      // 老板刚才还在场、现在已逃跑离开战斗（battle_event.c:4222 逃跑会拆队并把老板移出战斗）：伙伴下一回合也发 E 逃跑，尽快汇合回队
      if (this.sawOwner && !owner) {
        cmd = 'E';
      }
      // 复活、补血、解异常（跟你的自动战斗同一套，同一回合别人管了的不重复）
      if (!cmd) cmd = supportAction({ myNo: this.myNo, units: this.units.values(), mp: this.mp, magics: this.session.status.magics, items: this.session.status.items, healBelow: 0.4 })?.cmd ?? null;
      if (!cmd && plan && plan.helper.no === this.myNo) {
        this.sendCmd(`T|${X(plan.target.no)}|FIX`);
        this.sendCmd('W|FF|FF');
        return;
      }
      if (!cmd && lock && (me.hp <= me.maxHp * 0.4 || [4, 17, 18, 19].includes(this.session.status.items[2]?.type ?? -1))) cmd = 'G';
      if (!cmd && !lock) cmd = attackMagic({ myNo: this.myNo, units: this.units.values(), mp: this.mp, magics: this.session.status.magics, pickEnemy: () => this.pickLowestEnemy() });
      if (!cmd) {
        const enemy = enemyFor(this.myNo);
        cmd = enemy >= 0 ? `H|${X(enemy)}${lock ? '|FIX' : ''}` : lock ? 'G' : 'N';   // 只剩要抓的：伙伴防御，留给老板抓
      }
      this.sendCmd(cmd);
    }

    // 2. 宠物指令（每回合都要发，没宠物或不能动时发 W|FF|FF，否则服务端会等 30 秒超时）
    const petNo = this.myNo + 5;
    const petUnit = this.units.get(petNo);
    const petOff = !!(this.bpFlag & BP_PET_MENU_OFF) || !me || me.hp <= 0 || !petUnit || petUnit.hp <= 0 || !!(petUnit.flags & BC_FLG_DEAD);
    const battlePet = this.session.status.battlePet;
    let petCmd = 'W|FF|FF';
    if (!petOff && battlePet >= 0) {
      const skills = this.session.status.petSkills[battlePet] ?? [];
      // 12-15 老板：宠物也放技能——魔法 > 连续攻击、地球一周 > 一击必杀 > 普通攻击；别的（防御、忠犬、偷窃、蓄力…）不用
      let pick: PetSkill | null = null;
      let best = 0;
      for (const k of skills) {
        if (!k || k.field === 2) continue;
        if (lock && k.id !== 1) continue;
        const sc = petSkillScore(k);
        if (sc > best) { best = sc; pick = k; }
      }
      if (pick) {
        const t = lock ? enemyFor(petNo) : pick.target === 0 ? petNo
          : pick.target === 2 ? mySide
          : pick.target === 3 ? otherSide
          : pick.target === 4 ? 22
          : this.pickLowestEnemy();
        if (t >= 0) petCmd = `W|${X(pick.slot)}|${X(t)}${lock ? '|FIX' : ''}`;
      }
    }
    this.sendCmd(petCmd);
  }

  private sendCmd(cmd: string) {
    this.log.push(`T${this.turn} ${cmd}`);
    if (this.log.length > 60) this.log.shift();
    this.session.battleCommand(cmd);
  }

  private checkBattleEnd() {
    if (!this.inBattle || !this.units.size) return;
    let aliveA = false;
    let aliveB = false;
    for (const [no, u] of this.units) {
      const alive = u.hp > 0 && !(u.flags & BC_FLG_DEAD);
      if (!alive) continue;
      if (no < 10) aliveA = true; else aliveB = true;
    }
    if (!aliveA || !aliveB) {
      // 稍微等一小会儿让演出/结算包收完再发 EO
      this.clearEo();
      this.eoTimer = setTimeout(() => this.leaveBattle(), 400);
    }
  }

  private clearEo() {
    if (this.eoTimer) { clearTimeout(this.eoTimer); this.eoTimer = null; }
  }

  private leaveBattle() {
    this.clearEo();
    if (!this.inBattle) return;
    this.inBattle = false;
    this.turn = -1;
    this.sawOwner = false;
    try { this.session.battleOut(); } catch { /* 断开忽略 */ }
    this.onBattleEnd();
  }

  destroy() {
    this.clearEo();
    this.inBattle = false;
  }
}
