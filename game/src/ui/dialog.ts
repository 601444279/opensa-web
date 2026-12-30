import { renderShrine, shrineMenu } from './shrine_menu.ts';
import { petLabel } from './pet_label.ts';
// 服务端弹窗（NPC 对话、选项、输入框）的临时界面。只求能用，正式界面以后由设计岗位做。
// 规则照原版客户端 system/login.cpp 的 serverWindowType0 / serverWindowType1：
//   - 普通对话：显示文字，按钮由服务端给的按钮位决定，按哪个就回哪个按钮位；
//   - 选项：第一行如果是 0~7 的数字，表示从第几行起可以选；点第 i 行回复 "i - 起始行 + 1"，按钮位为 0；
//   - 选宠物（宠物店寄放、卖宠物等）：列出身上的宠物，点第 i 只回复 "i"（从 1 数），按钮位为 0（原版 serverWindowType2）；
//   - 宠物融合（windowtype 40，原版 serverWindowType9）：先点的是主体，再点 1~2 只客体；按"是"回 "主|客1|客2"（宠物格从 1 数，没选填 -1），
//     服务端 char/enemy.c PETFUSION_getIndexForChar 照这个拆；
//   - 关掉窗口相当于按"取消"。
import { poolPage, poolTidyCommand } from './item_pool.ts';
import { itemLabel, setName } from './equipment_sets.ts';
import { iconUrl } from './panels.ts';
import type { Pet } from '../net/status.ts';
import { type GrowthResult, petGrowth, gradeTip, gradeLabel, petBase, loadPetBase } from './petgrowth.ts';
import { BTN, WIN } from '../net/session.ts';
import type { ServerWindow } from '../net/session.ts';

const BTN_LABEL: [number, string][] = [[BTN.OK, '确定'], [BTN.YES, '是'], [BTN.NO, '否'], [BTN.PREV, '上一页'], [BTN.NEXT, '下一页'], [BTN.CANCEL, '取消']];

interface PetCard {
  name: string; level: number; maxHp: number; pet?: Pet; riding?: boolean; unavailable?: string;
}

export class DialogUI {
  private box: HTMLDivElement;
  private shrineCard = false;
  private current: ServerWindow | null = null;
  /** NPC 普通说话（CHAR_talkToCli）复用同一个石框时记下说话人和正文容器 */
  private talkSpeaker: string | null = null;
  private talkBody: HTMLDivElement | null = null;
  /** 回复服务端：select 按钮位（选项时为 0），data 选中的行号或输入的文字 */
  onReply: (w: ServerWindow, select: number, data: string) => void = () => {};
  private windowReply?: DialogUI['onReply'];
  onOpenChange: (open: boolean) => void = () => {};
  /** 商店等特殊窗口交给别的界面处理；返回 true 表示已处理 */
  special: (w: ServerWindow) => boolean = () => false;
  /** 选宠物窗口要列出身上的宠物：下标就是宠物格 */
  pets: () => (PetCard | null)[] = () => [];
  shopRows: () => { idx: number; obj: number; name: string; face?: number; pets: (PetCard | null)[] }[] =
    () => [{ idx: 0, obj: 0, name: '主角', pets: this.pets() }];
  private destination = -1;

  constructor(host: HTMLElement) {
    this.box = document.createElement('div');
    this.box.id = 'dialog';
    this.box.hidden = true;
    host.appendChild(this.box);
  }

  get isOpen() { return this.current !== null || this.talkSpeaker !== null; }
  get isServerWindow() { return this.current !== null; }

