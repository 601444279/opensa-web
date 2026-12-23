import { skey } from '../store.ts';
import { EQUIP_SLOTS, type Item } from '../net/status.ts';

export const noEnemyTip = '不遇敌（N）需装备太阳神首饰，或随身携带月亮首饰 Lv 3。';
const KEY = 'sa.noEnemy';
let wanted = false, active = false, available = false, initial = true;
let pendingOff = 0;
let talk: (t: string) => void = () => {};
const listeners: ((v: boolean) => void)[] = [];

function show(v: boolean) {
  active = v;
  for (const f of listeners) f(v);
}

export const noEnemy = {
  get on() { return active; },
  get wanted() { return wanted; },
  get available() { return available; },
  attach(send: (t: string) => void) {
    talk = send;
    initial = true;
    pendingOff = 0;
    wanted = available = false;
    show(false);
  },
  sync(items: (Item | null)[]) {
    // 客户端按图标预判，服务端按物品编号和栏位复核。
    const before = available;
    available = items.some((item, slot) => {
      const worn = slot === 3 || slot === 4;
      return (worn && item?.gfx === 22030) || ((worn || slot >= EQUIP_SLOTS) && item?.gfx === 24709);
    });
    if (before !== available && !wanted) show(false);
    if (initial) {
      initial = false;
      try { if (available && localStorage.getItem(skey(KEY)) === '1') this.set(true); } catch { /* 无痕模式 */ }
    }
    if (!available && wanted) this.set(false);
  },
  set(v: boolean) {
    if ((v && !available) || v === wanted) return;
    wanted = v;
    if (!v) {
      pendingOff++;
      show(false);
      try { localStorage.setItem(skey(KEY), '0'); } catch { /* 无痕模式 */ }
    }
    talk(v ? '@moon on' : '@moon off');
  },
  confirm(v: boolean) {
    // 快速轮换时，上一轮的关闭回执可能在新一轮申请之后才到。
    if (!v && pendingOff) { pendingOff--; return; }
    if (v && (!wanted || !available)) return;
    if (!v) wanted = false;
    try { localStorage.setItem(skey(KEY), v ? '1' : '0'); } catch { /* 无痕模式 */ }
    show(v);
  },
  onChange(f: (v: boolean) => void) { listeners.push(f); },
};
