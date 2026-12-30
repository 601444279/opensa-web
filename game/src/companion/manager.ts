import { equipSlotOf } from '../ui/panels.ts';
// M9 AI 伙伴生命周期管理（第二版）：
// - 伙伴是真实角色号（伙伴 1~4 各一个，新账号按主账号和角色区分）：独立 Session 连同一 gateway，本机测试服 AutoReg 自动注册，无角色时 createChar 出生在自己的村子（types.ts COMPANION_DEFS）。
// - 监听老板任务标记（伙伴 1：e15 完成 / e16 进行中；2：13 号；3：21 号；4：41/42 号）：弹一句提示（不改原版台词），让伙伴上线站在自己村子广场。
// - 入队：确保老板开启组队开关（FS_FLAG.PARTY），通过本机网关核对两条连接后定级/传送到老板相邻格，伙伴朝向老板发 PR(1)。
// - 逃跑/断队自动回队：原版服务端 battle/battle_event.c:4222（BATTLE_Escape）逃跑成功会调用 CHAR_DischargePartyNoMsg，
//   char/char_party.c:381-448 队长调用时整队解散。我们在双方均离开战斗且 save.joined 为真时自动把伙伴挪回老板身边重新入队并说性格台词。
// - 战斗经验：监听伙伴自己的 RS 战斗结算（battle/battle.c:4052-4150 BATTLE_GetExpGold），把伙伴（及伙伴宠物）经验转发给老板战斗结算窗显示。
// - 在队宠物和道具优先直接转交。伙伴之间不经主角背包，主角与伙伴仍保留原版交易回退。
import { summonCompanion } from '../profile_sync.ts';
import { legacyAccount, roleAccount } from './account.ts';
import { BTN, FS_FLAG, LoginError, pageGroup, Session, type BattleResult } from '../net/session.ts';
import { EQUIP_SLOTS, type Item, type Pet } from '../net/status.ts';
import { skillProgressText, trainingFor } from '../ui/training_store.ts';
import { limits, nextStat, weights } from './training.ts';
import builds from './builds.json' with { type: 'json' };
import type { CompanionSave } from './types.ts';
import { COMPANION_DEFS, type CompanionDef, type CompanionHome, PERSONALITIES, type PersonalityId, loadCompanionSave, lookFace, lookFromFace, lookGfx, otherCompanionLooks, pickTeamLook, saveCompanion } from './types.ts';
import { CompanionBrain } from './brain.ts';

/** 方向表同 world.ts：0 是 y-1，顺时针到 7 */
const DIRS: [number, number][] = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]];
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** 伙伴单场战斗结算行（传给老板战斗结算窗显示） */
export interface CompanionBattleGain {
  name: string;
  exp: number;
  levelUp: boolean;
  level: number;
  isPet?: boolean;
}

export interface CompanionHost {
  wsUrl: string;
  ownerUser: string;
  ownerChar: string;
  ownerSession: Session;
  onManualReady?: () => void;
  catchTeam?: CompanionBrain['catchTeam'];
  ownerFloor: () => number;
  ownerPos: () => { x: number; y: number };
  walkable: (x: number, y: number) => boolean;
  isDialogOpen: () => boolean;
  onChat: (text: string) => void;
  onQuestRefresh: () => void;
  /** 伙伴解锁时弹的提示（伙伴 1 是恐龙博士的话，别的伙伴各有一句）；mgr 是哪个伙伴 */
  onDoctorTip: (text: string, speaker: string, mgr: CompanionManager) => void;
  onCompanionBattleResult: (gains: CompanionBattleGain[]) => void;
  onChange: () => void;
  /** 伙伴自己的状态包（P/I/K/W…）到了：人物、宠物、道具窗正在看伙伴时跟着重画 */
  onCompCraft?: (ok:number, pet:number, slot:number) => void;
  onCompStatus?: (kind: string) => void;
  onLearningPoints?: (name: string, gain: number) => void;
  /** 伙伴操作的结果说明（穿不上、骑不了的原因）：写在画面底下那一行 */
  onTip?: (msg: string) => void;
}

export interface CompanionSnapshot {
  unlocked: boolean;
  /** 招募过（离队后可以从任何地方召回，不用再去广场找；老板 12-16） */
  met: boolean;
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
  exp: number;
  maxExp: number;
  vital: number;
  str: number;
  tgh: number;
  dex: number;
  atk: number;
  def: number;
  quick: number;
  charm: number;
  luck: number;
  earth: number;
  water: number;
  fire: number;
  wind: number;
  skillUpPoints: number;
  battlePet: number;
  ridePetNo: number;
  learnride: number;
  pets: (Pet | null)[];
  items: (Item | null)[];
  ownerPets: (Pet | null)[];
  ownerItems: (Item | null)[];
  ownerBattlePet: number;
  ownerRidePetNo: number;
  statusTip: string;
  floor: number;
  x: number;
  y: number;
  home: CompanionHome;
  /** 第几个伙伴（1~4）、界面里用的号（c1~c4） */
  idx: number;
  id: string;
}

/** 自动交易会话状态（双方自动走 char/trade.c 协议） */
interface AutoTradeState {
  dir: 'give' | 'take';
  kind: 'I' | 'P';
  slot: number;
  ownerOpp: { fd: string; name: string } | null;
  compOpp: { fd: string; name: string } | null;
  putSent: boolean;
  itemSeenByReceiver: boolean;
  ownerConfirmSent: boolean;
  compConfirmSent: boolean;
  ownerGotConfirm: boolean;
  compGotConfirm: boolean;
  ownerSentK: boolean;
  compSentK: boolean;
  closedOwner: boolean;
  closedComp: boolean;
  succeeded: boolean;
  notes: string[];
  resolve: (res: { ok: boolean; msg: string }) => void;
  timer: ReturnType<typeof setTimeout>;
}

let loginQueue = Promise.resolve();
export class CompanionManager {
  private host: CompanionHost;
  private save: CompanionSave;
  private rejected = false;

  get canReplaceLegacy() {
    return this.rejected && !this.online && !this.save.joined && !this.save.levelInited &&
      this.save.account === legacyAccount(this.host.ownerUser, this.def.idx);
  }

  async replaceLegacy() {
    if (!this.canReplaceLegacy || this.destroyed || this.loginPromise) return false;
    const before = this.save;
    this.save = { ...before, account: roleAccount(this.host.ownerUser, this.host.ownerChar, this.def.idx) };
    if (!await this.ensureOnline()) {
      this.save = before;
      this.persist();
      return false;
    }
    this.persist();
    this.host.onQuestRefresh();
    return this.spawnAtHome();
  }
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
  private rejoinInFlight = false;
  private rejoinTimer: ReturnType<typeof setTimeout> | null = null;
  private ownerInBattle = false;
  private lastPartyOk: { req: number; ok: number; at: number } | null = null;
  private activeTrade: AutoTradeState | null = null;
  private lastCompSysMsg: { text: string; at: number } | null = null;
  private statusTip = '';

  readonly def: CompanionDef;
  /** 几个伙伴同时入队会抢老板的组队请求，排着一个一个来 */
  private static joinChain: Promise<unknown> = Promise.resolve();

  constructor(host: CompanionHost, idx = 1) {
    this.host = host;
    this.def = COMPANION_DEFS.find((d) => d.idx === idx) ?? COMPANION_DEFS[0];
    this.save = loadCompanionSave(host.ownerUser, host.ownerChar, this.def.idx);
    // 招募过一次就一直算解锁（12-17 老板：转生后任务记录清空，伙伴不能重新解锁、也不会重复给）
    if (this.save.joined || this.save.levelInited) this.unlocked = true;
  }

