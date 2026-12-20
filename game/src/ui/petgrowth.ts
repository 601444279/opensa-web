/**
 * 宠物成长率和打分（12-10 老板要，原版没有打分；原版的“宠算”窗 menu.cpp petWndNo 4 只算 (现在-抓到时)/(等级差)）。
 *
 * 服务端怎么长（gmsv，补丁 0075 起 K 包带模板号和成长档）：
 *  - 抓到/生成时（enemy.c ENEMY_createEnemy / ENEMY_createPetFromEnemyIndex）：模板四项基础成长 体力/腕力/耐力/速度 各加 RAND(-2..2)，
 *    记成这只宠物终身的“成长点”；初始值 = ((等级-1)·LVUPPOINT + INITNUM)·(成长点 + 10 个随机点分到四项)。
 *  - 每升一级（char_data.c CHAR_PetLevelUp）：10 个随机点分到四项 P，f = RAND(档 min..max)/100，
 *    每项 += max(0, (int)((成长点 + P)·f))。档 0~5：4.50~5.00、4.70~5.20 … 5.50~6.00（基础合计越高档越低）。
 *  - 显示值（char.c CHAR_complianceParameter）：血 = (4体+腕+耐+速)/100，攻 = 腕/100 + (耐+体)/1000 + 速/2000，
 *    防 = 耐/100 + (腕+体)/1000 + 速/2000，敏 = 速/100。
 * 所以同种宠物的好坏主要看那四个 ±2：本模块按这个模型模拟同种宠物，按本只的实测成长排位打分。
 */
import type { Pet } from '../net/status';

export interface PetBase { no: number; name: string; gfx: number; init: number; lvup: number; base: number[]; rank: number }
const RANK: [number, number][] = [[450, 500], [470, 520], [490, 540], [510, 560], [530, 580], [550, 600]];

let table: Map<number, PetBase> | null = null;
let loading: Promise<void> | null = null;
/** 拉一次素材服务的 /api/petbase.json（运行中服务端的 enemybase），之后都用缓存 */
export function loadPetBase(): Promise<void> {
  if (table) return Promise.resolve();
  return (loading ??= fetch('/api/petbase.json').then((r) => r.json()).then((d: { pets: PetBase[] }) => {
    table = new Map(d.pets.map((p) => [p.no, p]));
  }).catch(() => { loading = null; }));
}
export const petBase = (no: number) => table?.get(no);

/** 四项内部值 → 显示的 血/攻/防/敏（不取整） */
function show(v: number, s: number, t: number, d: number): number[] {
  return [(4 * v + s + t + d) / 100, s / 100 + (t + v) / 1000 + d / 2000, t / 100 + (s + v) / 1000 + d / 2000, d / 100];
}

/** 每升一级四项内部值的期望增量（成长点 a，档 rank）：P ~ 二项(10, 1/4)，f 在档内均匀取整数 */
function expectedStep(a: number[], rank: number): number[] {
  const [lo, hi] = RANK[rank] ?? RANK[0];
  const binom = [...Array(11)].map((_, k) => { let c = 1; for (let i = 0; i < k; i++) c = c * (10 - i) / (i + 1); return c * 0.25 ** k * 0.75 ** (10 - k); });
  return a.map((x) => {
    let e = 0;
    for (let r = lo; r <= hi; r++) for (let k = 0; k <= 10; k++) e += binom[k] * Math.max(0, Math.floor((x + k) * r / 100));
    return e / (hi - lo + 1);
  });
}

/** 同种宠物每升一级 血/攻/防/敏 的 下限（四项都 -2）、平均（不加不减）、上限（四项都 +2） */
export function refGrowth(b: PetBase, rank = b.rank) {
  const at = (d: number) => { const e = expectedStep(b.base.map((x) => x + d), rank); return show(e[0], e[1], e[2], e[3]); };
  return { min: at(-2), avg: at(0), max: at(2) };
}

// 打分用的总分：原版宠算的总评 血×0.25 + 攻 + 防 + 敏
export const totalGrowth = (g: number[]) => g[0] * 0.25 + g[1] + g[2] + g[3];

/** 可重复的随机数（同一种宠物、同样等级差每次模拟结果一样） */
function rng(seed: number) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }
const ri = (r: () => number, a: number, b: number) => a + Math.floor(r() * (b - a + 1));

const simCache = new Map<string, number[]>();
/** 模拟 N 只同种宠物，从 lv0 升到 lv1，量出来的每级总分（照服务端随机法，显示值取整也模拟进去），排好序返回。
 *  fromLv1Estimate：老宠物没记抓到时的值，起点用模板估的 1 级值，起点的随机也要算进来 */
