// 人物职业：职业技能窗、技能店（学技能）、战斗里选职业技能的那一块。照原版客户端：
//   system/menu.cpp SkillWndfunc2（职业技能窗，底图 26352）、system/login.cpp profession_windows_1/2（技能店，窗口类型 42，底图 26139）、
//   game/battle_menu.cpp BattleButtonPPLSKILL（战斗选技能，底图 26389）。坐标都换成底图里的像素。
// 协议：职业、职业等级、学习点数在 C 包第 18~20 段；技能表 S|S（每格 9 段）；平时用技能发 110（技能格号），服务端回 111（动画号）；
//   战斗里发 B 指令 P|技能格|目标（十六进制）；技能店回 WN「序号(从1)|价格」。
import { practiceTarget, type Training } from './profession_training.ts';
import { trainingFor, saveTraining } from './training_store.ts';
import type { ServerWindow } from '../net/session.ts';
import type { ProSkill, StatusStore } from '../net/status.ts';
import { LW, showBottomLine, uiUrl } from './skin.ts';
import { FONT_PAL } from './panels.ts';
import { SaWin, el, gbkLen, WHITE, GRAY, GREEN, YELLOW } from './family.ts';

/** 原版 character.cpp 写死的职业名（pc.profession_class_name） */
export const PROF_NAME = ['', '白狼勇士', '闇灵巫师', '追猎者'];
/** 页签：0 辅助、1 战斗、2 进阶（原版 SkillWnd 页号）；S|S 的页别 1 战斗 2 辅助 3 进阶 */
const TAB_KIND = [2, 1, 3];
const TAB_IMG = [26356, 26357, 26355];
/** 职业大图标（anim_tbl.h CG_WAR_ICON_BIG + 职业 - 1）：29281 勇士、29282 巫师、29283 猎人 */
export const profIcon = (cls: number) => (cls >= 1 && cls <= 3 ? 29280 + cls : 0);

/** 职业技能真实熟练度展示（服务端 S 包传 0.00~100.00） */
export function formatProficiency(level: number): string {
  const v = Number.isFinite(level) ? Math.max(0, Math.min(100, level)) : 0;
  return `${v.toFixed(2).replace(/\.?0+$/, '')}%`;
}

/** 按 GBK 字节宽度切行（原版说明每行 34 字节） */
function wrapGbk(s: string, max: number): string[] {
  const out: string[] = [];
  let line = '', n = 0;
  for (const ch of s) {
    const b = ch.charCodeAt(0) < 0x80 ? 1 : 2;
    if (n + b > max) { out.push(line); line = ''; n = 0; }
    line += ch; n += b;
  }
  if (line) out.push(line);
  return out;
}

/** 技能图标（29201~29267、29050~29056 不在界面图清单里，按原版图号取原图 /api/gra）。图 48×45、偏移 (-25,-23)，(ax, ay) 是锚点 */
function iconImg(no: number, ax: number, ay: number) {
  const im = document.createElement('img');
  im.className = 'pf-icon'; im.alt = ''; im.draggable = false;
  im.src = `/api/gra/${no}.png`;
  Object.assign(im.style, { left: `calc(var(--u) * ${ax - 25})`, top: `calc(var(--u) * ${ay - 23})`, width: 'calc(var(--u) * 48)', height: 'calc(var(--u) * 45)' });
  return im;
}
function abs<T extends HTMLElement>(e: T, x: number, y: number, w?: number, h?: number): T {
  e.style.position = 'absolute';
  e.style.left = `calc(var(--u) * ${x})`; e.style.top = `calc(var(--u) * ${y})`;
  if (w != null) e.style.width = `calc(var(--u) * ${w})`;
  if (h != null) e.style.height = `calc(var(--u) * ${h})`;
  return e;
}
function txt(box: HTMLElement, t: string, x: number, y: number, w: number, color = WHITE, align = 'left') {
  const s = abs(el('span', 'sv', t), x, y, w);
  s.style.color = color; s.style.textAlign = align;
  box.append(s);
  return s;
}

