// 12-16 老板：「任务道具掉伙伴身上自动转给我，身上如果满了就丢肉或者普通素材」。
// 任务道具表 data/quest_items.json 由 tools/quest_items_table.py 生成：怪会掉、NPC 会收走（DelItem）的道具，比如萨顿家传家宝；
// 杂物、肉、回血药不在表里，伙伴自己的装备和药不动。
// 老板背包满了先腾一格：先丢杂物（junk.json，全队合计先留够任务要的数，ui/bag_clean.ts planClean），
// 再丢肉（ui/meat_keep.ts meatToSell，12-16 起不留肉）。装备栏不碰。
import QUEST from '../data/quest_items.json' with { type: 'json' };
import { EQUIP_SLOTS, type Item } from '../net/status.ts';
import { planClean, type BagHolder } from './bag_clean.ts';
import { meatToSell } from './meat_keep.ts';

const QUEST_SET = new Set(QUEST as string[]);
export const isQuestItem = (name: string) => QUEST_SET.has(name);

const bagEnd = (items: (Item | null)[]) => Math.max(items.length, EQUIP_SLOTS + 15);

/** 背包（不算装备栏）里有没有空格 */
export function hasFreeSlot(items: (Item | null)[]): boolean {
  for (let i = EQUIP_SLOTS; i < bagEnd(items); i++) if (!items[i]) return true;
  return false;
}

/** 伙伴背包里第一件任务道具的格子（穿着的不算：只有老板亲手给的才会被穿上），skip 里的名字跳过，没有给 -1 */
export function questSlotOf(items: (Item | null)[], skip?: Set<string>): number {
  return items.findIndex((it, i) => !!it && i >= EQUIP_SLOTS && isQuestItem(it.name) && !skip?.has(it.name));
}

/** 老板背包满时挑一格丢掉：先杂物，再多出来的肉。desc 是给聊天栏看的“1 块小块肉”。没得丢给 null */
export function pickDrop(owner: BagHolder, others: BagHolder[]): { slot: number; desc: string } | null {
  const junk = planClean([owner, ...others]).drops.find((d) => d.h === owner && (owner.items[d.slot]?.pile ?? 1) <= 1);
  if (junk) {
    const it = owner.items[junk.slot]!;
    return { slot: junk.slot, desc: `${Math.max(1, it.pile || 1)} 个${it.name}` };
  }
  const slots = owner.items.flatMap((it, i) => it && i >= EQUIP_SLOTS ? [{ key: i, name: it.name, memo: it.memo, price: 0, count: it.pile || 1 }] : []);
  const meat = meatToSell(slots).find((m) => m.n >= Math.max(1, m.s.count));
  return meat ? { slot: meat.s.key, desc: `${meat.n} 块${meat.s.name}` } : null;
}
