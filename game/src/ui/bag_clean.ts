// 一键整理背包（12-16 老板：不知道哪些能丢，连自己和伙伴身上的一起整理）。
// 杂物表 data/junk.json 由 tools/junk_table.py 从服务端数据生成：打怪掉的、商店不收钱的材料，每样记着任务最多要几个。
// 整理 = 全队（老板 + 在线伙伴）同名杂物加起来，先留够任务要的数量（优先留在老板身上），多的由玩家勾选确认；装备着的不动。
import JUNK from '../data/junk.json' with { type: 'json' };
import { EQUIP_SLOTS, type Item } from '../net/status.ts';
import { meatToSell } from './meat_keep.ts';

const KEEP = JUNK as Record<string, number>;

export interface BagHolder { name: string; items: (Item | null)[]; drop: (slot: number) => void }
export interface CleanLine { name: string; total: number; keep: number; drop: number }

const ore = '阿斯玛鲁矿石';
type Drop = { h: BagHolder; slot: number; item: Item; count: number };
export function planClean(holders: BagHolder[], mineComplete = false) {
  const keepLeft = new Map<string, number>();
  const lines = new Map<string, CleanLine>();
  const drops: Drop[] = [];
  for (const h of holders) {
    h.items.forEach((it, slot) => {
      if (!it || slot < EQUIP_SLOTS || !(it.name in KEEP)) return;
      // 同名片段有不同编号。没有明确完成记录时不清矿石。
      if (it.name === '醒龙奥义的片段' || (it.name === ore && !mineComplete)) return;
      const n = Math.max(1, it.pile || 1);
      const ln = lines.get(it.name) ?? { name: it.name, total: 0, keep: it.name === ore ? 0 : KEEP[it.name], drop: 0 };
      lines.set(it.name, ln);
      ln.total += n;
      const left = keepLeft.get(it.name) ?? ln.keep;
      keepLeft.set(it.name, Math.max(0, left - n));
      if (n <= left) return;
      ln.drop += n - left;
      drops.push({ h, slot, item: it, count: n - left });
    });
  }
  return { lines: [...lines.values()].filter((l) => l.drop > 0), drops };
}

/** 弹一个确认小窗：列出每样丢几个、留几个；点「丢掉」才动手 */
export function confirmClean(holders: BagHolder[], say: (t: string) => void, mineComplete: boolean) {
  const { lines, drops } = planClean(holders, mineComplete);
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
  const selected = new Set<string>();
  for (const l of lines) {
    const d = document.createElement('label'); d.className = 'line'; d.style.display = 'block';
    const check = document.createElement('input'); check.type = 'checkbox'; check.className = 'noskin';
    check.onchange = () => {
      if (check.checked) selected.add(l.name); else selected.delete(l.name);
      ok.disabled = !selected.size;
    };
    const reason = l.name === ore ? '（任务已完成，丢弃即消失）' : l.keep ? `，留 ${l.keep} 个给任务` : '';
    d.append(check, ` ${l.name}　丢 ${l.drop}${reason}`);
    pop.append(d);
  }
  const note = document.createElement('div'); note.className = 'line note';
  note.textContent = '只丢勾选的道具。部分道具丢弃后会消失。';
  pop.append(note);
  if (meatNote) { const mn = document.createElement('div'); mn.className = 'line note'; mn.textContent = meatNote; pop.append(mn); }
  const bar = document.createElement('div'); bar.className = 'buttons';
  const ok = document.createElement('button'); ok.className = 'sk-plain'; ok.textContent = '丢掉';
  const no = document.createElement('button'); no.className = 'sk-plain'; no.textContent = '算了';
  no.dataset.cancel = '1';
  no.onclick = () => pop.remove();
  ok.disabled = true;
  ok.onclick = async () => {
    pop.remove();
    for (const d of drops) {
      if (selected.has(d.item.name) && !await dropConfirmed(d)) {
        say('背包有变化或未确认丢弃，已停止清理');
        return;
      }
    }
    say(`整理背包：丢了 ${lines.filter(l => selected.has(l.name)).map(l => `${l.name} ${l.drop}`).join('、')}`);
  };
  bar.append(ok, no);
  pop.append(bar);
  document.body.append(pop);
}

// 服务端 DI 一次只丢一个。等该格数量确实减一，再发下一次。
export async function dropConfirmed({ h, slot, item, count }: Drop) {
  let current = item;
  for (let i = 0; i < count; i++) {
    if (h.items[slot] !== current) return false;
    const left = (current.pile || 1) - 1;
    h.drop(slot);
    for (let j = 0; j < 15 && h.items[slot] === current; j++) await new Promise(r => setTimeout(r, 100));
    const next = h.items[slot];
    if (!left) return !next && i + 1 === count;
    if (!next || next.name !== item.name || next.gfx !== item.gfx || next.pile !== left) return false;
    current = next;
  }
  return true;
}