  // 多选时先用方向键选定，避免回车直接卖宠、融合或接受交易。
  key(key: string) {
    if (this.box.inert) return;
    const box = this.box;
    const options = [...box.querySelectorAll<HTMLElement>('.option, .shrine-options button:enabled:not(.shrine-actions[hidden] button)')];
    const buttons = [...box.querySelectorAll<HTMLButtonElement>('.buttons button:not(:disabled)')];
    const choices = [...options, ...buttons];
    const at = choices.findIndex(el => el === document.activeElement);
    if (key === 'Enter') {
      if (at >= 0) choices[at].click();
      else if (options.length) options[0].focus();
      else if (!box.classList.contains('pet-dialog')) {
        const next = buttons.find(b => b.dataset.reply === String(BTN.NEXT))
          ?? buttons.find(b => b.dataset.reply === String(BTN.OK));
        if (next) next.click();
        else if (buttons.length === 1) buttons[0].click();
        else buttons[0]?.focus();
      }
    } else if (choices.length) {
      const delta = key === 'ArrowDown' || key === 'ArrowRight' ? 1 : -1;
      const i = at < 0 ? (delta > 0 ? 0 : choices.length - 1) : (at + delta + choices.length) % choices.length;
      choices[i].focus();
    }
  }

  onSkillGuide = () => {};

