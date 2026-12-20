import type { ProSkill } from '../net/status.ts';

// 标记技能编号，换格和重新排序后依然跟着同一个技能。
export interface Training { enabled: boolean; ids: number[] }

// 按实际战斗效果选目标，不能只信 profession.txt 的 target（附体、破除结界等）。
export function practiceTarget(k: ProSkill) {
  if (!k.use || k.mp <= 0) return null;
  switch (k.id) {
    case 1: case 5: case 6: case 10: case 12: case 13: case 14:
    case 22: case 23: case 24: case 39: case 42: case 50: case 51:
      return 'enemy';
    case 46: case 48: return 'control';
    case 2: case 3: case 4: case 7: case 8: case 72: return 'enemies';
    case 9: case 41: return 'row';
    case 15: case 16: case 17: case 34: case 35: case 36: case 37:
    case 47: case 59: case 60: case 61: case 66: return 'self';
    case 67: case 68: case 69: case 70: case 71: return 'allies';
    default: return null;
  }
}