  get state(): CompanionSnapshot {
    const p = this.comp?.status.player;
    const os = this.host.ownerSession.status;
    const inParty = this.isInOwnerParty();
    return {
      unlocked: this.unlocked,
      met: !!this.save.levelInited,
      online: this.online,
      joined: this.save.joined,
      inParty,
      inBattle: (this.brain?.active ?? false) || this.ownerInBattle,
      busy: this.busy,
      account: this.save.account,
      charName: this.save.charName,
      displayName: this.save.displayName,
      personality: this.save.personality,
      level: p?.level ?? 1,
      hp: p?.hp ?? 0,
      maxHp: p?.maxHp ?? 0,
      mp: this.battleMp ?? p?.mp ?? 0,
      maxMp: p?.maxMp ?? 0,
      exp: p?.exp ?? 0,
      maxExp: p?.maxExp ?? 0,
      vital: p?.vital ?? 0,
      str: p?.str ?? 0,
      tgh: p?.tgh ?? 0,
      dex: p?.dex ?? 0,
      atk: p?.atk ?? 0,
      def: p?.def ?? 0,
      quick: p?.quick ?? 0,
      charm: p?.charm ?? 0,
      luck: p?.luck ?? 0,
      earth: p?.earth ?? 0,
      water: p?.water ?? 0,
      fire: p?.fire ?? 0,
      wind: p?.wind ?? 0,
      skillUpPoints: this.comp?.status.skillUpPoints ?? 0,
      battlePet: this.comp?.status.battlePet ?? -1,
      ridePetNo: p?.ridePetNo ?? -1,
      learnride: p?.learnride ?? 0,
      pets: this.comp?.status.pets ?? [null, null, null, null, null],
      items: this.comp?.status.items ?? [],
      ownerPets: os.pets,
      ownerItems: os.items,
      ownerBattlePet: os.battlePet,
      ownerRidePetNo: os.player.ridePetNo ?? -1,
      statusTip: this.statusTip,
      floor: this.compPos.floor,
      x: this.compPos.x,
      y: this.compPos.y,
      home: this.def.home,
      idx: this.def.idx,
      id: this.id,
    };
  }

  /** 界面里的成员号（人物窗成员牌、panels.viewing） */
  get id(): string { return `c${this.def.idx}`; }

  /** 伙伴的连线（在线时）：人物、宠物、道具窗切到伙伴时，直接拿它的状态、用它发换装/出战/骑乘 */
  get session(): Session | null { return this.online ? this.comp : null; }

  takeManual(turn: number) { return this.brain?.takeManual(turn); }
  get battleMp() { return this.brain?.battleMp; }
  get battleLog(): string[] { return this.brain?.log ?? []; }

  private setTip(msg: string) {
    this.statusTip = msg;
    if (msg) this.host.onTip?.(msg);
    this.host.onChange();
  }

  /** 给任务面板用：e16 在交 30 级贝鲁卡前插入“去萨姆吉尔村广场找伙伴” */
  private homePromise: Promise<boolean> | null = null;

  get atHome() {
    const h = this.def.home;
    return this.online && this.compPos.floor === h.floor && this.compPos.x === h.x && this.compPos.y === h.y;
  }

  questStepInfo(): { name: string; joined: boolean; ready: boolean; floor: number; x: number; y: number } {
    return {
      name: this.save.displayName,
      ready: this.atHome,
      joined: this.save.joined,
      floor: this.def.home.floor,
      x: this.def.home.x,
      y: this.def.home.y,
    };
  }

  /** 伙伴身上（装备 + 背包）有没有这件道具（任务指引用：打赢 BOSS 掉的道具可能落到伙伴身上） */
  hasItem(name: string): boolean {
    return !!this.comp?.status.items.some((it) => it?.name === name);
  }
  get displayName() { return this.save.displayName; }
  /** 判断被点击的玩家是不是我们的伙伴 1 */
  isCompanionPlayer(name: string): boolean {
    return !!name && (name === this.save.charName || name === this.save.displayName);
  }

  /** 老板拿到任务标记（补丁 0019 @quest）时调用 */
  onQuestFlags(end: number[], now: number[]) {
    if (!this.def.unlock(end, now)) return;
    const newlyUnlocked = !this.unlocked;
    this.unlocked = true;
    if (newlyUnlocked) {
      this.host.onChange();
      this.host.onQuestRefresh();
    }
    if (this.save.joined) {
      void this.ensureRejoined();
    } else if (!this.atHome && !this.busy && !this.rejected) {
      void this.spawnAtHome();
    }
  }

  /** 老板地图位置更新时调用（刷新重登后拿到坐标即可触发自动回队；战败回村后也会触发） */
  onOwnerSelf() {
    if (this.save.joined && !this.autoRejoinStarted && this.host.ownerFloor() > 0) {
      void this.ensureRejoined();
    } else if (this.save.joined && this.online && !this.isInOwnerParty()) {
      this.scheduleRejoin();
    }
  }

  /** 老板进出战斗通知（用于判断逃跑/战败后是否需要把走散的伙伴接回队） */
  setOwnerInBattle(inBattle: boolean) {
    const was = this.ownerInBattle;
    this.ownerInBattle = inBattle;
    if (was && !inBattle && this.save.joined && !this.isInOwnerParty()) {
      this.scheduleRejoin();
    }
    this.host.onChange();
  }

  /** 原版服务端弹窗关闭时调用：如果博士提示在排队，此时弹出来，不顶掉原版台词 */
  onDialogClosed() {
    if (this.pendingIntro) this.tryShowIntro();
  }

  /** 老板队伍变化时同步刷新界面；若意外掉队且未手动离队则安排回队 */
  onOwnerPartyChange() {
    if (this.save.joined && this.online && !this.busy && !this.activeTrade && !this.isInOwnerParty()) {
      this.scheduleRejoin();
    }
    this.host.onChange();
  }

  /** 老板收到聊天栏消息时顺便记录（用于捕获自动交易时的服务端提示） */
  onOwnerChatNote(text: string) {
    if (!this.activeTrade || !text) return;
    this.activeTrade.notes.push(text);
    if (text.includes('交易ＯＫ') || text.includes('交易OK')) this.activeTrade.succeeded = true;
  }

  private tryShowIntro() {
    if (!this.pendingIntro || !this.atHome || this.save.joined || this.host.isDialogOpen()) return;
    this.pendingIntro = false;
    this.save.introShown = true;
    this.persist();
    setTimeout(() => {
      if (this.destroyed || !this.atHome || this.save.joined) return;
      if (this.host.isDialogOpen()) return;
      this.host.onDoctorTip(this.def.intro.text, this.def.intro.speaker, this);
    }, 350);
  }

  private persist() {
    saveCompanion(this.host.ownerUser, this.host.ownerChar, this.save, this.def.idx);
  }

  /** 老板当前队伍里是否有这个伙伴 */
  /** 精灵召唤：接受后服务端把两个信物放进伙伴背包，等到了就整格挪给老板（补丁 0087 的 @take） */
  private async handAngelTokens() {
    const names = ['精灵勇者信物', '精灵使者信物'];
    for (let t = 0; t < 20; t++) {
      await sleep(500);
      const items = this.comp?.status.items ?? [];
      const slots = items.map((it, i) => (it && names.includes(it.name) ? i : -1)).filter((i) => i >= 0);
      if (slots.length < 2 && t < 19) continue;
      for (const i of slots) {
        const r = await this.directItem('take', i);
        if (!r?.ok) this.host.onChat(`${this.save.displayName} 的${items[i]?.name ?? '信物'}没挪过来：${r?.msg || '要在队里、你当队长'}`);
      }
      return;
    }
  }

  private isInOwnerParty(): boolean {
    const party = this.host.ownerSession.status.party;
    return party.some((m) => m && m.name === this.save.charName);
  }

