// 方向 D 的几个新窗口（M6-1/M6-2）：系统设定（底部“系統”）、相簿，加一个通用的是/否确认框。名片/邮件在 mail.ts。
// 窗口位置照原版 menu.cpp：左边的窗口 MakeWindowDisp(4, 4, 272, …)，系统窗口 (4, 4, 3×7 格)。
import { claimSlot, showBottomLine, touchTap } from './skin.ts';
import { battleSpeed } from './battle_speed.ts';

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text) e.textContent = text;
  return e;
}

/** 一个石框窗口：标题木牌 + 内容 + 右下角“关闭”。side 决定开在左边还是右边（同一边一次只开一个） */
export class SkWindow {
  readonly box: HTMLDivElement;
  protected body: HTMLDivElement;
  onOpenChange: (open: boolean) => void = () => {};
  protected side: 'left' | 'right';
  constructor(host: HTMLElement, id: string, title: string, side: 'left' | 'right' = 'left') {
    this.side = side;
    this.box = el('div', `panel sk-win sk-${side}`);
    this.box.id = id;
    this.box.hidden = true;
    const t = el('div', 'title', title);
    this.body = el('div', 'sk-body');
    const foot = el('div', 'sk-foot');
    const close = el('button', '', '关闭'); close.onclick = () => this.close();
    foot.append(close);
    this.box.append(t, this.body, foot);
    host.appendChild(this.box);
  }
  get isOpen() { return !this.box.hidden; }
  open() { claimSlot(this.side, this.box, () => this.close()); this.box.hidden = false; this.render(); this.onOpenChange(true); }
  close() { if (this.box.hidden) return; this.box.hidden = true; showBottomLine(''); this.onOpenChange(false); }
  toggle() { if (this.isOpen) this.close(); else this.open(); }
  render() {}
}

export interface SystemActions {
  hd: () => void; hdLabel: () => string;
  /** 原地登出：回到开头画面 */
  logout: () => void;
  /** 回记录点：人留在游戏里，服务端传回村 */
  recordPoint: () => void;
  /** 自动战斗设定窗（原版 8.0 系统菜单“自动战斗设定”，ai_setting.cpp） */
  aiSetting: () => void;
  /** 原版系统设定里的音量（1~15）、节奏、单声道/立体声 */
  sound: {
    get: () => { bgm: number; se: number; stereo: boolean; pitch: number };
    set: (p: { bgm?: number; se?: number; stereo?: boolean; pitch?: number }) => void;
    /** 到头了（原版 220 号“不行”声）/ 改好了（217 号） */
    beep: (ok: boolean) => void;
  };
  /** 经验倍率（1~20，null 表示未读到，提交 0 表示恢复服务器默认） */
  expRate: { get: () => number | null; set: (rate: number) => void; };
}

const clampExpRate = (v: number) => Math.min(20, Math.max(1, Math.round(v)));

/** 系统设定：照原版 menu.cpp（systemWndNo 0 主页、3 音效设定、4 背景音乐），一行一个文字选项，鼠标移上去有框。
 *  主页：回记录点、原地登出、聊天设定、背景音乐、音效设定、滑鼠设定、经验倍率、关闭。原地遇敌、自动战斗开关在右上「動作」面板（ui/action_panel.ts）。 */