/**
 * 一页技能格（职业技能窗和战斗选技能窗共用）：4×4，每格图标中心 (47+60j, 93+57i)。
 * 指着时下面写名字、技能类型、耗气和说明。battle=true 时：不画格子，平时技能盖叉，名字一律白字。
 */
function skillGrid(box: HTMLElement, skills: ProSkill[], mp: number, battle: boolean, onPick: (k: ProSkill) => void, plan?: Training) {
  const info = el('div', 'pf-info');
  box.append(info);
  const hover = (k: ProSkill | null) => {
    info.replaceChildren();
    if (!k) return;
    const ok = (mp >= k.mp && k.mp !== 0) || (battle && k.id === 11);
    // 战斗窗原版写的是画面坐标，窗口左上在 (3,6)，这里减掉
    txt(info, k.name, 17, 306, 90, ok ? WHITE : GRAY);
    const type = k.id >= 63 && k.id <= 65 ? '固定' : k.level >= 100 ? '满级'
      : !k.use ? '地图' : !k.mp && k.id !== 11 ? '被动' : '主动';
    txt(info, type, battle ? 94 : 102, battle ? 304 : 306, 60, type === '满级' ? YELLOW : WHITE);
    txt(info, `(耗费MP:${k.mp})`, battle ? 167 : 162, 306, 110, ok ? WHITE : GRAY);
    txt(info, `熟练度：${formatProficiency(k.level)}`, battle ? 15 : 17, battle ? 319 : 321, 160, k.level >= 100 ? YELLOW : WHITE);
    wrapGbk(k.memo, 34).slice(0, 4).forEach((l, i) => txt(info, l, battle ? 15 : 17, (battle ? 336 : 338) + i * 24, 270));
  };
  skills.slice(0, 16).forEach((k, n) => {
    const i = Math.floor(n / 4), j = n % 4;
    if (!battle) {
      const tile = abs(document.createElement('img'), 23 + j * 60, 70 + i * 57, 48, 45);
      tile.className = 'pf-tile'; tile.src = uiUrl(26354); tile.alt = '';
      box.append(tile);
    }
    const cx = battle ? 50 + j * 60 - 3 : 47 + j * 60, cy = battle ? 103 + i * 57 - 6 : 93 + i * 57;
    const ic = iconImg(k.icon, cx, cy);
    const hit = abs(el('button', 'pf-hit noskin'), cx - 22, cy - 22, 44, 44);
    hit.type = 'button';
    const profText = formatProficiency(k.level);
    hit.setAttribute('aria-label', `${k.name} · 熟练度 ${profText}` + (k.level >= 100 ? ' · 满级' : ''));
    if (k.level >= 100) hit.classList.add('pf-max');
    if (plan?.blocked?.includes(k.id)) {
      hit.classList.add('pf-blocked');
      hit.setAttribute('aria-label', hit.getAttribute('aria-label') + ' · 日常禁用');
    }
    if (plan?.enabled && practiceTarget(k) && k.level < 100) {
      hit.setAttribute('role', 'checkbox');
      hit.setAttribute('aria-checked', String(plan.ids.includes(k.id)));
    }
    hit.onpointerenter = () => hover(k);
    hit.onpointerleave = () => hover(null);
    hit.onclick = (e) => { e.stopPropagation(); onPick(k); };
    box.append(ic);
    if (!battle) {
      const lv = txt(box, profText, 19 + j * 60, 113 + i * 57, 56, k.level >= 100 ? YELLOW : WHITE, 'center');
      lv.classList.add('pf-prof');
      lv.style.pointerEvents = 'none';
    }
    if (battle && (k.use === 0)) box.append(abs(Object.assign(document.createElement('img'), { className: 'pf-cross', src: uiUrl(25117), alt: '' }), cx - 20, cy - 20, 40, 40));
    if (battle) txt(box, k.name, 13 + j * 60, 109 + i * 57, 62, WHITE, 'right').classList.add('pf-name');
    box.append(hit);
  });
}