function simulate(b: PetBase, rank: number, lv0: number, lv1: number, fromLv1Estimate: boolean): number[] {
  const key = `${b.no}/${rank}/${lv0}/${lv1}/${fromLv1Estimate}`;
  const hit = simCache.get(key); if (hit) return hit;
  const r = rng(b.no * 7919 + lv0 * 131 + lv1), [lo, hi] = RANK[rank] ?? RANK[0], N = 2000, out: number[] = [];
  const est = show(...(b.base.map((x) => b.init * (x + 2.5)) as [number, number, number, number]));
  for (let n = 0; n < N; n++) {
    const a = b.base.map((x) => x + ri(r, -2, 2));
    const extra = [0, 0, 0, 0]; for (let i = 0; i < 10; i++) extra[ri(r, 0, 3)]++;
    const start = a.map((x, k) => ((lv0 - 1) * b.lvup + b.init) * (x + extra[k]));
    const cur = start.slice();
    for (let lv = lv0; lv < lv1; lv++) {
      const P = [0, 0, 0, 0]; for (let i = 0; i < 10; i++) P[ri(r, 0, 3)]++;
      const f = ri(r, lo, hi) / 100;
      for (let k = 0; k < 4; k++) cur[k] += Math.max(0, Math.floor((a[k] + P[k]) * f));
    }
    const s0 = fromLv1Estimate ? est : show(start[0], start[1], start[2], start[3]).map(Math.floor);
    const s1 = show(cur[0], cur[1], cur[2], cur[3]).map(Math.floor);
    out.push(totalGrowth(s1.map((x, k) => (x - s0[k]) / (lv1 - lv0))));
  }
  out.sort((x, y) => x - y);
  simCache.set(key, out);
  return out;
}

export const GRADES = [
  { name: '极品', color: '#ff9a2e', from: 0.9, memo: '同种里前 10%' },
  { name: '稀有', color: '#c77dff', from: 0.7, memo: '同种里前 10%~30%' },
  { name: '优秀', color: '#5fb8ff', from: 0.4, memo: '同种里前 30%~60%' },
  { name: '普通', color: '#d8d0c0', from: 0, memo: '同种里后 40%' },
];

export interface GrowthResult {
  base?: PetBase;
  /** 每升一级 血/攻/防/敏；等级不够算不出来时没有 */
  growth?: number[];
  /** 怎么算的：'capture' 抓到时的值起算（原版宠算），'estimate' 老宠物用模板估的 1 级值起算 */
  from?: 'capture' | 'estimate';
  fromLv?: number;
  ref?: { min: number[]; avg: number[]; max: number[] };
  /** 同种模拟里排位（0~1，越大越好）和档次 */
  pct?: number;
  grade?: (typeof GRADES)[number];
  note?: string;
}

export function petGrowth(pet: Pet): GrowthResult {
  const b = pet.petId ? petBase(pet.petId) : undefined;
  const rank = pet.petRank ?? b?.rank ?? 0;
  const res: GrowthResult = { base: b, ref: b ? refGrowth(b, rank) : undefined };
  const now = [pet.maxHp, pet.atk, pet.def, pet.quick];
  if (pet.ylv && pet.ylv > 0) {
    if (pet.level <= pet.ylv) { res.note = `抓到时 ${pet.ylv} 级，升级后才看得出`; return res; }
    const y = [pet.yhp ?? 0, pet.yatk ?? 0, pet.ydef ?? 0, pet.yquick ?? 0];
    res.growth = now.map((x, k) => (x - y[k]) / (pet.level - pet.ylv!));
    res.from = 'capture'; res.fromLv = pet.ylv;
  } else {
    if (!b) { res.note = '读不到这种宠物的模板，算不了'; return res; }
    if (pet.level <= 1) { res.note = '1 级的宠物升级后才看得出'; return res; }
    const est = show(...(b.base.map((x) => b.init * (x + 2.5)) as [number, number, number, number]));
    res.growth = now.map((x, k) => (x - est[k]) / (pet.level - 1));
    res.from = 'estimate'; res.fromLv = 1;
  }
  if (b && res.growth) {
    const dist = simulate(b, rank, res.fromLv!, pet.level, res.from === 'estimate');
    const t = totalGrowth(res.growth);
    let i = 0; while (i < dist.length && dist[i] <= t) i++;
    res.pct = i / dist.length;
    res.grade = GRADES.find((g) => res.pct! >= g.from)!;
    if (pet.level - res.fromLv! < 5) res.note = '只升了几级，分数还不稳';
  }
  return res;
}

/** 鼠标指着打分时的说明 */
export function gradeTip(r: GrowthResult): string {
  if (!r.grade || r.pct === undefined) return r.note ?? '';
  const lines = [
    `${r.grade.name}：${r.grade.memo}（模拟 2000 只同种宠物，这只的成长胜过 ${r.pct >= 0.995 ? '99% 以上' : Math.round(r.pct * 100) + '%'}）`,
    '总分 = 每级 血×0.25 + 攻 + 防 + 敏。同种宠物生下来四项成长各随机 -2~+2，终身不变，好坏主要看这个。',
    r.from === 'capture' ? `成长率 = (现在 - 抓到时) ÷ (现在等级 - ${r.fromLv} 级)` : '老宠物没记抓到时的数值，用模板估的 1 级值起算，只供参考',
    '档次：极品 前 10%，稀有 前 10%~30%，优秀 前 30%~60%，其余普通',
  ];
  if (r.note) lines.push(r.note);
  return lines.join('\n');
}
