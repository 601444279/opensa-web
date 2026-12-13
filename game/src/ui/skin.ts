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
  U = Math.max(1, Math.min(innerWidth / 720, innerHeight / 480));
  LW = innerWidth / U; LH = innerHeight / U;
  document.documentElement.style.setProperty('--u', `${U}px`);
  // 最底下一排（老板 12-10）：左边聊天输入框、右边底部菜单木条 26012，底边都贴画面底、不留空。
  // 输入框宽 150~220；放不下就把菜单整条等比缩一点（最多到 0.75），输入框照旧 24 高，这一排就比菜单高一点。
  // 菜单能居中就居中（原版锚点 (320,468)），挡到输入框就往右挪
  const cw0 = Math.min(220, Math.max(150, LW - 652));
  const bk = Math.min(1, Math.max(0.75, (LW - 12 - cw0) / 640));
  const cw = Math.min(cw0, LW - 12 - 640 * bk);
  const bl = Math.max((LW - 640 * bk) / 2, 8 + cw);
  const root = document.documentElement.style;
  root.setProperty('--chat-w', String(cw)); root.setProperty('--bar-k', String(bk)); root.setProperty('--bar-l', String(bl));
  // 鼠标指针：原版鱼骨头（25000）。CSS 指针图不能缩放，按画面倍数挑 32/48/64 那张；热点在骨头尖（1 倍图的 2.5,0.5）。
  // 图取不到时浏览器自动退回后面的普通指针
  // 12-11 老板嫌大：整体降一档（原来 1.25 倍起用 48、1.75 倍起用 64）
  const k = U >= 2.5 ? 2 : U >= 1.75 ? 1.5 : 1;
  document.documentElement.style.setProperty('--cur', `url(/api/ui/game/cursor-${32 * k}.png) ${Math.round(2.5 * k)} ${Math.round(0.5 * k)},`);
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
  const [m, l] = await Promise.all([
    fetch('/api/ui/manifest.json').then((r) => r.json()).catch(() => ({})),
    fetch('/api/ui/game/labels.json').then((r) => r.json()).catch(() => ({ btn: {}, title: {} })),
  ]);
  MAN = m; LABELS = l;
  // 素材服务没有 /api/ui（老板那套素材服务还是旧进程时就是 404）：不开皮肤样式，界面退回原来的深色简版，
  // 不然窗框图取不到，只剩一大圈米色边框（skin.css 里的窗口规则都挂在 html.skin 下）
  document.documentElement.classList.toggle('skin', Object.keys(MAN).length > 0);
  if (!Object.keys(MAN).length) retrySkin();
  // 预载按钮图，免得第一次打开窗口时闪
  for (const v of Object.values(LABELS.btn)) new Image().src = `/api/ui/game/${v.file}`;
  const obs = new MutationObserver(() => schedule());
  obs.observe(document.body, { childList: true, subtree: true, characterData: true });
  schedule();
}

/** 按钮上的字 -> 查表用的键：去掉“(I)”这类快捷键提示、“+3”这类数字尾巴和空白 */
export function labelKey(t: string): string {
  return t.replace(/[(（][A-Za-z0-9/]+[)）]/g, '').replace(/\s*\+\d+$/, '').replace(/\s+/g, '').trim();
}
export const hasLabel = (t: string) => !!LABELS.btn[labelKey(t)];

/** 这些地方的 .title 是窗口标题，换成木牌图 */
const TITLE_SEL = '[data-title], .panel .title, .sk-win .title, #dialog .title, #shop .title, #petSkillShop .title, #trade .title, #battleResult > b, #battle .submenu .title';
let pending = false;
function schedule() {
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => { pending = false; skinAll(); });
}

function skinAll() {
  for (const b of document.querySelectorAll<HTMLButtonElement>('button:not(.sk-ib):not(.noskin)')) skinButton(b);
  for (const t of document.querySelectorAll<HTMLElement>(TITLE_SEL)) skinTitle(t);
}

function skinButton(b: HTMLButtonElement) {
  const raw = b.textContent ?? '';
  const k = labelKey(raw);
  if (b.dataset.skKey === k) return;
  b.dataset.skKey = k;
  const lab = LABELS.btn[k];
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
    s.left = `calc(var(--u) * (var(--bar-l) + var(--bar-k) * ${x - 40}))`; s.bottom = `calc(var(--u) * var(--bar-k) * ${480 - y - m.h})`;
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

/**
 * 图片按钮：平时 up 图，按下 down 图（原版 StockDispBuffer 第 5 个参数 2 = 可点，按下换成“_ON”那张），鼠标指着变亮并在底部写说明。
 * label 是按钮的意思（简体），留在按钮里给自动化脚本和读屏用，看不见。
 */
export function imgButton(up: number, down: number | null, ax: number, ay: number, anchor: Anchor, label: string, tip: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.className = 'sk-ib';
  b.type = 'button';
  const span = document.createElement('span'); span.textContent = label; b.appendChild(span);
  // 按下的图和平时的图偏移不一定一样（原版两张图各有自己的偏移），换图时按那张图自己的偏移重新摆
  const setImg = (g: number) => { b.style.setProperty('--img', `url(${uiUrl(g)})`); place(b, g, ax, ay, anchor); };
  setImg(up);
  if (down != null) new Image().src = uiUrl(down);
  b.setAttribute('aria-label', label);
  b.onpointerdown = () => { if (down != null) setImg(down); b.classList.add('down'); };
  const release = () => { setImg(b.dataset.on === '1' && down != null ? down : up); b.classList.remove('down'); };
  b.onpointerup = release;
  b.onpointerleave = () => { release(); showBottomLine(''); };
  b.onpointerenter = () => showBottomLine(tip);
  b.onclick = (e) => { e.stopPropagation(); onClick(); };
  (b as HTMLButtonElement & { setOn: (on: boolean) => void }).setOn = (on: boolean) => { b.dataset.on = on ? '1' : ''; setImg(on && down != null ? down : up); };
  return b;
}
export type ImgButton = HTMLButtonElement & { setOn: (on: boolean) => void };

/** 左边、右边各一个“窗口槽”：原版同一边一次只开一个窗口（开状态就关宠物），这里照做 */
const slots: Record<string, { el: HTMLElement; close: () => void } | null> = { left: null, right: null };
export function claimSlot(side: 'left' | 'right', el: HTMLElement, close: () => void) {
  const cur = slots[side];
  if (cur && cur.el !== el && !cur.el.hidden) cur.close();
  slots[side] = { el, close };
}
