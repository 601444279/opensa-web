import type { PetBase } from './petgrowth.ts';

export const RANK: [number, number][] = [[450, 500], [470, 520], [490, 540], [510, 560], [530, 580], [550, 600]];

/** 四项内部值 → 显示的 血/攻/防/敏（不取整） */
export function show(v: number, s: number, t: number, d: number): number[] {
  return [(4 * v + s + t + d) / 100, s / 100 + (t + v) / 1000 + d / 2000, t / 100 + (s + v) / 1000 + d / 2000, d / 100];
}

// 三维成长用于同种评级和图鉴均评，血量单独展示。
export const totalGrowth = (g: number[]) => g[1] + g[2] + g[3];

// 转宠按转数共用固定样本。用每级期望值消除样本当前等级的影响。
export function rng(seed: number) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }

export const growthByte = (n: number) => Math.max(0, Math.min(255, n));

export function rollTransPoints(b: PetBase, turns: number, roll: () => number) {
  let points = b.base.map(x => growthByte(x + roll()));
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
