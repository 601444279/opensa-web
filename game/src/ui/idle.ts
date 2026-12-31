// 原地挂机（老板 12-11 要的，原版没有）：开了以后人在原地和旁边一格来回走，靠服务端走路遇敌，
// 战斗交给现有的 AI 自动战斗（battle_ai.ts，挂机期间强制开 AI，停了恢复原来的开关），打完接着走。
// 开关：Shift+F 直切，F 轮换遇敌模式；停手血量线在系统设定里调（10%~50%，默认 30%）。
// 自己停的情况：人或出战宠物血低于停手线、身上又没有回复手段（回复耐久力的道具，或 AI 设定里够气的补血精灵）；
// 宠物全倒了；人倒了；开了对话/商店/交易；被传送（换了地图或离原地超过 3 格）；玩家自己点地走路。
// 城里（不在服务端 encount.txt 的遇敌区域里）不能开。画面上方中间一行“挂机中 · 已打 N 场 · 获得经验 X”。
import { noEnemy } from './no_enemy.ts';
import { skey } from '../store.ts';
import { aiMode } from './ai_mode.ts';
import { aiSetting } from './ai_setting.ts';
import { has, MAX_MAGIC } from './battle_ai.ts';
import { healing } from './quick_heal.ts';
import type { StatusStore } from '../net/status.ts';
import type { BattleResult } from '../net/session.ts';

// 前台用浏览器屏幕锁。本机 Mac 还由页面服务持锁，切到后台也能继续挂机。
function keepDisplayAwake() {
  let active = true, requesting = false;
  let screen: WakeLockSentinel | undefined;
  let stream: EventSource | undefined;
  let lastPulse = 0;
  const localMac = navigator.platform.startsWith('Mac') && ['127.0.0.1', 'localhost', '[::1]'].includes(location.hostname);

  const check = () => {
    if (!active) return;
    if (localMac && (!stream || stream.readyState === EventSource.CLOSED || Date.now() - lastPulse > 45000)) {
      stream?.close();
      lastPulse = Date.now();
      stream = new EventSource('/idle-display');
      stream.onmessage = () => { lastPulse = Date.now(); };
    }
    if (!navigator.wakeLock || document.hidden || requesting || (screen && !screen.released)) return;
    requesting = true;
    navigator.wakeLock.request('screen').then(lock => {
      if (!active) void lock.release();
      else screen = lock;
    }).catch(() => { /* 浏览器可暂时拒绝，下一次检查再申请 */ })
      .finally(() => { requesting = false; });
  };
  check();
  const timer = window.setInterval(check, 15000);
  document.addEventListener('visibilitychange', check);
  return () => {
    active = false;
    clearInterval(timer);
    document.removeEventListener('visibilitychange', check);
    stream?.close();
    if (screen && !screen.released) void screen.release();
  };
}

/** 挂机要用的世界那边的几样东西（world.ts 提供） */
export interface IdleWorld {
  /** 自己站在哪一格、哪张图 */
  tile(): { floor: number; x: number; y: number } | null;
  /** 这一格会不会遇敌（照服务端遇敌区域；不知道时 null） */
  canEncounter(x: number, y: number): Promise<boolean | null>;
  walkable(x: number, y: number): boolean;
  /** 自动走到某一格 */
  walkTo(x: number, y: number): void;
  /** 正在走、在换图、或画面冻住（战斗、开窗） */
  busy(): boolean;
  /** 原地请服务端开战（补丁 0094） */
  stayEncount(): void;
  prepareItems(floor: number, x: number, y: number): Promise<boolean>;
  taskStop?(floor:number,x:number,y:number): string;
}

const KEY = 'sa.idleHpLine';
const LINES = [10, 20, 30, 40, 50];
let hpLine = 30;
try { const v = Number(localStorage.getItem(skey(KEY))); if (LINES.includes(v)) hpLine = v; } catch { /* 无痕 */ }

class Idle {
  on = false;
  private lastStay = 0;
  /** 由战斗退场事件记时，包括预约开启和两次轮询之间结束的战斗 */
  private lastEnd = 0;
  private waitingForTeam: () => boolean = () => false;
  onBattleEnd(waitingForTeam: () => boolean) {
    this.lastEnd = Date.now();
    this.waitingForTeam = waitingForTeam;
  }
  battles = 0;
  exp = 0;
  /** 宠物拿到的经验（人物打低等级怪常常是 0，宠物有） */
  petExp = 0;
  private w: IdleWorld | null = null;
  private s: StatusStore | null = null;
  private inBattle: () => boolean = () => false;
  private say: (t: string) => void = () => {};
  private bar: HTMLDivElement | null = null;
  private origin = { floor: -1, x: 0, y: 0 };
  private other: { x: number; y: number } | null = null;
  private toOther = true;
  private timer = 0;
  private releaseDisplay?: () => void;
  private startId = 0;
  private aiWas = false;
  private listeners: (() => void)[] = [];

