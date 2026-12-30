// 选角色 / 建角色界面（M4-1）。规则全照原版客户端 login.cpp editCharParam 和服务端：
// - 12 个人物，每个 4 种颜色：造型 = 100000 + 第几个×20 + 颜色×5（服务端 char_data.c 的 CHAR_playerImageNumber）
// - 脸图 = 30000 + 第几个×100 + 颜色×25（+ 眼×5 + 嘴）：服务端只核对它和造型对得上。这份素材里 30000 号起不是脸图，
//   新客户端也不显示脸，所以眼睛嘴巴固定 0，不让选
// - 体力/腕力/耐力/速度 每项 0~20，合计正好 20（服务端 char.c CHAR_makeCharFromOptionAtCreate，没开 _NEW_PLAYER_CF）
// - 地/水/火风 合计正好 10，最多两种，相克的不能同时有：地↔火、水↔风
// - 名字：最长 16 字节（原版 CHAR_NAME_LEN，GBK 里一个汉字 2 字节，所以 8 个汉字）；不能有空格和 | ' = ; ，
//   不能带 gm、admin（服务端 gmsv_server_recv.c 按字节查，中文字的第二个字节也算）；同一个账号下不能重名
// - 出生地 hometown 0~3：萨姆吉尔、玛丽娜丝、加加、卡鲁它那的村长家（服务端 char_data.c 的 elders 表），M6-4 起四个都能选
// - 画面照原版：选人物 29032 → 选外形 29030 → 人物編成 29031 → 选出身地 29039（方向 D 的背景，坐标照 login.cpp）
import { mixedCharFrame } from '../hat_frames.ts';
import { loadSpr, pickPreviewSeq, type SprData } from '../sprites.ts';
import { toGbk } from '../net/saproto.ts';
import { imgButton, U } from './skin.ts';
import { setElementGems } from './bars.ts';
import type { CharSlot, NewChar } from '../net/session.ts';

export const CHARS = ['豆丁', '赛亚人', '辫子男孩', '酷哥', '熊皮男', '大个', '豆丁妹', '熊皮妹', '帽子妹', '短发妹', '手套女', '辣妹'];
export const STAT_NAMES = ['体力', '腕力', '耐力', '速度'];
const STAT_TIPS = ['血量上限', '攻击力', '防御力', '先出手、躲闪'];
export const ATTR_NAMES = ['地', '水', '火', '风'];
export const STAT_TOTAL = 20, ATTR_TOTAL = 10, NAME_MAX_BYTES = 16;
const OPPOSITE = [2, 3, 0, 1];

export const charGfx = (who: number, color: number) => 100000 + who * 20 + color * 5;
export const charFace = (who: number, color: number) => 30000 + who * 100 + color * 25;
/** 造型编号 → 第几个人物、第几种颜色（不是 12 个原版人物之一时返回 null） */
export function charOf(gfx: number): { who: number; color: number } | null {
  const f = gfx - 100000;
  if (f < 0 || f >= 240 || f % 5) return null;
  return { who: Math.floor(f / 20), color: (f % 20) / 5 };
}

