import { mixedCharFrame } from '../hat_frames.ts';
import { phoenixEntrance } from './phoenix.ts';
// 画面：按服务端给的位置画地图、角色和 NPC。图片全部按原版编号向素材服务要。
import { blend, daylight, gameHour } from './daylight.ts';
import { skey } from '../store.ts';
import { sfx } from '../sfx.ts';
import { loadSpr, type GfxMeta, type Frame, type SprData } from '../sprites.ts';
import { RETRY_MS, WorldTextures } from './textures.ts';
import { Application, Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import { isGroundObj, type ActionEvent, type MapEvents, type SelfPos, type WorldObject } from '../net/session.ts';
import { FONT_PAL } from '../ui/panels.ts';

interface MapData { floor: number; w: number; h: number; tiles: number[]; objs: number[]; block: number[]; events?: [number, number, number][]; gfx: Record<string, GfxMeta> }
// 事件格种类（原版 systeminc/map.h）：3 普通传送，6/7/8 只在早/午晚/夜里开的传送
const WARP_EVENTS = new Set([3, 6, 7, 8]);
// 这些守卫在原地挡路，打赢后暂时让路或把人送到同层另一侧。不能把普通路人当通关人。
const questGuards = new Map([
  ['100,472,297','坏心眼的愿藏'], ['100,344,355','戴斯'], ['200,479,507','想成为山贼的近藏'],
  ['20309,43,48','奇宝'], ['21009,43,48','大地的守护兽'], ['11107,23,41','唐'],
  ['11208,26,40','风的守护兽'], ['11208,42,38','风的守护兽'], ['31204,44,27','走失的格鲁西斯'],
  ['31706,25,63','基诺'], ['300,118,171','守门人'],
  ['10007,28,39','查罕·吉鲁'], ['10007,29,39','查罕·乌尔夫'], ['10007,30,39','查罕·鲁多'],
  ['11107,22,41','悟'],
  ['817,241,264','宫本蚊帐'],
]);
// 竞技场、聊天室要买门票，五兄弟六楼要接任务。允许直接前往，不能借道。
function restrictedShortcut(from: number, next: number, to: number, exit?: number) {
  if (from===10007 || from===11107 || from===20807) return next===from ? to!==from : next!==exit;
  if (from===31705 && next===31706) return to!==31706;
  // 漆黑前半段回城应从一楼出。走过三四楼后，尚未探明的十二楼隔间会让深层看似更近。
  if ((from===32010 || from===32011) && next===from+1) return to!==117 && (to<next || to>32021);
  if (from===110 && (to<110 || to>116) && exit!==undefined) return next!==exit;
  if (next === 130) return from !== 141 && to !== 130 && to !== 141;
  return next === 110 && (from < 111 || from > 116) && (to < 110 || to > 116);
}

// 海底二层北口通柯奥和仪式，南口通加鲁卡。东侧走廊虽延伸到 y=34，仍属北口。
function tunnelSouth(x:number,y:number) {
  return y>=35 || (y>=31 && x<=22);
}

// 博士研究所经柯奥山五层进出，入口在萨伊那斯的柯奥村旁。
function kaoDestination(to:number) {
  return to>=1100 && to<1200 || to>=11001 && to<=11006;
}
function sainasDestination(to:number) {
  return to===100 || to>=1000 && to<3000 || to>=10701 && to<=10705 ||
    to>=11001 && to<=11006 || to>=11101 && to<=11107;
}
function garukaDestination(to:number) {
  return to===200 || to>=3000 && to<5000 || to>=20101 && to<=20105 || to>=20401 && to<=20807;
}

// 8 个方向各自走一步的格子变化，和服务端一致：0 是 y-1，顺时针
export const DIRS = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]] as const;

// 只给已核对过的任务称呼配对。不能按名字的一部分匹配，出没区和路标也可能刚好站着别人。
const questNames = new Map([
  ['柯尔克村的村姑','村姑'], ['霍特尔村的村姑','村姑'], ['吉德的朋友凯伊','吉德的朋友'],
  ['梦德族长','梦德（族长）'], ['梦德','梦德（族长）'], ['黑豹查拉','查拉'], ['守卫比凯','比凯'],
  ['风精灵弗斯温蒂','弗斯温蒂'], ['奶妈多莉','多莉'], ['女王娜丽斯','娜丽斯'],
  ['走哥达路线','警卫'], ['继续挑战光之圣石','光之圣石'], ['找父亲','父亲'],
  ['找伊拉领泪','伊拉'], ['旧委托找马尔','马尔'], ['小猪肯尔','肯尔'], ['萨村神社交换所','神社交换所'],
  ['吉可因','就职导师吉可因'], ['可叶','就职导师可叶'], ['希尔','就职导师希尔'],
]);
export function matchesQuestNpc(label: string, npc: string) {
  const full = label.replace(/\s/g,''), name = npc.replace(/\s/g,'');
  if (!name) return false;
  if (full === name || full.startsWith(name+'（')) return true;
  const short = full.split('（')[0];
  if (short === '守灵者') return /^守灵者[一二三四五六七八九十]+$/.test(name);
  if (/^帖尼[布贝恩斯]头目$/.test(short)) return '魔兽'+short === name;
  return questNames.get(short) === name;
}
// 动作编号（原版 client/stoneage/systeminc/loadsprbin.h:21-36 的 ANIM_LIST）
export const ACT = {
  ATTACK: 0, DAMAGE: 1, DEAD: 2, STAND: 3, WALK: 4,
  SIT: 5, HAND: 6, HAPPY: 7, ANGRY: 8, SAD: 9,
  GUARD: 10, NOD: 11, THROW: 12,
} as const;
const ACT_STAND = ACT.STAND, ACT_WALK = ACT.WALK;
// 原版循环播放的动作（client/stoneage/system/character.cpp:157-163：ANM_LOOP）
const LOOP_ACTS = new Set<number>([ACT.STAND, ACT.WALK, ACT.HAND, ACT.HAPPY, ACT.ANGRY, ACT.SAD, ACT.NOD]);
// 原版 ANM_NO_LOOP 播完停在最后一帧保持姿势的动作（坐下、晕倒；client/stoneage/system/pattern.cpp:226-228）；
// 其余一次性动作（攻击、受伤、防御、投掷）播完一遍后自动回到站立
const HOLD_ACTS = new Set<number>([ACT.SIT, ACT.DEAD]);
// 服务端 CA 动作号（gmsv/include/char_base.h:129-149 CHAR_ACTION）-> 客户端动画号（client/stoneage/system/character.cpp:2080-2252, pc.cpp:591-696）
const CA_TO_ANIM: Record<number, number> = {
  0: ACT.STAND,   // CHAR_ACTSTAND
  2: ACT.ATTACK,  // CHAR_ACTATTACK
  3: ACT.THROW,   // CHAR_ACTTHROW
  4: ACT.DAMAGE,  // CHAR_ACTDAMAGE
  5: ACT.DEAD,    // CHAR_ACTDEAD
  10: ACT.DEAD,   // CHAR_ACTDOWN
  11: ACT.SIT,    // CHAR_ACTSIT
  12: ACT.HAND,   // CHAR_ACTHAND
  13: ACT.HAPPY,  // CHAR_ACTPLEASURE
  14: ACT.ANGRY,  // CHAR_ACTANGRY
  15: ACT.SAD,    // CHAR_ACTSAD
  16: ACT.GUARD,  // CHAR_ACTGUARD
  17: ACT.WALK,   // CHAR_ACTACTIONWALK（原地走动）
  18: ACT.NOD,    // CHAR_ACTNOD
  19: ACT.STAND,  // CHAR_ACTACTIONSTAND
};
const STEP_MS = 220;      // 走一格的时间：地图上斜着走一格（x、y 都变，屏幕上是正上下左右）
const HOLD_WALK_MS = 180; // 左键按住超过该时间进入持续走路
const HOLD_WALK_DRAG = 12;// 左键按住拖动超过该像素提前进入持续走路
const HOLD_DEADZONE = 16; // 指针离主角脚下过近时原地停住
// 原版 map.cpp 按地图坐标每帧（16ms）匀速走 4（一格 64）：只变 x 或只变 y 的一格 16 帧，x、y 都变的一格 64√2/4≈22.6 帧，
// 时间比 1:√2。我们原来两种都按 220，屏幕上 45° 斜走（只变一个坐标，屏幕位移 40）就比上下左右（64、48）慢一大截（老板 12-10 提）。
// 照原版比例：只变一个坐标的一格 220/√2≈156ms，屏幕上斜走的速度落在横走和竖走之间。服务端只按格子收 W、走路额度每 10 秒补 100（补丁 0001），不卡时间
const STEP_MS_STRAIGHT = Math.round(STEP_MS / Math.SQRT2);
const stepMs = (dx: number, dy: number) => (dx && dy ? STEP_MS : STEP_MS_STRAIGHT);
const REDRAW_STEP = 8;     // 离上次画的中心走出这么多格才重画
/** 地面和物件要画到离自己几格：盖住整屏（随窗口大小和缩放变），再加 6 格给画面外露进来的高房子，再加走动的 REDRAW_STEP。
 *  以前固定 24 格，1920 宽的窗口默认缩放下走几步屏幕角上就空了 */
function viewRadius(screenW: number, screenH: number, zoom: number): number {
  const half = (screenW / 2 / zoom / 32 + screenH / 2 / zoom / 24) / 2;   // 屏幕角离中心的格数（斜 45° 的格子）
  return Math.max(24, Math.ceil(half) + 6 + REDRAW_STEP);
}

// 方向键 -> 屏幕上的方向 -> 格子方向（斜视角：屏幕正上是 x+1,y-1，也就是方向 1）
const KEY_DIRS: Record<string, [number, number]> = {
  ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
};
// WASD 走路（原版没有，老板 12-09 要加）：按键盘上的位置认（e.code），开着中文输入法、按着 Shift 也一样；W/S/A/D = 屏幕上下左右，和方向键同一套
const WASD: Record<string, string> = { KeyW: 'ArrowUp', KeyS: 'ArrowDown', KeyA: 'ArrowLeft', KeyD: 'ArrowRight' };
const SCREEN_TO_DIR: Record<string, number> = { '0,-1': 1, '1,-1': 2, '1,0': 3, '1,1': 4, '0,1': 5, '-1,1': 6, '-1,0': 7, '-1,-1': 0 };

const PARTY_POINT_MARGIN = 0.28;
const iso = (gx: number, gy: number) => ({ x: (gx + gy) * 32, y: (gy - gx) * 24 });

/** 屏幕坐标 (x,y) 及其周围安全余量是否全部落在可走地面上（整数格中心只要求本格可走，半格边界要求相邻接触格都可走）。 */
export function isPartyPointSafe(x: number, y: number, walkable: (gx: number, gy: number) => boolean): boolean {
  const fgx = x / 64 - y / 48;
  const fgy = x / 64 + y / 48;
  const x0 = Math.round(fgx - PARTY_POINT_MARGIN), x1 = Math.round(fgx + PARTY_POINT_MARGIN);
  const y0 = Math.round(fgy - PARTY_POINT_MARGIN), y1 = Math.round(fgy + PARTY_POINT_MARGIN);
  for (let gy = y0; gy <= y1; gy++) {
    for (let gx = x0; gx <= x1; gx++) {
      if (!walkable(gx, gy)) return false;
    }
  }
  return true;
}

/** 从 (x0,y0) 到 (x1,y1) 的直线是否全程不穿墙、不斜切墙角。 */
export function isPartyPathClear(
  x0: number, y0: number, x1: number, y1: number,
  walkable: (gx: number, gy: number) => boolean,
): boolean {
  const dist = Math.hypot(x1 - x0, y1 - y0);
  if (dist < 1e-6) return isPartyPointSafe(x1, y1, walkable);
  const steps = Math.max(1, Math.ceil(dist / 16));
  let prevGx = Math.round(x0 / 64 - y0 / 48);
  let prevGy = Math.round(x0 / 64 + y0 / 48);
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const sx = x0 + (x1 - x0) * t;
    const sy = y0 + (y1 - y0) * t;
    if (!isPartyPointSafe(sx, sy, walkable)) return false;
    const gx = Math.round(sx / 64 - sy / 48);
    const gy = Math.round(sx / 64 + sy / 48);
    if (gx !== prevGx && gy !== prevGy) {
      if (!walkable(gx, prevGy) || !walkable(prevGx, gy)) return false;
    }
    prevGx = gx;
    prevGy = gy;
  }
  return true;
}

const depth = (gx: number, gy: number) => (gy - gx) * 10;
const PART_BEHIND = -1e7;   // 不盖任何人的地图物件统一排在所有人后面（它们之间再按格子深度）
type MapImage = Sprite & { edgeX: number; edgeY: number; bmp: number; loading: boolean; wanted: boolean };
/** 地图物件（房子、树、石头）：谁挡谁每帧按原版规则排（见 partCoversChar） */
interface MapPart { s: MapImage; gx: number; gy: number; sx: number; sy: number; ax: number; ay: number; pt: number; hit: number; base: number }
/**
 * 这个物件该不该盖住这个人（照原版 system/map.cpp checkPrioPartsVsChar）。
 * 原版每帧先把人按屏幕 y 从前往后排，再把每个物件插到“它要盖住的最靠前那个人”的前面；一个人都不盖的物件画在所有人后面。
 * 判断用物件锚点格 (gx,gy)、它的占地格数 ax×ay（atari）、人的格子坐标（走路中是小数）和屏幕坐标：
 *  - 能走的平地物件且排序类型 3：永远不盖人；
 *  - 人在物件锚点格的右上方（x 更大、y 更小，也就是在它后面）：盖；排序类型 1 只看这一条；
 *  - 否则看人在物件锚点的左边还是右边：右边用东西向的占地格数、左边用南北向的，算出物件后沿的屏幕高度，
 *    人的脚比后沿还靠上（更远）才盖；正上正下就比锚点。
 * 占好几格的大房子锚点在最前面一格，人站在房子前面、锚点格后面时，以前按格子深度会被房子盖住，这样就不会了。
 */
function partCoversChar(p: MapPart, cx: number, cy: number, cgx: number, cgy: number): boolean {
  if (p.hit !== 0 && p.pt === 3) return false;
  const behind = cgx > p.gx && cgy < p.gy;
  if (p.pt === 1) return behind;
  if (behind) return true;
  if (cx > p.sx) return p.sy - (p.ax - 1) * 24 > cy;
  if (cx < p.sx) return p.sy - (p.ay - 1) * 24 > cy;
  return p.sy > cy;
}
// 画质：高清（素材服务优先给 data/hd_pack 里的重绘图）或原图（?orig=1 只要原版图）。记在浏览器里
let hdMode = (() => { try { return localStorage.getItem(skey('sa.hd')) !== '0'; } catch { return true; } })();
const gfxUrl = (bmp: number) => `/api/gfx/${bmp}.png${hdMode && !mixedCharFrame(bmp) ? '' : '?orig=1'}`;

const textures = new WorldTextures();
const loadTexture = (bmp: number) => textures.load(gfxUrl(bmp));
const readyTexture = (bmp: number) => textures.get(gfxUrl(bmp));
function setHdMode(on: boolean) {
  hdMode = on;
  try { localStorage.setItem(skey('sa.hd'), on ? '1' : '0'); } catch { /* 无痕模式 */ }
}
/** 高清图（比原图大一倍以上）缩小显示时用线性过滤 + mipmap：按最近邻缩 4 倍图会丢行丢列，人一动就一闪一闪（停着不明显） */
function smoothIfHd(t: Texture, w: number): Texture {
  const src = t.source;
  if (src.width >= w * 2 && src.scaleMode !== 'linear') {
    src.scaleMode = 'linear';
    src.autoGenerateMipmaps = true;
    src.updateMipmaps();
  }
  return t;
}
function warmFrames(frames: Frame[]) {
  for (const fr of frames) textures.warm(gfxUrl(fr.bmp));
}
/** 每张图的不透明度表（点人物时按画出来的轮廓判断点中谁，M7-5）。读不了像素（跨域等）时记 null，退回按图片方框算 */
const alphaMasks = new WeakMap<object, { w: number; h: number; a: Uint8Array } | null>();
function alphaMask(t: Texture): { w: number; h: number; a: Uint8Array } | null {
  const src = t.source;
  let m = alphaMasks.get(src);
  if (m !== undefined) return m;
  m = null;
  try {
    const w = src.pixelWidth, h = src.pixelHeight;
    if (w > 0 && h > 0 && w * h <= 4096 * 4096) {
      const c = new OffscreenCanvas(w, h), g = c.getContext('2d', { willReadFrequently: true });
      if (g) {
        g.drawImage(src.resource as CanvasImageSource, 0, 0);
        const d = g.getImageData(0, 0, w, h).data, a = new Uint8Array(w * h);
        for (let i = 0; i < a.length; i++) a[i] = d[i * 4 + 3];
        m = { w, h, a };
      }
    }
  } catch { m = null; }
  alphaMasks.set(src, m);
  return m;
}
/** 看不见的图号：0 是服务端让 NPC 暂时消失（打赢的近藏让路）；9999 是“分时段出现”的 NPC 不在班
 *  （服务端 npc/npc_timeman.c：比如萨姆吉尔酒吧的酒保、看板小姐、兔女郎只在晚上出来，白天图号换成 9999，也不理人）。
 *  12-11 老板截图“人物怎么消失了”：原来 9999 照样画名字，只剩名字没身子 */
const hiddenGfx = (g: number) => g === 0 || g === 9999;

/** 一段动画里最高那一帧的顶边（oy+dy 最小），算一次存着 */
const animTopCache = new WeakMap<object, number>();
function animTop(anim: { frames: { oy: number; dy?: number }[] }): number {
  let t = animTopCache.get(anim);
  if (t === undefined) { t = Math.min(...anim.frames.map((f) => f.oy + (f.dy ?? 0))); animTopCache.set(anim, t); }
  return t;
}

class Actor {
  root = new Container();
  private body = new Sprite();
  setLight(tint: number) { this.body.tint = tint; }
  private label: Text;
  private spr: SprData | null = null;
  gx: number; gy: number; dir: number;
  private fromX = 0; private fromY = 0; private toX = 0; private toY = 0; private t = 1;
  /** 这一步要走多久（ms） */
  stepDur = STEP_MS;
  private animClock = 0;
  private lastFrame: Frame | null = null;
  private onScreen() {
    const p = this.root.getGlobalPosition();
    return p.x > -40 && p.y > -40 && p.x < window.innerWidth + 40 && p.y < window.innerHeight + 80;
  }
  private shownBmp = -1;     // 现在身上这张图的编号，没变就不重设
  private linger = 0;        // 刚走完一格，留一小会儿走路动作，连着走时不会一帧站一帧走
  private actionNo: number = ACT_STAND;   // 当前人物动作（原版 ptAct->anim_no），走路/瞬移打断回站立
  private emotion: { spr: number; sp: Sprite; frames: Frame[]; per: number; clock: number } | null = null;
  moving = false;

  data: WorldObject;
  private player: boolean;
  private warmDir = -1;
  private invalidate: () => void;
  constructor(data: WorldObject, invalidate: () => void, player = false) {
    this.invalidate = invalidate;
    this.player = player;
    this.data = data;
    this.gx = data.x; this.gy = data.y; this.dir = data.dir & 7;
    const p = iso(this.gx, this.gy);
    this.fromX = this.toX = p.x; this.fromY = this.toY = p.y;
    this.label = new Text({ text: Actor.labelText(data), style: { fontSize: 12, fill: Actor.labelColor(data), stroke: { color: 0x000000, width: 3 }, align: 'center', lineHeight: 13 } });
    this.label.anchor.set(0.5, 1);
    this.root.addChild(this.body, this.label);
    this.place(p.x, p.y);
    this.root.visible = isGroundObj(data.kind) || !hiddenGfx(data.gfx);
    if (!hiddenGfx(data.gfx)) this.requestSpr();
  }

  private vs?: Sprite;
  showBattleMark(on: boolean) {
    this.vs?.destroy();
    this.vs = undefined;
    if (on) {
      // character.cpp battleIconTbl，原版 CG_VS_MARK_1A。
      const mark = this.vs = new Sprite();
      mark.anchor.set(0.5, 1);
      mark.y = this.label.y - this.label.height - 3;
      this.root.addChild(mark);
      void textures.load('/api/gra/25610.png?orig=1').then(t => {
        if (mark.destroyed) return;
        mark.texture = t;
        this.invalidate();
      }).catch(() => {});
    }
    this.invalidate();
  }

  private stall?: Sprite[];
  get isStall() { return !!this.stall; }
  // 原版 character.cpp 的摆摊图层，编号取自界面图集，和人物动画图集不同。
  showStall(sign: string) {
    this.setAction(ACT.SIT);
    const pole = new Sprite(), mat = new Sprite(), board = new Sprite();
    this.stall = [mat, pole, board];
    this.root.addChildAt(pole, 0);
    this.root.addChildAt(mat, 2);
    this.root.addChildAt(board, 3);
    this.label.text = sign;
    this.label.style.fill = 0x412716;
    this.label.style.stroke = { color: 0xffebbc, width: 2 };
    this.label.position.set(0, -73);
    const layer = (sprite: Sprite, id: number, x: number, y: number, w: number, h: number) => {
      sprite.position.set(x, y);
      void textures.load(`/api/market/${id}.png`).then(t => {
        if (this.root.destroyed) return;
        sprite.texture = t; sprite.width = w; sprite.height = h;
        this.invalidate();
      }).catch(() => {}); // 缺图时仍可点招牌文字
    };
    layer(pole, 35344, -63, -91, 44, 105);
    layer(mat, 35343, -31, -12, 84, 41);
    layer(board, 35345, -77, -101, 154, 42);
  }

  private requestSpr() {
    const gfx = this.data.gfx;
    void loadSpr(gfx).then(s => {
      if (this.root.destroyed || this.data.gfx !== gfx || !s || this.spr === s) return;
      this.spr = s;
      this.warmDir = -1;
      this.refresh();
    });
  }

  // 主角随时能转向，仍预取八方向。路人、队友、NPC 先取当前方向，转向时补下一组。
  private motionFrames(visit: (frames: Frame[]) => void) {
    const acts = this.spr?.actions;
    if (!acts) return;
    for (const n of [ACT_STAND, ACT_WALK]) {
      const act = acts[n];
      if (!act) continue;
      if (this.player) {
        for (const anim of Object.values(act)) visit(anim.frames);
      } else {
        const anim = act[(this.dir + 3) % 8] ?? Object.values(act)[0];
        if (anim) visit(anim.frames);
      }
    }
  }

  keepTextures(live: Set<Texture>) {
    for (const child of this.root.children) if (child instanceof Sprite) live.add(child.texture);
    const keep = (frames: Frame[]) => {
      for (const f of frames) { const tex = readyTexture(f.bmp); if (tex) live.add(tex); }
    };
    this.motionFrames(keep);
    const act = this.spr?.actions?.[this.actionNo];
    if (act && this.actionNo !== ACT_STAND) {
      const anim = act[(this.dir + 3) % 8] ?? Object.values(act)[0];
      if (anim) keep(anim.frames);
    }
    if (this.emotion) keep(this.emotion.frames);
  }