  get hpLine() { return hpLine; }
  /** 停手血量线 10 → 20 → … → 50 → 10 */
  cycleHpLine() {
    hpLine = LINES[(LINES.indexOf(hpLine) + 1) % LINES.length];
    try { localStorage.setItem(skey(KEY), String(hpLine)); } catch { /* 无痕 */ }
    for (const f of this.listeners) f();
  }
  onChange(f: () => void) { this.listeners.push(f); }

  /** 进游戏后接上（每次登录都调一次） */
  attach(o: { world: IdleWorld; status: StatusStore; inBattle: () => boolean; say: (t: string) => void }) {
    this.stop('');
    this.w = o.world; this.s = o.status; this.inBattle = o.inBattle; this.say = o.say;
    if (!this.bar) {
      this.bar = document.createElement('div'); this.bar.id = 'idleBar'; this.bar.hidden = true;
      this.bar.title = '点一下停止原地遇敌（F 键一样）';
      this.bar.onclick = () => this.stop('');
      document.body.appendChild(this.bar);
      window.addEventListener('pagehide', () => this.stop(''));
    }
  }

  /** 战斗里点了「开」：打完这场自动开（12-16 老板：战斗里也要能切） */
  pendingStart = false;
  private pendTimer = 0;
  private starting = false;

  cycleEncounter() {
    // 用实际开关和预约状态判断下一档，鼠标操作或失去首饰后也能接着切。
    if (this.on || this.pendingStart || this.starting) {
      this.stop('');
      if (noEnemy.wanted) noEnemy.set(false);
      this.say('已切换为正常遇敌');
    } else if (noEnemy.available && !noEnemy.wanted) {
      noEnemy.set(true);
    } else {
      if (noEnemy.wanted) noEnemy.set(false);
      this.toggle();
    }
  }

  toggle() {
    if (this.on || this.starting) { this.stop(''); return; }
    if (this.pendingStart) { this.cancelPending(); return; }
    if (this.inBattle()) {
      this.pendingStart = true;
      this.say('原地遇敌：这场打完就开');
      this.pendTimer = window.setInterval(() => { if (!this.inBattle()) { this.cancelPending(); void this.start(); } }, 500);
      for (const f of this.listeners) f();
      return;
    }
    void this.start();
  }
  private cancelPending() { this.pendingStart = false; clearInterval(this.pendTimer); for (const f of this.listeners) f(); }

  async start() {
    if (this.starting || this.on) return;
    const id = ++this.startId;
    this.starting = true;
    try { await this.prepareStart(id); }
    finally { if (id === this.startId) this.starting = false; }
  }

