import rows from '../data/quest_exploration.json' with { type: 'json' };
import { stops } from './travel_stops.ts';

// 永久存档按表序号记位。72～87 是足迹，不能给新增任务占用。
export const explorationQuests = rows;
export const explorationStops = [...stops, '皮尔克附近','守卫西侧','南部练级区','洛林洞口附近'];
// 与旅行落点、海底航点同序。尼克斯的旅行落点 (216,229) 在传送格南侧，步行要到北侧城门口。
const destinations = [
  [1000,90,99],[2000,72,91],[3000,82,105],[4000,98,80],[5000,44,57],[5100,42,32],
  [6000,42,68],[7000,153,143],[702,219,226],[704,102,105],[706,192,147],[708,138,183],
  [817,269,117],[817,238,264],[817,178,405],[817,189,511],
];
export const explorationPets = [
  { id:'lj165', key:'129', name:'贝路卡', turn:4, bit:1, quest:'三墀蛇王' },
  { id:'ld92', key:'118', name:'萨法莱欧', turn:5, bit:2, quest:'尼克斯的恋爱' },
] as const;
export const milestones = [
  { turn:2, count:5, label:'同岛半价' },
  { turn:3, count:12, label:'同岛、跨岛半价' },
  { turn:4, count:24, label:'同岛免费，跨岛半价' },
  { turn:5, count:36, label:'常规旅行免费' },
];

export function explorationState(bits: number[], turn: number, level: number, hidden: ReadonlySet<string> = new Set()) {
  if (bits.length !== 7) return;
  const has = (i: number) => i >= 0 && !!(bits[Math.floor(i / 30)] & (1 << (i % 30)));
  // 退场任务保留存档位，映射后再隐藏，避免后续任务和足迹错位。
  const records = rows.map((row, i) => ({ ...row, done:has(i) })).filter(q => q.id !== 'lr190');
  const quests = records.filter(q => !hidden.has(q.id));
  const places = explorationStops.map((name, j) => ({
    name, dest:destinations[j], done:has(rows.length+j),
  }));
  const count = records.filter(q => q.done).length;
  const visited = places.filter(q => q.done).length;
  const pets = explorationPets.filter(p => !hidden.has(p.id) || has(rows.findIndex(q => q.id === p.id))).map(p => {
    const done = has(rows.findIndex(q => q.id === p.id));
    const paid = !!(bits[6] & p.bit);
    return { ...p, done, paid, ready:done && !paid && (turn > p.turn || (turn === p.turn && level >= 100)) };
  });
  const stage = milestones.filter(m => turn >= m.turn && count >= m.count).length;
  return { quests, places, count, visited, pets, stage };
}
