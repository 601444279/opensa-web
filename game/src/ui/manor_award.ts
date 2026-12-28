import { loadSpr, type Frame, type SprData } from '../sprites.ts';
import { sfx } from '../sfx.ts';
import { manors } from './manors.ts';

if (typeof document !== 'undefined' && !(globalThis as { process?: { versions?: { node?: string } } }).process?.versions?.node) {
  // @ts-expect-error -- 独立 CSS 由 Vite 打包加载，Node 单测环境跳过
  void import('./manor_award.css');
}

export interface ManorPoint {
  x: number;
  y: number;
}

const MASTER_TITLE = '十大庄园骑乘大师';
const PET_LEVEL = 80;
const ACT_ATTACK = 0;
const ACT_STAND = 3;
const ACT_WALK = 4;
const ACT_HAPPY = 7;

const PI = Math.PI;
const TAU = Math.PI * 2;

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - (1 - x) ** 3;
}

function easeOutBack(t: number): number {
  const x = clamp01(t);
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * (x - 1) ** 3 + c1 * (x - 1) ** 2;
}

function countBits(mask: number, total: number): number {
  let n = 0;
  for (let i = 0; i < total; i++) {
    if ((mask & (1 << i)) !== 0) n++;
  }
  return n;
}

function hasBit(mask: number, i: number): boolean {
  return (mask & (1 << i)) !== 0;
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (tag === 'button') node.classList.add('noskin');
  if (text) node.textContent = text;
  return node;
}

function addFangs(panel: HTMLElement): void {
  panel.append(
    el('span', 'ma-fang ma-fang-tl'),
    el('span', 'ma-fang ma-fang-tr'),
    el('span', 'ma-fang ma-fang-bl'),
    el('span', 'ma-fang ma-fang-br'),
  );
}

/** 选出最合适的朝向动画数据（正面朝向优先 0 -> 1 -> 7 -> 首个可用方向） */
function pickActionFrames(
  spr: SprData | null,
  action: number,
  preferredDirs: readonly number[] = [0, 1, 7],
): { time: number; frames: Frame[] } | null {
  const actions = spr?.actions;
  if (!actions) return null;
  const dirs = actions[String(action)];
  if (!dirs) return null;
  for (const d of preferredDirs) {
    const seq = dirs[String(d)];
    if (seq?.frames?.length) return seq;
  }
  const first = Object.values(dirs).find((seq) => seq?.frames?.length);
  return first ?? null;
}

/** 复用项目 loadSpr + /api/gfx/{bmp}.png{HD_QUERY} 的动态宠物播放器 */
class ManorSpritePlayer {
  readonly canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private w: number;
  private h: number;
  private k: number;
  private gfx = 0;
  private spr: SprData | null = null;
  private imgs = new Map<number, HTMLImageElement>();
  private raf = 0;
  private start = 0;
  private mode: 'idle' | 'battle' = 'idle';
  private battleUntil = 0;
  private lastSoundKey = '';
  private fallbackSoundPlayed = false;
  private playSound: boolean;

  constructor(canvas: HTMLCanvasElement, w: number, h: number, playSound = false) {
    this.canvas = canvas;
    this.w = w;
    this.h = h;
    this.playSound = playSound;
    this.k = Math.max(1, Math.min(3, Math.ceil(window.devicePixelRatio || 1)));
    canvas.width = w * this.k;
    canvas.height = h * this.k;
    this.ctx = canvas.getContext('2d')!;
    this.start = performance.now();
    const tick = (now: number) => {
      this.draw(now);
      this.raf = requestAnimationFrame(tick);
    };
    this.raf = requestAnimationFrame(tick);
  }

  async set(gfx: number, battle = false): Promise<void> {
    this.gfx = gfx;
    this.ctx.clearRect(0, 0, this.w, this.h);
    this.spr = null;
    this.imgs.clear();
    this.start = performance.now();
    this.mode = battle ? 'battle' : 'idle';
    this.battleUntil = battle ? this.start + 1550 : 0;
    this.lastSoundKey = '';
    this.fallbackSoundPlayed = false;

    const data = await loadSpr(gfx);
    if (this.gfx !== gfx) return;
    this.spr = data;
    this.warmSequence(this.resolveSeq(this.start));
  }