/** 一页的技能（原版 SortSkill：26 格按页别分开，跳过空格） */
function pageSkills(all: (ProSkill | null)[], tab: number): ProSkill[] {
  const out: ProSkill[] = [];
  for (const k of all) { if (!k) continue; if (k.kind === TAB_KIND[tab]) out.push(k); }
  return out;
}
/** 三个竖页签：点击区 x 268~298，y 9+79i ~ 87+79i；亮页签照原版图自己的偏移贴在同一个锚点 */
function tabs(box: HTMLElement, cur: number, dy: number, onTab: (i: number) => void) {
  const on = abs(document.createElement('img'), 269, 10 + cur * 78 + dy, 28, 78);
  on.className = 'pf-tab'; on.src = uiUrl(TAB_IMG[cur]); on.alt = '';
  box.append(on);
  ['辅助', '战斗', '进阶'].forEach((t, i) => {
    const b = abs(el('button', 'pf-tabhit noskin'), 268, 9 + i * 79 + dy, 30, 78);
    b.type = 'button'; b.setAttribute('aria-label', t);
    b.onclick = (e) => { e.stopPropagation(); if (i !== cur) onTab(i); };
    box.append(b);
  });
}

export class ProfessionUI {
  private host: HTMLElement;
  private s: StatusStore;
  private win: SaWin | null = null;
  private tab = 1;
  private editingBlocks = false;
  private viewed: StatusStore;
  /** 平时用技能（110） */
  onUse: (slot: number) => void = () => {};
  onReply: (w: ServerWindow, select: number, data: string) => void = () => {};
  onSe: (no: number) => void = () => {};
  onOpenChange: (open: boolean) => void = () => {};

  constructor(host: HTMLElement, status: StatusStore) {
    this.host = host;
    this.viewed = this.s = status;
  }
  /** Esc（ui/esc.ts 调）：先关确认框，再关商店，再关技能窗 */
  escape() {
    if (this.shopAsk) { this.closeAsk(); return; }
    if (this.shop) { this.closeShop(); return; }
    if (this.win) this.close();
  }
  get isOpen() { return !!this.win || !!this.shop; }

  // ======================== 职业技能窗 ========================
  /** 人物状态窗右上角的职业图标点了：开关技能窗。没职业时原版不画图标，这里也不开 */
  toggle(status = this.s) {
    if (this.win && this.viewed === status) { this.close(); this.onSe(203); return; }
    if (!status.prof.cls) return;
    this.selectRole(status);
    this.onSe(202);
    this.render();
    this.onOpenChange(true);
  }
  private selectRole(status: StatusStore) {
    this.editingBlocks = false;
    this.viewed = status;
    const first = status.proSkills.find(k => k && practiceTarget(k)) ?? status.proSkills.find(Boolean);
    this.tab = first ? Math.max(0, TAB_KIND.indexOf(first.kind)) : 1;
  }
  close() {
    if (!this.win) return;
    this.win.remove(); this.win = null;
    if (!this.shop) this.onOpenChange(false);
  }
  /** 随人物窗切换，只有换人时才重新选技能页。 */
  refresh(status: StatusStore) {
    if (!this.win) return;
    if (!status.prof.cls) { this.close(); return; }
    if (this.viewed !== status) this.selectRole(status);
    this.render();
  }

