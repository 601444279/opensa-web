import type { StatusStore } from '../net/status.ts';
import { dexKey } from '../store.ts';
import type { Training } from './profession_training.ts';

export function skillProgressText(who: string, name: string, level: number) {
  return `${who}的「${name}」熟练度升至 ${level}%${level === 100 ? '，已满级' : ''}。`;
}

function key(s: Pick<StatusStore,'player'|'prof'>) {
  return dexKey('sa.training.' + JSON.stringify([s.player.name, s.prof.cls]));
}
export function trainingFor(s: Pick<StatusStore, 'player' | 'prof' | 'proSkills'>): Training {
  try {
    const saved = JSON.parse(localStorage.getItem(key(s)) || 'null');
    if (s.player.name && Array.isArray(saved?.ids)) {
      const ids = saved.ids.filter((id: number) => !s.proSkills.some(k => k?.id === id && k.level >= 100));
      if (ids.length === saved.ids.length) return saved;
      // 只有本次移除了最后一项才退出，刚打开还没勾选时保留开关。
      const plan = { ...saved, enabled: saved.enabled && ids.length > 0, ids };
      saveTraining(s, plan);
      return plan;
    }
  } catch { /* 存储不可用时按普通模式战斗 */ }
  return { enabled: false, ids: [] };
}
export function autoSkills(s: Pick<StatusStore, 'player' | 'prof' | 'proSkills'>, plan = trainingFor(s)) {
  const blocked = plan.blocked;
  return blocked?.length ? s.proSkills.filter(k => k && !blocked.includes(k.id)) : s.proSkills;
}
export function saveTraining(s: Pick<StatusStore, 'player' | 'prof'>, plan: Training) {
  if (!s.player.name) return false;
  try { localStorage.setItem(key(s), JSON.stringify(plan)); return true; }
  catch { return false; }
}