  triggerBattle(): void {
    const now = performance.now();
    this.start = now;
    this.mode = 'battle';
    this.battleUntil = now + 1300;
    this.lastSoundKey = '';
    this.fallbackSoundPlayed = false;
    this.warmSequence(this.resolveSeq(now));
  }

  stop(): void {
    cancelAnimationFrame(this.raf);
    this.gfx = -1;
    this.imgs.clear();
  }

  private getImg(bmp: number): HTMLImageElement {
    let im = this.imgs.get(bmp);
    if (!im) {
      im = new Image();
      im.src = `/api/gfx/${bmp}.png`;
      this.imgs.set(bmp, im);
    }
    return im;
  }

  private warmSequence(seq: { time: number; frames: Frame[] } | null): void {
    if (!seq) return;
    for (const f of seq.frames) this.getImg(f.bmp);
  }

  private resolveSeq(now: number): { time: number; frames: Frame[] } | null {
    if (!this.spr) return null;
    if (this.mode === 'battle' && now < this.battleUntil) {
      return (
        pickActionFrames(this.spr, ACT_ATTACK) ??
        pickActionFrames(this.spr, ACT_HAPPY) ??
        pickActionFrames(this.spr, ACT_WALK) ??
        pickActionFrames(this.spr, ACT_STAND)
      );
    }
    const stand = pickActionFrames(this.spr, ACT_STAND);
    const hasMotion = stand && new Set(stand.frames.map((f) => f.bmp)).size > 1;
    return (hasMotion ? stand : null) ?? pickActionFrames(this.spr, ACT_WALK) ?? stand ?? pickActionFrames(this.spr, ACT_ATTACK);
  }

  private draw(now: number): void {
    if (!this.canvas.isConnected) return;
    const t = Math.max(0, (now - this.start) / 1000);
    const inBattle = this.mode === 'battle' && now < this.battleUntil;

    const seq = this.resolveSeq(now);
    const c = this.ctx;
    c.setTransform(this.k, 0, 0, this.k, 0, 0);

    if (!seq?.frames.length) return;

    this.warmSequence(seq);
    const ms = seq.time || 800;
    const idx = Math.floor(((now - this.start) / ms) * seq.frames.length) % seq.frames.length;
    const frame = seq.frames[idx];

    // 播放战斗动作帧自带的宠物叫声（与 world.ts / battle_movie.ts 一致）
    if (this.playSound && inBattle) {
      const sndKey = `${this.gfx}:${idx}`;
      if (frame.snd && frame.snd < 10000 && this.lastSoundKey !== sndKey) {
        this.lastSoundKey = sndKey;
        this.fallbackSoundPlayed = true;
        sfx.no(frame.snd);
      } else if (!this.fallbackSoundPlayed && t > 0.35 && !seq.frames.some((f) => f.snd && f.snd < 10000)) {
        this.fallbackSoundPlayed = true;
        sfx.no(216);
      }
    }

    const im = this.getImg(frame.bmp);
    if (!im.complete || !im.naturalWidth) return;

    c.clearRect(0, 0, this.w, this.h);
    c.imageSmoothingEnabled = im.naturalWidth > frame.w;
    c.imageSmoothingQuality = 'high';

    const pad = 4;
    let x0 = 0;
    let x1 = 0;
    let y0 = 0;
    let y1 = 0;
    for (const g of seq.frames) {
      x0 = Math.min(x0, g.ox);
      x1 = Math.max(x1, g.ox + g.w);
      y0 = Math.min(y0, g.oy);
      y1 = Math.max(y1, g.oy + g.h);
    }
    const bw = x1 - x0 || 1;
    const bh = y1 - y0 || 1;
    const scale = Math.min(1.6, (this.w - pad * 2) / bw, (this.h - pad * 2) / bh);
    const ox = this.w / 2 - ((x0 + x1) / 2) * scale;
    const leapY = inBattle && t < 0.72 ? -Math.sin((t / 0.72) * PI) * 14 : 0;
    const oy = this.h - pad - y1 * scale + leapY;
    c.drawImage(im, ox + frame.ox * scale, oy + frame.oy * scale, frame.w * scale, frame.h * scale);
  }
}

/* ============================================================
 * 一、授予动效（showManorAward）
 * ============================================================ */
interface GoldParticle {
  angle: number;
  radius: number;
  speedY: number;
  size: number;
  phase: number;
  life: number;
  kind: 'pixel' | 'cross';
  color: string;
}

