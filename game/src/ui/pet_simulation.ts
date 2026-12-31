import type { PetBase } from './petgrowth.ts';

export const RANK: [number, number][] = [[450, 500], [470, 520], [490, 540], [510, 560], [530, 580], [550, 600]];

/** 四项内部值 → 显示的 血/攻/防/敏（不取整） */
export function show(v: number, s: number, t: number, d: number): number[] {
  return [(4 * v + s + t + d) / 100, s / 100 + (t + v) / 1000 + d / 2000, t / 100 + (s + v) / 1000 + d / 2000, d / 100];
}

// 三维成长用于同种评级和图鉴均评，血量单独展示。
export const totalGrowth = (g: number[]) => g[1] + g[2] + g[3];

export const growthByte = (n: number) => Math.max(0, Math.min(255, n));

export function unpackPoints(key: number) {
  return [key >>> 24, key >>> 16 & 255, key >>> 8 & 255, key & 255];
}

export function transRank(sum: number) {
  return sum >= 130 ? 0 : sum >= 100 ? 1 : sum >= 95 ? 2 : sum >= 85 ? 3 : sum >= 80 ? 4 : 5;
}

// NPC_PetTransManStatus / NPC_PetTransManGetAns，满养四项各 50，仅总档封顶 150。旧规则仅用于历史评级。
export function transBase(points: number[], rank: number, turn: number, level = 130, rule: 'original' | 150 | 200 = 'original') {
  const maley = rule === 'original' ? 150 : rule;
  const input = points.map(x => Math.max(1, x));
  const total = input.reduce((a, b) => a + b);
  const divisor = Math.trunc((5 - rank) * 1.2) + 5;
  const bonus = (maley === 200 ? 41 : 9) + Math.trunc((Math.min(level, rule === 'original' ? 130 : 140) - 100) / divisor);
  const budget = Math.min(turn === 1 ? 150 : 200, total + bonus);
  return input.map(x => Math.trunc(budget * ((rule === 150 ? 37 : 50) + x * 4) / (maley + total * 4)));
}

// 每项展开五种偏移，按四字节成长点合并相同结果。保留路径数计算均值，
// 二转共 625³ 条路径，档次由当转偏移后的总点数决定。
export function transDistribution(b: PetBase, turns: number, history = 3) {
  let states = new Map([[0, 1]]);
  for (let turn = 0; turn <= turns; turn++) {
    if (turn) {
      const centers = new Map<number, number>();
      for (const [key, count] of states) {
        const points = unpackPoints(key);
        const rank = turn === 1 ? b.rank : transRank(points.reduce((a, x) => a + x));
        // 0～2 为旧版 200 点转生次数，3 为全程原版，4/5 为旧 150/200 后按原版二转。
        const original = history === 3 || (history >= 4 && turn === 2);
        const legacy200 = history === 5 || (history <= 2 && turn > turns - history);
        const center = transBase(points, rank, turn, 140, original ? 'original' : legacy200 ? 200 : 150).reduce((n, x) => (n << 8) | x, 0);
        centers.set(center, (centers.get(center) ?? 0) + count);
      }
      states = centers;
    }
    for (let i = 0; i < 4; i++) {
      const shift = 24 - 8 * i;
      const next = new Map<number, number>();
      for (const [key, count] of states) {
        const x = turn ? (key >>> shift) & 255 : b.base[i];
        const rest = key & ~(255 << shift);
        for (let d = -2; d <= 2; d++) {
          const result = rest | (growthByte(x + d) << shift);
          next.set(result, (next.get(result) ?? 0) + count);
        }
      }
      states = next;
    }
  }
  return states;
}