  /** 头上的字：有家族时上面一行家族名、下面一行名字，同一个颜色（原版 character.cpp：家族名画在 y-23，名字 y-10） */
  static labelText(d: WorldObject) { return d.family ? `${d.family}\n${d.name}` : d.name; }
  /** 头上的字色：照服务端 C 包发来的 nameColor（char.c 按转生数填 CHAR_COLOR，与客户端 FONT_PAL 一一对应） */
  static labelColor(d: WorldObject) { return FONT_PAL[d.nameColor ?? 0] ?? FONT_PAL[0]; }
  /** 名字、家族、称号或名字颜色变了（加入/退出家族、改称号、转生等服务端重发 C；原版 character.cpp:1317-1331 地图头顶只画家族名和人物名，不画人物 freeName） */
  setLabel(d: WorldObject, name = d.name) {
    if (this.stall) return; // 木牌显示摊位广告，刷新伙伴名字时保留招牌文字和配色。
    const t = Actor.labelText(name === d.name ? d : { ...d, name });
    const c = Actor.labelColor(d);
    this.data.name = d.name; this.data.title = d.title; this.data.family = d.family; this.data.nameColor = d.nameColor;
    if (this.label.text !== t || this.label.style.fill !== c) this.invalidate();
    if (this.label.text !== t) this.label.text = t;
    if (this.label.style.fill !== c) this.label.style.fill = c;
  }

  /** 头上放一段动画，放一遍就收（原版 setCharMind：平时用职业技能后服务端回的动画号，追寻敌踪 101627、回避战斗 101629） */
  playMind(no: number) {
    void loadSpr(no).then(async (s) => {
      const act = s?.actions && Object.values(s.actions)[0];
      const anim = act && Object.values(act)[0];
      if (!anim?.frames.length || this.root.destroyed) return;
      // 帧全下好再放，放的时候图和位置一起换，不会一帧空一帧有
      try { await Promise.all(anim.frames.map((fr) => loadTexture(fr.bmp))); }
      catch { return; }
      if (this.root.destroyed) return;
      const sp = new Sprite();
      this.root.addChild(sp);
      const per = Math.max(30, (anim.time || 800) / anim.frames.length);
      const t0 = performance.now();
      const step = () => {
        if (sp.destroyed) return;
        this.invalidate();
        const k = Math.floor((performance.now() - t0) / per);
        if (k >= anim.frames.length) { sp.destroy(); return; }
        const fr = anim.frames[k];
        sp.position.set(fr.ox + fr.dx, this.label.y - this.label.height + fr.oy + fr.dy);
        const t = readyTexture(fr.bmp);
        if (t) { sp.texture = smoothIfHd(t, fr.w); sp.width = fr.w; sp.height = fr.h; }
        requestAnimationFrame(step);
      };
      step();
    });
  }

  /** 清掉头上循环表情（走路、瞬移、站立或切表情时调用，原版 character.cpp:1437-1442） */
  clearEmotion() {
    if (!this.emotion) return;
    if (!this.emotion.sp.destroyed) this.emotion.sp.destroy();
    this.emotion = null;
    this.invalidate();
  }

  /** 头上播循环表情特效（原版 pc.cpp:300 setPcEmotion：打呼 SPR_sleep=100553、冷场 SPR_stone=100550；再点同一个则收起） */
  setEmotion(sprNo: number) {
    if (this.emotion?.spr === sprNo) { this.clearEmotion(); return; }
    this.clearEmotion();
    void loadSpr(sprNo).then(async (s) => {
      const act = s?.actions && Object.values(s.actions)[0];
      const anim = act && Object.values(act)[0];
      if (!anim?.frames.length || this.root.destroyed) return;
      try { await Promise.all(anim.frames.map((fr) => loadTexture(fr.bmp))); }
      catch { return; }
      if (this.root.destroyed || this.moving) return;
      this.clearEmotion();
      const sp = new Sprite();
      this.root.addChild(sp);
      const per = Math.max(40, (anim.time || 800) / anim.frames.length);
      this.emotion = { spr: sprNo, sp, frames: anim.frames, per, clock: 0 };
      this.updateEmotion(0);
    });
  }

  private updateEmotion(dtMs: number) {
    const em = this.emotion;
    if (!em || em.sp.destroyed) return;
    em.clock += dtMs;
    const fr = em.frames[Math.floor(em.clock / em.per) % em.frames.length];
    const x = fr.ox + fr.dx, y = this.label.y - this.label.height + fr.oy + fr.dy;
    const t = readyTexture(fr.bmp);
    if (em.sp.x === x && em.sp.y === y && em.sp.texture === t) return;
    if (this.root.renderable) this.invalidate();
    em.sp.position.set(x, y);
    if (t) { em.sp.texture = smoothIfHd(t, fr.w); em.sp.width = fr.w; em.sp.height = fr.h; }
  }

  /** 播一个人物动作（原版 pc.cpp:289 setPcAction / character.cpp:2145-2252 changeCharAct） */
  setAction(animNo: number) {
    this.actionNo = animNo;
    this.linger = 0;
    this.animClock = 0;
    this.lastFrame = null;
    if (animNo === ACT_STAND) this.clearEmotion();
    // 先把当前方向的帧都触发下载，减少第一次做这个动作时的延迟
    const act = this.spr?.actions?.[String(animNo)];
    const anim = act?.[String((this.dir + 3) % 8)] ?? (act && Object.values(act)[0]);
    if (anim) warmFrames(anim.frames);
    this.refresh();
  }

  /** 换造型（骑上/下宠物、变身时服务端会重发这个人的 C，图号变了） */
  setGfx(gfx: number) {
    if (gfx === this.data.gfx) return;
    this.data.gfx = gfx;
    this.invalidate();
    this.root.visible = isGroundObj(this.data.kind) || !hiddenGfx(gfx);   // 图号 0 / 9999：服务端让这个 NPC 暂时消失，看不见也不挡路
    this.spr = null;
    this.sprRetry = 0;
    if (!hiddenGfx(gfx)) this.requestSpr();
  }

  /** 头上冒一句话（路人用，ui/crowd.ts），ms 后收起 */
  private bubble: Text | null = null;
  private bubbleTimer: ReturnType<typeof setTimeout> | undefined;
  say(text: string, ms = 4000) {
    if (this.root.destroyed) return;
    clearTimeout(this.bubbleTimer);
    if (!this.bubble) {
      this.bubble = new Text({ text, style: { fontSize: 12, fill: 0xfff4d0, stroke: { color: 0x3a2a14, width: 4 }, align: 'center', lineHeight: 14, wordWrap: true, wordWrapWidth: 170, breakWords: true } });
      this.bubble.anchor.set(0.5, 1);
      this.root.addChild(this.bubble);
    }
    this.bubble.text = text;
    this.bubble.y = this.label.y - this.label.height - 4;
    this.bubble.visible = true;
    this.invalidate();
    this.bubbleTimer = setTimeout(() => { if (this.bubble && !this.bubble.destroyed) { this.bubble.visible = false; this.invalidate(); } }, ms);
  }

  // 人按脚下的屏幕 y 排（原版 setCharPrio），地图物件的前后由 World.sortParts 按人物位置排好
  private offsetX = 0;
  private offsetY = 0;
  private place(x: number, y: number) {
    this.root.position.set(x + this.offsetX, y + this.offsetY);
    this.root.zIndex = isGroundObj(this.data.kind) ? this.root.y - 0.5 : this.root.y;
    this.invalidate();
  }

  get walking() { return this.moving || this.linger > 0; }

  // 只移动显示容器，名字、气泡和点击区域一起走。下一步仍从真实位置出发。
  spread(dx: number, dy: number, dt: number) {
    if (dx === this.offsetX && dy === this.offsetY) return;
    const x = this.root.x - this.offsetX, y = this.root.y - this.offsetY;
    const approach = (a: number, b: number) => Math.abs(b-a) < .5 ? b : a + (b-a) * (1 - Math.exp(-dt / 65));
    this.offsetX = approach(this.offsetX, dx);
    this.offsetY = approach(this.offsetY, dy);
    this.place(x, y);
  }

  /** 换成当前动作、朝向、时间对应的那一帧 */
  private refresh() {
    const s = this.spr;
    if (!s) return;
    let f: Frame | GfxMeta | undefined; let dx = 0, dy = 0;
    let top: number | undefined;   // 名字贴着这段动画最高的那一帧放，飞的宠一上一下时名字不跟着跳（老板 12-17）
    if (s.still) f = s.still;
    else if (s.actions) {
      const want = this.walking ? ACT_WALK : this.actionNo;
      let act = s.actions[String(want)] ?? s.actions[String(ACT_STAND)] ?? Object.values(s.actions)[0];
      // 服务端的方向 +3 才是造型文件里的方向编号（原版 system/netproc.cpp：dir = (服务端方向 + 3) % 8）
      let anim = act?.[String((this.dir + 3) % 8)] ?? (act && Object.values(act)[0]);
      if (anim?.frames.length) {
        const per = Math.max(60, (anim.time || 800) / anim.frames.length);
        const rawK = Math.floor(this.animClock / per);
        let k: number;
        if (want === ACT_WALK || LOOP_ACTS.has(want)) {
          k = rawK % anim.frames.length;
        } else if (rawK < anim.frames.length) {
          k = rawK;
        } else if (HOLD_ACTS.has(want)) {
          k = anim.frames.length - 1;
        } else {
          // 一次性动作（攻击、受伤、防御、投掷）播完回到站立
          this.actionNo = ACT_STAND;
          this.animClock = 0;
          this.lastFrame = null;
          act = s.actions[String(ACT_STAND)] ?? Object.values(s.actions)[0];
          anim = act?.[String((this.dir + 3) % 8)] ?? (act && Object.values(act)[0]);
          k = 0;
        }
        top = animTop(anim);
        const fr = anim?.frames[k];
        if (fr) {
          f = fr; dx = fr.dx; dy = fr.dy;
          // 帧上带的音效（原版 pattern.cpp：SoundNo 不为 0 且小于 10000 就在这一帧放；地图上站着、走路的动画也放，比如会叫的 NPC、喷泉）。
          // 只放画面里看得见的
          if (fr !== this.lastFrame) {
            this.lastFrame = fr;
            if (fr.snd && fr.snd < 10000 && this.root.visible && this.onScreen()) sfx.no(fr.snd);
          }
        }
      }
    }
    if (!f) return;
    const meta = f;
    const dir = this.player ? 8 : this.dir;
    if (this.warmDir !== dir) {
      this.warmDir = dir;
      textures.warm(gfxUrl(meta.bmp));
      this.motionFrames(warmFrames);
    }
    if (meta.bmp !== this.shownBmp) {
      // 这一帧的图还没下好：先接着画上一帧（图和位置都不动），下好以后的那次 refresh 再一起换。
      // 原来是位置先按新帧挪、图还是上一帧，高清图一张 100 多 KB，第一次走某个方向时人会一跳一跳地闪（老板 12-10 提）
      const t = readyTexture(meta.bmp);
      if (!t) { textures.warm(gfxUrl(meta.bmp)); return; }
      if (this.root.renderable) this.invalidate();
      this.shownBmp = meta.bmp;
      this.body.texture = smoothIfHd(t, meta.w);
      this.body.width = meta.w; this.body.height = meta.h;   // 高清图比原图大几倍，统一按原图尺寸显示
    }
    const x = meta.ox + dx, y = meta.oy + dy, labelY = this.stall ? -73 : (top ?? y) - 2;
    if (this.body.x !== x || this.body.y !== y || this.label.y !== labelY) {
      this.body.position.set(x, y);
      this.label.position.set(0, labelY);
      if (this.vs) this.vs.y = labelY - this.label.height - 3;
      if (this.root.renderable) this.invalidate();
    }
  }
  /** 画质换了：下一帧重新要图 */
  resetTexture() {
    this.shownBmp = this.warmDir = -1;
    if (this.emotion) warmFrames(this.emotion.frames);
  }

  /** 屏幕上这一点有没有点在名字上 */
  hitLabel(sx: number, sy: number): boolean {
    if (this.stall?.some(s => s.texture !== Texture.EMPTY && s.getBounds().containsPoint(sx, sy))) return true;
    if (!this.label.visible || !this.label.text) return false;
    const b = this.label.getBounds();
    return b.width > 0 && sx >= b.x - 2 && sx <= b.x + b.width + 2 && sy >= b.y - 2 && sy <= b.y + b.height + 2;
  }
  /** 屏幕上这一点落在身体上的程度：2 = 点在画出来的轮廓上（周围 2 个原图像素内有不透明的），1 = 只在图片方框里（透明处），0 = 没点到。
   *  读不到像素时方框里一律算 2（和以前一样） */
  hitBody(sx: number, sy: number): number {
    const b = this.body.getBounds();
    if (!(b.width > 0 && sx >= b.x && sx <= b.x + b.width && sy >= b.y && sy <= b.y + b.height)) return 0;
    const tex = this.body.texture;
    const m = tex && tex !== Texture.EMPTY ? alphaMask(tex) : null;
    if (!m) return 2;
    const fr = tex.frame, sw = m.w / tex.source.width;   // frame 用的是 source 的逻辑尺寸，像素表是实际像素
    const px = (fr.x + ((sx - b.x) / b.width) * fr.width) * sw, py = (fr.y + ((sy - b.y) / b.height) * fr.height) * sw;
    const r = Math.max(1, Math.round((2 * fr.width * sw) / Math.max(1, this.body.width)));   // 容差：约 2 个原图像素
    for (let y = Math.floor(py) - r; y <= Math.floor(py) + r; y++) {
      if (y < 0 || y >= m.h) continue;
      for (let x = Math.floor(px) - r; x <= Math.floor(px) + r; x++) {
        if (x >= 0 && x < m.w && m.a[y * m.w + x] > 24) return 2;
      }
    }
    return 1;
  }
  /** 身体中心到这一点的距离（只在方框里时用来挑最近的） */
  distTo(sx: number, sy: number): number {
    const b = this.body.getBounds();
    return Math.hypot(sx - (b.x + b.width / 2), sy - (b.y + b.height * 0.6));
  }

  stepTo(gx: number, gy: number, dir: number) {
    // 走路打断当前动作和头上表情（原版 map.cpp:2495 setPcAction(ANIM_WALK), character.cpp:1438）
    this.actionNo = ACT_STAND;
    this.clearEmotion();
    // 从画面上现在的位置出发（别人的上一步可能还没走完），不会突然跳一下
    this.fromX = this.root.x - this.offsetX; this.fromY = this.root.y - this.offsetY;
    const to = iso(gx, gy);
    this.toX = to.x; this.toY = to.y;
    this.stepDur = stepMs(gx - this.gx, gy - this.gy);
    this.gx = gx; this.gy = gy; this.dir = dir & 7; this.t = 0; this.moving = true;
  }
  face(dir: number) { this.dir = dir & 7; this.refresh(); }
  teleport(gx: number, gy: number) {
    this.actionNo = ACT_STAND; this.clearEmotion();
    this.offsetX = 0; this.offsetY = 0; this.linger = 0;
    this.gx = gx; this.gy = gy;
    const p = iso(gx, gy);
    this.fromX = this.toX = p.x; this.fromY = this.toY = p.y;
    this.t = 1; this.moving = false;
    this.place(p.x, p.y); this.refresh();
  }

  private sprRetry = 0;
  update(dtMs: number) {
    this.animClock += dtMs;
    // 造型资料没下到：每 3 秒重下一次
    if (!this.spr && !hiddenGfx(this.data.gfx)) {
      this.sprRetry += dtMs;
      if (this.sprRetry >= 3000) {
        this.sprRetry = 0;
        this.requestSpr();
      }
    }
    if (this.linger > 0) this.linger -= dtMs;
    if (this.t < 1) {
      this.t = Math.min(1, this.t + dtMs / this.stepDur);
      this.place(this.fromX + (this.toX - this.fromX) * this.t, this.fromY + (this.toY - this.fromY) * this.t);
      if (this.t >= 1) { this.moving = false; this.linger = 120; }
    }
    this.refresh();
    if (this.emotion) this.updateEmotion(dtMs);
  }
}

export class World {
  app = new Application();
  /** 战场完全遮住地图时仍跑逻辑，留着更新标记，露出地图的第一帧就重画。 */
  covered: () => boolean = () => false;
  private dirty = true;
  private invalidate = () => { this.dirty = true; };
  // 只调地景和角色身体，姓名、气泡、指针和所有窗口保持原色。
  private fixedPalette = new Set<number>();
  private lightFloor = -1;
  private lightHour = -1;
  private lightFrom = daylight(0);
  private lightTo = daylight(0);
  private lightStart = 0;
  private actorTint = 0xffffff;
  private fireflies = new Container();
  private glowTiles: [number, MapImage][] = [];
  private lastGlow = -Infinity;
  private reducedMotion?: MediaQueryList;

  private updateLight(now: number): boolean {
    const map = this.map;
    if (!map || this.switching || this.covered() || document.hidden) return false;
    const hour = this.fixedPalette.has(map.floor) ? 0 : gameHour();
    if (hour !== this.lightHour || this.lightFloor !== map.floor) {
      this.lightFrom = { tint: this.ground.tint, glow: this.fireflies.alpha };
      this.lightTo = daylight(hour);
      this.lightStart = this.lightFloor === map.floor ? now : now - 1600;
      this.lightHour = hour;
      this.lightFloor = map.floor;
    }
    const t = this.reducedMotion?.matches ? 1 : Math.min(1, (now - this.lightStart) / 1600);
    const tint = t === 1 ? this.lightTo.tint : blend(this.lightFrom.tint, this.lightTo.tint, t);
    const changed = this.ground.tint !== tint;
    if (changed) {
      this.ground.tint = tint;
      for (const part of this.parts) part.s.tint = tint;
      this.actorTint = blend(0xffffff, tint, 0.67);
      for (const actor of this.actors.values()) actor.setLight(this.actorTint);
    }
    const glow = this.lightFrom.glow + (this.lightTo.glow - this.lightFrom.glow) * t;
    if (glow <= 0 || this.reducedMotion?.matches) {
      const wasVisible = this.fireflies.visible;
      this.fireflies.visible = false;
      this.fireflies.alpha = 0;
      return changed || wasVisible;
    }
    if (now - this.lastGlow < 80) return changed;
    this.lastGlow = now;
    this.fireflies.alpha = glow;
    this.fireflies.visible = true;
    // 固定在世界坐标，镜头移动时和草地一起移动。复用当前屏幕的小光点。
    let count = 0;
    const hadDots = !!this.fireflies.children[0]?.visible;
    for (const [key, tile] of this.glowTiles) {
      if (!tile.visible) continue;
      const seed = Math.imul(key ^ map.floor, 2654435761) >>> 0;
      let dot = this.fireflies.children[count++];
      if (!dot) {
        dot = this.fireflies.addChild(new Graphics()
          .circle(0, 0, 7).fill({ color: 0xffeb76, alpha: .09 })
          .circle(0, 0, 4).fill({ color: 0xffec75, alpha: .26 })
          .circle(0, 0, 1.6).fill(0xfffcc0));
      }
      const p = iso(key % map.w, Math.floor(key / map.w));
      const phase = now * (0.0007 + (seed % 11) * 0.00006) + seed % 997;
      dot.visible = true;
      dot.position.set(p.x + 13 * Math.sin(phase), p.y - 14 + 7 * Math.cos(phase * 1.35));
      dot.alpha = (0.5 + 0.5 * Math.sin(phase * 2.2)) ** 2;
      if (count === 24) break;
    }
    for (let i = count; i < this.fireflies.children.length; i++) this.fireflies.children[i].visible = false;
    return changed || count > 0 || hadDots;
  }

  private markerShown = false;
  private scene = new Container();
  private ground = new Container({ isRenderGroup: true });   // 镜头平移只改整层变换，地面不跟着人物每帧重新组装
  private tiles = new Map<number, MapImage>();
  private things = new Container();   // 物件和角色混在一层里按前后排序
  private parts: MapPart[] = [];      // 这一屏的地图物件（按原版规则和人排前后）
  private marker = new Graphics();
  private map: MapData | null = null;
  private recentMaps = new Map<number, { data: MapData; tag: string }>();
  private drawnAt: { x: number; y: number } | null = null;
  private groundBounds: { left: number; top: number; right: number; bottom: number; w: number; h: number } | null = null;
  private drawnRadius = 0;
  private actors = new Map<string, Actor>();
  private self: Actor | null = null;
  private selfPos: SelfPos | null = null;
  private path: number[] = [];        // 还没走的方向序列
  private stepClock = 0;
  private zoom = 1.5;
  private held = new Set<string>();   // 按住的方向键
  private holdWalk: { id: number; startX: number; startY: number; x: number; y: number; downAt: number; active: boolean } | null = null;
  private fade!: HTMLDivElement;      // 换地图时的黑幕
  private drawLoads: Promise<unknown>[] = [];   // 最近一次重画地图时在下载的图（换图后等它们到齐再淡入）
  private mapToken = 0;
  private switching = false;          // 换图中：镜头先不动
  selfName = '';
  /** 队伍：对象编号，第一个是队长（来自服务端 N 状态）。没组队时为空 */
  private party: string[] = [];
  private predictedSteps: { x: number; y: number; followers: { id: string; actor: Actor; x: number; y: number; dir: number }[] }[] = [];
  /** 组队时自己跟着队长走，被拉着走到了 (x,y)（服务端那边同样会挪，不另外发消息） */
  onFollowStep: (x: number, y: number) => void = () => {};
  /** 点了别的玩家：走到旁边、面朝他之后，弹出“组队/交易”小菜单 */
  onPlayerMenu: (id: string, name: string, sx: number, sy: number) => void = () => {};
  /** 打开弹窗、战斗时为 true，点地面不再走路 */
  frozen = false;
  /** 被锁住（frozen）时问外面：现在真有对话/商店/交易/战斗开着吗？没有就返回 true 表示可以解开。
   *  12-16 老板：洞窟里点地人不动、刷新就好——战斗或对话收尾没把锁解开 */
  canUnfreeze: () => boolean = () => false;
  private unstick(): boolean {
    if (!this.frozen) return true;
    if (!this.canUnfreeze()) return false;
    this.frozen = false;
    this.onInfo('画面刚才被锁住了（战斗或对话没收好尾），已自动解开');
    console.warn('[world] frozen 卡住，自动解开');
    return true;
  }
  /** 停下来（服务端判定遇敌进战斗时用） */
  /** 地图画面快照（进战斗切场用）：先渲染一帧再马上拷下来（WebGL 画布要在同一轮里拷，不然是空的） */
  mapShot(): { canvas: HTMLCanvasElement; rect: DOMRect } | null {
    try {
      const src = this.app.canvas as HTMLCanvasElement;
      this.cullActors();
      if (this.dirty) this.sortParts();
      this.app.render();
      const c = document.createElement('canvas');
      c.width = src.width; c.height = src.height;
      c.getContext('2d')!.drawImage(src, 0, 0);
      return { canvas: c, rect: src.getBoundingClientRect() };
    } catch { return null; }
  }

