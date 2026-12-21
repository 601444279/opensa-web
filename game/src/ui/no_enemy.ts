// 只记住玩家的选择。登录后重新申请，收到当前连接的服务端确认才点亮。
import { skey } from '../store.ts';

const KEY = 'sa.noEnemy';
let wanted = false, active = false;
try { wanted = localStorage.getItem(skey(KEY)) === '1'; } catch { /* 无痕模式 */ }

let talk: (t: string) => void = () => {};
const listeners: ((v: boolean) => void)[] = [];

function show(v: boolean) {
  active = v;
  for (const f of listeners) f(v);
}

export const noEnemy = {
  get on() { return active; },
  get wanted() { return wanted; },
  attach(o: { talk: (t: string) => void }) { talk = o.talk; },
  apply() {
    show(false);
    if (wanted) talk('@noenemy 1');
  },
  set(v: boolean) {
    wanted = v;
    try { localStorage.setItem(skey(KEY), v ? '1' : '0'); } catch { /* 无痕模式 */ }
    talk(v ? '@noenemy 1' : '@noenemy 0');
  },
  confirm(v: boolean) { if (v === wanted) show(v); },
  onChange(f: (v: boolean) => void) { listeners.push(f); },
};
