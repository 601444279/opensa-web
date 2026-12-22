// 小地图（右上角）和整张地图（按 Tab）。
// 小地图：周围的地形（按地表和物件真实图素离线算出的柔和手绘配色，来源 tools/map_tile_colors.py → data/tile_colors.json），
// 自己（黄点）、NPC（白点）、别的玩家（蓝点）、传送点（青色方块），带路的目标（红圈）。
// 任务追踪的目标是一闪一闪的红点；目标在别的图时，闪的是这张图上该走的那扇门（整张地图上也一样）。
// 整张地图：默认缩放到整张图放得下，支持滚轮缩放与鼠标拖动；标出村子、庄园、洞窟等入口与地名，
// 点地名图标一键带路走到入口，点空地照旧走到那一格；顶上带地名搜索框，可跨地图一键导航；再按 Tab 或 Esc 关掉。
// 画法和游戏画面一样是斜 45° 的菱形格子：x 往右上、y 往右下（原版 map.cpp camMapToGamen，原版地图窗 directdraw.cpp DrawAutoMapping 也是这个朝向），
// 这样人物在画面上往哪走，小地图上的点就往哪走。（12-09 前画成了 x 往右下、y 往左下，整张转了 90°）
import TILE_COLORS_RAW from '../data/tile_colors.json' with { type: 'json' };
import { skillMaster } from './quest_handbook.ts';
import { plazas } from './plazas.ts';
import { crowd } from './crowd.ts';
import type { World } from '../world/world.ts';
import { claimSlot, imgButton, meta } from './skin.ts';

type Info = NonNullable<ReturnType<World['miniInfo']>>;
type LandmarkKind = 'village' | 'cave' | 'other';
interface Landmark {
  name: string;        // 去掉层号后的显示名
  rawName: string;     // 原地图名
  kind: LandmarkKind;
  x: number;           // 本图上的入口格坐标
  y: number;
  toFloor: number;     // 传送到达的地图号
  toX: number;
  toY: number;
}
/** 露天 NPC 地标：[地图, 名字, x, y] */
const NPC_MARKS: [number, string, number, number][] = [
  [skillMaster.floor, skillMaster.who, skillMaster.x, skillMaster.y],
  [1000, '每日签到员', 110, 28],
  [1000, '神社交换所', 62, 92],
  [32021, '精灵王的使者', 35, 13],
];
interface HitTarget {
  lm: Landmark;
  px: number;
  py: number;
  r: number;
  box?: { x: number; y: number; w: number; h: number };
}
interface SearchItem {
  label: string;
  sub: string;
  floor: number;
  x: number;
  y: number;
  kind: LandmarkKind;
  local: boolean;
}

const TILE_COLORS: Record<string, number> = TILE_COLORS_RAW;
const C = {
  ground: '#c5b289',
  wall: '#2d2822',
  warp: '#3fd6e0',
  npc: '#ffffff',
  player: '#69a7ff',
  self: '#ffd84a',
  goal: '#ff4a3a',
};

/** 去掉地图名末尾的层号（如“阿布的洞窟地下１楼”→“阿布的洞窟”、“香普尔山山洞第一层”→“香普尔山山洞”）；若去完为空则保留原名 */
function cleanPlaceName(raw: string): string {
  const s = raw.trim();
  const stripped = s
    .replace(/(?:地下|地上|第)?[0-9０-９一二三四五六七八九十百]+[楼層层Ff]+$/, '')
    .replace(/[Bb][0-9０-９]+$/, '')
    .trim();
  return stripped || s;
}

/** 根据地名和目标地图号判断地标级别：村子/庄园/大陆大地图出口（整百号） > 洞窟/通道/矿坑 > 房屋/商店等 */
function classifyLandmark(name: string, toFloor: number): LandmarkKind {
  if (toFloor > 0 && toFloor < 1000 && toFloor % 100 === 0) return 'village';
  if (/(村|庄园|莊園|城|镇|鎮)$/.test(name)) return 'village';
  if (/(洞|窟|坑|通道|通路|基地|矿|礦|塔|巢穴|回廊|山岭|山嶺|山寨|海底|祠|战场|戰場|道路|遗迹|遺跡|火山|神殿|迷宫|迷宮)/.test(name)) {
    return 'cave';
  }
  return 'other';
}

const KIND_ORDER: Record<LandmarkKind, number> = { village: 0, cave: 1, other: 2 };

/** 按地表与物件图号算出单个格子的柔和手绘 RGB（与 tools/map_tile_colors.py 保持一致） */
function cellRgb(tileNo: number, objNo: number, open: boolean): number {
  const tc = tileNo ? TILE_COLORS[tileNo] : undefined;
  const oc = objNo ? TILE_COLORS[objNo] : undefined;
  if (tc !== undefined && oc !== undefined) {
    const tr = (tc >> 16) & 255, tg = (tc >> 8) & 255, tb = tc & 255;
    const or_ = (oc >> 16) & 255, og = (oc >> 8) & 255, ob = oc & 255;
    return (Math.round((tr * 0.35 + or_ * 0.65) * 0.86) << 16)
      | (Math.round((tg * 0.35 + og * 0.65) * 0.86) << 8)
      | Math.round((tb * 0.35 + ob * 0.65) * 0.86);
  }
  return tc ?? oc ?? (open ? 0xc5b289 : 0x2d2822);
}

export class MiniMap {
  private world: World;
  private mini: HTMLCanvasElement;
  private wrap: HTMLDivElement;
  private title: HTMLDivElement;
  private big: HTMLDivElement;
  private bigCanvas: HTMLCanvasElement;
  private bigNote: HTMLDivElement;
  private searchInput: HTMLInputElement;
  private searchList: HTMLDivElement;
  private searchResults: SearchItem[] = [];
  private searchActive = -1;

