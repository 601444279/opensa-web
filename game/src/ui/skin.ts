import { fixWindIcons } from './pet_elements.ts';
// 方向 D 正式界面的“皮肤层”（M6）。
// - 图从素材服务 /api/ui/ 取，就是仓库里的 design/ui-v1/d-hd/（manifest.json 记着每张图的原版尺寸和偏移，键是原版 CG_ 图号）。
// - 坐标照原版客户端源码（system/field.cpp、menu.cpp、game/battle_menu.cpp）：逻辑画面 720×480（原版 640×480，右边界面照
//   原版 DISPLACEMENT_X 往右挪 80），整体按窗口等比放大，放大倍数写在 CSS 变量 --u（1 个原版像素 = --u 个屏幕像素）。
// - 固定的字（按钮、窗口标题）一律是图（繁体娃娃体，tools/ui_d/game_skin.py 出的 game/labels.json）：按钮上的简体字查得到就换成图，
//   字本身留在按钮里只是看不见，自动化脚本照旧按字找按钮。查不到的按钮用空白石钮 + 普通字，记在 window.__skinMissing 里方便补图。

export interface UiMeta { name: string; w: number; h: number; ox: number; oy: number; file?: string; scale?: number }
interface Label { file: string; w: number; h: number; text: string }

let MAN: Record<string, UiMeta> = {};
let LABELS: { btn: Record<string, Label>; title: Record<string, Label> } = { btn: {}, title: {} };
const missing = new Set<string>();
(window as unknown as { __skinMissing: Set<string> }).__skinMissing = missing;

/** 1 个原版像素等于多少屏幕像素 */
export let U = 1;
/** 逻辑画面宽高（原版像素） */
export let LW = 720, LH = 480;

export const uiUrl = (g: number | string) => `/api/ui/${MAN[String(g)]?.file ?? `${g}.png`}`;
export const meta = (g: number) => MAN[String(g)];

