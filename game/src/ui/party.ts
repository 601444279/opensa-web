// 组队、交易开关，照原版 system/field.cpp：
//   左上“菜单”钮（26101）打开左上角的开关窗 etcSwitch()：组队、决斗、交换名片、聊天、交易各一行，写 ＹＥＳ / Ｎ  Ｏ（聊天写全员/队伍），
//     点一行就切换，马上发给服务端（FS）；窗口 MakeWindowDisp(16, 16, 3×5 格)，没有标题，底下一个“关闭”钮（26042）。
//   左上“组队”钮：不在队伍里就加入面朝的那个玩家的队伍，在队伍里就离队（队长离队整队解散，服务端 char_party.c 决定）。
//   原版没有常驻的队伍框；队伍里每个人的血和气在人物窗的“队伍”页（panels.ts）。
// 另外：点别的玩家弹一个小菜单（组队、交易、名片、取消），这是这边加的（名片照原版左上「名片」钮发 AAB，对方要开着“交换名片”）。
import type { StatusStore } from '../net/status.ts';
import { FS_FLAG } from '../net/session.ts';
import { showBottomLine, uiUrl } from './skin.ts';

// 2.5 版（没开 _CHANNEL_MODIFY）的五行
const ROWS: { label: string; bit: number; tip: string; chat?: boolean }[] = [
  { label: '组    队：', bit: FS_FLAG.PARTY, tip: '设定是否接受其他人加入你的队伍。' },
  { label: '决    斗：', bit: FS_FLAG.DUEL, tip: '设定是否接受其他人的挑战。' },
  { label: '交换名片：', bit: FS_FLAG.TRADECARD, tip: '设定是否接受名片交换。' },
  { label: '聊    天：', bit: FS_FLAG.PARTYCHAT, tip: '设定聊天内容可以被听到的范围。', chat: true },
  { label: '交    易：', bit: FS_FLAG.TRADE, tip: '设定是否接受交易。' },
];

export class PartyUI {
  private win: HTMLDivElement;
  private menu: HTMLDivElement;
  private status: StatusStore;
  /** 点了“组队”（已经面朝对方） */
  onJoin: () => void = () => {};
  /** 点了“交易” */
  onTrade: () => void = () => {};
  /** 点了“名片”（交换名片） */
  onCard: () => void = () => {};
  /** 改开关（FS 位） */
  onFlags: (flags: number) => void = () => {};
  /** 开关窗开了/关了（“菜单”钮跟着按下/弹起） */
  onSwitchOpen: (open: boolean) => void = () => {};

  constructor(host: HTMLElement, status: StatusStore) {
    this.status = status;
    this.win = document.createElement('div');
    this.win.id = 'etcSwitch';
    this.win.className = 'sk-win';
    this.win.hidden = true;
    this.menu = document.createElement('div');
    this.menu.id = 'playerMenu';
    this.menu.hidden = true;
    host.append(this.win, this.menu);
    document.addEventListener('pointerdown', (e) => { if (!this.menu.contains(e.target as Node)) this.menu.hidden = true; }, true);
  }

  /** 现在在不在队伍里（左上“组队”钮据此决定是加入还是离队） */
  get inParty() { return this.status.party.filter((m) => m).length > 1; }

  toggleSwitch() { if (this.win.hidden) { this.win.hidden = false; this.render(); this.onSwitchOpen(true); } else this.closeSwitch(); }
  get menuOpen() { return !this.menu.hidden; }
  closeMenu() { this.menu.hidden = true; }
  get switchOpen() { return !this.win.hidden; }
  closeSwitch() { if (this.win.hidden) return; this.win.hidden = true; showBottomLine(''); this.onSwitchOpen(false); }

  /** 别的玩家旁边弹出小菜单（sx, sy 是屏幕坐标） */
  showMenu(name: string, sx: number, sy: number) {
    this.menu.replaceChildren();
    const title = document.createElement('div');
    title.className = 'who'; title.textContent = name;
    const btn = (label: string, fn: () => void) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.onclick = () => { this.menu.hidden = true; fn(); };
      return b;
    };
    this.menu.append(title, btn('组队', () => this.onJoin()), btn('交易', () => this.onTrade()), btn('名片', () => this.onCard()), btn('取消', () => {}));
    this.menu.style.left = `${Math.min(window.innerWidth - 120, sx + 6)}px`;
    this.menu.style.top = `${Math.max(8, sy)}px`;
    // 等这次点击事件过去再显示，免得被“点别处就关”立刻关掉
    setTimeout(() => { this.menu.hidden = false; }, 0);
  }

  /** 开关窗（开着才画；服务端改了开关值也调这里） */
  render() {
    if (this.win.hidden) return;
    const flags = this.status.flags;
    this.win.replaceChildren();
    ROWS.forEach((r, i) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'sw-row noskin';
      row.style.setProperty('--i', String(i));
      const on = !!(flags & r.bit);
      // 原版靠等宽字体里的空格把冒号对齐；这里字体不等宽，改成名字撑满 4 个字宽，后面跟冒号
      const a = document.createElement('span');
      const nm = document.createElement('i'); nm.className = 'sw-nm'; nm.textContent = r.label.replace(/[\s：]/g, '');
      a.append(nm, '：');
      const b = document.createElement('span'); b.textContent = r.chat ? (on ? ' 队  伍' : ' 全  员') : (on ? ' ＹＥＳ' : ' Ｎ  Ｏ');
      if (!r.chat) row.setAttribute('aria-pressed', String(on));
      row.append(a, b);
      row.onmouseenter = () => showBottomLine(r.tip);
      row.onmouseleave = () => showBottomLine('');
      row.onclick = () => this.onFlags(on ? flags & ~r.bit : flags | r.bit);
      this.win.append(row);
    });
    const close = document.createElement('button');
    close.type = 'button';
    close.className = 'sw-close noskin';
    close.textContent = '关闭';
    close.style.setProperty('--img', `url(${uiUrl(26042)})`);
    close.onmouseenter = () => showBottomLine('关闭选单视窗。');
    close.onmouseleave = () => showBottomLine('');
    close.onclick = () => { showBottomLine(''); this.closeSwitch(); };
    this.win.append(close);
  }
}