interface BurstParticle {
  originX: number;
  originY: number;
  vx: number;
  vy: number;
  delay: number;
  size: number;
  color: string;
}

let activeAwardClose: (() => void) | null = null;

function drawFootTotem(
  c: CanvasRenderingContext2D,
  x: number,
  y: number,
  t: number,
  duration: number,
  allCollected: boolean,
): void {
  const enter = easeOutBack(t / 0.42);
  const fadeOut = clamp01((duration - t) / 0.45);
  const alpha = clamp01(t / 0.16) * fadeOut;
  if (alpha <= 0.01) return;

  c.save();
  c.globalAlpha = alpha;

  // 1. 冲天金色光柱（0.12s ~ 1.3s 强光，随后柔和余辉）
  const pillarPeak = Math.exp(-(((t - 0.55) / 0.48) ** 2));
  const pillarAlpha = Math.max(0.14 * fadeOut, pillarPeak * 0.78);
  const pillarH = 210 + 70 * pillarPeak;
  const pillarW = (allCollected ? 62 : 48) * (0.75 + 0.35 * enter);
  const grad = c.createLinearGradient(x, y, x, y - pillarH);
  grad.addColorStop(0, `rgba(255, 224, 118, ${pillarAlpha})`);
  grad.addColorStop(0.45, `rgba(255, 192, 64, ${pillarAlpha * 0.52})`);
  grad.addColorStop(1, 'rgba(255, 180, 40, 0)');
  c.fillStyle = grad;
  c.fillRect(x - pillarW, y - pillarH, pillarW * 2, pillarH);

  // 核心细像素光带
  c.fillStyle = `rgba(255, 248, 212, ${pillarAlpha * 0.65})`;
  c.fillRect(x - 6, y - pillarH * 0.85, 12, pillarH * 0.85);

  // 2. 地面透视金色图腾法阵
  c.translate(x, y);
  c.scale(1, 0.42);

  const baseR = (allCollected ? 96 : 82) * enter;
  // 地面暖金光晕
  const glow = c.createRadialGradient(0, 0, 8, 0, 0, baseR * 1.25);
  glow.addColorStop(0, 'rgba(255, 242, 180, 0.56)');
  glow.addColorStop(0.62, 'rgba(235, 168, 42, 0.28)');
  glow.addColorStop(1, 'rgba(235, 168, 42, 0)');
  c.fillStyle = glow;
  c.beginPath();
  c.arc(0, 0, baseR * 1.25, 0, TAU);
  c.fill();

  // 外圈石器刻齿符文环（逆时针缓慢旋转）
  c.save();
  c.rotate(-t * 0.75);
  c.strokeStyle = '#ffe58f';
  c.lineWidth = 3.2;
  c.beginPath();
  c.arc(0, 0, baseR, 0, TAU);
  c.stroke();

  c.strokeStyle = '#d99326';
  c.lineWidth = 2;
  c.beginPath();
  c.arc(0, 0, baseR * 0.84, 0, TAU);
  c.stroke();

  const teeth = 12;
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * TAU;
    c.save();
    c.rotate(a);
    // 像素图腾兽牙刻纹
    c.fillStyle = i % 2 === 0 ? '#fff4c2' : '#ffca54';
    c.beginPath();
    c.moveTo(baseR * 0.84, -5);
    c.lineTo(baseR * 1.09, 0);
    c.lineTo(baseR * 0.84, 5);
    c.closePath();
    c.fill();
    c.restore();
  }
  c.restore();

  // 内圈石器太阳/四象图腾环（顺时针旋转）
  c.save();
  c.rotate(t * 1.15);
  c.strokeStyle = '#fff1b8';
  c.lineWidth = 2.4;
  c.beginPath();
  c.arc(0, 0, baseR * 0.56, 0, TAU);
  c.stroke();

  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    const r1 = baseR * 0.34;
    const r2 = baseR * 0.66;
    c.strokeStyle = i % 2 === 0 ? '#fff6cf' : '#ffc84b';
    c.lineWidth = 2.6;
    c.beginPath();
    c.moveTo(Math.cos(a) * r1, Math.sin(a) * r1);
    c.lineTo(Math.cos(a) * r2, Math.sin(a) * r2);
    c.stroke();
  }
  c.restore();

  c.restore();
}

