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
 * 所以同种宠物的好坏主要看那四个 ±2：本模块按这个模型计算同种宠物的成长区间，1 级按先天预估、2 级起按实际成长在同种同转区间内的位置打分。
 */
import type { Pet } from '../net/status';
import catalog from '../data/encounter.json' with { type: 'json' };

import { growthByte, RANK, show, totalGrowth, transDistribution, transRank, unpackPoints } from './pet_simulation.ts';
export { totalGrowth };

export interface PetBase { no: number; name: string; gfx: number; init: number; lvup: number; base: number[]; rank: number }
let table: Map<number, PetBase> | null = null;
let loading: Promise<void> | null = null;
/** 拉一次素材服务的 /api/petbase.json（运行中服务端的 enemybase），之后都用缓存 */
export function loadPetBase(): Promise<void> {
  if (table) return Promise.resolve();
  return (loading ??= fetch('/api/petbase.json').then((r) => r.json()).then((d: { pets: PetBase[] }) => {
    table = new Map(d.pets.map((p) => [p.no, p]));
  }).catch(() => { loading = null; }));
}
export const petBaseReady = () => table !== null;
export const petBase = (no: number) => table?.get(no);

/** 每升一级四项内部值的期望增量（成长点 a，档 rank）：P ~ 二项(10, 1/4)，f 在档内均匀取整数 */
function expectedStep(a: number[], rank: number): number[] {
  const [lo, hi] = RANK[rank] ?? RANK[0];
  const binom = [...Array(11)].map((_, k) => { let c = 1; for (let i = 0; i < k; i++) c = c * (10 - i) / (i + 1); return c * 0.25 ** k * 0.75 ** (10 - k); });
  return a.map((x) => {
    let e = 0;
    for (let r = lo; r <= hi; r++) {
      // 本服 CHAR_PetLevelUp 先单精度计算随机项，再融合乘加并截断。
      const f = Math.fround(r * 0.01);
      for (let k = 0; k <= 10; k++) e += binom[k] * Math.max(0, Math.floor(Math.fround(x * f + Math.fround(k * f))));
    }
    return e / (hi - lo + 1);
  });
}

/** 同种宠物每升一级 血/攻/防/敏 的 下限（四项都 -2）、平均（不加不减）、上限（四项都 +2） */
export function refGrowth(b: PetBase, rank = b.rank) {
  const at = (d: number) => { const e = expectedStep(b.base.map((x) => growthByte(x + d)), rank); return show(e[0], e[1], e[2], e[3]); };
  return { min: at(-2), avg: at(0), max: at(2) };
}

// 按图鉴显示的两位小数并列，排名只计算分数更高的种类。
export function growthTier(score: number, scores: number[]) {
  const higher = scores.filter(n => Number(n.toFixed(2)) > Number(score.toFixed(2))).length;
  const pct = higher * 100 / scores.length;
  return pct < 5 ? 'SS' : pct < 15 ? 'S' : pct < 30 ? 'A' : pct < 50 ? 'B' : pct < 75 ? 'C' : 'D';
}

const benchmarks = new Map<string, { low: number; high: number; ref: ReturnType<typeof refGrowth> }>();
const steps = new Map<number, number>();
function benchmark(b: PetBase, turns: number, cache = true, history = 3) {
  const key = `${b.no}/${turns}/${history}`;
  const hit = benchmarks.get(key); if (hit) return hit;
  if (!turns) {
    const ref = refGrowth(b);
    const result = { low: totalGrowth(ref.min), high: totalGrowth(ref.max), ref };
    if (cache) benchmarks.set(key, result);
    return result;
  }
  let low = Infinity, high = -Infinity;
  const min = Array(4).fill(Infinity), max = Array(4).fill(-Infinity);
  const avg = [0, 0, 0, 0];
  let paths = 0;
  for (const [key, count] of transDistribution(b, turns, history)) {
    paths += count;
    const points = unpackPoints(key);
    const rank = transRank(points.reduce((a, x) => a + x));
    const e = points.map(x => {
      const k = rank * 1000 + x;
      if (!steps.has(k)) steps.set(k, expectedStep([x], rank)[0]);
      return steps.get(k)!;
    });
    const g = show(e[0], e[1], e[2], e[3]);
    low = Math.min(low, totalGrowth(g)); high = Math.max(high, totalGrowth(g));
    for (let i = 0; i < 4; i++) {
      min[i] = Math.min(min[i], g[i]); max[i] = Math.max(max[i], g[i]);
      avg[i] += g[i] * count;
    }
  }
  for (let i = 0; i < 4; i++) avg[i] /= paths;
  const result = { low, high, ref: { min, avg, max } };
  if (cache) benchmarks.set(key, result);
  return result;
}

// 只汇总图鉴可获得的种类。逐批让出主线程，不常驻保存全图鉴的个体数据。
async function compareAll(turns: number) {
  const max = [0, 0, 0, 0];
  let species = 0, start = performance.now();
  for (const { no } of catalog.pets) {
    const base = petBase(no);
    if (!base) continue;
    const ref = turns ? benchmark(base, turns, false).ref : refGrowth(base);
    species++;
    for (let i = 0; i < 4; i++) {
      max[i] = Math.max(max[i], ref.max[i]);
    }
    if (performance.now() - start > 8) {
      await new Promise(resolve => setTimeout(resolve, 0));
      start = performance.now();
    }
  }
  if (!species) return;
  return { species, max };
}

const comparisons = new Map<number, ReturnType<typeof compareAll>>();
export function gameGrowth(turns: number) {
  if (!table) return Promise.resolve(undefined);
  if (!comparisons.has(turns)) comparisons.set(turns, compareAll(turns));
  return comparisons.get(turns)!;
}

