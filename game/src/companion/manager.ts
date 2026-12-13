// M9 第一个 AI 伙伴生命周期管理：
// - 伙伴是真实角色号：独立 Session 连同一 gateway，本机测试服 AutoReg 自动注册，无角色时 createChar 出生在萨姆吉尔（hometown=0）。
// - 监听老板任务标记（e15 完成 / e16 进行中）：弹博士补充提示（不改原版台词），让伙伴上线站在萨姆吉尔广场。
// - 入队：确保老板开启组队开关（FS_FLAG.PARTY），通过本机 gateway 的 GM 接口定级/传送到老板相邻格，伙伴朝向老板发 PR(1)。
// - 战斗：交给 CompanionBrain 自动出招；升级自动加点；等级不超过老板。
// - 离队：发 PR(0) 离队，传回萨姆吉尔村广场站着；刷新/重登时若已入队则自动上线回队。
import { FS_FLAG, Session } from '../net/session.ts';
import type { CompanionSave } from './types.ts';
import { COMPANION1_HOME, PERSONALITIES, type PersonalityId, loadCompanionSave, lookFace, lookGfx, saveCompanion } from './types.ts';
import { CompanionBrain } from './brain.ts';

/** 方向表同 world.ts：0 是 y-1，顺时针到 7 */
const DIRS: [number, number][] = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export interface CompanionHost {
  wsUrl: string;
  ownerUser: string;
  ownerChar: string;
  ownerSession: Session;
  ownerFloor: () => number;
  ownerPos: () => { x: number; y: number };
  walkable: (x: number, y: number) => boolean;
  isDialogOpen: () => boolean;
  onChat: (text: string) => void;
  onQuestRefresh: () => void;
  onDoctorTip: (text: string) => void;
  onChange: () => void;
}

export interface CompanionSnapshot {
  unlocked: boolean;
  online: boolean;
  joined: boolean;
  inParty: boolean;
  inBattle: boolean;
  busy: boolean;
  account: string;
  charName: string;
  displayName: string;
  personality: PersonalityId;
  level: number;
  hp: number;
  maxHp: number;
  mp: number;
  maxMp: number;
  floor: number;
  x: number;
  y: number;
  home: typeof COMPANION1_HOME;
}

export class CompanionManager {
  private host: CompanionHost;
  private save: CompanionSave;
  private comp: Session | null = null;
  private brain: CompanionBrain | null = null;
  private compPos = { floor: 0, x: 0, y: 0 };
  private online = false;
  private unlocked = false;
  private busy = false;
  private destroyed = false;
  private pendingIntro = false;
  private loginPromise: Promise<boolean> | null = null;
  private autoRejoinStarted = false;
  private lastPartyOk: { req: number; ok: number; at: number } | null = null;

  constructor(host: CompanionHost) {
    this.host = host;
    this.save = loadCompanionSave(host.ownerUser, host.ownerChar);
    if (this.save.joined) this.unlocked = true;
  }

  get state(): CompanionSnapshot {
    const p = this.comp?.status.player;
    const inParty = this.isInOwnerParty();
    return {
      unlocked: this.unlocked,
      online: this.online,
      joined: this.save.joined,
      inParty,
      inBattle: this.brain?.active ?? false,
      busy: this.busy,
      account: this.save.account,
      charName: this.save.charName,
      displayName: this.save.displayName,
      personality: this.save.personality,
      level: p?.level ?? 1,
      hp: p?.hp ?? 0,
      maxHp: p?.maxHp ?? 0,
      mp: p?.mp ?? 0,
      maxMp: p?.maxMp ?? 0,
      floor: this.compPos.floor,
      x: this.compPos.x,
      y: this.compPos.y,
      home: COMPANION1_HOME,
    };
  }

  get battleLog(): string[] { return this.brain?.log ?? []; }

  /** 给任务面板用：e16 在交 30 级贝鲁卡前插入“去萨姆吉尔村广场找伙伴” */
  questStepInfo(): { name: string; joined: boolean; floor: number; x: number; y: number } {
    return {
      name: this.save.displayName,
      joined: this.save.joined,
      floor: COMPANION1_HOME.floor,
      x: COMPANION1_HOME.x,
      y: COMPANION1_HOME.y,
    };
  }

  /** 判断被点击的玩家是不是我们的伙伴 1 */
  isCompanionPlayer(name: string): boolean {
    return !!name && (name === this.save.charName || name === this.save.displayName);
  }