export class SystemWindow extends SkWindow {
  private a: SystemActions;
  private page: 'main' | 'bgm' | 'se' | 'exp' | 'record' | 'quit' = 'main';
  private expDraft: number | null = null;
  private titleEl: HTMLElement;
  private foot: HTMLElement;
  constructor(host: HTMLElement, a: SystemActions) {
    super(host, 'systemWin', '系统设定'); this.a = a;
    this.titleEl = this.box.querySelector('.title') as HTMLElement;
    this.foot = this.box.querySelector('.sk-foot') as HTMLElement;
  }
  escape() {
    if (this.page === 'main') this.close();
    else { this.page = 'main'; this.expDraft = null; this.render(); }
  }
  open() { this.page = 'main'; this.expDraft = null; super.open(); }
  render() {
    const opt = (label: string, fn: () => void, cls = '', disabled = false) => {
      const b = el('button', `sk-opt noskin ${cls}`, label); b.type = 'button';
      b.disabled = disabled;
      touchTap(b);
      b.onclick = () => { if (b.disabled) return; fn(); this.render(); };
      return b;
    };
    const line = (t: string, cls = '') => el('div', cls ? `sk-optnote ${cls}` : 'sk-optnote', t);
    const go = (p: 'main' | 'bgm' | 'se' | 'exp' | 'record' | 'quit') => () => {
      if (p === 'exp') {
        const cur = this.a.expRate.get();
        this.expDraft = cur === null ? null : clampExpRate(cur);
      } else {
        this.expDraft = null;
      }
      this.page = p;
    };
    const title = this.page === 'main' ? '系统设定' : this.page === 'bgm' ? '背景音乐' : this.page === 'se' ? '音效设定' : this.page === 'exp' ? '经验倍率' : '登出';
    this.titleEl.textContent = title; this.titleEl.dataset.title = title;
    // 窗口大小和位置照原版：主页 3×7 格贴左上 (4,4)，背景音乐 4×8、音效设定/经验倍率 4×6 在画面正中（skin.css 按 data-page 摆）
    this.box.dataset.page = this.page;
    this.foot.hidden = true;
    const s = this.a.sound.get();
    const vol = (k: 'bgm' | 'se', d: number) => () => {
      const v = s[k] + d;
      if (v < 1 || v > 15) { this.a.sound.beep(false); return; }
      this.a.sound.set({ [k]: v }); this.a.sound.beep(true);
    };
    const n3 = (v: number) => String(v).padStart(3);
    if (this.page === 'main') {
      this.body.replaceChildren(
        // 原版 _CHAR_NEWLOGOUT（7.0 起）：“登出”分成回记录点（回村，人还在游戏里）和原地登出（回开头画面），点了都先出 3×3 的“登出”确认窗
        opt('回记录点', go('record')),
        opt('原地登出', go('quit')),
        opt('聊天设定', () => showBottomLine('聊天设定还没做（原版有，这一版先不开）。')),
        ...(matchMedia('(pointer: coarse)').matches ? [] : [opt('背景音乐', go('bgm')), opt('音效设定', go('se'))]),
        opt('滑鼠设定', () => showBottomLine('滑鼠设定还没做（原版有，这一版先不开）。')),
        opt('经验倍率', go('exp')),
        // 12-11 老板：自动战斗设定、画质、战斗速度不放这里（自动战斗设定、战斗速度在右上「動作」面板；画质在状况栏的钮上）
        opt('关　闭', () => this.close(), 'aqua'),   // 原版最下面一行青色字“关闭”，不是图钮
      );
    } else if (this.page === 'bgm') {
      const p = s.pitch;
      const pitch = (d: number) => () => {
        const v = p + d;
        if (v < -8 || v > 8) { this.a.sound.beep(false); return; }
        this.a.sound.set({ pitch: v }); this.a.sound.beep(true);
      };
      this.body.replaceChildren(
        line(`◆  目前的音量 ${n3(s.bgm)}  ◆`),
        opt('增　加', vol('bgm', 1), 'sk-vol'), opt('减　少', vol('bgm', -1), 'sk-vol'),
        line(p === 0 ? '◆ 目前的节奏   0 ◆' : `◆ 目前的节奏 ${(p > 0 ? `+${p}` : String(p)).padStart(3)} ◆`),
        opt('加　快', pitch(1), 'sk-vol'), opt('减　慢', pitch(-1), 'sk-vol'),
        opt('回上一页', go('main'), 'aqua'),
      );
    } else if (this.page === 'exp') {
      const cur = this.a.expRate.get();
      const ready = cur !== null;
      if (!ready) this.expDraft = null;
      else if (this.expDraft === null) this.expDraft = clampExpRate(cur);
      const draft = this.expDraft;
      const step = (d: number) => () => {
        if (this.expDraft === null) return;
        const next = clampExpRate(this.expDraft + d);
        if (next === this.expDraft) { this.a.sound.beep(false); return; }
        this.expDraft = next;
        this.a.sound.beep(true);
      };
      const row = el('div', 'sk-optrow');
      row.append(
        opt('-5', step(-5), 'sk-step', !ready),
        opt('-1', step(-1), 'sk-step', !ready),
        opt('+1', step(1), 'sk-step', !ready),
        opt('+5', step(5), 'sk-step', !ready),
      );
      this.body.replaceChildren(
        line(cur === null ? '◆ 服务端当前 未读到 ◆' : `◆ 服务端当前 ${String(cur).padStart(2)}倍 ◆`),
        line(draft === null ? '◆ 待应用倍率   --  ◆' : `◆ 待应用倍率 ${String(draft).padStart(2)}倍 ◆`, draft !== null && draft !== cur ? 'sk-exp-pending sk-exp-dirty' : 'sk-exp-pending'),
        row,
        opt('确认应用', () => {
          if (this.expDraft === null) return;
          const rate = this.expDraft;
          this.page = 'main';
          this.expDraft = null;
          this.a.sound.beep(true);
          this.a.expRate.set(rate);
        }, ready && draft !== cur ? 'lit' : '', !ready),
        opt('恢复服务器默认', () => {
          if (!ready) return;
          this.page = 'main';
          this.expDraft = null;
          this.a.sound.beep(true);
          this.a.expRate.set(0);
        }, '', !ready),
        opt('返　回', go('main'), 'aqua'),
      );
    } else if (this.page === 'record' || this.page === 'quit') {
      const rec = this.page === 'record';
      this.body.replaceChildren(
        // 确定：回记录点发 CharLogout 1 后回到系统设定主页（原版 systemWndNo = 0）；原地登出回开头画面
        opt('确　定', () => { if (rec) { this.page = 'main'; this.a.recordPoint(); } else this.a.logout(); }),
        opt('不　要', go('main')),
      );
    } else {
      this.body.replaceChildren(
        line(`◆  目前的音量${n3(s.se)}   ◆`),
        opt('增　加', vol('se', 1), 'sk-vol'), opt('减　少', vol('se', -1), 'sk-vol'),
        opt(s.stereo ? '立体声' : '单声道', () => this.a.sound.set({ stereo: !s.stereo })),
        opt('回上一页', go('main'), 'aqua'),
      );
    }
  }
}