const PERFECT = { name: '完美', color: '#ffdf58' };
export const GRADES = [
  { name: '极品', color: '#ff9a2e', from: 0.95 },
  { name: '卓越', color: '#ff789a', from: 0.88 },
  { name: '稀有', color: '#c77dff', from: 0.78 },
  { name: '优秀', color: '#5fb8ff', from: 0.65 },
  { name: '普通', color: '#d8d0c0', from: 0.5 },
  { name: '孱弱', color: '#8e857a', from: 0 },
];

export interface GrowthResult {
  base?: PetBase;
  turns: number;
  theory?: number[];
  theoryScore?: number;
  speciesMin?: number;
  speciesMax?: number;
  score?: number;
  /** 每升一级 血/攻/防/敏；等级不够算不出来时没有 */
  growth?: number[];
  fromLv?: number;
  ref?: { min: number[]; avg: number[]; max: number[] };
  /** 同种同转成长区间达成率 */
  pct?: number;
  grade?: typeof PERFECT | (typeof GRADES)[number];
  note?: string;
  locked?: boolean;
}

type GrowthPet = Pick<Pet, 'level' | 'maxHp' | 'atk' | 'def' | 'quick'> & Partial<Pet>;
export function petGrowth(pet: GrowthPet): GrowthResult {
  const b = pet.petId ? petBase(pet.petId) : undefined;
  const turns = Math.min(2, Math.max(0, pet.transmigration ?? 0));
  // G 包第七项沿用存档 fulltrans，按每次实际转生规则评级。
  const raw = pet.growthData?.split(',').map(Number);
  const history = raw?.length === 7 && Number.isInteger(raw[6]) && raw[6] >= 0 && raw[6] <= 5 ? raw[6] : turns;
  const bounds = b && benchmark(b, turns, true, history);
  const res: GrowthResult = { base: b, turns, ref: bounds?.ref };
  // 转宠各轴最高/最低值未必出自同一个体，合计按同一个体取极值。
  if (bounds) {
    res.speciesMin = bounds.low;
    res.speciesMax = bounds.high;
  }
  let score: number;
  if (pet.level === 1) {
    if (!pet.allocPoint || pet.petRank == null) return res;
    const points = unpackPoints(pet.allocPoint);
    const [v, s, t, d] = expectedStep(points, pet.petRank);
    res.theory = show(v, s, t, d);
    score = totalGrowth(res.theory);
    res.theoryScore = score;
  } else {
    if (!pet.ylv || pet.yatk == null || pet.ydef == null || pet.yquick == null || pet.yhp == null) {
      res.note = '缺少起始属性，无法计算实际成长';
      return res;
    }
    const levels = pet.level - pet.ylv;
    if (levels <= 0) { res.note = `升到 ${pet.ylv + 1} 级后显示实际成长`; return res; }
    res.fromLv = pet.ylv;
    if (raw && (raw.length === 6 || raw.length === 7) && raw[0] === pet.level && raw.every(Number.isSafeInteger)) {
      const scale = 2000 * levels;
      res.growth = raw.slice(2,6).map(n => n / scale);
      score = (raw[3] + raw[4] + raw[5]) / scale;
      if (!raw[1]) res.note = '旧档缺少精确起始值，按原始整数起点和当前精确裸属性计算。';
    } else {
      // 兼容未携带精确增量的旧服务端。
      const now = [pet.maxHp - (pet.gearHp ?? 0), pet.atk - (pet.gearAtk ?? 0), pet.def - (pet.gearDef ?? 0), pet.quick - (pet.gearQuick ?? 0)];
      const start = [pet.yhp, pet.yatk, pet.ydef, pet.yquick];
      res.growth = now.map((x, k) => (x - start[k]) / levels);
      score = (totalGrowth(now) - totalGrowth(start)) / levels;
      res.note = '未收到精确增量，按整数裸属性计算。';
    }
    res.score = score;
  }
  if (bounds && bounds.high > bounds.low) {
    res.pct = Math.max(0, (score - bounds.low) / (bounds.high - bounds.low));
    const values = res.growth ?? res.theory!;
    const full = bounds.ref.max.every((limit, i) => values[i] >= limit);
    res.locked = turns > 0 && pet.level >= 100 && (full || pet.perfectTurn === turns + 1);
    res.grade = res.locked || full ? PERFECT :
      GRADES.find(g => res.pct! + 1e-12 >= g.from);
  }
  return res;
}

/** 鼠标指着打分时的说明 */
export function gradeTip(r: GrowthResult): string {
  if (!r.grade || r.pct === undefined) return r.note ?? '';
  const predicted = r.theoryScore != null;
  const lines = [
    `${gradeLabel(r)} · ${r.turns}转同种均值 ${totalGrowth(r.ref!.avg).toFixed(2)} · 达成率 ${(r.pct * 100).toFixed(2)}%`,
    '按同种同转的最低至最高成长计算，使用未取整的攻防敏总成长，血量单列。',
    predicted ? '1 级按先天资质预估，升级后按实际成长评级。' : `实际成长 = (当前裸属性 − 起始值) ÷ (现在等级 − ${r.fromLv} 级)`,
    '血、攻、防、敏同时达到或超过各自上限为完美。其余按达成率评级，极品 ≥95%，卓越 ≥88%，稀有 ≥78%，优秀 ≥65%，普通 ≥50%，其余孱弱。',
    r.locked ? '完美已锁定，转生后重评。' : '一转、二转 100 级起实测达到完美，本转内保留。',
  ];
  if (r.turns) lines.push('按历次转生规则计算理论上下限。新转生等级加成算到 130 级。');
  if (r.note) lines.push(r.note);
  return lines.join('\n');
}

export function gradeLabel(r: GrowthResult): string {
  return r.grade?.name ?? '';
}
