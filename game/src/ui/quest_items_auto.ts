import { EQUIP_SLOTS, type Item } from '../net/status.ts';
import { planClean, type BagHolder } from './bag_clean.ts';
import { hasMedicineWater, meatToSell, medicineMeat } from './meat_keep.ts';

const bagEnd = (items: (Item | null)[]) => Math.max(items.length, EQUIP_SLOTS + 15);

/** 背包（不算装备栏）里有没有空格 */
export function hasFreeSlot(items: (Item | null)[]): boolean {
  for (let i = EQUIP_SLOTS; i < bagEnd(items); i++) if (!items[i]) return true;
  return false;
}

/** 老板背包满时挑一格丢掉：先杂物，再多出来的肉。当前要取回或交付的道具不丢。没得丢给 null */
export function pickDrop(owner: BagHolder, others: BagHolder[], protect: ReadonlySet<string>): { slot: number; desc: string } | null {
  const junk = planClean([owner, ...others]).drops.find((d) => d.h === owner && !protect.has(owner.items[d.slot]!.name) && (owner.items[d.slot]?.pile ?? 1) <= 1);
  if (junk) {
    const it = owner.items[junk.slot]!;
    return { slot: junk.slot, desc: `${Math.max(1, it.pile || 1)} 个${it.name}` };
  }
  const slots = owner.items.flatMap((it, i) => it && i >= EQUIP_SLOTS && !protect.has(it.name) ? [{ key: i, name: it.name, memo: it.memo, price: 0, count: it.pile || 1 }] : []);
  const meat = meatToSell(slots, hasMedicineWater(owner.items)).find((m) => m.n >= Math.max(1, m.s.count));
  return meat ? { slot: meat.s.key, desc: `${meat.n} 块${meat.s.name}` } : null;
}

export type Needs = Map<string, number>;
export function matchesQuestItem(it: Item | null, name: string) {
  return it?.name === name && (name !== '格尔顿的肉' && name !== '奇宝的肉' || medicineMeat(name, it.memo));
}
export function itemCount(items: (Item | null)[], name: string) {
  return items.reduce((n, it) => n + (it && matchesQuestItem(it, name) ? Math.max(1, it.pile || 1) : 0), 0);
}

export interface QuestBag extends BagHolder {
  ready: () => boolean;
  take: (slot: number) => Promise<{ ok: boolean; msg: string }>;
}

// 与神社交换所的 EVENT 顺序和最低转数一致。没中的签只会被销毁，不从伙伴取。
const shrineItems: [string, number][] = [
  ['长毛象签·三等', 0], ['长毛象签·二等', 1], ['长毛象签·一等', 4],
  ['来吉卡（初代）', 0], ['来吉卡（马年）', 1], ['来吉卡（羊年）', 2], ['来吉卡（通用）', 0],
];

export function shrineNeed(turn: number, items: (Item | null)[], mates: QuestBag[]): Needs | undefined {
  const unlocked = shrineItems.filter(([, min]) => turn >= min);
  if (unlocked.some(([name]) => itemCount(items, name))) return;
  const next = unlocked.find(([name]) => mates.some(b => b.ready() && itemCount(b.items, name)));
  if (next) return new Map([[next[0], 1]]);
}

const wait = () => new Promise(resolve => setTimeout(resolve, 100));

/** 一次只发一笔队内转移，等主角背包实际更新后才继续。服务端按整格移动。 */
export async function retrieve(need: Needs, owner: BagHolder, mates: QuestBag[], active: () => boolean) {
  const protect = new Set(need.keys());
  for (const [name, amount] of need) {
    while (itemCount(owner.items, name) < amount) {
      if (!active()) return '队伍状态变化，请稍后再试';
      const bagSlot = (b: QuestBag) => b.items.findIndex((it, i) => i >= EQUIP_SLOTS && matchesQuestItem(it, name));
      const bag = mates.find(b => b.ready() && bagSlot(b) >= 0);
      if (!bag) {
        const wearer = mates.find(b => b.items.slice(0, EQUIP_SLOTS).some(it => it?.name === name));
        if (wearer) return `${wearer.name}正装备着${name}，如需使用请手动取回`;
        return `暂时无法取回${name}，请确认伙伴在队且空闲`;
      }
      const pos = bagSlot(bag);
      const item = bag.items[pos];
      if (!hasFreeSlot(owner.items)) {
        const d = pickDrop(owner, mates, protect);
        if (!d) return `背包已满，${name}在${bag.name}身上`;
        owner.drop(d.slot);
        for (let i = 0; i < 20 && owner.items[d.slot]; i++) await wait();
        if (!hasFreeSlot(owner.items)) return '请先腾出背包空位';
      }
      if (!active() || !bag.ready() || bag.items[pos] !== item) return '背包有变化，请重试';
      const before = itemCount(owner.items, name);
      if (before >= amount) break;
      const r = await bag.take(pos);
      if (!r.ok) return r.msg;
      for (let i = 0; i < 20 && itemCount(owner.items, name) <= before; i++) await wait();
      if (itemCount(owner.items, name) <= before) return `尚未确认收到${name}，请检查背包`;
    }
  }
  return '';
}
