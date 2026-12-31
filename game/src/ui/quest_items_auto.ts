import { meatPlan } from './five_meat.ts';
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
  const slots = owner.items.flatMap((it, i) => it && i >= EQUIP_SLOTS && !meatPlan(owner.items).keep.has(i) && !protect.has(it.name) ? [{ key: i, name: it.name, memo: it.memo, price: 0, count: it.pile || 1 }] : []);
  const meat = meatToSell(slots, hasMedicineWater(owner.items)).find((m) => m.n >= Math.max(1, m.s.count));
  return meat ? { slot: meat.s.key, desc: `${meat.n} 块${meat.s.name}` } : null;
}

export type Needs = Map<string, number>;
/** 从服务端 flags 解出实际道具编号；无编号信息时返回 -1。 */
export function itemId(it: Item | null | undefined): number {
  return typeof it?.flags === 'number' ? (it.flags >>> 11) - 1 : -1;
}
// 同名不同编号的任务交付物：史比两套基础武器、契雷多合成爪 7、塔夫研究书第三章完整本。
export const QUEST_ITEM_IDS: Record<string, number> = {
  '金砂': 1856, // 1746 同名，凯拉斯只收沉船宝箱中的金砂。
  '亚姆亚姆的斧头': 2416, // 2448 是同名的改良奖品，马提不收。
  '近藏的棍棒': 2439, '合成弓箭 8': 5610, '合成投掷斧头 8': 6810, '合成回旋标 8': 6210, '合成石 8': 7410,
  '愿藏的斧头': 2438, '合成斧头 8': 3210, '合成枪 8': 4410, '合成棍棒 8': 3810, '合成爪 8': 5010,
  '合成爪 7': 4980, '合成服 8': 9390, '合成防具 8': 8410,
  '研究书第三章': 20841,
};
export function matchesQuestItem(it: Item | null, name: string) {
  if (!it) return false;
  if (it.name !== name && (!name.endsWith('信物三') || it.name !== name.slice(0,-1)+'叁')) return false;
  if (name === '格尔顿的肉' || name === '奇宝的肉') return medicineMeat(name, it.memo);
  const want = QUEST_ITEM_IDS[name];
  if (want !== undefined) {
    const id = itemId(it);
    if (id >= 0) return id === want;
    if (name === '研究书第三章' && it.memo) return it.memo.includes('完整');
  }
  return true;
}
export function itemCount(items: (Item | null)[], name: string) {
  return items.reduce((n, it) => n + (it && matchesQuestItem(it, name) ? Math.max(1, it.pile || 1) : 0), 0);
}

export interface QuestBag extends BagHolder {
  ready: () => boolean;
  take: (slot: number) => Promise<{ ok: boolean; msg: string }>;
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
        const wearer = mates.find(b => b.items.slice(0, EQUIP_SLOTS).some(it => matchesQuestItem(it, name)));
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