  /** 老板拿到任务标记（补丁 0019 @quest）时调用 */
  onQuestFlags(end: number[], now: number[]) {
    const bit = (arr: number[], n: number) => (((arr[n >> 5] ?? 0) >>> (n & 31)) & 1) === 1;
    const trigger = bit(end, 15) || bit(now, 16);
    if (!trigger) return;
    const newlyUnlocked = !this.unlocked;
    this.unlocked = true;
    if (!this.save.introShown && !this.save.joined) {
      this.pendingIntro = true;
      this.tryShowIntro();
    }
    if (newlyUnlocked) {
      this.host.onChange();
      this.host.onQuestRefresh();
    }
    if (this.save.joined) {
      void this.ensureRejoined();
    } else if (!this.online && !this.loginPromise) {
      void this.spawnAtHome();
    }
  }

  /** 老板地图位置更新时调用（刷新重登后拿到坐标即可触发自动回队） */
  onOwnerSelf() {
    if (this.save.joined && !this.autoRejoinStarted && this.host.ownerFloor() > 0) {
      void this.ensureRejoined();
    }
  }

  /** 原版服务端弹窗关闭时调用：如果博士提示在排队，此时弹出来，不顶掉原版台词 */
  onDialogClosed() {
    if (this.pendingIntro) this.tryShowIntro();
  }

  /** 老板队伍变化时同步刷新界面 */
  onOwnerPartyChange() {
    this.host.onChange();
  }

  private tryShowIntro() {
    if (!this.pendingIntro || this.host.isDialogOpen()) return;
    this.pendingIntro = false;
    this.save.introShown = true;
    this.persist();
    setTimeout(() => {
      if (this.destroyed) return;
      this.host.onDoctorTip('30 级的贝鲁卡不好对付，一个人去太危险，萨姆吉尔村广场有个想出去闯闯的年轻人，去找他帮忙吧。');
    }, 350);
  }

  private persist() {
    saveCompanion(this.host.ownerUser, this.host.ownerChar, this.save);
  }

  /** 老板当前队伍里是否有这个伙伴 */
  private isInOwnerParty(): boolean {
    const party = this.host.ownerSession.status.party;
    return party.some((m) => m && m.name === this.save.charName);
  }

