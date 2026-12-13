// 画面：按服务端给的位置画地图、角色和 NPC。图片全部按原版编号向素材服务要。
import { skey } from '../store.ts';
import { sfx } from '../sfx.ts';
import { Application, Assets, Container, Graphics, Sprite, Text, Texture } from 'pixi.js';
import type { ActionEvent, MapEvents, SelfPos, WorldObject } from '../net/session.ts';
import { FONT_PAL } from '../ui/panels.ts';

interface GfxMeta { bmp: number; w: number; h: number; ox: number; oy: number; ax?: number; ay?: number; pt?: number; hit?: number }
interface MapData { floor: number; w: number; h: number; tiles: number[]; objs: number[]; block: number[]; events?: [number, number, number][]; gfx: Record<string, GfxMeta> }
// 事件格种类（原版 systeminc/map.h）：3 普通传送，6/7/8 只在早/午晚/夜里开的传送
const WARP_EVENTS = new Set([3, 6, 7, 8]);
interface Frame extends GfxMeta { dx: number; dy: number; snd?: number }
interface SprData { spr: number; still?: GfxMeta; actions?: Record<string, Record<string, { time: number; frames: Frame[] }>> }

// 8 个方向各自走一步的格子变化，和服务端一致：0 是 y-1，顺时针
export const DIRS = [[0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1]] as const;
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

const iso = (gx: number, gy: number) => ({ x: (gx + gy) * 32, y: (gy - gx) * 24 });
const depth = (gx: number, gy: number) => (gy - gx) * 10;
const PART_BEHIND = -1e7;   // 不盖任何人的地图物件统一排在所有人后面（它们之间再按格子深度）
/** 地图物件（房子、树、石头）：谁挡谁每帧按原版规则排（见 partCoversChar） */
interface MapPart { s: Sprite; gx: number; gy: number; sx: number; sy: number; ax: number; ay: number; pt: number; hit: number; base: number }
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
const gfxUrl = (bmp: number) => `/api/gfx/${bmp}.png${hdMode ? '' : '?orig=1'}`;

