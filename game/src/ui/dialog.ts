// 服务端弹窗（NPC 对话、选项、输入框）的临时界面。只求能用，正式界面以后由设计岗位做。
// 规则照原版客户端 system/login.cpp 的 serverWindowType0 / serverWindowType1：
//   - 普通对话：显示文字，按钮由服务端给的按钮位决定，按哪个就回哪个按钮位；
//   - 选项：第一行如果是 0~7 的数字，表示从第几行起可以选；点第 i 行回复 "i - 起始行 + 1"，按钮位为 0；
//   - 选宠物（宠物店寄放、卖宠物等）：列出身上的宠物，点第 i 只回复 "i"（从 1 数），按钮位为 0（原版 serverWindowType2）；
//   - 关掉窗口相当于按"取消"。
import type { Pet } from '../net/status.ts';
import { petGrowth, gradeTip, loadPetBase } from './petgrowth.ts';
import { BTN, WIN } from '../net/session.ts';
import type { ServerWindow } from '../net/session.ts';

const BTN_LABEL: [number, string][] = [[BTN.OK, '确定'], [BTN.YES, '是'], [BTN.NO, '否'], [BTN.PREV, '上一页'], [BTN.NEXT, '下一页'], [BTN.CANCEL, '取消']];

export class DialogUI {
  private box: HTMLDivElement;
  private current: ServerWindow | null = null;
  /** NPC 普通说话（CHAR_talkToCli）复用同一个石框时记下说话人和正文容器 */
  private talkSpeaker: string | null = null;
  private talkBody: HTMLDivElement | null = null;
  /** 回复服务端：select 按钮位（选项时为 0），data 选中的行号或输入的文字 */
  onReply: (w: ServerWindow, select: number, data: string) => void = () => {};
  onOpenChange: (open: boolean) => void = () => {};
  /** 商店等特殊窗口交给别的界面处理；返回 true 表示已处理 */
  special: (w: ServerWindow) => boolean = () => false;
  /** 选宠物窗口要列出身上的宠物：下标就是宠物格 */
  pets: () => ({ name: string; level: number; maxHp: number; pet?: Pet } | null)[] = () => [];

  constructor(host: HTMLElement) {
    this.box = document.createElement('div');
    this.box.id = 'dialog';
    this.box.hidden = true;
    host.appendChild(this.box);
  }

  get isOpen() { return this.current !== null || this.talkSpeaker !== null; }
  get isServerWindow() { return this.current !== null; }

  show(w: ServerWindow) {
    if (!w.text && w.type !== WIN.LINEINPUT && w.type !== WIN.PETSELECT) return;   // 登录时服务端会发一个空的公告窗，原版也不显示
    if (this.special(w)) {
      if (this.talkSpeaker !== null) this.close();
      return;
    }
    this.talkSpeaker = null;
    this.talkBody = null;
    this.current = w;
    const box = this.box;
    box.replaceChildren();
    const lines = w.text.split('\n');
    let start = -1;
    if (w.type === WIN.SELECT) {
      if (/^[0-7]$/.test(lines[0] ?? '')) start = Number(lines.shift());
      else start = 1;
    }
    lines.forEach((line, i) => {
      const div = document.createElement('div');
      div.className = 'line';
      div.textContent = line || ' ';
      if (start >= 0 && i >= start && line) {
        div.classList.add('option');
        div.onclick = () => this.reply(0, String(i - start + 1));
      }
      box.appendChild(div);
    });
    if (w.type === WIN.PETSELECT) {
      const head = document.createElement('div');
      head.className = 'line';
      head.textContent = '＝＝ 请选择宠物 ＝＝';
      box.appendChild(head);
      this.pets().forEach((p, i) => {
        if (!p) return;
        const div = document.createElement('div');
        div.className = 'line option';
        div.textContent = `${p.name}　Lv${p.level}　血上限 ${p.maxHp}`;
        // 宠物店卖、寄放时顺手标出成长打分（12-10 老板要；算法见 petgrowth.ts）
        const g = p.pet && petGrowth(p.pet).grade;
        if (g) { const b = document.createElement('b'); b.textContent = `　${g.name}`; b.style.color = g.color; b.title = gradeTip(petGrowth(p.pet!)); div.appendChild(b); }
        else if (p.pet?.petId) loadPetBase();
        div.onclick = () => this.reply(0, String(i + 1));
        box.appendChild(div);
      });
    }
    let input: HTMLInputElement | null = null;
    if (w.type === WIN.LINEINPUT || w.type === WIN.WIDELINEINPUT) {
      input = document.createElement('input');
      box.appendChild(input);
      setTimeout(() => input!.focus());
    }
    const bar = document.createElement('div');
    bar.className = 'buttons';
    const btns = BTN_LABEL.filter(([bit]) => w.buttons & bit);
    if (!btns.length) btns.push([BTN.CANCEL, '关闭']);
    for (const [bit, label] of btns) {
      const b = document.createElement('button');
      b.textContent = label;
      b.onclick = () => this.reply(bit, input ? input.value : '0');
      bar.appendChild(b);
    }
    box.appendChild(bar);
    box.hidden = false;
    this.onOpenChange(true);
  }

  /** 点 NPC 后收到的聊天说话，用同一个石框显示；同一个 NPC 连续几句追加在框里；若已有服务端弹窗则不覆盖 */
  private talkLast = '';
  showNpcTalk(speaker: string, text: string) {
    if (this.current !== null || !text) return;
    if (this.talkSpeaker === speaker && this.talkBody) {
      // 同一句话连着来（连点两下 NPC）不重复显示（12-11 老板截图：“今天天气也不错呢！”两遍）
      if (this.talkLast === text) return;
      this.talkLast = text;
      for (const line of text.split('\n')) {
        const div = document.createElement('div');
        div.className = 'line';
        div.textContent = line || '\u00a0';
        this.talkBody.appendChild(div);
      }
      return;
    }
    const wasOpen = this.isOpen;
    this.talkSpeaker = speaker;
    this.talkLast = text;
    const box = this.box;
    box.replaceChildren();
    const head = document.createElement('div');
    head.className = 'speaker';
    head.textContent = speaker;
    box.appendChild(head);
    const body = document.createElement('div');
    body.className = 'talk-body';
    for (const line of text.split('\n')) {
      const div = document.createElement('div');
      div.className = 'line';
      div.textContent = line || '\u00a0';
      body.appendChild(div);
    }
    this.talkBody = body;
    box.appendChild(body);
    const bar = document.createElement('div');
    bar.className = 'buttons';
    const b = document.createElement('button');
    b.textContent = '关闭';
    b.onclick = () => this.close();
    bar.appendChild(b);
    box.appendChild(bar);
    box.hidden = false;
    if (!wasOpen) this.onOpenChange(true);
  }

  reply(select: number, data: string) {
    const w = this.current;
    if (!w) {
      if (this.talkSpeaker !== null) this.close();
      return;
    }
    this.close();
    this.onReply(w, select, data);
  }

  close() {
    this.current = null;
    this.talkSpeaker = null;
    this.talkBody = null;
    this.box.hidden = true;
    this.onOpenChange(false);
  }
}
