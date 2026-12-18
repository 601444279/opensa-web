// 12-16 老板：肉也整理，进道具店自动卖。原来每人留 3 块补血肉，同天老板说「不需要留肉，卖空好了」，KEEP_MEAT 改 0：所有肉都卖。
// 用的地方：ui/shop.ts（进道具店自动卖）、ui/bag_clean.ts（整理背包清单里提一句）。
export const KEEP_MEAT = 0;
/** 名字以“肉”结尾的都算肉（同 shop.ts 一键卖肉） */
export const isMeat = (name: string) => name.endsWith('肉');
const healsHp = (memo: string) => memo.includes('耐久力') && memo.includes('回复');

export interface MeatSlot { key: number; name: string; memo: string; price: number; count: number }
/** 一个人身上的肉 → 要卖掉的（每格卖几块）。留 KEEP_MEAT 块回耐久力的，价钱高的先留 */
export function meatToSell(slots: MeatSlot[]): { s: MeatSlot; n: number }[] {
  const meats = slots.filter((s) => isMeat(s.name));
  const keepOrder = meats.filter((s) => healsHp(s.memo)).sort((a, b) => b.price - a.price);
  const keep = new Map<MeatSlot, number>();
  let left = KEEP_MEAT;
  for (const s of keepOrder) { if (left <= 0) break; const k = Math.min(left, Math.max(1, s.count)); keep.set(s, k); left -= k; }
  const out: { s: MeatSlot; n: number }[] = [];
  for (const s of meats) { const n = Math.max(1, s.count) - (keep.get(s) ?? 0); if (n > 0) out.push({ s, n }); }
  return out;
}