const textures = new Map<number, Promise<Texture>>();
const loadedTextures = new Map<number, Texture>();   // 已经下好的，换帧时直接拿，不用每帧再等一次
/** 换画质：清掉已下的图，之后要图都按新画质要 */
function setHdMode(on: boolean) {
  hdMode = on;
  try { localStorage.setItem(skey('sa.hd'), on ? '1' : '0'); } catch { /* 无痕模式 */ }
  textures.clear(); loadedTextures.clear(); preloaded.clear();
}
/** 下图失败的时间：失败的不留在缓存里（12-11 老板：玩久了 NPC 只剩名字没身子——一次没下到就永远空着），隔 3 秒再试 */
const texFailedAt = new Map<number, number>();
function loadTexture(bmp: number): Promise<Texture> {
  let p = textures.get(bmp);
  if (!p) {
    const failed = texFailedAt.get(bmp);
    if (failed && performance.now() - failed < 3000) return Promise.reject(new Error('retry later'));
    p = Assets.load<Texture>({ src: gfxUrl(bmp), parser: 'texture' }).then((t) => { t.source.scaleMode = 'nearest'; loadedTextures.set(bmp, t); texFailedAt.delete(bmp); return t; });
    p.catch(() => { textures.delete(bmp); texFailedAt.set(bmp, performance.now()); void Assets.unload(gfxUrl(bmp)).catch(() => {}); });
    textures.set(bmp, p);
  }
  return p;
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
/** 造型一到就把站立、走路 8 个方向的帧都先下好（每种造型只做一次），走起来换帧不用等 */
const preloaded = new Set<number>();
function preloadWalk(s: SprData | null) {
  if (!s?.actions || preloaded.has(s.spr)) return;
  preloaded.add(s.spr);
  for (const a of [ACT_STAND, ACT_WALK]) for (const anim of Object.values(s.actions[String(a)] ?? {})) for (const fr of anim.frames) loadTexture(fr.bmp).catch(() => {});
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
const sprCache = new Map<number, Promise<SprData | null>>();
/** 看不见的图号：0 是服务端让 NPC 暂时消失（打赢的近藏让路）；9999 是“分时段出现”的 NPC 不在班
 *  （服务端 npc/npc_timeman.c：比如萨姆吉尔酒吧的酒保、看板小姐、兔女郎只在晚上出来，白天图号换成 9999，也不理人）。
 *  12-11 老板截图“人物怎么消失了”：原来 9999 照样画名字，只剩名字没身子 */
const hiddenGfx = (g: number) => g === 0 || g === 9999;
function loadSpr(no: number): Promise<SprData | null> {
  let p = sprCache.get(no);
  if (!p) {
    // 下失败（服务忙、断了一下）不留缓存，下次再要会重下（同上：不然这个造型的人一直只有名字）
    p = fetch(`/api/spr/${no}.json`).then((r) => (r.ok ? (r.json() as Promise<SprData>) : null)).catch(() => null)
      .then((d) => { if (!d) sprCache.delete(no); return d; });
    sprCache.set(no, p);
  }
  return p;
}

class Actor {
  root = new Container();
  private body = new Sprite();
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
  constructor(data: WorldObject) {
    this.data = data;
    this.gx = data.x; this.gy = data.y; this.dir = data.dir & 7;
    const p = iso(this.gx, this.gy);
    this.fromX = this.toX = p.x; this.fromY = this.toY = p.y;
    this.label = new Text({ text: Actor.labelText(data), style: { fontSize: 12, fill: Actor.labelColor(data), stroke: { color: 0x000000, width: 3 }, align: 'center', lineHeight: 13 } });
    this.label.anchor.set(0.5, 1);
    this.root.addChild(this.body, this.label);
    this.place(p.x, p.y);
    this.root.visible = !hiddenGfx(data.gfx);
    if (!hiddenGfx(data.gfx)) loadSpr(data.gfx).then((s) => { this.spr = s; preloadWalk(s); this.refresh(); });
  }

  /** 头上的字：有家族时上面一行家族名、下面一行名字，同一个颜色（原版 character.cpp：家族名画在 y-23，名字 y-10） */
  static labelText(d: WorldObject) { return d.family ? `${d.family}\n${d.name}` : d.name; }
  /** 头上的字色：照服务端 C 包发来的 nameColor（char.c 按转生数填 CHAR_COLOR，与客户端 FONT_PAL 一一对应） */
  static labelColor(d: WorldObject) { return FONT_PAL[d.nameColor ?? 0] ?? FONT_PAL[0]; }
  /** 名字、家族、称号或名字颜色变了（加入/退出家族、改称号、转生等服务端重发 C；原版 character.cpp:1317-1331 地图头顶只画家族名和人物名，不画人物 freeName） */
  setLabel(d: WorldObject) {
    const t = Actor.labelText(d);
    const c = Actor.labelColor(d);
    this.data.name = d.name; this.data.title = d.title; this.data.family = d.family; this.data.nameColor = d.nameColor;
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
      await Promise.all(anim.frames.map((fr) => loadTexture(fr.bmp)));
      if (this.root.destroyed) return;
      const sp = new Sprite();
      this.root.addChild(sp);
      const per = Math.max(30, (anim.time || 800) / anim.frames.length);
      const t0 = performance.now();
      const step = () => {
        if (sp.destroyed) return;
        const k = Math.floor((performance.now() - t0) / per);
        if (k >= anim.frames.length) { sp.destroy(); return; }
        const fr = anim.frames[k];
        sp.position.set(fr.ox + fr.dx, this.label.y - this.label.height + fr.oy + fr.dy);
        const t = loadedTextures.get(fr.bmp);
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
  }

  /** 头上播循环表情特效（原版 pc.cpp:300 setPcEmotion：打呼 SPR_sleep=100553、冷场 SPR_stone=100550；再点同一个则收起） */
  setEmotion(sprNo: number) {
    if (this.emotion?.spr === sprNo) { this.clearEmotion(); return; }
    this.clearEmotion();
    void loadSpr(sprNo).then(async (s) => {
      const act = s?.actions && Object.values(s.actions)[0];
      const anim = act && Object.values(act)[0];
      if (!anim?.frames.length || this.root.destroyed) return;
      await Promise.all(anim.frames.map((fr) => loadTexture(fr.bmp)));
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
    em.sp.position.set(fr.ox + fr.dx, this.label.y - this.label.height + fr.oy + fr.dy);
    const t = loadedTextures.get(fr.bmp);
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
    if (anim) for (const fr of anim.frames) loadTexture(fr.bmp).catch(() => {});
    this.refresh();
  }

  /** 换造型（骑上/下宠物、变身时服务端会重发这个人的 C，图号变了） */
  setGfx(gfx: number) {
    if (gfx === this.data.gfx) return;
    this.data.gfx = gfx;
    this.root.visible = !hiddenGfx(gfx);   // 图号 0 / 9999：服务端让这个 NPC 暂时消失，看不见也不挡路
    if (hiddenGfx(gfx)) return;
    loadSpr(gfx).then((s) => { if (this.data.gfx !== gfx) return; this.spr = s; preloadWalk(s); this.refresh(); });
  }

  // 人按脚下的屏幕 y 排（原版 setCharPrio），地图物件的前后由 World.sortParts 每帧按它排好的人插进去
  private place(x: number, y: number) { this.root.position.set(x, y); this.root.zIndex = y; }

  /** 换成当前动作、朝向、时间对应的那一帧 */
  private refresh() {
    const s = this.spr;
    if (!s) return;
    let f: Frame | GfxMeta | undefined; let dx = 0, dy = 0;
    if (s.still) f = s.still;
    else if (s.actions) {
      const want = this.moving || this.linger > 0 ? ACT_WALK : this.actionNo;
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
    if (meta.bmp !== this.shownBmp) {
      // 这一帧的图还没下好：先接着画上一帧（图和位置都不动），下好以后的那次 refresh 再一起换。
      // 原来是位置先按新帧挪、图还是上一帧，高清图一张 100 多 KB，第一次走某个方向时人会一跳一跳地闪（老板 12-10 提）
      const t = loadedTextures.get(meta.bmp);
      if (!t) { loadTexture(meta.bmp).catch(() => {}); return; }
      this.shownBmp = meta.bmp;
      this.body.texture = smoothIfHd(t, meta.w);
      this.body.width = meta.w; this.body.height = meta.h;   // 高清图比原图大几倍，统一按原图尺寸显示
    }
    this.body.position.set(meta.ox + dx, meta.oy + dy);
    this.label.position.set(0, meta.oy + dy - 2);
  }
  /** 画质换了：下一帧重新要图 */
  resetTexture() { this.shownBmp = -1; }

  /** 屏幕上这一点有没有点在名字上 */
  hitLabel(sx: number, sy: number): boolean {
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
    this.fromX = this.root.x; this.fromY = this.root.y;
    const to = iso(gx, gy);
    this.toX = to.x; this.toY = to.y;
    this.stepDur = stepMs(gx - this.gx, gy - this.gy);
    this.gx = gx; this.gy = gy; this.dir = dir & 7; this.t = 0; this.moving = true;
  }
  face(dir: number) { this.dir = dir & 7; this.refresh(); }
  teleport(gx: number, gy: number) {
    this.actionNo = ACT_STAND; this.clearEmotion();
    this.gx = gx; this.gy = gy; const p = iso(gx, gy); this.toX = p.x; this.toY = p.y; this.t = 1; this.moving = false; this.place(p.x, p.y); this.refresh();
  }

  private sprRetry = 0;
  update(dtMs: number) {
    this.animClock += dtMs;
    // 造型资料没下到：每 3 秒重下一次
    if (!this.spr && !hiddenGfx(this.data.gfx)) {
      this.sprRetry += dtMs;
      if (this.sprRetry >= 3000) {
        this.sprRetry = 0;
        const gfx = this.data.gfx;
        void loadSpr(gfx).then((s) => { if (s && this.data.gfx === gfx && !this.spr) { this.spr = s; preloadWalk(s); this.refresh(); } });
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
  private scene = new Container();
  private ground = new Container();
  private things = new Container();   // 物件和角色混在一层里按前后排序
  private parts: MapPart[] = [];      // 这一屏的地图物件（每帧按原版规则和人排前后）
  private marker = new Graphics();
  private map: MapData | null = null;
  private drawnAt = { x: -999, y: -999 };
  private drawnRadius = 0;
  private actors = new Map<string, Actor>();
  private self: Actor | null = null;
  private selfPos: SelfPos | null = null;
  private path: number[] = [];        // 还没走的方向序列
  private stepClock = 0;
  private zoom = 1.5;
  private held = new Set<string>();   // 按住的方向键
  private fade!: HTMLDivElement;      // 换地图时的黑幕
  private drawLoads: Promise<unknown>[] = [];   // 最近一次重画地图时在下载的图（换图后等它们到齐再淡入）
  private mapToken = 0;
  private switching = false;          // 换图中：镜头先不动
  selfName = '';
  /** 队伍：对象编号，第一个是队长（来自服务端 N 状态）。没组队时为空 */
  private party: string[] = [];
  /** 组队时自己跟着队长走，被拉着走到了 (x,y)（服务端那边同样会挪，不另外发消息） */
  onFollowStep: (x: number, y: number) => void = () => {};
  /** 点了别的玩家：走到旁边、面朝他之后，弹出“组队/交易”小菜单 */
  onPlayerMenu: (id: string, name: string, sx: number, sy: number) => void = () => {};
  /** 打开弹窗、战斗时为 true，点地面不再走路 */
  frozen = false;
  /** 停下来（服务端判定遇敌进战斗时用） */
  /** 地图画面快照（进战斗切场用）：先渲染一帧再马上拷下来（WebGL 画布要在同一轮里拷，不然是空的） */
  mapShot(): { canvas: HTMLCanvasElement; rect: DOMRect } | null {
    try {
      const src = this.app.canvas as HTMLCanvasElement;
      this.app.render();
      const c = document.createElement('canvas');
      c.width = src.width; c.height = src.height;
      c.getContext('2d')!.drawImage(src, 0, 0);
      return { canvas: c, rect: src.getBoundingClientRect() };
    } catch { return null; }
  }

  stopWalking() { this.path = []; this.marker.visible = false; this.pendingTalk = null; }
  private pendingTalk: Actor | null = null;
  private eventAt = new Map<number, number>();   // 格子 -> 事件种类（当前地图）
  private serverEvents = new Map<number, Map<number, number>>();   // 地图编号 -> 服务端给的事件格（以它为准）
  private steppedOnto = false;                   // 刚自己走了一步（落地后检查是不是传送格）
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
  onLook: (dir: number, npcName?: string) => void = () => {};
  onInfo: (text: string) => void = () => {};
  /** 附近有“音乐格”（地图里看不见的 40~55 号地表或物件，原版靠它换地图音乐） */
  onMapTone: (tone: number) => void = () => {};
  private toneAt = { x: -999, y: -999 };
  /** 以 (cx,cy) 为中心找最近的音乐格；走了几格才查一次 */
  private checkTone(cx: number, cy: number) {
    const m = this.map;
    if (!m || (Math.abs(cx - this.toneAt.x) < 3 && Math.abs(cy - this.toneAt.y) < 3)) return;
    this.toneAt = { x: cx, y: cy };
    let best = -1, bestD = 1e9;
    const R = 14;
    for (let y = Math.max(0, cy - R); y <= Math.min(m.h - 1, cy + R); y++) {
      for (let x = Math.max(0, cx - R); x <= Math.min(m.w - 1, cx + R); x++) {
        for (const v of [m.tiles[y * m.w + x], m.objs[y * m.w + x]]) {
          if (v >= 40 && v <= 55) { const d = Math.abs(x - cx) + Math.abs(y - cy); if (d < bestD) { bestD = d; best = v; } }
        }
      }
    }
    // 音乐格很稀（萨姆吉尔村 160×160 只有 4 个），附近 14 格没有就找整张图最近的，免得站在村子中间一首都不放
    if (best < 0) {
      for (let i = 0; i < m.w * m.h; i++) {
        for (const v of [m.tiles[i], m.objs[i]]) {
          if (v >= 40 && v <= 55) { const d = Math.abs((i % m.w) - cx) + Math.abs(Math.floor(i / m.w) - cy); if (d < bestD) { bestD = d; best = v; } }
        }
      }
    }
    if (best >= 0) this.onMapTone(best);
  }

  async init(host: HTMLElement) {
    await this.app.init({ resizeTo: host, background: 0x101418, antialias: false, autoDensity: true, resolution: window.devicePixelRatio || 1 });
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
      this.navCancel();
    });
    window.addEventListener('keyup', (e) => { const k = dirKey(e); if (k) this.held.delete(k); });
    window.addEventListener('blur', () => this.held.clear());
    this.things.sortableChildren = true;
    this.scene.addChild(this.ground, this.things);
    this.app.stage.addChild(this.scene);
    this.marker.poly([0, -24, 32, 0, 0, 24, -32, 0]).stroke({ color: 0xffe08a, width: 2, alpha: 0.9 });
    this.marker.visible = false;
    this.things.addChild(this.marker);

    this.app.stage.eventMode = 'static';
    this.app.stage.hitArea = this.app.screen;
    this.app.stage.on('pointerdown', (e) => {
      if (this.frozen) return;
      const hit = this.actorAt(e.global.x, e.global.y);
      if (this.isFollower) { this.onInfo('组队中，跟着队长走；要自己走先离队'); return; }
      this.onUserMove();
      this.navCancel();
      if (hit && hit !== this.self) { this.talkTo(hit); return; }
      const p = this.scene.toLocal(e.global);
      this.pendingTalk = null;
      this.walkTo(Math.round((p.x / 32 - p.y / 24) / 2), Math.round((p.x / 32 + p.y / 24) / 2));
    });
    this.app.canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.zoom = Math.min(3, Math.max(0.75, this.zoom * (e.deltaY < 0 ? 1.1 : 0.9))); }, { passive: false });
    this.app.ticker.add((tk) => this.tick(tk.deltaMS));
  }

  // ---------- 来自服务端的事件 ----------
  async setSelf(pos: SelfPos) {
    // 正在下载的就是这张图（服务端换图时会连发两次位置，战斗中被传送时还会夹着别的消息）：不再清一遍，
    // 否则两次之间已经到了的“自己”会被清掉，之后服务端不再发，画面上就没有自己了（M4-6 记下的“传送格上遇敌丢角色”）
    const changedMap = (!this.map || this.map.floor !== pos.floor) && this.loadingFloor !== pos.floor;
    this.selfPos = pos;
    if (!changedMap && this.loadingFloor === pos.floor) return;
    if (changedMap) {
      const token = ++this.mapToken;
      this.loadingFloor = pos.floor;
      this.path = [];
      // 旧地图上的人马上从名单里拿掉（新地图的人可能在下地图文件时就到了），画面上等黑幕拉上再删
      const old = [...this.actors.values()];
      this.actors.clear(); this.self = null;
      // 先拉黑幕（旧地图淡出），新地图画好再淡入
      const hadMap = !!this.map;
      // 第一次进地图（刚登录）直接全黑，不走淡出：原来黑幕只升到一半就落下，接着地图一块块冒出来，看着像闪了好几下（M6 老板报的“选完人闪 4 下”）
      this.fade.classList.toggle('instant', !hadMap);
      this.fade.classList.add('on'); this.switching = true;
      const [r] = await Promise.all([fetch(`/api/map/${pos.floor}.json`, { cache: 'no-store' }), new Promise((ok) => setTimeout(ok, hadMap ? 180 : 0))]);
      const data = r.ok ? ((await r.json()) as MapData) : { floor: pos.floor, w: pos.mapW, h: pos.mapH, tiles: [], objs: [], block: [], gfx: {} };
      for (const a of old) a.root.destroy({ children: true });
      if (token !== this.mapToken) return;   // 又换了一次图，以后面那次为准
      this.map = data; this.switching = false; this.loadingFloor = -1;
      this.ensureSelfSoon(token);
      this.drawnAt = { x: -999, y: -999 };
      this.eventAt.clear();
      for (const [x, y, ev] of this.map.events ?? []) this.eventAt.set(y * this.map.w + x, ev);
      for (const [k, ev] of this.serverEvents.get(pos.floor) ?? []) { if (ev) this.eventAt.set(k, ev); else this.eventAt.delete(k); }
      this.steppedOnto = false;
      if (!r.ok) this.onInfo(`地图 ${pos.floor} 在原版客户端里没有对应文件`);
    } else if (this.self && (Math.abs(this.self.gx - pos.x) > 1 || Math.abs(this.self.gy - pos.y) > 1)) {
      this.path = []; this.self.teleport(pos.x, pos.y);   // 服务端把我放到了别处，以服务端为准
    }
    if (changedMap) this.toneAt = { x: -999, y: -999 };
    this.redrawMapIfNeeded(pos.x, pos.y);
    if (changedMap) {
      // 等这一屏的地表和物件图都到了再一次淡入（最多等 2.5 秒，网慢也不会一直黑着）
      const token = this.mapToken;
      void Promise.race([Promise.allSettled(this.drawLoads), new Promise((ok) => setTimeout(ok, 2500))]).then(() => {
        if (token !== this.mapToken) return;
        requestAnimationFrame(() => { this.fade.classList.remove('instant'); this.fade.classList.remove('on'); });
      });
    }
    this.checkTone(pos.x, pos.y);
    this.reportPos();
  }

  setObjects(list: WorldObject[]) {
    for (const o of list) {
      const isSelf = !this.self && o.kind === 1 && o.name === this.selfName;
      const old = this.actors.get(o.id);
      if (old) {
        old.setGfx(o.gfx);
        old.setLabel(o);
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
      const a = new Actor(o);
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
    const a = new Actor(o);
    this.actors.set(o.id, a); this.things.addChild(a.root);
    this.self = a; this.selfStandIn = true;
    this.reportPos();
  }

  /** 服务端发来的事件层（传送点在服务端的传送点表里，本地地图文件不一定有） */
  setMapEvents(m: MapEvents) {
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
    if (!this.self && !this.switching && this.map) { this.selfFix++; this.restoreSelf(x, y, dir); }
    const me = this.self;
    if (!me) return;
    this.path = []; this.marker.visible = false; this.pendingTalk = null;
    if (me.gx !== x || me.gy !== y) me.teleport(x, y);
    me.face(dir);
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
        if (a.gx === ev.x && a.gy === ev.y) return;
        this.corrections++;
        this.path = []; this.marker.visible = false; this.pendingTalk = null;
      }
      a.teleport(ev.x, ev.y); a.face(ev.dir);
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
      a.stepTo(ev.x, ev.y, ev.dir);
      if (this.party.length > 1 && this.party[0] === ev.id) this.followChain(ox, oy);
    } else if (animNo !== undefined) {
      a.face(ev.dir);
      a.setAction(animNo);
    } else {
      a.face(ev.dir);
    }
  }

  // ---------- 组队 ----------
  /** 服务端的队伍名单变了（对象编号，队长在前） */
  setParty(ids: string[]) { this.party = ids; if (this.isFollower) { this.path = []; this.marker.visible = false; this.pendingTalk = null; } }
  get selfId(): string { for (const [id, a] of this.actors) if (a === this.self) return id; return ''; }
  /** 组队里不是队长：自己不能走，跟着队长 */
  get isFollower(): boolean { return this.party.length > 1 && !!this.self && this.party[0] !== this.selfId; }
  /** 队长走了一步（原来在 lx,ly）：队员依次往前一个人刚离开的格子挪一步。
   *  和服务端一样（char_walk.c CHAR_walk_init：每个队员朝前一个人原来的位置走一步），服务端不会把队员的走动发给队里的人，
   *  原版客户端也是自己让队员跟上（map.cpp goFrontPartyCharacter）。 */
  private followChain(lx: number, ly: number) {
    let px = lx, py = ly;
    for (const id of this.party.slice(1)) {
      const a = this.actors.get(id);
      if (!a) continue;
      const ox = a.gx, oy = a.gy;
      const dx = Math.sign(px - ox), dy = Math.sign(py - oy);
      if (!dx && !dy) { px = ox; py = oy; continue; }
      const d = DIRS.findIndex(([x, y]) => x === dx && y === dy);
      a.stepTo(ox + dx, oy + dy, d);
      if (a === this.self) {
        this.onFollowStep(a.gx, a.gy);
        this.redrawMapIfNeeded(a.gx, a.gy); this.checkTone(a.gx, a.gy); this.reportPos();
      }
      px = ox; py = oy;
    }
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
  private cell(arr: number[], x: number, y: number): number {
    const m = this.map!;
    return x < 0 || y < 0 || x >= m.w || y >= m.h ? 0 : arr[y * m.w + x] ?? 0;
  }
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
    if (Math.abs(cx - this.drawnAt.x) < REDRAW_STEP && Math.abs(cy - this.drawnAt.y) < REDRAW_STEP && R <= this.drawnRadius) return;
    this.drawnAt = { x: cx, y: cy }; this.drawnRadius = R;
    this.drawLoads = [];
    this.ground.removeChildren().forEach((c) => c.destroy());
    for (const c of this.things.children.slice()) if ((c as Container).label === 'mapobj') c.destroy();
    this.parts = [];
    for (let y = Math.max(0, cy - R); y <= Math.min(m.h - 1, cy + R); y++) {
      for (let x = Math.min(m.w - 1, cx + R); x >= Math.max(0, cx - R); x--) {
        const p = iso(x, y);
        const tileNo = this.cell(m.tiles, x, y);
        const t = tileNo > 99 ? m.gfx[String(tileNo)] : undefined;   // 原版 CG_INVISIBLE：99 以下不画（20~59 是环境音/背景乐标记，60~79 只管挡路，比如 8218 地图外的 65）
        if (t) this.addImage(this.ground, t, p.x, p.y, 0, '');
        const objNo = this.cell(m.objs, x, y);
        const o = objNo >= 100 ? m.gfx[String(objNo)] : undefined;   // 100 以下是看不见的挡路标记，不画
        if (o) {
          const sp = this.addImage(this.things, o, p.x, p.y, PART_BEHIND + depth(x, y), 'mapobj');
          this.parts.push({ s: sp, gx: x, gy: y, sx: p.x, sy: p.y, ax: Math.max(1, o.ax ?? 1), ay: Math.max(1, o.ay ?? 1), pt: o.pt ?? 0, hit: o.hit ?? 1, base: depth(x, y) });
        }
      }
    }
  }
  private addImage(layer: Container, g: GfxMeta, x: number, y: number, z: number, label: string): Sprite {
    const s = new Sprite();
    s.position.set(x + g.ox, y + g.oy); s.zIndex = z; s.label = label;
    layer.addChild(s);
    // 已经下好的图当场贴上：走出 REDRAW_STEP 格整张地面和物件会拆了重建，原来一律等 loadTexture().then() 再贴，
    // then 要等这一帧画完才跑，于是每隔一两秒整个地面空一帧（老板 12-10 说的“走路每隔几秒闪一下”）。没下过的才等
    const ready = loadedTextures.get(g.bmp);
    if (ready) { s.texture = ready; s.width = g.w; s.height = g.h; }   // 高清图按原图尺寸显示
    else this.drawLoads.push(loadTexture(g.bmp).then((t) => { if (!s.destroyed) { s.texture = t; s.width = g.w; s.height = g.h; } }).catch(() => {}));
    return s;
  }

  /** 每帧：每个地图物件放到它要盖住的最靠前那个人的前面，一个都不盖就放到所有人后面（原版 setPartsPrio）。
   *  物件之间还按原来的格子深度排（base），高清图和原图用同一套锚点和占地，所以两种画质一样 */
  private sortParts() {
    const people: { x: number; y: number; gx: number; gy: number; z: number }[] = [];
    for (const a of this.actors.values()) {
      if (!a.root.visible || a.root.destroyed) continue;
      const x = a.root.x, y = a.root.y;
      // 屏幕坐标反推格子坐标（走路中是小数，和原版人物的 mx/my 一样）
      people.push({ x, y, gx: (x / 32 - y / 24) / 2, gy: (x / 32 + y / 24) / 2, z: a.root.zIndex });
    }
    for (const p of this.parts) {
      let z = PART_BEHIND + p.base;
      let front = -Infinity;
      for (const c of people) {
        if (c.z > front && Math.abs(c.x - p.sx) < 900 && partCoversChar(p, c.x, c.y, c.gx, c.gy)) front = c.z;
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
    for (const a of this.actors.values()) {
      if (a === this.self) continue;
      const body = a.hitBody(sx, sy), label = a.hitLabel(sx, sy);
      if (!body && !label) continue;
      const npc = a.data.kind !== 1 ? 1 : 0;
      const key = body === 2 ? [3, a.root.zIndex] : label ? [2, a.root.zIndex] : [1, npc, -a.distTo(sx, sy)];
      let better = !best;
      for (let i = 0; !better && i < key.length; i++) {
        if (key[i] !== bestKey[i]) { better = key[i] > bestKey[i]; break; }
      }
      if (better) { best = a; bestKey = key; }
    }
    return best;
  }

  /** 走到对方旁边一格，然后朝它"看"。原版要求在 2 格以内、并且正对着（server CHAR_Look） */
  private talkTo(a: Actor) {
    const me = this.self;
    if (!me || !this.map) return;
    this.pendingTalk = a;
    const ddx = a.gx - me.gx, ddy = a.gy - me.gy, dist = Math.max(Math.abs(ddx), Math.abs(ddy));
    if (dist <= 1) { this.path = []; this.finishTalk(); return; }
    // 先在对方周围 8 格里挑一个能走到、路最短的（有的 NPC 只认挨着的，比如骑乘训练师）；
    // 走不到再用正对着隔一格（服务端 CHAR_Look 能看到面前 1~2 格，柜台后面的 NPC 就是这样说话的）；玩家要挨着
    const straight2 = a.data.kind !== 1 && dist === 2 && (ddx === 0 || ddy === 0 || Math.abs(ddx) === Math.abs(ddy));
    let best: number[] | null = null;
    for (const reach of a.data.kind === 1 ? [1] : [1, 2]) {
      if (reach === 2 && straight2) { this.path = []; this.finishTalk(); return; }
      for (const [dx, dy] of DIRS) {
        const p = this.findPath(me.gx, me.gy, a.gx + dx * reach, a.gy + dy * reach);
        if (p.length && (!best || p.length < best.length)) best = p;
      }
      if (best) break;
    }
    if (!best) { this.pendingTalk = null; this.onInfo('走不到它旁边'); return; }
    this.path = best;
    this.marker.visible = false;
  }

  private finishTalk() {
    const a = this.pendingTalk, me = this.self;
    this.pendingTalk = null;
    if (!a || !me) return;
    const dx = Math.sign(a.gx - me.gx), dy = Math.sign(a.gy - me.gy);
    const dir = DIRS.findIndex(([x, y]) => x === dx && y === dy);
    if (dir < 0) return;
    me.face(dir);
    if (a.data.kind === 1) {   // 别的玩家：不是对话，弹组队/交易菜单（服务端要求面朝对方、挨着）
      this.onTurn(dir);
      const b = a.root.getBounds();
      this.onPlayerMenu(a.data.id, a.data.name, b.x + b.width, b.y);
      return;
    }
    this.onLook(dir, a.data.name);
  }
  /** 原地转向（告诉服务端朝向，组队、交易都按朝向找人） */
  onTurn: (dir: number) => void = () => {};

  // ---------- 走路 ----------
  /** 能不能从 (x,y) 朝 d 走一步（斜着走两侧都得能走，和寻路一样） */
  private canStep(x: number, y: number, d: number): boolean {
    const [dx, dy] = DIRS[d];
    if (!this.walkable(x + dx, y + dy)) return false;
    return !(dx && dy) || (this.walkable(x + dx, y) && this.walkable(x, y + dy));
  }

  /** 按住的方向键合成一个方向；正前方走不通就试试左右偏一格的方向，贴着墙也能滑过去 */
  private keyDir(me: Actor): number {
    let sx = 0, sy = 0;
    for (const k of this.held) { const v = KEY_DIRS[k]; if (v) { sx += v[0]; sy += v[1]; } }
    sx = Math.sign(sx); sy = Math.sign(sy);
    const d = SCREEN_TO_DIR[`${sx},${sy}`];
    if (d === undefined) return -1;
    for (const c of [d, (d + 1) % 8, (d + 7) % 8]) if (this.canStep(me.gx, me.gy, c)) return c;
    me.face(d);
    return -1;
  }

  /** 找一条走得最快的路（按每步的时间：x、y 都变的一步 STEP_MS，只变一个的 STEP_MS_STRAIGHT），返回方向序列。斜着走时两侧都得能走（和服务端规则一致）。
   *  原来按步数广度优先，屏幕上斜着的一条直线（只变 y）会走成“对角、直、对角”的折线，又慢又晃（12-10） */
  private findPath(sx: number, sy: number, tx: number, ty: number): number[] {
    const m = this.map!;
    if (!this.walkable(tx, ty) || (sx === tx && sy === ty)) return [];
    const key = (x: number, y: number) => y * m.w + x;
    // 站着别的角色（NPC、玩家）的格子服务端不让走过去，绕开；终点本身除外（点到人身上时走到旁边会另外处理）
    const taken = new Set<number>();
    for (const a of this.actors.values()) if (a !== this.self && a.root.visible) taken.add(key(a.gx, a.gy));
    taken.delete(key(tx, ty));
    const prev = new Map<number, { from: number; dir: number }>();
    const cost = new Map<number, number>();
    const done = new Set<number>();
    // 小顶堆：[花的时间, x, y]
    const heap: [number, number, number][] = [];
    const push = (e: [number, number, number]) => { heap.push(e); let i = heap.length - 1; while (i > 0) { const j = (i - 1) >> 1; if (heap[j][0] <= heap[i][0]) break; [heap[i], heap[j]] = [heap[j], heap[i]]; i = j; } };
    const pop = () => { const top = heap[0], last = heap.pop()!; if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let k = i; if (l < heap.length && heap[l][0] < heap[k][0]) k = l; if (r < heap.length && heap[r][0] < heap[k][0]) k = r; if (k === i) break; [heap[i], heap[k]] = [heap[k], heap[i]]; i = k; } } return top; };
    prev.set(key(sx, sy), { from: -1, dir: -1 }); cost.set(key(sx, sy), 0); push([0, sx, sy]);
    while (heap.length && done.size < 60000) {
      const [c, x, y] = pop();
      const k0 = key(x, y);
      if (done.has(k0)) continue;
      done.add(k0);
      if (x === tx && y === ty) break;
      for (let d = 0; d < 8; d++) {
        const nx = x + DIRS[d][0], ny = y + DIRS[d][1], k = key(nx, ny);
        if (done.has(k) || !this.walkable(nx, ny) || taken.has(k)) continue;
        if (DIRS[d][0] && DIRS[d][1] && (!this.walkable(x + DIRS[d][0], y) || !this.walkable(x, y + DIRS[d][1]))) continue;
        // 路上不踩别的传送格（不然自动走路会从路过的门口被传进房子里）；终点本身是传送格可以
        if (this.isWarp(nx, ny) && (nx !== tx || ny !== ty)) continue;
        const nc = c + stepMs(DIRS[d][0], DIRS[d][1]);
        if (nc >= (cost.get(k) ?? Infinity)) continue;
        cost.set(k, nc); prev.set(k, { from: k0, dir: d }); push([nc, nx, ny]);
      }
    }
    const out: number[] = [];
    for (let k = key(tx, ty); prev.has(k) && prev.get(k)!.dir >= 0; k = prev.get(k)!.from) out.unshift(prev.get(k)!.dir);
    return out;
  }

  private walkTo(tx: number, ty: number) {
    if (!this.self || !this.map) return;
    this.path = this.findPath(this.self.gx, this.self.gy, tx, ty);
    const p = iso(tx, ty);
    this.marker.position.set(p.x, p.y); this.marker.zIndex = PART_BEHIND - 1e6;   // 地上的目标标记：画在所有物件和人下面 this.marker.visible = this.path.length > 0;
  }

  private reportPos() {
    if (this.selfPos) this.onInfo(`地图 ${this.selfPos.floor}　坐标 ${this.self?.gx ?? this.selfPos.x},${this.self?.gy ?? this.selfPos.y}　视野内对象 ${this.actors.size}`);
  }

  private tick(dtMs: number) {
    for (const a of this.actors.values()) a.update(dtMs);
    this.sortParts();
    const me = this.self;
    if (me) {
      this.stepClock += dtMs;
      // 自己走完一步落在传送格上：停下来，请服务端传送（原版是走完这一格才发 EV；刚被传送过来站在传送格上不算）
      if (!me.moving && this.map && this.steppedOnto) {
        this.steppedOnto = false;
        const ev = this.eventAt.get(me.gy * this.map.w + me.gx);
        if (ev && WARP_EVENTS.has(ev)) {
          this.path = []; this.marker.visible = false;
          this.onWarp(ev, me.gx, me.gy);
        }
        // 不在本地掷遇敌：遇敌由服务端在走路时判定（本地掷中会把自己冻住，但服务端那边没开战，就再也走不动）
      }
      if (!me.moving && this.stepClock >= me.stepDur && !this.frozen && !this.isFollower) {
        const kd = this.held.size ? this.keyDir(me) : -1;
        if (kd >= 0) { this.path = [kd]; this.pendingTalk = null; }   // 按着方向键：一格一格往那边走，盖过点地面的路线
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
      if (this.nav && !me.moving && !this.path.length && !this.frozen && !this.switching) this.navStep();
      this.redrawMapIfNeeded(me.gx, me.gy);   // 地图换了或走远了就重画（只在离上次画的中心够远时才真画）
      const s = this.app.screen;
      this.scene.scale.set(this.zoom);
      this.scene.position.set(Math.round(s.width / 2 - me.root.x * this.zoom), Math.round(s.height / 2 - me.root.y * this.zoom));
    } else if (this.selfPos && !this.switching) {
      const p = iso(this.selfPos.x, this.selfPos.y), s = this.app.screen;
      this.scene.scale.set(this.zoom);
      this.scene.position.set(s.width / 2 - p.x * this.zoom, s.height / 2 - p.y * this.zoom);
    }
  }

  get hd() { return hdMode; }
  /** 切换 原图/高清：地图和人物都按新画质重新要图 */
  setHd(on: boolean) {
    if (on === hdMode) return;
    setHdMode(on);
    for (const a of this.actors.values()) a.resetTexture();
    const me = this.self;
    this.drawnAt = { x: -999, y: -999 };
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
  debugCrowd(n: number, gfx = 100000) {
    for (const [id, a] of this.actors) if (id.startsWith('crowd')) { a.root.destroy({ children: true }); this.actors.delete(id); }
    clearInterval(this.crowdTimer);
    const me = this.self;
    if (!n || !me) return 0;
    const mine: Actor[] = [];
    for (let i = 0; i < n; i++) {
      const x = me.gx + Math.floor(Math.random() * 21) - 10, y = me.gy + Math.floor(Math.random() * 21) - 10;
      const a = new Actor({ id: `crowd${i}`, kind: 1, x, y, dir: i % 8, gfx: gfx + (i % 12), level: 1, name: `路人${i}` });
      this.actors.set(`crowd${i}`, a); this.things.addChild(a.root); mine.push(a);
    }
    this.crowdTimer = setInterval(() => {
      for (const a of mine) if (!a.moving && Math.random() < 0.5) { const d = Math.floor(Math.random() * 8); a.stepTo(a.gx + DIRS[d][0], a.gy + DIRS[d][1], d); }
    }, 250);
    return mine.length;
  }
  private crowdTimer: ReturnType<typeof setInterval> | undefined;
  // ---------- 带路（小地图点哪走哪、任务面板“带路”） ----------
  /** 全部地图名和无条件传送（素材服务 /api/floors.json，第一次用时取） */
  private floors: { names: Record<string, string>; warps: number[][]; encount?: number[][] } | null = null;
  private floorsLoading: Promise<void> | null = null;
  loadFloors(): Promise<void> {
    this.floorsLoading ??= fetch('/api/floors.json').then((r) => r.json()).then((d) => { this.floors = d; }).catch(() => { this.floorsLoading = null; });
    return this.floorsLoading;
  }
  /** 地图名（不知道就写编号） */
  floorName(floor: number): string { return this.floors?.names[String(floor)] ?? `地图 ${floor}`; }
  /** 正在带路去哪；null 是没在带路 */
  nav: { floor: number; x: number; y: number; label: string } | null = null;
  /** 任务追踪的目标（小地图、整张地图上闪的点）；不会自己走，点“前往”才走 */
  goal: { floor: number; x: number; y: number; label: string } | null = null;
  setGoal(g: { floor: number; x: number; y: number; label: string } | null) { this.goal = g; if (g) void this.loadFloors(); }
  /** 目标不在这张图：下一张该去哪张图、这张图上通往它的门 */
  private goalDoors(): { next: number; tiles: [number, number][] } | null {
    const g = this.goal, m = this.map;
    if (!g || !m || g.floor === m.floor || !this.floors) return null;
    const next = this.nextFloor(m.floor, g.floor);
    if (next == null) return null;
    const tiles: [number, number][] = [];
    for (const e of this.floors.warps) if (e[0] === m.floor && e[3] === next) tiles.push([e[1], e[2]]);
    return { next, tiles };
  }
  private navBad = new Set<string>();
  private navAt = 0;
  private navTries = 0;
  /** 带路的进展（出发、到了、走不到），界面上显示 */
  onNav: (text: string, done: boolean) => void = () => {};
  /** 带我去 floor 的 (x,y)（走到它旁边 1 格内就算到）。跨地图时按传送表一张图一张图走，路上遇敌打完接着走 */
  async navigateTo(floor: number, x: number, y: number, label = '') {
    await this.loadFloors();
    this.nav = { floor, x, y, label: label || `${this.floorName(floor)} ${x},${y}` };
    this.navBad.clear(); this.navTries = 0; this.navAt = 0;
    this.pendingTalk = null; this.path = [];
    this.onNav(`带路：去 ${this.nav.label}`, false);
  }
  navCancel() { if (this.nav) { this.nav = null; this.onNav('', true); } }
  private isWarp(x: number, y: number) {
    const m = this.map; if (!m) return false;
    const ev = this.eventAt.get(y * m.w + x);
    return !!ev && WARP_EVENTS.has(ev);
  }
  /** 地图之间怎么走：按传送表广度搜索，返回下一张要去的图 */
  private nextFloor(from: number, to: number): number | null {
    const W = this.floors?.warps ?? [];
    const prev = new Map<number, number>([[from, from]]), q = [from];
    while (q.length) {
      const f = q.shift()!;
      if (f === to) break;
      for (const e of W) if (e[0] === f && !prev.has(e[3]) && !this.navBad.has(`${e[0]}>${e[3]}`)) { prev.set(e[3], f); q.push(e[3]); }
    }
    if (!prev.has(to)) return null;
    let f = to; while (prev.get(f) !== from) f = prev.get(f)!;
    return f;
  }
  /** 整张图上的远路：从自己走到 targets 里最近的一格（不路过别的传送格）。返回方向序列，走不到返回 null */
  private farPath(targets: Set<number>): number[] | null {
    const m = this.map, me = this.self;
    if (!m || !me) return null;
    const W = m.w, H = m.h, s = me.gy * W + me.gx;
    if (targets.has(s)) return [];
    const prev = new Int32Array(W * H).fill(-1), dirOf = new Int8Array(W * H), q = new Int32Array(W * H);
    let h = 0, t = 0, end = -1; prev[s] = s; q[t++] = s;
    const blocked = new Set<number>(); for (const a of this.actors.values()) if (a !== this.self) blocked.add(a.gy * W + a.gx);
    while (h < t && end < 0) {
      const k = q[h++], x = k % W, y = (k / W) | 0;
      for (let d = 0; d < 8; d++) {
        const nx = x + DIRS[d][0], ny = y + DIRS[d][1];
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
        const nk = ny * W + nx;
        if (prev[nk] >= 0) continue;
        // 出口格本身在地图上可能标成不能走（村子边上的门），踩得上去就行，所以目标格不查能不能走
        const isT = targets.has(nk);
        if (!isT && !this.walkable(nx, ny)) continue;
        if (DIRS[d][0] && DIRS[d][1] && (!this.walkable(x + DIRS[d][0], y) || !this.walkable(x, y + DIRS[d][1]))) continue;
        if (!isT && (this.isWarp(nx, ny) || (blocked.has(nk) && Math.abs(nx - me.gx) + Math.abs(ny - me.gy) < 4))) continue;
        prev[nk] = k; dirOf[nk] = d; q[t++] = nk;
        if (isT) { end = nk; break; }
      }
    }
    if (end < 0) return null;
    const out: number[] = [];
    for (let k = end; k !== s; k = prev[k]) out.unshift(dirOf[k]);
    return out;
  }
  private navStep() {
    const n = this.nav, m = this.map, me = this.self;
    if (!n || !m || !me) return;
    const now = performance.now();
    if (now - this.navAt < 600) return;
    this.navAt = now;
    if (++this.navTries > 400) { this.nav = null; this.onNav(`带路停了：走了很久还没到 ${n.label}`, true); return; }
    if (m.floor === n.floor) {
      if (Math.max(Math.abs(me.gx - n.x), Math.abs(me.gy - n.y)) <= 1) { this.nav = null; this.onNav(`到了：${n.label}`, true); return; }
      const near = new Set<number>();
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const x = n.x + dx, y = n.y + dy; if (this.walkable(x, y) && !this.isWarp(x, y)) near.add(y * m.w + x); }
      const p = this.farPath(near);
      if (!p) { this.nav = null; this.onNav(`走不到 ${n.label}（这张图上没有路过去）`, true); return; }
      this.path = p; this.onNav(`带路：去 ${n.label}`, false); return;   // 到了目标那张图：换成最后一段（同样的话追踪条不重画、不进聊天）
    }
    const next = this.nextFloor(m.floor, n.floor);
    if (next == null) { this.nav = null; this.onNav(`不知道怎么从 ${this.floorName(m.floor)} 去 ${this.floorName(n.floor)}（中间可能有要道具或等级的关卡）`, true); return; }
    const exits = new Set<number>();
    for (const e of this.floors!.warps) if (e[0] === m.floor && e[3] === next) exits.add(e[2] * m.w + e[1]);
    if (exits.has(me.gy * m.w + me.gx)) {
      // 站在出口上（刚被传过来就落在这里）：踩上去才算，先挪开一格
      for (let d = 0; d < 8; d++) { const x = me.gx + DIRS[d][0], y = me.gy + DIRS[d][1]; if (this.walkable(x, y) && !exits.has(y * m.w + x) && !this.isWarp(x, y)) { this.path = [d]; return; } }
    }
    const p = this.farPath(exits);
    if (!p) { this.navBad.add(`${m.floor}>${next}`); return; }   // 这张图上走不到那个出口：换条路
    this.path = p;
    this.onNav(`带路：去 ${n.label}（先到 ${this.floorName(next)}）`, false);
  }
  /** 全部地图名和无条件传送（给大地图标注地名与搜索跨图导航用） */
  floorsData() { return this.floors; }
  /** 小地图要的：当前地图、自己、周围的人、传送格、地表与物件编号 */
  miniInfo() {
    const m = this.map;
    if (!m) return null;
    return {
      floor: m.floor, w: m.w, h: m.h, tiles: m.tiles, objs: m.objs, block: m.block,
      self: this.self ? { x: this.self.gx, y: this.self.gy } : this.selfPos ? { x: this.selfPos.x, y: this.selfPos.y } : null,
      actors: [...this.actors.values()].filter((a) => a !== this.self).map((a) => ({ x: a.gx, y: a.gy, kind: a.data.kind, name: a.data.name })),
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
