import type { Pet } from '../net/status.ts';
import { petBaseReady, petGrowth } from './petgrowth.ts';

// K 包会复用同一个槽位对象。只在评级输入变化时重算。
const ratings = new WeakMap<Pet, { key: string; perfect: boolean }>();
export function isPerfect(p?: Pet | null) {
  if (!p || !petBaseReady()) return false;
  const key = [p.transmigration, p.perfectTurn, p.petId, p.level, p.allocPoint, p.petRank, p.growthData, p.ylv, p.yhp, p.yatk, p.ydef, p.yquick,
    p.maxHp, p.atk, p.def, p.quick, p.gearHp, p.gearAtk, p.gearDef, p.gearQuick].join('/');
  const old = ratings.get(p);
  if (old?.key === key) return old.perfect;
  const entry = { key, perfect: false };
  ratings.set(p, entry);
  entry.perfect = petGrowth(p).grade?.name === '完美';
  return entry.perfect;
}

let sheet: HTMLCanvasElement | undefined;
export function sparkleSheet() {
  if (sheet) return sheet;
  const c = document.createElement('canvas');
  c.width = 192; c.height = 160;
  const g = c.getContext('2d')!;
  g.scale(2, 2);
  for (const [x, y, r] of [[13, 20, 10], [82, 41, 7], [30, 67, 5]]) {
    const halo = g.createRadialGradient(x, y, 0, x, y, 1.5*r);
    halo.addColorStop(0, '#fffccc');
    halo.addColorStop(.45, '#ffcd35ac');
    halo.addColorStop(1, '#ffb00000');
    g.fillStyle = halo;
    g.fillRect(x-1.5*r, y-1.5*r, 3*r, 3*r);
    for (const [scale, color] of [[1, '#b86b17'], [.91, '#ffda47'], [.68, '#fffff4']] as const) {
      g.beginPath();
      for (let i = 0; i < 8; i++) {
        const angle = i * Math.PI / 4, len = scale * r * (i % 2 ? .24 : 1);
        g.lineTo(x + .8*len*Math.cos(angle), y + 1.14*len*Math.sin(angle));
      }
      g.closePath();
      g.fillStyle = color;
      g.fill();
    }
  }
  return sheet = c;
}

export const breathMs = 2800;
export function sparkleLayer(x: number, y: number, size = 1) {
  const layer = document.createElement('canvas');
  const src = sparkleSheet();
  layer.width = src.width; layer.height = src.height;
  layer.getContext('2d')!.drawImage(src, 0, 0);
  const px = (n: number) => 'calc(var(--u, 1px) * ' + n + ')';
  Object.assign(layer.style, { position: 'absolute', pointerEvents: 'none',
    left: px(x - 48*size), top: px(y - 80*size), width: px(96*size), height: px(80*size) });
  layer.animate([{ opacity: .32, transform: 'scale(.86)' }, { opacity: 1, transform: 'scale(1)' }],
    { duration: breathMs / 2, iterations: Infinity, direction: 'alternate', easing: 'ease-in-out' }).startTime = 0;
  return layer;
}
