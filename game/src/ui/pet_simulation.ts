import type { PetBase } from './petgrowth.ts';

export const RANK: [number, number][] = [[450, 500], [470, 520], [490, 540], [510, 560], [530, 580], [550, 600]];

/** 四项内部值 → 显示的 血/攻/防/敏（不取整） */
export function show(v: number, s: number, t: number, d: number): number[] {
  return [(4 * v + s + t + d) / 100, s / 100 + (t + v) / 1000 + d / 2000, t / 100 + (s + v) / 1000 + d / 2000, d / 100];
}

// 三维成长用于同种排名和图鉴均评，血量单独展示。
export const totalGrowth = (g: number[]) => g[1] + g[2] + g[3];

// 零转穷举四项各 ±2 的组合，转宠按转数共用固定样本。用每级期望值消除样本当前等级的影响。
export function rng(seed: number) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }

export const growthByte = (n: number) => Math.max(0, Math.min(255, n));

export function rollTransPoints(b: PetBase, turns: number, roll: () => number, index?: number) {
  let points = b.base.map((x, i) => growthByte(x + (index == null ? roll() : Math.floor(index / 5 ** i) % 5 - 2)));
  let rank = b.rank;
  for (let t = 0; t < turns; t++) {
    // NPC_PetTransManStatus / NPC_PetTransManGetAns / GetNewPet。
    // 统一按 140 级、玛蕾总点数 150 算，整除 150/4 得 37。
    points = points.map(x => Math.max(1, x));
    const total = points.reduce((x, y) => x + y);
    const bonus = 9 + Math.floor(40 / (Math.floor((5 - rank) * 1.2) + 5));
    const budget = Math.min(t ? 200 : 150, total + bonus);
    points = points.map(x => growthByte(Math.floor(budget * (37 + x * 4) / (150 + total * 4)) + roll()));
    const sum = points.reduce((x, y) => x + y);
    rank = [130, 100, 95, 85, 80, 0].findIndex(limit => sum >= limit);
  }
  return { points, rank };
}

/** 2 级及以上按同转数、同起始与当前等级模拟 2000 只真实升级后的实测总成长分布，避免低等级随机波动造成高档位虚高。 */
export function levelBenchmark(b: PetBase, turns: number, fromLv: number, level: number) {
  const random = rng((b.no * 7919 + turns * 997 + fromLv * 131 + level * 17) >>> 0);
  const roll = () => Math.floor(random() * 5) - 2;
  const count = 2000;
  const levels = level - fromLv;
  const baseScale = (fromLv - 1) * b.lvup + b.init;
  const scores: number[] = [];
  for (let n = 0; n < count; n++) {
    const { points, rank } = rollTransPoints(b, turns, roll);
    const [lo, hi] = RANK[rank] ?? RANK[0];
    const span = hi - lo + 1;
    const initAdd = [0, 0, 0, 0];
    for (let j = 0; j < 10; j++) initAdd[Math.floor(random() * 4)]++;
    let v = (points[0] + initAdd[0]) * baseScale;
    let s = (points[1] + initAdd[1]) * baseScale;
    let t = (points[2] + initAdd[2]) * baseScale;
    let d = (points[3] + initAdd[3]) * baseScale;
    const startShow = show(v, s, t, d).map(Math.floor);
    for (let lv = 0; lv < levels; lv++) {
      // 每级只加 10 点，四项各用 4 位计数不会进位。保留原有随机数顺序。
      let adds = 0;
      for (let j = 0; j < 10; j++) adds += 1 << (Math.floor(random() * 4) * 4);
      const a0 = adds & 15, a1 = (adds >> 4) & 15, a2 = (adds >> 8) & 15, a3 = adds >> 12;
      const f = Math.fround((lo + Math.floor(random() * span)) * 0.01);
      v += Math.max(0, Math.floor(Math.fround(Math.fround(points[0] * f) + Math.fround(a0 * f))));
      s += Math.max(0, Math.floor(Math.fround(Math.fround(points[1] * f) + Math.fround(a1 * f))));
      t += Math.max(0, Math.floor(Math.fround(Math.fround(points[2] * f) + Math.fround(a2 * f))));
      d += Math.max(0, Math.floor(Math.fround(Math.fround(points[3] * f) + Math.fround(a3 * f))));
    }
    const nowShow = show(v, s, t, d).map(Math.floor);
    scores.push(Math.round((totalGrowth(nowShow) - totalGrowth(startShow)) * 100 / levels + 1e-9));
  }
  scores.sort((a, b) => a - b);
  return scores;
}
