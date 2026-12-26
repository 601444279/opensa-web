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
 * 所以同种宠物的好坏主要看那四个 ±2：本模块按这个模型模拟同种宠物，1 级按先天预估、2 级起按实际成长排位打分。
 */
import type { Pet } from '../net/status';
import catalog from '../data/encounter.json' with { type: 'json' };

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
  const at = (d: number) => { const e = expectedStep(b.base.map((x) => x + d), rank); return show(e[0], e[1], e[2], e[3]); };
  return { min: at(-2), avg: at(0), max: at(2) };
}

// 三维成长用于同种排名和图鉴均评，血量单独展示。
export const totalGrowth = (g: number[]) => g[1] + g[2] + g[3];

// 按图鉴显示的两位小数并列，排名只计算分数更高的种类。
export function growthTier(score: number, scores: number[]) {
  const higher = scores.filter(n => Number(n.toFixed(2)) > Number(score.toFixed(2))).length;
  const pct = higher * 100 / scores.length;
  return pct < 5 ? 'SS' : pct < 15 ? 'S' : pct < 30 ? 'A' : pct < 50 ? 'B' : pct < 75 ? 'C' : 'D';
}

// 零转穷举四项各 ±2 的组合，转宠按转数共用固定样本。用每级期望值消除样本当前等级的影响。
function rng(seed: number) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }

const samples = new Map<string, { scores: number[]; ref: ReturnType<typeof refGrowth> }>();
const levelSamples = new Map<string, number[]>();
const steps = new Map<number, number>();
function rollTransPoints(b: PetBase, turns: number, roll: () => number, index?: number) {
  let points = b.base.map((x, i) => x + (index == null ? roll() : Math.floor(index / 5 ** i) % 5 - 2));
  let rank = b.rank;
  for (let t = 0; t < turns; t++) {
    // NPC_PetTransManStatus / NPC_PetTransManGetAns / GetNewPet。
    // 统一按 140 级、玛蕾总点数 150 算，整除 150/4 得 37。
    points = points.map(x => Math.max(1, x));
    const total = points.reduce((x, y) => x + y);
    const bonus = 9 + Math.floor(40 / (Math.floor((5 - rank) * 1.2) + 5));
    const budget = Math.min(t ? 200 : 150, total + bonus);
    points = points.map(x => Math.floor(budget * (37 + x * 4) / (150 + total * 4)) + roll());
    const sum = points.reduce((x, y) => x + y);
    rank = [130, 100, 95, 85, 80, 0].findIndex(limit => sum >= limit);
  }
  return { points, rank };
}

function benchmark(b: PetBase, turns: number, cache = true) {
  const key = `${b.no}/${turns}`;
  const hit = samples.get(key); if (hit) return hit;
  const random = rng(b.no * 7919);
  const roll = () => Math.floor(random() * 5) - 2;
  const scores: number[] = [], min = Array(4).fill(Infinity), max = Array(4).fill(-Infinity);
  const avg = [0, 0, 0, 0];
  const count = turns ? 2000 : 5 ** 4;
  for (let n = 0; n < count; n++) {
    const { points, rank } = rollTransPoints(b, turns, roll, turns ? undefined : n);
    const e = points.map(x => {
      const k = rank * 1000 + x;
      if (!steps.has(k)) steps.set(k, expectedStep([x], rank)[0]);
      return steps.get(k)!;
    });
    const g = show(e[0], e[1], e[2], e[3]);
    scores.push(Math.round(totalGrowth(g) * 100));
    for (let i = 0; i < 4; i++) {
      min[i] = Math.min(min[i], g[i]); max[i] = Math.max(max[i], g[i]);
      avg[i] += g[i] / count;
    }
  }
  scores.sort((a, b) => a - b);
  const result = { scores, ref: turns ? { min, avg, max } : refGrowth(b) };
  if (cache) samples.set(key, result);
  return result;
}

/** 2 级及以上按同转数、同起始与当前等级模拟 2000 只真实升级后的实测总成长分布，避免低等级随机波动造成高档位虚高。 */
function levelBenchmark(b: PetBase, turns: number, fromLv: number, level: number) {
  const key = `${b.no}/${turns}/${fromLv}/${level}`;
  const hit = levelSamples.get(key); if (hit) return hit;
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
      let a0 = 0, a1 = 0, a2 = 0, a3 = 0;
      for (let j = 0; j < 10; j++) {
        const w = Math.floor(random() * 4);
        if (w === 0) a0++; else if (w === 1) a1++; else if (w === 2) a2++; else a3++;
      }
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
  levelSamples.set(key, scores);
  return scores;
}

// 只汇总图鉴可获得的种类，每种等量采样。逐批让出主线程，不常驻保存全图鉴的个体数据。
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