  private terrain: HTMLCanvasElement | null = null;   // 整张图一格一像素（地貌彩色），换图时重画一次并缓存
  private terrainFloor = -1;
  private terrainTiles: number[] | null = null;
  private terrainObjs: number[] | null = null;
  private terrainBg = '#181511';                       // 画布背景色（取地图四角边缘主色略压暗，海岛图自然无缝）

  // 整张图的视图状态：zoom=1 时刚好放下全貌；支持滚轮缩放与鼠标拖动
  private bigView = { s: 1, ox: 0, oy: 0 };
  private zoom = 1;
  private panX = 0;
  private panY = 0;
  private viewFloor = -1;
  private dragging = false;
  private dragMoved = false;
  private dragStart = { x: 0, y: 0, panX: 0, panY: 0 };

  // 当前地图的入口地标缓存与命中区
  private lmFloor = -1;
  private lmCrowd = false;
  private lmWarpsRef: number[][] | null = null;
  private landmarks: Landmark[] = [];
  private hitTargets: HitTarget[] = [];
  private hoverLm: Landmark | null = null;

  /** 在整张地图上点了某格（空地） */
  onPick: (x: number, y: number) => void = () => {};
  /** 在整张地图点地名或搜索结果一键导航（含跨图） */
  onNavigate: (floor: number, x: number, y: number, label?: string) => void = (floor, x, y, label) => {
    void this.world.navigateTo(floor, x, y, label);
  };

