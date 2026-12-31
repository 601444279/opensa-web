import type { plans } from './craft.ts';

type Dish = ReturnType<typeof plans>[number];

// Use the same alternative order and stack quantities as the pet skill picker.
// Only commit a portion when all its purchasable ingredients fit.
export function shoppingList(dishes: Dish[], order: number[], prices: number[], space: number, work = false) {
  const price = (id: number) => prices[work ? id : id-12050];
  const stock = new Map<number, number>();
  const held = new Map<number, number>();
  const buy = new Map<number, number>();
  const missing = new Map<number, number>();
  const ready: number[] = [];
  let total = 0, deferred = 0;
  for (const id of order) {
    const dish = dishes.find(p => p.id === id);
    if (!dish || dish.reference) continue;
    const used: number[] = [], extra: number[] = [], unavailable: number[] = [];
    for (const line of dish.lines) {
      for (const it of line.items) {
        if (stock.has(it.slot)) continue;
        const key = (it.flags >>> 11) - 1;
        stock.set(it.slot, it.pile || 1);
        held.set(key, (held.get(key) || 0) + (it.pile || 1));
      }
      for (let i = 0; i < line.count; i++) {
        const it = line.items.find(x => stock.get(x.slot)! > used.filter(slot => slot === x.slot).length);
        if (it) used.push(it.slot);
        else {
          const sale = line.ids.filter(k => price(k) > 0).sort((a,b) => price(a)-price(b));
          if (sale.length) extra.push(sale[0]);
          else unavailable.push(line.ids.find(k => price(k) === -1) ?? line.ids[0]);
        }
      }
    }
    if (extra.length && extra.length >= space) { deferred++; continue; }
    space -= extra.length;
    for (const slot of used) stock.set(slot, stock.get(slot)! - 1);
    for (const key of extra) {
      buy.set(key, (buy.get(key) || 0) + 1);
      total += price(key);
    }
    for (const key of unavailable) missing.set(key, (missing.get(key) || 0) + 1);
    if (!unavailable.length && !extra.length) ready.push(id);
  }
  const lines = [...buy].map(([key,n]) => key + ':' + (n + (held.get(key) || 0)));
  return { buy, missing, total, deferred, ready, command: (work ? '@workshop ' : '@pantry ') + total + ' ' + lines.join(' ') };
}