function drawTeamFlashes(
  c: CanvasRenderingContext2D,
  points: ManorPoint[],
  t: number,
  sounded: Set<number>,
): void {
  if (!points.length) return;
  const leader = points[0];

  for (let i = 0; i < points.length; i++) {
    const delay = 0.24 + i * 0.2;
    const local = t - delay;
    if (local < 0 || local > 0.88) continue;

    if (!sounded.has(i)) {
      sounded.add(i);
      if (i > 0 && i <= 4) sfx.no(102);
    }

    const p = points[i];
    const prog = clamp01(local / 0.88);
    const flash = Math.sin(prog * PI);

    c.save();
    // 队长向队友传递的金色羁绊弧光
    if (i > 0 && prog < 0.55) {
      const linkProg = clamp01(prog / 0.55);
      const midX = (leader.x + p.x) / 2;
      const midY = Math.min(leader.y, p.y) - 46;
      c.strokeStyle = `rgba(255, 224, 122, ${(1 - linkProg) * 0.65})`;
      c.lineWidth = 2.4;
      c.beginPath();
      c.moveTo(leader.x, leader.y - 12);
      c.quadraticCurveTo(midX, midY, p.x, p.y - 12);
      c.stroke();
    }

    // 脚底扩散金环
    c.save();
    c.translate(p.x, p.y);
    c.scale(1, 0.42);
    const ringR = 24 + easeOutCubic(prog) * 44;
    c.strokeStyle = `rgba(255, 236, 158, ${flash * 0.92})`;
    c.lineWidth = 3.2;
    c.beginPath();
    c.arc(0, 0, ringR, 0, TAU);
    c.stroke();
    c.restore();

    // 竖直闪光柱
    const colH = 128 * (0.65 + 0.35 * flash);
    const colGrad = c.createLinearGradient(p.x, p.y, p.x, p.y - colH);
    colGrad.addColorStop(0, `rgba(255, 232, 138, ${flash * 0.68})`);
    colGrad.addColorStop(1, 'rgba(255, 206, 82, 0)');
    c.fillStyle = colGrad;
    c.fillRect(p.x - 18, p.y - colH, 36, colH);

    // 像素金星溅射
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * TAU + i;
      const dist = 14 + prog * 34;
      const sx = p.x + Math.cos(a) * dist;
      const sy = p.y - 16 - prog * 54 + Math.sin(a) * 10;
      c.fillStyle = `rgba(255, 245, 196, ${flash})`;
      c.fillRect(Math.round(sx) - 2, Math.round(sy) - 2, 4, 4);
    }
    c.restore();
  }
}

