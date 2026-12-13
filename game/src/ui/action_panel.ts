// 右上「動作」钮点开的小面板（12-11 老板定：自动战斗、原地遇敌入口太散，合到这一处，随时能切；原版没有这个面板）。
// 最上面是常用开关：自动战斗（就是原版 AI 模式，和 PageUp/PageDown、战斗里的 ＡＩ 钮同一个开关）、原地遇敌（ui/idle.ts，G 键）、
// 停手血量、自动战斗设定（原版设定窗）。下面是原版 8.0 的 15 个人物动作（client/stoneage/system/field.cpp:4086-4146 charActionAnimeChange）。
// 不占左右“窗口槽”、也不收起右上那组钮：开着面板也看得见「動作」钮上的开关标记。
import { aiMode } from './ai_mode.ts';
import { idle } from './idle.ts';
import { showBottomLine } from './skin.ts';
import { autoCatch } from './auto_catch.ts';
import { battleSpeed } from './battle_speed.ts';

export interface CharActionDef {
  label: string;
  tip: string;
  /** 发给服务端的 AC 编号（同时也是原版 loadsprbin.h ANIM_LIST 动画号）；打呼/冷场为本地头上特效，无此项 */
  actionno?: number;
  /** 原版 __EMOTION 头上特效 SPR 号（field.cpp:4145，anim_tbl.h:819,822：SPR_sleep=100553, SPR_stone=100550） */
  emotionSpr?: number;
}

// 原版 15 个人物动作（client/stoneage/system/field.cpp:4086-4146 msg / msg2 / chgTbl / emotion）
export const CHAR_ACTIONS: readonly CharActionDef[] = [
  { label: '坐下', tip: '坐下的动作。 (Ctrl+1)', actionno: 5 },
  { label: '站立', tip: '站立的动作。 (Ctrl+7)', actionno: 3 },
  { label: '挥手', tip: '挥手的动作。 (Ctrl+2)', actionno: 6 },
  { label: '走动', tip: '走动的动作。 (Ctrl+8)', actionno: 4 },
  { label: '点头', tip: '点头的动作。 (Ctrl+3)', actionno: 11 },
  { label: '晕倒', tip: '晕倒的动作。 (Ctrl+9)', actionno: 2 },
  { label: '高兴', tip: '高兴的动作。 (Ctrl+4)', actionno: 7 },
  { label: '攻击', tip: '攻击的动作。 (Ctrl+0)', actionno: 0 },
  { label: '生气', tip: '生气的动作。 (Ctrl+5)', actionno: 8 },
  { label: '防御', tip: '防御的动作。 (Ctrl+-)', actionno: 10 },
  { label: '悲伤', tip: '悲伤的动作。 (Ctrl+6)', actionno: 9 },
  { label: '受伤', tip: '受伤的动作。 (Ctrl+=)', actionno: 1 },
  { label: '投掷', tip: '投掷的动作。 (Ctrl+\\)', actionno: 12 },
  { label: '打呼', tip: '睡觉的动作。', emotionSpr: 100553 },
  { label: '冷场', tip: '冷场的动作。', emotionSpr: 100550 },
];

// 原版 field.cpp:4232 FIELD_BTN_PUSH_WAIT（500ms）防连点，避免触发服务端 CHECKFDANDTIME
const ACTION_COOLDOWN_MS = 500;

export class ActionPanel {
  readonly box = document.createElement('div');
  private body = document.createElement('div');
  private lastActAt = 0;
  onOpenChange: (open: boolean) => void = () => {};
  onCharAction: (a: CharActionDef) => void = () => {};

  private openAiSetting: () => void;
  private openAutoCatch: () => void;
  constructor(host: HTMLElement, openAiSetting: () => void, openAutoCatch: () => void = () => {}) {
    this.openAiSetting = openAiSetting;
    this.openAutoCatch = openAutoCatch;
    this.box.id = 'actionWin';
    this.box.className = 'panel sk-win';
    this.box.hidden = true;
    const t = document.createElement('div'); t.className = 'title'; t.textContent = '动作'; t.dataset.title = '动作';
    this.body.className = 'sk-body';
    this.box.append(t, this.body);
    host.appendChild(this.box);
    const re = () => { if (this.isOpen) this.render(); };
    aiMode.onChange(re);
    idle.onChange(re);
    autoCatch.onChange(re);
  }

