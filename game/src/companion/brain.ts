// 伙伴战斗大脑：挂在伙伴自己的 Session 上，监听战斗消息（BP / BC / BA / BU / XYD），
// 每回合自动下指令（协议照服务端 battle/battle_command.c 和原版 battle_menu.cpp）：
//   1. 复活、补血（低于 40%）、解异常：照 ui/battle_support.ts，跟你的自动战斗同一套，同一回合别人管了的不重复（12-17 老板）；
//   2. 野战按本人练习设置抽招，Boss 战优先战术，留够一次补血 / 复活的气；
//   3. 再不然普通攻击打血最少的敌人（H|目标）；
//   宠物：和主角共用分类选招，抓宠时只普攻，打血最少的敌人；没宠物或不能动发 W|FF|FF；
//   4. 战斗结束（一方全倒、收到 BU 或 XYD）后发 EO（battleOut）退出战斗。
import { recoverMp } from '../ui/profession_training.ts';
import { aiSetting } from '../ui/ai_setting.ts';
import { tacticCommand } from '../ui/tactics.ts';
import type { Session } from '../net/session.ts';
import { petCommand } from '../ui/pet_ai.ts';
import { aiMode } from '../ui/ai_mode.ts';
import { CatchHistory, planCatch, parseBC, type BattleUnit, type ManualActor } from '../ui/battle.ts';
import { autoCatch } from '../ui/auto_catch.ts';
import { autoSkills } from '../ui/training_store.ts';
import { attackMagic, battleKind, beginSupportTurn, supportAction, sweepTarget } from '../ui/battle_support.ts';

const BC_FLG_DEAD = 1 << 1;
const BP_PLAYER_MENU_OFF = 1 << 1;
const BP_PET_MENU_OFF = 1 << 3;
/** 站位顺序同原版 GetBattelTarget（ui/battle_ai.ts:69） */
const ORDER = [19, 17, 15, 16, 18, 14, 12, 10, 11, 13, 9, 7, 5, 6, 8, 4, 2, 0, 1, 3];
const hex = (s: string | undefined) => parseInt(s ?? '', 16) || 0;
const X = (n: number) => n.toString(16).toUpperCase();


export class CompanionBrain {
  private session: Session;
  private ownerName: () => string;
  private inBattle = false;
  private myNo = 0;
  private hasPosition = false;
  private missingPet?: { slot: number; name: string; gfx: number };
  onPetMissing: (name: string) => void = () => {};
  private bpFlag = 0;
  private mp = 0;
  private turn = -1;
  private units = new Map<number, BattleUnit>();
  private eoTimer: ReturnType<typeof setTimeout> | null = null;
  /** 本场战斗中是否见过老板在场（用来识别老板逃跑/离场后伙伴也跟着逃跑） */
  private sawOwner = false;
  private catches = new CatchHistory();
  catchTeam?: () => Parameters<typeof planCatch>[2];
  /** 退出战斗回调（通知管理器检查是否需要战后回队） */
  onBattleEnd: () => void = () => {};
  /** 记录最近几次出招，方便测试验收和排查 */
  readonly log: string[] = [];

  constructor(session: Session, ownerName: () => string) {
    this.session = session;
    this.ownerName = ownerName;
  }

  manualEnabled = () => false;
  onManualReady?: () => void;
  private manual?: ManualActor;
  takeManual(turn: number) {
    if (!this.inBattle || this.turn !== turn) return;
    const actor = this.manual;
    this.manual = undefined;
    return actor;
  }

  get active() { return this.inBattle; }
  get battleMp() { return this.inBattle ? this.mp : undefined; }