export function showManorAward(index: number, mask: number, points: ManorPoint[]): void {
  if (typeof document === 'undefined') return;
  activeAwardClose?.();

  const total = manors.length;
  const safeIndex = total > 0 ? Math.max(0, Math.min(total - 1, index)) : 0;
  const item = manors[safeIndex] ?? {
    name: '庄园坐骑',
    manor: '未知庄园',
    gfx: 0,
    floor: 0,
    x: 0,
    y: 0,
    trans: 0,
    price: 0,
  };
  const effectiveMask = mask | (1 << safeIndex);
  const collected = countBits(effectiveMask, total);
  const allCollected = total > 0 && collected >= total;
  const duration = allCollected ? 5 : 4.3;

  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

  const layer = el('div', 'ma-award-layer');
  layer.setAttribute('role', 'status');
  layer.setAttribute('aria-live', 'polite');

  const fxCanvas = document.createElement('canvas');
  fxCanvas.className = 'ma-award-fx';

  const card = el('div', `ma-stone-panel ma-award-card${allCollected ? ' complete' : ''}`);
  addFangs(card);

  const head = el('div', 'ma-award-head');
  head.append(el('div', 'ma-plank', allCollected ? MASTER_TITLE : '全队永久习得骑乘资格'));

  const stage = el('div', 'ma-award-stage');
  const stageRing = el('div', 'ma-award-stage-ring');
  const petCanvas = document.createElement('canvas');
  stage.append(stageRing, petCanvas);

  const identity = el('div', 'ma-award-identity');
  identity.append(
    el('span', 'ma-award-manor', item.manor),
    el('div', 'ma-award-pet', item.name),
  );

  const slab = el('div', 'ma-award-slab');
  const slabTop = el('div', 'ma-slab-top');
  slabTop.append(
    el('span', '', '庄园骑乘收集进度'),
    el('span', 'ma-slab-count', `${collected} / ${total}`),
  );

  const stamps = el('div', 'ma-stamps');
  for (let i = 0; i < total; i++) {
    const lit = hasBit(effectiveMask, i);
    const fresh = i === safeIndex;
    const dot = el('span', `ma-stamp${lit ? ' lit' : ''}${fresh ? ' fresh' : ''}`, String(i + 1));
    dot.title = manors[i]?.name ?? `第 ${i + 1} 种`;
    stamps.append(dot);
  }

  const titleBar = el('div', `ma-title-bar${allCollected ? ' unlocked' : ''}`);
  if (allCollected) {
    titleBar.textContent = `十种骑宠集齐 · 称号「${MASTER_TITLE}」已解锁`;
  } else {
    titleBar.append(
      document.createTextNode('称号「'),
      el('b', '', MASTER_TITLE),
      document.createTextNode(`」进度：还差 ${Math.max(0, total - collected)} 种`),
    );
  }

  slab.append(slabTop, stamps, titleBar);
  const tip = el('div', 'ma-award-tip', '点击任意处关闭');
  card.append(head, stage, identity, slab, tip);
  layer.append(fxCanvas, card);
  document.body.appendChild(layer);

  // 初始播放达成音效
  sfx.no(211);

  const petPlayer = new ManorSpritePlayer(petCanvas, 240, 158, true);
  void petPlayer.set(item.gfx);
  const attack = window.setTimeout(() => petPlayer.triggerBattle(), 1400);

  // 准备视口粒子
  const vw = window.innerWidth || 1440;
  const vh = window.innerHeight || 900;
  const originList: ManorPoint[] = points.length > 0 ? points : [{ x: vw * 0.5, y: vh * 0.72 }];
  const selfPt = originList[0];

  const particleCount = reducedMotion ? 12 : allCollected ? 56 : 38;
  const particles: GoldParticle[] = Array.from({ length: particleCount }, (_, i) => ({
    angle: (i / particleCount) * TAU + (i % 3) * 0.35,
    radius: 18 + ((i * 29) % 72),
    speedY: 42 + ((i * 17) % 64),
    size: i % 4 === 0 ? 5 : 3,
    phase: (i * 0.19) % 1,
    life: 1.1 + ((i * 13) % 10) * 0.11,
    kind: i % 5 === 0 ? 'cross' : 'pixel',
    color: i % 3 === 0 ? '#fff7d1' : i % 3 === 1 ? '#ffd866' : '#f0a630',
  }));

  // 集齐全部时的额外庆祝烟花粒子
  const bursts: BurstParticle[] = [];
  if (allCollected && !reducedMotion) {
    const centers: [number, number, number][] = [
      [vw * 0.5, vh * 0.36, 0.85],
      [vw * 0.34, vh * 0.44, 1.35],
      [vw * 0.66, vh * 0.44, 1.55],
    ];
    for (const [bx, by, delay] of centers) {
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * TAU + delay;
        const sp = 95 + (i % 5) * 34;
        bursts.push({
          originX: bx,
          originY: by,
          vx: Math.cos(a) * sp,
          vy: Math.sin(a) * sp - 42,
          delay,
          size: i % 3 === 0 ? 5 : 3,
          color: i % 3 === 0 ? '#fff6c7' : i % 3 === 1 ? '#ffd257' : '#ff9838',
        });
      }
    }
  }

  const fxCtx = fxCanvas.getContext('2d')!;
  const syncSize = () => {
    const dpr = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    fxCanvas.width = Math.floor(window.innerWidth * dpr);
    fxCanvas.height = Math.floor(window.innerHeight * dpr);
    fxCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };
  syncSize();

  let closed = false;
  let raf = 0;
  const start = performance.now();
  const teamSounded = new Set<number>();
  let celebrationSounded = false;

  const finish = () => {
    if (closed) return;
    closed = true;
    cancelAnimationFrame(raf);
    window.clearTimeout(attack);
    petPlayer.stop();
    window.removeEventListener('resize', syncSize);
    window.removeEventListener('keydown', onKey, true);
    layer.classList.add('closing');
    if (activeAwardClose === finish) activeAwardClose = null;
    window.setTimeout(() => layer.remove(), 260);
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' || e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      e.stopImmediatePropagation();
      finish();
    }
  };

  activeAwardClose = finish;
  layer.addEventListener('click', (e) => {
    e.stopPropagation();
    finish();
  });
  window.addEventListener('resize', syncSize);
  window.addEventListener('keydown', onKey, true);
  requestAnimationFrame(() => layer.classList.add('show'));

  const tick = (now: number) => {
    if (closed) return;
    const t = (now - start) / 1000;
    if (t >= duration) {
      finish();
      return;
    }

    if (allCollected && !celebrationSounded && t >= 0.85) {
      celebrationSounded = true;
      sfx.no(115);
    }

    const cw = window.innerWidth;
    const ch = window.innerHeight;
    fxCtx.clearRect(0, 0, cw, ch);

    // 全集齐背后旋转太阳神光轮
    if (allCollected && !reducedMotion) {
      const rayAlpha = clamp01((t - 0.55) / 0.4) * clamp01((duration - t) / 0.5) * 0.24;
      if (rayAlpha > 0.01) {
        fxCtx.save();
        fxCtx.translate(cw / 2, ch / 2);
        fxCtx.rotate(t * 0.28);
        const rays = fxCtx.createRadialGradient(0, 0, 24, 0, 0, Math.min(cw, ch) * 0.52);
        rays.addColorStop(0, `rgba(255, 232, 138, ${rayAlpha * 1.4})`);
        rays.addColorStop(1, 'rgba(255, 198, 64, 0)');
        fxCtx.fillStyle = rays;
        for (let i = 0; i < 16; i++) {
          fxCtx.rotate(TAU / 16);
          fxCtx.beginPath();
          fxCtx.moveTo(0, 0);
          fxCtx.lineTo(-18, Math.min(cw, ch) * 0.52);
          fxCtx.lineTo(18, Math.min(cw, ch) * 0.52);
          fxCtx.closePath();
          fxCtx.fill();
        }
        fxCtx.restore();
      }
    }

    // 1. 脚底金色图腾
    drawFootTotem(fxCtx, selfPt.x, selfPt.y, t, duration, allCollected);

    // 2. 队伍依次闪光
    drawTeamFlashes(fxCtx, originList, t, teamSounded);

    // 3. 脚底螺旋升腾金色粒子
    const fadeOut = clamp01((duration - t) / 0.45);
    for (const p of particles) {
      const local = ((t + p.phase * p.life) % p.life) / p.life;
      const a = p.angle + local * 1.6;
      const px = selfPt.x + Math.cos(a) * p.radius * (1 - local * 0.28);
      const py = selfPt.y - local * p.speedY * 2.4 + Math.sin(a) * p.radius * 0.25;
      const alpha = Math.sin(local * PI) * fadeOut;
      if (alpha <= 0.02) continue;
      fxCtx.fillStyle = p.color;
      fxCtx.globalAlpha = alpha;
      const rx = Math.round(px);
      const ry = Math.round(py);
      if (p.kind === 'cross') {
        fxCtx.fillRect(rx - p.size, ry - 1, p.size * 2 + 1, 2);
        fxCtx.fillRect(rx - 1, ry - p.size, 2, p.size * 2 + 1);
      } else {
        fxCtx.fillRect(rx, ry, p.size, p.size);
      }
    }
    fxCtx.globalAlpha = 1;

    // 4. 全集齐额外庆祝烟花
    for (const b of bursts) {
      const bt = t - b.delay;
      if (bt < 0 || bt > 1.25) continue;
      const prog = bt / 1.25;
      const bx = b.originX + b.vx * bt;
      const by = b.originY + b.vy * bt + 150 * bt * bt;
      fxCtx.globalAlpha = (1 - prog) * fadeOut;
      fxCtx.fillStyle = b.color;
      fxCtx.fillRect(Math.round(bx), Math.round(by), b.size, b.size);
    }
    fxCtx.globalAlpha = 1;

    raf = requestAnimationFrame(tick);
  };

  raf = requestAnimationFrame(tick);
}

