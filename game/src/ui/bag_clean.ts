// 一键整理背包（12-16 老板：不知道哪些能丢，连自己和伙伴身上的一起整理）。
// 杂物表 data/junk.json 由 tools/junk_table.py 从服务端数据生成：打怪掉的、商店不收钱的材料，每样记着任务最多要几个。
// 整理 = 全队（老板 + 在线伙伴）同名杂物加起来，先留够任务要的数量（优先留在老板身上），多的丢在各自脚下；装备着的不动。
import JUNK from '../data/junk.json' with { type: 'json' };
import { EQUIP_SLOTS, type Item } from '../net/status.ts';
import { meatToSell } from './meat_keep.ts';

const KEEP = JUNK as Record<string, number>;

export interface BagHolder { name: string; items: (Item | null)[]; drop: (slot: number) => void }
export interface CleanLine { name: string; total: number; keep: number; drop: number }

export function planClean(holders: BagHolder[]): { lines: CleanLine[]; drops: { h: BagHolder; slot: number }[] } {
  const keepLeft = new Map<string, number>();
  const lines = new Map<string, CleanLine>();
  const drops: { h: BagHolder; slot: number }[] = [];
  for (const h of holders) {
    h.items.forEach((it, slot) => {
      if (!it || slot < EQUIP_SLOTS || !(it.name in KEEP)) return;
      const n = Math.max(1, it.pile || 1);
      const ln = lines.get(it.name) ?? { name: it.name, total: 0, keep: KEEP[it.name], drop: 0 };
      lines.set(it.name, ln);
      ln.total += n;
      const left = keepLeft.has(it.name) ? keepLeft.get(it.name)! : KEEP[it.name];
      if (left > 0) { keepLeft.set(it.name, left - n); return; }   // 这一格留着（任务要）
      keepLeft.set(it.name, left);
      ln.drop += n;
      drops.push({ h, slot });
    });
  }
  return { lines: [...lines.values()].filter((l) => l.drop > 0), drops };
}

/** 弹一个确认小窗：列出每样丢几个、留几个；点「丢掉」才动手 */
export function confirmClean(holders: BagHolder[], say: (t: string) => void) {
  const { lines, drops } = planClean(holders);
  document.querySelector('.sk-cleanpop')?.remove();
  // 12-16 老板：肉不丢，每人留几块补血，多的下次进道具店自动卖（ui/shop.ts）
  const extraMeat = holders.reduce((a, h) => a + meatToSell(h.items.flatMap((it, i) => it && i >= EQUIP_SLOTS ? [{ key: i, name: it.name, memo: it.memo, price: 0, count: it.pile || 1 }] : [])).reduce((x, m) => x + m.n, 0), 0);
  const meatNote = extraMeat ? `身上的肉 ${extraMeat} 块：不丢，下次进道具店自动卖掉` : '';
  if (!drops.length) { say(`整理背包：没有可以丢的杂物（任务要用的都留着）${meatNote ? '。' + meatNote : ''}`); return; }
  const pop = document.createElement('div');
  pop.className = 'sk-win sk-targetpop sk-cleanpop';
  const title = document.createElement('div'); title.className = 'title';
  title.textContent = `整理背包（你和伙伴一起）：丢掉这些杂物？`;
  pop.append(title);
  for (const l of lines) {
    const d = document.createElement('div'); d.className = 'line';
    d.textContent = `${l.name}　丢 ${l.drop}${l.keep ? `，留 ${Math.min(l.keep, l.total)} 个给任务` : ''}`;
    pop.append(d);
  }
  const note = document.createElement('div'); note.className = 'line note';
  note.textContent = '这些是打怪掉的不值钱材料和炼药材料；任务要用的已经留够。';
  pop.append(note);
  if (meatNote) { const mn = document.createElement('div'); mn.className = 'line note'; mn.textContent = meatNote; pop.append(mn); }
  const bar = document.createElement('div'); bar.className = 'buttons';
  const ok = document.createElement('button'); ok.className = 'sk-plain'; ok.textContent = '丢掉';
  const no = document.createElement('button'); no.className = 'sk-plain'; no.textContent = '算了';
 no.dataset.cancel = '1';
  no.onclick = () => pop.remove();
  const snapshot = drops.map(({h, slot}) => h.items[slot]);
  ok.onclick = async () => {
    pop.remove();
    // 一件一件丢，隔一小会儿，免得服务端一下收太多
    for (const [i, { h, slot }] of drops.entries()) {
      if (h.items[slot] !== snapshot[i]) { say('背包已变化，停止清理'); return; }
      h.drop(slot); await new Promise((r) => setTimeout(r, 150)); }
    say(`整理背包：丢了 ${lines.map((l) => `${l.name} ${l.drop}`).join('、')}`);
  };
  bar.append(ok, no);
  pop.append(bar);
  document.body.append(pop);
}