  private render() {
    this.win?.remove();
    // 窗口 MakeWindowDisp(354,0,300,456)，底图中心画在 (窗中心-10, 窗中心-5)，换算后底图左上 = 原版画面 (338,4)
    const w = this.win = new SaWin(this.host, 'prof', 300, 447, [Math.max(0, Math.min(338, LW - 302)), 4], 26352);
    w.box.classList.add('pf-win');
    const st = this.viewed, p = st.prof;
    const plan = trainingFor(st);
    const save = () => {
      if (!saveTraining(st, plan)) { showBottomLine('无法保存练习设置'); return; }
      this.onSe(217);
      this.render();
    };
    const count = st.proSkills.filter(k => k && practiceTarget(k) && k.level < 100 && plan.ids.includes(k.id)).length;
    const toggle = abs(el('button', 'pf-train noskin', (plan.enabled ? '☑' : '☐') + ' 练职业技能' + (plan.enabled ? ' · ' + count : '')), 12, 422, 139, 21);
    toggle.setAttribute('aria-pressed', String(plan.enabled));
    toggle.onclick = () => { this.editingBlocks = false; plan.enabled = !plan.enabled; save(); };
    w.box.append(toggle);
    txt(w.box, (st.player.name ?? '') + '  Lv.' + p.level, 16, 51, 230, '#ffd681');
    const block = abs(el('button', 'pf-train noskin', this.editingBlocks ? '点技能禁用或恢复 · 点此完成' : '日常自动禁用 · ' + st.proSkills.filter(k => k && plan.blocked?.includes(k.id)).length + ' 招 ▸'), 14, 398, 250, 22);
    block.setAttribute('aria-pressed', String(this.editingBlocks));
    block.onclick = () => { this.editingBlocks = !this.editingBlocks; this.render(); };
    w.box.append(block);
    txt(w.box, PROF_NAME[p.cls] ?? '', 76, 31, 120, FONT_PAL[1]);
    txt(w.box, String(p.point), 246, 31, 40, FONT_PAL[1]);
    tabs(w.box, this.tab, 0, (i) => { this.tab = i; this.onSe(217); this.render(); });
    skillGrid(w.box, pageSkills(st.proSkills, this.tab), st.player.mp ?? 0, false, (k) => {
      if (this.editingBlocks) {
        if (!k.use || (k.mp <= 0 && k.id !== 11)) { showBottomLine('只能禁用主动战斗技能。'); return; }
        const blocked = plan.blocked ?? [];
        if (blocked.includes(k.id)) plan.blocked = blocked.filter(id => id !== k.id);
        else {
          plan.blocked = [...blocked, k.id];
          if (plan.ids.includes(k.id)) {
            plan.ids = plan.ids.filter(id => id !== k.id);
            if (!plan.ids.length) plan.enabled = false;
          }
        }
        save();
        return;
      }
      if (plan.enabled) {
        if (plan.blocked?.includes(k.id)) { showBottomLine('请先在「日常自动禁用」中恢复此技能。'); return; }
        if (k.level >= 100) { showBottomLine(k.name + '已满级。'); return; }
        if (!k.use) { showBottomLine('此技能不能在战斗中练习。'); return; }
        if (!practiceTarget(k)) {
          showBottomLine(k.id >= 26 && k.id <= 32 ? '装备对应武器命中野怪即可练习。'
            : k.mp === 0 && k.id !== 11 ? '被动技能满足条件时自动练习。' : '此技能需要手动选择时机或目标。');
          return;
        }
        plan.ids = plan.ids.includes(k.id) ? plan.ids.filter(id => id !== k.id) : [...plan.ids, k.id];
        save();
        return;
      }
      if (st !== this.s) { showBottomLine('伙伴可开启练习，勾选要练的战斗技能。'); return; }
      // 原版：只有平时技能、气够而且耗气不是 0 才用得出去（三个通用技能点了没反应）
      if (k.use !== 0) { showBottomLine('这是战斗里用的技能。'); return; }
      if (!(k.mp !== 0 && (this.s.player.mp ?? 0) >= k.mp)) return;
      this.onUse(k.slot);
    }, this.editingBlocks ? { ...plan, enabled: false } : plan);
    w.btn(26042, null, 219, 433, '关闭', '关闭职业技能窗。', () => { this.onSe(203); this.close(); });
  }