/* ============================================================
 * 二、图鉴内庄园骑乘收藏子窗（showManorBook）
 * ============================================================ */
let activeBookClose: (() => void) | null = null;

export function showManorBook(mask: number, available: number, go: (index: number) => void): void {
  if (typeof document === 'undefined') return;
  activeBookClose?.();

  const total = manors.length;
  const collected = countBits(mask, total);
  const availableCount = countBits(available, total);
  const allCollected = total > 0 && collected >= total;

  // 默认选中：优先第一只「可买未得」，其次第一只「已得」，否则第 0 只
  let selected = 0;
  const readyIdx = manors.findIndex((_, i) => hasBit(available, i) && !hasBit(mask, i));
  const gotIdx = manors.findIndex((_, i) => hasBit(mask, i));
  if (readyIdx >= 0) selected = readyIdx;
  else if (gotIdx >= 0) selected = gotIdx;

  const backdrop = el('div', 'mb-backdrop');
  const win = el('div', 'ma-stone-panel mb-win');
  win.setAttribute('role', 'dialog');
  win.setAttribute('aria-modal', 'true');
  win.setAttribute('aria-label', '庄园骑乘收藏');
  addFangs(win);

  const head = el('div', 'mb-head');
  head.append(el('div', 'ma-plank', '庄园骑乘收藏'));

  // 总览进度栏
  const summary = el('div', 'mb-summary');
  const progWrap = el('div', 'mb-prog-wrap');
  const progNums = el('div', 'mb-prog-nums');

  const gotSpan = el('span');
  gotSpan.append(document.createTextNode('已获骑乘资格 '), el('b', '', `${collected} / ${total}`));

  const winSpan = el('span', 'mb-win-count');
  winSpan.append(document.createTextNode('符合购证条件 '), el('b', '', `${availableCount} / ${total}`));

  progNums.append(gotSpan, winSpan);
  const bar = el('div', 'mb-bar');
  const barFill = el('div', 'mb-bar-fill');
  barFill.style.width = `${total > 0 ? Math.round((collected / total) * 100) : 0}%`;
  bar.append(barFill);
  progWrap.append(progNums, bar);

  const badge = el('div', `mb-badge${allCollected ? ' unlocked' : ''}`);
  badge.append(
    el('span', 'mb-badge-dot'),
    el('span', '', allCollected ? `称号已得 · ${MASTER_TITLE}` : `集齐解锁 · ${MASTER_TITLE}`),
  );
  summary.append(progWrap, badge);

  // 主体：10 只动态宠网格 + 底部详情石板
  const body = el('div', 'mb-body');
  const grid = el('div', 'mb-grid');
  const cards: HTMLButtonElement[] = [];
  const players: ManorSpritePlayer[] = [];

  for (let i = 0; i < total; i++) {
    const m = manors[i];
    const got = hasBit(mask, i);
    const eligible = hasBit(available, i);

    const cardBtn = el('button', `mb-card${got ? ' got' : ''}${i === selected ? ' selected' : ''}`);
    cardBtn.type = 'button';
    cardBtn.setAttribute('aria-pressed', String(i === selected));

    const idxTag = el('span', 'mb-card-idx', String(i + 1).padStart(2, '0'));
    const statusTag = el(
      'span',
      `mb-card-tag${got ? ' got' : eligible ? ' won' : ''}`,
      got ? '已得' : eligible ? '可买' : '未得',
    );

    const spriteBox = el('div', 'mb-sprite-box');
    const c = document.createElement('canvas');
    if (!got) c.className = 'mb-silhouette';
    spriteBox.append(c);

    const player = new ManorSpritePlayer(c, 78, 66, false);
    void player.set(m.gfx);
    players.push(player);

    const petName = el('span', 'mb-pet-name', m.name);
    const manorMini = el('span', 'mb-manor-mini', m.manor);

    cardBtn.append(idxTag, statusTag, spriteBox, petName, manorMini);
    cardBtn.onclick = () => {
      if (selected === i) {
        if (got) detailPlayer.triggerBattle();
        return;
      }
      sfx.no(217);
      selectPet(i);
    };
    cards.push(cardBtn);
    grid.append(cardBtn);
  }

  // 详情石板
  const detail = el('div', 'mb-detail');
  const detailStage = el('div', 'mb-detail-stage');
  const detailCanvas = document.createElement('canvas');
  const detailStageHint = el('span', 'mb-detail-stage-hint', '');
  detailStage.append(detailCanvas, detailStageHint);

  const detailPlayer = new ManorSpritePlayer(detailCanvas, 152, 138, true);
  players.push(detailPlayer);

  const detailInfo = el('div', 'mb-detail-info');
  const detailHead = el('div', 'mb-detail-head');
  const detailTitle = el('div', 'mb-detail-title');
  const detailName = el('span', 'mb-detail-name');
  const detailManor = el('span', 'mb-detail-manor');
  detailTitle.append(detailName, detailManor);
  const statePill = el('span', 'mb-state-pill');
  detailHead.append(detailTitle, statePill);

  const metaGrid = el('div', 'mb-meta-grid');
  const makeCell = (label: string) => {
    const cell = el('div', 'mb-meta-cell');
    const k = el('span', 'mb-meta-k', label);
    const v = el('span', 'mb-meta-v');
    cell.append(k, v);
    metaGrid.append(cell);
    return v;
  };

  const valPlace = makeCell('庄园地点');
  const valCond = makeCell('购证条件');
  const valPrice = makeCell('骑宠证售价');
  const saleInfo = makeCell('购买方式');

  detailInfo.append(detailHead, metaGrid);
  detail.append(detailStage, detailInfo);

  const selectPet = (idx: number) => {
    selected = idx;
    cards.forEach((btn, k) => {
      const on = k === idx;
      btn.classList.toggle('selected', on);
      btn.setAttribute('aria-pressed', String(on));
    });

    const m = manors[idx];
    if (!m) return;
    const got = hasBit(mask, idx);
    const eligible = hasBit(available, idx);

    detailCanvas.classList.toggle('mb-silhouette', !got);
    void detailPlayer.set(m.gfx, got);
    detailStageHint.textContent = got ? '点击试演' : '未得剪影';
    detailStage.title = got ? '点击播放战斗动作与叫声' : '获得骑乘资格后点亮原色';

    detailName.textContent = m.name;
    detailManor.textContent = m.manor;

    statePill.className = `mb-state-pill${got ? ' got' : eligible ? ' won' : ''}`;
    statePill.textContent = got ? '已获得骑乘资格' : eligible ? '可购买骑宠证' : '未达购买条件';

    valPlace.textContent = `${m.manor} · 地图${m.floor} (${m.x}, ${m.y})`;
    valCond.textContent = `${m.trans}转 · ${PET_LEVEL}级`;
    valPrice.className = 'mb-meta-v price';
    valPrice.textContent = `${m.price.toLocaleString()} 石币`;

    if (got) {
      saleInfo.className = 'mb-meta-v done';
      saleInfo.textContent = '全队永久习得';
    } else if (eligible) {
      saleInfo.className = 'mb-meta-v ready';
      saleInfo.textContent = '找骑乘认证官购买';
    } else {
      saleInfo.className = 'mb-meta-v todo';
      saleInfo.textContent = '达标后找骑乘认证官';
    }
  };

  detailStage.onclick = () => {
    if (hasBit(mask, selected)) {
      detailPlayer.triggerBattle();
    } else {
      sfx.no(220);
    }
  };

  body.append(grid, detail);

  // 底部栏
  const foot = el('div', 'mb-foot');
  const footNote = el(
    'span',
    'mb-foot-note',
    allCollected
      ? `已集齐全部庄园骑乘，获得「${MASTER_TITLE}」称号。`
      : `购证后在背包双击使用，全队永久习得。`,
  );
  const closeBtn = el('button', 'ma-stone-btn', '关闭');
  closeBtn.type = 'button';
  const travel = el('button', 'ma-stone-btn', '前往庄园');
  travel.type = 'button';
  travel.onclick = () => { close(); go(selected); };
  foot.append(footNote, travel, closeBtn);

  win.append(head, summary, body, foot);
  backdrop.append(win);
  document.body.appendChild(backdrop);

  sfx.no(202);
  if (total > 0) selectPet(selected);

  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    for (const p of players) p.stop();
    window.removeEventListener('keydown', onKey, true);
    backdrop.remove();
    sfx.no(203);
    if (activeBookClose === close) activeBookClose = null;
  };

  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopImmediatePropagation();
      close();
    }
  };

  activeBookClose = close;
  closeBtn.onclick = close;
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  window.addEventListener('keydown', onKey, true);
}