  show(w: ServerWindow, reply?: DialogUI['onReply']) {
    if (!w.text && w.type !== WIN.LINEINPUT && w.type !== WIN.PETSELECT && w.type !== WIN.SHOWRIDEPET) return;   // 登录时服务端会发一个空的公告窗，原版也不显示
    if (this.special(w)) {
      if (this.talkSpeaker !== null) this.close();
      return;
    }
    if (!w.text && w.type === WIN.SHOWRIDEPET) return;
    this.talkSpeaker = null;
    this.talkBody = null;
    this.current = w;
    this.windowReply = reply;
    const box = this.box;
    box.inert = false;
    if (w.type === WIN.POOLMAIN) { this.showPool(w); return; }
    box.replaceChildren();
    box.classList.remove('pet-dialog', 'pet-shop', 'item-pool');
    this.poolRecipient = 0;
    if (w.type === WIN.PETFUSION) { this.showFusion(w); return; }
    const lines = w.text.split('\n');
    let start = -1;
    if (w.type === WIN.SELECT) {
      if (/^[0-7]$/.test(lines[0] ?? '')) start = Number(lines.shift());
      else start = 1;
    }
    if (w.seqno === 261 || w.seqno === 269) this.destination = -1;
    const shrine = w.seqno === 28750 && start === 3 ? shrineMenu(lines) : undefined;
    const petPool = this.showPetPool(w, lines, start);
    if (shrine) {
      box.append(renderShrine(shrine, this.shrineCard, (choice, card) => {
        if (this.current !== w) return;
        this.shrineCard = card;
        if (choice) this.reply(0, choice);
        else this.reply(BTN.CANCEL, '0');
      }));
      box.scrollTop = 0;
    } else if (!petPool && (w.text || w.type !== WIN.PETSELECT)) lines.forEach((line, i) => {
      const div = document.createElement('div');
      div.className = 'line';
      div.textContent = line || ' ';
      if (start >= 0 && i >= start && line) {
        div.classList.add('option');
        div.tabIndex = -1;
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
      const shop = w.seqno === 262 || w.seqno === 265;
      if (shop) {
        box.classList.add('pet-shop');
        head.className = 'speaker';
        head.textContent = w.seqno === 262 ? '出售宠物' : '寄放宠物';
        box.append(this.teamGrid());
      } else {
        const grid = document.createElement('div');
        grid.className = 'pet-grid';
        this.pets().forEach((p, i) => {
          if (p) grid.append(this.carriedPet(p, i));
        });
        if (!grid.childElementCount) grid.textContent = '身上没有宠物。';
        box.appendChild(grid);
      }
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
    const paging = petPool && (w.buttons & (BTN.PREV | BTN.NEXT));
    const btns = BTN_LABEL.filter(([bit]) => (w.buttons & bit) || (paging && (bit === BTN.PREV || bit === BTN.NEXT)));
    if (!btns.length) btns.push([BTN.CANCEL, '关闭']);
    for (const [bit, label] of btns) {
      const b = document.createElement('button');
      b.textContent = label;
      b.dataset.reply = String(bit);
      b.disabled = petPool && !(w.buttons & bit);
      b.onclick = () => this.reply(bit, input ? input.value : '0');
      bar.appendChild(b);
    }
    if (!shrine) box.appendChild(bar);
    box.hidden = false;
    this.onOpenChange(true);
  }

  private carriedPet(p: PetCard, pos: number, shop = false) {
    const card = this.petCard(p.name, p.level, p.maxHp, p.pet?.gfx ?? 0, shop);
    const applyGrade = (growth: GrowthResult) => {
      if (!growth?.grade) return;
      if (shop) {
        card.title += '\n' + gradeTip(growth).split('\n')[0];
        card.querySelector('b')!.style.color = growth.grade.color;
        return;
      }
      const grade = document.createElement('b');
      grade.textContent = gradeLabel(growth);
      grade.style.color = growth.grade.color;
      grade.title = gradeTip(growth);
      const mean = document.createElement('small');
      mean.textContent = growth.score != null ? `实际成长 ${growth.score.toFixed(2)}` : `预估成长 ${growth.theoryScore!.toFixed(2)}`;
      card.append(grade, mean);
    };
    if (p.pet?.petId) {
      const showGrade = () => applyGrade(petGrowth(p.pet!, applyGrade));
      if (petBase(p.pet.petId)) showGrade();
      else loadPetBase().then(showGrade);
    }
    const bad = p.unavailable || (p.riding ? '骑乘中' : '');
    if (bad) {
      card.disabled = true;
      const tip = document.createElement('small');
      tip.textContent = bad;
      card.title += '\n' + bad + '，先改成休息';
      card.append(tip);
    } else card.onclick = () => this.reply(0, String(pos + 1));
    return card;
  }

  private teamGrid(recipient?: HTMLElement) {
    const draw = !!recipient;
    const scroll = document.createElement('div');
    scroll.className = draw ? 'pet-scroll pet-draw' : 'pet-scroll';
    const spaces = new Map<number, HTMLButtonElement>();
    const rows = this.shopRows();
    scroll.style.setProperty('--team-size', String(rows.length));
    for (const { idx, name, face, pets } of rows) {
      const row = document.createElement('div');
      row.className = 'pet-row';
      const owner = document.createElement('div');
      owner.className = 'pet-owner';
      if (face) {
        const avatar = document.createElement('img');
        avatar.alt = '';
        avatar.draggable = false;
        iconUrl(face).then(url => { if (url) avatar.src = url; else avatar.remove(); });
        owner.append(avatar);
      }
      owner.append(name);
      const count = document.createElement('small');
      count.textContent = pets.filter(Boolean).length + '/5';
      owner.append(count);
      row.append(owner);
      for (let i = 0; i < 5; i++) {
        const pos = idx * 5 + i, p = pets[i];
        if (p) {
          const card = this.carriedPet(p, pos, true);
          if (draw) { card.disabled = true; card.onclick = null; }
          row.append(card);
          continue;
        }
        const empty = document.createElement('button');
        empty.className = 'pet-empty noskin';
        empty.disabled = !draw;
        empty.setAttribute('aria-label', name + ' 第' + (i + 1) + '格');
        if (recipient) {
          spaces.set(pos, empty);
          empty.onclick = () => {
            this.destination = pos;
            recipient.textContent = `领取宠物　→　${name} · 第${i + 1}格`;
            spaces.forEach((b, n) => {
              b.setAttribute('aria-pressed', String(n === pos));
            });
          };
        }
        row.append(empty);
      }
      scroll.append(row);
    }
    if (draw) (spaces.get(this.destination) ?? spaces.values().next().value)?.click();
    else this.destination = -1;
    return scroll;
  }

  /** 图鉴同款静止图；noskin 避免石钮换肤把卡片内容盖掉。 */
  private petCard(name: string, level: number, maxHp: number, gfx: number, shop = false) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'pet-card noskin';
    const img = document.createElement('img');
    img.alt = '';
    img.draggable = false;
    if (gfx) iconUrl(gfx).then((url) => { if (url) img.src = url; });
    const title = document.createElement('b');
    title.textContent = name;
    card.title = name + ' Lv' + level + ' · 血上限 ' + maxHp;
    const stats = document.createElement('span');
    stats.textContent = shop ? `Lv${level}` : `Lv${level} · 血上限 ${maxHp}`;
    card.append(img, title, stats);
    return card;
  }

  /** 补丁 0112 领回窗：标题和所有可选行都匹配才接管，其余仍走普通文字窗。 */
  private showPetPool(w: ServerWindow, lines: string[], start: number): boolean {
    if (w.seqno !== 267 || w.type !== WIN.SELECT || start < 0) return false;
    const header = lines.slice(0, start).join('\n').match(/请选择宠物[（(]第\s*(\d+)\/(\d+)\s*页[，,]\s*寄放了\s*(\d+)\/(\d+)\s*只[）)]/);
    if (!header) return false;
    const rows = lines.map((line, i) => ({ line, i })).filter(({ line, i }) => i >= start && line.trim());
    const pets = rows.map(({ line, i }) => ({ match: line.match(/^\s*LV\.\s*(\d+)\s+MaxHP\s+(\d+)\s+(.+?)\s+#(\d+)\s*$/), slot: i - start + 1 }));
    if (pets.some(({ match }) => !match)) return false;
    this.box.classList.add('pet-dialog', 'pet-shop');
    const head = document.createElement('div');
    head.className = 'speaker';
    const scroll = this.teamGrid(head);
    const grid = document.createElement('div');
    grid.className = 'pet-row pet-stored';
    const title = document.createElement('div');
    title.className = 'pet-owner';
    title.textContent = '寄放处';
    const count = document.createElement('small');
    count.textContent = `${header[3]}/${header[4]}`;
    title.append(count);
    grid.append(title);
    const hasSpace = !!scroll.querySelector('.pet-empty');
    if (!hasSpace) head.textContent = '全队宠物栏已满';
    if (!pets.length) head.textContent = '没有寄放的宠物。';
    if (Number(header[2]) > 1) head.append(`　${header[1]}/${header[2]} 页`);
    for (const { match, slot } of pets) {
      const m = match!;
      const card = this.petCard(petLabel({ name: m[3], gfx: Number(m[4]) }), Number(m[1]), Number(m[2]), Number(m[4]), true);
      card.disabled = !hasSpace;
      card.onclick = () => this.reply(0, String((this.destination + 1) * 100 + slot));
      grid.appendChild(card);
    }
    scroll.append(grid);
    this.box.append(head, scroll);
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
    box.classList.remove('pet-dialog', 'pet-shop', 'item-pool');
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

  private depositPage = 0;
  private poolRecipient = 0;

  private showPool(w: ServerWindow) {
    const box = this.box;
    const refreshing = !box.hidden && box.classList.contains('item-pool');
    box.classList.remove('pet-dialog', 'pet-shop');
    box.classList.add('item-pool');
    // 换背包和翻页时保留窗口，回包前禁止操作旧格子。
    const refresh = (data: string) => {
      if (box.inert || this.current !== w) return;
      box.inert = true;
      (this.windowReply ?? this.onReply)(w, 0, data);
    };
    const render = (requested: number) => {
      const { draw, remote, bag, total, size, page, pages, capacity, free, cells, tidySupported, canTidy } = poolPage(w.text, requested);
      const verb = draw ? '领取' : '寄放';
      const faces = box.querySelector<HTMLElement>('.pool-faces') ?? document.createElement('div');
      box.innerHTML = `<div class="pool-head"><b class="sk-title-plain">${verb}道具</b>
        <span>${draw ? '已寄放 ' + total + (capacity ? ' / ' + capacity : '') + ' 件' : '还能寄放 ' + free + ' 件'}</span>${tidySupported ? '<button type="button" class="noskin sk-plain pool-tidy">一键整理</button>' : ''}</div>
        <div class="pool-grid"></div>
        <div class="pool-info"><b></b><div></div></div>
        <div class="buttons"><button class="noskin sk-plain">上一页</button><span>${page + 1} / ${pages}</span><button class="noskin sk-plain">下一页</button>
        <button class="noskin sk-plain" disabled>确认${verb}</button><button class="noskin sk-plain">返回</button></div>`;
      const grid = box.querySelector<HTMLElement>('.pool-grid')!;
      const title = box.querySelector<HTMLElement>('.pool-info b')!;
      const detail = box.querySelector<HTMLElement>('.pool-info div')!;
      const [prev, next, confirm, back] = box.querySelectorAll<HTMLButtonElement>('.buttons button');
      const tidy = box.querySelector<HTMLButtonElement>('.pool-tidy');
      if (tidy) {
        tidy.disabled = !canTidy;
        tidy.title = '原地整理仓库全部道具并消除空位';
        tidy.onclick = () => {
          if (!canTidy) return;
          refresh(poolTidyCommand(page, 0));
        };
      }
      const sortable = cells.some(c => c.acceptsDrop && c.item);
      title.textContent = total ? '选择道具查看详情' : draw ? '还没有寄放道具' : '背包里没有道具';
      detail.textContent = !draw && !free ? '寄放处已满，请先领取道具。' : canTidy ? '可拖到空格移动/互换，或点「一键整理」原地重排仓库。' : sortable ? '可拖到空格移动，或拖到另一件道具上互换位置。' : '';
      const rows = this.shopRows();
      let owner = draw ? this.poolRecipient : bag;
      const current = () => rows.find(row => row.obj === owner);
      const target = document.createElement('span');
      const updateOwner = () => {
        const row = current();
        target.textContent = row ? (draw ? '领到 ' : '来自 ') + row.name : '请重新选择角色';
        for (const button of faces.querySelectorAll('button')) {
          const on = Number(button.value) === owner;
          button.classList.toggle('on', on);
          button.setAttribute('aria-pressed', String(on));
        }
      };
      if (rows.length > 1 || owner) {
        faces.className = 'pool-faces sk-members faces';
        box.append(faces);
        target.className = 'pool-target';
        title.before(target);
        const key = JSON.stringify([draw, rows.map(({ obj, name, face }) => [obj, name, face])]);
        if (faces.dataset.key !== key) {
          faces.dataset.key = key;
          faces.replaceChildren();
          for (const { obj, name, face } of rows) {
            const button = document.createElement('button');
            button.className = 'sk-member noskin';
            button.value = String(obj);
            button.title = draw ? '领取到' + name + '的背包' : '从' + name + '的背包寄放';
            button.setAttribute('aria-label', button.title);
            const img = new Image(), label = document.createElement('span');
            img.alt = ''; img.draggable = false; label.textContent = name;
            button.append(img, label);
            const fallback = () => {
              const b = document.createElement('b');
              b.textContent = name.slice(0, 1);
              img.replaceWith(b);
            };
            img.onerror = fallback;
            if (face) void iconUrl(face).then(url => { if (url) img.src = url; else fallback(); }, fallback);
            else fallback();
            faces.append(button);
          }
        }
        faces.onclick = e => {
          const button = (e.target as Element).closest('button');
          if (!button) return;
          const obj = Number(button.value);
          if (obj === owner) return;
          if (!draw) return refresh('0@0:' + obj);
          owner = this.poolRecipient = obj;
          updateOwner();
          confirm.disabled = !grid.querySelector('.selected:not(.blocked)') || (!draw && !free);
        };
        updateOwner();
      }
      const flip = (to: number) => remote ? refresh(String(-to - 1)) : render(to);
      prev.disabled = page === 0; next.disabled = page + 1 >= pages;
      prev.onclick = () => flip(page - 1); next.onclick = () => flip(page + 1);
      back.onclick = () => this.reply(0, '0');
      let drag: { slot: number; token: number } | undefined;
      const clearTarget = () => grid.querySelector('.pool-target')?.classList.remove('pool-target');
      for (let i = 0; i < size; i++) {
        const slotInfo = cells[i];
        const item = slotInfo?.item ?? null;
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'pool-slot noskin';
        grid.append(cell);
        if (slotInfo?.acceptsDrop && slotInfo.slot > 0) {
          cell.ondragover = e => {
            if (!drag || drag.slot === slotInfo.slot) return;
            e.preventDefault();
            if (!cell.classList.contains('pool-target')) {
              clearTarget();
              cell.classList.add('pool-target');
            }
          };
          cell.ondragleave = () => cell.classList.remove('pool-target');
          cell.ondrop = e => {
            if (!drag || drag.slot === slotInfo.slot) return;
            e.preventDefault();
            const src = drag;
            drag = undefined;
            clearTarget();
            if (!draw) {
              const selected = current();
              if (!selected || !this.shopRows().some(row => row.obj === owner && row.name === selected.name)) {
                detail.textContent = '队伍已变化，请返回重新选择。';
                return;
              }
              this.depositPage = page;
            }
            const dstToken = slotInfo.token ?? -1;
            this.reply(0, `sort:${src.slot}@${src.token}:${slotInfo.slot}@${dstToken}:${draw ? 0 : owner}`);
          };
        }
        if (!item) {
          if (slotInfo?.acceptsDrop) {
            cell.classList.add('empty');
            cell.tabIndex = -1;
            cell.setAttribute('aria-label', '空位');
          } else {
            cell.disabled = true;
          }
          continue;
        }
        const suit = setName(item.name);
        const displayName = suit ? item.name : itemLabel(item.name);
        const label = displayName + (item.qty > 1 ? ' ×' + item.qty : '');
        const state = item.blocked ? '不能寄放' : draw ? '' : item.price + ' 石币';
        const canDrag = !!(slotInfo?.acceptsDrop && slotInfo.token !== null && slotInfo.slot > 0);
        cell.title = [label, suit, state, item.detail, canDrag ? '拖到空格移动，拖到另一件道具上互换' : ''].filter(Boolean).join('　');
        cell.setAttribute('aria-label', cell.title);
        cell.classList.add('option');
        cell.classList.toggle('blocked', item.blocked);
        if (canDrag) {
          cell.draggable = true;
          cell.ondragstart = e => {
            if (!e.dataTransfer || !grid.contains(cell)) return e.preventDefault();
            drag = { slot: slotInfo.slot, token: slotInfo.token! };
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('application/x-pool-slot', String(slotInfo.slot));
          };
          cell.ondragend = () => { drag = undefined; clearTarget(); };
        }
        const img = new Image();
        img.alt = item.name; img.draggable = false; cell.append(img);
        void iconUrl(item.gfx).then(url => { if (url) img.src = url; });
        if (item.qty > 1) {
          const qty = document.createElement('small');
          qty.textContent = '×' + item.qty; cell.append(qty);
        }
        cell.ondblclick = e => {
          e.preventDefault();
          if (this.current === w && !box.inert && grid.contains(cell) && cell.classList.contains('selected') && !item.blocked && (draw || free)) confirm.click();
        };
        cell.onclick = () => {
          grid.querySelector('.selected')?.classList.remove('selected');
          cell.classList.add('selected');
          title.classList.toggle('set', !!suit);
          title.textContent = [label, suit, state].filter(Boolean).join('　');
          detail.textContent = item.detail;
          confirm.disabled = !current() || item.blocked || (!draw && !free);
          confirm.onclick = () => {
            const selected = current();
            if (!selected || !this.shopRows().some(row => row.obj === owner && row.name === selected.name)) {
              detail.textContent = '队伍已变化，请返回重新选择。';
              confirm.disabled = true;
              return;
            }
            this.reply(0, owner ? item.slot + ':' + owner : item.slot);
            if (!draw) this.depositPage = page;
          };
        };
      }
    };
    render(this.depositPage);
    this.depositPage = 0;
    box.hidden = false;
    if (!refreshing) this.onOpenChange(true);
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
    if (w.type === WIN.POOLMAIN && select === BTN.CANCEL) return this.close();
    const reply = this.windowReply ?? this.onReply;
    this.close();
    // 强者榜会把非空的确定回复（包括 "0"）当作跳页请求。
    const closeRank = w.type === WIN.WIDEMESSAGE && w.seqno === 251 && select === BTN.OK && data === '0';
    reply(w, closeRank ? BTN.CANCEL : select, data);
  }

  close() {
    this.current = null;
    this.windowReply = undefined;
    this.talkSpeaker = null;
    this.talkBody = null;
    this.box.inert = false;
    this.box.hidden = true;
    this.onOpenChange(false);
  }
}