/** 名字合不合规，不合规返回给玩家看的原因 */
export function nameProblem(raw: string, taken: string[] = []): string | null {
  const name = raw;
  if (!name.trim()) return '请起一个名字。';
  if (/\s/.test(name)) return '名字里不能有空格。';
  const bad = name.match(/[|'=;\\,]/);
  if (bad) return `名字里不能有符号「${bad[0]}」（服务端会把它当分隔符）。`;
  for (const ch of name) {
    const code = ch.codePointAt(0)!;
    if (code < 0x20 || code === 0x7f) return '名字里有看不见的控制字符。';
    if (code < 0x80) continue;
    const w = toGbk(ch);
    if (w === '?') return `「${ch}」这个字服务端不认识（它只认简体中文常用的 GBK 字），换一个字。`;
    const trail = w.charCodeAt(1);
    if (trail === 0x7c || trail === 0x5c) return `「${ch}」这个字在服务端会被拆坏（编码里带了 | 或 \\），换一个字。`;
  }
  const wire = toGbk(name);
  if (wire.length > NAME_MAX_BYTES) return `名字太长了：最多 8 个汉字或 16 个字母（汉字算 2 个），现在是 ${wire.length} 个。`;
  if (/gm/i.test(name)) return '名字里不能带“GM”（服务端留给管理员）。';
  if (/admin/i.test(name)) return '名字里不能带“admin”（服务端留给管理员）。';
  if (/gm|admin/i.test(wire)) return '名字里有两个字连在一起，编码后会被服务端误认成“GM”，换个字。';
  if (taken.includes(name)) return '这个账号下已经有叫这个名字的角色了。';
  return null;
}

/** 画布的像素密度：按画面放大倍数 × 屏幕像素比画，高清人物缩下来不糊（最多 4 倍，原版图就是 4 倍画的） */
const res = () => Math.max(1, Math.min(4, Math.ceil(U * (window.devicePixelRatio || 1))));
export class SpritePreview {
  canvas = document.createElement('canvas');
  private spr: SprData | null = null;
  private frames = new Map<number, HTMLImageElement>();
  private warmDir = -1;
  private warmAction = -1;
  private gfx = 0;
  private start = performance.now();
  private raf = 0;
  dir = 0;   // 造型的方向 0 是朝左下（正面）
  action = 4;   // 4 走路（原版造型的动作编号：3 站、4 走）
  private scale: number;
  private w: number; private h: number; private k = 1;
  /** 脚底钉在画布里的这一点（原版像素），按原尺寸画；不给就整个人缩进格子里 */
  foot: { x: number; y: number } | null = null;
  private shown = '';
  constructor(w: number, h: number, scale = 1) {
    this.scale = scale; this.w = w; this.h = h;
    this.k = res();
    this.canvas.width = w * this.k; this.canvas.height = h * this.k;
    const loop = () => { this.draw(); this.raf = requestAnimationFrame(loop); };
    this.raf = requestAnimationFrame(loop);
  }
  async set(gfx: number) {
    if (gfx === this.gfx) return;
    this.gfx = gfx; this.spr = null;
    const s = await loadSpr(gfx);
    if (this.gfx !== gfx) return;
    this.spr = s;
    this.warmDir = -1;
    this.warm();
  }
  // 图鉴一屏会同时打开多只预览，只请求正在播放的动作，切换时保留上一帧。
  fallbackDirs: readonly number[] = [];
  private resolveSeq() {
    return pickPreviewSeq(this.spr, this.action, this.dir, this.fallbackDirs)
      ?? (this.action !== 3 ? pickPreviewSeq(this.spr, 3, this.dir, this.fallbackDirs) : null);
  }
  private warm() {
    const actions = this.spr?.actions;
    if (!actions || (this.warmDir === this.dir && this.warmAction === this.action)) return;
    this.warmDir = this.dir;
    this.warmAction = this.action;
    this.frames.clear();
    const d = this.resolveSeq();
    if (d) for (const f of d.frames) this.img(f.bmp);
  }
  private img(bmp: number) {
    let im = this.frames.get(bmp);
    if (!im) { im = new Image(); im.src = `/api/gfx/${bmp}.png${mixedCharFrame(bmp) ? '?orig=1' : ''}`; this.frames.set(bmp, im); }
    return im;
  }
  stop() { cancelAnimationFrame(this.raf); this.gfx = -1; this.frames.clear(); }
  private draw() {
    if (!this.spr?.actions || !this.canvas.isConnected) return;
    this.warm();
    const d = this.resolveSeq();
    if (!d || !d.frames.length) return;
    const n = Math.floor(((performance.now() - this.start) / (d.time || 800)) * d.frames.length) % d.frames.length;
    const f = d.frames[n];
    const im = this.img(f.bmp);
    // 这一帧的图还没下好：画布上留着上一帧，不清空（原来先清空再返回，选人物画面的人一闪一闪，老板 12-10 提）
    if (!im.complete || !im.naturalWidth) return;
    const key = `${this.gfx}/${this.action}/${this.dir}/${f.bmp}`;
    if (key === this.shown) return;
    this.shown = key;
    const c = this.canvas.getContext('2d')!;
    c.setTransform(this.k, 0, 0, this.k, 0, 0);
    c.clearRect(0, 0, this.w, this.h);
    // 高清图（比原图大）缩小画用平滑，原版小图放大保持像素感
    c.imageSmoothingEnabled = im.naturalWidth > f.w; c.imageSmoothingQuality = 'high';
    if (this.foot) { c.drawImage(im, this.foot.x + f.ox * this.scale, this.foot.y + f.oy * this.scale, f.w * this.scale, f.h * this.scale); return; }
    // 整个人放进格子：按这个动作、这个方向所有帧合起来的外框等比缩小（只缩不放），脚底（造型原点）对齐在同一条线，四周留 PAD。
    // 原来固定倍数、脚底画在 82% 高处，巨人、胖子这类大个子头脚会被裁掉（M6 老板报的）
    const W = this.w, H = this.h, PAD = 3;
    let x0 = 0, x1 = 0, y0 = 0, y1 = 0;
    for (const g of d.frames) { x0 = Math.min(x0, g.ox); x1 = Math.max(x1, g.ox + g.w); y0 = Math.min(y0, g.oy); y1 = Math.max(y1, g.oy + g.h); }
    const k = Math.min(this.scale, (W - PAD * 2) / (x1 - x0 || 1), (H - PAD * 2) / (y1 - y0 || 1));
    const ox = W / 2 - ((x0 + x1) / 2) * k, oy = H - PAD - y1 * k;
    c.drawImage(im, ox + f.ox * k, oy + f.oy * k, f.w * k, f.h * k);
  }
}

/** 一个账号的选角色/建角色界面，挂在登录层里 */
export class CharScreen {
  el = document.createElement('div');
  private previews: SpritePreview[] = [];
  /** 选好角色、点“进入游戏” */
  onEnter: (c: CharSlot) => void = () => {};
  /** 建角色：交给会话发给服务端；失败时 reject，信息显示在表单上 */
  onCreate: (c: NewChar) => Promise<void> = async () => {};
  /** 删除人物：交给会话发给服务端，成功后返回新的角色列表；失败时 reject */
  onDelete: (c: CharSlot, safePass: string) => Promise<CharSlot[]> = async () => [];
  /** 退回账号登录 */
  onBack: () => void = () => {};
  private slots: CharSlot[] = [];

  constructor(parent: HTMLElement) {
    this.el.id = 'charScreen';
    this.el.hidden = true;
    parent.appendChild(this.el);
  }

  private clear() { this.previews.forEach((p) => p.stop()); this.previews = []; this.el.innerHTML = ''; }
  hide() { this.clear(); this.el.hidden = true; this.scr('login'); }

  /** 换画面：登录层按 data-scr 换原版背景（login 29025、list 29032、look 29030、make 29031、birth 29039） */
  private scr(name: 'login' | 'list' | 'look' | 'make' | 'birth') {
    this.el.dataset.scr = name;
    if (this.el.parentElement) this.el.parentElement.dataset.scr = name;
  }

  /** 选人物（原版 login.cpp，背景 29032）：两块面板，头像框里走路动画，字牌右边写数值，属性条每点 8 像素；
   *  有角色的面板下面「登入」，空的「新人物」，底下「回上一頁」。坐标是原版 640×480 画面里的 */
  showList(slots: CharSlot[], user: string) {
    this.clear(); this.slots = slots; this.el.hidden = false; this.el.dataset.user = user;
    this.scr('list');
    for (let b = 0; b < 2; b++) {
      const ox = b * 304;
      const c = slots.find((s) => s.slot === b);
      if (c) {
        const pv = new SpritePreview(64, 76, 1); pv.set(c.gfx); this.previews.push(pv);
        this.el.append(at(pv.canvas, 136 + ox, 46, 64, 76));
        this.el.append(at(div('cs-name', c.name), 93 + ox, 126, 144, 16));
        [c.level, c.hp, c.atk, c.def, c.agi, c.charm].forEach((v, k) => this.el.append(at(div('cs-num', String(v)), 100 + ox, 153 + k * 22, 34, 17)));
        this.el.append(at(div('cs-num', String(c.dp)), 180 + ox, 263, 56, 16));
        this.el.append(at(div('cs-num', String(Math.min(c.logins, 9999))), 150 + ox, 284, 40, 17));
        c.attrs.forEach((v, k) => {
          const bar = at(document.createElement('div'), 209 + ox, 174 + k * 22);
          setElementGems(bar, k, v);
          this.el.append(bar);
        });
        const who = charOf(c.gfx);
        this.el.append(at(div('cs-place', `${who ? CHARS[who.who] + ' · ' : ''}${c.place || ''}`), 40 + ox, 306, 256, 16));
        this.el.append(imgButton(29033, null, 100 + ox, 342, 'abs', '进入游戏', `用「${c.name}」进入游戏。`, () => this.onEnter(c)));
        this.el.append(imgButton(29035, null, 230 + ox, 342, 'abs', '删除', `删除「${c.name}」。`, () => this.askDelete(c)));
      } else {
        this.el.append(imgButton(29034, null, 160 + ox, 342, 'abs', '新建角色', '在这个位置建一个新角色。', () => this.showMake(b)));
      }
    }
    this.el.append(imgButton(29036, null, 320, 432, 'abs', '换账号', '回到账号登录，换一个账号。', () => this.onBack()));
    this.el.append(at(div('cs-msg', ''), 120, 452, 400, 20));
  }

  /** 删除人物的确认窗（原版 login.cpp DelCharGraColorWin）：(250,180) 3×2 格的小窗，「请输入安全码」、密码框、确定 / 取消；
   *  按确定发 CHARDELETE，等回话时窗里写「人物删除中」（deleteCharacter），失败「人物无法删除.」 */
  private askDelete(c: CharSlot) {
    this.el.querySelector('.cm-del')?.remove();
    const win = at(div('cm-menu cm-del', ''), 250, 180, 192, 96);
    const say = (t: string) => this.message(t, false);
    const label = at(div('cm-deltext', '请输入安全码'), 10, 10, 172, 16);
    const pass = document.createElement('input'); pass.type = 'password'; pass.className = 'cm-namein'; pass.maxLength = 20; pass.autocomplete = 'off';
    const ok = at(button('确定', () => go()), 10, 54, 40, 18), no = at(button('取消', () => { win.remove(); say('取消删除人物'); }), 58, 54, 40, 18);
    ok.className = no.className = 'cm-menuitem noskin';
    ok.addEventListener('mouseenter', () => say('删除人物请先输入密码'));
    no.addEventListener('mouseenter', () => say('取消删除人物'));
    pass.addEventListener('keydown', (e) => { if (e.key === 'Enter') go(); if (e.key === 'Escape') no.click(); });
    win.append(label, at(pass, 10, 32, 160, 16), ok, no);
    this.el.append(win);
    say(`要删除「${c.name}」：删掉就找不回来了。`);
    pass.focus();
    let busy = false;
    const go = async () => {
      if (busy) return;
      busy = true; label.textContent = '人物删除中'; ok.hidden = no.hidden = true; pass.disabled = true;
      try {
        const list = await this.onDelete(c, pass.value);
        this.showList(list, this.el.dataset.user ?? '');
        this.message(`「${c.name}」已删除。`, false);
      } catch {
        win.remove();
        this.message('人物无法删除.');
      }
    };
  }

  /** 画面最下面一行提示（比如进入游戏失败的原因） */
  message(t: string, bad = true) {
    const m = this.el.querySelector('.cs-msg') as HTMLElement | null;
    if (m) { m.textContent = t; m.classList.toggle('bad', bad); }
  }

  /** 建角色第一步：选外形（原版 login.cpp selCharGraNo，背景 29030 篝火空地）。12 个人物照 selectGraLocate 站在篝火四周，
   *  鼠标指着的走起来；点一个出右上的小窗（selCharGraColorWin，(496,41) 2×3 格）：决定 / 改变颜色 / 转动方向 / 取消。
   *  「回上一頁」在 (64,400)。每个人的颜色、朝向各记各的（原版 selCharColor、selCharDir） */
  showMake(slot: number, keep?: MakeState) {
    this.clear(); this.el.hidden = false; this.scr('look');
    const st: MakeState = keep ?? { slot, who: -1, color: 0, dir: 0, stats: [10, 5, 3, 2], attrs: [10, 0, 0, 0], name: '', home: 0 };
    const colors = LOOK_POS.map((_, i) => (keep && i === keep.who ? keep.color : 0));
    const dirs = LOOK_POS.map((_, i) => (keep && i === keep.who ? keep.dir : 0));
    let sel = -1;
    // 原版最底下一条暗条（ShowBottomLineString 的底），高清 29030 重画时漏了，这里补
    this.el.append(at(div('cm-bottombar', ''), 0, 456, 640, 24));
    const hint = at(div('cs-msg', ''), 40, 458, 560, 20);
    const say = (t: string) => { hint.textContent = t; };
    const pvs: SpritePreview[] = [];
    const boxes: HTMLElement[] = [];
    LOOK_POS.forEach(([x, y], i) => {
      const [hx, hy, hw, hh] = LOOK_HIT[i];
      // 画布比人大一圈，脚底钉在 (60,110)
      const pv = new SpritePreview(120, 130, 1); pv.foot = { x: 60, y: 110 }; pv.action = 3; pv.dir = dirs[i];
      pv.set(charGfx(i, colors[i])); this.previews.push(pv); pvs.push(pv);
      pv.canvas.classList.add('cm-char');
      this.el.append(at(pv.canvas, x - 60, y - 110, 120, 130));
      const hit = at(document.createElement('button'), x + hx, y + hy, hw, hh);
      hit.type = 'button'; hit.className = 'cm-hit noskin'; hit.title = CHARS[i];
      hit.addEventListener('mouseenter', () => { if (sel < 0) { pv.action = 4; say('请选择一个人物。'); } });
      hit.addEventListener('mouseleave', () => { if (sel !== i) pv.action = 3; });
      hit.addEventListener('click', () => { if (sel < 0) pick(i); });
      this.el.append(hit); boxes.push(hit);
    });
    const menu = at(div('cm-menu', ''), 496, 41, 128, 144);
    menu.hidden = true;
    const items: [string, string, () => void][] = [
      ['决定', '决定目前所选择的人物。', () => { st.who = sel; st.color = colors[sel]; st.dir = dirs[sel]; this.showParams(st); }],
      ['改变颜色', '改变人物的颜色。', () => { colors[sel] = (colors[sel] + 1) % 4; pvs[sel].set(charGfx(sel, colors[sel])); }],
      ['转动方向', '转动人物的方向。', () => { dirs[sel] = (dirs[sel] + 1) % 8; pvs[sel].dir = dirs[sel]; }],
      ['取消', '回到选择人物的画面。', () => unpick()],
    ];
    items.forEach(([t, tip, f], k) => {
      // 原版字在窗口 (22, 32+i×22)，减去 10 的边框
      const b = at(button(t, f), 12, 18 + k * 22, 96, 20); b.className = 'cm-menuitem noskin';
      b.addEventListener('mouseenter', () => say(tip));
      menu.append(b);
    });
    this.el.append(menu);
    const back = imgButton(29038, null, 64, 400, 'abs', '返回', '回到前一个画面。', () => this.showList(this.slots, this.el.dataset.user ?? ''));
    back.addEventListener('mouseenter', () => say('回到前一个画面。'));
    this.el.append(back, hint);
    const pick = (i: number) => {
      sel = i; menu.hidden = false; back.hidden = true;
      pvs.forEach((p, j) => { p.action = j === i ? 4 : 3; });
      boxes.forEach((b, j) => b.classList.toggle('on', j === i));
      say(`${CHARS[i]}：决定目前所选择的人物，或改变颜色、转动方向。`);
    };
    const unpick = () => {
      if (sel >= 0) pvs[sel].action = 3;
      sel = -1; menu.hidden = true; back.hidden = false;
      boxes.forEach((b) => b.classList.remove('on'));
      say('请选择一个人物。');
    };
    say('请选择一个人物。');
    if (keep && keep.who >= 0) pick(keep.who);
  }

  /** 建角色第二步：人物編成（背景 29031）。名字写在「姓名」后面的长条里，头像框里是选好的外形；
   *  左边 BASE STATUS 四项能力（合计 20），右边 TOTAL 屬性 地水火风（合计 10，每点 8 像素）。「決定」(320,410)、「回上一頁」(420,410) */
  private showParams(st: MakeState) {
    this.clear(); this.el.hidden = false; this.scr('make');
    const taken = this.slots.map((s) => s.name);
    const nameIn = document.createElement('input'); nameIn.className = 'cm-namein'; nameIn.maxLength = 16; nameIn.autocomplete = 'off';
    nameIn.placeholder = '最多 8 个汉字'; nameIn.value = st.name;
    nameIn.addEventListener('input', () => { st.name = nameIn.value; refresh(); });
    this.el.append(at(nameIn, 105, 101, 145, 18));
    const nameMsg = at(div('cm-namemsg', ''), 105, 121, 300, 14); this.el.append(nameMsg);
    const pv = new SpritePreview(60, 66, 0.85); pv.dir = st.dir; pv.set(charGfx(st.who, st.color)); this.previews.push(pv);
    this.el.append(at(pv.canvas, 62, 138, 60, 66));
    const left1El = at(div('cm-num', ''), 162, 224, 29, 17), left2El = at(div('cm-num', ''), 349, 223, 31, 18);
    this.el.append(left1El, left2El);
    const statRows = [[248, 267], [275, 295], [304, 324], [331, 352]], attrRows = [[248, 266], [275, 292], [299, 315], [325, 340]];
    const statVal: HTMLElement[] = [], statBtn: HTMLButtonElement[][] = [], attrBar: HTMLElement[] = [], attrBtn: HTMLButtonElement[][] = [];
    statRows.forEach(([y0, y1], i) => {
      const v = at(div('cm-num', ''), 112, y0, 30, y1 - y0); v.title = STAT_TIPS[i]; statVal.push(v);
      const m = at(button('−', () => { st.stats[i] -= 1; refresh(); }), 145, y0 + 1, 16, y1 - y0 - 2);
      const p = at(button('＋', () => { st.stats[i] += 1; refresh(); }), 162, y0 + 1, 16, y1 - y0 - 2);
      m.classList.add('cm-pm'); p.classList.add('cm-pm');
      statBtn.push([m, p]); this.el.append(v, m, p);
    });
    attrRows.forEach(([y0, y1], i) => {
      const bar = at(document.createElement('div'), 298, 251 + i * 24);
      attrBar.push(bar);
      const m = at(button('−', () => { st.attrs[i] -= 1; refresh(); }), 381, y0, 16, y1 - y0);
      const p = at(button('＋', () => { st.attrs[i] += 1; refresh(); }), 398, y0, 16, y1 - y0);
      m.classList.add('cm-pm'); p.classList.add('cm-pm');
      p.title = '地↔火、水↔风相克，不能同时有';
      attrBtn.push([m, p]); this.el.append(bar, m, p);
    });
    const err = at(div('cs-msg bad', ''), 40, 360, 240, 18); this.el.append(err);
    this.el.append(imgButton(29037, null, 320, 410, 'abs', '下一步', '名字和点数定了，下一步选出生的村子。', () => {
      const why = this.problems(st, taken);
      if (why) { err.textContent = why; return; }
      this.showBirth(st);
    }));
    this.el.append(imgButton(29038, null, 420, 410, 'abs', '返回', '回去重选外形。', () => this.showMake(st.slot, st)));
    const refresh = () => {
      const l1 = STAT_TOTAL - sum(st.stats), l2 = ATTR_TOTAL - sum(st.attrs);
      left1El.textContent = String(l1); left1El.classList.toggle('hot', l1 > 0);
      left2El.textContent = String(l2); left2El.classList.toggle('hot', l2 > 0);
      st.stats.forEach((v, i) => { statVal[i].textContent = String(v); statBtn[i][0].disabled = v <= 0; statBtn[i][1].disabled = !(l1 > 0 && v < STAT_TOTAL); });
      st.attrs.forEach((v, i) => {
        setElementGems(attrBar[i], i, v * 10);
        attrBtn[i][0].disabled = v <= 0; attrBtn[i][1].disabled = !(l2 > 0 && st.attrs[OPPOSITE[i]] === 0);
      });
      const n = st.name ? nameProblem(st.name, taken) : null;
      nameMsg.textContent = n ?? (st.name ? '✓ 可以用' : '');
      nameMsg.classList.toggle('bad', !!n);
      err.textContent = '';
    };
    refresh();
    nameIn.focus();
  }

  private problems(st: MakeState, taken: string[]): string | null {
    const n = nameProblem(st.name, taken);
    if (n) return n;
    const left1 = STAT_TOTAL - sum(st.stats), left2 = ATTR_TOTAL - sum(st.attrs);
    if (left1 > 0) return `能力点还剩 ${left1} 点没分（四项合计要正好 ${STAT_TOTAL} 点）。`;
    if (left2 > 0) return `属性点还剩 ${left2} 点没分（地水火风合计要正好 ${ATTR_TOTAL} 点）。`;
    return null;
  }

  /** 建角色第三步：选出身地（背景 29039）。四块村名牌照原版 login.cpp 的锚点摆在地图上，点了右边写村名和说明；
   *  服务端 char_data.c 的 elders 表：0 萨姆吉尔、1 玛丽娜丝、2 加加、3 卡鲁它那，出生在村长家 */
  private showBirth(st: MakeState) {
    this.clear(); this.el.hidden = false; this.scr('birth');
    const name = at(div('cm-home', ''), 381, 91, 227, 24), memo = at(div('cm-homememo', ''), 390, 130, 212, 110);
    this.el.append(name, memo);
    const plates = HOMES.map((h, i) => {
      const b = imgButton(29040 + i, null, h.x, h.y, 'abs', h.name, `出生在${h.name}。`, () => { st.home = i; refresh(); });
      this.el.append(b); return b;
    });
    const err = at(div('cs-msg bad', ''), 382, 330, 226, 36); this.el.append(err);
    let busy = false;
    this.el.append(imgButton(29037, null, 470, 296, 'abs', '建好了', '就这样，建好角色进入游戏。', async () => {
      if (busy) return;
      busy = true; err.textContent = '正在建角色…'; err.classList.remove('bad');
      try {
        await this.onCreate({ slot: st.slot, name: st.name, gfx: charGfx(st.who, st.color), face: charFace(st.who, st.color), stats: st.stats.slice(), attrs: st.attrs.slice(), hometown: st.home });
      } catch (e) { err.textContent = (e as Error).message; err.classList.add('bad'); busy = false; }
    }));
    this.el.append(imgButton(29038, null, 565, 296, 'abs', '返回', '回去改名字和点数。', () => this.showParams(st)));
    const refresh = () => {
      plates.forEach((p, i) => p.classList.toggle('on', i === st.home));
      name.textContent = HOMES[st.home].name;
      memo.textContent = HOMES[st.home].memo;
    };
    refresh();
  }
}

interface MakeState { slot: number; who: number; color: number; dir: number; stats: number[]; attrs: number[]; name: string; home: number }
/** 选外形画面 12 个人物站的位置（脚底）和点击框，照原版 login.cpp selectGraLocate / selectGraHitArea，顺序和造型编号一致 */
const LOOK_POS = [[198, 301], [113, 258], [248, 396], [130, 370], [137, 160], [343, 379], [479, 371], [420, 310], [376, 231], [297, 198], [381, 146], [242, 116]];
const LOOK_HIT = [[-32, -56, 63, 65], [-21, -72, 42, 88], [-19, -78, 38, 94], [-20, -67, 41, 80], [-30, -80, 60, 100], [-36, -84, 72, 100],
  [-30, -51, 59, 64], [-19, -77, 40, 88], [-18, -72, 34, 83], [-22, -72, 43, 89], [-18, -78, 35, 90], [-20, -76, 40, 90]];
/** 出生村：名牌锚点、说明文字照原版 login.cpp selHomeTown（CG_CHR_MAKE_HOME_NAME0~3）；出生在村长家（服务端 elders 表：地图 1006/2006/3006/4006） */
const HOMES = [
  { name: '萨姆吉尔村', x: 380, y: 295, memo: '位在萨伊那斯的东边，是四个村子中最大也是最整齐的村子。' },
  { name: '玛丽娜丝村', x: 370, y: 295, memo: '位在萨伊那斯的西边，面向美丽海滩的村子。' },
  { name: '加加村', x: 400, y: 295, memo: '位在加鲁卡的东边，四周被森林围绕着，绿意盎然的村子。' },
  { name: '卡鲁它那村', x: 445, y: 295, memo: '位在加鲁卡的西边。村子是在好几个小小的岛上建立起来的。' },
];
function div(cls: string, text: string): HTMLDivElement { const d = document.createElement('div'); d.className = cls; d.textContent = text; return d; }
/** 按原版 640×480 画面坐标摆（单位是原版像素，乘 --u） */
function at<T extends HTMLElement>(el: T, x: number, y: number, w?: number, h?: number): T {
  const s = el.style;
  s.position = 'absolute'; s.left = `calc(var(--u) * ${x})`; s.top = `calc(var(--u) * ${y})`;
  if (w != null) s.width = `calc(var(--u) * ${w})`;
  if (h != null) s.height = `calc(var(--u) * ${h})`;
  return el;
}

function button(t: string, f: () => void): HTMLButtonElement {
  const b = document.createElement('button'); b.type = 'button'; b.textContent = t; b.addEventListener('click', f); return b;
}
const sum = (a: number[]) => a.reduce((x, y) => x + y, 0);