  onEncounter(result: number) {
    battleKind.fromCompanion(result);
    if (result > 0) {
      this.inBattle = true;
      this.hasPosition = false;
      this.missingPet = undefined;
      this.mp = this.session.status?.player?.mp ?? 0;
      this.manual = undefined; this.turn = -1;
      this.sawOwner = false;
      this.catches = new CatchHistory();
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
      this.hasPosition = true;
      this.bpFlag = hex(p[2]);
      this.mp = hex(p[3]);
      this.inBattle = true;
    } else if (tag === 'BC') {
      this.inBattle = true;
      this.units = new Map(parseBC(line).map((u) => [u.no, u]));
      // 逃跑后本人也会从名单移除，不能把那一帧当作宠物缺席。
      const s = this.session.status;
      if (this.hasPosition && this.units.has(this.myNo) && s?.battlePet >= 0 && !this.units.has(this.myNo + 5)) {
        const pet = s.pets?.[s.battlePet];
        if (pet) {
          this.missingPet = { slot: s.battlePet, name: pet.name, gfx: pet.gfx };
          s.battlePet = -1;
          this.onPetMissing(pet.freeName || pet.name);
        }
      }
      if (this.findOwnerUnit()) this.sawOwner = true;
      this.checkBattleEnd();
    } else if (tag === 'BA') {
      const p = line.split('|');
      const done = hex(p[1]);
      const turn = hex(p[2]);
      if (turn !== this.turn) {
        this.turn = turn;
        beginSupportTurn(turn);
        this.manual = undefined;
        if (!aiMode.on && this.manualEnabled() && this.onManualReady && this.findOwnerUnit() && this.units.has(this.myNo)) {
          this.manual = {
            no: this.myNo, flags: this.bpFlag, mp: this.mp, done, status: this.session.status,
            send: cmd => { if (this.inBattle && this.turn === turn) this.sendCmd(cmd); },
            auto: () => this.actTurn(done),
          };
          this.onManualReady();
        } else this.actTurn(done);
      }
    } else if (tag === 'BU') {
      this.leaveBattle();
    } else {
      // 逃跑可能夹在一串演出中。自己成功离场后服务端等 EO，不一定另发 BU。
      for (const match of line.matchAll(/(?:^|[|])BE[|]e([0-9A-Fa-f]+)[|]f1(?=[|]|$)/g)) {
        if (hex(match[1]) === this.myNo) { this.leaveBattle(); return; }
      }
      this.catches.record(line, this.units, this.myNo);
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

    const owner = this.findOwnerUnit();
    const team = this.catchTeam?.();
    const plan = owner && team && autoCatch.on ? planCatch(this.units, owner, team, this.catches) : undefined;
    const lock = plan?.target;
    const wanted = plan?.wanted ?? [];
    const press = plan?.press ?? new Set<number>();
    const reserve = new Set(wanted.filter(u => !aiMode.on || autoCatch.isTrain(u.name, u.gfx) || u === lock || u.name !== lock?.name || u.gfx !== lock?.gfx).map(u => u.no));
    // 清场时每个敌人只分给一个人或一只宠，先处理残血的。只用单体普攻。
    const clear = lock ? [...this.units.values()].filter(u => (u.no < 10) !== (this.myNo < 10)
      && u.hp > 0 && !(u.flags & BC_FLG_DEAD) && !reserve.has(u.no)).sort((a,b) => a.hp - b.hp || a.no - b.no) : [];
    const actors = [...this.units.values()].filter(u => (u.no < 10) === (this.myNo < 10)
      && u.hp > 0 && !(u.flags & BC_FLG_DEAD) && u.no % 10 < 5 && u.no !== owner?.no && u.no !== plan?.helper?.no)
      .sort((a,b) => a.no - b.no);
    const order = actors.map(u => u.no).concat(actors.filter(u => (this.units.get(u.no + 5)?.hp ?? 0) > 0).map(u => u.no + 5));
    const clearing = order.filter(no => !press.has(no));
    const enemyFor = (no: number) => !lock ? this.pickLowestEnemy() : press.has(no) ? lock.no : clear[clearing.indexOf(no)]?.no ?? -1;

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
      if (!cmd && !plan?.blocked) cmd = tacticCommand(this.session.status, this.myNo, this.units.values(), this.mp, !!plan, plan?.helper?.no === this.myNo ? this.catches : undefined) ?? null;
      // 复活、补血、解异常（跟你的自动战斗同一套，同一回合别人管了的不重复）
      if (!cmd) cmd = supportAction({ myNo: this.myNo, units: this.units.values(), mp: this.mp, magics: this.session.status.magics, items: this.session.status.items, healBelow: 0.4 })?.cmd ?? null;
      if (!cmd && !plan &&
          this.mp < (this.session.status.player.maxMp ?? 0) * aiSetting().limit[1] / 100) {
        cmd = recoverMp(battleKind.wild ? autoSkills(this.session.status) : this.session.status.proSkills, this.session.status.items, me, this.mp, false, aiSetting().bloodMp) ?? null;
      }
      if (!cmd && plan?.helper?.no === this.myNo && !plan.hold && !plan.blocked) {
        cmd = `T|${X(plan.target.no)}|FIX`;
      }
      if (!cmd && lock && (me.hp <= me.maxHp * 0.4 || [4, 17, 18, 19].includes(this.session.status.items[2]?.type ?? -1))) cmd = 'G';
      if (!cmd && !lock) cmd = attackMagic({ proSkills: battleKind.wild ? autoSkills(this.session.status) : this.session.status.proSkills, atk: this.session.status.player.atk, myNo: this.myNo, units: this.units.values(), mp: this.mp, magics: this.session.status.magics, pickEnemy: () => this.pickLowestEnemy() });
      if (!cmd) {
        const preferred = enemyFor(this.myNo);
        const enemy = lock ? preferred : sweepTarget(this.myNo, this.units.values(), this.session.status.player.atk ?? 0, preferred) ?? preferred;
        cmd = enemy >= 0 ? `H|${X(enemy)}${lock ? '|FIX' : ''}` : 'G';
      }
      this.sendCmd(cmd);
    }

    // 2. 宠物指令（每回合都要发，没宠物或不能动时发 W|FF|FF，否则服务端会等到超时）
    const petNo = this.myNo + 5;
    const petUnit = this.units.get(petNo);
    const petOff = !!(this.bpFlag & BP_PET_MENU_OFF) || !me || me.hp <= 0 || !petUnit || petUnit.hp <= 0 || !!(petUnit.flags & BC_FLG_DEAD);
    const battlePet = this.session.status.battlePet;
    let petCmd = 'W|FF|FF';
    if (!petOff && battlePet >= 0) {
      const skills = this.session.status.petSkills[battlePet] ?? [];
      petCmd = petCommand(skills, this.myNo, this.units.values(), enemyFor(petNo), !!lock, this.session.status.pets[battlePet]?.atk, this.session.status.player.name);
      if (lock && petCmd !== 'W|FF|FF') petCmd += '|FIX';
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
    this.manual = undefined; this.turn = -1;
    this.sawOwner = false;
    try { this.session.battleOut(); } catch { /* 断开忽略 */ }
    // EO 后请求重新出战，只有服务端 KS 成功回包才能恢复面板的战斗标记。
    const old = this.missingPet, s = this.session.status;
    this.missingPet = undefined;
    if (old && s.battlePet < 0 && s.player.ridePetNo !== old.slot && !s.petState[old.slot]) {
      const pet = s.pets[old.slot];
      if (pet && pet.hp > 0 && pet.name === old.name && pet.gfx === old.gfx) this.session.selectPet(old.slot);
    }
    this.onBattleEnd();
  }

  destroy() {
    this.clearEo();
    this.inBattle = false;
  }
}