  // ======================== 技能店（WN 42） ========================
  private shop: { pick?: string; states: string[]; learner?: string; balance?: number; points?: number; w: ServerWindow; npc: string; msg: string; list: { name: string; price: number; memo: string; icon: number }[]; page: number; win: SaWin } | null = null;
  private shopAsk: SaWin | null = null;
  handle(w: ServerWindow): boolean {
    if (w.type !== 42) return false;
    const p = w.text.split('|');
    if (p[0] !== '1') return true;
    const meta = p.at(-4) === '@learner' ? p.splice(-4) : [];
    const marker = p.indexOf('@master');
    const [, pick, ...states] = marker < 0 ? [] : p.splice(marker);
    const list: { name: string; price: number; memo: string; icon: number }[] = [];
    for (let i = 3; i + 3 < p.length + 1; i += 4) { if (!p[i]) break; list.push({ name: p[i], price: +p[i + 1] || 0, memo: p[i + 2] ?? '', icon: +p[i + 3] || 0 }); }
    const page = this.shop?.w.objindex === w.objindex && this.shop.pick === pick ? this.shop.page : 0;
    this.shop?.win.remove();
    this.closeAsk();
    const win = new SaWin(this.host, 'proshop', 432, 420, 'c', 26139);
    win.box.classList.add('pf-win');
    const first = !this.shop;
    this.shop = { w, pick, states, learner: meta[1], balance: meta.length ? +meta[2] : undefined, points: +meta[3], npc: p[1] ?? '', msg: (p[2] ?? '').replace(/\\n/g, '\n'), list, page, win };
    this.renderShop();
    if (first) { this.onSe(202); this.onOpenChange(true); }
    return true;
  }
  private closeShop() {
    if (!this.shop) return;
    this.closeAsk();
    this.shop.win.remove();   // 原版离开时不发东西给服务端
    this.shop = null;
    if (!this.win) this.onOpenChange(false);
  }
  private closeAsk() { this.shopAsk?.remove(); this.shopAsk = null; }

  private renderShop() {
    const sh = this.shop!;
    const w = sh.win;
    w.clear();
    const gold = sh.balance ?? this.s.player.gold ?? 0;
    const pages = Math.max(1, Math.ceil(sh.list.length / 8));
    const t = txt(w.box, sh.learner ? `${sh.learner} · 学习点 ${sh.points}` : sh.npc, 0, 18, 432, WHITE, 'center');
    t.style.width = 'calc(var(--u) * 432)';
    if (sh.pick) {
      txt(w.box, `主角石币  ${gold.toLocaleString('en-US')}`, 32, 48, 182, YELLOW);
      txt(w.box, '绿色已学会', 32, 69, 72, GREEN);
      txt(w.box, '灰色暂不可学', 110, 69, 96, GRAY);
      const change = w.tbtn('切换角色', 222, 51, () => {
        this.closeShop();
        this.onReply(sh.w, 0, 'switch');
      });
      const reset = w.tbtn('技能洗点', 318, 51, () => {
        const count = sh.states.filter(state => state === '已学会').length;
        if (!count) { showBottomLine('还没有学过职业技能。'); return; }
        this.closeAsk();
        const a = this.shopAsk = new SaWin(this.host, 'proask', 512, 128, 'c', 'stone');
        a.clear();
        a.box.style.zIndex = '18';
        txt(a.box, `重置【${sh.learner}】全部 ${count} 项职业技能？`, 20, 18, 470);
        txt(a.box, `免费返还 ${count} 点学习点。职业等级保留，熟练度清空。`, 20, 40, 470);
        txt(a.box, '已花石币不退，重学照常收费。此操作无法撤销。', 20, 62, 470);
        a.btn(26094, null, 171, 102, '是', '确认洗点。', () => {
          this.closeShop();
          this.onReply(sh.w, 0, `reset|${sh.pick}|${count}`);
        });
        a.btn(26095, null, 341, 102, '否', '取消洗点。', () => this.closeAsk());
      });
      change.classList.add('noskin', 'pf-action');
      reset.classList.add('noskin', 'pf-action', 'pf-reset');
      change.title = '选择本人或在队伙伴学习技能';
      reset.title = '免费重置所选角色的全部职业技能，清空熟练度';
    } else {
      sh.msg.split('\n').slice(0, 2).forEach((l, i) => txt(w.box, l, 18, 48 + i * 18, 400));
      txt(w.box, `主角石币 ${gold}`, 244, 80, 170);
    }
    const go = (d: number) => () => { const np = Math.min(pages - 1, Math.max(0, sh.page + d)); if (np !== sh.page) { sh.page = np; this.onSe(217); this.renderShop(); } };
    w.btn(26180, 26181, 32 + 20, 100, '上一页', '上一页。', go(-1));
    w.btn(26182, 26183, 200 + 20, 100, '下一页', '下一页。', go(1));
    txt(w.box, `${sh.page + 1} / ${pages} 页`, 76, 93, 120, WHITE, 'center');
    const info = el('div', 'pf-info'); w.box.append(info);
    sh.list.slice(sh.page * 8, sh.page * 8 + 8).forEach((k, i) => {
      const n = sh.page * 8 + i;
      const reason = sh.states[n] || (k.price > gold ? '主角石币不足' : '');
      const learned = reason === '已学会';
      const color = learned ? GREEN : reason ? GRAY : WHITE;
      const row = abs(el('button', 'pf-row noskin'), 32, 116 + i * 21, 372, 20);
      row.type = 'button';
      txt(row, k.name, 2, 3, 172, color);
      if (sh.pick && reason) txt(row, reason.length > 6 ? '前置不足' : reason, 174, 3, 104, color);
      txt(row, String(k.price), 280, 3, 80, color, 'right');
      row.onpointerenter = () => {
        info.replaceChildren();
        if (k.icon) info.append(iconImg(k.icon, 58, 340));
        wrapGbk(reason && !learned ? reason + '。' + k.memo : k.memo, 46).slice(0, 4).forEach((l, j) => txt(info, l, 120, 308 + j * 20, 290));
      };
      row.onclick = (e) => {
        e.stopPropagation();
        if (reason) { this.onSe(220); showBottomLine(reason); return; }
        this.onSe(217);
        this.askBuy(n, k.name, k.price);
      };
      w.box.append(row);
    });
    w.btn(26096, null, 216, 402, '离开', '离开技能店。', () => { this.onSe(203); this.closeShop(); });
  }
  /** profession_windows_2：8×2 格小石框，「让[我]将[技能]」「学起来吗？」，是 / 否 */
  private askBuy(n: number, name: string, price: number) {
    this.closeAsk();
    const a = this.shopAsk = new SaWin(this.host, 'proask', 512, 96, 'c', 'stone');
    a.clear();
    a.box.style.zIndex = '18';
    const me = this.shop?.learner ?? this.s.player.name ?? '';
    txt(a.box, `让【${me}】学习【${name}】？`, 20, 20, 470);
    txt(a.box, `主角支付 ${price} 石币，学习者消耗 1 点学习点。`, 20, 40, 470);
    a.btn(26094, null, Math.round(512 / 3), 72, '是', '学这个技能。', () => {
      const sh = this.shop; this.closeAsk();
      if (sh) this.onReply(sh.w, 0, `${n + 1}|${price}` + (sh.pick ? `|${sh.pick}` : ''));
    });
    a.btn(26095, null, Math.round(512 / 3 * 2), 72, '否', '不学了。', () => { this.onSe(203); this.closeAsk(); });
  }