// 名片和邮件窗在 mail.ts（M6-9，照原版 menu.cpp 的 MAIL_WND_* 几个子窗）

/** 相簿：原版记着抓过、见过的宠物。先列出现在身上的宠物 */
export class AlbumWindow extends SkWindow {
  pets: () => { name: string; level: number }[] = () => [];
  constructor(host: HTMLElement) { super(host, 'albumWin', '相簿'); }
  render() {
    const list = this.pets();
    this.body.replaceChildren(
      el('p', 'sk-note', '宠物相簿还没做（原版记着见过、抓过的宠物）。现在身上的宠物：'),
      ...(list.length ? list.map((p) => el('div', 'sk-row', `${p.name}　Lv${p.level}`)) : [el('div', 'sk-note', '（没有宠物）')]),
    );
  }
}

/** 是/否确认框（原版 26090 那块小石板 + 是/否钮）。点“是”得 true */
export function ask(text: string): Promise<boolean> {
  return new Promise((resolve) => {
    const back = el('div', 'sk-modal');
    const box = el('div', 'sk-win sk-confirm');
    const t = el('div', 'title', '确认');
    const p = el('div', 'sk-confirm-text', text);
    const foot = el('div', 'sk-foot');
    const yes = el('button', '', '是'), no = el('button', '', '否');
    const done = (v: boolean) => { back.remove(); resolve(v); };
    no.dataset.cancel = '1';
    yes.onclick = () => done(true); no.onclick = () => done(false);
    foot.append(yes, no);
    box.append(t, p, foot);
    back.append(box);
    document.body.appendChild(back);
  });
}
