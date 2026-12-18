// 不遇敌开关（老板 12-16 要的，原版没有）：开着时在野外、洞窟走路不会遇到敌人。
// 用服务端现成的 GM 命令「[gm noenemy on/off]」（char/chatmagic.c CHAR_CHAT_DEBUG_noenemy → setEqNoenemy(fd, 200)，
// 和驱魔类道具的最高档一样，走路遇敌判定 char_walk.c 直接跳过）。只有 gmset.txt 里的账号能用，老板的 admin 在里面。
// 这个标记跟着连线走，重新登录就没了，所以开关存在本机，每次进游戏再发一次。
// 和原地遇敌（ui/idle.ts）互斥：开原地遇敌时自动关掉不遇敌，开不遇敌时停掉原地遇敌。
import { skey } from '../store.ts';

const KEY = 'sa.noEnemy';
let on = false;
try { on = localStorage.getItem(skey(KEY)) === '1'; } catch { /* 无痕模式 */ }

let talk: (t: string) => void = () => {};
const listeners: ((v: boolean) => void)[] = [];

export const noEnemy = {
  get on() { return on; },
  attach(o: { talk: (t: string) => void }) { talk = o.talk; },
  /** 进游戏后补发一次（服务端的标记不存档） */
  apply() { if (on) talk('[gm noenemy on]'); },
  set(v: boolean) {
    on = v;
    try { localStorage.setItem(skey(KEY), v ? '1' : '0'); } catch { /* 无痕模式 */ }
    talk(`[gm noenemy ${v ? 'on' : 'off'}]`);
    for (const f of listeners) f(v);
  },
  onChange(f: (v: boolean) => void) { listeners.push(f); },
};
