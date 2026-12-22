// 服务端弹窗（NPC 对话、选项、输入框）的临时界面。只求能用，正式界面以后由设计岗位做。
// 规则照原版客户端 system/login.cpp 的 serverWindowType0 / serverWindowType1：
//   - 普通对话：显示文字，按钮由服务端给的按钮位决定，按哪个就回哪个按钮位；
//   - 选项：第一行如果是 0~7 的数字，表示从第几行起可以选；点第 i 行回复 "i - 起始行 + 1"，按钮位为 0；
//   - 选宠物（宠物店寄放、卖宠物等）：列出身上的宠物，点第 i 只回复 "i"（从 1 数），按钮位为 0（原版 serverWindowType2）；
//   - 宠物融合（windowtype 40，原版 serverWindowType9）：先点的是主体，再点 1~2 只客体；按"是"回 "主|客1|客2"（宠物格从 1 数，没选填 -1），
//     服务端 char/enemy.c PETFUSION_getIndexForChar 照这个拆；
//   - 关掉窗口相当于按"取消"。
import { iconUrl } from './panels.ts';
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
  pets: () => ({ name: string; level: number; maxHp: number; pet?: Pet; riding?: boolean; unavailable?: string } | null)[] = () => [];

  constructor(host: HTMLElement) {
    this.box = document.createElement('div');
    this.box.id = 'dialog';
    this.box.hidden = true;
    host.appendChild(this.box);
  }

  get isOpen() { return this.current !== null || this.talkSpeaker !== null; }
  get isServerWindow() { return this.current !== null; }

  onSkillGuide = () => {};
  exchangeInfo: (points: number) => string = () => '';
  requestExchange = () => {};
  refreshExchange() {
    const hint = this.box.querySelector<HTMLElement>('.exchange-info');
    if (hint && this.current) hint.textContent = this.exchangeInfo(Number(hint.dataset.points));
  }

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
    box.classList.remove('pet-dialog');
    if (w.type === WIN.POOLMAIN) { this.showPool(w); return; }
    if (w.type === WIN.PETFUSION) { this.showFusion(w); return; }
    const lines = w.text.split('\n');
    let start = -1;
    if (w.type === WIN.SELECT) {
      if (/^[0-7]$/.test(lines[0] ?? '')) start = Number(lines.shift());
      else start = 1;
    }
    // 独立显示，不改变服务端按行编号的选项。
    const points = w.seqno === 393 && lines[0]?.match(/你有(\d+)积分/);
    if (points && w.type === WIN.SELECT) {
      const hint = document.createElement('div');
      hint.className = 'exchange-info';
      hint.dataset.points = points[1];
      box.append(hint);
      this.refreshExchange();
      this.requestExchange();
    }
    const petPool = this.showPetPool(w, lines, start);
    if (!petPool) lines.forEach((line, i) => {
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
      box.classList.add('pet-dialog');
      const grid = document.createElement('div');
      grid.className = 'pet-grid';
      this.pets().forEach((p, i) => {
        if (!p) return;
        const card = this.petCard(p.name, p.level, p.maxHp, p.pet?.gfx ?? 0);
        const growth = p.pet && petGrowth(p.pet);
        if (growth?.grade) {
          const grade = document.createElement('b');
          grade.textContent = growth.grade.name;
          grade.style.color = growth.grade.color;
          grade.title = gradeTip(growth);
          card.appendChild(grade);
        } else if (p.pet?.petId) loadPetBase();
        const bad = p.unavailable || (p.riding ? '骑乘中' : '');
        if (bad) {
          card.disabled = true;
          const tip = document.createElement('small');
          tip.textContent = `${bad}，先改成休息`;
          card.appendChild(tip);
        } else card.onclick = () => this.reply(0, String(i + 1));
        grid.appendChild(card);
      });
      if (!grid.childElementCount) grid.textContent = '身上没有宠物。';
      box.appendChild(grid);
    }
    let input: HTMLInputElement | null = null;
    if (w.type === WIN.LINEINPUT || w.type === WIN.WIDELINEINPUT) {
      input = document.createElement('input');
      box.appendChild(input);
      setTimeout(() => input!.focus());
    }
    const bar = document.createElement('div');
    bar.className = 'buttons';
    if (w.seqno === 28700 && (w.buttons & BTN.OK) && /已就职(白狼勇士|暗灵法师|追猎者)。$/.test(w.text)) {
      const hint = document.createElement('div');
      hint.className = 'line';
      hint.textContent = '本职业三位导师的技能，都能在萨村（108,28）找签到员旁的职业技能大师学习。';
      box.append(hint);
      const guide = document.createElement('button');
      guide.textContent = '带路去学技能';
      guide.onclick = () => { this.reply(BTN.OK, '0'); this.onSkillGuide(); };
      bar.append(guide);
    }
    const btns = BTN_LABEL.filter(([bit]) => (w.buttons & bit) || (petPool && (bit === BTN.PREV || bit === BTN.NEXT)));
    if (!btns.length) btns.push([BTN.CANCEL, '关闭']);
    for (const [bit, label] of btns) {
      const b = document.createElement('button');
      b.textContent = label;
      b.disabled = petPool && !(w.buttons & bit);
      b.onclick = () => this.reply(bit, input ? input.value : '0');
      bar.appendChild(b);
    }
    box.appendChild(bar);
    box.hidden = false;
    this.onOpenChange(true);
  }

  /** 图鉴同款静止图；noskin 避免石钮换肤把卡片内容盖掉。 */
  private petCard(name: string, level: number, maxHp: number, gfx: number) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'pet-card noskin';
    const img = document.createElement('img');
    img.alt = '';
    img.draggable = false;
    if (gfx) iconUrl(gfx).then((url) => { if (url) img.src = url; });
    const title = document.createElement('b');
    title.textContent = name;
    const stats = document.createElement('span');
    stats.textContent = `Lv${level} · 血上限 ${maxHp}`;
    card.append(img, title, stats);
    return card;
  }

  /** 补丁 0112 领回窗：标题和所有可选行都匹配才接管，其余仍走普通文字窗。 */
  private showPetPool(w: ServerWindow, lines: string[], start: number): boolean {
    if (w.type !== WIN.SELECT || start < 0) return false;
    const header = lines.slice(0, start).join('\n').match(/请选择宠物[（(]第\s*(\d+)\/(\d+)\s*页[，,]\s*寄放了\s*(\d+)\/(\d+)\s*只[）)]/);
    if (!header) return false;
    const rows = lines.map((line, i) => ({ line, i })).filter(({ line, i }) => i >= start && line.trim());
    const pets = rows.map(({ line, i }) => ({ match: line.match(/^\s*LV\.\s*(\d+)\s+MaxHP\s+(\d+)\s+(.+?)\s+#(\d+)\s*$/), slot: i - start + 1 }));
    if (!pets.length || pets.some(({ match }) => !match)) return false;
    this.box.classList.add('pet-dialog');
    const title = document.createElement('div');
    title.className = 'speaker';
    title.textContent = `第 ${header[1]}/${header[2]} 页 · 寄放了 ${header[3]}/${header[4]} 只`;
    const grid = document.createElement('div');
    grid.className = 'pet-grid';
    for (const { match, slot } of pets) {
      const m = match!;
      const card = this.petCard(m[3], Number(m[1]), Number(m[2]), Number(m[4]));
      card.onclick = () => this.reply(0, String(slot));
      grid.appendChild(card);
    }
    this.box.append(title, grid);
    return true;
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
    box.classList.remove('pet-dialog');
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

  /**
   * 寄放店（12-16 老板：以前把服务端原文整串显示出来）。格式照服务端 npc/npc_poolitemshop.c：
   *   寄放 "0|空格数|店名|提示|满了的话|确认的话|" + 每件 "名字|不能寄(1)|价钱|图号|说明|堆叠|道具格+1|"，点一件回 "道具格+1"；
   *   领取 "1|店名|提示|包满的话|确认的话|" + 每件 "名字|0|等级|价值|图号|说明|堆叠|"，点第 i 件回 "i"（从 1 数）。回 "0" 是回到店的首页。
   */
  private showPool(w: ServerWindow) {
    const f = w.text.split('|');
    const draw = f[0] === '1';
    const head = draw ? 5 : 6;
    const box = this.box;
    const add = (cls: string, text: string) => { const d = document.createElement('div'); d.className = cls; d.textContent = text; box.appendChild(d); return d; };
    add('speaker', f[draw ? 1 : 2] ?? '寄放店');
    for (const l of (f[draw ? 2 : 3] ?? '').split('\n')) if (l) add('line', l);
    if (!draw) add('line', `还能寄放 ${f[1] ?? '?'} 件。点一下就寄放。`);
    else add('line', '点一下就取回身上。');
    const list = document.createElement('div'); list.className = 'pool-list'; box.appendChild(list);
    let n = 0;
    for (let i = head; i + 6 < f.length; i += 7) {
      n++;
      const name = f[i], no = n;
      const d = document.createElement('div'); d.className = 'line option';
      const pile = Number(draw ? f[i + 6] : f[i + 5]) || 0;
      d.textContent = `${name}${pile > 1 ? ` ×${pile}` : ''}`;
      d.title = (draw ? f[i + 5] : f[i + 4]) ?? '';
      if (!draw && f[i + 1] === '1') {
        d.classList.remove('option'); d.classList.add('off');
        d.textContent += '（不能寄放）';
      } else {
        if (!draw) { const c = document.createElement('small'); c.textContent = `　${f[i + 2]} 石币`; d.appendChild(c); }
        const slot = draw ? String(no) : f[i + 6];
        d.onclick = () => this.reply(0, slot);
      }
      list.appendChild(d);
    }
    if (!n) add('line', draw ? '这里没有你寄放的东西。' : '身上没有道具。');
    const bar = document.createElement('div'); bar.className = 'buttons';
    const back = document.createElement('button'); back.textContent = '返回'; back.onclick = () => this.reply(0, '0');
    const close = document.createElement('button'); close.textContent = '关闭'; close.onclick = () => this.close();
    bar.append(back, close); box.appendChild(bar);
    box.hidden = false;
    this.onOpenChange(true);
  }

  /**
   * 宠物融合选宠（windowtype 40）。原版 login.cpp serverWindowType9：点宠物依次记成主体、客体、客体，最多三只；
   * 按"是"回 "主|客1|客2"。服务端（npc_petfusion.c NPC_DoPetFusion）要主体 + 至少 1 只客体，骑着的、二转的、融合过的不行。
   */
  private showFusion(w: ServerWindow) {
    const box = this.box;
    const add = (cls: string, text: string) => { const d = document.createElement('div'); d.className = cls; d.textContent = text; box.appendChild(d); return d; };
    for (const l of w.text.split('\n')) if (l) add('line', l);
    const tip = add('line', '');
    const list = document.createElement('div'); list.className = 'pool-list fusion-list'; box.appendChild(list);
    const sel: number[] = [];   // 宠物格（从 0 数），第一只是主体
    const rows: { div: HTMLDivElement; tag: HTMLElement; i: number }[] = [];
    const bar = document.createElement('div'); bar.className = 'buttons';
    const yes = document.createElement('button'); yes.textContent = w.text.includes('先预览') ? '预览融合' : '融合';
    const no = document.createElement('button'); no.textContent = '取消';
    const refresh = () => {
      tip.textContent = sel.length === 0 ? '＝＝ 先点主体宠物（融合后的样子和技能主要看它）＝＝'
        : sel.length < 3 ? '＝＝ 再点 1~2 只客体宠物；点已选的可以取消 ＝＝' : '＝＝ 已选满三只 ＝＝';
      for (const r of rows) {
        const k = sel.indexOf(r.i);
        r.tag.textContent = k < 0 ? '' : k === 0 ? '　主体' : '　客体';
        r.tag.style.color = k === 0 ? '#ff7a6a' : '#7dff8a';
      }
      yes.disabled = sel.length < 2;
    };
    this.pets().forEach((p, i) => {
      if (!p) return;
      const div = document.createElement('div');
      div.className = 'line option';
      div.textContent = `${p.name}　Lv${p.level}　血上限 ${p.maxHp}`;
      const tag = document.createElement('b');
      // 宠物蛋和融合宠服务端都记成二转（enemy.c PETFUSION_SetNewEgg），一样不能再融合
      const bad = p.riding ? '骑乘中' : (p.pet?.transmigration ?? 0) > 1 ? (p.name === '宠物蛋' ? '宠物蛋不能融合' : '二转、融合宠不能融合') : '';
      if (bad) {
        div.classList.remove('option'); div.classList.add('off');
        div.append(Object.assign(document.createElement('small'), { textContent: `（${bad}）` }));
      } else {
        div.onclick = () => {
          const k = sel.indexOf(i);
          if (k >= 0) sel.splice(k, 1); else if (sel.length < 3) sel.push(i);
          refresh();
        };
      }
      div.appendChild(tag);
      rows.push({ div, tag, i });
      list.appendChild(div);
    });
    if (!rows.length) add('line', '身上没有宠物。');
    yes.onclick = () => {
      if (sel.length < 2) return;
      const n = (k: number) => (sel[k] === undefined ? -1 : sel[k] + 1);
      this.reply(BTN.YES, `${n(0)}|${n(1)}|${n(2)}`);
    };
    no.onclick = () => this.reply(BTN.NO, '0');
    bar.append(yes, no); box.appendChild(bar);
    refresh();
    box.hidden = false;
    this.onOpenChange(true);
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