  private async prepareStart(id: number) {
    const w = this.w, s = this.s;
    if (!w || !s || this.on) return;
    if (this.inBattle()) { this.say('战斗中不能开原地遇敌，打完再开'); return; }
    const me = w.tile();
    if (!me) return;
    const enc = await w.canEncounter(me.x, me.y);
    if (id !== this.startId) return;
    if (enc === false) { this.say('这里不会遇到敌人（城里、村里），到野外或洞窟再开原地遇敌'); return; }
    if (enc === null) { this.say('读不到遇敌区域表，先不开原地遇敌'); return; }
    const why = this.unsafe();
    if (why) { this.say(`不能原地遇敌：${why}`); return; }
    if (!await w.prepareItems(me.floor, me.x, me.y)) return;
    const current = w.tile();
    if (id !== this.startId || this.inBattle() || current?.floor !== me.floor || current.x !== me.x || current.y !== me.y) return;
    // 原地旁边找一格能走、也在遇敌区里的，两格来回走
    this.other = null;
    for (const [dx, dy] of [[1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
      if (w.walkable(me.x + dx, me.y + dy) && await w.canEncounter(me.x + dx, me.y + dy)) { this.other = { x: me.x + dx, y: me.y + dy }; break; }
    }
    if (id !== this.startId) return;
    if (!this.other) { this.say('脚边没有能走的格子，换个地方再开原地遇敌'); return; }
    this.origin = { ...me }; this.toOther = true;
    this.battles = 0; this.exp = 0; this.petExp = 0;
    if (noEnemy.wanted) noEnemy.set(false);
    this.aiWas = aiMode.on;
    if (!aiMode.on) aiMode.set(true);
    this.on = true;
    this.say('已切换为原地遇敌');
    this.releaseDisplay = keepDisplayAwake();
    this.paint();
    this.timer = window.setInterval(() => { if (!document.hidden) this.step(); }, 250);
    for (const f of this.listeners) f();
  }

  /** 停下来；why 是写进聊天框的原因（空就不写） */
  stop(why: string) {
    ++this.startId;
    this.starting = false;
    if (this.pendingStart) this.cancelPending();
    if (!this.on) return;
    this.releaseDisplay?.();
    this.releaseDisplay = undefined;
    this.on = false;
    clearInterval(this.timer);
    if (!this.aiWas && aiMode.on) aiMode.set(false);
    if (this.bar) this.bar.hidden = true;
    if (why) this.say(why);
    for (const f of this.listeners) f();
  }

  /** 一场打完的结算（RS） */
  onResult(r: BattleResult) {
    if (!this.on) return;
    this.battles++;
    for (const g of r.gains) { if (g.pet === -2) this.exp += g.exp; else this.petExp += g.exp; }
    this.paint();
  }
  /** 玩家自己点地走路 */
  onUserMove() { if (this.on) this.stop(''); }
  /** 开了对话、商店、交易这些窗 */
  onWindow(name: string) { if (this.on) this.stop(`原地遇敌停了：${name}`); }

  private paint() {
    if (!this.bar) return;
    this.bar.hidden = !this.on;
    this.bar.textContent = `原地遇敌中 · 已打 ${this.battles} 场 · 获得经验 人物 ${this.exp} / 宠物 ${this.petExp}`;
  }

  /** 现在挂下去危险吗：返回原因，安全返回空 */
  private unsafe(): string {
    const pos = this.w?.tile();
    const stop = pos && this.w?.taskStop?.(pos.floor,pos.x,pos.y);
    if (stop) return stop;
    const s = this.s!;
    const p = s.player;
    if ((p.hp ?? 0) <= 0) return '人物倒下了';
    const heal = this.canHeal();
    if (p.maxHp && (p.hp ?? 0) * 100 < p.maxHp * hpLine && !heal) return `人物耐久力低于 ${hpLine}%，又没有回复手段`;
    const pets = s.pets.filter((x) => x);
    if (pets.length && pets.every((x) => x!.hp <= 0)) return '宠物都倒下了';
    const bp = s.battlePet >= 0 ? s.pets[s.battlePet] : null;
    if (bp && bp.maxHp && bp.hp > 0 && bp.hp * 100 < bp.maxHp * hpLine && !heal) return `出战宠物耐久力低于 ${hpLine}%，又没有回复手段`;
    // 12-16 老板：道具栏满了不再停（没原版说法，包满只是捡不到掉落，打怪、经验照常）
    return '';
  }
  /** 有回复手段：包里有回复耐久力的道具，或 AI 设定的补血精灵气够 */
  private canHeal(): boolean {
    const s = this.s!;
    if (s.items.some((i) => i && has(i.memo, '耐久力', '回复'))) return true;
    const m = aiSetting().method[0];
    const mg = m >= 0 && m < MAX_MAGIC ? s.magics[m] : null;
    return !!mg && has(mg.memo, '耐久力', '回复') && Math.floor(mg.mp * 80 / 100) <= (s.player.mp ?? 0);
  }

  private lastBackground = 0;
  backgroundStep() {
    const now = performance.now();
    if (!this.on || now - this.lastBackground < 250) return;
    this.lastBackground = now;
    this.step();
  }

  private step() {
    const w = this.w;
    if (!this.on || !w) return;
    // 战斗中预约开启、刚开第一次轮询时也必须等归队和全队回血。
    if (this.inBattle() || healing() || this.waitingForTeam()) return;
    const now = Date.now();
    if (this.lastEnd && now - this.lastEnd <= 4000) return;
    const me = w.tile();
    if (!me) return;
    if (me.floor !== this.origin.floor || Math.max(Math.abs(me.x - this.origin.x), Math.abs(me.y - this.origin.y)) > 3) { this.stop('原地遇敌停了：被传送到别处了'); return; }
    const why = this.unsafe();
    if (why) { this.stop(`原地遇敌停了：${why}`); return; }
    // 12-16 老板：别靠来回走撞遇敌（每步约 4%），每 1.5 秒请服务端直接开一场；来回走照旧，服务端没打补丁也不坏
    if (now - this.lastStay > 1500) { this.lastStay = now; w.stayEncount(); }
    if (w.busy()) return;
    const t = this.toOther ? this.other! : this.origin;
    if (me.x === t.x && me.y === t.y) { this.toOther = !this.toOther; return; }
    w.walkTo(t.x, t.y);
  }
}

export const idle = new Idle();