  /** 由本机网关核对两条连接，再把限定的伙伴操作交给游戏服 */
  private async requestCompanion(action: 'train' | 'bind' | 'grow' | 'send' | 'repair' | 'pettrans', extra: Record<string, number>): Promise<boolean> {
    const pos = this.host.ownerPos();
    try {
      if (location.port === '5181') {
        return action === 'send' && !!(await summonCompanion(this.host.ownerUser, {
          target: this.save.account, group: pageGroup, x: pos.x, y: pos.y, ...extra,
        }));
      }
      const res = await fetch('/gm/companion', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          owner: this.host.ownerUser, character: this.host.ownerChar, group: pageGroup,
          target: this.save.account,
          action,
          personality: this.save.personality,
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
    const pending = loginQueue.then(() => this.doLogin());
    loginQueue = pending.then(() => {}, () => {});
    this.loginPromise = pending.finally(() => { this.loginPromise = null; });
    return this.loginPromise;
  }

  private async doLogin(retry = true): Promise<boolean> {
    if (this.destroyed) return false;
    this.compPos = { floor: 0, x: 0, y: 0 };
    const s = new Session({
      onSelf: (p) => {
        this.compPos = { floor: p.floor, x: p.x, y: p.y };
        this.host.onChange();
      },
      onEncounterResult: (r) => {
        this.brain?.onEncounter(r);
        this.host.onChange();
      },
      onBattle: (line) => {
        if (line.startsWith('TRAIN|')) {
          if (this.destroyed || (this.comp && this.comp !== s)) return;
          const [,ok,plan,used] = line.split('|').map(Number);
          const delayed = this.plan === -1 && this.comp === s;
          this.plan = plan;
          this.usedSlots = used;
          this.trainingReply?.(ok === 1);
          if (delayed) {
            this.onCompPlayerStatus();
            this.host.onChange();
          }
          return;
        }
        this.brain?.onBattleLine(line);
      },
      onBattleResult: (r) => this.onCompBattleResult(r),
      onPlaceSelf: (x, y) => {
        s.pos = { x, y };
        this.compPos.x = x;
        this.compPos.y = y;
        this.brain?.onPlaceSelf();
        this.host.onChange();
      },
      onPetSkillResult: (ok,no,slot) => this.host.onCompCraft?.(ok,no,slot),
      onStatus: (k) => {
        if (k === 'P') this.onCompPlayerStatus();
        this.host.onCompStatus?.(k);
        this.host.onChange();
      },
      onLearningPoints: gain => this.host.onLearningPoints?.(this.save.displayName, gain),
      onSkillProgress: (name, level) => {
        if (level === 100) trainingFor(s.status);
        this.host.onChat(skillProgressText(this.save.displayName, name, level));
      },
      onChat: (c) => {
        if (!c.speaker && c.text) {
          this.lastCompSysMsg = { text: c.text, at: Date.now() };
          if (this.activeTrade) {
            this.activeTrade.notes.push(c.text);
            if (c.text.includes('交易ＯＫ') || c.text.includes('交易OK')) this.activeTrade.succeeded = true;
          }
        }
      },
      // 精灵召唤（12-17，服务端补丁 0115）：老板点「精灵召唤」后服务端挑这个伙伴当使者，发召唤窗（type 101、seqno 520）；
      // 伙伴自动接受，接着把精灵使者信物、精灵勇者信物都挪给老板（使者是 AI，老板带着两个信物去做任务、领奖）
      onWindow: (w) => {
        if (w.type === 101 && w.seqno === 520 && w.buttons > 0) {
          s.windowReply(w, BTN.YES, '');
          this.host.onChat(`${this.save.displayName} 接下了精灵召唤，当你的使者，信物马上交给你。`);
          void this.handAngelTokens();
        }
      },
      onTrade: (f) => this.handleCompTrade(f),
      onParty: (req, ok) => {
        this.lastPartyOk = { req, ok, at: Date.now() };
        if (req === 0 && ok && this.comp) {
          this.comp.status.party = [null, null, null, null, null];
          this.comp.syncPos();
          if (this.save.joined && !this.busy && !this.activeTrade) this.scheduleRejoin();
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
    brain.manualEnabled = () => this.awakened;
    brain.onManualReady = this.host.onManualReady;
    brain.catchTeam = this.host.catchTeam;
    brain.onPetMissing = name => {
      this.host.onCompStatus?.('K');
      this.host.onChat(this.save.displayName + '的' + name + '不在场上，战后若能出战会重新申请。');
    };
    brain.onBattleEnd = () => {
      if (this.comp === s) this.onCompPlayerStatus(true);
      if (this.save.joined && !this.isInOwnerParty()) this.scheduleRejoin();
      this.host.onChange();
    };
    try {
      const list = await s.login(this.host.wsUrl, this.save.account, this.save.pass);
      this.rejected = false;
      let charName = this.save.charName;
      if (list.length > 0) {
        // 账号已有角色（可能上次建过），沿用已有角色名
        charName = list[0].name;
        const look = lookFromFace(list[0].face);
        if (look && lookGfx(look) !== lookGfx(this.save.look)) this.updateLook(look);
        if (charName !== this.save.charName) {
          this.save.charName = charName;
          if (!this.save.displayName) this.save.displayName = charName;
          this.persist();
        }
      } else {
        // 出生村是这个伙伴自己的村子（types.ts COMPANION_DEFS 的 hometown），初始属性按性格分配。
        // 四属性随机（12-16 老板：原来全是 5 地 5 水）：随机挑一对相邻属性（地水/水火/火风/风地，对立的地火、水风服务端会拒），10 点随机分
        const attrs = [0, 0, 0, 0], i = Math.floor(Math.random() * 4), a = Math.floor(Math.random() * 11);
        attrs[i] = a; attrs[(i + 1) % 4] = 10 - a;
        // 按主角和已建伙伴补齐五组限定坐骑、四虎和四色
        const me = lookFromFace(this.host.ownerSession.status.face);
        this.save.look = pickTeamLook([...(me ? [me] : []), ...otherCompanionLooks(this.host.ownerUser, this.host.ownerChar, this.def.idx)]);
        this.persist();
        await s.createChar({
          slot: 0,
          name: charName,
          gfx: lookGfx(this.save.look),
          face: lookFace(this.save.look),
          stats: [0, 1, 2, 3].map(i => builds[this.save.personality].filter(n => n === i).length),
          attrs,
          hometown: this.def.hometown,
        });
      }
      await s.charLogin(charName);
      // 导师和技能店按本次连接确认伙伴编号，重登后也要重新登记。
      if (!this.destroyed && location.port !== '5181' && !await this.requestCompanion('bind', {})) {
        this.host.onChat(this.displayName + ' 的伙伴身份未确认，请检查更新包并重新登录。');
        s.close();
        brain.destroy();
        return false;
      }
      if (this.destroyed) { s.close(); return false; }
      if (location.port !== '5181') {
        // -1 表示还没收到方案，不能按未觉醒的性格默认值消耗旧档点数。
        this.plan = -1;
        this.usedSlots = 0;
        const read = await this.train(0);
        if (read === false || this.destroyed) {
          if (!this.destroyed) this.host.onChat(this.save.displayName + ' 培养请求未通过，请检查服务端更新后再召回。');
          s.close(); brain.destroy(); return false;
        }
        if (read === 'pending' && this.plan === -1) {
          void this.train(0).then(() => {
            if (!this.destroyed && this.comp === s && this.plan === -1)
              this.host.onChat(this.save.displayName + ' 培养方案尚未同步，已暂停自动加点。请检查更新并重新登录。');
          });
        }
      }
      // 旧档可能只收到部分定级指令。服务端按存档等级核对，保留已分配和未用点数。
      if (location.port !== '5181' && list[0]?.level > 1) {
        if (!await this.requestCompanion('repair', { level: list[0].level })) {
          this.host.onChat(this.save.displayName + ' 的属性核对失败，请重新登录。');
        }
      }
      this.comp = s;
      s.status.face = lookFace(this.save.look);   // 人物窗右边的头像
      this.brain = brain;
      this.lastPoints = 0;
      this.onCompPlayerStatus();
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
      if (retry && e instanceof LoginError && e.kind === 'connect' && !e.rejected && !this.destroyed) {
        await new Promise(resolve => setTimeout(resolve, 600));
        return this.doLogin(false);
      }
      if (!this.destroyed && e instanceof LoginError && e.rejected) {
        this.rejected = true;
        this.host.onChat(this.canReplaceLegacy
          ? this.save.displayName + ' 的旧伙伴账号无法登录。请先检查原浏览器和存档，或点「状况」里的「招募」选择新建。'
          : this.save.displayName + ' 登录失败。请用原浏览器和原角色检查存档，不要清除网站数据。');
      }
      console.warn('[companion] 伙伴登录失败：', e);
      return false;
    }
  }

  /** 伙伴收到战后 RS 结算（battle/battle.c:4052-4150 BATTLE_GetExpGold）：转发给老板结算窗显示 */
  private onCompBattleResult(r: BattleResult) {
    if (!this.comp || !r.gains.length) return;
    const emit = () => {
      if (!this.comp || this.destroyed) return;
      const out: CompanionBattleGain[] = [];
      for (const g of r.gains) {
        if (g.exp <= 0 && !g.levelUp) continue;
        if (g.pet === -2) {
          out.push({
            name: this.save.displayName,
            exp: g.exp,
            levelUp: g.levelUp,
            level: this.comp.status.player.level ?? 1,
          });
        } else if (g.pet >= 0) {
          const pet = this.comp.status.pets[g.pet];
          const pName = pet ? (pet.freeName || pet.name) : `宠物${g.pet + 1}`;
          out.push({
            name: `${this.save.displayName}·${pName}`,
            exp: g.exp,
            levelUp: g.levelUp,
            level: pet?.level ?? 1,
            isPet: true,
          });
        }
      }
      if (out.length) this.host.onCompanionBattleResult(out);
      this.host.onChange();
    };
    // 若升级了，稍等 120ms 让服务端同步完 P/K 新等级包再读 level，确保“升到 Lv.X”准确
    if (r.gains.some((g) => g.levelUp)) setTimeout(emit, 120);
    else emit();
  }

  private plan = 0;
  private usedSlots = 0;
  private trainingReply?: (ok: boolean) => void;
  get awakened() { return this.plan > 0; }
  markAwakened() {
    if (this.plan <= 0) this.plan = 2;
    this.host.onChange();
  }
  get trainingPlan() { return this.plan; }
  get trainingSlots() { return this.usedSlots; }

  private async train(plan: number, points?: number[]) {
    if (this.trainingReply || this.destroyed || location.port === '5181') return false;
    const args: Record<string,number> = {plan};
    if (points) {
      if (points.length !== 4 || !points.every(v=>Number.isInteger(v) && v>=0 && v<=999)) return false;
      args.first = points[0]*1000+points[1];
      args.last = points[2]*1000+points[3];
    }
    return new Promise<boolean | 'pending'>(resolve => {
      let accepted = false;
      const finish = (ok: boolean | 'pending') => {
        if (this.trainingReply !== finish) return;
        clearTimeout(timer);
        this.trainingReply = undefined;
        resolve(ok);
      };
      // 仅已通过网关的只读查询允许延迟返回，保存和洗点必须等明确确认。
      const timer = setTimeout(()=>finish(accepted && plan === 0 ? 'pending' : false),3000);
      this.trainingReply = finish;
      void this.requestCompanion('train',args).then(sent=>{ accepted = sent; if (!sent) finish(false); });
    });
  }

  async configureTraining(plan: number, points?: number[]) {
    if (!this.session || this.busy || this.ownerInBattle || this.brain?.active || !this.isInOwnerParty()) return false;
    if (!this.awakened) return false;
    if (await this.train(plan,points) !== true) return false;
    if (plan) {
      this.onCompPlayerStatus(true);
      this.host.onChange();
    }
    return true;
  }

  private lastPoints = 0;
  /** 伙伴自动加点。转生时只有服务端可以重置等级和属性。 */
  private onCompPlayerStatus(afterBattle = false) {
    // 服务端忽略战斗中的加点。退出战斗后再按剩余点数发送。
    if (!this.comp || this.brain?.active || this.plan === -1 || this.plan === 1 || this.trainingReply) return;
    // 建角、定级和升级沿用同一套 20 点顺序（体、腕、耐、速）。连续状态包不重复发。
    const { player, skillUpPoints } = this.comp.status;
    const compLv = player.level ?? 1;
    if (skillUpPoints > 0 && (afterBattle || skillUpPoints !== this.lastPoints) && player.vital != null) {
      if (this.plan >= 3) {
        const stats = [player.vital, player.str, player.tgh, player.dex];
        if (!stats.every((v): v is number => typeof v === 'number')) return;
        this.lastPoints = skillUpPoints;
        this.comp.skillUp(nextStat(stats, weights(this.plan,this.save.personality), limits(this.comp.status.prof?.cls ?? 0)));
        return;
      }
      const order = builds[this.save.personality];
      const start = Math.max(0, 20 + (compLv - 1) * 3 - skillUpPoints);
      // 与服务端 CHAR_SkillUp 的职业上限一致，跳过已满的属性。
      const cls = this.comp.status.prof?.cls;
      for (let i = 0; i < order.length; i++) {
        const stat = order[(start + i) % order.length];
        if (stat === 3 && ((cls === 1 && (player.dex ?? 0) >= 200) || (cls === 3 && (player.dex ?? 0) >= 400))) continue;
        if ((cls === 2 || cls === 3) && ((stat === 1 && (player.str ?? 0) >= 200) || (stat === 2 && (player.tgh ?? 0) >= 200))) continue;
        this.comp.skillUp(stat);
        break;
      }
    }
    this.lastPoints = player.vital == null ? 0 : skillUpPoints;
  }

  /** 让伙伴上线并站到自己村子广场 */
  async spawnAtHome(): Promise<boolean> {
    if (this.destroyed || this.save.joined || this.busy) return false;
    if (this.homePromise) return this.homePromise;
    this.homePromise = this.arriveHome().finally(() => { this.homePromise = null; });
    return this.homePromise;
  }

  private async arriveHome() {
    if (!(await this.ensureOnline())) {
      if (!this.destroyed && !this.rejected) this.host.onChat(this.displayName + ' 未能上线，点「状况」里的「招募」重试。');
      return false;
    }
    if (!this.atHome) {
      await sleep(400);
      if (this.destroyed || this.save.joined || this.busy || !this.online) return false;
      const h = this.def.home;
      await this.moveCompTo(h.floor, h.x, h.y);
    }
    if (this.destroyed || this.save.joined || this.busy) return false;
    this.host.onQuestRefresh();
    if (!this.atHome) {
      this.host.onChat(this.displayName + ' 未到广场，点「状况」里的「招募」重试，无需重做任务。');
      return false;
    }
    if (this.unlocked && !this.save.introShown) {
      this.pendingIntro = true;
      this.tryShowIntro();
    }
    return true;
  }

  /** 传送伙伴到指定位置（若已经在目标格附近就不重复传） */
  private async moveCompTo(floor: number, tx: number, ty: number): Promise<boolean> {
    if (this.compPos.floor === floor && this.compPos.x === tx && this.compPos.y === ty) return true;
    const ok = await this.requestCompanion('send', { floor, tx, ty });
    if (!ok) return false;
    for (let n = 0; n < 20 && !this.destroyed; n++) {
      await sleep(100);
      if (this.compPos.floor === floor && this.compPos.x === tx && this.compPos.y === ty) return true;
    }
    return false;
  }

  get look() { return this.save.look; }

  private updateLook(look: typeof this.save.look) {
    this.save.look = look;
    if (this.comp) this.comp.status.face = lookFace(look);
    this.persist();
  }

  async style(next = -1, old = -1, fee = -1, drop = 0) {
    const result = await this.host.ownerSession.companionStyle(this.def.idx, next, old, fee, drop);
    const base = result === 'ok style' ? next : Number(/^style (\d+) /.exec(result)?.[1]);
    const look = lookFromFace(30000 + (base - 100000) * 5);
    if (Number.isFinite(base) && look && lookGfx(this.save.look) !== base) this.updateLook(look);
    return result;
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

  /** 招募伙伴入队（或离队后召回：joinOwnerParty 会把伙伴传到老板身边再入队，在哪都行） */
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
      const met = !!this.save.levelInited;   // 召回（招募过）用回队台词
      if (!this.comp.status.player.transmigration && curLv <= targetLv && (!met || curLv < targetLv)) {
        if (location.port !== '5181') {
          const sent = await this.requestCompanion('grow', { level: targetLv });
          const ready = () => {
            const status = this.comp?.status, p = status?.player;
            return p?.level === targetLv && p.vital != null && p.str != null && p.tgh != null && p.dex != null &&
              p.vital + p.str + p.tgh + p.dex + (status?.skillUpPoints ?? 0) >= 20 + (targetLv - 1) * 3;
          };
          for (let n = 0; sent && !ready() && n < 30; n++) await sleep(100);
          if (!sent || !ready()) {
            this.host.onChat(this.save.displayName + ' 定级或加点未完成，请重新召回。');
            return false;
          }
        }
        this.save.levelInited = true;
      }
      const joined = await this.joinOwnerParty();
      if (joined) {
        this.save.joined = true;
        this.persist();
        this.host.onChat(met ? `${this.save.displayName} 回到了你的队伍。「${PERSONALITIES[this.save.personality].rejoin}」`
          : `${this.save.displayName} 加入了你的队伍！「${PERSONALITIES[this.save.personality].join}」`);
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

  /** 逃跑、伙伴/老板倒下、或伙伴在别的战斗结束后走散：自动走回老板身边重新入队 */
  private scheduleRejoin(delayMs = 700) {
    if (this.destroyed || !this.save.joined || !this.online || this.busy || this.activeTrade || this.rejoinInFlight) return;
    if (this.isInOwnerParty()) return;
    if (this.rejoinTimer) { clearTimeout(this.rejoinTimer); this.rejoinTimer = null; }
    this.rejoinTimer = setTimeout(() => {
      this.rejoinTimer = null;
      void this.doAutoRejoin();
    }, delayMs);
  }

  private async doAutoRejoin() {
    if (this.destroyed || !this.save.joined || !this.online || this.busy || this.activeTrade || this.rejoinInFlight) return;
    if (this.isInOwnerParty()) return;
    // 如果老板或伙伴仍在战斗中，等 1.8 秒后再检查（双方退出战斗时也会再次触发 scheduleRejoin）
    if (this.ownerInBattle || this.brain?.active) {
      this.scheduleRejoin(1800);
      return;
    }
    this.rejoinInFlight = true;
    this.host.onChange();
    try {
      for (let round = 0; round < 4; round++) {
        if (this.destroyed || !this.save.joined || this.busy || this.activeTrade) return;
        if (this.isInOwnerParty()) return;
        if (this.ownerInBattle || this.brain?.active) {
          this.scheduleRejoin(1800);
          return;
        }
        const ok = await this.joinOwnerParty();
        if (ok) {
          this.host.onChat(`${this.save.displayName} 回到了你的队伍。「${PERSONALITIES[this.save.personality].rejoin}」`);
          return;
        }
        await sleep(1200);
      }
    } finally {
      this.rejoinInFlight = false;
      this.host.onChange();
    }
  }

  /** 把伙伴挪到老板相邻可行走格并朝向老板，返回是否就位 */
  private async placeAdjacentAndFaceOwner(attempt = 0): Promise<boolean> {
    const comp = this.comp;
    const fl = this.host.ownerFloor();
    if (!comp || !this.online || !fl) return false;
    const direction = () => {
      const pos = this.host.ownerPos();
      if (this.comp !== comp || !this.online || this.host.ownerFloor() !== fl || this.compPos.floor !== fl) return -1;
      return DIRS.findIndex(([x,y]) => this.compPos.x + x === pos.x && this.compPos.y + y === pos.y);
    };
    if (attempt || direction() < 0) {
      const pos = this.host.ownerPos();
      const options = DIRS.map(([x,y]) => ({x:pos.x+x,y:pos.y+y}))
        .filter(({x,y}) => this.host.walkable(x,y));
      const pick = options[(this.def.idx + attempt) % options.length];
      if (!pick || !await this.moveCompTo(fl, pick.x, pick.y)) return false;
    }
    const dir = direction();
    if (dir < 0) return false;
    comp.turn(dir);
    await sleep(200);
    return direction() === dir;
  }

  /** 确保老板允许组队 + 把伙伴传到老板相邻可行走格 + 伙伴朝向老板发 PR(1) */
  private joinOwnerParty(): Promise<boolean> {
    const run = CompanionManager.joinChain.then(() => this.joinOwnerPartyNow());
    CompanionManager.joinChain = run.catch(() => false);
    return run;
  }

  private async joinOwnerPartyNow(): Promise<boolean> {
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
      // 五兄弟山寨的挑战通道禁止组队，传送后由 onOwnerSelf 重新调度。
      if (this.host.ownerFloor() === 31706 && this.host.ownerPos().y >= 58) return false;
      if (!(await this.placeAdjacentAndFaceOwner(attempt))) { await sleep(400); continue; }
      const before = Date.now();
      this.comp.party(1);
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

  /** 离队：伙伴发 PR(0) 离队，再传回自己村子广场站着 */
  async leave(): Promise<boolean> {
    if (this.busy) return false;
    this.busy = true;
    this.host.onChange();
    try {
      this.save.joined = false;
      this.persist();
      if (this.rejoinTimer) { clearTimeout(this.rejoinTimer); this.rejoinTimer = null; }
      if (this.comp && this.online) {
        this.comp.party(0);
        await sleep(400);
        await this.moveCompTo(this.def.home.floor, this.def.home.x, this.def.home.y);
      }
      this.host.onChat(`${this.save.displayName} 已离队，回到了${this.def.home.place}。「${PERSONALITIES[this.save.personality].leave}」可在「状况」里点「召回」让伙伴归队。`);
      this.host.onQuestRefresh();
      return true;
    } finally {
      this.busy = false;
      this.host.onChange();
    }
  }

  // ==================== 自动交易（宠物/装备分配与收回，走原版 char/trade.c） ====================

  /** 老板收到 TD 消息时先交这里判断：正在执行伙伴自动交易时返回 true 拦截，不弹原版交易窗 */
  handleOwnerTrade(f: string[]): boolean {
    const tr = this.activeTrade;
    if (!tr) return false;
    const kind = f[0];
    if (kind === 'C' && f[3] === '1') {
      tr.ownerOpp = { fd: f[1], name: f[2] };
      this.stepTrade(tr);
    } else if (kind === 'T') {
      const what = f[3];
      if (what === 'I' || what === 'P') {
        if (tr.dir === 'take') tr.itemSeenByReceiver = true;
        this.stepTrade(tr);
      } else if (what === 'C' || what === 'A') {
        tr.ownerGotConfirm = true;
        this.stepTrade(tr);
      }
    } else if (kind === 'W') {
      tr.closedOwner = true;
      if (tr.closedComp) this.finishTrade(tr);
      else setTimeout(() => { if (this.activeTrade === tr) this.finishTrade(tr); }, 350);
    }
    return true;
  }

  private handleCompTrade(f: string[]) {
    const tr = this.activeTrade;
    if (!tr) return;
    const kind = f[0];
    if (kind === 'C' && f[3] === '1') {
      tr.compOpp = { fd: f[1], name: f[2] };
      this.stepTrade(tr);
    } else if (kind === 'T') {
      const what = f[3];
      if (what === 'I' || what === 'P') {
        if (tr.dir === 'give') tr.itemSeenByReceiver = true;
        this.stepTrade(tr);
      } else if (what === 'C' || what === 'A') {
        tr.compGotConfirm = true;
        this.stepTrade(tr);
      }
    } else if (kind === 'W') {
      tr.closedComp = true;
      if (tr.closedOwner) this.finishTrade(tr);
      else setTimeout(() => { if (this.activeTrade === tr) this.finishTrade(tr); }, 350);
    }
  }

  private tradeList3(kind: 'I' | 'P' | null, slot: number): string {
    if (kind === 'I') return `I|${slot}|I|-1|P|-1`;
    if (kind === 'P') return `I|-1|I|-1|P|${slot}`;
    return 'I|-1|I|-1|P|-1';
  }

  private stepTrade(tr: AutoTradeState) {
    if (!this.comp || !tr.ownerOpp || !tr.compOpp) return;
    const owner = this.host.ownerSession;
    const comp = this.comp;
    const oHdr = `${tr.ownerOpp.fd}|${tr.ownerOpp.name}`;
    const cHdr = `${tr.compOpp.fd}|${tr.compOpp.name}`;

    // 1. 放上物品或宠物（老格式：道具 I|1|slot，宠物 P|3|slot，见 ui/trade.ts:3）
    if (!tr.putSent) {
      tr.putSent = true;
      const payload = tr.kind === 'I' ? `I|1|${tr.slot}` : `P|3|${tr.slot}`;
      if (tr.dir === 'give') owner.trade(`T|${oHdr}|${payload}`);
      else comp.trade(`T|${cHdr}|${payload}`);
      // 兜底：若服务端拒绝放物（不会回传 T 给对方），1.2 秒后取消交易并把服务端提示返回给老板
      setTimeout(() => {
        if (this.activeTrade === tr && !tr.itemSeenByReceiver) {
          owner.trade(`W|${oHdr}`);
          comp.trade(`W|${cHdr}`);
          this.finishTrade(tr);
        }
      }, 1200);
      return;
    }

    // 2. 接收方看到放上的东西后，双方锁定确认
    if (tr.itemSeenByReceiver && !tr.ownerConfirmSent && !tr.compConfirmSent) {
      tr.ownerConfirmSent = true;
      tr.compConfirmSent = true;
      owner.trade(`T|${oHdr}|C|confirm`);
      comp.trade(`T|${cHdr}|C|confirm`);
      return;
    }

    // 3. 双方都收到对方锁定确认后，各自发 K 清单成交（char/trade.c TRADE_CheckItembuf）
    if (tr.ownerGotConfirm && tr.compGotConfirm && !tr.ownerSentK && !tr.compSentK) {
      tr.ownerSentK = true;
      tr.compSentK = true;
      const giverList = this.tradeList3(tr.kind, tr.slot);
      const emptyList = this.tradeList3(null, -1);
      const ownerMine = tr.dir === 'give' ? giverList : emptyList;
      const ownerTheirs = tr.dir === 'give' ? emptyList : giverList;
      owner.trade(`T|${oHdr}|K|${ownerMine}|${ownerTheirs}`);
      comp.trade(`T|${cHdr}|K|${ownerTheirs}|${ownerMine}`);
    }
  }

  private finishTrade(tr: AutoTradeState) {
    if (this.activeTrade !== tr) return;
    clearTimeout(tr.timer);
    this.activeTrade = null;
    const reason = [...tr.notes].reverse().find((t) =>
      /无法|不能|已满|不够|取消|失败|锁定|照顾/.test(t),
    ) ?? '';
    tr.resolve({
      ok: tr.succeeded,
      msg: tr.succeeded ? '交易完成' : (reason || '交易未成功，请确认双方不在战斗中且背包/宠物栏有空位。'),
    });
  }

  /** 执行一次老板与伙伴之间的真实服务端交易（自动处理暂离队伍 → 相邻站位 → 开关 → 交易 → 回队） */
  /** 道具、宠物直接挪（服务端补丁 0087、0088）：伙伴在老板队里、老板是队长时用，不离队、不交易、不刷屏。
   *  返回 null 表示走不了（不在队里、服务端没这个补丁），调用方再退回交易。 */
  private async directItem(dir: 'give' | 'take', slot: number, pet = false): Promise<{ ok: boolean; msg: string } | null> {
    const party = this.host.ownerSession.status.party;
    const who = party.findIndex((m) => m && m.name === this.save.charName);
    if (who <= 0 || this.ownerInBattle) return null;
    const r = await this.host.ownerSession.partyMoveItem(pet ? (dir === 'give' ? 'givepet' : 'takepet') : dir, who, slot);
    if (r.startsWith('ok')) { await sleep(300); return { ok: true, msg: '' }; }
    const bag = pet ? '宠物栏' : '背包';
    if (r === 'no busy') return { ok: false, msg: '正在转交，请稍候。' };
    if (r === 'no full') return { ok: false, msg: dir === 'give' ? `${this.save.displayName} 的${bag}满了。` : `你的${bag}满了。` };
    if (r === 'no item') return { ok: false, msg: pet ? '没找到这只宠物。' : '没找到这件道具。' };
    if (r === 'no ride') return { ok: false, msg: '骑着的宠物不能给，先下来。' };
    return null;   // party / slot / timeout：老服务端或不在队里，退回交易
  }

  private async runTrade(dir: 'give' | 'take', kind: 'I' | 'P', slot: number): Promise<{ ok: boolean; msg: string }> {
    if (!this.comp || !this.online) return { ok: false, msg: '伙伴尚未上线。' };
    if (this.ownerInBattle || this.brain?.active) return { ok: false, msg: '战斗中不能交易。' };
    if (this.activeTrade) return { ok: false, msg: '正在进行另一笔交易，请稍候。' };

    const owner = this.host.ownerSession;
    const comp = this.comp;
    const wasInParty = this.isInOwnerParty();

    // 1. 确保双方允许交易（FS_FLAG.TRADE）
    if ((owner.status.flags & FS_FLAG.TRADE) === 0) {
      owner.status.flags |= FS_FLAG.TRADE;
      owner.setFlags(owner.status.flags);
      await sleep(200);
    }
    if ((comp.status.flags & FS_FLAG.TRADE) === 0) {
      comp.status.flags |= FS_FLAG.TRADE;
      comp.setFlags(comp.status.flags);
      await sleep(200);
    }

    // 2. char/trade.c:420,463 要求交易双方均不在队伍中：若在队中先静默暂离
    if (wasInParty) {
      comp.party(0);
      for (let i = 0; i < 10 && this.isInOwnerParty(); i++) await sleep(120);
      await sleep(150);
    }

    // 3. 把伙伴挪到老板相邻格并朝向老板（由伙伴发起 D|D，不动老板位置和朝向）
    if (!(await this.placeAdjacentAndFaceOwner())) {
      if (wasInParty || this.save.joined) await this.joinOwnerParty();
      return { ok: false, msg: '无法移动到你身边，请换个宽敞的位置再试。' };
    }

    // 4. 启动自动交易并等待结果
    const res = await new Promise<{ ok: boolean; msg: string }>((resolve) => {
      const tr: AutoTradeState = {
        dir, kind, slot,
        ownerOpp: null, compOpp: null,
        putSent: false, itemSeenByReceiver: false,
        ownerConfirmSent: false, compConfirmSent: false,
        ownerGotConfirm: false, compGotConfirm: false,
        ownerSentK: false, compSentK: false,
        closedOwner: false, closedComp: false,
        succeeded: false, notes: [], resolve,
        timer: setTimeout(() => {
          if (this.activeTrade === tr) {
            if (tr.ownerOpp) owner.trade(`W|${tr.ownerOpp.fd}|${tr.ownerOpp.name}`);
            if (tr.compOpp) comp.trade(`W|${tr.compOpp.fd}|${tr.compOpp.name}`);
            this.finishTrade(tr);
          }
        }, 6500),
      };
      this.activeTrade = tr;
      comp.trade('D|D');
    });

    // 等服务端同步完新的 I / K 状态包
    await sleep(350);

    // 5. 若原本在队中（或已招募），静默回队
    if (wasInParty || this.save.joined) {
      await this.joinOwnerParty();
    }
    return res;
  }

  /** 把老板身上的一只宠物交易交给伙伴 */
  async givePet(ownerSlot: number): Promise<{ ok: boolean; msg: string }> {
    if (this.busy) return { ok: false, msg: '伙伴正忙，请稍候。' };
    const os = this.host.ownerSession.status;
    const pet = os.pets[ownerSlot];
    if (!pet) return { ok: false, msg: '没找到这只宠物。' };
    if (os.player.ridePetNo === ownerSlot) return { ok: false, msg: '正在骑乘中的宠物不能直接交易，请先下马。' };
    if (this.comp && this.comp.status.pets.filter(Boolean).length >= 5) return { ok: false, msg: '伙伴宠物栏已满（最多 5 只）。' };

    this.busy = true;
    this.setTip(`正在把 ${pet.freeName || pet.name} 交给 ${this.save.displayName}…`);
    try {
      // 如果老板这只宠物正在出战，先取消出战避免服务端拒绝
      if (os.battlePet === ownerSlot) {
        this.host.ownerSession.selectPet(-1);
        this.host.ownerSession.petState(ownerSlot, 0);
        await sleep(250);
      }
      const res = (await this.directItem('give', ownerSlot, true)) ?? await this.runTrade('give', 'P', ownerSlot);
      if (res.ok) {
        const msg = `已将 ${pet.freeName || pet.name} 交给 ${this.save.displayName}。`;
        this.setTip(msg);
        this.host.onChat(msg);
        return { ok: true, msg };
      }
      this.setTip(res.msg);
      return res;
    } finally {
      this.busy = false;
      this.host.onChange();
    }
  }

  // 是否同场打赢守卫由服务端核对，窗口只提示当前队伍和位置。
  petTransHint(): string {
    if (!this.online || !this.isInOwnerParty()) return '请先让这位伙伴加入队伍。';
    if (this.host.ownerFloor() !== 32021) return '请和伙伴一起打赢漆黑洞窟地下20楼的帖拉所伊朵。';
    const { x, y } = this.host.ownerPos();
    if (Math.max(Math.abs(x-31), Math.abs(y-28)) > 2) return '请带伙伴走到精灵王（31，28）身边。';
    return '';
  }

  async petTrans(compSlot: number): Promise<{ ok: boolean; msg: string }> {
    if (!this.comp || !this.online) return { ok: false, msg: '伙伴尚未上线。' };
    const pet = this.comp.status.pets[compSlot];
    if (!pet) return { ok: false, msg: '伙伴身上没有这只宠物。' };
    if (pet.level < 80) return { ok: false, msg: '宠物要 80 级以上才能转生。' };
    if ((pet.transmigration ?? 0) > 1) return { ok: false, msg: "这只已经二转过了。" };   // 二转要老板做过 180 号，服务端会说
    const hint = this.petTransHint();
    if (hint) return { ok: false, msg: hint };
    const ok = await this.requestCompanion('pettrans', { slot: compSlot });
    return ok ? { ok: true, msg: '已申请转生，结果请看聊天栏。' } : { ok: false, msg: '转生申请未送达，请确认主角和伙伴都在线后重试。' };
  }

  /** 两名在队伙伴直接交接。没有收到确认时不重发，也不走主角交易。 */
  private async passTo(to: CompanionManager, slot: number, pet: boolean) {
    const owner = this.host.ownerSession;
    const party = owner.status.party;
    const from = party.find(m => m?.name === this.save.charName);
    const dest = party.find(m => m?.name === to.save.charName);
    if (!from || !dest || from === dest || !to.session || !this.session) return { ok: false, msg: '请让双方先入队。' };
    const result = await owner.passBetween(pet, from.id, dest.id, slot);
    if (result.startsWith('ok ')) return { ok: true, msg: '' };
    const errors: Record<string, string> = {
      'no full': `${to.displayName}的${pet ? '宠物栏' : '背包'}已满。`,
      'no busy': '正在转交，请稍候。', 'no ride': '请先下骑。', 'no mail': '邮件中的宠物不能转交。',
      'no timeout': '未收到转交结果，请先检查双方物品和宠物。',
    };
    return { ok: false, msg: errors[result] ?? '队伍或物品状态已变化，请重新选择。' };
  }

  async takePet(compSlot: number, to?: CompanionManager): Promise<{ ok: boolean; msg: string }> {
    if (to && (to === this || !to.session || !this.isInOwnerParty() || !to.isInOwnerParty())) return { ok: false, msg: '请让双方先入队。' };
    if (to && (this.ownerInBattle || to.busy || to.brain?.active || this.brain?.active)) return { ok: false, msg: '伙伴正忙，请稍候。' };
    if (this.busy) return { ok: false, msg: '伙伴正忙，请稍候。' };
    if (!this.comp || !this.online) return { ok: false, msg: '伙伴尚未上线。' };
    const pet = this.comp.status.pets[compSlot];
    if (!pet) return { ok: false, msg: '伙伴身上没有这只宠物。' };
    if (to?.session && to.session.status.pets.filter(Boolean).length >= 5) return { ok: false, msg: `${to.displayName}的宠物栏已满。` };
    if (!to && this.host.ownerSession.status.pets.filter(Boolean).length >= 5) return { ok: false, msg: '你的宠物栏已满（最多 5 只），先空出一格再收回。' };

    this.busy = true;
    if (to) to.busy = true;
    this.setTip(to ? `正在转交给${to.displayName}…` : `正在收回 ${pet.freeName || pet.name}…`);
    try {
      if (this.comp.status.player.ridePetNo === compSlot) {
        this.comp.ride(-1);
        await sleep(250);
      }
      if (this.comp.status.battlePet === compSlot) {
        this.comp.selectPet(-1);
        this.comp.petState(compSlot, 0);
        await sleep(250);
      }
      if (to && this.session?.status.pets[compSlot] !== pet) return { ok: false, msg: '宠物已变化，请重新选择。' };
      const res = to ? await this.passTo(to, compSlot, true) : (await this.directItem('take', compSlot, true)) ?? await this.runTrade('take', 'P', compSlot);
      if (res.ok) {
        const msg = to ? `已从${this.displayName}转交给${to.displayName}。` : `已从 ${this.save.displayName} 收回 ${pet.freeName || pet.name}。`;
        this.setTip(msg);
        this.host.onChat(msg);
        return { ok: true, msg };
      }
      this.setTip(res.msg);
      return res;
    } finally {
      this.busy = false;
      if (to) to.busy = false;
      this.host.onChange();
    }
  }

  /** 设置/取消伙伴出战宠物 */
  async setCompBattlePet(compSlot: number): Promise<void> {
    if (!this.comp || !this.online || this.busy) return;
    if (this.ownerInBattle || this.brain?.active) { this.setTip('战斗中不能切换伙伴出战宠。'); return; }
    const pet = this.comp.status.pets[compSlot];
    if (!pet) return;
    if (this.comp.status.battlePet === compSlot) {
      this.comp.selectPet(-1);
      this.comp.petState(compSlot, 0);
      this.setTip(`${pet.freeName || pet.name} 已设为休息。`);
      return;
    }
    if (this.comp.status.player.ridePetNo === compSlot) {
      this.setTip('这只宠物正在骑乘中，请先让伙伴下马再设为出战。');
      return;
    }
    const before = Date.now();
    this.comp.selectPet(compSlot);
    await sleep(300);
    if (this.comp.status.battlePet === compSlot) {
      this.setTip(`${pet.freeName || pet.name} 已设为出战。`);
    } else if (this.lastCompSysMsg && this.lastCompSysMsg.at >= before) {
      this.setTip(this.lastCompSysMsg.text);
    } else {
      this.setTip(`${pet.freeName || pet.name} 暂时无法出战（可能已倒下）。`);
    }
  }

  /** 设置/取消伙伴骑乘宠物（照原版骑乘规则，骑不了给出原因） */
  async setCompRidePet(compSlot: number): Promise<void> {
    if (!this.comp || !this.online || this.busy) return;
    if (this.ownerInBattle || this.brain?.active) { this.setTip('战斗中不能切换骑乘。'); return; }
    const p = this.comp.status.player;
    if (p.ridePetNo === compSlot) {
      this.comp.ride(-1);
      await sleep(250);
      this.setTip('伙伴已下马。');
      return;
    }
    const pet = this.comp.status.pets[compSlot];
    if (!pet) return;
    // 原版骑乘规则预检（见 ui/panels.ts:581, 704）
    const learn = p.learnride ?? 0;
    const lv = p.level ?? 1;
    if (learn <= 0) { this.setTip('骑不了：伙伴还没学过骑乘技能（需去庄园/村子学骑乘）。'); return; }
    if (learn < pet.level) { this.setTip(`骑不了：伙伴骑乘等级上限为 Lv.${learn}，低于宠物等级 Lv.${pet.level}。`); return; }
    if (lv + 5 <= pet.level) { this.setTip(`骑不了：宠物等级（Lv.${pet.level}）比伙伴（Lv.${lv}）高太多（最多高 4 级）。`); return; }
    if (pet.ai < 100) { this.setTip(`骑不了：宠物忠诚度不足 100（当前 ${pet.ai}）。`); return; }

    if (this.comp.status.battlePet === compSlot) {
      this.comp.selectPet(-1);
      this.comp.petState(compSlot, 0);
      await sleep(250);
    }
    const before = Date.now();
    this.comp.ride(compSlot);
    await sleep(450);
    if (this.comp.status.player.ridePetNo === compSlot) {
      this.setTip(`${this.save.displayName} 骑上了 ${pet.freeName || pet.name}。`);
    } else if (this.lastCompSysMsg && this.lastCompSysMsg.at >= before) {
      this.setTip(`骑不了：${this.lastCompSysMsg.text}`);
    } else {
      this.setTip('骑不了：该人物造型不支持骑乘这种宠物，或条件未满足。');
    }
  }

  /** 把老板背包里的一件装备/道具交易给伙伴，能穿则自动穿上 */
  async giveItem(ownerSlot: number): Promise<{ ok: boolean; msg: string }> {
    if (this.busy) return { ok: false, msg: '伙伴正忙，请稍候。' };
    if (!this.comp || !this.online) return { ok: false, msg: '伙伴尚未上线。' };
    if (ownerSlot < EQUIP_SLOTS) return { ok: false, msg: '请先将已穿戴的装备卸到背包里再交给伙伴。' };
    const item = this.host.ownerSession.status.items[ownerSlot];
    if (!item) return { ok: false, msg: '没找到这件道具。' };

    this.busy = true;
    this.setTip(`正在把 ${item.name} 交给 ${this.save.displayName}…`);
    try {
      // 记录交易前伙伴背包快照，方便找出刚收到的道具格号
      const beforeBag = new Map<number, string>();
      this.comp.status.items.forEach((it, idx) => {
        if (idx >= EQUIP_SLOTS && it) beforeBag.set(idx, `${it.name}#${it.pile}#${it.durability}`);
      });

      const res = (await this.directItem('give', ownerSlot)) ?? await this.runTrade('give', 'I', ownerSlot);
      if (!res.ok) {
        this.setTip(res.msg);
        return res;
      }

      // 找出伙伴背包里新增的那一格
      let newSlot = -1;
      for (let i = EQUIP_SLOTS; i < this.comp.status.items.length; i++) {
        const it = this.comp.status.items[i];
        if (!it) continue;
        const sig = `${it.name}#${it.pile}#${it.durability}`;
        if (!beforeBag.has(i) || (beforeBag.get(i) !== sig && it.name === item.name)) {
          newSlot = i;
          break;
        }
      }
      if (newSlot < 0) {
        const msg = `已将 ${item.name} 交给 ${this.save.displayName}。`;
        this.setTip(msg);
        this.host.onChat(msg);
        return { ok: true, msg };
      }

      const got = this.comp.status.items[newSlot]!;
      const eqSlot = equipSlotOf(got.type, this.comp.status.items, this.comp.status);
      if (eqSlot < 0) {
        const msg = `已将 ${got.name} 放入 ${this.save.displayName} 的背包（非装备类道具）。`;
        this.setTip(msg);
        this.host.onChat(msg);
        return { ok: true, msg };
      }
      const compLv = this.comp.status.player.level ?? 1;
      if (compLv < got.level) {
        const msg = `已交给 ${this.save.displayName}（放在背包），暂穿不了：需要 Lv.${got.level}，伙伴当前 Lv.${compLv}。`;
        this.setTip(msg);
        this.host.onChat(msg);
        return { ok: true, msg };
      }

      const beforeEquip = Date.now();
      this.comp.moveItem(newSlot, eqSlot);
      await sleep(350);
      if (this.comp.status.items[eqSlot]?.name === got.name) {
        const msg = `${this.save.displayName} 已穿上 ${got.name}。`;
        this.setTip(msg);
        this.host.onChat(msg);
        return { ok: true, msg };
      }
      const sysReason = this.lastCompSysMsg && this.lastCompSysMsg.at >= beforeEquip ? this.lastCompSysMsg.text : '';
      const msg = `已交给 ${this.save.displayName}（放在背包），未能自动穿上${sysReason ? `：${sysReason}` : '（可能职业/条件不符）'}。`;
      this.setTip(msg);
      this.host.onChat(msg);
      return { ok: true, msg };
    } finally {
      this.busy = false;
      this.host.onChange();
    }
  }

  /** 从伙伴收回或转交装备、道具（已穿戴的先卸到背包） */
  async takeItem(compSlot: number, quiet = false, to?: CompanionManager): Promise<{ ok: boolean; msg: string }> {
    if (to && (to === this || !to.session || !this.isInOwnerParty() || !to.isInOwnerParty())) return { ok: false, msg: '请让双方先入队。' };
    if (to && (this.ownerInBattle || to.busy || to.brain?.active || this.brain?.active)) return { ok: false, msg: '伙伴正忙，请稍候。' };
    if (this.busy) return { ok: false, msg: '伙伴正忙，请稍候。' };
    if (!this.comp || !this.online) return { ok: false, msg: '伙伴尚未上线。' };
    const item = this.comp.status.items[compSlot];
    if (!item) return { ok: false, msg: '没找到这件道具。' };

    this.busy = true;
    if (to) to.busy = true;
    this.setTip(to ? `正在转交给${to.displayName}…` : `正在收回 ${item.name}…`);
    try {
      let tradeSlot = compSlot;
      // char/trade.c:227 装备位（< EQUIP_SLOTS）不能直接交易，先卸到伙伴空背包格
      if (compSlot < EQUIP_SLOTS) {
        let freeBag = -1;
        const maxBag = Math.max(this.comp.status.items.length, EQUIP_SLOTS + 15);
        for (let i = EQUIP_SLOTS; i < maxBag; i++) {
          if (!this.comp.status.items[i]) { freeBag = i; break; }
        }
        if (freeBag < 0) {
          const msg = `${this.save.displayName} 背包已满，无法先卸下 ${item.name}。`;
          this.setTip(msg);
          return { ok: false, msg };
        }
        this.comp.moveItem(compSlot, freeBag);
        await sleep(350);
        const moved = this.comp?.status.items[freeBag];
        if (!moved || moved.name !== item.name || moved.gfx !== item.gfx) return { ok: false, msg: '伙伴卸下装备尚未确认，请重试。' };
        tradeSlot = freeBag;
      }

      const res = to ? await this.passTo(to, tradeSlot, false) : (await this.directItem('take', tradeSlot)) ?? (quiet
        ? { ok: false, msg: '队内取回未确认，请检查背包后重试。' }
        : await this.runTrade('take', 'I', tradeSlot));
      if (res.ok) {
        const msg = to ? `已从${this.displayName}转交给${to.displayName}。` : `已从 ${this.save.displayName} 收回 ${item.name}。`;
        this.setTip(msg);
        if (!quiet) this.host.onChat(msg);   // 自动取回成功时保持安静
        return { ok: true, msg };
      }
      this.setTip(res.msg);
      return res;
    } finally {
      this.busy = false;
      if (to) to.busy = false;
      this.host.onChange();
    }
  }

  /** 让伙伴穿上自己背包里的一件装备 */
  async equipCompItem(bagSlot: number): Promise<void> {
    if (!this.comp || !this.online || this.busy) return;
    const item = this.comp.status.items[bagSlot];
    if (!item || bagSlot < EQUIP_SLOTS) return;
    const eqSlot = equipSlotOf(item.type, this.comp.status.items, this.comp.status);
    if (eqSlot < 0) { this.setTip(`${item.name} 不是可穿戴的装备。`); return; }
    const compLv = this.comp.status.player.level ?? 1;
    if (compLv < item.level) { this.setTip(`穿不了：需要 Lv.${item.level}，伙伴当前 Lv.${compLv}。`); return; }
    const before = Date.now();
    this.comp.moveItem(bagSlot, eqSlot);
    await sleep(300);
    if (this.comp.status.items[eqSlot]?.name === item.name) {
      this.setTip(`${this.save.displayName} 穿上了 ${item.name}。`);
    } else if (this.lastCompSysMsg && this.lastCompSysMsg.at >= before) {
      this.setTip(`穿不了：${this.lastCompSysMsg.text}`);
    } else {
      this.setTip(`未能穿上 ${item.name}。`);
    }
  }

  /** 让伙伴卸下一件装备到背包 */
  async unequipCompItem(eqSlot: number): Promise<void> {
    if (!this.comp || !this.online || this.busy) return;
    const item = this.comp.status.items[eqSlot];
    if (!item || eqSlot >= EQUIP_SLOTS) return;
    let freeBag = -1;
    const maxBag = Math.max(this.comp.status.items.length, EQUIP_SLOTS + 15);
    for (let i = EQUIP_SLOTS; i < maxBag; i++) {
      if (!this.comp.status.items[i]) { freeBag = i; break; }
    }
    if (freeBag < 0) { this.setTip(`${this.save.displayName} 背包已满，无法卸下。`); return; }
    this.comp.moveItem(eqSlot, freeBag);
    await sleep(300);
    this.setTip(`${this.save.displayName} 卸下了 ${item.name}。`);
  }

  /** 页面关闭或登出时清理伙伴连接 */
  destroy() {
    this.destroyed = true;
    if (this.rejoinTimer) { clearTimeout(this.rejoinTimer); this.rejoinTimer = null; }
    if (this.activeTrade) { clearTimeout(this.activeTrade.timer); this.activeTrade = null; }
    this.brain?.destroy();
    this.brain = null;
    try { this.comp?.close(); } catch { /* 忽略 */ }
    this.comp = null;
    this.online = false;
  }
}
