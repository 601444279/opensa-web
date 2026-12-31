import ACCESS from '../data/quest_access.json' with { type: 'json' };
import type { Item } from '../net/status.ts';
import { matchesQuestItem, itemCount, type Needs } from './quest_items_auto.ts';

type Inventory = { has(name: string): boolean; count(name: string): number; memo(name: string): string[] };
export function teamInventory(items: (Item | null)[]): Inventory {
  return {
    has: name => items.some(i => matchesQuestItem(i, name)),
    count: name => itemCount(items, name),
    memo: name => items.flatMap(i => i?.name === name ? [i.memo] : []),
  };
}

// 只记录该步骤实际查询过且队里持有的道具。数量条件与单件条件分开，同名不同说明的道具保留各份。
const limits: Record<string, number> = {
  '萨姆吉尔的勾玉': 5, '仪的玉': 15, '不可思议的贝壳': 2, '良质的木材': 14, '逃走呼拔拔的骨': 3, '魔界之门的碎片': 15,
  '暴龙的牙': 3, '人龙的肉': 3, '协议书': 3, '超特级矿石': 5, '骨头': 4, '精灵印': 13, '醒龙奥义的片段': 5,
};
export function observeItems<T extends Inventory>(c: T, run: (view: T) => void) {
  const need: Needs = new Map();
  const add = (name: string, n: number) => { if (n > 0) need.set(name, Math.max(n, need.get(name) ?? 0)); };
  run({ ...c,
    has(name: string) { const yes = c.has(name); if (yes) add(name, 1); return yes; },
    count(name: string) { const n = c.count(name); add(name, Math.min(n, limits[name] ?? n)); return n; },
    memo(name: string) { const memos = c.memo(name); add(name, Math.min(memos.length, limits[name] ?? memos.length)); return memos; },
  });
  return need;
}

const gates: Record<string, Record<string, number>> = ACCESS.gates;
const deliveries: Record<string, Record<string, number>> = ACCESS.deliveries;
const areas = ACCESS.areas as unknown as Record<string, [number, number, number, number, ...string[]][]>;
export function areaItems(floor: number, x: number, y: number) {
  const row = areas[floor]?.find(([a,b,c,d]) => x >= a && x <= c && y >= b && y <= d);
  if (!row) return [];
  const items = row.slice(4) as string[];
  // 艾蜜的遇敌和捕获分别检查不同的指南。
  if (items.includes('玛丽娜丝庄园旅游指南')) items.push('柯奥海底隧道通行指南');
  return items;
}
export function neededAt(c: Inventory, floor: number, x: number, y: number, steps: Needs[], encounterOnly = false) {
  const key = [floor, x, y].join(',');
  const need: Needs = new Map();
  const local = areaItems(floor, x, y);
  if (!encounterOnly) for (const name of Object.keys(gates[key] ?? {})) if (c.has(name)) need.set(name, 1);
  for (const items of steps) for (const [name, n] of items) {
    if (encounterOnly && !local.includes(name)) continue;
    const qty = Math.min(c.count(name), Math.max(n, deliveries[key]?.[name] ?? 0));
    if (qty) need.set(name, Math.max(qty, need.get(name) ?? 0));
  }
  return need;
}