  constructor(host: HTMLElement, world: World) {
    this.world = world;
    const wrap = this.wrap = document.createElement('div');
    wrap.id = 'minimap'; wrap.hidden = true;   // 进了游戏、有地图了才显示
    this.title = document.createElement('div');
    this.title.className = 'mmtitle';
    this.mini = document.createElement('canvas');
    this.mini.width = 176; this.mini.height = 132;
    this.mini.title = '小地图：点一下打开整张地图（Tab）';
    this.mini.onclick = () => this.toggleBig();
    wrap.append(this.title, this.mini);
    host.append(wrap);
    // 手机（12-17）：竖屏时小地图连任务追踪占掉右上一大块、挡人。点标题那行收起成一行字、再点展开，记住选择；
    // 没选过时竖屏（窄屏）默认收起
    const FOLD = 'sa.mmFold';
    let fold: string | null = null;
    try { fold = localStorage.getItem(FOLD); } catch { /* 无痕窗口 */ }
    wrap.classList.toggle('fold', fold === null ? document.documentElement.classList.contains('topstack') : fold === '1');
    this.title.title = '点这一行收起 / 展开小地图';
    this.title.onclick = () => {
      const on = wrap.classList.toggle('fold');
      try { localStorage.setItem(FOLD, on ? '1' : '0'); } catch { /* 同上 */ }
    };

    this.big = document.createElement('div');
    this.big.id = 'bigmap'; this.big.hidden = true;
    this.bigCanvas = document.createElement('canvas');
    this.bigNote = document.createElement('div');
    this.bigNote.className = 'bmnote';

    // 方向 D：整张地图套石框，顶上“地图”木牌，右上角“关闭”；点石框外面也关（M6-2）
    const frame = document.createElement('div'); frame.className = 'sk-win bmframe';
    const title = document.createElement('div'); title.className = 'title'; title.textContent = '地图';
    const close = document.createElement('button'); close.className = 'sk-close'; close.textContent = '关闭';
    close.onclick = () => this.toggleBig();

    // 顶部工具栏：搜索框 + 当前地图与坐标提示
    const bar = document.createElement('div'); bar.className = 'bmbar';
    const searchWrap = document.createElement('div'); searchWrap.className = 'bmsearch';
    this.searchInput = document.createElement('input');
    this.searchInput.type = 'text';
    this.searchInput.placeholder = '搜地名一键导航（如 柯奥、盗贼、加加）…';
    this.searchInput.autocomplete = 'off';
    this.searchList = document.createElement('div');
    this.searchList.className = 'bmsuggest';
    this.searchList.hidden = true;
    searchWrap.append(this.searchInput, this.searchList);
    bar.append(searchWrap, this.bigNote);

    // 画布外包一层，右上角放缩放与复位按钮
    const stage = document.createElement('div'); stage.className = 'bmstage';
    const tools = document.createElement('div'); tools.className = 'bmtools';
    const mkBtn = (txt: string, tip: string, fn: () => void) => {
      const b = document.createElement('button'); b.type = 'button'; b.textContent = txt; b.title = tip;
      b.onclick = (e) => { e.stopPropagation(); fn(); };
      return b;
    };
    tools.append(
      mkBtn('＋', '放大（滚轮上滚）', () => this.zoomBy(1.35)),
      mkBtn('－', '缩小（滚轮下滚）', () => this.zoomBy(1 / 1.35)),
      mkBtn('全貌', '恢复整张地图全貌', () => { this.zoom = 1; this.panX = 0; this.panY = 0; this.drawBig(); }),
    );
    stage.append(this.bigCanvas, tools);

    frame.append(title, close, bar, stage);
    this.big.append(frame);
    this.big.addEventListener('click', (e) => { if (e.target === this.big) this.toggleBig(); });
    host.append(this.big);

    this.bindBigEvents();
    this.bindSearchEvents();

    window.addEventListener('keydown', (e) => {
      const t = e.target as HTMLElement;
      if (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA') return;
      if (e.key === 'Tab') { e.preventDefault(); this.toggleBig(); }
    });
    setInterval(() => { this.draw(); this.drawWin(); }, 250);
    window.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && e.code === 'KeyM') { e.preventDefault(); this.toggleWin(); } });
  }

  private canvasCoords(e: MouseEvent) {
    const r = this.bigCanvas.getBoundingClientRect();
    return {
      px: (e.clientX - r.left) * (this.bigCanvas.width / Math.max(1, r.width)),
      py: (e.clientY - r.top) * (this.bigCanvas.height / Math.max(1, r.height)),
    };
  }

  private bindBigEvents() {
    this.bigCanvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      const { px, py } = this.canvasCoords(e);
      const factor = e.deltaY < 0 ? 1.2 : 1 / 1.2;
      this.zoomBy(factor, px, py);
    }, { passive: false });

    this.bigCanvas.addEventListener('mousedown', (e) => {
      if (e.button !== 0) return;
      this.dragging = true;
      this.dragMoved = false;
      this.dragStart = { x: e.clientX, y: e.clientY, panX: this.panX, panY: this.panY };
      this.bigCanvas.classList.add('grabbing');
    });

    window.addEventListener('mousemove', (e) => {
      if (!this.dragging) return;
      const dx = e.clientX - this.dragStart.x;
      const dy = e.clientY - this.dragStart.y;
      if (Math.hypot(dx, dy) > 4) this.dragMoved = true;
      if (this.dragMoved) {
        const r = this.bigCanvas.getBoundingClientRect();
        const kx = this.bigCanvas.width / Math.max(1, r.width);
        const ky = this.bigCanvas.height / Math.max(1, r.height);
        this.panX = this.dragStart.panX + dx * kx;
        this.panY = this.dragStart.panY + dy * ky;
        this.drawBig();
      }
    });

    window.addEventListener('mouseup', () => {
      if (!this.dragging) return;
      this.dragging = false;
      this.bigCanvas.classList.remove('grabbing');
    });

    this.bigCanvas.addEventListener('mousemove', (e) => {
      if (this.dragging && this.dragMoved) return;
      const { px, py } = this.canvasCoords(e);
      const hit = this.hitTestLandmark(px, py);
      const prev = this.hoverLm;
      this.hoverLm = hit;
      this.bigCanvas.style.cursor = hit ? 'pointer' : 'grab';
      const i = this.world.miniInfo();
      if (hit) {
        this.bigNote.textContent = `点击一键前往：${hit.name}（入口 ${hit.x},${hit.y}）`;
      } else {
        const t = this.screenToTile(px, py);
        this.bigNote.textContent = `${this.world.floorName(i?.floor ?? 0)}　${t ? `坐标 ${t.x},${t.y}` : ''}　点地名或空地前往 · 滚轮缩放 · 拖动平移`;
      }
      if (prev !== hit) this.drawBig();
    });

    this.bigCanvas.addEventListener('mouseleave', () => {
      if (this.hoverLm) { this.hoverLm = null; this.drawBig(); }
    });

    this.bigCanvas.addEventListener('click', (e) => {
      if (this.dragMoved) { this.dragMoved = false; return; }
      this.searchList.hidden = true;
      const { px, py } = this.canvasCoords(e);
      const hit = this.hitTestLandmark(px, py);
      const i = this.world.miniInfo();
      if (hit && i) {
        this.onNavigate(i.floor, hit.x, hit.y, hit.name);
        this.toggleBig();
        return;
      }
      const t = this.screenToTile(px, py);
      if (t) this.onPick(t.x, t.y);
    });
  }

  private bindSearchEvents() {
    this.searchInput.addEventListener('focus', () => {
      void this.world.loadFloors().then(() => this.updateSearch());
    });
    this.searchInput.addEventListener('input', () => this.updateSearch());
    this.searchInput.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        if (this.searchInput.value) { this.searchInput.value = ''; this.updateSearch(); }
        else { this.searchList.hidden = true; this.searchInput.blur(); }
        return;
      }
      if (this.searchList.hidden || !this.searchResults.length) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        this.searchActive = (this.searchActive + 1) % this.searchResults.length;
        this.renderSearchList();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        this.searchActive = (this.searchActive - 1 + this.searchResults.length) % this.searchResults.length;
        this.renderSearchList();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const pick = this.searchResults[Math.max(0, this.searchActive)];
        if (pick) this.pickSearchItem(pick);
      }
    });
    document.addEventListener('click', (e) => {
      if (!this.searchList.hidden && !this.searchInput.parentElement?.contains(e.target as Node)) {
        this.searchList.hidden = true;
      }
    });
  }

  private zoomBy(factor: number, anchorX?: number, anchorY?: number) {
    const i = this.world.miniInfo();
    if (!i) return;
    const W = this.bigCanvas.width, H = this.bigCanvas.height;
    const oldZoom = this.zoom;
    const nextZoom = Math.max(0.8, Math.min(12, oldZoom * factor));
    if (Math.abs(nextZoom - oldZoom) < 1e-4) return;
    const ax = anchorX ?? W / 2;
    const ay = anchorY ?? H / 2;
    const ratio = nextZoom / oldZoom;
    // 以 (ax, ay) 为缩放中心保持画面不跳动
    this.panX = (ax - W / 2) * (1 - ratio) + this.panX * ratio;
    this.panY = (ay - H / 2) * (1 - ratio) + this.panY * ratio;
    this.zoom = nextZoom;
    this.drawBig();
  }

  private hitTestLandmark(px: number, py: number): Landmark | null {
    // 相邻 NPC 的点击半径会重叠，文字优先，图标按最近的中心选取。
    let near: Landmark | null = null, best = Infinity;
    for (let k = this.hitTargets.length - 1; k >= 0; k--) {
      const h = this.hitTargets[k];
      if (h.box && px >= h.box.x && px <= h.box.x + h.box.w && py >= h.box.y && py <= h.box.y + h.box.h) return h.lm;
      const d = Math.hypot(px - h.px, py - h.py);
      if (d <= h.r + 5 && d < best) { near = h.lm; best = d; }
    }
    return near;
  }

  get bigOpen() { return !this.big.hidden; }
  /** 小地图下面挂一块（任务追踪条） */
  attach(el: HTMLElement) { this.wrap.append(el); }

  // ── 原版地图窗（底部“地圖”、Ctrl+M）：menu.cpp mapWndNo 0，MakeWindowDisp(388, 4, 248, 240)，底图 26081。
  //    左上写地图名 (22,31)；中间是以自己为中心 54×54 格的小地图（directdraw.cpp DrawAutoMapping：从 (18,118) 起，
  //    x 加 1 往右 2 往上 1、y 加 1 往右 2 往下 1，自己在正中一闪一闪）；下面黄字“东 x”“南 y”(61,186)、(134,186)；最下面關閉钮。
  private win: HTMLDivElement | null = null;
  private winCanvas: HTMLCanvasElement | null = null;
  private winName: HTMLSpanElement | null = null;
  private winX: HTMLSpanElement | null = null;
  private winY: HTMLSpanElement | null = null;
  onWinChange: (open: boolean) => void = () => {};
  get winOpen() { return !!this.win && !this.win.hidden; }
  toggleWin() {
    if (!this.win) this.buildWin();
    const w = this.win!;
    if (w.hidden) { claimSlot('right', w, () => this.closeWin()); w.hidden = false; this.drawWin(); this.onWinChange(true); }
    else this.closeWin();
  }
  closeWin() { if (!this.win || this.win.hidden) return; this.win.hidden = true; this.onWinChange(false); }
  private buildWin() {
    const w = this.win = document.createElement('div');
    w.id = 'mapWin'; w.className = 'panel sk-full sk-right'; w.hidden = true;
    const at = <T extends HTMLElement>(e: T, x: number, y: number, wd?: number, h?: number) => {
      e.style.position = 'absolute'; e.style.left = `calc(var(--u) * ${x})`; e.style.top = `calc(var(--u) * ${y})`;
      if (wd != null) e.style.width = `calc(var(--u) * ${wd})`;
      if (h != null) e.style.height = `calc(var(--u) * ${h})`;
      return e;
    };
    const c = this.winCanvas = document.createElement('canvas');
    c.width = 248 * 3; c.height = 240 * 3;
    at(c, 0, 0, 248, 240); c.style.pointerEvents = 'none';
    const sv = (x: number, y: number, wd: number, cls = '') => { const t = at(document.createElement('span'), x, y, wd); t.className = `sv ${cls}`; t.style.textAlign = 'left'; return t; };
    this.winName = sv(22, 31, 200);
    this.winX = sv(61, 186, 60, 'yel'); this.winY = sv(134, 186, 60, 'yel');
    const m = meta(26042) ?? { ox: -40, oy: -8 };
    const close = imgButton(26042, null, 124 - 40 - m.ox, 214 - m.oy, 'abs', '关闭', '关闭地图窗', () => this.closeWin());
    w.append(c, this.winName, this.winX, this.winY, close);
    document.body.append(w);
  }
  private drawWin() {
    if (!this.winOpen) return;
    const i = this.world.miniInfo();
    if (!i || !i.self) return;
    this.winName!.textContent = this.world.floorName(i.floor);
    this.winX!.textContent = `东 ${String(i.self.x).padStart(3)}`;
    this.winY!.textContent = `南 ${String(i.self.y).padStart(3)}`;
    const K = 3, N = 54, g = this.winCanvas!.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, 248 * K, 240 * K);
    const x1 = i.self.x - N / 2, y1 = i.self.y - N / 2;
    // 一格画成半宽 2、半高 1 的小菱形（原版一格是 3 个像素的十字，挨着拼起来）
    const tile = (px: number, py: number, col: string) => {
      g.fillStyle = col; g.beginPath();
      g.moveTo((px - 1) * K, py * K); g.lineTo((px + 1) * K, (py - 1) * K); g.lineTo((px + 3) * K, py * K); g.lineTo((px + 1) * K, (py + 1) * K); g.closePath(); g.fill();
    };
    for (let yy = 0; yy < N; yy++) for (let xx = 0; xx < N; xx++) {
      const x = x1 + xx, y = y1 + yy;
      if (x < 0 || y < 0 || x >= i.w || y >= i.h) continue;
      const idx = y * i.w + x;
      const open = !i.block.length || i.block[idx] === 0;
      const rgb = cellRgb(i.tiles[idx] ?? 0, i.objs[idx] ?? 0, open);
      const r = rgb >> 16, gr = (rgb >> 8) & 255, b = rgb & 255;
      tile(18 + 2 * xx + 2 * yy, 118 - xx + yy, open ? `rgb(${r},${gr},${b})` : `rgba(${r},${gr},${b},.82)`);
    }
    for (const [x, y] of i.warps) {
      const xx = x - x1, yy = y - y1;
      if (xx >= 0 && yy >= 0 && xx < N && yy < N) tile(18 + 2 * xx + 2 * yy, 118 - xx + yy, C.warp);
    }
    // 任务目标（或通往它的门）：红色一闪一闪，跟自己错开闪；在窗外就不画
    if (Math.floor(performance.now() / 300) % 2 === 1) {
      const pts: [number, number][] = i.goal && i.goal.floor === i.floor ? [[i.goal.x, i.goal.y]] : i.goalDoors?.tiles ?? [];
      for (const [x, y] of pts) {
        const xx = x - x1, yy = y - y1;
        if (xx >= 0 && yy >= 0 && xx < N && yy < N) { const px = 18 + 2 * xx + 2 * yy, py = 118 - xx + yy; g.fillStyle = C.goal; g.fillRect((px - 2) * K, (py - 2) * K, 5 * K, 5 * K); }
      }
    }
    // 自己：正中一闪一闪（原版 pcFlush）
    if (Math.floor(performance.now() / 300) % 2 === 0) {
      const px = 18 + 2 * (N / 2) + 2 * (N / 2), py = 118;
      g.fillStyle = '#fff'; g.fillRect((px - 1) * K, (py - 1) * K, 3 * K, 3 * K);
    }
  }

  toggleBig() {
    this.big.hidden = !this.big.hidden;
    if (!this.big.hidden) {
      this.zoom = 1; this.panX = 0; this.panY = 0;
      this.hoverLm = null;
      this.searchList.hidden = true;
      void this.world.loadFloors().then(() => { if (!this.big.hidden) this.drawBig(); });
      this.drawBig();
    } else {
      this.searchList.hidden = true;
      this.searchInput.blur();
    }
  }

  /** 地形图：一格一个像素（按地表与物件色表离线着色，整张图换图时画一次缓存） */
  private ensureTerrain(i: Info) {
    if (this.terrain && this.terrainFloor === i.floor && this.terrainTiles === i.tiles && this.terrainObjs === i.objs) return;
    const c = document.createElement('canvas');
    c.width = i.w; c.height = i.h;
    const g = c.getContext('2d')!;
    const img = g.createImageData(i.w, i.h);
    const data = img.data;
    const total = i.w * i.h;
    for (let k = 0; k < total; k++) {
      const open = !i.block.length || i.block[k] === 0;
      const rgb = cellRgb(i.tiles[k] ?? 0, i.objs[k] ?? 0, open);
      const p = k * 4;
      data[p] = rgb >> 16; data[p + 1] = (rgb >> 8) & 255; data[p + 2] = rgb & 255; data[p + 3] = 255;
    }
    g.putImageData(img, 0, 0);

    // 采样地图边缘四角，算一个略压暗的画布底色：大陆地图四周是海时画布自动无缝铺满海色，洞窟/室内则自然压暗
    const samples: [number, number][] = [
      [0, 0], [i.w - 1, 0], [0, i.h - 1], [i.w - 1, i.h - 1],
      [Math.floor(i.w / 2), 0], [Math.floor(i.w / 2), i.h - 1],
      [0, Math.floor(i.h / 2)], [i.w - 1, Math.floor(i.h / 2)],
    ];
    let sr = 0, sg = 0, sb = 0;
    for (const [sx, sy] of samples) {
      const p = (sy * i.w + sx) * 4;
      sr += data[p]; sg += data[p + 1]; sb += data[p + 2];
    }
    sr = Math.round((sr / samples.length) * 0.82);
    sg = Math.round((sg / samples.length) * 0.82);
    sb = Math.round((sb / samples.length) * 0.84);
    this.terrainBg = `rgb(${sr},${sg},${sb})`;

    this.terrain = c;
    this.terrainFloor = i.floor;
    this.terrainTiles = i.tiles;
    this.terrainObjs = i.objs;
  }

  /** 提取当前地图的入口地标：取无条件传送表中通往别的有名字地图的点，去掉层号并合并相邻格 */
  private getLandmarks(floor: number): Landmark[] {
    const fl = this.world.floorsData();
    if (!fl) return [];
    if (this.lmCrowd === crowd.on && this.lmFloor === floor && this.lmWarpsRef === fl.warps) return this.landmarks;

    const groups = new Map<string, { rawName: string; toFloor: number; pts: [number, number, number, number][] }[]>();
    const MERGE_DIST = 26;

    for (const e of fl.warps) {
      if (e[0] !== floor || e[3] === floor) continue;
      const rawName = (fl.names[String(e[3])] ?? '').trim();
      if (!rawName) continue;
      const name = cleanPlaceName(rawName);
      let clusters = groups.get(name);
      if (!clusters) { clusters = []; groups.set(name, clusters); }
      // 找同一地名下距离 <= MERGE_DIST 的簇合并
      let hit = clusters.find((cl) => cl.pts.some(([px, py]) => Math.hypot(px - e[1], py - e[2]) <= MERGE_DIST));
      if (!hit) {
        hit = { rawName, toFloor: e[3], pts: [] };
        clusters.push(hit);
      }
      hit.pts.push([e[1], e[2], e[4], e[5]]);
    }

    const out: Landmark[] = [];
    for (const [name, clusters] of groups) {
      for (const cl of clusters) {
        let sx = 0, sy = 0;
        for (const [px, py] of cl.pts) { sx += px; sy += py; }
        const cx = sx / cl.pts.length, cy = sy / cl.pts.length;
        // 取离质心最近的实际传送格，确保导航能精准走到入口
        let best = cl.pts[0], bestD = Infinity;
        for (const pt of cl.pts) {
          const d = Math.hypot(pt[0] - cx, pt[1] - cy);
          if (d < bestD) { bestD = d; best = pt; }
        }
        out.push({
          name,
          rawName: cl.rawName,
          kind: classifyLandmark(name, cl.toFloor),
          x: best[0],
          y: best[1],
          toFloor: cl.toFloor,
          toX: best[2],
          toY: best[3],
        });
      }
    }

    // 12-17 老板：交换所在萨村哪里找不到。地图只标建筑入口，单机加的这几个站在露天的 NPC 也标上（坐标同 tools/server_build/official_gifts.py、special_pets.py）
    for (const [f, name, x, y] of NPC_MARKS) {
      if (f === floor) out.push({ name, rawName: name, kind: 'other', x, y, toFloor: floor, toX: x, toY: y });
    }
    out.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.name.localeCompare(b.name, 'zh'));
    this.lmCrowd = crowd.on;
    const plaza = plazas[floor];
    if (this.lmCrowd && plaza) {
      const [x, y] = plaza;
      out.unshift({ name: '集市', rawName: '集市摆摊', kind: 'other', x, y, toFloor: floor, toX: x, toY: y });
    }
    this.lmFloor = floor;
    this.lmWarpsRef = fl.warps;
    this.landmarks = out;
    return out;
  }

  /** 构建搜索候选：本图入口优先，其次全服所有有可达入口的有名字地图（按去层号名字合并，优先入口层） */
  private updateSearch() {
    const q = this.searchInput.value.trim().toLowerCase()
      .replace('霍特村', '霍特尔村').replace('萨伊纳斯', '萨伊那斯');
    const fl = this.world.floorsData();
    const i = this.world.miniInfo();
    if (!q || !fl || !i) {
      this.searchResults = [];
      this.searchActive = -1;
      this.searchList.hidden = true;
      return;
    }

    const items: SearchItem[] = [];
    const seenLocal = new Set<string>();
    const localLms = this.getLandmarks(i.floor);
    for (const lm of localLms) {
      if (lm.name.toLowerCase().includes(q) || lm.rawName.toLowerCase().includes(q)) {
        const key = `${lm.name}@${lm.x},${lm.y}`;
        if (seenLocal.has(key)) continue;
        seenLocal.add(key);
        items.push({
          label: lm.name,
          sub: `本图入口 (${lm.x},${lm.y})`,
          floor: i.floor,
          x: lm.x,
          y: lm.y,
          kind: lm.kind,
          local: true,
        });
      }
    }

    // 跨图地点：从无条件传送表中收集每个目标地图的落点与来源图
    const destInfo = new Map<number, { fromFloor: number; toX: number; toY: number }>();
    for (const e of fl.warps) {
      if (e[0] === e[3]) continue;
      if (!destInfo.has(e[3])) destInfo.set(e[3], { fromFloor: e[0], toX: e[4], toY: e[5] });
    }

    const seenRemote = new Set<string>();
    const localToFloors = new Set(localLms.map((l) => l.toFloor));
    const remoteCandidates: (SearchItem & { score: number })[] = [];

    for (const [toFloor, info] of destInfo) {
      if (toFloor === i.floor || localToFloors.has(toFloor)) continue;
      const rawName = (fl.names[String(toFloor)] ?? '').trim();
      if (!rawName) continue;
      const clean = cleanPlaceName(rawName);
      const lowClean = clean.toLowerCase(), lowRaw = rawName.toLowerCase();
      if (!lowClean.includes(q) && !lowRaw.includes(q)) continue;
      // 同名多层的洞窟去重（优先保留最小地图号，通常是 1 楼入口层）
      if (seenRemote.has(clean)) continue;
      seenRemote.add(clean);
      const fromName = (fl.names[String(info.fromFloor)] ?? '').trim();
      const kind = classifyLandmark(clean, toFloor);
      const starts = lowClean.startsWith(q) ? 0 : 1;
      remoteCandidates.push({
        label: clean,
        sub: fromName ? `跨图 · 经${cleanPlaceName(fromName)}` : `跨图 · 地图 ${toFloor}`,
        floor: toFloor,
        x: info.toX,
        y: info.toY,
        kind,
        local: false,
        score: starts * 10 + KIND_ORDER[kind],
      });
    }

    remoteCandidates.sort((a, b) => a.score - b.score || a.label.localeCompare(b.label, 'zh'));
    this.searchResults = [...items, ...remoteCandidates].slice(0, 12);
    this.searchActive = this.searchResults.length ? 0 : -1;
    this.renderSearchList();
  }

  private renderSearchList() {
    this.searchList.innerHTML = '';
    if (!this.searchResults.length) {
      const empty = document.createElement('div');
      empty.className = 'bms-empty';
      empty.textContent = '没找到匹配的地点';
      this.searchList.append(empty);
      this.searchList.hidden = false;
      return;
    }
    this.searchResults.forEach((it, idx) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = `bms-item${idx === this.searchActive ? ' active' : ''}`;
      const badge = it.kind === 'village' ? '★' : it.kind === 'cave' ? '◆' : '●';
      const icon = document.createElement('span');
      icon.className = `bms-ico ${it.kind}`;
      icon.textContent = badge;
      const nm = document.createElement('span');
      nm.className = 'bms-name';
      nm.textContent = it.label;
      const sub = document.createElement('span');
      sub.className = 'bms-sub';
      sub.textContent = it.sub;
      row.append(icon, nm, sub);
      row.onmouseenter = () => { this.searchActive = idx; this.highlightSearchRow(); };
      row.onclick = () => this.pickSearchItem(it);
      this.searchList.append(row);
    });
    this.searchList.hidden = false;
  }

  private highlightSearchRow() {
    const rows = this.searchList.querySelectorAll('.bms-item');
    rows.forEach((el, idx) => el.classList.toggle('active', idx === this.searchActive));
  }

  private pickSearchItem(it: SearchItem) {
    this.searchInput.value = '';
    this.searchList.hidden = true;
    this.searchInput.blur();
    this.onNavigate(it.floor, it.x, it.y, it.label);
    if (!this.big.hidden) this.toggleBig();
  }

  /** 把 (x,y) 格放到画布上：斜 45°，s 是一格的半宽（x 加 1 往右上，y 加 1 往右下） */
  private static iso(x: number, y: number, s: number, ox: number, oy: number) { return [ox + (x + y) * s, oy + (y - x) * s * 0.75]; }

  private drawLayer(g: CanvasRenderingContext2D, i: Info, s: number, ox: number, oy: number, dot: number, showRawWarps: boolean) {
    // 地形：整张一格一像素的彩色地貌图按同样的斜向变换画上去
    g.save();
    g.imageSmoothingEnabled = s < 1.5;
    g.setTransform(s, -s * 0.75, s, s * 0.75, ox, oy);
    g.drawImage(this.terrain!, 0, 0);
    g.restore();

    const P = (x: number, y: number) => MiniMap.iso(x + 0.5, y + 0.5, s, ox, oy);
    if (showRawWarps) {
      g.fillStyle = C.warp;
      for (const [x, y] of i.warps) { const [px, py] = P(x, y); g.fillRect(px - dot, py - dot, dot * 2, dot * 2); }
    }
    for (const a of i.actors) {
      const [px, py] = P(a.x, a.y);
      g.fillStyle = a.kind === 1 ? C.player : C.npc;
      g.beginPath(); g.arc(px, py, dot, 0, Math.PI * 2); g.fill();
    }
    // 任务目标：一闪一闪（0.4 秒亮、0.4 秒暗）
    if (Math.floor(performance.now() / 400) % 2 === 0) {
      g.fillStyle = C.goal; g.strokeStyle = '#fff'; g.lineWidth = 1.5;
      const blink = (x: number, y: number, r: number) => { const [px, py] = P(x, y); g.beginPath(); g.arc(px, py, r, 0, Math.PI * 2); g.fill(); g.stroke(); };
      if (i.goal && i.goal.floor === i.floor) blink(i.goal.x, i.goal.y, dot * 2);
      else if (i.goalDoors) for (const [x, y] of i.goalDoors.tiles) blink(x, y, dot * 1.8);
    }
    if (i.nav && i.nav.floor === i.floor) {
      const [px, py] = P(i.nav.x, i.nav.y);
      g.strokeStyle = C.goal; g.lineWidth = 2.2;
      g.beginPath(); g.arc(px, py, Math.max(6, dot * 2.5), 0, Math.PI * 2); g.stroke();
    }
    if (i.self) {
      const [px, py] = P(i.self.x, i.self.y);
      g.fillStyle = C.self; g.strokeStyle = '#1a1004'; g.lineWidth = 1.5;
      g.beginPath(); g.arc(px, py, Math.max(3, dot * 1.5), 0, Math.PI * 2); g.fill(); g.stroke();
    }
  }

  /** 画五角星图标（村子/庄园/大地图出口） */
  private static drawStar(g: CanvasRenderingContext2D, cx: number, cy: number, outerR: number, innerR: number) {
    g.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = -Math.PI / 2 + (k * Math.PI) / 5;
      const r = k % 2 === 0 ? outerR : innerR;
      const x = cx + Math.cos(a) * r, y = cy + Math.sin(a) * r;
      if (k === 0) g.moveTo(x, y); else g.lineTo(x, y);
    }
    g.closePath();
  }

  /** 画菱形图标（洞窟/通道/矿坑） */
  private static drawDiamond(g: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
    g.beginPath();
    g.moveTo(cx, cy - r);
    g.lineTo(cx + r * 0.85, cy);
    g.lineTo(cx, cy + r);
    g.lineTo(cx - r * 0.85, cy);
    g.closePath();
  }

  /** 画整张地图上的地标图标和文字标签（带缩放分级和屏幕防重叠） */
  private drawLandmarks(g: CanvasRenderingContext2D, i: Info, s: number, ox: number, oy: number) {
    const lms = this.getLandmarks(i.floor);
    this.hitTargets = [];
    if (!lms.length) return;

    const W = this.bigCanvas.width, H = this.bigCanvas.height;
    const isHugeMap = i.w + i.h >= 500;
    const placedBoxes: { x: number; y: number; w: number; h: number }[] = [];
    const shownNames = new Map<string, [number, number][]>();

    const overlaps = (b: { x: number; y: number; w: number; h: number }) =>
      placedBoxes.some((p) => !(b.x + b.w < p.x || b.x > p.x + p.w || b.y + b.h < p.y || b.y > p.y + p.h));

    const drawOne = (lm: Landmark, hovered: boolean) => {
      const [px, py] = MiniMap.iso(lm.x + 0.5, lm.y + 0.5, s, ox, oy);
      if (px < -60 || px > W + 60 || py < -40 || py > H + 40) return;

      const isVillage = lm.kind === 'village';
      const isCave = lm.kind === 'cave';
      const r = (isVillage ? 7.5 : isCave ? 5.8 : 4.6) * (hovered ? 1.28 : 1);

      // 悬停光圈
      if (hovered) {
        g.save();
        g.fillStyle = 'rgba(255, 240, 170, 0.28)';
        g.beginPath(); g.arc(px, py, r + 6, 0, Math.PI * 2); g.fill();
        g.restore();
      }

      // 图标
      g.save();
      g.lineWidth = hovered ? 2.2 : 1.6;
      g.lineJoin = 'round';
      if (isVillage) {
        MiniMap.drawStar(g, px, py, r, r * 0.46);
        g.fillStyle = hovered ? '#fff08a' : '#f7c948';
        g.strokeStyle = '#3a2208';
        g.fill(); g.stroke();
      } else if (isCave) {
        MiniMap.drawDiamond(g, px, py, r);
        g.fillStyle = hovered ? '#ff9468' : '#e86442';
        g.strokeStyle = '#2d1208';
        g.fill(); g.stroke();
      } else {
        g.beginPath(); g.arc(px, py, r, 0, Math.PI * 2);
        g.fillStyle = hovered ? '#9ef5f0' : '#58c9c4';
        g.strokeStyle = '#142d2c';
        g.fill(); g.stroke();
      }
      g.restore();

      // 决定是否画文字标签：
      // - 悬停必画
      // - 村子/庄园/大地图出口始终优先画（同一村子两个门在缩小时若挨得太近，只画一个标签避免重复）
      // - 大地图缩小全貌时：洞窟在不重叠时画，小房屋等（other）放大到 1.45 倍以上再画字
      let wantLabel = hovered || isVillage || lm.name === '集市' || !isHugeMap;
      if (!wantLabel && isCave && this.zoom >= 0.95) wantLabel = true;
      if (!wantLabel && lm.kind === 'other' && this.zoom >= 1.45) wantLabel = true;

      if (wantLabel && !hovered && this.zoom < 1.5) {
        const prevPts = shownNames.get(lm.name);
        if (prevPts && prevPts.some(([x0, y0]) => Math.hypot(px - x0, py - y0) < 96)) {
          wantLabel = false;
        }
      }

      let labelBox: { x: number; y: number; w: number; h: number } | undefined;
      if (wantLabel) {
        const fs = isVillage ? (hovered ? 14 : 13) : (hovered ? 13 : 11.5);
        g.save();
        g.font = `${isVillage || hovered ? '700' : '600'} ${fs}px "PingFang SC", "Microsoft YaHei", sans-serif`;
        const tw = g.measureText(lm.name).width;
        const th = fs + 4;
        // 优先放图标下方，放不下就试上方
        const candidates = [
          { x: px - tw / 2 - 3, y: py + r + 3, w: tw + 6, h: th },
          { x: px - tw / 2 - 3, y: py - r - th - 2, w: tw + 6, h: th },
          { x: px + r + 4, y: py - th / 2, w: tw + 6, h: th },
        ];
        // 门口密集时再试左侧和四角，保持地标与点击区域在同一位置。
        const right = candidates[2], left = { ...right, x: px - r - 4 - right.w };
        candidates.push(left);
        for (const side of [right, left]) {
          candidates.push({ ...side, y: py - th - 2 }, { ...side, y: py + 2 });
        }
        const chosen = hovered
          ? candidates[0]
          : candidates.find((c) => c.x >= 4 && c.x + c.w <= W - 4 && c.y >= 4 && c.y + c.h <= H - 4 && !overlaps(c));

        if (chosen) {
          if (!hovered) {
            placedBoxes.push(chosen);
            const list = shownNames.get(lm.name) ?? [];
            list.push([px, py]);
            shownNames.set(lm.name, list);
          }
          labelBox = chosen;
          const tx = chosen.x + chosen.w / 2;
          const ty = chosen.y + fs;
          g.textAlign = 'center';
          g.textBaseline = 'alphabetic';
          g.lineJoin = 'round';
          g.lineWidth = isVillage || hovered ? 4 : 3.2;
          g.strokeStyle = 'rgba(18, 12, 6, 0.92)';
          g.strokeText(lm.name, tx, ty);
          g.fillStyle = hovered ? '#ffffff' : isVillage ? '#fff3c4' : isCave ? '#ffd8c4' : '#e4f6f5';
          g.fillText(lm.name, tx, ty);
        }
        g.restore();
      }

      this.hitTargets.push({ lm, px, py, r, box: labelBox });
    };

    for (const lm of lms) {
      if (lm !== this.hoverLm) drawOne(lm, false);
    }
    if (this.hoverLm) drawOne(this.hoverLm, true);
  }

  draw() {
    const i = this.world.miniInfo();
    if (!i || !i.self) return;
    if (this.wrap.hidden) this.wrap.hidden = false;
    this.ensureTerrain(i);
    const g = this.mini.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.mini.width, this.mini.height);
    g.fillStyle = this.terrainBg; g.fillRect(0, 0, this.mini.width, this.mini.height);
    // 自己在中间，一格半宽 2 像素，看得到周围约 30 格
    const s = 2;
    const [cx, cy] = MiniMap.iso(i.self.x + 0.5, i.self.y + 0.5, s, 0, 0);
    this.drawLayer(g, i, s, this.mini.width / 2 - cx, this.mini.height / 2 - cy, 2, true);
    const nav = i.nav ? `　→ ${i.nav.label}` : i.goalDoors ? `　目标在${this.world.floorName(i.goal!.floor)}，先去${this.world.floorName(i.goalDoors.next)}` : '';
    const title = `${this.world.floorName(i.floor)} ${i.self.x},${i.self.y}${nav}`;
    if (this.title.textContent !== title) this.title.textContent = title;
    if (!this.big.hidden) this.drawBig();
  }

  private drawBig() {
    const i = this.world.miniInfo();
    if (!i) return;
    if (this.viewFloor !== i.floor) {
      this.viewFloor = i.floor;
      this.zoom = 1; this.panX = 0; this.panY = 0;
      this.hoverLm = null;
    }
    this.ensureTerrain(i);
    const W = Math.min(window.innerWidth - 56, 1120), H = Math.min(window.innerHeight - 132, 740);
    if (this.bigCanvas.width !== W || this.bigCanvas.height !== H) { this.bigCanvas.width = W; this.bigCanvas.height = H; }
    const g = this.bigCanvas.getContext('2d')!;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = this.terrainBg; g.fillRect(0, 0, W, H);

    // 斜过来以后整张图的宽是 (w+h)·s、高是 (w+h)·s·0.75；zoom=1 默认刚好完整放得下
    const baseS = Math.min(W / (i.w + i.h), H / ((i.w + i.h) * 0.75)) * 0.94;
    const s = baseS * this.zoom;
    const ox = (W - (i.w + i.h) * s) / 2 + this.panX;
    const oy = (H - (i.w + i.h) * s * 0.75) / 2 + i.w * s * 0.75 + this.panY;
    this.bigView = { s, ox, oy };

    // 有命名地标时不再把所有传送格都画成青方块（避免和地标打架）；没载入传送表时照旧画
    const hasNamed = this.getLandmarks(i.floor).length > 0;
    this.drawLayer(g, i, s, ox, oy, Math.max(2.2, Math.min(5, s * 1.1)), !hasNamed);
    this.drawLandmarks(g, i, s, ox, oy);

    if (!this.bigNote.textContent) {
      this.bigNote.textContent = `${this.world.floorName(i.floor)}　点地名或空地前往 · 滚轮缩放 · 拖动平移`;
    }
  }

  /** 整张地图上的一点换回格子坐标 */
  private screenToTile(px: number, py: number) {
    const i = this.world.miniInfo();
    if (!i) return null;
    const { s, ox, oy } = this.bigView;
    const a = (px - ox) / s, b = (py - oy) / (s * 0.75);   // a = x + y, b = y - x
    const x = Math.floor((a - b) / 2), y = Math.floor((a + b) / 2);
    if (x < 0 || y < 0 || x >= i.w || y >= i.h) return null;
    return { x, y };
  }
}
