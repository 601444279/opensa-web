// 背包整理和任务腾位用的普通肉清单。进店不出售任何物品。
export const KEEP_MEAT = 0;
/** 名字以“肉”结尾的都算肉（同 shop.ts 一键卖肉） */
// 白狼（2085）和追猎者（2074、2076、2078）的试炼用肉，图号和回复说明与普通肉相同。
// 火灵祭的四种祭品也能回血，不能让补血、丢肉或卖肉消耗它们。
const offerings = new Set(['火山拉斯基的肉', '火山瑞德宝的肉', '火山耶普鲁的肉', '火山贝洛波波的肉']);
export const trialMeat = (name?: string) => offerings.has(name ?? '') || name === '人龙的肉' || name === '羊的肉' || name === '鸟的肉' || name === '猴子的肉';
export const isMeat = (name: string) => name.endsWith('肉') && !trialMeat(name);
const healsHp = (memo: string) => memo.includes('耐久力') && memo.includes('回复');

export interface MeatSlot { key: number; name: string; memo: string; price: number; count: number }
// 尊尼按编号 1940、2231 收料。背包协议只发名称和说明，同名肉按回复量区分。
export function medicineMeat(name: string, memo: string) {
  const hp = name === '格尔顿的肉' ? 105 : name === '奇宝的肉' ? 15 : 0;
  return hp > 0 && Number(/耐久力\s*(\d+)/.exec(memo)?.[1]) === hp;
}
export const hasMedicineWater = (items: ({ name?: string } | null)[]) => items.some(i => i?.name === '治愈之水');

export function meatToSell(slots: MeatSlot[], water = hasMedicineWater(slots)): { s: MeatSlot; n: number }[] {
  const meats = slots.filter((s) => isMeat(s.name));
  const keepOrder = meats.filter((s) => healsHp(s.memo)).sort((a, b) => b.price - a.price);
  const keep = new Map<MeatSlot, number>();
  let left = KEEP_MEAT;
  for (const s of keepOrder) { if (left <= 0) break; const k = Math.min(left, Math.max(1, s.count)); keep.set(s, k); left -= k; }
  if (water) {
    const kept = new Set<string>();
    for (const s of meats) if (medicineMeat(s.name, s.memo) && !kept.has(s.name)) {
      kept.add(s.name);
      keep.set(s, 1);
    }
  }
  const out: { s: MeatSlot; n: number }[] = [];
  for (const s of meats) { const n = Math.max(1, s.count) - (keep.get(s) ?? 0); if (n > 0) out.push({ s, n }); }
  return out;
}