  stopWalking() { this.pendingGate = undefined; this.path = []; this.marker.visible = false; this.pendingTalk = null; this.endHoldWalk(); }
  private pendingTalk: Actor | null = null;
  private eventAt = new Map<number, number>();   // 格子 -> 事件种类（当前地图）
  private serverEvents = new Map<number, Map<number, number>>();   // 地图编号 -> 服务端给的事件格（以它为准）
  private steppedOnto = false;
  /** 发了传送（EV）在等服务端换图：这段时间不走路、不带路（12-17 老板在盗贼基地 5、6 楼之间卡死：EV 发出去还没换图，
   *  带路看自己“站在出口上”先挪开再踩回去，又发了一次 EV，服务端那时已经把人放到 6 楼的楼梯口，第二次把人传回了 5 楼） */
  private warpWaitUntil = 0;                   // 刚自己走了一步（落地后检查是不是传送格）
  /** 当前区域遇敌概率（来自服务端的 E 状态），encNow 是现在的概率 */
  encounterRate = { min: 0, max: 0 };
  private encNow = 0; private encExtra = 0;
  /** 关掉遇敌（测试用） */
  encounterOff = false;
  /** 掷中遇敌了：告诉服务端 */
  onEncounter: () => void = () => {};
  setEncounterRate(min: number, max: number) { this.encounterRate = { min, max }; this.encNow = min; this.encExtra = 0; }
  /** 踩到传送格了，告诉服务端 */
  onWarp: (ev: number, x: number, y: number) => void = () => {};
  onWalk: (x: number, y: number, dir: number) => void = () => {};
  /** 走到 NPC 旁边后，朝它"看"一下（服务端会回对话框或聊天说话） */
  onPickPet: (dir: number) => void = () => {};
  onLakeGuide: (dir: number, adjacent: () => boolean) => void = () => {};
  onLook: (dir: number, npcName: string, x: number, y: number) => void = () => {};
  onInfo: (text: string) => void = () => {};
  /** 附近有“音乐格”（地图里看不见的 40~55 号地表或物件，原版靠它换地图音乐） */
  onMapTone: (tone: number) => void = () => {};
  private toneAt = { x: -999, y: -999 };
  private tones: { x: number; y: number; no: number }[] | null = null;
  /** 音乐格很稀，每张图只查一次。先挑周围 14 格的，附近没有才看全图；同距离按原版逐行、地表在前。 */
  private checkTone(cx: number, cy: number) {
    const m = this.map;
    if (!m || (Math.abs(cx - this.toneAt.x) < 3 && Math.abs(cy - this.toneAt.y) < 3)) return;
    this.toneAt = { x: cx, y: cy };
    if (!this.tones) {
      this.tones = [];
      for (let i = 0; i < m.w * m.h; i++) {
        const tile = m.tiles[i], no = tile >= 40 && tile <= 55 ? tile : m.objs[i];
        if (no >= 40 && no <= 55) this.tones.push({ x: i % m.w, y: Math.floor(i / m.w), no });
      }
    }
    let best = -1, bestD = Infinity;
    for (const t of this.tones) {
      const dx = Math.abs(t.x - cx), dy = Math.abs(t.y - cy);
      const d = dx + dy + (Math.max(dx, dy) > 14 ? 29 : 0);   // 圈内最远 14 + 14，始终排在圈外之前
      if (d < bestD) { bestD = d; best = t.no; }
    }
    if (best >= 0) this.onMapTone(best);
  }

  async init(host: HTMLElement) {
    if (document.documentElement.classList.contains('original-only')) hdMode = false;
    await this.app.init({ resizeTo: host, background: 0x101418, antialias: false, autoDensity: true, resolution: window.devicePixelRatio || 1 });
    this.reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    host.appendChild(this.app.canvas);
    this.fade = document.createElement('div');
    this.fade.id = 'mapFade';
    host.appendChild(this.fade);
    const typing = (e: KeyboardEvent) => { const t = e.target as HTMLElement | null; return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable); };
    const dirKey = (e: KeyboardEvent) => (e.key in KEY_DIRS ? e.key : WASD[e.code] ?? '');
    window.addEventListener('keydown', (e) => {
      const k = dirKey(e);
      if (!k || typing(e) || e.ctrlKey || e.metaKey || e.altKey) return;   // Cmd+W、Ctrl+S 这类不当走路
      e.preventDefault();
      this.held.add(k);
      this.endHoldWalk();
      this.unstick();
      this.navCancel();
    });
    window.addEventListener('keyup', (e) => { const k = dirKey(e); if (k) this.held.delete(k); });
    window.addEventListener('blur', () => { this.held.clear(); this.endHoldWalk(); });
    this.things.sortableChildren = true;
    // 原版 25001 在地砖之上、人物和物件之下。四个金色折角跟随鼠标所在格。
    const grid = new Graphics();
    for (const sign of [-1, 1]) {
      for (const points of [[-10,-15, 0,-22, 10,-15], [22,-7, 30,0, 22,7]]) {
        const path = points.map(n => n * sign);
        for (const [width, color] of [[7, 0xb74b0b], [5, 0xff970d], [3, 0xffec49]])
          grid.poly(path, false).stroke({ width, color, cap: 'round', join: 'round' });
      }
    }
    grid.visible = false;
    this.scene.addChild(this.ground, this.fireflies, grid, this.things);
    this.app.stage.addChild(this.scene);
    this.marker.poly([0, -24, 32, 0, 0, 24, -32, 0]).stroke({ color: 0xffe08a, width: 2, alpha: 0.9 });
    this.marker.visible = false;
    this.things.addChild(this.marker);

    this.app.stage.eventMode = 'static';
    this.app.stage.interactiveChildren = false; // 点人、点地统一在下面判断，指针移动不用逐个查地砖
    this.app.stage.hitArea = this.app.screen;
    // 横屏地图按可用高度定视野，双指只缩放地图，抬指时不触发走路。
    const phone = matchMedia('(pointer: coarse) and (orientation: landscape) and (max-height: 500px)');
    const key = skey('sa.landscapeZoom');
    let factor = 1;
    try { factor = Number(localStorage.getItem(key)) || 1; } catch { /* 无痕窗口 */ }
    const fit = () => {
      this.zoom = Math.min(1.6, Math.max(0.75, host.clientHeight / 402 * factor));
    };
    // iOS 从竖屏转横屏、收起键盘或从后台恢复时，容器可能晚于 window.resize 才定高。
    const resize = () => {
      if (!host.clientWidth || !host.clientHeight) return;
      const screen = this.app.screen;
      if (screen.width !== host.clientWidth || screen.height !== host.clientHeight) {
        this.app.resize();
        this.app.stage.hitArea = this.app.screen;
      }
      if (phone.matches) fit();
      this.invalidate();
    };
    new ResizeObserver(resize).observe(host);
    window.addEventListener('pageshow', resize);
    window.visualViewport?.addEventListener('resize', resize);
    resize();
    window.addEventListener('resize', resize);
    phone.addEventListener('change', () => { if (phone.matches) fit(); else this.zoom = 1.5; });