const PERFECT = { name: '完美', color: '#ffdf58', memo: '零转 1 级四项全满，升级后达到理论上限且胜过 99.84% 同级样本' };
export const GRADES = [
  { name: '极品', color: '#ff9a2e', from: 0.995, memo: '同种里前 0.5%' },
  { name: '卓越', color: '#ff789a', from: 0.97, memo: '同种里前 0.5%~3%' },
  { name: '稀有', color: '#c77dff', from: 0.9, memo: '同种里前 3%~10%' },
  { name: '优秀', color: '#5fb8ff', from: 0.75, memo: '同种里前 10%~25%' },
  { name: '普通', color: '#d8d0c0', from: 0.3, memo: '同种里前 25%~70%' },
  { name: '孱弱', color: '#8e857a', from: 0, memo: '同种里后 30%' },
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
  /** 同种模拟里排位（0~1，越大越好）和档次 */
  pct?: number;
  grade?: typeof PERFECT | (typeof GRADES)[number];
  note?: string;
}

export function petGrowth(pet: Pet): GrowthResult {
  const b = pet.petId ? petBase(pet.petId) : undefined;
  const turns = Math.min(2, Math.max(0, pet.transmigration ?? 0));
  const sample = b && benchmark(b, turns);
  const res: GrowthResult = { base: b, turns, ref: sample?.ref };
  // 转宠各轴最高/最低值未必出自同一个体，合计取实际样本范围。
  if (sample) {
    res.speciesMin = sample.scores[0] / 100;
    res.speciesMax = sample.scores[sample.scores.length - 1] / 100;
  }
  let score: number;
  let perfect: boolean;
  if (pet.level === 1) {
    if (!pet.allocPoint || pet.petRank == null) return res;
    const points = [24, 16, 8, 0].map(shift => (pet.allocPoint! >>> shift) & 255);
    const [v, s, t, d] = expectedStep(points, pet.petRank);
    res.theory = show(v, s, t, d);
    score = Math.round(totalGrowth(res.theory) * 100);
    res.theoryScore = score / 100;
    perfect = !!b && points.every((x, i) => x === b.base[i] + 2);
  } else {
    if (!pet.ylv || pet.yatk == null || pet.ydef == null || pet.yquick == null || pet.yhp == null) {
      res.note = '缺少起始属性，无法计算实际成长';
      return res;
    }
    const levels = pet.level - pet.ylv;
    if (levels <= 0) { res.note = `升到 ${pet.ylv + 1} 级后显示实际成长`; return res; }
    res.fromLv = pet.ylv;
    const now = [pet.maxHp - (pet.gearHp ?? 0), pet.atk - (pet.gearAtk ?? 0), pet.def - (pet.gearDef ?? 0), pet.quick - (pet.gearQuick ?? 0)];
    const start = [pet.yhp, pet.yatk, pet.ydef, pet.yquick];
    res.growth = now.map((x, k) => (x - start[k]) / levels);
    // 先合计三围增量再除等级差，按界面显示的两位小数比较。
    score = Math.round((totalGrowth(now) - totalGrowth(start)) * 100 / levels + 1e-9);
    res.score = score / 100;
    perfect = res.speciesMax != null && res.score >= res.speciesMax;
  }
  if (sample) {
    const rankScores = pet.level === 1 ? sample.scores : levelBenchmark(b!, turns, res.fromLv!, pet.level);
    let i = 0;
    while (i < rankScores.length && rankScores[i] < score) i++;
    res.pct = i / rankScores.length;
    const isPerfect = !turns && (pet.level === 1 ? perfect : perfect && res.pct >= 624 / 625);
    res.grade = isPerfect ? PERFECT : GRADES.find(g => res.pct! >= g.from);
  }
  return res;
}

/** 鼠标指着打分时的说明 */
export function gradeTip(r: GrowthResult): string {
  if (!r.grade || r.pct === undefined) return r.note ?? '';
  const predicted = r.theoryScore != null;
  const lines = [
    `${gradeLabel(r)} · ${r.turns}转同种均值 ${totalGrowth(r.ref!.avg).toFixed(2)} · 排位 ${(r.pct * 100).toFixed(1)}%`,
    '总成长为每级攻 + 防 + 敏，血量单列。总成长保留两位小数，排位为成长低于这只的比例。',
    predicted ? '1 级按先天资质预估，2 级起按同级实测成长动态评级。' : `实际成长 = (当前裸属性 − 起始值) ÷ (现在等级 − ${r.fromLv} 级)`,
    '极品前 0.5%，卓越前 0.5%～3%，稀有前 3%～10%，优秀前 10%～25%，普通 25%～70%，孱弱后 30%。',
    predicted
      ? (r.turns ? '转宠按同转数 2000 只模拟样本排名，最高为极品。' : '零转 1 级按同种全部 625 种组合排名，四项全满评为完美。')
      : (r.turns ? '转宠升级后按同转数同等级段 2000 只模拟样本排名，最高为极品。' : '零转升级后按同等级段 2000 只模拟样本排名，达到理论上限且胜过 99.84% 评为完美。'),
  ];
  if (r.turns) lines.push('转宠样本统一按每次 140 级转生估算，最低和最高为样本范围。');
  if (r.note) lines.push(r.note);
  return lines.join('\n');
}

export function gradeLabel(r: GrowthResult): string {
  return r.grade?.name ?? '';
}
