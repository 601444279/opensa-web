// 伙伴战斗大脑：挂在伙伴自己的 Session 上，监听战斗消息（BP / BC / BA / BU / XYD），
// 每回合自动下指令（协议照服务端 battle/battle_command.c 和原版 battle_menu.cpp）：
//   1. 老板血低于 30% 且伙伴装备了补血精灵且气够 → 先给老板补血（J|精灵格|老板站位）；
//   2. 否则人用普通攻击打血最少的敌人（H|目标）；
//   3. 伙伴有出战宠物上场时，宠物用普通攻击（技能 id=1，或首个可用攻击技能）打血最少的敌人（W|技能格|目标），否则发 W|FF|FF；
//   4. 战斗结束（一方全倒、收到 BU 或 XYD）后发 EO（battleOut）退出战斗。
import type { Session } from '../net/session.ts';
import type { Magic, PetSkill } from '../net/status.ts';
import { parseBC, type BattleUnit } from '../ui/battle.ts';
import { has, MT } from '../ui/battle_ai.ts';

const BC_FLG_DEAD = 1 << 1;
const BP_PLAYER_MENU_OFF = 1 << 1;
const BP_PET_MENU_OFF = 1 << 3;
/** 站位顺序同原版 GetBattelTarget（ui/battle_ai.ts:69） */
const ORDER = [19, 17, 15, 16, 18, 14, 12, 10, 11, 13, 9, 7, 5, 6, 8, 4, 2, 0, 1, 3];
const hex = (s: string | undefined) => parseInt(s ?? '', 16) || 0;
const X = (n: number) => n.toString(16).toUpperCase();

/** 原版：精灵耗气按八折算（pc.familySprite == 0） */
const enoughMp = (m: Magic, mp: number) => Math.floor((m.mp * 80) / 100) <= mp;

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
  /** 记录最近几次出招，方便测试验收和排查 */
  readonly log: string[] = [];

  constructor(session: Session, ownerName: () => string) {
    this.session = session;
    this.ownerName = ownerName;
  }

  get active() { return this.inBattle; }

  onEncounter(result: number) {
    if (result > 0) {
      this.inBattle = true;
      this.turn = -1;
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
    }
  }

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

  private pickHealMagic(): Magic | null {
    const magics = this.session.status.magics;
    for (let i = 0; i < magics.length; i++) {
      const m = magics[i];
      if (!m) continue;
      if (!has(m.memo, '耐久力', '回复')) continue;
      if (m.target === MT.MYSELF) continue;   // 只能给自己补的精灵不能给老板用
      if (enoughMp(m, this.mp)) return m;
    }
    return null;
  }

  private actTurn(doneMask: number) {
    const me = this.units.get(this.myNo);
    const playerOff = !!(this.bpFlag & BP_PLAYER_MENU_OFF) || !!(doneMask & (1 << this.myNo));
    const mySide = this.myNo < 10 ? 20 : 21;
    const otherSide = this.myNo < 10 ? 21 : 20;

    // 1. 人物指令
    if (playerOff || !me || me.hp <= 0 || (me.flags & BC_FLG_DEAD)) {
      if (this.bpFlag & BP_PLAYER_MENU_OFF) {
        this.sendCmd('N');
      }
    } else {
      let cmd: string | null = null;
      // 老板血低于 30% 且伙伴有补血精灵 → 先给老板补血
      const owner = this.findOwnerUnit();
      if (owner && owner.hp > 0 && owner.maxHp > 0 && owner.hp < owner.maxHp * 0.3) {
        const heal = this.pickHealMagic();
        if (heal) {
          const tgt = heal.target === MT.WHOLEOTHERSIDE || heal.target === MT.ALLMYSIDE ? mySide : owner.no;
          cmd = `J|${X(heal.slot)}|${X(tgt)}`;
        }
      }
      if (!cmd) {
        const enemy = this.pickLowestEnemy();
        cmd = enemy >= 0 ? `H|${X(enemy)}` : 'N';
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
      let pick: PetSkill | null = null;
      for (const k of skills) {
        if (!k || k.field === 2) continue;
        if (!pick) pick = k;
        if (k.id !== 0 && k.id !== 2) pick = k;
        if (k.id === 1) { pick = k; break; }   // 优先普通攻击
      }
      if (pick) {
        const t = pick.target === 0 ? petNo
          : pick.target === 2 ? mySide
          : pick.target === 3 ? otherSide
          : pick.target === 4 ? 22
          : this.pickLowestEnemy();
        if (t >= 0) petCmd = `W|${X(pick.slot)}|${X(t)}`;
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
    try { this.session.battleOut(); } catch { /* 断开忽略 */ }
  }

  destroy() {
    this.clearEo();
    this.inBattle = false;
  }
}
