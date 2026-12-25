import { trialMeat } from './meat_keep.ts';
import type { Item, ProSkill } from '../net/status.ts';

// 嗜血成性按当前血量扣血，熟练度越高消耗越大。与服务端 BATTLE_COM_S_BLOOD 一致。
export function bloodCommand(skills: (ProSkill | null)[] | undefined, me: { no: number; hp: number; maxHp: number }, mp: number, catching = false, explicit = false) {
  if (catching || me.maxHp <= 0 || me.hp <= 0) return;
  const k = skills?.find(k => k?.use && k.id === 11 && (explicit || k.mp <= mp));
  if (!k) return;
  const tier = Math.max(1, Math.min(10, Math.ceil(Math.floor(k.level) / 10)));
  const cost = Math.floor(me.hp * (10 + 5 * tier) / 100);
  if (cost < 3 || (!explicit && (me.hp <= me.maxHp * .6 || me.hp - cost < me.maxHp * .35))) return;
  return ('P|' + k.slot.toString(16) + '|' + me.no.toString(16)).toUpperCase();
}

export function mpItem(i: Item | null) {
  return !!i && i.slot >= 9 && i.field !== 2 && (i.target === 0 || i.target === 1 || i.target == null) &&
    !trialMeat(i.name) && /气/.test(i.memo) && /回复|恢复/.test(i.memo) && !/气绝/.test(i.memo);
}

// 自动补气只在本人没学嗜血时找道具。已学但扣血不安全时留给下一条规则。
export function recoverMp(skills: (ProSkill | null)[] | undefined, items: (Item | null)[] | undefined,
  me: { no: number; hp: number; maxHp: number }, mp: number, catching = false, preferBlood = true) {
  if (preferBlood && skills?.some(k => k?.id === 11 && k.use)) return bloodCommand(skills, me, mp, catching);
  const item = items?.find(mpItem);
  if (item) return ('I|' + item.slot.toString(16) + '|' + me.no.toString(16)).toUpperCase();
}

// 标记技能编号，换格和重新排序后依然跟着同一个技能。
export interface Training { enabled: boolean; ids: number[]; blocked?: number[] }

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