    const fingers = new Map<number, { x: number; y: number }>();
    let pinch = 0;
    const distance = () => {
      const [a, b] = [...fingers.values()];
      return Math.hypot(a.x - b.x, a.y - b.y);
    };
    let mouse: { x: number; y: number } | null = null;
    const clearMouse = () => { mouse = null; };
    this.app.canvas.addEventListener('pointerleave', clearMouse);
    window.addEventListener('blur', clearMouse);
    this.app.stage.on('pointermove', (e) => {
      if (e.pointerType === 'mouse') mouse = e.global.clone();
      if (!fingers.has(e.pointerId)) return;
      fingers.set(e.pointerId, e.global.clone());
      if (pinch && fingers.size === 2) {
        factor = Math.min(1.6, Math.max(0.75, distance() / pinch));
        fit();
      }
    });
    const release = (id: number) => {
      if (!fingers.delete(id) || fingers.size || !pinch) return;
      pinch = 0;
      try { localStorage.setItem(key, String(factor)); } catch { /* 无痕窗口 */ }
    };
    this.app.stage.on('pointerupoutside', e => release(e.pointerId));
    this.app.canvas.addEventListener('pointercancel', e => release(e.pointerId));
    window.addEventListener('blur', () => { fingers.clear(); pinch = 0; });
    const canvasPoint = (e: { clientX: number; clientY: number }) => {
      const r = this.app.canvas.getBoundingClientRect();
      return { x: (e.clientX - r.left) * this.app.screen.width / r.width, y: (e.clientY - r.top) * this.app.screen.height / r.height };
    };
    window.addEventListener('pointermove', (e) => {
      if (this.holdWalk?.id !== e.pointerId) return;
      const p = canvasPoint(e);
      this.updateHoldWalk(e.pointerId, p.x, p.y, e.buttons);
    });
    window.addEventListener('pointerup', e => this.endHoldWalk(e.pointerId));
    window.addEventListener('pointercancel', e => this.endHoldWalk(e.pointerId));
    this.app.canvas.addEventListener('contextmenu', e => e.preventDefault());
    this.app.stage.on('pointerdown', e => {
      if (e.pointerType === 'mouse' && e.button !== 0) {
        if (e.button === 2) this.turnToGround(e.global);
        return;
      }
      if (phone.matches && e.pointerType === 'touch') {
        fingers.set(e.pointerId, e.global.clone());
        if (fingers.size === 2) pinch = distance() / factor;
        return;
      }
      this.endHoldWalk();
      if (this.handleTap(e.global) && e.pointerType !== 'touch' && e.button === 0) {
        this.beginHoldWalk(e.pointerId, e.global.x, e.global.y);
      }
    });
    this.app.stage.on('pointerup', e => {
      const start = fingers.get(e.pointerId);
      if (start && !pinch && Math.hypot(e.global.x - start.x, e.global.y - start.y) < 12) this.handleTap(e.global);
      release(e.pointerId);
    });
    this.app.canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom = Math.min(3, Math.max(0.75, this.zoom * (e.deltaY < 0 ? 1.1 : 0.9))); }, { passive: false });
    // 游戏逻辑、动画时钟仍每帧走，只在画面有变化时向 GPU 提交新帧。
    this.app.ticker.remove(this.app.render, this.app);
    this.things.on('childRemoved', this.invalidate);
    this.app.canvas.addEventListener('webglcontextrestored', this.invalidate);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) { this.held.clear(); this.endHoldWalk(); }
      this.invalidate();
    });
    this.app.ticker.add((tk) => {
      if (document.hidden) return;
      this.tick(tk.deltaMS);
      // 镜头平移和缩放时，即使鼠标静止也要重新对格。只移动光标不必重新排序地图。
      let gridChanged = false;
      const tile = mouse && this.map && !this.switching && !this.frozen ? this.tileAt(mouse) : null;
      const hover = tile && this.hasGround(tile.cx, tile.cy) ? tile : null;
      if (hover) {
        const p = iso(hover.cx, hover.cy);
        gridChanged = grid.x !== p.x || grid.y !== p.y;
        grid.position.set(p.x, p.y);
      }
      if (grid.visible !== !!hover) { grid.visible = !!hover; gridChanged = true; }
      if (this.updateLight(performance.now()) || gridChanged || this.dirty || this.markerShown !== this.marker.visible) {
        if (this.covered()) return;
        if (this.dirty) this.sortParts();
        this.dirty = false;
        this.markerShown = this.marker.visible;
        this.app.render();
      }
    });
  }

  // 只留当前和上一张地图的只读图层。折返仍先问素材服务，确认没改才省掉整张图的下载和解析。
  private async loadMap(floor: number, token: number) {
    const prior = this.recentMaps.get(floor);
    const r = await fetch(`/api/map/${floor}.json`, {
      cache: 'no-store', headers: prior ? { 'If-None-Match': prior.tag } : undefined,
    });
    if (token !== this.mapToken) return null;
    const reused = r.status === 304 && prior;
    const data = reused ? reused.data : r.ok ? await r.json() as MapData : null;
    const tag = reused ? reused.tag : r.headers.get('ETag');
    if (token === this.mapToken) {
      this.recentMaps.delete(floor);
      if (data && tag) this.recentMaps.set(floor, { data, tag });
      if (this.recentMaps.size > 2) this.recentMaps.delete(this.recentMaps.keys().next().value!);
    }
    return data;
  }

  // ---------- 来自服务端的事件 ----------
  async setSelf(pos: SelfPos) {
    // 正在下载的就是这张图（服务端换图时会连发两次位置，战斗中被传送时还会夹着别的消息）：不再清一遍，
    // 否则两次之间已经到了的“自己”会被清掉，之后服务端不再发，画面上就没有自己了（M4-6 记下的“传送格上遇敌丢角色”）
    // 拿“正在下载的那张”比：下载 6 楼途中服务端又说在 5 楼，旧图还是 5 楼，原来会以为没换图、把这条丢了，最后停在 6 楼（12-17）
    const curFloor = this.loadingFloor >= 0 ? this.loadingFloor : this.map?.floor;
    const changedMap = curFloor !== pos.floor;
    this.warpWaitUntil = 0;
    this.selfPos = pos;
    if (!changedMap && this.loadingFloor === pos.floor) return;
    if (changedMap) {
      const token = ++this.mapToken;
      this.loadingFloor = pos.floor;
      this.path = []; this.steppedOnto = false; this.endHoldWalk();
      // 旧地图上的人马上从名单里拿掉（新地图的人可能在下地图文件时就到了），画面上等黑幕拉上再删
      const old = [...this.actors.values()];
      this.predictedSteps.length = 0;
      this.actors.clear(); this.self = null;
      // 先拉黑幕（旧地图淡出），新地图画好再淡入
      const hadMap = !!this.map;
      // 第一次进地图（刚登录）直接全黑，不走淡出：原来黑幕只升到一半就落下，接着地图一块块冒出来，看着像闪了好几下（M6 老板报的“选完人闪 4 下”）
      this.fade.classList.toggle('instant', !hadMap);
      this.fade.classList.add('on'); this.switching = true;
      // 读响应体和解析大地图也放在淡出期间进行，保留原来的转场时长。
      const map = this.loadMap(pos.floor, token);
      const [data] = await Promise.all([map, new Promise((ok) => setTimeout(ok, hadMap ? 180 : 0))]);
      for (const a of old) a.root.destroy({ children: true });
      if (token !== this.mapToken) return;   // 又换了一次图，以后面那次为准
      this.map = data ?? { floor: pos.floor, w: pos.mapW, h: pos.mapH, tiles: [], objs: [], block: [], gfx: {} };
      this.doors = null;
      this.switching = false; this.loadingFloor = -1;
      this.resetPartySpread();
      this.expectNearby();
      this.ensureSelfSoon(token);
      this.drawnAt = null;
      this.loadMapEvents(this.map);
      this.steppedOnto = false;
      if (!data) this.onInfo(`地图 ${pos.floor} 在原版客户端里没有对应文件`);
    } else if (this.self && (Math.abs(this.self.gx - pos.x) > 1 || Math.abs(this.self.gy - pos.y) > 1)) {
      this.predictedSteps.length = 0;
      this.path = []; this.endHoldWalk(); this.self.teleport(pos.x, pos.y);   // 服务端把我放到了别处，以服务端为准
      this.resetPartySpread();
    }
    if (changedMap) { this.toneAt = { x: -999, y: -999 }; this.tones = null; }
    this.redrawMapIfNeeded(pos.x, pos.y);
    if (changedMap) {
      // 等这一屏的地表和物件图都到了再一次淡入（最多等 2.5 秒，网慢也不会一直黑着）
      const token = this.mapToken;
      void Promise.race([Promise.allSettled(this.drawLoads), new Promise((ok) => setTimeout(ok, 2500))]).then(() => {
        if (token !== this.mapToken) return;
        requestAnimationFrame(() => {
          if (token !== this.mapToken) return;
          this.fade.classList.remove('instant'); this.fade.classList.remove('on');
        });
      });
    }
    this.checkTone(pos.x, pos.y);
    this.reportPos();
  }

  companionLabel = (name: string) => name;

  refreshCompanionLabels() {
    for (const a of this.actors.values()) {
      if (a !== this.self && a.data.kind === 1) a.setLabel(a.data, this.companionLabel(a.data.name));
    }
  }

  setObjects(list: WorldObject[]) {
    for (const o of list) {
      const isSelf = !this.self && o.kind === 1 && o.name === this.selfName;
      const old = this.actors.get(o.id);
      if (old) {
        old.setGfx(o.gfx);
        old.setLabel(o, old !== this.self && o.kind === 1 ? this.companionLabel(o.name) : o.name);
        if (old !== this.self) { if (old.gx !== o.x || old.gy !== o.y) old.teleport(o.x, o.y); old.face(o.dir); }
        else { this.selfStandIn = false; this.selfData = { ...old.data }; }
        continue;
      }
      // 自己是兜底补出来的替身（编号可能对不上）：服务端发来真的就换掉替身
      if (this.selfStandIn && o.kind === 1 && o.name === this.selfName && this.self) {
        for (const [k, v] of this.actors) if (v === this.self) { this.actors.delete(k); v.root.destroy({ children: true }); }
        this.self = null; this.selfStandIn = false;
        this.setObjects([o]);
        continue;
      }
      const a = new Actor(o, this.invalidate, isSelf);
      if (!isSelf && o.kind === 1) a.setLabel(o, this.companionLabel(o.name));
      a.setLight(this.actorTint);
      this.actors.set(o.id, a);
      this.things.addChild(a.root);
      if (isSelf) { this.self = a; this.selfData = { ...o }; }
    }
  }

  private loadingFloor = -1;
  /** 最近一次服务端发来的“自己”（换图后服务端没再发时，用它在新位置补一个） */
  private selfData: WorldObject | null = null;
  private selfStandIn = false;
  /** 换完图一会儿了还没有自己：按服务端给的位置补上，不用刷新页面 */
  private ensureSelfSoon(token: number) {
    setTimeout(() => {
      if (token !== this.mapToken || this.self || !this.selfPos || !this.selfData) return;
      this.selfFix++;
      this.restoreSelf(this.selfPos.x, this.selfPos.y, this.selfData.dir);
    }, 1500);
  }
  /** 兜底补自己的次数（验证用） */
  selfFix = 0;
  private restoreSelf(x: number, y: number, dir: number) {
    if (this.self || !this.selfData) return;
    const o = { ...this.selfData, x, y, dir };
    const a = new Actor(o, this.invalidate, true);
    a.setLight(this.actorTint);
    this.actors.set(o.id, a); this.things.addChild(a.root);
    this.self = a; this.selfStandIn = true;
    this.reportPos();
  }

  /** 服务端发来的事件层（传送点在服务端的传送点表里，本地地图文件不一定有） */
  setMapEvents(m: MapEvents) {
    if (m.fixedPalette) this.fixedPalette.add(m.floor);
    else if (m.fixedPalette === false) this.fixedPalette.delete(m.floor);
    const w = this.map?.floor === m.floor ? this.map.w : (this.selfPos?.floor === m.floor ? this.selfPos.mapW : 0);
    if (!w) return;
    let store = this.serverEvents.get(m.floor);
    if (!store) { store = new Map(); this.serverEvents.set(m.floor, store); }
    const rw = m.x2 - m.x1;
    m.events.forEach((ev, i) => {
      const k = (m.y1 + Math.floor(i / rw)) * w + m.x1 + (i % rw);
      store!.set(k, ev);
      if (this.map?.floor === m.floor) { if (ev) this.eventAt.set(k, ev); else this.eventAt.delete(k); }
    });
  }

  /** 服务端直接告诉我在哪（XYD）：以它为准 */
  placeSelf(x: number, y: number, dir: number) {
    this.predictedSteps.length = 0;
    if (!this.self && !this.switching && this.map) { this.selfFix++; this.restoreSelf(x, y, dir); }
    const me = this.self;
    if (!me) return;
    this.path = []; this.marker.visible = false; this.pendingTalk = null; this.endHoldWalk();
    if (me.gx !== x || me.gy !== y) me.teleport(x, y);
    me.face(dir);
    this.resetPartySpread();
  }

  /** 服务端把我拉回去的次数（调试用：说明本地以为能走、服务端不认） */
  corrections = 0;
  /** 自己头上放一段动画（职业技能） */
  playMind(no: number) { this.self?.playMind(no); }
  /** 自己做一个人物动作（原版 field.cpp:4235 setPcAction）；如果正在寻路先停下来 */
  playSelfAction(animNo: number) { this.stopWalking(); this.self?.setAction(animNo); }
  /** 自己头上播循环表情特效（原版 field.cpp:4247 setPcEmotion：打呼/冷场） */
  playSelfEmotion(sprNo: number) { this.self?.setEmotion(sprNo); }

  applyAction(ev: ActionEvent) {
    const a = this.actors.get(ev.id);
    if (!a) return;
    // 31 = CHAR_ACTWARP：服务端直接把人放到 x,y（走路被拒时也会发这个把自己拉回真实位置）
    if (ev.action === 31) {
      if (a === this.self) {
        const step = this.predictedSteps.find(s => s.x === ev.x && s.y === ev.y);
        if (!step && a.gx === ev.x && a.gy === ev.y) return;
        this.corrections++;
        // 队长撞墙时服务端只纠正队长，队友并没有走这一步。
        this.predictedSteps.length = 0;
        if (step) {
          for (const { id, actor, x, y, dir } of step.followers) {
            if (this.actors.get(id) !== actor) continue;
            actor.teleport(x, y);
            actor.face(dir);
          }
        }
        this.path = []; this.marker.visible = false; this.pendingTalk = null; this.endHoldWalk();
      }
      a.teleport(ev.x, ev.y); a.face(ev.dir);
      if (a === this.self || (this.party.length > 1 && this.party[0] === ev.id)) this.resetPartySpread();
      return;
    }
    const animNo = CA_TO_ANIM[ev.action];
    if (a === this.self) {
      // 自己的走路由本地先走；服务端发给自己的非走路动作（如道具/脚本触发）照原版 pc.cpp:591-696 播放
      if (animNo !== undefined) { a.face(ev.dir); a.setAction(animNo); }
      return;
    }
    if (ev.action === 1 || a.gx !== ev.x || a.gy !== ev.y) {
      const ox = a.gx, oy = a.gy;
      if (Math.max(Math.abs(ev.x - ox), Math.abs(ev.y - oy)) > 1) {
        a.teleport(ev.x, ev.y); a.face(ev.dir);
        if (this.party.length > 1 && this.party[0] === ev.id) this.resetPartySpread();
      } else {
        a.stepTo(ev.x, ev.y, ev.dir);
        if (this.party.length > 1 && this.party[0] === ev.id) this.followChain(ox, oy);
      }
    } else if (animNo !== undefined) {
      a.face(ev.dir);
      a.setAction(animNo);
    } else {
      a.face(ev.dir);
    }
  }

  // ---------- 组队 ----------
  /** 服务端的队伍名单变了（对象编号，队长在前） */
  setParty(ids: string[]) {
    for (const id of this.party) if (ids.length < 2 || !ids.includes(id)) this.actors.get(id)?.spread(0, 0, Infinity);
    if (ids.length !== this.party.length || ids.some((id, i) => id !== this.party[i])) {
      this.partyTail = [];
      this.predictedSteps.length = 0;
      for (const id of ids) this.actors.get(id)?.spread(0, 0, Infinity);
    }
    this.party = ids;
    if (this.isFollower) { this.path = []; this.marker.visible = false; this.pendingTalk = null; this.endHoldWalk(); }
  }

  private partyTail: { gx: number; gy: number }[] = [];
  private resetPartySpread() {
    this.partyTail = [];
    for (const id of this.party) this.actors.get(id)?.spread(0, 0, Infinity);
  }

  private groundAt(point: { x: number; y: number }) {
    if (!this.self || this.switching || this.frozen) return false;
    const { cx, cy } = this.tileAt(point);
    return this.hasGround(cx, cy) && !this.actorAt(point.x, point.y);
  }

  isGroundDrop(e: DragEvent) {
    const canvas = this.app.canvas;
    if (e.target !== canvas) return false;
    const r = canvas.getBoundingClientRect();
    return this.groundAt({ x: (e.clientX - r.left) * this.app.screen.width / r.width,
      y: (e.clientY - r.top) * this.app.screen.height / r.height });
  }

  private turnToGround(point: { x: number; y: number }) {
    const me = this.self;
    if (!me || !this.groundAt(point)) return;
    const p = this.scene.toLocal(point), origin = iso(me.gx, me.gy);
    const dx = p.x - origin.x, dy = p.y - origin.y;
    if (!dx && !dy) return;
    // 屏幕正右对应 3，每 45 度一个方向。
    const dir = (Math.round(Math.atan2(dy, dx) * 4 / Math.PI) + 3) & 7;
    this.onUserMove();
    this.navCancel();
    this.stopWalking();
    me.face(dir);
    this.onTurn(dir);
  }

  private hasGround(x: number, y: number) {
    const m = this.map;
    return !!m && x >= 0 && y >= 0 && x < m.w && y < m.h && !!m.tiles[y*m.w+x];
  }

  private partyGround(x: number, y: number) {
    return this.hasGround(x, y) && this.walkable(x, y);
  }

  private safeSpread(a: Actor, dx: number, dy: number, dt: number) {
    const prevX = a.root.x, prevY = a.root.y;
    a.spread(dx, dy, dt);
    // 切图、拐弯时插值也可能经过墙外或擦墙角，立即收回到真实落脚点。
    const base = iso(a.gx, a.gy);
    const nextX = a.root.x, nextY = a.root.y;
    if (
      (nextX !== base.x || nextY !== base.y) &&
      (!this.onPartyGround(nextX, nextY) || !this.partyPathClear(prevX, prevY, nextX, nextY))
    ) {
      a.spread(0, 0, Infinity);
    }
  }

  private onPartyGround(x: number, y: number) {
    return isPartyPointSafe(x, y, (gx, gy) => this.partyGround(gx, gy));
  }

  private partyPathClear(x0: number, y0: number, x1: number, y1: number) {
    return isPartyPathClear(x0, y0, x1, y1, (gx, gy) => this.partyGround(gx, gy));
  }

  private spreadParty(dt: number) {
    const me = this.self;
    if (!me || this.switching || !this.map || this.party.length < 2) return;
    const line = this.party.map(id => this.actors.get(id)).filter(a => !!a);
    const selfIndex = line.indexOf(me);
    if (selfIndex < 0 || line.length < 2) return;
    const trail = [...line, ...this.partyTail].filter((p, i, all) =>
      !i || p.gx !== all[i-1].gx || p.gy !== all[i-1].gy);
    // 传送或队员还没加载齐时，不把断开的两段当成连续脚印。
    if (trail.some((p, i) => i && Math.max(Math.abs(p.gx-trail[i-1].gx), Math.abs(p.gy-trail[i-1].gy)) > 1)) {
      this.partyTail = [];
      for (const a of line) this.safeSpread(a, 0, 0, dt);
      return;
    }
    // 刚组队或过图时还没有足够的脚印，顺着队尾延长。同格时按队长身后排。
    const last = trail[trail.length - 1], prev = trail[trail.length - 2];
    const [dx, dy] = prev ? [prev.gx - last.gx, prev.gy - last.gy] : DIRS[line[0].dir & 7];
    let spacing = 1.5;
    while (trail.length <= Math.ceil(spacing * (line.length - 1))) {
      const p = trail[trail.length - 1];
      if (!this.partyGround(p.gx - dx, p.gy - dy)) {
        spacing = (trail.length - 1) / (line.length - 1);
        break;
      }
      trail.push({ gx: p.gx - dx, gy: p.gy - dy });
    }
    const offsets = line.map((a, i) => {
      const step = Math.min(spacing * i, trail.length - 1);
      const from = trail[Math.floor(step)], to = trail[Math.ceil(step)];
      const t = step % 1;
      return iso(from.gx + (to.gx - from.gx) * t - a.gx, from.gy + (to.gy - from.gy) * t - a.gy);
    });
    const anchor = offsets[selfIndex];
    line.forEach((a, i) => this.safeSpread(a, offsets[i].x - anchor.x, offsets[i].y - anchor.y, dt));
  }
  get selfId(): string { for (const [id, a] of this.actors) if (a === this.self) return id; return ''; }
  /** 组队里不是队长：自己不能走，跟着队长 */
  get isFollower(): boolean { return this.party.length > 1 && !!this.self && this.party[0] !== this.selfId; }
  /** 队长走了一步（原来在 lx,ly）：队员依次往前一个人刚离开的格子挪一步。
   *  和服务端一样（char_walk.c CHAR_walk_init：每个队员朝前一个人原来的位置走一步），服务端不会把队员的走动发给队里的人，
   *  原版客户端也是自己让队员跟上（map.cpp goFrontPartyCharacter）。 */
  private followChain(lx: number, ly: number) {
    // 正常走路没有逐步确认，保留最近八步以处理迟到的碰撞纠正。
    const step = this.isFollower ? undefined : { x: lx, y: ly, followers: [] as typeof this.predictedSteps[number]['followers'] };
    if (step) {
      this.predictedSteps.unshift(step);
      if (this.predictedSteps.length > 8) this.predictedSteps.pop();
    }
    let px = lx, py = ly;
    for (const id of this.party.slice(1)) {
      const a = this.actors.get(id);
      if (!a) continue;
      const ox = a.gx, oy = a.gy;
      const dx = Math.sign(px - ox), dy = Math.sign(py - oy);
      if (!dx && !dy) { px = ox; py = oy; continue; }
      const d = DIRS.findIndex(([x, y]) => x === dx && y === dy);
      step?.followers.push({ id, actor: a, x: ox, y: oy, dir: a.dir });
      a.stepTo(ox + dx, oy + dy, d);
      if (a === this.self) {
        this.onFollowStep(a.gx, a.gy);
        this.redrawMapIfNeeded(a.gx, a.gy); this.checkTone(a.gx, a.gy); this.reportPos();
      }
      px = ox; py = oy;
    }
    this.partyTail.unshift({ gx: px, gy: py });
    if (this.partyTail.length >= this.party.length) this.partyTail.pop();
  }

  /** 进战斗时清掉身边的人和 NPC（照原版 process.cpp：遇敌时 resetCharObj）。战斗结束服务端会重发身边还在的（BattleEncountOut → CHAR_sendArroundCharaData）。
   *  不清的话，战斗中途变了的人留着旧样子：比如打赢山口的近藏后他让路 60 秒（图号变 0），通知只发给不在战斗里的人，我们这边他还挡在路上 */
  clearOthers() {
    const keep = new Set(this.party);
    for (const [id, a] of this.actors) {
      if (a === this.self || keep.has(id) || id.startsWith('crowd')) continue;
      a.root.destroy({ children: true }); this.actors.delete(id);
    }
  }

  removeObjects(ids: string[]) {
    for (const id of ids) {
      const a = this.actors.get(id);
      if (!a || a === this.self) continue;
      a.root.destroy({ children: true }); this.actors.delete(id);
    }
  }

  // ---------- 地图 ----------
  private walkable(x: number, y: number): boolean {
    const m = this.map;
    if (!m || x < 0 || y < 0 || x >= m.w || y >= m.h) return false;
    if (!m.block.length) return true;
    return m.block[y * m.w + x] === 0;   // 素材服务照原版客户端规则算好的；最终能不能走仍由服务端说了算
  }

  private redrawMapIfNeeded(cx: number, cy: number) {
    const m = this.map;
    if (!m) return;
    const R = viewRadius(this.app.screen.width, this.app.screen.height, this.zoom);
    if (this.drawnAt && Math.abs(cx - this.drawnAt.x) < REDRAW_STEP && Math.abs(cy - this.drawnAt.y) < REDRAW_STEP && R <= this.drawnRadius) return;
    const reuse = this.drawnAt !== null;
    this.groundBounds = null;
    this.drawnAt = { x: cx, y: cy }; this.drawnRadius = R;
    this.drawLoads = [];
    // 保持原版逐行、从右向左的绘制顺序。同地图同画质的格子连同未完成的请求一起复用。
    this.ground.removeChildren();
    for (const [key, tile] of this.tiles) {
      if (reuse && Math.abs(key % m.w - cx) <= R && Math.abs(Math.floor(key / m.w) - cy) <= R) continue;
      this.tiles.delete(key);
      tile.destroy();
    }
    // 同层折返沿用物件和在途贴图。按原扫描顺序重新挂入，确保同深度物件仍按原顺序叠放。
    const retained = new Map<number, MapPart>();
    for (const part of this.parts) {
      if (reuse && Math.abs(part.gx - cx) <= R && Math.abs(part.gy - cy) <= R) {
        this.things.removeChild(part.s);
        retained.set(part.gy * m.w + part.gx, part);
      } else part.s.destroy();
    }
    this.parts = [];
    this.glowTiles = [];
    for (let y = Math.max(0, cy - R); y <= Math.min(m.h - 1, cy + R); y++) {
      for (let x = Math.min(m.w - 1, cx + R); x >= Math.max(0, cx - R); x--) {
        const key = y * m.w + x;
        let tile = this.tiles.get(key);
        if (tile) this.ground.addChild(tile);
        else {
          const tileNo = m.tiles[key];
          const t = tileNo > 99 ? m.gfx[tileNo] : undefined;
          if (t) {
            const p = iso(x, y);
            tile = this.addImage(this.ground, t, p.x, p.y, 0, '');
            this.tiles.set(key, tile);
          }
        }
        const objNo = m.objs[key];
        if (tile && !m.block?.[key] && objNo < 100 && (Math.imul(key ^ m.floor, 2654435761) >>> 0) % 67 === 0)
          this.glowTiles.push([key, tile]);
        if (!objNo || objNo < 100) continue;
        const part = retained.get(key);
        if (part) {
          this.things.addChild(part.s);
          this.parts.push(part);
          continue;
        }
        const o = m.gfx[objNo];
        if (o) {
          const p = iso(x, y);
          const sp = this.addImage(this.things, o, p.x, p.y, PART_BEHIND + depth(x, y), 'mapobj');
          sp.tint = this.ground.tint;
          this.parts.push({ s: sp, gx: x, gy: y, sx: p.x, sy: p.y, ax: Math.max(1, o.ax ?? 1), ay: Math.max(1, o.ay ?? 1), pt: o.pt ?? 0, hit: o.hit ?? 1, base: depth(x, y) });
        }
      }
    }
    this.cullGround(iso(cx, cy));
  }

  private addImage(layer: Container, g: GfxMeta, x: number, y: number, z: number, label: string): MapImage {
    const s = Object.assign(new Sprite(), { edgeX: x + g.ox + g.w, edgeY: y + g.oy + g.h, bmp: g.bmp, loading: false, wanted: false });
    s.position.set(x + g.ox, y + g.oy); s.zIndex = z; s.label = label;
    // 先按原图尺寸占好位置。Pixi 更换贴图时保持这个尺寸，高清图不改变格子和遮挡范围。
    s.width = g.w; s.height = g.h;
    layer.addChild(s);
    return s;
  }

  private retryMapAt = Infinity;
  private requestImage(s: MapImage) {
    // 缓存命中时当帧贴上，避免走过重绘边界时空一帧。
    const ready = readyTexture(s.bmp);
    if (ready) { s.texture = ready; return; }
    s.loading = true;
    this.drawLoads.push(loadTexture(s.bmp).then(t => {
      if (!s.destroyed) {
        s.loading = false;
        if (!s.wanted) return; // 等图时镜头可能已移远
        s.texture = t;
        if (s.visible) this.invalidate();
      }
    }).catch(() => {
      if (s.destroyed) return;
      s.loading = false;
      this.retryMapAt = Math.min(this.retryMapAt, performance.now() + RETRY_MS);
    }));
  }

  // 只换动画帧、气泡或贴图时，人物脚下的遮挡关系不变。保留走动和队伍展开时的小数坐标。
  private sortedPositions: number[] = [];
  private sortInvalid = true;
  private sortParts() {
    if (!this.parts.length) return;
    const prev = this.sortedPositions;
    let n = 0, changed = this.sortInvalid;
    this.sortInvalid = false;
    for (const { root } of this.actors.values()) {
      if (!root.visible || root.destroyed) continue;
      if (prev[n] !== root.x || prev[n + 1] !== root.y || prev[n + 2] !== root.zIndex) changed = true;
      prev[n++] = root.x; prev[n++] = root.y; prev[n++] = root.zIndex;
    }
    if (!changed && n === prev.length) return;
    prev.length = n;
    const people = [];
    for (let i = 0; i < n; i += 3) {
      const x = prev[i], y = prev[i + 1];
      people.push({ x, y, gx: (x / 32 - y / 24) / 2, gy: (x / 32 + y / 24) / 2, z: prev[i + 2] });
    }
    // 从最前方开始，命中第一个就已找到原规则要求的最大 z。屏外人物仍可影响跨屏建筑。
    people.sort((a, b) => b.z - a.z);
    for (const p of this.parts) {
      if (p.s.visible === false) continue;
      // 琉璃洞窟的黑色边墙（15305）是地图边界，画在角色后面，避免截断靠边的坐骑。
      if (p.s.bmp === 5831) continue;
      let z = PART_BEHIND + p.base;
      let front = -Infinity;
      for (const c of people) {
        if (Math.abs(c.x - p.sx) < 900 && partCoversChar(p, c.x, c.y, c.gx, c.gy)) { front = c.z; break; }
      }
      if (front > -Infinity) z = front + 0.01 + (p.base + 1e5) * 1e-9;
      if (p.s.zIndex !== z) p.s.zIndex = z;
    }
  }

  // 原版 map.cpp _checkEncount：概率 > 0~99 的随机数就遇敌；没遇到的话每 6 步概率 +1，直到上限
  private rollEncounter(): boolean {
    if (this.encounterOff || this.encounterRate.min <= 0) return false;
    if (this.encNow > Math.floor(Math.random() * 100)) { this.encNow = this.encounterRate.min; this.encExtra = 0; return true; }
    if (this.encExtra < 6) this.encExtra++;
    else if (this.encNow < this.encounterRate.max) this.encNow++;
    return false;
  }

  // ---------- 点 NPC ----------
  /** 屏幕上这一点落在哪个角色身上（M7-5：几个人叠在一起时，原来按图片方框、靠前的优先，常点到挡在前面的人的透明边角）。
   *  现在按这个顺序挑：① 点在谁画出来的轮廓上（靠前的优先）；② 没点在任何人身上、但在谁的名字上；
   *  ③ 只点在方框的透明处时，NPC 优先、再挑身体离鼠标最近的。名字排在轮廓后面：族人的名字常压在旁边族长的身上 */
  actorAt(sx: number, sy: number): Actor | null {
    let best: Actor | null = null, bestKey: number[] = [];
    const mates = new Set(this.party);
    for (const [id, a] of this.actors) {
      // 看不见的角色、自己队里的人（叠在脚边、骑宠时被大坐骑盖住）不抢点击：12-16 老板点地人不动
      if (a === this.self || !a.root.visible || mates.has(id)) continue;
      const body = a.hitBody(sx, sy), label = a.hitLabel(sx, sy);
      if (!body && !label) continue;
      const npc = a.data.kind !== 1 && !isGroundObj(a.data.kind) ? 1 : 0;
      const key = body === 2 ? [3, a.root.zIndex] : label ? [2, a.root.zIndex] : [1, npc, -a.distTo(sx, sy)];
      if (id.startsWith('crowd')) {
        if (!label && body !== 2) continue;
        if (!a.isStall && (!this.self || Math.max(Math.abs(a.gx - this.self.gx), Math.abs(a.gy - this.self.gy)) > 2)) continue;
        const { cx, cy } = this.tileAt({ x: sx, y: sy });
        if (this.isWarp(cx, cy)) continue;
        key[0] -= 3; // NPC 和其他真实对象在路人前面
      }
      let better = !best;
      for (let i = 0; !better && i < key.length; i++) {
        if (key[i] !== bestKey[i]) { better = key[i] > bestKey[i]; break; }
      }
      if (better) { best = a; bestKey = key; }
    }
    return best;
  }

  /** 走到对方旁边一格，然后朝它"看"。原版要求在 2 格以内、并且正对着（server CHAR_Look） */
  /** 返回 false = 走不到它旁边（点地时就改成走到点的那格） */
  private isLakeGuide(a: Actor) {
    return this.map?.floor === 300 && a.data.kind !== 1 && a.data.name === '巴那姆湖带路人';
  }
  private pendingGate?: { key: string; n: number; autoYes: boolean };
  private talkTo(a: Actor, gate?: World['pendingGate']): boolean {
    const me = this.self;
    if (!me || !this.map) return false;
    this.pendingTalk = a;
    this.pendingGate = gate;
    const ddx = a.gx - me.gx, ddy = a.gy - me.gy, dist = Math.max(Math.abs(ddx), Math.abs(ddy));
    // 刚离开洞窟可能与门卫同格，先让开一步才能面向他对话。
    if (dist === 1 || (dist === 0 && a.data.kind !== 13)) { this.path = []; this.finishTalk(); return true; }
    // 先在对方周围 8 格里挑一个能走到、路最短的（有的 NPC 只认挨着的，比如骑乘训练师）；
    // 走不到再用正对着隔一格（服务端 CHAR_Look 能看到面前 1~2 格，柜台后面的 NPC 就是这样说话的）；玩家要挨着
    const pickable = a.data.kind === 3 || isGroundObj(a.data.kind);
    const straight2 = a.data.kind !== 1 && !pickable && dist === 2 && (ddx === 0 || ddy === 0 || Math.abs(ddx) === Math.abs(ddy));
    let best: number[] | null = null;
    const find = this.pathsFrom(me.gx, me.gy);
    for (const reach of a.data.kind === 1 || pickable || this.isLakeGuide(a) ? [1] : [1, 2]) {
      if (reach === 2 && straight2 && !this.npcAt(me.gx + ddx / 2, me.gy + ddy / 2)) { this.path = []; this.finishTalk(); return true; }
      for (const [dx, dy] of DIRS) {
        // 路径搜索允许终点被占，但实际迈步会被 NPC 拦住。
        if (this.npcAt(a.gx + dx * reach, a.gy + dy * reach) || this.isWarp(a.gx + dx * reach, a.gy + dy * reach)) continue;
        if (reach === 2 && this.npcAt(a.gx + dx, a.gy + dy)) continue;
        const p = find(a.gx + dx * reach, a.gy + dy * reach);
        if (p.length && (!best || p.length < best.length)) best = p;
      }
      if (best) break;
    }
    if (!best) { this.pendingTalk = null; this.onInfo('走不到它旁边'); return false; }
    this.path = best;
    this.marker.visible = false;
    return true;
  }

  private finishTalk() {
    const a = this.pendingTalk, me = this.self, gate = this.pendingGate;
    this.pendingTalk = null;
    this.pendingGate = undefined;
    if (!a || !me) return;
    const dx = Math.sign(a.gx - me.gx), dy = Math.sign(a.gy - me.gy);
    const dir = DIRS.findIndex(([x, y]) => x === dx && y === dy);
    if (a.data.kind === 3 || isGroundObj(a.data.kind)) {
      // PI 查面前一格，也能用 -1 拾取脚下。宠物或地面物品可能已在走近时消失。
      if (this.actors.get(a.data.id) !== a || Math.max(Math.abs(a.gx - me.gx), Math.abs(a.gy - me.gy)) > 1) return;
      if (dir >= 0) me.face(dir);
      this.onPickPet(dir);
      return;
    }
    if (dir < 0) return;
    me.face(dir);
    if (a.data.kind === 1) {   // 别的玩家：不是对话，弹组队/交易菜单（服务端要求面朝对方、挨着）
      this.onTurn(dir);
      const b = a.root.getBounds();
      this.onPlayerMenu(a.data.id, a.data.name, b.x + b.width, b.y);
      return;
    }
    if (this.isLakeGuide(a)) {
      // PR 只找正前方一格，确认时复查带路人没有离站。
      const adjacent = () => this.self === me && this.actors.get(a.data.id) === a && !this.isFollower &&
        !me.moving && !this.path.length && a.gx === me.gx + dx && a.gy === me.gy + dy;
      if (adjacent()) this.onLakeGuide(dir, adjacent);
      return;
    }
    // 中途被拦下时，向错误的方向发 LOOK 会和路上另一个人对话。
    const distance = Math.max(Math.abs(a.gx - me.gx), Math.abs(a.gy - me.gy));
    if (distance > 2 || me.gx + dx * distance !== a.gx || me.gy + dy * distance !== a.gy ||
        (distance === 2 && this.npcAt(me.gx + dx, me.gy + dy))) {
      this.onInfo('没走到' + a.data.name + '旁边，请重新点选');
      return;
    }
    // 去守门人途中遇敌会打断行走，实际发出 LOOK 时才记对话次数、开始自动答复计时。
    if (gate) {
      const at = performance.now();
      this.navTalked.set(gate.key, { n: gate.n, at });
      this.navYesUntil = gate.autoYes ? at + 20000 : 0;
    }
    this.onLook(dir, a.data.name, a.gx, a.gy);
  }
  /** 原地转向（告诉服务端朝向，组队、交易都按朝向找人） */
  onTurn: (dir: number) => void = () => {};

  // ---------- 走路 ----------
  /** 能不能从 (x,y) 朝 d 走一步（斜着走两侧都得能走，和寻路一样） */
  /** (x,y) 站着看得见的 NPC（不算玩家 1、宠物 3、传送点 7、路人）。12-17 老板：组队直接穿过了山贼愿藏、伙伴却被拦下。
   *  服务端对一般 NPC 不拦（char_walk.c 只拦 CHAR_ISOVERED 为 0 的），原版是客户端自己不往 NPC 身上走；
   *  一格宽的桥头愿藏（100 图 472,297）就靠这个挡人，打赢他让路（图号变 0、看不见）才过得去 */
  private npcAt(x: number, y: number): boolean { return !!this.npcActorAt(x, y); }
  private npcActorAt(x: number, y: number, preferNamed = false): Actor | null {
    let unnamed: Actor | null = null;
    for (const [id, a] of this.actors) {
      const k = a.data.kind;
      if (a !== this.self && a.root.visible && k !== 1 && k !== 3 && k !== 7 && !isGroundObj(k) && !id.startsWith('crowd') && a.gx === x && a.gy === y) {
        // 黄泉的祭司弟子与全角空名的门在同一格，同一脚本。门先出现也要核对弟子名字。
        if (!preferNamed || a.data.name?.trim()) return a;
        unnamed ??= a;
      }
    }
    return unnamed;
  }
  /** 任务必经的守卫按关卡对话处理，其他挡路者仍停在跟前提示。 */
  private stopAtNpc(targets: Set<number>, label: string): boolean {
    const me = this.self;
    const p = me && this.farPath(targets, true);
    if (!me || !p) return false;
    let x = me.gx, y = me.gy;
    for (let i = 0; i < p.length; i++) {
      x += DIRS[p[i]][0]; y += DIRS[p[i]][1];
      const a = this.npcActorAt(x, y);
      if (a) {
        // 吉鲁岛飞龙洞口的门卫只向东放人。仅在返程被挡时提示回记录点，不影响进洞。
        if (this.nav && this.map?.floor===300 && x===118 && y===171 && me.gx>118 && a.data.name==='守门人') {
          this.nav.leaveDragonCave = true;
          return true;
        }
        if(this.nav && this.map?.floor===817 && x===241 && y===264 && a.data.name==='宫本蚊帐') {
          // 海底同层采集也会横穿守卫。首次只打开挑战对话，已胜利才代选免费通行。
          if(this.oceanAccess()&1)this.nav.ocean=-1;
          this.navTalk([817,241,264,817,me.gx>241?240:242,264,3]);
          return true;
        }
        // 琉璃九楼只向东放行。向西必须经 (45,40) 同层传送，不能再打回东侧。
        if (this.map?.floor===21009 && x===43 && y===48 && DIRS[p[i]][0] < 0) return false;
        if ((this.nav?.talk || this.nav?.training) && this.map && a.data.name && questGuards.get(`${this.map.floor},${x},${y}`) === a.data.name) {
          this.navTalk([this.map.floor,x,y,this.map.floor,x,y,3]);
          return true;
        }
        this.path = p.slice(0, i);
        this.nav = null;
        this.onNav(`去 ${label} 的必经之路被「${a.data.name}」挡住了，处理完它再点前往`, true);
        return true;
      }
    }
    return false;
  }
  private canStep(x: number, y: number, d: number): boolean {
    const [dx, dy] = DIRS[d];
    if (!this.walkable(x + dx, y + dy)) return false;
    return !(dx && dy) || (this.walkable(x + dx, y) && this.walkable(x, y + dy));
  }

  private tileAt(point: { x: number; y: number }) {
    const p = this.scene.toLocal(point);
    return { cx: Math.round((p.x / 32 - p.y / 24) / 2), cy: Math.round((p.x / 32 + p.y / 24) / 2) };
  }

  private handleTap(point: { x: number; y: number }): boolean {
    if (!this.unstick() || this.switching) return false;
    const hit = this.actorAt(point.x, point.y);
    // 点到路人（M11，纯画面）：不走过去，朝他转个身，他说句话
    if (hit && hit.data.id.startsWith('crowd')) {
      const me = this.self;
      if (me) { const dx = Math.sign(hit.gx - me.gx), dy = Math.sign(hit.gy - me.gy); const d = DIRS.findIndex(([x, y]) => x === dx && y === dy); if (d >= 0) me.face(d); }
      this.onFakeClick(hit.data.id);
      return false;
    }
    if (this.isFollower) { this.onInfo('组队中，跟着队长走；要自己走先离队'); return false; }
    this.onUserMove();
    this.navCancel();
    const { cx, cy } = this.tileAt(point);
    if (hit && hit !== this.self && this.talkTo(hit)) return false;
    this.pendingTalk = null;
    this.walkTo(cx, cy);
    if (!this.path.length && (cx !== this.self?.gx || cy !== this.self?.gy)) this.onInfo('那里走不过去');
    return true;
  }

  private beginHoldWalk(id: number, x: number, y: number, now = performance.now()) {
    if (this.frozen || this.switching || this.isFollower || now < this.warpWaitUntil) return;
    this.holdWalk = { id, startX: x, startY: y, x, y, downAt: now, active: false };
  }
  private activateHoldWalk() {
    if (!this.holdWalk || this.holdWalk.active) return;
    this.holdWalk.active = true;
    this.path = [];
    this.marker.visible = false;
    this.pendingTalk = null;
    this.navCancel();
    this.onUserMove();
  }
  private updateHoldWalk(id: number, x: number, y: number, buttons?: number) {
    const hw = this.holdWalk;
    if (!hw || hw.id !== id) return;
    if (buttons !== undefined && (buttons & 1) === 0) { this.endHoldWalk(id); return; }
    hw.x = x; hw.y = y;
    if (!hw.active && Math.hypot(x - hw.startX, y - hw.startY) >= HOLD_WALK_DRAG) this.activateHoldWalk();
  }
  private endHoldWalk(id?: number) {
    const hw = this.holdWalk;
    if (!hw || (id !== undefined && hw.id !== id)) return;
    this.holdWalk = null;
    if (hw.active) { this.path = []; this.marker.visible = false; }
  }
  /** 按住鼠标左键时，把指针相对主角的方向映射为 8 方向；正前方走不通就试试左右偏一格的方向 */
  private pointerDir(me: Actor): number {
    const hw = this.holdWalk;
    if (!hw) return -1;
    const { x: lx, y: ly } = this.scene.toLocal(hw);
    const origin = iso(me.gx, me.gy);
    const vx = lx - origin.x, vy = ly - origin.y;
    if (Math.hypot(vx, vy) < HOLD_DEADZONE) return -1;
    const dgx = (vx / 32 - vy / 24) / 2, dgy = (vx / 32 + vy / 24) / 2;
    const d = (Math.round((Math.atan2(dgy, dgx) + Math.PI / 2) / (Math.PI / 4)) + 8) % 8;
    for (const c of [d, (d + 1) % 8, (d + 7) % 8]) if (this.canStep(me.gx, me.gy, c) && !this.npcAt(me.gx + DIRS[c][0], me.gy + DIRS[c][1])) return c;
    me.face(d);
    return -1;
  }

  /** 按住的方向键合成一个方向；正前方走不通就试试左右偏一格的方向，贴着墙也能滑过去 */
  private keyDir(me: Actor): number {
    let sx = 0, sy = 0;
    for (const k of this.held) { const v = KEY_DIRS[k]; if (v) { sx += v[0]; sy += v[1]; } }
    sx = Math.sign(sx); sy = Math.sign(sy);
    const d = SCREEN_TO_DIR[`${sx},${sy}`];
    if (d === undefined) return -1;
    for (const c of [d, (d + 1) % 8, (d + 7) % 8]) if (this.canStep(me.gx, me.gy, c) && !this.npcAt(me.gx + DIRS[c][0], me.gy + DIRS[c][1])) return c;
    me.face(d);
    return -1;
  }

  /** 找一条走得最快的路（按每步的时间：x、y 都变的一步 STEP_MS，只变一个的 STEP_MS_STRAIGHT），返回方向序列。斜着走时两侧都得能走（和服务端规则一致）。
   *  原来按步数广度优先，屏幕上斜着的一条直线（只变 y）会走成“对角、直、对角”的折线，又慢又晃（12-10） */
  private pathsFrom(sx: number, sy: number, ignoreActors = false): (tx: number, ty: number) => number[] {
    const m = this.map!;
    const key = (x: number, y: number) => y * m.w + x;
    // 站着别的角色（NPC、玩家）的格子服务端不让走过去，绕开；终点本身除外（点到人身上时走到旁边会另外处理）
    // 12-16 老板：走着走着像有空气墙、重进地图就好——多半是画面上留了个看不见/没清掉的角色格把窄路堵了。
    // 队友不算障碍（服务端让队员叠在一起）。
    const blocked = new Set<number>();
    let canRetry = false;
    const mates = new Set(this.party);
    // 绕不过去时再找一次只放开别的玩家（服务端让玩家叠在一起），看得见的 NPC 一律当墙（见 npcAt）；路人只是画面，不挡路
    for (const [id, a] of this.actors) {
      if (a === this.self || !a.root.visible || mates.has(id) || isGroundObj(a.data.kind) || id.startsWith('crowd')) continue;
      if (ignoreActors && !this.npcAt(a.gx, a.gy)) continue;
      if (!ignoreActors && !canRetry && !this.npcAt(a.gx, a.gy)) canRetry = true;
      blocked.add(key(a.gx, a.gy));
    }
    for (const [k, ev] of this.eventAt) if (WARP_EVENTS.has(ev)) blocked.add(k);
    // 同一次点击只扩展一棵最短路树。点到传送格或有人站着的格子时，只有这个终点能例外通行，单独算。
    const search = (allowed = -1) => {
      const cost = new Int32Array(m.w * m.h), via = new Uint8Array(cost.length);
      // 0 未到达，-1 禁行或已经定下最短时间，正数为候选时间。
      for (const k of blocked) if (k !== allowed) cost[k] = -1;
      // 小顶堆：[花的时间, x, y]
      const heap: [number, number, number][] = [];
      const push = (e: [number, number, number]) => { heap.push(e); let i = heap.length - 1; while (i > 0) { const j = (i - 1) >> 1; if (heap[j][0] <= heap[i][0]) break; [heap[i], heap[j]] = [heap[j], heap[i]]; i = j; } };
      const pop = () => { const top = heap[0], last = heap.pop()!; if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let k = i; if (l < heap.length && heap[l][0] < heap[k][0]) k = l; if (r < heap.length && heap[r][0] < heap[k][0]) k = r; if (k === i) break; [heap[i], heap[k]] = [heap[k], heap[i]]; i = k; } } return top; };
      cost[key(sx, sy)] = 0;
      push([0, sx, sy]);
      let count = 0;
      return (target: number) => {
        while (heap.length && count < 60000 && cost[target] !== -1) {
          const [c, x, y] = pop();
          const cur = key(x, y);
          if (cost[cur] < 0) continue;
          cost[cur] = -1; count++;
          for (let d = 0; d < 8; d++) {
            const nx = x + DIRS[d][0], ny = y + DIRS[d][1], k = key(nx, ny);
            const nc = c + stepMs(DIRS[d][0], DIRS[d][1]);
            if ((cost[k] && nc >= cost[k]) || !this.walkable(nx, ny)) continue;
            if (DIRS[d][0] && DIRS[d][1] && (!this.walkable(nx, y) || !this.walkable(x, ny))) continue;
            cost[k] = nc; via[k] = d + 1;
            push([nc, nx, ny]);
          }
        }
        const out: number[] = [];
        for (let k = target; via[k];) {
          const d = via[k] - 1;
          out.push(d);
          k -= DIRS[d][1] * m.w + DIRS[d][0];
        }
        return out.reverse();
      };
    };
    let normal: ((k: number) => number[]) | undefined;
    let retry: ((tx: number, ty: number) => number[]) | undefined;
    return (tx, ty) => {
      if (!this.walkable(tx, ty) || (sx === tx && sy === ty)) return [];
      // 原地遇敌在相邻两格间走动，不必为一步路分配整张地图的搜索空间。
      if (Math.abs(tx - sx) <= 1 && Math.abs(ty - sy) <= 1) {
        const d = DIRS.findIndex(([x, y]) => x === tx - sx && y === ty - sy);
        if (d >= 0 && this.canStep(sx, sy, d)) return [d];
      }
      const k = key(tx, ty);
      const find = blocked.has(k) ? search(k) : (normal ??= search());
      const path = find(k);
      if (path.length || !canRetry) return path;
      retry ??= this.pathsFrom(sx, sy, true);
      return retry(tx, ty);
    };
  }

  private walkTo(tx: number, ty: number) {
    if (!this.self || !this.map) return;
    const find = this.pathsFrom(this.self.gx, this.self.gy);
    this.path = find(tx, ty);
    // 点到的格子正好是墙（高的石头把地面挡住了）：就近找周围 2 格内能走的一格
    for (let r = 1; r <= 2 && !this.path.length && !this.walkable(tx, ty); r++)
      for (let dy = -r; dy <= r && !this.path.length; dy++) for (let dx = -r; dx <= r && !this.path.length; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r || !this.walkable(tx + dx, ty + dy)) continue;
        const p = find(tx + dx, ty + dy);
        if (p.length) { this.path = p; tx += dx; ty += dy; }
      }
    const p = iso(tx, ty);
    this.invalidate();
    this.marker.position.set(p.x, p.y); this.marker.zIndex = PART_BEHIND - 1e6;   // 地上的目标标记：画在所有物件和人下面 this.marker.visible = this.path.length > 0;
  }

  private reportPos() {
    if (this.selfPos) this.onInfo(`地图 ${this.selfPos.floor}　坐标 ${this.self?.gx ?? this.selfPos.x},${this.self?.gy ?? this.selfPos.y}　视野内对象 ${this.actors.size}`);
  }

  backgroundStep(elapsed: number) {
    if (!this.self || this.switching || this.frozen) return;
    if (this.self.moving || this.path.length || this.nav || this.steppedOnto || this.pendingTalk)
      this.tick(elapsed);
  }

  private tick(dtMs: number) {
    const { x, y } = this.scene, zoom = this.scene.scale.x;
    for (const a of this.actors.values()) a.update(dtMs);
    this.spreadParty(dtMs);
    const me = this.self;
    if (me) {
      this.stepClock += dtMs;
      // 自己走完一步落在传送格上：停下来，请服务端传送（原版是走完这一格才发 EV；刚被传送过来站在传送格上不算）
      if (!me.moving && this.map && this.steppedOnto) {
        this.steppedOnto = false;
        const ev = this.eventAt.get(me.gy * this.map.w + me.gx);
        if (ev && WARP_EVENTS.has(ev)) {
          this.path = []; this.marker.visible = false; this.endHoldWalk();
          this.warpWaitUntil = performance.now() + 3000;
          // 这次带路的终点就是脚下的出口，换图后不能再带回原来的那格。
          if (this.questExit() && me.gx === this.nav!.x && me.gy === this.nav!.y) this.navCancel();
          this.onWarp(ev, me.gx, me.gy);
        }
        // 不在本地掷遇敌：遇敌由服务端在走路时判定（本地掷中会把自己冻住，但服务端那边没开战，就再也走不动）
      }
      const warpWait = performance.now() < this.warpWaitUntil;
      if (this.frozen || this.switching || this.isFollower || warpWait) this.endHoldWalk();
      if (this.holdWalk && !this.holdWalk.active && performance.now() - this.holdWalk.downAt >= HOLD_WALK_MS) this.activateHoldWalk();
      if (!me.moving && this.stepClock >= me.stepDur && !this.frozen && !this.isFollower && !warpWait) {
        const kd = this.held.size ? this.keyDir(me) : -1;
        const md = kd < 0 && this.holdWalk?.active ? this.pointerDir(me) : -1;
        const dir = kd >= 0 ? kd : md;
        if (dir >= 0) { this.path = [dir]; this.pendingTalk = null; this.marker.visible = false; }   // 按着方向键或左键：一格一格往那边走，盖过点地面的路线
        // 路上忽然有 NPC 站到前面（或者路是在他出现前找的）：停下，不穿过去
        if (this.path.length && this.npcAt(me.gx + DIRS[this.path[0]][0], me.gy + DIRS[this.path[0]][1])) { this.path = []; this.marker.visible = false; }
        if (this.path.length) {
          this.stepClock = 0;
          const d = this.path.shift()!;
          const ox = me.gx, oy = me.gy;
          this.onWalk(me.gx, me.gy, d);                       // 先告诉服务端
          me.stepTo(me.gx + DIRS[d][0], me.gy + DIRS[d][1], d); // 画面上同时走，不等回音
          if (this.party.length > 1) this.followChain(ox, oy);   // 我是队长：队员跟上
          this.redrawMapIfNeeded(me.gx, me.gy);
          this.checkTone(me.gx, me.gy);
          this.reportPos();
          if (!this.path.length) this.marker.visible = false;
          this.steppedOnto = true;
        }
      }
      if (!me.moving && !this.path.length && this.pendingTalk) this.finishTalk();
      // 跟着走（组队当队员、坐飞机坐船）时不带路，下来再接着
      if (this.nav && !me.moving && !this.path.length && !this.frozen && !this.switching && !warpWait && !this.isFollower) this.navStep();
      this.redrawMapIfNeeded(me.gx, me.gy);   // 地图换了或走远了就重画（只在离上次画的中心够远时才真画）
      const s = this.app.screen;
      this.scene.scale.set(this.zoom);
      this.scene.position.set(Math.round(s.width / 2 - me.root.x * this.zoom), Math.round(s.height / 2 - me.root.y * this.zoom));
    } else if (this.selfPos && !this.switching) {
      const p = iso(this.selfPos.x, this.selfPos.y), s = this.app.screen;
      this.scene.scale.set(this.zoom);
      this.scene.position.set(s.width / 2 - p.x * this.zoom, s.height / 2 - p.y * this.zoom);
    }
    if (x !== this.scene.x || y !== this.scene.y || zoom !== this.scene.scale.x) this.invalidate();
    this.cullGround();
    this.cullActors();
    this.trimTextures();
  }

  // 只跳过整个人（含气泡、名字和特效）都在屏外的绘制。root.visible 仍由服务端决定，
  // 动画、移动、声音和 NPC 挡路照常更新。新帧或镜头让人露出边缘时，当帧补画。
  private cullActors() {
    const { width, height } = this.app.screen;
    const { x, y, scale } = this.scene;
    for (const { root } of this.actors.values()) {
      if (!root.visible) continue;
      const px = root.x * scale.x + x, py = root.y * scale.y + y;
      let show = px >= 0 && px <= width && py >= 0 && py <= height;
      if (!show) {
        const b = root.getLocalBounds();
        show = px + b.maxX * scale.x >= -4 && px + b.minX * scale.x <= width + 4 &&
          py + b.maxY * scale.y >= -4 && py + b.minY * scale.y <= height + 4;
      }
      if (show !== root.renderable) { root.renderable = show; this.invalidate(); }
    }
  }

  private nextTrim = 0;
  private trimTextures() {
    const now = performance.now();
    if (this.switching || now < this.nextTrim) return;
    if (now >= this.retryMapAt) {
      this.retryMapAt = Infinity;
      this.groundBounds = null; // 下帧重查当前范围的缺图，站着不动也能补齐
      this.drawLoads = [];
    }
    const live = new Set<Texture>();
    for (const tile of this.tiles.values()) live.add(tile.texture);
    for (const p of this.parts) live.add(p.s.texture);
    for (const a of this.actors.values()) a.keepTextures(live);
    // 连续切图时积压的旧图分小批尽快清，清完再恢复半秒检查一次。
    this.nextTrim = now + (textures.trim(live, now) ? 80 : 500);
  }

  // 图片实际边缘可能跨格。只画到可见区外一步，仍预取到六步外（横走每步 64）。
  private cullGround(center?: { x: number; y: number }) {
    const { width, height } = this.app.screen;
    const left = center ? center.x - width / (2 * this.zoom) : -this.scene.x / this.zoom;
    const top = center ? center.y - height / (2 * this.zoom) : -this.scene.y / this.zoom;
    const w = width / this.zoom, h = height / this.zoom, right = left + w, bottom = top + h;
    const b = this.groundBounds;
    // 拉近镜头后，新视口完全落在旧范围内，也要重算，避免把远景的几千块地砖一直画着。
    if (b && w === b.w && h === b.h && left >= b.left && top >= b.top && right <= b.right && bottom <= b.bottom) return;
    this.invalidate();
    const pad = 64;
    this.groundBounds = { left: left - pad, top: top - pad, right: right + pad, bottom: bottom + pad, w, h };
    const next: MapImage[] = [];
    const check = (s: MapImage) => {
      const gap = Math.max(s.x - right, s.y - bottom, left - s.edgeX, top - s.edgeY);
      s.visible = gap <= pad;
      s.wanted = gap <= 384;
      if (!s.wanted) {
        // 远处的精灵只留位置和原图尺寸，贴图交回闲置缓存，折返时按原编号取回。
        if (s.texture !== Texture.EMPTY) s.texture = Texture.EMPTY;
        return;
      }
      if (s.texture !== Texture.EMPTY || s.loading) return;
      if (s.visible) this.requestImage(s);
      else next.push(s);
    };
    for (const t of this.tiles.values()) check(t);
    // 镜头或缩放变化可能让旧物件重新入屏，即使没有人物也要恢复原始深度。
    this.sortInvalid = true;
    for (const p of this.parts) check(p.s);
    for (const s of next) this.requestImage(s);
  }

  get hd() { return hdMode; }
  /** 切换 原图/高清：地图和人物都按新画质重新要图 */
  setHd(on: boolean) {
    if (on === hdMode) return;
    setHdMode(on);
    for (const a of this.actors.values()) a.resetTexture();
    const me = this.self;
    this.drawnAt = null;
    if (me) this.redrawMapIfNeeded(me.gx, me.gy); else if (this.selfPos) this.redrawMapIfNeeded(this.selfPos.x, this.selfPos.y);
  }

  /** 给自动化检查用：当前状态的快照 */
  snapshot() {
    return {
      floor: this.map?.floor ?? null, self: this.self ? { x: this.self.gx, y: this.self.gy, dir: this.self.dir } : null,
      actors: [...this.actors.values()].map((a) => ({ name: a.data.name, x: a.gx, y: a.gy, gfx: a.data.gfx })),
      party: this.party, follower: this.isFollower,
      groundSprites: this.ground.children.length, pathLeft: this.path.length,
    };
  }
  /** 给自动化检查用：某个角色身体中间在屏幕上的位置（CSS 像素） */
  debugScreenPos(name: string) {
    for (const a of this.actors.values()) {
      if (a.data.name !== name) continue;
      const b = a.root.getBounds();
      return { x: b.x + b.width / 2, y: b.y + b.height * 0.6 };
    }
    return null;
  }
  /** 给自动化检查用：当前地图上的传送格 */
  debugWarps() {
    const w = this.map?.w ?? 1;
    return [...this.eventAt].filter(([, ev]) => WARP_EVENTS.has(ev)).map(([k, ev]) => [k % w, Math.floor(k / w), ev]);
  }
  /** 给自动化检查用：在自己周围放 n 个假人，每隔一会儿随机走一步（测同屏人多掉不掉帧）；n=0 全部拿掉 */
  // ---------- 路人（M11 热闹的大陆，ui/crowd.ts 驱动）：只在画面上，不进服务端、不挡路，点了只说句话 ----------
  /** 点到了路人 */
  onFakeClick: (id: string) => void = () => {};
  /** 现在的地图和自己（换图中、还没有自己时给 null） */
  fakeView(): { floor: number; w: number; h: number; x: number; y: number; frozen: boolean } | null {
    const m = this.map, me = this.self;
    if (!m || !me || this.switching) return null;
    return { floor: m.floor, w: m.w, h: m.h, x: me.gx, y: me.gy, frozen: this.frozen };
  }
  /** 地图类型：town 村镇（不遇敌、地图大）、room 屋里（不遇敌、地图小）、field 野外、cave 洞窟（遇敌、名字像洞窟塔楼） */
  async fakeFloorKind(): Promise<{ kind: 'town' | 'room' | 'field' | 'cave'; name: string } | null> {
    await this.loadFloors();
    const m = this.map;
    if (!m) return null;
    const name = this.floors?.names[String(m.floor)] ?? '';
    const enc = (this.floors?.encount ?? []).some((r) => r[0] === m.floor);
    if (!enc) return { kind: m.w * m.h >= 2500 ? 'town' : 'room', name };
    return { kind: /洞|窟|塔|楼|樓|层|層|地下|迷宫|遗迹|遺跡|神殿|基地|巢|牢|坑/.test(name) ? 'cave' : 'field', name };
  }
  /** 这格能不能站路人：能走、不是传送格、没人站着（真的人、NPC、别的路人、自己） */
  fakeFree(x: number, y: number, stall = false): boolean {
    if (!this.walkable(x, y) || this.isWarp(x, y)) return false;
    // 固定摊位仍用集市布局，普通路人生成、走动都给入口和 NPC 留出一圈。
    if (!stall) for (const [dx, dy] of DIRS) if (this.isWarp(x + dx, y + dy)) return false;
    for (const a of this.actors.values()) {
      if (a.gx === x && a.gy === y) return false;
      if (!stall && Math.abs(a.gx - x) <= 1 && Math.abs(a.gy - y) <= 1 &&
          a.root.visible && a.data.kind !== 1 && a.data.kind !== 3 && !isGroundObj(a.data.kind)) return false;
    }
    return true;
  }
  fakeAdd(id: string, o: { x: number; y: number; dir: number; gfx: number; name: string; sign?: string }): boolean {
    if (!id.startsWith('crowd') || this.actors.has(id) || !this.map) return false;
    const a = new Actor({ id, kind: 1, level: 1, ...o }, this.invalidate);
    if (o.sign) a.showStall(o.sign);
    a.setLight(this.actorTint);
    this.actors.set(id, a); this.things.addChild(a.root);
    return true;
  }
  fakeBattle(id: string, on: boolean) { this.actors.get(id)?.showBattleMark(on); }

  // 出生和散步落点至少要有三个方向可走。窄道仍可经过。
  fakeOpen(x: number, y: number) {
    if (!this.fakeFree(x, y)) return false;
    let exits = 0;
    for (const d of [0, 2, 4, 6]) {
      if (this.idleWalkable(x + DIRS[d][0], y + DIRS[d][1])) exits++;
    }
    return exits >= 3;
  }

  // 局部广搜，返回最短路第一步。生成时只检查地形，行走时绕开人和摊位。
  fakeRoute(from: { x: number; y: number }, to: { x: number; y: number }, terrainOnly = false) {
    const m = this.map;
    if (!m || (from.x === to.x && from.y === to.y)) return -1;
    const seen = new Set([from.y * m.w + from.x]);
    if (!terrainOnly) for (const a of this.actors.values()) {
      if (a.gx !== to.x || a.gy !== to.y) seen.add(a.gy * m.w + a.gx);
    }
    const queue = [{ x: from.x, y: from.y, first: -1, depth: 0 }];
    for (let i = 0; i < queue.length; i++) {
      const { x, y, first, depth } = queue[i];
      if (depth >= 22) break;
      for (let d = 0; d < 8; d++) {
        const nx = x + DIRS[d][0], ny = y + DIRS[d][1], key = ny * m.w + nx;
        if (seen.has(key) || !this.canStep(x, y, d) || this.isWarp(nx, ny)) continue;
        const step = first < 0 ? d : first;
        if (nx === to.x && ny === to.y) return step;
        seen.add(key);
        queue.push({ x: nx, y: ny, first: step, depth: depth + 1 });
      }
    }
    return -1;
  }

  fakeHas(id: string) { return this.actors.has(id); }
  fakePos(id: string) { const a = this.actors.get(id); return a ? { x: a.gx, y: a.gy, moving: a.moving, dir: a.dir } : null; }
  /** 朝 d 走一步（走得通、没人站着才走；斜走两侧都得能走） */
  fakeStep(id: string, d: number): boolean {
    const a = this.actors.get(id);
    if (!a || a.moving) return false;
    const nx = a.gx + DIRS[d][0], ny = a.gy + DIRS[d][1];
    if (!this.canStep(a.gx, a.gy, d) || !this.fakeFree(nx, ny)) return false;
    a.stepTo(nx, ny, d);
    return true;
  }
  fakeTeleport(id: string, x: number, y: number) { this.actors.get(id)?.teleport(x, y); }
  fakeFace(id: string, d: number) { this.actors.get(id)?.face(d); }
  fakeAction(id: string, act: number) { this.actors.get(id)?.setAction(act); }
  fakeEmotion(id: string, spr: number) { this.actors.get(id)?.setEmotion(spr); }
  fakeSay(id: string, text: string, ms?: number) { this.actors.get(id)?.say(text, ms); }
  fakeRemove(id: string) {
    const a = this.actors.get(id);
    if (!a || !id.startsWith('crowd')) return;
    a.root.destroy({ children: true }); this.actors.delete(id);
  }
  fakeClear() { for (const id of [...this.actors.keys()]) if (id.startsWith('crowd')) this.fakeRemove(id); }
  // ---------- 带路（小地图点哪走哪、任务面板“带路”） ----------
  /** 全部地图名和无条件传送（素材服务 /api/floors.json，第一次用时取） */
  get questRoutes() {
    const names = this.floors?.names;
    return this.pure80 || !!names && [78,79,5544,5545,5546,7522,7523,51000,51100,51103,51105].every(id => id in names);
  }
  get pure80() { return !!this.floors?.pure80; }
  private floors: { pure80?: boolean; names: Record<string, string>; warps: number[][]; encount?: number[][] } | null = null;
  private floorsLoading: Promise<void> | null = null;
  loadFloors(): Promise<void> {
    this.floorsLoading ??= fetch('/api/floors.json').then((r) => r.json()).then((d) => {
      // 素材服务给的守卫边第 7 项是暗号（字符串），拆出来，边里改记 1，别处照旧当数字表用。
      // 其余边第 7 项是走法（0 踩上去、2 点人自动答是、3 点人自己答），第 8 项 1 是有关卡（game/nav_warps.py）
      // 单机加美航空（0099、0100）：四条旧航线共用奇努伊柜台，落点和停机点不同。
      const flights = new Map([[2000, [105, 93]], [5543, [20, 24]], [4000, [92, 58]], [5100, [39, 38]]]);
      // 兼容旧传送表，杭得拒绝进矿时只显示对白，不会送去天空之岛。
      d.warps = d.warps.filter((e: number[]) => !(e[0] === 7109 && e[1] === 24 && e[2] === 4 && e[3] === 30691));
      // 五楼石柱不可穿过，上六楼只有浦鲁德（25,8）能放行。
      d.warps = d.warps.filter((e: number[]) => !(e[0] === 31705 && e[1] === 25 && e[2] === 3 && e[3] === 31706));
      d.warps = (d.warps as (number | string)[][]).map((e) => {
        if (e[6] === 3 && (e[0] === 6000 || e[3] === 6000)) {
          const fromHub = e[0] === 6000;
          const landing = flights.get(Number(fromHub ? e[3] : e[0]));
          if (landing) return fromHub
            ? [6000, 44, 81, e[3], ...landing, ...e.slice(6)]
            : [...e.slice(0, 3), 6000, 42, 84, ...e.slice(6)];
        }
        if (typeof e[6] !== 'string') return e;
        this.navSays.set(`${e[0]},${e[1]},${e[2]}`, e[6]);
        return [...e.slice(0, 6), 1, e[7] ?? 0];
      });
      // 白狼、暗灵试炼末战旧字段写着 60312，实际按事件回公会或留在试炼内，不能借道去蒙达。
      d.warps = d.warps.filter((e: number[]) => !((e[0] === 8219 || e[0] === 8221) && e[3] === 60312));
      // 旧表漏了萨伊洛三楼守门兽。带飞龙蛋时进入另一张四楼，放行条件由守门兽检查。
      for (const dest of [60066, 60069]) {
        if (d.names[dest] && !d.warps.some((e: number[]) => e[0] === 60065 && e[3] === dest))
          d.warps.push([60065, 74, 57, dest, 32, 38, 3, 1]);
      }
      // 漆黑洞窟三位守门人只送过同图隔墙，旧传送表漏掉这些门。genout/wpm_<图>_<x>_<y>
      for (const [floor, x, y, tx, ty] of [[300,103,228,105,228], [32016,31,39,31,37], [32021,31,51,32,47]]) {
        if (d.warps.some((e: number[]) => e[0] === floor && e[1] === x && e[2] === y && e[3] === floor)) continue;
        if (d.warps.some((e: number[]) => e[3] === (floor === 300 ? 32001 : floor)))
          d.warps.push([floor, x, y, floor, tx, ty, 3, 1]);
      }
      // 100/sb_dan.arg：战胜唐后到同层内间。直接追踪梦德也需过此门。
      if (d.names[11107] && !d.warps.some((e: number[]) => e[0] === 11107 && e[1] === 23 && e[2] === 41))
        d.warps.push([11107, 23, 41, 11107, 23, 35, 3, 1]);
      // genout/wpm_10202_22_28 和 _32 仅查通行证，不在门口卖票。由持证检查决定是否可用。
      for (const [y,ty] of [[28,33],[32,27]]) {
        if (d.names[10202] && !d.warps.some((e:number[])=>e[0]===10202 && e[1]===22 && e[2]===y && e[3]===10202))
          d.warps.push([10202,22,y,10202,21,ty,3,0]);
      }
      // 300/sb_hpa.arg：深红九楼打赢火的守护兽后传到同层门内。旧传送表只收跨层守卫。
      if (d.names[30016] && !d.warps.some((e: number[]) => e[0] === 30016 && e[1] === 26 && e[2] === 66))
        d.warps.push([30016, 26, 66, 30016, 26, 63, 3, 1]);
      // genout/wpm_20301_200_39：拉特拉的守门人送过同图栅栏（200,39 → 200,41），旧传送表只收跨层守门人。
      if (d.names[20301] && !d.warps.some((e: number[]) => e[0] === 20301 && e[1] === 200 && e[2] === 39 && e[3] === 20301))
        d.warps.push([20301, 200, 39, 20301, 200, 41, 3, 1]);
      // genout/wpm_21003_34_10：琉璃三楼由大地的审判送过隔墙，落点向北一步才通往四楼。
      if (d.names[21003] && !d.warps.some((e: number[]) => e[0] === 21003 && e[1] === 34 && e[2] === 10 && e[3] === 21003))
        d.warps.push([21003, 34, 10, 21003, 34, 7, 3, 1]);
      // 进化研究所门卫把持宣传文件的角色送至隔墙后，起点和落点都在 1209。
      if (d.pure80 && d.names[1209] && !d.warps.some((e: number[]) => e[0] === 1209 && e[1] === 27 && e[2] === 35 && e[3] === 1209))
        d.warps.push([1209, 27, 35, 1209, 25, 35, 3, 1]);
      this.floors = d;
    }).catch(() => { this.floorsLoading = null; });
    return this.floorsLoading;
  }
  /** 地图名（不知道就写编号） */
  floorName(floor: number): string { return this.floors?.names[String(floor)] ?? `地图 ${floor}`; }
  /** 正在带路去哪；null 是没在带路 */
  nav: { floor: number; x: number; y: number; label: string; talk?: boolean; training?: boolean; returnBy?: number; leaveDragonCave?: boolean; ocean?: number; dockedAt?: number } | null = null;
  /** 任务追踪的目标（小地图、整张地图上闪的点）；不会自己走，点“前往”才走 */
  goal: { floor: number; x: number; y: number; label: string } | null = null;
  setGoal(g: { floor: number; x: number; y: number; label: string } | null) { if (phoenixEntrance(this.goal) !== phoenixEntrance(g)) this.doors = null; this.goal = g; if (g) void this.loadFloors(); }
  // 同一张图上队友和小地图会反复查询任务门。传送表只加载一次，按出发地图索引，保留原顺序。
  private byFloor = new Map<number, number[][]>();
  private warpsFrom(floor: number) {
    // 第一次带路时才按起点建索引，保留原表顺序（同距离时优先走原来的门）。
    if (!this.byFloor.size && this.floors) {
      for (const e of this.floors.warps) {
        // 同格还登记了矿坑五楼回程的反向边，实际只会到一楼；不能从一楼回岛抄近路。
        if (e[0] === 300 && e[1] === 444 && e[2] === 494 && e[3] === 31205) continue;
        const list = this.byFloor.get(e[0]);
        if (list) list.push(e); else this.byFloor.set(e[0], [e]);
      }
    }
    return this.byFloor.get(floor) ?? [];
  }
  // 东吉鲁山岭几个出口都回吉鲁岛，但只有 30105 的落点 (452,223) 能步行到达那村。
  // 从山里重新带路时还没有岛上的分区记录，地图指示和自动走路都先经这个出口。
  private danaPass(from: number, to: number) {
    if (![5100, 5101, 5103, 5105, 5106, 5107].includes(to)) return null;
    if (from === 30101) return 30103;
    return from === 30103 ? 30105 : null;
  }
  // 去伊拉：福村步行出口和两个航班都到 300，只有北吉鲁航班直接到北山入口那一片。
  // 巴那姆一楼的四个楼梯通往同一张图的不同区域，只有 (45,30) 接着通往地下二楼。
  private fireExit(from: number, to: number) {
    // 青蛙王子从 30503 经另一侧入口 30015 更近，但经过巴那姆仍要选 (45,30)。
    const deepRed = to === 30001 || to === 30008 || to === 30016;
    if (!deepRed && to !== 30504 && to !== 30011) return;
    return this.warpsFrom(from).find(e => {
      if (deepRed && from === 30501) return e[3] === 30502;
      if (deepRed && from === 30502) return e[3] === 30001;
      if (to === 30504) {
        // 从深红守门人所在楼层先经吉鲁岛湖畔，避免进入深红绕行。
        if (from === 30502) return e[3] === 30501;
        if (from === 30501) return e[3] === 300;
        if (from === 300 && e[3] === 30504) return true;
        if (from === 30509) return e[3] === 30510 && e[1] === 10;
        if (from === 30510) return e[3] === 30509 && e[1] === 46;
      }
      if (from === 5000) return e[3] === 300 && e[4] === 166 && e[5] === 94;
      if (from === 30401 || from === 30402) return e[3] === from + 1;
      if (from === 30505) return e[3] === 30506 && e[4] === 42 && e[5] === 32;
      if (from === 30506) return e[3] === 30507;
      return false;
    });
  }
  // 山顶只通飞龙迷宫。普通四楼的三楼出口在另一块，不能沿楼梯走出去。
  private needsMazeExit(from: number, to: number) {
    // 欧乐村和十二宫只有大使的单程入口，交解药时须回记录点。
    if (from>=51000 && from<=51108 && (to<51000 || to>51108)) return true;
    // 聊天室门票登出会消失，没有原村门票就无法再找向导离场。
    if (from>=110 && from<=116 && (to<110 || to>116) && this.roomExit()===0) return true;
    // 现代波拉岛东侧的慰灵碑只有单向入口；岛上没有通往米兰达机场的门。
    if (from === 5540 && (to !== 5540 || (this.nav && this.nav.x < 519)) && this.self && this.map?.floor === from &&
        this.self.gx >= 519 && this.self.gx <= 559 && this.self.gy >= 563 && this.self.gy <= 594)
      return !this.floodRegion().has('409,623');
    // 黄泉入口是祭司单向传送，两个内层只能往返，拿完家书需回记录点。
    if ((from === 8122 || from === 8123) && to !== 8122 && to !== 8123) return true;
    // 玄黄 6 楼 (3~6,38) 只往南送。越过后到 15 楼的所有楼梯都回不到 5 楼。
    if (from >= 11206 && from <= 11215 && (to < 11206 || to > 11215))
      return from !== 11206 || (!!this.self && !this.floodRegion().has('5,31'));
    if (to === 60066 || to === 60067 || to === 60068) return false;
    return from === 60068 || from === 60067 || (from === 60066 && !this.floodRegion().has('32,38'));
  }
  private doors: { from: number; to: number; value: { next: number; tiles: [number, number][] } | null } | null = null;
  /** 目标不在这张图：下一张该去哪张图、这张图上通往它的门 */
  // 吉鲁岛东西两块共用楼号，西北目标不能按最近的回岛楼梯原路折返。
  private giiruWestExit(from: number, goal: { floor: number; x: number; y: number }, region?: Set<string>) {
    // 千年花和酿酒花在飞龙洞西侧，福尔德村的西吉鲁航班直达这一区域。
    if (from===5000 && goal.floor===300 && ((goal.x===151 && goal.y===239) || (goal.x===156 && goal.y===296)))
      return this.warpsFrom(from).find(e=>e[3]===300 && e[4]===159 && e[5]===296 && e[6]===3);
    if (goal.floor !== 300 || goal.x !== 159 || goal.y !== 116) return;
    if (from === 300) {
      if (!region?.has('398,183') || region.has('272,134')) return;
    } else if (from < 30201 || from > 30205) return;
    const next = from === 300 ? 30201 : from === 30205 ? 300 : from + 1;
    return this.warpsFrom(from).find(e => e[3] === next && (!region || region.has(`${e[1]},${e[2]}`)));
  }

  // 奇努伊两侧的海底通路有 35～40 级怪。低等级跨岛且全队票钱够时走加美航空。
  travelPlayer: () => {level?: number; gold?: number} = () => ({});
  private tunnelEntry(from:number,to:number) {
    if (from===1100 && garukaDestination(to)) return 10201;
    if (from===200 && (kaoDestination(to) || to===10201 || to===10202 || to===10204)) return 10203;
    const level=this.travelPlayer().level;
    if (!level || level>=40) return;
    if (garukaDestination(to)) return from===2000 ? 100 : from===100 ? 1100 : undefined;
    if (sainasDestination(to)) return from===4000 ? 200 : from===200 ? 10203 : undefined;
  }
  private islandFlight(from: number, to: number) {
    if (from!==100 && from!==200 && from!==2000 && from!==4000 && from!==6000) return;
    const {level,gold}=this.travelPlayer();
    if (!level || level>=40 || (gold??0)<(from===6000?1000:2000)*Math.max(this.party.length,1)) return;
    const pass=this.roomItems()?.includes(2422), target=this.nav??this.goal;
    if (pass && this.tunnelEntry(from,to)) return;
    const south=to===10202 && target && tunnelSouth(target.x,target.y);
    const first=sainasDestination(to) ||
      (!pass && (to===10201 || to===10204 || (to===10202 && !south)));
    const second=garukaDestination(to) || (!pass && (to===10203 || south));
    if (!first && !second) return;
    let next;
    if (from===6000) next=first?2000:4000;
    else if (first && from===200) next=4000;
    else if (second && from===100) next=2000;
    else if (first && from===4000 || second && from===2000) next=6000;
    if (next) return this.warpsFrom(from).find(e=>e[3]===next);
  }
  private goalDoors(): { next: number; tiles: [number, number][] } | null {
    const g = this.goal, m = this.map;
    if (!g || !m || g.floor === m.floor || !this.floors) return null;
    const from = m.floor, to = g.floor;
    const flight = this.islandFlight(from,to);
    if (flight) return { next: flight[3], tiles: [[flight[1],flight[2]]] };
    const entry = this.roomItems()?.includes(2422) && this.tunnelEntry(from,to);
    if (entry) {
      const tiles=this.warpsFrom(from).filter(e=>e[3]===entry).map(([,x,y]):[number,number]=>[x,y]);
      if (tiles.length) return {next:entry,tiles};
    }
    const west = this.giiruWestExit(from, g);
    if (west) return { next: west[3], tiles: [[west[1], west[2]]] };
    if (this.doors?.from === from && this.doors.to === to && ![10007,11107,20807,10202].includes(from) && to!==10202) return this.doors.value;
    if (from === 60066 && !this.self) return null;
    const potExit = to === 30504 && ![300, 30509, 30510].includes(from) && this.fireExit(from, to);
    if (potExit) return { next: potExit[3], tiles: [[potExit[1], potExit[2]]] };
    const next = this.needsMazeExit(from, to) ? null : this.nextFloor(from, this.danaPass(from, to) ?? to);
    if (from===10202 && this.self && next && tunnelSouth(this.self.gx,this.self.gy)!==(next===10203))
      return {next:10202,tiles:[[22,next===10203?28:32]]};
    const tiles: [number, number][] = [];
    if (next != null) for (const e of this.warpsFrom(from)) if (e[3] === next) tiles.push([e[1], e[2]]);
    this.doors = { from, to, value: next == null ? null : { next, tiles } };
    return this.doors.value;
  }
  /** 走过的图上被墙隔开的每一块：块里有哪些传送格（出口、落脚点，"x,y"）。12-16 老板：阿鲁姆山洞窟地下 1 楼
   *  锻冶场入口那块从洞口走不过去，要先下 2 楼再从别的楼梯上来；原来只按「图连图」搜，搜不出这种绕路 */
  private navRegions = new Map<number, Set<string>[]>();
  private navAt = 0;
  // 切图、离开战斗后，附近人物由服务端分批重发。只给身边尚未出现的目标留三个导航周期。
  private nearbyUntil = 0;
  expectNearby() { this.nearbyUntil = performance.now() + 1800; }
  private navFloor = -1;
  private navVisits = new Map<number | string, number>();
  /** 这次带路里，目标那张图上走不到目标的块（记块里的出口、落脚点）。12-17 老板抓格鲁西斯：吉鲁岛被山隔成几块，
   *  进山洞后挑了最近的「回吉鲁岛」出口又落回原来那块，来回进出；找路时不再落进这些块 */
  private navDead: Set<string>[] = [];
  private navGoalRegion?: Set<string>;
  private navTries = 0;
  /** 带路的进展（出发、到了、走不到），界面上显示 */
  onNav: (text: string, done: boolean) => void = () => {};
  onMazeExit: (label: string) => Promise<boolean> = async () => false;
  /** 带我去 floor 的 (x,y)（走到它旁边 1 格内就算到）。跨地图时按传送表一张图一张图走，路上遇敌打完接着走 */
  async navigateTo(floor: number, x: number, y: number, label = '', talk: boolean | 'training' = false) {
    await this.loadFloors();
    if (!this.floors || this.isFollower) {
      this.navCancel();
      this.onNav(this.isFollower ? '正在跟随队长，请让队长带路或先离队' : '地图路线加载失败，请再点前往重试', true);
      return;
    }
    this.nav = { floor, x, y, label: label || `${this.floorName(floor)} ${x},${y}` };
    // 练级引导也会过守卫，抵达出没区时不与站在目标格的 NPC 交谈。
    if (talk==='training') this.nav.training = true;
    else if (talk) this.nav.talk = true;
    this.navTries = 0; this.navAt = 0; this.navFloor = -1; this.navVisits.clear(); this.navDead = []; this.navGoalRegion = undefined; this.navTalked.clear(); this.navWaitAt = 0; this.navYesUntil = 0;
    this.pendingTalk = null; this.path = []; this.endHoldWalk();
    this.onNav(`带路：去 ${this.nav.label}`, false);
  }
  navCancel() { if (this.nav) { this.nav = null; this.onNav('', true); } }
  private isWarp(x: number, y: number) {
    const m = this.map; if (!m) return false;
    const ev = this.eventAt.get(y * m.w + x);
    return !!ev && WARP_EVENTS.has(ev);
  }
  private navSaidAt = 0;
  /** 守卫暗号："图,x,y" → 暗号（传送表里这种边第 7 项记成 1） */
  private navSays = new Map<string, string>();
  /** 说暗号的守卫（[图, 守卫x, 守卫y, 去的图, x, y, 暗号]）：走到守卫旁边一格，面朝它说暗号，服务端把全队传过去 */
  private navSay(step: number[]) {
    const m = this.map!, me = this.self!, gx = step[1], gy = step[2], say = this.navSays.get(`${step[0]},${gx},${gy}`) ?? '';
    if (Math.max(Math.abs(me.gx - gx), Math.abs(me.gy - gy)) <= 1) {
      const now = performance.now();
      const key = `say:${m.floor},${gx},${gy}`, last = this.navTalked.get(key);
      if (last && now - last.at < 4000) return;
      const nav = this.nav;
      if (step[7] && last) {
        this.nav = null;
        this.onNav('暗号未能通行，请检查任务进度和队伍条件后再点前往', true);
        return;
      }
      this.navTalked.set(key, { n: 1, at: now });
      const dir = DIRS.findIndex(([x, y]) => x === Math.sign(gx - me.gx) && y === Math.sign(gy - me.gy));
      if (dir >= 0) { me.face(dir); this.onTurn(dir); }
      setTimeout(() => { if (this.nav === nav && this.map === m) this.onSay(say); }, 300);
      this.onNav(`带路：对守卫说暗号「${say}」，去 ${this.floorName(step[3])}`, false);
      return;
    }
    const near = new Set<number>();
    for (const [dx, dy] of DIRS) { const x = gx + dx, y = gy + dy; if (this.walkable(x, y) && !this.isWarp(x, y)) near.add(y * m.w + x); }
    const p = this.farPath(near);
    if (!p && this.stopAtNpc(near, this.nav!.label)) return;
    if (!p) { this.nav = null; this.onNav(`走不到 ${this.floorName(m.floor)} 的守卫那里`, true); return; }
    this.path = p;
    this.onNav(`带路：去 ${this.nav!.label}（先找守卫说暗号）`, false);
  }
  /** 带路时找人说话的记录："图,x,y" → 说过几次、最后一次什么时候 */
  private navTalked = new Map<string, { n: number; at: number }>();
  private navWaitAt = 0;
  private navYesUntil = 0;
  /** 带路时刚跟传送员说了话：服务端弹「要不要去」就替老板答是（外面 onWindow 里问） */
  /** 对话窗关了：刚说过话的计时从现在算（12-17 实测：老板答话超过 15 秒，答完带路马上判「要条件」停掉，比服务端传送还快） */
  navTalkTouch() { const now = performance.now(); for (const t of this.navTalked.values()) t.at = now; }
  navAutoYes(): boolean { const ok = !!this.nav && performance.now() < this.navYesUntil; if (ok) this.navYesUntil = 0; return ok; }
  /** 要对话才传送的（[图, x, y, 去的图, x, y, 走法, 有关卡]）。12-17 老板：别的图的任务点很多导航不了——
   *  海底通路、伊尼机场飞龙航空、各处守门人都是这种。走法 2 不要条件，自动答是；走法 3 要付钱、要打或要任务，让老板自己答 */
  private navTalk(step: number[]) {
    const m = this.map!, me = this.self!, gx = step[1], gy = step[2], key = `${step[0]},${gx},${gy}`, to = this.floorName(step[3]), sameFloor = step[0] === step[3];
    let a: Actor | null = null;
    const giiru = step[0] === 5000 && step[3] === 300 && step[6] === 3
      ? (step[4] === 166 ? '北吉鲁区' : '西吉鲁区') : null;
    const flight = step[6] === 3 && (step[0] === 6000 || step[3] === 6000);
    if (flight) {
      for (const actor of this.actors.values()) {
        if (actor.root.visible && actor.data.kind !== 1 && actor.data.kind !== 3 && actor.data.kind !== 13 && actor.data.name === '加美航空') { a = actor; break; }
      }
    } else for (let r = 0; r <= 2 && !a; r++) for (let dy = -r; dy <= r && !a; dy++) for (let dx = -r; dx <= r && !a; dx++) a = this.npcActorAt(gx + dx, gy + dy);
    const now = performance.now(), t = this.navTalked.get(key) ?? { n: 0, at: 0 };
    if (!a) {
      // 人不在（飞机、船飞走了）：走到它停的地方等它回来
      if (Math.max(Math.abs(me.gx - gx), Math.abs(me.gy - gy)) > 3) {
        const near = new Set<number>();
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const x = gx + dx, y = gy + dy; if (this.walkable(x, y) && !this.isWarp(x, y)) near.add(y * m.w + x); }
        const p = this.farPath(near);
        if (!p && this.stopAtNpc(near, this.nav!.label)) return;
        if (!p) { this.nav = null; this.onNav(sameFloor ? '走不到守门人那里' : `走不到去 ${to} 的人那里`, true); return; }
        this.path = p; this.navWaitAt = 0;
        this.onNav(sameFloor ? `带路：去 ${this.nav!.label}（先找守门人过关）` : `带路：去 ${this.nav!.label}（先找人去 ${to}）`, false);
        return;
      }
      this.navWaitAt ||= now;
      if (now - this.navWaitAt > 120000) { this.nav = null; this.onNav(`等了两分钟，去 ${to} 的人没回来`, true); return; }
      this.onNav(`带路：等去 ${to} 的飞机/船回来`, false);
      return;
    }
    this.navWaitAt = 0;
    if (t.n && now - t.at < 15000) return;   // 刚说过：等服务端传送或老板答话
    if (t.n >= (step[6] === 2 ? 2 : 1)) {
      this.nav = null;
      this.onNav(step[6] === 2 ? `${a.data.name} 没把你传去 ${to}`
        : sameFloor ? `没通过 ${a.data.name}：请先对话或战斗过关（可能需要单人、任务条件或道具），办好后再点前往`
        : `没过去 ${to}：${a.data.name} 那里要条件（任务、道具、钱或者打赢它）。办好了再点前往`, true);
      return;
    }
    if (!this.talkTo(a, { key, n: t.n + 1, autoYes: step[6] === 2 })) { this.nav = null; this.onNav(`走不到${a.data.name}旁边`, true); return; }
    if (flight || giiru) { this.onNav(`加美航空：请选择「${giiru ?? to}」，落地后继续带路。`, false); return; }
    this.onNav(step[6] === 2 ? `带路：找 ${a.data.name} 去 ${to}`
      : sameFloor ? `带路：请与 ${a.data.name} 对话或战斗过关，通过后继续带路`
      : `带路：找 ${a.data.name} 去 ${to}（要付钱、打一架或要任务条件，你自己选；过去后接着带路）`, false);
  }
  /** 带路时对守卫说话（外面接到聊天发送） */
  onSay: (text: string) => void = () => {};
  /** 从自己站的地方把这一块走一遍：记下块里有哪些传送格（出口和落脚点，不穿过传送格），存进 navRegions */
  private floodRegion(start: { gx: number; gy: number } = this.self!): Set<string> {
    const m = this.map!, W = m.w, H = m.h;
    // 每格一个标记，进搜索前标好传送和落脚点，不在内层循环反复查整张表。
    const SEEN = 1, EXIT = 2, LAND = 3;
    const cells = new Uint8Array(W * H), q = new Int32Array(W * H);
    for (const e of this.floors?.warps ?? []) if (e[3] === m.floor) cells[e[5] * W + e[4]] = LAND;
    for (const e of this.warpsFrom(m.floor)) cells[e[2] * W + e[1]] = EXIT;
    for (const [k, ev] of this.eventAt) if (WARP_EVENTS.has(ev)) cells[k] = EXIT;
    const s = start.gy * W + start.gx;
    let h = 0, t = 0; cells[s] = SEEN; q[t++] = s;
    const got = new Set<string>([`${start.gx},${start.gy}`]);
    while (h < t) {
      const k = q[h++], x = k % W, y = (k / W) | 0;
      for (let d = 0; d < 8; d++) {
        const nx = x + DIRS[d][0], ny = y + DIRS[d][1];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const nk = ny * W + nx;
        const kind = cells[nk];
        if (kind === SEEN) continue;
        // 斜线不能穿墙角。出口格即使标了挡路也可以踩到，但不能穿过它。
        if (DIRS[d][0] && DIRS[d][1] && (!this.walkable(nx, y) || !this.walkable(x, ny))) continue;
        if (kind !== EXIT && !this.walkable(nx, ny)) continue;
        if (kind === EXIT || kind === LAND) got.add(`${nx},${ny}`);
        cells[nk] = SEEN;
        if (kind !== EXIT) q[t++] = nk;
      }
    }
    const list = (this.navRegions.get(m.floor) ?? []).filter((c) => ![...c].some((xy) => got.has(xy)));
    list.push(got);
    this.navRegions.set(m.floor, list);
    return got;
  }
  private tunnelBlocked(e:number[],to:number,goal:{x:number;y:number}|null,pass:boolean,x?:number,y?:number) {
    if (pass) return false;
    if (e[0]===10202) {
      if (e[3]===10202) return true;
      return x!==undefined && y!==undefined && tunnelSouth(x,y)!==(e[3]===10203);
    }
    if (e[3]!==10202 || e[0]===10204) return false;
    // 无证不可借二楼跨岛。去仪式或练级点时只走目标所在一侧的入口。
    if (to!==10202 && to!==10204) return true;
    const south=to===10202 && !!goal && tunnelSouth(goal.x,goal.y);
    return south !== (e[0]===10203);
  }
  /** 按块找路：状态是「在哪张图的哪个落脚点」。现在这块的出口按实际走得到的算；走过的图按记下的块算；
   *  没走过的图先当整张图连通。返回现在要踩的那条传送 [从图,x,y,到图,x,y]，找不到返回 null */
  private routeStep(to: number, here: Set<string>, avoidDead = true, gate = false): number[] | null {
    const m = this.map, me = this.self;
    if (!m || !me) return null;
    const entrance = to === 20309 ? phoenixEntrance(this.nav) : undefined;
    const pass = !!this.roomItems()?.includes(2422);
    // 探明二层后多算一次同层过关，跨海绕行与持证直达可能同跳数。优先附近的入口。
    if (pass) {
      const entry = this.tunnelEntry(m.floor,to);
      if (entry) {
        const door = this.warpsFrom(m.floor).find(e=>e[3]===entry && here.has(`${e[1]},${e[2]}`));
        if (door) return door;
      }
    }
    const startKey = `${m.floor}:${me.gx},${me.gy}`;
    const first = new Map<string, number[]>();
    const seen = new Set<string>([startKey]);
    const q: [number, number, number, string][] = [[m.floor, me.gx, me.gy, startKey]];
    for (let head = 0; head < q.length; head++) {
      const [f, x, y, key] = q[head];
      const region = key === startKey ? here : this.navRegions.get(f)?.find((c) => c.has(`${x},${y}`));
      const exit = this.allowedExit(f,x,y);
      for (const e of this.warpsFrom(f)) {
        if (entrance && e[3] === to && f !== entrance) continue;
        if (restrictedShortcut(f, e[3], to, exit)) continue;
        if ((f===10202 || e[3]===10202) && this.tunnelBlocked(e,to,this.nav,pass,x,y)) continue;
        if ((!gate && e[7] === 1) || (region && !region.has(`${e[1]},${e[2]}`))) continue;
        // 未探索的落脚区不能借用目标区的出口。当前脚下已走得到的出口则可能是两区共用的楼梯。
        if (f === to && key !== startKey && this.navGoalRegion?.has(`${e[1]},${e[2]}`)) continue;
        const nk = `${e[3]}:${e[4]},${e[5]}`;
        if (seen.has(nk)) continue;
        seen.add(nk);
        const fe = key === startKey ? e : first.get(key)!;
        first.set(nk, fe);
        if (e[3] === to) {
          const landing = `${e[4]},${e[5]}`;
          if (this.navGoalRegion ? this.navGoalRegion.has(landing) : !avoidDead || !this.navDead.some(c => c.has(landing))) return fe;
        }
        q.push([e[3], e[4], e[5], nk]);
      }
    }
    return null;
  }
  /** 地图之间怎么走：按传送表广度搜索，返回下一张要去的图 */
  private nextFloor(from: number, to: number): number | null {
    return this.nextFloorBy(from, to, false) ?? this.nextFloorBy(from, to, true);
  }
  private nextFloorBy(from: number, to: number, gate: boolean): number | null {
    const entrance = to === 20309 ? phoenixEntrance(this.goal) : undefined;
    const pass = !!this.roomItems()?.includes(2422);
    const prev = new Map<number, number>([[from, from]]), q = [from];
    for (let head = 0; head < q.length; head++) {
      const f = q[head];
      if (f === to) break;
      const exit = this.allowedExit(f,f===from?this.self?.gx:undefined,f===from?this.self?.gy:undefined);
      for (const e of this.warpsFrom(f)) {
        if (entrance && e[3] === to && f !== entrance) continue;
        if (restrictedShortcut(f, e[3], to, exit)) continue;
        if ((f===10202 || e[3]===10202) && this.tunnelBlocked(e,to,this.goal,pass,f===from?this.self?.gx:undefined,f===from?this.self?.gy:undefined)) continue;
        if ((gate || e[7] !== 1) && !prev.has(e[3])) { prev.set(e[3], f); q.push(e[3]); }
      }
    }
    if (!prev.has(to)) return null;
    let f = to; while (prev.get(f) !== from) f = prev.get(f)!;
    return f;
  }
  /** 整张图上的远路：从自己走到 targets 里最近的一格（不路过别的传送格）。返回方向序列，走不到返回 null */
  private farPath(targets: Set<number>, throughNpc = false): number[] | null {
    const m = this.map, me = this.self;
    if (!m || !me) return null;
    const W = m.w, H = m.h, s = me.gy * W + me.gx;
    if (targets.has(s)) return [];
    if (!targets.size) return null;
    // 一个字节记下到达方向（1~8），倒走即可还原路线。目标可以是出口或被占的格子，最后标。
    const BLOCKED = -1, TARGET = -2;
    const cells = new Int8Array(W * H), q = new Int32Array(W * H);
    for (const [k, ev] of this.eventAt) if (WARP_EVENTS.has(ev)) cells[k] = BLOCKED;
    // 和实际迈步一样，窄道可穿过队友。只把近处看得见的 NPC 标成障碍。
    if (!throughNpc) for (const a of this.actors.values()) {
      if (a === me || Math.abs(a.gx - me.gx) + Math.abs(a.gy - me.gy) >= 4) continue;
      if (this.npcAt(a.gx, a.gy)) cells[a.gy * W + a.gx] = BLOCKED;
    }
    for (const k of targets) cells[k] = TARGET;
    let h = 0, t = 0, end = -1; cells[s] = 1; q[t++] = s;
    while (h < t && end < 0) {
      const k = q[h++], x = k % W, y = (k / W) | 0;
      for (let d = 0; d < 8; d++) {
        const nx = x + DIRS[d][0], ny = y + DIRS[d][1];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const nk = ny * W + nx;
        const kind = cells[nk];
        if (kind !== TARGET && (kind !== 0 || !this.walkable(nx, ny))) continue;
        if (DIRS[d][0] && DIRS[d][1] && (!this.walkable(nx, y) || !this.walkable(x, ny))) continue;
        cells[nk] = d + 1;
        if (kind === TARGET) { end = nk; break; }
        q[t++] = nk;
      }
    }
    if (end < 0) return null;
    const out: number[] = [];
    for (let k = end; k !== s;) {
      const d = cells[k] - 1;
      out.push(d);
      k -= DIRS[d][0] + DIRS[d][1] * W;
    }
    return out.reverse();
  }
  // 魔龙阵各房间隔墙，错误出口都送回一楼 (69,75)。按通关顺序找当前房间能走到的最远一扇门。
  private dragonExit(floor: number, region: Set<string>) {
    const doors = floor === 60072 ? ['69,60', '69,48', '59,24', '44,24', '19,34', '19,58', '32,72', '44,72']
      : floor === 60073 ? ['69,37', '69,24', '34,24', '19,24', '57,72', '69,72', '19,60', '19,48', '44,48']
      : ['59,72', '34,72', '19,72', '19,36', '32,24', '57,24', '69,35', '59,48', '44,48'];
    const door = doors.reverse().find(xy => region.has(xy));
    return this.warpsFrom(floor).find(e => `${e[1]},${e[2]}` === door);
  }

  // 萨伊洛飞龙迷宫的每个房间只有前后两扇门。按通往守卫区的顺序倒查，跳过原路返回的门。
  private summitExit(floor: number, region: Set<string>) {
    const exits = floor === 60066 ? ['41,35', '37,17', '19,29', '8,35', '30,7', '51,29']
      : ['93,38', '45,34', '39,60', '29,48', '56,23', '104,50'];
    const door = exits.find(xy => region.has(xy));
    return this.warpsFrom(floor).find(e => `${e[1]},${e[2]}` === door);
  }

  roomItems: () => number[] | undefined = () => undefined;
  // 阿布、梦德和龙穴七楼的出口都在守卫后面。未过关从楼梯原路回去，过关后直接出洞。
  // 预览后续楼层时只会从六楼进入，梦德左右两侧的商店与北口相通。
  private allowedExit(floor:number,x?:number,y?:number) {
    if (floor===10007) return y===undefined || y>39 ? 10006 : 100;
    if (floor===11107) return x===undefined || y===undefined || (x>=17 && x<=29 && y>=41) ? 11106 : 100;
    if (floor===20807) return x===undefined || y===undefined || (x<=12 && y>=36) ? 20806 : 200;
    if (floor===110) return this.roomExit();
  }
  private roomExit() {
    const ids=this.roomItems();
    if(!ids)return;
    const village=ids.find(n=>n>=2521&&n<=2524);
    if(village)return 1012+(village-2521)*1000;
    return ids.some(n=>n>=2597&&n<=2601) ? 130 : 0;
  }
  oceanAccess = () => 0;
  // Choose only landings connected to the requested part of the seabed.
  private oceanRoute(x:number,y:number) {
    const mask=this.oceanAccess();
    if(!(mask&1)) return 0;
    if(x>=257 && x<=281 && y>=102 && y<=126) return mask&2 ? 1 : 0;
    if(x>=234 && x<=243 && Math.abs(y-264)<=2) return mask&4 ? 2 : 0;
    if(x>=144 && x<=208 && y>=383 && y<=478) return mask&8 ? 3 : mask&4 ? 2 : 0;
    if(Math.abs(x-189)<=5 && Math.abs(y-513)<=5) return mask&16 ? 4 : mask&8 ? 3 : mask&4 ? 2 : 0;
    return 0;
  }
  oceanChoice(seq:number) {
    const nav=this.nav;
    if(!nav?.ocean) return 0;
    if(seq===28866 && nav.ocean===-1) { nav.ocean=0; return 1; }
    if(seq!==28860 || nav.ocean<1) return 0;
    const pick=nav.ocean+1;
    nav.ocean=0; // A declined fare or failed trip falls back to walking.
    return pick;
  }
  // 封印迷宫两套地图均每四层重复。直下的近路会进死路，再回第一层。
  // 走正确的同层传送到楼梯区，反向也沿这组传送返回。未在主路时仍用普通寻路。
  private sealExit(floor: number, goal: number, region: Set<string>) {
    const base = floor >= 30621 && floor <= 30628 ? 30621 : floor >= 30611 && floor <= 30618 ? 30611 : 0;
    if (!base || goal === floor || (base === 30621 ? goal !== 30620 : goal < 30611 || goal > 30619)) return;
    const i = (floor-base)%4;
    const forward = base === 30621 || goal > floor;
    const portal = forward ? ['7,23','16,25','26,29','43,20'] : ['8,4','7,13','34,8','7,42'];
    const stairs = forward ? ['44,4','40,14','35,41','43,40'] : ['25,22','25,25','24,23','28,25'];
    const exit = region.has(stairs[i]) ? stairs[i] : portal[i];
    if (region.has(exit)) return this.warpsFrom(floor).find(e => `${e[1]},${e[2]}` === exit);
  }
  private questExit() {
    const n = this.nav;
    // 只踩明确要求传送的任务格。上楼后的落脚点、遇敌区和同格的守卫仍要停在旁边。
    return n?.talk && n.floor === this.map?.floor &&
      ((n.floor === 30504 && n.x === 22 && n.y === 19 && /^看守者房间出口(?:（|$)/.test(n.label)) ||
       (n.floor === 60207 && n.x === 55 && n.y === 16 && /^跳点(?:（|$)/.test(n.label)));
  }
  private loadMapEvents(m: MapData) {
    this.eventAt.clear();
    for (const [x, y, ev] of m.events ?? []) this.eventAt.set(y * m.w + x, ev);
    for (const [k, ev] of this.serverEvents.get(m.floor) ?? []) { if (ev) this.eventAt.set(k, ev); else this.eventAt.delete(k); }
    this.clearOldDoors(m);
  }
  private clearOldDoors(m: MapData) {
    // 瑞尔亚斯旧图把部分门前的一排地板也标成传送点。实踩 58,17 不传，需穿过它到 59,17。
    // 仅清掉真门前没有传送边的旧标记，保留同一位置的条件传送。
    if (m.floor === 7500 && this.floors) {
      const doors = this.warpsFrom(7500);
      for (const [x,y] of [[15,22],[16,22],[31,44],[31,45],[36,34],[37,34],[58,16],[58,17],[64,33],[65,33],[82,29],[82,30],[66,74],[66,75],[39,85],[39,86]]) {
        const key = y*m.w+x;
        if (this.eventAt.get(key) === 3 && !doors.some(e=>e[1]===x && e[2]===y)) this.eventAt.delete(key);
      }
    }
  }
  private navStep() {
    const n = this.nav, m = this.map, me = this.self;
    if (!n || !m || !me) return;
    const now = performance.now();
    if (now - this.navAt < 600) return;
    this.navAt = now;
    this.clearOldDoors(m);
    if ((n.leaveDragonCave && m.floor===300) || this.needsMazeExit(m.floor, n.floor)) {
      if (!n.returnBy) {
        n.returnBy = Infinity;
        void this.onMazeExit(n.label).then(sent => {
          if (this.nav !== n) return;
          if (sent) n.returnBy = performance.now() + 10000;
          else this.navCancel();
        });
      } else if (now > n.returnBy) {
        this.nav = null;
        this.onNav('未能回记录点，请在战斗外由队长重新点前往', true);
      }
      return;
    }
    n.returnBy = undefined;
    n.leaveDragonCave = false;
    // 守卫复位和船只靠岸按实际等待时间截止，不把原地等候算作反复找路。
    if (!this.navWaitAt && ++this.navTries > 400) { this.nav = null; this.onNav(`带路停了：走了很久还没到 ${n.label}`, true); return; }
    const summit = n.floor === 60067 && ((n.x===120 && n.y===117) || n.label.startsWith('布兰恩')) && (m.floor === 60066 || m.floor === 60067);
    const dragon = n.floor === 60072 && n.x === 44 && n.y === 48 && [60072, 60073, 60074].includes(m.floor);
    const deepSea = (m.floor >= 8102 && m.floor <= 8112) || m.floor === 8123;
    // 漩涡入口按贝克任务状态分流；8114 只通原来的门，回去再进也不会变成 8113。
    if (m.floor===8114 && ((n.floor>=7500 && n.floor<=7600) || (n.floor>=8102 && n.floor<=8113)
       || (n.floor>=78 && n.floor<=99) || n.floor===10031)) {
      this.nav=null;
      this.onNav('漩涡入口未放行。需80级并完成成人仪式、伊甸寻根、海贼王的考验和宝箱任务，再接贝克的愿望。',true);
      return;
    }
    if (m.floor !== this.navFloor) {   // 换了图：记一次。同一张图进了好几次说明在两张图之间打转（12-16 花田任务在庄园门口反复进出）
      // 刚上山时允许看见隔壁山头的 NPC，但不能自动踩回刚来的洞口。
      if (m.floor === 20309 && this.navFloor !== -1 && phoenixEntrance(n)) {
        const bird = [...this.actors.values()].find(a => a.data.name === '不死鸟');
        if (phoenixEntrance(n) !== this.navFloor || (bird && (bird.gx !== n.x || bird.gy !== n.y))) {
          this.nav = null;
          this.onNav('已到拉多拉山顶，不死鸟在另一条山路。再点前往才会下山换路。', true);
          return;
        }
      }
      this.navFloor = m.floor;
      // 深海通道和吉鲁岛内有互不连通的分区，先记整张图的到访次数用于下方预查。
      if (m.floor === 300 || deepSea) this.navVisits.set(m.floor, (this.navVisits.get(m.floor) ?? 0) + 1);
      // 吉鲁岛与下列迷宫会反复换层，只有重复落在同一入口才算绕圈。
      const visit = m.floor === 300 || deepSea || dragon || summit || (m.floor >= 30611 && m.floor <= 30628) || m.floor === 32003 || m.floor === 32004 ? `${m.floor}:${me.gx},${me.gy}` : m.floor;
      const c = (this.navVisits.get(visit) ?? 0) + 1; this.navVisits.set(visit, c);
      if (c > 3) { this.nav = null; this.onNav(`带路停了：在 ${this.floorName(m.floor)} 进进出出找不到去 ${n.label} 的路`, true); return; }
    }
    const tearCave = n.floor===8027 || n.floor===8028;
    if(m.floor===200 && (n.floor===817 || tearCave) && n.ocean!==0) {
      const dest=tearCave ? this.oceanRoute(189,513) : this.oceanRoute(n.x,n.y);
      if(dest) {
        n.ocean=dest;
        this.navTalk([200,100,1018,817,n.x,n.y,3]);
        return;
      }
    }
    let region: Set<string> | undefined;
    if (m.floor === n.floor) {
      if (this.questExit()) {
        if (!this.isWarp(n.x,n.y)) { this.nav = null; this.onNav(`没有找到${n.label}的传送点，请重新点前往`, true); return; }
        this.pathToExit(new Set([n.y*m.w+n.x]));
        return;
      }
      // 18 楼两条走廊互不相通，布林帖斯在两侧都能遇到。
      if (m.floor === 32018 && n.x === 24 && n.y === 31 && this.floodRegion().has('39,31')) n.x = 39;
      // 目标格可能站不上去（任务点落在花丛、石头上），旁边能站的也可能是被围死的孤格：
      // 从 1 格往外一圈圈放大（1、2、4、8、12），哪一圈里有走得到的格子就去那里，站进那一圈就算到
      // 12-17 实测（梦幻的洞窟）：目标旁 1~2 格有能站的地方、只是这一块走不到（隔着墙，要踩同图的传送绕过去），
      // 就不再放大圈子，免得站在墙这边就报「到了」；走下面「同一张图但被墙隔开」那段绕路
      let p: number[] | null = null, lastNear: Set<number> | null = null, closeCells = false;
      const targetNpc = this.npcActorAt(n.x, n.y, n.talk);
      if (n.talk && !targetNpc && now < this.nearbyUntil && Math.max(Math.abs(n.x - me.gx), Math.abs(n.y - me.gy)) <= 2) return;
      // 战场换房时，脚下坐标可能先于下一位守灵者到达。保留这次“前往”，等本人出现再 LOOK。
      const hero = m.floor >= 8200 && m.floor <= 8213 && /^(守灵者[一二三四五六七八九十]*|库克|福恩奇邑|斯洛伐特|柯尔特|艾斯克巴|马塔洛夫|路普勒斯)(?:（|$)/.test(n.label);
      // 带路人在两岸轮流停靠。PR 只能邀请正前方一格的 NPC，不能走到两格外就报到达。
      const dock = m.floor === 300 && /^巴那姆湖带路人(?:（|$)/.test(n.label) &&
        ((n.x === 394 && n.y === 340) || (n.x === 407 && n.y === 301));
      const guard = n.talk && (hero || dock ? n.label.split('（')[0] : questGuards.get(`${m.floor},${n.x},${n.y}`));
      const waiting = guard && matchesQuestNpc(n.label,guard) && !matchesQuestNpc(guard,targetNpc?.data.name ?? '');
      for (const reach of dock ? [1] : targetNpc || waiting ? [1, 2] : [1, 2, 4, 8, 12]) {
        if (reach > 2 && closeCells) break;
        const near = new Set<number>();
        for (let dy = -reach; dy <= reach; dy++) for (let dx = -reach; dx <= reach; dx++) {
          const x = n.x + dx, y = n.y + dy;
          if (reach <= 2 && this.npcAt(x, y)) continue;
          if (waiting && !dx && !dy) continue;
          if ((targetNpc || waiting) && reach === 2 && Math.max(Math.abs(dx),Math.abs(dy)) === 2 &&
              ((dx && dy && Math.abs(dx) !== Math.abs(dy)) || this.npcAt(n.x + dx/2, n.y + dy/2))) continue;
          if (this.walkable(x, y) && !this.isWarp(x, y)) near.add(y * m.w + x);
        }
        if (!near.size) continue;
        if (reach <= 2) closeCells = true;
        lastNear = near;
        if (near.has(me.gy * m.w + me.gx)) {
          // 别人刚打赢的守卫会暂时让路。过桥可以直接走，任务要打他时必须等本人回来。
          if (waiting) {
            if (dock) n.dockedAt = undefined;
            if (!this.navWaitAt) {
              this.navWaitAt = now;
              this.onNav(dock ? '带路：等巴那姆湖带路人靠岸后确认组队' : `带路：等${guard}回来后自动对话`, false);
            } else if (now - this.navWaitAt >= (dock ? 180000 : 120000)) {
              this.nav = null;
              this.onNav(dock ? '带路人还没靠岸，请稍后再点前往' : `${guard}两分钟内没有出现，请稍后再点前往`, true);
            }
            return;
          }
          // 刚等来的船还在送上一批乘客。NPC_BUS 到站超过三整秒才解散原队，提前组队会被拒绝。
          if (dock && this.navWaitAt) {
            n.dockedAt ??= now;
            if (now - n.dockedAt < 4500) return;
          }
          if (n.talk && !targetNpc && m.floor === 60303 && n.x === 6 && n.y === 24 && n.label.startsWith('黑豹查拉')) {
            // 原地切换昼夜后，服务端要等附近角色有动作才会马上更新查拉的位置。
            if (!this.navWaitAt) {
              this.navWaitAt = now;
              const d = DIRS.findIndex(([x,y]) => x === Math.sign(n.x-me.gx) && y === Math.sign(n.y-me.gy));
              if (d >= 0) { me.face(d); this.onTurn(d); }
              return;
            }
            if (now - this.navWaitAt < 1000) return;
            this.nav = null;
            this.onNav('查拉只在夜间守洞。带上葳娜的缎带，等到晚上或点日月钟切到夜晚，再点前往。', true);
            return;
          }
          this.nav = null;
          this.onNav(`到了：${n.label}`, true);
          if (targetNpc) {
            // 任务引导只对坐标、名字都相符的 NPC 发起一次普通对话。
            // 清空导航后再 LOOK，不能沿用途中守门人的自动答应状态。
            const {name, gfx, kind} = targetNpc.data;
            // 苦修的五处交付点和研究书在服务端都用全角空格作名字，只认本层对应的图号和任务目标。
            const penance = m.floor===8113 && !name?.trim() && (
              (kind===13 && gfx===71 && n.x===62 && [51,47,43,39,35].includes(n.y) && /^深海漩涡(?:（|$)/.test(n.label)) ||
              (gfx===11803 && /^研究书第二章(?:（|$)/.test(n.label)));
            // ev08.arg 的宣传文件没有名字。只调查脚本允许的落点，纸张移走后不能误点别的物件。
            const paper = kind===13 && gfx===22261 && !name?.trim() && /^宣传文件(?:（|$)/.test(n.label) &&
              ['40:16,13','31501:11,26','1214:43,37','5001:20,20','31301:29,12','3020:13,15','4020:13,15','10103:32,33']
                .includes(`${m.floor}:${n.x},${n.y}`);
            const rock = m.floor===30008 && n.x===38 && n.y===38 && kind===13 && gfx===10817 &&
              !name?.trim() && /^红岩石(?:（|$)/.test(n.label);
            if (n.talk && (paper || rock || penance || (name && matchesQuestNpc(n.label, name)))) {
              this.pendingGate = undefined;
              this.pendingTalk = targetNpc;
              this.finishTalk();
              return;
            }
            const d = DIRS.findIndex(([x,y]) => x === Math.sign(n.x-me.gx) && y === Math.sign(n.y-me.gy));
            if (d >= 0) me.face(d);
          }
          return;
        }
        p = this.farPath(near);
        if (p) break;
      }
      if (p) { this.path = p; this.onNav(`带路：去 ${n.label}`, false); return; }   // 到了目标那张图：换成最后一段（同样的话追踪条不重画、不进聊天）
      if (lastNear && this.stopAtNpc(lastNear, n.label)) return;   // 只是被 NPC 挡着：停在它跟前，不绕回去
      // 同一张图但被墙隔开：出去绕一圈再回来（下面按块找路）；这一块记成死路，回来时别再落进这块
      const here = this.floodRegion();
      region = here;
      // 从目标附近反查可步行抵达的落脚点。优先目标格，避开孤立的石缝。
      if (!this.navGoalRegion && lastNear) {
        const center = n.y * m.w + n.x;
        const start = lastNear.has(center) ? center : lastNear.values().next().value!;
        const goal = this.floodRegion({ gx: start % m.w, gy: Math.floor(start / m.w) });
        if (this.floors?.warps.some(e => e[3] === n.floor && goal.has(`${e[4]},${e[5]}`))) this.navGoalRegion = goal;
      }
      if (!this.navDead.some((c) => [...c].some((xy) => here.has(xy)))) this.navDead.push(here);
    }
    // 先找不落回死路的；找不到（比如刚开始地图没读全、一时算成走不到）就照旧找，不因为这个停下
    // 先找不用过关卡的路（要任务、道具、打赢守卫的传送最后才考虑）
    // 吉鲁岛被山分成多块。交任务时它只是途经地图，也要先查清各洞口落地后能走到哪些出口，
    // 否则会从北吉鲁山岭原路折返，误以为换个洞口就能直接走到福尔德村。
    // 吉鲁岛地下 3 楼和相邻通道也分成两块，不能把南北两边的楼梯当成相通。
    // 泪之海走西侧漩涡，先查各落点才不会误绕进东侧史东尔洞口再折返。
    if ((deepSea || [300, 817, 30305, 30306].includes(m.floor)) && this.navVisits.get(m.floor) === 1) {
      for (const e of this.floors?.warps ?? []) {
        if (e[3] !== m.floor || this.navRegions.get(m.floor)?.some(c => c.has(`${e[4]},${e[5]}`))) continue;
        this.floodRegion({ gx: e[4], gy: e[5] });
      }
    }
    region ??= this.floodRegion();
    // 采石后从南口经福尔德村回海底通路，避免走北吉鲁、达那再转两班飞机。
    const returnSouth = n.floor === 21214 && (m.floor === 30305 || m.floor === 30306)
      ? this.routeStep(30304, region) : null;
    const pass = this.danaPass(m.floor, n.floor);
    // 强恩洞窟五楼中央楼梯只到六楼隔间，向七楼和沙拉的房间走时必须说暗号。
    const bandit = m.floor === 20605 && (n.floor === 20607 || n.floor === 20608) && region.has('51,4')
      ? this.warpsFrom(20605).find(e => e[1] === 51 && e[2] === 4 && e[6] === 1) : null;
    const fire = n.floor === 30504 && m.floor === 30509 && region.has('97,12')
      ? this.warpsFrom(30509).find(e => e[3] === 30511) : this.fireExit(m.floor, n.floor);
    // 漆黑九楼选守护兽一侧，十一楼选通往十三楼的区域，其他楼梯会落到隔间。
    const darkExit = m.floor === 32009 && ((n.floor === 32010 && n.x === 54 && n.y === 30) ||
      (n.floor >= 32011 && n.floor <= 32021)) ? '22,5'
      : m.floor === 32011 && n.floor >= 32013 && n.floor <= 32021 ? '29,16' : null;
    const dark = darkExit && region.has(darkExit)
      ? this.warpsFrom(m.floor).find(e => e[3] === m.floor + 1 && `${e[1]},${e[2]}` === darkExit) : null;
    // 泰坦驻地的传送格在守卫身后。先走可达的通行证入口，避免绕去岛西的同图传送点。
    const titan = m.floor === 500 && n.floor === 5532
      ? this.warpsFrom(500).find(e => e[3] === 5532 && e[6] === 3 && region.has(`${e[1]},${e[2]}`)) : null;
    // 沉睡洞窟西侧的贝特汉在独立内室。未取足迹时，西门送到内室而非无息之境。
    const thiefDoor = m.floor === 8119 && n.floor === 8119 && n.x === 48 && n.y === 52 && region.has('16,36')
      ? [8119,16,36,8119,48,56] : null;
    // family_warp3 在 NOWEV=187 时把人送到同图东侧小岛，其他两座矿洞均回到大陆。
    const memorial = m.floor===5540 && n.floor===5540 && n.x===547 && n.y===563
      ? [5540,514,580,5540,521,581] : null;
    let step = summit ? this.summitExit(m.floor, region) : dragon ? this.dragonExit(m.floor, region) : memorial ?? thiefDoor ?? this.sealExit(m.floor,n.floor,region) ?? dark ?? titan ?? this.giiruWestExit(m.floor, n, region) ?? (fire && region.has(`${fire[1]},${fire[2]}`) ? fire : null)
      ?? bandit ?? returnSouth ?? (n.talk || n.training ? this.islandFlight(m.floor,n.floor) : undefined) ?? (pass && this.routeStep(pass, region))
      ?? this.routeStep(n.floor, region) ?? this.routeStep(n.floor, region, false)
      ?? this.routeStep(n.floor, region, true, true) ?? this.routeStep(n.floor, region, false, true);
    if (!step) {
      this.nav = null;
      this.onNav(m.floor === n.floor ? `走不到 ${n.label}（这张图上没有路过去）` : `不知道怎么从 ${this.floorName(m.floor)} 去 ${this.floorName(n.floor)}（中间可能有要道具或等级的关卡）`, true);
      return;
    }
    // 琉璃九楼的守护兽胜利后只送到东侧 (45,48)。出洞走北面单向通道，避免再打仍回原地。
    if (m.floor === 21009 && step[3] === 21008 && me.gx > 43 && region.has('45,40'))
      step = this.warpsFrom(m.floor).find(e => e[1] === 45 && e[2] === 40 && e[3] === m.floor) ?? step;
    const next = step[3];
    // family_warp1/2/3 的两处家门和东岛入口都缺地面事件标志，踩格后需要发 EVENT 3。
    if (memorial || (m.floor===500 && step[1]===461 && step[2]===680) ||
        (m.floor===5540 && step[1]===462 && step[2]===680))
      this.eventAt.set(step[2]*m.w+step[1],3);
    // 三名山贼站在单向传送格上，踩格会被弹回。主动对话决斗，胜后落在东侧 (36,31)。
    if (m.floor === 20607 && next === 20607 && step[1] === 29 && step[2] >= 30 && step[2] <= 32) {
      this.navTalk([20607,29,31,20607,36,31,3]);
      return;
    }
    // 去伊拉途中多次进同一张图，或当前要过同图守门人时，标出实际选中的出口/守门人。
    if ((summit || next === m.floor || (this.doors?.from === m.floor && this.doors.value?.next === m.floor) || n.floor === 30016 || n.floor === 30504 || (n.floor >= 32001 && n.floor <= 32021)) && m.floor !== n.floor)
      this.doors = { from: m.floor, to: n.floor, value: { next, tiles: [[step[1], step[2]]] } };
    if (step[6] === 1) { this.navSay(step); return; }   // 守卫：走到旁边说暗号
    if (step[6] === 2 || step[6] === 3) { this.navTalk(step); return; }   // 传送员、飞机、守门的：走过去跟他说话
    // 吉鲁洞窟等入口同时登记了传送格和门卫。门卫站在上面时必须先对话，不能反复撞格。
    if (this.npcActorAt(step[1], step[2])) {
      const guard = this.warpsFrom(m.floor).find(e => (e[6] === 2 || e[6] === 3) && e[1] === step[1] && e[2] === step[2] && e[3] === next);
      if (guard) { this.navTalk(guard); return; }
    }
    const exits = new Set<number>([step[2] * m.w + step[1]]);
    for (const e of this.warpsFrom(m.floor)) if (e[3] === step[3] && e[4] === step[4] && e[5] === step[5]) exits.add(e[2] * m.w + e[1]);
    // 12-17 老板（玛丽娜丝渔村去道场停在 68,51 不动）：同一个去处有好几个门时，有的门格在地图上是墙（69,51 踩不上去），
    // 只留踩得上去的门；全都踩不上去才照旧
    const stepOn = [...exits].filter((k) => this.walkable(k % m.w, Math.floor(k / m.w)) || this.isWarp(k % m.w, Math.floor(k / m.w)));
    if (stepOn.length && stepOn.length < exits.size) { exits.clear(); for (const k of stepOn) exits.add(k); }
    this.pathToExit(exits,this.floorName(next));
  }
  private pathToExit(exits:Set<number>, destination?:string) {
    const m=this.map!, me=this.self!, n=this.nav!;
    if (exits.has(me.gy * m.w + me.gx)) {
      // 站在出口上（刚被传过来就落在这里）：踩上去才算，先挪开一格
      for (let d = 0; d < 8; d++) { const x = me.gx + DIRS[d][0], y = me.gy + DIRS[d][1]; if (this.canStep(me.gx, me.gy, d) && !exits.has(y * m.w + x) && !this.isWarp(x, y) && !this.npcAt(x, y)) { this.path = [d]; return; } }
    }
    const p = this.farPath(exits);
    if (!p && this.stopAtNpc(exits, n.label)) return;
    if (!p) { this.nav = null; this.onNav(destination ? `走不到去 ${destination} 的出口` : `走不到 ${n.label}`, true); return; }
    this.path = p;
    this.onNav(destination ? `带路：去 ${n.label}（先到 ${destination}）` : `带路：去 ${n.label}`, false);
  }
  /** 全部地图名和无条件传送（给大地图标注地名与搜索跨图导航用） */
  floorsData() { return this.floors; }
  /** 小地图要的：当前地图、自己、周围的人、传送格、地表与物件编号 */
  partyPoints(names: string[]) {
    const r = this.app.canvas.getBoundingClientRect();
    const party = [...this.actors.values()].filter(a => a !== this.self && a.data.kind === 1 && names.includes(a.data.name));
    return (this.self ? [this.self, ...party] : party).map(a => {
      const p = a.root.getGlobalPosition();
      return { x: r.left + p.x * r.width / this.app.screen.width, y: r.top + p.y * r.height / this.app.screen.height };
    });
  }

  // 切图时已经收到新坐标，小地图还在画旧图。任务判断必须使用同一张图的位置。
  questTile() {
    if (this.self && this.map && !this.switching)
      return { floor: this.map.floor, x: this.self.gx, y: this.self.gy, gfx: this.self.data.gfx };
    const p = this.selfPos;
    return p ? { floor: p.floor, x: p.x, y: p.y } : null;
  }
  miniInfo() {
    const m = this.map;
    if (!m) return null;
    return {
      floor: m.floor, w: m.w, h: m.h, tiles: m.tiles, objs: m.objs, block: m.block,
      self: this.self ? { x: this.self.gx, y: this.self.gy, gfx: this.self.data.gfx } : this.selfPos ? { x: this.selfPos.x, y: this.selfPos.y } : null,
      actors: [...this.actors.values()].filter((a) => a !== this.self && !isGroundObj(a.data.kind)).map((a) => ({ x: a.gx, y: a.gy, kind: a.data.kind, name: a.data.name })),
      warps: [...this.eventAt].filter(([, ev]) => WARP_EVENTS.has(ev)).map(([k]) => [k % m.w, Math.floor(k / m.w)]),
      nav: this.nav, pathLeft: this.path.length,
      goal: this.goal, goalDoors: this.goalDoors(),
    };
  }

  /** 给自动化检查用：直接走到某一格 */
  debugWalkTo(x: number, y: number) { this.walkTo(x, y); return this.path.length; }

  // ---------- 原地挂机用（ui/idle.ts） ----------
  /** 玩家自己点地（走路或点人）：挂机要停，结算卡片要收 */
  onUserMove: () => void = () => {};
  /** 自己站在哪一格、哪张图 */
  idleTile() { const me = this.self, m = this.map; return me && m && !this.switching ? { floor: m.floor, x: Math.round(me.gx), y: Math.round(me.gy) } : null; }
  /** 这一格会不会遇敌：照服务端 encount.txt 的遇敌区域（asset_server 放在 floors.json）。
   *  （服务端发来的遇敌率 E 在这套服务端上一直是 0，不能拿来判断。）没读到区域表时返回 null */
  async idleCanEncounter(x: number, y: number): Promise<boolean | null> {
    await this.loadFloors();
    const enc = this.floors?.encount, m = this.map;
    if (!enc || !m) return null;
    return enc.some((r) => r[0] === m.floor && x >= r[1] && x <= r[3] && y >= r[2] && y <= r[4]);
  }
  idleWalkable(x: number, y: number) { return this.walkable(x, y) && !this.isWarp(x, y); }
  idleWalkTo(x: number, y: number) { if (!this.frozen && !this.switching) this.walkTo(x, y); }
  /** 正在走、换图、冻住（战斗、开窗）或跟着队长走 */
  idleBusy() { return !this.self || !!this.self.moving || this.path.length > 0 || this.frozen || this.switching || this.isFollower; }
}