function setScale() {
  const fit = Math.min(innerWidth / 720, innerHeight / 480);
  U = Math.max(1, fit);
  // 手机横屏（12-17）：高度不到 480（比如 844×390），窗口、战斗石板都是按 480 高摆的，倍数卡在 1 会出屏幕。
  // 手指点的设备、又是高度不够时，按高度缩到放得下（最小 0.6）。竖屏是宽度不够，照旧 1 倍，靠窄屏排法（bar2、topstack）
  if (fit < 1 && innerHeight / 480 < innerWidth / 720 && matchMedia('(pointer: coarse)').matches) U = Math.max(0.6, innerHeight / 480);
  LW = innerWidth / U; LH = innerHeight / U;
  if (innerWidth < 720 && slots.left?.el.id === 'quests' && !slots.left.el.hidden &&
      slots.right?.el.id === 'inventory' && !slots.right.el.hidden) slots.right.close();
  document.documentElement.style.setProperty('--u', `${U}px`);
  // 最底下一排（老板 12-10）：左边聊天输入框、右边底部菜单木条 26012，底边都贴画面底、不留空。
  // 输入框宽 150~220；放不下就把菜单整条等比缩一点（最多到 0.75），输入框照旧 24 高，这一排就比菜单高一点。
  // 菜单能居中就居中（原版锚点 (320,468)），挡到输入框就往右挪
  let cw0 = Math.min(220, Math.max(150, LW - 652));
  let bk = Math.min(1, Math.max(0.75, (LW - 12 - cw0) / 640));
  // 手机横屏单独放大底部木条，留出聊天框，不跟窗口一起缩小。
  if (U < 1 && LW >= 800) {
    cw0 = 150;
    bk = Math.min(1.08 / U, (LW - 12 - cw0) / 640);
  }
  let cw = Math.min(cw0, LW - 12 - 640 * bk);
  let bl = Math.max((LW - 640 * bk) / 2, 8 + cw);
  // 手机竖屏这类窄屏（12-17）：一排放不下就拆两排——上排 地图/状况/宠物/道具（368 宽），下排 邮件/图鉴/系统；
  // 聊天输入框挪到菜单上面占一整行。再窄（360 以下）两排一起等比缩
  const bar2 = LW < 642;
  if (bar2) { bk = Math.min(1, (LW - 8) / 368); bl = (LW - 368 * bk) / 2; cw0 = cw = LW - 8; }
  document.documentElement.classList.toggle('bar2', bar2);
  // 右上那组（164 宽）和左上石板（328 宽）并排放不下时，右上那组和小地图往下挪一行
  document.documentElement.classList.toggle('topstack', LW < 500);
  // 战场按 720×480 摆（单位在画面正中 ±360、±240）：画面比这小（手机）时，单位和特效一起往中间缩到放得下（mobile.css --bz）
  document.documentElement.style.setProperty('--bz', String(Math.min(1, LW / 720, LH / 480)));
  const root = document.documentElement.style;
  root.setProperty('--chat-w', String(cw)); root.setProperty('--bar-k', String(bk)); root.setProperty('--bar-l', String(bl));
  // 灰鱼骨用矢量描边，保留原来的三档大小。热点对准左上鱼嘴。
  const k = U >= 2.5 ? 2 : U >= 1.75 ? 1.5 : 1;
  const size = 32 * k;
  const fish = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 32 32">
    <defs>
      <linearGradient id="bone" x2="0" y2="1"><stop stop-color="#faf9e9"/><stop offset=".55" stop-color="#aaaead"/><stop offset="1" stop-color="#555959"/></linearGradient>
      <path id="spine" d="M8 8L28 28 M6 19L19 6 M11 23L23 11 M16 27L27 16 M23 30L30 23"/>
    </defs>
    <g stroke-linecap="round" stroke-linejoin="round" fill="none">
      <use href="#spine" stroke="#272723" stroke-width="4.1"/>
      <use href="#spine" stroke="#999b97" stroke-width="2.4"/>
      <use href="#spine" stroke="#f3f1de" stroke-width=".95" transform="translate(-.4 -.45)"/>
      <path d="M1 2Q7 -1 15 3L3 15Q0 10 1 2Z" fill="url(#bone)" stroke="#242421" stroke-width="1.4"/>
      <circle cx="5.7" cy="5.5" r="2.15" fill="#292a27" stroke="#eeefdc" stroke-width=".7"/>
      <circle cx="5" cy="4.8" r=".6" fill="white"/>
    </g>
  </svg>`;
  root.setProperty('--cur', `url("data:image/svg+xml,${encodeURIComponent(fish)}") ${Math.round(k)} ${Math.round(2*k)},`);
}

/** 读清单、按钮字表，装上缩放和按钮换图。进游戏前调一次 */
/**
 * 素材服务晚起（比如刚重启服务端，网页先开了）时清单取不到：每 2 秒再取一次，取到就重新载入页面换上皮肤。
 * 窗口、登录页、战斗石板都是按图的尺寸建好的，只换样式会摆歪，所以整页重载。
 * 只在还没进游戏（登录、选人物、建角色）时重载；已经在游戏里就等回到登录页再载，不把人踢下线。
 */
function retrySkin() {
  const inGame = () => !!document.querySelector('#hudLayer:not([hidden])');
  const timer = setInterval(async () => {
    const ok = await fetch('/api/ui/manifest.json').then((r) => (r.ok ? r.json() : null)).then((j) => !!j && Object.keys(j).length > 0).catch(() => false);
    if (!ok || inGame()) return;
    clearInterval(timer);
    location.reload();
  }, 2000);
}

export async function loadSkin() {
  setScale();
  addEventListener('resize', setScale);
  matchMedia('(pointer: coarse)').addEventListener('change', setScale);
  // 整页不该滚动（游戏画面都是 fixed 摆的）：窗口里的列表滚到选中项、输入框聚焦时，浏览器会顺带把整页滚走，
  // 画面就整体偏了（手机上测到偏 172 像素，12-17）。没在打字时一滚就拉回；收起键盘（输入框失焦）时也拉回。
  // 正在打字时不拉：手机弹键盘时要靠滚动把输入框露出来
  const typing = () => { const t = document.activeElement as HTMLElement | null; return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable); };
  const home = () => { if ((scrollX || scrollY) && !typing()) scrollTo(0, 0); };
  addEventListener('scroll', home, { passive: true });
  addEventListener('focusout', () => setTimeout(home, 50));
  const [m, l] = await Promise.all([
    fetch('/api/ui/manifest.json').then((r) => r.json()).catch(() => ({})),
    fetch('/api/ui/game/labels.json').then((r) => r.json()).catch(() => ({ btn: {}, title: {} })),
  ]);
  MAN = m; LABELS = l;
  const version = document.getElementById('loginVersion');
  if (version && !version.querySelector('[data-hd]')) {
    const hd = !!l.btn?.['关闭'] && !l.original;
    const status = document.createElement('span');
    status.dataset.hd = String(hd);
    status.textContent = hd ? (l.uiOnly ? ' · 界面高清，地图需完整 ZIP' : ' · 高清已加载') : ' · 未识别高清包 · ';
    if (!hd) {
      const link = document.createElement('a');
      link.href = 'https://github.com/ttjing218/opensa-hd-pack/releases/download/v8.0.40/OpenSA-HD-8.0.40.zip';
      link.textContent = '下载高清包';
      link.title = '将 ZIP 放在游戏启动脚本旁，不用解压，刷新页面即可';
      link.style.pointerEvents = 'auto';
      link.style.color = 'inherit';
      const retry = document.createElement('a');
      retry.href = location.href;
      retry.textContent = '重新检测';
      retry.style.pointerEvents = 'auto';
      retry.style.color = 'inherit';
      retry.onclick = (event) => { event.preventDefault(); location.reload(); };
      status.append(retry, ' · ', link);
    }
    version.append(status);
  }
  if (!l.original) fixWindIcons(MAN);
  document.documentElement.classList.toggle('original-ui', !!l.original);
  document.documentElement.classList.toggle('original-only', !!l.uiOnly || (!!l.original && !l.hdGraphics));
  // 素材服务没有 /api/ui（老板那套素材服务还是旧进程时就是 404）：不开皮肤样式，界面退回原来的深色简版，
  // 不然窗框图取不到，只剩一大圈米色边框（skin.css 里的窗口规则都挂在 html.skin 下）
  document.documentElement.classList.toggle('skin', Object.keys(MAN).length > 0);
  if (!Object.keys(MAN).length) retrySkin();
  // 预载按钮图，免得第一次打开窗口时闪
  for (const v of Object.values(LABELS.btn)) new Image().src = `/api/ui/game/${v.file}`;
  // 血量、坐标、特效每次变化都可能触发观察器。只处理改字的控件和新插入的子树。
  const obs = new MutationObserver((records) => {
    for (const r of records) {
      const node = r.target instanceof Element ? r.target : r.target.parentElement;
      const owner = node?.closest<HTMLElement>(SKIN_SEL);
      if (owner) changed.add(owner);
      for (const added of r.addedNodes) if (added instanceof HTMLElement) collect(added);
    }
    schedule();
  });
  obs.observe(document.body, { childList: true, subtree: true, characterData: true, attributeFilter: ['data-title'] });
  collect(document.body);
  schedule();
}

/** 按钮上的字 -> 查表用的键：去掉“(I)”这类快捷键提示、“+3”这类数字尾巴和空白 */
export function labelKey(t: string): string {
  return t.replace(/[(（][A-Za-z0-9/]+[)）]/g, '').replace(/\s*\+\d+$/, '').replace(/\s+/g, '').trim();
}
export const hasLabel = (t: string) => !!LABELS.btn[labelKey(t)];

/** 这些地方的 .title 是窗口标题，换成木牌图 */
const TITLE_SEL = '[data-title], .panel .title, .sk-win .title, #dialog .title, #shop .title, #petSkillShop .title, #trade .title, #battleResult > b, #battle .submenu .title';
const BUTTON_SEL = 'button:not(.sk-ib):not(.noskin)';
const SKIN_SEL = BUTTON_SEL + ', ' + TITLE_SEL;
const changed = new Set<HTMLElement>();
function collect(root: HTMLElement) {
  if (root.matches(SKIN_SEL)) changed.add(root);
  if (root.childElementCount) for (const el of root.querySelectorAll<HTMLElement>(SKIN_SEL)) changed.add(el);
}

let pending = false;
function schedule() {
  if (pending || !changed.size) return;
  pending = true;
  requestAnimationFrame(() => {
    pending = false;
    for (const el of changed) {
      if (!el.isConnected) continue;
      if (el instanceof HTMLButtonElement && el.matches(BUTTON_SEL)) skinButton(el);
      if (el.matches(TITLE_SEL)) skinTitle(el);
    }
    changed.clear();
  });
}

function skinButton(b: HTMLButtonElement) {
  const raw = b.textContent ?? '';
  const k = labelKey(raw);
  if (b.dataset.skKey === k) return;
  b.dataset.skKey = k;
  // 带 sk-forceplain 的按钮不换字图，用空白石钮 + 普通字（12-18：追踪条「任务」要跟「前往」一个样子）
  const lab = b.classList.contains('sk-forceplain') ? undefined : LABELS.btn[k];
  b.classList.remove('sk-lbl', 'sk-plain');
  if (lab) {
    b.classList.add('sk-lbl');
    b.style.setProperty('--img', `url(/api/ui/game/${lab.file})`);
    b.style.setProperty('--w', String(lab.w));
    b.style.setProperty('--h', String(lab.h));
    if (!b.title || b.dataset.skTitle) { b.title = raw.trim() !== k ? raw.trim() : ''; b.dataset.skTitle = '1'; }
  } else {
    b.classList.add('sk-plain');
    if (k && !/^[\d\s+\-−＋×/.]+$/.test(k)) missing.add(k);
  }
}

function skinTitle(t: HTMLElement) {
  const k = labelKey(t.dataset.title ?? t.textContent ?? '');
  if (t.dataset.skKey === k) return;
  t.dataset.skKey = k;
  const lab = LABELS.title[k];
  t.classList.toggle('sk-title', !!lab);
  t.classList.toggle('sk-title-plain', !lab);
  if (lab) {
    t.style.setProperty('--img', `url(/api/ui/game/${lab.file})`);
    t.style.setProperty('--w', String(lab.w));
    t.style.setProperty('--h', String(lab.h));
  } else if (k) missing.add('标题:' + k);
}

/** bar：底部菜单那一排，按 setScale 算的 --bar-l（左边）、--bar-k（缩放）摆，贴画面底 */
export type Anchor = 'tl' | 'tr' | 'bc' | 'c' | 'abs' | 'bar';
/**
 * 按原版坐标摆一张图。ax, ay 是原版的“画图锚点”（StockDispBuffer 的 x, y，720×480 里的坐标），图片左上角 = 锚点 + 偏移。
 * anchor 决定窗口变宽变高时跟哪边走：tl 左上、tr 右上（右边那组界面）、bc 底边居中（底部菜单）、c 正中、abs 相对父元素。
 */
export function place(el: HTMLElement, g: number, ax: number, ay: number, anchor: Anchor = 'tl') {
  const m = meta(g) ?? { w: 0, h: 0, ox: 0, oy: 0 };
  const x = ax + m.ox, y = ay + m.oy;
  const s = el.style;
  s.position = anchor === 'abs' ? 'absolute' : 'fixed';
  s.width = `calc(var(--u) * ${m.w})`; s.height = `calc(var(--u) * ${m.h})`;
  if (anchor === 'bar') {
    s.width = `calc(var(--u) * var(--bar-k) * ${m.w})`; s.height = `calc(var(--u) * var(--bar-k) * ${m.h})`;
    // --bsx/--bsy：窄屏拆两排时下排那几个往左挪、往上抬一排（skin.css html.bar2 .bar-r2）
    s.left = `calc(var(--u) * (var(--bar-l) + var(--bar-k) * (${x - 40} - var(--bsx, 0))))`; s.bottom = `calc(var(--u) * var(--bar-k) * (${480 - y - m.h} + var(--bsy, 0)))`;
    return el;
  }
  if (anchor === 'tl' || anchor === 'abs') { s.left = `calc(var(--u) * ${x})`; s.top = `calc(var(--u) * ${y})`; }
  else if (anchor === 'tr') { s.right = `calc(var(--u) * ${720 - x - m.w})`; s.top = `calc(var(--u) * ${y})`; }
  else if (anchor === 'bc') { s.left = `calc(50% + var(--u) * ${x - 360})`; s.bottom = `calc(var(--u) * ${480 - y - m.h})`; }
  else { s.left = `calc(50% + var(--u) * ${x - 360})`; s.top = `calc(50% + var(--u) * ${y - 240})`; }
  return el;
}

/** 一张界面图（img），按原版坐标摆好 */
export function pic(g: number, ax: number, ay: number, anchor: Anchor = 'tl', cls = 'sk-pic'): HTMLImageElement {
  const im = document.createElement('img');
  im.className = cls;
  im.src = uiUrl(g);
  im.draggable = false;
  im.alt = '';
  return place(im, g, ax, ay, anchor) as HTMLImageElement;
}

/** 底部一行说明（原版 ShowBottomLineString：鼠标指着按钮时在画面最下面写一句说明） */
let bottomLine: HTMLDivElement | null = null;
export function showBottomLine(t: string) {
  if (!bottomLine) { bottomLine = document.createElement('div'); bottomLine.id = 'bottomLine'; document.body.appendChild(bottomLine); }
  bottomLine.textContent = t;
  bottomLine.hidden = !t;
}

// iOS 上悬停换图和提示可能吞掉合成 click。轻点松手时直接触发按钮，取消随后的合成点击。
export function touchTap(button: HTMLButtonElement) {
  let start: Touch | undefined;
  button.addEventListener('touchstart', e => {
    start = e.touches.length === 1 ? e.touches[0] : undefined;
  }, { passive: true });
  button.addEventListener('touchcancel', () => { start = undefined; });
  button.addEventListener('touchend', e => {
    const from = start, to = e.changedTouches[0];
    start = undefined;
    if (!e.cancelable) return;
    e.preventDefault();
    if (!from || e.touches.length || !to || from.identifier !== to.identifier) return;
    if (Math.hypot(from.clientX - to.clientX, from.clientY - to.clientY) <= 14) button.click();
  }, { passive: false });
}

/**
 * 图片按钮：平时 up 图，按下 down 图（原版 StockDispBuffer 第 5 个参数 2 = 可点，按下换成“_ON”那张），鼠标指着变亮并在底部写说明。
 * label 是按钮的意思（简体），留在按钮里给自动化脚本和读屏用，看不见。
 */
export function imgButton(up: number, down: number | null, ax: number, ay: number, anchor: Anchor, label: string, tip: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.className = 'sk-ib';
  b.type = 'button';
  const span = document.createElement('span'); span.textContent = label; b.appendChild(span);
  if (up >= 99100 && document.documentElement.classList.contains('original-ui')) {
    b.dataset.originalLabel = label;
  }
  // 按下的图和平时的图偏移不一定一样（原版两张图各有自己的偏移），换图时按那张图自己的偏移重新摆
  const setImg = (g: number) => {
    b.style.setProperty('--img', b.dataset.originalLabel ? 'url(/api/ui/game/blank_btn.png)' : `url(${uiUrl(g)})`);
    place(b, g, ax, ay, anchor);
  };
  setImg(up);
  if (down != null && !b.dataset.originalLabel) new Image().src = uiUrl(down);
  b.setAttribute('aria-label', label);
  b.onpointerdown = () => {
    if (b.getAttribute('aria-disabled') === 'true') return;
    if (down != null) setImg(down);
    b.classList.add('down');
  };
  const release = () => { setImg(up); b.classList.remove('down'); };
  b.onpointerup = b.onpointercancel = release;
  b.onpointerleave = () => { release(); showBottomLine(''); };
  b.onpointerenter = e => { if (e.pointerType !== 'touch') showBottomLine(tip); };
  b.onclick = (e) => { e.stopPropagation(); onClick(); };
  (b as HTMLButtonElement & { setOn: (on: boolean) => void }).setOn = (on: boolean) => { b.dataset.on = on ? '1' : ''; b.setAttribute('aria-pressed', String(on)); };
  return b;
}
export type ImgButton = HTMLButtonElement & { setOn: (on: boolean) => void };

/** 左边、右边各一个“窗口槽”：原版同一边一次只开一个窗口（开状态就关宠物），这里照做 */
const slots: Record<string, { el: HTMLElement; close: () => void } | null> = { left: null, right: null };
export function claimSlot(side: 'left' | 'right', el: HTMLElement, close: () => void) {
  const cur = slots[side];
  if (cur && cur.el !== el && !cur.el.hidden) cur.close();
  slots[side] = { el, close };
  // 手机竖屏（12-17）：左右两个窗口（各 272 宽）并排放不下、会叠在一起，开一边就把另一边关掉
  // 任务窗和背包之间还要放队友牌。
  const questBag = slots.left?.el.id === 'quests' && slots.right?.el.id === 'inventory';
  if (LW < 560 || (questBag && innerWidth < 720)) {
    const other = slots[side === 'left' ? 'right' : 'left'];
    if (other && other.el !== el && !other.el.hidden) other.close();
  }
}
