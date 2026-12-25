import { EQUIP_SLOTS, type Item } from '../net/status.ts';
import { isAppraisalBook, isRefineBook } from './refine.ts';
import QUEST from '../data/quest_items.json' with { type: 'json' };
import JUNK from '../data/junk.json' with { type: 'json' };
import MATERIALS from '../data/bag_materials.json' with { type: 'json' };

const quest = new Set([...QUEST, ...Object.keys(JUNK).filter(n => (JUNK as Record<string, number>)[n] > 0)]);
const materials = new Set<string>(Object.values(MATERIALS));
export const groups = ['任务', '装备', '补给', '素材', '其他'];
export function category(it: Item) {
  if (isRefineBook(it) || isAppraisalBook(it) || quest.has(it.name) || /火难的戒指|证明|通行证|任务|交换券|宠物签/.test(it.name)) return 0;
  const t = it.type;
  if ((t >= 31 && t <= 37 && (it.flags >> 6 & 7)) || (t >= 0 && t <= 15) || (t >= 17 && t <= 19) || (t >= 24 && t <= 27)) return 1;
  if (t === 20 || it.name === '耐久力回复药' || /回复耐久力|回复气力/.test(it.memo)) return 2;
  if ((t === 16 && (it.flags & 2)) || t === 30 || materials.has(it.name) || it.name in JUNK || /皮毛|的牙$|的骨$/.test(it.name)) return 3;
  return 4;
}

// 只改变显示顺序。使用、丢弃、交易始终发原格号。
export function bagSlots(items: (Item | null)[], min = 15) {
  return Array.from({ length: Math.max(min, items.length - EQUIP_SLOTS) }, (_, i) => EQUIP_SLOTS + i)
    .sort((a, b) => {
      const x = items[a], y = items[b];
      if (!x || !y) return Number(!!y) - Number(!!x);
      return category(x) - category(y) || x.name.localeCompare(y.name, 'zh') || x.level - y.level;
    });
}