  // ======================== 战斗里选职业技能（26389） ========================
  private battleTab = 1;
  /** 画进战斗的子菜单框里：点技能 → onPick（再去选目标） */
  battleWindow(box: HTMLElement, mp: number, hp: number, onPick: (k: ProSkill) => void, onClose: () => void, status = this.s) {
    const draw = () => {
      box.replaceChildren();
      box.className = 'submenu skillwin pfbattle';
      tabs(box, this.battleTab, 1, (i) => { this.battleTab = i; this.onSe(217); draw(); });
      skillGrid(box, pageSkills(status.proSkills, this.battleTab), mp, true, (k) => {
        // 原版：松开左键在图标上、战斗技能、气够、耗气不是 0（嗜血成性例外）才选得上；濒死攻击要自己血 ≤10
        if (k.use === 0) return;
        if (k.id === 40 && hp > 10) return;
        if (k.id !== 11 && !(k.mp !== 0 && mp >= k.mp)) return;
        onPick(k);
      });
      const close = el('button', 'close', '返回');
      close.onclick = () => onClose();
      box.append(close);
    };
    draw();
  }

  snapshot() { return { prof: this.s.prof, skills: this.s.proSkills.filter(Boolean).map((k) => `${k!.slot}:${k!.name}/${k!.kind}${k!.level >= 100 ? "/满级" : ""}`), open: !!this.win, shop: this.shop && { npc: this.shop.npc, n: this.shop.list.length, page: this.shop.page }, gbk: gbkLen('') }; }
}