  /** 调本机 gateway 的伙伴 GM 接口（口令由 gateway 自己读 setup.cf 拼装，不经浏览器） */
  private async callGm(action: 'level' | 'send' | 'stats', extra: Record<string, number>): Promise<boolean> {
    const pos = this.host.ownerPos();
    try {
      const res = await fetch('/gm/companion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          owner: this.host.ownerUser,
          target: this.save.account,
          action,
          x: pos.x,
          y: pos.y,
          ...extra,
        }),
      });
      if (!res.ok) return false;
      const data = await res.json() as { ok?: boolean };
      return !!data.ok;
    } catch {
      return false;
    }
  }

  /** 确保伙伴账号已登录并进入游戏 */
  async ensureOnline(): Promise<boolean> {
    if (this.destroyed) return false;
    if (this.online && this.comp) return true;
    if (this.loginPromise) return this.loginPromise;
    this.loginPromise = this.doLogin().finally(() => { this.loginPromise = null; });
    return this.loginPromise;
  }

  private async doLogin(): Promise<boolean> {
    if (this.destroyed) return false;
    const s = new Session({
      onSelf: (p) => {
        this.compPos = { floor: p.floor, x: p.x, y: p.y };
        this.host.onChange();
      },
      onEncounterResult: (r) => {
        this.brain?.onEncounter(r);
        this.host.onChange();
      },
      onBattle: (line) => this.brain?.onBattleLine(line),
      onPlaceSelf: (x, y) => {
        this.compPos.x = x;
        this.compPos.y = y;
        this.brain?.onPlaceSelf();
        this.host.onChange();
      },
      onStatus: (k) => {
        if (k === 'P') this.onCompPlayerStatus();
        this.host.onChange();
      },
      onParty: (req, ok) => {
        this.lastPartyOk = { req, ok, at: Date.now() };
        if (req === 0 && ok && this.comp) {
          this.comp.status.party = [null, null, null, null, null];
          this.comp.syncPos();
        }
        this.host.onChange();
      },
      onClose: () => {
        if (this.comp === s) {
          this.online = false;
          this.brain?.destroy();
          this.brain = null;
          this.comp = null;
          this.host.onChange();
        }
      },
    });
    const brain = new CompanionBrain(s, () => this.host.ownerChar);
    try {
      const list = await s.login(this.host.wsUrl, this.save.account, this.save.pass);
      let charName = this.save.charName;
      if (list.length > 0) {
        // 账号已有角色（可能上次建过），沿用已有角色名
        charName = list[0].name;
        if (charName !== this.save.charName) {
          this.save.charName = charName;
          if (!this.save.displayName) this.save.displayName = charName;
          this.persist();
        }
      } else {
        // 出生村选萨姆吉尔（hometown = 0），初始属性偏体/攻，地水相邻属性（对立属性地火会被服务端拒绝）
        await s.createChar({
          slot: 0,
          name: charName,
          gfx: lookGfx(this.save.look),
          face: lookFace(this.save.look),
          stats: [8, 6, 3, 3],
          attrs: [5, 5, 0, 0],
          hometown: 0,
        });
      }
      await s.charLogin(charName);
      if (this.destroyed) { s.close(); return false; }
      this.comp = s;
      this.brain = brain;
      this.online = true;
      // 如果老板改过显示名，同步挂在伙伴称号上
      if (this.save.displayName && this.save.displayName !== this.save.charName) {
        s.setOwnTitle(this.save.displayName.slice(0, 6));
      }
      this.host.onChange();
      return true;
    } catch (e) {
      s.close();
      brain.destroy();
      console.warn('[companion] 伙伴登录失败：', e);
      return false;
    }
  }

  /** 伙伴属性/等级变动：自动加点 + 等级不超过老板 */
  private onCompPlayerStatus() {
    if (!this.comp) return;
    // 升级后自动加点：优先体力、腕力、耐力、速度轮流加
    if (this.comp.status.skillUpPoints > 0) {
      const pts = Math.min(this.comp.status.skillUpPoints, 10);
      const order = [0, 1, 0, 1, 2, 3];
      for (let i = 0; i < pts; i++) this.comp.skillUp(order[i % order.length]);
    }
    const compLv = this.comp.status.player.level ?? 1;
    const ownerLv = this.host.ownerSession.status.player.level ?? 0;
    if (ownerLv > 0 && compLv > ownerLv) {
      void this.callGm('level', { level: ownerLv });
    }
  }

  /** 让伙伴上线并站到萨姆吉尔村广场 */
  async spawnAtHome(): Promise<boolean> {
    if (!(await this.ensureOnline())) return false;
    await sleep(400);
    await this.moveCompTo(COMPANION1_HOME.floor, COMPANION1_HOME.x, COMPANION1_HOME.y);
    return true;
  }

  /** 传送伙伴到指定位置（若已经在目标格附近就不重复传） */
  private async moveCompTo(floor: number, tx: number, ty: number): Promise<boolean> {
    if (this.compPos.floor === floor && this.compPos.x === tx && this.compPos.y === ty) return true;
    const ok = await this.callGm('send', { floor, tx, ty });
    if (ok) await sleep(500);
    return ok;
  }

  /** 给伙伴改名（改本地显示名 + 同步游戏内头顶称号） */
  rename(newName: string) {
    const clean = newName.trim().slice(0, 8);
    if (!clean) return;
    this.save.displayName = clean;
    this.persist();
    if (this.comp && this.online) {
      this.comp.setOwnTitle(clean.slice(0, 6));
    }
    this.host.onChange();
    this.host.onQuestRefresh();
  }

  /** 招募伙伴入队（或离队后重新入队） */
  async recruit(newName?: string): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    this.host.onChange();
    try {
      if (newName && newName.trim()) this.rename(newName);
      if (!(await this.ensureOnline()) || !this.comp) {
        this.host.onChat('伙伴暂时连不上服务端，稍后再试。');
        return false;
      }
      // 首次加入时按规则定级：伙伴等级 = 老板等级 - 2（最低 1）
      const ownerLv = this.host.ownerSession.status.player.level ?? 1;
      const targetLv = Math.max(1, ownerLv - 2);
      const curLv = this.comp.status.player.level ?? 1;
      if (!this.save.levelInited || curLv < targetLv) {
        await this.callGm('level', { level: targetLv });
        await sleep(150);
        await this.callGm('stats', { level: targetLv });
        await sleep(450);
        this.save.levelInited = true;
      }
      const joined = await this.joinOwnerParty();
      if (joined) {
        this.save.joined = true;
        this.persist();
        this.host.onChat(`${this.save.displayName} 加入了你的队伍！「${PERSONALITIES[this.save.personality].join}」`);
        this.host.onQuestRefresh();
      } else {
        this.host.onChat(`${this.save.displayName} 没能加入队伍，请确认没有在战斗中再试一次。`);
      }
      return joined;
    } finally {
      this.busy = false;
      this.host.onChange();
    }
  }

  /** 刷新/重新登录后自动回队 */
  async ensureRejoined(): Promise<boolean> {
    if (this.autoRejoinStarted || !this.save.joined || this.destroyed) return false;
    this.autoRejoinStarted = true;
    // 等老板状态同步好
    await sleep(800);
    if (this.destroyed || !this.save.joined) return false;
    if (!(await this.ensureOnline())) {
      this.autoRejoinStarted = false;
      return false;
    }
    await sleep(500);
    if (this.isInOwnerParty()) return true;
    const ok = await this.joinOwnerParty();
    if (ok) this.host.onChat(`${this.save.displayName} 回到了你的队伍。「${PERSONALITIES[this.save.personality].back}」`);
    this.host.onChange();
    return ok;
  }

  /** 确保老板允许组队 + 把伙伴传到老板相邻可行走格 + 伙伴朝向老板发 PR(1) */
  private async joinOwnerParty(): Promise<boolean> {
    if (!this.comp || !this.online) return false;
    if (this.isInOwnerParty()) return true;

    // 1. 确保老板开着允许组队开关（服务端 char_party.c:258 检查 CHAR_ISPARTY）
    const ownerFlags = this.host.ownerSession.status.flags;
    if ((ownerFlags & FS_FLAG.PARTY) === 0) {
      const next = ownerFlags | FS_FLAG.PARTY;
      this.host.ownerSession.status.flags = next;
      this.host.ownerSession.setFlags(next);
      await sleep(250);
    }

    // 最多试 3 次（防止老板刚好移动了一格）
    for (let attempt = 0; attempt < 3; attempt++) {
      if (this.destroyed || !this.comp) return false;
      const fl = this.host.ownerFloor();
      const opos = this.host.ownerPos();
      if (!fl) { await sleep(400); continue; }

      // 判断伙伴是否已经在老板相邻 1 格（且不同格）
      const dxNow = opos.x - this.compPos.x;
      const dyNow = opos.y - this.compPos.y;
      const adjacent = this.compPos.floor === fl && Math.max(Math.abs(dxNow), Math.abs(dyNow)) === 1;
      let dir = -1;

      if (adjacent) {
        dir = DIRS.findIndex(([x, y]) => x === Math.sign(dxNow) && y === Math.sign(dyNow));
      } else {
        // 挑一个老板身边可行走的相邻格
        let pick: [number, number, number] | null = null;
        for (let i = 0; i < DIRS.length; i++) {
          const [ddx, ddy] = DIRS[i];
          const tx = opos.x + ddx;
          const ty = opos.y + ddy;
          if (this.host.walkable(tx, ty)) {
            // 伙伴站在 (tx, ty) 面向老板 (opos.x, opos.y) 的方向是 (-ddx, -ddy)
            const faceDir = DIRS.findIndex(([x, y]) => x === -ddx && y === -ddy);
            pick = [tx, ty, faceDir];
            break;
          }
        }
        if (!pick) pick = [opos.x + 1, opos.y, 6];
        await this.moveCompTo(fl, pick[0], pick[1]);
        dir = pick[2];
      }

      if (dir >= 0) {
        this.comp.turn(dir);
        await sleep(200);
      }
      const before = Date.now();
      this.comp.party(1);
      // 等待服务端 PR 回复或队伍状态更新
      for (let w = 0; w < 12; w++) {
        await sleep(150);
        if (this.isInOwnerParty()) return true;
        if (this.lastPartyOk && this.lastPartyOk.at >= before && this.lastPartyOk.req === 1 && this.lastPartyOk.ok === 1) {
          return true;
        }
      }
    }
    return this.isInOwnerParty();
  }

  /** 离队：伙伴发 PR(0) 离队，再传回萨姆吉尔村广场站着 */
  async leave(): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    this.host.onChange();
    try {
      this.save.joined = false;
      this.persist();
      if (this.comp && this.online) {
        this.comp.party(0);
        await sleep(400);
        await this.moveCompTo(COMPANION1_HOME.floor, COMPANION1_HOME.x, COMPANION1_HOME.y);
      }
      this.host.onChat(`${this.save.displayName} 已离队，回到了萨姆吉尔村广场。「${PERSONALITIES[this.save.personality].leave}」`);
      this.host.onQuestRefresh();
      return true;
    } finally {
      this.busy = false;
      this.host.onChange();
    }
  }

  /** 页面关闭或登出时清理伙伴连接 */
  destroy() {
    this.destroyed = true;
    this.brain?.destroy();
    this.brain = null;
    try { this.comp?.close(); } catch { /* 忽略 */ }
    this.comp = null;
    this.online = false;
  }
}
