// 战斗速度（老板 12-10 要的）：1 倍就是原版——每拍 16 毫秒（game_main.cpp SystemTime = 16，每秒 62.5 拍），
// 1.5、2、3、4 倍只把演出、动画和石板滑进滑出这些等待按比例放快，服务端的回合规则一点不动。默认 2 倍，存在本机。
// 在 ESC 系统设定主页“战斗速度”一行切换（1 → 1.5 → 2 → 3 → 4 → 1）。
// 伤害数字和 Miss、Counter 这类字图最多按 2 倍走（textTickMs），3、4 倍时也看得清；它们不挡演出，晚一点消失没关系。
import { skey } from '../store.ts';

// 键名带版本：老板 12-10 把默认改成 2 倍，以前存过 1.5 倍的人（键 sa.battleSpeed）也要换到 2 倍一次，所以换了新键
const KEY = 'sa.battleSpeed.v2';
const STEPS = [1, 1.5, 2, 3, 4] as const;
/** 飘字最快几倍 */
const TEXT_MAX = 2;
/** 原版一拍多少毫秒 */
export const ORIG_TICK_MS = 16;

let speed: number = 2;
try { const v = Number(localStorage.getItem(skey(KEY))); if ((STEPS as readonly number[]).includes(v)) speed = v; } catch { /* 无痕模式 */ }

export const battleSpeed = {
  get value() { return speed; },
  /** 现在一拍多少毫秒 */
  get tickMs() { return ORIG_TICK_MS / speed; },
  /** 飘字（伤害数字、字图）一拍多少毫秒：最多 2 倍速 */
  get textTickMs() { return ORIG_TICK_MS / Math.min(speed, TEXT_MAX); },
  /** 原版 n 拍，现在要多少毫秒 */
  ms(frames: number) { return frames * ORIG_TICK_MS / speed; },
  get label() { return `${speed} 倍`; },
  set(v: number) {
    if (!(STEPS as readonly number[]).includes(v)) return;
    speed = v;
    try { localStorage.setItem(skey(KEY), String(v)); } catch { /* 无痕模式 */ }
  },
  /** 1 → 1.5 → 2 → 3 → 4 → 1 */
  cycle() { const i = (STEPS as readonly number[]).indexOf(speed); battleSpeed.set(STEPS[(i + 1) % STEPS.length]); },
};