  get isOpen() { return !this.box.hidden; }
  open() { this.box.hidden = false; this.render(); this.onOpenChange(true); }
  close() { if (this.box.hidden) return; this.box.hidden = true; this.onOpenChange(false); }
  toggle() { if (this.isOpen) this.close(); else this.open(); }

  render() {
    const opt = (label: string, tip: string, fn: () => void, cls = '') => {
      const b = document.createElement('button'); b.type = 'button'; b.className = `sk-opt noskin ${cls}`; b.textContent = label;
      b.onclick = () => { fn(); if (this.isOpen) this.render(); };
      b.onpointerenter = () => showBottomLine(tip);
      b.onpointerleave = () => showBottomLine('');
      return b;
    };
    const note = (t: string) => { const d = document.createElement('div'); d.className = 'sk-optnote'; d.textContent = t; return d; };
    const on = (v: boolean) => (v ? '开' : '关');
    const actGrid = document.createElement('div');
    actGrid.className = 'sk-actgrid';
    for (const a of CHAR_ACTIONS) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'sk-opt noskin';
      b.textContent = a.label;
      b.onclick = () => {
        const now = performance.now();
        if (now - this.lastActAt < ACTION_COOLDOWN_MS) return;
        this.lastActAt = now;
        this.onCharAction(a);
      };
      b.onpointerenter = () => showBottomLine(a.tip);
      b.onpointerleave = () => showBottomLine('');
      actGrid.appendChild(b);
    }
    const catchRow = document.createElement('div');
    catchRow.className = 'sk-optrow';
    const catchTip = '自动捉宠：自动战斗且宠物未满 5 只时生效。未勾选则只抓 1 级怪；勾选后只抓勾选的宠（不限 1 级，但比人高 5 级以上不抓）。宠物有安全催眠技先催眠，未睡且血 > 30% 时估伤不打死就先压血、人防御，血 ≤ 30% 或已睡则人捕捉、宠物待机。';
    const pickCnt = autoCatch.targetCount;
    const pickLabel = pickCnt > 0 ? `选要抓的(${pickCnt})` : '选要抓的';
    const pickTip = '选要抓的：列出当前地图会遇到的宠物，多选打勾后只抓勾了的；全不勾则退回抓 1 级宠。';
    catchRow.append(
      opt(`自动捉宠：${on(autoCatch.on)}`, catchTip, () => autoCatch.set(!autoCatch.on), autoCatch.on ? 'lit' : ''),
      opt(pickLabel, pickTip, () => { this.close(); this.openAutoCatch(); }, pickCnt > 0 ? 'lit' : ''),
    );
    this.body.replaceChildren(
      opt(`自动战斗：${on(aiMode.on)}`, '自动战斗：开着时每回合替人和宠物下指令。PageUp/PageDown、战斗石板上的「自动战斗」钮、右下角那行字是同一个开关。', () => aiMode.set(!aiMode.on), aiMode.on ? 'lit' : ''),
      opt(`原地遇敌：${on(idle.on)}`, '原地遇敌（G）：人在原地来回走着遇敌，战斗交给自动战斗；血低没回复手段、宠物全倒、道具栏满、有人说话、自己走动都会停。城里不能开。', () => idle.toggle(), idle.on ? 'lit' : ''),
      catchRow,
      opt(`停手血量：${idle.hpLine}%`, '原地遇敌时，人或出战宠物的耐久力低于这条线、又没有回复手段，就停下来。点一下换 10%~50%。', () => idle.cycleHpLine()),
      opt(`战斗速度：${battleSpeed.label}`, '战斗演出的快慢：1 倍是原版，点一下换 1 → 1.5 → 2 → 3 → 4 倍。', () => battleSpeed.cycle()),
      opt('自动战斗设定…', '原版的自动战斗设定窗：首次精灵、补血、复活、补气、普通攻击。', () => { this.close(); this.openAiSetting(); }),
      note('── 人物动作 ──'),
      actGrid,
      opt('关　闭', '', () => this.close(), 'aqua'),
    );
  }
}
